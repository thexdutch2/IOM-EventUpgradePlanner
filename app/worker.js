/* Background worker: runs the engine so the page stays responsive. Phases stream back as they finish:
   'rank' (stats, incomes, what to buy), 'mc' (run-end spread from the hit-by-hit simulation), 'forecast', 'gems'. */
importScripts('../src/core.js', '../src/stats.js', '../src/enemies.js', '../src/combat.js', '../src/economy.js',
  '../src/offline.js', '../src/survival.js', '../src/planner.js');
const EP = self.EP;

function summarize(m) {
  const pick = s => s && { expEnd: s.expEnd, secPerRun: s.secPerRun, coinsPerSec: s.coinsPerSec, coinsPerH: s.coinsPerSec * 3600 };
  return { front: m.front, coinsPerH: m.coinsPerH, killsPerH: m.killsPerH, bars: m.bars, gemBarCap: m.gemBarCap, snowPerH: m.snowPerH,
    snow: m.snow, nodesPerH: m.nodesPerH, ore: { fieldClogged: m.ore.fieldClogged, autoNodesOnField: m.ore.autoNodesOnField, spawnsPerSec: m.ore.spawnsPerSec },
    live: pick(m.L), off: pick(m.O) };
}
function q(arr, f) { return arr[Math.min(arr.length - 1, Math.floor(f * arr.length))]; }

// play settings as the model reads them
const ctxOf = ({ settings: S, hoursLeft, goal }) => ({ share: S.share, checkInH: S.checkInH, awayH: S.awayH, offlineCapH: S.offlineCapH, bins: 64, horizonH: Math.max(1, Math.min(24, hoursLeft)), manualCatch: S.manualCatch, manualMine: S.manualMine || 0, hoursLeft, carryAC: !!(goal && goal.run === 'corrupted') });

