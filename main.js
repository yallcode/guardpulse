(function () {
  const L = window.shopLogic;
  const t = L.t;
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

  // api.php sends a ready-made message in the requested language; client-side failures use the dictionary
  function explain(r) {
    if (r.message) return r.message;
    if (r.error === 'network' || r.error === 'bad-response') return t('err.' + r.error);
    return [r.error, r.field, r.id].filter(Boolean).join(': ');
  }

  function cartMsg(r) {
    return r.reason === 'stock' || r.reason === 'max-qty' ? t('msg.max', { max: r.max }) : t('err.' + r.reason);
  }

  const statClass = it => (!it.stock ? 'out' : it.status === 'low_stock' ? 'low' : 'ok');
  const plain = s => s.replace(/\u00a0/g, ' '); // copied text shouldn't carry nbsp
  const name = it => L.text(it, 'title');
  const tagBadge = it => el('span', { class: 'tag tag-' + it.tag.toLowerCase().replace(/[^a-z0-9]+/g, '-') }, L.label('tag', it.tag));
  const tagEta = it => [it.tag && tagBadge(it), L.text(it, 'eta') && el('span', { class: 'sub' }, L.text(it, 'eta'))].filter(Boolean);
  const route = () => {
    const h = location.hash.slice(1);
    return ROUTES.includes(h) ? h : 'home';
  };

  // receipt lines show the catalog's current-language title, falling back to what the server sent
  const lineTitle = l => {
    const it = L.get(l.id);
    return it ? name(it) : l.title;
  };

  function receiptText(o) {
    const row = (a, b) => a.padEnd(42) + plain(b).padStart(12);
    return [
      t('receipt.text.title', { id: o.id }),
      o.createdAt,
      '',
      ...o.lines.map(l => row(`${l.qty} x ${lineTitle(l)} [${l.sku}]`, L.money(l.lineCents))),
      '',
      row(t('tot.subtotal'), L.money(o.subtotalCents)),
      row(`${t('tot.shipping')} (${t('rule.' + o.shipRule)})`, L.money(o.shippingCents)),
      row(t('tot.total'), L.money(o.totalCents)),
      '',
      t('receipt.text.footer'),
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
      home: () => t('nav.home'),
      catalog: () => t('nav.catalog'),
      cart: () => `${t('nav.cart')} (${L.totals().count})`,
      saved: () => `${t('nav.saved')} (${L.savedItems().length})`,
      checkout: () => t('nav.checkout'),
    };
    const brandSub = el('span', { class: 'sub' });
    const nav = el('nav', {}, ...NAV_ORDER.map(r => navLinks[r]));

    const langBtns = {};
    const langBox = el('div', { class: 'lang', role: 'group' });
    L.langs.forEach((l, i) => {
      // .link keeps these out of the generic button hover/active rules
      langBtns[l] = el('button', { type: 'button', class: 'link lang-btn' }, l.toUpperCase());
      langBtns[l].addEventListener('click', () => switchLang(l));
      if (i) langBox.append(el('span', { class: 'lang-sep', 'aria-hidden': 'true' }, '/'));
      langBox.append(langBtns[l]);
    });

    // catalog controls are built once and re-mounted whenever #catalog renders
    const search = el('input', { type: 'text' });
    const sort = el('select', {});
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

    // nav labels, brand, switcher state and <html lang> follow the current language
    function renderChrome() {
      const cur = L.getLang();
      document.documentElement.setAttribute('lang', cur);
      brandSub.textContent = ' ' + t('brand.sub');
      nav.setAttribute('aria-label', t('nav.main'));
      langBox.setAttribute('aria-label', t('lang.label'));
      for (const r of NAV_ORDER) {
        const a = navLinks[r];
        a.textContent = navLabel[r]();
        a.setAttribute('class', r === current ? 'on' : '');
        if (r === current) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
      for (const l of L.langs) {
        langBtns[l].setAttribute('class', 'link lang-btn' + (l === cur ? ' on' : ''));
        langBtns[l].setAttribute('aria-pressed', String(l === cur));
      }
    }

    // route, cart, receipt and form values live outside the DOM, so a rebuild keeps them
    function switchLang(l) {
      if (l === L.getLang()) return;
      L.setLang(l);
      render();
    }

    // catalog keeps the search box focused, so it redraws in parts; other pages are cheap to rebuild
    function refresh() {
      if (current === 'catalog') {
        renderChrome();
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
      const b = el('button', { type: 'button', class: 'primary' },
        !it.stock ? t('btn.soldout') : inCart ? t('btn.add.n', { n: inCart }) : t('btn.add'));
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
      const b = el('button', { type: 'button', 'aria-pressed': String(on) }, on ? t('btn.saved') : t('btn.save'));
      b.addEventListener('click', () => {
        const r = L.toggleSaved(it.id);
        refresh();
        say(r.ok ? '' : r.reason === 'limit' ? t('msg.saved.full') : t('err.' + r.reason), !r.ok);
      });
      return b;
    }

    function cardEl(it) {
      const title = el('button', { type: 'button', class: 'link' }, name(it));
      title.addEventListener('click', () => select(it.id));
      const info = el('button', { type: 'button' }, t('btn.details'));
      info.addEventListener('click', () => select(it.id));
      return el('article', { class: ['card', !it.stock && 'out', sel === it.id && 'sel'].filter(Boolean).join(' '), 'data-cat': it.category },
        el('div', { class: 'meta' }, el('span', {}, it.sku), el('span', {}, L.label('cat', it.category))),
        el('h3', {}, title),
        el('p', { class: 'sum' }, L.text(it, 'summary')),
        el('p', { class: 'specs' }, it.specs.slice(0, 2).map(s => `${s.name} ${s.value}`).join(' / ')),
        ...(it.tag || L.text(it, 'eta') ? [el('p', { class: 'note' }, ...tagEta(it))] : []),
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
          `${c ? L.label('cat', c) : t('chip.all')} ${L.filter({ category: c }).length}`);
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
      found.textContent = t('items', { n: list.length });
      grid.textContent = '';
      if (!list.length) grid.append(el('p', { class: 'sub' }, t('none.match')));
      grid.append(...list.map(cardEl));
    }

    function renderDetail() {
      detail.hidden = !sel;
      if (ui.body) ui.body.setAttribute('class', sel ? 'catalog-body split' : 'catalog-body');
      detail.textContent = '';
      if (!sel) return;
      const it = L.get(sel);
      detail.setAttribute('data-cat', it.category);
      const close = el('button', { type: 'button' }, t('btn.close'));
      close.addEventListener('click', () => {
        sel = '';
        refresh();
      });
      const rows = it.specs.map(s => [s.name, s.value]);
      if (L.text(it, 'eta')) rows.push([t('detail.eta'), L.text(it, 'eta')]);
      detail.append(
        el('div', { class: 'row' }, el('h2', {}, t('detail.title')), close),
        el('h3', {}, name(it)),
        el('div', { class: 'meta' }, el('span', {}, it.sku), el('span', {}, L.label('cat', it.category))),
        ...(it.tag ? [el('p', { class: 'note' }, tagBadge(it))] : []),
        el('p', { class: 'sum' }, L.text(it, 'summary')),
        el('table', {}, el('tbody', {}, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v))))),
        el('div', { class: 'foot' },
          el('span', { class: 'price' }, L.money(it.cents)),
          el('span', { class: 'stat ' + statClass(it) }, L.statusText(it))),
        el('div', { class: 'acts' }, addButton(it), saveButton(it)));
    }

    let quoteSeq = 0;
    let quoteTimer;

    function setTotals(x, source) {
      ui.sub.textContent = L.money(x.subtotalCents);
      ui.ship.textContent = L.money(x.shippingCents);
      ui.tot.textContent = L.money(x.totalCents);
      ui.src.textContent = t(source);
    }

    function queueQuote() {
      clearTimeout(quoteTimer);
      const seq = ++quoteSeq;
      if (!L.totals().count || !ui.sub) return;
      quoteTimer = setTimeout(async () => {
        const r = await L.api('quote');
        if (seq !== quoteSeq || !ui.sub) return; // cart, page or language changed while waiting
        if (!r.ok) return say(explain(r), true);
        setTotals(r, 'tot.server');
      }, 250);
    }

    function totalsFoot(cols) {
      ui.sub = el('td', { class: 'num' });
      ui.ship = el('td', { class: 'num' });
      ui.tot = el('td', { class: 'num' });
      ui.src = el('p', { class: 'sub' });
      const row = (label, cell) => el('tr', {}, el('td', { colspan: String(cols - 1) }, label), cell);
      return el('tfoot', {}, row(t('tot.subtotal'), ui.sub), row(t('tot.shipping'), ui.ship), row(t('tot.total'), ui.tot));
    }

    function emptyState(text) {
      return el('div', {}, el('p', {}, text), el('div', { class: 'acts' }, navBtn(t('back.catalog'), 'catalog', true)));
    }

    function homeView() {
      const info = L.info();
      const picks = L.filter({}).filter(i => i.tag || i.status === 'low_stock').slice(0, 4);
      const toCategory = c => {
        const b = el('button', { type: 'button', class: 'chip', ...(c ? { 'data-cat': c } : {}) },
          `${c ? L.label('cat', c) : t('chip.all')} ${L.filter({ category: c }).length}`);
        b.addEventListener('click', () => {
          view.category = c;
          go('catalog');
        });
        return b;
      };
      const facts = [
        [t('fact.items'), String(info.items)],
        [t('fact.categories'), String(info.categories)],
        [t('fact.shipping'), t('fact.flat', { price: L.money(info.shipFlat) })],
        [t('fact.free'), Number.isFinite(info.freeOver) ? L.money(info.freeOver) : t('fact.na')],
        [t('fact.totals'), t('fact.totals.v')],
        [t('fact.payments'), t('fact.payments.v')],
      ];
      page.append(el('div', { class: 'content' },
        el('section', { class: 'intro' },
          el('h1', {}, el('span', { class: 'accent' }, t('home.h1.accent')), t('home.h1.rest')),
          el('p', {}, t('home.p1')),
          el('p', { class: 'sub' }, t('home.p2')),
          el('div', { class: 'acts' }, navBtn(t('home.browse'), 'catalog', true), navBtn(t('home.checkout'), 'checkout'))),
        ui.msg,
        el('h2', {}, t('home.highlights')),
        picks.length ? el('div', { class: 'grid' }, ...picks.map(cardEl)) : el('p', { class: 'sub' }, t('home.none')),
        el('h2', {}, t('home.categories')),
        el('div', { class: 'chips' }, toCategory(''), ...L.categories().map(toCategory)),
        el('h2', {}, t('home.facts')),
        el('table', { class: 'facts' }, el('tbody', {}, ...facts.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))))));
    }

    function catalogView() {
      search.setAttribute('placeholder', t('filter.search'));
      search.setAttribute('aria-label', t('filter.search.aria'));
      sort.setAttribute('aria-label', t('filter.sort'));
      sort.textContent = '';
      for (const k of ['name', 'price-asc', 'price-desc', 'stock']) sort.append(el('option', { value: k }, t('sort.' + k)));
      search.value = view.q;
      sort.value = view.sort;
      inStock.checked = view.inStock;
      ui.body = el('div', { class: 'catalog-body' }, detail, el('section', { id: 'catalog' }, grid));
      page.append(
        el('div', { class: 'bar' },
          chips,
          el('div', { class: 'ctl' }, search, sort, el('label', {}, inStock, ' ' + t('filter.instock')), found)),
        el('div', { class: 'content' }, ui.msg, ui.body));
      renderChips();
      renderProducts();
      renderDetail();
    }

    function cartView() {
      const wrap = el('div', { class: 'content narrow' }, el('h1', {}, t('cart.title')));
      const lines = L.lines();
      if (!lines.length) {
        wrap.append(emptyState(t('cart.empty')));
      } else {
        const body = el('tbody', {}, ...lines.map(({ id, qty }) => {
          const it = L.get(id);
          const n = el('input', {
            type: 'number', min: '1', max: String(Math.min(it.stock, 99)),
            value: String(qty), 'aria-label': t('aria.qty', { title: name(it) }),
          });
          n.addEventListener('change', () => {
            const r = L.setQty(id, parseInt(n.value, 10));
            refresh();
            say(r.ok ? '' : cartMsg(r), !r.ok);
          });
          const rm = el('button', { type: 'button', 'aria-label': t('aria.remove', { title: name(it) }) }, t('btn.remove'));
          rm.addEventListener('click', () => {
            L.setQty(id, 0);
            refresh();
          });
          return el('tr', {},
            el('td', {}, el('div', {}, name(it)), el('div', { class: 'sub' }, it.sku)),
            el('td', { class: 'num' }, L.money(it.cents)),
            el('td', {}, n),
            el('td', { class: 'num' }, L.money(it.cents * qty)),
            el('td', {}, rm));
        }));
        wrap.append(
          el('table', {}, el('thead', {}, headRow([t('th.item'), t('th.unit'), t('th.qty'), t('th.line'), ''], [1, 3])), body, totalsFoot(5)),
          ui.src,
          ui.msg,
          el('div', { class: 'nav-acts' }, navBtn(t('cart.continue'), 'catalog'), navBtn(t('cart.proceed'), 'checkout', true)));
        setTotals(L.totals(), 'tot.local');
      }
      page.append(wrap);
    }

    function copyBtn(label, text, status) {
      const b = el('button', { type: 'button' }, label);
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(text);
          status.setAttribute('class', 'sub');
          status.textContent = t('copy.done', { label });
        } catch (e) {
          status.setAttribute('class', 'sub err');
          status.textContent = t('copy.blocked');
        }
      });
      return b;
    }

    function receiptPanel(r) {
      const o = r.order;
      const m = r.email; // generated by api.php in the language used at checkout
      const mail = `From: ${m.from}\nTo: ${m.to}\nDate: ${m.date}\nSubject: ${m.subject}\nMessage-ID: ${m.messageId}\n\n${m.body}`;
      const json = JSON.stringify(r, null, 2);
      const copied = el('span', { class: 'sub' });
      const clearBtn = el('button', { type: 'button' }, t('receipt.clear'));
      clearBtn.addEventListener('click', () => {
        receipt = null;
        render();
        page.querySelector('input[name=name]')?.focus();
      });
      const sumRow = (label, v) => el('tr', {}, el('td', { colspan: '2' }, label), el('td', { class: 'num' }, v));
      return el('section', { class: 'receipt' },
        el('div', { class: 'row' }, el('h2', {}, t('receipt.title', { id: o.id })), clearBtn),
        el('p', { class: 'sub' }, t('receipt.meta', { at: o.createdAt, d: o.estDispatch })),
        el('table', {},
          el('thead', {}, headRow([t('th.item'), t('th.qty'), t('th.line')], [2])),
          el('tbody', {}, ...o.lines.map(l => el('tr', {},
            el('td', {}, el('div', {}, lineTitle(l)), el('div', { class: 'sub' }, l.sku)),
            el('td', {}, String(l.qty)),
            el('td', { class: 'num' }, L.money(l.lineCents))))),
          el('tfoot', {},
            sumRow(t('tot.subtotal'), L.money(o.subtotalCents)),
            sumRow(`${t('tot.shipping')} (${t('rule.' + o.shipRule)})`, L.money(o.shippingCents)),
            sumRow(t('tot.total'), L.money(o.totalCents)))),
        el('div', { class: 'acts' }, copyBtn(t('receipt.copy'), receiptText(o), copied), copyBtn(t('receipt.copyno'), o.id, copied)),
        el('h2', {}, t('receipt.email')),
        el('pre', {}, mail),
        el('div', { class: 'acts' }, copyBtn(t('receipt.copymail'), mail, copied), copyBtn(t('receipt.copyjson'), json, copied)),
        copied,
        el('details', {}, el('summary', {}, t('receipt.raw')), el('pre', {}, json)),
        el('p', { class: 'sub' }, `${r.logged ? t('receipt.logged') : t('receipt.logfail')}. ${t('receipt.kept')}`),
        el('div', { class: 'nav-acts' }, navBtn(t('back.catalog'), 'catalog', true)));
    }

    function checkoutView() {
      const wrap = el('div', { class: 'content narrow' },
        el('h1', {}, t('co.title')),
        el('p', { class: 'sub' }, t('co.note')));
      const lines = L.lines();
      if (receipt) {
        wrap.append(receiptPanel(receipt));
      } else if (!lines.length) {
        wrap.append(emptyState(t('co.empty')));
      } else {
        const field = (key, attrs) => {
          const i = el('input', { type: key === 'email' ? 'email' : 'text', name: key, required: 'required', ...attrs });
          i.value = cust[key];
          i.addEventListener('input', () => { cust[key] = i.value; });
          return el('label', {}, t('field.' + key), i);
        };
        const submit = el('button', { type: 'submit', class: 'primary' }, t('co.place'));
        const form = el('form', {},
          field('name', { autocomplete: 'name', maxlength: '80' }),
          field('email', { autocomplete: 'email', maxlength: '120' }),
          field('address', { autocomplete: 'street-address', maxlength: '200' }),
          ui.msg,
          el('div', { class: 'nav-acts' }, navBtn(t('co.back'), 'cart'), submit));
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
          el('h2', {}, t('co.summary')),
          el('table', {},
            el('tbody', {}, ...lines.map(({ id, qty }) => {
              const it = L.get(id);
              return el('tr', {}, el('td', {}, `${qty} x ${name(it)}`), el('td', { class: 'num' }, L.money(it.cents * qty)));
            })),
            totalsFoot(2)),
          ui.src);
        wrap.append(el('div', { class: 'cols2' }, form, summary));
        setTotals(L.totals(), 'tot.local');
      }
      page.append(wrap);
    }

    function savedView() {
      const saved = L.savedItems();
      const recent = L.recent();
      const clr = el('button', { type: 'button' }, t('btn.clear'));
      clr.addEventListener('click', () => {
        L.clearViewed();
        render();
      });
      const section = (title, list, none, extra) => el('section', {},
        el('div', { class: 'row' }, el('h2', {}, `${title} (${list.length})`), ...extra),
        list.length ? el('div', { class: 'grid' }, ...list.map(cardEl)) : el('p', { class: 'sub' }, none));
      page.append(el('div', { class: 'content' },
        el('h1', {}, t('saved.title')),
        ui.msg,
        section(t('saved.items'), saved, t('saved.none'), []),
        section(t('saved.recent'), recent, t('saved.recent.none'), recent.length ? [clr] : []),
        el('div', { class: 'nav-acts' }, navBtn(t('back.catalog'), 'catalog', true))));
    }

    const views = { home: homeView, catalog: catalogView, cart: cartView, checkout: checkoutView, saved: savedView };

    function render() {
      const prev = current;
      current = route();
      ui = { msg: el('p', { class: 'msg' }) };
      page.textContent = '';
      views[current]();
      renderChrome();
      document.title = 'shop / ' + t('nav.' + current);
      if (prev !== current) window.scrollTo(0, 0);
      if (current === 'cart' || current === 'checkout') queueQuote();
    }

    search.addEventListener('input', () => { view.q = search.value; renderProducts(); });
    sort.addEventListener('change', () => { view.sort = sort.value; renderProducts(); });
    inStock.addEventListener('change', () => { view.inStock = inStock.checked; renderProducts(); });
    window.addEventListener('hashchange', render);

    app.append(
      el('header', { class: 'top' },
        el('a', { class: 'brand', href: '#home' }, 'shop', brandSub),
        nav,
        langBox),
      page);
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
