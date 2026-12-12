/* Offline play: stored ticks are replayed at login, 1 tick per real second, at most one attack per side per tick.
   Game timers (attack time, walking) advance eventSpeed game-seconds per tick. */
(function (g) {
  const EP = g.EP;

  EP.simulateRunTicks = function (st, opts) {
    opts = opts || {};
    const d = EP.data, p = st.player, spd = st.eventSpeed, run = st.run;
    const contactEnemyFirst = opts.contactEnemyFirst != null ? opts.contactEnemyFirst : !!EP.data.core.contactEnemyFirst;
    const lsOnKill = opts.lifestealOnKill != null ? opts.lifestealOnKill : !!EP.data.core.lifestealOnKill;
    const rand = opts.rand || EP.rng(opts.seed || 1);
    const maxTicks = opts.maxTicks || Infinity, maxWave = opts.maxWave || 2000;
    const walkE = d.core.walk.perEnemy, walkW = d.core.walk.betweenWaves, minHit = d.core.minHitDamage;
    // Who acts first inside a tick: 'player', 'enemy', or 'due' = whoever's timer became ready earlier in the tick (ties: player).
    const order = opts.tickOrder || d.core.offline.tickOrder || 'player';
    const tieToPlayer = opts.playerFirst != null ? opts.playerFirst : !!d.core.playerFirstOnTie;
    let hp = p.maxHp, ticks = 0, kills = 0, bosses = 0, coins = 0, wave = opts.start || 1, cause = null;
    const heal = a => { hp = Math.min(p.maxHp, hp + a); };
    const cache = {};
    const enemyFor = (def, w) => { const k = def.id + w; return cache[k] || (cache[k] = EP.enemyAt(def, w, run, st.enemy)); };
    // Snowball (off unless opts.snowballEvery or core.snowballSec is set), as in combat.js: every sbEvery real seconds
    // (= ticks), 2x Attack minus armor to every enemy of the wave still alive; wasted during the between-wave walk.
    const sbEvery = opts.snowballEvery != null ? opts.snowballEvery : (d.core.snowballSec || 0);
    let sbNext = sbEvery > 0 ? rand() * sbEvery : Infinity, sbProcs = 0, sbKills = 0, sbWasted = 0;
    let es = [], eLeft = [], cur = 0;
    const proc = () => {
      sbProcs++;
      for (let j = cur; j < es.length; j++) if (eLeft[j] > 0) { eLeft[j] -= Math.max(minHit, 2 * p.atk - es[j].armor); if (eLeft[j] <= 0) sbKills++; }
    };
    // Walking is continuous (spd game-seconds per tick, fractions carry over); the contact strike happens on arrival.
    const walk = (gameSec, wasted) => {
      const n = gameSec / spd;
      while (sbNext <= ticks + n) { if (wasted) { sbProcs++; sbWasted++; } else proc(); sbNext += sbEvery; }
      ticks += n; heal(p.regen * spd * n);
    };
    outer:
    for (; wave <= maxWave; wave++) {
      es = EP.waveEnemies(wave, rand).map(def => enemyFor(def, wave)); eLeft = es.map(e => e.hp);
      for (cur = 0; cur < es.length; cur++) {
        const e = es[cur];
        walk(walkE, false);
        if (eLeft[cur] <= 0) {   // killed on the path by a Snowball: no fight, no contact swing
          kills++; if (e.boss) bosses++;
          coins += Math.floor(e.coinBase * EP.coinFactor(wave) * p.coinBonus / 100);
          if (ticks >= maxTicks) break outer;
          continue;
        }
        let eHp = eLeft[cur], pAcc = p.atkTime, eAcc = e.atkTime;          // both strike on contact
        const pHit = EP.playerHitChance(p, e), eHit = EP.enemyHitChance(p, e);
        const pBase = Math.max(minHit, p.atk - e.armor);
        let eBase = Math.max(minHit, e.atk - p.armor), enr = 0;
        let first = true;
        const pAct = () => {
          if (pAcc >= p.atkTime) {
            pAcc = Math.min(pAcc - p.atkTime, p.atkTime * 0.999);
            if (rand() < pHit) {
              let dmg = pBase; if (rand() * 100 < p.critCh) dmg *= p.critDmg;
              eHp -= dmg; if ((eHp > 0 || lsOnKill) && p.lsCh > 0 && rand() * 100 < p.lsCh) heal(dmg * p.lsAmt / 100);   // no lifesteal on killing blows
            }
          }
        };
        const eAct = () => {
          if (eAcc >= e.atkTime) {
            eAcc = Math.min(eAcc - e.atkTime, e.atkTime * 0.999);
            if (e.enrage && eHp <= e.hp * e.enrage.belowHpPct / 100) {
              enr++; eBase = Math.max(minHit, Math.round(e.rawAtk * (1 + e.enrage.atkStackPct / 100 * enr)) + (st.enemy.atk || 0) - p.armor);
            }
            if (rand() < eHit) {
              let dmg = eBase; if (rand() * 100 < e.critCh) dmg *= e.critDmg;
              hp -= dmg;
            }
          }
        };
        let died = false, firstTick = true, pPrev = pAcc, ePrev = eAcc;
        while (true) {
          if (!first) ticks++;                                        // each later exchange costs one tick
          first = false;
          while (sbNext <= ticks) { eLeft[cur] = eHp; proc(); eHp = eLeft[cur]; sbNext += sbEvery; }   // Snowball lands before this tick's swings
          if (eHp <= 0) break;
          let enemyFirst = order === 'enemy' || (firstTick && contactEnemyFirst);   // the contact swing lands even on a one-shot
          if (order === 'due' && !firstTick) {
            const pDue = Math.max(0, p.atkTime - pPrev), eDue = Math.max(0, e.atkTime - ePrev);   // game-seconds into the tick when each is ready
            enemyFirst = Math.abs(eDue - pDue) < 1e-6 ? !tieToPlayer : eDue < pDue;   // ties: see combat.js
          }
          firstTick = false;
          if (enemyFirst) { eAct(); if (hp <= 0) { died = true; break; } pAct(); if (eHp <= 0) break; }
          else { pAct(); if (eHp <= 0) break; eAct(); if (hp <= 0) { died = true; break; } }
          heal(p.regen * spd); if (e.regen) eHp = Math.min(e.hp, eHp + e.regen * spd);
          pPrev = pAcc; ePrev = eAcc; pAcc += spd; eAcc += spd;
        }
        if (died) { cause = e.name; break outer; }
        kills++; if (e.boss) bosses++;
        coins += Math.floor(e.coinBase * EP.coinFactor(wave) * p.coinBonus / 100);
        if (ticks >= maxTicks) break outer;
      }
      walk(walkW, true);
    }
    return { reached: Math.min(wave, maxWave), timeSec: ticks, kills, bosses, coins, cause, died: cause != null, endWave: wave, sbProcs, sbKills, sbWasted };
  };

  // An offline session of `seconds` (each second = one tick), starting mid-run at `startWave`.
  EP.simulateOffline = function (st, seconds, seed, startWave) {
    const rand = EP.rng(seed || 13); let t = 0, kills = 0, bosses = 0, coins = 0, deaths = 0, best = 0, endWave = 1, start = startWave || 1;
    const runEnds = [];
    while (t < seconds) {
      const r = EP.simulateRunTicks(st, { rand, start, maxTicks: seconds - t });
      t += r.timeSec; kills += r.kills; bosses += r.bosses; coins += r.coins; best = Math.max(best, r.reached);
      if (r.died) { deaths++; runEnds.push(r.reached); start = 1; } else endWave = r.endWave;
    }
    return { seconds, kills, bosses, coins, deaths, best, endWave, runEnds };
  };
})(typeof window !== 'undefined' ? window : globalThis);
