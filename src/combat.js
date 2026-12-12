/* Hit-by-hit combat simulation. Each side attacks on its own timer; HP carries between enemies and waves;
   regen ticks continuously (also while walking). Death ends the run (restart at wave 1). */
(function (g) {
  const EP = g.EP;

  // One run from wave `start` until death or `maxWave`. Returns progress, time and coins.
  EP.simulateRun = function (st, opts) {
    opts = opts || {};
    const d = EP.data, p = st.player, spd = st.eventSpeed, run = st.run;
    const rand = opts.rand || EP.rng(opts.seed || 1);
    const walkE = d.core.walk.perEnemy / spd, walkW = d.core.walk.betweenWaves / spd;
    const pAT = p.atkTime / spd, minHit = d.core.minHitDamage;
    const maxWave = opts.maxWave || 2000, maxTime = opts.maxTime || Infinity;
    const playerFirst = opts.playerFirst != null ? opts.playerFirst : !!d.core.playerFirstOnTie;
    const firstStrike = opts.firstStrike != null ? opts.firstStrike : d.core.firstStrike !== false;
    const contactEnemyFirst = opts.contactEnemyFirst != null ? opts.contactEnemyFirst : !!d.core.contactEnemyFirst;
    const lsOnKill = opts.lifestealOnKill != null ? opts.lifestealOnKill : !!d.core.lifestealOnKill;
    let hp = opts.startHp != null ? opts.startHp : p.maxHp, t = 0, kills = 0, bosses = 0, coins = 0;
    let wave = opts.start || 1, cause = null, lsHealed = 0;
    const heal = (amt) => { hp = Math.min(p.maxHp, hp + amt); };
    const regen = p.regen * spd;   // regen is per game-second, so event speed speeds it up in real time
    const cache = {};
    const enemyFor = (def, w) => { const k = def.id + w; return cache[k] || (cache[k] = EP.enemyAt(def, w, run, st.enemy)); };
    // Snowball (off unless opts.snowballEvery or core.snowballSec is set): every sbEvery real seconds, 2x Attack minus
    // armor (no crit, no lifesteal) to every enemy of the wave still alive; one it kills dies on the path. A proc during
    // the between-wave walk is wasted. The catch count carries over, so the first proc comes at a random phase.
    const sbEvery = opts.snowballEvery != null ? opts.snowballEvery : (d.core.snowballSec || 0);
    let sbNext = sbEvery > 0 ? rand() * sbEvery : Infinity, sbProcs = 0, sbKills = 0, sbWasted = 0;
    let es = [], eLeft = [], cur = 0;   // current wave's enemies and HP left; cur = index of the next or engaged enemy
    const proc = () => {
      sbProcs++;
      for (let j = cur; j < es.length; j++) if (eLeft[j] > 0) { eLeft[j] -= Math.max(minHit, 2 * p.atk - es[j].armor); if (eLeft[j] <= 0) sbKills++; }
    };
    const walkFor = (dur, wasted) => {   // walking from t to t + dur, procs on the way
      while (sbNext <= t + dur) { if (wasted) { sbProcs++; sbWasted++; } else proc(); sbNext += sbEvery; }
      t += dur; heal(regen * dur);
    };
    outer:
    for (; wave <= maxWave; wave++) {
      es = EP.waveEnemies(wave, rand).map(def => enemyFor(def, wave)); eLeft = es.map(e => e.hp);
      for (cur = 0; cur < es.length; cur++) {
        const e = es[cur];
        walkFor(walkE, false);
        let eHp = eLeft[cur], now = 0;
        if (eHp <= 0) {   // killed on the path by a Snowball: no fight, no contact swing
          kills++; if (e.boss) bosses++;
          coins += Math.floor(e.coinBase * EP.coinFactor(wave) * p.coinBonus / 100);
          if (t >= maxTime) break outer;
          continue;
        }
        // Both sides strike on contact, then on their timers (fits "mimics hit you before dying" and the 0.9 s threshold).
        // On contact the enemy's swing lands even if your first hit kills it (60 fps recordings, 2026-12-10).
        let pNext = firstStrike ? 0 : pAT, eNext = firstStrike ? 0 : e.atkTime / spd;
        const pHit = EP.playerHitChance(p, e);
        const eHit = EP.enemyHitChance(p, e);
        const pBase = Math.max(minHit, p.atk - e.armor);
        let eBase = Math.max(minHit, e.atk - p.armor), enr = 0;
        while (true) {
          const sbAt = sbNext - t;
          if (sbAt < pNext && sbAt < eNext) {   // Snowball lands mid-fight
            const dt = Math.max(0, sbAt - now); now = Math.max(now, sbAt);
            heal(regen * dt); if (e.regen) eHp = Math.min(e.hp, eHp + e.regen * spd * dt);
            eLeft[cur] = eHp; proc(); eHp = eLeft[cur]; sbNext += sbEvery;
            if (eHp <= 0) break;
            continue;
          }
          const next = Math.min(pNext, eNext), dt = next - now; now = next;
          heal(regen * dt); if (e.regen) eHp = Math.min(e.hp, eHp + e.regen * spd * dt);
          // Ties within 1 microsecond (swing times often line up: 0.4 s vs a 1.2 s Nutcracker). Contact tie: enemy first under
          // core.contactEnemyFirst; other ties: player first unless core.playerFirstOnTie is false. (Before 2026-12-12 only
          // exact float equality counted as a tie, so mid-fight ties fell to rounding noise.)
          const tie = Math.abs(pNext - eNext) < 1e-6;
          if (tie ? (playerFirst && !(contactEnemyFirst && firstStrike && pNext === 0)) : pNext < eNext) {
            if (rand() < pHit) {
              let dmg = pBase; if (rand() * 100 < p.critCh) dmg *= p.critDmg;
              eHp -= dmg;
              if ((eHp > 0 || lsOnKill) && p.lsCh > 0 && rand() * 100 < p.lsCh) { lsHealed += dmg * p.lsAmt / 100; heal(dmg * p.lsAmt / 100); }   // killing blows too when core.lifestealOnKill   // no lifesteal on killing blows
            }
            pNext += pAT;
            if (eHp <= 0) break;
          } else {
            if (e.enrage && eHp <= e.hp * e.enrage.belowHpPct / 100) {   // Enraged: each hit stacks extra attack
              enr++; eBase = Math.max(minHit, Math.round(e.rawAtk * (1 + e.enrage.atkStackPct / 100 * enr)) + (st.enemy.atk || 0) - p.armor);
            }
            if (rand() < eHit) {
              let dmg = eBase; if (rand() * 100 < e.critCh) dmg *= e.critDmg;
              hp -= dmg;
              if (hp <= 0) { t += now; cause = e.name; break outer; }
            }
            eNext += e.atkTime / spd;
          }
        }
        t += now; kills++; if (e.boss) bosses++;
        coins += Math.floor(e.coinBase * EP.coinFactor(wave) * p.coinBonus / 100);
        if (t >= maxTime) break outer;
      }
      walkFor(walkW, true);
    }
    return { reached: Math.min(wave, maxWave), timeSec: t, kills, bosses, coins, cause, died: cause != null, hp, lsHealed, sbProcs, sbKills, sbWasted };
  };

  // Many runs from wave 1: distribution of the wave where runs end.
  EP.deathWaves = function (st, n, seed, maxWave) {
    const rand = EP.rng(seed || 7), out = [];
    for (let i = 0; i < (n || 200); i++) out.push(EP.simulateRun(st, { rand, maxWave }));
    const w = out.map(r => r.reached).sort((a, b) => a - b), q = f => w[Math.min(w.length - 1, Math.floor(f * w.length))];
    const causes = {}; out.forEach(r => { if (r.cause) causes[r.cause] = (causes[r.cause] || 0) + 1; });
    return { p10: q(0.1), p50: q(0.5), p90: q(0.9), max: w[w.length - 1], mean: w.reduce((a, b) => a + b, 0) / w.length, runs: out, causes };
  };

  // Steady loop: repeated runs over `seconds` (offline/idle). Returns totals.
  EP.simulatePeriod = function (st, seconds, seed) {
    const rand = EP.rng(seed || 11); let t = 0, kills = 0, bosses = 0, coins = 0, deaths = 0, best = 0, waves = 0;
    while (t < seconds) {
      const r = EP.simulateRun(st, { rand, maxTime: seconds - t });
      t += r.timeSec; kills += r.kills; bosses += r.bosses; coins += r.coins; waves += r.reached - 1;
      best = Math.max(best, r.reached); if (r.died) deaths++;
    }
    return { seconds, kills, bosses, coins, deaths, best, wavesCleared: waves };
  };
})(typeof window !== 'undefined' ? window : globalThis);
