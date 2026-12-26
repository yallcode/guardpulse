(function () {
  const guards = new Map();
  const LOG_MAX = 200;

  const res = (ok, reason, remainingMs = 0, burstCount = 0) => ({ ok, reason, remainingMs, burstCount });

  function createGuard(id, cfg = {}) {
    const { cooldownMs, burstMax, burstWindowMs } = cfg;
    if (!id) return res(false, 'missing-id');
    if (guards.has(id)) return res(false, 'exists');
    if (!(cooldownMs >= 0) || !(burstMax >= 1) || !(burstWindowMs > 0)) return res(false, 'bad-config');
    guards.set(id, { cooldownMs, burstMax, burstWindowMs, hits: [], last: null, log: [] });
    return res(true, 'created');
  }

  function evaluate(g, now) {
    // cooldown can outlive the burst window, so last is tracked apart from hits
    g.hits = g.hits.filter(t => now - t < g.burstWindowMs);
    const coolLeft = g.last === null ? 0 : Math.max(0, g.cooldownMs - (now - g.last));
    const burstLeft = g.hits.length >= g.burstMax ? g.burstWindowMs - (now - g.hits[0]) : 0;
    if (!coolLeft && !burstLeft) return res(true, 'ready', 0, g.hits.length);
    if (burstLeft >= coolLeft) return res(false, 'burst-limit', burstLeft, g.hits.length);
    return res(false, 'cooldown', coolLeft, g.hits.length);
  }

  function note(g, id, t, r) {
    g.log.push({ t, id, ok: r.ok, reason: r.reason });
    if (g.log.length > LOG_MAX) g.log.shift();
  }

  function getStatus(id, now = performance.now()) {
    const g = guards.get(id);
    return g ? evaluate(g, now) : res(false, 'unknown-guard');
  }

  function checkTrigger(id, now = performance.now()) {
    const g = guards.get(id);
    if (!g) return res(false, 'unknown-guard');
    const s = evaluate(g, now);
    if (!s.ok) {
      note(g, id, now, s);
      return s;
    }
    g.hits.push(now);
    g.last = now;
    const r = res(true, 'triggered', 0, g.hits.length);
    note(g, id, now, r);
    return r;
  }

  function resetGuard(id, now = performance.now()) {
    const g = guards.get(id);
    if (!g) return res(false, 'unknown-guard');
    g.hits = [];
    g.last = null;
    const r = res(true, 'reset');
    note(g, id, now, r);
    return r;
  }

  function getLog(id) {
    const g = guards.get(id);
    if (!g) return res(false, 'unknown-guard');
    return { ...res(true, 'log', 0, g.hits.length), entries: g.log.slice() };
  }

  window.guardpulse = { createGuard, checkTrigger, getStatus, resetGuard, getLog };
})();
