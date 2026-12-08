const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
async function call(path, options = {}) {
  const r = await fetch('/api/admin' + path, { ...options, headers: { 'X-Admin-Token': $('#token').value, 'Content-Type': 'application/json' } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
async function load() {
  try {
    const orders = await call('/orders');
    $('#msg').textContent = orders.length ? `${orders.length} order(s)` : 'No orders yet.';
    $('#orders').replaceChildren(...orders.map(o => {
      const s = el('select', { ariaLabel: 'Status of ' + o.id, disabled: o.status === 'cancelled' },
        ...['placed', 'confirmed', 'shipped', 'delivered', 'cancelled'].map(v => el('option', { value: v, textContent: v })));
      s.value = o.status;
      s.onchange = async () => {
        try { await call(`/orders/${o.id}/status`, { method: 'POST', body: JSON.stringify({ status: s.value }) }); await load(); }
        catch (e) { $('#msg').textContent = e.message; }
      };
      return el('li', {}, el('span', {}, `${o.id} · ₹${o.total.toLocaleString('en-IN')} · ${o.payment === 'cod' ? 'Cash on delivery' : 'Store pickup'}`,
        el('small', {}, `${o.name}, ${o.phone}${o.address ? ', ' + o.address : ''}`),
        el('small', {}, o.items.map(i => `${i.qty}× ${i.name} (${i.size})`).join(', '))), s);
    }));
  } catch (e) { $('#msg').textContent = e.message; $('#orders').replaceChildren(); }
}
$('#login').onsubmit = e => { e.preventDefault(); load(); };
