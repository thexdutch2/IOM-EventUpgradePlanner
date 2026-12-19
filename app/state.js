/* Page state: your save (upgrade ranks), wallet and settings. Kept in this browser (localStorage) when allowed. */
(function (g) {
  const APP = g.APP = g.APP || {};
  const KEY = 'eventPlanner2.v1';
  APP.defaults = function () {
    const s = EP.emptyState('normal'); s.bestWave = 1;
    return {
      v: 1, save: s,
      wallet: { coins: 0, snow: 0, gems: 0, ores: { t1: 0, t2: 0, t3: 0, t4: 0, t5: 0 }, bars: { t1: 0, t2: 0, t3: 0, t4: 0, t5: 0, gem: 0 } },
      settings: { goal: 'max', dayPreset: 'sessions', liveHours: 6, checkInH: 3, awayH: 8, gems: 'none', gemCustom: 0, catchByHand: true, tapNodes: true, oldFight: false, snowOrder: 'auto', snowV2: true, founder: false, rwReveal: 'game', rwWorlds: 4,
        look: { theme: 'event', textSize: 1, font: 'atkinson', contrast: false, cvd: false, motion: 'system', spacing: false, numFmt: 'standard' } },
      ui: { tab: 'plan' }, setupDone: false
    };
  };
  // Typical day: presets set hours open, check-in interval and the longest stretch without checking in (sleep), together.
  APP.DAYS = [
    ['quick', 'Quick checks, closed overnight', { liveHours: 2, checkInH: 4, awayH: 10 }],
    ['sessions', 'A few sessions a day', { liveHours: 6, checkInH: 3, awayH: 8 }],
    ['most', 'Open most of the day', { liveHours: 16, checkInH: 1, awayH: 8 }],
    ['always', 'Always on (idle device)', { liveHours: 24, checkInH: 1, awayH: 8 }],
    ['custom', 'Custom', null]
  ];
  APP.DAY_AWAY = 8;   // longest time away for saves and codes from before this setting existed
  // Saves and codes from before the presets: keep their numbers as Custom (or the preset they happen to match).
  APP.fixDay = function (st) {
    if (!st || st.dayPreset) return;
    if (st.awayH == null) st.awayH = APP.DAY_AWAY;
    if (st.liveHours == null && st.checkInH == null) return;   // nothing chosen yet: the defaults apply
    const m = APP.DAYS.find(d => d[2] && d[2].liveHours === +st.liveHours && d[2].checkInH === +st.checkInH && d[2].awayH === +st.awayH);
    st.dayPreset = m ? m[0] : 'custom';
  };
  APP.load = function () {
    let S = null;
    try { const raw = localStorage.getItem(KEY); if (raw) S = JSON.parse(raw); } catch (e) { S = null; }
    const d = APP.defaults();
    if (!S || S.v !== 1) return d;
    if (S.setupDone == null) S.setupDone = true;   // saves from before the first-time setup existed are already set up
    S.save = Object.assign(EP.emptyState(S.save && S.save.run || 'normal'), S.save || {});
    S.wallet = Object.assign(d.wallet, S.wallet || {}); S.wallet.bars = Object.assign(d.wallet.bars, (S.wallet && S.wallet.bars) || {}); S.wallet.ores = Object.assign(d.wallet.ores, (S.wallet && S.wallet.ores) || {});
    APP.migrateSnow(S.settings || {}); APP.fixDay(S.settings);
    S.settings = Object.assign(d.settings, S.settings || {});
    delete S.settings.manualEnd;
    S.settings.look = Object.assign(d.settings.look, S.settings.look || {});
    if (S.settings.gems === 'mine') S.settings.gems = 'all';
    APP.migrateGoal(S.settings);
    S.ui = Object.assign(d.ui, S.ui || {});
    S.log = APP.cleanLog(S.log);
    // picks after the boon pool emptied are now worked out from the best wave; drop the old typed-in number (not the example's)
    if (!S.example && !S.boonAuto) { delete S.save.extraBoonPicks; S.boonAuto = true; }
    return S;
  };
  // Appearance and accessibility: attributes on <html> that the stylesheet reads.
  APP.applyLook = function (S) {
    const L = S.settings.look || {}, r = document.documentElement;
    r.dataset.look = ['dark', 'light'].includes(L.theme) ? L.theme : 'event';
    r.style.setProperty('--fs', String(+L.textSize || 1));
    r.dataset.font = L.font || 'atkinson';
    const tog = (k, on) => { if (on) r.setAttribute(k, ''); else r.removeAttribute(k); };
    tog('data-hc', !!L.contrast); tog('data-spacing', !!L.spacing);
    const cvd = L.cvd === true ? 'deutan' : (['protan', 'deutan', 'tritan', 'mono'].includes(L.cvd) ? L.cvd : '');   // older saves stored true
    if (cvd) r.dataset.cvd = cvd; else delete r.dataset.cvd;
    if (L.motion === 'reduce') r.dataset.motion = 'reduce'; else delete r.dataset.motion;
    if (L.font === 'lexend' && !document.getElementById('lexend-font')) {
      const l = document.createElement('link'); l.id = 'lexend-font'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Lexend:wght@400;700&display=swap'; document.head.appendChild(l);
    }
  };
  // ---------- progress log: kept in this browser and only sent when the player shares their build.
  // best: [time, 'n'|'c', wave] when the best wave or run changes. res: resource readings the player typed in.
  // buys: [time, upgrade id, rank, currency, cost] for every Buy/Bought tap. Newest last; capped.
  const LOG_CAP = { best: 50, res: 50, buys: 100 };
  APP.cleanLog = L => { L = L && typeof L === 'object' ? L : {}; const o = {}; for (const k in LOG_CAP) o[k] = Array.isArray(L[k]) ? L[k].slice(-LOG_CAP[k]) : []; return o; };
  const push = (S, k, e, mergeMs) => {
    S.log = APP.cleanLog(S.log); const a = S.log[k], last = a[a.length - 1];
    if (mergeMs && last && e[0] - last[0] < mergeMs) a[a.length - 1] = e; else a.push(e);   // edits a few minutes apart are one reading
    if (a.length > LOG_CAP[k]) a.splice(0, a.length - LOG_CAP[k]);
  };
  APP.logBest = function (S, now) {
    if (S.example) return;
    const a = (S.log && S.log.best) || [], last = a[a.length - 1], run = S.save.run === 'corrupted' ? 'c' : 'n', w = Math.round(S.save.bestWave || 1);
    if (last && last[1] === run && last[2] === w) return;
    push(S, 'best', [now, run, w], 2 * 60e3);
  };
  APP.logRes = function (S, now) {
    if (S.example) return;
    const W = S.wallet, T = ['t1', 't2', 't3', 't4', 't5'];
    push(S, 'res', [now, Math.round(W.coins || 0), Math.round(W.snow || 0), Math.round(W.gems || 0), T.map(t => Math.round((W.ores || {})[t] || 0)), T.concat('gem').map(t => Math.round((W.bars || {})[t] || 0))], 10 * 60e3);
  };
  APP.logBuy = function (S, now, id, rank, cur, cost) { if (!S.example) push(S, 'buys', [now, id, rank, cur, Math.round(cost || 0)]); };

  // Free text from the Share tab: plain English text only, to match the form question's validation
  //   ^[A-Za-z0-9.,!?'()%:/][A-Za-z0-9\s.,!?'()%:/+\-]{0,499}$
  // (Google Forms would not take the any-language version). Accented letters lose their accents (é → e), other
  // characters are dropped, so nothing like <>{}[]=;@`\$ or a link can be sent, and nothing at the start can be
  // read as a spreadsheet formula. Google enforces the same rule on the form, even if someone skips the planner.
  APP.NOTE_MAX = 500;
  APP.cleanNote = function (t) {
    t = String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '');
    t = t.replace(/[^A-Za-z0-9 \n.,!?'()%:\/+\-]/g, '');
    t = t.replace(/[a-z]+:\/\//gi, '').replace(/www\./gi, '').replace(/[ ]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n');
    t = t.replace(/^[\s+\-]+/, '');
    return t.slice(0, APP.NOTE_MAX);
  };
  APP.store = function (S) { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { return false; } };

  // Share code: base64 of the JSON (save + wallet + settings).
  // 'Stuck?' card runs for both codes, only while they match the current build: waves and when entered. No identifying data.
  APP.runsForCode = function () {
    const mr = APP.myRunsNow ? APP.myRunsNow() : null;
    return mr ? { runs: { waves: mr.v.slice(0, 10), at: mr.at || null } } : {};
  };
  APP.exportCode = function (S) {
    const json = JSON.stringify(Object.assign({ v: 1, save: S.save, wallet: S.wallet, settings: S.settings }, APP.runsForCode(), APP.giftsForCode ? APP.giftsForCode() : {}));   // gifts: last gift times seen
    return 'EP2:' + btoa(unescape(encodeURIComponent(json)));
  };
  // Build-only code for the Share tab: the save, resources and the planning settings. No appearance or accessibility settings.
  APP.shareCode = function (S) {
    const st = S.settings;
    const settings = { goal: st.goal, dayPreset: st.dayPreset, liveHours: st.liveHours, checkInH: st.checkInH, awayH: st.awayH, gems: st.gems, gemCustom: st.gemCustom || 0, catchByHand: st.catchByHand, tapNodes: st.tapNodes !== false, oldFight: !!st.oldFight, snowOrder: st.snowOrder || 'auto', snowV2: true, founder: !!st.founder };
    const json = JSON.stringify(Object.assign({ v: 1, save: S.save, wallet: S.wallet, settings, log: APP.cleanLog(S.log) }, APP.runsForCode()));
    return 'EP2:' + btoa(unescape(encodeURIComponent(json)));
  };
  APP.importCode = function (code) {
    // Chat apps and phone keyboards can change the case of the prefix or wrap long lines, so the
    // prefix is matched in any case and spaces and line breaks are dropped. The base64 body is case-sensitive.
    code = String(code || '').replace(/\s+/g, '').replace(/^ep2:/i, '');
    const obj = JSON.parse(decodeURIComponent(escape(atob(code))));
    if (!obj || obj.v !== 1 || !obj.save) throw new Error('Not a planner code');
    if (obj.settings) { APP.migrateSnow(obj.settings); APP.fixDay(obj.settings); APP.migrateGoal(obj.settings); }
    return obj;
  };

  // Planner input from page state.
  APP.hoursLeft = function (S, now) {
    const w = EP.eventWindow(now); if (!w) return 0;
    return Math.max(0, (w.end - Math.max(now, w.start)) / 3600000);
  };
  // Goals (2.7.1): Max rewards, every reward up to corrupted W500 as soon as possible (the worker aims lower when W500 doesn't
  // come with spare time, and once W500 is reached it carries on as Highest, see goalSpec), and Highest wave before event
  // end. The goals before 2.7.1 (Normal W100, Corrupted W500) become Max rewards in saves and codes; they still work for
  // the test scripts, but the page doesn't offer them.
  APP.GOALS = { max: { run: 'corrupted', wave: 500, max: true, label: 'Max rewards (recommended)' },
    highest: { run: 'corrupted', wave: 1e9, highest: true, label: 'Highest wave before event end' },
    normal100: { run: 'normal', wave: 100, label: 'Normal (Wave 100)' }, corrupt500: { run: 'corrupted', wave: 500, label: 'Corrupted (Wave 500)' } };
  APP.GOAL_KEYS = ['max', 'highest'];
  APP.migrateGoal = function (st) {
    if (!APP.GOAL_KEYS.includes(st.goal)) st.goal = 'max';
    delete st.goalRun; delete st.goalWave;
  };
  APP.fixGoal = function (S) {
    if (S.save.run === 'corrupted' && S.settings.goal === 'normal100') { S.settings.goal = 'corrupt500'; }
  };
  // Max rewards with every reward earned (corrupted W500) plans as Highest by itself; the setting stays Max rewards for the next event
  APP.goalSpec = S => { const g = APP.GOALS[S.settings.goal] || APP.GOALS.max;
    return g.max && S.save.run === 'corrupted' && (S.save.bestWave || 1) >= g.wave ? Object.assign({}, APP.GOALS.highest, { fromMax: true }) : g; };
  APP.goalKey = S => (APP.goalSpec(S).fromMax ? 'max>' : '') + S.settings.goal;   // what a plan is for: the setting, and whether Max rewards is past W500
  // Minimum needs a reward to aim at. With Highest, chosen or after Max rewards has them all, it spends the gem bars already
  // held and no more gems. The worker sees a gem limit of those bars and no gems, and reward gems stay gems (gemBarsOnly).
  APP.barsOnly = S => !!APP.goalSpec(S).highest && S.settings.gems === 'min';
  APP.plannerInput = function (S, now) {
    const st = S.settings;
    if (EP.data.core) EP.setFightRules(!!st.oldFight);   // same rules on the page as in the worker
    const share = Math.min(1, Math.max(0, (+st.liveHours || 0) / 24)), bars = APP.barsOnly(S);
    return {
      hold: S.setupDone && EP.unplacedBoonPicks(S.save) > 0,
      state: S.save, wallet: bars ? Object.assign({}, S.wallet, { gems: 0 }) : S.wallet, hoursLeft: APP.hoursLeft(S, now),
      goal: Object.assign({}, APP.goalSpec(S)),
      settings: { share, checkInH: Math.max(0.5, +st.checkInH || 6), awayH: Math.max(0, Math.min(24, st.awayH == null ? APP.DAY_AWAY : +st.awayH || 0)),
        gems: bars ? 'custom' : st.gems, gemCustom: bars ? ((S.wallet.bars && S.wallet.bars.gem) || 0) * EP.data.gems.gemsPerBar : Math.max(0, +st.gemCustom || 0), manualCatch: st.catchByHand ? share : 0,
        manualMine: st.tapNodes !== false ? share * ((EP.data.refining && EP.data.refining.manualTap) || 0.5) : 0,   // taps on nodes Auto Mine skipped, live hours only
        offlineCapH: st.founder ? 24 : 12,   // offline progress stops after this long away (founders 24 h)
        oldFight: !!st.oldFight,   // Settings 'Fight rules': Old = the fights of 2.6.0 (core.fightRules.old)
        ...(bars ? { gemBarsOnly: true } : {}),
        ...APP.snowPlan(APP.goalSpec(S), st.snowOrder) }
    };
  };
  // What a plan was made from, as text, per part: the simulated runs read only the build and the fight rules, the ranking
  // also the play settings and the goal's run, the forecast and gem search everything. Same text (and about the same time
  // left, see planTol) = same answer, as the simulations use fixed seeds. A rank of 0 and no rank are the same build.
  const RANKS = ['refinement', 'gems', 'tree', 'boons', 'snow', 'buddies'];
  const sorted = (o, noZero) => { const r = {}; Object.keys(o || {}).sort().forEach(k => { const v = o[k]; if (!(noZero && !v)) r[k] = v && typeof v === 'object' && !Array.isArray(v) ? sorted(v, noZero) : v; }); return r; };
  APP.buildText = save => { const s = sorted(save); RANKS.forEach(k => { s[k] = sorted(save[k], true); }); return JSON.stringify(sorted(s)); };
  APP.planKeys = function (input) {
    const b = APP.buildText(input.state) + '|' + !!input.settings.oldFight, st = sorted(input.settings);
    const rank = Object.assign({}, st); delete rank.gemCustom; delete rank.snowAuto; delete rank.snowBest; rank.gems = st.gems === 'none' ? 'none' : 'some';
    rank.gemCraft = !!(EP.gemCraftFirst && EP.gemCraftFirst(input.state, EP.gemsWaiting(input)));   // the one way gems and the wallet change the ranking
    if (st.gems !== 'custom') delete st.gemCustom;
    return { mc: b, rank: b + JSON.stringify([rank, input.goal.run]), fc: b + JSON.stringify([st, sorted(input.goal), sorted(input.wallet, true), !!input.hold]) };
  };
  // Time left counts down all the time: a plan is reused until it's an hour old, or 5% of the time left near the end.
  APP.planTol = h => Math.min(1, h * 0.05);
  APP.hash = function (t) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
  // Snowflake plan. 'auto' (default) picks by goal. For a wave goal it is Fastest ('value' with snowBest): the worker
  // forecasts spending by value and passives first, and keeps whichever reaches the goal first (or, if neither gets there
  // without gems, the one needing fewer gems with Minimum or getting further with None). For Highest before event
  // end, passives first (skipping ranks that won't earn their cost back within half the time left) usually ends higher;
  // the worker falls back to value-first if passives first would reach fewer rewards (snowAuto). The cut shrinks with the
  // time left, so near the end snowflakes go to combat. 'value' (Fastest) and 'passives' are the manual choices; with
  // Highest, 'value' spends by value only.
  APP.snowPlan = function (goal, order) {
    if (order === 'passives') return { snowOrder: 'passives', snowCut: 0.25 };
    if (goal && goal.highest) return order === 'value' ? { snowOrder: 'value' } : { snowOrder: 'passives', snowCut: 0.5, snowAuto: true };
    return order === 'value' ? { snowOrder: 'value', snowBest: true } : { snowOrder: 'value', snowBest: true, snowAuto: true };
  };
  // Saves and codes from before Automatic existed: 'value' was simply the default, so it becomes Automatic.
  APP.migrateSnow = function (st) { if (!st.snowV2) { if (st.snowOrder !== 'passives') st.snowOrder = 'auto'; st.snowV2 = true; } };
})(typeof window !== 'undefined' ? window : globalThis);
