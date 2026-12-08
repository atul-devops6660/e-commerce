const $ = s => document.querySelector(s);
const rupee = n => '₹' + n.toLocaleString('en-IN');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

const BUILDS = { slim: .92, regular: 1, athletic: 1.07, broad: 1.16 };
const SKINS = ['#f1c9a5', '#d9a47c', '#b97f58', '#8d5a3b', '#5c3826'];
const SLOTS = { top: 'Top', layer: 'Layer', bottom: 'Bottom', shoes: 'Shoes' };

let products = [], look = {}, sizes = {}, bag = store.get('bag', []);
const me = { height: 175, chest: 40, build: 'regular', skin: SKINS[1], occasion: 'office', ...store.get('me', {}) };
let yaw = -.38, target = -.38, stage = null, dirty = true, filter = 'all';

const shirtSize = () => me.chest <= 36 ? 'S' : me.chest <= 38 ? 'M' : me.chest <= 40 ? 'L' : me.chest <= 42 ? 'XL' : 'XXL';
const waistSize = () => String(Math.min(38, Math.max(30, 2 * Math.round((me.chest - 7 + (me.build === 'broad' ? 2 : 0)) / 2))));
function defaultSize(p) {
  const want = p.slot === 'bottom' ? waistSize() : p.slot === 'shoes' ? '9' : shirtSize();
  return p.sizes.includes(want) ? want : p.sizes[0];
}
const body = () => ({ skin: me.skin, hair: '#231a18' });
const shape = () => ({ sx: BUILDS[me.build], sy: me.height / 178 });

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove('on'), 2600);
}

/* ---------- 3D stage ---------- */
function initStage() {
  const c = $('#view');
  try { stage = new Stage(c); if (!stage.set) stage = null; } catch (e) { console.error(e); stage = null; }
  if (!stage) { $('#noGl').hidden = false; return; }
  let drag = null;
  c.onpointerdown = e => { drag = e.clientX; c.setPointerCapture(e.pointerId); };
  c.onpointermove = e => { if (drag === null) return; target = yaw += (e.clientX - drag) * .012; drag = e.clientX; dirty = true; };
  c.onpointerup = c.onpointercancel = () => drag = null;
  c.onkeydown = e => { if (e.key === 'ArrowLeft') target -= .4; if (e.key === 'ArrowRight') target += .4; };
  document.querySelectorAll('[data-yaw]').forEach(b => b.onclick = () => {
    const t = +b.dataset.yaw, turn = Math.PI * 2;
    target = t + turn * Math.round((yaw - t) / turn);
  });
  new ResizeObserver(() => dirty = true).observe(c);
  (function frame() {
    if (Math.abs(target - yaw) > .002) { yaw += (target - yaw) * .14; dirty = true; }
    if (dirty) {
      const ratio = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth * ratio | 0, h = c.clientHeight * ratio | 0;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      stage.draw({ yaw, ...shape() }); dirty = false;
    }
    requestAnimationFrame(frame);
  })();
}
function dress() { if (stage) { stage.set(look, body()); dirty = true; } renderLook(); markWorn(); }

/* Every product picture comes from one renderer: same angle, same light. */
function thumbnails() {
  const c = el('canvas', { width: 400, height: 500 });
  let s; try { s = new Stage(c); } catch { return {}; }
  if (!s.set) return {};
  const neutral = { top: { style: 'tee', color: '#cfc8c4' }, bottom: { style: 'trouser', color: '#a9a2a0' } };
  const frame = { top: [1.2, 1.05], layer: [1.2, 1.05], bottom: [.58, 1.2], shoes: [.14, .55] };
  const out = {};
  for (const p of products) {
    const wear = { ...neutral, [p.slot]: p };
    if (p.style === 'kurta') frame[p.id] = [1.1, 1.3];
    const [ty, span] = frame[p.id] || frame[p.slot];
    s.set(wear, { skin: SKINS[1], hair: '#231a18' });
    s.draw({ yaw: -.38, ty, span });
    out[p.id] = c.toDataURL();
  }
  return out;
}

