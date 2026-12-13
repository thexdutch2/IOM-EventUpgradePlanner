/* Background worker: runs the engine so the page stays responsive. Phases stream back as they finish:
   'rank' (stats, incomes, what to buy), 'mc' (run-end spread from the hit-by-hit simulation), 'forecast', 'gems'. */
importScripts('../src/core.js', '../src/stats.js', '../src/enemies.js', '../src/combat.js', '../src/economy.js',
  '../src/offline.js', '../src/survival.js', '../src/planner.js');
const EP = self.EP;

function summarize(m) {
  const pick = s => s && { expEnd: s.expEnd, secPerRun: s.secPerRun, coinsPerSec: s.coinsPerSec, coinsPerH: s.coinsPerSec * 3600 / 1.1 };   // 1.1 = planner TIME_SCALE
  return { front: m.front, coinsPerH: m.coinsPerH, killsPerH: m.killsPerH, bars: m.bars, gemBarCap: m.gemBarCap, snowPerH: m.snowPerH,
    snow: m.snow, nodesPerH: m.nodesPerH, ore: { fieldClogged: m.ore.fieldClogged, autoNodesOnField: m.ore.autoNodesOnField, spawnsPerSec: m.ore.spawnsPerSec },
    live: pick(m.L), off: pick(m.O) };
}
function q(arr, f) { return arr[Math.min(arr.length - 1, Math.floor(f * arr.length))]; }

