(function () {
  const STORE = 'shop-cart';
  const LANG_KEY = 'shop-lang';
  const LANGS = ['en', 'nl'];
  const STATUSES = ['in_stock', 'low_stock', 'restock'];
  const VIEWED = 'shop-viewed';
  const SAVED = 'shop-saved';
  const VIEWED_MAX = 8;
  const SAVED_MAX = 20;
  const cart = new Map(); // id -> qty
  let viewed = [];
  let saved = [];
  let cat = { items: [], byId: new Map(), currency: '', shipFlat: 0, freeOver: Infinity };

  const i18n = {
    en: {
      'brand.sub': 'demo store',
      'nav.main': 'main', 'nav.home': 'home', 'nav.catalog': 'catalog', 'nav.cart': 'cart', 'nav.saved': 'saved', 'nav.checkout': 'checkout',
      'lang.label': 'language',
      'home.h1.accent': 'keyboard parts', 'home.h1.rest': ', demo store',
      'home.p1': 'Switches, keycaps, boards, cables and tools. Prices, stock and totals are checked by api.php against products.xml, never by the browser.',
      'home.p2': 'Nothing is charged, shipped or mailed. Checkout ends in a sample receipt and an email preview.',
      'home.browse': 'browse catalog', 'home.checkout': 'go to checkout',
      'home.highlights': 'highlights', 'home.none': 'nothing flagged right now.',
      'home.categories': 'browse by category', 'home.facts': 'store facts',
      'fact.items': 'items', 'fact.categories': 'categories', 'fact.shipping': 'shipping', 'fact.flat': '{price} flat',
      'fact.free': 'free shipping over', 'fact.na': 'n/a', 'fact.totals': 'totals', 'fact.totals.v': 'priced by api.php',
      'fact.payments': 'payments', 'fact.payments.v': 'none, demo only',
      'filter.search': 'search name, sku, tag', 'filter.search.aria': 'search', 'filter.sort': 'sort', 'filter.instock': 'in stock', 'chip.all': 'all',
      'sort.name': 'name', 'sort.price-asc': 'price, low first', 'sort.price-desc': 'price, high first', 'sort.stock': 'most stock',
      'items': '{n} items', 'items.one': '{n} item', 'none.match': 'nothing matches',
      'btn.details': 'details', 'btn.add': 'add', 'btn.add.n': 'add ({n})', 'btn.soldout': 'sold out',
      'btn.save': 'save', 'btn.saved': 'saved', 'btn.close': 'close', 'btn.clear': 'clear', 'btn.remove': 'remove',
      'detail.title': 'detail', 'detail.eta': 'eta',
      'stock.in': '{n} in stock', 'stock.low': 'only {n} left', 'stock.restock': 'restock pending',
      'tag.new': 'new', 'tag.bestseller': 'bestseller', 'tag.limited': 'limited',
      'cat.switches': 'switches', 'cat.keycaps': 'keycaps', 'cat.boards': 'boards', 'cat.cables': 'cables', 'cat.tools': 'tools',
      'cart.title': 'cart', 'cart.empty': 'your cart is empty', 'cart.continue': 'continue shopping', 'cart.proceed': 'proceed to checkout',
      'th.item': 'item', 'th.unit': 'unit', 'th.qty': 'qty', 'th.line': 'line',
      'tot.subtotal': 'subtotal', 'tot.shipping': 'shipping', 'tot.total': 'total',
      'tot.server': 'totals: server', 'tot.local': 'totals: local estimate',
      'rule.flat': 'flat', 'rule.free': 'free',
      'aria.qty': 'qty {title}', 'aria.remove': 'remove {title}',
      'co.title': 'checkout', 'co.note': 'demo only. no payment is taken, nothing ships.', 'co.empty': 'nothing to check out yet',
      'co.back': 'back to cart', 'co.place': 'place demo order', 'co.summary': 'order summary',
      'field.name': 'name', 'field.email': 'email', 'field.address': 'address',
      'saved.title': 'saved', 'saved.items': 'saved items', 'saved.recent': 'recently viewed',
      'saved.none': 'nothing saved yet. use save on any product.', 'saved.recent.none': 'nothing viewed yet.',
      'back.catalog': 'back to catalog',
      'receipt.title': 'receipt {id}', 'receipt.meta': '{at} / demo / est. dispatch {d}', 'receipt.email': 'email preview', 'receipt.raw': 'raw response',
      'receipt.logged': 'mail log entry written', 'receipt.logfail': 'mail log write failed',
      'receipt.kept': 'form values are kept for the next test order.',
      'receipt.copy': 'copy receipt', 'receipt.copyno': 'copy order no.', 'receipt.copymail': 'copy email', 'receipt.copyjson': 'copy json', 'receipt.clear': 'clear receipt',
      'receipt.text.title': 'DEMO RECEIPT {id}', 'receipt.text.footer': 'Demo only: nothing charged, shipped or sent.',
      'copy.done': 'copied: {label}', 'copy.blocked': 'copy blocked by the browser, select the text instead',
      'msg.max': 'max {max}', 'msg.saved.full': 'saved list is full (20)',
      'err.network': 'network error', 'err.bad-response': 'unexpected response from the server',
      'err.unknown-product': 'unknown product', 'err.bad-qty': 'invalid quantity',
    },
    nl: {
      'brand.sub': 'demowinkel',
      'nav.main': 'hoofdmenu', 'nav.home': 'start', 'nav.catalog': 'catalogus', 'nav.cart': 'mand', 'nav.saved': 'bewaard', 'nav.checkout': 'afrekenen',
      'lang.label': 'taal',
      'home.h1.accent': 'toetsenbordonderdelen', 'home.h1.rest': ', demowinkel',
      'home.p1': 'Switches, keycaps, boards, kabels en gereedschap. Prijzen, voorraad en totalen worden door api.php gecontroleerd tegen products.xml, nooit door de browser.',
      'home.p2': 'Er wordt niets afgerekend, verzonden of gemaild. Afrekenen eindigt in een voorbeeldbon en een e-mailvoorbeeld.',
      'home.browse': 'bekijk catalogus', 'home.checkout': 'naar afrekenen',
      'home.highlights': 'uitgelicht', 'home.none': 'op dit moment niets uitgelicht.',
      'home.categories': 'bladeren op categorie', 'home.facts': 'winkelgegevens',
      'fact.items': 'artikelen', 'fact.categories': 'categorieën', 'fact.shipping': 'verzending', 'fact.flat': '{price} vast',
      'fact.free': 'gratis verzending vanaf', 'fact.na': 'n.v.t.', 'fact.totals': 'totalen', 'fact.totals.v': 'berekend door api.php',
      'fact.payments': 'betalingen', 'fact.payments.v': 'geen, alleen demo',
      'filter.search': 'zoek op naam, sku, tag', 'filter.search.aria': 'zoeken', 'filter.sort': 'sorteren', 'filter.instock': 'op voorraad', 'chip.all': 'alles',
      'sort.name': 'naam', 'sort.price-asc': 'prijs, laag eerst', 'sort.price-desc': 'prijs, hoog eerst', 'sort.stock': 'meeste voorraad',
      'items': '{n} artikelen', 'items.one': '{n} artikel', 'none.match': 'niets gevonden',
      'btn.details': 'details', 'btn.add': 'in mand', 'btn.add.n': 'in mand ({n})', 'btn.soldout': 'uitverkocht',
      'btn.save': 'bewaar', 'btn.saved': 'bewaard', 'btn.close': 'sluiten', 'btn.clear': 'wissen', 'btn.remove': 'verwijder',
      'detail.title': 'detail', 'detail.eta': 'levertijd',
      'stock.in': '{n} op voorraad', 'stock.low': 'nog {n} over', 'stock.restock': 'wordt bijgevuld',
      'tag.new': 'nieuw', 'tag.bestseller': 'bestseller', 'tag.limited': 'beperkt',
      'cat.switches': 'switches', 'cat.keycaps': 'keycaps', 'cat.boards': 'boards', 'cat.cables': 'kabels', 'cat.tools': 'gereedschap',
      'cart.title': 'winkelmand', 'cart.empty': 'je winkelmand is leeg', 'cart.continue': 'verder winkelen', 'cart.proceed': 'verder naar afrekenen',
      'th.item': 'artikel', 'th.unit': 'stuk', 'th.qty': 'aantal', 'th.line': 'bedrag',
      'tot.subtotal': 'subtotaal', 'tot.shipping': 'verzending', 'tot.total': 'totaal',
      'tot.server': 'totalen: server', 'tot.local': 'totalen: lokale schatting',
      'rule.flat': 'vast', 'rule.free': 'gratis',
      'aria.qty': 'aantal {title}', 'aria.remove': 'verwijder {title}',
      'co.title': 'afrekenen', 'co.note': 'alleen demo. er wordt niet betaald en niets verzonden.', 'co.empty': 'nog niets om af te rekenen',
      'co.back': 'terug naar mand', 'co.place': 'demobestelling plaatsen', 'co.summary': 'besteloverzicht',
      'field.name': 'naam', 'field.email': 'e-mail', 'field.address': 'adres',
      'saved.title': 'bewaard', 'saved.items': 'bewaarde artikelen', 'saved.recent': 'recent bekeken',
      'saved.none': 'nog niets bewaard. gebruik bewaar bij een product.', 'saved.recent.none': 'nog niets bekeken.',
      'back.catalog': 'terug naar catalogus',
      'receipt.title': 'bon {id}', 'receipt.meta': '{at} / demo / verwachte verzending {d}', 'receipt.email': 'e-mailvoorbeeld', 'receipt.raw': 'ruwe respons',
      'receipt.logged': 'maillogregel geschreven', 'receipt.logfail': 'maillog schrijven mislukt',
      'receipt.kept': 'formuliergegevens blijven bewaard voor de volgende testbestelling.',
      'receipt.copy': 'kopieer bon', 'receipt.copyno': 'kopieer bestelnr.', 'receipt.copymail': 'kopieer e-mail', 'receipt.copyjson': 'kopieer json', 'receipt.clear': 'bon wissen',
      'receipt.text.title': 'DEMOBON {id}', 'receipt.text.footer': 'Alleen demo: niets afgerekend, verzonden of gemaild.',
      'copy.done': 'gekopieerd: {label}', 'copy.blocked': 'kopiëren geblokkeerd door de browser, selecteer de tekst zelf',
      'msg.max': 'max {max}', 'msg.saved.full': 'bewaarlijst is vol (20)',
      'err.network': 'netwerkfout', 'err.bad-response': 'onverwacht antwoord van de server',
      'err.unknown-product': 'onbekend product', 'err.bad-qty': 'ongeldig aantal',
    },
  };

  function initialLang() {
    try {
      const s = localStorage.getItem(LANG_KEY);
      if (LANGS.includes(s)) return s;
    } catch (e) { /* storage blocked: fall back to the browser language */ }
    return /^nl\b/i.test(navigator.language || '') ? 'nl' : 'en';
  }

  let lang = initialLang();

  const pick = k => i18n[lang][k] ?? i18n.en[k];

  // {name} placeholders; key.one is used when vars.n === 1 and a singular form exists
  function t(key, vars = {}) {
    const s = (vars.n === 1 && pick(key + '.one')) || pick(key) || key;
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }

  function setLang(l) {
    if (!LANGS.includes(l)) return { ok: false, reason: 'bad-lang' };
    lang = l;
    try { localStorage.setItem(LANG_KEY, l); }
    catch (e) { /* storage blocked: language lasts until reload */ }
    return { ok: true, reason: 'set', lang };
  }

  const getLang = () => lang;

  // translated label for a shared value (category, tag); unknown values show as written
  const label = (prefix, v) => pick(prefix + '.' + String(v).toLowerCase()) ?? v;

  const cents = s => Math.round(parseFloat(s) * 100);

  function loadCatalog(xml) {
    const root = xml.documentElement;
    const field = (p, tag) => (p.getElementsByTagName(tag)[0]?.textContent ?? '').trim();
    // <tag> or <tag lang="nl">: one entry per language, English when no lang attribute
    const loc = (p, tag) => {
      const out = {};
      for (const n of p.getElementsByTagName(tag)) {
        const l = n.getAttribute('lang') || 'en';
        if (LANGS.includes(l)) out[l] = n.textContent.trim();
      }
      return out;
    };
    const items = [];
    for (const p of xml.getElementsByTagName('product')) {
      const status = field(p, 'status');
      const it = {
        id: p.getAttribute('id') || '',
        sku: field(p, 'sku'),
        cents: cents(field(p, 'price')),
        status,
        // restock means not purchasable, same rule as api.php
        stock: status === 'restock' ? 0 : parseInt(field(p, 'stock'), 10),
        category: field(p, 'category'),
        tag: field(p, 'tag'), // shared across languages
        loc: { title: loc(p, 'title'), summary: loc(p, 'summary'), eta: loc(p, 'eta') },
        specs: [...p.getElementsByTagName('spec')].map(s => ({ name: s.getAttribute('name') || '', value: s.textContent.trim() })),
      };
      it.title = it.loc.title.en || '';
      it.summary = it.loc.summary.en || '';
      it.eta = it.loc.eta.en || '';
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

  // current-language text with English fallback
  const text = (it, f) => it.loc[f][lang] || it.loc[f].en || '';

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
    name: (a, b) => text(a, 'title').localeCompare(text(b, 'title'), lang),
    'price-asc': (a, b) => a.cents - b.cents,
    'price-desc': (a, b) => b.cents - a.cents,
    stock: (a, b) => b.stock - a.stock,
  };

  // search matches the shown language, the English text, the sku and both tag spellings
  function filter({ q = '', category = '', inStock = false, sort = 'name' }) {
    const needle = q.trim().toLowerCase();
    const hay = i => [text(i, 'title'), i.title, text(i, 'summary'), i.sku, i.tag, label('tag', i.tag)].join(' ').toLowerCase();
    return cat.items
      .filter(i => (!category || i.category === category) && (!inStock || i.stock > 0) && (!needle || hay(i).includes(needle)))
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

  const info = () => ({
    items: cat.items.length,
    categories: new Set(cat.items.map(i => i.category)).size,
    shipFlat: cat.shipFlat,
    freeOver: cat.freeOver,
  });

  // non-breaking space keeps "24.00 EUR" on one line; Dutch uses a decimal comma
  const money = c => {
    const n = (c / 100).toFixed(2);
    return (lang === 'nl' ? n.replace('.', ',') : n) + '\u00a0' + cat.currency;
  };

  function statusText(it) {
    if (!it.stock) return t('stock.restock');
    return it.status === 'low_stock' ? t('stock.low', { n: it.stock }) : t('stock.in', { n: it.stock });
  }

  async function api(action, extra = {}) {
    let r;
    try {
      r = await fetch('api.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, lang, cart: lines(), ...extra }),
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
    t, setLang, getLang, langs: LANGS, text, label,
  };
})();