/* ---------- preferences ---------- */
function choices(host, values, key, label) {
  values.forEach(v => {
    const b = el('button', { type: 'button' }, label ? '' : v);
    if (label) { b.style.background = v; b.setAttribute('aria-label', label + ' ' + (values.indexOf(v) + 1)); }
    b.setAttribute('aria-pressed', me[key] === v);
    b.onclick = () => {
      me[key] = v; [...host.querySelectorAll('button')].forEach(x => x.setAttribute('aria-pressed', x === b));
      applyMe();
    };
    host.append(b);
  });
}
function applyMe() {
  store.set('me', me);
  $('#hOut').textContent = `${me.height} cm`;
  $('#cOut').textContent = `${me.chest}"`;
  $('#sizeTip').textContent = `Suggested size: ${shirtSize()} for tops, ${waistSize()} waist. This is an estimate; check the measurements before ordering.`;
  sizes = {}; dress();
}
function suggest() {
  const previous = look;
  const pick = slot => {
    const list = products.filter(p => p.slot === slot && p.stock > 0 && p.occasion.includes(me.occasion));
    const i = list.findIndex(p => p.id === previous[slot]?.id);
    return list[(i + 1) % list.length];
  };
  look = {};
  for (const slot of Object.keys(SLOTS)) {
    if (slot === 'layer' && me.occasion === 'casual') continue;
    const p = pick(slot); if (p) look[slot] = p;
  }
  if (look.top?.style === 'kurta') delete look.layer;
  sizes = {}; dress();
  toast(`${me.occasion[0].toUpperCase() + me.occasion.slice(1)} outfit is on the mannequin`);
}

/* ---------- catalogue and look ---------- */
let pics = {};
function renderGrid() {
  $('#grid').replaceChildren(...products.filter(p => filter === 'all' || p.slot === filter).map(p => {
    const tryBtn = el('button', { type: 'button', className: 'try', onclick: () => {
      if (look[p.slot]?.id === p.id) delete look[p.slot]; else look[p.slot] = p;
      dress();
    } });
    const add = el('button', { type: 'button', textContent: p.stock ? 'Add to bag' : 'Sold out', disabled: !p.stock, onclick: () => addToBag(p, sizes[p.id] || defaultSize(p)) });
    const card = el('article', { className: 'item glass', role: 'listitem' },
      el('img', { src: pics[p.id] || '', alt: p.name }), el('h3', {}, p.name),
      el('p', {}, rupee(p.price) + (p.stock > 0 && p.stock <= 5 ? ` · only ${p.stock} left` : '')),
      el('div', { className: 'card-actions' }, tryBtn, add));
    card.dataset.id = p.id;
    return card;
  }));
  markWorn();
}
function markWorn() {
  document.querySelectorAll('.item').forEach(card => {
    const on = Object.values(look).some(p => p.id === card.dataset.id), b = card.querySelector('.try');
    b.textContent = on ? 'Take off' : 'Try on'; b.setAttribute('aria-pressed', on);
  });
}
function sizeSelect(p, value, onchange) {
  const s = el('select', { ariaLabel: 'Size for ' + p.name }, ...p.sizes.map(v => el('option', { value: v, textContent: v })));
  s.value = value; s.onchange = () => onchange(s.value); return s;
}
function renderLook() {
  const items = Object.keys(SLOTS).map(s => look[s]).filter(Boolean);
  $('#lookList').replaceChildren(...(items.length ? items.map(p => el('li', {},
    el('span', {}, p.name, el('small', {}, `${SLOTS[p.slot]} · ${rupee(p.price)}`)),
    sizeSelect(p, sizes[p.id] || defaultSize(p), v => sizes[p.id] = v),
    el('button', { type: 'button', textContent: 'Remove', onclick: () => { delete look[p.slot]; dress(); } })
  )) : [el('li', {}, 'Nothing on yet. Try something from the collection.')]));
  $('#lookTotal').textContent = rupee(items.reduce((a, p) => a + p.price, 0));
  $('#addLook').disabled = $('#share').disabled = !items.length;
}

