/* Event Planner engine: shared helpers and data loading. Every engine file attaches to the global EP namespace,
   so the same files run in the browser (script tags) and in Node (test/load.js). */
(function (g) {
  const EP = g.EP = g.EP || {};
  EP.DATA_FILES = ['core', 'enemies', 'refining', 'refinement', 'training', 'boons', 'snowflakes', 'gems', 'rewards', 'theme'];
  EP.data = EP.data || {};

  // Browser: fetch every data/*.json file next to the page.
  EP.loadData = async function (base) {
    base = base || 'data/';
    const out = await Promise.all(EP.DATA_FILES.map(n => fetch(base + n + '.json').then(r => r.json())));
    EP.DATA_FILES.forEach((n, i) => { EP.data[n] = out[i]; });
    EP.index();
    return EP.data;
  };

  // Build lookup tables of every purchasable item: id -> { def, kind }
  EP.index = function () {
    const d = EP.data, items = {};
    Object.entries(d.refinement.tiers).forEach(([tier, list]) => list.forEach((u, i) => {
      items[u.id] = { kind: 'refinement', tier, order: i, def: Object.assign({ growth: d.refinement.growth }, u) };
    }));
    d.gems.upgrades.forEach((u, i) => { items[u.id] = { kind: 'gems', order: i, def: Object.assign({ growth: d.gems.growth }, u) }; });
    d.training.nodes.forEach(u => { items[u.id] = { kind: 'tree', def: u }; });
    d.boons.boons.forEach(u => { items[u.id] = { kind: 'boon', def: u }; });
    d.snowflakes.passive.forEach((u, i) => { items[u.id] = { kind: 'snowPassive', order: i, def: u }; });
    d.snowflakes.event.forEach(u => { items[u.id] = { kind: 'snowEvent', def: u }; });
    d.snowflakes.active.forEach(u => { items[u.id] = { kind: 'snowActive', def: u }; });
    d.snowflakes.buddies.forEach(u => { items[u.id] = { kind: 'buddy', def: u }; });
    EP.items = items;
    return items;
  };

  // Max rank of an item in the given run ('normal' | 'corrupted').
  EP.maxRank = function (def, run) {
    if (typeof def.max === 'number') return def.max;
    return def.max[run === 'corrupted' ? 1 : 0];
  };

  // Cost of buying rank r (1-based) in the given run. Explicit cost lists win over the formula. Only Unlock a Boon has its
  // own prices in the corrupted run (costCorrupt); without a run you get the normal one.
  EP.cost = function (def, r, run) {
    if (run === 'corrupted' && def.costCorrupt) return def.costCorrupt[r - 1];
    if (def.cost) return def.cost[r - 1];
    if (def.costFirst && r <= def.costFirst.length) return def.costFirst[r - 1];   // ranks changed by a game update
    const gr = def.growth || 1;
    return Math.floor(def.base * Math.pow(gr, r - 1) + 0.5);
  };
  EP.costRange = function (def, from, to, run) { let s = 0; for (let r = from + 1; r <= to; r++) s += EP.cost(def, r, run); return s; };

  // Small seeded RNG (mulberry32) so simulations are repeatable.
  EP.rng = function (seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // Empty player state for a run.
  EP.emptyState = function (run) {
    return { run: run || 'normal', refinement: {}, gems: {}, tree: {}, boons: {}, snow: {}, buddies: {}, bestWave: 0 };   // extraBoonPicks: set only when known; otherwise worked out from the best wave
  };
})(typeof window !== 'undefined' ? window : globalThis);
