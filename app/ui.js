/* Page UI: tabs, editors for every section of the save, plan results from the worker. */
{
  const APP = window.APP, EP = window.EP;
  const main = document.getElementById('main');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let flyNode = null, ackBad = '', S = null, R = {}, worker = null, busy = false, runId = 0, debounceT = null, undoSnap = null, selNode = null;

  const TABS = [['plan', 'Plan', 'planClock'], ['fight', 'Stats', 'swordUp'], ['refinery', 'Refinery', 'ingot'], ['training', 'Training', 'training'], ['snow', 'Snowflakes', 'snow'],
    ['boons', 'Boons', 'boonChest'], ['rewards', 'Rewards', 'rewardGift'], ['settings', 'Settings', 'anvil'], ['share', 'Feedback', 'frog'], ['help', 'Help', 'quill']];
  // Until setup has been done once there's no build to show: one Setup tab stands in for the tabs that need one, and the rest
  // are open. Afterwards Setup is gone from the tabs; Settings → Open setup still opens the page.
  const BUILD_TABS = ['plan', 'fight', 'refinery', 'training', 'snow', 'boons'], SETUP_TAB = ['setup', 'Setup', 'planClock'];
  const tabsNow = () => S.setupDone ? TABS : [SETUP_TAB].concat(TABS.filter(t => !BUILD_TABS.includes(t[0])));
  const tabInfo = id => id === 'setup' ? SETUP_TAB : TABS.find(t => t[0] === id);
  // Help holds three pages, picked with the buttons at its top. Old saves that were on one of them land on it.
  const HELP_VIEWS = [['guide', 'Guide'], ['changes', 'What\'s new'], ['credits', 'Credits']];

  // ---------- formatting
  // Number format (Settings → Appearance), to match the game's Notation setting: Standard (123m, 1.23b), Scientific
  // (1.23e8, 1.23e9) or Engineering (123e6, 1.23e9: the power is a multiple of 3). Scientific and Engineering start at a million.
  const NUMF_FROM = 1e6;
  const numFmt = () => (S && S.settings && S.settings.look && S.settings.look.numFmt) || 'standard';
  function fmtE(n, mode) {
    const a = Math.abs(n); let e = Math.floor(Math.log10(a)); if (mode === 'engineering') e -= ((e % 3) + 3) % 3;
    let m = n / Math.pow(10, e), d = mode === 'engineering' ? Math.max(0, 2 - Math.floor(Math.log10(Math.abs(m)))) : 2;
    let t = m.toFixed(d);
    if (Math.abs(+t) >= (mode === 'engineering' ? 1000 : 10)) { e += mode === 'engineering' ? 3 : 1; m = n / Math.pow(10, e); t = m.toFixed(2); }   // 9.999e6 rounds up to 1.00e7
    else if (mode === 'engineering') { const d2 = Math.max(0, 2 - Math.floor(Math.log10(Math.abs(+t)))); if (d2 !== d) t = (+t).toFixed(d2); }   // 9.999e6 → 10.0e6, not 10.00e6
    return t + 'e' + e;
  }
  function fmt(n) {
    if (n == null || !isFinite(n)) return '—';
    const a = Math.abs(n);
    if (a >= NUMF_FROM && numFmt() !== 'standard') return fmtE(n, numFmt());
    // Standard, like the game: three significant digits and a lowercase letter (12.3k, 123m, 1.23b, 45.6t)
    for (const [v, u, from] of [[1e12, 't', 1e12], [1e9, 'b', 1e9], [1e6, 'm', 1e6], [1e3, 'k', 1e4]]) if (a >= (u === 'k' ? from : from * 0.9995)) {
      const m = n / v, am = Math.abs(m), t = am >= 99.95 ? m.toFixed(0) : am >= 9.995 ? m.toFixed(1) : m.toFixed(2);
      return t + u;   // 999,600 lands on 1.00m (the m step catches it first), not 1000k
    }
    if (a >= 100) return Math.round(n).toLocaleString('en-US');
    if (a >= 10) return String(Math.round(n * 10) / 10);
    return String(Math.round(n * 100) / 100);
  }
  const int = n => Math.abs(n) >= NUMF_FROM && numFmt() !== 'standard' ? fmtE(Math.round(n), numFmt()) : Math.round(n).toLocaleString('en-US');
  // a resource box's value: the whole number, or in the chosen format from a million up (as the game shows it)
  const inVal = n => { n = Math.floor(n || 0); return n >= NUMF_FROM && numFmt() !== 'standard' ? fmtE(n, numFmt()) : String(n); };
  const inMode = () => numFmt() === 'standard' ? 'numeric' : 'text';   // Scientific and Engineering need the "e" key
  function fmtH(h) {
    if (h == null || !isFinite(h)) return '—';
    const all = Math.max(1, Math.round(h * 60)); if (all < 60) return all + 'm';   // whole minutes first, so 59.7 minutes carries into the hour
    const d = Math.floor(all / 1440), hh = Math.floor(all / 60) % 24, m = all % 60;
    return d ? d + 'd ' + hh + 'h' : hh + 'h' + (m ? ' ' + m + 'm' : '');
  }
  const fmtDate = t => new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const STAT = {
    maxHp: ['Max Health', '+'], hpMultPool: ['Max Health', 'x'], atk: ['Attack Damage', '+'], atkMultPool: ['Attack Damage', 'x'], armor: ['Armor', '+'], acc: ['Accuracy', '%'],
    dodge: ['Dodge', '%'], critCh: ['Crit Chance', '%'], critDmg: ['Crit Damage', '+x'], lsCh: ['Lifesteal Chance', '%'], lsAmt: ['Lifesteal Amount', '%'], regen: ['Health Regen', '/s'],
    atkTime: ['Attack Time', 's'], tap: ['Tap Damage', '+'], tapMultPool: ['Tap Damage', 'x'], autoMine: ['Auto Mine', '%'], golden: ['Golden Chance', '%'], goldMultPct: ['Golden Multi', '%'],
    coinPct: ['Coin Income', '%'], coinMultPool: ['Coin Income', 'x'], coinMult: ['Coin Income', 'xx'], refinePct: ['Refining Speed', '%'], spawnFlat: ['Spawn Time', 's'], spawnRate: ['Spawn Rate', '%'],
    maxField: ['Max On Field', '+'], enemyArmor: ['Enemy Armor', '+'], enemyAtk: ['Enemy Attack', '+'], enemyCritDmg: ['Enemy Crit Damage', '+x'], enemyAtkTime: ['Enemy Attack Time', 's']
  };
  function effVal(k, v, n) {
    const t = (STAT[k] || [k, '+'])[1], tot = v * n, sg = x => (x >= 0 ? '+' : '') + x;
    const r = x => Math.round(x * 100) / 100;
    if (t === 'x') return (1 + tot).toFixed(2) + 'x';
    if (t === 'xx') return Math.pow(v, n).toFixed(2) + 'x';
    if (t === '%') return sg(r(tot)) + '%';
    if (t === '+x') return sg(r(tot)) + 'x';
    if (t === 's') return sg(r(tot)) + 's';
    if (t === '/s') return sg(r(tot)) + '/s';
    return sg(r(tot));
  }
  function effects(def, run) { return run === 'corrupted' && def.effectsCorrupt ? def.effectsCorrupt : (def.effects || {}); }
  function effLines(def, n, run) { const e = effects(def, run); return Object.keys(e).map(k => (STAT[k] || [k])[0] + ' ' + effVal(k, e[k], n)); }
  const theme = () => EP.data.theme;
  function curName(c) {
    const t = theme();
    if (c === 'coins') return t.coins; if (c === 'snow') return t.currency; if (c === 'gemBars') return 'Gem Bars'; if (c === 'gems') return 'Gems';
    if (c.startsWith('ore_')) return t.bars[c.slice(4)] + ' Ore';
    return t.bars[c] + ' Bars';
  }
  function walletGet(c) { const w = S.wallet; if (c.startsWith('ore_')) return (w.ores || {})[c.slice(4)] || 0; return c === 'coins' ? w.coins : c === 'snow' ? w.snow : c === 'gems' ? w.gems : c === 'gemBars' ? w.bars.gem : w.bars[c]; }
  function walletSet(c, v) { const w = S.wallet; v = Math.max(0, +v || 0); if (c.startsWith('ore_')) { w.ores = w.ores || {}; w.ores[c.slice(4)] = v; return; } if (c === 'coins') w.coins = v; else if (c === 'snow') w.snow = v; else if (c === 'gems') w.gems = v; else if (c === 'gemBars') w.bars.gem = v; else w.bars[c] = v; }
  const ico = (name, o) => '<i>' + APP.icon(name, o) + '</i>';

  // ---------- state changes
  let resDirty = false;   // the player typed a resource amount since the last log entry
  function changed(opts) {
    const now = Date.now(); APP.logBest(S, now); if (resDirty) { APP.logRes(S, now); resDirty = false; }
    APP.store(S); if (!(opts && opts.noPlan)) schedule(opts && opts.planDelay);
    if (!(opts && opts.noRender)) render();
  }
  // whole: the change also replaces the settings (import, corrupting, starting over), so Undo brings those back too
  // buy: one purchase from a list. Undoing it goes back to waiting, like buying does, unless that build's plan is still kept
  function snapshot(whole, buy) { undoSnap = JSON.stringify({ buy, example: S.example, save: S.save, wallet: S.wallet, prio: S.ui.prio, prioFor: S.ui.prioFor, settings: whole ? S.settings : undefined, gifts: whole ? S.ui.gifts : undefined, setupDone: whole ? S.setupDone : undefined }); }
  // Upgrade Priority lists stay put while you buy down a list. They are rebuilt on every tab from a fresh plan when
  // a setting, the goal or your progress changes, when the resource flyout closes after you changed an amount, and
  // when you move to another tab with upgrades after buying or changing ranks. S.ui.prioFor is the build they were made
  // for, so a change that was undone (or never was one, like + on a maxed upgrade) doesn't count. Until the new list is
  // in, the old one stays in view, marked as updating and without Buy buttons.
  const UPGRADE_TABS = ['plan', 'refinery', 'training', 'snow'];
  const buildId = () => APP.hash(APP.buildText(S.save));
  function refreshPriorities() { const p = S.ui.prio || {}; for (const k in p) p[k].redo = true; S.ui.prio = p; S.ui.prioFor = buildId(); }
  function newBuild() { S.ui.prio = {}; S.ui.prioFor = buildId(); R = {}; }   // a different save: nothing of the old one stays in view
  function setRank(id, r) {
    const it = EP.items[id]; if (!it) return;
    const max = it.kind === 'buddy' ? it.def.max : it.kind === 'boon' ? it.def.max : EP.maxRank(it.def, S.save.run);
    r = Math.max(0, Math.min(max, Math.round(+r || 0)));
    if (it.kind === 'tree' && r > EP.rankOf(S.save, id)) {
      const bad = treeBad();
      if (bad.length && !bad.includes(id) && !treeAncestors(bad).has(id)) {
        toast('Fix the red nodes first: ' + esc(badSummary(bad)) + '.'); return false;
      }
    }
    if (it.kind === 'tree' && r > 0) {
      const path = treePath(id);
      if (path.choice) { openChoiceFly(path.choice, id, r); return false; }   // the path needs a pick from a choice pair first
      const filled = [];
      path.steps.forEach(st => { if (EP.rankOf(S.save, st.id) < st.to) { EP.setRank(S.save, st.id, st.to); filled.push(EP.items[st.id].def.name + ' ' + st.to); } });
      for (const g of EP.data.training.choiceGroups) if (g.includes(id)) g.forEach(o => { if (o !== id) S.save.tree[o] = 0; });
      if (filled.length) toast('Also set ' + esc(filled.join(', ')) + ' to reach it.');
    }
    EP.setRank(S.save, id, r);
    S.example = false;
    // ranking up a locked upgrade means the ones before it were bought at least once
    if (r > 0) { const filled = []; let p = chainPrev(id);
      while (p) { if (EP.rankOf(S.save, p) < 1) { EP.setRank(S.save, p, 1); filled.push(EP.items[p].def.name); } p = chainPrev(p); }
      if (filled.length) toast('Also set ' + esc(filled.reverse().join(', ')) + ' to rank 1, needed to unlock it.'); }
  }
  // Training tree: the levels needed on the way to a node. Where a node accepts either of two parents, the one closer
  // to done (cheapest to finish) is used. If the way runs through a choice pair with nothing picked, returns {choice}.
  function treePath(id) {
    const tr = EP.data.training, rank = x => EP.rankOf(S.save, x);
    const excluded = o => tr.choiceGroups.some(g => g.includes(o) && g.some(x => x !== o && rank(x) > 0));
    function reqOf(nodeId, depth) {
      const n = EP.items[nodeId].def;
      if (!n.req || depth > 15) return { cost: 0, steps: [] };
      if (n.req.any.some(o => rank(o) >= n.req.lv)) return { cost: 0, steps: [] };
      const opts = n.req.any.filter(o => !excluded(o));
      const grp = tr.choiceGroups.find(g => opts.length && opts.every(o => g.includes(o)));
      if (grp && !grp.some(o => rank(o) > 0)) return { choice: grp };
      let best = null;
      for (const o of opts) {
        const pre = reqOf(o, depth + 1); if (pre.choice) return pre;
        const def = EP.items[o].def, own = rank(o) >= n.req.lv ? 0 : EP.costRange(def, rank(o), n.req.lv);
        const cand = { cost: pre.cost + own, steps: pre.steps.concat(rank(o) >= n.req.lv ? [] : [{ id: o, to: n.req.lv }]) };
        if (!best || cand.cost < best.cost) best = cand;
      }
      return best || { cost: 0, steps: [] };
    }
    return reqOf(id, 0);
  }
  // Nodes with levels whose unlock requirement is not met (they count for nothing until fixed).
  function treeBad() { return EP.treeInvalid(S.save); }
  // Split red nodes into the ones whose own requirement broke and the ones below them.
  function badSplit(bad) {
    const rank = x => EP.rankOf(S.save, x);
    const direct = bad.filter(id => { const n = EP.items[id].def; return n.req && !n.req.any.some(o => rank(o) >= n.req.lv); });
    return { direct, below: bad.filter(id => !direct.includes(id)) };
  }
  function badSummary(bad) {
    const { direct, below } = badSplit(bad);
    return direct.map(id => EP.items[id].def.name + ' needs ' + reqText(id)).join('; ') + (below.length ? '. ' + below.length + ' more node' + (below.length > 1 ? 's' : '') + ' below ' + (direct.length > 1 ? 'them' : 'it') + ' stop' + (below.length > 1 ? '' : 's') + ' counting too' : '');
  }
  function reqText(id) { const n = EP.items[id].def; return n.req ? n.req.any.map(o => EP.items[o].def.name).join(' or ') + ' level ' + n.req.lv : ''; }
  function treeAncestors(ids) {
    const out = new Set(), st = ids.slice();
    while (st.length) { const n = EP.items[st.pop()].def; (n.req ? n.req.any : []).forEach(o => { if (!out.has(o)) { out.add(o); st.push(o); } }); }
    return out;
  }
  function openBadFly(bad) {
    const f = document.getElementById('fly'), tr = EP.data.training;
    f.innerHTML = '<div class="fb"></div><div class="fp badfly" role="alertdialog" aria-modal="true" aria-labelledby="bad-t"><div class="hh"><h2 id="bad-t">Below an unlock requirement</h2></div>' +
      '<p class="small">These nodes have levels but no longer meet what they need, so they count for nothing in your stats and the plan:</p><ul class="list small">' +
      badSplit(bad).direct.map(id => '<li><b>' + esc(EP.items[id].def.name) + '</b> (row ' + EP.items[id].def.row + ', level ' + EP.rankOf(S.save, id) + ') needs ' + esc(reqText(id)) + '.</li>').join('') + '</ul>' +
      (n => n ? '<p class="small">' + n + ' more node' + (n > 1 ? 's' : '') + ' further down depend on ' + (n > 1 ? 'these' : 'this') + ' and stop counting too.</p>' : '')(badSplit(bad).below.length) +
      '<div class="badact"><button class="btn" data-act="badAdjust">Adjust levels</button><button class="btn red" data-act="badContinue">Continue anyway</button></div>' +
      '<p class="note">If you continue, these nodes turn red and no other tree levels can be added until they are fixed.</p></div>';
    f.hidden = false; f.querySelector('[data-act="badAdjust"]').focus({ preventScroll: true });
  }
  // Pick one node of a choice pair, then carry on setting the node that needed it.
  function openChoiceFly(group, pendId, pendR) {
    const f = document.getElementById('fly'), target = EP.items[pendId].def.name;
    f.innerHTML = '<div class="fb" data-act="choiceCancel" data-pend="' + pendId + '"></div><div class="fp" role="dialog" aria-modal="true" aria-labelledby="ch-t"><div class="hh"><h2 id="ch-t">Pick one to continue</h2></div>' +
      '<p class="small">To reach ' + esc(target) + ', the tree goes through one of these. Only one can be bought per run, and the other locks.</p><div class="chs">' +
      group.map(o => { const d = EP.items[o].def; return '<button class="chb" data-act="choose" data-id="' + o + '" data-pend="' + pendId + '" data-r="' + pendR + '"><i>' + APP.iconFor(o) + '</i><b>' + esc(d.name) + '</b><span>' + esc(effLines(d, 1, S.save.run).join(', ')) + '</span><small>' + fmt(EP.itemCost(o, 1)) + ' coins</small></button>'; }).join('') +
      '</div><button class="btn sec2" style="margin-top:10px" data-act="choiceCancel" data-pend="' + pendId + '">Cancel</button></div>';
    f.hidden = false; const b = f.querySelector('.chb'); if (b) b.focus({ preventScroll: true });
  }
  // The upgrade that must have a rank before this one unlocks (refinery tiers and snowflake chains).
  function chainPrev(id) {
    const it = EP.items[id], d = EP.data, run = S.save.run; if (!it) return null;
    if (it.kind === 'refinement') { const list = d.refinement.tiers[it.tier]; for (let i = it.order - 1; i >= 0; i--) if (EP.maxRank(list[i], run) > 0) return list[i].id; return null; }
    if (it.kind === 'gems') { const list = d.gems.upgrades; for (let i = it.order - 1; i >= 0; i--) if (EP.maxRank(list[i], run) > 0) return list[i].id; return null; }
    if (it.kind === 'snowPassive') return it.order > 0 ? d.snowflakes.passive[it.order - 1].id : null;
    if (it.kind === 'snowActive') return it.def.requires || null;
    return null;
  }
  function toast(html, undo) {
    const t = document.getElementById('toast');
    t.innerHTML = '<div class="toast" role="status"><span>' + html + '</span>' + (undo ? '<button class="btn sec2" data-act="undo">Undo</button>' : '') + '</div>';
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.innerHTML = ''; }, 6000);
  }

  // ---------- worker
  function startWorker() {
    worker = new Worker('app/worker.js');
    worker.onmessage = onMsg;
    worker.onerror = e => { R.error = 'Planner error: ' + (e.message || 'worker failed'); busy = false; running = null; render(); };
    worker.postMessage({ type: 'init', data: EP.data });
  }
  // Finished parts are kept (the last few builds), each under what it was made from (APP.planKeys): going back to one, or a
  // change that changes nothing, needs no new run, and a change to what you hold redoes only the forecast and gem search.
  // The last finished plan also survives a reload of this browser tab.
  let running = null, settling = false;
  const memo = { rank: [], mc: [], fc: [] }, MEMO_N = 6, KEEP = 'eventPlanner2.plan';
  const memoGet = (part, key, hours) => memo[part].find(e => e.key === key && (part === 'mc' || Math.abs(e.hours - hours) <= APP.planTol(hours))) || null;
  const memoPut = (part, e) => { memo[part] = [e].concat(memo[part].filter(x => x.key !== e.key)).slice(0, MEMO_N); };
  const planNow = () => { const input = APP.plannerInput(S, Date.now()); return { input, hours: input.hoursLeft, keys: APP.planKeys(input) }; };
  const sameAll = (a, b) => !!a && a.mc === b.mc && a.rank === b.rank && a.fc === b.fc;
  const planReady = () => !!(R.forecast && R.keys && sameAll(R.keys, planNow().keys));   // the plan in view was made from exactly what's entered now
  const planComing = () => busy || debounceT != null;
  const planKept = () => { const p = planNow(); return ['rank', 'mc', 'fc'].every(k => memoGet(k, p.keys[k], p.hours)); };
  // Levels bought since a list or a plan was made, by tab. made: the ranks it was made from (ranksNow).
  const ranksNow = () => { const r = {}; for (const id in EP.items) { const n = EP.items[id].kind === 'boon' ? 0 : EP.rankOf(S.save, id); if (n) r[id] = n; } return r; };
  function boughtSince(made) {
    const out = { refinery: 0, training: 0, snow: 0, all: 0, down: false }, now = ranksNow();
    if (made) for (const id of new Set(Object.keys(made).concat(Object.keys(now)))) {
      const d = (now[id] || 0) - (made[id] || 0), n = Math.abs(d); if (!n) continue; if (d < 0) out.down = true;
      const k = EP.items[id] ? (EP.items[id].kind === 'buddy' ? 1 : n) : 0; if (k) { out[prioTab([EP.currencyOf(id)])] += k; out.all += k; }
    }
    return out;
  }
  // The plan bar: one line under the tabs on Plan, Refinery, Training and Snowflakes. Says whether the plan still matches
  // what's entered, with a button when a new one would differ. Always the same height, and redrawn on its own, so the page
  // under it stays put.
  // A plan this old (the page was left open) gets a warning: forecasts run ahead of real players after that long
  // (test/backtest.js: about 3% at 16 h and more). Counted on the clock, also with upgrades bought since.
  const PLAN_OLD_H = 15, planAge = () => { const m = R.forecast || R.rank; return m && m.at ? (Date.now() - m.at) / 3600e3 : 0; };
  function drawBar() {
    let el = document.getElementById('pbar');
    if (!el) { el = document.createElement('div'); el.id = 'pbar'; main.before(el); }
    const on = S && S.setupDone && UPGRADE_TABS.includes(S.ui.tab); el.hidden = !on; if (!on) return;
    const btn = t => '<button class="btn" data-act="planNow">' + t + '</button>', now = planNow();
    let h;
    if (planComing()) h = '<span><span class="busy"></span>Updating your plan…</span>';
    else if (R.error) h = '<span>The plan stopped with an error.</span>' + btn('Try again');
    else if (now.input.hold) h = '<span>Waiting for your new boon picks.</span><button class="btn sec2" data-act="goBoons">Go to Boons</button>';
    else if (planAge() >= PLAN_OLD_H) h = '<span><b>⚠ Your plan is ' + Math.floor(planAge()) + ' hours old.</b> Re-run it before you buy more.</span>' + btn('Re-run plan');
    else if (R.keys && sameAll(R.keys, now.keys)) {
      const age = R.fc ? R.fc.hours - now.hours : 0;
      h = age > APP.planTol(now.hours) ? '<span>Your plan is ' + fmtH(age) + ' old.</span>' + btn('Update plan') : '<span class="ok">✓ Your plan is up to date.</span>';
    } else { const b = boughtSince(R.made), n = b.all; h = '<span>' + (n ? n + ' upgrade' + (n > 1 ? 's' : '') + (b.down ? ' changed' : ' bought') + ' since your last plan.' : 'Something changed since your last plan.') + '</span>' + btn('Update plan'); }
    if (el.dataset.h !== h) { el.innerHTML = '<div' + (h.includes('⚠') ? ' class="old" role="alert"' : '') + '>' + h + '</div>'; el.dataset.h = h; }
  }
  // the page's version, data and engine: a kept plan never outlives an update
  const planVer = () => planVer.v || (planVer.v = APP.hash([APP.VERSION, JSON.stringify(EP.data)].concat(Object.keys(EP).filter(k => typeof EP[k] === 'function').map(k => EP[k].toString())).join('\n')));
  function keepPlan(parts) {
    try {
      let ok = !(parts.fc.forecast && parts.fc.forecast.result.truncated) && !(parts.fc.gems && parts.fc.gems.result.truncated);
      const t = JSON.stringify({ ver: planVer(), parts }, (k, v) => { if (typeof v === 'number' && !isFinite(v)) ok = false; return v; });
      if (ok) sessionStorage.setItem(KEEP, t); else sessionStorage.removeItem(KEEP);
    } catch (e) { /* private mode or full: plans simply aren't kept */ }
  }
  function loadPlan() {
    try { const o = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); if (o && o.ver === planVer()) for (const k in memo) if (o.parts[k]) memoPut(k, o.parts[k]); } catch (e) { }
  }
  // Wave Reach: a second worker plays many more runs of the build in view while the Stats tab is open. The card shows the
  // plan's own runs until they're in. The last few builds are kept, the newest through a reload of this tab.
  const deep = [], DEEP = 'eventPlanner2.reach'; const DEEP_N = 15000; let deepW = null, deepKey = '', deepBad = '', deepPct = 0, deepN = DEEP_N;   // deepN: runs per mode (live, offline); the worker says if it does more
  const deepOf = key => deep.find(e => e.key === key) || null;
  function loadDeep() { try { const o = JSON.parse(sessionStorage.getItem(DEEP) || 'null'); if (o && o.ver === planVer()) deep.push(o.m); } catch (e) { } }
  function deepStop() { if (deepW) deepW.terminate(); deepW = null; deepKey = ''; }
  function askDeep(mc) {
    if (!mc || !mc.key || S.ui.tab !== 'fight' || deepOf(mc.key) || deepKey === mc.key || deepBad === mc.key) return;
    const p = planNow(); if (p.keys.mc !== mc.key) return;   // an older build's numbers are still in view: wait for the new ones
    deepStop(); deepKey = mc.key; deepPct = 0; deepN = DEEP_N; const w = deepW = new Worker('app/worker.js');
    const fail = () => { deepBad = mc.key; deepStop(); if (S.ui.tab === 'fight') softRender(); };
    w.onerror = fail;
    w.onmessage = ev => {
      const m = ev.data; if (w !== deepW) return;
      if (m.type === 'reachAt') {
        deepPct = m.pct; deepN = m.n; const e = main.querySelector('.estp [data-modes]'), b = main.querySelector('.estb');
        if (e && b) { e.innerHTML = deepSay(+e.dataset.modes); b.setAttribute('aria-valuenow', deepPct); b.firstChild.style.width = deepPct + '%'; }
        return;
      }
      if (m.type !== 'reach') return;
      deep.unshift(m); deep.length = Math.min(deep.length, MEMO_N); deepStop();
      try { sessionStorage.setItem(DEEP, JSON.stringify({ ver: planVer(), m })); } catch (e) { }
      if (S.ui.tab === 'fight' && !settling) softRender();
    };
    w.postMessage({ type: 'init', data: EP.data }); w.postMessage({ type: 'reach', key: mc.key, state: p.input.state, oldFight: !!S.settings.oldFight });
  }
  // Re-plan after a change settles. Rank taps (+, -, Max) wait longer, so a row of taps re-plans once: on phones each
  // re-plan redraws the tab when its results land, which made the page jump on every tap.
  const RANK_TAP_DELAY = 1500;
  function schedule(ms) {
    clearTimeout(debounceT); settling = !!ms;   // while tapping, a running plan goes on but doesn't redraw the page: the taps may cancel out
    debounceT = setTimeout(runPlan, ms || 400);
  }
  const planKey = () => S.save.run + '|' + APP.goalKey(S) + '|' + S.settings.gems + (S.settings.gems === 'custom' ? ':' + (+S.settings.gemCustom || 0) : '');
  function runPlan() {
    const held = settling; clearTimeout(debounceT); debounceT = null; settling = false;
    const { input, hours, keys } = planNow();
    if (busy && running && sameAll(running.keys, keys)) { R = running.R; renderStatus(); if (held) softRender(); return; }   // already planning exactly this
    const rank = memoGet('rank', keys.rank, hours), mc = memoGet('mc', keys.mc, hours), fc = memoGet('fc', keys.fc, hours), all = rank && mc && fc;
    if (busy) { worker.terminate(); startWorker(); busy = false; }
    running = null; gainAsked = '';
    if (all && R.fc === fc && sameAll(R.keys, keys)) { renderStatus(); if (held) softRender(); return; }   // nothing changed since this plan finished
    const key = planKey(), old = {};
    if (R.key === key) ['rank', 'mc', 'forecast', 'gems'].forEach(k => { old[k] = res(k); });
    R = { key, keys, made: ranksNow(), prev: R.key === key ? old : null, phase: { step: 0, text: 'Starting' } };   // old results only stand in for the same run, goal and gem setting
    if (input.hold) { R.hold = EP.unplacedBoonPicks(S.save); R.prev = null; }   // new boon picks to enter first: rank and simulate, but no forecast
    if (rank) R.rank = rank.m; if (mc) R.mc = mc.m;
    if (all) { R.fc = fc; R.prev = null; if (fc.forecast) R.forecast = fc.forecast; if (fc.gems) R.gems = fc.gems; keepPlan({ rank, mc, fc }); renderChips(); softRender(); return; }
    runId++; busy = true; running = { R, keys, hours, at: Date.now(), rank, mc, src: JSON.stringify({ state: input.state, settings: input.settings, goal: input.goal, hoursLeft: hours }) };
    worker.postMessage({ type: 'run', id: runId, input, skip: { rank: !!rank, mc: !!mc } });
    renderChips(); if (['plan', 'fight', 'boons'].includes(S.ui.tab)) softRender();
  }
  function onMsg(ev) {
    const m = ev.data; if (m.type === 'ready') return;
    if (m.type === 'gains') {
      gainAsked = ''; const r = [R.rank, R.prev && R.prev.rank].concat(memo.rank.map(e => e.m)).find(x => x && x.key === m.key); if (!r) return;
      r.gains = Object.assign(r.gains || {}, m.gains);
      if (r === res('rank') && UPGRADE_TABS.includes(S.ui.tab) && !settling && document.getElementById('fly').hidden) softRender();
      return;
    }
    if (m.id !== runId || !running) return;
    const P = running, X = P.R;   // the plan this message belongs to
    if (m.type === 'error') { X.error = m.message; busy = false; running = null; }
    else if (m.type === 'done') {
      busy = false; running = null; X.prev = null; X.fc = { key: P.keys.fc, hours: P.hours, forecast: X.forecast, gems: X.gems }; memoPut('fc', X.fc);
      keepPlan({ rank: P.rank, mc: P.mc, fc: X.fc }); askGains();
    }
    else if (m.type === 'phase') { X.phase = m; if (X === R) renderStatus(); return; }
    else {
      X[m.type] = m; m.at = P.at; if (m.type === 'mc') m.key = P.keys.mc; if (m.type === 'rank') { m.key = P.keys.rank; m.src = P.src; }
      if (m.type === 'rank' || m.type === 'mc') memoPut(m.type, P[m.type] = { key: P.keys[m.type], hours: P.hours, m });
    }
    if (X !== R) return;
    renderChips(); if (settling) return;   // mid-taps: drawn once they stop
    if (['plan', 'fight', 'boons'].includes(S.ui.tab) || m.type === 'rank' || (m.type === 'forecast' && ['refinery', 'training', 'snow'].includes(S.ui.tab) && document.getElementById('fly').hidden)) softRender();
  }
  // Gem results only count for the run, goal and gem setting they were made for: a change redraws before the new plan starts.
  const res = k => (k === 'gems' && R.key !== planKey() ? null : R[k] || (R.prev && R.prev[k]) || null);

  // ---------- header
  function renderChips() {
    const w = EP.eventWindow(Date.now()), left = APP.hoursLeft(S, Date.now());
    const run = S.save.run === 'corrupted' ? '<span class="chip c">Corrupted run</span>' : '<span class="chip">Normal run</span>';
    document.getElementById('chips').innerHTML = run + '<span class="chip g">Best W' + int(S.save.bestWave || 1) + '</span>' +
      '<span class="chip' + (left < 48 ? ' r' : '') + '">Ends in ' + fmtH(left) + '</span>';
    document.getElementById('evName').textContent = theme().event + ' event · ' + (w ? 'ends ' + fmtDate(w.end) : '');
    renderStatus();
  }
  function renderStatus() {
    drawBar();
    const el = document.getElementById('status');
    if (!busy) { el.hidden = true; el.innerHTML = ''; return; }
    const ph = (running && running.R.phase) || R.phase || { step: 0, text: 'Starting' }, total = 4;
    // bar: finished steps plus how far the current one is (runs or days simulated)
    const frac = ph.frac != null ? ph.frac : ph.of ? Math.min(1, ph.cur / ph.of) : 0;
    const pct = Math.max(6, Math.min(100, (Math.max(1, ph.step) - 1 + frac) / total * 100));
    const cnt = [ph.sims ? 'forecast ' + ph.sim + ' of ' + (ph.sim >= ph.sims ? '' : '~') + ph.sims : '', ph.of ? ph.unit + ' ' + int(ph.cur) + ' of ' + int(ph.of) : ''].filter(Boolean).join(', ');
    el.hidden = false;
    el.innerHTML = '<div class="in"><span class="busy"></span><b>Planning</b><span>' + esc(ph.text) + '…</span>' + (cnt ? '<span class="pcnt">' + esc(cnt) + '</span>' : '') + '<span class="dim">step ' + Math.max(1, ph.step) + ' of ' + total + '</span>' +
      '<div class="pb"><div style="width:' + pct + '%"></div></div></div>';
  }
  function renderTabs() {
    document.getElementById('menu').innerHTML = tabsNow().map(([id, label, ic]) =>
      '<button data-act="tab" data-v="' + id + '"' + (S.ui.tab === id ? ' aria-current="true"' : '') + '>' + ico(ic, ic === 'ingot' ? { tint: 't1' } : null) + label + '</button>').join('');
    const cur = tabInfo(S.ui.tab);
    document.getElementById('burger').setAttribute('aria-label', 'Sections menu, now on ' + (cur ? cur[1] : 'Plan'));
    document.getElementById('tabs').innerHTML = tabsNow().map(([id, label, ic]) =>
      '<button class="tab" role="tab" data-act="tab" data-v="' + id + '" aria-selected="' + (S.ui.tab === id) + '">' + ico(ic, ic === 'ingot' ? { tint: 't1' } : null) + (label === 'Snowflakes' ? '<span class="lf">Snowflakes</span><span class="ls">Snow</span>' : label) + '</button>').join('');
  }

  // ---------- plan tab
  function nextIds() {
    const r = res('rank'); const set = new Set(); if (!r) return set;
    for (const c in r.byCur) { const p = plan(c); if (p.buy[0]) set.add(p.buy[0].id); else if (p.saving) set.add(p.saving.id); }
    return set;
  }
  function incomeOf(c) { const r = res('rank'); if (!r) return 0; const b = r.base; return c === 'coins' ? b.coinsPerH : c === 'snow' ? b.snowPerH : c === 'gemBars' ? (APP.barsOnly(S) ? 0 : Math.min(b.gemBarCap, (S.wallet.gems || 0) / 15)) : (b.bars[c] || 0); }
  function gemList() {   // gem upgrades allowed by the gem setting
    const r = res('rank'), all = r.byCur.gemBars || [];
    if (S.settings.gems === 'all') return all;
    if (S.settings.gems === 'none') return [];
    const f = res('forecast'), g = res('gems');
    if (!f || !g || !g.result || (S.settings.gems === 'min' && !APP.barsOnly(S) && !g.result.gems)) return [];   // min and custom: the gem upgrades the forecast buys
    const ids = new Set(f.result.gemBuys.map(b => b.id));
    return all.filter(x => ids.has(x.id));
  }
  function plan(c) { const r = res('rank'); return EP.buyPlan(c === 'gemBars' ? gemList() : (r.byCur[c] || []), walletGet(c) || 0, incomeOf(c), S.settings.checkInH, EP.leftoverOk(S.save, S.settings, c)); }
  // An upgrade's detail line at a glance: what it costs (currency icon and amount), then what it gives, in green
  // (+waves to a typical run, +income per hour with that currency's icon). The full wording is in each tooltip.
  function gainLine(x, c) {   // x.wait: a later level whose gain is still being worked out
    const nm = { coins: 'coins', snow: 'snowflakes' }, unit = k => nm[k] || (theme().bars[k] || k).toLowerCase() + ' bars';
    const g = [];
    if (x.dFront > 0.005) g.push('<span class="gg" title="About ' + fmt(x.dFront) + ' more waves in a typical run">+' + fmt(x.dFront) + ' waves</span>');
    const inc = x.dIncome || {}; for (const k in inc) if (inc[k] > 0) g.push('<span class="gg" title="+' + fmt(inc[k]) + ' ' + esc(unit(k)) + ' per hour"><i>' + APP.curIcon(k) + '</i>+' + fmt(inc[k]) + '/h</span>');
    return '<div class="gl"><span class="gc" title="Costs ' + int(x.cost) + ' ' + esc(unit(c === 'gemBars' ? 'gem' : c)) + '"><i>' + APP.curIcon(c) + '</i>' + fmt(x.cost) + '</span>' +
      (g.length ? g.join('') : '<span class="gs">' + (x.wait ? '…' : 'small gain') + '</span>') + '</div>';
  }
  function stepsNote(x) {
    if (!x.bundle) return '';
    const pre = x.steps.slice(0, -1).map(s => esc(EP.items[s.id].def.name) + ' ' + s.to).join(', ');
    return '<div class="w">Includes ' + pre + ' first</div>';
  }
  function runPanel() {
    return '<div class="panel"><h2>Run Type</h2><p class="small dim" style="margin:-4px 0 8px">Best wave and resources are updated with Check in.</p><div class="form"><label for="p-run"><span class="sr">Run Type</span><select id="p-run" data-save="run"><option value="normal"' + (S.save.run === 'normal' ? ' selected' : '') + '>Normal</option><option value="corrupted"' + (S.save.run === 'corrupted' ? ' selected' : '') + '>Corrupted</option></select></label>' +
      '</div>' +
      (S.example ? '<p class="small goldt" style="margin:10px 0 0"><b>Example save loaded.</b> Start fresh in Settings.</p>' : '') + '</div>';
  }
  // Every currency and resource, for the strip at the top of the Plan tab.
  const ALL_KEYS = () => ['coins', 'snow', 'gems'].concat(ORE_KEYS().map(k => 'ore_' + k), ORE_KEYS(), ['gemBars']);
  // Resources held, shown like the game's top bar, with an Update button that opens the resource flyout.
  const ORE_KEYS = () => ['t1', 't2', 't3', 't4'].concat(S.save.run === 'corrupted' ? ['t5'] : []);
  // Check-in card: what you hold (like the game's top bar), when you last checked in, and one Check in button that
  // updates best wave and every currency in one place. It turns gold once your check-in interval (Settings) has passed,
  // and red once you've been away longer than the offline limit (12 h, or 24 h for Founders), when offline progress stops.
  function sinceTxt(t) { if (!t) return 'Not yet'; const h = (Date.now() - t) / 3600e3; return h < 1 / 60 ? 'just now' : h < 59.5 / 60 ? Math.round(h * 60) + ' min ago' : h < 48 ? Math.round(h) + ' h ago' : Math.round(h / 24) + ' days ago'; }
  function heldStrip(keys, title) {
    const K = checkinKeys(), shown = K.first.concat(K.ores, K.bars); keys = keys.filter(c => shown.includes(c)); if (!keys.length) title = 'Check in';
    const last = S.ui.lastCheckIn, cap = S.settings.founder ? 24 : 12, h = last ? (Date.now() - last) / 3600e3 : null;
    const late = h != null && h >= cap, due = !late && (h == null || h >= Math.max(0.5, +S.settings.checkInH || 6));
    return '<div class="panel held ckin' + (late ? ' late' : due ? ' due' : '') + '"><div class="hh"><h2>' + esc(title) + hlp('checkIn') + '</h2><span class="cksince small dim">Last check-in ' + sinceTxt(last) +
      (late ? ' <b class="cklate">· offline progress has stopped</b>' : '') + '</span>' +
      '<button class="btn' + (due || late ? '' : ' sec2') + '" data-act="res" data-keys="' + keys.join(',') + '">Check in</button></div>' +
      '<div class="chipsr"><span class="rc" title="Best wave"><b>Best W' + (S.save.bestWave || 1) + '</b></span>' + keys.map(c => '<span class="rc" title="' + esc(curName(c)) + '"><i>' + APP.curIcon(c) + '</i><b>' + int(walletGet(c) || 0) + '</b><span class="sr">' + esc(curName(c)) + '</span></span>').join('') + '</div></div>';
  }
  function resInputs(keys) {
    return '<div class="wallet">' + keys.map(c => '<label for="w-' + c + '"><i>' + APP.curIcon(c) + '</i><span>' + esc(curName(c)) + '</span>' +
      '<input id="w-' + c + '" type="text" inputmode="' + inMode() + '" autocapitalize="off" spellcheck="false" autocomplete="off" enterkeyhint="next" data-num="1" min="0" data-w="' + c + '" value="' + inVal(walletGet(c)) + '"></label>').join('') + '</div>';
  }
  // Check in: best wave, pet levels and everything you hold, in one place. On a phone it's up to three short steps (best
  // wave, coins, snowflakes and pets; then ores; then bars); on a wider screen one page, opened at the tab's own currency.
  // Gems are left out once every gem upgrade is maxed or when the plan isn't spending gems; gem bars once maxed. Anything
  // else is left out once nothing is left to buy with it, and a pet once it's at its top level.
  function gemsMaxed() { return EP.gemsToMaxAll(S.save, APP.goalSpec(S).run).gems <= 0; }   // a corrupted goal still needs gems once the normal run's ranks are maxed
  // True once every upgrade bought with `cur` is maxed in this run. Of a pair where you pick one, the other doesn't count.
  function curMaxed(cur) {
    const rank = id => EP.rankOf(S.save, id), out = id => EP.data.training.choiceGroups.some(g => g.includes(id) && g.some(x => x !== id && rank(x) > 0));
    return Object.keys(EP.items).every(id => EP.items[id].kind === 'boon' || EP.currencyOf(id) !== cur || rank(id) >= EP.itemMax(S.save, id) || out(id));
  }
  function checkinKeys() {
    const gm = gemsMaxed(), noGems = gm || S.settings.gems === 'none', tiers = ORE_KEYS().filter(k => !curMaxed(k));
    return { first: ['coins', 'snow'].filter(k => !curMaxed(k)).concat(noGems ? [] : ['gems']), ores: tiers.map(k => 'ore_' + k), bars: tiers.concat(gm ? [] : ['gemBars']) };
  }
  // Pet levels in Check in: they go up on their own, so they're easy to forget. 0 = not bought.
  const checkinPets = () => EP.data.snowflakes.buddies.filter(u => EP.rankOf(S.save, u.id) < u.max);
  function petInputs(list) {
    return !list.length ? '' : '<div class="wallet">' + list.map(u => '<label for="ci-pet-' + u.id + '"><i>' + APP.iconFor(u.id) + '</i><span>' + esc(u.name) + ' level' + (EP.rankOf(S.save, u.id) ? '' : ' (0 = not bought)') + hlp('pets') + '</span>' +
      '<input id="ci-pet-' + u.id + '" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" data-pet="' + u.id + '" min="0" max="' + u.max + '" value="' + EP.rankOf(S.save, u.id) + '"></label>').join('') + '</div>';
  }
  // Gifts: in place of an event ore, tapped by hand. One comes every 2 real hours on a timer
  // in each player's save, running offline too and while a gift waits. Only one can wait; any due meanwhile are lost. The
  // planner can't see that timer, so the player taps a button when a gift appears and the next ones are counted from there.
  const GIFT_H = 2;   // the same in both runs since game version 2.2.64 (1.3x faster in corrupted before)
  function gifts() {
    const w = EP.eventWindow(Date.now()), ev = w ? w.end : 0;
    let g = S.ui.gifts; if (!g || g.ev !== ev) g = S.ui.gifts = { ev, n: 0, first: null, last: null };   // a new event starts again. Also log: the last gifts seen to appear (giftTime)
    if (g.seen) { g.log = [[g.seen, g.run === 'corrupted' ? 'c' : 'n']]; delete g.seen; delete g.run; }   // from the first version of the button
    return g;
  }
  function giftInput() {
    return '<div class="wallet"><label for="ci-gift"><i><img class="px" src="app/img/rewards/gift.png" alt="" draggable="false"></i><span>Gifts claimed since last check-in' + hlp('gifts') + '</span>' +
      '<input id="ci-gift" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="0" placeholder="0" value=""></label></div>';
  }
  function openFly(keys) {
    const f = document.getElementById('fly'), run = S.save.run, best = S.save.bestWave || 1, K = checkinKeys();
    const secs = [['Best wave and currencies', '<div class="wallet"><label for="ci-best"><i>' + APP.icon('training') + '</i><span>Best wave (' + (run === 'corrupted' ? 'corrupted' : 'normal') + ' run)</span><input id="ci-best" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="1" value="' + best + '"></label></div>' + resInputs(K.first) + petInputs(checkinPets()) + giftInput()]]
      .concat(K.ores.length ? [['Ores', resInputs(K.ores)]] : [], K.bars.length ? [['Bars', resInputs(K.bars)]] : []);
    const steps = secs.length > 1 && window.matchMedia('(max-width: 700px)').matches;
    const sec = ([title, html], n) => '<div class="ckstep" data-step="' + n + '" data-t="' + title.toLowerCase() + '"' + (steps && n > 0 ? ' hidden' : '') + '>' + (steps ? '<p class="ckdots">Step ' + (n + 1) + ' of ' + secs.length + ' · ' + title + '</p>' : '') + html + '</div>';
    f.innerHTML = '<div class="fb" data-act="flyClose"></div><div class="fp sheetb ckfly" role="dialog" aria-modal="true" aria-labelledby="fly-t"><div class="hh"><h2 id="fly-t">Check in</h2><button class="btn" data-act="flyClose">Done</button></div>' +
      '<p class="small ckintro">Type what the game shows <b>now</b>, at the top of the screen (not what you gained while away).</p>' +
      secs.map(sec).join('') +
      (steps ? '<div class="cknav"><button class="btn sec2" data-act="ckStep" data-d="-1" hidden>Back</button><button class="btn" data-act="ckStep" data-d="1">Next: ' + secs[1][0].toLowerCase() + '</button></div>' : '') +
      '<ul class="note ckhints"><li>Bought upgrades in game? Tap <b>Buy</b> on the Plan tab, or set their levels on each tab.</li>' +
      (run === 'normal' && best >= EP.data.core.corruptionUnlockWave ? '<li>Corrupted in game? Use <b>Corrupt my run</b> on the Plan tab first.</li>' : '') +
      '<li>A higher best wave earns boon picks: you\'ll be asked to add them on the Boons tab before the forecast updates.</li></ul></div>';
    f.dataset.kind = 'res'; f.dataset.step = '0'; delete f.dataset.changed; f.hidden = false;
    let target = f.querySelector('#ci-best');
    if (keys && keys.length && keys.length < ALL_KEYS().length) {   // a tab's own currency
      const el = f.querySelector('#w-' + keys.find(k => f.querySelector('#w-' + k)));
      if (el) { target = el; if (steps) ckGo(+el.closest('.ckstep').dataset.step); }
    }
    if (target) { target.focus({ preventScroll: true }); selectAll(target); }
  }
  function ckGo(n) {
    const f = document.getElementById('fly'), all = [...f.querySelectorAll('.ckstep')], end = all.length - 1; n = Math.max(0, Math.min(end, n)); f.dataset.step = String(n);
    all.forEach(el => { el.hidden = +el.dataset.step !== n; });
    const back = f.querySelector('[data-act="ckStep"][data-d="-1"]'), next = f.querySelector('[data-act="ckStep"]:not([data-d="-1"])');
    if (back) back.hidden = n === 0;
    if (next) { next.textContent = n < end ? 'Next: ' + all[n + 1].dataset.t : 'Done'; next.dataset.d = n === end ? 'done' : '1'; }
    const p = f.querySelector('.fp'); if (p) p.scrollTop = 0;
    const first = f.querySelector('.ckstep[data-step="' + n + '"] input'); if (first) { first.focus({ preventScroll: true }); selectAll(first); }
  }
  // Flyouts: lock the page behind and keep the panel inside the visible area (the iOS keyboard shrinks it).
  let lockY = 0;
  function fitFly() {
    const f = document.getElementById('fly'), vv = window.visualViewport; if (!f || f.hidden || !vv) return;
    f.style.top = vv.offsetTop + 'px'; f.style.height = vv.height + 'px'; f.style.bottom = 'auto';
  }
  function setFlyLock(on) {
    const h = document.documentElement, f = document.getElementById('fly');
    // Lock: overflow hidden only, so the page stays where it is. Fixing the body in place (the old way) scrolled the sticky
    // header off the top and dropped the scrollbar, so the page jumped when a flyout opened and again when it closed.
    if (on && !h.classList.contains('flylock')) { lockY = window.scrollY; h.classList.add('flylock'); fitFly(); }
    else if (!on && h.classList.contains('flylock')) { h.classList.remove('flylock'); if (Math.abs(window.scrollY - lockY) > 1) window.scrollTo(0, lockY); if (f) { f.style.top = ''; f.style.height = ''; f.style.bottom = ''; } }
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', fitFly); visualViewport.addEventListener('scroll', fitFly); }
  // Inside an embedded page (like the artifact viewer) the keyboard doesn't shrink the viewport, so a bottom sheet ends
  // up behind it. On touch screens, while a box in the flyout is being typed in and no keyboard shows in the viewport,
  // the panel moves to the top of the screen, clear of the keyboard; it drops back when typing stops.
  const touch = window.matchMedia('(pointer: coarse)').matches;
  document.addEventListener('focusin', ev => {
    if (!touch) return;
    const fp = ev.target.closest && ev.target.closest('#fly .fp'); if (!fp || !/^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName)) return;
    const vv = window.visualViewport, kbSeen = vv && window.innerHeight - vv.height > 120;
    if (!kbSeen) fp.classList.add('kbtop');
    setTimeout(() => { const r = ev.target.getBoundingClientRect(), pr = fp.getBoundingClientRect(); if (r.top < pr.top || r.bottom > pr.bottom) ev.target.scrollIntoView({ block: 'nearest' }); }, 60);
  });
  document.addEventListener('focusout', ev => {
    const fp = ev.target.closest && ev.target.closest('#fly .fp'); if (!fp) return;
    setTimeout(() => { const a = document.activeElement; if (!(a && fp.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) fp.classList.remove('kbtop'); }, 120);
  });
  new MutationObserver(() => setFlyLock(!document.getElementById('fly').hidden)).observe(document.getElementById('fly'), { attributes: true, attributeFilter: ['hidden'] });
  function closeFly(force) {
    const f = document.getElementById('fly'); if (f.hidden) return;
    if (!force && flyNode && f.querySelector('.nodefly')) { const bad = treeBad(); if (bad.length && bad.join() !== ackBad) { openBadFly(bad); return; } }
    let resChanged = f.dataset.kind === 'res' && !!f.dataset.changed;
    if (f.dataset.kind === 'res') f.querySelectorAll('input[data-w]').forEach(i => {   // a box still being typed in (Escape, or Done without leaving it)
      if (i.value === i.defaultValue) return;   // untouched (a rounded 1.23e15 must not overwrite the exact amount)
      const v = Math.max(0, numVal(i.value) || 0);
      if (Math.floor(walletGet(i.dataset.w) || 0) !== Math.floor(v)) { walletSet(i.dataset.w, v); resDirty = true; S.example = false; resChanged = true; }
    });
    let newPicks = 0;
    if (f.dataset.kind === 'res') {   // check-in: best wave too, and the time
      const bi = f.querySelector('#ci-best'), bw = bi ? Math.max(1, Math.floor(+String(bi.value).replace(/[^\d]/g, '') || 1)) : null;
      if (bw && bw !== (S.save.bestWave || 1)) { const before = EP.unplacedBoonPicks(S.save); S.save.bestWave = bw; S.example = false; APP.fixGoal(S); newPicks = EP.unplacedBoonPicks(S.save) - before; resChanged = true; }
      f.querySelectorAll('input[data-pet]').forEach(i => {   // left blank: no change
        const v = String(i.value).trim() === '' ? null : Math.floor(numVal(i.value) || 0), id = i.dataset.pet, was = EP.rankOf(S.save, id);
        if (v != null && v !== was) { setRank(id, v); if (EP.rankOf(S.save, id) !== was) { S.example = false; resChanged = true; } }
      });
      const gi = f.querySelector('#ci-gift'), gn = gi ? Math.min(99, Math.floor(numVal(gi.value) || 0)) : 0;
      if (gn > 0) { const g = gifts(), now = Date.now(); g.n += gn; g.last = now; g.first = g.first || now; }   // counted only: when one was claimed says nothing about the next
      S.ui.lastCheckIn = Date.now(); S.ui.ckSpent = {}; if (!resChanged) APP.store(S);
    }
    delete f.dataset.kind; delete f.dataset.changed;
    f.hidden = true; f.innerHTML = ''; flyNode = null; selNode = null; setFlyLock(false);   // unlock before re-rendering so the page comes back where it was
    if (resChanged) {   // new amounts: re-plan and rebuild every Upgrade Priority list
      refreshPriorities(); changed();
      const n = EP.unplacedBoonPicks(S.save);
      if (n > 0 && newPicks > 0) toast('Your new best wave earned ' + n + ' boon pick' + (n > 1 ? 's' : '') + '. Add them on the Boons tab to update your forecast.');
      return;
    }
    render();
  }
  // Training node editor in the bottom flyout (no scrolling to a panel under the tree on phones)
  function openNodeFly(id) {
    const f = document.getElementById('fly'); flyNode = id; selNode = id;
    f.innerHTML = '<div class="fb" data-act="flyClose"></div><div class="fp nodefly" role="dialog" aria-modal="true" aria-label="' + esc(EP.items[id].def.name) + '">' + treeSheet(id) + '</div>';
    const y0 = window.scrollY;
    f.hidden = false; const b = f.querySelector('[data-act="inc"]'); if (b) b.focus({ preventScroll: true });
    if (Math.abs(window.scrollY - y0) > 1) window.scrollTo(0, y0);
  }
  function refreshNodeFly() {
    if (!flyNode) return; const f = document.getElementById('fly'), fp = f.querySelector('.nodefly'); if (!fp || f.hidden) return;
    const a = document.activeElement, fid = a && a.id, act = a && a.dataset && a.dataset.act;
    fp.innerHTML = treeSheet(flyNode);
    const el = fid ? document.getElementById(fid) : act ? fp.querySelector('[data-act="' + act + '"]') : null; if (el) el.focus({ preventScroll: true });
  }
  // Goal card: the goal picker, and the corrupt action at W100.
  function goalPicker() {
    const st = S.settings, d = EP.data, canCorrupt = S.save.run === 'normal' && (S.save.bestWave || 1) >= d.core.corruptionUnlockWave;
    const keys = APP.GOAL_KEYS;
    // laid out like Run Type beside it (title, one grey line, the select), so the two cards are the same height
    let h = '<div class="panel"><div class="shh gsh"><h2>Event Goal' + hlp('goal') + '</h2><button class="linkb small" data-act="goPlaystyle">Change Playstyle</button></div>' +
      '<p class="small dim" style="margin:-4px 0 8px" id="g-goal-l">What are you aiming for?</p><div class="form"><label for="g-goal"><span class="sr">Event goal</span>' +
      '<select id="g-goal" data-goal="1" aria-describedby="g-goal-l">' + keys.map(k => '<option value="' + k + '"' + (st.goal === k ? ' selected' : '') + '>' + esc(APP.GOALS[k].label) + '</option>').join('') + '</select></label></div>';
    if (canCorrupt) h += '<div class="cta"><p class="small" style="margin:0 0 8px">You reached W100: corruption is unlocked. The normal run has no rewards past W100.' + hlp('corrupt') + '</p><button class="btn" data-act="corruptFly">Corrupt my run</button><p class="note">Resets refinery, tree, boons, snowflake upgrades (except Auto Catch), buddies, coins, snowflakes and bars. Keeps gems, gem bars and gem upgrades.</p></div>';
    return h + '</div>';
  }
  // Shown on the forecast and Wave Reach while the old fight rules are chosen (Settings > Planning > Fight rules).
  const expNote = () => S.settings.oldFight ? '<p class="note expn">Old fight rules on' + hlp('fightRules') + '</p>' : '';
  const wTxt = r => 'W' + r.wave + (r.run === 'corrupted' && S.save.run === 'normal' ? ' corrupted' : '');
  // Max rewards when W500 doesn't come with time to spare: why the plan aims where it does (fr.top, from the worker)
  function maxWhy(fr, tgt, spareNow) {
    const t = fr.top, st = S.settings;
    if (t.tight) return fr.reached ? '<div class="callout" style="margin-top:10px"><b>Only about ' + fmtH(spareNow) + ' to spare</b><p>A slower day or bad luck could still miss ' + wTxt(tgt) + '. No reward comes with more time to spare, so the plan aims there anyway.</p></div>' : '';
    const late = t.etaH != null, every = st.gems === 'min' && t.gems === null;
    let p = late ? (every ? 'Even with every gem upgrade, the forecast' : 'The forecast') + ' gets W500 only shortly before the event ends, too close to count on. The plan aims for the ' + wTxt(tgt) + ' reward first' + (st.gems === 'min' ? ' with the fewest gems that make it' : '') + ', then W500.'
      : 'The highest reward you can still reach' + (st.gems === 'none' ? ' without gems' : '') + ' with time to spare is ' + wTxt(tgt) + ', so the plan aims there.';
    if (st.gems === 'none' && t.gems > 0) p += ' Spending about ' + int(t.gems) + ' gems would get W500 in time (Gems: Minimum for the top reward).';
    else if (st.gems === 'none' && t.gems === null) p += ' Even every gem upgrade wouldn\'t get W500 in time.';
    return '<div class="callout" style="margin-top:10px"><b>' + (late ? 'W500 is too close to the event end' + (every ? ', even with every gem upgrade' : '') : 'W500 is out of reach before the event ends' + (every ? ', even with every gem upgrade' : '')) + '</b><p>' + p + '</p></div>';
  }
  function forecastCard() {
    if (R.hold) {
      const n = EP.unplacedBoonPicks(S.save);
      if (n) return '<div class="panel goal hold"><h2>Forecast' + hlp('forecast') + '</h2><div class="callout"><b>Add your ' + n + ' new boon pick' + (n > 1 ? 's' : '') + ' first</b><p>Your best wave (W' + (S.save.bestWave || 1) + ') has earned ' + n + ' boon pick' + (n > 1 ? 's' : '') + ' that aren\'t on the Boons tab yet. The forecast and Upgrade Priority wait until they are, so they match your build.</p>' +
        '<div class="cfb"><button class="btn" data-act="goBoons">Go to Boons</button><button class="btn sec2" data-act="boonAuto">Place them for me</button><button class="btn sec2" data-act="boonMatch">My boons already match the game</button></div></div></div>';
    }
    const st = S.settings, gs = APP.goalSpec(S), f = res('forecast'), left = APP.hoursLeft(S, Date.now()), now = (f && f.at) || Date.now(), fr = f && f.result;   // now: when the forecast was made, its hours count from there
    const ago = (Date.now() - now) / 3600e3;
    const highest = !!gs.highest, tgt = (fr && fr.target) || gs, top = fr && fr.top;   // Max rewards: the reward aimed at; top: what W500 takes when that's a lower one
    const done = !highest && S.save.run === gs.run && S.save.bestWave >= gs.wave;
    const goalTxt = gs.max && tgt === gs ? 'All rewards (' + wTxt(gs) + ')' : wTxt(tgt) + (gs.max ? ' reward' : '');
    let big, verdict = '', sub = '', why = '';
    if (done) { big = goalTxt + ' reached'; const rwC = EP.data.rewards.corrupted; verdict = '<span class="verdict ok">' + (S.save.run === 'corrupted' && (S.save.bestWave || 1) >= rwC[rwC.length - 1].wave ? 'Done · all rewards earned' : 'Done') + '</span>'; }
    else if (!fr) { big = highest ? 'Best by the end: …' : goalTxt + ' in …'; verdict = '<span class="verdict wait"><span class="busy"></span>Forecasting</span>'; }
    else if (highest) {
      const corr = fr.finalRun === 'corrupted';
      big = 'Best by the end: ' + (corr ? 'corrupted ' : '') + 'W' + int(fr.finalBest);
      const rw = EP.data.rewards[fr.finalRun], lastR = rw[rw.length - 1].wave, gotR = rw.filter(r => r.wave <= fr.finalBest).pop();
      const allAt = (fr.timeline.find(p => p.run === fr.finalRun && p.best >= lastR) || {}).h;
      if (S.save.run === 'corrupted' && (S.save.bestWave || 1) >= lastR) verdict = '<span class="verdict ok">All rewards earned' + (gs.fromMax ? ' · now pushing your highest wave' : '') + '</span>' + (gs.fromMax ? '<p class="note">Max rewards completed. Planner will now aim for the highest wave you can reach before the event ends.</p>' : '');
      else if (fr.finalRun === 'corrupted' && fr.finalBest >= lastR) verdict = '<span class="verdict ok">All rewards by ' + esc(fmtDate(now + allAt * 3600e3)) + '</span>';
      else if (!corr) verdict = '<span class="verdict risk">W100 not reached: corruption stays locked</span>';
      else verdict = '<span class="verdict wait">Rewards up to W' + (gotR ? gotR.wave : 0) + ' of W' + lastR + '</span>';
      if (fr.corruptedAt != null) sub = 'Forecast corrupts at W100 in about ' + fmtH(Math.max(0, fr.corruptedAt - ago)) + '.';
      if (fr.truncated) sub += ' Forecast stopped early at ' + fmtH(fr.hoursSimulated) + ' (took too long).';
    }
    else if (fr.reached) { big = goalTxt + ' in ' + fmtH(Math.max(0, fr.etaH - ago));
      verdict = top && top.tight ? '<span class="verdict risk">Cutting it close · ' + esc(fmtDate(now + fr.etaH * 3600e3)) + '</span>' : '<span class="verdict ok">On track · ' + esc(fmtDate(now + fr.etaH * 3600e3)) + '</span>'; }
    else if (fr.truncated) { big = goalTxt + ' after ' + fmtH(fr.hoursSimulated) + '+'; verdict = '<span class="verdict wait">Forecast cut short (took too long)</span>'; }
    else { big = 'Best ~' + (fr.finalRun === 'corrupted' ? 'corrupted ' : '') + 'W' + fr.finalBest + ' by the end'; verdict = '<span class="verdict risk">' + goalTxt + ' not reached in time</span>'; }
    const showN = S.save.run === 'normal', showC = S.save.run === 'corrupted' || st.goal !== 'normal100';
    if (fr && !highest && !done && top) why = maxWhy(fr, tgt, Math.max(0, left - Math.max(0, fr.etaH - ago)));
    let h = '<div class="panel goal"><h2>Forecast' + hlp('forecast') + (fr && planComing() && !planReady() ? UPD : '') + '</h2><div class="big">' + esc(big) + '</div>' + verdict + why + (sub ? '<p class="note">' + esc(sub) + '</p>' : '') + expNote();
    if (showN) h += '<h3>' + (showC ? 'Normal run' : 'Best wave over time') + '</h3><div class="fig" id="fc-n"><svg></svg></div>';
    if (showC) h += '<h3>Corrupted run</h3>' + (fr && S.save.run === 'normal' && !fr.timeline.some(p => p.run === 'corrupted') ? '<p class="note">Corruption isn\'t reached before the event ends (it needs W100 in the normal run).</p>' : '<div class="fig" id="fc-c"><svg></svg></div>');
    const rk = res('rank'), mc = res('mc');
    h += '<div class="kv"><div><b>W' + int(S.save.bestWave || 1) + '</b><span>best wave now</span></div>' +
      '<div><b>' + (mc ? 'W' + oneRun(mc).p50 : '…') + '</b><span>typical run end</span></div>' +
      '<div><b>' + (rk ? fmt(rk.base.coinsPerH) : '…') + '</b><span>coins per hour</span></div></div>';
    // gems
    const gm = res('gems'), g = gm && gm.result;
    let gl = '';
    if (highest) {
      if (st.gems === 'custom') gl = g ? 'spending up to ' + int(g.cap) + '; the plan uses ' + int(fr ? fr.gemsSpent || 0 : 0) + '.' : '';
      else if (st.gems === 'all') gl = g ? 'Buying every gem upgrade: ' + int(g.toMax.bars) + ' gem bars (' + int(g.toMax.gems) + ' gems' + (g.toMax.later > 0 ? ', ' + int(g.toMax.later) + ' of them after corrupting' : '') + ') left to spend' + (g.extra ? ', about ' + int(g.extra) + ' more gems than you have.' : '.') : '';
      else if (APP.barsOnly(S)) gl = !S.wallet.bars.gem ? 'You hold no gem bars, so no gem upgrades are planned.' : 'Only the ' + int(S.wallet.bars.gem) + ' gem bars you hold are spent, and no more gems' + (fr ? ': the plan uses ' + int((fr.gemsSpent || 0) / EP.data.gems.gemsPerBar) + ' of them.' : '.');
      else gl = 'Not spending gems.';
    } else if (!done) {
      if (st.gems === 'none') {
        gl = 'Not spending gems. ';
        if (fr && fr.reached && !(fr.top && fr.top.tight)) gl += fr.target ? 'You reach the ' + wTxt(fr.target) + ' reward without them.' : 'You make it without them.';
        else if (g && g.gems) gl += 'Spending about <b class="goldt">' + int(g.gems) + ' gems</b> on gem bar upgrades would make it (Settings → Gems → Minimum).';
        else if (g && g.gems === null && g.truncated) gl += 'The gem check took too long to finish.';
        else if (g && g.gems === null) gl += 'Even maxing every gem upgrade would not make it in time.';
        else if (fr && !fr.reached) gl += '<span class="busy"></span>Checking what gems would do…';
      } else if (st.gems === 'min') {
        if (!g) gl = '<span class="busy"></span>Finding the minimum gems…';
        else if (g.gems === 0) gl = fr && fr.target ? 'No gems needed for the ' + wTxt(fr.target) + ' reward.' : gs.max ? 'No gems needed: you reach W500 without them.' : 'No gems needed for this goal.';
        else if (g.gems === null && g.truncated) gl = 'The gem check took too long to finish.';
        else if (g.gems && g.truncated) gl = '<b class="goldt">Spending ' + int(g.gems) + ' gems</b> makes it, but the search for a smaller amount took too long to finish.';
        else if (g.gems) gl = '<b class="goldt">Minimum: spend ' + int(g.gems) + ' gems</b> (' + int(g.gems / 15) + ' gem bars) on the gem upgrades in Upgrade Priority. You have ' + int(g.have) + ' counting gem bars' + (g.extra ? ', so about ' + int(g.extra) + ' more are needed (reward gems on the way cover part of it).' : '.');
        else gl = 'Even maxing every gem upgrade would not make it in time.';
      } else if (st.gems === 'custom') {
        gl = g ? 'spending up to ' + int(g.cap) + '; the plan uses ' + int(fr ? fr.gemsSpent || 0 : 0) + (g.extra ? ' (about ' + int(g.extra) + ' more than you have).' : '.') : '<span class="busy"></span>Planning with your gem limit…';
      } else if (g) gl = 'Buying every gem upgrade: ' + int(g.toMax.bars) + ' gem bars (' + int(g.toMax.gems) + ' gems' + (g.toMax.later > 0 ? ', ' + int(g.toMax.later) + ' of them after corrupting' : '') + ') left to spend' + (g.extra ? ', about ' + int(g.extra) + ' more gems than you have.' : '.');
    }
    if (fr && fr.events.length) h += '<details class="fms"><summary>Forecast milestones and buys (' + fr.nBuys + ' buys)</summary><p class="fmh">Milestones</p><ul class="list small">' +
      fr.events.map(e => '<li>' + fmtH(e.h) + ': ' + esc(e.text) + '</li>').join('') + '</ul>' + buysSummary(fr) + '</details>';
    const gemSet = { none: 'Gems: not spending any.', min: gs.highest ? 'Gems: minimum.' : gs.max ? 'Gems: minimum for the top reward.' : 'Gems: minimum for your goal.', all: 'Gems: buying every gem upgrade.', custom: 'Gems: up to ' + int(+st.gemCustom || 0) + ' gems.' }[st.gems] || '';
    const gemDetail = gl.replace(/^Not spending gems\. ?/, '').replace(/^Buying every gem upgrade: /, '').replace(/^spending up to \d[\d,]*; /, '');
    h += '<ul class="list small fcb"><li>' + gemSet + (gemDetail ? ' ' + gemDetail.charAt(0).toUpperCase() + gemDetail.slice(1) : '') + '</li><li>' + esc(dayLine(st)) + '</li>' +  (fr && fr.snowBest ? '<li>Snowflakes (' + (fr.snowAuto ? 'Automatic' : 'Fastest') + '): ' + snowBestLine(fr) + '</li>' : fr && fr.snowAuto ? '<li>Snowflakes (Automatic): ' + (fr.snowPlan === 'passives' ? 'passives first, which finishes ' + (fr.snowGap > 0 ? 'about ' + int(fr.snowGap) + ' wave' + (fr.snowGap === 1 ? '' : 's') : 'clearly') + ' higher from here.' : fr.snowWhy === 'rewards' ? 'fastest plan, since passives first would reach fewer rewards.' : fr.snowWhy === 'margin' ? 'fastest plan. Passives first would finish only about ' + fr.snowGap + ' waves higher, with all rewards later.' : 'fastest plan, which finishes as high or higher from here.') + '</li>' : '') + '</ul></div>';
    return h;
  }
  // Fastest on a wave goal forecasts both snowflake orders and keeps the one that gets there first, or, if neither gets there
  // without gems, the one needing fewer gems (Minimum) or getting further (None) (worker: snowBest)
  const aboutH = h => { const v = Math.max(1, Math.round(h)); return 'about ' + v + ' hour' + (v === 1 ? '' : 's'); };
  function snowBestLine(fr) {
    if (fr.snowPlan !== 'passives') return 'spending wherever snowflakes help most right now, which gets you there as soon as passives first or sooner.';
    if (fr.snowWhy === 'gems') return 'passives first, which needs ' + (fr.snowGap ? 'about ' + int(fr.snowGap) + ' fewer gems' : 'fewer gems') + ' than spending wherever snowflakes help most right now.';
    if (fr.snowWhy === 'further') return 'passives first, which gets ' + (fr.snowGap ? 'about ' + int(fr.snowGap) + ' waves ' : '') + 'further without gems.';
    if (fr.snowWhy === 'nogems') return 'passives first, which gets you there without gems. Spending wherever snowflakes help most right now wouldn\'t.';
    return fr.snowGap ? 'passives first, which gets you there ' + aboutH(fr.snowGap) + ' sooner from here.' : 'passives first. Spending wherever snowflakes help most right now wouldn\'t get you there in time.';
  }
  function buysSummary(f) {
    const first = f.buys.filter(b => b.h < 24), counts = {};
    first.forEach(b => { const k = b.id; counts[k] = counts[k] || { n: 0, to: 0 }; counts[k].n++; counts[k].to = Math.max(counts[k].to, b.to); });
    const items = Object.entries(counts).sort((a, b) => b[1].n - a[1].n).slice(0, 16);
    if (!items.length) return '';
    return '<p class="fmh">First 24 hours of buys</p><ul class="list small fbuy">' + items.map(([id, v]) => '<li>' + esc(EP.items[id].def.name) + ' <span class="dim">to ' + (EP.items[id].kind === 'tree' ? 'lv ' : 'rank ') + Math.floor(v.to) + '</span></li>').join('') + '</ul>';
  }
  // One graph: best wave over the event's remaining time for one run, with dashed reference lines.
  function drawGraph(id, run) {
    const box = document.getElementById(id); if (!box) return;
    const s = box.querySelector('svg'), W = box.clientWidth, H = box.clientHeight, f = res('forecast'), gs0 = APP.goalSpec(S), gs = f && f.result.target && !gs0.highest ? f.result.target : gs0;   // Max rewards: the reward aimed at
    const left = APP.hoursLeft(S, Date.now()), x1 = Math.max(left, 1), padL = 44, padR = 14, padT = 16, padB = 26;
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    if (!f || !f.result.timeline.length) { s.innerHTML = '<text x="12" y="26">' + (busy ? 'Forecasting…' : 'No forecast yet') + '</text>'; return; }
    const fr = f.result, pts = fr.timeline.filter(p => p.run === run);
    if (!pts.length) { s.innerHTML = '<text x="12" y="26">' + (run === 'corrupted' ? 'Corruption is not reached before the event ends.' : 'Normal run is over.') + '</text>'; return; }
    const rw = EP.data.rewards[run], cutoff = rw[rw.length - 1].wave;
    const top = Math.max(...pts.map(p => p.best));
    const lines = [];   // [wave, colour, label]
    if (gs.highest) {
      const maxW = run === fr.finalRun ? fr.finalBest : top;
      if (maxW >= cutoff * 0.55 || run === 'normal') lines.push([cutoff, 'var(--chGoal)', (run === 'normal' ? 'rewards end, corrupt' : 'rewards end') + ' W' + cutoff]);
      if (run === fr.finalRun) lines.push([maxW, 'var(--chMax)', 'max ~W' + int(maxW)]);
    } else if (gs.run === run) lines.push([gs.wave, 'var(--chGoal)', 'goal W' + gs.wave]);
    else if (run === 'normal') lines.push([100, 'var(--chGoal)', 'corrupt at W100']);
    const ymax = Math.max(top, 10, ...lines.map(l => l[0])) * 1.1;
    const X = h => padL + (W - padL - padR) * Math.min(1, h / x1), Y = v => H - padB - (H - padT - padB) * (v / ymax);
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = Math.round(ymax / 1.1 * i / 4), y = Y(v); g += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--track)"/><text x="4" y="' + (y + 5) + '">' + v + '</text>'; }
    const days = Math.floor(x1 / 24), step = Math.max(1, Math.ceil(days / (W < 520 ? 4 : 8)));
    for (let d = 0; d <= days; d += step) g += '<text x="' + (X(d * 24) - 8) + '" y="' + (H - 6) + '">' + d + 'd</text>';
    // labels stack so they never overlap
    let lastLabelY = -99;
    lines.sort((a, b) => b[0] - a[0]).forEach(([v, col, lab]) => {
      const y = Y(v); let ly = y - 6; if (Math.abs(ly - lastLabelY) < 18) ly = lastLabelY + 18; lastLabelY = ly;
      g += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" style="stroke:' + col + '" stroke-dasharray="6 5" stroke-width="2"/>' +
        '<text x="' + (W - padR - 8) + '" y="' + ly + '" text-anchor="end" style="fill:' + col + '">' + esc(lab) + '</text>';
    });
    if (fr.corruptedAt != null) { const cx = X(fr.corruptedAt); g += '<line x1="' + cx + '" x2="' + cx + '" y1="' + padT + '" y2="' + (H - padB) + '" style="stroke:var(--chCorr)" stroke-dasharray="3 4"/>'; }
    g += '<line x1="' + X(x1) + '" x2="' + X(x1) + '" y1="' + padT + '" y2="' + (H - padB) + '" style="stroke:var(--chNow)" stroke-width="2"/>';
    // each point is the best wave at the end of a step, so the line starts from where the run starts: now, or at corruption
    const later = run !== S.save.run;
    let path = 'M' + X(later ? fr.corruptedAt || 0 : 0) + ',' + Y(later ? 1 : Math.min(S.save.bestWave || 1, pts[0].best));
    pts.forEach(p => { path += 'H' + X(p.h) + 'V' + Y(p.best); });
    const end = run === 'normal' && fr.corruptedAt != null ? fr.corruptedAt : (fr.reached && gs.run === run ? fr.etaH : Math.min(x1, fr.hoursSimulated));
    path += 'H' + X(end);
    g += '<path d="' + path + '" fill="none" style="stroke:var(--chLine)" stroke-width="3"/>';
    if (fr.reached && gs.run === run && !gs.highest) g += '<circle cx="' + X(fr.etaH) + '" cy="' + Y(gs.wave) + '" r="5" style="fill:var(--chGoal);stroke:var(--bord)" stroke-width="2"/>';
    s.innerHTML = g;
  }
  function drawForecast() { drawGraph('fc-n', 'normal'); drawGraph('fc-c', 'corrupted'); }
  // ---------- Upgrade Priority on the Plan tab: one section per tab, each with a button to that tab
  // The next n purchases for a currency, in the order the forecast buys them (it re-plans after each purchase, so
  // later rows follow on from earlier ones). Until the forecast is in: what you can buy now, then what to save for,
  // then the next best. Rows are tagged Buy now (affordable now), Save for (the next target), or Then.
  // Raw plan order: the next n single-rank purchases across currencies cs, as the forecast buys them. Bundles (an
  // upgrade plus the ranks it needs first) are spelled out rank by rank, prerequisites first. Purchases made at the
  // same time in different currencies are interleaved one by one. Until the forecast is in, the current ranking is used.
  function planOrder(cs, n) {
    cs = [].concat(cs);
    const r = res('rank'), lists = {}, ranks = {}, queues = {};
    cs.forEach(c => { lists[c] = c === 'gemBars' ? gemList() : (r.byCur[c] || []); queues[c] = []; });
    const rankNow = id => ranks[id] != null ? ranks[id] : EP.rankOf(S.save, id);
    const expand = (steps, c, h) => {   // for: the upgrade a prerequisite rank is bought for (the bundle's last step)
      const last = steps[steps.length - 1];
      for (const st of steps) {
        const buddy = EP.items[st.id].kind === 'buddy', forId = st !== last && last.id !== st.id ? last.id : undefined;
        for (let k = rankNow(st.id) + 1; k <= (buddy ? 1 : st.to) && queues[c].length < n; k++) { queues[c].push({ id: st.id, rank: k, c, h, for: forId }); ranks[st.id] = k; }
      }
    };
    const f = res('forecast'), fr = f && f.result;
    let fromForecast = false;
    if (fr && fr.buys) {
      const lim = S.save.run === 'normal' && fr.corruptedAt != null ? fr.corruptedAt : Infinity;
      fr.buys.filter(b => cs.includes(b.cur) && b.h < lim).forEach(b => expand(b.steps || [{ id: b.id, to: b.to }], b.cur, b.h));
      fromForecast = cs.some(c => queues[c].length);
    }
    if (!fromForecast) {   // no forecast yet: current ranking, best value per cost first
      cs.forEach(c => { const u = lists[c].filter(x => x.value > 1e-6).sort((a, b) => b.score - a.score); (u.length || !EP.leftoverOk(S.save, S.settings, c) ? u : EP.leftovers(lists[c])).forEach(x => expand(x.steps, c, 0)); });
    }
    // merge: earliest purchase first; at the same time, take the currencies in turn
    const out = [], idx = {}; cs.forEach(c => { idx[c] = 0; });
    let turn = 0;
    while (out.length < n) {
      let best = null, bestH = Infinity;
      for (let j = 0; j < cs.length; j++) { const c = cs[(turn + j) % cs.length], q = queues[c][idx[c]]; if (q && q.h < bestH) { best = c; bestH = q.h; } }
      if (best == null) break;
      out.push(queues[best][idx[best]++]); turn = (cs.indexOf(best) + 1) % cs.length;
    }
    out.fromForecast = fromForecast;
    return out;
  }
  // Rows {id, rank, c} → display rows with names, costs, gains and tags (Buy now while what you hold covers it, then Save for, then Then).
  // Income since your last check-in, capped at the offline limit, less what Bought has already taken beyond what you
  // held. An upgrade whose "Save for" time has passed since then is marked ready and can be ticked off.
  function sinceCkH() { const t = S.ui.lastCheckIn; return t ? Math.max(0, Math.min((Date.now() - t) / 3600e3, S.settings.founder ? 24 : 12)) : 0; }
  function earnedSince(c) { return Math.max(0, incomeOf(c) * sinceCkH() - ((S.ui.ckSpent || {})[c] || 0)); }
  // The ranking holds the gain of each upgrade's next level. For later levels in a list the worker is asked for that level's own
  // gain (over the level before it, on the build the ranking was made from). Answers stay with the ranking they belong to.
  let gainWant = null, gainAsked = '';
  function laterGain(r, o, rows) {
    const k = o.id + ':' + o.rank, g = (r.gains || {})[k]; if (g) return g;
    if (!r.src) return {};
    if (!gainWant || gainWant.r !== r) gainWant = { r, rows: {} };
    gainWant.rows[k] = { id: o.id, rank: o.rank, above: rows.slice(0, rows.indexOf(o)).map(x => ({ id: x.id, to: x.rank })) };
    clearTimeout(laterGain.t); laterGain.t = setTimeout(askGains, 0);
    return { wait: true };
  }
  function askGains() {   // after a plan, never during one; one question at a time
    const w = gainWant; if (!w || busy || !worker) return;
    const sig = w.r.key + Object.keys(w.rows).join(); if (sig === gainAsked) return;
    gainAsked = sig; gainWant = null; worker.postMessage({ type: 'gains', key: w.r.key, input: JSON.parse(w.r.src), rows: Object.values(w.rows) });
  }
  function hydrate(rows, cs) {
    const r = res('rank'), left = {}, extra = {}, saved = {};
    [].concat(cs).forEach(c => { left[c] = walletGet(c) || 0; extra[c] = earnedSince(c); });
    return rows.map(o => {
      const list = o.c === 'gemBars' ? gemList() : (r.byCur[o.c] || []), it = EP.items[o.id];
      const known = list.find(y => y.id === o.id && y.rank === o.rank && (!y.steps || y.steps.length === 1));
      const x = known || Object.assign({ id: o.id, name: it.def.name, rank: o.rank, cost: EP.itemCost(o.id, o.rank, S.save.run), kind: it.kind }, laterGain(r, o, rows));
      const row = { x, c: o.c, for: o.for };
      if (saved[o.c]) row.st = 'then';
      else if (x.cost <= left[o.c]) { row.st = 'buy'; left[o.c] -= x.cost; }
      else if (x.cost <= left[o.c] + extra[o.c]) { row.st = 'ready'; extra[o.c] -= x.cost - left[o.c]; left[o.c] = 0; }
      else { const inc = incomeOf(o.c); row.st = 'save'; row.wait = inc > 0 ? (x.cost - left[o.c] - extra[o.c]) / inc : Infinity; saved[o.c] = true; }
      return row;
    });
  }
  // Priority list per tab, planned in sets of 10. A set is made from a finished plan and kept as it is: each row drops
  // off when its rank is bought (Buy, + or typing it in) and is not replaced. When all 10 are bought, the planner runs
  // again and the next 10 are made. The set is also redone when the run, goal, gem setting, snowflake order or
  // unlocked bar types change, or with Refresh order.
  const PRIO_SET = 10, UPD = '<span class="upd"><span class="busy"></span>Updating</span>';
  const prioTab = cs => cs.includes('coins') ? 'training' : cs.includes('snow') ? 'snow' : 'refinery';
  const prioOpen = o => { const r = EP.rankOf(S.save, o.id); return r < o.rank && o.rank <= EP.itemMax(S.save, o.id); };
  function prioRows(cs, n) {
    cs = [].concat(cs); n = n || PRIO_SET;
    const none = Object.assign([], { pending: true });
    if (R.hold && EP.unplacedBoonPicks(S.save)) return Object.assign([], { pending: true, hold: true });
    if (!res('rank')) return none;
    const st = S.settings, tab = prioTab(cs), key = [S.save.run, APP.goalKey(S), st.gems + (st.gems === 'custom' ? ':' + (+st.gemCustom || 0) : ''), cs.join('+')].join('|');
    S.ui.prio = S.ui.prio || {};
    let P = S.ui.prio[tab];
    if (!P || P.key !== key) P = S.ui.prio[tab] = { key, rows: [], total: 0, redo: true };
    let rows = P.rows.filter(prioOpen), old = false;
    // Fastest picks its snowflake order on every plan: when a new plan picks the other one, the set is redone, as when
    // the Snowflake plan setting changes (so the list and the notice above it agree)
    const fr = planReady() && res('forecast') && res('forecast').result;
    if (tab === 'snow' && fr && fr.snowBest && P.snowPlan && fr.snowPlan !== P.snowPlan) P.redo = true;
    if (P.redo || !rows.length) {
      if (planReady()) {   // only from a plan made from exactly what's entered now, so it includes the last purchase
        rows = planOrder(cs, PRIO_SET).filter(prioOpen).map(o => ({ id: o.id, rank: o.rank, c: o.c, for: o.for }));
        P.rows = rows.slice(); P.total = rows.length; P.made = ranksNow(); delete P.redo; P.snowPlan = fr && fr.snowBest ? fr.snowPlan : null; APP.store(S);
        if (!rows.length) return [];
      } else {
        if (!P.redo && !P.total) return [];   // the last plan found nothing here: that stands until the next one
        if (!planComing() && !(R.error && R.keys && sameAll(R.keys, planNow().keys))) schedule();   // never wait for a plan nobody asked for
        if (!rows.length) return none;
        old = true;
      }
    }
    const out = hydrate(rows.slice(0, n), cs);
    if (old) { out.old = true; out.forEach(r => { r.old = true; }); }
    out.left = rows.length; out.total = P.total || rows.length;
    return out;
  }
  function nextList(cs, n) { return prioRows(cs, n); }
  const unitOf = c => c === 'coins' ? 'coins' : c === 'snow' ? 'snowflakes' : c === 'gemBars' ? 'gem bars' : (theme().bars[c] || c).toLowerCase() + ' bars';
  const lvOf = x => x.kind === 'buddy' ? 'unlock' : (x.kind === 'tree' ? 'lv ' : 'rank ') + x.rank;
  function tagHtml(o) {
    return o.st === 'buy' ? '<span class="bdg buy">Buy now</span>' : o.st === 'ready' ? '<span class="bdg rdy" title="Your income since your last check-in should cover it">Likely ready</span>' : o.st === 'save' ? '<span class="bdg save">Save for' + (o.wait != null && isFinite(o.wait) ? ' · ~' + fmtH(o.wait) : '') + '</span>' : '<span class="bdg then">Then</span>';
  }
  // Upgrade Priority card (Refinery, Training, Snowflakes): the next 10 single-rank purchases in plan order; rows you can afford, in order, have a Buy button.
  // On Refinery each row is edged in its bar type's colour (the same colour as that bar's upgrade card) and shows the bar icon.
  // Buy buttons (tap after buying the upgrade in game). By default only on upgrades you can buy: what you hold covers
  // it, or the income since your last check-in should have (Likely ready). Settings → Buy buttons can show them on
  // every upgrade. Buy now rows get the main button style.
  const canAfford = r => r.st === 'buy';
  // only the next level of an upgrade can be bought (a list can hold Lv 4 and Lv 5 of the same one)
  const isNext = r => EP.items[r.x.id] && (EP.items[r.x.id].kind === 'buddy' || r.x.rank === EP.rankOf(S.save, r.x.id) + 1);
  // In list order: a row gets Buy only while what you hold (plus income since your last check-in) still covers it after
  // the rows above it; the first row you can't cover, and every row of that currency after it, gets none.
  const showBuy = r => isNext(r) && (S.settings.buyAny === true || r.st === 'buy' || r.st === 'ready');
  // A later level of an upgrade whose earlier level is still above it in the list: in budget, but it can't be bought
  // first, so its Buy is shown greyed out ("Buy rank 3 first") instead of leaving a gap in the list.
  const waitBtn = (r, cls) => { const it = EP.items[r.x.id], prev = r.x.rank - 1, lab = (it && it.kind === 'tree' ? 'lv ' : 'rank ') + prev;
    return '<button class="btn sec2 bwait' + (cls || '') + '" disabled title="Buy ' + esc(r.x.name) + ' ' + lab + ' first" aria-label="Buy ' + esc(r.x.name) + ' ' + lvOf(r.x) + ': buy ' + lab + ' first">Buy</button>'; };
  const oldBtn = cls => '<button class="btn sec2 bwait' + (cls || '') + '" disabled title="Updating the list">Buy</button>';   // same size as Buy, so nothing moves
  const buyCell = (r, cls) => r.old && showBuy(r) ? oldBtn(cls) : showBuy(r) ? boughtBtn(r, cls) : !isNext(r) && (S.settings.buyAny === true || r.st === 'buy' || r.st === 'ready') ? waitBtn(r, cls) : '<span></span>';
  const boughtBtn = (r, cls) => '<button class="btn' + (cls || '') + (canAfford(r) ? '' : ' sec2') + '" data-act="prioBuy" data-cur="' + r.c + '" data-id="' + r.x.id + '" data-rank="' + r.x.rank + '" aria-label="Buy ' + esc(r.x.name) + ' ' + lvOf(r.x) + '">Buy</button>';
  const tierKey = c => c === 'gemBars' ? 'gem' : /^t\d$/.test(c) ? c : '';
  function barTag(c) { return '<span class="bart"><i>' + APP.curIcon(c) + '</i>' + esc(unitOf(c)) + '</span>'; }
  // Under the Snowflake plan: when Fastest picked passives first (sooner, fewer gems, or further without gems), say so (the list follows it)
  function snowBestNote() {
    const f = res('forecast'), fr = f && f.result, P = (S.ui.prio || {}).snow;
    if (!fr || !fr.snowBest || fr.snowPlan !== 'passives' || (P && P.snowPlan && P.snowPlan !== 'passives' && !P.redo)) return '';   // the list in view is still from a plan that spent by value
    const why = fr.snowWhy === 'further' ? 'gets ' + (fr.snowGap ? 'about ' + int(fr.snowGap) + ' waves ' : '') + 'further without gems' : fr.snowWhy === 'nogems' ? 'reaches your goal without gems' : fr.snowWhy === 'gems' ? 'needs ' + (fr.snowGap ? 'about ' + int(fr.snowGap) + ' fewer gems' : 'fewer gems') + ' to reach your goal' : fr.snowGap ? 'reaches your goal ' + aboutH(fr.snowGap) + ' sooner' : 'reaches your goal in time, and spending wherever snowflakes help most right now wouldn\'t';
    return '<p class="note snown">From here, passives first ' + why + ', so this list puts passives first.</p>';
  }
  function upgradePriority(cs) {
    cs = [].concat(cs);
    if (!res('rank')) return '<div class="panel o2"><h2>Upgrade Priority' + hlp('priority') + '</h2><p class="small"><span class="busy"></span>Ranking upgrades…</p></div>';
    const rows = prioRows(cs, PRIO_SET), bars = cs.some(tierKey);
    const snow = cs.length === 1 && cs[0] === 'snow';
    let h = '<div class="panel o2 uprio"><h2>Upgrade Priority' + hlp(snow ? 'snowPrio' : 'priority') + '</h2>' +
      (snow ? '<div class="form snowpl"><label for="sp-order"><span>Snowflake plan' + hlp('snowPlan') + '</span>' + snowSelect('sp-order') + '</label>' + snowBestNote() + '</div>' : '');
    if (rows.hold) return h + '<p class="small" style="margin:0">Waiting for your new boon picks. <button class="linkb" data-act="goBoons">Add them on the Boons tab</button></p></div>';
    if (rows.pending) return h + '<p class="small" style="margin:0"><span class="busy"></span>Planning your next ' + PRIO_SET + ' upgrades…</p></div>';
    if (!rows.length) return h + '<p class="small" style="margin:0">Nothing here helps your goal right now.</p></div>';
    h += '<p class="small dim" style="margin:-4px 0 10px">' + (rows.old ? UPD : (rows.total - rows.left) + ' of ' + rows.total + ' bought') + '</p>';
    const a = rows[0], x = a.x, tk = tierKey(a.c);
    h += '<div class="upf' + (tk ? ' tc-' + tk : '') + '"><span class="bn">1</span><i>' + APP.iconFor(x.id) + '</i><div class="upb"><div class="t">' + esc(x.name) + ' <span class="dim">' + lvOf(x) + '</span> ' + tagHtml(a) + '</div>' +
      gainLine(x, a.c) + forNote(a) + '</div>' +
      buyCell(a) + '</div>';
    if (rows.length > 1) h += '<div class="bl">' + rows.slice(1).map((r, i) => { const k = tierKey(r.c);
      return '<div class="br hb' + (k ? ' tc-' + k : '') + '"><span class="bn">' + (i + 2) + '</span><span class="bt">' + esc(r.x.name) +
        (bars ? '<small class="wy">' + barTag(r.c) + '</small>' : '') + '</span><span class="bk">' + lvOf(r.x) + '</span><span class="bc">' + fmt(r.x.cost) + '</span>' +
        buyCell(r, ' sbuy') + '</div>'; }).join('') + '</div>';
    return h +
      '<button class="btn sec2 bngo" data-act="prioReset" data-tab="' + prioTab(cs) + '">Refresh order</button></div>';
  }
  // A gem bar rank bought only to open a later gem upgrade (most often Auto Gem Bar Refining, which goes first while gems
  // wait to become bars) says what it's for, as its own gain can look too small to explain its place
  function forNote(o) {
    if (!o.for || o.c !== 'gemBars' || !EP.items[o.for]) return '';
    const name = o.for === EP.autoCraftIds.gem ? 'Auto Gem Bar Refining, so gem bars craft without refilling the queue' : EP.items[o.for].def.name;
    return '<div class="w">Needed first for ' + esc(name) + '</div>';
  }
  function nextRow(o) {
    const { x, st, c } = o, unit = unitOf(c), lv = lvOf(x), tag = tagHtml(o);
    return '<div class="buy"><i>' + APP.iconFor(x.id) + '</i><div><div class="t">' + esc(x.name) + ' <span class="dim">' + lv + '</span> ' + tag + '</div>' +
      gainLine(x, c) + forNote(o) + '</div>' +
      buyCell(o) + '</div>';
  }
  // On the Plan tab, lists stay put while you buy. Once you've bought something from another tab's list, this one was made
  // without it: say so, with a button. One plan covers every list, so it updates all the lists this is true for.
  const otherBuys = tab => { const P = (S.ui.prio || {})[tab]; if (!P || P.redo || !P.made) return null; const b = boughtSince(P.made), o = ['refinery', 'training', 'snow'].filter(t => t !== tab && b[t]); return o.length ? o.map(t => [t, b[t]]) : null; };
  function listNote(tab) {
    const o = otherBuys(tab); if (!o || planComing() || (R.hold && EP.unplacedBoonPicks(S.save))) return '';
    const n = o.reduce((a, x) => a + x[1], 0), name = { refinery: 'Refinery', training: 'Training', snow: 'Snowflake' };
    return '<div class="lnote"><span>Made before you bought ' + o.map(([t, k]) => k + ' ' + name[t]).join(' and ') + ' upgrade' + (n > 1 ? 's' : '') + '.</span><button class="btn sec2" data-act="listsNow" aria-label="Update this list">Update</button></div>';
  }
  function bnSec(tab, title, icon, held, body) {
    return '<div class="cur bns" data-list="' + tab + '"><div class="hd"><i>' + icon + '</i><b>' + esc(title) + '</b>' + (held ? '<span class="hdl">' + held + '</span>' : '') + '</div>' + listNote(tab) + body +
      '<button class="btn sec2 bngo" data-act="tab" data-v="' + tab + '">Go to ' + esc(title) + ' →</button></div>';
  }
  function buyNextSection(tab, title, icon, c) {
    const rows = prioRows(c, 3);
    return bnSec(tab, title, icon, fmt(walletGet(c) || 0) + ' held · +' + fmt(incomeOf(c)) + '/h',
      rows.hold ? '<p class="small dim" style="margin:6px 0 0">Waiting for your new boon picks.</p>' : rows.pending ? '<p class="small dim" style="margin:6px 0 0"><span class="busy"></span>Planning…</p>' : rows.length ? rows.map(nextRow).join('') : '<p class="small dim" style="margin:6px 0 0">Nothing here helps your goal right now.</p>');
  }
  function buyNextRefinery() {
    const d = EP.data, run = S.save.run, best = Math.max(1, S.save.bestWave || 1), useGems = S.settings.gems !== 'none';
    const tiers = d.refining.tiers.filter(t => t.nodeHp && (!t.corruptOnly || run === 'corrupted') && best >= t.unlockWave);
    const blocks = (useGems ? [{ c: 'gemBars', name: 'Gem bars' }] : []).concat(tiers.map(t => ({ c: t.id, name: t.bar + ' bars' })));
    const refRows = prioRows(blocks.map(b => b.c), PRIO_SET);   // same list as the Refinery tab's Upgrade Priority
    // only bar types with an upgrade worth buying
    let body = blocks.map(({ c, name }) => {
      const row = refRows.find(o => o.c === c) || hydrate(planOrder(c, 1), c)[0];
      if (row && planComing() && !planReady()) row.old = true;   // outside the set: from the plan before
      return row ? '<div class="bnt"><span><i>' + APP.curIcon(c) + '</i>' + esc(name) + '</span><span class="dim">' + int(walletGet(c) || 0) + ' held</span></div>' + nextRow(row) : '';
    }).join('') || '<p class="small dim" style="margin:6px 0 0">Nothing here helps your goal right now.</p>';
    return bnSec('refinery', 'Refinery', APP.icon('ingot'), '', body);
  }
  function renderPlan() {
    const r = res('rank');
    let buy;
    if (r) {
      const lists = buyNextRefinery() + buyNextSection('training', 'Training', APP.icon('training'), 'coins') + buyNextSection('snow', 'Snowflakes', APP.icon('snow'), 'snow');
      buy = '<div class="panel o4"><h2>Upgrade Priority' + hlp('priority') + (Object.values(S.ui.prio || {}).some(p => p.redo) && planComing() ? UPD : '') + '</h2>' + lists + '</div>';
    } else buy = '<div class="panel o4"><span class="busy"></span>Ranking upgrades…</div>';
    const err = R.error ? '<div class="panel bad" style="margin-bottom:16px">' + esc(R.error) + '</div>' : '';
    main.innerHTML = err + wavePrompt().replace('o0', '') + heldStrip(ALL_KEYS(), 'Resources held') + '<div class="plan"><div class="ptop">' + goalPicker().replace('<div class="panel">', '<div class="panel o1">') + runPanel().replace('<div class="panel">', '<div class="panel o2">') + '</div>' +   // goal and run type share a row, so they're the same height
      '<div class="pc">' + forecastCard().replace('<div class="panel goal">', '<div class="panel goal o3">') + stuckCard(res('mc'), 'o5') + '</div><div class="pc">' + buy + '</div></div>';
    drawForecast();
  }

  // ---------- fight tab
  // Live and offline run ends as one weighted sample (weight = share of the day played live / offline).
  function runMix(mc) {
    const share = Math.min(1, Math.max(0, (+S.settings.liveHours || 0) / 24)), pts = [];
    if (share > 0) mc.live.ends.forEach(v => pts.push([v, share / mc.live.ends.length]));
    if (share < 1) mc.off.ends.forEach(v => pts.push([v, (1 - share) / mc.off.ends.length]));
    pts.sort((a, b) => a[0] - b[0]);
    const tot = pts.reduce((a, p) => a + p[1], 0); let c = 0; const qs = {};
    const FR = [['p3', 0.03], ['p5', 0.05], ['p10', 0.1], ['p20', 0.2], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p80', 0.8], ['p90', 0.9], ['p95', 0.95], ['p97', 0.97]];
    for (const [v, w] of pts) { c += w; for (const [k, f] of FR) if (qs[k] == null && c / tot >= f) qs[k] = v; }
    const mean = pts.reduce((a, p) => a + p[0] * p[1], 0) / tot, sd = Math.sqrt(pts.reduce((a, p) => a + (p[0] - mean) * (p[0] - mean) * p[1], 0) / tot);
    return Object.assign({ pts, tot, min: pts[0][0], max: pts[pts.length - 1][0], mean, sd, parts: (share > 0) + (share < 1) }, qs);
  }
  // Wave Reach: the best wave of 24, 48 and 72 h of play (Playstyle hours, offline up to its limit) with the build
  // unchanged, from many simulated spans (EP.bestOfDays).
  const SPANS = 10000;
  // The 24 h span is the second bar; Wave Reach details adds 48 and 72 h as rows.
  const REACH_H = [24, 48, 72];
  // Single runs (the Single run bar, the Stuck? card, typical run end on the Plan tab): live and offline run ends weighted by
  // Playstyle hours (runMix), from the background runs once they're done, so all three show the same typical wave
  function oneRun(mc) {
    const big = deepOf(mc.key), src = big || mc, key = S.settings.liveHours, m = oneRun.m; if (m && m.src === src && m.key === key) return m.r;
    const ex = h => { const a = []; h.forEach(([w, c]) => { while (c--) a.push(w); }); return a; };
    const r = runMix(big ? { live: { ends: ex(big.live) }, off: { ends: ex(big.off) } } : mc);
    oneRun.m = { src, key, r }; return r;
  }
  function reachSpans(mc) {
    const st = S.settings, share = Math.min(1, Math.max(0, (+st.liveHours || 0) / 24)), big = deepOf(mc.key), src = big || mc;
    const offH = 24 * (1 - share) * EP.offlineFactor({ share, checkInH: +st.checkInH || 6, awayH: st.awayH == null ? APP.DAY_AWAY : +st.awayH, offlineCapH: st.founder ? 24 : 12 });
    const key = share + '|' + offH, m = reachSpans.m; if (m && m.src === src && m.key === key) return m.r;
    const ends = h => { const a = []; h.forEach(([w, c]) => { while (c--) a.push(w); }); return a.sort((x, y) => x - y); };
    const L = big ? { ends: ends(big.live), sec: big.liveSec } : { ends: mc.live.ends, sec: mc.liveTime.mean }, O = big ? { ends: ends(big.off), sec: big.offSec } : { ends: mc.off.ends, sec: mc.offSec };
    const b = EP.bestOfDays(L, O, { liveH: share * 24, offH, days: 3, spans: SPANS, seed: 7 });
    const one = a => {
      const q = f => a[Math.min(SPANS - 1, Math.floor(f * SPANS))], mean = a.reduce((x, y) => x + y, 0) / SPANS, n = new Map(); a.forEach(v => n.set(v, (n.get(v) || 0) + 1));
      return { pts: [...n], tot: SPANS, mean, sd: Math.sqrt(a.reduce((x, y) => x + (y - mean) * (y - mean), 0) / SPANS), max: a[SPANS - 1],
        p3: q(0.03), p5: q(0.05), p20: q(0.2), p25: q(0.25), p50: q(0.5), p75: q(0.75), p80: q(0.8), p95: q(0.95), p97: q(0.97) };
    };
    const half = EP.bestOfDays(L, O, { liveH: share * 12, offH: offH / 2, days: 1, spans: SPANS, seed: 7 });   // 12 h: half a day of the same mix
    const modes = (share > 0) + (share < 1), over = (a, w) => a.reduce((n, v) => n + (v > w), 0) / SPANS;
    const r = { d: b.best.map(one), runs: k => b.runsDay * k, modes, sims: (big || mc).n * modes, done: !!big, beat: w => [over(half.best[0], w), over(b.best[0], w)] };
    reachSpans.m = { src, key, r }; return r;
  }
  const aboutRuns = n => { const v = n < 100 ? Math.round(n) : n < 1000 ? Math.round(n / 10) * 10 : Math.round(n / 100) * 100; return int(v) + ' run' + (v === 1 ? '' : 's'); };
  // New Best % sub-card: the chance to beat your best wave in 12 and in 24 h of play with this build (same stretches as the bar).
  function newBestCard(sp) {
    const pc = v => v >= 0.995 ? '>99%' : v < 0.01 ? '<1%' : Math.round(v * 100) + '%', b = sp.beat(S.save.bestWave || 1);
    return '<div class="rtc nbc"><p class="rth">New Best %' + hlp('newBest') + '</p>' + ['12h', '24h'].map((h, i) => '<div class="rtr"><span>' + h + '</span><b>' + pc(b[i]) + '</b></div>').join('') + '</div>';
  }
  // Says which estimate the bar shows: the plan's own runs first (quick), then the many more from the background worker (askDeep).
  const deepSay = modes => 'Simulating ' + int(deepN * modes) + ' more runs in the background… <b>' + deepPct + '%</b>';
  function estNote(mc, sp) {
    if (sp.done) return '<p class="est ok">✓ <b>Full estimate</b> from ' + int(sp.sims) + ' simulated runs.</p>';
    const first = '<p><b>Quick estimate</b> from the first ' + int(sp.sims) + ' simulated runs. ';
    if (deepBad === mc.key) return '<div class="est">' + first + 'The longer simulation stopped early. Reload the page to try again.</p></div>';
    if (planNow().keys.mc !== mc.key) return '<div class="est">' + first + 'Your build has changed since, so it will be worked out again.</p></div>';
    const on = deepKey === mc.key; if (!on) { deepPct = 0; deepN = DEEP_N; }
    return '<div class="est run">' + first + 'The range can still change, mostly at its ends.</p><p class="estp"><span class="busy"></span><span data-modes="' + sp.modes + '">' + deepSay(sp.modes) + '</span></p>' +
      '<div class="estb" role="progressbar" aria-label="Longer simulation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + deepPct + '"><i style="width:' + deepPct + '%"></i></div><p class="small dim">The range updates by itself when they\'re done. You can keep using the planner.</p></div>';
  }
  // Average live run length. The simulated pace matched recorded live runs within about 5% from W1 to W405 (test/validate.js
  // sections 7, 11, 18) and a second simulator within 3% up to about W1300.
  function runTimeLine(mc) {
    const t = mc.liveTime; if (!t || !(t.mean > 0) || (+S.settings.liveHours || 0) <= 0) return '';
    const m = s => { const v = s / 60; return v < 1 ? '<1 min' : v < 90 ? Math.round(v) + ' min' : (v / 60).toFixed(1) + ' h'; };
    return '<div class="rtc"><p class="rth">Live run time' + hlp('runTime') + '</p><div class="rtr"><span>Average</span><b>' + m(t.mean) + '</b></div>' +
      '<div class="rtr"><span>Typical</span><b>' + (t.p10 >= 60 && t.p90 < 5400 ? Math.round(t.p10 / 60) : m(t.p10)) + '–' + m(t.p90) + '</b></div>' + '</div>';
  }
  // Recent runs entered by the player, checked against the simulated spread: is a bad streak just luck?
  function buildSig() { const p = EP.panel(EP.computeStats(S.save)); return [S.save.run, p.maxHp, p.atk, p.armor, p.dodge, p.critCh, p.critDmg, p.lsCh, p.lsAmt, p.regen, p.atkTime].join('|'); }
  function myRunsNow() { const r = S.ui.myRuns; return r && r.v && r.v.length && r.sig === buildSig() ? r : null; }
  APP.myRunsNow = myRunsNow;
  APP.restoreRuns = o => { delete S.ui.myRunsDraft; if (o.runs && Array.isArray(o.runs.waves) && o.runs.waves.length) S.ui.myRuns = { v: o.runs.waves.map(Number).filter(v => v >= 1 && v <= 5000).slice(0, 10), at: +o.runs.at || null, sig: buildSig() }; else delete S.ui.myRuns; };
  // Share of random sets of the same size, drawn from the weighted live/offline mix (runMix pts), whose average is at or
  // below / at or above the player's.
  function streakOdds(pts, waves) {
    const k = waves.length, m = waves.reduce((a, b) => a + b, 0) / k, N = 4000; let lo = 0, hi = 0, x = 12345;
    const cum = []; let c = 0; for (const [, wt] of pts) cum.push(c += wt);
    const pick = u => { let a = 0, b = cum.length - 1; u *= c; while (a < b) { const h = (a + b) >> 1; if (cum[h] < u) a = h + 1; else b = h; } return pts[a][0]; };
    const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x80000000; };   // fixed seed: same answer every render
    for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < k; j++) s += pick(rnd()); s /= k; if (s <= m) lo++; if (s >= m) hi++; }
    return { m, low: lo / N, high: hi / N };
  }
  // 'Stuck? Check your last runs' card (Stats tab under Wave Reach, Plan tab under the forecast). Runs are kept only while the
  // build is unchanged (stats signature) and go into both codes (APP.shareCode, APP.exportCode) as runs: { waves, at }.
  // Compared with the same live/offline mix as Min/Max Wave Reach, so 'typical' matches that card.
  function stuckCard(mc, cls) {
    const r = S.ui.myRuns || {}, stale = r.v && r.v.length && r.sig !== buildSig();
    const w = r.v && r.v.length && !stale ? r.v : [];
    const draft = S.ui.myRunsDraft != null ? S.ui.myRunsDraft : w.join(', ');
    let h = '<div class="panel stuck' + (cls ? ' ' + cls : '') + '"><h2>Stuck? Check your last runs' + hlp('stuck') + '</h2>' +
      '<form class="mrf" data-myrunsform="1" autocomplete="off"><input type="text" inputmode="text" autocapitalize="off" spellcheck="false" autocomplete="off" enterkeyhint="go" data-myruns="1" placeholder="e.g. 372, 390, 355" value="' + esc(draft) + '" aria-label="Waves your last runs ended at, separated by commas">' +
      '<div class="mrb"><button class="btn" type="submit">Check</button>' + (w.length || draft ? '<button class="btn sec2" type="button" data-act="myRunsClear">Clear</button>' : '') + '</div></form>';
    if (stale) h += '<p class="small dim">Your stats changed since you entered runs, so they were cleared. Enter runs from your current build.</p>';
    if (w.length && !mc) h += '<p><span class="busy"></span>Simulating runs…</p>';
    else if (w.length) {
      const q = oneRun(mc), typ = q.p50, o = streakOdds(q.pts, w), avg = Math.round(o.m), n = w.length;
      let c = 'ok', msg;
      if (n < 3) { c = ''; msg = 'Your runs average W' + avg + '; a typical run with this build ends at W' + typ + '. Enter at least 3 runs for a verdict.'; }
      else if (o.low < 0.02) { c = 'bad'; msg = '<b>Lower than bad luck explains.</b> Fewer than 1 in 50 sets of ' + n + ' runs average W' + avg + ' or less with this build (typical run W' + typ + '). Check that Your Stats on the Stats tab matches the in-game stats panel. If it does, submit your build code on the Feedback tab for developer review.'; }
      else if (o.low < 0.1) { c = 'warn'; msg = '<b>An unlucky streak.</b> About 1 in ' + Math.round(1 / o.low) + ' sets of ' + n + ' runs end this low with this build. Your typical run is W' + typ + ', and later runs should land closer to it.'; }
      else if (o.high < 0.02) { c = 'warn'; msg = '<b>Better than the model expects</b> (typical run W' + typ + '). Submit your build code on the Feedback tab for developer review.'; }
      else msg = '<b>Normal luck for this build.</b> Your runs average W' + avg + '; a typical run ends at W' + typ + '. A new best needs a lucky run: only 1 in 20 ends above W' + q.p95 + '.';
      h += '<p class="mrv ' + c + '">' + msg + '</p>';
    }
    return h + '</div>';
  }
  function submitMyRuns(form) {
    const r = S.ui.myRuns = Object.assign({ v: [] }, S.ui.myRuns || {}); delete r.mode;
    const inp = form.querySelector('[data-myruns]');
    r.v = (String(inp.value).match(/\d+/g) || []).map(Number).filter(v => v >= 1 && v <= 5000).slice(0, 10);
    r.sig = buildSig(); r.at = Date.now(); delete S.ui.myRunsDraft;
    if (document.activeElement === inp) inp.blur();   // closes the phone keyboard so the answer is in view
    APP.store(S); render();
  }
  const RR_TIP = 'Hover, tap or slide along the bar to see how likely each wave is.';
  // Blocks on the Wave Reach bar: fewer as the screen narrows, so each stays about 18-20 px wide to hover or tap
  const reachBlocks = () => { const w = window.innerWidth; return w < 420 ? 16 : w < 600 ? 20 : w < 900 ? 24 : 40; };
  // Settings → Appearance → Wave Reach details: spread of a single run, odds of the next reward in 24 h, then the best wave of 48 and 72 h as rows.
  function reachDetail(one, sp) {
    if (!S.settings.reachDetail) return '';
    const q = sp.d[0], run = S.save.run, best = S.save.bestWave || 1, rw = (EP.data.rewards[run] || []), nx = rw.find(r => r.wave > best);
    const share = w => q.pts.reduce((a, p) => a + (p[0] >= w ? p[1] : 0), 0) / q.tot;
    const pc = v => v >= 0.995 ? '>99%' : v < 0.001 ? '<0.1%' : v < 0.01 ? (v * 100).toFixed(1) + '%' : Math.round(v * 100) + '%';
    const next = nx ? '<div><b>' + pc(share(nx.wave)) + '</b><span>reach W' + nx.wave + ' (next reward) in 24h</span></div>'
      : '<div><b>✓</b><span>' + (run === 'normal' ? 'all normal-run rewards' : 'all rewards earned') + '</span></div>';
    const row = h => { const d = sp.d[REACH_H.indexOf(h)];
      return '<div class="rrrow"><div class="rrn"><b>Best wave in ' + h + 'h</b><span>About ' + aboutRuns(sp.runs(h / 24)) + '</span></div>' +
        [['Min', 'W' + d.p3], ['Typical', 'W' + d.p50], ['Max', 'W' + d.p97], ['Most likely', d.p20 === d.p80 ? 'W' + d.p20 : 'W' + d.p20 + '–W' + d.p80]].map(x => '<div class="rrv"><span>' + x[0] + '</span><b>' + x[1] + '</b></div>').join('') + '</div>'; };
    return secLab('Details' + hlp('reachDetail')) + '<div class="kv rrdet">' +
      '<div><b>±' + Math.round(one.sd) + '</b><span>standard deviation, single run</span></div>' +
      '<div><b>W' + one.p25 + '–W' + one.p75 + '</b><span>interquartile range, single run</span></div>' + next + '</div><div class="rrrows">' + [48, 72].map(row).join('') + '</div>';
  }
  // One Wave Reach bar. Shown range: 3rd to 97th percentile (the rarest 1 in 33 at each end is left off). One block per wave
  // when the range is short, else up to 40 equal blocks. Colour by where a block sits among all ends, not by how tall it is:
  // green = middle 60% (p20-p80), yellow = p5-p20 and p80-p95, red = the thin ends p3-p5 and p95-p97.
  // o: { key: data-rr name, one: single runs (else bests of a span), label: start of the screen reader name }
  function reachBar(q, o) {
    const best = S.save.bestWave || 1, stretched = best > q.p97 && best <= q.max;   // a rare best still gets its place on the bar
    const lo = q.p3, hi = stretched ? best : Math.max(q.p97, q.p3), span = hi - lo + 1, nb = Math.min(reachBlocks(), span), bw = span / nb;
    const tot = q.pts.reduce((a, p) => a + p[1], 0);
    const shareBelow = v => q.pts.reduce((a, p) => a + (p[0] < v ? p[1] : 0), 0) / tot;
    const cnt = new Array(nb).fill(0); q.pts.forEach(([v, wt]) => { if (v >= lo && v <= hi) cnt[Math.min(nb - 1, Math.floor((v - lo) / bw))] += wt / tot; });
    const cls = cnt.map((c, i) => { const w0 = lo + i * bw, mid = shareBelow(w0) + c / 2;
      return mid < 0.05 || mid > 0.95 ? 'r' : mid < 0.2 || mid > 0.8 ? 'y' : 'g'; });
    const pos = v => Math.max(0, Math.min(100, (v - lo + 0.5) / span * 100));
    const pin = (v, row, cl, text) => { const x = pos(v), al = x > 72 ? 'r' : x < 28 ? 'l' : 'c';
      return '<span class="pin ' + cl + ' ' + al + '" style="left:' + x + '%;--row:' + row + '"><span>' + text + '</span></span>'; };
    const big = nb === span && nb <= 12;   // short range: each block names its wave and share
    const pct = c => (c * 100 < 1 && c ? '<1' : Math.round(c * 100)) + '%';
    const blocks = cnt.map((c, i) => { const w0 = Math.round(lo + i * bw), w1 = Math.round(lo + (i + 1) * bw) - 1;
      const lower = shareBelow(w0), t = 'W' + w0 + (w1 > w0 ? '–W' + w1 : '') + ': ' + (c * 100 < 0.1 && c ? '<0.1' : (c * 100).toFixed(1)) + '% chance ' + (o.one ? 'a run ends here' : 'your best lands here') + ' · ' + Math.round(lower * 100) + '% lower';
      return '<i class="' + cls[i] + '" data-t="' + esc(t) + '">' + (big ? 'W' + w0 + ' · ' + pct(c) : '') + '</i>'; }).join('');
    const bestTxt = (best < lo ? '← ' : '') + 'Your best W' + best + (best > hi ? ' →' : '');   // arrow: it lies past that end of the bar
    // range ends sit on the bar row (beside it on wide screens, under its ends on phones); the bar reads out each block
    // on hover, tap, or a slide along it (rrAt)
    const html = '<div class="rrbar"><span class="rre lo" title="Lowest wave on the bar">W' + lo + '</span>' +
      '<div class="strip' + (big ? ' big' : '') + '" data-rr="' + o.key + '" tabindex="0" role="slider" aria-valuemin="1" aria-valuemax="' + nb + '" aria-valuenow="1" aria-valuetext="' + esc(RR_TIP) + '" aria-label="' + o.label + ' between W' + lo + ' and W' + hi + ', most likely between W' + q.p20 + ' and W' + q.p80 + ', typical W' + q.p50 + '. Arrow keys step through the blocks.">' + blocks + '</div>' +
      '<span class="rre hi" title="Highest wave on the bar">W' + hi + '</span>' +
      '<div class="pins">' + pin(q.p50, 0, 'avg', 'Typical W' + q.p50) + pin(Math.min(Math.max(best, lo), hi), 1, 'best', bestTxt) + '</div></div>';
    return { html, stretched };
  }
  function renderFight() {
    const st = EP.computeStats(S.save), pn = EP.panel(st), mc = res('mc'), rk = res('rank'), d = EP.data;
    const L = (a, b) => '<div class="l"><span>' + a + '</span><b>' + b + '</b></div>';
    const stats = '<div class="stats"><div class="hp">Health ' + int(pn.maxHp) + '</div>' + L('Attack Damage', int(pn.atk)) + L('Armor', pn.armor) + L('Accuracy', '+' + pn.acc + '%') +
      L('Dodge', pn.dodge.toFixed(2) + '%') + L('Crit Chance', pn.critCh + '%') + L('Crit Damage', pn.critDmg.toFixed(2) + 'x') + L('Lifesteal Ch.', pn.lsCh + '%') + L('Lifesteal Amt.', pn.lsAmt + '%') +
      L('Health Regen', pn.regen + '/s') + L('Attack Time', pn.atkTime.toFixed(2) + 's') +
      (st.eventSpeed !== 1 ? '<div class="l spd"><span>Event Speed (corrupted)</span><b>' + st.eventSpeed + 'x</b></div>' : '') +
      '<div class="res">Resources</div>' + L('Spawn Time', pn.spawnTime.toFixed(1) + 's') + L('Max On Field', pn.maxField) +
      L('Tap Damage', int(pn.tap)) + L('Auto Mine', pn.autoMine.toFixed(2) + '%') + L('Golden Chance', pn.golden + '%') + L('Golden Multi', pn.goldMult + 'x') + L('Coin Bonus', int(pn.coinBonus) + '%') + '</div>';
    const you = '<div class="panel f1"><h2>Your Stats</h2>' + stats + '</div>';
    // enemy stats at a chosen wave
    const w = Math.max(1, Math.round(+S.ui.enemyWave || S.save.bestWave || 1)), em = st.enemy;
    const list = d.enemies.regular.concat([d.enemies.boss]).map(e => ({ def: e, x: EP.enemyAt(e, w, S.save.run, em) }));
    const hasDeb = !!(em.atk || em.armor || em.critDmg || em.atkTime);
    const sg = (v, u) => (v > 0 ? '+' : '') + (+v.toFixed(2)) + (u || '');
    const rows = [
      ['Health', x => fmt(x.hp), ''],
      ['Attack Damage', x => fmt(x.atk), em.atk ? sg(em.atk) : ''],
      ['Armor', x => int(x.armor), em.armor ? sg(em.armor) : ''],
      ['Accuracy', x => x.acc + '%', ''],
      ['Dodge', x => x.dodge + '%', ''],
      ['Crit Chance', x => x.critCh + '%', ''],
      ['Crit Damage', x => (+x.critDmg.toFixed(2)) + 'x', em.critDmg ? sg(em.critDmg, 'x') : ''],
      ['Attack Time', x => (+x.atkTime.toFixed(2)) + 's', em.atkTime ? sg(em.atkTime, 's') : ''],
      ['Health Regen', x => x.regen ? fmt(x.regen) + '/s' : '—', ''],
      ['Special', x => x.boss ? 'Boss' : '—', ''],
      ['Coins Dropped', x => fmt(EP.coinsFor(x, st.player.coinBonus)), '']
    ];
    const enemy = '<div class="panel f2"><div class="ehd"><h2 style="margin:0">Enemy Stats</h2><label for="e-wave" class="small mute">at wave <input id="e-wave" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="1" data-ui="enemyWave" value="' + w + '"></label></div>' +
      '<div class="scroll"><table class="etab"><thead><tr><th>Stat</th>' + (hasDeb ? '<th class="deb">Your debuffs</th>' : '') + list.map(o => '<th>' + esc(o.def.name) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(([lab, f, deb]) => '<tr><th scope="row">' + lab + '</th>' + (hasDeb ? '<td class="deb">' + (deb || '') + '</td>' : '') + list.map(o => '<td>' + esc(f(o.x)) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>' + (!d.core.enrage ? '' : '<p class="small mute">Any enemy enrages ' + Math.round(d.core.enrage.afterSec / st.eventSpeed) + ' seconds into a fight. Its attack then grows by ' + Math.round(d.core.enrage.atkPctPerSec * st.eventSpeed) + '% of its normal attack every second.</p>') + '</div>';
    // Wave reach, with this build unchanged: where a single run ends (oneRun), then the best wave of 24 h of play (reachSpans)
    let reach = '<div class="panel f3"><h2>Min/Max Wave Reach' + hlp('reach') + '</h2>' + expNote();
    const sp = mc ? reachSpans(mc) : null, q = sp && sp.d[0];
    if (q) {
      const one = oneRun(mc), a = reachBar(one, { key: 'one', one: true, label: 'Wave Reach: a single run ends' }), b = reachBar(q, { key: 'day', label: 'Wave Reach: best wave in 24 hours' });
      const sec = (title, desc, bar) => '<div class="rr rrs"><p class="sch">' + title + '</p><p class="rrd">' + desc + '</p>' + bar.html + '<p class="rrtip">' + RR_TIP + '</p>' +
        (bar.stretched ? '<p class="small dim rrx">This bar is stretched to reach your best wave.</p>' : '') + '</div>';
      reach += estNote(mc, sp) +
        sec('Single run', 'Where <b>one run</b> can end if your build stays the same. Your best wave comes from many runs, so it usually sits toward the high end.', a) +
        sec('Best wave in 24h', 'Your best wave from <b>24 hours</b> of play if your build stays the same: up to about <b>' + aboutRuns(sp.runs(1)) + '</b> with your Playstyle.', b) +
        '<div class="rrfoot"><div class="rrl"><div class="legend"><span><i class="g"></i>Most likely (middle 60%)</span><span><i class="y"></i>Possible (next 30%)</span><span><i class="r"></i>Rare' + (a.stretched || b.stretched ? '' : ' (about 1 in 25)') + '</span></div>' +
        '</div><div class="rtcs">' + newBestCard(sp) + runTimeLine(mc) + '</div></div>' + reachDetail(one, sp);
    } else reach += '<p><span class="busy"></span>Simulating runs…</p>';
    reach += '</div>';
    main.innerHTML = '<div class="fight">' + you + enemy + reach + stuckCard(mc, 'f3') + '<div class="f4">' + refineryStatCard(rk) + '<div class="f4c">' + trainingStatCard(rk) + giftStatCard() + '</div>' + snowStatCard(rk) + '</div></div>';
    if (APP.rrRestore) APP.rrRestore();   // keep a picked bar block through redraws
    askDeep(mc);
  }

  // ---------- upgrade rows (refinery, gems, snowflakes)
  // Buy marks for one currency from what you hold: { id: {buy: n} | {pre: n} | {save: waitH} }
  function sectionMarks(cur) {
    const rk = res('rank'); if (!rk) return {};
    const list = cur === 'gemBars' ? gemList() : (rk.byCur[cur] || []);
    const p = EP.buyPlan(list, walletGet(cur) || 0, incomeOf(cur), S.settings.checkInH, EP.leftoverOk(S.save, S.settings, cur)), m = {};
    p.buy.forEach((x, i) => { m[x.id] = { buy: i + 1, cost: x.cost }; x.steps.slice(0, -1).forEach(s => { if (!m[s.id]) m[s.id] = { pre: i + 1 }; }); });
    if (p.saving && !m[p.saving.id]) m[p.saving.id] = { save: p.saving.waitH, cost: p.saving.cost };
    m._plan = p; return m;
  }
  // One upgrade row: icon, name with buy badge, current total and next cost, rank stepper.
  function upRow(id, marks) {
    marks = marks || {};
    const it = EP.items[id], def = it.def, run = S.save.run, isBuddy = it.kind === 'buddy';
    const max = isBuddy ? def.max : EP.maxRank(def, run), r = EP.rankOf(S.save, id);
    const corrOnly = Array.isArray(def.max) && def.max[0] === 0;
    const cost = isBuddy ? (r ? null : def.unlock) : (r < max ? EP.itemCost(id, r + 1, S.save.run) : null);
    const cur = EP.currencyOf(id);
    const prev = chainPrev(id), chainLock = !!prev && EP.rankOf(S.save, prev) < 1;
    const lines = isBuddy ? effLines(def, Math.max(1, r), run) : effLines(def, Math.max(r, 0), run);
    const snowNow = it.kind === 'snowPassive' ? (r ? 'Now +' + (+(def.per * r).toFixed(2)) + (/x$/.test(def.name) ? 'x' : '%') : 'Not bought') : it.kind === 'snowActive' ? (r ? 'Owned' : 'Not bought') : null;
    const now = snowNow != null ? snowNow : def.autoCraft ? (r ? 'Owned' : 'Not owned') : isBuddy ? (r ? 'Level ' + Math.floor(r) + ': ' + lines.join(', ') : 'Not unlocked') : (r ? 'Now ' + lines.join(', ').replace(/^(.*?) ([+\-0-9])/, '$2') : 'Not bought');
    // rows only record ranks; what to buy lives in Upgrade Priority, whose number a row carries when it is in that list
    const pn = marks.prio && marks.prio[id];
    const locked = chainLock && r < 1;
    let line;
    if (locked) line = '<span class="lk" title="Unlocks after 1 rank of ' + esc(EP.items[prev].def.name) + '">' + APP.icon('lock') + 'Locked</span>';
    else if (cost == null) line = '<span>' + esc(now) + '</span>' + (isBuddy ? '<span>Levels up from ' + (def.levelsOn === 'kills' ? 'kills' : 'mined nodes') + '</span>' : '<span class="mx">✓ Maxed</span>');
    else line = '<span>' + esc(now) + ' · ' + (isBuddy ? 'Unlock ' : 'Next rank ') + fmt(cost) + ' ' + esc(curName(cur).toLowerCase()) + '</span>';
    const name = def.name, full = r >= max, part = r > 0 && !full;
    return '<div class="ur' + (corrOnly ? ' cor' : '') + (locked ? ' lkd' : '') + (full ? ' full' : '') + (part ? ' pt' : '') + '"' + (part ? ' style="--p:' + Math.round(r / max * 100) + '%"' : '') + '>' +
      '<div class="uic">' + APP.iconFor(id) + (chainLock ? '<span class="lkb">' + APP.icon('lock') + '</span>' : '') + '</div>' +
      '<div class="ub"><div class="ut">' + (pn ? '<span class="pn" title="Number ' + pn + ' in Upgrade Priority">' + pn + '</span>' : '') + '<b>' + esc(name) + '</b>' + (corrOnly ? '<span class="bdg cor">Corrupted</span>' : '') + (def.keptOnCorruption && S.save.run !== 'corrupted' ? '<span class="bdg keep">Kept after corrupting</span>' : '') + '</div><div class="us">' + line + '</div>' + (part ? '<div class="upr" aria-hidden="true"><i></i></div>' : '') + '</div>' +
      '<div class="ust"><button data-act="dec" data-id="' + id + '" aria-label="Lower ' + esc(name) + '">−</button>' +
      '<input type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="0" max="' + max + '" id="rk-' + id + '" data-rank="' + id + '" value="' + Math.floor(r) + '" aria-label="' + esc(name) + (isBuddy ? ' level' : ' rank') + '"><span>/' + max + '</span>' +
      '<button class="p" data-act="inc" data-id="' + id + '" aria-label="Raise ' + esc(name) + '"' + (full ? ' disabled' : '') + '>+</button></div></div>';
  }
  // A card per upgrade section: header with icon, title, what you hold and the buy summary; collapsible.
  // Priority numbers: each upgrade's first place in the Upgrade Priority list for these currencies.
  function prioMap(cs) {
    const m = {}; if (!res('rank')) return m;
    nextList(cs, 10).forEach((o, i) => { if (m[o.x.id] == null) m[o.x.id] = i + 1; });
    return m;
  }
  // A card per upgrade section: header with icon, title, what you hold and how many of its upgrades are in your priority list; collapsible.
  function upCard(id, icon, title, items, opts) {
    opts = opts || {};
    S.ui.secOpen = S.ui.secOpen || {};
    // opts.maxedCollapse: once every upgrade in it is maxed, the card starts closed and says Maxed instead of what you hold
    // (its open state is remembered separately, so a card you had open before maxing it still closes)
    const maxed = opts.maxedCollapse && items.length && items.every(u => EP.rankOf(S.save, u.id) >= EP.itemMax(S.save, u.id));
    const key = maxed ? id + ':max' : id;
    const open = S.ui.secOpen[key] != null ? S.ui.secOpen[key] : !opts.lockW && !maxed;
    const prio = opts.prio || {}, inList = items.filter(u => prio[u.id]).length;
    let sum = '';
    if (opts.lockW) sum = '<span class="lockw">' + APP.icon('lock') + 'Unlocks at W' + opts.lockW + '</span>';
    else if (maxed) sum = '<span class="mxd">✓ Maxed</span>';
    const pl = inList && !opts.lockW ? inList + ' in your priority list' : '';
    const held = opts.cur && !maxed ? '<span class="hd2">' + (opts.noHeld ? pl : int(walletGet(opts.cur) || 0) + ' held' + (pl ? ' · ' + pl : '')) + '</span>' : '';
    return '<details class="ucard' + (opts.tier ? ' tc-' + opts.tier : '') + (maxed ? ' umx' : '') + '" data-sec="' + key + '"' + (open ? ' open' : '') + '><summary><i>' + icon + '</i><span class="tt">' + esc(title) + (opts.help ? hlp(opts.help) : '') + '</span><span class="hs">' + held + sum + '</span></summary>' +
      '<div class="ubd">' + (opts.top || '') + items.map(u => upRow(u.id, { prio })).join('') + (opts.bottom || '') + '</div></details>';
  }
  // Ore or bars entered for a tier the best wave hasn't reached: offer to raise the best wave.
  function wavePrompt() {
    const best = S.save.bestWave || 1, run = S.save.run;
    const hits = EP.data.refining.tiers.filter(t => t.nodeHp && (!t.corruptOnly || run === 'corrupted') && best < t.unlockWave && (walletGet('ore_' + t.id) > 0 || walletGet(t.id) > 0));
    if (!hits.length) return '';
    const need = Math.max(...hits.map(t => t.unlockWave));
    return '<div class="panel prompt o0"><h2>Best wave looks too low</h2><p class="small" style="margin-top:0">You have ' + hits.map(t => esc(t.bar)).join(' and ') + ' ore or bars, which only drop from W' +
      hits.map(t => t.unlockWave).join(' / W') + ', but your best wave is W' + best + '. Update your best wave?</p>' +
      '<div class="act" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label for="pw-best" class="small mute">Best wave <input id="pw-best" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="' + need + '" value="' + need + '" class="sel" style="width:7em"></label>' +
      '<button class="btn" data-act="setBest">Update best wave</button></div></div>';
  }
  // Gem bars still needed for the Gems setting, recomputed from current ranks. In a normal run with a corrupted goal,
  // upgrades bought after corrupting count too: gem bars and gem upgrades carry over, so they can be crafted beforehand.
  function gemNeed() {
    const mode = S.settings.gems, gs = APP.goalSpec(S);
    if (mode === 'none') return { status: 'off' };
    if (mode === 'min' && gs.highest) return { status: 'bars' };
    const later = S.save.run === 'normal' && gs.run === 'corrupted';
    if (mode === 'all') {
      const now = EP.gemsToMaxAll(S.save).bars, all = later ? EP.gemsToMaxAll(S.save, 'corrupted').bars : now;
      return { status: 'ok', head: 'Buy every gem upgrade', needBars: all, laterBars: all - now, list: [] };
    }
    const f = res('forecast'), g = res('gems'), head = mode === 'custom' ? 'Spend up to ' + int(+S.settings.gemCustom || 0) + ' gems' : gs.max ? 'Spend the minimum for ' + (f && f.result.target ? 'the ' + wTxt(f.result.target) + ' reward' : 'the top reward') : 'Spend the minimum for your goal';
    if (!f || !g || !g.result) return { status: 'wait', head };
    if (mode === 'min' && g.result.gems === null) return { status: g.result.truncated ? 'cut' : 'impossible', head };
    if (mode === 'min' && g.result.gems === 0) return { status: 'zero', head };
    const ca = f.result.corruptedAt, target = {}, after = {}, order = [];   // after: the first rank bought after corrupting, which can cost more there
    f.result.gemBuys.forEach(x => { if (!(x.id in target)) order.push(x.id); target[x.id] = Math.max(target[x.id] || 0, x.to); if (ca != null && x.h >= ca) after[x.id] = Math.min(after[x.id] || Infinity, x.to); });
    let needBars = 0, laterBars = 0; const list = [];
    order.forEach(id => { const r = EP.rankOf(S.save, id), t = Math.max(r, target[id]), def = EP.items[id].def, cut = after[id] ? Math.min(t, Math.max(r, after[id] - 1)) : t, c = EP.costRange(def, r, cut, S.save.run) + EP.costRange(def, cut, t, 'corrupted'); needBars += c; if (after[id]) laterBars += c; if (r < t) list.push({ id, r, t, later: !!after[id] }); });
    return { status: 'ok', head, needBars, laterBars, list };
  }
  function gemPlanBox() {
    const n = gemNeed(), per = EP.data.gems.gemsPerBar, held = (S.wallet.gems || 0) + (S.wallet.bars.gem || 0) * per;
    if (n.status === 'bars') return '<div class="gplan"><b>Spend the gem bars you hold</b><p>' + (S.wallet.bars.gem ? 'Your ' + int(S.wallet.bars.gem) + ' gem bars go on the gem upgrades in Upgrade Priority. Minimum crafts no more gems for your highest wave.' : 'You hold no gem bars. Minimum crafts no more gems for your highest wave, so no gem upgrades are planned.') + '</p></div>';
    if (n.status === 'wait') return '<div class="gplan"><b>' + n.head + '</b><p><span class="busy"></span>Working out the minimum gems…</p></div>';
    if (n.status === 'cut') return '<div class="gplan"><b>' + n.head + '</b><p>The gem check took too long to finish.</p></div>';
    if (n.status === 'impossible') return '<div class="gplan"><b>' + n.head + '</b><p>Even every gem upgrade would not reach ' + (S.settings.goal === 'max' ? 'another reward' : 'your goal') + ' in time.</p></div>';
    if (n.status === 'zero') return '<div class="gplan"><b>' + n.head + '</b><p>No gems needed for your goal: keep your gems.</p></div>';
    const needGems = n.needBars * per, more = Math.max(0, needGems - held);
    const heldTxt = int(S.wallet.gems || 0) + ' gems and ' + int(S.wallet.bars.gem || 0) + ' gem bars';
    let h = '<div class="gplan"><b>' + n.head + '</b><p>' + (n.needBars ? '<b class="goldt">' + int(needGems) + ' gems</b> of gem bar upgrades left (' + int(n.needBars) + ' gem bars). You hold ' + heldTxt +
      (more ? ', so <b class="goldt">' + int(more) + ' more gems</b> are needed.' : ', which covers it.') : 'Nothing left to buy for this plan.') + '</p>';
    if (n.laterBars > 0) h += '<p class="small">Includes ' + int(n.laterBars) + ' gem bars for upgrades you buy after corrupting. Gem bars and gem upgrades carry over, so you can craft these during the normal run.</p>';
    if (n.list.length) h += '<ol class="small">' + n.list.map(x => '<li>' + esc(EP.items[x.id].def.name) + ' ' + x.r + '→' + x.t + (x.later ? ' <span class="dim">after corrupting</span>' : '') + '</li>').join('') + '</ol>';
    return h + '</div>';
  }
  // When auto gem refining is owned: when to switch it off so no extra gems are spent.
  // Switching Auto on fills the queue to the max; bars already queued are assumed to still finish after Auto is switched off.
  function autoGemCallout() {
    if (S.settings.gems === 'none' || !EP.autoCraftOwned(S.save, 'gem')) return '';
    const n = gemNeed(); if (n.status !== 'ok' && n.status !== 'zero') return '';
    const d = EP.data, q = d.refining.queueMax, per = d.gems.gemsPerBar, sec = EP.smeltSeconds(EP.computeStats(S.save), 'gem');
    const heldBars = S.wallet.bars.gem || 0, need = n.status === 'zero' ? 0 : Math.max(0, n.needBars - heldBars);
    const gemsFor = Math.floor((S.wallet.gems || 0) / per);
    let t, body;
    if (need === 0) { t = 'Keep Auto gem refining off'; body = 'Your gem bars already cover ' + (n.status === 'zero' ? 'your goal (it needs no gem upgrades)' : 'the plan') + '. Every extra bar spends ' + per + ' gems you do not need to spend.'; }
    else if (need <= q) { t = 'Queue ' + need + ' gem bar' + (need > 1 ? 's' : '') + ' by hand, leave Auto off'; body = 'You need only ' + need + ' more. Switching Auto on fills the queue to ' + q + ', which would spend ' + int((q - need) * per) + ' extra gems. ' + need + ' bars take ' + fmtH(need * sec / 3600) + '.'; }
    else {
      const stopAfter = need - q;
      t = 'Turn Auto gem refining off after ' + fmtH(stopAfter * sec / 3600);
      body = 'Your plan needs ' + int(need) + ' more gem bars. With Auto on the queue stays full at ' + q + ', so switch Auto off once ' + int(stopAfter) + ' bars have finished (' + fmtH(stopAfter * sec / 3600) + ' at ' + (+sec.toFixed(1)) + ' s per bar). The ' + q + ' bars still queued then finish, for exactly ' + int(need) + '.';
    }
    if (need > gemsFor) body += ' You have gems for ' + int(gemsFor) + ' bars now; Auto stops when gems run out.';
    if (n.laterBars > 0 && need > 0) body += ' This includes ' + int(n.laterBars) + ' bars for after corrupting.';
    return '<div class="callout"><b>' + esc(t) + '</b><p>' + esc(body) + '</p><p class="small dim">Assumes bars already queued still finish after you switch Auto off.</p></div>';
  }
  // Founder: offline progress is capped at 24 h instead of 12 h. A note appears when check-ins are further apart than the cap.
  function founderField(pre) {
    return '<label for="' + pre + '-fd"><span>Founder account' + hlp('founder') + '</span><select id="' + pre + '-fd" data-s="founder"><option value="0"' + (S.settings.founder ? '' : ' selected') + '>No (12 h offline cap)</option><option value="1"' + (S.settings.founder ? ' selected' : '') + '>Yes (24 h offline cap)</option></select></label>';
  }
  function capNote(id) {
    const st = S.settings, cap = st.founder ? 24 : 12, share = Math.min(1, Math.max(0, (+st.liveHours || 0) / 24));
    const k = EP.offlineFactor({ share, checkInH: +st.checkInH || 6, awayH: st.awayH == null ? APP.DAY_AWAY : +st.awayH, offlineCapH: cap });
    return '<p class="small livewarn" id="' + id + '" role="status"' + (k < 0.995 ? '' : ' hidden') + '>Offline progress stops after ' + cap + ' h away, so only ' + Math.round(k * 100) + '% of your time with the game closed counts. The forecast includes this.</p>';
  }
  // Your typical day: a preset sets hours open, check-ins and the longest time away together; Custom shows the three boxes.
  const hrs = v => (+(+v || 0).toFixed(1)) + ' h';
  function dayLine(st) { return 'Open ' + hrs(st.liveHours) + ' a day, check in every ' + hrs(st.checkInH) + ', up to ' + hrs(st.awayH == null ? APP.DAY_AWAY : st.awayH) + ' away at a stretch.'; }
  function dayFields(pre, note) {
    const st = S.settings, cur = APP.DAYS.some(d => d[0] === st.dayPreset) ? st.dayPreset : 'custom';
    const num = (id, key, label, help, min, max) => '<label for="' + pre + '-' + id + '"><span>' + label + hlp(help) + '</span><input id="' + pre + '-' + id + '" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" data-num="1" min="' + min + '" max="' + max + '" step="0.5" data-s="' + key + '" value="' + (st[key] == null ? APP.DAY_AWAY : st[key]) + '"></label>';
    return '<label for="' + pre + '-day"><span>Your typical day' + hlp('day') + '</span><select id="' + pre + '-day" data-s="dayPreset">' +
      APP.DAYS.map(([k, t]) => '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' +
      (cur !== 'custom' ? '<p class="small dim dayln">' + esc(dayLine(st)) + '</p>' :
        num('live', 'liveHours', 'Hours the game is open per day', 'live', 0, 24) + num('chk', 'checkInH', 'Hours between check-ins', 'checkin', 0.5, 24) + num('away', 'awayH', 'Longest time away at once', 'away', 0, 24)) +
      (note === false ? '' : founderField(pre) + capNote(pre + '-capn'));
  }
  const SNOW_PLANS = [['auto', 'Automatic (recommended)'], ['value', 'Fastest to Wave 500'], ['passives', 'Passives first, skip slow payback']];
  function snowSelect(id) {
    const v = SNOW_PLANS.some(p => p[0] === S.settings.snowOrder) ? S.settings.snowOrder : 'auto';
    return '<select id="' + id + '" data-s="snowOrder">' + SNOW_PLANS.map(([k, t]) => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>';
  }
  function gemSelect(id) {
    const g = S.settings.gems, o = (v, t) => '<option value="' + v + '"' + (g === v ? ' selected' : '') + '>' + t + '</option>', hi = !!APP.goalSpec(S).highest;   // no reward to aim Minimum at: only the gem bars held
    return '<label for="' + id + '"><span>Gems' + hlp('gems') + '</span><select id="' + id + '" data-s="gems">' + o('none', 'Don\'t spend gems') + o('min', hi ? 'Minimum (gem bars you hold)' : 'Minimum for the top reward') + o('all', 'All gem upgrades') + o('custom', 'Custom') + '</select></label>';
  }
  // Smelting (Stats tab): time per bar, and per hour once auto refining is bought for that bar.
  // ---------- Stats tab: one card each for Refinery, Training and Snowflakes: income, then levels bought, then what they cost
  // Levels bought and what they cost; levels left and what maxing them would cost (pets: owned, unlock price).
  // A training choice that's taken locks the other; with neither taken, only the cheaper one to max counts.
  function statOf(ids) {
    const o = { n: 0, cost: 0, max: 0, toMax: 0, items: [] };
    const tr = EP.data.training, skip = new Set();
    (tr.choiceGroups || []).forEach(g => { if (!g.some(id => ids.includes(id))) return;
      const taken = g.filter(id => EP.rankOf(S.save, id) > 0);
      if (taken.length) g.filter(id => !taken.includes(id)).forEach(id => skip.add(id));
      else { const left = id => { let c = 0; for (let k = 1; k <= EP.itemMax(S.save, id); k++) c += EP.itemCost(id, k); return c; }; g.slice().sort((a, b) => left(a) - left(b)).slice(1).forEach(id => skip.add(id)); } });
    ids.forEach(id => { const it = EP.items[id]; if (!it || skip.has(id)) return; const mx = EP.itemMax(S.save, id); if (!mx) return;
      const r = Math.min(EP.rankOf(S.save, id), mx); let spent = 0, left = 0;
      if (it.kind === 'buddy') { if (r) spent = it.def.unlock; else left = it.def.unlock; }
      else { const nmx = EP.maxRank(it.def, 'normal'); for (let k = 1; k <= r; k++) spent += EP.itemCost(id, k, k > nmx ? 'corrupted' : 'normal'); for (let k = r + 1; k <= mx; k++) left += EP.itemCost(id, k, S.save.run); }   // spent: at the normal run's price, as nobody can tell which run a rank was bought in, except ranks the normal run doesn't have
      o.n += r; o.max += mx; o.cost += spent; o.toMax += left; o.items.push(left); });
    return o;
  }
  // How many of these upgrades would be maxed by event end with this budget, finishing the cheapest to max first
  function maxedBy(o, budget) {
    let n = 0, b = budget; o.items.slice().sort((x, y) => x - y).forEach(c => { if (c <= b) { b -= c; n++; } });
    return n;
  }
  const lvCell = o => int(o.n) + '<span class="dim">/' + int(o.max) + '</span>';
  // Income at today's rate until the event ends (no growth from future buys, so it errs low)
  const budgetTo = c => (walletGet(c) || 0) + incomeOf(c) * APP.hoursLeft(S, Date.now());
  // Stats tab cards share one look: headline tiles (.kv), group sub-cards (groupCard), then a Progress sub-card (progCard).
  const tile = (v, l, ic) => '<div><b>' + (ic ? '<i>' + ic + '</i>' : '') + v + '</b><span>' + l + '</span></div>';
  const tiles = (cls, list) => '<div class="' + cls + '">' + list.filter(Boolean).map(t => tile(t[0], t[1], t[2])).join('') + '</div>';
  // Progress: one 'All upgrades' sub-card, the same on all three cards and in the same style as the group sub-cards:
  // maxed by event end on the right, a levels bar, then levels / spent / to max (Refinery: levels / gems spent on gem
  // upgrades / gems from event rewards, since its bar types can't be added up).
  function progCard(o, done, cells) {
    const pc = o.max ? Math.round(o.n / o.max * 100) : 0, fin = o.max && o.n >= o.max;
    const right = o.items.length ? int(done) + '/' + int(o.items.length) + ' <small>maxed by end</small>' : '';
    return '<div class="grps"><div class="grp all' + (fin ? ' done' : '') + '"><div class="grh"><span class="grn">Overall</span>' + (right ? '<b class="grr">' + right + '</b>' : '') + '</div>' +
      '<div class="grb" role="img" aria-label="' + pc + '% of levels bought"><div style="width:' + pc + '%"></div></div>' +
      '<div class="grs"><div><b>' + lvCell(o) + '</b><span>levels</span></div>' + cells.map(([v, l]) => '<div><b>' + v + '</b><span>' + l + '</span></div>').join('') + '</div></div></div>';
  }
  const progTiles = (o, done, cost) => progCard(o, done, [[fmt(cost(o.cost)), 'spent'], [o.toMax ? fmt(cost(o.toMax)) : '<span class="good">✓ maxed</span>', 'to max']]);
  // One upgrade group as a stacked sub-card: icon and name, a figure on the right (bars per hour), a levels bar, then
  // levels / spent / to max. cost converts the group's currency for display (gem upgrades are shown in gems).
  function groupCard(ic, label, right, o, cost) {
    cost = cost || (c => c);
    const pc = o.max ? Math.round(o.n / o.max * 100) : 0, done = o.max && o.n >= o.max;
    return '<div class="grp' + (done ? ' done' : '') + '"><div class="grh"><span class="grn">' + (ic ? '<i>' + ic + '</i>' : '') + esc(label) + '</span>' + (right ? '<b class="grr">' + right + '</b>' : '') + '</div>' +
      '<div class="grb" role="img" aria-label="' + pc + '% of levels bought"><div style="width:' + pc + '%"></div></div>' +
      '<div class="grs"><div><b>' + lvCell(o) + '</b><span>levels</span></div><div><b>' + fmt(cost(o.cost)) + '</b><span>spent</span></div><div><b>' + (o.toMax ? fmt(cost(o.toMax)) : '<span class="good">✓ maxed</span>') + '</b><span>to max</span></div></div></div>';
  }
  const secLab = t => '<p class="sch">' + t + '</p>';
  const busyCard = (cls, title) => '<div class="panel ' + cls + '"><h2>' + title + '</h2><p class="small"><span class="busy"></span>Working it out…</p></div>';
  // gems from event rewards you have reached: the normal run's up to your best (all of them once corrupted), then the corrupted run's
  function rewardGems() {
    const r = EP.data.rewards, best = S.save.bestWave || 1, cor = S.save.run === 'corrupted';
    const sum = (l, w) => (l || []).filter(x => x.wave <= w).reduce((a, x) => a + (x.gems || 0), 0);
    return sum(r.normal, cor ? Infinity : best) + (cor ? sum(r.corrupted, best) : 0);
  }
  function refineryStatCard(rk) {
    if (!rk) return busyCard('sc-ref', 'Refinery');
    const d = EP.data, best = Math.max(1, S.save.bestWave || 1), run = S.save.run, useGems = S.settings.gems !== 'none';
    const gem = statOf(d.gems.upgrades.map(u => u.id)), gpb = d.gems.gemsPerBar || 15;
    const tiers = d.refining.tiers.filter(t => t.smeltTime && !t.input && (!t.corruptOnly || run === 'corrupted') && best >= t.unlockWave);
    const ph = (t, v) => EP.autoCraftOwned(S.save, t) ? (v != null && isFinite(v) ? fmt(v) + '/h' : '…') : 'manual';
    let done = 0;
    const all = { n: 0, max: 0, items: [] };
    const cards = tiers.map(t => { const o = statOf((d.refinement.tiers[t.id] || []).map(u => u.id));
      done += maxedBy(o, budgetTo(t.id)); all.n += o.n; all.max += o.max; all.items.push(...o.items);
      return groupCard(APP.curIcon(t.id), t.bar + ' bars', ph(t.id, rk.base.bars[t.id]), o); });
    if (useGems || gem.n) {   // in gems (each gem bar takes 15); maxed by event end from the gems and gem bars you hold
      done += maxedBy(gem, (walletGet('gemBars') || 0) + (walletGet('gems') || 0) / gpb); all.n += gem.n; all.max += gem.max; all.items.push(...gem.items);
      cards.push(groupCard(APP.curIcon('gemBars'), 'Gem upgrades', '<small>in gems</small>', gem, c => c * gpb));
    }
    const rg = rewardGems(), spentG = gem.cost * gpb;
    const prog = progCard(all, done, [[int(spentG), 'gems spent'], [int(rg), 'gems from rewards']]);
    return '<div class="panel sc-ref"><h2>Refinery' + hlp('statCards') + '</h2>' + secLab('Bars per hour and upgrades') + '<div class="grps">' + cards.join('') + '</div>' + secLab('Progress') + prog +
      (rk.base.ore.fieldClogged ? '<p class="note"><span class="bad">Auto-mined nodes may fill your field; more tap damage helps.</span></p>' : '') + '</div>';
  }
  function trainingStatCard(rk) {
    if (!rk) return busyCard('sc-tr', 'Training');
    const tr = EP.data.training, run = S.save.run, st = EP.computeStats(S.save);
    const o = statOf(tr.nodes.filter(n => run === 'corrupted' || !tr.corruptRows.includes(n.row)).map(u => u.id));
    return '<div class="panel sc-tr"><h2>Training' + hlp('statCards') + '</h2>' + tiles('kv', [[fmt(rk.base.coinsPerH), esc(theme().coins) + ' per hour', APP.curIcon('coins')], [int(EP.panel(st).coinBonus) + '%', 'coin bonus']]) +
      secLab('Progress') + progTiles(o, maxedBy(o, budgetTo('coins')), c => c) + '</div>';
  }

  // The next gift, from the last GIFT_KEEP gifts the player saw appear (S.ui.gifts.log: [time, 'n' or 'c' run], oldest first).
  // The run doesn't matter: the timer keeps real time in both, and corrupting leaves it where it
  // is, so gifts from the normal run still count afterwards. A tap is never before the gift, so
  // an earlier gift that points to a sooner time means the last tap was late, or short breaks (under 3 minutes, not counted by
  // the game) held the timer up since: both are possible, so the estimate runs from that sooner time to the last tap's.
  const GIFT_KEEP = 3, GIFT_OFF = 0.5;   // GIFT_OFF: hours; gifts further apart than this from the rhythm say nothing (game closed past the offline limit)
  function giftTime() {
    const now = Date.now();
    return { now, list: (gifts().log || []).filter(x => x[0] <= now), I: GIFT_H * 3600e3 };
  }
  function giftEst() {
    const o = giftTime(), n = o.list.length; if (!n) return null;
    const last = o.list[n - 1][0]; let low = 0;
    for (const x of o.list.slice(0, -1)) { const k = Math.round((last - x[0]) / o.I), d = x[0] + k * o.I - last; if (k > 0 && Math.abs(d) <= GIFT_OFF * 3600e3) low = Math.min(low, d); }
    const hi = last + (Math.floor((o.now - last) / o.I) + 1) * o.I;
    return { from: hi + low, to: hi, n };
  }
  const giftAt = t => esc(new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
  function giftNext() {
    const x = giftEst(), w = EP.eventWindow(Date.now()), now = Date.now(), h = t => fmtH((t - now) / 3600e3);
    if (!x) return '<b>—</b><span>next gift: not known yet</span>';
    if (x.from > w.end) return '<b>—</b><span>no more gifts before the event ends</span>';
    if (x.to - x.from < 3 * 60e3) return '<b>~' + h(x.to) + '</b><span>next gift, about ' + giftAt(x.to) + '</span>';
    return x.from <= now ? '<b>Any time now</b><span>next gift, by about ' + giftAt(x.to) + '</span>' : '<b>' + h(x.from) + ' to ' + h(x.to) + '</b><span>next gift, about ' + giftAt(x.from) + ' to ' + giftAt(x.to) + '</span>';
  }
  // Last gifts seen, newest first, with the day when it wasn't today
  function giftSeenLine() {
    const l = (gifts().log || []).slice().reverse(); if (!l.length) return '';
    const day = t => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? '' : esc(d.toLocaleDateString(undefined, { weekday: 'short' })) + ' '; };
    return '<p class="small gfl"><span class="mute">' + (l.length > 1 ? 'Last ' + l.length + ' gifts seen' : 'Last gift seen') + ':</span> ' + l.map(x => '<b>' + day(x[0]) + giftAt(x[0]) + '</b>').join(', ') + '</p>';
  }
  function giftTap() {
    const g = gifts(), o = giftTime(), n = o.list.length, l = g.log || (g.log = []);
    if (n && o.now - o.list[n - 1][0] < o.I / 2) l.pop();   // two gifts can't come this close: the new tap replaces the last one
    l.push([o.now, S.save.run === 'corrupted' ? 'c' : 'n']); g.log = l.slice(-GIFT_KEEP);
  }
  // Gift times go into the export code (Settings) and come back with it, for this event only
  APP.giftsForCode = () => { const g = gifts(); return g.log && g.log.length ? { gifts: { seen: g.log } } : {}; };
  APP.restoreGifts = o => {
    const w = EP.eventWindow(Date.now()), ok = t => Number.isFinite(t) && w && t >= w.start && t <= Date.now();
    const l = o.gifts && Array.isArray(o.gifts.seen) ? o.gifts.seen.filter(x => Array.isArray(x) && ok(x[0]) && (x[1] === 'n' || x[1] === 'c')).map(x => [x[0], x[1]]).sort((a, b) => a[0] - b[0]).slice(-GIFT_KEEP) : [];
    if (!l.length) return;   // a code without gift times leaves yours alone
    gifts().log = l;
  };
  function giftStatCard() {
    const w = EP.eventWindow(Date.now()), now = Date.now(); if (!w || now < w.start) return '';
    const g = gifts(), on = !!giftTime().list.length;
    return '<div class="panel sc-gf"><h2>Gifts' + hlp('gifts') + '</h2><div class="kv">' +
      '<div id="gf-next">' + giftNext() + '</div>' +
      '<div><b>' + fmtH(GIFT_H) + '</b><span>between gifts</span></div>' +
      '<div><b>' + int(g.n) + '</b><span>claimed' + (g.first ? ' since ' + esc(new Date(g.first).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) : ' (logged in Check in)') + '</span></div></div>' +
      '<div class="cfb"><button class="btn' + (on ? ' sec2' : '') + '" data-act="giftSeen">A gift just appeared</button>' + (on ? '<button class="btn sec2" data-act="giftClear">Clear gift times</button>' : '') + '</div>' + giftSeenLine() +
      '<p class="note">' + (on ? 'Tap the button each time you see a gift appear: the estimate uses the last ' + GIFT_KEEP + '. Claim each gift before the next is due, as only one can wait. Closed the game for more than ' + (S.settings.founder ? 24 : 12) + ' h at once? Clear the gift times and start again.' :
        'Tap the button when you see a gift appear, to start a countdown to the next one. A gift that was already waiting doesn\'t count.') + '</p></div>';
  }
  function snowStatCard(rk) {
    if (!rk) return busyCard('sc-sn', 'Snowflakes');
    const sf = EP.data.snowflakes, run = S.save.run, cur = esc(theme().currency.toLowerCase()), lv = id => EP.rankOf(S.save, id);
    const groups = [['Snowflake Upgrades', sf.passive, APP.icon('gsnow')], ['Active', sf.active.filter(u => u.normalRun !== false || run === 'corrupted'), APP.icon('cloud')],
      ['Event Upgrades', sf.event.filter(u => EP.maxRank(u, run) > 0), APP.icon('ball')], ['Pets', sf.buddies, APP.icon('bell')]];
    const all = { n: 0, max: 0, cost: 0, toMax: 0, items: [] };
    const cards = groups.map(([name, l, ic]) => { const o = statOf(l.map(u => u.id)); ['n', 'max', 'cost', 'toMax'].forEach(k => { all[k] += o[k]; }); all.items.push(...o.items);
      return groupCard(ic, name, '', o); });
    // snowfall at a glance: how many fall, how many you catch, and what an average flake is worth
    const s2 = rk.base.snow, G = 2 * lv('s_gch'), R = lv('s_rch');
    return '<div class="panel sc-sn"><h2>Snowflakes' + hlp('statCards') + '</h2>' + tiles('kv', [[fmt(rk.base.snowPerH), cur + ' per hour', APP.curIcon('snow')], [Math.round(s2.caughtShare * 100) + '%', 'of flakes caught']]) +
      tiles('mini', [[fmt(s2.fallsPerHour) + '/h', 'falling'], [G + '%', 'golden', APP.icon('gsnow')], [R + '%', 'rainbow', APP.icon('rsnow')], [+s2.valuePerFlake.toFixed(1), 'avg per flake']]) +
      secLab('Upgrades') + '<div class="grps">' + cards.join('') + '</div>' + secLab('Progress') + progTiles(all, maxedBy(all, budgetTo('snow')), c => c) + '</div>';
  }

  function renderRefinery() {
    const d = EP.data, next = nextIds(), best = Math.max(1, S.save.bestWave || 1), run = S.save.run, st = EP.computeStats(S.save), rk = res('rank');
    const useGems = S.settings.gems !== 'none';
    S.ui.secOpen = S.ui.secOpen || {};
    const keys = ORE_KEYS().map(k => 'ore_' + k).concat(ORE_KEYS(), useGems ? ['gemBars', 'gems'] : []);
    // upgrade cards: gem bars first (hidden when gems are off), then T1..T5; corrupted-only items and tiers hidden outside a corrupted run
    const show = u => EP.maxRank(u, run) > 0;
    const refCurs = (useGems ? ['gemBars'] : []).concat(d.refining.tiers.filter(t => t.nodeHp && (!t.corruptOnly || run === 'corrupted') && best >= t.unlockWave).map(t => t.id)), prio = prioMap(refCurs);
    let up = useGems ? upCard('gem', APP.curIcon('gemBars'), 'Gem Bar Upgrades', d.gems.upgrades.filter(show),
      { cur: 'gemBars', tier: 'gem', prio, top: gemPlanBox(), maxedCollapse: true }) : '';
    d.refining.tiers.filter(t => t.nodeHp && (!t.corruptOnly || run === 'corrupted')).forEach(t => {
      up += upCard(t.id, APP.curIcon(t.id), t.bar + ' Bar Upgrades', (d.refinement.tiers[t.id] || []).filter(show), { cur: t.id, tier: t.id, prio, lockW: best < t.unlockWave ? t.unlockWave : 0, maxedCollapse: true });
    });
    // craft card: one block per bar type still crafted by hand: how many to craft, how long, then what to buy in order
    const tiers = d.refining.tiers.filter(t => t.smeltTime && (!t.corruptOnly || run === 'corrupted') && (t.input === 'gems' ? useGems : best >= t.unlockWave));
    const manual = tiers.filter(t => !EP.autoCraftOwned(S.save, t.id));
    let craft = '<div class="panel o2"><h2>Craft and buy' + hlp('craft') + '</h2>' + autoGemCallout();
    if (manual.length && !rk) craft = '';
    else if (manual.length) {
      const prows = prioRows(refCurs, PRIO_SET);   // follow the Upgrade Priority order for each bar type
      const blocks = manual.map(t => {
        const gem = t.input === 'gems', cur = gem ? 'gemBars' : t.id, held = walletGet(cur) || 0, unit = gem ? 'gems' : 'ore';
        const raw = gem ? (S.wallet.gems || 0) : walletGet('ore_' + t.id), canMake = Math.floor(raw / t.oresPerBar);
        let budget = held + canMake, spend = 0; const buys = [];
        for (const o of prows.filter(o => o.c === cur)) { if (o.x.cost > budget) break; budget -= o.x.cost; spend += o.x.cost; buys.push(o.x); }
        const make = Math.max(0, Math.min(canMake, spend - held));
        if (!make) return '';   // only bar types where ore or gems on hand are worth crafting for the next upgrades in your list
        const sec = EP.smeltSeconds(st, t.id), queues = Math.ceil(make / d.refining.queueMax);
        const tile = (label, big, small) => '<div class="tl"><span>' + label + '</span><b>' + big + '</b><small>' + small + '</small></div>';
        const tiles = '<div class="tls">' + tile('Craft', int(make) + ' bars', 'uses ' + int(make * t.oresPerBar) + ' ' + unit) +
          tile('Takes', fmtH(make * sec / 3600), (queues > 1 ? queues + ' queues of ' + d.refining.queueMax : '1 queue') + ' · ' + (+sec.toFixed(1)) + ' s each' + (st.eventSpeed !== 1 ? ' (timer shows ' + (+EP.smeltTimer(st, t.id).toFixed(1)) + ' s)' : '')) + '</div>';
        const buy = '<div class="bl"><span class="blh">Then buy, in this order</span>' + buys.map((x, i) => '<div class="br"><span class="bn">' + (i + 1) + '</span><span class="bt">' + esc(x.name) + '</span><span class="bk">rank ' + x.rank + '</span><span class="bc">' + int(x.cost) + '</span></div>').join('') + '</div>';
        return '<div class="cblk"><div class="cbh"><i>' + APP.curIcon(cur) + '</i><b>' + esc(t.bar) + ' bars</b><span>' + int(held) + ' held · ' + unit + ' for ' + int(canMake) + '</span></div>' + tiles + buy + '</div>';
      }).join('');
      craft = blocks ? craft + blocks : '';
    }
    if (!craft || !manual.length) craft = autoGemCallout() ? '<div class="panel o2"><h2>Craft and buy' + hlp('craft') + '</h2>' + autoGemCallout() : '';   // only shown when something can be crafted
    if (craft) craft += '</div>';
    main.innerHTML = '<div class="refi">' + wavePrompt() + heldStrip(keys, 'Resources held').replace('class="panel held ', 'class="panel held o1 ') +
      '<div class="rl o4">' + up + (useGems ? '' : '<p class="note gnote">Gem bar upgrades are hidden while Gems is set to Don\'t spend gems (Settings).</p>') + '</div><div class="rr2">' + upgradePriority(refCurs) + craft + '</div></div>';
  }

  // ---------- training tree
  const ROW_H = 104;
  // Choice pairs (row 6): once one is picked, the other is locked for the run. Returns the picked partner, if any.
  function choiceLockedBy(id) {
    const g = EP.data.training.choiceGroups.find(x => x.includes(id)); if (!g) return null;
    return g.find(o => o !== id && EP.rankOf(S.save, o) > 0) || null;
  }
  function nodeX(n) { if (n.row === 1) return 50; if (n.row === 2) return n.col === 1 ? 30 : 70; return 12.5 + 25 * (n.col - 1); }
  function renderTraining() {
    const d = EP.data, tr = d.training, run = S.save.run, best = Math.max(1, S.save.bestWave || 1);
    // corrupted-only rows (10-11) stay hidden until the run is corrupted
    const nodes = tr.nodes.filter(n => run === 'corrupted' || !tr.corruptRows.includes(n.row));
    const shown = new Set(nodes.map(n => n.id));
    // row spacing grows with the text size so level labels never reach the connector lines
    const fs = +(S.settings.look && S.settings.look.textSize) || 1, labelH = Math.round(21 * fs), rowH = Math.round(ROW_H + 30 * (fs - 1));
    const rows = Math.max(...nodes.map(n => n.row)), H = rows * rowH;
    const pos = {}; nodes.forEach(n => { pos[n.id] = { x: nodeX(n), y: (n.row - 1) * rowH + 8 }; });
    const marks = sectionMarks('coins'), p = marks._plan, badSet = new Set(treeBad()), badDirect = new Set(badSplit([...badSet]).direct);
    const rank = x => EP.rankOf(S.save, x);
    const excluded = o => tr.choiceGroups.some(g => g.includes(o) && g.some(x => x !== o && rank(x) > 0));
    const off = [], on = [];
    const link = (a, b, lit) => { const A = pos[a], B = pos[b], top = A.y + 62, mid = Math.round((top + labelH + B.y - 6) / 2);   // turn in the gap below the label
      (lit ? on : off).push('<path d="M' + A.x + ',' + top + 'V' + mid + 'H' + B.x + 'V' + B.y + '" fill="none" style="stroke:' + (lit ? 'var(--treeOn)' : 'var(--treeOff)') + '" stroke-width="4" vector-effect="non-scaling-stroke"/>'); };
    nodes.forEach(n => {
      if (n.req) n.req.any.forEach(q => { if (shown.has(q)) link(q, n.id, rank(q) >= n.req.lv && !excluded(n.id) && !excluded(q)); });
      else if (n.row === 2) link('vitality', n.id, best >= tr.rowWaves[2]);
    });
    const lines = off.join('') + on.join('');   // unlocked paths drawn last so shared segments show them
    let tree = '<div class="tree" style="height:' + H + 'px"><svg class="lines" viewBox="0 0 100 ' + H + '" preserveAspectRatio="none">' + lines + '</svg>';
    nodes.forEach(n => {
      const r = EP.rankOf(S.save, n.id), max = EP.maxRank(n, run), ps = pos[n.id], mk = marks[n.id] || {};
      const rowLock = best < tr.rowWaves[n.row], full = r >= max && max > 0, isBad = badSet.has(n.id), chBy = choiceLockedBy(n.id);
      const lbl = rowLock && !r ? 'W' + tr.rowWaves[n.row] : chBy ? 'Locked' : (full ? '✓ MAX' : r + '/' + max), part = r > 0 && !full;
      const badge = mk.buy ? '<span class="nb buy">#' + mk.buy + '</span>' : mk.pre ? '<span class="nb pre">for #' + mk.pre + '</span>' : mk.save != null ? '<span class="nb sav">Save</span>' : '';
      tree += '<button class="node' + (isBad ? ' bad' : '') + (r > 0 ? ' has' : '') + (part ? ' pt' : '') + (rowLock ? ' lk' : '') + (chBy ? ' chl' : '') + (full ? ' mx' : '') + (mk.buy ? ' nbuy' : mk.pre ? ' npre' : mk.save != null ? ' nsav' : '') + (selNode === n.id ? ' sel' : '') +
        '" style="left:' + ps.x + '%;top:' + ps.y + 'px" data-act="node" data-id="' + n.id + '" aria-label="' + esc(n.name) + ' ' + r + ' of ' + max + (chBy ? ', locked: you picked ' + esc(EP.items[chBy].def.name) : '') + (isBad ? ', below its unlock requirement' : '') + (mk.buy ? ', buy now number ' + mk.buy : mk.save != null ? ', save for this' : '') + '">' +
        (isBad ? '<span class="nb badb">' + (badDirect.has(n.id) ? 'Needs ' + esc(reqText(n.id).replace(/ level /, ' ')) : 'Inactive') + '</span>' : badge) + '<span class="bx"' + (part ? ' style="--p:' + Math.round(r / max * 100) + '%"' : '') + '>' + APP.iconFor(n.id) + (chBy ? '<span class="chlk" aria-hidden="true">' + APP.icon('lock') + '</span>' : '') + '</span><span class="lv">' + lbl + '</span></button>';
    });
    tree += '</div>';
    const mine = p ? p.buy : [];
    const sum = mine.length ? '<span class="sb">Buy now: ' + mine.length + ' (' + fmt(mine.reduce((a, x) => a + x.cost, 0)) + ')</span>' : (p && p.saving ? '<span class="ss">Saving for ' + esc(p.saving.name) + '</span>' : '');
    const card = '<div class="ucard tcard o3"><div class="tch"><i>' + APP.icon('training') + '</i><span class="tt">Training Tree' + hlp('tree') + '</span><span class="hs"><span class="hd2">' + fmt(walletGet('coins') || 0) + ' held</span>' + sum + '</span></div>' +
      '<div class="ubd">' + (badSet.size ? '<div class="callout bad2"><b>' + badSet.size + ' node' + (badSet.size > 1 ? 's' : '') + ' below an unlock requirement</b><p>Red nodes have levels but do not count. ' + esc(badSummary([...badSet])) + '. Raise what they need or set them to 0; other tree levels are blocked until then.</p></div>' : '') +
      tree + '</div></div>';
    main.innerHTML = '<div class="trn">' + heldStrip(['coins'], 'Coins held').replace('class="panel held ', 'class="panel held o1 ') +
      '<div class="rl o3">' + card + '</div><div class="rr2">' + upgradePriority('coins') + '</div></div>';
  }
  function treeSheet(id) {
    const n = EP.items[id].def, run = S.save.run, r = EP.rankOf(S.save, id), max = EP.maxRank(n, run), tr = EP.data.training;
    const now = effLines(n, r, run).join(', '), nxt = r < max ? effLines(n, r + 1, run).join(', ') : null;
    const cost = r < max ? EP.itemCost(id, r + 1, S.save.run) : null;
    const req = n.req ? 'Needs ' + n.req.any.map(o => EP.items[o].def.name).join(' or ') + ' level ' + n.req.lv : 'No requirement';
    const grp = tr.choiceGroups.find(g => g.includes(id));
    const isBad = EP.treeInvalid(S.save).includes(id);
    const mk = sectionMarks('coins')[id] || {};
    const badge = mk.buy ? '<span class="bdg buy">Buy now · #' + mk.buy + '</span>' : mk.pre ? '<span class="bdg pre">Needed for #' + mk.pre + '</span>' : mk.save != null ? '<span class="bdg save">Save for' + (isFinite(mk.save) ? ' · ~' + fmtH(mk.save) : '') + '</span>' : '';
    return '<div class="sheet" aria-label="' + esc(n.name) + '"><div class="hd"><i>' + APP.iconFor(id) + '</i><div class="nmline">' + esc(n.name) + '<span>Lv ' + r + '/' + max + '</span></div></div>' + (isBad ? '<div class="callout bad2" style="margin:8px 0 0"><b>Below its unlock requirement</b><p>' + (badSplit([id]).direct.length ? 'Needs ' + esc(reqText(id)) : 'A node above it is below its own unlock requirement') + '. Its levels count for nothing until then.</p></div>' : badge ? '<div style="margin-top:8px">' + badge + '</div>' : '') +
      '<div class="eff"><div>Now: ' + esc(now || 'nothing yet') + '</div>' + (nxt ? '<div>Next: ' + esc(nxt) + ' · ' + fmt(cost) + ' coins</div>' : '<div class="ok">Fully trained</div>') + '</div>' +
      '<p class="note">' + esc(req) + '. Row ' + n.row + ' opens at W' + tr.rowWaves[n.row] + (tr.corruptRows.includes(n.row) ? ' in the corrupted run' : '') + '.' + (grp ? ' Pick one: ' + esc(grp.map(o => EP.items[o].def.name).join(' or ')) + ' (the other is locked for the run).' : '') + '</p>' +
      (grp && choiceLockedBy(id) ? '<p class="note chnote">' + APP.icon('lock') + ' Locked: you picked ' + esc(EP.items[choiceLockedBy(id)].def.name) + '. If that was a mistake, +1 here switches your pick and locks ' + esc(EP.items[choiceLockedBy(id)].def.name) + ' instead.</p>' : '') +
      '<div class="act"><button class="btn sec2" data-act="dec" data-id="' + id + '">−1</button>' +
      '<label class="lvl" for="rk-' + id + '"><span class="sr">Level</span><input id="rk-' + id + '" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="0" max="' + max + '" data-rank="' + id + '" value="' + r + '"></label>' +
      '<button class="btn" data-act="inc" data-id="' + id + '">+1</button>' +
      '<button class="btn sec2" data-act="setmax" data-id="' + id + '">Max</button><button class="btn" data-act="closeNode">Done</button></div></div>';
  }

  // ---------- snowflakes
  function renderSnow() {
    const d = EP.data, sf = d.snowflakes, run = S.save.run, show = u => EP.maxRank(u, run) > 0;
    const prio = prioMap('snow'), o = { cur: 'snow', prio, noHeld: true };
    const up = upCard('s_passive', APP.icon('snow'), 'Snowflake Upgrades', sf.passive, o) +
      upCard('s_active', APP.icon('ball'), 'Active', sf.active, o) +
      upCard('s_event', APP.icon('swordUp'), 'Event Upgrades', sf.event.filter(show), o) +
      upCard('s_buddy', APP.icon('bell'), 'Pets', sf.buddies, Object.assign({ help: 'pets' }, o));
    main.innerHTML = '<div class="trn">' + heldStrip(['snow'], 'Snowflakes held').replace('class="panel held ', 'class="panel held o1 ') +
      '<div class="rl o4">' + up + '</div><div class="rr2">' + upgradePriority('snow') + '</div></div>';
  }
  // Corrupt flyout: snowflakes reset on corruption but Auto Catch is kept, so first spend what you hold on Auto Catch ranks.
  function acPlan(snow) {
    const def = EP.items.s_autocatch.def, r0 = EP.rankOf(S.save, 's_autocatch'), max = EP.maxRank(def, 'normal');
    let r = r0, left = Math.max(0, Math.floor(snow || 0));
    while (r < max && EP.cost(def, r + 1) <= left) { left -= EP.cost(def, r + 1); r++; }
    return { r0, r, max, spent: Math.floor(snow || 0) - left, nextCost: r < max ? EP.cost(def, r + 1) : 0, per: def.per || 4 };
  }
  function acPlanHtml(p) {
    const pct = r => Math.min(100, r * p.per) + '%';
    if (p.r0 >= p.max) return '<p class="cfok">✓ Auto Catch is already maxed (' + pct(p.r0) + '), nothing to buy first.</p>';
    if (p.r === p.r0) return '<p class="small">Auto Catch rank ' + p.r0 + ' (' + pct(p.r0) + '). The next rank costs ' + int(p.nextCost) + ' snowflakes, so there is nothing to buy first.</p>';
    return '<p class="cfbuy"><b>Buy ' + (p.r - p.r0) + ' rank' + (p.r - p.r0 > 1 ? 's' : '') + ' of Auto Catch first</b>: rank ' + p.r0 + ' → ' + p.r + ' (' + pct(p.r0) + ' → ' + pct(p.r) + ') for ' + int(p.spent) + ' snowflakes.' +
      (p.r < p.max ? ' The rank after that costs ' + int(p.nextCost) + '.' : ' That maxes it.') + '</p>';
  }
  function corruptButtons(p) {
    return p.r > p.r0 ? '<button class="btn" data-act="corruptGo" data-buy="1">I bought them, corrupt</button><button class="btn sec2" data-act="corruptGo">Corrupt without buying</button>'
      : '<button class="btn red" data-act="corruptGo">Corrupt my run</button>';
  }
  function openCorruptFly() {
    const f = document.getElementById('fly'), snow = Math.floor(walletGet('snow') || 0), p = acPlan(snow);
    f.innerHTML = '<div class="fb" data-act="flyClose"></div><div class="fp cfly" role="dialog" aria-modal="true" aria-labelledby="fly-t"><div class="hh"><h2 id="fly-t">Before you corrupt</h2><button class="btn sec2" data-act="flyClose">Cancel</button></div>' +
      '<p class="small">Your snowflakes reset when you corrupt, but Auto Catch is kept. Enter the snowflakes you have now to see if you can buy more Auto Catch first.</p>' +
      '<div class="wallet"><label for="cf-snow"><i>' + APP.curIcon('snow') + '</i><span>Snowflakes now</span><input id="cf-snow" type="text" inputmode="' + inMode() + '" autocapitalize="off" spellcheck="false" autocomplete="off" enterkeyhint="done" data-num="1" min="0" value="' + snow + '"></label></div>' +
      '<div id="cf-ac" aria-live="polite">' + acPlanHtml(p) + '</div>' +
      '<div class="cfb" id="cf-btns">' + corruptButtons(p) + '</div>' +
      '<p class="note">Resets refinery, tree, boons, snowflake upgrades (except Auto Catch), buddies, coins, snowflakes and bars. Keeps gems, gem bars and gem upgrades.</p></div>';
    f.hidden = false; const i = f.querySelector('#cf-snow'); i.focus({ preventScroll: true }); selectAll(i);
  }
  function cfSnow() { const i = document.getElementById('cf-snow'); const x = i ? numVal(i.value) : null; return x == null ? 0 : Math.floor(x); }
  // Reward reveal: keep rewards a surprise like the game (locked worlds hidden, corrupted waves revealed one at a time) or show everything.
  function revealFields(pre) {
    const st = S.settings, game = st.rwReveal !== 'all';
    return '<label for="' + pre + '-rv"><span>Rewards tab' + hlp('reveal') + '</span><select id="' + pre + '-rv" data-s="rwReveal"><option value="game"' + (game ? ' selected' : '') + '>Keep them a surprise, like the game</option><option value="all"' + (!game ? ' selected' : '') + '>Show me everything</option></select></label>' +
      '<label for="' + pre + '-rw" id="' + pre + '-rwl"' + (game ? '' : ' hidden') + '><span>Highest world unlocked' + hlp('reveal') + '</span><select id="' + pre + '-rw" data-s="rwWorlds">' + [1, 2, 3, 4].map(n => '<option value="' + n + '"' + ((+st.rwWorlds || 4) === n ? ' selected' : '') + '>World ' + n + '</option>').join('') + '</select></label>';
  }
  function openSpoilFly() {
    const f = document.getElementById('fly');
    f.innerHTML = '<div class="fb" data-act="flyClose"></div><div class="fp" role="dialog" aria-modal="true" aria-labelledby="fly-t"><div class="hh"><h2 id="fly-t">Spoil the corrupted rewards?</h2></div>' +
      '<p class="small">You\'re still in the normal run, and you chose to keep rewards a surprise. The game doesn\'t show the corrupted rewards until you corrupt.</p>' +
      '<div class="cfb"><button class="btn" data-act="spoilGo">Show them</button><button class="btn sec2" data-act="flyClose">Keep the surprise</button></div>' +
      '<p class="small spoilsure" id="spoil-sure" role="status" hidden>Are you sure? Once shown, the corrupted rewards stay visible for the rest of this run.</p>' +
      '<p class="note">Even then, later corrupted rewards stay hidden until you reach them, like in the game. To see everything, set Rewards tab to Show me everything in Settings.</p></div>';
    f.hidden = false; f.querySelector('[data-act="flyClose"].btn').focus({ preventScroll: true });
  }
  function openSnowSetFly() {
    const f = document.getElementById('fly'), st = S.settings;
    f.innerHTML = '<div class="fb" data-act="flyClose"></div><div class="fp" role="dialog" aria-modal="true" aria-labelledby="fly-t"><div class="hh"><h2 id="fly-t">Snowflake settings</h2><button class="btn" data-act="flyClose">Done</button></div>' +
      '<div class="form" style="margin-top:12px"><label for="f-catch"><span>Catch snowflakes by hand while watching' + hlp('catch') + '</span><select id="f-catch" data-s="catchByHand"><option value="1"' + (st.catchByHand ? ' selected' : '') + '>Yes</option><option value="0"' + (!st.catchByHand ? ' selected' : '') + '>No, Auto Catch only</option></select></label>' +
      '<label for="f-order"><span>Snowflake plan' + hlp('snowPlan') + '</span>' + snowSelect('f-order') + '</label>' +
      '<label for="f-live"><span>Hours the game is open per day' + hlp('live') + '</span><input id="f-live" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" data-num="1" min="0" max="24" step="0.5" data-s="liveHours" aria-describedby="f-livewarn" value="' + st.liveHours + '"></label>' + liveWarn('f-livewarn', st.liveHours) + '</div>' +
      '</div>';
    f.hidden = false; f.querySelector('select').focus({ preventScroll: true });
  }
  // Boon levels should add up to the picks the best wave has earned (until the pool is full).
  // How the earned picks are counted, so a player can see which part differs from their game
  function boonBreakdown() {
    const s = S.save, d = EP.data, cfg = s.run === 'corrupted' ? d.core.corruption : d.core.normal, bosses = Math.floor(Math.max(0, (s.bestWave || 1) - 1) / d.core.bossEvery);
    const parts = [];
    if (cfg.startingBoons) parts.push(cfg.startingBoons + ' at the start of the corrupted run');
    const g = (s.gems || {}).g_boon || 0; if (g) parts.push(g * (cfg.boonsPerGemRank || 1) + ' from Unlock a Boon');
    parts.push(bosses * (cfg.boonsPerBoss || 1) + ' from ' + bosses + ' boss' + (bosses === 1 ? '' : 'es') + ' up to W' + (s.bestWave || 1) + (cfg.boonsPerBoss > 1 ? ' (' + cfg.boonsPerBoss + ' each)' : ''));
    return 'Counted as ' + parts.join(' + ') + (s.boonAdj ? (s.boonAdj < 0 ? ' − ' : ' + ') + Math.abs(s.boonAdj) + ' to match your game' : '') + '.';
  }
  function boonCountNote() {
    const b = EP.data.boons.boons, pool = b.reduce((a, x) => a + x.max, 0), owned = b.reduce((a, x) => a + Math.min(S.save.boons[x.id] || 0, x.max), 0);
    const earned = EP.boonPicksEarned(S.save), missing = EP.unplacedBoonPicks(S.save), best = S.save.bestWave || 1;
    if (missing) return '<div class="callout warn2 bcn"><b>' + missing + ' boon pick' + (missing > 1 ? 's' : '') + ' not entered yet</b><p>Your best wave (W' + best + ') has earned ' + earned + ' picks, but your boons add up to ' + owned + '. Add the boons you picked in game; the forecast and Upgrade Priority update once they add up. Don\'t remember? Place them the way Boon Priority suggests.</p><p class="small">' + boonBreakdown() + '</p><div class="cfb"><button class="btn sec2" data-act="boonAuto">Place them for me</button><button class="btn sec2" data-act="boonMatch">My boons already match the game</button></div></div>';
    if (S.save.boonAdj && !missing) return '<p class="note bcn">Boon picks adjusted to match your game. ' + boonBreakdown() + ' <button class="linkb" data-act="boonUnadj">Undo</button></p>';
    if (owned < pool && owned > earned) return '<div class="callout warn2 bcn"><b>More boon levels than picks earned</b><p>Your boons add up to ' + owned + ' picks, but a best wave of W' + best + ' earns ' + earned + '. Check your best wave with Check in: the forecast only adds new picks once it passes ' + owned + '.</p></div>';
    return '';
  }
  function renderBoons() {
    const d = EP.data, rc = d.boons.rarities, run = S.save.run;
    const owned = d.boons.boons.filter(b => S.save.boons[b.id] > 0).length;
    let h = boonCountNote() + '<div class="sec">' + ico('boonChest') + 'Your Boons (' + owned + ')</div><div class="boons">';
    d.boons.boons.forEach(b => {
      const r = S.save.boons[b.id] || 0, col = (rc[b.rarity] || {}).border || '#888', left = Math.max(0, b.max - r);
      const lines = effLines(b, Math.max(1, r), run);
      h += '<div class="boon' + (r ? '' : ' off') + (r >= b.max ? ' bmx' : '') + '" style="--rc:' + col + '"><span class="ic">' + APP.iconFor(b.id === 'kings_ransom' ? 'g_coin' : b.id) + '</span>' +
        '<div><div class="bn">' + esc(b.name) + '<span class="' + (r >= b.max ? 'mx' : '') + '">' + (r >= b.max ? '✓ ' : '') + r + '/' + b.max + '</span></div><div class="bars">' + lines.map(l => '<div>' + esc(l) + '</div>').join('') + '</div>' +
        '<div class="bpool">' + (left ? left + ' left in the pool' : 'None left in the pool') + '</div></div>' +
        '<div class="pm"><button data-act="boonDec" data-id="' + b.id + '" aria-label="Remove a level of ' + esc(b.name) + '"' + (r ? '' : ' disabled') + '>−</button><button class="p" data-act="boonInc" data-id="' + b.id + '" aria-label="Add a level of ' + esc(b.name) + '"' + (r >= b.max ? ' disabled' : '') + '>+</button></div></div>';
    });
    h += '</div>';
    const extra = EP.extraBoonPicks(S.save), eb = d.core.emptyPoolBonus;
    if (extra > 0) h += '<p class="note gnote">Every boon is maxed: ' + extra + ' later pick' + (extra > 1 ? 's' : '') + ' each give +' + eb.atk + ' Attack and +' + eb.maxHp + ' Max Health (counted in your stats).</p>';
    const rk = res('rank');
    // Boon Priority: laid out like Upgrade Priority, with the waves one more level adds in place of a cost
    const wv = v => v > 0.005 ? '+' + fmt(v) + ' waves' : '~0 waves';
    let pr = '<div class="panel uprio bprio"><h2>Boon Priority' + hlp('boons') + '</h2>';
    if (!rk) pr += '<p class="small"><span class="busy"></span>Ranking…</p>';
    else if (!rk.boons.length) pr += '<p class="small" style="margin:0">Every boon is maxed: each pick now gives +' + eb.atk + ' Attack and +' + eb.maxHp + ' Max Health.</p>';
    else {
      const list = rk.boons.slice(0, 10), a = list[0];
      pr += '<div class="upf" style="border-color:' + ((rc[a.rarity] || {}).border) + '"><span class="bn">1</span><i>' + APP.iconFor(a.id === 'kings_ransom' ? 'g_coin' : a.id) + '</i><div class="upb"><div class="t">' + esc(a.name) + ' <span class="dim">lv ' + a.rank + '→' + (a.rank + 1) + '</span></div>' +
        '<div class="w">' + wv(a.value) + '</div></div><button class="btn" data-act="boonInc" data-id="' + a.id + '" aria-label="Picked ' + esc(a.name) + '">Picked</button></div>';
      if (list.length > 1) pr += '<div class="bl">' + list.slice(1).map((b, i) => '<div class="br" style="box-shadow:inset 4px 0 0 ' + ((rc[b.rarity] || {}).border) + ';padding-left:8px"><span class="bn">' + (i + 2) + '</span><span class="bt">' + esc(b.name) + '</span><span class="bk">lv ' + b.rank + '→' + (b.rank + 1) + '</span><span class="bc">' + (b.value > 0.005 ? '+' + fmt(b.value) : '~0') + '</span></div>').join('') + '</div>';
    }
    pr += '</div>';
    main.innerHTML = heldStrip([], 'Check in') + '<div class="trn bns"><div class="bnl">' + h + '</div><div class="rr2">' + pr + '</div></div>';   // two columns like Training: boons left, priority right
  }

  // ---------- settings
  function lookPanel() {
    const L = S.settings.look, opt = (v, cur, label) => '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + label + '</option>';
    const cvdNow = L.cvd === true ? 'deutan' : (L.cvd || '');
    const tog = (k, title, desc) => '<label class="tog" for="a-' + k + '"><input type="checkbox" id="a-' + k + '" data-look="' + k + '"' + (L[k] ? ' checked' : '') + '><b>' + title + '</b><span>' + desc + '</span></label>';
    return '<div class="panel"><h2>Appearance</h2><div class="form">' +
      '<label for="a-theme">Theme<select id="a-theme" data-look="theme">' + opt('event', L.theme, 'Event theme (default)') + opt('light', L.theme, 'Light mode') + opt('dark', L.theme, 'Dark mode') + '</select></label>' +
      '<label for="a-numFmt"><span>Number format' + hlp('numFmt') + '</span><select id="a-numFmt" data-look="numFmt">' + opt('standard', L.numFmt || 'standard', 'Standard (123m, 1.23b)') + opt('scientific', L.numFmt, 'Scientific (1.23e8, 1.23e9)') + opt('engineering', L.numFmt, 'Engineering (123e6, 1.23e9)') + '</select></label>' +
      '<label for="a-rdet"><span>Wave Reach details' + hlp('reachDetail') + '</span><select id="a-rdet" data-s="reachDetail">' + opt('0', S.settings.reachDetail ? '1' : '0', 'Simple') + opt('1', S.settings.reachDetail ? '1' : '0', 'Detailed: 48h, 72h and reward odds') + '</select></label></div>' +
      '<p class="note">Event theme matches the game: snow before corrupting, purple after.</p>' +
      '<p class="note">Number format: match Notation under Numbers in the game\'s settings. You can type numbers in any format.</p></div>' +
      '<div class="panel"><h2>Accessibility</h2><div class="form">' +
      '<label for="a-textSize">Text size<select id="a-textSize" data-look="textSize">' + opt(1, L.textSize, 'Default') + opt(1.15, L.textSize, 'Large') + opt(1.3, L.textSize, 'Larger') + opt(1.5, L.textSize, 'Largest') + '</select></label>' +
      '<label for="a-font">Font<select id="a-font" data-look="font">' + opt('atkinson', L.font, 'Atkinson Hyperlegible (default)') + opt('lexend', L.font, 'Lexend (easier reading)') + opt('system', L.font, 'Your device\'s font') + '</select></label>' +
      '<label for="a-motion">Motion<select id="a-motion" data-look="motion">' + opt('system', L.motion, 'Follow device setting') + opt('reduce', L.motion, 'Always reduce motion') + '</select></label></div>' +
      tog('contrast', 'High contrast', 'Black and white with bold text and solid borders.') +
      '<div class="form" style="margin-top:10px"><label for="a-cvd">Colour-blind friendly colours<select id="a-cvd" data-look="cvd">' + opt('', cvdNow, 'Off') +
      opt('deutan', cvdNow, 'Deuteranopia (green-weak, most common)') + opt('protan', cvdNow, 'Protanopia (red-weak)') + opt('tritan', cvdNow, 'Tritanopia (blue-yellow)') + opt('mono', cvdNow, 'Achromatopsia (no colour)') + '</select></label></div>' +
      '<p class="note">' + esc(CVD_NOTE[cvdNow] || 'Keeps the theme colours.') + '</p>' +
      tog('spacing', 'Extra text spacing', 'More space between lines, letters and words.') +
      '<div class="prev"><span class="small mute">Preview:</span><span class="bdg buy">Buy now · #1</span><span class="bdg save">Save for</span><span class="verdict ok">On track</span><span class="verdict risk">Not reached</span></div>' +
      '<button class="btn sec2" style="margin-top:12px" data-act="lookReset">Reset appearance</button></div>';
  }
  const CVD_NOTE = {
    deutan: 'Good is sky blue, picks are yellow, bad is striped vermillion; text on these colours switches to dark where needed.',
    protan: 'Like Deuteranopia, with a brighter orange for bad, since reds look dark with protanopia.',
    tritan: 'Good is teal, picks are orange, bad is red; blues become pink so they do not blend with greens.',
    mono: 'Uses lightness only: good is light, bad is dark, picks are mid-grey, with patterns on the run bars.'
  };
  // Settings: two even columns. Left: Playstyle (grouped: play time, while watching, planning, rewards tab) and moving
  // your build between devices. Right: Appearance, Accessibility, and setting up again. On a phone it reads top to
  // bottom: Playstyle, Appearance, Accessibility, Import/Export, Set up again.
  function renderSettings() {
    const st = S.settings, sub = t => '<h3 class="fsub">' + t + '</h3>';
    const sel = (id, key, label, help, opts, cur) => '<label for="' + id + '"><span>' + label + hlp(help) + '</span><select id="' + id + '" data-s="' + key + '">' +
      opts.map(([v, t]) => '<option value="' + v + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>';
    const play = '<div class="panel o1" id="playstyle"><h2>Playstyle</h2><div class="form inorder">' +
      sub('Play time') +
      dayFields('s') +
      sub('While you watch') +
      sel('s-catch', 'catchByHand', 'Catch snowflakes by hand', 'catch', [['1', 'Yes'], ['0', 'No, Auto Catch only']], st.catchByHand ? '1' : '0') +
      sel('s-tap', 'tapNodes', 'Tap ore nodes', 'tap', [['1', 'Yes'], ['0', 'No, Auto Mine only']], st.tapNodes !== false ? '1' : '0') +
      sub('Planning') +
      gemSelect('s-gem') + (st.gems === 'custom' ? '<label for="s-gemc">Max gems to spend<input id="s-gemc" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="0" step="15" data-s="gemCustom" value="' + int(+st.gemCustom || 0) + '"></label>' : '') +
      '<label for="s-order"><span>Snowflake plan' + hlp('snowPlan') + '</span>' + snowSelect('s-order') + '</label>' +
      sel('s-buy', 'buyAny', 'Buy buttons', 'buyAny', [['0', 'When I can likely afford it'], ['1', 'On every upgrade']], st.buyAny === true ? '1' : '0') +
      sel('s-fight', 'oldFight', 'Fight rules', 'fightRules', [['0', 'Current (recommended)'], ['1', 'Old (2.6.0)']], st.oldFight ? '1' : '0') +
      sub('Rewards') + revealFields('s') + '</div></div>';
    const build = '<div class="panel o4"><h2>Import/Export Build</h2><p class="small" style="margin-top:0">Your build stays in this browser. To move it, copy the code here and import it on the other device.</p>' +
      '<textarea id="code" aria-label="Share code" readonly autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false">' + esc(APP.exportCode(S)) + '</textarea><div class="act" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-act="copy">Copy code</button></div>' +
      '<label class="small mute" for="imp" style="display:block;margin-top:12px">Paste a code to load it</label><textarea id="imp" aria-label="Paste code" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"></textarea>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" data-act="import">Import Build</button><button class="btn sec2" data-act="example">Load example save</button></div></div>';
    const again = '<div class="panel o5"><h2>Set up again</h2><div class="sact">' +
      '<div><p class="small">Go through the first-time setup to update everything at once. Your current ranks are the starting point.</p><button class="btn sec2" data-act="runSetup">Open setup</button></div>' +
      '<div><p class="small">Clear your ranks, resources and progress in this browser, then open the setup. Settings and appearance stay.</p><button class="btn red" data-act="reset">' + (renderSettings.armed ? 'Tap again to clear' : 'Start fresh') + '</button></div></div></div>';
    // Experimental features get their own panel here (never in the setup); none at the moment (the fight rules became the default in 2.5.0).
    const look = lookPanel().replace('<div class="panel"><h2>Appearance', '<div class="panel o2"><h2>Appearance').replace('<div class="panel"><h2>Accessibility', '<div class="panel o3"><h2>Accessibility');
    main.innerHTML = '<div class="setg"><div class="scol">' + play + build + '</div><div class="scol">' + look + again + '</div></div>';
  }
  // A note under "Hours the game is open per day" above 16: the forecast keeps checking in and buying overnight too.
  const LIVE_WARN_AT = 16, LIVE_WARN = 'With the game open this long, the forecast also assumes you check in and buy upgrades around the clock, overnight too. If you sleep, expect progress to be a little slower.';
  const liveWarn = () => '';   // retired: the forecast now models the longest time away (Your typical day)   // its own full-width row, so the boxes beside it keep their size
  // ---------- guide: a short plain-language overview. The ? buttons around the planner open it at one topic.
  const hlp = id => '<button class="hlp" data-act="guide" data-id="' + id + '" aria-label="What is this? Open the guide" title="What is this?">?</button>';
  // Help inside a flyout (Check in, corrupt, snowflake settings, tree node): the guide topic opens under the box it
  // belongs to, so nothing typed is lost. Tapping the same ? again, or Got it, closes it.
  const CK_SHORT = {
    gifts: '<p>Gifts appear in place of an event ore and have to be tapped. Type how many you\'ve claimed since your last check-in, to keep count. Only one gift can wait at a time, so claim it before the next is due.</p>'
  };
  const CK_MORE = { gifts: 'More in the Guide (Help tab), or tap ? on the Gifts card on the Stats tab.' };
  function flyHelp(b, id) {
    const fp = b.closest('.fp'), at = b.closest('label, .tog, .wallet, p, .hh') || b.parentElement, open = fp.querySelector('.flyhelp');
    const same = open && open.dataset.id === id; if (open) { open.remove(); fp.querySelectorAll('.hlp[aria-expanded]').forEach(q => q.setAttribute('aria-expanded', 'false')); }
    if (same) return;
    let t = null; GUIDE.some(g => g[1].some(x => { if (x[0] === id) { t = x; return true; } return false; })); if (!t) return;
    const box = at.closest('.wallet') || at;
    // Check in keeps it short: a high-level line, then where to read more
    const ck = fp.classList.contains('ckfly'), body = ck ? (CK_SHORT[id] || (t[2].match(/^<p>.*?<\/p>/) || [t[2]])[0]) + '<p class="dim">' + (CK_MORE[id] || 'More in the Guide (Help tab).') + '</p>' : t[2];
    box.insertAdjacentHTML('afterend', '<div class="flyhelp" data-id="' + id + '" role="note"><b>' + esc(t[1]) + '</b>' + body + '<button class="btn sec2" data-act="flyHelpClose">Got it</button></div>');
    b.setAttribute('aria-expanded', 'true');
    const h = box.nextElementSibling; if (h && h.scrollIntoView) h.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const GUIDE = [
    ['Getting started', [
      ['start', 'Getting started', '<p>The planner tells you what to buy next and roughly when you\'ll reach your goal.</p><ol class="list"><li>Enter your ranks once, with the setup or on each tab.</li><li>Each time you play, tap <b>Check in</b> to update your best wave and resources.</li><li>Buy what <b>Upgrade Priority</b> lists, in order, and tap <b>Buy</b> here too.</li></ol>'],
      ['checkIn', 'Check in', '<p>After time away, tap <b>Check in</b> and type your best wave and what you hold <b>now</b>, as shown at the top of the game.</p><ul class="list"><li>It\'s at the top of Plan, Refinery, Training, Snowflakes and Boons. It turns <b>gold</b> once your check-in interval (Settings) has passed, and <b>red</b> once you\'ve been away longer than the offline limit (12 h, or 24 h for Founders), when offline progress stops.</li><li>The plan updates once, when you press <b>Done</b>.</li><li>A higher best wave earns boon picks: add them on the Boons tab first (or let the planner place them), and the forecast waits until they\'re in.</li></ul><p>On a phone it\'s up to three short steps: best wave, coins, snowflakes, pet levels and gifts; then ores; then bars. What you no longer need is left out: an ore and its bars once every upgrade of that tier is maxed, coins and snowflakes once theirs are, and a pet at its top level. Gems only appear while you still have gem upgrades to buy and the plan is spending gems.</p><p>Upgrades you bought in game: tap Buy on the Plan tab, or set their levels on each tab.</p>'],
      ['priority', 'Upgrade Priority', '<p>Your next ten buys, best first, on the Refinery, Training and Snowflakes tabs (the Plan tab shows the first three of each).</p><ul class="list"><li>Buy one in game, then tap <b>Buy</b> here so it leaves the list.</li><li>The list doesn\'t reshuffle as you buy, so you can keep working down it. Once all ten are gone, the next ten are planned.</li><li>If an upgrade needs an earlier one first, that one is listed with it.</li><li>The top row, and each row on the Plan tab, shows the <b>price</b>, then in green what one more level gives: <b>waves</b> added to a typical run, or extra income per hour (<b>/h</b>). <b>Small gain</b> means it adds too little to show a number.</li></ul><p>Lists are worked out again when you change a setting, your goal or your best wave, when you press Done after a check-in (never while you type), and when you move to another upgrade tab after buying. <b>Refresh order</b> does it straight away for one tab.</p><p>The bar under the tabs says if your plan is up to date. After you buy something it shows <b>Update plan</b>, which plans again and updates every list. A plan of 15 hours or older gets a warning: tap <b>Re-run plan</b> before you buy more, as forecasts drift off after that long. On the Plan tab, a list made before you bought from another one says so, with its own <b>Update</b>.</p>'],
      ['buyAny', 'Buy buttons', '<p>When you buy an upgrade in game, tap its <b>Buy</b> button here too. It raises the level here and takes the cost off what you hold (never below zero), so you don\'t have to retype your resources.</p><ul class="list"><li><b>Buy</b> shows on upgrades you can afford, going down the list in order: each row counts what the rows above it would cost. The first row you can\'t cover shows <b>Save for</b> with the time left, and the rows after it say <b>Then</b>.</li><li>Rows marked <b>Likely ready</b> are ones your income since your last check-in should have paid for.</li><li>You can buy any row that has the button, not only the first, for example a different bar type. The rest of the list is worked out again from what\'s left.</li></ul><p>Only the next level of an upgrade can be bought. To show the button on every upgrade whatever the planner thinks you hold, pick <b>On every upgrade</b> in Settings → Playstyle → Buy buttons.</p>'],
      ['undo', 'Undo', '<p>After some changes, a message with an <b>Undo</b> button shows for about 6 seconds. It takes back your last change.</p><ul class="list"><li>It shows after you tap Buy, let the planner place your boons, corrupt, start fresh, import a build or load the example save.</li><li>Missed it after a Buy? Set the level back on the upgrade\'s own tab and correct what you hold with Check in.</li></ul>'],
      ['privacy', 'Privacy', '<p>Your build, resources and settings are saved <b>only in this browser</b> on this device. There\'s no account and no sign-in.</p><ul class="list"><li><b>Nothing is sent</b> unless you press the send button on the Feedback tab. That sends your build code and any details you add, with no name, account, email, device or location.</li><li>Clearing your browser\'s site data erases your build. To back it up or move it to another device, use <b>Import/Export Build</b> in Settings.</li><li>Like any website, the page host (GitHub Pages) and the font service (Google Fonts) receive standard web request information such as your IP address. They don\'t receive any of your planner data.</li></ul>']]],
    ['Plan tab', [
      ['goal', 'Event goal', '<p>What you\'re aiming for. Every suggestion is chosen to get you there sooner.</p><ul class="list"><li><b>Max rewards</b> (recommended): every reward as soon as possible, up to Wave 500 in the corrupted run. If Wave 500 can\'t be reached in time, the planner aims for the highest reward it can still reach, and the forecast says why. Once you have every reward, it aims for your highest wave by itself.</li><li><b>Highest wave before event end</b>: the highest wave you can reach by the end. Rewards still come first on the way.</li><li>A reward counts as in reach only if the forecast gets there with time to spare: 12 hours or a tenth of the time left, whichever is more (never more than half the time left). This keeps the plan from counting on a lucky finish.</li></ul>'],
      ['forecast', 'Forecast', '<p>When you\'ll likely reach your goal if you follow the plan and play as your Playstyle settings say.</p><ul class="list"><li>Luck is counted: by the time shown, most players with your build would have made it. You can get there sooner with a lucky run.</li><li>It\'s an estimate: keep checking in and it stays close.</li><li>Built to get you every reward up to <b>Wave 500</b>, and it works past that too.</li><li><b>Cutting it close</b>: the reward comes with less time to spare than the planner counts on (see Event goal). Bad luck or a slower day could still miss it.</li></ul><p><b>The chart</b> shows your best wave from now to the end of the event, with one chart per run.</p><ul class="list"><li>The solid line climbs as your best wave goes up. With Max rewards it ends at a dot, where you reach the reward you\'re aiming for.</li><li>Dashed lines across mark your goal, the last reward or the highest wave expected, as labelled.</li><li>The dotted upright line is when you corrupt, and the solid upright line is the end of the event.</li></ul><p>Open <b>Forecast milestones and buys</b> to see when you should corrupt and earn gem rewards, and what the plan buys in the first 24 hours.</p>'],
      ['corrupt', 'Corruption', '<p>At Wave 100 in the normal run you can corrupt. The normal run has no rewards past Wave 100, so corrupt soon after. Max rewards then aims for the corrupted run\'s rewards.</p><ul class="list"><li><b>Resets</b>: refinery, training tree, boons, snowflake upgrades (except Auto Catch), pets, coins, snowflakes and bars.</li><li><b>Kept</b>: gems, gem bars and gem upgrades.</li><li><b>Before you corrupt</b>: <b>Corrupt my run</b> asks for your snowflakes and shows how many Auto Catch ranks to buy first, since Auto Catch is kept.</li></ul><p>The corrupted run is harder, but the event runs 1.3x faster and gives more boon picks. It adds a new bar (Holly, from Wave 51) and two training rows, and Coal Sprite becomes worth buying.</p><p>The planner can\'t corrupt for you. Buy the Auto Catch ranks in game and corrupt there too, then tap <b>I bought them, corrupt</b> here. The planner sets your Auto Catch rank and resets your build to match. Then add your starting boons on the Boons tab.</p>']], 'plan'],
    ['Stats tab', [
      ['stats', 'Your Stats and Enemy Stats', '<p><b>Your Stats</b> adds up everything you\'ve entered, laid out like the stats panel in the game. The two should match. If a number is off, check your upgrade levels, boons and pet levels here.</p><p><b>Enemy Stats</b> shows each enemy at the wave you type (your best wave to start with).</p><ul class="list"><li><b>Your debuffs</b>: what your upgrades take off the enemies, already counted in the numbers beside it.</li><li><b>Enrage</b>: in a long fight, an enemy\'s attack starts to grow every second. The line under the table says when.</li></ul>'],
      ['reach', 'Min/Max Wave Reach', '<p>Two bars, both for your build as it is now.</p><ul class="list"><li><b>Single run</b>: where one run can end. The planner plays your build thousands of times, live and offline, weighted by the hours in your Playstyle settings.</li><li><b>Best wave in 24h</b>: the best wave you can expect from 24 hours of play. The planner strings those runs into thousands of different 24-hour stretches and keeps the best wave of each. Your best wave comes from many runs, so it usually sits toward the high end of the single run bar.</li><li><b>Typical</b>: half end lower, half higher.</li><li><b>Green</b> is the middle 60%, <b>yellow</b> the next 30%, <b>red</b> the rare ends. The rarest 1 in 33 at each end is left off the bar, unless your best wave is out there: then the bar stretches to reach it.</li><li>An arrow at <b>Your best</b> means it lies past that end of the bar.</li><li>Every upgrade you buy moves the range up. The Forecast counts those, this card doesn\'t.</li><li>Hover, tap or slide along the bar to see how likely each wave is.</li><li><b>Quick, then full estimate</b>: the bar first shows a quick estimate from fewer runs. Many more are simulated in the background, with the progress shown, and the bar updates by itself when they\'re done.</li><li><b>Stuck?</b> The card below checks your last few runs against single runs of your build.</li></ul><p class="small dim">Best wave in 48h and 72h, and more figures: Settings → Appearance → Wave Reach details.</p>'],
      ['newBest', 'New Best %', '<p>Your chance of beating your best wave in the next 12 or 24 hours of play, if your build stays the same and you play as your Playstyle settings say.</p><p>Upgrades you buy raise it. A low chance means you need a stronger build more than you need luck.</p>'],
      ['reachDetail', 'Wave Reach details', '<p>Extra figures under Min/Max Wave Reach, turned on in Settings → Appearance → Wave Reach details. All of them are for an unchanged build.</p><ul class="list"><li><b>Standard deviation, single run</b>: how far a single run usually ends from the average.</li><li><b>Interquartile range, single run</b>: the middle half of single runs. A quarter end below it and a quarter above.</li><li><b>Next reward</b>: the chance that you reach your next reward wave within 24 hours of play.</li><li><b>Best wave in 48h and 72h</b>: the same estimate as the 24h bar, for longer play. More time means more runs, so a higher best. <b>Typical</b> is the middle, <b>Most likely</b> the middle 60%. Only 1 in 33 ends below <b>Min</b> or above <b>Max</b>.</li></ul>'],
      ['stuck', 'Stuck? Check your last runs', '<p>Two runs with the same build can end far apart: which enemies spawn, crits and dodges all change. A few bad runs in a row happen to everyone. This card is on the Stats and Plan tabs.</p><ul class="list"><li>Type the waves your last few runs ended at (3 or more), separated by commas, and tap <b>Check</b>.</li><li>The planner compares them with thousands of simulated runs of your build (the runs behind Min/Max Wave Reach) and tells you if it\'s normal luck, an unlucky streak, or lower than luck explains.</li><li>Only enter runs from your current build. When your stats change, the runs are cleared.</li><li>Your runs (waves only) are included in your build code, so submitting the code on the Feedback tab shares them with the developer.</li></ul>'],
      ['runTime', 'Average live run', '<p>How long a live run lasts from W1 until it ends, at your event speed, including walking between enemies.</p><p>It matched runs recorded by players within about 5%.</p>'],
      ['statCards', 'Refinery, Training and Snowflakes cards', '<p>Each card has the same layout: <b>income</b> at the top, a sub-card per upgrade group (Refinery and Snowflakes) with a bar for levels bought, then a <b>Progress</b> sub-card (Overall) for the whole card, in the same layout on all three.</p><ul class="list"><li><b>Levels bought</b>: out of the most you can have this run (78/120).</li><li><b>Spent</b>: what the levels you own cost.</li><li><b>To max</b>: what the rest would cost (✓ when maxed).</li><li><b>Maxed by event end</b>: how many upgrades will be maxed by event end at today\'s income, whatever your goal.</li></ul><p>Refinery has a sub-card per bar type with its bars per hour (<i>manual</i> while you still smelt it by hand). Its bar types use different currencies, so its Progress sub-card shows levels and maxed by event end, plus gems spent on gem upgrades next to the gems your event rewards have given you so far. Gem upgrades are shown in gems (15 per gem bar), and maxed by event end counts only the gems and gem bars you hold.</p><p>Snowflakes also shows how many flakes fall per hour, the golden and rainbow chances, and what an average caught flake is worth.</p><p>"Maxed by event end" assumes today\'s income until the event ends and finishes the cheapest upgrades first. Income grows as you buy, so it errs low. In the normal run it still counts to the event end, though corrupting resets the refinery, training tree and snowflake upgrades (except Auto Catch).</p>'],
      ['gifts', 'Gifts', '<p>Gifts appear in place of an event ore and have to be tapped. One comes <b>every 2 hours</b>, in the normal and the corrupted run. The timer keeps going while the game is closed, up to your offline limit (12 h, or 24 h for Founders).</p><ul class="list"><li><b>Only one gift can wait.</b> If the next one comes due before you claim it, you lose that one, so claim them as you go.</li><li>Every player has their own timer and the game doesn\'t show it. On the <b>Gifts</b> card (Stats tab), tap <b>A gift just appeared</b> each time you see one appear. The planner keeps the last 3 times and works out when the next one could come. If they don\'t line up exactly, it shows a range.</li><li>Don\'t tap it for a gift that was already waiting when you opened the game: there\'s no telling when that one appeared. If you notice a gift a few minutes late, the next one can come that much sooner than shown.</li><li><b>Short breaks delay gifts.</b> If you close the game for less than 3 minutes, it picks up where it left off and that time isn\'t counted. The next gift comes that much later, so many short breaks can put the estimate off. Longer breaks count as offline time. Tap the button at the next gift to correct it.</li><li><b>Corrupting</b> doesn\'t change the timer, so your gift times still count afterwards. Before game version 2.2.64, corrupted runs got a gift about every 1h 32m. If that\'s what you see, update the game.</li><li>If the game was closed for longer than your offline limit, the timer stopped for part of that time. Tap <b>Clear gift times</b> and start again at the next gift.</li><li>Log gifts you claim in <b>Check in</b> to keep count.</li></ul><p>The gift times are saved in your export code (Settings). The count and the times start again each event.</p>']], 'fight'],
    ['Refinery tab', [
      ['smelt', 'Refinery and smelting', '<p>Ore is smelted into bars, and bars buy refinery upgrades. Each bar comes from its own ore; new ores appear as your best wave goes up.</p><ul class="list"><li>Until a bar has its auto refining upgrade, you queue it by hand and the queue holds 20, so check in often.</li></ul>'],
      ['craft', 'Craft and buy', '<p>The bars you can make from the ore you hold now, and what to buy with them. Only shown when there\'s something to craft.</p><ul class="list"><li>If you own auto gem refining, it says when to switch it off so you don\'t spend gems you won\'t need.</li></ul>']], 'refinery'],
    ['Training tab', [
      ['tree', 'Training tree', '<p>Tap a node to set its level. Rows open as your best wave reaches the number shown; the last two rows are corrupted-run only.</p><ul class="list"><li><b>#1, #2…</b>: what to buy now with your coins, in order. <b>for #1</b>: a level that has to come first. <b>Save</b>: the next node worth saving for.</li><li><b>Choice rows</b>: buying one locks the other for the rest of the run (shown with a lock). In the corrupted run the planner picks <b>Executioner</b> over Berserker: attack speed caps at 0.4 s, and your other speed upgrades get there without Berserker.</li></ul><p>From row 3 down, a node needs 5 levels in a connected node above it (Prospector and Keen Eye need only 3). The choice nodes in row 6 need 10, and the row below a choice only needs the choice itself. Entered the wrong choice? Add a level to the other and the lock moves.</p>']], 'training'],
    ['Snowflakes tab', [
      ['snowPrio', 'Snowflake Upgrade Priority', '<p>Your next ten snowflake buys, best first for their cost.</p><ul class="list"><li><b>Event upgrades</b> are ranked by the waves they add.</li><li><b>Passives</b> are ranked by the extra snowflakes they\'ll earn over the next 24 hours.</li><li><b>Save for</b>: worth saving for, even if a row below is affordable.</li><li>Want passives first? Change the <b>Snowflake plan</b> at the top of the list.</li></ul><p>More below, in How snowflake buys are ranked.</p>'],
      ['snowPlan', 'Snowflake plan', '<p>How snowflakes are spent. <b>Automatic</b> is recommended.</p><ul class="list"><li><b>Automatic</b>: picks for your goal. For Max rewards it uses Fastest. For Highest wave before event end, rewards come first, so it only goes passives first if that finishes at least 15 waves higher. Once you have every reward, with either goal, it picks whichever finishes higher. The forecast says which it picked.</li><li><b>Fastest to Wave 500</b>: forecasts two ways to spend snowflakes, wherever they help most right now (event upgrades included) or passives first, and keeps whichever reaches your goal sooner. Upgrade Priority says when passives first wins. With Highest as your goal, it spends wherever snowflakes help most right now.</li><li><b>Passives first, skip slow payback</b>: the community order, minus passive ranks that wouldn\'t earn back their cost before the event ends.</li></ul><p>For Highest, Automatic forecasts both plans and compares them, as the better one depends on your build. Passives first usually finishes somewhere between 4 waves lower and 12 waves higher by the end. Many builds reach Wave 500 at about the same time either way, but passives first can take half a day longer or more.</p><p>Either way, near the end of the event passives stop paying back in time and snowflakes go to combat upgrades instead.</p>'],
      ['snowRank', 'How snowflake buys are ranked', '<ul class="list"><li><b>Event upgrades</b> (Attack, Max Health, Crit Damage…) are ranked by the waves they add for their cost. Snowball, Blizzard and pets are ranked by what they add, the same way.</li><li><b>Passives</b> (Auto Catch, Snowfall Rate, Golden, Rainbow) are ranked by the extra snowflakes they\'ll earn over the next 24 hours, counted at what those snowflakes would buy.</li><li><b>Near the end</b>: with less than a day left, only the time left counts, so passives drop down the list.</li><li><b>Fastest</b> also tries passives first over the whole event, and uses that order when it reaches your goal sooner. The list says so.</li><li><b>Chains</b>: passives open one after another (each needs one rank of the one before), so a rank it needs first is listed with it.</li><li><b>Save for and Then</b>: the top row can be worth saving for even if a cheaper row is affordable; the rows below it say Then. Bought one of those anyway? Tap its Buy button.</li><li><b>Corrupting</b> resets every snowflake upgrade except Auto Catch, so the list starts again in the corrupted run.</li></ul>'],
      ['snowUps', 'Snowflake upgrades', '<ul class="list"><li><b>Snowflake Upgrades</b> (passives): Auto Catch catches flakes for you (+4% a rank, 100% at 25) and is kept when you corrupt. Snowfall Rate makes more fall; Golden and Rainbow make them worth more.</li><li><b>Active</b>: Snowball, then Blizzard. Blizzard costs 2,500 and resets when you corrupt, so in the normal run it\'s only suggested once it would pay for itself within 12 hours.</li><li><b>Event Upgrades</b>: combat and income boosts; more open in the corrupted run.</li><li><b>Pets</b>: bought once, then they level up on their own.</li></ul>'],
      ['pets', 'Pets', '<p>Buy a pet once with snowflakes (Jingle Bug 500, Coal Sprite 3,000), then it levels up on its own to level 20. Enter the level you see in game.</p><ul class="list"><li>Jingle Bug levels as you defeat enemies, Coal Sprite as you mine.</li><li>Coal Sprite can be bought in the normal run, but it isn\'t worth its cost before you corrupt (pets reset when you corrupt), so the planner only suggests it in the corrupted run.</li></ul>'],
      ['catch', 'Catch snowflakes by hand while watching', '<p>Yes if you tap falling snowflakes while you watch. It stops mattering once Auto Catch is maxed (25 ranks, 100%).</p>']], 'snow'],
    ['Boons tab', [
      ['boons', 'Boons', '<p>When the game offers boons, take the one highest on <b>Boon Priority</b>, then tap <b>Picked</b> here.</p><ul class="list"><li>The number beside each boon is how many waves one more level adds.</li><li>Picks come from each Unlock a Boon rank and each boss beaten (every 5th wave).</li></ul><p>One pick per boss in the normal run and two in the corrupted run, which also starts you with 5. Once every boon is maxed, each extra pick gives +2 attack and +5 HP instead.</p><p><b>Boon count doesn\'t match?</b> The planner counts the picks your best wave has earned.</p><ul class="list"><li><b>Picks not entered yet</b>: add the boons you picked in game, or tap <b>Place them for me</b> to fill them in the way Boon Priority suggests. If the game really gave you fewer, tap <b>My boons already match the game</b>.</li><li><b>More boon levels than picks earned</b>: check that your best wave is right.</li></ul>']], 'boons'],
    ['Rewards tab', [
      ['rewards', 'Rewards', '<p>What the event gives you in the main game when you reach certain waves, as the game\'s reward panel lists them. Gems from these rewards count toward the forecast\'s gem plan once you reach their wave.</p><ul class="list"><li><b>Normal</b> and <b>Corrupted</b>: one card per reward wave. Each card sorts its rewards by main-game world: three for World 1, then one each for Worlds 2, 3 and 4.</li><li>Waves your best wave has reached are marked <b>✓ Reached</b>, and the next one <b>Next</b>.</li><li><b>Totals</b>: each run\'s rewards added up per world, plus <b>All worlds</b>, with how much of each your best wave has reached so far.</li></ul><p>In the corrupted run the game lists rewards up to Wave 250 at first and shows later ones one at a time as you reach them. The planner does the same unless you choose to see everything: see Keep rewards a surprise.</p>'],
      ['reveal', 'Keep rewards a surprise', '<ul class="list"><li><b>Keep them a surprise, like the game</b> (default): shows only what the game would. Rewards for worlds past your highest unlocked world stay hidden, on the wave cards and in the totals. During the normal run the corrupted rewards stay hidden too, until you choose to see them (two taps). Later corrupted rewards appear as you reach them.</li><li><b>Show me everything</b>: every reward of both runs, up front.</li></ul><p class="small dim">Set in Settings → Playstyle → Rewards tab, with your highest unlocked world.</p>']], 'rewards'],
    ['Settings tab', [
      ['day', 'Your typical day', '<p>How your day with the game usually goes. Pick the closest one; it sets three numbers the forecast uses.</p><ul class="list"><li><b>Quick checks, closed overnight</b>: open 2 h a day, check in every 4 h, up to 10 h away.</li><li><b>A few sessions a day</b>: open 6 h, every 3 h, up to 8 h away.</li><li><b>Open most of the day</b>: open 16 h, every 1 h, up to 8 h away.</li><li><b>Always on (idle device)</b>: open all day, every 1 h, up to 8 h without checking in (sleep).</li><li><b>Custom</b>: enter your own numbers.</li></ul>'],
      ['away', 'Longest time away at once', '<p>The longest stretch you usually go without checking in, like sleep or a work day.</p><ul class="list"><li>Refinery queues you fill by hand stop when they run out, and upgrades wait until you\'re back.</li><li>If the game is closed that long, offline progress stops after <b>12 h</b> (<b>24 h</b> for Founders).</li></ul>'],
      ['live', 'Hours the game is open per day', '<p>How long the game runs each day, watched or not (overnight counts). Offline runs take longer and usually end a few waves higher, so this also changes Wave Reach a little.</p><ul class="list"><li>Catching snowflakes and tapping ore by hand only happen while you watch, so answer those for the time you actually play.</li></ul>'],
      ['checkin', 'Hours between check-ins', '<p>How often you stop by to smelt, craft and buy. The forecast checks in at this pace all day.</p><ul class="list"><li>Until a bar has auto refining, the smelter holds 20 bars, so long gaps waste ore.</li><li>Offline progress stops after <b>12 h</b> (<b>24 h</b> for Founders), and the forecast counts that.</li><li>Set your longest time away separately (Your typical day → Custom).</li></ul>'],
      ['founder', 'Founder account', '<p>Founder accounts earn offline for up to <b>24 h</b>, others <b>12 h</b>. It only changes the forecast when you\'re away longer than that at once.</p>'],
      ['gems', 'Gems', '<ul class="list"><li><b>Don\'t spend gems</b>: plan without gem upgrades.</li><li><b>Minimum for the top reward</b>: only as many gems as it takes to reach the highest reward you can, with time to spare. With Highest as your goal, or once you have every reward, it spends only the gem bars you already hold, and no more gems.</li><li><b>All gem upgrades</b>: max every gem upgrade.</li><li><b>Custom</b>: spend up to the number of gems you enter.</li></ul><p>Gem upgrades are bought with gem bars, and each bar takes 15 gems.</p><ul class="list"><li><b>Unlocks Auto Gem Bar Refining</b> usually comes first when the plan spends gems. Without it, gem bars only craft while you keep filling the queue. Ranks it needs say <b>Needed first for</b>.</li><li>Gem bars and gem upgrades are kept when you corrupt, so you can craft bars for later upgrades during the normal run.</li></ul>'],
      ['fightRules', 'Fight rules', '<p>How fights are worked out for Min/Max Wave Reach, the forecast and Upgrade Priority.</p><ul class="list"><li><b>Current</b> (recommended): refined further with more builds and player data sent to the developer.</li><li><b>Old (2.6.0)</b>: the fights used up to version 2.6.0. Live runs usually come out longer, offline runs often shorter. Use it only if Current looks off for your build, and tell the developer on the Feedback tab.</li></ul>'],
      ['tap', 'Tap ore nodes while watching', '<p>Yes if you tap ore nodes while you watch. It helps early, when Auto Mine only picks up some nodes, and matters little once Auto Mine is high.</p>'],
      ['numFmt', 'Number format', '<p>Pick the same as <b>Notation</b> under Numbers in the game\'s settings.</p><ul class="list"><li><b>Standard</b>: 123m, 1.23b.</li><li><b>Scientific</b>: 1.23e8, 1.23e9 (from a million up).</li><li><b>Engineering</b>: 123e6, 1.23e9 (powers of 3).</li></ul><p>You can type numbers any way: <b>1500000</b>, <b>1.5m</b>, <b>1.5e6</b> or <b>1.5E+6</b>.</p>'],
      ['look', 'Appearance and accessibility', '<p>These only change how the planner looks, never your plan.</p><ul class="list"><li><b>Theme</b>: the event theme matches the game, with snow before corrupting and purple after. You can also pick light or dark mode.</li><li><b>Text size</b>, <b>Font</b> and <b>Extra text spacing</b>: for easier reading.</li><li><b>High contrast</b> and <b>Colour-blind friendly colours</b>: the preview under the settings shows how they look.</li><li><b>Motion</b>: follows your device, or always reduces it.</li><li><b>Reset appearance</b> puts everything back, number format included.</li></ul>'],
      ['move', 'Import/Export Build and starting over', '<ul class="list"><li><b>Back up or move your build</b>: tap <b>Copy code</b> and keep the code somewhere safe. On the other device, paste it and tap <b>Import Build</b>. The code holds your levels, resources, settings and gift times.</li><li><b>Importing</b> replaces the build on that device, so copy its code first if you want to keep it. <b>Load example save</b> replaces your build too.</li><li><b>Open setup</b> goes through the first-time setup again, starting from your current levels.</li><li><b>Start fresh</b> clears your levels, resources and progress, for example when a new event starts. Your settings and appearance stay.</li></ul>']], 'settings'],
    ['Feedback tab', [
      ['feedback', 'Feedback', '<p>Sends your build code to the developer so the planner\'s estimates can be checked against real builds.</p><ul class="list"><li>Nothing is sent until you press the button, and the table lists everything included: no name, account, email, device or location.</li><li>Open <b>Add extra details</b> to add numbers from the game and a note about problems or ideas.</li><li>No build set up yet? Then it\'s just a box to write in, and only your text is sent.</li></ul>']], 'share'],
    ['Good to know', [
      ['events', 'When events run', () => {
        const now = Date.now(), w = EP.eventWindow(now), nx = w && EP.eventWindow(w.end + 1000);
        const d = t => esc(new Date(t).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }));
        let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { }
        const row = (label, x) => x ? '<li><b>' + label + '</b>: ' + d(x.start) + ' to ' + d(x.end) + '</li>' : '';
        return '<p>Events run every other month: February, April, June, August, October and December.</p><ul class="list">' +
          row(w && w.start <= now ? 'This event' : 'Next event', w) + (w && w.start <= now ? row('Next event', nx) : '') + '</ul>' +
          '<p class="small dim">Times are shown in your time zone' + (tz ? ' (' + esc(tz.replace(/_/g, ' ')) + ')' : '') + '.</p>';
      }],
      ['numbers', 'About the numbers', '<p>The estimates are refined with builds and data that players send to the developer. Luck and how you play still decide each run, so treat dates and waves as a guide, not a promise. Something look off? Send your build from the Feedback tab.</p>']]]
  ];
  function renderHelp() {
    const v = HELP_VIEWS.some(h => h[0] === S.ui.helpView) ? S.ui.helpView : 'guide';
    ({ guide: renderGuide, changes: renderChanges, credits: renderCredits })[v]();
    main.insertAdjacentHTML('afterbegin', '<div class="hnav" role="group" aria-label="Help pages">' + HELP_VIEWS.map(([id, t]) =>
      '<button class="btn' + (id === v ? '' : ' sec2') + '" data-act="helpView" data-v="' + id + '" aria-pressed="' + (id === v) + '">' + t + '</button>').join('') + '</div>');
    if (!S.setupDone) main.insertAdjacentHTML('afterbegin', '<div class="panel peek"><div><b>New to the planner?</b><p class="small">Set it up with your build to see what to buy next and when you\'ll reach your goal.</p></div><button class="btn" data-act="tab" data-v="setup">Set up the planner</button></div>');
  }
  function renderGuide() {
    const at = S.ui.guideAt || '';
    // grouped by tab, with a row of jump buttons at the top (each group is headed by its tab's icon)
    const icon = tab => { const t = TABS.find(x => x[0] === tab); return t ? '<i>' + APP.icon(t[2]) + '</i>' : ''; };
    main.innerHTML = '<nav class="gnav" aria-label="Guide sections">' + GUIDE.map(([title, , tab], i) => '<button class="btn sec2" data-act="gJump" data-i="' + i + '">' + icon(tab) + esc(title.replace(/ tab$/, '')) + '</button>').join('') + '</nav>' +
      '<div class="guide">' + GUIDE.map(([title, items, tab], gi) => '<div class="panel" id="gg-' + gi + '" tabindex="-1"><h2 class="gh">' + icon(tab) + esc(title) + '</h2>' +
      items.map(([id, h, body]) => '<section class="gitem' + (id === at ? ' on' : '') + '" id="g-' + id + '" tabindex="-1"><h3>' + esc(h) + '</h3>' + (typeof body === 'function' ? body() : body) +
        (id === at && guideFrom ? '<button class="btn sec2 gback" data-act="guideBack">← Back to ' + esc(guideFrom.label) + '</button>' : '') + '</section>').join('') + '</div>').join('') + '</div>';
  }
  // Scroll to a guide topic or section, its title just below the sticky header
  function toGuide(el) {
    const top = document.getElementById('top'), off = top ? top.getBoundingClientRect().height : 0;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - off - 10, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce' ? 'auto' : 'smooth' });
  }
  function focusGuide() {
    const el = S.ui.guideAt && document.getElementById('g-' + S.ui.guideAt); if (!el) { window.scrollTo(0, 0); return; }
    el.focus({ preventScroll: true });
    requestAnimationFrame(() => toGuide(el));
  }
  function renderChanges() {
    // Each release: version and date, then its notes. Notes are a plain list, or grouped as { new, improved, fixed }.
    const GROUPS = [['new', 'New'], ['improved', 'Improved'], ['fixed', 'Fixed']];
    // A note is plain text, or { text, guide: topic id, link } to end with a link to that Guide topic.
    const note = x => typeof x === 'string' ? esc(x) : esc(x.text) + (x.guide ? ' <button class="linkb" data-act="guide" data-id="' + esc(x.guide) + '">' + esc(x.link || 'See the guide') + '</button>' : '');
    const list = xs => '<ul class="list">' + xs.map(x => '<li>' + note(x) + '</li>').join('') + '</ul>';
    main.innerHTML = APP.CHANGELOG.map((b, i) => '<div class="panel log"><h2>' + (i === APP.CHANGELOG.length - 1 && b.intro ? 'What\'s new in ' : 'Version ') + esc(b.version) + '</h2>' +
      '<p class="small dim" style="margin-top:0">' + esc(new Date(b.date + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })) + (b.intro ? ' · ' + esc(b.intro) : '') + '</p>' +
      (Array.isArray(b.items) ? list(b.items) : GROUPS.filter(([k]) => b.items[k] && b.items[k].length).map(([k, t]) => '<h3>' + t + '</h3>' + list(b.items[k])).join('')) + '</div>').join('');
  }
  function renderCredits() {
    main.innerHTML = '<div class="cols credits"><div>' +
      '<div class="panel"><h2>Idle Obelisk Miner</h2><p>Idle Obelisk Miner is made by <b>Checkbox Entertainment</b>: developed by Alex, with art by Celio. Thank you for the game and for the events this planner is built around.</p>' +
      '<p>The sprites in this planner are taken from the game and belong to Checkbox Entertainment. They are used here with credit, to make the planner match what you see in game.</p>' +
      '<p class="small dim">Event Planner version ' + esc(APP.VERSION || '') + '. This is an unofficial fan-made planner. It is not made, endorsed or supported by Checkbox Entertainment.</p></div>' +
      '<div class="panel"><h2>About the numbers</h2><p>The estimates are refined with builds and data that players send to the developer. Dates and waves are never exact, because luck and how you play decide each run.</p>' +
      '<p>When a game update changes the event, the planner will be updated to match.</p></div>' +
      '<div class="panel"><h2>Sources</h2><p>Some upgrade data comes from the <a href="https://shminer.miraheze.org/" target="_blank" rel="noopener">Idle Obelisk Miner Wiki</a> by its contributors, licensed under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a> (<a href="https://shminer.miraheze.org/wiki/Project:Copyrights" target="_blank" rel="noopener">wiki copyright page</a>).</p>' +
      '<p class="small">Changes: values were reformatted into the planner\'s data and checked against players\' own measurements. Data taken from the wiki is shared under the same licence, and the planner is free and non-commercial. The wiki and its contributors do not endorse this planner.</p>' +
      '<p class="small dim">Other numbers come from players\' own measurements and shared builds.</p></div></div>' +
      '<div><div class="panel"><h2>Contact</h2><p>Questions, corrections or new data? Message me on Discord:</p>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="font-size:calc(20px*var(--fs,1))">_lite</b><button class="btn sec2" data-act="copyDiscord">Copy Discord name</button></div>' +
      '<p class="small dim" style="margin-top:10px">You can also send your build and any problems or ideas from the Feedback tab.</p></div></div></div>';
  }
  // ---------- share build (optional): a Google Form prefilled with the export code, and a table of everything in it
  function shareRows(obj) {
    const nm = id => (EP.items[id] && EP.items[id].def.name) || id;
    const ranks = o => { const e = Object.entries(o || {}).filter(([, v]) => v > 0); return e.length ? e.map(([k, v]) => nm(k) + ' (' + v + ')').join(', ') : 'none'; };
    const sv = obj.save || {}, w = obj.wallet || {}, st = obj.settings || {}, L = st.look || {};
    const rows = [
      ['Progress', 'Run type', sv.run === 'corrupted' ? 'Corrupted' : 'Normal'],
      ['Progress', 'Best wave', String(sv.bestWave || 0)],
      ['Upgrades', 'Refinery ranks', ranks(sv.refinement)],
      ['Upgrades', 'Gem bar upgrade ranks', ranks(sv.gems)],
      ['Upgrades', 'Training tree levels', ranks(sv.tree)],
      ['Upgrades', 'Snowflake upgrade ranks', ranks(sv.snow)],
      ['Upgrades', 'Pet levels', ranks(sv.buddies)],
      ['Upgrades', 'Boon levels', ranks(sv.boons)]
    ];
    if (sv.extraBoonPicks != null) rows.push(['Upgrades', 'Picks after the boon pool emptied', String(sv.extraBoonPicks)]);
    rows.push(['Resources', 'Event coins, snowflakes, gems', int(w.coins || 0) + ', ' + int(w.snow || 0) + ', ' + int(w.gems || 0)],
      ['Resources', 'Ore', Object.entries(w.ores || {}).map(([k, v]) => (theme().bars[k] || k) + ' ' + int(v)).join(', ') || 'none'],
      ['Resources', 'Bars', Object.entries(w.bars || {}).map(([k, v]) => (k === 'gem' ? 'Gem' : theme().bars[k] || k) + ' ' + int(v)).join(', ') || 'none'],
      ['Settings', 'Goal', ((APP.GOALS[st.goal] || {}).label || String(st.goal)) + (APP.goalSpec(S).fromMax ? ' (all rewards earned: now Highest)' : '')],
      ['Settings', 'Playstyle', 'day: ' + ((APP.DAYS.find(d => d[0] === st.dayPreset) || ['', 'Custom'])[1]) + ' (' + (st.liveHours ?? '') + ' h live a day, check-ins every ' + (st.checkInH ?? '') + ' h, up to ' + (st.awayH ?? APP.DAY_AWAY) + ' h away), catch snowflakes by hand: ' + (st.catchByHand ? 'yes' : 'no') + ', tap ore nodes: ' + (st.tapNodes !== false ? 'yes' : 'no') + ', founder: ' + (st.founder ? 'yes' : 'no') + ', fight rules: ' + (st.oldFight ? 'old' : 'current') + ', snowflake plan: ' + (st.snowOrder === 'passives' ? 'passives first' : st.snowOrder === 'value' ? 'fastest to W500' : 'automatic') + ', rewards: ' + (st.rwReveal === 'all' ? 'show everything' : 'surprise, highest world unlocked: World ' + (+st.rwWorlds || 4))],
      ['Settings', 'Gems', ({ none: 'Don\'t spend gems', min: APP.barsOnly(S) ? 'Minimum (gem bars held)' : 'Minimum for the top reward', all: 'All gem upgrades', custom: 'Custom, up to ' + int(+st.gemCustom || 0) })[st.gems] || String(st.gems)],
    );
    if (st.look) rows.push(['Settings', 'Appearance', 'Theme ' + (L.theme || 'event') + ', text size ' + (L.textSize || 1) + ', font ' + (L.font || 'atkinson') + ', motion ' + (L.motion || 'system') + ', high contrast ' + (L.contrast ? 'on' : 'off') + ', colour-blind ' + (L.cvd || 'off') + ', extra spacing ' + (L.spacing ? 'on' : 'off')]);
    const lg = APP.cleanLog(obj.log), when = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    rows.push(['History', 'Best wave updates', lg.best.length ? lg.best.length + ' (from ' + when(lg.best[0][0]) + ' to ' + when(lg.best[lg.best.length - 1][0]) + '; times and waves only)' : 'none yet'],
      ['History', 'Resource readings you typed in', lg.res.length ? lg.res.length + ' (time and amounts held)' : 'none yet'],
      ['History', 'Upgrades bought with Buy', lg.buys.length ? lg.buys.length + ' (time, upgrade, rank and cost)' : 'none yet']);
    if (obj.runs && obj.runs.waves && obj.runs.waves.length) rows.push(['History', 'Recent runs you entered (Stuck? card)', obj.runs.waves.join(', ') + (obj.runs.at ? ' (entered ' + new Date(obj.runs.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ')' : '')]);
    const known = new Set(['run', 'bestWave', 'refinement', 'gems', 'tree', 'snow', 'buddies', 'boons', 'extraBoonPicks']);
    Object.keys(sv).filter(k => !known.has(k)).forEach(k => rows.push(['Other', k, typeof sv[k] === 'object' ? JSON.stringify(sv[k]) : String(sv[k])]));
    return rows;
  }
  // Optional extra answers on the Share tab. Each goes to its own question on the Google Form, so it shows as its own
  // column in the sheet. A field only appears once its entry id is set in share-config.js.
  // kind: num (digits and one dot), dur (a time like "46m 34s", sent as hours), mode (Live/Offline), note (cleaned free text).
  // An optional 4th item is an example shown as a placeholder.
  const REPORT = [
    ['stats', 'From the in-game stats panel', [['maxHp', 'Max HP', 'num'], ['atk', 'Attack Damage', 'num'], ['crit', 'Crit Chance %', 'num'], ['coinInc', 'Coin Income %', 'num']]],
    ['run', 'Your last run', [['lastWave', 'Ended at wave', 'num'], ['lastMode', 'Played', 'mode']]],
    ['off', 'Last "While you were away" summary (if you have one)', [['offH', 'Time away, as shown', 'dur', '46m 34s'], ['offKills', 'Enemies defeated', 'num'], ['offBosses', 'Bosses beaten', 'num'], ['offRetreats', 'Times retreated', 'num'],
      ['offCoins', 'Coins gained', 'num'], ['offSnow', 'Snowflakes gained', 'num'], ['offOres', 'Ores gained (add up the ore tiles)', 'num'], ['offBars', 'Bars gained (add up the bar tiles)', 'num']]],
    ['note', 'Problems or feedback', [['notes', 'Problems or feedback', 'note']]]
  ];
  const repEntry = k => ((APP.SHARE || {}).fields || {})[k] || '';
  const repAll = () => REPORT.flatMap(g => g[2]).filter(f => repEntry(f[0]));
  // Numbers as the game shows them: digits with one dot, and an optional k / m / b / t (thousand, million, billion,
  // trillion), e.g. 578k. Commas are dropped. Sent to the form as a plain number (578000).
  // Scientific and Engineering numbers work too: 1.23e15, 123e12, 1.23E+15.
  const cleanNum = v => { const t = String(v || '').toLowerCase().replace(/[,\s]/g, ''); const m = t.match(/\d*\.?\d*/); const n = m ? m[0].replace(/^\./, '0.').slice(0, 12) : ''; if (!n) return '';
    const rest = t.slice(m.index + m[0].length), e = rest.match(/^e\+?(\d{0,3})/); if (e) return n + 'e' + e[1];
    const u = (rest.match(/^([kmbt])/) || [])[1]; return n + (u || ''); };
  const numVal = v => { const c = cleanNum(v), m = c.match(/^(\d+(?:\.\d+)?)(?:([kmbt])|e(\d+))?$/); if (!m) return null; const x = +m[1] * (m[3] != null ? Math.pow(10, +m[3]) : ({ k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2]] || 1)); return isFinite(x) ? x : null; };
  // "46m 34s", "1h 5m", "2d 3h", "0:46" or "0:46:34" (h:m:s) → hours. A bare number is taken as hours.
  const cleanDur = v => String(v || '').toLowerCase().replace(/[^0-9dhms:. ]/g, '').slice(0, 24);
  function durHours(v) {
    const t = cleanDur(v).trim(); if (!t) return null;
    const parts = [...t.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)];
    if (parts.length) return parts.reduce((h, [, n, u]) => h + +n * ({ d: 24, h: 1, m: 1 / 60, s: 1 / 3600 })[u], 0);
    const c = t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/); if (c) return +c[1] + +c[2] / 60 + (+c[3] || 0) / 3600;
    return /^\d+(\.\d+)?$/.test(t) ? +t : null;
  }
  const fmtDurH = h => h == null ? '' : '= ' + (+h.toFixed(3)) + ' h';
  function reportVals() {
    const R = S.ui.report || {}, out = {};
    repAll().forEach(([k, , kind]) => {
      const v = R[k];
      if (kind === 'mode') { if (v === 'Live' || v === 'Offline') out[k] = v; }
      else if (kind === 'dur') { const h = durHours(v); if (h != null && h > 0 && h < 1e4) out[k] = String(+h.toFixed(4)); }
      else if (kind === 'note') { const t = APP.cleanNote(v).trim(); if (t) out[k] = t; }
      else { const x = numVal(cleanNum(v).replace(/\.$/, '')); if (x != null) out[k] = x >= 1e21 ? String(Math.round(x)) : String(+x.toFixed(4)).replace(/e\+?\d+$/, ''); }   // a plain number, so the form's number check always passes
    });
    return out;
  }
  function reportPanel() {
    const fields = repAll(); if (!fields.length) return '';
    const R = S.ui.report || {}, on = new Set(fields.map(f => f[0]));
    const fld = ([k, label, kind, eg]) => {
      const id = 'rp-' + k, v = R[k];
      if (kind === 'mode') return '<label for="' + id + '">' + label + '<select id="' + id + '" data-rep="' + k + '"><option value="">-</option>' + ['Live', 'Offline'].map(o => '<option' + (v === o ? ' selected' : '') + '>' + o + '</option>').join('') + '</select></label>';
      if (kind === 'dur') { const h = durHours(v); return '<label for="' + id + '">' + label + '<input id="' + id + '" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" data-num="1" data-rep="' + k + '" data-dur="1"' + (eg ? ' placeholder="' + eg + '"' : '') + ' value="' + esc(cleanDur(v)) + '"><span class="small dim" id="rp-dur-' + k + '">' + (h != null ? fmtDurH(h) : 'e.g. 46m 34s') + '</span></label>'; }
      if (kind === 'note') { const t = APP.cleanNote(v); return '<label for="' + id + '" class="rpn"><textarea aria-label="' + label + '" id="' + id + '" data-rep="' + k + '" maxlength="' + APP.NOTE_MAX + '" rows="3" autocapitalize="sentences" autocomplete="off" spellcheck="true">' + esc(t) + '</textarea><span class="small dim" id="rp-count">' + t.length + ' / ' + APP.NOTE_MAX + ' · plain English text: letters, numbers and simple punctuation</span></label>'; }
      return '<label for="' + id + '">' + label + '<input id="' + id + '" type="text" inputmode="' + (/^off(Coins|Snow)$/.test(k) ? 'text' : 'decimal') + '" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" data-num="1" data-rep="' + k + '"' + (eg ? ' placeholder="' + eg + '"' : '') + ' value="' + esc(cleanNum(v)) + '"></label>';
    };
    const filled = Object.keys(reportVals()).length, open = S.ui.repOpen || filled > 0;
    return '<details class="rpx" data-rpx' + (open ? ' open' : '') + '><summary><span>Add extra details <span class="dim">(optional' + (filled ? ', ' + filled + ' filled in' : '') + ')</span></span></summary>' +
      '<p class="small" style="margin-top:8px">Fill in any you can read off the game and leave the rest blank. They help check the planner\'s numbers against the real thing.</p>' +
      REPORT.filter(g => g[2].some(f => on.has(f[0]))).map(([, title, fs]) => '<h3 class="rph">' + esc(title) + '</h3><div class="form two rpf">' + fs.filter(f => on.has(f[0])).map(fld).join('') + '</div>').join('') + '</details>';
  }
  function reportRows() {
    const rv = reportVals(), lab = {}; REPORT.forEach(g => g[2].forEach(f => { lab[f[0]] = f[1]; }));
    return Object.keys(rv).map(k => ['Your answers', lab[k], Array.isArray(rv[k]) ? rv[k].join(', ') : rv[k]]);
  }
  // One-click share: the build code is posted straight to the developer's Google Form in the background (no form page,
  // no sign-in, nothing but the code). The response can't be read back (no-cors), so success means the request went out.
  const shareTarget = () => { const c = APP.SHARE || {}; return c.formId && c.codeEntry ? 'https://docs.google.com/forms/d/e/' + encodeURIComponent(c.formId) + '/formResponse' : ''; };
  let shareState = '';
  // Where a ? button was tapped, so the Guide can offer a way back. Kept in memory only: a reload or a tab change drops it.
  let guideFrom = null;   // '', 'sending', 'sent', 'failed'
  // ---------- rewards: the game's milestone rewards, wave by wave like the in-game panel, with totals per world
  // a normal-run player who keeps rewards a surprise is asked before the corrupted rewards are shown
  // the totals column sticks below the sticky header and scrolls on its own when it is taller than the screen
  function setTopH() { const t = document.querySelector('.top'); if (t) document.documentElement.style.setProperty('--topH', t.offsetHeight + 'px'); }
  window.addEventListener('resize', () => { if (S && S.ui.tab === 'rewards') setTopH(); });
  function spoilGate() { return S.settings.rwReveal !== 'all' && S.save.run === 'normal' && !S.ui.rwSpoilOk; }
  function renderRewards() {
    const R = EP.data.rewards, names = R.itemNames || {};
    const view = S.ui.rwRun === 'totals' ? 'totals' : S.ui.rwRun === 'corrupted' && !spoilGate() ? 'corrupted' : 'normal';
    const game = S.settings.rwReveal !== 'all', worlds = game ? Math.max(1, Math.min(4, +S.settings.rwWorlds || 4)) : 4;
    const nf = n => Math.round(n).toLocaleString();
    const lockedW = w => w > worlds;
    const items = r => r.items || (r.gems ? [['gems', r.gems, 1]] : []);
    const pic = id => '<img class="rwi" src="app/img/rewards/' + id + '.png" alt="" draggable="false" loading="lazy">';
    // one run's reward list as the player may see it: reached waves are your best wave in that run (a corrupted save has
    // finished the whole normal run); like the game, corrupted waves up to revealUpTo (or your best) are listed, then only the next one
    const runInfo = run => {
      const all = R[run] || [], best = S.save.run === run ? (S.save.bestWave || 1) : (run === 'normal' && S.save.run === 'corrupted' ? Infinity : 0);
      let list = all, hidden = 0;
      if (game && run === 'corrupted') {
        const upTo = Math.max(R.corruptedRevealUpTo || 200, best), nx = all.find(r => r.wave > upTo);
        list = all.filter(r => r.wave <= upTo || r === nx); hidden = all.length - list.length;
      }
      const next = list.find(r => r.wave > best), reachedN = all.filter(r => best >= r.wave).length;
      return { run, all, best, list, hidden, next, reachedN };
    };
    const reachLine = ri => ri.best > 0 ? ri.reachedN + ' of ' + ri.all.length + ' reward waves reached' + (ri.next ? '. Next: Wave ' + ri.next.wave + '.' : '. All reached.') : 'You haven\'t started this run yet.';
    const tabs = '<div class="hnav rwrun" role="group" aria-label="Which rewards">' + [['normal', 'Normal'], ['corrupted', 'Corrupted'], ['totals', 'Totals']].map(([v, t]) =>
      '<button class="btn' + (v === view ? '' : ' sec2') + '" data-act="rwRun" data-v="' + v + '" aria-pressed="' + (v === view) + '">' + t + '</button>').join('') + '</div>';
    let body;
    if (view === 'totals') {
      // totals per world and type for each run, with how much of each your best wave has already reached
      const rwRows = t => '<ul class="rwl">' + Object.entries(t).map(([id, e]) => {
        const done = e.got >= e.n, x = names[id] || { one: id, many: id };
        return '<li class="' + (done ? 'ok' : '') + '">' + pic(id) + '<span class="rwn">' + esc(e.n === 1 || x.noCount ? x.one : x.many) + '</span><span class="rwa">' +
          (x.noCount ? '' : nf(e.n)) + (e.got > 0 && !done ? '<small>' + nf(e.got) + ' reached</small>' : done && e.got > 0 ? '<small>✓ all reached</small>' : '') + '</span></li>';
      }).join('') + '</ul>';
      const runTotals = run => {
        const ri = runInfo(run), ttl = run === 'corrupted' ? 'Corrupted run' : 'Normal run';
        if (run === 'corrupted' && spoilGate()) return '<section class="rwts"><h3 class="rwth">' + ttl + '</h3><div class="rwtw rwhide"><p class="small dim">' + APP.icon('lock') + ' Kept a surprise: the game doesn\'t show corrupted rewards until you corrupt.</p><button class="btn sec2" data-act="rwSpoil">Show them</button></div></section>';
        const tot = {};
        for (const r of ri.list) for (const [id, n, w] of items(r)) {
          const t = (tot[w] = tot[w] || {}), e = (t[id] = t[id] || { n: 0, got: 0 });
          e.n += n; if (ri.best >= r.wave) e.got += n;
        }
        const cards = [1, 2, 3, 4].map(w => {
          if (lockedW(w)) return '<div class="rwtw"><h3>World ' + w + '</h3><p class="small dim">' + APP.icon('lock') + ' Unlock World ' + w + ' in the main game to see these.</p></div>';
          const t = tot[w]; if (!t) return '<div class="rwtw"><h3>World ' + w + '</h3><p class="small dim">Not recorded yet.</p></div>';
          return '<div class="rwtw"><h3>World ' + w + '</h3>' + rwRows(t) + '</div>';
        });
        // across all worlds: every world you can see (unlocked ones only when keeping rewards a surprise)
        const allT = {}, seen = [1, 2, 3, 4].filter(w => !lockedW(w) && tot[w]);
        for (const w of seen) for (const [id, e] of Object.entries(tot[w])) { const x = (allT[id] = allT[id] || { n: 0, got: 0 }); x.n += e.n; x.got += e.got; }
        const allNote = worlds < 4 ? '<p class="small dim rwan">' + APP.icon('lock') + ' Only counts up to World ' + worlds + ', your highest unlocked world.</p>' : '';
        if (seen.length) cards.push('<div class="rwtw rwall"><h3>All worlds</h3>' + allNote + rwRows(allT) + '</div>');
        return '<section class="rwts"><h3 class="rwth">' + ttl + (ri.hidden ? ' <small class="dim">(so far)</small>' : '') + '</h3><p class="small dim rwts-s">' + reachLine(ri) + (ri.hidden ? ' ' + ri.hidden + ' later reward wave' + (ri.hidden > 1 ? 's' : '') + ' not shown yet, like in the game.' : '') + '</p><div class="rwtg' + ([1, 2, 3, 4].every(w => !lockedW(w) && tot[w]) ? ' cap' : '') + '">' + cards.join('') + '</div></section>';   // cap: All worlds fits the world rows (desktop)
      };
      body = '<p class="small dim" style="margin-top:0">Everything each run gives, world by world, and how much your best wave has reached.' + (game && worlds < 4 ? ' Worlds you haven\'t unlocked are hidden.' : '') + '</p>' + runTotals('normal') + runTotals('corrupted');
    } else {
      const ri = runInfo(view);
      const nm = (id, n) => { const x = names[id] || { one: id, many: id }; return x.noCount ? x.one : nf(n) + ' ' + (n === 1 ? x.one : x.many); };
      const cell = (it, w) => lockedW(w) ? '<div class="rwc rwq rwlk">' + APP.icon('lock') + '<span>World ' + w + ' locked</span></div>' : it ? '<div class="rwc">' + pic(it[0]) + '<span>' + esc(nm(it[0], it[1])) + '</span></div>' : '<div class="rwc rwq"><span>Not recorded yet</span></div>';
      const waveCard = r => {
        const its = items(r), w1 = its.filter(x => x[2] === 1), got = ri.best >= r.wave, isNext = ri.next === r;
        const byW = w => its.find(x => x[2] === w);
        const tag = got ? '<span class="rwtag ok">✓ Reached</span>' : isNext ? '<span class="rwtag nx">Next</span>' : '';
        return '<section class="rwv' + (got ? ' got' : '') + (isNext ? ' nx' : '') + '" aria-label="Wave ' + r.wave + ' rewards' + (got ? ', reached' : '') + '"><div class="rwt">Wave ' + r.wave + tag + '</div>' +
          '<div class="rwg"><div class="rwh s3">World 1</div>' + [0, 1, 2].map(k => cell(w1[k], 1)).join('') +
          '<div class="rwh">World 2</div><div class="rwh">World 3</div><div class="rwh">World 4</div>' + [2, 3, 4].map(w => cell(byW(w), w)).join('') + '</div></section>';
      };
      const moreCard = ri.hidden ? '<section class="rwv rwmore"><div class="rwt">' + ri.hidden + ' more reward wave' + (ri.hidden > 1 ? 's' : '') + '</div><p class="small dim">Like in the game, each one appears when you reach the last one shown.</p></section>' : '';
      body = '<p class="small dim" style="margin-top:0">' + reachLine(ri) +
        (view === 'corrupted' && !game ? ' Showing everything; in game, later corrupted rewards appear one at a time as you reach them.' : '') + (game && worlds < 4 ? ' Rewards in worlds you haven\'t unlocked are hidden.' : '') + ' Totals are on the Totals tab.</p>' +
        '<div class="rwlist">' + ri.list.map(waveCard).join('') + moreCard + '</div>';
    }
    main.innerHTML = '<div class="panel rwp"><div class="shh"><h2>Rewards' + hlp('rewards') + '</h2>' + tabs + '</div>' + body + '</div>';
    setTopH();
  }
  // A build with nothing entered (best wave 1, no ranks) tells us nothing, so it can't be sent.
  function blankBuild() {
    const v = S.save; if ((v.bestWave || 1) > 1) return false;
    return !['refinement', 'gems', 'tree', 'boons', 'snow', 'buddies'].some(k => Object.values(v[k] || {}).some(r => +r > 0));
  }
  // No build yet (setup not done, or nothing entered): only a note box. The form gets the note and nothing else.
  const noteOnly = () => !S.setupDone || blankBuild();
  function renderNote() {
    const t = APP.cleanNote((S.ui.report || {}).notes), on = !!shareTarget() && !!repEntry('notes');
    const msg = shareState === 'sent' ? '<div class="callout ok2" role="status" style="margin-top:10px"><b>Thanks!</b><p>Your feedback was sent.</p></div>'
      : shareState === 'failed' ? '<div class="callout bad2" role="status" style="margin-top:10px"><b>Couldn\'t send it</b><p>Check your connection and try again, or send it on Discord (see Help → Credits).</p></div>' : '';
    main.innerHTML = '<div class="setup"><div class="panel"><div class="shh"><h2>Send feedback</h2><span class="shfrog">' + APP.icon('frog') + '</span></div>' +
      (on ? '<div class="form"><label for="rp-notes" class="rpn">Problem, question or idea<textarea id="rp-notes" data-rep="notes" maxlength="' + APP.NOTE_MAX + '" rows="5" autocapitalize="sentences" autocomplete="off" spellcheck="true">' + esc(t) + '</textarea><span class="small dim" id="rp-count">' + t.length + ' / ' + APP.NOTE_MAX + ' · plain English text: letters, numbers and simple punctuation</span></label></div>' +
        '<button class="btn" data-act="shareNote"' + (shareState === 'sending' ? ' disabled' : '') + ' style="width:100%;min-height:48px;margin-top:14px">' + (shareState === 'sending' ? '<span class="busy"></span>Sending…' : 'Send feedback') + '</button>' + msg +
        '<p class="small dim" style="margin:12px 0 0">Only what you write here is sent.</p>'
        : '<p class="note">Sending isn\'t switched on yet. You can send feedback on Discord (see Help → Credits).</p>') + '</div></div>';
  }
  function renderShare() {
    if (noteOnly()) return renderNote();
    const code = APP.shareCode(S), obj = APP.importCode(code), ready = !!shareTarget();
    let last = 0; try { last = +localStorage.getItem('eventPlanner2.sharedAt') || 0; } catch (e) { }
    const recent = Date.now() - last < 10 * 60e3;
    const btn = shareState === 'sending' ? '<button class="btn" disabled style="width:100%;min-height:48px"><span class="busy"></span>Sending…</button>'
      : '<button class="btn" data-act="shareBuild" style="width:100%;min-height:48px">Send build to developer</button>';
    const msg = shareState === 'sent' ? '<div class="callout ok2" style="margin-top:10px"><b>Thanks!</b><p>Your build was sent.</p></div>'
      : shareState === 'failed' ? '<div class="callout bad2" style="margin-top:10px"><b>Couldn\'t send it</b><p>Check your connection and try again, or copy the code and send it on Discord (see Credits).</p></div>'
      : recent ? '<p class="note">You sent a build in the last few minutes. Send again only if your build has changed.</p>' : '';
    main.innerHTML = '<div class="cols"><div><div class="panel"><div class="shh"><h2>Send your build' + hlp('feedback') + '</h2><span class="shfrog">' + APP.icon('frog') + '</span></div>' +
      '<p class="small" style="margin-top:0">Optional. Sending your current event build helps make the planner\'s estimates more accurate. Ran into a problem or have an idea? Open <b>Add extra details</b> and leave a note at the bottom. Nothing is sent unless you press the button, and the table shows everything that is included.</p>' +
      (ready ? reportPanel() + '<div style="margin-top:14px">' + btn + msg + '</div>' : '<p class="note">Sending isn\'t switched on yet. You can still copy your build code and send it on Discord (see Credits).</p>') +
      '<button class="btn sec2" data-act="copyShare" style="margin-top:8px">Copy build code</button>' +
      '<p class="small dim" style="margin-top:12px">Only what the table lists is sent: your build code and any extra details you fill in. No name, account, email, device or location. Appearance and accessibility settings are left out.</p></div></div>' +
      '<div><div class="panel"><h2>What is sent</h2><p class="small" style="margin-top:0">Everything in your build code, read back from the code itself:</p><div class="scroll"><table class="dtab"><thead><tr><th>Section</th><th>Item</th><th>Value</th></tr></thead><tbody>' +
      shareRows(obj).concat(ready ? reportRows() : []).map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td>' + esc(r[2]) + '</td></tr>').join('') + '</tbody></table></div>' +
      '<details style="margin-top:10px"><summary>Show the build code (' + int(code.length) + ' characters)</summary><textarea readonly aria-label="Build code" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" style="margin-top:8px">' + esc(code) + '</textarea></details></div></div></div>';
  }
  // ---------- first-time setup: one guided pass over everything the planner needs, instead of visiting every tab
  const SETUP_STEPS = ['welcome', 'event', 'resources', 'refinery', 'training', 'snow', 'boons', 'done'];
  const SETUP_TITLES = { welcome: 'Welcome', event: 'Your event', resources: 'Resources', refinery: 'Refinery', training: 'Training tree', snow: 'Snowflakes and pets', boons: 'Boons', done: 'All set' };
  let setupArm = null, setupArmT = null;   // the setup section whose Max all is waiting for a second tap
  // A compact block of rank inputs for one section, with Max all / Clear for the whole section.
  function setupGrid(key, title, icon, items, note, noMax) {
    const run = S.save.run;
    const cell = u => {
      const it = EP.items[u.id], isBuddy = it.kind === 'buddy', max = isBuddy ? u.max : EP.maxRank(u, run), r = Math.floor(EP.rankOf(S.save, u.id));
      if (it.kind === 'tree' && EP.data.training.choiceGroups.some(g => g.includes(u.id))) {   // a choice pair: pick, not a number
        const by = choiceLockedBy(u.id);
        return '<div class="si sich' + (r > 0 ? ' on' : '') + (by ? ' chl' : '') + '"><i>' + APP.iconFor(u.id) + '</i><span>' + esc(u.name) + (by ? '<small class="chby">' + APP.icon('lock') + ' Locked</small>' : '') + '</span>' +
          '<button class="btn' + (r > 0 ? '' : ' sec2') + '" data-act="setupPick" data-id="' + u.id + '" aria-pressed="' + (r > 0) + '"' + (by ? ' aria-label="Pick ' + esc(u.name) + ' instead of ' + esc(EP.items[by].def.name) + '"' : '') + '>' + (r > 0 ? '✓ Picked' : by ? 'Switch' : 'Pick') + '</button></div>';
      }
      return '<label class="si" for="su-' + u.id + '"><i>' + APP.iconFor(u.id) + '</i><span>' + esc(u.name) + '</span>' +
        '<span class="sin"><input id="su-' + u.id + '" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="0" max="' + max + '" data-rank="' + u.id + '" value="' + r + '"><small>/' + max + '</small></span></label>';
    };
    // Training rows: 4 across, then 2, then 1 as the screen narrows (.stree). A row of choice pairs (row 6) keeps each
    // pair together on its own line, two side by side, as it looks at 2 across.
    const tree = /^row/.test(key), groups = tree ? EP.data.training.choiceGroups.filter(g => g.some(id => items.some(u => u.id === id))) : [];
    let rows, cls = tree ? ' stree' : '';
    if (groups.length) {
      const inG = new Set(groups.flat());
      rows = groups.map(g => '<div class="spair">' + g.map(id => items.find(u => u.id === id)).filter(Boolean).map(cell).join('') + '</div>').join('') + items.filter(u => !inG.has(u.id)).map(cell).join('');
      cls = ' spairs';
    } else rows = items.map(cell).join('');
    return '<div class="ssec"><div class="ssh"><i>' + icon + '</i><b>' + esc(title) + '</b><span class="ssb">' + (noMax ? '' : setupArm === key ? '<button class="btn red" data-act="setupMax" data-sec="' + key + '" aria-live="polite" aria-label="Tap again to set all to max">Tap to confirm</button>' : '<button class="btn sec2" data-act="setupMax" data-sec="' + key + '">Max all</button>') + '<button class="btn sec2" data-act="setupClear" data-sec="' + key + '">Clear</button></span></div>' +
      (note ? '<p class="note" style="margin:0 0 6px">' + note + '</p>' : '') + '<div class="sgrid' + cls + '">' + rows + '</div></div>';
  }
  // The items each setup section covers, for the current run and best wave.
  function setupSections() {
    const d = EP.data, run = S.save.run, best = Math.max(1, S.save.bestWave || 1), show = u => EP.maxRank(u, run) > 0, tr = d.training, sf = d.snowflakes;
    const sec = {};
    sec.gem = { title: 'Gem Bar Upgrades', icon: APP.curIcon('gemBars'), items: d.gems.upgrades.filter(show), note: 'Kept through corruption.' };
    d.refining.tiers.filter(t => t.nodeHp && (!t.corruptOnly || run === 'corrupted') && best >= t.unlockWave)
      .forEach(t => { sec[t.id] = { title: t.bar + ' Bar Upgrades', icon: APP.curIcon(t.id), items: (d.refinement.tiers[t.id] || []).filter(show) }; });
    Object.keys(tr.rowWaves).map(Number).filter(row => best >= tr.rowWaves[row] && (run === 'corrupted' || !tr.corruptRows.includes(row))).forEach(row => {
      const items = tr.nodes.filter(n => n.row === row); if (!items.length) return;
      const grp = tr.choiceGroups.filter(g => g.some(id => items.some(n => n.id === id)));
      sec['row' + row] = { title: 'Row ' + row, icon: APP.icon('training'), items, noMax: grp.length > 0, note: grp.length ? 'Pick one of each pair: ' + grp.map(g => g.map(id => EP.items[id].def.name).join(' or ')).join('; ') + '. The other one is locked for the run.' : '' };
    });
    sec.s_passive = { title: 'Snowflake Upgrades', icon: APP.icon('snow'), items: sf.passive, note: 'Auto Catch is kept through corruption.' };
    sec.s_active = { title: 'Active', icon: APP.icon('ball'), items: sf.active };
    sec.s_event = { title: 'Event Upgrades', icon: APP.icon('swordUp'), items: sf.event.filter(show) };
    sec.s_pets = { title: 'Pets', icon: APP.icon('bell'), items: sf.buddies, note: 'Enter the level you see in game (0 if you haven\'t bought it).' };
    sec.boons = { title: 'Boons', icon: APP.icon('boonChest'), items: d.boons.boons, note: 'Enter the level of each boon you hold.' };
    return sec;
  }
  function renderSetup() {
    const steps = SETUP_STEPS, i = Math.max(0, Math.min(steps.length - 1, S.ui.setupStep || 0)), step = steps[i], st = S.settings, sec = setupSections();
    const grids = keys => keys.filter(k => sec[k]).map(k => setupGrid(k, sec[k].title, sec[k].icon, sec[k].items, sec[k].note, sec[k].noMax)).join('');
    let body = '';
    if (step === 'welcome') {
      // three choices side by side (stacked on a phone), each saying what it's for. The code is the planner's own
      // (Settings → Import/Export Build): the game can't export one, which first-time players were expecting.
      const ch = (act, cls, title, text) => '<div class="swc' + cls + '"><h3>' + title + '</h3><p class="small">' + text + '</p><button class="btn' + (cls ? '' : ' sec2') + '" data-act="' + act + '">' + title + '</button></div>';
      body = '<p style="margin-top:0">Tell the planner what you have so far. You can change anything later on the other tabs.</p>' +
        '<div class="swel">' + ch('setupNext', ' swmain', 'Set up my build', 'Answer a few questions and copy your levels from the game, one section at a time. Takes a few minutes.') +
        ch('setupImport', '', 'Load a planner code', 'Already use this planner on another device? Copy the code from <b>Settings → Import/Export Build</b> there. The game itself can\'t export one.') +
        ch('setupSkip', '', 'Start from scratch', 'Just started the event and bought nothing yet? Begin with every level at 0.') + '</div>' +
        (S.ui.setupImp ? '<div class="form" style="margin-top:12px"><label for="su-imp">Paste the code from this planner\'s Settings → Import/Export Build<textarea id="su-imp" aria-label="Planner build code" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"></textarea></label></div><button class="btn" data-act="setupImportGo" style="margin-top:8px">Load build</button>' : '');
    } else if (step === 'event') {
      body = '<div class="form two"><label for="su-run">Run Type<select id="su-run" data-save="run"><option value="normal"' + (S.save.run === 'normal' ? ' selected' : '') + '>Normal</option><option value="corrupted"' + (S.save.run === 'corrupted' ? ' selected' : '') + '>Corrupted</option></select></label>' +
        '<label for="su-best">Best Wave<input id="su-best" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="1" data-save="bestWave" value="' + (S.save.bestWave || 1) + '"></label></div>' +
        '<div class="form" style="margin-top:10px"><label for="su-goal">Event Goal<select id="su-goal" data-goal="1">' + APP.GOAL_KEYS.map(k => '<option value="' + k + '"' + (st.goal === k ? ' selected' : '') + '>' + esc(APP.GOALS[k].label) + '</option>').join('') + '</select></label>' +
        dayFields('su') +
        gemSelect('su-gem') + (st.gems === 'custom' ? '<label for="su-gemc">Max gems to spend<input id="su-gemc" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="next" data-num="1" min="0" step="15" data-s="gemCustom" value="' + int(+st.gemCustom || 0) + '"></label>' : '') +
        '<label for="su-catch"><span>Catch snowflakes by hand while watching' + hlp('catch') + '</span><select id="su-catch" data-s="catchByHand"><option value="1"' + (st.catchByHand ? ' selected' : '') + '>Yes</option><option value="0"' + (!st.catchByHand ? ' selected' : '') + '>No, Auto Catch only</option></select></label>' +
        '<label for="su-tap"><span>Tap ore nodes while watching' + hlp('tap') + '</span><select id="su-tap" data-s="tapNodes"><option value="1"' + (st.tapNodes !== false ? ' selected' : '') + '>Yes</option><option value="0"' + (st.tapNodes === false ? ' selected' : '') + '>No, Auto Mine only</option></select></label>' + revealFields('su') + '</div>' +
        '<p class="note">Your best wave decides which refinery tiers and training rows appear in the next steps.</p>';
    } else if (step === 'resources') {
      body = '<p class="small" style="margin-top:0">Type what the game shows right now.</p>' + resInputs(ALL_KEYS());
    } else if (step === 'refinery') {
      body = grids(['gem', 't1', 't2', 't3', 't4', 't5']) + '<p class="note">More tiers appear as your best wave goes up.</p>';
    } else if (step === 'training') {
      // the note only while a row of this run is still waiting on your best wave
      const tr = EP.data.training, best = S.save.bestWave || 1, run = S.save.run;
      const allOpen = Object.keys(tr.rowWaves).map(Number).filter(row => run === 'corrupted' || !tr.corruptRows.includes(row)).every(row => best >= tr.rowWaves[row]);
      body = grids(Object.keys(sec).filter(k => /^row/.test(k))) + (allOpen ? '' : '<p class="note">More rows appear as your best wave goes up.</p>');
    } else if (step === 'snow') {
      body = grids(['s_passive', 's_active', 's_event', 's_pets']);
    } else if (step === 'boons') {
      body = grids(['boons']);
    } else {
      const bad = treeBad();
      body = '<p>Your build is set. The planner is working out your forecast and Upgrade Priority now.</p>' +
        (bad.length ? '<div class="callout bad2"><b>Check your training tree</b><p>' + esc(badSummary(bad)) + '. You can fix it on the Training tab.</p></div>' : '') +
        '<p class="small dim">You can run this setup again from Settings at any time.</p>' +
        '<button class="btn" data-act="setupFinish" style="min-height:48px;width:100%">Go to my plan</button>';
    }
    const dots = steps.map((s, k) => '<span class="sdot' + (k === i ? ' on' : k < i ? ' done' : '') + '" title="' + esc(SETUP_TITLES[s]) + '"></span>').join('');
    const nav = step === 'welcome' || step === 'done' ? '' :
      '<div class="snav"><button class="btn sec2" data-act="setupBack">Back</button><span class="small dim">Step ' + i + ' of ' + (steps.length - 2) + '</span><button class="btn" data-act="setupNext">Next</button></div>';
    main.innerHTML = '<div class="setup"><div class="panel"><div class="shh"><h2>' + (step === 'welcome' ? 'Set up your planner' : esc(SETUP_TITLES[step])) + '</h2><span class="sdots">' + dots + '</span></div>' + body + nav + '</div></div>';
  }
  // ---------- render with focus kept
  // While a number or text box has focus, rebuilding the page would drop the keyboard and break the
  // phone's next-field button, so updates wait until focus leaves the boxes.
  const isEdit = el => !!el && ((el.tagName === 'TEXTAREA' && !el.readOnly) || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|color|file)$/.test(el.type)));
  let pendingRender = false, pointerDown = false, flushT = null, lastPointer = false;
  document.addEventListener('pointerdown', () => { lastPointer = true; }, true);
  document.addEventListener('keydown', () => { lastPointer = false; }, true);
  function softRender() { if (isEdit(document.activeElement)) { pendingRender = true; return; } render(); }
  function flushSoon() { clearTimeout(flushT); flushT = setTimeout(() => { if (pendingRender && !pointerDown && !isEdit(document.activeElement)) render(); }, 120); }
  // Keep keyboard focus across a page rebuild. Elements with an id are found by id; others (buttons) by their
  // tag and data-* attributes, and their position among elements that look the same.
  const SIG_KEYS = ['act', 'id', 'v', 'sec', 'rank', 's', 'w', 'k', 'ui', 'save', 'goal', 'tier'];
  const sigOf = el => el.tagName + '|' + SIG_KEYS.map(k => el.dataset[k] == null ? '' : el.dataset[k]).join('|');
  function focusSig(el) {
    if (!el || el === document.body || !el.dataset) return null;
    if (el.id) return { id: el.id };
    if (!el.closest('main, #tabs, #menu, #chips, header')) return null;
    const sig = sigOf(el), same = [...document.querySelectorAll(el.tagName)].filter(x => sigOf(x) === sig);
    return { sig, n: same.indexOf(el), tag: el.tagName };
  }
  function findSig(f) {
    if (f.id) return document.getElementById(f.id);
    const same = [...document.querySelectorAll(f.tag)].filter(x => sigOf(x) === f.sig);
    return same[Math.min(Math.max(0, f.n), same.length - 1)] || null;
  }
  // ---------- links from outside: #guide, #whats-new, #credits and #feedback open those pages (also any tab, e.g.
  // #rewards, and a Guide topic: #guide/boons). The address keeps up with the page you're on, so it can be copied.
  // Pages that need a build open once setup is done; the rest open any time.
  const ROUTES = { plan: ['plan'], stats: ['fight'], refinery: ['refinery'], training: ['training'], snowflakes: ['snow'], boons: ['boons'],
    rewards: ['rewards'], settings: ['settings'], feedback: ['share'], guide: ['help', 'guide'], 'whats-new': ['help', 'changes'], credits: ['help', 'credits'] };
  const ROUTE_ALIAS = { share: 'feedback', changes: 'whats-new', changelog: 'whats-new', whatsnew: 'whats-new', news: 'whats-new', snow: 'snowflakes', fight: 'stats', help: 'guide' };
  function applyRoute() {
    let h = ''; try { h = decodeURIComponent(location.hash || ''); } catch (e) { }
    const parts = h.replace(/^#\/?/, '').toLowerCase().trim().split('/'), slug = ROUTE_ALIAS[parts[0]] || parts[0], r = ROUTES[slug];
    if (!r) return false;
    shareState = ''; guideFrom = null; selNode = null; S.ui.guideAt = '';
    if (r[0] === 'help') {
      S.ui.tab = 'help'; S.ui.helpView = r[1];
      if (r[1] === 'guide' && parts[1] && GUIDE.some(g => g[1].some(x => x[0] === parts[1]))) S.ui.guideAt = parts[1];
    } else if (S.setupDone || !BUILD_TABS.includes(r[0])) S.ui.tab = r[0];
    else { S.ui.tab = 'setup'; S.ui.afterSetup = r[0]; }
    APP.store(S); return true;
  }
  function syncHash() {
    const slug = S.ui.tab === 'help' ? ({ changes: 'whats-new', credits: 'credits' })[S.ui.helpView] || 'guide' : Object.keys(ROUTES).find(k => ROUTES[k].length === 1 && ROUTES[k][0] === S.ui.tab) || '';
    const want = slug ? '#' + slug : '';
    if ((location.hash || '') === want) return;
    try { history.replaceState(null, '', location.pathname + location.search + want); } catch (e) { }
  }
  function render() {
    pendingRender = false; clearTimeout(flushT);
    const y0 = window.scrollY;
    const a = document.activeElement, fsig = focusSig(a), sel = a && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] : null;
    document.documentElement.dataset.run = S.save.run === 'corrupted' ? 'corrupted' : 'normal';
    APP.applyLook(S);
    if (['guide', 'changes', 'credits'].includes(S.ui.tab)) { S.ui.helpView = S.ui.tab; S.ui.tab = 'help'; }
    if (!S.setupDone && !tabsNow().some(t => t[0] === S.ui.tab)) S.ui.tab = 'setup';
    renderTabs(); renderChips();
    const t = S.ui.tab;
    if (!S.setupDone || t === 'setup') document.documentElement.dataset.setup = '1'; else delete document.documentElement.dataset.setup;   // no planning banner
    ({ setup: renderSetup, plan: renderPlan, fight: renderFight, refinery: renderRefinery, training: renderTraining, snow: renderSnow, boons: renderBoons, rewards: renderRewards, settings: renderSettings, share: renderShare, help: renderHelp }[t] || renderPlan)();
    refreshNodeFly(); syncHash();
    if (fsig && !flyNode) { const el = findSig(fsig); if (el && el !== document.activeElement && !(el.tagName === 'SELECT' && lastPointer)) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { } } }
    if (Math.abs(window.scrollY - y0) > 1) window.scrollTo(0, y0);   // a rebuild never moves the page; tab changes scroll to the top themselves
  }

  // ---------- events
  function setMenu(open) {
    const m = document.getElementById('menu'), bt = document.getElementById('burger');
    m.hidden = !open; bt.setAttribute('aria-expanded', String(open));
    if (open) { const c = m.querySelector('[aria-current=true]') || m.querySelector('button'); if (c) c.focus(); }
  }
  document.addEventListener('toggle', ev => { const el = ev.target; if (el.dataset && el.dataset.sec) { S.ui.secOpen = S.ui.secOpen || {}; S.ui.secOpen[el.dataset.sec] = el.open; APP.store(S); } }, true);
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !document.getElementById('fly').hidden) closeFly(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !document.getElementById('menu').hidden) { setMenu(false); document.getElementById('burger').focus(); } });
  document.addEventListener('click', ev => {
    if (!document.getElementById('menu').hidden && !ev.target.closest('#menu,#burger')) setMenu(false);
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const ae = document.activeElement; if (isEdit(ae) && ae.dataset.num && ae.value !== ae.defaultValue) { ae.defaultValue = ae.value; ae.dispatchEvent(new Event('change', { bubbles: true })); }
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'setBest') { const v = Math.max(1, Math.round(+document.getElementById('pw-best').value || 1)); S.save.bestWave = Math.max(S.save.bestWave || 1, v); S.example = false; APP.fixGoal(S); toast('Best wave set to W' + S.save.bestWave + '.'); changed(); return; }
    if (act === 'lookReset') { S.settings.look = APP.defaults().settings.look; APP.applyLook(S); APP.store(S); render(); toast('Appearance reset.'); return; }
    if (act === 'badAdjust') { if (flyNode) openNodeFly(flyNode); else closeFly(true); return; }
    if (act === 'badContinue') { ackBad = treeBad().join(); closeFly(true); return; }
    if (act === 'choose') {
      const pend = b.dataset.pend, r = +b.dataset.r;
      setRank(id, 1);                                  // picks this one; the other in the pair drops to 0
      if (setRank(pend, r) !== false) { changed(); if (S.ui.tab === 'training') openNodeFly(pend); }
      return;
    }
    if (act === 'choiceCancel') { if (S.ui.tab === 'training' && b.dataset.pend) openNodeFly(b.dataset.pend); else closeFly(); return; }
    if (act === 'prioBuy') {   // one rank from a priority list; the planner waits until the set of 10 is done
      const rank = +b.dataset.rank, cur = b.dataset.cur, it = EP.items[id]; if (!it) return;
      // a list that hasn't refreshed yet can still show a rank you just bought elsewhere: never charge for it twice
      if (EP.rankOf(S.save, id) >= (it.kind === 'buddy' ? 1 : rank)) { toast('You already have ' + esc(it.def.name) + (it.kind === 'buddy' ? '' : ' ' + rank) + '.'); render(); return; }
      if (it.kind !== 'buddy' && EP.rankOf(S.save, id) < rank - 1) { toast('Buy ' + esc(it.def.name) + ' ' + (rank - 1) + ' first.'); render(); return; }
      snapshot(false, true);
      if (setRank(id, Math.max(EP.rankOf(S.save, id), it.kind === 'buddy' ? 1 : rank)) === false) return;
      const held = walletGet(cur) || 0, over = Math.max(0, EP.itemCost(id, rank, S.save.run) - held);
      if (over) { S.ui.ckSpent = S.ui.ckSpent || {}; S.ui.ckSpent[cur] = (S.ui.ckSpent[cur] || 0) + over; }   // paid from income since the last check-in
      walletSet(cur, Math.max(0, held - EP.itemCost(id, rank, S.save.run))); S.example = false; APP.logBuy(S, Date.now(), id, rank, cur, EP.itemCost(id, rank, S.save.run));
      const P = S.ui.prio && S.ui.prio[prioTab([cur])], done = !P || !P.rows.some(prioOpen);   // the next set waits for a plan that includes this purchase
      toast('Bought ' + esc(it.def.name) + ' ' + (it.kind === 'buddy' ? '' : rank) + '.' + (done ? ' That finishes this set; planning the next ' + PRIO_SET + '.' : ''), true);
      // on the Plan tab a notice can appear on a list above: keep the list you're buying from where it is on the screen
      const sec = b.closest('.bns'), at = sec && sec.getBoundingClientRect().top;
      if (done) ['refinery', 'training', 'snow'].filter(otherBuys).forEach(t => { S.ui.prio[t].redo = true; });   // a new plan is coming anyway: the other lists use it too
      changed(done ? undefined : { noPlan: true });
      if (sec) { const s2 = main.querySelector('.bns[data-list="' + sec.dataset.list + '"]'); if (s2) window.scrollBy(0, s2.getBoundingClientRect().top - at); }
      return;
    }
    if (act === 'planNow') { refreshPriorities(); runPlan(); APP.store(S); render(); return; }   // the bar: a full plan and new lists on every tab
    if (act === 'listsNow') {   // a notice on the Plan tab: a full plan; the list you were buying from stays as it is
      ['refinery', 'training', 'snow'].filter(otherBuys).forEach(t => { S.ui.prio[t].redo = true; });
      const sec = b.closest('.bns'), at = sec.getBoundingClientRect().top; runPlan(); APP.store(S); render();
      const s2 = main.querySelector('.bns[data-list="' + sec.dataset.list + '"]'); if (s2) window.scrollBy(0, s2.getBoundingClientRect().top - at);
      return;
    }
    if (act === 'giftSeen' || act === 'giftClear') {
      if (act === 'giftSeen') giftTap(); else delete gifts().log;
      APP.store(S); render(); toast(act === 'giftSeen' ? 'Gift time saved. The next one is due in about ' + fmtH(GIFT_H) + '.' : 'Gift times cleared.'); return;
    }
    if (act === 'prioReset') { const P = S.ui.prio && S.ui.prio[b.dataset.tab]; if (P) P.redo = true; runPlan(); APP.store(S); render(); toast(planReady() ? 'Upgrade Priority updated.' : 'Updating Upgrade Priority.'); return; }
    if (act === 'snowSetFly') { openSnowSetFly(); return; }
    if (act === 'res') { openFly((b.dataset.keys || '').split(',').filter(Boolean)); return; }
    if (act === 'ckStep') { if (b.dataset.d === 'done') { closeFly(); return; } const f = document.getElementById('fly'); ckGo((+f.dataset.step || 0) + (+b.dataset.d || 0)); return; }
    if (act === 'boonAuto') {   // place the missing picks the way Boon Priority suggests
      const n = EP.unplacedBoonPicks(S.save); if (!n) return;
      const rk = res('rank'), order = rk && rk.boons && rk.boons.length ? rk.boons.map(x => x.id) : null;
      snapshot(); S.save.boons = Object.assign({}, S.save.boons); EP.assignBoonPicks(S.save, n, null, order); S.example = false;
      toast('Placed ' + n + ' boon pick' + (n > 1 ? 's' : '') + ' the way Boon Priority suggests.', true); refreshPriorities(); changed(); return;
    }
    if (act === 'boonMatch') {   // the game shows fewer picks than the planner counts: trust the boons as entered
      const n = EP.unplacedBoonPicks(S.save); if (!n) return;
      snapshot(); S.save.boonAdj = (S.save.boonAdj || 0) - n; S.example = false;
      toast('Boon picks set to match your game (' + n + ' fewer than the planner counted).', true); refreshPriorities(); changed(); return;
    }
    if (act === 'boonUnadj') { snapshot(); delete S.save.boonAdj; refreshPriorities(); changed(); return; }
    if (act === 'goBoons') { S.ui.tab = 'boons'; APP.store(S); render(); window.scrollTo(0, 0); return; }
    if (act === 'flyClose') { closeFly(); return; }
    if (act === 'rwSpoil') { openSpoilFly(); return; }
    if (act === 'rwRun') { if (b.dataset.v === 'corrupted' && spoilGate()) { openSpoilFly(); return; } S.ui.rwRun = b.dataset.v; APP.store(S); render(); return; }
    if (act === 'spoilGo') {
      if (!b.dataset.armed) {   // second confirmation: the first tap only arms the button for a few seconds
        b.dataset.armed = '1'; b.classList.add('red'); b.textContent = 'Tap again to see them'; b.setAttribute('aria-describedby', 'spoil-sure');
        const n = document.getElementById('spoil-sure'); if (n) n.hidden = false;
        clearTimeout(openSpoilFly.t); openSpoilFly.t = setTimeout(() => { if (!b.isConnected) return; delete b.dataset.armed; b.classList.remove('red'); b.textContent = 'Show them'; if (n) n.hidden = true; }, 5000);
        return;
      }
      clearTimeout(openSpoilFly.t); S.ui.rwSpoilOk = true; if (S.ui.rwRun !== 'totals') S.ui.rwRun = 'corrupted'; const f = document.getElementById('fly'); f.hidden = true; f.innerHTML = ''; APP.store(S); render(); const q = main.querySelector('[data-act="rwRun"][data-v="' + S.ui.rwRun + '"]'); if (q) q.focus({ preventScroll: true }); return; }
    if (act === 'guideBack') {
      const f = guideFrom; guideFrom = null; if (!f) return;
      S.ui.tab = f.tab; S.ui.guideAt = ''; APP.store(S); render();
      window.scrollTo(0, f.y);
      if (f.fly === 'snowSet') openSnowSetFly();
      else { const q = main.querySelector('.hlp[data-id="' + f.help + '"]'); if (q) q.focus({ preventScroll: true }); }
      return;
    }
    if (act === 'helpView') { guideFrom = null; S.ui.helpView = b.dataset.v; S.ui.guideAt = ''; APP.store(S); render(); window.scrollTo(0, 0); return; }
    if (act === 'guide' && b.closest('#fly') && !b.dataset.full) {   // a ? inside a flyout: show the topic right there, keep what's typed
      ev.preventDefault(); flyHelp(b, id); return; }
    if (act === 'gJump') {   // to a guide section, just below the sticky header
      const el = document.getElementById('gg-' + b.dataset.i); if (!el) return;
      el.focus({ preventScroll: true }); toGuide(el);
      return;
    }
    if (act === 'flyHelpClose') { const h = b.closest('.flyhelp'); if (h) { const ret = h.previousElementSibling; h.remove(); const q = ret && ret.querySelector('.hlp[aria-expanded]'); if (q) { q.setAttribute('aria-expanded', 'false'); q.focus({ preventScroll: true }); } } return; }
    if (act === 'guide') {
      ev.preventDefault();
      const inFly = !!b.closest('#fly'), tabRec = tabInfo(S.ui.tab);
      guideFrom = S.ui.tab === 'help' ? null : { tab: S.ui.tab, y: window.scrollY, help: id, fly: inFly && document.getElementById('f-order') ? 'snowSet' : null, label: tabRec ? tabRec[1] : 'Plan' };
      closeFly(true); shareState = ''; selNode = null; setMenu(false); S.ui.tab = 'help'; S.ui.helpView = 'guide'; S.ui.guideAt = id || ''; APP.store(S); render(); focusGuide(); return; }
    if (act === 'menu') { setMenu(document.getElementById('menu').hidden); return; }
    if (act === 'tab') {
      shareState = ''; S.ui.guideAt = ''; guideFrom = null; const from = S.ui.tab; S.ui.tab = b.dataset.v; selNode = null; setMenu(false);
      if (S.setupDone && b.dataset.v !== from) {
        if (UPGRADE_TABS.includes(b.dataset.v) && S.ui.prioFor !== buildId()) { refreshPriorities(); runPlan(); }
        else if (b.dataset.v === 'fight' && R.keys && R.keys.mc !== planNow().keys.mc) runPlan();   // Stats after a purchase: the lists stay, the numbers follow
      }
      APP.store(S); render(); window.scrollTo(0, 0); return;
    }
    if (act === 'myRunsClear') { delete S.ui.myRuns; delete S.ui.myRunsDraft; APP.store(S); render(); return; }
    if (act === 'inc' || act === 'dec') {
      const it = EP.items[id]; let r = EP.rankOf(S.save, id);
      if (it.kind === 'buddy' && act === 'inc' && !r) r = 0;
      if (setRank(id, Math.floor(r) + (act === 'inc' ? 1 : -1)) === false) return; changed({ planDelay: RANK_TAP_DELAY }); return;
    }
    if (act === 'setmax') { if (setRank(id, EP.maxRank(EP.items[id].def, S.save.run)) === false) return; changed({ planDelay: RANK_TAP_DELAY }); return; }
    if (act === 'node') { openNodeFly(id); main.querySelectorAll('.node.sel').forEach(n => n.classList.remove('sel')); b.classList.add('sel'); return; }
    if (act === 'closeNode') { closeFly(); return; }
    if (act === 'boonInc' || act === 'boonDec') { setRank(id, (S.save.boons[id] || 0) + (act === 'boonInc' ? 1 : -1)); changed(); return; }
    if (act === 'bought') {
      const r = res('rank'), cur = b.dataset.cur, x = r && (r.byCur[cur] || []).find(y => y.id === id); if (!x) return;
      if (x.steps.every(st => EP.items[st.id].kind === 'buddy' ? EP.rankOf(S.save, st.id) >= 1 : EP.rankOf(S.save, st.id) >= st.to)) { toast('You already have ' + esc(x.name) + ' ' + x.rank + '.'); render(); return; }
      snapshot();
      x.steps.forEach(s => { if (EP.items[s.id].kind === 'buddy') EP.setRank(S.save, s.id, 1); else if (EP.rankOf(S.save, s.id) < s.to) EP.setRank(S.save, s.id, s.to); });
      walletSet(cur, (walletGet(cur) || 0) - x.cost); S.example = false; APP.logBuy(S, Date.now(), id, x.rank, cur, x.cost);
      toast('Bought ' + esc(x.name) + ' ' + x.rank + (id === 'g_boon' ? '. Add the boon you pick on the Boons tab.' : '.'), true);
      changed(); return;
    }
    if (act === 'undo') { if (undoSnap) { const u = JSON.parse(undoSnap); S.save = u.save; S.example = !!u.example; S.wallet = u.wallet; S.ui.prio = u.prio || {}; S.ui.prioFor = u.prioFor; if (u.settings) { S.settings = u.settings; if (u.gifts) S.ui.gifts = u.gifts; else delete S.ui.gifts; S.setupDone = u.setupDone; R = {}; if (S.setupDone && S.ui.tab === 'setup') S.ui.tab = 'plan'; } undoSnap = null; document.getElementById('toast').innerHTML = ''; changed({ noPlan: u.buy && !planKept() }); } return; }
    if (act === 'corruptFly') { openCorruptFly(); return; }
    if (act === 'corruptGo') {
      const p = acPlan(cfSnow()), bought = b.dataset.buy && p.r > p.r0;
      snapshot(true);
      if (bought) setRank('s_autocatch', p.r);
      const f = document.getElementById('fly'); f.hidden = true; f.innerHTML = '';
      const c = EP.corrupt(S.save, Object.assign({}, S.wallet, { bars: S.wallet.bars }));
      const s = c.state; s.bestWave = 1; delete s._pendingPicks; S.save = s;
      S.wallet = { coins: 0, snow: 0, gems: S.wallet.gems, bars: { t1: 0, t2: 0, t3: 0, t4: 0, t5: 0, gem: S.wallet.bars.gem } };
      toast((bought ? 'Auto Catch set to rank ' + p.r + '. ' : '') + 'Reset to the corrupted run. Add your starting boons on the Boons tab.', true); newBuild(); changed(); return;
    }
    if (act && act.startsWith('setup')) {
      const n = SETUP_STEPS.length, go = k => { S.ui.setupStep = Math.max(0, Math.min(n - 1, k)); S.ui.setupImp = false; APP.store(S); render(); window.scrollTo(0, 0); };
      const sec = setupSections()[b.dataset.sec];
      if (act === 'setupPick') { const pid = b.dataset.id; if (setRank(pid, EP.rankOf(S.save, pid) > 0 ? 0 : 1) === false) return; S.example = false; changed(); return; }
      if (act === 'setupNext') return go((S.ui.setupStep || 0) + 1);
      if (act === 'setupBack') return go((S.ui.setupStep || 0) - 1);
      if (act === 'setupImport') { S.ui.setupImp = true; render(); const t = document.getElementById('su-imp'); if (t) t.focus(); return; }
      if (act === 'setupImportGo') {
        try { const o = APP.importCode(document.getElementById('su-imp').value); snapshot(true); S.log = APP.cleanLog(null); S.save = Object.assign(EP.emptyState(o.save.run), o.save); S.wallet = Object.assign(APP.defaults().wallet, o.wallet || {}); S.settings = Object.assign(APP.defaults().settings, o.settings || {}, { look: (o.settings && o.settings.look) || S.settings.look }); S.example = false; APP.restoreRuns(o); APP.restoreGifts(o); }
        catch (e) { toast('That code could not be read.'); return; }
        S.setupDone = true; S.ui.tab = S.ui.afterSetup || 'plan'; delete S.ui.afterSetup; toast('Build imported.', true); newBuild(); changed(); window.scrollTo(0, 0); return;
      }
      if (act === 'setupSkip' || act === 'setupFinish') { S.setupDone = true; S.ui.tab = S.ui.afterSetup || 'plan'; delete S.ui.afterSetup; S.ui.setupStep = 0; refreshPriorities(); changed(); window.scrollTo(0, 0); return; }
      // Max all asks first: the first tap arms it for a few seconds, the second sets every rank in the section to max
      if (act === 'setupMax' && sec && !sec.noMax && setupArm !== b.dataset.sec) {
        setupArm = b.dataset.sec; clearTimeout(setupArmT); setupArmT = setTimeout(() => { setupArm = null; softRender(); }, 5000); render(); return;
      }
      if ((act === 'setupMax' || act === 'setupClear') && sec && !(act === 'setupMax' && sec.noMax)) {
        setupArm = null; clearTimeout(setupArmT);
        sec.items.forEach(u => { const it = EP.items[u.id], max = it.kind === 'buddy' ? u.max : EP.maxRank(u, S.save.run); EP.setRank(S.save, u.id, act === 'setupMax' ? max : 0); });
        S.example = false; changed(); return;
      }
      return;
    }
    if (act === 'runSetup') { if (S.setupDone) S.ui.setupStep = 1; S.ui.tab = 'setup'; APP.store(S); render(); window.scrollTo(0, 0); return; }
    if (act === 'goPlaystyle') {   // Plan → Settings, scrolled to the Playstyle card
      S.ui.tab = 'settings'; selNode = null; setMenu(false); APP.store(S); render();
      const el = document.getElementById('playstyle');
      if (el) { const top = el.getBoundingClientRect().top + window.scrollY - document.getElementById('top').offsetHeight - 12; window.scrollTo(0, Math.max(0, top)); const f = el.querySelector('input,select'); if (f) f.focus({ preventScroll: true }); }
      return;
    }
    if (act === 'copyDiscord') { navigator.clipboard.writeText('_lite').then(() => toast('Discord name copied.'), () => toast('Discord name: _lite')); return; }
    if (act === 'copyShare') { navigator.clipboard.writeText(APP.shareCode(S)).then(() => toast('Build code copied.'), () => toast('Copy the code from the box below.')); return; }
    if (act === 'shareNote') {
      const url = shareTarget(), t = reportVals().notes; if (!url || shareState === 'sending') return;
      if (!t) { toast('Write your feedback first.'); const n = document.getElementById('rp-notes'); if (n) n.focus(); return; }
      const body = new URLSearchParams(); body.set(repEntry('notes'), t);
      shareState = 'sending'; render();
      fetch(url, { method: 'POST', mode: 'no-cors', body }).then(() => { shareState = 'sent'; if (S.ui.report) delete S.ui.report.notes; APP.store(S); }, () => { shareState = 'failed'; }).then(() => { if (S.ui.tab === 'share') render(); });
      return;
    }
    if (act === 'shareBuild') {
      if (noteOnly()) return;
      const url = shareTarget(); if (!url || shareState === 'sending') return;
      const body = new URLSearchParams(); body.set(APP.SHARE.codeEntry, APP.shareCode(S));
      const rv = reportVals(); for (const k in rv) (Array.isArray(rv[k]) ? rv[k] : [rv[k]]).forEach(x => body.append(repEntry(k), x));
      shareState = 'sending'; render();
      fetch(url, { method: 'POST', mode: 'no-cors', body }).then(() => {
        shareState = 'sent'; S.ui.report = {}; APP.store(S); try { localStorage.setItem('eventPlanner2.sharedAt', String(Date.now())); } catch (e) { }
      }, () => { shareState = 'failed'; }).then(() => { if (S.ui.tab === 'share') render(); });
      return;
    }
    if (act === 'copy') { const t = document.getElementById('code'); try { navigator.clipboard.writeText(t.value).then(() => toast('Code copied.'), () => { t.select(); toast('Select and copy the code.'); }); } catch (e) { t.select(); } return; }
    if (act === 'import') { try { const o = APP.importCode(document.getElementById('imp').value); snapshot(true); S.log = APP.cleanLog(null); S.save = Object.assign(EP.emptyState(o.save.run), o.save); S.wallet = Object.assign(APP.defaults().wallet, o.wallet || {}); S.settings = Object.assign(APP.defaults().settings, o.settings || {}, { look: (o.settings && o.settings.look) || S.settings.look }); S.example = false; S.setupDone = true; delete S.ui.afterSetup; APP.restoreRuns(o); APP.restoreGifts(o); toast('Build imported.', true); newBuild(); changed(); } catch (e) { toast('That code could not be read.'); } return; }
    if (act === 'example') { loadExample().then(() => { toast('Example save loaded.', true); newBuild(); changed(); }); return; }
    if (act === 'reset') {
      if (!renderSettings.armed) { renderSettings.armed = true; render(); setTimeout(() => { renderSettings.armed = false; }, 5000); return; }
      renderSettings.armed = false; snapshot(true); const d = APP.defaults(); S.save = d.save; S.wallet = d.wallet; S.log = APP.cleanLog(null); S.example = false; S.setupDone = false; S.ui.setupStep = 0; S.ui.tab = 'setup'; toast('Started fresh.', true); newBuild(); changed(); window.scrollTo(0, 0); return;
    }
  });
  document.addEventListener('toggle', ev => { if (ev.target.matches && ev.target.matches('details[data-rpx]')) { S.ui.repOpen = ev.target.open; APP.store(S); } }, true);
  document.addEventListener('submit', ev => { const f = ev.target; if (f.dataset && f.dataset.myrunsform) { ev.preventDefault(); submitMyRuns(f); } });
  document.addEventListener('input', ev => {
    const el = ev.target; if (!el.dataset || !el.dataset.rep || el.tagName === 'SELECT') return;
    if (el.tagName === 'TEXTAREA') {
      const c = APP.cleanNote(el.value); if (c !== el.value) { const p = el.selectionStart - (el.value.length - c.length); el.value = c; try { el.setSelectionRange(Math.max(0, p), Math.max(0, p)); } catch (e) { } }
      const n = document.getElementById('rp-count'); if (n) n.textContent = c.length + ' / ' + APP.NOTE_MAX + ' · plain English text: letters, numbers and simple punctuation';
    } else if (el.dataset.dur) {
      const c = cleanDur(el.value); if (c !== el.value) el.value = c;
      const n = document.getElementById('rp-dur-' + el.dataset.rep), h = durHours(c); if (n) n.textContent = h != null ? fmtDurH(h) : 'e.g. 46m 34s';
    } else { const c = cleanNum(el.value); if (c !== el.value) el.value = c; }
  });
  document.addEventListener('input', ev => {
    if (ev.target.id !== 'cf-snow') return;
    const c = cleanNum(ev.target.value); if (c !== ev.target.value) ev.target.value = c;
    const p = acPlan(cfSnow()), a = document.getElementById('cf-ac'), bt = document.getElementById('cf-btns');
    if (a) a.innerHTML = acPlanHtml(p); if (bt) bt.innerHTML = corruptButtons(p);
  });
  document.addEventListener('input', ev => {
    const el = ev.target; if (!el.dataset || el.dataset.s !== 'liveHours') return;
    const n = document.getElementById(el.id + 'warn'); if (n) n.hidden = !(parseFloat(el.value) > LIVE_WARN_AT);
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (el.dataset && el.dataset.rep) {   // Share tab extra details: saved as typed, cleaned again before sending
      const k = el.dataset.rep, R = S.ui.report = S.ui.report || {};
      R[k] = el.tagName === 'TEXTAREA' ? APP.cleanNote(el.value) : el.tagName === 'SELECT' ? el.value : el.dataset.dur ? cleanDur(el.value) : cleanNum(el.value);
      APP.store(S); pendingRender = true; flushSoon(); return;   // the table updates once focus settles, never mid-typing
    }
    const typed = isEdit(el) && el.dataset.num; if (typed) el.defaultValue = el.value;
    const done = o => { if (typed) { changed(Object.assign({}, o, { noRender: true })); if (!(o && o.noRender)) { pendingRender = true; flushSoon(); } } else changed(o); };
    if (el.dataset.rank) { if (setRank(el.dataset.rank, el.value) === false) return; if (flyNode) { changed({ noRender: true }); refreshNodeFly(); pendingRender = true; flushSoon(); return; } done(); return; }
    if (el.dataset.w) {
      walletSet(el.dataset.w, numVal(el.value) || 0); S.example = false; resDirty = true;
      const fl = document.getElementById('fly');
      if (!fl.hidden && fl.dataset.kind === 'res') { fl.dataset.changed = '1'; APP.store(S); return; }   // planned once you press Done
      done({ noRender: !fl.hidden }); return;
    }
    if (el.dataset.ui) { S.ui[el.dataset.ui] = Math.max(1, Math.round(+el.value || 1)); APP.store(S); softRender(); flushSoon(); return; }
    if (el.dataset.myruns) { S.ui.myRunsDraft = el.value; APP.store(S); return; }   // kept as typed; checked only with Check (or Go on the keyboard)
    if (el.dataset.look) {
      const k = el.dataset.look, L = S.settings.look;
      L[k] = el.type === 'checkbox' ? el.checked : (k === 'textSize' ? +el.value : el.value);
      APP.applyLook(S); APP.store(S); render(); if (S.ui.tab === 'plan') drawForecast(); return;
    }
    if (el.dataset.goal) { S.settings.goal = el.value; refreshPriorities(); changed({ noRender: !document.getElementById('fly').hidden }); return; }
    if (el.dataset.s === 'reachDetail') { S.settings.reachDetail = el.value === '1'; APP.store(S); return; }   // display only, shown on the Stats tab
    if (el.dataset.s === 'buyAny') { S.settings.buyAny = el.value === '1'; APP.store(S); return; }   // shown from the next render   // display only: no re-plan, no re-render (iPhone picker)
    if (el.dataset.s === 'rwReveal' || el.dataset.s === 'rwWorlds') {
      S.settings[el.dataset.s] = el.dataset.s === 'rwWorlds' ? Math.max(1, Math.min(4, +el.value || 4)) : el.value;
      APP.store(S);   // no re-render: on iPhone, re-focusing the rebuilt select reopened its picker
      const l = document.getElementById(el.id.replace(/-rv$/, '-rwl')); if (el.dataset.s === 'rwReveal' && l) l.hidden = el.value === 'all';
      return;
    }
    if (el.dataset.s) {
      const k = el.dataset.s; let v = el.value;
      if (k === 'dayPreset') {   // a preset sets all three; Custom keeps the current numbers and shows the boxes
        const p = APP.DAYS.find(d => d[0] === v); S.settings.dayPreset = p ? v : 'custom'; if (p && p[2]) Object.assign(S.settings, p[2]);
        if (S.setupDone) refreshPriorities(); changed(); return;
      }
      if (k === 'liveHours' || k === 'checkInH' || k === 'awayH') { if (S.settings.awayH == null) S.settings.awayH = APP.DAY_AWAY; S.settings.dayPreset = 'custom'; }
      if (k === 'liveHours') v = Math.max(0, Math.min(24, +v || 0)); else if (k === 'checkInH') v = Math.max(0.5, +v || 6); else if (k === 'awayH') v = Math.max(0, Math.min(24, +v || 0)); else if (k === 'catchByHand' || k === 'tapNodes' || k === 'founder' || k === 'oldFight') v = v === '1'; else if (k === 'gemCustom') v = Math.max(0, Math.round(+v || 0));
      S.settings[k] = v; if (S.setupDone) refreshPriorities(); done({ noRender: !document.getElementById('fly').hidden }); return;
    }
    if (el.dataset.save) {
      const k = el.dataset.save; let v = el.value;
      if (k === 'bestWave') v = Math.max(1, Math.round(+v || 0));
      S.save[k] = v; S.example = false; APP.fixGoal(S); if (S.setupDone) refreshPriorities(); done(); return;
    }
  });
  // Number boxes: select everything on focus so a new value replaces the old one (iOS needs the
  // selection set after the tap finishes), Enter moves to the next box, arrow keys step the value.
  function selectAll(el) {
    const v0 = el.value;   // only while nothing has been typed yet: a fast typist's first digit must not be selected over
    const go = () => { if (document.activeElement !== el || el.value !== v0) return; try { el.setSelectionRange(0, el.value.length); } catch (e) { try { el.select(); } catch (e2) { } } };
    go(); requestAnimationFrame(go); setTimeout(go, 60);
  }
  let keepSel = null;
  document.addEventListener('focusin', ev => { const el = ev.target; if (el.dataset && el.dataset.num) { keepSel = el; selectAll(el); } });
  document.addEventListener('mouseup', ev => { if (keepSel && ev.target === keepSel) { ev.preventDefault(); keepSel = null; } }, true);   // stop the click from collapsing the selection
  document.addEventListener('focusout', ev => { if (ev.target === keepSel) keepSel = null; flushSoon(); });
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  // Wave Reach bar readout: the block under the pointer (mouse hover, or a tap / slide with a finger)
  // rrSel keeps the picked block (bar, index and block count) so a redraw from new planning results doesn't clear it. One
  // block is picked at a time: picking on one bar clears the other.
  let rrS = null, rrSel = null;
  function rrShow(s, i) {
    const bl = s.querySelectorAll('i'); if (!bl.length) return; i = Math.max(0, Math.min(bl.length - 1, i));
    main.querySelectorAll('.strip[data-rr]').forEach(o => { if (o !== s && o.querySelector('i.sel')) rrClear(o); });
    bl.forEach((b, k) => b.classList.toggle('sel', k === i)); rrSel = { k: s.dataset.rr, i, n: bl.length };
    s.setAttribute('aria-valuenow', i + 1); s.setAttribute('aria-valuetext', bl[i].dataset.t);
    const t = s.closest('.rr').querySelector('.rrtip'); if (t) t.textContent = bl[i].dataset.t;
  }
  function rrAt(s, x) { const n = s.querySelectorAll('i').length, r = s.getBoundingClientRect(); if (n && r.width) rrShow(s, Math.floor((x - r.left) / r.width * n)); }
  function rrClear(s) { rrSel = null; s.querySelectorAll('i.sel').forEach(b => b.classList.remove('sel')); s.setAttribute('aria-valuetext', RR_TIP); const t = s.closest('.rr').querySelector('.rrtip'); if (t) t.textContent = RR_TIP; }
  APP.rrRestore = () => { const s = rrSel && main.querySelector('.strip[data-rr="' + rrSel.k + '"]'); if (s && rrSel && s.querySelectorAll('i').length === rrSel.n) rrShow(s, rrSel.i); else rrSel = null; };
  main.addEventListener('keydown', ev => {
    const s = ev.target.closest && ev.target.closest('.strip[data-rr]'); if (!s) return;
    const n = s.querySelectorAll('i').length, cur = rrSel && rrSel.k === s.dataset.rr ? rrSel.i : -1;
    const to = { ArrowLeft: cur - 1, ArrowDown: cur - 1, ArrowRight: cur + 1, ArrowUp: cur + 1, Home: 0, End: n - 1 }[ev.key];
    if (to == null) return; ev.preventDefault(); rrShow(s, cur < 0 && to < 0 ? 0 : to);
  });
  main.addEventListener('pointerdown', ev => { const s = ev.target.closest && ev.target.closest('.strip[data-rr]'); if (!s) return; rrS = s; rrAt(s, ev.clientX); });
  main.addEventListener('pointermove', ev => { const s = rrS && rrS.isConnected ? rrS : ev.pointerType === 'mouse' && ev.target.closest && ev.target.closest('.strip[data-rr]'); if (s) rrAt(s, ev.clientX); });
  ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, () => { rrS = null; }));
  main.addEventListener('pointerout', ev => {   // mouse left the bar: clear the highlight and the readout (a tap keeps its readout)
    if (ev.pointerType !== 'mouse' || rrS) return; const s = ev.target.closest && ev.target.closest('.strip[data-rr]'); if (!s || s.contains(ev.relatedTarget)) return;
    rrClear(s); });
  let rrBk = reachBlocks();   // redraw the bar when the screen crosses a block-count step
  window.addEventListener('resize', () => { const n = reachBlocks(); if (n !== rrBk) { rrBk = n; if (S && S.ui.tab === 'fight') softRender(); } });
  ['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { pointerDown = false; flushSoon(); }, true));
  document.addEventListener('keydown', ev => {
    const el = ev.target; if (!el.dataset || !el.dataset.num) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const scope = el.closest('.fp') || main, list = [...scope.querySelectorAll('input[data-num]')].filter(i => !i.disabled && i.offsetParent !== null), i = list.indexOf(el);
      if (i >= 0 && i < list.length - 1) list[i + 1].focus();
      else if (el.closest('.ckstep') && +document.getElementById('fly').dataset.step < document.querySelectorAll('#fly .ckstep').length - 1 && document.querySelector('#fly .cknav')) ckGo(+document.getElementById('fly').dataset.step + 1);   // last box of a check-in step: on to the next step
      else el.blur();
      return;
    }
    if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !el.dataset.dur && !el.dataset.rep) {
      ev.preventDefault();
      const step = +el.getAttribute('step') || 1, min = el.hasAttribute('min') ? +el.getAttribute('min') : -Infinity, max = el.hasAttribute('max') ? +el.getAttribute('max') : Infinity;
      const v = Math.max(min, Math.min(max, (+el.value || 0) + (ev.key === 'ArrowUp' ? step : -step)));
      el.value = String(Math.round(v * 100) / 100); selectAll(el);
    }
  });
  let ro = null;
  function watchChart() { if (ro) ro.disconnect(); ro = new ResizeObserver(() => { if (S.ui.tab === 'plan') drawForecast(); }); ro.observe(main); }

  async function loadExample() {
    const ex = await fetch('app/example-sit.json').then(r => r.json());
    delete ex._doc; snapshot(true); S.save = Object.assign(EP.emptyState(ex.run), ex);
    S.wallet = { coins: 36675, snow: 28347, gems: 0, ores: { t1: 6, t2: 0, t3: 0, t4: 1, t5: 0 }, bars: { t1: 231, t2: 80, t3: 27, t4: 45, t5: 13, gem: 185 } };
    S.settings.goal = 'max'; S.example = true; S.setupDone = true;
  }

  async function boot() {
    try {
      await EP.loadData('data/'); EP.indexPlanner();
      S = APP.load(); if (S.ui) S.ui.guideAt = "";   // a Guide highlight never outlives the visit that set it
      APP.fixGoal(S); APP.store(S);
      const routed = applyRoute();
      if (!S.setupDone && !routed) S.ui.tab = 'setup';
      delete S.ui.prioDirty; delete S.ui.prioSyncAfter; delete S.ui.autoNote; delete S.settings.goalPinned; delete S.ui.goalKept;   // up to 2.6.0; goalKept up to 2.7.0
      startWorker(); loadPlan(); loadDeep(); render(); watchChart(); runPlan();
      if (routed && S.ui.guideAt) focusGuide();
      window.addEventListener('hashchange', () => { if (applyRoute()) { render(); if (S.ui.guideAt) focusGuide(); else window.scrollTo(0, 0); } else syncHash(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) drawBar(); });   // back on a page left open: show the plan's age right away
      setInterval(() => { renderChips(); drawBar(); const g = document.getElementById('gf-next'); if (g) g.innerHTML = giftNext(); }, 60000);
    } catch (e) {
      main.innerHTML = '<div class="panel bad">Could not start: ' + esc(e.message || e) + '</div>';
    }
  }
  boot();
}