/* ---------- bag and orders ---------- */
function addToBag(p, size, quiet) {
  if (!p.stock) return;
  const line = bag.find(l => l.id === p.id && l.size === size);
  if (line) line.qty = Math.min(10, line.qty + 1); else bag.push({ id: p.id, size, qty: 1 });
  renderBag(); if (!quiet) toast(`${p.name}, size ${size}, added to bag`);
}
function renderBag() {
  bag = bag.filter(l => products.some(p => p.id === l.id));
  store.set('bag', bag);
  let total = 0;
  $('#bagList').replaceChildren(...bag.map((l, i) => {
    const p = products.find(x => x.id === l.id); total += p.price * l.qty;
    return el('li', {}, el('span', {}, p.name, el('small', {}, `Size ${l.size} · ${l.qty} × ${rupee(p.price)}`)),
      el('button', { type: 'button', textContent: 'Remove', onclick: () => { bag.splice(i, 1); renderBag(); } }));
  }));
  if (!bag.length) $('#bagList').append(el('li', {}, 'Your bag is empty.'));
  $('#bagCount').textContent = bag.reduce((a, l) => a + l.qty, 0);
  $('#bagTotal').textContent = rupee(total);
  $('#checkout').hidden = !bag.length;
}
async function api(path, options) {
  const r = await fetch('/api' + path, options);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong, please try again');
  return data;
}
$('#checkout').onsubmit = async e => {
  e.preventDefault();
  const btn = e.target.querySelector('button'), out = $('#orderOut');
  btn.disabled = true; out.textContent = '';
  try {
    const o = await api('/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...Object.fromEntries(new FormData(e.target)), items: bag }) });
    bag = []; renderBag(); e.target.reset();
    out.textContent = `Order ${o.id} placed. Total ${rupee(o.total)}. Keep this number to track it.`;
    await load();
  } catch (err) { out.textContent = err.message; }
  btn.disabled = false;
};
$('#trackForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    const o = await api(`/orders/${encodeURIComponent(f.get('id').trim().toUpperCase())}?phone=${encodeURIComponent(f.get('phone').trim())}`);
    $('#trackOut').textContent = `${o.id}: ${o.status}, ${rupee(o.total)}`;
  } catch (err) { $('#trackOut').textContent = err.message; }
};
$('#bagBtn').onclick = () => { $('#orderOut').textContent = ''; $('#bag').showModal(); };
$('[data-close]').onclick = () => $('#bag').close();
$('#addLook').onclick = () => { Object.values(look).forEach(p => addToBag(p, sizes[p.id] || defaultSize(p), true)); toast('Look added to bag'); };
$('#share').onclick = () => {
  const link = `${location.origin}${location.pathname}?look=${Object.values(look).map(p => p.id).join(',')}`;
  open('https://wa.me/?text=' + encodeURIComponent('Check out my OUTFIT-122 look: ' + link), '_blank', 'noopener');
};
$('#suggest').onclick = suggest;

/* ---------- one stream through every section ---------- */
function drawStream() {
  const main = $('main'), w = main.clientWidth, h = main.scrollHeight;
  let d = `M ${w * .85} 0`, y = 0;
  [...main.querySelectorAll('section')].forEach((s, i) => {
    const end = s.offsetTop + s.offsetHeight, x = w * (i % 2 ? .85 : .08), mid = (end - y) / 2;
    d += ` C ${i % 2 ? w * .08 : w * .85} ${y + mid}, ${x} ${end - mid}, ${x} ${end}`; y = end;
  });
  $('#stream').setAttribute('viewBox', `0 0 ${w} ${h}`);
  document.querySelectorAll('#stream path').forEach(p => p.setAttribute('d', d));
}
new ResizeObserver(drawStream).observe($('main'));

/* ---------- start ---------- */
async function load() { products = await api('/products'); renderGrid(); renderBag(); }
(async function () {
  initStage();
  choices($('#build'), Object.keys(BUILDS), 'build');
  choices($('#skin'), SKINS, 'skin', 'Skin tone');
  choices($('#occasion'), ['office', 'casual', 'party', 'wedding'], 'occasion');
  for (const k of ['height', 'chest']) { const i = $('#' + k); i.value = me[k]; i.oninput = () => { me[k] = +i.value; applyMe(); }; }
  try { products = await api('/products'); }
  catch { $('#grid').textContent = 'The collection could not load. Please refresh the page.'; return; }
  pics = thumbnails();
  ['all', ...Object.keys(SLOTS)].forEach(f => {
    const b = el('button', { type: 'button' }, f === 'all' ? 'all' : SLOTS[f]);
    b.setAttribute('aria-pressed', f === filter);
    b.onclick = () => { filter = f; [...$('#filters').children].forEach(x => x.setAttribute('aria-pressed', x === b)); renderGrid(); };
    $('#filters').append(b);
  });
  const shared = new URLSearchParams(location.search).get('look');
  const ids = shared ? shared.split(',') : ['oxford-white', 'blazer-burgundy', 'trouser-black', 'loafer-brown'];
  products.filter(p => ids.includes(p.id)).forEach(p => look[p.slot] = p);
  renderGrid(); renderBag(); applyMe(); drawStream();
})();
