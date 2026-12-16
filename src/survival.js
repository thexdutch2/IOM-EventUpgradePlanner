/* Analytic survival model: a smooth, repeatable stand-in for many simulated runs, used to rank upgrades.
   Each enemy fight is summarised by the mean and variance of net HP lost (damage taken minus lifesteal and regen);
   an HP distribution is carried enemy by enemy (capped at max HP, death absorbing). Gives P(alive) per wave,
   expected run end, coins and time per run. Offline uses the live fights plus the time lost at each enemy (core.offline.rule
   'step' or 'pause'), or 1 attack per side per tick (rule 'tick'): there `offline` below means the tick rule. */
(function (g) {
  const EP = g.EP;
  const SQ2 = Math.SQRT2;
  function erf(x) {   // Abramowitz-Stegun 7.1.26
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  const Phi = z => 0.5 * (1 + erf(z / SQ2));

  // One fight: { mu, sd, time, n } where mu/sd describe net HP lost during the fight (walking regen excluded).
  // Swings to kill come from the actual hit sizes (exact for fights of up to NMAX swings, renewal approximation
  // above), enemy swings are counted as the game times them (live: continuous timers; offline: one exchange per tick),
  // and the spread includes lifesteal and regen. Checked against the hit-by-hit simulation fight by fight.
  const NMAX = 16;   // exact swing-count distribution up to this many expected swings; above it, renewal approximation
  const PRUNE = 1e-10, KMAX = 64;   // fights are cut off at KMAX swings in the exact count (left-over chance is negligible)
  // Enraged damage (core.enrage, see EP.enemyHitAt): once a fight passes g1 game-seconds, the hit of an enemy swing at time t is
  // s * (t - g1) above its normal size. The sums over the first m enemy swings (one every A game-seconds from 0), closed form:
  // ENR[0] = sum of the extra sizes, ENR[1] = sum of their squares.
  const ENR = [0, 0];
  const enrageSums = (q, m) => {
    const n = m - q.j1; if (!(n > 0)) { ENR[0] = ENR[1] = 0; return; }
    const d = q.d, A = q.A, k = n > 1 ? n - 1 : 0;                        // below one whole swing: that share of the first
    ENR[0] = q.s * (n * d + A * n * k / 2);
    ENR[1] = q.s * q.s * (n * d * d + d * A * n * k + A * A * k * n * (2 * n - 1) / 6);
  };
  // 5-point Gauss-Hermite nodes and weights: spread of the enemy swing count in long fights
  const GHX = [-2.8569700138728056, -1.355626179974266, 0, 1.355626179974266, 2.8569700138728056], GHW = [0.011257411327720693, 0.2220759220056126, 0.5333333333333333, 0.2220759220056126, 0.011257411327720693];
  const gridA = new Float64Array((KMAX + 2) * (KMAX + 2)), gridB = new Float64Array((KMAX + 2) * (KMAX + 2));
  // `step` (real seconds, offline rule 'step'): swings land at the end of their step, enemy swings first.
  EP.fightStats = function (st, e, offline, step) {
    const p = st.player, spd = st.eventSpeed, d = EP.data.core;
    const pInt = offline ? Math.max(1, p.atkTime / spd) : p.atkTime / spd;
    const eInt = offline ? Math.max(1, e.atkTime / spd) : e.atkTime / spd;
    const minHit = d.minHitDamage;
    const eBase = Math.max(minHit, e.atk - p.armor), eHit = EP.enemyHitChance(p, e), ec = e.critCh / 100, eAvg = eHit * (1 + ec * (e.critDmg - 1));
    let enr = null;   // enraged swings: j1 = the first one above normal size, d = game-seconds past g1 then (armor can hide the first seconds)
    if (d.enrage && e.atk > 0) {
      const s = e.atk * d.enrage.atkPctPerSec / 100, g1 = d.enrage.afterSec + Math.max(0, minHit + p.armor - e.atk) / s, A = eInt * spd, j1 = Math.floor(g1 / A) + 1;
      enr = { s, A, j1, d: j1 * A - g1, g1 };
    }
    const pHit = EP.playerHitChance(p, e);
    const c = Math.min(1, p.critCh / 100);
    const b = Math.max(minHit, p.atk - e.armor), cb = b * p.critDmg;
    const S1 = pHit * b * (1 + c * (p.critDmg - 1)), S2 = pHit * b * b * (1 - c + c * p.critDmg * p.critDmg);
    const rps = e.regen ? e.regen * spd * pInt : 0;                    // enemy regen per player swing
    const eff = S1 - rps;
    const dps = eAvg * eBase / eInt, dpsUp = enr ? eAvg * enr.s * spd / eInt : 0, upAt = enr ? enr.g1 / spd : 0;   // how fast it hurts you, growing by dpsUp a second once enraged (from upAt)
    if (eff <= 0.01 * S1) return { mu: 1e12, sd: 0, time: 1e6, n: 1e6, dps, dpsUp, upAt };   // can't be killed
    const lsCh = p.lsCh / 100, lsAmt = p.lsAmt / 100, ls = lsCh * lsAmt;   // lifesteal: chance x share of the hit
    const r = pInt / eInt;
    // time of the k-th (killing) player swing, and enemy swings before it. Live: continuous timers, contact strike at 0.
    // Offline: one exchange per tick; a side acts in a tick once its timer is full, so swings land at ticks ceil(j*int).
    const contactE = EP.data.core.contactEnemyFirst ? 1 : 0, lsK = !!EP.data.core.lifestealOnKill;
    const tOf = k => offline ? Math.ceil((k - 1) * pInt - 1e-9) : step ? Math.ceil((k - 1) * pInt / step - 1e-6) * step : (k - 1) * pInt;
    const tieP = !!EP.data.core.playerFirstOnTie;   // swings due at the same moment: the enemy's lands first, except under the old fight rules
    // the enemy's contact swing lands even on a one-shot (k = 1)
    const mOf = k => { const t = tOf(k); if (k <= 1) return contactE; return offline ? 1 + Math.floor((t - 1) / eInt + 1e-9) : tieP ? Math.ceil(t / eInt - 1e-9) : 1 + Math.floor(t / eInt + 1e-6); };
    let X1s = 0, X2s = 0, XM = 0, XX = 0;                                   // enraged extra: mean sum, mean sum of squares, with the swing count, squared
    let EN, VN, EM, VM, EH, VH, ET;                                         // swings, enemy swings, lifesteal heal
    if (e.hp / eff <= NMAX) {
      // P[h, cr] = chance of h normal hits and cr crits so far with the enemy still standing (misses implicit)
      const W = KMAX + 2;
      let cur = gridA, nxt = gridB; cur[0] = 1;
      let en = 0, en2 = 0, em = 0, em2 = 0, eh = 0, eh2 = 0, et = 0, hiH = 0, hiC = 0;
      const q0 = 1 - pHit, q1 = pHit * (1 - c), q2 = pHit * c, hb = b * ls, hc = cb * ls, hb2 = lsCh * Math.pow(b * lsAmt, 2), hc2 = lsCh * Math.pow(cb * lsAmt, 2);
      for (let k = 1; k <= KMAX; k++) {
        const thr = e.hp + rps * (k - 1) - 1e-9, m = mOf(k), tk = tOf(k);
        for (let h = 0; h <= hiH + 1; h++) nxt.fill(0, h * W, h * W + hiC + 2);   // clear only the part in use
        let kill = 0, any = false, nH = 0, nC = 0;
        for (let h = 0; h <= hiH; h++) for (let cr = 0; cr <= hiC; cr++) {
          const pr = cur[h * W + cr]; if (pr < PRUNE) continue;
          const base = h * b + cr * cb;
          if (q0) { nxt[h * W + cr] += pr * q0; any = true; }
          if (q1) { const pp = pr * q1; if (base + b >= thr) { kill += pp; if (lsK) { eh += pp * hb; eh2 += pp * hb2; } } else { nxt[(h + 1) * W + cr] += pp; eh += pp * hb; eh2 += pp * hb2; any = true; if (h + 1 > nH) nH = h + 1; } }
          if (q2) { const pp = pr * q2; if (base + cb >= thr) { kill += pp; if (lsK) { eh += pp * hc; eh2 += pp * hc2; } } else { nxt[h * W + cr + 1] += pp; eh += pp * hc; eh2 += pp * hc2; any = true; if (cr + 1 > nC) nC = cr + 1; } }
          if (h > nH) nH = h; if (cr > nC) nC = cr;
        }
        en += kill * k; en2 += kill * k * k; em += kill * m; em2 += kill * m * m; et += kill * tk;
        if (enr && m > enr.j1) { enrageSums(enr, m); X1s += kill * ENR[0]; X2s += kill * ENR[1]; XM += kill * m * ENR[0]; XX += kill * ENR[0] * ENR[0]; }
        const t = cur; cur = nxt; nxt = t; hiH = Math.min(nH, KMAX); hiC = Math.min(nC, KMAX);
        if (!any) break;
      }
      for (let h = 0; h <= hiH + 1; h++) { cur.fill(0, h * W, h * W + hiC + 2); nxt.fill(0, h * W, h * W + hiC + 2); }   // leave both grids clean
      ET = et; EN = en; VN = Math.max(0, en2 - en * en); EM = em; VM = Math.max(0, em2 - em * em); EH = eh; VH = Math.max(0, eh2 - eh * eh / Math.max(1e-9, EN - 1));
    } else {
      // renewal: expected swings = threshold / mean hit + overshoot; enemy swings ~ (N-1) r + 1/2
      const v1 = Math.max(0, S2 - S1 * S1);
      EN = e.hp / eff + S2 / (2 * S1 * S1) + 0.5 * 0;                // overshoot term (hits past the threshold)
      VN = e.hp * v1 / (eff * eff * eff) + 1 / 12;
      ET = offline ? (EN - 1) * pInt + (pInt > 1 ? 0.5 : 0) : (EN - 1) * pInt;
      let off = 0.5;                                                   // enemy swings beyond ET / eInt: swing times line up, so count them
      if (!offline && !tieP) { off = 0; let lag = 0; for (let k = 2; k < 62; k++) { const t = tOf(k); off += (1 + Math.floor(t / eInt + 1e-6) - t / eInt) / 60; lag += (t - (k - 1) * pInt) / 60; } ET += lag; }
      EM = offline ? Math.max(0, 1 + (ET - 1) / eInt - 0.5 * (1 - 1 / eInt)) : ET / eInt + off; VM = VN * r * r + 1 / 12;
      EH = (lsK ? EN : EN - 1) * ls * S1; VH = (EN - 1) * Math.max(0, lsCh * lsAmt * lsAmt * S2 - (ls * S1) * (ls * S1)) + VN * (ls * S1) * (ls * S1);
      if (enr && EM + 6 * Math.sqrt(VM) > enr.j1) {   // swing count spread as a lognormal: never below 0, long tail upwards
        const sg = Math.sqrt(Math.log(1 + VM / (EM * EM)));
        for (let i = 0; i < 5; i++) { const m = EM * Math.exp(sg * GHX[i] - sg * sg / 2); enrageSums(enr, m); X1s += GHW[i] * ENR[0]; X2s += GHW[i] * ENR[1]; XM += GHW[i] * m * ENR[0]; XX += GHW[i] * ENR[0] * ENR[0]; }
      }
    }
    const T = ET;
    const X1 = eAvg * eBase, X2 = eHit * eBase * eBase * (1 - ec + ec * e.critDmg * e.critDmg);
    const dmg = EM * X1 + eAvg * X1s;
    const varX = Math.max(0, X2 - X1 * X1);
    // spread: each swing's own (it grows with the square of its size) plus that of the swing count
    const varE = X1s > 0 ? varX / (eBase * eBase) * (2 * eBase * X1s + X2s) + eAvg * eAvg * (2 * eBase * (XM - EM * X1s) + Math.max(0, XX - X1s * X1s)) : 0;
    const regen = p.regen * spd;
    const varD = varE + EM * varX + VM * X1 * X1 + VH + VN * Math.pow(regen * pInt, 2);
    return { mu: dmg - EH - regen * T, sd: Math.sqrt(varD), time: T, n: EN, dps, dpsUp, upAt };
  };
  // Survival curve. opts: { offline, maxWave, start, bins }.
  // Returns { expEnd, pAlive: Float64Array by wave, coinsPerRun, secPerRun, coinsPerSec, pReach(w) }.
  // Many upgrades (coins, ore, snowflakes) don't change the fight, so the same curve is asked for again and again while
  // ranking and forecasting. Curves are kept by everything that shapes them (results are read-only).
  const memo = new Map(), MEMO_MAX = 96;
  EP.survival = function (st, opts) {
    opts = opts || {};
    const p = st.player, en = st.enemy || {};
    const key = [st.run, st.eventSpeed, p.atk, p.armor, p.acc, p.dodge, p.critCh, p.critDmg, p.lsCh, p.lsAmt, p.regen, p.atkTime, p.maxHp, p.coinBonus,
      Object.keys(en).sort().map(k => k + ':' + en[k]).join(','), !!opts.offline, opts.bins || 96, opts.maxWave || 1500, opts.start || 1, !!EP.data.core.contactEnemyFirst, !!EP.data.core.lifestealOnKill, EP.data.core.enemyHitMult || 1, EP.data.core.dodgeMult || 1, !!EP.data.core.playerFirstOnTie, EP.data.core.enrage ? EP.data.core.enrage.afterSec + '/' + EP.data.core.enrage.atkPctPerSec : '', opts.offline ? EP.offlinePause() + '/' + EP.offlineStep() : '', EP.data.core.minHitChance || 0, EP.data.enemies.scaling[st.run === 'corrupted' ? 'corrupted' : 'normal'].armor, EP.spawnShares().join(',')].join('|');
    let r = memo.get(key);
    if (r) { memo.delete(key); memo.set(key, r); return r; }
    r = survivalCurve(st, opts);
    memo.set(key, r); if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value);
    return r;
  };
  // Best wave from whole days of play with an unchanged build (Wave Reach card). live / off: { ends: run ends sorted low to
  // high, sec: average run length in real seconds }; o: { liveH, offH: hours a day that count, days, spans, seed }. Every
  // simulated span gets its own runs, day by day: the best of n random runs is the run end at position u^(1/n) of the sorted
  // list (the same as drawing n ends and keeping the highest). Returns { runsDay, best: [day 1, days 1-2, ...] }, sorted.
  EP.bestOfDays = function (live, off, o) {
    const rand = EP.rng(o.seed || 1), N = o.spans, D = o.days, nL = o.liveH * 3600 / live.sec, nO = o.offH * 3600 / off.sec;
    const best = Array.from({ length: D }, () => new Uint16Array(N));
    const draw = (a, n) => { const k = Math.floor(n + rand()), u = rand(); return k ? a[Math.min(a.length - 1, Math.floor(Math.pow(u, 1 / k) * a.length))] : 0; };
    for (let i = 0; i < N; i++) {
      let b = 0;
      for (let d = 0; d < D; d++) { b = Math.max(b, draw(live.ends, nL), draw(off.ends, nO)); best[d][i] = b || live.ends[0]; }
    }
    best.forEach(a => a.sort());
    return { runsDay: nL + nO, best };
  };
  function survivalCurve(st, opts) {
    const d = EP.data, en = d.enemies, p = st.player, spd = st.eventSpeed, run = st.run;
    const pause = opts.offline ? EP.offlinePause() : null, step = opts.offline ? EP.offlineStep() / spd : 0, offline = !!opts.offline && pause == null, G = opts.bins || 96, maxWave = opts.maxWave || 1500, start = opts.start || 1;
    const H = p.maxHp, w = H / G;
    const walkE = (d.core.walk.perEnemy + (pause || 0)) / spd, walkW = d.core.walk.betweenWaves / spd, regenRate = p.regen * spd;
    const per = d.core.enemiesPerWave, bossEvery = d.core.bossEvery;
    let dist = new Float64Array(G + 1); dist[G] = 1;                           // index = HP bin, 0 = dead
    let tmp = new Float64Array(G + 1);
    const pAlive = new Float64Array(maxWave + 2);
    let alive = 1, coins = 0, time = 0, kills = 0, expEnd = 0, wave = start;
    const kern = new Float64Array(2 * G + 3);
    const shiftUp = (amt) => {                                                 // regen while walking: move mass up, capped
      if (amt <= 0) return; const k = amt / w; const ki = Math.floor(k), fr = k - ki;
      if (dist[G] === alive) return;
      tmp.fill(0);
      for (let j = 1; j <= G; j++) { const m = dist[j]; if (!m) continue;
        const a = Math.min(G, j + ki), b = Math.min(G, j + ki + 1); tmp[a] += m * (1 - fr); tmp[b] += m * fr; }
      const t = dist; dist = tmp; tmp = t;
    };
    // One fight against a mix of enemy types. The kernel and the death/cap chances per HP bin depend only on the
    // types, which are the same for every slot of a wave, so they are built once per wave (prepMix) and applied
    // per slot (fightMix). Same maths as before, far fewer erf calls.
    const pdA = new Float64Array(G + 1), lostA = new Float64Array(G + 1), pcA = new Float64Array(G + 1), edge = new Float64Array(2 * G + 2);
    const dieTime = (f, hp) => {   // seconds until an enemy has taken hp: steady at first, then rising once enraged
      const t = hp / Math.max(1e-9, f.dps), over = t - f.upAt;
      return over > 0 && f.dpsUp > 0 ? f.upAt + (Math.sqrt(f.dps * f.dps + 2 * f.dpsUp * over * f.dps) - f.dps) / f.dpsUp : t;
    };
    const prepMix = (types) => {
      // lostA[j]: fight time that never happens because a run at j HP bins dies partway (average, weighted by type). A losing
      // fight of length T that would have cost L HP ends after about T x HP / L.
      lostA.fill(0);
      let deadW = 0, sLo = G, sHi = -G; const live = [];
      for (const t of types) {
        if (t.f.mu >= 1e11) { deadW += t.wgt; for (let j = 1; j <= G; j++) lostA[j] += t.wgt * (t.f.time - Math.min(t.f.time, dieTime(t.f, j * w))); continue; }
        const sd = Math.max(t.f.sd, 1e-6), mu = t.f.mu;
        const lo = Math.max(-G, Math.floor((mu - 5 * sd) / w) - 1), hi = Math.min(G, Math.ceil((mu + 5 * sd) / w) + 1);
        live.push({ mu, sd, wgt: t.wgt, lo, hi, time: t.f.time, f: t.f, dmg: t.f.dpsUp > 0 && t.f.time > t.f.upAt ? t.f.dps * t.f.time + t.f.dpsUp * Math.pow(t.f.time - t.f.upAt, 2) / 2 : 0 }); if (lo < sLo) sLo = lo; if (hi > sHi) sHi = hi;
      }
      if (live.length) {
        // every Phi needed sits on a bin edge (k + 0.5) * w, k = -G-1 .. G: compute each edge once per type
        for (let s = sLo; s <= sHi; s++) kern[s + G] = 0;
        pdA.fill(0); pcA.fill(0);
        for (const t of live) {
          for (let k = -G - 1; k <= G; k++) { const z = ((k + 0.5) * w - t.mu) / t.sd; edge[k + G + 1] = z < -8 ? 0 : z > 8 ? 1 : Phi(z); }
          for (let s = t.lo; s <= t.hi; s++) kern[s + G] += t.wgt * (edge[s + G + 1] - edge[s + G]);
          for (let j = 1; j <= G; j++) { const pd = 1 - edge[j - 1 + G + 1]; pdA[j] += t.wgt * pd;
            if (pd > 1e-9) { const h = (j - 0.5) * w, z = (h - t.mu) / t.sd, L = t.mu + t.sd * 0.3989422804014327 * Math.exp(-z * z / 2) / pd; if (L > h) lostA[j] += t.wgt * pd * (t.dmg ? Math.max(0, t.time - dieTime(t.f, t.dmg * h / L)) : t.time * (1 - h / L)); }   // enraged fights do most of their damage late
            pcA[j] += t.wgt * edge[j - G + G + 1]; }
        }
      }
      return { deadW, sLo, sHi, any: live.length > 0 };
    };
    const fightMix = (pm) => {
      tmp.fill(0); let dead = 0;
      if (pm.deadW) for (let j = 1; j <= G; j++) dead += dist[j] * pm.deadW;
      if (pm.any) {
        const sLo = pm.sLo, sHi = pm.sHi;
        for (let j = 1; j <= G; j++) {
          const m = dist[j]; if (!m) continue;
          dead += m * pdA[j]; tmp[G] += m * pcA[j];
          const s0 = Math.max(sLo, j - G + 1), s1 = Math.min(sHi, j - 1);
          for (let s = s0; s <= s1; s++) tmp[j - s] += m * kern[s + G];
        }
      }
      const t = dist; dist = tmp; tmp = t;
      let a = 0; for (let j = 1; j <= G; j++) a += dist[j];
      alive = a; dist[0] = 0;
      return dead;
    };
    const cacheE = {};
    const regTypes = en.regular, nReg = regTypes.length;
    for (; wave <= maxWave; wave++) {
      pAlive[wave] = alive; expEnd += alive;     // P(reached >= wave)
      if (alive < 1e-5) break;
      const isBoss = wave % bossEvery === 0;
      const fr = regTypes.map(def => { const e = EP.enemyAt(def, wave, run, st.enemy); return { e, f: EP.fightStats(st, e, offline, step) }; });
      const fb = isBoss ? (() => { const e = EP.enemyAt(en.boss, wave, run, st.enemy); return { e, f: EP.fightStats(st, e, offline, step) }; })() : null;
      const allSafe = dist[G] >= alive * (1 - 1e-12) && fr.every(x => x.f.mu + 6 * x.f.sd <= 0) && (!fb || fb.f.mu + 6 * fb.f.sd <= 0);
      // boss sits in a random slot: chance 1/per for each slot, so every slot of a wave has the same mix
      const pb = isBoss ? 1 / per : 0;
      const sh = EP.spawnShares(), types = fr.map((x, i) => ({ f: x.f, wgt: (1 - pb) * sh[i] }));
      if (fb) types.push({ f: fb.f, wgt: pb });
      const avgTime = types.reduce((a, t) => a + t.wgt * t.f.time, 0) + walkE;
      const avgCoin = fr.reduce((a, x, i) => a + EP.coinsFor(x.e, p.coinBonus) * sh[i], 0) * (1 - pb) + (fb ? EP.coinsFor(fb.e, p.coinBonus) * pb : 0);   // average of whole-coin drops
      const pm = allSafe ? null : prepMix(types);
      for (let slot = 0; slot < per; slot++) {
        time += alive * avgTime;
        if (!allSafe) { shiftUp(regenRate * walkE); for (let j = 1; j <= G; j++) if (dist[j]) time -= dist[j] * lostA[j]; fightMix(pm); }
        coins += alive * avgCoin; kills += alive;   // approximate: killed if it survived (death mid-fight earns nothing)
      }
      time += alive * walkW;
      if (!allSafe) shiftUp(regenRate * walkW);
    }
    const pReach = wv => wv < start ? 1 : (wv <= wave ? pAlive[wv] : 0);
    return { expEnd: expEnd + start - 1, pAlive, lastWave: wave, coinsPerRun: coins, secPerRun: time, killsPerRun: kills, coinsPerSec: coins / Math.max(1, time), pReach };
  }
})(typeof window !== 'undefined' ? window : globalThis);
