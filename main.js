(function () {
  const L = window.shopLogic;
  const XHTML = 'http://www.w3.org/1999/xhtml';
  const isXml = document.contentType === 'application/xhtml+xml';
  const ROUTES = ['home', 'catalog', 'cart', 'checkout', 'saved'];
  const NAV_ORDER = ['home', 'catalog', 'cart', 'saved', 'checkout'];

  function el(tag, attrs, ...kids) {
    // createElement in an XML doc gives null-namespace elements that won't render as HTML
    const n = isXml ? document.createElementNS(XHTML, tag) : document.createElement(tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    n.append(...kids);
    return n;
  }

  function headRow(labels, numCols = []) {
    return el('tr', {}, ...labels.map((h, i) => el('th', numCols.includes(i) ? { class: 'num' } : {}, h)));
  }

  function explain(r) {
    if (r.error === 'rate-limited') return `rate limited, retry in ${Math.ceil(r.retryAfterMs / 1000)}s`;
    if (r.error === 'insufficient-stock') return `${r.id}: only ${r.available} in stock`;
    return [r.error, r.field, r.id].filter(Boolean).join(': ');
  }

  function cartMsg(r) {
    return r.reason === 'stock' || r.reason === 'max-qty' ? `max ${r.max}` : r.reason;
  }

  const statClass = it => (!it.stock ? 'out' : it.status === 'low_stock' ? 'low' : 'ok');
  const plain = s => s.replace(/\u00a0/g, ' '); // copied text shouldn't carry nbsp
  const tagBadge = it => el('span', { class: 'tag tag-' + it.tag.toLowerCase().replace(/[^a-z0-9]+/g, '-') }, it.tag);
  const tagEta = it => [it.tag && tagBadge(it), it.eta && el('span', { class: 'sub' }, it.eta)].filter(Boolean);
  const route = () => {
    const h = location.hash.slice(1);
    return ROUTES.includes(h) ? h : 'home';
  };

  function receiptText(o) {
    const row = (a, b) => a.padEnd(42) + plain(b).padStart(12);
    return [
      `DEMO RECEIPT ${o.id}`,
      o.createdAt,
      '',
      ...o.lines.map(l => row(`${l.qty} x ${l.title} [${l.sku}]`, L.money(l.lineCents))),
      '',
      row('subtotal', L.money(o.subtotalCents)),
      row(`shipping (${o.shipRule})`, L.money(o.shippingCents)),
      row('total', L.money(o.totalCents)),
      '',
      'Demo only: nothing charged, shipped or sent.',
    ].join('\n');
  }

  async function boot() {
    const app = document.getElementById('app');
    const fatal = text => app.append(el('p', { class: 'msg err' }, text));

    let xml;
    try {
      const resp = await fetch('products.xml');
      if (!resp.ok) return fatal('products.xml: HTTP ' + resp.status);
      xml = new DOMParser().parseFromString(await resp.text(), 'application/xml');
    } catch (e) {
      return fatal('products.xml: ' + e.message);
    }
    if (xml.querySelector('parsererror')) return fatal('products.xml: parse error');
    const loaded = L.loadCatalog(xml);
    if (!loaded.ok) return fatal(`products.xml: ${loaded.reason}${loaded.id ? ' (' + loaded.id + ')' : ''}`);

    const view = { q: '', category: '', inStock: false, sort: 'name' };
    const cust = { name: '', email: '', address: '' }; // survives re-renders so a repeat test order is quick
    let sel = ''; // product id open in the catalog detail panel
    let receipt = null; // last checkout response, shown on #checkout until cleared
    let current = '';
    let ui = {}; // refs for the page currently mounted

    const page = el('main', { class: 'page' });
    const navLinks = {};
    for (const r of NAV_ORDER) navLinks[r] = el('a', { href: '#' + r });
    const navLabel = {
      home: () => 'home',
      catalog: () => 'catalog',
      cart: () => `cart (${L.totals().count})`,
      saved: () => `saved (${L.savedItems().length})`,
      checkout: () => 'checkout',
    };

    // catalog controls are built once and re-mounted whenever #catalog renders
    const search = el('input', { type: 'text', placeholder: 'search name, sku, tag', 'aria-label': 'search' });
    const sort = el('select', { 'aria-label': 'sort' },
      ...[['name', 'name'], ['price-asc', 'price, low first'], ['price-desc', 'price, high first'], ['stock', 'most stock']]
        .map(([v, t]) => el('option', { value: v }, t)));
    const inStock = el('input', { type: 'checkbox' });
    const chips = el('div', { class: 'chips' });
    const found = el('span', { class: 'sub' });
    const grid = el('div', { class: 'grid' });
    const detail = el('section', { id: 'detail', class: 'detail', hidden: 'hidden' });

    function say(text, bad) {
      if (!ui.msg) return;
      ui.msg.textContent = text;
      ui.msg.setAttribute('class', bad ? 'msg err' : 'msg');
    }

    function go(r) {
      if (route() === r) render(); // same hash fires no hashchange
      else location.hash = r;
    }

    function navBtn(label, r, primary) {
      const b = el('button', { type: 'button', class: primary ? 'primary' : '' }, label);
      b.addEventListener('click', () => go(r));
      return b;
    }

    function renderNav() {
      for (const r of NAV_ORDER) {
        const a = navLinks[r];
        a.textContent = navLabel[r]();
        a.setAttribute('class', r === current ? 'on' : '');
        if (r === current) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    }

    // catalog keeps the search box focused, so it redraws in parts; other pages are cheap to rebuild
    function refresh() {
      if (current === 'catalog') {
        renderNav();
        renderChips();
        renderProducts();
        renderDetail();
      } else {
        render();
      }
    }

    function select(id) {
      sel = id;
      L.markViewed(id);
      if (current !== 'catalog') return go('catalog');
      refresh();
      if (matchMedia('(max-width: 900px)').matches) detail.scrollIntoView({ block: 'nearest' });
    }

    function addButton(it) {
      const inCart = L.qty(it.id);
      const b = el('button', { type: 'button', class: 'primary' }, !it.stock ? 'sold out' : inCart ? `add (${inCart})` : 'add');
      b.disabled = inCart >= it.stock;
      b.addEventListener('click', () => {
        const r = L.add(it.id);
        refresh();
        say(r.ok ? '' : cartMsg(r), !r.ok);
      });
      return b;
    }

    function saveButton(it) {
      const on = L.isSaved(it.id);
      const b = el('button', { type: 'button', 'aria-pressed': String(on) }, on ? 'saved' : 'save');
      b.addEventListener('click', () => {
        const r = L.toggleSaved(it.id);
        refresh();
        say(r.ok ? '' : r.reason === 'limit' ? 'saved list is full (20)' : r.reason, !r.ok);
      });
      return b;
    }

    function cardEl(it) {
      const title = el('button', { type: 'button', class: 'link' }, it.title);
      title.addEventListener('click', () => select(it.id));
      const info = el('button', { type: 'button' }, 'details');
      info.addEventListener('click', () => select(it.id));
      return el('article', { class: ['card', !it.stock && 'out', sel === it.id && 'sel'].filter(Boolean).join(' '), 'data-cat': it.category },
        el('div', { class: 'meta' }, el('span', {}, it.sku), el('span', {}, it.category)),
        el('h3', {}, title),
        el('p', { class: 'sum' }, it.summary),
        el('p', { class: 'specs' }, it.specs.slice(0, 2).map(s => `${s.name} ${s.value}`).join(' / ')),
        ...(it.tag || it.eta ? [el('p', { class: 'note' }, ...tagEta(it))] : []),
        el('div', { class: 'foot' },
          el('span', { class: 'price' }, L.money(it.cents)),
          el('span', { class: 'stat ' + statClass(it) }, L.statusText(it))),
        el('div', { class: 'acts' }, info, addButton(it), saveButton(it)));
    }

    function renderChips() {
      chips.textContent = '';
      for (const c of ['', ...L.categories()]) {
        const on = view.category === c;
        const b = el('button', { type: 'button', class: on ? 'chip on' : 'chip', 'aria-pressed': String(on), ...(c ? { 'data-cat': c } : {}) },
          `${c || 'all'} ${L.filter({ category: c }).length}`);
        b.addEventListener('click', () => {
          view.category = c;
          renderChips();
          renderProducts();
        });
        chips.append(b);
      }
    }

    function renderProducts() {
      const list = L.filter(view);
      found.textContent = `${list.length} items`;
      grid.textContent = '';
      if (!list.length) grid.append(el('p', { class: 'sub' }, 'nothing matches'));
      grid.append(...list.map(cardEl));
    }

    function renderDetail() {
      detail.hidden = !sel;
      if (ui.body) ui.body.setAttribute('class', sel ? 'catalog-body split' : 'catalog-body');
      detail.textContent = '';
      if (!sel) return;
      const it = L.get(sel);
      detail.setAttribute('data-cat', it.category);
      const close = el('button', { type: 'button' }, 'close');
      close.addEventListener('click', () => {
        sel = '';
        refresh();
      });
      const rows = it.specs.map(s => [s.name, s.value]);
      if (it.eta) rows.push(['eta', it.eta]);
      detail.append(
        el('div', { class: 'row' }, el('h2', {}, 'detail'), close),
        el('h3', {}, it.title),
        el('div', { class: 'meta' }, el('span', {}, it.sku), el('span', {}, it.category)),
        ...(it.tag ? [el('p', { class: 'note' }, tagBadge(it))] : []),
        el('p', { class: 'sum' }, it.summary),
        el('table', {}, el('tbody', {}, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v))))),
        el('div', { class: 'foot' },
          el('span', { class: 'price' }, L.money(it.cents)),
          el('span', { class: 'stat ' + statClass(it) }, L.statusText(it))),
        el('div', { class: 'acts' }, addButton(it), saveButton(it)));
    }

    let quoteSeq = 0;
    let quoteTimer;

    function setTotals(t, source) {
      ui.sub.textContent = L.money(t.subtotalCents);
      ui.ship.textContent = L.money(t.shippingCents);
      ui.tot.textContent = L.money(t.totalCents);
      ui.src.textContent = 'totals: ' + source;
    }

    function queueQuote() {
      clearTimeout(quoteTimer);
      const seq = ++quoteSeq;
      if (!L.totals().count || !ui.sub) return;
      quoteTimer = setTimeout(async () => {
        const r = await L.api('quote');
        if (seq !== quoteSeq || !ui.sub) return; // cart or page changed while waiting
        if (!r.ok) return say(explain(r), true);
        setTotals(r, 'server');
      }, 250);
    }

    function totalsFoot(cols) {
      ui.sub = el('td', { class: 'num' });
      ui.ship = el('td', { class: 'num' });
      ui.tot = el('td', { class: 'num' });
      ui.src = el('p', { class: 'sub' });
      const row = (label, cell) => el('tr', {}, el('td', { colspan: String(cols - 1) }, label), cell);
      return el('tfoot', {}, row('subtotal', ui.sub), row('shipping', ui.ship), row('total', ui.tot));
    }

    function emptyState(text) {
      return el('div', {}, el('p', {}, text), el('div', { class: 'acts' }, navBtn('back to catalog', 'catalog', true)));
    }

    function homeView() {
      const info = L.info();
      const picks = L.filter({}).filter(i => i.tag || i.status === 'low_stock').slice(0, 4);
      const toCategory = c => {
        const b = el('button', { type: 'button', class: 'chip', ...(c ? { 'data-cat': c } : {}) }, `${c || 'all'} ${L.filter({ category: c }).length}`);
        b.addEventListener('click', () => {
          view.category = c;
          go('catalog');
        });
        return b;
      };
      const facts = [
        ['items', String(info.items)],
        ['categories', String(info.categories)],
        ['shipping', L.money(info.shipFlat) + ' flat'],
        ['free shipping over', Number.isFinite(info.freeOver) ? L.money(info.freeOver) : 'n/a'],
        ['totals', 'priced by api.php'],
        ['payments', 'none, demo only'],
      ];
      page.append(el('div', { class: 'content' },
        el('section', { class: 'intro' },
          el('h1', {}, el('span', { class: 'accent' }, 'keyboard parts'), ', demo store'),
          el('p', {}, 'Switches, keycaps, boards, cables and tools. Prices, stock and totals are checked by api.php against products.xml, never by the browser.'),
          el('p', { class: 'sub' }, 'Nothing is charged, shipped or mailed. Checkout ends in a sample receipt and an email preview.'),
          el('div', { class: 'acts' }, navBtn('browse catalog', 'catalog', true), navBtn('go to checkout', 'checkout'))),
        ui.msg,
        el('h2', {}, 'highlights'),
        picks.length ? el('div', { class: 'grid' }, ...picks.map(cardEl)) : el('p', { class: 'sub' }, 'nothing flagged right now.'),
        el('h2', {}, 'browse by category'),
        el('div', { class: 'chips' }, toCategory(''), ...L.categories().map(toCategory)),
        el('h2', {}, 'store facts'),
        el('table', { class: 'facts' }, el('tbody', {}, ...facts.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))))));
    }

    function catalogView() {
      search.value = view.q;
      sort.value = view.sort;
      inStock.checked = view.inStock;
      ui.body = el('div', { class: 'catalog-body' }, detail, el('section', { id: 'catalog' }, grid));
      page.append(
        el('div', { class: 'bar' },
          chips,
          el('div', { class: 'ctl' }, search, sort, el('label', {}, inStock, ' in stock'), found)),
        el('div', { class: 'content' }, ui.msg, ui.body));
      renderChips();
      renderProducts();
      renderDetail();
    }

    function cartView() {
      const wrap = el('div', { class: 'content narrow' }, el('h1', {}, 'cart'));
      const lines = L.lines();
      if (!lines.length) {
        wrap.append(emptyState('your cart is empty'));
      } else {
        const body = el('tbody', {}, ...lines.map(({ id, qty }) => {
          const it = L.get(id);
          const n = el('input', {
            type: 'number', min: '1', max: String(Math.min(it.stock, 99)),
            value: String(qty), 'aria-label': 'qty ' + it.title,
          });
          n.addEventListener('change', () => {
            const r = L.setQty(id, parseInt(n.value, 10));
            refresh();
            say(r.ok ? '' : cartMsg(r), !r.ok);
          });
          const rm = el('button', { type: 'button', 'aria-label': 'remove ' + it.title }, 'remove');
          rm.addEventListener('click', () => {
            L.setQty(id, 0);
            refresh();
          });
          return el('tr', {},
            el('td', {}, el('div', {}, it.title), el('div', { class: 'sub' }, it.sku)),
            el('td', { class: 'num' }, L.money(it.cents)),
            el('td', {}, n),
            el('td', { class: 'num' }, L.money(it.cents * qty)),
            el('td', {}, rm));
        }));
        wrap.append(
          el('table', {}, el('thead', {}, headRow(['item', 'unit', 'qty', 'line', ''], [1, 3])), body, totalsFoot(5)),
          ui.src,
          ui.msg,
          el('div', { class: 'nav-acts' }, navBtn('continue shopping', 'catalog'), navBtn('proceed to checkout', 'checkout', true)));
        setTotals(L.totals(), 'local estimate');
      }
      page.append(wrap);
    }

    function copyBtn(label, text, status) {
      const b = el('button', { type: 'button' }, label);
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(text);
          status.setAttribute('class', 'sub');
          status.textContent = 'copied: ' + label;
        } catch (e) {
          status.setAttribute('class', 'sub err');
          status.textContent = 'copy blocked by the browser, select the text instead';
        }
      });
      return b;
    }

    function receiptPanel(r) {
      const o = r.order;
      const m = r.email;
      const mail = `From: ${m.from}\nTo: ${m.to}\nDate: ${m.date}\nSubject: ${m.subject}\nMessage-ID: ${m.messageId}\n\n${m.body}`;
      const json = JSON.stringify(r, null, 2);
      const copied = el('span', { class: 'sub' });
      const clearBtn = el('button', { type: 'button' }, 'clear receipt');
      clearBtn.addEventListener('click', () => {
        receipt = null;
        render();
        page.querySelector('input[name=name]')?.focus();
      });
      const sumRow = (label, v) => el('tr', {}, el('td', { colspan: '2' }, label), el('td', { class: 'num' }, v));
      return el('section', { class: 'receipt' },
        el('div', { class: 'row' }, el('h2', {}, 'receipt ' + o.id), clearBtn),
        el('p', { class: 'sub' }, `${o.createdAt} / demo / est. dispatch ${o.estDispatch}`),
        el('table', {},
          el('thead', {}, headRow(['item', 'qty', 'line'], [2])),
          el('tbody', {}, ...o.lines.map(l => el('tr', {},
            el('td', {}, el('div', {}, l.title), el('div', { class: 'sub' }, l.sku)),
            el('td', {}, String(l.qty)),
            el('td', { class: 'num' }, L.money(l.lineCents))))),
          el('tfoot', {},
            sumRow('subtotal', L.money(o.subtotalCents)),
            sumRow(`shipping (${o.shipRule})`, L.money(o.shippingCents)),
            sumRow('total', L.money(o.totalCents)))),
        el('div', { class: 'acts' }, copyBtn('copy receipt', receiptText(o), copied), copyBtn('copy order no.', o.id, copied)),
        el('h2', {}, 'email preview'),
        el('pre', {}, mail),
        el('div', { class: 'acts' }, copyBtn('copy email', mail, copied), copyBtn('copy json', json, copied)),
        copied,
        el('details', {}, el('summary', {}, 'raw response'), el('pre', {}, json)),
        el('p', { class: 'sub' }, (r.logged ? 'mail log entry written' : 'mail log write failed') + '. form values are kept for the next test order.'),
        el('div', { class: 'nav-acts' }, navBtn('back to catalog', 'catalog', true)));
    }

    function checkoutView() {
      const wrap = el('div', { class: 'content narrow' },
        el('h1', {}, 'checkout'),
        el('p', { class: 'sub' }, 'demo only. no payment is taken, nothing ships.'));
      const lines = L.lines();
      if (receipt) {
        wrap.append(receiptPanel(receipt));
      } else if (!lines.length) {
        wrap.append(emptyState('nothing to check out yet'));
      } else {
        const field = (label, key, attrs) => {
          const i = el('input', { type: key === 'email' ? 'email' : 'text', name: key, required: 'required', ...attrs });
          i.value = cust[key];
          i.addEventListener('input', () => { cust[key] = i.value; });
          return el('label', {}, label, i);
        };
        const submit = el('button', { type: 'submit', class: 'primary' }, 'place demo order');
        const form = el('form', {},
          field('name', 'name', { autocomplete: 'name', maxlength: '80' }),
          field('email', 'email', { autocomplete: 'email', maxlength: '120' }),
          field('address', 'address', { autocomplete: 'street-address', maxlength: '200' }),
          ui.msg,
          el('div', { class: 'nav-acts' }, navBtn('back to cart', 'cart'), submit));
        form.addEventListener('submit', async ev => {
          ev.preventDefault();
          submit.disabled = true;
          const r = await L.api('checkout', { customer: { ...cust } });
          if (!r.ok) {
            submit.disabled = false;
            say(explain(r), true);
            return;
          }
          receipt = r;
          L.clear();
          render();
        });
        const summary = el('section', { class: 'summary' },
          el('h2', {}, 'order summary'),
          el('table', {},
            el('tbody', {}, ...lines.map(({ id, qty }) => {
              const it = L.get(id);
              return el('tr', {}, el('td', {}, `${qty} x ${it.title}`), el('td', { class: 'num' }, L.money(it.cents * qty)));
            })),
            totalsFoot(2)),
          ui.src);
        wrap.append(el('div', { class: 'cols2' }, form, summary));
        setTotals(L.totals(), 'local estimate');
      }
      page.append(wrap);
    }

    function savedView() {
      const saved = L.savedItems();
      const recent = L.recent();
      const clr = el('button', { type: 'button' }, 'clear');
      clr.addEventListener('click', () => {
        L.clearViewed();
        render();
      });
      const section = (title, list, none, extra) => el('section', {},
        el('div', { class: 'row' }, el('h2', {}, `${title} (${list.length})`), ...extra),
        list.length ? el('div', { class: 'grid' }, ...list.map(cardEl)) : el('p', { class: 'sub' }, none));
      page.append(el('div', { class: 'content' },
        el('h1', {}, 'saved'),
        ui.msg,
        section('saved items', saved, 'nothing saved yet. use save on any product.', []),
        section('recently viewed', recent, 'nothing viewed yet.', recent.length ? [clr] : []),
        el('div', { class: 'nav-acts' }, navBtn('back to catalog', 'catalog', true))));
    }

    const views = { home: homeView, catalog: catalogView, cart: cartView, checkout: checkoutView, saved: savedView };

    function render() {
      const prev = current;
      current = route();
      ui = { msg: el('p', { class: 'msg' }) };
      page.textContent = '';
      views[current]();
      renderNav();
      document.title = 'shop / ' + current;
      if (prev !== current) window.scrollTo(0, 0);
      if (current === 'cart' || current === 'checkout') queueQuote();
    }

    search.addEventListener('input', () => { view.q = search.value; renderProducts(); });
    sort.addEventListener('change', () => { view.sort = sort.value; renderProducts(); });
    inStock.addEventListener('change', () => { view.inStock = inStock.checked; renderProducts(); });
    window.addEventListener('hashchange', render);

    app.append(
      el('header', { class: 'top' },
        el('a', { class: 'brand', href: '#home' }, 'shop', el('span', { class: 'sub' }, ' demo store')),
        el('nav', { 'aria-label': 'main' }, ...NAV_ORDER.map(r => navLinks[r]))),
      page);
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
