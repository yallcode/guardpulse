(function () {
  const STORE = 'shop-cart';
  const STATUSES = ['in_stock', 'low_stock', 'restock'];
  const VIEWED = 'shop-viewed';
  const SAVED = 'shop-saved';
  const VIEWED_MAX = 8;
  const SAVED_MAX = 20;
  const cart = new Map(); // id -> qty
  let viewed = [];
  let saved = [];
  let cat = { items: [], byId: new Map(), currency: '', shipFlat: 0, freeOver: Infinity };

  const cents = s => Math.round(parseFloat(s) * 100);

  function loadCatalog(xml) {
    const root = xml.documentElement;
    const field = (p, tag) => (p.getElementsByTagName(tag)[0]?.textContent ?? '').trim();
    const items = [];
    for (const p of xml.getElementsByTagName('product')) {
      const status = field(p, 'status');
      const it = {
        id: p.getAttribute('id') || '',
        sku: field(p, 'sku'),
        title: field(p, 'title'),
        cents: cents(field(p, 'price')),
        status,
        // restock means not purchasable, same rule as api.php
        stock: status === 'restock' ? 0 : parseInt(field(p, 'stock'), 10),
        category: field(p, 'category'),
        summary: field(p, 'summary'),
        tag: field(p, 'tag'), // optional, display only
        eta: field(p, 'eta'), // optional, display only
        specs: [...p.getElementsByTagName('spec')].map(s => ({ name: s.getAttribute('name') || '', value: s.textContent.trim() })),
      };
      if (!it.id || !it.sku || !it.title || !(it.cents >= 0) || !(it.stock >= 0) || !STATUSES.includes(status)) {
        return { ok: false, reason: 'bad-product', id: it.id };
      }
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
    viewed = readList(VIEWED);
    saved = readList(SAVED);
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

  function readList(key) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(v) ? v.filter(id => cat.byId.has(id)) : [];
    } catch (e) {
      return [];
    }
  }

  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list)); }
    catch (e) { /* storage blocked: list lasts until reload */ }
  }

  function markViewed(id) {
    if (!cat.byId.has(id)) return;
    viewed = [id, ...viewed.filter(x => x !== id)].slice(0, VIEWED_MAX);
    writeList(VIEWED, viewed);
  }

  function clearViewed() {
    viewed = [];
    writeList(VIEWED, viewed);
  }

  function toggleSaved(id) {
    if (!cat.byId.has(id)) return { ok: false, reason: 'unknown-product' };
    const on = saved.includes(id);
    if (!on && saved.length >= SAVED_MAX) return { ok: false, reason: 'limit' };
    saved = on ? saved.filter(x => x !== id) : [...saved, id];
    writeList(SAVED, saved);
    return { ok: true, reason: on ? 'unsaved' : 'saved' };
  }

  const isSaved = id => saved.includes(id);
  const recent = () => viewed.map(id => cat.byId.get(id));
  const savedItems = () => saved.map(id => cat.byId.get(id));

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
        (!needle || (i.title + ' ' + i.summary + ' ' + i.sku + ' ' + i.tag).toLowerCase().includes(needle)))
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

  // non-breaking space keeps "24.00 EUR" on one line
  const info = () => ({
    items: cat.items.length,
    categories: new Set(cat.items.map(i => i.category)).size,
    shipFlat: cat.shipFlat,
    freeOver: cat.freeOver,
  });

  const money = c => (c / 100).toFixed(2) + '\u00a0' + cat.currency;

  function statusText(it) {
    if (!it.stock) return 'restock pending';
    return it.status === 'low_stock' ? `only ${it.stock} left` : `${it.stock} in stock`;
  }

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

  window.shopLogic = {
    loadCatalog, categories, filter, get, qty, setQty, add, clear, lines, totals, money, statusText, api,
    markViewed, clearViewed, recent, toggleSaved, isSaved, savedItems, info,
  };
})();
