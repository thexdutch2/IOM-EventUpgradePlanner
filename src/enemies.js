/* Enemy stats by wave, after the player's enemy debuffs. */
(function (g) {
  const EP = g.EP;
  EP.enemyAt = function (def, wave, run, mods) {
    // coins: drops are whole numbers (floor) at the time of the kill
    const sc = EP.data.enemies.scaling[run === 'corrupted' ? 'corrupted' : 'normal'];
    const w1 = wave - 1;
    const hp = Math.round(def.hp * (1 + sc.hp * w1));
    const rawAtk = def.atk * (1 + sc.atk * w1);
    mods = mods || {};
    return {
      id: def.id, name: def.name, rawAtk, enrage: def.enrage || null, boss: def.id === EP.data.enemies.boss.id,
      hp,
      atk: Math.max(0, Math.round(rawAtk) + (mods.atk || 0)),
      armor: Math.max(0, def.armor + Math.floor(sc.armor * w1) + (mods.armor || 0)),
      acc: def.acc, dodge: def.dodge, critCh: def.critCh,
      critDmg: Math.max(1, def.critDmg + (mods.critDmg || 0)),
      atkTime: def.atkTime + (mods.atkTime || 0),
      regen: def.regenPctMaxHp ? hp * def.regenPctMaxHp / 100 : 0,
      coinBase: def.coin
    };
  };
  EP.coinFactor = function (wave) {
    const c = EP.data.enemies.coinWaveStep;
    return 1 + c.rate * Math.floor((wave - 1) / c.every);
  };
  // Share of each regular enemy type (data spawnWeight, measured from recordings; equal if missing). Same order as regular.
  EP.spawnShares = function () {
    const reg = EP.data.enemies.regular, key = reg.map(e => e.spawnWeight).join(',');
    if (EP._shares && EP._shares.key === key) return EP._shares.v;
    const w = reg.map(e => e.spawnWeight > 0 ? e.spawnWeight : (reg.some(x => x.spawnWeight > 0) ? 0 : 1)), t = w.reduce((a, b) => a + b, 0);
    const v = w.map(x => x / t); EP._shares = { key, v }; return v;
  };
  // Chance an enemy swing lands: 1 - (your dodge - its accuracy). core.enemyHitMult scales it (1 normally; the
  // Experimental fight rules use the value measured from recordings, see core.json).
  // Player's hit chance: miss = max(0, enemy dodge - accuracy) %. Checked 2026-12-12 on the developer's W1-W405 recording:
  // Pudding (35 dodge vs 25 accuracy) missed at contact 23 of 199 (11.6%), every other type 0 of 1,000+ (test/rec/contact_miss.py).
  EP.playerHitChance = function (p, e) { return 1 - Math.max(0, e.dodge - p.acc) / 100; };
  // Fight rules: core.fightRules.current (default since 2.5.0) or .old (up to 2.4.2, Settings 'Fight rules: Old').
  EP.setFightRules = function (old) { const c = EP.data.core; if (c.fightRules) Object.assign(c, c.fightRules[old ? 'old' : 'current']); };
  EP.enemyHitChance = function (p, e) { const c = EP.data.core; return (c.enemyHitMult || 1) * Math.max(0, 1 - (c.dodgeMult || 1) * Math.max(0, p.dodge - e.acc) / 100); };
  EP.waveEnemies = function (wave, rand) {
    const e = EP.data.enemies, out = [], n = EP.data.core.enemiesPerWave, sh = EP.spawnShares();
    const bossSlot = wave % EP.data.core.bossEvery === 0 ? Math.floor(rand() * n) : -1;
    for (let i = 0; i < n; i++) {
      if (i === bossSlot) { out.push(e.boss); continue; }
      let r = rand(), k = 0; while (k < sh.length - 1 && r >= sh[k]) { r -= sh[k]; k++; }
      out.push(e.regular[k]);
    }
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);
