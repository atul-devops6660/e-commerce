"""OUTFIT-122 API. Standard library only; data lives in Redis."""
import hmac, json, os, re, secrets, socket, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs

REDIS = (os.getenv("REDIS_HOST", "127.0.0.1"), int(os.getenv("REDIS_PORT", "6379")))
TOKEN = os.getenv("ADMIN_TOKEN", "")
STATIC = os.getenv("STATIC_DIR")  # local development only; nginx serves files in Docker
PRODUCTS = json.loads((Path(__file__).parent / "products.json").read_text())
BY_ID = {p["id"]: p for p in PRODUCTS}
STATUSES = ["placed", "confirmed", "shipped", "delivered", "cancelled"]


def redis(*args):
    data = [str(a).encode() for a in args]
    msg = b"*%d\r\n" % len(data) + b"".join(b"$%d\r\n%s\r\n" % (len(d), d) for d in data)
    with socket.create_connection(REDIS, timeout=5) as s, s.makefile("rb") as f:
        s.sendall(msg)

        def read():
            line = f.readline()[:-2]
            kind, rest = line[:1], line[1:]
            if kind == b"+": return rest.decode()
            if kind == b"-": raise RuntimeError(rest.decode())
            if kind == b":": return int(rest)
            if kind == b"$": return None if rest == b"-1" else f.read(int(rest) + 2)[:-2].decode()
            if kind == b"*": return [read() for _ in range(int(rest))]
            raise RuntimeError("bad redis reply")
        return read()


# Check every item first, then deduct and save, all in one atomic step.
PLACE = """
for i=3,#ARGV,2 do
  if tonumber(redis.call('HGET',KEYS[1],ARGV[i]) or '0') < tonumber(ARGV[i+1]) then return ARGV[i] end
end
for i=3,#ARGV,2 do redis.call('HINCRBY',KEYS[1],ARGV[i],-tonumber(ARGV[i+1])) end
redis.call('SET',KEYS[2],ARGV[2]); redis.call('LPUSH',KEYS[3],ARGV[1])
return 'OK'
"""
# Change status; restock once on cancel. A cancelled order stays cancelled.
SET_STATUS = """
local raw=redis.call('GET',KEYS[1]); if not raw then return 'missing' end
local o=cjson.decode(raw)
if o.status=='cancelled' then return 'cancelled' end
if ARGV[1]=='cancelled' then
  for _,i in ipairs(o.items) do redis.call('HINCRBY',KEYS[2],i.id,i.qty) end
end
o.status=ARGV[1]; redis.call('SET',KEYS[1],cjson.encode(o)); return 'OK'
"""


def seed():
    for _ in range(30):
        try:
            for p in PRODUCTS:
                redis("HSETNX", "stock", p["id"], p["stock"])
            return
        except OSError:
            time.sleep(1)
    raise SystemExit("Redis is not reachable")


class Bad(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg); self.code = code


def place_order(body):
    if not isinstance(body, dict): raise Bad("Invalid request")
    name = str(body.get("name", "")).strip()[:80]
    phone = str(body.get("phone", "")).strip()
    address = str(body.get("address", "")).strip()[:300]
    pay = body.get("payment")
    items = body.get("items")
    if len(name) < 2: raise Bad("Enter your name")
    if not re.fullmatch(r"[6-9][0-9]{9}", phone): raise Bad("Enter a 10-digit Indian mobile number")
    if pay not in ("cod", "pickup"): raise Bad("Choose a payment method")
    if pay == "cod" and len(address) < 10: raise Bad("Enter your full delivery address")
    if not isinstance(items, list) or not 1 <= len(items) <= 20: raise Bad("Your bag is empty or too large")
    lines, need = [], {}
    for it in items:
        if not isinstance(it, dict): raise Bad("Invalid item")
        p = BY_ID.get(str(it.get("id")))
        qty, size = it.get("qty"), it.get("size")
        if not p or size not in p["sizes"] or type(qty) is not int or not 1 <= qty <= 10:
            raise Bad("Invalid item, size or quantity")
        lines.append({"id": p["id"], "name": p["name"], "size": size, "qty": qty, "price": p["price"]})
        need[p["id"]] = need.get(p["id"], 0) + qty
    oid = "O122-" + secrets.token_hex(4).upper()
    order = {"id": oid, "name": name, "phone": phone, "address": address, "payment": pay,
             "items": lines, "total": sum(l["price"] * l["qty"] for l in lines),
             "status": "placed", "created": int(time.time())}
    flat = [x for pair in need.items() for x in pair]
    res = redis("EVAL", PLACE, 3, "stock", "order:" + oid, "orders", oid, json.dumps(order), *flat)
    if res != "OK": raise Bad(f"Not enough stock for {BY_ID[res]['name']}", 409)
    return order


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC or "/nonexistent", **kw)

    def reply(self, data, code=200):
        raw = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def body(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            if not 0 < n <= 20000: raise ValueError
            return json.loads(self.rfile.read(n))
        except ValueError:
            raise Bad("Invalid request")

    def admin(self):
        given = self.headers.get("X-Admin-Token", "")
        if not TOKEN or not hmac.compare_digest(given.encode(), TOKEN.encode()):
            raise Bad("Wrong admin password", 401)

    def run_route(self, fn):
        try:
            fn()
        except Bad as e:
            self.reply({"error": str(e)}, e.code)
        except Exception as e:
            self.log_error("%r", e)
            self.reply({"error": "Server error, please try again"}, 500)

    def do_GET(self):
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET() if STATIC else self.send_error(404)
        self.run_route(lambda: self.get(url))

    def get(self, url):
        if url.path == "/api/health":
            redis("PING"); return self.reply({"ok": True})
        if url.path == "/api/products":
            flat = redis("HGETALL", "stock")
            stock = dict(zip(flat[::2], map(int, flat[1::2])))
            return self.reply([{**p, "stock": stock.get(p["id"], 0)} for p in PRODUCTS])
        m = re.fullmatch(r"/api/orders/(O122-[0-9A-F]{8})", url.path)
        if m:
            raw = redis("GET", "order:" + m[1])
            order = json.loads(raw) if raw else None
            if not order or order["phone"] != parse_qs(url.query).get("phone", [""])[0]:
                raise Bad("Order not found", 404)
            return self.reply({k: order[k] for k in ("id", "status", "total")})
        if url.path == "/api/admin/orders":
            self.admin()
            ids = redis("LRANGE", "orders", 0, 199)
            return self.reply([json.loads(redis("GET", "order:" + i)) for i in ids])
        raise Bad("Not found", 404)

    def do_POST(self):
        self.run_route(self.post)

    def post(self):
        if self.path == "/api/orders":
            o = place_order(self.body())
            return self.reply({"id": o["id"], "total": o["total"]}, 201)
        m = re.fullmatch(r"/api/admin/orders/(O122-[0-9A-F]{8})/status", self.path)
        if m:
            self.admin()
            body = self.body()
            status = body.get("status") if isinstance(body, dict) else None
            if status not in STATUSES: raise Bad("Unknown status")
            res = redis("EVAL", SET_STATUS, 2, "order:" + m[1], "stock", status)
            if res != "OK": raise Bad("Order is " + res, 409)
            return self.reply({"ok": True})
        raise Bad("Not found", 404)


if __name__ == "__main__":
    seed()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()
