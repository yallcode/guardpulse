import { createGuard, checkTrigger, getStatus, resetGuard, getLog } from './logic.js';

const app = document.getElementById('app');

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  n.append(...kids);
  return n;
}

const resp = await fetch('rules.xml');
const xml = new DOMParser().parseFromString(await resp.text(), 'application/xml');
if (!resp.ok || xml.querySelector('parsererror')) {
  app.append(el('p', { class: 'err' }, 'rules.xml failed to load or parse'));
  throw new Error('rules.xml');
}

const tbody = el('tbody', {});
const logOut = el('pre', { id: 'log' });
const notes = el('p', { class: 'err' });
const rows = new Map();

app.append(
  el('h1', {}, 'guardpulse'),
  el('table', {},
    el('thead', {}, el('tr', {}, ...['guard', 'state', 'left', 'burst', ''].map(h => el('th', {}, h)))),
    tbody),
  notes,
  logOut
);

function drawLog() {
  const all = [...rows.keys()].flatMap(id => getLog(id).entries);
  all.sort((a, b) => a.t - b.t);
  logOut.textContent = all.slice(-30).reverse()
    .map(e => `${(e.t / 1000).toFixed(3).padStart(9)}  ${e.id.padEnd(6)} ${e.ok ? 'ok ' : 'no '} ${e.reason}`)
    .join('\n');
}

for (const g of xml.querySelectorAll('guard')) {
  const id = g.getAttribute('id');
  const max = +g.getAttribute('burstMax');
  const r = createGuard(id, {
    cooldownMs: +g.getAttribute('cooldownMs'),
    burstMax: max,
    burstWindowMs: +g.getAttribute('burstWindowMs'),
  });
  if (!r.ok) {
    notes.append(`${id || '(no id)'}: ${r.reason}\n`);
    continue;
  }
  const row = {
    max,
    state: el('td', {}),
    left: el('td', { class: 'num' }),
    burst: el('td', { class: 'num' }),
  };
  const fire = el('button', { type: 'button' }, 'trigger');
  const reset = el('button', { type: 'button' }, 'reset');
  fire.addEventListener('click', () => { checkTrigger(id); drawLog(); });
  reset.addEventListener('click', () => { resetGuard(id); drawLog(); });
  rows.set(id, row);
  tbody.append(el('tr', {},
    el('td', {}, g.getAttribute('label') || id),
    row.state, row.left, row.burst,
    el('td', {}, fire, reset)));
}

setInterval(() => {
  for (const [id, row] of rows) {
    const s = getStatus(id);
    row.state.textContent = s.reason;
    row.state.className = s.ok ? 'ready' : 'held';
    row.left.textContent = s.remainingMs ? (s.remainingMs / 1000).toFixed(2) + 's' : '-';
    row.burst.textContent = `${s.burstCount}/${row.max}`;
  }
}, 50);