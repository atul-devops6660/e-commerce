# OUTFIT-122

Menswear store with 3D virtual try-on.

## Run it
Needs Docker with Compose.

    cp .env.example .env      # then set ADMIN_TOKEN to a long random password
    docker compose up -d --build

- Shop: http://localhost:8080
- Store orders: http://localhost:8080/admin.html
- Logs: `docker compose logs -f`
- Stop: `docker compose down` (adding `-v` deletes all orders)

## Containers
| Service | Job |
|---|---|
| web | nginx: website, /api proxy, rate limit |
| api | Python: products, orders, stock, admin |
| redis | data, saved to the `store-data` volume; not exposed outside |

## Your products
Edit `api/products.json` (name, price, colour, sizes), then `docker compose up -d --build`.
The 13 items and prices in it are samples. `stock` applies only the first time an id is seen.
To change stock later:

    docker compose exec redis redis-cli HSET stock oxford-white 40

Styles the mannequin can draw: shirt, polo, tee, kurta, blazer, bomber, trouser, shorts, shoe.
Pattern: "stripe" (optional).

## Before taking real orders
- Put HTTPS in front (for example Caddy or a Cloudflare tunnel). The admin password must not travel over plain HTTP.
- Add your address, contact number, returns, privacy and delivery policies.
- Back up the `store-data` volume.
- Payments are cash on delivery or pay at store. Online payment needs a gateway account and its integration.
- Phone numbers are not verified (no OTP), so confirm orders by phone before dispatch.

## Marketing checklist
1. Create a Google Business Profile for the shop and link the website.
2. Post try-on screen recordings as Instagram Reels, with the link in your bio.
3. Share looks on WhatsApp (the "Share on WhatsApp" button creates a link to the exact outfit).
4. Put a QR code to the site in the store and on bags.
5. Run a small local ad around your shop's area and see which products get ordered.

## Limits of the try-on
The mannequin shows colour, style and combinations. It is not a photo-real copy of the garment
or a fit guarantee, and the size suggestion is an estimate.
