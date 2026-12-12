/* Original 12x12 pixel icons, drawn as crisp SVG rects. One letter per pixel; '.' is empty. */
(function (g) {
  const APP = g.APP = g.APP || {};
  const PAL = { K: '#16131f', W: '#f4f1ff', L: '#b9b4cc', S: '#c9d3e0', R: '#e2414f', r: '#9a2433', G: '#3fcf5a', g: '#23863a', B: '#3a7bea', b: '#244c9a',
    Y: '#f7c843', y: '#b8861f', P: '#a77de0', p: '#6c48a8', C: '#5fd6f0', c: '#2a8fb0', O: '#ff8a2a', N: '#a8703f', n: '#6e4423', D: '#3b3f4c', T: '#d9a868' };
  const ART = {
    heart: ['............', '..KK....KK..', '.KRRK..KRRK.', 'KRWRRKKRRRRK', 'KRRRRRRRRRRK', 'KRRRRRRRRRRK', '.KRRRRRRRRK.', '..KRRRRRRK..', '...KRRRRK...', '....KRRK....', '.....KK.....', '............'],
    sword: ['.........KKK', '........KSSK', '.......KSSK.', '......KSSK..', '.....KSSK...', '..K.KSSK....', '..KKSSK.....', '...KYK......', '..KNKK......', '.KNK..K.....', 'KNK.........', 'KK..........'],
    shield: ['.KKKKKKKKKK.', '.KBBBBRRRRK.', '.KBBBBRRRRK.', '.KBWBBRRRRK.', '.KBBBBRRRRK.', '.KRRRRBBBBK.', '.KRRRRBBBBK.', '..KRRRBBBK..', '..KRRRBBBK..', '...KRRBBK...', '....KRBK....', '.....KK.....'],
    eye: ['............', '............', '....KKKK....', '..KKWWWWKK..', '.KWWWBBWWWK.', 'KWWWBKKBWWWK', 'KWWWBKKBWWWK', '.KWWWBBWWWK.', '..KKWWWWKK..', '....KKKK....', '............', '............'],
    boot: ['............', '...KKKK.....', '...KRRK.....', '...KRRK.....', '...KRRK.....', '...KRRK.....', '...KRRRKK...', '...KRRRRRKK.', '..KRRRRRRRRK', '..KWWWWWWWWK', '..KKKKKKKKKK', '............'],
    coin: ['....KKKK....', '..KKPPPPKK..', '.KPPpppPPPK.', '.KPpPPPPpPK.', 'KPPpPWWPpPPK', 'KPPpPWWPpPPK', 'KPPpPPPPpPPK', '.KPPpppppPK.', '.KPPPPPPPPK.', '..KKPPPPKK..', '....KKKK....', '............'],
    clock: ['....KKKK....', '..KKWWWWKK..', '.KWWWKWWWWK.', '.KWWWKWWWWK.', 'KWWWWKWWWWWK', 'KWWWWKKKKWWK', 'KWWWWWWWWWWK', '.KWWWWWWWWK.', '.KWWWWWWWWK.', '..KKWWWWKK..', '....KKKK....', '............'],
    pick: ['............', '..KKKKKKKK..', '.KSSSSSSSSK.', 'KSK..KN..KSK', 'KK...KN...KK', '.....KN.....', '.....KN.....', '.....KN.....', '.....KN.....', '.....KN.....', '.....KK.....', '............'],
    nugget: ['............', '............', '....KKK.....', '...KYWYK....', '..KYYYYYKK..', '.KYYyYYYYYK.', '.KYyYYYyYYK.', 'KYYYYYYYYyYK', 'KyYYyYYYYYyK', '.KKyyyyyyKK.', '...KKKKKK...', '............'],
    star: ['.....KK.....', '.....KYK....', '....KYYK....', 'KKK.KYYK.KKK', 'KYYKKYYKKYYK', '.KYYYWWYYYK.', '..KYYWWYYK..', '.KYYKYYKYYK.', 'KYYK.KK.KYYK', 'KKK......KKK', '............', '............'],
    burst: ['.....KK.....', '.....KRK....', '....KRRK....', 'KKK.KRRK.KKK', 'KRRKKRRKKRRK', '.KRRROORRRK.', '..KRROORRK..', '.KRRKRRKRRK.', 'KRRK.KK.KRRK', 'KKK......KKK', '............', '............'],
    drop: ['.....KK.....', '.....KRK....', '....KRRK....', '....KRRRK...', '...KRRRRK...', '..KRRWRRRK..', '..KRWRRRRK..', '.KRRWRRRRRK.', '.KRRRRRRRRK.', '..KRRRRRRK..', '...KKKKKK...', '............'],
    cross: ['............', '....KKKK....', '....KGGK....', '....KGGK....', '.KKKKGGKKKK.', '.KGGGGGGGGK.', '.KGGGGGGGGK.', '.KKKKGGKKKK.', '....KGGK....', '....KGGK....', '....KKKK....', '............'],
    hourglass: ['.KKKKKKKKKK.', '.KNNNNNNNNK.', '..KWWWWWWK..', '..KYYYYYYK..', '...KYYYYK...', '....KYYK....', '....KWWK....', '...KWWYWK...', '..KWWYYYWK..', '..KYYYYYYK..', '.KNNNNNNNNK.', '.KKKKKKKKKK.'],
    crate: ['............', '.KKKKKKKKKK.', '.KNNNNNNNNK.', '.KNnNNNNnNK.', '.KNNnNNnNNK.', '.KNNNnnNNNK.', '.KNNNnnNNNK.', '.KNNnNNnNNK.', '.KNnNNNNnNK.', '.KNNNNNNNNK.', '.KKKKKKKKKK.', '............'],
    anvil: ['............', '............', '.KKKKKKKKKK.', 'KSSSSSSSSSSK', '.KKSSSSSSKK.', '...KSSSSK...', '...KSSSSK...', '..KSSSSSSK..', '.KSSSSSSSSK.', '.KKKKKKKKKK.', '............', '............'],
    ingot: ['............', '............', '......KKKK..', '....KKXXXXK.', '..KKXXWXXXK.', '.KXXXWXXXK..', 'KXXXWXXXK...', 'KXXWXXXK....', 'KxXXXXK.....', '.KxxKK......', '..KK........', '............'],
    snow: ['.....KK.....', '...K.CK.K...', '....KCCK....', '.K..KCCK..K.', '.CKKKCCKKKC.', 'KCCCCWWCCCCK', 'KCCCCWWCCCCK', '.CKKKCCKKKC.', '.K..KCCK..K.', '....KCCK....', '...K.CK.K...', '.....KK.....'],
    gem: ['............', '..KKKKKKKK..', '.KCWCCCCWCK.', 'KCCCCCCCCCCK', 'KKKKKKKKKKKK', '.KCCWCCCCCK.', '..KCCWCCCK..', '...KCCCCK...', '....KCCK....', '.....KK.....', '............', '............'],
    bell: ['.....KK.....', '....KYYK....', '...KYYYYK...', '..KYYWYYYK..', '..KYWYYYYK..', '..KYYYYYYK..', '.KYYYYYYYYK.', 'KYYYYYYYYYYK', 'KKKKKKKKKKKK', '.....KYK....', '......K.....', '............'],
    coal: ['....O..O....', '...OYO.OO...', '...OYYOYO...', '..KKOYYOKK..', '.KDDKKKKDDK.', 'KDDDDDDDDDDK', 'KDWKDDDDWKDK', 'KDKKDDDDKKDK', 'KDDDDDDDDDDK', '.KDDDDDDDDK.', '..KKKKKKKK..', '............'],
    gift: ['...KK..KK...', '..KRRKKRRK..', '...KKRRKK...', 'KKKKKRRKKKKK', 'KGGGGRRGGGGK', 'KGGGGRRGGGGK', 'KKKKKRRKKKKK', '.KGGGRRGGGK.', '.KGGGRRGGGK.', '.KGGGRRGGGK.', '.KKKKKKKKKK.', '............'],
    ball: ['............', '....KKKK....', '..KKWWWWKK..', '.KWWWWWLLWK.', '.KWWWWWWLWK.', 'KWWWWWWWWLWK', 'KWWWWWWWWLWK', 'KLWWWWWWLLLK', '.KLWWWWLLLK.', '.KKLLLLLLKK.', '...KKKKKK...', '............'],
    cloud: ['............', '............', '....KKKK....', '..KKWWWWK...', '.KWWWWWWWKK.', 'KWWWWWWWWWWK', 'KWLWWWWWWLWK', '.KKKKKKKKKK.', '..C..C..C...', '.C..C..C....', '............', '............'],
    arrowDown: ['KKKK', 'KRRK', 'KRRK', 'RRRR', '.RR.'],
    ornament: ['.....KK.....', '....KYYK....', '....KKKK....', '..KKBBBBKK..', '.KBBWBBBBBK.', '.KBWBBBBBBK.', 'KBBBBBBBBBBK', 'KBBBBBBBBbBK', '.KBBBBBBbBK.', '.KbBBBBbbBK.', '..KKbbbbKK..', '....KKKK....'],
    cookie: ['....KKKK....', '..KKTTTTKK..', '.KTTnTTTTTK.', '.KTTTTTnTTK.', 'KTnTTTTTTTTK', 'KTTTTnTTTnTK', 'KTTTTTTTTTTK', 'KTnTTTTnTTTK', '.KTTTTTTTTK.', '.KTTTnTTTTK.', '..KKTTTTKK..', '....KKKK....'],
    ginger: ['....KKKK....', '...KNNNNK...', '...KNWNWK...', '...KNNNNK...', '.KKKNNNNKKK.', 'KNNNNWWNNNNK', '.KKKNNNNKKK.', '...KNWWNK...', '...KNNNNK...', '..KNNKKNNK..', '..KNK..KNK..', '..KK....KK..'],
    holly: ['............', '.KK......KK.', 'KGGK....KGGK', 'KGGGK..KGGGK', '.KGGGKKGGGK.', '..KGGRRGGK..', '...KRRRRK...', '..KRRWRRRK..', '..KRRRRRRK..', '...KRRRRK...', '....KKKK....', '............'],
    swordUp: ['..G......KK.', '.GGG....KCK.', 'GGGGG..KCK..', '..G...KCK...', '..G..KCK....', '....KCK.....', '.K.KCK......', '.KKCK.......', '..KNK.......', '.KNKK.......', 'KNK.........', 'KK..........'],
    swordDown: ['..R......KK.', '..R.....KCK.', 'RRRRR..KCK..', '.RRR..KCK...', '..R..KCK....', '....KCK.....', '.K.KCK......', '.KKCK.......', '..KNK.......', '.KNKK.......', 'KNK.........', 'KK..........'],
    quill: ['.........KK.', '........KGGK', '.......KGGGK', '......KGgGK.', '.....KGgGK..', '....KGgGK...', '...KGgGK....', '..KGgGK.....', '..KgGK......', '.KNKK.......', 'KNK.........', 'KK..........'],
    blade: ['.........KK.', '........KCCK', '.......KCBCK', '......KCBCK.', '.....KCBCK..', '....KCBCK...', '...KCBCK....', '..KCBCK.....', '..KbCK......', '.KNKK.......', 'KNK.........', 'KK..........'],
    heartS: ['............', '..KK....KK..', '.KWWK..KWLK.', 'KWWWLKKWLLLK', 'KWWLLLLLLLLK', 'KLLLLLLLLLSK', '.KLLLLLLLSK.', '..KLLLLLSK..', '...KLLLSK...', '....KSSK....', '.....KK.....', '............'],
    bootB: ['.....C......', '....CCC.....', '...KKCKK....', '...KNNK.....', '...KNNK.....', '...KNNK.....', '...KNNNKK...', '...KNNNNNKK.', '..KNNNNNNNNK', '..KnnnnnnnnK', '..KKKKKKKKKK', '............'],
    sack: ['.C........C.', 'CCC......CCC', '.C.KKKKKK.C.', '..KNNNNNNK..', '.KNNNNNNNNK.', 'KNNKNNNNKNNK', 'KNNNNNNNNNNK', 'KNNNTTTTNNNK', 'KNNTTKKTTNNK', '.KNNTTTTNNK.', '..KKKKKKKK..', '............'],
    plus: ['.KK.', 'KGGK', '.KK.'],
    lock: ['....KKKK....', '...KSSSSK...', '..KSK..KSK..', '..KSK..KSK..', '..KSK..KSK..', '.KKKKKKKKKK.', '.KYYYYYYYYK.', '.KYYYKKYYYK.', '.KYYYKKYYYK.', '.KYYYYYYYYK.', '.KyyyyyyyyK.', '.KKKKKKKKKK.']
  };
  const TIER = { t1: ['#3a7bea', '#244c9a'], t2: ['#e9dcc6', '#8a6a4a'], t3: ['#b87a47', '#6e4423'], t4: ['#f0c23d', '#9b7a1f'], t5: ['#3fbf5a', '#c92f3f'], gem: ['#5fd6f0', '#2a8fb0'] };
  const cache = {};
  function draw(name, tint) {
    const key = name + (tint || ''); if (cache[key]) return cache[key];
    const rows = ART[name] || ART.star; let r = '';
    const pal = Object.assign({}, PAL); if (tint && TIER[tint]) { pal.X = TIER[tint][0]; pal.x = TIER[tint][1]; } else { pal.X = '#9aa'; pal.x = '#566'; }
    rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const ch = row[x]; if (ch !== '.') r += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${pal[ch]}"/>`; } });
    return (cache[key] = r);
  }
  // Game sprites supplied by the user (app/img), used wherever one matches; drawn icons fill the gaps (Holly, lock, buddies, tabs).
  const ASSET = { ornament: 'Bauble', cookie: 'Milk_and_Cookies', ginger: 'Gingerbread', sleighBells: 'Sleigh_Bells', xcoin: 'Christmas_Coin', gem: 'Gem',
    training: 'Event_Training_Icon', rewardGift: 'Gift', boonChest: 'Items_Contained_In_Chests', planClock: 'Time-Turner', holly: 'Holly', ball: 'Snowball', cloud: 'Blizzard', bell: 'Jingle_Bug', coal: 'Coal_Sprite', coin: 'Christmas_Coin', gift: 'Items_Contained_In_Chests', crate: 'Logs', anvil: 'Options', lock: 'Lock', snow: 'Snowflake', gsnow: 'Golden_Snowflake', rsnow: 'Rainbow_Snowflake', nugget: 'Golden_Ore_Chance',
    swordUp: 'Christmas_Upgrade_0', blade: 'Christmas_Upgrade_1', bootB: 'Christmas_Upgrade_10', shield: 'Christmas_Upgrade_11', quill: 'Christmas_Upgrade_2',
    quill2: 'Christmas_Upgrade_3', heartS: 'Christmas_Upgrade_4', heartPlus: 'Christmas_Upgrade_15', swordDown: 'Christmas_Upgrade_7', boot: 'Christmas_Upgrade_8', sack: 'Christmas_Upgrade_9',
    nuggetUp: 'Golden_Ore_Up' };   // golden ore with an up arrow (Snowy Warehouse), rebuilt from Golden_Ore_Chance + an in-game screenshot 2026-12-12
  const BAR_ASSET = { t1: 'Bauble_Bar', t2: 'Cookie_Bar', t3: 'Gingerbread_Bar', t4: 'Sleigh_Bell_Bar', t5: 'Holly_Bar', gem: 'Gem_Bar' };
  const img = f => '<img class="px" src="app/img/' + f + '.png" alt="" draggable="false">';
  // icon(name, {tint, debuff, plus}) -> markup
  // The lootfrog for the current event, by the month the event ends in (Feb Valentine's, Apr Easter, Jun Magma, Aug Summer, Oct Halloween, Dec Christmas).
  const FROG = { 1: 'Frog_Valentine', 3: 'Frog_Easter', 5: 'Frog_Magma', 7: 'Frog_Summer', 9: 'Frog_Halloween', 11: 'Frog_Christmas' };
  APP.frogAsset = function (now) {
    const w = g.EP && g.EP.eventWindow ? g.EP.eventWindow(now || Date.now()) : null;
    return FROG[w ? new Date(w.end).getUTCMonth() : 11] || 'Frog_Christmas';
  };
  // Corrupted run: the game swaps its coin for a purple one and its snowflake for the Blizzard flake. Everything drawn
  // with those two sprites follows (currencies, the Snowflakes tab, Auto Catch, Snowfall Rate, coin income upgrades
  // such as Prospector, Golden Touch and Dowsing Bells). Golden and rainbow flakes keep their own sprites.
  const CORRUPT = { coin: 'Corrupted_Coin', xcoin: 'Corrupted_Coin', snow: 'Blizzard' };
  const corrupted = () => !!(g.document && g.document.documentElement.dataset.run === 'corrupted');
  APP.icon = function (name, o) {
    o = o || {};
    if (name === 'frog') return img(APP.frogAsset());
    if (CORRUPT[name] && !o.debuff && corrupted()) return img(CORRUPT[name]);
    if (name === 'ingot' && o.tint && BAR_ASSET[o.tint]) return img(BAR_ASSET[o.tint]);
    if (name === 'heartS' && o.plus) return img(ASSET.heartPlus);
    if (ASSET[name] && !o.debuff) return img(ASSET[name]);
    let body = draw(name, o.tint);
    if (o.debuff) body += '<g transform="translate(0,0)">' + draw('arrowDown') + '</g>';
    if (o.plus) body += '<g transform="translate(0,0)">' + draw('plus').replace(/<rect x="(\\d+)" y="(\\d+)"/g, (m, x, y) => '<rect x="' + x + '" y="' + y + '"') + '</g>';
    return `<svg class="px" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;
  };
  // pick an icon for an upgrade from its effects
  // Same symbol per upgrade type as the game uses (original drawings): sword+up arrow = attack, sword+down arrow = lifesteal,
  // silver heart = health and regen, green quill = tap/crit/accuracy, blue blade = attack time, red boot = dodge/auto mine/enemy attack,
  // brown boot = refining speed, shield = armor and enemy armor/crit, purple coin = coins, nugget = golden, sack face = field/spawn.
  const BY_STAT = { maxHp: 'heartS', hpMultPool: 'heartS', regen: 'heartS', atk: 'swordUp', atkMultPool: 'swordUp', lsCh: 'swordDown', lsAmt: 'swordDown',
    armor: 'shield', enemyArmor: 'shield', enemyCritDmg: 'shield', enemyAtkTime: 'shield', critCh: 'quill', critDmg: 'quill2', acc: 'quill', tap: 'quill2', tapMultPool: 'quill2',
    atkTime: 'blade', dodge: 'boot', autoMine: 'boot', enemyAtk: 'boot', refinePct: 'bootB', coinPct: 'coin', coinMultPool: 'coin', coinMult: 'coin',
    golden: 'nugget', goldMultPct: 'nugget', maxField: 'sack', spawnFlat: 'sack', spawnRate: 'sack' };
  const BY_ID = { elf_employees: 'sack', healing_cookies: 'sack', songbird: 'boot', power_sap: 'shield', krampus_armor: 'shield', gingerbread_armor: 'shield',
    dowsing_bells: 'coin', family_business: 'bootB', quick_step: 'boot', enemy_of_christmas: 'swordUp', yule_power: 'swordUp', berserker: 'blade', executioner: 'quill',
    juggernaut: 'heartS', golden_touch: 'coin', g_spawn: 'sack', snowy_warehouse: 'nuggetUp', enchanted_coal: 'quill2' };   // last two: in-game tree, 2026-12-12
  APP.iconFor = function (id) {
    const it = EP.items[id]; if (!it) return APP.icon('star');
    const def = it.def;
    if (def.autoCraft) return APP.icon('ingot', { tint: def.autoCraft });
    if (id === 'g_boon') return APP.icon('gift');
    if (id === 'jingle_bug') return APP.icon('bell');
    if (id === 'coal_sprite') return APP.icon('coal');
    if (id === 's_snowball') return APP.icon('ball');
    if (id === 's_blizzard') return APP.icon('cloud');
    if (it.kind === 'snowPassive') return APP.icon(def.id === 's_gch' || def.id === 's_gmult' ? 'gsnow' : def.id === 's_rch' || def.id === 's_rmult' ? 'rsnow' : 'snow');
    if (id === 'recovery') return APP.icon('heartS', { plus: true });
    if (BY_ID[id]) return APP.icon(BY_ID[id]);
    const keys = Object.keys(def.effects || {});
    const k = keys[0] || 'atk';
    return APP.icon(BY_STAT[k] || 'star');
  };
  APP.ORE_ICON = { t1: 'ornament', t2: 'cookie', t3: 'ginger', t4: 'sleighBells', t5: 'holly' };
  APP.curIcon = function (cur) {
    if (cur.startsWith('ore_')) return APP.icon(APP.ORE_ICON[cur.slice(4)]);
    if (cur === 'coins') return APP.icon('xcoin');   // corrupted swaps happen in APP.icon
    if (cur === 'snow') return APP.icon('snow');
    if (cur === 'gemBars') return APP.icon('ingot', { tint: 'gem' });
    if (cur === 'gems') return APP.icon('gem');
    return APP.icon('ingot', { tint: cur });
  };
})(typeof window !== 'undefined' ? window : globalThis);