// What one later level in a list gives over the level before it, on the current build (as the ranking does for the next level).
// An upgrade that isn't open yet is measured with the rows above it bought, as they open it.
function levelGain(state, ctx, row) {
  const s = JSON.parse(JSON.stringify(state)), it = EP.items[row.id], pre = EP.prereqs(state, row.id);
  const val = (x, c) => { const r = x._newBoonPicks ? EP.evalOffers(x, c, null) : EP.evalState(x, c); return r; };
  if (!pre || pre.length) EP.applySteps(s, row.above.filter(a => a.id !== row.id));
  delete s._newBoonPicks;
  if (it.kind !== 'buddy' && row.rank > 1) EP.setRank(s, row.id, row.rank - 1);
  const a = val(s, ctx); EP.applySteps(s, [{ id: row.id, from: row.rank - 1, to: row.rank }]);
  if (it.kind === 'buddy') s.buddies[row.id] = Math.max(1, Math.floor(EP.buddyLevelAfter(it.def, 1, (it.def.levelsOn === 'kills' ? a.killsPerH : a.nodesPerH) * ctx.horizonH / 2)));
  const b = val(s, ctx), dIncome = {};
  for (const k in b.income) { const d = b.income[k] - (a.income[k] || 0); if (Math.abs(d) > 1e-9) dIncome[k] = d; }
  return { dFront: b.front - a.front, dIncome };
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type === 'init') { EP.DATA_FILES.forEach(n => { EP.data[n] = msg.data[n]; }); EP.index(); EP.indexPlanner(); self.postMessage({ type: 'ready' }); return; }
  if (msg.type === 'gains') {
    EP.setFightRules(!!msg.input.settings.oldFight); const ctx = ctxOf(msg.input), gains = {};
    for (const r of msg.rows) { try { gains[r.id + ':' + r.rank] = levelGain(msg.input.state, ctx, r); } catch (e) { gains[r.id + ':' + r.rank] = { dFront: 0, dIncome: {} }; } }
    self.postMessage({ type: 'gains', key: msg.key, gains }); return;
  }
  // Many more runs of one build for the Wave Reach card (its own worker, so a plan isn't held up). 15,000 per mode, or more
  // for quick runs: 60 times what fits in 3 days, so the rare ends are counted too. Live and offline get their own seeds. Ends go back as [wave, count] pairs.
  if (msg.type === 'reach') {
    EP.setFightRules(!!msg.oldFight); const st = EP.computeStats(msg.state), L = {}, O = {}; let tL = 0, tO = 0, N = 15000;
    for (let i = 1; i <= N; i++) {
      const a = EP.simulateRun(st, { seed: i * 977 }), b = EP.simulateRunTicks(st, { seed: i * 977 + 5e8 });
      L[a.reached] = (L[a.reached] || 0) + 1; O[b.reached] = (O[b.reached] || 0) + 1; tL += a.timeSec; tO += b.timeSec;
      if (i === 500) N = Math.max(N, Math.min(50000, Math.ceil(60 * 72 * 3600 * 500 / tL / 1000) * 1000));
      if (i % 500 === 0) self.postMessage({ type: 'reachAt', key: msg.key, n: N, pct: Math.floor(100 * i / N) });
    }
    const h = x => Object.keys(x).map(w => [+w, x[w]]);
    self.postMessage({ type: 'reach', key: msg.key, n: N, live: h(L), off: h(O), liveSec: tL / N, offSec: tO / N }); return;
  }
  if (msg.type !== 'run') return;
  const { id, input } = msg; const S = input.settings, skip = msg.skip || {};   // skip: parts the page still has from an earlier plan of the same build
  EP.setFightRules(!!S.oldFight);   // Settings 'Fight rules': current, or old = 2.6.0 (core.json fightRules)
  try {
    const state = input.state;
    const hoursLeft = input.hoursLeft;
    const ctx = ctxOf(input);
    ctx.gemsWaiting = EP.gemsWaiting(input);   // gems the plan turns into gem bars (ranking: Auto Gem Bar Refining)
    const st = EP.computeStats(state);
    let lastPost = 0;
    const tick = (o) => { const now = Date.now(); if (now - lastPost < 150) return; lastPost = now; self.postMessage(Object.assign({ type: 'phase', id }, o)); };
    if (!skip.rank) {
      self.postMessage({ type: 'phase', id, step: 1, text: 'Ranking upgrades' });
      const R = EP.rankCandidates(state, ctx, S, {});
      const slim = x => ({ id: x.id, cur: x.cur, name: x.name, rank: x.rank, max: x.max, cost: x.cost, bundle: x.bundle,
        steps: x.steps, dFront: x.dFront, dIncome: x.dIncome, value: x.value, score: x.score, kind: x.kind });
      const byCur = {}; for (const k in R.byCur) byCur[k] = R.byCur[k].map(slim);
      const boons = EP.rankBoons(state, Object.assign({}, ctx, { lambda: R.lambda }));
      self.postMessage({ type: 'rank', id, panel: EP.panel(st), stats: st.player, enemyMods: st.enemy, eventSpeed: st.eventSpeed,
        base: summarize(R.base), byCur, lambda: R.lambda, boons });
    }
    if (!skip.mc) {
      // spread of run ends (simulation), live and offline
      self.postMessage({ type: 'phase', id, step: 2, text: 'Simulating runs' });
      const N = 1000;   // runs per mode; about 0.2 s each for a late-game save
      const live = [], off = [], causes = {}, liveT = []; let offT = 0;
      for (let i = 1; i <= N; i++) {
        tick({ step: 2, text: 'Simulating runs', cur: i, of: N, unit: 'run' });
        const a = EP.simulateRun(st, { seed: i * 977 }); live.push(a.reached); liveT.push(a.timeSec); if (a.cause) causes[a.cause] = (causes[a.cause] || 0) + 1;
        const b = EP.simulateRunTicks(st, { seed: i * 977 }); off.push(b.reached); offT += b.timeSec;
      }
      live.sort((a, b) => a - b); off.sort((a, b) => a - b);
      const spread = a => ({ p10: q(a, 0.1), p50: q(a, 0.5), p90: q(a, 0.9), min: a[0], max: a[a.length - 1], mean: a.reduce((x, y) => x + y, 0) / a.length, ends: a });
      // live run length in real seconds (walking + fights at event speed): matched recorded live runs within about 5% up to W405
      liveT.sort((a, b) => a - b);
      const liveTime = { mean: liveT.reduce((x, y) => x + y, 0) / N, p10: q(liveT, 0.1), p50: q(liveT, 0.5), p90: q(liveT, 0.9) };
      self.postMessage({ type: 'mc', id, live: spread(live), off: spread(off), causes, n: N, liveTime, offSec: offT / N });
    }
    if (input.hold) { self.postMessage({ type: 'done', id }); return; }   // new boon picks not entered yet: no forecast until they are
    // forecast to the goal, by gem mode: none (no gem spending), min (smallest amount that makes the goal), all (max every gem upgrade)
    // progress for the banner: which forecast of how many (gem searches run several), and the day being simulated
    let cur = { step: 3, text: 'Forecasting', sim: 0, sims: 0 };
    const phase = (step, text) => { cur = { step, text, sim: 0, sims: 0 }; lastPost = 0; self.postMessage({ type: 'phase', id, step, text }); };
    const onProgress = (t, maxH) => tick(Object.assign({}, cur, { cur: Math.floor(t / 24) + 1, of: Math.max(1, Math.ceil(maxH / 24)), unit: 'day', frac: Math.min(1, t / Math.max(1, maxH)) }));
    const onRun = (k, n) => { cur = Object.assign({}, cur, { sim: k, sims: n }); lastPost = 0; tick(cur); };
    const per = EP.data.gems.gemsPerBar, w = input.wallet || {}, have = (w.gems || 0) + ((w.bars && w.bars.gem) || 0) * per;
    // every gem rank the goal's run has: a corrupted goal opens more than the normal run (later = gems for those)
    const toMax = EP.gemsToMaxAll(state, input.goal.run); toMax.later = toMax.gems - EP.gemsToMaxAll(state).gems;
    // Max rewards wants each reward with spare time left over (EP.spareH); the older wave goals count any arrival in time
    let spare = input.goal.max ? EP.spareH(hoursLeft) : null, late = hoursLeft - (spare || 0); const inTime = x => x.reached && x.etaH <= late + 1e-9;
    const baseFor = goal => Object.assign({ state, wallet: input.wallet, goal, hoursLeft, settings: S, budgetMs: 180000, onProgress }, spare != null ? { spareH: spare } : {});
    let base = baseFor(input.goal);
    let f, gems = null, hiArgs = null, snowPlan = S.snowOrder, snowWhy = '', snowGap = 0, full = null, target = null, top = null;
    phase(3, input.goal.highest ? 'Forecasting to the event end' : 'Forecasting your goal');
    if (input.goal.highest && S.gems === 'custom') {   // spend up to the player's own gem limit, buying the extra gems if they don't hold them yet
      const cap = Math.max(0, Math.round(+S.gemCustom || 0));
      hiArgs = Object.assign({}, base, { gemCap: cap, extraGems: Math.max(0, cap - have) });
      f = EP.forecast(hiArgs);
      gems = { mode: 'custom', cap, spent: f.gemsSpent, extra: Math.max(0, cap - have) };
    } else if (input.goal.highest) {   // no wave target: play to the end, corrupting at W100; gems only when set to buy everything
      const all = S.gems === 'all';
      hiArgs = Object.assign({}, base, { settings: Object.assign({}, S, { gems: all ? 'all' : 'none' }), extraGems: all ? Math.max(0, toMax.gems - have) : 0 });
      f = EP.forecast(hiArgs);
      gems = { mode: S.gems, highest: true, toMax, extra: all ? Math.max(0, toMax.gems - have) : 0 };
    } else {
     const waveGoal = goal => {   // the forecast and gems for one wave goal (Max rewards: the reward aimed at)
      base = baseFor(goal); snowPlan = S.snowOrder; snowWhy = ''; snowGap = 0; full = null;
      // A wave goal. Fastest (snowBest, also what Automatic uses here) forecasts both snowflake orders, spending by value and
      // passives first, and keeps the one that reaches the goal first: the ranking values extra snowflake income over the
      // next 24 h only, so it underrates passives when the goal is days away (Book2 and older builds at 338 h left: passives
      // first sooner on 22 of 47, by about 8 h; never later here, as spending by value is kept unless the other is sooner).
      // With the same arrival, spending by value stays. Without gems first: the gem search runs only if neither order makes
      // it without gems. Then, with Minimum gems, the order needing fewer gems wins; with no gems spent, the one that gets
      // further without them (its gem amount is shown as a hint).
      const both = !!S.snowBest && S.snowOrder !== 'passives', other = Object.assign({}, S, { snowOrder: 'passives', snowCut: 0.25 });
      const sooner = (b, a) => b.reached && !b.truncated && !a.truncated && (!a.reached || b.etaH < a.etaH);   // b gets there first
      const pick = (g, why) => { snowWhy = why; snowGap = f.reached ? f.etaH - g.etaH : null; f = g; snowPlan = 'passives'; };
      if (S.gems === 'custom' || S.gems === 'all') {   // custom: spend up to the player's own gem limit, buying the extra gems if they don't hold them yet
        const cap = Math.max(0, Math.round(+S.gemCustom || 0));
        const one = Sx => EP.forecast(Object.assign({}, base, { settings: Sx }, S.gems === 'custom' ? { gemCap: cap, extraGems: Math.max(0, cap - have) } : { extraGems: Math.max(0, toMax.gems - have) }));
        f = one(S);
        if (both) { phase(4, 'Comparing snowflake plans'); const g = one(other); if (sooner(g, f)) pick(g, 'sooner'); }
        gems = S.gems === 'custom' ? { mode: 'custom', cap, spent: f.gemsSpent, extra: Math.max(0, cap - have) } : { mode: 'all', toMax, extra: Math.max(0, toMax.gems - have) };
      } else {
        const noGems = Sx => EP.forecast(Object.assign({}, base, { settings: Object.assign({}, Sx, { gems: 'none' }) }));
        f = noGems(S);
        let g = null;
        if (both && !f.truncated) { phase(4, 'Comparing snowflake plans'); g = noGems(other); if (g.truncated) g = null; }
        if (g && sooner(g, f)) { pick(g, f.reached ? 'sooner' : 'nogems'); g = null; }   // nogems: only passives first gets there without gems
        if (inTime(f) || f.truncated) gems = { mode: S.gems, gems: 0, extra: 0 };
        else if (S.gems === 'none') {   // neither order gets there, and no gems are spent: keep the one that gets further
          const end = x => (x.finalState.run === 'corrupted' ? 100000 : 0) + x.finalState.bestWave;
          if (g && end(g) > end(f)) { snowWhy = 'further'; snowGap = g.finalState.run === f.finalState.run ? end(g) - end(f) : null; f = g; snowPlan = 'passives'; }
          phase(4, 'Checking what gems would do');   // for the order shown only
          const m = EP.minGems(snowPlan === 'passives' ? Object.assign({}, base, { settings: other }) : base, 180000, onRun);
          gems = { mode: 'none', gems: m.gems, extra: m.extra, cap: m.cap, truncated: m.truncated };
        } else {   // Minimum, and neither order gets there without gems: the one needing fewer gems
          phase(4, 'Finding the minimum gems');
          let used = 0, m = EP.minGems(base, 180000, (k, n) => { used = k; onRun(k, n); }); full = m.full;
          if (g && !m.truncated) {   // the forecast count runs on from the first search
            const n = EP.minGems(Object.assign({}, base, { settings: other }), 180000, (k, n2) => onRun(used + k, used + n2));
            if (!n.truncated && n.gems != null && (m.gems == null || n.gems < m.gems || (n.gems === m.gems && n.forecast.etaH < m.forecast.etaH))) {
              snowWhy = 'gems'; snowGap = m.gems == null ? null : m.gems - n.gems; f = g; snowPlan = 'passives'; m = n;
            }
          }
          gems = { mode: 'min', gems: m.gems, extra: m.extra, cap: m.cap, truncated: m.truncated };
          if (m.forecast) f = m.forecast;   // the forecast that reached the goal with that amount
        }
      }
     };
      waveGoal(input.goal);
      // Max rewards: when W500 doesn't come with the spare time (with this gem setting), aim for the furthest reward that
      // does, found on the W500 forecast (with Minimum, the one buying every gem upgrade). What W500 would take is kept
      // for the card. No reward with the spare time: W500 stays the aim, marked tight.
      if (input.goal.max && !f.truncated && !inTime(f) && !(gems && gems.truncated)) {
        const ref = full || f, last = input.goal;
        top = { run: last.run, wave: last.wave, etaH: f.reached ? f.etaH : full && full.reached ? full.etaH : null, gems: gems.mode === 'min' || gems.mode === 'none' ? gems.gems : undefined, allGems: full ? inTime(full) : undefined };
        const r = EP.topReward(state, ref.timeline, hoursLeft);
        if (r && !(r.run === last.run && r.wave === last.wave)) { phase(4, 'Finding the highest reward in reach'); waveGoal({ run: r.run, wave: r.wave, max: true }); target = { run: r.run, wave: r.wave }; }
        else {
          top.tight = true;
          // Minimum with no reward in reach with time to spare, but every gem upgrade gets the next one before the end:
          // the fewest gems that still get it in time at all (the card says it's cutting it close)
          if (gems.mode === 'min' && gems.gems === null && full && full.reached) { spare = 0; late = hoursLeft; waveGoal(input.goal); }
        }
      }
    }
    // Automatic snowflake plan for Highest: passives first (keep passives while they earn back their cost within half
    // the time left) usually ends higher, but not always (a late start needs combat first). Forecast both and keep the
    // one that gets further through the rewards; with the same rewards, value-first (faster) unless passives first ends
    // clearly higher. Once every reward is earned there's nothing left to delay: whichever ends higher wins.
    if (input.goal.highest && S.snowAuto && hiArgs && S.snowOrder === 'passives') {
      phase(4, 'Comparing snowflake plans');
      const g = EP.forecast(Object.assign({}, hiArgs, { settings: Object.assign({}, hiArgs.settings, { snowOrder: 'value' }) }));
      const fs = x => x.finalState, rewards = x => (fs(x).run === 'corrupted' ? 1000 : 0) + Math.min(fs(x).bestWave, fs(x).run === 'corrupted' ? 500 : 100);
      const end = x => (fs(x).run === 'corrupted' ? 100000 : 0) + fs(x).bestWave;
      // rewards first; with the same rewards, passives first must finish at least PASSIVE_MARGIN waves higher to be worth
      // getting the rewards later (waves past W500 give none)
      const PASSIVE_MARGIN = EP.rewardsLeft(state).length ? 15 : 1;
      const gap = end(f) - end(g);
      if (rewards(g) > rewards(f)) { snowWhy = 'rewards'; f = g; snowPlan = 'value'; }
      else if (rewards(g) === rewards(f) && gap < PASSIVE_MARGIN) { snowWhy = gap > 0 ? 'margin' : 'higher'; snowGap = gap; f = g; snowPlan = 'value'; }
      else { snowWhy = 'higher'; snowGap = fs(f).run === fs(g).run ? gap : 0; }
    }
    gems.have = have;
    self.postMessage({ type: 'forecast', id, result: { reached: f.reached, etaH: f.etaH, hoursSimulated: f.hoursSimulated, truncated: f.truncated,
      timeline: f.timeline, buys: f.buys.slice(0, 400), nBuys: f.buys.length, events: f.events, corruptedAt: f.corruptedAt, gemsSpent: f.gemsSpent,
      gemBuys: f.buys.filter(b => b.cur === 'gemBars'), finalBest: f.finalState.bestWave, finalRun: f.finalState.run, snowPlan, snowWhy, snowGap,
      target, top, spareH: spare, snowAuto: !!S.snowAuto, snowBest: !!S.snowBest && !input.goal.highest && S.snowOrder !== 'passives' } });
    self.postMessage({ type: 'gems', id, result: gems });
    self.postMessage({ type: 'done', id });
  } catch (e) {
    self.postMessage({ type: 'error', id, message: String(e && e.stack || e) });
  }
};
