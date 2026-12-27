(function () {
  const STORE = 'shop-cart';
  const cart = new Map(); // id -> qty
  let cat = { items: [], byId: new Map(), currency: '', shipFlat: 0, freeOver: Infinity };

  const cents = s => Math.round(parseFloat(s) * 100);

  function loadCatalog(xml) {
    const root = xml.documentElement;
    const field = (p, tag) => (p.getElementsByTagName(tag)[0]?.textContent ?? '').trim();
    const items = [];
    for (const p of xml.getElementsByTagName('product')) {
      const it = {
        id: p.getAttribute('id') || '',
        title: field(p, 'title'),
        cents: cents(field(p, 'price')),
        stock: parseInt(field(p, 'stock'), 10),
        category: field(p, 'category'),
        summary: field(p, 'summary'),
      };
      if (!it.id || !it.title || !(it.cents >= 0) || !(it.stock >= 0)) return { ok: false, reason: 'bad-product', id: it.id };
      items.push(it);
    }
    if (!items.length) return { ok: false, reason: 'empty-catalog' };
    cat = {
      items,
      byId: new Map(items.map(i => [i.id, i])),
      currency: root.getAttribute('currency') || '',
      shipFlat: cents(root.getAttribute('shipFlat') || '0'),
      freeOver: root.hasAttribute('freeOver') ? cents(root.getAttribute('freeOver')) : Infinity,
    };
    restore();
    return { ok: true, reason: 'loaded', count: items.length };
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify([...cart])); }
    catch (e) { /* storage blocked: cart just won't survive a reload */ }
  }

  function restore() {
    try {
      for (const [id, qty] of JSON.parse(localStorage.getItem(STORE) || '[]')) {
        const it = cat.byId.get(id);
        const q = it ? Math.min(qty, it.stock, 99) : 0;
        if (q >= 1) cart.set(id, q);
      }
    } catch (e) {
      cart.clear();
    }
  }

  function setQty(id, qty) {
    const it = cat.byId.get(id);
    if (!it) return { ok: false, reason: 'unknown-product' };
    if (!Number.isInteger(qty) || qty < 0) return { ok: false, reason: 'bad-qty' };
    if (qty === 0) {
      cart.delete(id);
      save();
      return { ok: true, reason: 'removed', qty: 0 };
    }
    if (qty > it.stock) return { ok: false, reason: 'stock', max: it.stock };
    if (qty > 99) return { ok: false, reason: 'max-qty', max: 99 };
    cart.set(id, qty);
    save();
    return { ok: true, reason: 'set', qty };
  }

  const add = (id, n = 1) => setQty(id, (cart.get(id) || 0) + n);
  const qty = id => cart.get(id) || 0;
  const lines = () => [...cart].map(([id, q]) => ({ id, qty: q }));
  const get = id => cat.byId.get(id);
  const categories = () => [...new Set(cat.items.map(i => i.category))].sort();

  function clear() {
    cart.clear();
    save();
  }

  const sorters = {
    name: (a, b) => a.title.localeCompare(b.title),
    'price-asc': (a, b) => a.cents - b.cents,
    'price-desc': (a, b) => b.cents - a.cents,
    stock: (a, b) => b.stock - a.stock,
  };

  function filter({ q = '', category = '', inStock = false, sort = 'name' }) {
    const needle = q.trim().toLowerCase();
    return cat.items
      .filter(i =>
        (!category || i.category === category) &&
        (!inStock || i.stock > 0) &&
        (!needle || (i.title + ' ' + i.summary).toLowerCase().includes(needle)))
      .sort(sorters[sort] || sorters.name);
  }

  // display estimate only; api.php recomputes everything
  function totals() {
    let sub = 0, count = 0;
    for (const [id, q] of cart) {
      sub += cat.byId.get(id).cents * q;
      count += q;
    }
    const ship = !count || sub >= cat.freeOver ? 0 : cat.shipFlat;
    return { subtotalCents: sub, shippingCents: ship, totalCents: sub + ship, count };
  }

  const money = c => (c / 100).toFixed(2) + ' ' + cat.currency;

  async function api(action, extra = {}) {
    let r;
    try {
      r = await fetch('api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, cart: lines(), ...extra }),
      });
    } catch (e) {
      return { ok: false, error: 'network' };
    }
    try {
      return await r.json();
    } catch (e) {
      return { ok: false, error: 'bad-response', status: r.status };
    }
  }

  window.shopLogic = { loadCatalog, categories, filter, get, qty, setQty, add, clear, lines, totals, money, api };
})();
