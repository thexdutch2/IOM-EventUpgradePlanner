/* Analytic survival model: a smooth, repeatable stand-in for many simulated runs, used to rank upgrades.
   Each enemy fight is summarised by the mean and variance of net HP lost (damage taken minus lifesteal and regen);
   an HP distribution is carried enemy by enemy (capped at max HP, death absorbing). Gives P(alive) per wave,
   expected run end, coins and time per run. Live and offline (1 attack per side per tick) use different attack intervals. */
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
  const gridA = new Float64Array((KMAX + 2) * (KMAX + 2)), gridB = new Float64Array((KMAX + 2) * (KMAX + 2));
  EP.fightStats = function (st, e, offline) {
    const p = st.player, spd = st.eventSpeed, d = EP.data.core;
    const pInt = offline ? Math.max(1, p.atkTime / spd) : p.atkTime / spd;
    const eInt = offline ? Math.max(1, e.atkTime / spd) : e.atkTime / spd;
    const minHit = d.minHitDamage;
    const pHit = EP.playerHitChance(p, e);
    const c = Math.min(1, p.critCh / 100);
    const b = Math.max(minHit, p.atk - e.armor), cb = b * p.critDmg;
    const S1 = pHit * b * (1 + c * (p.critDmg - 1)), S2 = pHit * b * b * (1 - c + c * p.critDmg * p.critDmg);
    const rps = e.regen ? e.regen * spd * pInt : 0;                    // enemy regen per player swing
    const eff = S1 - rps;
    if (eff <= 0.01 * S1) return { mu: 1e12, sd: 0, time: 1e6, n: 1e6 };
    const lsCh = p.lsCh / 100, lsAmt = p.lsAmt / 100, ls = lsCh * lsAmt;   // lifesteal: chance x share of the hit
    const r = pInt / eInt;
    // time of the k-th (killing) player swing, and enemy swings before it. Live: continuous timers, contact strike at 0.
    // Offline: one exchange per tick; a side acts in a tick once its timer is full, so swings land at ticks ceil(j*int).
    const contactE = EP.data.core.contactEnemyFirst ? 1 : 0, lsK = !!EP.data.core.lifestealOnKill;
    const tOf = k => offline ? Math.ceil((k - 1) * pInt - 1e-9) : (k - 1) * pInt;
    // the enemy's contact swing lands even on a one-shot (k = 1)
    const mOf = k => { const t = tOf(k); if (k <= 1) return contactE; return offline ? 1 + Math.floor((t - 1) / eInt + 1e-9) : Math.ceil(t / eInt - 1e-9); };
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
      EM = offline ? Math.max(0, 1 + (ET - 1) / eInt - 0.5 * (1 - 1 / eInt)) : ET / eInt + 0.5; VM = VN * r * r + 1 / 12;
      EH = (lsK ? EN : EN - 1) * ls * S1; VH = (EN - 1) * Math.max(0, lsCh * lsAmt * lsAmt * S2 - (ls * S1) * (ls * S1)) + VN * (ls * S1) * (ls * S1);
    }
    const T = ET;
    const eHit = EP.enemyHitChance(p, e), ec = e.critCh / 100;
    const eBase = Math.max(minHit, e.atk - p.armor);
    const X1 = eHit * eBase * (1 + ec * (e.critDmg - 1)), X2 = eHit * eBase * eBase * (1 - ec + ec * e.critDmg * e.critDmg);
    let dmg = EM * X1;
    if (e.enrage) {
      const me = EM * e.enrage.belowHpPct / 100;
      const extra = e.rawAtk * e.enrage.atkStackPct / 100 * (me + 1) / 2;
      dmg += me * eHit * extra * (1 + ec * (e.critDmg - 1));
    }
    const varX = Math.max(0, X2 - X1 * X1);
    const regen = p.regen * spd;
    const varD = EM * varX + VM * X1 * X1 + VH + VN * Math.pow(regen * pInt, 2);
    return { mu: dmg - EH - regen * T, sd: Math.sqrt(varD), time: T, n: EN };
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
      Object.keys(en).sort().map(k => k + ':' + en[k]).join(','), !!opts.offline, opts.bins || 96, opts.maxWave || 1500, opts.start || 1, !!EP.data.core.contactEnemyFirst, !!EP.data.core.lifestealOnKill, EP.data.core.enemyHitMult || 1, EP.data.core.dodgeMult || 1].join('|');
    let r = memo.get(key);
    if (r) { memo.delete(key); memo.set(key, r); return r; }
    r = survivalCurve(st, opts);
    memo.set(key, r); if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value);
    return r;
  };
  function survivalCurve(st, opts) {
    const d = EP.data, en = d.enemies, p = st.player, spd = st.eventSpeed, run = st.run;
    const offline = !!opts.offline, G = opts.bins || 96, maxWave = opts.maxWave || 1500, start = opts.start || 1;
    const H = p.maxHp, w = H / G;
    const walkE = d.core.walk.perEnemy / spd, walkW = d.core.walk.betweenWaves / spd, regenRate = p.regen * spd;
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
    const pdA = new Float64Array(G + 1), pcA = new Float64Array(G + 1), edge = new Float64Array(2 * G + 2);
    const prepMix = (types) => {
      let deadW = 0, sLo = G, sHi = -G; const live = [];
      for (const t of types) {
        if (t.f.mu >= 1e11) { deadW += t.wgt; continue; }
        const sd = Math.max(t.f.sd, 1e-6), mu = t.f.mu;
        const lo = Math.max(-G, Math.floor((mu - 5 * sd) / w) - 1), hi = Math.min(G, Math.ceil((mu + 5 * sd) / w) + 1);
        live.push({ mu, sd, wgt: t.wgt, lo, hi }); if (lo < sLo) sLo = lo; if (hi > sHi) sHi = hi;
      }
      if (live.length) {
        // every Phi needed sits on a bin edge (k + 0.5) * w, k = -G-1 .. G: compute each edge once per type
        for (let s = sLo; s <= sHi; s++) kern[s + G] = 0;
        pdA.fill(0); pcA.fill(0);
        for (const t of live) {
          for (let k = -G - 1; k <= G; k++) { const z = ((k + 0.5) * w - t.mu) / t.sd; edge[k + G + 1] = z < -8 ? 0 : z > 8 ? 1 : Phi(z); }
          for (let s = t.lo; s <= t.hi; s++) kern[s + G] += t.wgt * (edge[s + G + 1] - edge[s + G]);
          for (let j = 1; j <= G; j++) { pdA[j] += t.wgt * (1 - edge[j - 1 + G + 1]); pcA[j] += t.wgt * edge[j - G + G + 1]; }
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
      const isBoss = wave % bossEvery === 0, cf = EP.coinFactor(wave);
      const fr = regTypes.map(def => { const e = EP.enemyAt(def, wave, run, st.enemy); return { e, f: EP.fightStats(st, e, offline) }; });
      const fb = isBoss ? (() => { const e = EP.enemyAt(en.boss, wave, run, st.enemy); return { e, f: EP.fightStats(st, e, offline) }; })() : null;
      const allSafe = dist[G] >= alive * (1 - 1e-12) && fr.every(x => x.f.mu + 6 * x.f.sd <= 0) && (!fb || fb.f.mu + 6 * fb.f.sd <= 0);
      // boss sits in a random slot: chance 1/per for each slot, so every slot of a wave has the same mix
      const pb = isBoss ? 1 / per : 0;
      const sh = EP.spawnShares(), types = fr.map((x, i) => ({ f: x.f, wgt: (1 - pb) * sh[i] }));
      if (fb) types.push({ f: fb.f, wgt: pb });
      const avgTime = types.reduce((a, t) => a + t.wgt * t.f.time, 0) + walkE;
      const avgCoin = fr.reduce((a, x, i) => a + x.e.coinBase * sh[i], 0) * (1 - pb) + (fb ? fb.e.coinBase * pb : 0);
      const pm = allSafe ? null : prepMix(types);
      for (let slot = 0; slot < per; slot++) {
        time += alive * avgTime;
        if (!allSafe) { shiftUp(regenRate * walkE); fightMix(pm); }
        coins += alive * Math.floor(avgCoin * cf * p.coinBonus / 100); kills += alive;   // approximate: killed if it survived (death mid-fight earns nothing)
      }
      time += alive * walkW;
      if (!allSafe) shiftUp(regenRate * walkW);
    }
    const pReach = wv => wv < start ? 1 : (wv <= wave ? pAlive[wv] : 0);
    return { expEnd: expEnd + start - 1, pAlive, lastWave: wave, coinsPerRun: coins, secPerRun: time, killsPerRun: kills, coinsPerSec: coins / Math.max(1, time), pReach };
  }
})(typeof window !== 'undefined' ? window : globalThis);
