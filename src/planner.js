/* Planner: what to buy next with each currency, and how long until the goal.
   - Candidates: next rank of every item you can buy, bundled with any prerequisite ranks it needs (same currency).
   - Value: extra waves (analytic survival model, live/offline mix) plus income gains converted to waves
     through what that currency currently buys (λ = best waves per unit among combat upgrades), over a payback horizon.
   - Forecast: steps through time, earning, buying greedily by value per cost, picking boons at new bosses, claiming
     reward gems, corrupting at W100 when the goal is in the corrupted run. Heuristic, first version. */
(function (g) {
  const EP = g.EP;
  const clone = o => JSON.parse(JSON.stringify(o));
  EP.CURRENCIES = ['coins', 't1', 't2', 't3', 't4', 't5', 'gemBars', 'snow'];

  // ---------- event schedule: last day of the previous month 22:00 UTC to last day of this month 22:00 UTC (Feb/Apr/Jun/Aug/Oct/Dec)
  EP.EVENT_MONTHS = [1, 3, 5, 7, 9, 11];
  EP.eventWindow = function (now) {
    const y = new Date(now).getUTCFullYear();
    for (let yy = y - 1; yy <= y + 1; yy++) for (const m of EP.EVENT_MONTHS) {
      const start = Date.UTC(yy, m, 0, 22, 0, 0), end = Date.UTC(yy, m + 1, 0, 22, 0, 0);
      if (end > now) return { start, end };
    }
    return null;
  };

  // ---------- item helpers
  const bucket = { refinement: 'refinement', gems: 'gems', tree: 'tree', boon: 'boons', snowPassive: 'snow', snowEvent: 'snow', snowActive: 'snow', buddy: 'buddies' };
  EP.rankOf = (state, id) => { const it = EP.items[id]; return (state[bucket[it.kind]] || {})[id] || 0; };
  EP.setRank = (state, id, r) => { const it = EP.items[id]; const b = bucket[it.kind]; state[b] = state[b] || {}; state[b][id] = r; };
  EP.currencyOf = function (id) {
    const it = EP.items[id];
    if (it.kind === 'refinement') return it.tier;
    if (it.kind === 'gems') return 'gemBars';
    if (it.kind === 'tree') return 'coins';
    return 'snow';
  };
  EP.itemMax = function (state, id) {
    const it = EP.items[id];
    if (it.kind === 'buddy') return 1;                 // buying = unlocking; levels come from play
    if (it.kind === 'boon') return it.def.max;
    return EP.maxRank(it.def, state.run);
  };
  EP.itemCost = function (id, r, run) {
    const it = EP.items[id];
    if (it.kind === 'buddy') return it.def.unlock;
    return EP.cost(it.def, r, run);
  };
  // Auto Gem Bar Refining goes first once more gems wait to become bars than one refinery queue holds (see rankCandidates)
  EP.gemCraftFirst = function (state, gemsWaiting) {
    const id = EP.autoCraftIds.gem;
    return !!id && EP.rankOf(state, id) < 1 && (gemsWaiting || 0) > EP.data.refining.queueMax * EP.data.gems.gemsPerBar;
  };
  // Gems a planner input turns into gem bars, for that rule in the ranking: held, plus the extra the gem setting buys.
  // Minimum's amount isn't known before its search, so it counts up to the full amount (its list keeps only what the
  // forecast buys). The page's ranking key (APP.planKeys) carries the rule's answer, as the wallet isn't in that key.
  EP.gemsWaiting = function (input) {
    const S = input.settings, w = input.wallet || {};
    if (!(S.gems === 'all' || S.gems === 'custom' || (S.gems === 'min' && !input.goal.highest))) return 0;
    const have = (w.gems || 0) + ((w.bars && w.bars.gem) || 0) * EP.data.gems.gemsPerBar;
    const target = S.gems === 'custom' ? Math.round(+S.gemCustom || 0) : EP.gemsToMaxAll(input.state, input.goal.run).gems;
    return (w.gems || 0) + Math.max(0, target - have);
  };
  EP.autoCraftOwned = function (state, tier) {
    const id = EP.autoCraftIds[tier]; return id ? EP.rankOf(state, id) > 0 : false;
  };
  EP.indexPlanner = function () {
    const d = EP.data; EP.autoCraftIds = {};
    Object.values(d.refinement.tiers).forEach(l => l.forEach(u => { if (u.autoCraft) EP.autoCraftIds[u.autoCraft] = u.id; }));
    d.gems.upgrades.forEach(u => { if (u.autoCraft) EP.autoCraftIds[u.autoCraft] = u.id; });
  };

  // Steps needed before `id` can be bought (excluding id itself), cheapest path; null if locked.
  function prereqs(state, id, depth) {
    if ((depth || 0) > 12) return null;
    const d = EP.data, it = EP.items[id], run = state.run;
    if (EP.itemMax(state, id) <= 0) return null;
    if (it.kind === 'refinement') {
      if (!EP.unlockedTiers(run, Math.max(1, state.bestWave)).some(t => t.id === it.tier)) return null;
      const list = d.refinement.tiers[it.tier];
      for (let i = it.order - 1; i >= 0; i--) {
        const prev = list[i];
        if (EP.maxRank(prev, run) <= 0) continue;
        if (EP.rankOf(state, prev.id) >= 1) return [];
        const sub = prereqs(state, prev.id, (depth || 0) + 1); if (!sub) return null;
        return sub.concat([{ id: prev.id, to: 1 }]);
      }
      return [];
    }
    if (it.kind === 'tree') {
      const u = it.def, tr = d.training;
      if (tr.corruptRows.includes(u.row) && run !== 'corrupted') return null;
      if (Math.max(1, state.bestWave) < tr.rowWaves[u.row]) return null;
      for (const grp of tr.choiceGroups) if (grp.includes(id) && grp.some(o => o !== id && EP.rankOf(state, o) > 0)) return null;
      if (!u.req) return [];
      if (u.req.any.some(o => EP.rankOf(state, o) >= u.req.lv)) return [];
      let best = null, bestCost = Infinity;
      const skipB = u.req.any.includes('berserker') && EP.berserkerWasted(state);   // reach row 7 through Executioner instead
      for (const o of u.req.any) {
        if (EP.itemMax(state, o) < u.req.lv) continue;
        if (o === 'berserker' && skipB) continue;
        const sub = prereqs(state, o, (depth || 0) + 1); if (!sub) continue;
        const steps = sub.concat([{ id: o, to: u.req.lv }]);
        const c = stepsCost(state, steps);
        if (c < bestCost) { bestCost = c; best = steps; }
      }
      return best;
    }
    if (it.kind === 'gems') {   // gem bar upgrades chain like a refinery tier: each needs 1 rank of the one before it (this run's ranks)
      const list = d.gems.upgrades;
      for (let i = it.order - 1; i >= 0; i--) {
        const prev = list[i];
        if (EP.maxRank(prev, run) <= 0) continue;
        if (EP.rankOf(state, prev.id) >= 1) return [];
        const sub = prereqs(state, prev.id, (depth || 0) + 1); if (!sub) return null;
        return sub.concat([{ id: prev.id, to: 1 }]);
      }
      return [];
    }
    if (it.kind === 'snowPassive') {
      const list = d.snowflakes.passive, i = it.order;
      if (i === 0 || EP.rankOf(state, list[i - 1].id) >= 1) return [];
      const sub = prereqs(state, list[i - 1].id, (depth || 0) + 1); if (!sub) return null;
      return sub.concat([{ id: list[i - 1].id, to: 1 }]);
    }
    if (it.kind === 'snowActive' && it.def.requires && EP.rankOf(state, it.def.requires) < 1) {
      const sub = prereqs(state, it.def.requires, (depth || 0) + 1); if (!sub) return null;
      return sub.concat([{ id: it.def.requires, to: 1 }]);
    }
    if (it.kind === 'buddy' && EP.rankOf(state, id) > 0) return null;
    return [];
  }
  EP.prereqs = prereqs;
  function stepsCost(state, steps) {
    let c = 0; const tmp = {};
    for (const s of steps) {
      const from = tmp[s.id] != null ? tmp[s.id] : EP.rankOf(state, s.id);
      for (let r = from + 1; r <= s.to; r++) c += EP.itemCost(s.id, r, state.run);
      tmp[s.id] = Math.max(from, s.to);
    }
    return c;
  }
  EP.stepsCost = stepsCost;
  function applySteps(state, steps) {
    for (const s of steps) {
      if (EP.items[s.id].kind === 'buddy') { if (!EP.rankOf(state, s.id)) EP.setRank(state, s.id, 1); continue; }
      if (EP.rankOf(state, s.id) < s.to) EP.setRank(state, s.id, s.to);
      if (s.id === 'g_boon') state._newBoonPicks = (state._newBoonPicks || 0) + (s.to - (s.from || s.to - 1)) * EP.runCfg(state).boonsPerGemRank;
    }
  }
  EP.applySteps = applySteps;
  EP.runCfg = state => state.run === 'corrupted' ? EP.data.core.corruption : EP.data.core.normal;

  // Snowflake spending order (player consensus): passive upgrades first. Event upgrades open only once every passive
  // upgrade is maxed, and the first one also buys any missing Snowball, Blizzard and buddies. In the normal run Blizzard
  // (bundleNormal:false) is left out of that and ranked on its own: corruption resets it, so it has to pay back first.
  // Items marked normalRun:false wait for the corrupted run: Coal Sprite (buyable in the normal run,
  // but pets reset on corruption, so its 3,000 snowflakes aren't worth it before then).
  EP.snowPassivesMaxed = state => EP.data.snowflakes.passive.every(u => EP.rankOf(state, u.id) >= EP.maxRank(u, state.run));
  const snowRunOk = (state, def) => def.normalRun !== false || state.run === 'corrupted';
  // Hours for one more rank of a passive to earn back its snowflake cost at the current snowflake income.
  EP.passivePayback = function (state, u, manualCatch, st) {
    const r = EP.rankOf(state, u.id); if (r >= EP.maxRank(u, state.run)) return Infinity;
    st = st || EP.computeStats(state);
    const a = EP.snowIncome(state, st, manualCatch).perHour;
    const s2 = Object.assign({}, state, { snow: Object.assign({}, state.snow, { [u.id]: r + 1 }) });
    const gain = EP.snowIncome(s2, st, manualCatch).perHour - a;
    return gain > 0 ? EP.cost(u, r + 1) / gain : Infinity;
  };
  // Passives-first with a payback limit: a passive rank counts as done once it would take longer than
  // snowCut x hours left in the event to earn back its cost (default: a quarter of the time left;
  // tested against 0.5, 1 and no limit on 7 builds: as high at event end, and W500 up to 1.5 days sooner).
  function slowPassives(state, settings) {
    const out = {}; if (!settings || settings._hoursLeft == null) return out;
    const lim = settings._hoursLeft * (settings.snowCut != null ? settings.snowCut : 0.25), st = EP.computeStats(state);
    for (const u of EP.data.snowflakes.passive) if (EP.passivePayback(state, u, settings.manualCatch || 0, st) > lim) out[u.id] = 1;
    return out;
  }
  function snowGate(state) {
    const sf = EP.data.snowflakes, steps = [];
    sf.active.concat(sf.buddies).forEach(u => { if (snowRunOk(state, u) && !(u.bundleNormal === false && state.run !== 'corrupted') && EP.rankOf(state, u.id) < 1) steps.push({ id: u.id, to: 1 }); });
    return steps;
  }
  // All candidate purchases. settings.gems === 'none' hides gem bar upgrades.
  // withGated: also return event upgrades still waiting on the passives (marked gated), used only to price snowflakes.
  // A training node that opens from either of two parents (row 6 from Footwork or Miner's Grit, say) has one route per
  // parent. Each route becomes its own candidate, so the ranking weighs what the parent levels give as well as their
  // cost, and the best route wins (it used to take the cheapest, even when that parent's levels were nearly worthless).
  function treeRoutes(state, id) {
    const it = EP.items[id]; if (!it || it.kind !== 'tree' || !it.def.req) return null;
    const u = it.def;
    if (u.req.any.length < 2 || u.req.any.some(o => EP.rankOf(state, o) >= u.req.lv)) return null;
    if (prereqs(state, id) === null) return null;   // row not open yet, or the other choice node is taken
    const routes = [], skipB = u.req.any.includes('berserker') && EP.berserkerWasted(state);
    for (const o of u.req.any) {
      if (EP.itemMax(state, o) < u.req.lv) continue;
      if (o === 'berserker' && skipB) continue;
      const sub = prereqs(state, o, 1); if (!sub) continue;
      routes.push({ via: o, steps: sub.concat([{ id: o, to: u.req.lv }]) });
    }
    return routes.length > 1 ? routes : null;
  }
  // Berserker vs Executioner (row 6, one per run). Attack time is capped at 0.4 s, and every other attack-speed source
  // maxed (Swiftness, Lighter Blade, T4 Attack Time, Quickstep Wraps, Storm Blade) already reaches 0.39 s, so in the
  // corrupted run Berserker ends up adding nothing while Executioner's crit damage keeps paying. Picked greedily at
  // row 6, Berserker often won on its early speed and cost the run (Book1 early corrupted builds: W500 12-18 h later,
  // 20-33 waves lower by the event end; late builds at the cap: Executioner 5-20 waves further per run).
  EP.berserkerWasted = function (state) {
    if (state.run !== 'corrupted' || EP.rankOf(state, 'executioner') > 0 || EP.rankOf(state, 'berserker') > 0) return false;
    // today's attack time plus what every unbought level of the other speed sources would still take off
    let raw = EP.computeStats(state).player.atkTimeRaw;
    for (const id in EP.items) { const it = EP.items[id], e = it.def.effectsCorrupt || it.def.effects || {};
      if (id === 'berserker' || !(e.atkTime < 0) || it.kind === 'buddy') continue;
      const mx = it.kind === 'boon' ? it.def.max : EP.maxRank(it.def, state.run);
      raw += Math.max(0, mx - EP.rankOf(state, id)) * e.atkTime; }
    return raw <= EP.data.core.caps.atkTimeMin + 1e-9;
  };
  EP.candidates = function (state, settings, withGated) {
    const out = [];
    const byValue = !settings || settings.snowOrder !== 'passives';   // 'value' (default): everything by value, no passives-first rule
    const slow = byValue ? {} : slowPassives(state, settings);
    const passivesMaxed = byValue || EP.data.snowflakes.passive.every(u => slow[u.id] || EP.rankOf(state, u.id) >= EP.maxRank(u, state.run));
    const noBerserker = EP.berserkerWasted(state);
    for (const id in EP.items) {
      const it = EP.items[id];
      if (it.kind === 'boon') continue;
      if (it.kind === 'gems' && settings && settings.gems === 'none' && !settings._allowGems) continue;
      if ((it.kind === 'snowActive' || it.kind === 'buddy') && !snowRunOk(state, it.def)) continue;
      // Blizzard in the normal run: only once it earns its price back within its payback limit (corruption resets it)
      if (it.def.paybackNormalH && state.run !== 'corrupted' && EP.passivePayback(state, it.def, settings && (settings._catch != null ? settings._catch : settings.manualCatch) || 0) > it.def.paybackNormalH) continue;
      const gated = it.kind === 'snowEvent' && !passivesMaxed;
      if (gated && !withGated) continue;
      if (slow[id]) continue;   // passive that would no longer pay back in time
      if (id === 'berserker' && noBerserker) continue;   // capped attack speed: take Executioner instead
      const max = EP.itemMax(state, id), r = EP.rankOf(state, id);
      if (r >= max) continue;
      const routes = treeRoutes(state, id);
      if (routes) {
        for (const rt of routes) { const steps = rt.steps.concat([{ id, to: r + 1, from: r }]); out.push({ id, key: id + '@' + rt.via, via: rt.via, cur: EP.currencyOf(id), steps, cost: stepsCost(state, steps), rank: r + 1, max, kind: it.kind, name: it.def.name, bundle: true, gated }); }
        continue;
      }
      let pre = prereqs(state, id); if (!pre) continue;
      if (it.kind === 'snowEvent' && !gated) pre = snowGate(state).concat(pre);
      const steps = pre.concat([{ id, to: r + 1, from: r }]);
      out.push({ id, key: id, cur: EP.currencyOf(id), steps, cost: stepsCost(state, steps), rank: r + 1, max, kind: it.kind, name: it.def.name, bundle: pre.length > 0, gated });
    }
    return out;
  };

  // ---------- buddies: expected level after `events` kills / nodes
  EP.buddyLevelAfter = function (def, level, events) {
    let L = Math.max(1, level), left = events;
    while (L < def.max) { const need = def.odds1 * Math.pow(def.oddsGrowth, L - 1); if (left < need) { L += left / need; break; } left -= need; L++; }
    return Math.min(def.max, L);
  };

  // ---------- boons: rank unowned boon levels by extra waves (used for boss picks and the "best boons" list)
  EP.assignBoonPicks = function (state, picks, ctx, ranking) {
    const d = EP.data;
    ranking = ranking || EP.boonOrder(state, ctx);
    for (let i = 0; i < picks; i++) {
      const next = ranking.find(b => (state.boons[b] || 0) < EP.items[b].def.max);
      if (next) state.boons[next] = (state.boons[next] || 0) + 1; else state.extraBoonPicks = (state.extraBoonPicks || 0) + 1;
    }
  };
  // The game offers 3 boons per pick, not the whole pool. Chance that each boon is the best one offered, for a player who
  // takes the highest on `ranking`: [{ id, p }], best first. Empty once every boon is maxed.
  EP.offerOdds = function (state, ranking) {
    const o = EP.data.boons.offer, W = o.weights, rar = Object.keys(W);
    const left = ranking.filter(b => (state.boons[b] || 0) < EP.items[b].def.max);
    const n = {}; rar.forEach(r => { n[r] = 0; }); left.forEach(b => { n[EP.items[b].def.rarity]++; });
    const total = rar.reduce((a, r) => a + n[r] * W[r], 0);
    // chance that none of the boons taken out of n is drawn (n = boons still allowed, total = weight of the whole pool)
    const none = (n, total, draws) => { if (!draws || total <= 0) return 1; let p = 0; for (const r of rar) if (n[r] > 0) { n[r]--; p += (n[r] + 1) * W[r] / total * none(n, total - W[r], draws - 1); n[r]++; } return p; };
    const draws = Math.min(o.count, left.length); let before = 1; const out = [];
    for (const id of left) { n[EP.items[id].def.rarity]--; const after = none(n, total, draws); out.push({ id, p: before - after }); before = after; }
    return out;
  };
  // Boon picks in a forecast: each boon turns up about as often as real offers allow (a boon with a 5% chance per pick comes
  // around pick 15, not at once). No luck involved, so the same build always gives the same forecast.
  EP.assignBoonOffers = function (state, picks, ranking) {
    ranking = ranking || EP.boonOrder(state, null);
    const credit = state._boonCredit = Object.assign({}, state._boonCredit);
    for (let i = 0; i < picks; i++) {
      const odds = EP.offerOdds(state, ranking);
      if (!odds.length) { state.extraBoonPicks = (state.extraBoonPicks || 0) + 1; continue; }
      // the boon closest to (or furthest past) the pick where half of all players have it: chances adding up to ln 2
      let top = null, due = Infinity; for (const x of odds) { credit[x.id] = (credit[x.id] || 0) + x.p; const d = x.p > 1e-9 ? (Math.LN2 - credit[x.id]) / x.p : Infinity; if (!top || d < due - 1e-9) { top = x.id; due = d; } }
      credit[top]--; state.boons[top] = (state.boons[top] || 0) + 1;
    }
  };
  // A state with new boon picks, valued as the average over what can be offered.
  EP.evalOffers = function (state, ctx, ranking) {
    const picks = state._newBoonPicks; const s = clone(state); delete s._newBoonPicks; ranking = ranking || EP.boonOrder(s, null);
    const odds = EP.offerOdds(s, ranking);
    // Every boon maxed: the new picks give the empty pool bonus. A stored count needs them added; without one, the count is
    // worked out from the picks earned, which already has them (counting up from nothing would drop all the earlier ones).
    if (!odds.length) { if (s.extraBoonPicks != null) s.extraBoonPicks += picks; return EP.evalState(s, ctx); }
    const b = EP.evalState(s, ctx), out = { front: b.front, income: Object.assign({}, b.income) };
    for (const x of odds) { if (x.p < 1e-4) continue; const s2 = clone(s); s2.boons[x.id] = (s2.boons[x.id] || 0) + 1; const m = EP.evalState(s2, ctx);
      out.front += picks * x.p * (m.front - b.front); for (const k in m.income) out.income[k] = (out.income[k] || 0) + picks * x.p * (m.income[k] - (b.income[k] || 0)); }
    return out;
  };
  // Order of boon ids, best first. Uses the model when ctx given, else the data's defaultRank.
  EP.boonOrder = function (state, ctx) {
    const list = EP.data.boons.boons.filter(b => !b.avoid || true);
    if (!ctx || !ctx.model) return list.slice().sort((a, b) => a.defaultRank - b.defaultRank).map(b => b.id);
    return EP.rankBoons(state, ctx).map(x => x.id);
  };
  EP.rankBoons = function (state, ctx) {
    const base = EP.evalState(state, ctx), out = [];
    for (const b of EP.data.boons.boons) {
      const r = state.boons[b.id] || 0; if (r >= b.max) continue;
      const s = clone(state); s.boons[b.id] = r + 1;
      const m = EP.evalState(s, ctx);
      const inc = incomeValue(base, m, ctx);
      out.push({ id: b.id, name: b.name, rarity: b.rarity, rank: r, max: b.max, dFront: m.front - base.front, value: m.front - base.front + inc, avoid: !!b.avoid });
    }
    out.sort((a, b) => b.value - a.value || a.rank - b.rank);
    return out;
  };

  // ---------- one state's numbers
  // ctx: { share (0..1 online), checkInH, bins, horizonH, keepH, lambda }
  // horizonH: hours of extra income that count (up to 24, less when the run ends sooner). keepH: the same for upgrades that
  // are kept through corruption, set only when the run ends by corrupting.
  // Share of closed-game time that still earns offline progress. Offline progress stops after offlineCapH away. The day's
  // closed time is one long stretch (awayH, e.g. sleep, when the game is closed then) plus check-ins every checkInH.
  EP.offlineFactor = ctx => {
    const cap = ctx.offlineCapH || Infinity, ci = Math.max(0.5, ctx.checkInH || 6), off = 24 * (1 - Math.min(1, Math.max(0, ctx.share || 0)));
    if (off <= 1e-9) return 1;
    const G = ctx.awayH > 0 ? Math.min(off, Math.max(ctx.awayH, ci)) : 0;
    return (Math.min(G, cap) + (off - G) * Math.min(1, cap / ci)) / off;
  };
  // Average hours between visits, for queues that only refill when you check in: check-ins every checkInH while
  // awake, plus one long stretch of awayH (game open or not).
  EP.refillEveryH = ctx => {
    const ci = Math.max(0.25, ctx.checkInH || 6), G = Math.min(24, Math.max(0, ctx.awayH || 0));
    return G <= ci ? ci : 24 / ((24 - G) / ci + 1);
  };
  EP.evalState = function (state, ctx) {
    const d = EP.data, st = EP.computeStats(state), share = ctx.share;
    const bins = ctx.bins || 64, best = Math.max(1, state.bestWave);
    const L = share > 0 ? EP.survival(st, { bins }) : null;
    const O = share < 1 ? EP.survival(st, { offline: true, bins }) : null;
    const mix = (f) => (L ? share * f(L) : 0) + (O ? (1 - share) * f(O) : 0);
    // Offline progress stops at the account's offline cap (12 h, 24 h for founders): with check-ins further apart
    // than that, only cap / check-in of the time away counts. k scales everything earned while the game is closed.
    const k = EP.offlineFactor(ctx), live = share + (1 - share) * k;
    const rate = (f) => (L ? share * f(L) : 0) + (O ? (1 - share) * k * f(O) : 0);
    const front = mix(x => x.expEnd);
    const coinsPerH = rate(x => x.coinsPerSec) * 3600;
    const killsPerH = rate(x => x.killsPerRun / Math.max(1, x.secPerRun)) * 3600;
    const ore = EP.oreIncome(st, best, false, ctx.manualMine || 0);
    const bars = {};
    const tiers = EP.unlockedTiers(state.run, best);
    tiers.forEach(t => {
      const fromOre = ore.perSec[t.id] * 3600 / t.oresPerBar;
      const smeltCap = 3600 / EP.smeltSeconds(st, t.id);
      const manualCap = EP.autoCraftOwned(state, t.id) ? Infinity : d.refining.queueMax / EP.refillEveryH(ctx);
      bars[t.id] = Math.min(fromOre, smeltCap, manualCap) * live;
    });
    const gemBarCap = Math.min(3600 / EP.smeltSeconds(st, 'gem'), EP.autoCraftOwned(state, 'gem') ? Infinity : d.refining.queueMax / EP.refillEveryH(ctx)) * live;
    const snow0 = EP.snowIncome(state, st, ctx.manualCatch != null ? ctx.manualCatch : share), snow = live < 1 ? Object.assign({}, snow0, { perHour: snow0.perHour * live }) : snow0;
    const nodesPerH = ore.spawnsPerSec * ore.minedShare * 3600 * live;
    return { st, L, O, front, coinsPerH, killsPerH, bars, gemBarCap, snowPerH: snow.perHour, snow, ore, nodesPerH,
      income: Object.assign({ coins: coinsPerH, snow: snow.perHour }, bars) };
  };

  function incomeValue(base, m, ctx, id) {
    if (!ctx.lambda) return 0;
    let v = 0; const h = id && ctx.keepH && EP.items[id].kind === 'gems' ? ctx.keepH : ctx.horizonH;
    for (const c in ctx.lambda) {
      const di = (m.income[c] || 0) - (base.income[c] || 0);
      if (di) v += di * h * ctx.lambda[c];
    }
    return v;
  }

  // λ: waves one unit of each currency is worth. A unit is worth what it buys: spend the income expected over the
  // horizon on that currency's best upgrades, in order, and average waves per unit over that spend. An upgrade's
  // waves count its direct gain plus extra income in OTHER currencies at their λ (its own currency's income is left
  // out here, so λ never feeds on itself; it is added when the upgrade is valued). A few passes let currencies that
  // buy each other's income settle. Starts from direct waves only.
  EP.currencyWorth = function (base, evals, horizonH) {
    let lambda = {};
    for (let pass = 0; pass < 4; pass++) {
      const by = {};
      evals.forEach(({ c, m }) => {
        if (!c.cost) return;
        let v = m.front - base.front;
        if (pass) for (const k in lambda) if (k !== c.cur) { const di = (m.income[k] || 0) - (base.income[k] || 0); if (di) v += di * horizonH * lambda[k]; }
        if (v > 0) (by[c.cur] = by[c.cur] || []).push({ v, cost: c.cost });
      });
      const next = {};
      for (const k in by) {
        const l = by[k].sort((a, b) => b.v / b.cost - a.v / a.cost);
        const budget = Math.max((base.income[k] || 0) * horizonH, l.reduce((a, x) => Math.min(a, x.cost), Infinity));
        let v = 0, spent = 0;
        for (const x of l) if (spent + x.cost <= budget) { v += x.v; spent += x.cost; }
        next[k] = spent ? v / spent : l[0].v / l[0].cost;
      }
      lambda = next;
    }
    return lambda;
  };

  // Value every candidate. Returns { base, list: [{...cand, dFront, dIncome, value, score}], lambda, byCur }
  EP.rankCandidates = function (state, ctx, settings, cache) {
    const base = EP.evalState(state, ctx);
    const cands = EP.candidates(state, Object.assign({}, settings, { _hoursLeft: ctx.hoursLeft, _catch: ctx.manualCatch }), true);   // gated event upgrades still set what a snowflake is worth
    const boonRank = ctx.boonRanking || null;
    const evals = cands.map(c => {
      const key = c.steps.map(s => s.id + ':' + s.to).join(',');
      let m = cache && cache[key];
      if (!m) {
        const s = clone(state); applySteps(s, c.steps);
        if (c.kind === 'buddy') {                                   // value at the level expected half-way through the horizon
          const def = EP.items[c.id].def, ev = def.levelsOn === 'kills' ? base.killsPerH : base.nodesPerH;
          s.buddies[c.id] = Math.max(1, Math.floor(EP.buddyLevelAfter(def, 1, ev * ctx.horizonH / 2)));
        }
        const r = s._newBoonPicks ? EP.evalOffers(s, ctx, boonRank) : EP.evalState(s, ctx);
        m = { front: r.front, income: r.income };
        if (cache) cache[key] = m;
      }
      // For a bundle, also the state with only its prerequisite steps, so the upgrade's own share of the value is known
      let mp = null;
      if (c.steps.length > 1) {
        const pre = c.steps.slice(0, -1), pkey = pre.map(s => s.id + ':' + s.to).join(',');
        mp = cache && cache[pkey];
        if (!mp) {
          const s = clone(state); applySteps(s, pre);
          const r = s._newBoonPicks ? EP.evalOffers(s, ctx, boonRank) : EP.evalState(s, ctx); mp = { front: r.front, income: r.income };
          if (cache) cache[pkey] = mp;
        }
      }
      return { c, m, mp };
    });
    const lambda = EP.currencyWorth(base, evals, ctx.horizonH);
    const vctx = Object.assign({}, ctx, { lambda });
    const list = evals.filter(({ c }) => !c.gated).map(({ c, m, mp }) => {
      const dFront = m.front - base.front;
      const dIncome = {}; for (const k in m.income) { const di = m.income[k] - (base.income[k] || 0); if (Math.abs(di) > 1e-9) dIncome[k] = di; }
      let value = dFront + incomeValue(base, m, vctx, c.id);
      // Auto Catch is kept through corruption: when the goal is in the corrupted run, count its snowflake gain once more for that run
      if (ctx.carryAC && state.run === 'normal' && c.id === 's_autocatch' && lambda.snow) value += ((m.income.snow || 0) - (base.income.snow || 0)) * (ctx.keepH || ctx.horizonH) * lambda.snow;
      // A bundle is only worth buying for the upgrade at its end. If that upgrade adds nothing itself (Miner's Grit's
      // tap damage, say), the bundle's value came from its prerequisites alone; those are candidates of their own, so
      // the bundle scores 0 here. ownValue is the end upgrade's own value, used for its later ranks.
      let ownValue = value;
      if (mp) { ownValue = value - ((mp.front - base.front) + incomeValue(base, mp, vctx, c.id)); if (ownValue <= 1e-9) value = 0; }
      return Object.assign({}, c, { dFront, dIncome, value, ownValue, score: c.cost > 0 ? value / c.cost : 0 });
    });
    // Auto Gem Bar Refining only makes gem bars craft sooner: it adds no waves or income, so the bundle rule above scores
    // it 0. Without it the refinery crafts one queue per check-in, so with more gems waiting than a queue holds it goes
    // ahead of every other gem bar upgrade (ctx.gemsWaiting: gems the plan turns into gem bars).
    if (EP.gemCraftFirst(state, ctx.gemsWaiting)) {
      const gid = EP.autoCraftIds.gem, top = Math.max(1e-6, ...list.filter(x => x.cur === 'gemBars' && x.id !== gid).map(x => x.score));
      list.forEach(x => { if (x.id === gid) { x.score = 2 * top; x.value = x.ownValue = x.score * x.cost; } });
    }
    const routes = list, best = {};
    for (const x of routes) if (!best[x.id] || x.score > best[x.id].score) best[x.id] = x;
    const uniq = routes.filter(x => best[x.id] === x);
    const byCur = {};
    EP.CURRENCIES.forEach(k => { byCur[k] = uniq.filter(x => x.cur === k).sort((a, b) => b.score - a.score || a.cost - b.cost); });
    return { base, list: uniq, routes, lambda, byCur };
  };

  // Leftovers: once nothing that adds value is left for a currency (bars, coins or snowflakes; never gem bars, since gems
  // have other uses), its upgrades that add nothing or nearly nothing (Resource Tap Damage for Holly Bars, say) are the
  // only use left for it, so they're bought cheapest first. Snowflakes wait while Event Upgrades are still held back.
  EP.leftoverOk = function (state, settings, cur) {
    if (cur === 'gemBars') return false;
    return !(cur === 'snow' && EP.candidates(state, settings, true).some(c => c.gated && c.cur === 'snow'));
  };
  EP.leftovers = function (list) { return list.filter(x => x.cost > 0).sort((a, b) => a.cost - b.cost); };
  // Shopping list for one currency: buy in score order; save for a better item when it is close.
  EP.buyPlan = function (sorted, have, incomePerH, checkInH, leftover) {
    const plan = []; let money = have; let saving = null;
    let useful = sorted.filter(x => x.value > 1e-6);
    if (!useful.length && leftover) useful = EP.leftovers(sorted);
    for (const x of useful) {
      if (saving) {   // only cheap fillers (≤10% of the target) once we are saving
        if (x.cost <= saving.cost * 0.1 && x.cost <= money - 0) { plan.push(x); money -= x.cost; }
        continue;
      }
      if (x.cost <= money) { plan.push(x); money -= x.cost; continue; }
      const waitH = incomePerH > 0 ? (x.cost - money) / incomePerH : Infinity;
      saving = Object.assign({ waitH }, x);
    }
    return { buy: plan, saving, left: money };
  };

  // ---------- corruption
  EP.corrupt = function (state, wallet) {
    const d = EP.data, s = EP.emptyState('corrupted');
    s.gems = clone(state.gems || {});
    for (const u of d.snowflakes.passive) if (u.keptOnCorruption && state.snow[u.id]) s.snow[u.id] = state.snow[u.id];
    s.bestWave = 0;
    const picks = d.core.corruption.startingBoons + (s.gems.g_boon || 0) * d.core.corruption.boonsPerGemRank;
    s._pendingPicks = picks;
    const w = { coins: 0, snow: 0, gems: wallet.gems || 0, bars: { gem: (wallet.bars && wallet.bars.gem) || 0 } };
    return { state: s, wallet: w };
  };

  // ---------- forecast
  // input: { state, wallet, goal:{run,wave}, hoursLeft, settings:{share, checkInH, gems:'none'|'mine'}, extraGems, budgetMs, coarse }
  const FILL_MAX = 0.1, FILL_BLOCK = 0.25;
  // How sure a wave has to be before the forecast counts it. An even chance (0.5) ran about 13% ahead of real players after 16 h,
  // as nobody follows the plan perfectly; 0.9 is within a few percent at every time span (DEVLOG, 2026-12-16).
  const SURE = 0.9;
  EP.forecast = function (input) {
    const d = EP.data, t0 = Date.now(), budget = input.budgetMs || 180000, onProgress = input.onProgress || null;
    let state = clone(input.state); const wallet = clone(input.wallet || {});
    wallet.bars = wallet.bars || {}; ['t1', 't2', 't3', 't4', 't5', 'gem'].forEach(k => wallet.bars[k] = wallet.bars[k] || 0);
    wallet.coins = wallet.coins || 0; wallet.snow = wallet.snow || 0; wallet.gems = (wallet.gems || 0) + (input.extraGems || 0);
    // ore already mined counts as bars (smelting time ignored at the start)
    if (wallet.ores) for (const t of d.refining.tiers) if (t.nodeHp && wallet.ores[t.id]) wallet.bars[t.id] += Math.floor(wallet.ores[t.id] / t.oresPerBar);
    state.bestWave = Math.max(1, state.bestWave || 1);
    if (state.extraBoonPicks == null) state.extraBoonPicks = EP.extraBoonPicks(state);   // later picks past the pool are counted as they happen
    // Boon picks follow the best wave: whenever picks earned run ahead of the picks entered (boon levels plus picks past
    // the full pool), the difference is placed, the same way as every later pick. So a best wave raised without adding
    // its boons doesn't look like lost picks, and boons entered ahead of the best wave aren't counted twice.
    const owedPicks = () => EP.boonPicksEarned(state) - (EP.data.boons.boons.reduce((a, x) => a + Math.min(state.boons[x.id] || 0, x.max), 0) + (state.extraBoonPicks || 0));
    state.boons = Object.assign({}, state.boons);
    if (owedPicks() > 0) EP.assignBoonOffers(state, owedPicks(), EP.boonOrder(state, null));
    const S = input.settings, goal = input.goal, coarse = !!input.coarse;
    const useGems = S.gems !== 'none' || input.extraGems > 0, craftGems = useGems && !S.gemBarsOnly;   // gemBarsOnly: spend the gem bars held, craft none
    const settings = Object.assign({}, S, { _allowGems: useGems });
    if (!useGems) settings.gems = 'none';
    const ctxBase = { share: S.share, checkInH: S.checkInH, awayH: S.awayH, offlineCapH: S.offlineCapH, bins: coarse ? 40 : 48, manualCatch: S.manualCatch, manualMine: S.manualMine || 0, carryAC: goal.run === 'corrupted' };
    const timeline = [], buys = [], events = [];
    let t = 0, stepEnd = 0, reachedAt = null, lastRank = -1e9, ranked = null, corruptedAt = null, cache = {}; const rebought = new Set(), freshCache = {};
    // upgrades touching a capped stat (attack time 0.4 s, dodge, crit chance, auto mine, max on field): only these lose
    // value suddenly from one rank to the next, so only these are re-valued between rankings
    const CAPPED = ['atkTime', 'dodge', 'critCh', 'autoMine', 'maxField'], cappedMemo = {};
    const capped = id => { if (cappedMemo[id] == null) { const it = EP.items[id], e = Object.assign({}, it.def.effects || {}, it.def.effectsCorrupt || {}); cappedMemo[id] = it.kind !== 'buddy' && CAPPED.some(k => e[k]); } return cappedMemo[id]; };
    const maxH = input.hoursLeft;
    const rewardsClaimed = {};
    const claimRewards = () => {
      const list = d.rewards[state.run] || [];
      for (const r of list) { const k = state.run + r.wave; if (!rewardsClaimed[k] && state.bestWave >= r.wave) { rewardsClaimed[k] = 1; if (r.gems) { wallet.gems += r.gems; events.push({ h: stepEnd, text: 'W' + r.wave + ' reward: ' + r.gems + ' gems' }); } } }
    };
    // rewards at or below the starting best wave were already claimed
    for (const r of d.rewards[state.run] || []) if (state.bestWave >= r.wave) rewardsClaimed[state.run + r.wave] = 1;
    let truncated = false, gemsSpent = 0, miss = {};
    // Income only counts until the run ends: at the goal, or at corruption, which resets what it buys. When that end is known,
    // the last 24 h before it are planned again with income valued up to the end only. The first plan stays if that's slower.
    const LAST_H = 24, LAST_RANK = 8; let snaps = [], endAt = null, first = null, replanned = false, shown = 0;
    const snap = () => ({ t, gemsSpent, miss: Object.assign({}, miss), state: clone(state), wallet: clone(wallet), claimed: clone(rewardsClaimed), n: [timeline.length, buys.length, events.length] });
    const back = s => { t = s.t; gemsSpent = s.gemsSpent; miss = s.miss; state = s.state; for (const k in wallet) delete wallet[k]; Object.assign(wallet, s.wallet);
      for (const k in rewardsClaimed) delete rewardsClaimed[k]; Object.assign(rewardsClaimed, s.claimed); [timeline, buys, events].forEach((a, i) => { a.length = s.n[i]; });
      ranked = null; cache = {}; rebought.clear(); for (const k in freshCache) delete freshCache[k]; };
    const keepFirst = () => { const f = first; first = null; back(Object.assign({}, f, { n: f.from })); [timeline, buys, events].forEach((a, i) => a.push(...f.tail[i])); };
    const ended = () => state.run === goal.run ? state.bestWave >= goal.wave : state.run === 'normal' && goal.run === 'corrupted' && state.bestWave >= d.core.corruptionUnlockWave;
    const gemCap = input.gemCap != null ? input.gemCap : Infinity;
    while (t < maxH) {
      if (Date.now() - t0 > budget) { if (first) keepFirst(); truncated = true; break; }   // safety net only: a forecast normally runs to the end
      if (onProgress) onProgress(shown = Math.max(shown, t), maxH);
      if (!replanned) {
        const done = ended();
        if (done && !first && snaps.length) {
          const s = snaps.find(x => x.t >= t - LAST_H) || snaps[snaps.length - 1];
          first = Object.assign(snap(), { tail: [timeline, buys, events].map((a, i) => a.slice(s.n[i])), from: s.n }); endAt = t; back(s); continue;
        }
        if (first && (done || t >= endAt)) {
          if (!done) keepFirst();
          first = endAt = null; replanned = true; snaps = [];
        }
        if (!first) { while (snaps.length && snaps[0].t < t - LAST_H) snaps.shift(); if (!done) snaps.push(snap()); }
      }
      if (state.run === goal.run && state.bestWave >= goal.wave) { reachedAt = t; break; }
      if (state.run === 'normal' && goal.run === 'corrupted' && state.bestWave >= d.core.corruptionUnlockWave) {
        const c = EP.corrupt(state, wallet); state = c.state; Object.keys(wallet).forEach(k => delete wallet[k]); Object.assign(wallet, c.wallet);
        wallet.bars = Object.assign({ t1: 0, t2: 0, t3: 0, t4: 0, t5: 0 }, wallet.bars);
        state.bestWave = 1; miss = {}; replanned = false; corruptedAt = t; events.push({ h: t, text: 'Corrupt' }); ranked = null; cache = {};
        EP.assignBoonOffers(state, state._pendingPicks, ctxBase.boonRanking); delete state._pendingPicks;
      }
      stepEnd = Math.min(maxH, t + (coarse ? (t < 24 ? 2 : 6) : (t < 12 ? 0.5 : t < 48 ? 1 : t < 120 ? 3 : 6)));   // the last step stops at the event end
      const dt = stepEnd - t;   // what a step reaches is known by its end: the goal time, timeline and reward events all use that
      const keepH = Math.max(1, Math.min(24, maxH - t)), horizonH = endAt != null ? Math.max(1, Math.min(keepH, endAt - t)) : keepH;
      const ctx = Object.assign({}, ctxBase, { horizonH, hoursLeft: maxH - t, gemsWaiting: craftGems ? wallet.gems : 0 });
      if (endAt != null && state.run !== goal.run) ctx.keepH = keepH;
      // re-rank: often early, less later
      const rerankEvery = endAt != null ? LAST_RANK : coarse ? (t < 96 ? 12 : 48) : (t < 24 ? 4 : t < 96 ? 18 : 72);
      ctx.bins = t < 48 && !coarse ? ctxBase.bins : 40;
      if (!ranked || t - lastRank >= rerankEvery) {
        ctxBase.boonRanking = EP.boonOrder(state, null);
        ranked = EP.rankCandidates(state, ctx, settings, cache); lastRank = t; cache = {}; rebought.clear();
      }
      // gems -> gem bars (smelting)
      if (craftGems && wallet.gems >= d.gems.gemsPerBar) {
        const m0 = EP.evalState(state, ctx);
        const nb = Math.min(Math.floor(wallet.gems / d.gems.gemsPerBar), m0.gemBarCap * dt);
        wallet.bars.gem += nb; wallet.gems -= nb * d.gems.gemsPerBar;
      }
      // buy greedily per currency
      for (const cur of EP.CURRENCIES) {
        const have = () => cur === 'coins' ? wallet.coins : cur === 'snow' ? wallet.snow : cur === 'gemBars' ? wallet.bars.gem : wallet.bars[cur];
        const spend = v => { if (cur === 'coins') wallet.coins -= v; else if (cur === 'snow') wallet.snow -= v; else if (cur === 'gemBars') wallet.bars.gem -= v; else wallet.bars[cur] -= v; };
        if (cur === 'gemBars' && !useGems) continue;
        let guard = 0;
        while (guard++ < 200) {
          // refresh costs/validity of cached ranking for this currency; value per rank kept from last ranking
          const fresh = EP.candidates(state, cur === 'snow' ? Object.assign({}, settings, { _hoursLeft: maxH - t }) : settings).filter(c => c.cur === cur);
          if (!fresh.length) break;
          // value per rank kept from the last ranking; once a bundle's prerequisites are bought, later ranks get only
          // the upgrade's own value, not the prerequisites' value again
          // An upgrade bought since the last ranking gets its next rank valued afresh: its value can fall off a cliff at a
          // cap (Lighter Blade past the 0.4 s attack time cap only adds +1 attack), and the kept value overbought it.
          let baseNow = null, statsNow = null;
          // does this rank run into a cap (part of its effect lost)? Only then is the kept value wrong
          const clipped = c => { const fk = 'c:' + c.key + '#' + buys.length; if (freshCache[fk] != null) return freshCache[fk];
            if (!statsNow) statsNow = EP.computeStats(state).player;
            const s2 = clone(state); applySteps(s2, c.steps); const p2 = EP.computeStats(s2).player, it = EP.items[c.id], e = Object.assign({}, it.def.effects || {}, it.def.effectsCorrupt || {});
            return (freshCache[fk] = CAPPED.some(k => e[k] && Math.abs((p2[k] - statsNow[k]) - e[k]) > 1e-6)); };
          const freshValue = c => { const fk = c.key + '#' + buys.length; if (freshCache[fk] != null) return freshCache[fk]; if (!baseNow) baseNow = EP.evalState(state, ctx);
            const s2 = clone(state); applySteps(s2, c.steps); const m = s2._newBoonPicks ? EP.evalOffers(s2, ctx, ctxBase.boonRanking) : EP.evalState(s2, ctx); return (freshCache[fk] = Math.max(0, (m.front - baseNow.front) + incomeValue(baseNow, m, { lambda: ranked.lambda, horizonH: ctx.horizonH, keepH: ctx.keepH }, c.id))); };
          const valueOf = c => { if (rebought.has(c.id) && capped(c.id) && clipped(c)) return freshValue(c); const x = (ranked.routes || ranked.list).find(r => r.key === c.key) || ranked.list.find(r => r.id === c.id); if (!x) return 0; return x.steps.length !== c.steps.length ? Math.max(0, x.ownValue != null ? x.ownValue : x.value) : x.value; };
          fresh.forEach(c => { c.value = valueOf(c); c.score = c.cost ? c.value / c.cost : 0; });
          fresh.sort((a, b) => b.score - a.score);
          const capOk = c => cur !== 'gemBars' || gemsSpent + c.cost * d.gems.gemsPerBar <= gemCap;
          let top = fresh.find(c => c.value > 1e-6 && capOk(c));
          if (!top && !fresh.some(c => c.value > 1e-6) && EP.leftoverOk(state, settings, cur)) top = EP.leftovers(fresh)[0];
          if (!top) break;
          if (top.cost <= have()) { if (cur === 'gemBars') gemsSpent += top.cost * d.gems.gemsPerBar; spend(top.cost); applySteps(state, top.steps); top.steps.forEach(x => rebought.add(x.id)); buys.push({ h: t, id: top.id, to: top.rank, cur, cost: top.cost, steps: top.steps.map(x => ({ id: x.id, to: x.to })) });
            if (state._newBoonPicks) { EP.assignBoonOffers(state, state._newBoonPicks, ctxBase.boonRanking); delete state._newBoonPicks; }
            if (EP.items[top.id].kind === 'buddy') state.buddies[top.id] = 1;
            continue; }
          // cheap filler while saving: the best-scoring upgrade that costs no more than a quarter of the target goes
          // first, and is bought only if it's affordable and small (10% of the target). A lower-scoring upgrade never
          // jumps ahead of it (e.g. Vitality at 87k must not go before Bigger Body at 104k, which gives twice the HP).
          const next = fresh.find(c => c !== top && c.value > 1e-6 && capOk(c) && c.cost <= top.cost * FILL_BLOCK);
          const filler = next && next.cost <= have() && next.cost <= top.cost * FILL_MAX ? next : null;
          if (filler) { if (cur === 'gemBars') gemsSpent += filler.cost * d.gems.gemsPerBar; spend(filler.cost); applySteps(state, filler.steps); filler.steps.forEach(x => rebought.add(x.id)); buys.push({ h: t, id: filler.id, to: filler.rank, cur, cost: filler.cost, steps: filler.steps.map(x => ({ id: x.id, to: x.to })) });
            if (state._newBoonPicks) { EP.assignBoonOffers(state, state._newBoonPicks, ctxBase.boonRanking); delete state._newBoonPicks; }
            continue; }
          break;
        }
      }
      // earn and progress over dt
      const m = EP.evalState(state, ctx);
      wallet.coins += m.coinsPerH * dt; wallet.snow += m.snowPerH * dt;
      for (const k in m.bars) wallet.bars[k] += m.bars[k] * dt;
      // best wave: the highest wave that some run since now (or since corrupting) has reached with a 9 in 10 chance (SURE). The chances
      // add up over the steps, so the answer doesn't depend on how long a step is. miss[w]: chance that no run has reached w yet.
      const runsL = m.L ? S.share * dt * 3600 / m.L.secPerRun : 0, runsO = m.O ? (1 - S.share) * EP.offlineFactor(ctxBase) * dt * 3600 / m.O.secPerRun : 0;
      let w = state.bestWave;
      for (let wv = state.bestWave + 1; wv < 3000; wv++) {
        const pl = m.L ? m.L.pReach(wv) : 0, po = m.O ? m.O.pReach(wv) : 0;
        if (pl <= 0 && po <= 0 && miss[wv] == null) break;
        miss[wv] = (miss[wv] == null ? 1 : miss[wv]) * Math.pow(1 - pl, runsL) * Math.pow(1 - po, runsO);
        if (miss[wv] <= 1 - SURE) w = wv;
      }
      const oldBest = state.bestWave;
      if (w > oldBest) {
        state.bestWave = w;
        const owe = owedPicks();
        if (owe > 0) EP.assignBoonOffers(state, owe, ctxBase.boonRanking);
        claimRewards();
      }
      // buddies level up
      for (const b of d.snowflakes.buddies) if (state.buddies[b.id]) {
        const ev = b.levelsOn === 'kills' ? m.killsPerH * dt : m.nodesPerH * dt;
        state.buddies[b.id] = EP.buddyLevelAfter(b, state.buddies[b.id], ev);
      }
      timeline.push({ h: stepEnd, run: state.run, best: state.bestWave, front: +m.front.toFixed(1), coinsPerH: Math.round(m.coinsPerH), snowPerH: Math.round(m.snowPerH) });
      t = stepEnd;
    }
    if (reachedAt == null && state.run === goal.run && state.bestWave >= goal.wave) reachedAt = t;
    for (const b in state.buddies) state.buddies[b] = Math.floor(state.buddies[b]);
    return { reached: reachedAt != null, etaH: reachedAt, hoursSimulated: t, truncated, gemsSpent, timeline, buys, events, corruptedAt, finalState: state, finalWallet: wallet };
  };

  // Gems (in gem bars x 15) still needed to max every gem bar upgrade in this run, or in goalRun when given. From the normal
  // run with a corrupted goal, the ranks the normal run has count at its price: they're bought before corrupting.
  // Prices come from the indexed upgrades (EP.items), which carry gems.json's 1.4 growth per rank; the raw list doesn't.
  EP.gemsToMaxAll = function (state, goalRun) {
    let bars = 0;
    for (const { id } of EP.data.gems.upgrades) {
      const u = EP.items[id].def;
      const r = EP.rankOf(state, u.id), now = Math.max(r, EP.maxRank(u, state.run)), end = EP.maxRank(u, goalRun || state.run);
      bars += EP.costRange(u, r, Math.min(now, end), state.run) + EP.costRange(u, now, end, goalRun);
    }
    return { bars, gems: bars * EP.data.gems.gemsPerBar };
  };
  // Smallest number of gems to spend on gem bar upgrades (multiples of 15) that reaches the goal by the deadline.
  // Gems you already hold (and gem bars x 15) are used first; the rest is assumed bought at the start.
  // Returns { gems, extra, forecast } or { gems: null, cap } if even maxing every gem upgrade is not enough.
  // Every step is a full forecast, and `forecast` is the one that reached the goal with that amount, so the answer and the
  // forecast shown next to it can't disagree. (Up to 2.6.0 it searched with coarse forecasts, which are no faster and can
  // reach the goal with an amount the full one misses with.)
  // The goal has to be reached with time to spare (12 h, or 5% of the time left if that's less): right at the deadline the
  // result flips back and forth with the amount (a W95 build: 1,050 gems make it, 1,140 miss, 1,200 make it). Only when even
  // every gem upgrade can't leave that much time does just in time count. The answer is within about 60 gems or 5%.
  // onRun(k, n) reports which forecast of about n is running; onProgress is passed to each forecast. A forecast cut short
  // by the safety net is never read as "can't reach": the search stops and says so (truncated), so the goal isn't
  // switched away on a slow or busy device.
  // Max rewards: a reward counts as reachable only if the forecast gets there with this many hours to spare, as forecast
  // times lean early (luck, and players growing slower than a perfect plan). 12 h or a tenth of the time left, whichever is
  // more, but never more than half the time left, so a reward can still be aimed at near the end. Calibrated in
  // DEVLOG (2026-12-18).
  EP.SPARE = { minH: 12, share: 0.1, cap: 0.5 };
  EP.spareH = h => Math.min(h * EP.SPARE.cap, Math.max(EP.SPARE.minH, h * EP.SPARE.share));
  // Rewards still to earn from a state, in the order they come: the normal run's (until corrupted), then the corrupted run's.
  EP.rewardsLeft = function (state) {
    const d = EP.data.rewards, best = Math.max(1, state.bestWave || 1), out = [];
    if (state.run === 'normal') d.normal.forEach(r => { if (r.wave > best) out.push({ run: 'normal', wave: r.wave }); });
    d.corrupted.forEach(r => { if (state.run === 'normal' || r.wave > best) out.push({ run: 'corrupted', wave: r.wave }); });
    return out;
  };
  // When a forecast's timeline first has each reward (the end of the step that gets it, like the goal time)
  EP.rewardTimes = function (state, timeline) {
    return EP.rewardsLeft(state).map(r => { const e = timeline.find(x => r.run === 'normal' ? x.run === 'corrupted' || x.best >= r.wave : x.run === 'corrupted' && x.best >= r.wave);
      return Object.assign({ h: e ? e.h : null }, r); });
  };
  // The furthest reward a forecast gets with the spare time left over (null: none)
  EP.topReward = function (state, timeline, hoursLeft) {
    const late = hoursLeft - EP.spareH(hoursLeft); let top = null;
    for (const r of EP.rewardTimes(state, timeline)) if (r.h != null && r.h <= late) top = r;
    return top;
  };
  EP.minGems = function (input, budgetMs, onRun) {
    const t0 = Date.now(), per = EP.data.gems.gemsPerBar;
    const w = input.wallet || {}, have = (w.gems || 0) + ((w.bars && w.bars.gem) || 0) * per;
    const S = Object.assign({}, input.settings, { gems: 'min' });
    const max = EP.gemsToMaxAll(input.state, input.goal && input.goal.run).gems;   // a corrupted goal opens more gem ranks than the normal run has
    if (max <= 0) return { gems: null, cap: 0 };
    // Max rewards (input.spareH) wants the spare time Max rewards counts with; the older wave goals 12 h or 5%, whichever is
    // less, or none when even every gem upgrade only just gets there
    const spare = input.spareH;
    let k = 0, cut = false, lo = 0, hi = max, best = null, full = null, latest = input.hoursLeft - (spare != null ? spare : Math.min(12, 0.05 * input.hoursLeft));
    const run = cap => { k++; if (onRun) onRun(k, Math.max(8, k)); const f = EP.forecast(Object.assign({}, input, { settings: S, gemCap: cap, extraGems: Math.max(0, cap - have), budgetMs: 60000 }));
      if (cap === max) full = f;
      if (spare == null && f.reached && cap === max && f.etaH > latest) latest = input.hoursLeft;
      if (f.reached && f.etaH <= latest) { hi = cap; best = f; } else if (f.truncated) cut = true; else lo = cap; };
    run(max);
    if (!best) return cut ? { gems: null, cap: max, truncated: true, full } : { gems: null, cap: max, full };   // full: every gem upgrade's forecast
    const close = () => hi - lo <= Math.max(per * 4, 0.05 * hi);
    let probe = per * 64;   // 960 gems, then x3 until one is enough: most answers are small next to the full amount
    while (!cut && !close()) {
      if (Date.now() - t0 > (budgetMs || 180000)) { cut = true; break; }
      const up = hi === max && probe < max, mid = up ? probe : Math.round((lo + hi) / 2 / per) * per;
      if (up) probe *= 3;
      run(mid);
    }
    return { gems: hi, extra: Math.max(0, hi - have), forecast: best, full, truncated: cut || undefined };
  };
})(typeof window !== 'undefined' ? window : globalThis);