self.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'init') { EP.DATA_FILES.forEach(n => { EP.data[n] = msg.data[n]; }); EP.index(); EP.indexPlanner(); self.postMessage({ type: 'ready' }); return; }
  if (msg.type !== 'run') return;
  const { id, input } = msg; const S = input.settings;
  EP.setFightRules(!!S.oldFight);   // Settings 'Fight rules': current (default since 2.5.0) or old (core.json fightRules)
  try {
    const state = input.state;
    const hoursLeft = input.hoursLeft;
    const ctx = { share: S.share, checkInH: S.checkInH, awayH: S.awayH, offlineCapH: S.offlineCapH, bins: 64, horizonH: Math.max(1, Math.min(24, hoursLeft)), manualCatch: S.manualCatch, manualMine: S.manualMine || 0, hoursLeft, carryAC: !!(input.goal && input.goal.run === 'corrupted') };
    self.postMessage({ type: 'phase', id, step: 1, text: 'Ranking upgrades' });
    const st = EP.computeStats(state);
    const R = EP.rankCandidates(state, ctx, S, {});
    const slim = x => ({ id: x.id, cur: x.cur, name: x.name, rank: x.rank, max: x.max, cost: x.cost, bundle: x.bundle,
      steps: x.steps, dFront: x.dFront, dIncome: x.dIncome, value: x.value, score: x.score, kind: x.kind });
    const byCur = {}; for (const k in R.byCur) byCur[k] = R.byCur[k].map(slim);
    const boons = EP.rankBoons(state, Object.assign({}, ctx, { lambda: R.lambda }));
    self.postMessage({ type: 'rank', id, panel: EP.panel(st), stats: st.player, enemyMods: st.enemy, eventSpeed: st.eventSpeed,
      base: summarize(R.base), byCur, lambda: R.lambda, boons });
    // spread of run ends (simulation), live and offline
    self.postMessage({ type: 'phase', id, step: 2, text: 'Simulating runs' });
    const N = 1000;   // runs per mode; about 0.2 s each for a late-game save
    const live = [], off = [], causes = {}, liveT = [];
    let lastPost = 0;
    const tick = (o) => { const now = Date.now(); if (now - lastPost < 150) return; lastPost = now; self.postMessage(Object.assign({ type: 'phase', id }, o)); };
    for (let i = 1; i <= N; i++) {
      tick({ step: 2, text: 'Simulating runs', cur: i, of: N, unit: 'run' });
      const a = EP.simulateRun(st, { seed: i * 977 }); live.push(a.reached); liveT.push(a.timeSec); if (a.cause) causes[a.cause] = (causes[a.cause] || 0) + 1;
      const b = EP.simulateRunTicks(st, { seed: i * 977 }); off.push(b.reached);
    }
    live.sort((a, b) => a - b); off.sort((a, b) => a - b);
    const spread = a => ({ p10: q(a, 0.1), p50: q(a, 0.5), p90: q(a, 0.9), min: a[0], max: a[a.length - 1], mean: a.reduce((x, y) => x + y, 0) / a.length, ends: a });
    // live run length in real seconds (walking + fights at event speed): matched recorded live runs within about 5% up to W405
    liveT.sort((a, b) => a - b);
    const liveTime = { mean: liveT.reduce((x, y) => x + y, 0) / N, p10: q(liveT, 0.1), p50: q(liveT, 0.5), p90: q(liveT, 0.9) };
    self.postMessage({ type: 'mc', id, live: spread(live), off: spread(off), causes, n: N, liveTime });
    if (input.hold) { self.postMessage({ type: 'done', id }); return; }   // new boon picks not entered yet: no forecast until they are
    // forecast to the goal, by gem mode: none (no gem spending), min (smallest amount that makes the goal), all (max every gem upgrade)
    // progress for the banner: which forecast of how many (gem searches run several), and the day being simulated
    let cur = { step: 3, text: 'Forecasting', sim: 0, sims: 0 };
    const phase = (step, text) => { cur = { step, text, sim: 0, sims: 0 }; lastPost = 0; self.postMessage({ type: 'phase', id, step, text }); };
    const onProgress = (t, maxH) => tick(Object.assign({}, cur, { cur: Math.floor(t / 24) + 1, of: Math.max(1, Math.ceil(maxH / 24)), unit: 'day', frac: Math.min(1, t / Math.max(1, maxH)) }));
    const onRun = (k, n) => { cur = Object.assign({}, cur, { sim: k, sims: n }); lastPost = 0; tick(cur); };
    const per = EP.data.gems.gemsPerBar, w = input.wallet || {}, have = (w.gems || 0) + ((w.bars && w.bars.gem) || 0) * per;
    const base = { state, wallet: input.wallet, goal: input.goal, hoursLeft, settings: S, budgetMs: 180000, onProgress };
    const toMax = EP.gemsToMaxAll(state);
    let f, gems = null, hiArgs = null, snowPlan = S.snowOrder, snowWhy = '', snowGap = 0;
    phase(3, input.goal.highest ? 'Forecasting to the event end' : 'Forecasting your goal');
    if (S.gems === 'custom') {   // spend up to the player's own gem limit, buying the extra gems if they don't hold them yet
      const cap = Math.max(0, Math.round(+S.gemCustom || 0));
      hiArgs = Object.assign({}, base, { gemCap: cap, extraGems: Math.max(0, cap - have) });
      f = EP.forecast(hiArgs);
      gems = { mode: 'custom', cap, spent: f.gemsSpent, extra: Math.max(0, cap - have) };
    } else if (input.goal.highest) {   // no wave target: play to the end, corrupting at W100; gems only when set to buy everything
      const all = S.gems === 'all';
      hiArgs = Object.assign({}, base, { settings: Object.assign({}, S, { gems: all ? 'all' : 'none' }), extraGems: all ? Math.max(0, toMax.gems - have) : 0 });
      f = EP.forecast(hiArgs);
      gems = { mode: S.gems, highest: true, toMax, extra: all ? Math.max(0, toMax.gems - have) : 0 };
    } else if (S.gems === 'all') {
      f = EP.forecast(Object.assign({}, base, { extraGems: Math.max(0, toMax.gems - have) }));
      gems = { mode: 'all', toMax, extra: Math.max(0, toMax.gems - have) };
    } else {
      f = EP.forecast(Object.assign({}, base, { settings: Object.assign({}, S, { gems: 'none' }) }));
      if (S.gems === 'min') {
        if (f.reached || f.truncated) gems = { mode: 'min', gems: 0, extra: 0 };
        else {
          phase(4, 'Finding the minimum gems');
          const g = EP.minGems(base, 180000, onRun);
          gems = Object.assign({ mode: 'min' }, g);
          if (g.gems) { phase(4, 'Forecasting with ' + g.gems + ' gems'); f = EP.forecast(Object.assign({}, base, { gemCap: g.gems, extraGems: g.extra })); }
        }
      } else if (!f.reached && !f.truncated) {
        phase(4, 'Checking what gems would do');
        gems = Object.assign({ mode: 'none' }, EP.minGems(base, 180000, onRun));
      } else gems = { mode: 'none', gems: 0 };
    }
    // Automatic snowflake plan for Highest: passives first (keep passives while they earn back their cost within half
    // the time left) usually ends higher, but not always (a late start needs combat first). Forecast both and keep the
    // one that gets further through the rewards; with the same rewards, value-first (faster) unless passives first ends
    // clearly higher.
    if (input.goal.highest && S.snowAuto && hiArgs && S.snowOrder === 'passives') {
      phase(4, 'Comparing snowflake plans');
      const g = EP.forecast(Object.assign({}, hiArgs, { settings: Object.assign({}, hiArgs.settings, { snowOrder: 'value' }) }));
      const fs = x => x.finalState, rewards = x => (fs(x).run === 'corrupted' ? 1000 : 0) + Math.min(fs(x).bestWave, fs(x).run === 'corrupted' ? 500 : 100);
      const end = x => (fs(x).run === 'corrupted' ? 100000 : 0) + fs(x).bestWave;
      // rewards first; with the same rewards, passives first must finish at least PASSIVE_MARGIN waves higher to be worth
      // getting the rewards later (those extra waves are past W650, a ballpark anyway)
      const PASSIVE_MARGIN = 15;
      const gap = end(f) - end(g);
      if (rewards(g) > rewards(f)) { snowWhy = 'rewards'; f = g; snowPlan = 'value'; }
      else if (rewards(g) === rewards(f) && gap < PASSIVE_MARGIN) { snowWhy = gap > 0 ? 'margin' : 'higher'; snowGap = gap; f = g; snowPlan = 'value'; }
      else snowWhy = 'higher';
    }
    gems.have = have;
    self.postMessage({ type: 'forecast', id, result: { reached: f.reached, etaH: f.etaH, hoursSimulated: f.hoursSimulated, truncated: f.truncated,
      timeline: f.timeline, buys: f.buys.slice(0, 400), nBuys: f.buys.length, events: f.events, corruptedAt: f.corruptedAt, gemsSpent: f.gemsSpent,
      gemBuys: f.buys.filter(b => b.cur === 'gemBars'), finalBest: f.finalState.bestWave, finalRun: f.finalState.run, snowPlan, snowWhy, snowGap, snowAuto: !!S.snowAuto } });
    self.postMessage({ type: 'gems', id, result: gems });
    self.postMessage({ type: 'done', id });
  } catch (e) {
    self.postMessage({ type: 'error', id, message: String(e && e.stack || e) });
  }
};
