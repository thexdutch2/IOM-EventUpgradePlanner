/* Resource income: ore nodes, bars, snowflakes. All rates are per real second unless noted. */
(function (g) {
  const EP = g.EP;

  EP.unlockedTiers = function (run, bestWave) {
    return EP.data.refining.tiers.filter(t => t.nodeHp && (!t.corruptOnly || run === 'corrupted') && bestWave >= t.unlockWave);
  };

  // Ore income per tier. Auto Mine rolls once per spawned node; manualShare is the share of the other nodes the
  // player taps (averaged over the day, so live share x tapped share; 0 = auto-mined nodes only).
  EP.oreIncome = function (st, bestWave, offline, manualShare) {
    const p = st.player, spd = st.eventSpeed, d = EP.data.refining;
    const tiers = EP.unlockedTiers(st.run, bestWave);
    const wSum = tiers.reduce((a, t) => a + (d.tierWeights[t.id] || 0), 0);
    const spawnsPerSec = spd / p.spawnTime;
    const yieldPerNode = 1 + (p.golden / 100) * (p.goldMult - 1);
    const auto = p.autoMine / 100;
    // Share of spawned nodes that end up mined (see refining.json autoMine).
    const rule = d.autoMine ? d.autoMine[offline ? 'offline' : 'live'] : 'atSpawn';
    const minedShare = rule === 'allMined' ? 1 : auto + (1 - auto) * Math.max(0, Math.min(1, manualShare || 0));
    const out = {}; let occupied = 0;
    tiers.forEach(t => {
      const share = (d.tierWeights[t.id] || 0) / wSum;
      out[t.id] = spawnsPerSec * share * minedShare * yieldPerNode;
      const mineSec = Math.ceil(t.nodeHp / Math.max(1, p.tap)) / spd;   // auto-mine hits once per second
      occupied += spawnsPerSec * share * auto * mineSec;               // average protected nodes on field
    });
    return { perSec: out, spawnsPerSec, minedShare, autoNodesOnField: occupied, fieldClogged: occupied > p.maxField * 0.8 };
  };

  // Seconds per bar as the in-game craft timer shows them at the start (developer, 2026-12-11: T4 44.1 s and T5 52.9 s at
  // +240% refining = 150 / 180 base). The timer counts event seconds, so in corrupted it runs down 1.3x faster than a clock.
  EP.smeltTimer = function (st, tierId) {
    const t = EP.data.refining.tiers.find(x => x.id === tierId);
    return t.smeltTime / (1 + st.player.refinePct / 100);
  };
  // Real seconds per bar (developer's video, 2026-12-15: timer 17.6 s, finished after 13.51 s = 1.30x).
  EP.smeltSeconds = function (st, tierId) { return EP.smeltTimer(st, tierId) / st.eventSpeed; };

  // Snowflake income per hour. manualShare = share of non-auto flakes the player taps.
  EP.snowIncome = function (state, st, manualShare) {
    const s = EP.data.snowflakes, lv = id => state.snow[id] || 0;
    const interval = (s.fall.intervalMin + s.fall.intervalMax) / 2 / (1 + 0.05 * lv('s_rate'));
    const perHour = 3600 / interval * st.eventSpeed;
    const ac = Math.min(1, 0.04 * lv('s_autocatch')), caught = ac + (1 - ac) * (manualShare || 0);
    const G = 0.02 * lv('s_gch'), R = 0.01 * lv('s_rch');
    const Gx = s.flake.goldMultBase + lv('s_gmult'), Rx = s.flake.rainbowMultBase + lv('s_rmult');
    const ev = (1 - G) + G * (1 - R) * Gx + G * R * Gx * Rx;
    const bliz = lv('s_blizzard') ? 1 + 0.005 * 10 * caught : 1;   // bonus flakes are caught at the same rate as the rest
    return { fallsPerHour: perHour, caughtShare: caught, valuePerFlake: ev, catchesPerHour: perHour * caught * bliz, perHour: perHour * caught * ev * bliz };
  };

  // Real seconds between Snowball procs: one every 10 catches (each catch counts 1, whatever its multiplier; Blizzard
  // bonus flakes count too). 0 = no Snowball. Feed it to core.snowballSec or opts.snowballEvery of the combat sims.
  EP.snowballEvery = function (state, st, manualShare) {
    if (!(state.snow && state.snow.s_snowball)) return 0;
    const c = EP.snowIncome(state, st, manualShare).catchesPerHour;
    return c > 0 ? 36000 / c : 0;
  };
})(typeof window !== 'undefined' ? window : globalThis);
