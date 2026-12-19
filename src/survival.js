/* Analytic survival model: a smooth, repeatable stand-in for many simulated runs, used to rank upgrades.
   Each enemy fight is summarised by how much HP it can cost you and how likely each amount is (damage taken minus lifesteal
   and regen, swing by swing); an HP distribution is carried enemy by enemy (capped at max HP, death absorbing). Gives P(alive) per wave,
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
  // With `grid` ({ G, w }) it also returns `loss`, the chance of each HP loss up to your killing swing, and `heal`, that swing's
  // lifesteal as [chance, bins] pairs. Not a bell curve: heals and crits are few and large, so its shape matters.
  const NMAX = 16;   // exact swing-count distribution up to this many expected swings; above it, renewal approximation
  const PRUNE = 1e-9, KMAX = 64;   // fights are cut off at KMAX swings in the exact count (left-over chance is negligible)
  const LEFT = 1e-5;   // share of fights still going below which the loss distribution stops following them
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
  // HP-loss distributions (EP.fightStats with a grid { G, w }): index G + s holds the chance of losing s bins of w HP, clipped at -G and G.
  const lossBuf = { G: 0, a: null, b: null };
  const gridA = new Float64Array((KMAX + 2) * (KMAX + 2)), gridB = new Float64Array((KMAX + 2) * (KMAX + 2));
  // `step` (real seconds, offline rule 'step'): swings land at the end of their step, enemy swings first.
  EP.fightStats = function (st, e, offline, step, grid) {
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
    let loss = null, VN0 = 0, EN, EM, EH, VH, ET, VC;   // swings, enemy swings, lifesteal heal (mean, own spread), time, spread from the fight's length
    const X1 = eAvg * eBase, regen = p.regen * spd, hs = ls * S1;           // a swing's average damage to you; your regen; your average heal per swing
    if (e.hp / eff <= NMAX) {
      // P[h, cr] = chance of h normal hits and cr crits so far with the enemy still standing (misses implicit)
      const W = KMAX + 2;
      let cur = gridA, nxt = gridB; cur[0] = 1;
      let en = 0, em = 0, dl = 0, dl2 = 0, eh = 0, eh2 = 0, et = 0, hiH = 0, hiC = 0;
      let cur1 = null, nxt1 = null, lo = 0, hi = 0, left = 1, mDone = 0, gone = 0; const gw = grid && grid.w, G = grid && grid.G;
      const a0 = 1 - eHit, a1 = eHit * (1 - ec), a2 = eHit * ec, h0 = 1 - pHit * lsCh, h1 = pHit * lsCh * (1 - c), h2 = pHit * lsCh * c;
      if (grid) { if (lossBuf.G !== G) { lossBuf.G = G; lossBuf.a = new Float64Array(3 * G + 1); lossBuf.b = new Float64Array(3 * G + 1); } cur1 = lossBuf.a; nxt1 = lossBuf.b; cur1[G] = 1; lo = hi = G; loss = new Float64Array(2 * G + 1); }
      // one swing moves the loss distribution (cur1, in use from lo to hi): nothing with chance p0, else x1 or x2 bins
      const swing = (p0, p1, x1, p2, x2) => {
        const top = 3 * G, i1 = Math.floor(x1), f1 = x1 - i1, i2 = Math.floor(x2), f2 = x2 - i2, src = cur1, out = nxt1;
        const lo2 = Math.max(0, lo + Math.min(0, i1, i2)), hi2 = Math.min(top, hi + Math.max(0, i1 + 1, i2 + 1));
        const w1 = p1 * (1 - f1), w2 = p1 * f1, w3 = p2 * (1 - f2), w4 = p2 * f2;
        for (let i = lo2; i <= hi2; i++) out[i] = 0;
        for (let i = lo; i <= hi; i++) {
          const v = src[i]; if (v < 1e-9) continue;
          out[i] += v * p0;
          let t = i + i1; out[t < 0 ? 0 : t > top ? top : t] += v * w1; t++; out[t < 0 ? 0 : t > top ? top : t] += v * w2;
          t = i + i2; out[t < 0 ? 0 : t > top ? top : t] += v * w3; t++; out[t < 0 ? 0 : t > top ? top : t] += v * w4;
        }
        lo = lo2; hi = hi2; cur1 = out; nxt1 = src;
        while (lo < hi && out[lo] < 1e-9) lo++; while (hi > lo && out[hi] < 1e-9) hi--;
      };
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
        en += kill * k; em += kill * m; et += kill * tk;
        let D = m * X1 - hs * (lsK ? k : k - 1) - regen * tk;             // average HP lost in a fight of k swings
        if (enr && m > enr.j1) { enrageSums(enr, m); X1s += kill * ENR[0]; X2s += kill * ENR[1]; D += eAvg * ENR[0]; }
        dl += kill * D; dl2 += kill * D * D;
        if (grid && left > LEFT) {   // the enemy's swings before this one, then the share of fights this swing ends
          for (; mDone < m; mDone++) { const g0 = enr ? enr.s * Math.max(0, mDone * enr.A - enr.g1) : 0, x = (eBase + g0) / gw; if (!(eHit > 0)) continue;
            swing(a0, a1, x, a2, x * e.critDmg);
            for (let i = 2 * G + Math.ceil(regen * mDone * eInt / gw); i <= hi; i++) { gone += cur1[i]; cur1[i] = 0; }   // that kills you even from full HP
          }
          if (kill > 0) { const z = regen * tk / gw, zi = Math.floor(z), zf = z - zi; for (let i = lo; i <= hi; i++) { const v = cur1[i] * kill; if (!v) continue; const t = Math.min(2 * G, i - zi); loss[t < 0 ? 0 : t] += v * (1 - zf); loss[t < 1 ? 0 : t - 1] += v * zf; } loss[2 * G] += gone * kill; }
          left -= kill; if (left > LEFT) { if (lsCh > 0) swing(h0, h1, -b * lsAmt / gw, h2, -cb * lsAmt / gw); }
        }
        const t = cur; cur = nxt; nxt = t; hiH = Math.min(nH, KMAX); hiC = Math.min(nC, KMAX);
        if (!any) break;
      }
      for (let h = 0; h <= hiH + 1; h++) { cur.fill(0, h * W, h * W + hiC + 2); nxt.fill(0, h * W, h * W + hiC + 2); }   // leave both grids clean
      ET = et; EN = en; EM = em; EH = eh; VC = Math.max(0, dl2 - dl * dl);
      const nh = lsK ? EN : EN - 1; VH = nh > 1e-9 ? Math.max(0, eh2 - eh * eh / nh) : 0;   // swings that can heal
    } else {
      // renewal: expected swings = threshold / mean hit + overshoot; enemy swings ~ (N-1) r + 1/2
      const v1 = Math.max(0, S2 - S1 * S1);
      EN = e.hp / eff + S2 / (2 * S1 * S1) + 0.5 * 0;                // overshoot term (hits past the threshold)
      const VN = VN0 = e.hp * v1 / (eff * eff * eff) + 1 / 12;
      ET = offline ? (EN - 1) * pInt + (pInt > 1 ? 0.5 : 0) : (EN - 1) * pInt;
      let off = 0.5;                                                   // enemy swings beyond ET / eInt: swing times line up, so count them
      if (!offline && !tieP) { off = 0; let lag = 0; for (let k = 2; k < 62; k++) { const t = tOf(k); off += (1 + Math.floor(t / eInt + 1e-6) - t / eInt) / 60; lag += (t - (k - 1) * pInt) / 60; } ET += lag; }
      EM = offline ? Math.max(0, 1 + (ET - 1) / eInt - 0.5 * (1 - 1 / eInt)) : ET / eInt + off; const VM = VN * r * r + 1 / 12;
      const nh = lsK ? EN : EN - 1, per = r * X1 - hs - regen * pInt;        // HP lost per swing of yours
      EH = nh * hs; VH = nh * Math.max(0, lsCh * lsAmt * lsAmt * S2 - hs * hs); VC = VN * per * per + X1 * X1 / 12;
      if (enr && EM + 6 * Math.sqrt(VM) > enr.j1) {   // swing count spread as a lognormal: never below 0, long tail upwards
        const sg = Math.sqrt(Math.log(1 + VM / (EM * EM)));
        for (let i = 0; i < 5; i++) { const m = EM * Math.exp(sg * GHX[i] - sg * sg / 2); enrageSums(enr, m); X1s += GHW[i] * ENR[0]; X2s += GHW[i] * ENR[1]; XM += GHW[i] * m * ENR[0]; XX += GHW[i] * ENR[0] * ENR[0]; }
        VC = Math.max(0, VC + eAvg * eAvg * Math.max(0, XX - X1s * X1s) + 2 * eAvg * (XM - EM * X1s) * per / r);
      }
    }
    const T = ET;
    const X2 = eHit * eBase * eBase * (1 - ec + ec * e.critDmg * e.critDmg), dmg = EM * X1 + eAvg * X1s, varX = Math.max(0, X2 - X1 * X1);
    // spread: the swings' own, yours (heals) and theirs (it grows with the square of their size), plus that of the fight's length
    const varD = VC + VH + EM * varX + (X1s > 0 ? varX / (eBase * eBase) * (2 * eBase * X1s + X2s) : 0);
    const mu = dmg - EH - regen * T, sd = Math.sqrt(varD);
    let heal = null;
    if (grid) {
      const G = grid.G, gw = grid.w;
      if (loss) { let t = 0; for (let i = 0; i <= 2 * G; i++) t += loss[i]; for (let i = 0; i <= 2 * G; i++) loss[i] /= t; }
      else {
        loss = new Float64Array(2 * G + 1);
        const own = Math.max(1e-6, varD - VC), sg = Math.sqrt(Math.log(1 + VN0 / (EN * EN))), per = r * X1 - hs - regen * pInt;
        for (let i = 0; i < 5; i++) {
          const f = Math.exp(sg * GHX[i] - sg * sg / 2), mm = EM * f; let m1 = mu + (f - 1) * EN * per; if (enr) { enrageSums(enr, mm); m1 += eAvg * (ENR[0] - X1s); }
          const sd1 = Math.sqrt(own * f + gw * gw / 12); let prev = 0;
          for (let k = 0; k <= 2 * G; k++) { const z = ((k - G + 0.5) * gw - m1) / sd1, q = k === 2 * G ? 1 : z < -8 ? 0 : z > 8 ? 1 : Phi(z); loss[k] += GHW[i] * (q - prev); prev = q; }
        }
      }
      heal = lsK && lsCh > 0 && e.hp / eff <= NMAX ? [[lsCh * (1 - c), b * lsAmt / gw], [lsCh * c, cb * lsAmt / gw]] : null;   // the killing swing's heal
    }
    return { mu, sd, time: T, n: EN, dps, dpsUp, upAt, loss, heal, safe: mu + EH + 6 * Math.sqrt(Math.max(0, varD - VH)) <= 0 };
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
    const H = p.maxHp, w = H / (G - 0.5);   // HP bin j holds (j - 0.5) * w HP, so 0 HP lies halfway between bin 0 (dead) and bin 1
    const walkE = (d.core.walk.perEnemy + (pause || 0)) / spd, walkW = d.core.walk.betweenWaves / spd, regenRate = p.regen * spd;
    const per = d.core.enemiesPerWave, bossEvery = d.core.bossEvery, grid = { G, w };
    let dist = new Float64Array(G + 1), met = new Float64Array(G + 1), tmp = new Float64Array(G + 1);   // HP chances by bin, 0 = dead. met: runs that already fought this wave's boss
    dist[G] = 1;
    const pAlive = new Float64Array(maxWave + 2);
    let alive = 1, coins = 0, time = 0, kills = 0, expEnd = 0, wave = start, easy = true;
    const total = a => { let t = 0; for (let j = 1; j <= G; j++) t += a[j]; return t; };
    const shiftUp = (a, amt) => {                                              // regen while walking: move chances up, capped
      const k = amt / w, ki = Math.floor(k), fr = k - ki;
      tmp.fill(0);
      for (let j = 1; j <= G; j++) { const m = a[j]; if (!m) continue; tmp[Math.min(G, j + ki)] += m * (1 - fr); tmp[Math.min(G, j + ki + 1)] += m * fr; }
      const t = a; a = tmp; tmp = t; return a;
    };
    const dieTime = (f, hp) => {   // seconds until an enemy has taken hp: steady at first, then rising once enraged
      const t = hp / Math.max(1e-9, f.dps), over = t - f.upAt;
      return over > 0 && f.dpsUp > 0 ? f.upAt + (Math.sqrt(f.dps * f.dps + 2 * f.dpsUp * over * f.dps) - f.dps) / f.dpsUp : t;
    };
    // One fight against a mix of enemy types, built once per wave: the types are the same for every slot. Two stages, so a heal
    // can't undo a death: HP lost up to your killing swing (kern by bins lost, pd / pc = chance to die / end at full HP from bin
    // j), then that swing's heal (heal: [bins, chance] pairs).
    const newMix = () => ({ kern: new Float64Array(2 * G + 1), pd: new Float64Array(G + 1), pc: new Float64Array(G + 1), lost: new Float64Array(G + 1), hk: new Float64Array(G + 2), at: new Int32Array(2 * G + 1), v: new Float64Array(2 * G + 1), n: 0 });
    const mixA = newMix(), mixB = newMix();
    const prepMix = (M, types) => {
      const { kern, pd, pc, lost, hk } = M; kern.fill(0); pd.fill(0); pc.fill(0); lost.fill(0); hk.fill(0);
      // lost[j]: fight time that never happens because a run at j HP bins dies partway (average, weighted by type). A losing
      // fight of length T that would have cost L HP ends after about T x HP / L.
      let healP = 0, live = 0;
      for (const t of types) {
        const f = t.f, X = f.loss;
        if (f.mu >= 1e11) { for (let j = 1; j <= G; j++) { pd[j] += t.wgt; lost[j] += t.wgt * (f.time - Math.min(f.time, dieTime(f, j * w))); } continue; }   // can't be killed
        const dmg = f.dpsUp > 0 && f.time > f.upAt ? f.dps * f.time + f.dpsUp * Math.pow(f.time - f.upAt, 2) / 2 : 0;
        live += t.wgt;
        for (let s = 0; s <= 2 * G; s++) kern[s] += t.wgt * X[s];
        // losses past your whole HP sit in the last bin: what they really average follows from the fight's average
        let q = 0, sum = 0, rest = f.mu / w; for (let s = -G; s < G; s++) rest -= s * X[s + G]; if (f.heal) for (const [chance, bins] of f.heal) rest += chance * bins;
        for (let j = G; j >= 1; j--) {
          const v = X[j + G]; q += v; sum += j === G ? Math.max(v * G, rest) : v * j; if (q <= 1e-9) continue;
          const h = (j - 0.5) * w, L = sum / q * w; pd[j] += t.wgt * q;
          if (L > h) lost[j] += t.wgt * q * (dmg ? Math.max(0, f.time - dieTime(f, dmg * h / L)) : f.time * (1 - h / L));   // enraged fights do most of their damage late
        }
        q = 0; for (let s = -G; s <= 0; s++) { q += X[s + G]; pc[G + s] += t.wgt * q; }
        if (f.heal) for (const [chance, bins] of f.heal) { const x = Math.min(G, bins), i = Math.floor(x); hk[i] += t.wgt * chance * (1 - x + i); hk[i + 1] += t.wgt * chance * (x - i); healP += t.wgt * chance; }
      }
      M.n = 0; for (let s = 1 - G; s < G; s++) if (kern[s + G] > 1e-7) { M.at[M.n] = s; M.v[M.n++] = kern[s + G]; }   // only the losses that happen
      M.noHeal = live ? 1 - healP / live : 1; M.heal = [];
      if (healP) for (let i = 0; i <= G + 1; i++) if (hk[i] > 1e-9) M.heal.push([i, hk[i] / live]);
    };
    const hit = new Float64Array(G + 1), bufs = [0, 1, 2].map(() => new Float64Array(G + 1));
    const fight = (M, src, out) => {   // adds src after one fight to out
      const { pc, at, v, n, heal, noHeal } = M, to = heal.length ? hit : out; if (heal.length) hit.fill(0);
      let full = 0; for (let j = 1; j <= G; j++) full += src[j] * pc[j];
      to[G] += full;
      for (let i = 0; i < n; i++) { const s = at[i], q = v[i], j1 = Math.min(G, G - 1 + s); for (let j = Math.max(1, s + 1); j <= j1; j++) to[j - s] += src[j] * q; }
      if (heal.length) { for (let j = 1; j <= G; j++) out[j] += hit[j] * noHeal; for (const [i, q] of heal) for (let j = 1; j <= G; j++) out[Math.min(G, j + i)] += hit[j] * q; }
    };
    const lostIn = (M, a) => { let t = 0; for (let j = 1; j <= G; j++) if (a[j]) t += a[j] * M.lost[j]; return t; };
    const regTypes = en.regular;
    for (; wave <= maxWave; wave++) {
      pAlive[wave] = alive; expEnd += alive;     // P(reached >= wave)
      if (alive < 1e-5) break;
      const isBoss = wave % bossEvery === 0, sh = EP.spawnShares();
      const type = def => { const e = EP.enemyAt(def, wave, run, st.enemy); return { e, f: EP.fightStats(st, e, offline, step, easy ? null : grid) }; };
      let fr = regTypes.map(type), fb = isBoss ? type(en.boss) : null; const pb = isBoss ? 1 / per : 0;
      // safe: regen alone makes up for the fight, so everyone stays at full HP. The loss distributions are only made once that ends.
      const allSafe = easy && fr.every(x => x.f.safe) && (!fb || fb.f.safe);
      if (easy && !allSafe) { easy = false; fr = regTypes.map(type); fb = isBoss ? type(en.boss) : null; }
      const timeR = fr.reduce((a, x, i) => a + sh[i] * x.f.time, 0), coinR = fr.reduce((a, x, i) => a + EP.coinsFor(x.e, p.coinBonus) * sh[i], 0), coinB = fb ? EP.coinsFor(fb.e, p.coinBonus) : 0;   // average of whole-coin drops
      if (!allSafe) { prepMix(mixA, fr.map((x, i) => ({ f: x.f, wgt: sh[i] }))); if (fb) { prepMix(mixB, [{ f: fb.f, wgt: 1 }]); met.fill(0); } }
      for (let slot = 0; slot < per; slot++) {
        let boss = alive * pb, bossWon = null;   // share of runs that meet the boss in this slot
        if (!allSafe) {
          // a boss wave has exactly one boss, in a random slot: runs that haven't met it yet do so now with chance 1 / slots left
          dist = shiftUp(dist, regenRate * walkE); if (fb && slot) met = shiftUp(met, regenRate * walkE);
          const out = bufs[0].fill(0);
          if (fb) {
            const now = 1 / (per - slot), bossOut = bufs[1].fill(0), bs = bufs[2];
            for (let j = 1; j <= G; j++) { bs[j] = dist[j] * now; dist[j] -= bs[j]; }
            boss = total(bs); time += boss * (fb.f.time + walkE) + (alive - boss) * (timeR + walkE);
            time -= lostIn(mixB, bs) + lostIn(mixA, dist) + lostIn(mixA, met);
            fight(mixB, bs, bossOut); bossWon = total(bossOut); fight(mixA, met, bossOut); if (slot < per - 1) fight(mixA, dist, out);
            bufs[1] = met; met = bossOut; bufs[0] = dist; dist = out; alive = total(dist) + total(met);
          } else { time += alive * (timeR + walkE) - lostIn(mixA, dist); fight(mixA, dist, out); bufs[0] = dist; dist = out; alive = total(dist); }
        }
        else time += boss * (fb ? fb.f.time : 0) + (alive - boss) * timeR + alive * walkE;
        const won = bossWon == null ? boss : bossWon;
        coins += won * coinB + (alive - won) * coinR; kills += alive;   // a death mid-fight earns nothing
      }
      if (fb && !allSafe) { const t = dist; dist = met; met = t; }   // everyone has met the boss by now
      time += alive * walkW;
      if (!allSafe) dist = shiftUp(dist, regenRate * walkW);
    }
    const pReach = wv => wv < start ? 1 : (wv <= wave ? pAlive[wv] : 0);
    return { expEnd: expEnd + start - 1, pAlive, lastWave: wave, coinsPerRun: coins, secPerRun: time, killsPerRun: kills, coinsPerSec: coins / Math.max(1, time), pReach };
  }
})(typeof window !== 'undefined' ? window : globalThis);
