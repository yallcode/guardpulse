(function () {
  const L = window.shopLogic;
  const XHTML = 'http://www.w3.org/1999/xhtml';
  const isXml = document.contentType === 'application/xhtml+xml';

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

    const search = el('input', { type: 'text', placeholder: 'search', 'aria-label': 'search' });
    const catSel = el('select', { 'aria-label': 'category' },
      el('option', { value: '' }, 'all categories'),
      ...L.categories().map(c => el('option', { value: c }, c)));
    const inStock = el('input', { type: 'checkbox' });
    const prodBody = el('tbody', {});
    const cartBody = el('tbody', {});
    const sub = el('td', { class: 'num' });
    const ship = el('td', { class: 'num' });
    const tot = el('td', { class: 'num' });
    const src = el('p', { class: 'sub' });
    const msg = el('p', { class: 'msg' });
    const out = el('div', { id: 'order' });

    const name = el('input', { type: 'text', name: 'name', autocomplete: 'name', maxlength: '80', required: 'required' });
    const email = el('input', { type: 'email', name: 'email', autocomplete: 'email', maxlength: '120', required: 'required' });
    const addr = el('input', { type: 'text', name: 'address', autocomplete: 'street-address', maxlength: '200', required: 'required' });
    const go = el('button', { type: 'submit' }, 'place demo order');
    const form = el('form', {},
      el('label', {}, 'name', name),
      el('label', {}, 'email', email),
      el('label', {}, 'address', addr),
      go);

    const totalRow = (label, cell) => el('tr', {}, el('td', { colspan: '3' }, label), cell, el('td', {}));

    function say(text, bad) {
      msg.textContent = text;
      msg.setAttribute('class', bad ? 'msg err' : 'msg');
    }

    function renderProducts() {
      const list = L.filter({ q: search.value, category: catSel.value, inStock: inStock.checked });
      prodBody.textContent = '';
      if (!list.length) prodBody.append(el('tr', {}, el('td', { colspan: '5' }, 'nothing matches')));
      for (const it of list) {
        const add = el('button', { type: 'button' }, 'add');
        add.disabled = L.qty(it.id) >= it.stock;
        add.addEventListener('click', () => {
          const r = L.add(it.id);
          say(r.ok ? '' : cartMsg(r), !r.ok);
          renderCart();
          renderProducts();
        });
        prodBody.append(el('tr', {},
          el('td', {}, el('div', {}, it.title), el('div', { class: 'sub' }, it.summary)),
          el('td', {}, it.category),
          el('td', { class: 'num' }, L.money(it.cents)),
          el('td', { class: 'num' }, it.stock ? String(it.stock) : 'out'),
          el('td', {}, add)));
      }
    }

    let quoteSeq = 0;
    let quoteTimer;
    function queueQuote() {
      clearTimeout(quoteTimer);
      const seq = ++quoteSeq;
      if (!L.totals().count) return;
      quoteTimer = setTimeout(async () => {
        const r = await L.api('quote');
        if (seq !== quoteSeq) return; // cart changed while waiting
        if (!r.ok) return say(explain(r), true);
        sub.textContent = L.money(r.subtotalCents);
        ship.textContent = L.money(r.shippingCents);
        tot.textContent = L.money(r.totalCents);
        src.textContent = 'totals: server';
      }, 250);
    }

    function renderCart() {
      cartBody.textContent = '';
      for (const { id, qty } of L.lines()) {
        const it = L.get(id);
        const n = el('input', {
          type: 'number', min: '1', max: String(Math.min(it.stock, 99)),
          value: String(qty), 'aria-label': 'qty ' + it.title,
        });
        n.addEventListener('change', () => {
          const r = L.setQty(id, parseInt(n.value, 10));
          say(r.ok ? '' : cartMsg(r), !r.ok);
          renderCart();
          renderProducts();
        });
        const rm = el('button', { type: 'button' }, 'remove');
        rm.addEventListener('click', () => {
          L.setQty(id, 0);
          renderCart();
          renderProducts();
        });
        cartBody.append(el('tr', {},
          el('td', {}, it.title),
          el('td', {}, n),
          el('td', { class: 'num' }, L.money(it.cents)),
          el('td', { class: 'num' }, L.money(it.cents * qty)),
          el('td', {}, rm)));
      }
      if (!cartBody.firstChild) cartBody.append(el('tr', {}, el('td', { colspan: '5' }, 'empty')));
      const t = L.totals();
      sub.textContent = L.money(t.subtotalCents);
      ship.textContent = L.money(t.shippingCents);
      tot.textContent = L.money(t.totalCents);
      src.textContent = 'totals: local estimate';
      go.disabled = !t.count;
      queueQuote();
    }

    function showOrder(r) {
      const m = r.email;
      out.textContent = '';
      out.append(
        el('h2', {}, 'order ' + r.order.id),
        el('p', {}, `total ${L.money(r.order.totalCents)}. demo only, nothing charged or shipped.`),
        el('h2', {}, 'email preview'),
        el('pre', {}, `To: ${m.to}\nSubject: ${m.subject}\n\n${m.body}`),
        el('p', { class: 'sub' }, r.logged ? 'mail log entry written' : 'mail log write failed'));
    }

    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      go.disabled = true;
      const r = await L.api('checkout', { customer: { name: name.value, email: email.value, address: addr.value } });
      if (!r.ok) {
        say(explain(r), true);
        go.disabled = !L.totals().count;
        return;
      }
      say('');
      showOrder(r);
      L.clear();
      form.reset();
      renderCart();
      renderProducts();
    });

    for (const c of [search, catSel, inStock]) {
      c.addEventListener(c === search ? 'input' : 'change', renderProducts);
    }

    app.append(
      el('h1', {}, 'shop'),
      el('div', { class: 'cols' },
        el('section', {},
          el('h2', {}, 'catalog'),
          el('div', { class: 'bar' }, search, catSel, el('label', {}, inStock, ' in stock only')),
          el('table', {}, el('thead', {}, headRow(['item', 'category', 'price', 'stock', ''], [2, 3])), prodBody)),
        el('section', {},
          el('h2', {}, 'cart'),
          el('table', {},
            el('thead', {}, headRow(['item', 'qty', 'unit', 'line', ''], [2, 3])),
            cartBody,
            el('tfoot', {}, totalRow('subtotal', sub), totalRow('shipping', ship), totalRow('total', tot))),
          src,
          el('h2', {}, 'checkout (demo)'),
          form,
          msg,
          out)));

    renderProducts();
    renderCart();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
