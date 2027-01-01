/* Project Planner (project-planner.html): construction budget by trade + Gantt timeline. Every item can be split
 * into parts (any depth): click its colour, bar or "Open" to go inside, path on top to go back. A parent shows the
 * total of its parts (budget, spent, dates, progress weighted by budget). Kept in localStorage (fm-project-v1).
 * Excel (ExcelJS via FM.excel, with a week-by-week Gantt in coloured cells) and PDF (print of #ppPrint). */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const log = (k) => { try { window.FM && FM.log && FM.log(k); } catch { /* ignore */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const box = $('pp');
  if (!box) return;

  const KEY = 'fm-project-v1';
  const AR = (document.documentElement.lang || '').startsWith('ar');
  const PAL = ['#2d6be9', '#f59624', '#12a38a', '#7b5cf0', '#e2558f', '#3c9a3c', '#c99400', '#1597c9', '#9a6b3f', '#e04848'];
  const DAY = 86400000;
  let uid = 1;
  const nid = () => 'p' + Date.now().toString(36) + (uid++);

  // ---------- dates ----------
  const iso = (d) => new Date(d - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  // ExcelJS writes UTC: a local midnight east of Greenwich would land on the day before in the sheet
  const xday = (s) => { const d = parse(s); return d ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) : null; };
  const addDays = (s, n) => { const d = parse(s) || new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const diff = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const addMonths = (s, n) => { const d = parse(s) || new Date(), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
  const showDate = (s) => { const d = parse(s); return d ? d.toLocaleDateString(AR ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };

  // ---------- working days (optional): days off each week and holidays are skipped when a task's days are counted ----------
  function defCal() { return { on: false, off: AR ? [5, 6] : [6, 0], hol: [] }; }
  function defPay() { return { no: 1, adv: 10, ret: 10, vat: AR ? 14 : 5, prev: 0 }; }
  function norm(o) {
    o.cal = Object.assign(defCal(), o.cal || {});
    if (!Array.isArray(o.cal.off)) o.cal.off = defCal().off;
    if (!Array.isArray(o.cal.hol)) o.cal.hol = [];
    o.vars = Array.isArray(o.vars) ? o.vars : [];
    o.pay = Object.assign(defPay(), o.pay || {});
    return o;
  }
  const calOn = () => !!(S && S.cal && S.cal.on);
  const isOff = (s) => { if (!calOn()) return false; const d = parse(s); return !!d && (S.cal.off.includes(d.getDay()) || S.cal.hol.includes(s)); };
  function addWork(s, n) { // the day after the n-th working day, counted from s
    if (!calOn()) return addDays(s, n);
    let d = s, k = 0, g = 0;
    while (k < n && g++ < 6000) { if (!isOff(d)) k++; d = addDays(d, 1); }
    return d;
  }
  function workDiff(a, b) {
    if (!calOn()) return diff(a, b);
    let d = a, k = 0, g = 0;
    while (d < b && g++ < 6000) { if (!isOff(d)) k++; d = addDays(d, 1); }
    return k;
  }
  const nextWork = (s) => { let d = s, g = 0; while (isOff(d) && g++ < 400) d = addDays(d, 1); return d; };
  const snum = (v) => { const n = parseFloat(String(v ?? '').replace(/[,\s]/g, '')); return isFinite(n) ? n : 0; };
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  // ---------- templates ----------
  const TPL = {
    villa: {
      en: 'Villa', ar: 'فيلا',
      // [task, the task it waits for] as 'section.item'
      links: [['0.1', '0.0'], ['0.2', '0.1'], ['1.0', '0.2'], ['1.1', '1.0'], ['1.2', '1.0'], ['2.0', '1.2'], ['2.1', '1.2'], ['2.2', '1.2'], ['3.0', '2.0'], ['3.0', '2.1'], ['3.1', '3.0'], ['3.2', '3.1'], ['3.3', '3.0'], ['4.0', '1.0'], ['4.1', '4.0'], ['5.0', '3.2'], ['5.0', '3.3'], ['5.0', '4.1'], ['5.1', '5.0']],
      ms: ['5.1'],
      items: [
        ['Site works', 'أعمال الموقع', [['Survey and setting out', 'الرفع المساحي والتوقيع', 0, 4, 6000], ['Excavation', 'الحفر', 4, 10, 40000, 44000], ['Backfill and compaction', 'الردم والدمك', 14, 6, 15000]]],
        ['Structure', 'الهيكل الخرساني', [['Foundations', 'الأساسات', 20, 21, 120000], ['Columns and slabs', 'الأعمدة والأسقف', 41, 60, 260000, null, [15000, 'approved', 'Flat slab instead of beams and slab', 'بلاطة مسطحة بدل الكمرات والبلاطة']], ['Block work', 'المباني', 80, 30, 60000]]],
        ['MEP', 'الكهرباء والسباكة والتكييف', [['Plumbing', 'السباكة', 95, 25, 70000], ['Electrical', 'الكهرباء', 95, 30, 80000], ['Air conditioning', 'التكييف', 110, 20, 90000, null, [12000, 'proposed', 'Split units instead of ducted', 'سبليت بدل التكييف المركزي']]]],
        ['Finishes', 'التشطيبات', [['Plaster', 'المحارة', 112, 25, 50000], ['Tiles', 'البلاط والسيراميك', 135, 30, 110000, null, [18000, 'approved', 'Porcelain instead of marble', 'بورسلين بدل الرخام']], ['Paint', 'الدهانات', 160, 20, 40000], ['Doors and windows', 'الأبواب والشبابيك', 165, 15, 90000]]],
        ['External works', 'الأعمال الخارجية', [['Boundary wall', 'السور', 120, 15, 45000], ['Landscape', 'اللاندسكيب', 175, 15, 40000]]],
        ['Handover', 'التسليم', [['Snag list', 'قائمة الملاحظات', 188, 7, 5000], ['Handover', 'الاستلام النهائي', 195, 3, 0]]],
      ],
    },
    fitout: {
      en: 'Apartment fit-out', ar: 'تشطيب شقة',
      links: [['0.1', '0.0'], ['1.0', '0.1'], ['1.1', '0.1'], ['2.0', '1.0'], ['2.0', '1.2'], ['2.1', '1.1'], ['2.2', '2.0'], ['2.2', '2.1'], ['2.3', '2.1'], ['3.0', '2.2'], ['3.0', '2.3']],
      items: [
        ['Demolition', 'الهدم والتكسير', [['Strip out', 'الفك والتكسير', 0, 5, 8000], ['Debris removal', 'نقل المخلفات', 5, 2, 3000]]],
        ['MEP', 'الكهرباء والسباكة', [['Electrical', 'الكهرباء', 7, 10, 25000], ['Plumbing', 'السباكة', 7, 8, 18000], ['Air conditioning', 'التكييف', 12, 6, 30000]]],
        ['Finishes', 'التشطيبات', [['Gypsum ceilings', 'الجبس بورد', 17, 8, 20000], ['Tiles', 'البلاط', 20, 12, 35000], ['Paint', 'الدهانات', 32, 8, 12000], ['Kitchen', 'المطبخ', 34, 6, 30000]]],
        ['Handover', 'التسليم', [['Cleaning and snags', 'النظافة والملاحظات', 40, 4, 3000]]],
      ],
    },
    discipline: {
      en: 'Building by discipline', ar: 'مبنى حسب التخصص',
      links: [['1.1', '1.0'], ['1.2', '1.1'], ['0.0', '1.1'], ['0.1', '0.0'], ['0.2', '0.1'], ['0.3', '0.2'], ['0.4', '0.1'], ['2.0', '1.2'], ['3.0', '1.2'], ['3.1', '3.0'], ['4.1', '4.0']],
      items: [
        ['Architectural', 'المعماري', [['Block work', 'المباني', 60, 30, 60000], ['Plaster', 'المحارة', 92, 25, 50000], ['Tiles and stone', 'البلاط والحجر', 117, 30, 120000], ['Paint', 'الدهانات', 147, 20, 40000], ['Doors and windows', 'الأبواب والشبابيك', 150, 15, 90000]]],
        ['Structural', 'الإنشائي', [['Excavation', 'الحفر', 0, 10, 40000], ['Foundations', 'الأساسات', 10, 20, 120000], ['Columns and slabs', 'الأعمدة والأسقف', 30, 50, 260000]]],
        ['Mechanical', 'الميكانيكا', [['Plumbing and drainage', 'السباكة والصرف', 80, 30, 70000], ['Air conditioning', 'التكييف', 95, 25, 90000], ['Fire fighting', 'مكافحة الحريق', 100, 20, 35000]]],
        ['Electrical', 'الكهرباء', [['Power and lighting', 'القوى والإنارة', 80, 35, 80000], ['Low current', 'التيار الخفيف', 110, 15, 25000]]],
        ['Landscape', 'اللاندسكيب', [['Hardscape', 'الأرضيات الخارجية', 150, 15, 35000], ['Softscape', 'الزراعة', 160, 12, 20000]]],
      ],
    },
  };
  function fromTpl(key) {
    const t = TPL[key];
    const d0 = new Date(); d0.setDate(1);
    const start = iso(d0), today = iso(new Date());
    const items = (t ? t.items : []).map(([en, ar, kids]) => ({
      id: nid(), name: AR ? ar : en, kids: kids.map(([e, a, off, days, budget, spent, ve]) => {
        const v = ve ? { ve: ve[0], veStatus: ve[1], veNote: AR ? ve[3] : ve[2] } : {};
        return { id: nid(), name: AR ? a : e, start: addDays(start, off), days, budget, spent, progress: 0, deps: [], ...v, kids: [] };
      }),
    }));
    const at = (k) => { const [i, j] = k.split('.').map(Number); return items[i] && items[i].kids[j]; };
    ((t && t.links) || []).forEach(([a, b]) => { const x = at(a), y = at(b); if (x && y) x.deps.push(y.id); });
    ((t && t.ms) || []).forEach((k) => { const x = at(k); if (x) { x.ms = true; x.days = 0; } });
    const o = norm({ v: 1, name: t ? (AR ? t.ar : t.en) : (AR ? 'مشروعي' : 'My project'), cur: AR ? 'EGP' : 'AED', items });
    // place the linked tasks, then fill in what is done by today
    const keep = S; S = o;
    schedule();
    for (const n of leaves()) {
      const e = endOf(n), len = Math.max(1, diff(n.start, e));
      n.progress = e <= today ? 100 : n.start < today ? Math.round(diff(n.start, today) / len * 100) : 0;
      if (n.spent == null) n.spent = Math.round(num(n.budget) * n.progress / 100);
    }
    S = keep;
    return o;
  }

  let S; // loaded below, once every helper it needs is ready
  let path = [];
  const undo = [];
  const veOpen = new Set();
  const expOpen = new Set(); // rows opened in place with the round arrow, to show their parts under them

  // ---------- numbers ----------
  const num = (v) => { const n = parseFloat(String(v).replace(/[,\s]/g, '')); return isFinite(n) && n > 0 ? n : 0; };
  const money = (v) => Math.round(v).toLocaleString('en-US');
  const pctTxt = (p) => (p >= 10 || p === 0 ? Math.round(p) : Math.round(p * 10) / 10) + '%';
  const sum = (n, k) => (n.kids.length ? n.kids.reduce((s, c) => s + sum(c, k), 0) : num(n[k]));
  // value engineering: a saving on a task. The budget is the cost after VE, so the original cost = budget + approved VE.
  const VE_ST = ['proposed', 'approved', 'rejected'];
  const veSum = (n, st) => (n.kids.length ? n.kids.reduce((s, c) => s + veSum(c, st), 0) : (n.veStatus === st ? num(n.ve) : 0));
  const origOf = (n) => sum(n, 'budget') + veSum(n, 'approved');
  function veList(list = S.items, trail = []) {
    let out = [];
    for (const n of list) {
      const t = [...trail, n];
      if (n.kids.length) out = out.concat(veList(n.kids, t));
      else if (num(n.ve) > 0 || n.veNote) out.push({ n, t });
    }
    return out;
  }
  const startOf = (n) => (n.kids.length ? n.kids.map(startOf).filter(Boolean).sort()[0] || '' : n.start || '');
  const endOf = (n) => (n.kids.length ? n.kids.map(endOf).filter(Boolean).sort().pop() || '' : (n.start ? (n.ms ? n.start : addWork(n.start, Math.max(1, num(n.days) || 1))) : ''));
  // endOf is the day after the work ends (what the bars and links need). People are shown the last day of work:
  // one day from 1 Jan finishes on 1 Jan, and Monday to Friday finishes on Friday, not on Saturday.
  const lastDay = (s, e) => (e && s !== e ? addDays(e, -1) : e);
  const finOf = (n) => (n.kids.length ? n.kids.map(finOf).filter(Boolean).sort().pop() || '' : lastDay(n.start || '', endOf(n)));
  const baseFin = (b) => b[4] || lastDay(b[0], b[1]);
  function progOf(n) {
    if (!n.kids.length) return Math.min(100, num(n.progress));
    const w = n.kids.map((c) => sum(c, 'budget') || Math.max(1, diff(startOf(c), endOf(c)) || 1));
    const tw = w.reduce((a, b) => a + b, 0) || 1;
    return n.kids.reduce((s, c, i) => s + progOf(c) * w[i], 0) / tw;
  }
  const all = { kids: null };
  const root = () => { all.kids = S.items; return all; };

  // ---------- colours ----------
  function hexToHsl(h) {
    const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let hh = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; }
    return [hh, s * 100, l * 100];
  }
  const hsl = (h, s, l) => `hsl(${Math.round((h + 360) % 360)} ${Math.round(s)}% ${Math.round(l)}%)`;
  function colorOf(list, i, pc) {
    const n = list[i];
    if (n.color) return n.color;
    if (!pc) return PAL[i % PAL.length];
    const [h, s, l] = pc.startsWith('#') ? hexToHsl(pc) : pc.match(/[\d.]+/g).map(Number);
    const k = list.length, t = k > 1 ? i / (k - 1) : 0.5;
    return hsl(h + (t - 0.5) * 36, Math.min(90, s + 4), 34 + t * 30 + (l - 50) * 0.2);
  }
  const toHex = (c) => {
    if (c.startsWith('#')) return c.slice(1).toUpperCase();
    const [h, s, l] = c.match(/[\d.]+/g).map(Number), a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const f = (k) => { const m = (k + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(m - 3, 9 - m, 1)))).toString(16).padStart(2, '0'); };
    return (f(0) + f(8) + f(4)).toUpperCase();
  };

  // ---------- where we are ----------
  function here() {
    const t = []; let list = S.items, color = null;
    for (const id of path) {
      const i = list.findIndex((n) => n.id === id);
      if (i < 0) break;
      color = colorOf(list, i, color);
      t.push({ node: list[i], color });
      list = list[i].kids;
    }
    if (t.length !== path.length) path = t.map((x) => x.node.id);
    const last = t[t.length - 1];
    return { t, list: last ? last.node.kids : S.items, node: last ? last.node : null, color: last ? last.color : null };
  }
  function find(id, list = S.items) {
    for (const n of list) { if (n.id === id) return { n, list }; const f = find(id, n.kids); if (f) return f; }
    return null;
  }

  // ---------- links: a task waits for the tasks it depends on (finish to start) ----------
  function leaves(list = S.items, out = []) { for (const n of list) { if (n.kids.length) leaves(n.kids, out); else out.push(n); } return out; }
  const depsOf = (n) => (n && Array.isArray(n.deps) ? n.deps : []);
  // a task cannot start before what it waits for is finished: push it later (and what waits for it) when needed
  function schedule() {
    const L = leaves(), byId = new Map(L.map((n) => [n.id, n]));
    for (const n of L) if (depsOf(n).some((d) => !byId.has(d))) n.deps = depsOf(n).filter((d) => byId.has(d));
    for (let pass = 0; pass <= L.length; pass++) {
      let moved = false;
      for (const n of L) {
        if (!n.start || !depsOf(n).length) continue;
        let need = depsOf(n).map((d) => endOf(byId.get(d))).filter(Boolean).sort().pop();
        if (!need) continue;
        need = nextWork(need);
        if (n.start < need) { n.start = need; moved = true; }
      }
      if (!moved) break;
    }
  }
  function reaches(from, to, byId, seen = new Set()) { // does "from" wait, directly or not, for "to"?
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return depsOf(byId.get(from)).some((d) => reaches(d, to, byId, seen));
  }
  function canLink(succ, pred) {
    const byId = new Map(leaves().map((n) => [n.id, n]));
    return succ !== pred && byId.has(succ) && byId.has(pred) && !depsOf(byId.get(succ)).includes(pred) && !reaches(pred, succ, byId);
  }
  // float: the days a task can slip before the project finish moves. 0 = critical path.
  function floats() {
    const L = leaves().filter((n) => n.start), succ = new Map(L.map((n) => [n.id, []]));
    L.forEach((n) => depsOf(n).forEach((d) => { if (succ.has(d)) succ.get(d).push(n); }));
    const end = L.map(endOf).sort().pop(), memo = new Map();
    const fl = (n) => {
      if (memo.has(n.id)) return memo.get(n.id);
      memo.set(n.id, 0);
      const ss = succ.get(n.id), e = endOf(n);
      const v = ss.length ? Math.min(...ss.map((x) => workDiff(e, x.start) + fl(x))) : workDiff(e, end);
      memo.set(n.id, v);
      return v;
    };
    const out = new Map();
    L.forEach((n) => out.set(n.id, fl(n)));
    return out;
  }
  function leafNames() {
    const out = [];
    const w = (list, tr) => list.forEach((n) => { const t2 = [...tr, n.name]; if (n.kids.length) w(n.kids, t2); else out.push([n.id, t2.join(' › ')]); });
    w(S.items, []);
    return out;
  }
  const earned = () => leaves().reduce((s, x) => s + num(x.budget) * Math.min(100, num(x.progress)) / 100, 0);
  // one point a day of what was spent and what the work done is worth, for the actual lines of the cash flow
  function track() {
    const d = iso(new Date());
    if (!S.hist || typeof S.hist !== 'object') S.hist = {};
    S.hist[d] = [Math.round(sum(root(), 'spent')), Math.round(earned())];
    const k = Object.keys(S.hist).sort();
    while (k.length > 500) delete S.hist[k.shift()];
  }
  // baseline: the plan as it was on a day, kept to compare with
  function saveBase() {
    const v = {};
    const walk = (list) => list.forEach((n) => { v[n.id] = [startOf(n), endOf(n), sum(n, 'budget'), n.kids.length ? 0 : 1, finOf(n)]; walk(n.kids); });
    walk(S.items);
    const r = root(); v._root = [startOf(r), endOf(r), sum(r, 'budget'), 0, finOf(r)];
    S.base = { at: iso(new Date()), v };
  }

  // ---------- save / undo ----------
  let saveTimer = 0;
  function save() {
    schedule(); track();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(S));
        const d = new Date();
        $('ppSaved').textContent = `${T('Your project is saved on this device only.')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${T('Use Save file to open it on another device.')}`;
      } catch { /* ignore */ }
    }, 250);
  }
  function snap() { undo.push(JSON.stringify(S)); if (undo.length > 60) undo.shift(); $('ppUndo').disabled = false; }

  // ---------- circle ----------
  function arc(r, a0, a1) {
    const P = (a) => [120 + r * Math.sin(a), 120 - r * Math.cos(a)];
    const [x0, y0] = P(a0), [x1, y1] = P(a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  function donutSvg(h, hl) {
    const items = h.list.map((n, i) => { const v = sum(n, 'budget'); return { id: n.id, name: n.name, v, c: colorOf(h.list, i, h.color), over: sum(n, 'spent') > v && v > 0 }; });
    const node = h.node || root();
    return chartSvg(S.chart || 'donut', items, 0, [money(sum(node, 'budget')), `${S.cur} · ${T('budget')}`, `${T('spent')} ${money(sum(node, 'spent'))}`], hl);
  }
  // ---------- charts: the user picks donut, pie, bars, columns or blocks; every shape opens its item ----------
  const CHARTS = [['donut', 'Donut'], ['pie', 'Pie'], ['bars', 'Bars'], ['columns', 'Columns'], ['treemap', 'Blocks']];
  const CH_ICON = {
    donut: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="4"/>',
    pie: '<path d="M11 3.5a8.5 8.5 0 1 0 9.5 9.5H11z" fill="currentColor"/><path d="M13 1.5V11h9.5A9.5 9.5 0 0 0 13 1.5z" fill="currentColor" opacity=".55"/>',
    bars: '<rect x="3" y="4" width="17" height="4" rx="1" fill="currentColor"/><rect x="3" y="10" width="12" height="4" rx="1" fill="currentColor" opacity=".75"/><rect x="3" y="16" width="7" height="4" rx="1" fill="currentColor" opacity=".55"/>',
    columns: '<rect x="4" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="10" y="9" width="4" height="11" rx="1" fill="currentColor" opacity=".75"/><rect x="16" y="14" width="4" height="6" rx="1" fill="currentColor" opacity=".55"/>',
    treemap: '<rect x="3" y="3" width="10" height="18" rx="1.5" fill="currentColor"/><rect x="15" y="3" width="6" height="10" rx="1.5" fill="currentColor" opacity=".7"/><rect x="15" y="15" width="6" height="6" rx="1.5" fill="currentColor" opacity=".45"/>',
  };
  const chartPicker = (cur) => `<div class="mp-charts" role="group" aria-label="${esc(T('Chart type'))}">${CHARTS.map(([k, l]) => `<button type="button" data-chart="${k}" class="${k === cur ? 'on' : ''}" title="${esc(T(l))}" aria-label="${esc(T(l))}" aria-pressed="${k === cur}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${CH_ICON[k]}</svg></button>`).join('')}</div>`;
  // items: [{id, name, v, c, over}] · whole: what 100 % is · ctr: [big number, line, line] · hl: id to highlight
  function chartSvg(type, items, whole, ctr, hl) {
    const live = items.filter((x) => x.v > 0);
    const W = whole || live.reduce((s, x) => s + x.v, 0) || 1;
    const cls = (x, k = '') => (x.id ? ` data-id="${x.id}" class="mp-sl ${k}${hl === x.id ? ' on' : ''}"` : (k ? ` class="${k}"` : ''));
    const tip = (x) => `<title>${esc(x.name)}: ${money(x.v)} (${pctTxt(x.v / W * 100)})${x.over ? ' · ' + esc(T('Over budget')) : ''}</title>`;
    const cut = (s, n) => (n < 2 ? '' : s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s);
    const txt = (x, y, s, sz, fill, anchor = 'middle', wt = 700) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="${sz}" font-weight="${wt}" fill="${fill}" class="mp-lbl">${esc(s)}</text>`;
    const red = (x) => (x.over ? ' stroke="#e04848" stroke-width="3"' : '');
    const ink = (c) => { if (c[0] === '#') { const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16); return 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#1f2937' : '#fff'; } const m = c.match(/[\d.]+/g); return m && +m[2] >= 60 ? '#1f2937' : '#fff'; };
    const middle = () => `<text x="120" y="${ctr.length > 2 ? 112 : 114}" text-anchor="middle" class="mp-c1" dir="ltr">${esc(ctr[0])}</text>` + ctr.slice(1).map((t, i) => `<text x="120" y="${(ctr.length > 2 ? 132 : 136) + i * 18}" text-anchor="middle" class="mp-c2">${esc(t)}</text>`).join('');
    const head = () => `<text x="120" y="17" text-anchor="middle" class="mp-c2 mp-head"><tspan class="mp-hb" dir="ltr">${esc(ctr[0])}</tspan> ${esc(ctr[1] || '')}</text>`;
    if (!live.length) return '<circle cx="120" cy="120" r="86" fill="none" stroke="#c3c8d2" stroke-width="34" stroke-dasharray="4 6"/>' + middle();
    let out = '';
    if (type === 'pie') {
      const cx = 120, cy = 132, r = 100;
      let a = 0;
      for (const x of live) {
        const b = a + (2 * Math.PI * x.v) / W, P = (t, rr = r) => [cx + rr * Math.sin(t), cy - rr * Math.cos(t)];
        const [x0, y0] = P(a), [x1, y1] = P(b);
        out += b - a >= 2 * Math.PI - 0.001
          ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</circle>`
          : `<path d="M${cx} ${cy}L${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z" fill="${x.c}" stroke="#fff" stroke-width="1.5"${cls(x, 'mp-shape')}>${tip(x)}</path>`;
        if (x.over && b - a < 2 * Math.PI - 0.001) out += `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" fill="none" stroke="#e04848" stroke-width="4" class="mp-lbl"/>`;
        if (b - a > 0.38) { const [lx, ly] = P((a + b) / 2, r * 0.64); out += txt(lx, ly + 4, pctTxt(x.v / W * 100), 12, ink(x.c)); }
        a = b;
      }
      return head() + out;
    }
    if (type === 'bars') {
      const n = live.length, top = 30, row = 206 / n, fs = Math.max(8, Math.min(11, row * 0.34)), th = Math.max(4, Math.min(18, row - fs - 7));
      const max = Math.max(...live.map((x) => x.v));
      live.forEach((x, i) => {
        const y0 = top + i * row, w = Math.max(2, (x.v / max) * 186);
        out += txt(6, y0 + fs, cut(x.name, 34), fs, 'currentColor', 'start', 600);
        out += `<rect x="6" y="${(y0 + fs + 3).toFixed(1)}" width="${w.toFixed(1)}" height="${th.toFixed(1)}" rx="3" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</rect>`;
        out += txt(6 + w + 4, y0 + fs + 3 + th / 2 + 3.5, pctTxt(x.v / W * 100), 10, 'currentColor', 'start');
      });
      return head() + out;
    }
    if (type === 'columns') {
      const n = live.length, slot = 228 / n, cw = Math.min(38, slot * 0.72), base = 212, max = Math.max(...live.map((x) => x.v));
      out += `<line x1="4" x2="236" y1="${base}" y2="${base}" stroke="currentColor" stroke-opacity=".25"/>`;
      live.forEach((x, i) => {
        const hh = Math.max(2, (x.v / max) * 160), xx = 6 + i * slot + (slot - cw) / 2;
        out += `<rect x="${xx.toFixed(1)}" y="${(base - hh).toFixed(1)}" width="${cw.toFixed(1)}" height="${hh.toFixed(1)}" rx="3" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</rect>`;
        out += txt(xx + cw / 2, base - hh - 4, pctTxt(x.v / W * 100), slot < 30 ? 8 : 10, 'currentColor');
        out += txt(xx + cw / 2, base + 13, cut(x.name, Math.floor(slot / 5.6)), 9, 'currentColor', 'middle', 600);
      });
      return head() + out;
    }
    if (type === 'treemap') {
      const rects = [];
      const split = (list, x, y, w, h) => {
        if (!list.length) return;
        if (list.length === 1) { rects.push([list[0], x, y, w, h]); return; }
        const tot = list.reduce((s, z) => s + z.v, 0);
        let s = 0, k = 0;
        while (k < list.length - 1 && s + list[k].v / 2 < tot / 2) { s += list[k].v; k++; }
        if (k === 0) { s = list[0].v; k = 1; }
        const f = s / tot;
        if (w >= h) { split(list.slice(0, k), x, y, w * f, h); split(list.slice(k), x + w * f, y, w * (1 - f), h); }
        else { split(list.slice(0, k), x, y, w, h * f); split(list.slice(k), x, y + h * f, w, h * (1 - f)); }
      };
      split([...live].sort((p, q) => q.v - p.v), 4, 28, 232, 208);
      for (const [x, rx, ry, rw, rh] of rects) {
        out += `<rect x="${(rx + 1).toFixed(1)}" y="${(ry + 1).toFixed(1)}" width="${Math.max(1, rw - 2).toFixed(1)}" height="${Math.max(1, rh - 2).toFixed(1)}" rx="4" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</rect>`;
        if (rw > 34 && rh > 26) {
          out += txt(rx + 7, ry + 16, cut(x.name, Math.floor((rw - 10) / 5.6)), 10, ink(x.c), 'start', 600);
          out += txt(rx + 7, ry + 30, pctTxt(x.v / W * 100), 12, ink(x.c), 'start', 800);
        }
      }
      return head() + out;
    }
    // donut
    let a = 0;
    for (const x of live) {
      const b = a + (2 * Math.PI * x.v) / W, gap = live.length > 1 ? 0.012 : 0;
      out += b - a >= 2 * Math.PI - 0.001
        ? `<circle cx="120" cy="120" r="86" stroke="${x.c}" stroke-width="34" fill="none"${cls(x, 'mp-arc')}>${tip(x)}</circle>`
        : `<path d="${arc(86, a + gap, b - gap)}" stroke="${x.c}" stroke-width="34" fill="none"${cls(x, 'mp-arc')}>${tip(x)}</path>`;
      if (x.over) out += `<path d="${arc(108, a + gap, b - gap)}" stroke="#e04848" stroke-width="4" fill="none" stroke-linecap="round" class="mp-lbl"/>`;
      a = b;
    }
    return out + middle();
  }
  const hlChart = (svg, id) => svg.querySelectorAll('.mp-sl').forEach((s) => s.classList.toggle('on', !!id && s.dataset.id === id));

  // ---------- Gantt ----------
  // ---------- timeline (Gantt) ----------
  // Scale: 'fit' squeezes the whole project into the width; day/week/month/year use a fixed size per day and scroll sideways.
  const SCALES = ['fit', 'day', 'week', 'month', 'year'];
  const SCALE_NAME = { fit: 'Fit', day: 'Days', week: 'Weeks', month: 'Months', year: 'Years' };
  const PPD = { day: 30, week: 9, month: 3.2, year: 0.8 }; // pixels per day
  const LOC = AR ? 'ar-EG' : 'en-GB';
  const fmt = (d, o) => d.toLocaleDateString(LOC, o);
  function range(s0, e0, sc) {
    const a = parse(s0), b = parse(e0);
    if (sc === 'day') { a.setDate(a.getDate() - 2); b.setDate(b.getDate() + 4); }
    else if (sc === 'week') { a.setDate(a.getDate() - ((a.getDay() + 6) % 7) - 7); b.setDate(b.getDate() + 14); }
    else if (sc === 'month') { a.setDate(1); b.setDate(1); b.setMonth(b.getMonth() + 2); }
    else if (sc === 'year') { a.setMonth(0, 1); b.setFullYear(b.getFullYear() + 1, 0, 1); }
    return [iso(a), iso(b)];
  }
  // two rows of labels: the big unit on top, the small one under it
  function ticks(s0, e0, sc, span) {
    const top = [], bot = [];
    const d = parse(s0);
    const push = (arr, label, cls) => arr.push({ at: diff(s0, iso(d)) / span * 100, label, cls });
    if (sc === 'fit') {
      d.setDate(1);
      while (iso(d) <= e0) { if (iso(d) >= s0) push(bot, fmt(d, { month: 'short', year: span > 300 ? '2-digit' : undefined })); d.setMonth(d.getMonth() + 1); }
      return { top, bot };
    }
    const start = parse(s0);
    while (iso(d) < e0) {
      const first = iso(d) === s0;
      if (sc === 'day') {
        if (d.getDate() === 1 || first) push(top, fmt(d, { month: 'long', year: 'numeric' }));
        push(bot, fmt(d, { day: 'numeric' }), S.cal.off.includes(d.getDay()) || S.cal.hol.includes(iso(d)) ? 'we' : '');
        d.setDate(d.getDate() + 1);
      } else if (sc === 'week') {
        if (d.getDate() <= 7 || first) push(top, fmt(d, { month: 'short', year: 'numeric' }));
        push(bot, fmt(d, { day: 'numeric' }));
        d.setDate(d.getDate() + 7);
      } else if (sc === 'month') {
        if (d.getMonth() === 0 || first) push(top, String(d.getFullYear()));
        push(bot, fmt(d, { month: 'short' }));
        d.setMonth(d.getMonth() + 1);
      } else {
        if (d.getMonth() === 0) push(top, String(d.getFullYear()));
        push(bot, (AR ? 'ر' : 'Q') + (Math.floor(d.getMonth() / 3) + 1));
        d.setMonth(d.getMonth() + 3);
      }
      if (d - start > 4000 * DAY) break;
    }
    return { top, bot };
  }
  // the rows of this level, plus the parts of any row opened with the round arrow
  function ganttRows(list, pc, depth, out = []) {
    list.forEach((n, i) => {
      const c = colorOf(list, i, pc);
      out.push({ n, c, depth, s: startOf(n), e: endOf(n), p: progOf(n) });
      if (n.kids.length && expOpen.has(n.id)) ganttRows(n.kids, c, depth + 1, out);
    });
    return out;
  }
  function ganttHtml(h, hl, print) {
    const rows = ganttRows(h.list, h.color, 0).filter((r) => r.s && r.e);
    if (!rows.length) return `<p class="mp-empty">${esc(T('Add items with a start date to see the timeline.'))}</p>`;
    const sc = print ? 'fit' : (S.scale || 'fit');
    const BV = S.base && S.base.v ? S.base.v : null;
    const ds = rows.flatMap((r) => [r.s, r.e].concat(BV && BV[r.n.id] ? BV[r.n.id].slice(0, 2) : [])).filter(Boolean).sort();
    const [s0, e0] = range(ds[0], ds[ds.length - 1], sc);
    const span = Math.max(7, diff(s0, e0));
    const x = (d) => (diff(s0, d) / span) * 100;
    const tk = ticks(s0, e0, sc, span);
    const lab = (arr) => arr.map((m) => `<span class="${m.cls || ''}" style="inset-inline-start:${m.at}%">${esc(m.label)}</span>`).join('');
    const today = iso(new Date());
    const tl = today >= s0 && today <= e0 ? `<i class="pp-today" style="inset-inline-start:${x(today)}%" title="${esc(T('Today'))}"></i>` : '';
    const fixed = sc !== 'fit';
    const W = fixed ? Math.round(span * PPD[sc]) : 0;
    const grid = sc === 'day' ? PPD.day : sc === 'week' ? PPD.week * 7 : 0;
    const fl = S.crit || !print ? floats() : null;
    const crit = (n) => !!(S.crit && fl) && (n.kids.length ? leaves(n.kids).some((y) => fl.get(y.id) <= 0) : fl.get(n.id) <= 0);
    return `<div class="pp-gantt sc-${sc}${fixed ? ' fixed' : ''}${print ? ' print' : ''}${BV ? ' has-base' : ''}${S.crit ? ' crit-on' : ''}" data-s0="${s0}" data-span="${span}" style="${fixed ? `--gw:${W}px;` : ''}${grid ? `--gg:${grid}px;` : ''}">
      <div class="pp-g-row pp-g-head"><span class="pp-g-lab"></span><div class="pp-g-track pp-months${tk.top.length ? ' two' : ''}">${tk.top.length ? `<div class="pp-tk1">${lab(tk.top)}</div>` : ''}<div class="pp-tk2">${lab(tk.bot)}</div></div></div>
      ${rows.map((r) => {
        const over = sum(r.n, 'spent') > sum(r.n, 'budget') && sum(r.n, 'budget') > 0;
        const late = r.e < today && r.p < 100;
        const parts = r.n.kids.length, ex = parts && expOpen.has(r.n.id), ms = !parts && r.n.ms;
        const b = BV && BV[r.n.id], vb = b ? diff(b[1], r.e) : 0, f = fl && !parts ? fl.get(r.n.id) : null;
        let tip = `${r.n.name} · ${ms ? showDate(r.s) : `${showDate(r.s)} → ${showDate(r.e)} · ${workDiff(r.s, r.e)} ${T('days')}`} · ${Math.round(r.p)}%`;
        if (b) tip += ` · ${T('Baseline')}: ${showDate(b[1])}${vb ? ` (${vb > 0 ? '+' : '−'}${Math.abs(vb)} ${T('days')})` : ''}`;
        if (f != null) tip += ` · ${f <= 0 ? T('Critical') : `${T('Float')}: ${f} ${T('days')}`}`;
        const cc = crit(r.n) ? ' crit' : '';
        const base = b ? `<i class="pp-base" style="inset-inline-start:${x(b[0])}%;width:${Math.max(0.6, x(b[1]) - x(b[0]))}%"></i>` : '';
        const bar = ms
          ? `<div class="pp-bar ms${cc}" data-open="${r.n.id}" data-bar="${r.n.id}" style="inset-inline-start:${x(r.s)}%" title="${esc(tip)}"><i class="pp-dia"></i></div>`
          : `<div class="pp-bar${over ? ' over' : ''}${late ? ' late' : ''}${parts ? ' group' : ''}${cc}" data-open="${r.n.id}" data-bar="${r.n.id}" style="inset-inline-start:${x(r.s)}%;width:${Math.max(0.8, x(r.e) - x(r.s))}%" title="${esc(tip)}"><b style="width:${r.p}%"></b><span class="${r.p < 18 ? 'lo' : ''}">${Math.round(r.p)}%</span>${print || parts ? '' : '<i class="pp-h s" data-h="s"></i><i class="pp-h e" data-h="e"></i>'}</div>`;
        const dot = print || parts ? '' : `<i class="pp-lk" data-lk="${r.n.id}" style="inset-inline-start:${x(r.e)}%" title="${esc(T('Drag onto another task to link them'))}"></i>`;
        return `<div class="pp-g-row${hl === r.n.id ? ' hl' : ''}${r.depth ? ' sub' : ''}" data-id="${r.n.id}" style="--c:${r.c};--d:${r.depth}">
          <span class="pp-g-lab">${parts && !print ? `<button type="button" class="pp-g-exp${ex ? ' on' : ''}" data-exp="${r.n.id}" aria-expanded="${ex ? 'true' : 'false'}" aria-label="${esc(T(ex ? 'Hide its parts' : 'Show its parts here'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button>` : ''}<button type="button" class="pp-g-name" data-open="${r.n.id}">${ms ? '◆ ' : ''}${esc(r.n.name)}</button></span>
          <div class="pp-g-track">${tl}${base}${bar}${dot}</div>
        </div>`;
      }).join('')}
    </div>`;
  }
  // arrows from a task to what waits for it. A task inside a closed section points from (or to) the section.
  function drawLinks(wrap) {
    const g = wrap && wrap.querySelector('.pp-gantt'); if (!g) return;
    const old = g.querySelector('.pp-links'); if (old) old.remove();
    const gr = g.getBoundingClientRect(); if (!gr.width) return;
    const bars = new Map([...g.querySelectorAll('.pp-bar[data-bar]')].map((b) => [b.dataset.bar, b]));
    const shown = (id) => { const p = pathTo(id); if (!p) return null; for (let i = p.length - 1; i >= 0; i--) if (bars.has(p[i])) return p[i]; return null; };
    const rtl = getComputedStyle(g).direction === 'rtl', fl = S.crit ? floats() : null;
    const isCrit = (id) => { if (!fl) return false; const f = find(id); return !!f && (f.n.kids.length ? leaves(f.n.kids).some((y) => fl.get(y.id) <= 0) : fl.get(id) <= 0); };
    const seen = new Map(), segs = [];
    for (const n of leaves()) {
      for (const d of depsOf(n)) {
        const a = shown(d), b = shown(n.id);
        if (!a || !b || a === b) continue;
        const red0 = isCrit(d) && isCrit(n.id);
        if (seen.has(a + '>' + b)) { if (red0) seen.set(a + '>' + b, true); continue; }
        seen.set(a + '>' + b, red0);
        const ra = bars.get(a).getBoundingClientRect(), rb = bars.get(b).getBoundingClientRect();
        const x1 = (rtl ? ra.left : ra.right) - gr.left, y1 = ra.top + ra.height / 2 - gr.top;
        const x2 = (rtl ? rb.right : rb.left) - gr.left;
        const xv = rtl ? Math.min(x1 - 6, x2 - 6) : Math.max(x1 + 6, x2 + 6);
        const y2 = (rb.top > ra.top ? rb.top - 1 : rb.bottom + 1) - gr.top;
        segs.push([a + '>' + b, `M${x1.toFixed(1)} ${y1.toFixed(1)}H${xv.toFixed(1)}V${y2.toFixed(1)}`]);
      }
    }
    if (!segs.length) return;
    // grey first, red on top
    const out = segs.map(([k, d]) => [seen.get(k), d]).sort((p, q) => p[0] - q[0]).map(([red, d]) => `<path d="${d}" class="${red ? 'crit' : ''}" marker-end="url(#${red ? 'ppArwC' : 'ppArw'})"/>`).join('');
    g.insertAdjacentHTML('beforeend', `<svg class="pp-links" width="${g.scrollWidth}" height="${g.offsetHeight}" aria-hidden="true"><defs><marker id="ppArw" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="#7b8494"/></marker><marker id="ppArwC" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="#e04848"/></marker></defs>${out}</svg>`);
  }
  // move a task, or every task of a section, by some days
  function shift(n, dd) {
    if (n.kids.length) n.kids.forEach((c) => shift(c, dd));
    else if (n.start) n.start = addDays(n.start, dd);
  }
  function drawGantt() { $('ppGantt').innerHTML = ganttHtml(here()); drawLinks($('ppGantt')); }

  // ---------- page ----------
  function cards() {
    const r = root(), b = sum(r, 'budget'), sp = sum(r, 'spent'), p = progOf(r), e = endOf(r);
    const over = sp > b;
    const card = (c, l, v, sub, cls = '') => `<div class="mp-card ${cls}" style="--c:${c}"><span>${esc(T(l))}</span><b dir="ltr">${v}</b><i>${sub}</i></div>`;
    return card('#2d6be9', 'Budget', money(b), esc(S.cur))
      + card(over ? '#e04848' : '#f59624', 'Spent', money(sp), `${pctTxt(b ? sp / b * 100 : 0)} ${esc(T('of budget'))}`, over ? 'over' : '')
      + card(over ? '#e04848' : '#12a38a', over ? 'Over budget' : 'Remaining', money(Math.abs(b - sp)), esc(S.cur), over ? 'over' : '')
      + card('#7b5cf0', 'Progress', `${Math.round(p)}%`, `<span class="pp-mini"><b style="width:${p}%"></b></span>`)
      + card('#9a6b3f', 'Finish', esc(showDate(finOf(r))), baseSub(e) || `${esc(T('Start'))} ${esc(showDate(startOf(r)))}`)
      + veCard(r, card)
      + (S.vars.length ? card('#e2558f', 'Variations', sgn(varTot('approved', 'cost')), `${sgn(varTot('approved', 'days'))} ${esc(T('days'))} · ${esc(T('approved'))}`) : '');
  }
  const sgn = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
  function baseSub(e) {
    const b = S.base && S.base.v._root; if (!b || !e) return '';
    const d = diff(b[1], e);
    return `<span class="${d > 0 ? 'pp-late' : d < 0 ? 'pp-early' : ''}">${d ? `${Math.abs(d)} ${esc(T('days'))} ` : ''}${esc(T(d > 0 ? 'later than the baseline' : d < 0 ? 'earlier than the baseline' : 'on the baseline'))}</span>`;
  }
  const varTot = (st, k) => S.vars.filter((v) => (v.st || 'proposed') === st).reduce((s, v) => s + snum(v[k]), 0);
  function veCard(r, card) {
    const ap = veSum(r, 'approved'), pr = veSum(r, 'proposed'), o = origOf(r);
    if (!ap && !pr) return card('#3c9a3c', 'Value engineering', '0', esc(T('Mark a saving on any item')));
    return card('#3c9a3c', 'VE saved', money(ap), `${pctTxt(o ? ap / o * 100 : 0)} ${esc(T('of the original cost'))}${pr ? ` · ${esc(T('proposed'))} ${money(pr)}` : ''}`);
  }
  function render(keepRows) {
    const h = here();
    $('ppName').value = S.name;
    $('ppCur').value = S.cur;
    $('ppCards').innerHTML = cards();
    $('ppPath').innerHTML = [`<button type="button" data-path="0">${esc(S.name || T('Project'))}</button>`]
      .concat(h.t.map((x, i) => `<span aria-hidden="true">›</span><button type="button" data-path="${i + 1}" style="--c:${x.color}">${esc(x.node.name)}</button>`)).join('');
    $('ppPath').lastElementChild.classList.add('on');
    box.querySelectorAll('[data-chart]').forEach((x) => { const on = x.dataset.chart === (S.chart || 'donut'); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    $('ppDonut').innerHTML = donutSvg(h);
    drawGantt();
    const B = sum(h.node || root(), 'budget');
    if (!keepRows) $('ppRows').innerHTML = h.list.length ? rowsHtml(h.list, h.color, 0)
      : `<p class="mp-empty">${esc(T(h.node ? 'Split this item into tasks, for example survey, excavation and backfill.' : 'Add your first trade.'))}</p>`;
    $('ppAdd').textContent = h.node ? `+ ${T('Add item')}` : `+ ${T('Add section')}`;
    veLog();
    syncGbar(); renderMore();
  }
  // one row, then (when opened with the round arrow) its parts under it, one level deeper
  function rowsHtml(list, pc, depth) {
    const B = list.reduce((s, x) => s + sum(x, 'budget'), 0);
    return list.map((n, i) => {
      const c = colorOf(list, i, pc), parts = n.kids.length, b = sum(n, 'budget'), sp = sum(n, 'spent'), ex = parts && expOpen.has(n.id);
      const ro = parts ? ` readonly title="${esc(T('Total of its parts'))}"` : '';
      const arrow = parts ? `<button type="button" class="pp-exp${ex ? ' on' : ''}" data-exp="${n.id}" aria-expanded="${ex ? 'true' : 'false'}" title="${esc(T(ex ? 'Hide its parts' : 'Show its parts here'))}" aria-label="${esc(T(ex ? 'Hide its parts' : 'Show its parts here'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button>` : '<span class="pp-exp-sp"></span>';
      return `<div class="pp-row${sp > b && b > 0 ? ' over' : ''}${depth ? ' sub' : ''}" data-id="${n.id}" style="--c:${c};--d:${depth}">
        <label class="mp-sw" title="${esc(T('Change colour'))}"><input type="color" value="${/^#/.test(c) ? c : '#888888'}" data-k="color" aria-label="${esc(T('Change colour'))}"></label>
        <input type="text" class="pp-name" value="${esc(n.name)}" data-k="name" aria-label="${esc(T('Name'))}">
        <label><span>${esc(T('Budget'))}</span><input type="text" inputmode="decimal" dir="ltr" value="${parts ? money(b) : (n.budget ?? '')}" data-k="budget"${ro}></label>
        <label><span>${esc(T('Spent'))}</span><input type="text" inputmode="decimal" dir="ltr" value="${parts ? money(sp) : (n.spent ?? '')}" data-k="spent"${ro}></label>
        <label><span>${esc(T('Start'))}</span><input type="date" value="${startOf(n)}" data-k="start"${parts ? ' readonly' : ''}></label>
        <label><span>${esc(T('Days'))}</span><input type="number" min="1" dir="ltr" value="${parts ? diff(startOf(n), endOf(n)) || '' : n.ms ? 0 : (n.days ?? '')}" data-k="days"${parts ? ro : n.ms ? ` readonly title="${esc(T('Milestone'))}"` : ''}></label>
        <label><span>${esc(T('Done'))}</span><input type="number" min="0" max="100" dir="ltr" value="${Math.round(progOf(n))}" data-k="progress"${ro}></label>
        <span class="pp-sharebox">${arrow}<span class="pp-share" dir="ltr" title="${esc(T(depth ? 'Share of the item above' : 'Share of the budget'))}">${pctTxt(B ? b / B * 100 : 0)}</span></span>
        <span class="mp-acts">${veBtn(n)}<button type="button" class="mp-open" data-open="${n.id}">${parts ? `${parts} ${esc(T(parts === 1 ? 'part' : 'parts'))}` : esc(T('Break down'))} ›</button><button type="button" class="mp-del" data-del="${n.id}" aria-label="${esc(T('Delete'))}" title="${esc(T('Delete'))}">×</button></span>
        ${!parts && veOpen.has(n.id) ? vePanel(n) : ''}
      </div>${ex ? `<div class="pp-subs" style="--c:${c}">${rowsHtml(n.kids, c, depth + 1)}</div>` : ''}`;
    }).join('');
  }
  // open every row down to the items that carry VE, with their VE boxes, without leaving this page
  function showVe(id) {
    const f = find(id); if (!f) return;
    for (const x of veList(f.n.kids, [f.n])) { x.t.slice(0, -1).forEach((y) => expOpen.add(y.id)); veOpen.add(x.n.id); }
    render();
  }
  function veBtn(n) {
    if (n.kids.length) {
      const ap = veSum(n, 'approved'), pr = veSum(n, 'proposed');
      return ap || pr ? `<button type="button" class="pp-ve-tag" data-vetag="${n.id}" title="${esc(T('Edit its value engineering here'))}">VE ${money(ap || pr)}</button>` : '';
    }
    const v = num(n.ve), st = n.veStatus || 'proposed';
    return `<button type="button" class="pp-ve-btn${v ? ' has ' + st : ''}${veOpen.has(n.id) ? ' on' : ''}" data-ve="${n.id}" title="${esc(T('Value engineering'))}">VE${v ? ' ' + money(v) : ''}</button>`;
  }
  function vePanel(n) {
    const st = n.veStatus || 'proposed';
    return `<div class="pp-ve">
      <label><span>${esc(T('Saving'))}</span><input type="text" inputmode="decimal" dir="ltr" value="${n.ve ?? ''}" data-k="ve" placeholder="0"></label>
      <label><span>${esc(T('Status'))}</span><select data-k="veStatus">${VE_ST.map((x) => `<option value="${x}"${x === st ? ' selected' : ''}>${esc(T(x[0].toUpperCase() + x.slice(1)))}</option>`).join('')}</select></label>
      <label class="pp-ve-note"><span>${esc(T('What changed'))}</span><input type="text" value="${esc(n.veNote || '')}" data-k="veNote" placeholder="${esc(T('e.g. porcelain instead of marble'))}"></label>
      <p class="pp-ve-help">${esc(T('Approved savings are taken off the budget: keep the budget at the new cost, the original cost is budget + saving.'))}</p>
    </div>`;
  }
  function veLog() {
    const L = veList(), r = root(), o = origOf(r), el = $('ppVeLog');
    if (!L.length) { if (!el.contains(document.activeElement)) el.innerHTML = ''; return; }
    const tot = (st) => L.filter((x) => (x.n.veStatus || 'proposed') === st).reduce((a, x) => a + num(x.n.ve), 0);
    const sums = `${VE_ST.map((st) => `<span class="${st}"><b dir="ltr">${money(tot(st))}</b> ${esc(T(st[0].toUpperCase() + st.slice(1)))}</span>`).join('')}<span><b dir="ltr">${pctTxt(o ? tot('approved') / o * 100 : 0)}</b> ${esc(T('of the original cost'))}</span>`;
    // typing in the log: only the totals change, so the box being typed in is not rebuilt
    if (el.contains(document.activeElement) && el.querySelector('.pp-ve-sum')) { el.querySelector('.pp-ve-sum').innerHTML = sums; return; }
    el.innerHTML = `<h3>${esc(T('Value engineering log'))}</h3>
      <div class="pp-ve-sum">${sums}</div>
      <table><thead><tr><th>${esc(T('Section › item'))}</th><th>${esc(T('What changed'))}</th><th>${esc(T('Saving'))}</th><th>${esc(T('Status'))}</th></tr></thead><tbody>${L.map((x) => {
        const st = x.n.veStatus || 'proposed';
        return `<tr data-vid="${x.n.id}"><td><button type="button" data-go="${x.n.id}">${x.t.map((y) => esc(y.name)).join(' › ')}</button></td><td><input type="text" value="${esc(x.n.veNote || '')}" data-k="veNote" aria-label="${esc(T('What changed'))}"></td><td><input type="text" inputmode="decimal" dir="ltr" value="${x.n.ve ?? ''}" data-k="ve" aria-label="${esc(T('Saving'))}"></td><td><select class="pp-st ${st}" data-k="veStatus" aria-label="${esc(T('Status'))}">${VE_ST.map((y) => `<option value="${y}"${y === st ? ' selected' : ''}>${esc(T(y[0].toUpperCase() + y.slice(1)))}</option>`).join('')}</select></td></tr>`;
      }).join('')}</tbody></table>`;
  }
  function goTo(id) {
    const x = veList().find((y) => y.n.id === id); if (!x) return;
    path = x.t.slice(0, -1).map((y) => y.id); veOpen.add(id); render();
    const row = box.querySelector(`.pp-row[data-id="${id}"]`); if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  // refresh numbers while typing without rebuilding the inputs
  function update() {
    const h = here();
    $('ppCards').innerHTML = cards();
    $('ppDonut').innerHTML = donutSvg(h);
    drawGantt();
    const B = sum(h.node || root(), 'budget');
    box.querySelectorAll('.pp-row').forEach((r) => {
      const f = find(r.dataset.id); if (!f) return;
      const b = sum(f.n, 'budget'), sp = sum(f.n, 'spent'), PB = r.classList.contains('sub') ? f.list.reduce((s, x) => s + sum(x, 'budget'), 0) : B;
      r.querySelector('.pp-share').textContent = pctTxt(PB ? b / PB * 100 : 0);
      if (f.n.kids.length) { // totals of a row whose parts are being edited under it
        const v = { budget: money(b), spent: money(sp), start: startOf(f.n), days: diff(startOf(f.n), endOf(f.n)) || '', progress: Math.round(progOf(f.n)) };
        r.querySelectorAll('input[data-k]').forEach((i) => { if (i.dataset.k in v && i !== document.activeElement) i.value = v[i.dataset.k]; });
        const tag = r.querySelector('.pp-ve-tag'), html = veBtn(f.n); // appears, changes or goes with the VE of its parts
        if (tag) tag.outerHTML = html; else if (html) r.querySelector('.mp-acts').insertAdjacentHTML('afterbegin', html);
      }
      else { const si = r.querySelector('[data-k=start]'); if (si && si !== document.activeElement && si.value !== (f.n.start || '')) si.value = f.n.start || ''; } // moved by a link
      r.classList.toggle('over', sp > b && b > 0);
      const vb = r.querySelector('.pp-ve-btn');
      if (vb) { const v = num(f.n.ve); vb.textContent = 'VE' + (v ? ' ' + money(v) : ''); vb.className = `pp-ve-btn${v ? ' has ' + (f.n.veStatus || 'proposed') : ''}${veOpen.has(f.n.id) ? ' on' : ''}`; }
    });
    veLog();
    renderMore();
  }

  function open(id) {
    const h = here();
    if (h.list.some((n) => n.id === id)) path.push(id); else return;
    render(); log('pp-open');
    $('ppPath').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ---------- events ----------
  box.addEventListener('focusin', (e) => { if (e.target.matches('.pp-row input, .pp-row select, #ppName, #ppVeLog input, #ppVeLog select, #ppMore input, #ppMore select')) snap(); });
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'ppName') { S.name = t.value; save(); return; }
    if (t.dataset.vk) { // variations table
      const v = S.vars.find((y) => y.id === t.closest('tr').dataset.var); if (!v) return;
      v[t.dataset.vk] = t.value; if (t.dataset.vk === 'st') t.className = 'pp-st ' + t.value;
      save(); return update();
    }
    if (t.dataset.pk) { S.pay[t.dataset.pk] = t.value; save(); return update(); }
    const lr = t.closest('tr[data-vid]');
    if (lr) { // editing in the VE log
      const g = find(lr.dataset.vid); if (!g) return;
      g.n[t.dataset.k] = t.value; if (t.dataset.k === 'veStatus') t.className = 'pp-st ' + t.value;
      const pi = box.querySelector(`.pp-row[data-id="${g.n.id}"] .pp-ve [data-k="${t.dataset.k}"]`); if (pi) pi.value = t.value;
      save(); return update();
    }
    const row = t.closest('.pp-row'); if (!row) return;
    const f = find(row.dataset.id); if (!f) return;
    const k = t.dataset.k;
    if (k === 'name') { f.n.name = t.value; save(); return update(); }
    if (k === 'color') { f.n.color = t.value; row.style.setProperty('--c', t.value); save(); return update(); }
    if (f.n.kids.length || t.readOnly) return;
    if (k === 've' || k === 'veNote' || k === 'veStatus') { f.n[k] = t.value; if (k === 've' && !f.n.veStatus) f.n.veStatus = 'proposed'; save(); return update(); }
    f.n[k] = k === 'progress' ? Math.max(0, Math.min(100, +t.value || 0)) : t.value;
    save(); update();
  });
  box.addEventListener('change', (e) => {
    if (e.target.id === 'ppCur') { snap(); S.cur = e.target.value; save(); render(); }
    else if (e.target.matches('.pp-name, #ppName')) render(true); // keep the rows so a click on the next box is not lost
    else if (e.target.closest('#ppVeLog')) setTimeout(() => { if (!$('ppVeLog').contains(document.activeElement)) veLog(); });
  });
  box.addEventListener('click', (e) => {
    if (e.target.closest('#ppVeLog input, #ppVeLog select')) return;
    const t = e.target.closest('button, .mp-sl, .pp-bar');
    if (!t) return;
    if (t.dataset.chart) { S.chart = t.dataset.chart; save(); box.querySelectorAll('[data-chart]').forEach((x) => { x.classList.toggle('on', x === t); x.setAttribute('aria-pressed', x === t); }); $('ppDonut').innerHTML = donutSvg(here()); log('pp-chart-' + S.chart); return; }
    if (t.dataset.scale) return setScale(t.dataset.scale);
    if (t.dataset.crit) { S.crit = !S.crit; save(); render(); log('pp-crit'); return; }
    if (t.dataset.base) { if (S.base && !confirm(T('Replace the saved baseline with the plan as it is now?'))) return; snap(); saveBase(); save(); render(); log('pp-base'); return; }
    if (t.dataset.baseclr) { if (!confirm(T('Clear the baseline?'))) return; snap(); delete S.base; save(); render(); return; }
    if (t.dataset.cal) { const rc = t.getBoundingClientRect(); openCal(rc.left, rc.bottom + 6); return; }
    if (t.dataset.tab) { S.tab = t.dataset.tab; save(); renderMore(true); log('pp-tab-' + S.tab); return; }
    if (t.dataset.addvar) {
      snap(); const v = { id: nid(), no: S.vars.length + 1, date: iso(new Date()), desc: '', cost: '', days: '', st: 'proposed', done: 0 };
      S.vars.push(v); save(); render(); renderMore(true); const i = box.querySelector(`tr[data-var="${v.id}"] [data-vk=desc]`); if (i) i.focus(); log('pp-var'); return;
    }
    if (t.dataset.delvar) { snap(); S.vars = S.vars.filter((v) => v.id !== t.dataset.delvar); save(); render(); renderMore(true); return; }
    if (t.dataset.payprint) { printPay(); return; }
    if (t.dataset.paynext) {
      if (!confirm(T('Start the next certificate? What is certified now becomes certified before.'))) return;
      snap(); const c = payCalc(); S.pay.prev = Math.round(c.net); S.pay.no = (parseInt(S.pay.no, 10) || 0) + 1; save(); render(); renderMore(true); log('pp-paynext'); return;
    }
    if (t.dataset.today) { if ((S.scale || 'fit') === 'fit') setScale('week'); scrollToDay(iso(new Date())); return; }
    if (t.dataset.go) return goTo(t.dataset.go);
    if (t.dataset.exp) { expOpen.has(t.dataset.exp) ? expOpen.delete(t.dataset.exp) : expOpen.add(t.dataset.exp); render(); log('pp-expand'); return; }
    if (t.dataset.vetag) { showVe(t.dataset.vetag); log('pp-ve-here'); return; }
    if (t.dataset.ve) { veOpen.has(t.dataset.ve) ? veOpen.delete(t.dataset.ve) : veOpen.add(t.dataset.ve); render(); const i = box.querySelector(`.pp-row[data-id="${t.dataset.ve}"] [data-k=ve]`); if (i) i.focus(); log('pp-ve'); return; }
    if (t.dataset.open) return open(t.dataset.open);
    if (t.classList.contains('mp-sl')) return open(t.dataset.id);
    if (t.dataset.path != null) { path = path.slice(0, +t.dataset.path); return render(); }
    if (t.dataset.del) {
      const f = find(t.dataset.del); if (!f) return;
      if (f.n.kids.length && !confirm(T('Delete this item and all its parts?'))) return;
      snap(); f.list.splice(f.list.indexOf(f.n), 1); save(); render(); log('pp-del');
    }
  });
  box.addEventListener('mouseover', (e) => {
    const r = e.target.closest('.pp-row, .mp-sl, .pp-g-row');
    const id = (r && r.dataset.id) || '';
    if (id === box.dataset.hl) return;
    box.dataset.hl = id;
    // highlight in place: redrawing the chart here swallowed the first click on a shape
    hlChart($('ppDonut'), id);
    box.querySelectorAll('.pp-row, .pp-g-row').forEach((x) => x.classList.toggle('hl', x.dataset.id === id));
  });
  // ---------- load the project (or start a villa) ----------
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S || !Array.isArray(S.items)) S = fromTpl('villa');
  norm(S);

  $('ppDonut').insertAdjacentHTML('beforebegin', chartPicker(S.chart || 'donut'));

  // ---------- timeline: scale, drag, right-click menu ----------
  const G = $('ppGantt');
  { const w = document.createElement('div'); w.className = 'pp-gwrap'; G.before(w); w.append(G); } // the scale bar and the timeline share the second column
  G.insertAdjacentHTML('beforebegin', `<div class="pp-gbar"><div class="mp-charts pp-scales" role="group" aria-label="${esc(T('Timeline'))}">${SCALES.map((s) => `<button type="button" data-scale="${s}" aria-pressed="false">${esc(T(SCALE_NAME[s]))}</button>`).join('')}</div><button type="button" class="pp-go-today" data-today="1">${esc(T('Today'))}</button><button type="button" class="pp-gbtn" data-crit="1" aria-pressed="false">${esc(T('Critical path'))}</button><span class="pp-basebox"></span><button type="button" class="pp-gbtn" data-cal="1">${esc(T('Working days'))}</button><p class="pp-ghint">${esc(T('Drag a bar to move it or its ends to change the dates. Drag the dot after a bar onto another task to link them. Right-click a bar for more.'))}</p></div>`);
  if (window.ResizeObserver) new ResizeObserver(() => drawLinks(G)).observe(G);
  function syncGbar() {
    syncScale();
    const c = box.querySelector('[data-crit]'); if (c) { c.classList.toggle('on', !!S.crit); c.setAttribute('aria-pressed', !!S.crit); }
    const k = box.querySelector('[data-cal]'); if (k) k.classList.toggle('on', calOn());
    const b = box.querySelector('.pp-basebox');
    if (b) b.innerHTML = S.base
      ? `<button type="button" class="pp-gbtn on" data-base="1" title="${esc(T('Save the baseline again from the plan as it is now'))}">${esc(T('Baseline'))} · ${esc(showDate(S.base.at))}</button><button type="button" class="pp-gbtn pp-x" data-baseclr="1" title="${esc(T('Clear the baseline'))}" aria-label="${esc(T('Clear the baseline'))}">×</button>`
      : `<button type="button" class="pp-gbtn" data-base="1" title="${esc(T('Keep the plan as it is now, to compare later'))}">${esc(T('Save baseline'))}</button>`;
  }
  const syncScale = () => box.querySelectorAll('[data-scale]').forEach((b) => { const on = b.dataset.scale === (S.scale || 'fit'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  // scroll the timeline so a day is in view (today, or the first bar)
  function scrollToDay(d) {
    const g = G.querySelector('.pp-gantt'); if (!g || !g.classList.contains('fixed')) return;
    const tr = g.querySelector('.pp-g-row:not(.pp-g-head) .pp-g-track'); if (!tr) return;
    const px = diff(g.dataset.s0, d) / +g.dataset.span * tr.clientWidth;
    const lab = g.querySelector('.pp-g-lab').offsetWidth;
    G.scrollLeft = (getComputedStyle(G).direction === 'rtl' ? -1 : 1) * Math.max(0, px - 40);
    void lab;
  }
  function setScale(s) {
    S.scale = s; save(); syncScale(); drawGantt();
    const today = iso(new Date()), r = root();
    scrollToDay(today >= startOf(r) && today <= endOf(r) ? today : startOf(r));
    log('pp-scale-' + s);
  }
  syncScale();

  let drag = null, noClick = false;
  let ln = null; // dragging a link from the dot after a bar
  G.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const lk = e.target.closest('.pp-lk');
    if (lk) {
      const g = lk.closest('.pp-gantt'), gr = g.getBoundingClientRect(), r = lk.getBoundingClientRect();
      g.insertAdjacentHTML('beforeend', `<svg class="pp-ltmp" width="${g.scrollWidth}" height="${g.offsetHeight}" aria-hidden="true"><path/></svg>`);
      ln = { from: lk.dataset.lk, g, svg: g.lastElementChild, x1: r.left + r.width / 2 - gr.left, y1: r.top + r.height / 2 - gr.top, id: e.pointerId, to: null };
      g.classList.add('linking');
      lk.setPointerCapture(e.pointerId); e.preventDefault();
      return;
    }
    const bar = e.target.closest('.pp-bar'); if (!bar) return;
    const f = find(bar.dataset.bar); if (!f) return;
    const mode = e.target.dataset.h || 'move';
    if (mode !== 'move' && f.n.kids.length) return;
    const g = bar.closest('.pp-gantt'), track = bar.parentElement;
    drag = { f, mode, bar, g, x0: e.clientX, dpx: track.clientWidth / +g.dataset.span, rtl: getComputedStyle(g).direction === 'rtl', s: startOf(f.n), e: endOf(f.n), dd: 0, moved: false, id: e.pointerId };
    bar.setPointerCapture(e.pointerId);
  });
  G.addEventListener('pointermove', (e) => {
    if (ln && e.pointerId === ln.id) {
      const gr = ln.g.getBoundingClientRect();
      ln.svg.firstChild.setAttribute('d', `M${ln.x1} ${ln.y1}L${e.clientX - gr.left} ${e.clientY - gr.top}`);
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest('.pp-g-row[data-id]');
      const id = row && row.dataset.id !== ln.from ? row.dataset.id : null;
      if (id !== ln.to) { ln.g.querySelectorAll('.lk-target').forEach((x) => x.classList.remove('lk-target')); if (row && id) row.classList.add('lk-target'); ln.to = id; }
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const px = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(px) < 4) return;
    drag.moved = true; drag.bar.classList.add('dragging'); drag.g.classList.add('dragging');
    const dd = Math.round((drag.rtl ? -px : px) / drag.dpx);
    let s = drag.s, en = drag.e;
    if (drag.mode === 'move') { s = addDays(s, dd); en = addDays(en, dd); }
    else if (drag.mode === 's') { s = addDays(s, Math.min(dd, diff(drag.s, drag.e) - 1)); }
    else { en = addDays(en, Math.max(dd, 1 - diff(drag.s, drag.e))); }
    drag.ns = s; drag.ne = en; drag.dd = dd;
    const s0 = drag.g.dataset.s0, span = +drag.g.dataset.span;
    drag.bar.style.insetInlineStart = (diff(s0, s) / span * 100) + '%';
    drag.bar.style.width = Math.max(0.8, diff(s, en) / span * 100) + '%';
    let tip = drag.bar.parentElement.querySelector('.pp-tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'pp-tip'; drag.bar.parentElement.appendChild(tip); }
    tip.style.insetInlineStart = (diff(s0, s) / span * 100) + '%';
    tip.textContent = `${showDate(s)} → ${showDate(lastDay(s, en))} · ${workDiff(s, en)} ${T('days')}`;
  });
  const endDrag = (e) => {
    if (ln && e.pointerId === ln.id) {
      const l = ln; ln = null; l.svg.remove(); l.g.classList.remove('linking');
      l.g.querySelectorAll('.lk-target').forEach((x) => x.classList.remove('lk-target'));
      noClick = true; setTimeout(() => { noClick = false; }, 0);
      if (!l.to || e.type === 'pointercancel') return;
      const f = find(l.to); if (!f) return;
      // dropped on a section: link to its first task
      const n = f.n.kids.length ? leaves(f.n.kids).sort((a, b) => (a.start < b.start ? -1 : 1))[0] : f.n;
      if (!n || !canLink(n.id, l.from)) { if (window.FM && FM.toast) FM.toast(T('These tasks are already linked, or the link would go round in a loop.'), 'error'); return; }
      snap(); n.deps = [...depsOf(n), l.from]; save(); render(); log('pp-link');
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.moved) return;
    noClick = true; setTimeout(() => { noClick = false; }, 0);
    if (!d.ns || (d.ns === d.s && d.ne === d.e)) { drawGantt(); return; }
    snap();
    if (d.mode === 'move') shift(d.f.n, diff(d.s, d.ns));
    else { d.f.n.start = d.ns; d.f.n.days = Math.max(1, workDiff(d.ns, d.ne)); d.f.n.ms = false; }
    save(); render(); log('pp-drag-' + d.mode);
  };
  G.addEventListener('pointerup', endDrag);
  G.addEventListener('pointercancel', (e) => { if (ln && e.pointerId === ln.id) return endDrag(e); if (drag && e.pointerId === drag.id) { drag = null; drawGantt(); } });
  // a drag ends with a click on the bar: do not open the item then
  G.addEventListener('click', (e) => { if (noClick) { e.stopPropagation(); e.preventDefault(); } }, true);

  // right-click (or long press) on a bar or a name: dates, duration in days/weeks/months/years, move, scale
  const UNITS = ['days', 'weeks', 'months', 'years'];
  function durOf(n) {
    if (calOn()) return [Math.max(1, num(n.days) || 1), 'days'];
    const s = startOf(n), d = Math.max(1, diff(s, endOf(n)));
    for (let k = 1; k <= 40; k++) { if (addMonths(s, 12 * k) === endOf(n)) return [k, 'years']; }
    for (let k = 1; k <= 120; k++) { if (addMonths(s, k) === endOf(n)) return [k, 'months']; }
    if (d % 7 === 0) return [d / 7, 'weeks'];
    return [d, 'days'];
  }
  const daysFor = (s, k, u) => (u === 'weeks' ? 7 * k : u === 'months' ? diff(s, addMonths(s, k)) : u === 'years' ? diff(s, addMonths(s, 12 * k)) : k);
  let menu = null;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  function extraMenu(n) {
    const leaf = !n.kids.length, b = S.base && S.base.v[n.id];
    let o = '';
    if (b) { const d = diff(b[1], endOf(n)); o += `<p class="pp-menu-end">${esc(T('Baseline'))}: ${esc(showDate(b[0]))} → ${esc(showDate(baseFin(b)))}${d ? ` · <b class="${d > 0 ? 'pp-late' : 'pp-early'}">${d > 0 ? '+' : '−'}${Math.abs(d)} ${esc(T('days'))}</b>` : ''}</p>`; }
    if (!leaf) return o;
    const f = floats().get(n.id);
    if (f != null) o += `<p class="pp-menu-end">${f <= 0 ? `<b class="pp-late">${esc(T('On the critical path: a day late here is a day late for the project.'))}</b>` : `${esc(T('Can slip'))} <b>${f}</b> ${esc(T('days before the finish moves.'))}`}</p>`;
    o += `<label class="pp-menu-ck"><input type="checkbox" data-m="ms"${n.ms ? ' checked' : ''}> ${esc(T('Milestone (a date, no duration)'))}</label>`;
    const names = new Map(leafNames()), ds = depsOf(n), opts = leafNames().filter(([id]) => canLink(n.id, id));
    o += `<div class="pp-menu-sec">${esc(T('Waits for'))}</div>
      <div class="pp-menu-deps">${ds.map((d) => `<span>${esc(names.get(d) || '')}<button type="button" data-undep="${d}" aria-label="${esc(T('Remove link'))}" title="${esc(T('Remove link'))}">×</button></span>`).join('') || `<i>${esc(T('Nothing, it can start any time.'))}</i>`}</div>
      ${opts.length ? `<select data-m="dep" aria-label="${esc(T('Add a task it waits for'))}"><option value="">+ ${esc(T('Add a task it waits for'))}</option>${opts.map(([id, l]) => `<option value="${id}">${esc(l)}</option>`).join('')}</select>` : ''}`;
    return o;
  }
  // working days: days off in the week, holidays, and whether task days count them
  function calHtml() {
    const c = S.cal, wd = [0, 1, 2, 3, 4, 5, 6].map((i) => fmt(new Date(2024, 0, 7 + i), { weekday: 'short' }));
    return `<div class="pp-menu-h"><b>${esc(T('Working days'))}</b><button type="button" class="pp-menu-x" data-mx="1" aria-label="${esc(T('Close'))}">×</button></div>
      <label class="pp-menu-ck"><input type="checkbox" data-c="on"${c.on ? ' checked' : ''}> ${esc(T('Count task days as working days only'))}</label>
      <div class="pp-menu-sec">${esc(T('Days off every week'))}</div>
      <div class="pp-menu-wd">${wd.map((l, i) => `<button type="button" data-wd="${i}" class="${c.off.includes(i) ? 'on' : ''}" aria-pressed="${c.off.includes(i)}">${esc(l)}</button>`).join('')}</div>
      <div class="pp-menu-sec">${esc(T('Holidays'))}</div>
      <div class="pp-menu-holadd"><input type="date" data-c="hol" aria-label="${esc(T('Holidays'))}"><button type="button" data-addhol="1">${esc(T('Add'))}</button></div>
      <div class="pp-menu-hol">${[...c.hol].sort().map((h) => `<span>${esc(showDate(h))}<button type="button" data-delhol="${h}" aria-label="${esc(T('Delete'))}">×</button></span>`).join('') || `<i>${esc(T('None yet'))}</i>`}</div>
      <p class="pp-menu-note">${esc(T('With working days on, a 10-day task skips the days off, so it ends later. Days off show in red on the Days scale.'))}</p>`;
  }
  function openCal(cx, cy) {
    closeMenu();
    menu = document.createElement('div');
    menu.className = 'pp-menu'; menu.dataset.kind = 'cal'; menu.setAttribute('role', 'dialog'); menu.dir = AR ? 'rtl' : 'ltr';
    menu.innerHTML = calHtml();
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(cx, innerWidth - r.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(cy, innerHeight - r.height - 8)) + 'px';
    log('pp-cal');
  }
  function calDone() { save(); render(); refreshMenu(); }
  function calChange(e) { if (e.target.dataset.c === 'on') { snap(); S.cal.on = e.target.checked; calDone(); } }
  function calClick(b) {
    if (b.dataset.mx) return closeMenu();
    if (b.dataset.wd != null) {
      const d = +b.dataset.wd, o = S.cal.off, nw = o.includes(d) ? o.filter((y) => y !== d) : [...o, d].sort();
      if (nw.length > 6) return;
      snap(); S.cal.off = nw; return calDone();
    }
    if (b.dataset.addhol) { const i = menu.querySelector('[data-c=hol]'); if (i && parse(i.value) && !S.cal.hol.includes(i.value)) { snap(); S.cal.hol = [...S.cal.hol, i.value].sort(); calDone(); } return; }
    if (b.dataset.delhol) { snap(); S.cal.hol = S.cal.hol.filter((y) => y !== b.dataset.delhol); calDone(); }
  }
  function menuHtml(n) {
    const parts = n.kids.length, [k, u] = durOf(n);
    const mv = [['d', -1, '−1 day'], ['d', 1, '+1 day'], ['d', -7, '−1 week'], ['d', 7, '+1 week'], ['m', -1, '−1 month'], ['m', 1, '+1 month']];
    return `<div class="pp-menu-h"><i style="background:${box.querySelector(`.pp-g-row[data-id="${n.id}"]`)?.style.getPropertyValue('--c') || 'var(--accent)'}"></i><b>${esc(n.name)}</b><button type="button" class="pp-menu-x" data-mx="1" aria-label="${esc(T('Close'))}">×</button></div>
      <label><span>${esc(T('Start'))}</span><input type="date" data-m="start" value="${startOf(n)}"></label>
      ${parts ? `<p class="pp-menu-note">${esc(T('A section follows its parts: changing its start moves all of them.'))}</p>`
        : `<label><span>${esc(T('Duration'))}</span><span class="pp-menu-dur"><input type="number" min="1" dir="ltr" data-m="dur" value="${k}"><select data-m="unit">${UNITS.map((x) => `<option value="${x}"${x === u ? ' selected' : ''}>${esc(T(x))}</option>`).join('')}</select></span></label>`}
      <p class="pp-menu-end">${esc(T('Finish'))}: <b>${esc(showDate(finOf(n)))}</b> · ${workDiff(startOf(n), endOf(n))} ${esc(T(calOn() ? 'working days' : 'days'))}</p>${extraMenu(n)}
      <div class="pp-menu-sec">${esc(T('Move'))}</div>
      <div class="pp-menu-mv">${mv.map(([t2, v, l]) => `<button type="button" data-mv="${t2}${v}">${esc(T(l))}</button>`).join('')}</div>
      <div class="pp-menu-sec">${esc(T('Timeline'))}</div>
      <div class="pp-menu-sc">${SCALES.map((s) => `<button type="button" data-msc="${s}" class="${(S.scale || 'fit') === s ? 'on' : ''}">${esc(T(SCALE_NAME[s]))}</button>`).join('')}</div>
      <div class="pp-menu-acts"><button type="button" data-mopen="${n.id}">${esc(T(parts ? 'Open its tasks' : 'Break down'))} ›</button>${parts ? '' : `<button type="button" data-mve="${n.id}">${esc(T('Value engineering'))}</button>`}</div>`;
  }
  function openMenu(id, cx, cy) {
    const f = find(id); if (!f) return;
    closeMenu();
    menu = document.createElement('div');
    menu.className = 'pp-menu'; menu.dataset.id = id; menu.setAttribute('role', 'dialog'); menu.dir = AR ? 'rtl' : 'ltr';
    menu.innerHTML = menuHtml(f.n);
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(cx, innerWidth - r.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(cy, innerHeight - r.height - 8)) + 'px';
    log('pp-menu');
  }
  function refreshMenu() { if (!menu) return; if (menu.dataset.kind === 'cal') { menu.innerHTML = calHtml(); return; } const f = find(menu.dataset.id); if (!f) return closeMenu(); const a = document.activeElement, k = a && a.dataset.m; menu.innerHTML = menuHtml(f.n); if (k) menu.querySelector(`[data-m="${k}"]`)?.focus(); }
  G.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.pp-bar, .pp-g-name'); if (!el) return;
    e.preventDefault();
    openMenu(el.dataset.bar || el.dataset.open, e.clientX, e.clientY);
  });
  document.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('resize', closeMenu);
  document.addEventListener('change', (e) => {
    if (!menu || !menu.contains(e.target)) return;
    if (menu.dataset.kind === 'cal') return calChange(e);
    const f = find(menu.dataset.id); if (!f) return;
    const n = f.n, m = e.target.dataset.m;
    if (m === 'dep' && !e.target.value) return;
    snap();
    if (m === 'ms') { n.ms = e.target.checked; if (!n.ms && !num(n.days)) n.days = 1; }
    else if (m === 'dep') { if (canLink(n.id, e.target.value)) n.deps = [...depsOf(n), e.target.value]; }
    else if (m === 'start' && parse(e.target.value)) { if (n.kids.length) shift(n, diff(startOf(n), e.target.value)); else n.start = e.target.value; }
    else if (m === 'dur' || m === 'unit') {
      const k = Math.max(1, Math.round(+menu.querySelector('[data-m=dur]').value || 1)), u = menu.querySelector('[data-m=unit]').value;
      const cd = Math.max(1, daysFor(startOf(n), k, u));
      n.days = calOn() ? Math.max(1, workDiff(startOf(n), addDays(startOf(n), cd))) : cd; n.ms = false;
    }
    save(); render(); refreshMenu();
  });
  document.addEventListener('click', (e) => {
    if (!menu || !menu.contains(e.target)) return;
    const b = e.target.closest('button'); if (!b) return;
    if (menu.dataset.kind === 'cal') return calClick(b);
    const f = find(menu.dataset.id); if (!f) return closeMenu();
    if (b.dataset.mx) return closeMenu();
    if (b.dataset.undep) { snap(); f.n.deps = depsOf(f.n).filter((y) => y !== b.dataset.undep); save(); render(); refreshMenu(); return; }
    if (b.dataset.mv) {
      snap();
      const k = +b.dataset.mv.slice(1), s = startOf(f.n);
      shift(f.n, b.dataset.mv[0] === 'm' ? diff(s, addMonths(s, k)) : k);
      save(); render(); refreshMenu(); log('pp-menu-move'); return;
    }
    if (b.dataset.msc) { setScale(b.dataset.msc); refreshMenu(); return; }
    if (b.dataset.mopen) { closeMenu(); const x = find(b.dataset.mopen); if (x) { path = pathTo(b.dataset.mopen); render(); $('ppPath').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } return; }
    if (b.dataset.mve) { const id = b.dataset.mve; closeMenu(); pathTo(id).slice(path.length).forEach((y) => expOpen.add(y)); veOpen.add(id); render(); const i = box.querySelector(`.pp-row[data-id="${id}"] [data-k=ve]`); if (i) { i.scrollIntoView({ block: 'center', behavior: 'smooth' }); i.focus({ preventScroll: true }); } }
  });
  // ids from the top down to (and including) an item
  function pathTo(id, list = S.items, trail = []) {
    for (const n of list) { if (n.id === id) return [...trail, n.id]; const r = pathTo(id, n.kids, [...trail, n.id]); if (r) return r; }
    return null;
  }
  // ---------- cash flow, variations, payment certificate (tabs under the rows) ----------
  const TABS = [['cash', 'Cash flow'], ['vars', 'Variations'], ['pay', 'Payment certificate']];
  $('ppVeLog').insertAdjacentHTML('afterend', `<section class="pp-more" id="ppMore"><div class="mp-charts pp-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${esc(T(l))}</button>`).join('')}</div><div id="ppTab" role="tabpanel"></div></section>`);
  function renderMore(force) {
    const el = $('ppTab'); if (!el) return;
    const tab = S.tab || 'cash';
    box.querySelectorAll('[data-tab]').forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    if (!force && el.contains(document.activeElement)) { // typing here: only the results change
      const o = el.querySelector('[data-out]'); if (o) o.innerHTML = tab === 'vars' ? varSum() : tab === 'pay' ? payOut() : '';
      return;
    }
    el.innerHTML = tab === 'vars' ? varsHtml() : tab === 'pay' ? payHtml() : cashHtml();
  }
  // spending spread evenly over each task's (working) days, by month
  function monthly(base) {
    const m = new Map(), today = iso(new Date());
    let toDate = 0;
    const add = (s, e, b) => {
      if (!s || !(b > 0)) return;
      const days = [];
      for (let d = s, g = 0; d < e && g < 4000; d = addDays(d, 1), g++) if (!isOff(d)) days.push(d);
      if (!days.length) days.push(s);
      const per = b / days.length;
      for (const d of days) { const k = d.slice(0, 7); m.set(k, (m.get(k) || 0) + per); if (d < today) toDate += per; }
    };
    if (base) Object.values(S.base.v).forEach((v) => { if (v[3]) add(v[0], v[1], v[2]); });
    else leaves().forEach((n) => add(n.start, endOf(n), num(n.budget)));
    return { m, toDate };
  }
  function cashData() {
    const P = monthly(false), Bm = S.base ? monthly(true) : null;
    const keys = [...P.m.keys(), ...(Bm ? Bm.m.keys() : [])].sort();
    if (!keys.length) return null;
    const first = keys[0], last = keys[keys.length - 1], months = [], d = parse(first + '-01');
    while (iso(d).slice(0, 7) <= last && months.length < 240) { months.push(iso(d).slice(0, 7)); d.setMonth(d.getMonth() + 1); }
    let cp = 0, cb = 0;
    const rows = months.map((k) => { const p = P.m.get(k) || 0, b = Bm ? Bm.m.get(k) || 0 : 0; cp += p; cb += b; return { k, p, cp, b, cb }; });
    const H = Object.entries(S.hist || {}).filter(([k]) => k.slice(0, 7) >= first && k.slice(0, 7) <= last).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return { months, rows, total: cp, btotal: cb, base: !!Bm, toDate: P.toDate, H };
  }
  const short = (v) => (v >= 1e6 ? Math.round(v / 1e5) / 10 + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v)));
  const monthName = (k, o) => fmt(parse(k + '-01'), o);
  function cashSvg(c) {
    const W = 720, HH = 270, L = 54, R = 14, TP = 12, BT = 30, pw = W - L - R, ph = HH - TP - BT, n = c.months.length, w = pw / n;
    const top = Math.max(c.total, c.btotal, ...c.H.map(([, v]) => Math.max(v[0], v[1])), 1) * 1.06;
    const y = (v) => TP + ph - v / top * ph;
    const xd = (s) => { const i = c.months.indexOf(s.slice(0, 7)), d = parse(s), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return L + (i + (d.getDate() - 1) / dim) * w; };
    const maxP = Math.max(...c.rows.map((r) => r.p), 1), f1 = (v) => v.toFixed(1);
    let o = '';
    for (let i = 0; i <= 4; i++) { const v = top / 1.06 * i / 4, yy = y(v); o += `<line x1="${L}" x2="${W - R}" y1="${f1(yy)}" y2="${f1(yy)}" class="pp-cf-grid"/><text x="${L - 6}" y="${f1(yy + 4)}" text-anchor="end" class="pp-cf-ax">${short(v)}</text>`; }
    c.rows.forEach((r, i) => { const h = r.p / maxP * ph * 0.42; if (h > 0) o += `<rect x="${f1(L + i * w + w * 0.18)}" y="${f1(TP + ph - h)}" width="${f1(w * 0.64)}" height="${f1(h)}" rx="2" class="pp-cf-bar"><title>${esc(monthName(r.k, { month: 'long', year: 'numeric' }))}: ${money(r.p)}</title></rect>`; });
    const step = Math.ceil(n / 12);
    c.rows.forEach((r, i) => { if (i % step === 0) o += `<text x="${f1(L + i * w + w / 2)}" y="${HH - 9}" text-anchor="middle" class="pp-cf-ax">${esc(monthName(r.k, { month: 'short', year: n > 12 ? '2-digit' : undefined }))}</text>`; });
    const line = (pts, cls) => `<polyline points="${pts.map(([a, b]) => `${f1(a)},${f1(b)}`).join(' ')}" class="${cls}"/>`;
    if (c.base) o += line([[L, y(0)], ...c.rows.map((r, i) => [L + (i + 1) * w, y(r.cb)])], 'pp-cf-base');
    o += line([[L, y(0)], ...c.rows.map((r, i) => [L + (i + 1) * w, y(r.cp)])], 'pp-cf-plan');
    if (c.H.length) {
      const s0 = startOf(root()), x0 = s0 && s0 < c.H[0][0] && c.months.includes(s0.slice(0, 7)) ? xd(s0) : null;
      const pts = (k) => (x0 != null ? [[x0, y(0)]] : []).concat(c.H.map(([t2, v]) => [xd(t2), y(v[k])]));
      o += line(pts(1), 'pp-cf-earn') + line(pts(0), 'pp-cf-act');
      const [t2, v] = c.H[c.H.length - 1];
      o += `<circle cx="${f1(xd(t2))}" cy="${f1(y(v[0]))}" r="4.5" class="pp-cf-dot act"><title>${esc(T('Spent'))}: ${money(v[0])}</title></circle><circle cx="${f1(xd(t2))}" cy="${f1(y(v[1]))}" r="4.5" class="pp-cf-dot earn"><title>${esc(T('Value of work done'))}: ${money(v[1])}</title></circle>`;
    }
    const today = iso(new Date());
    if (c.months.includes(today.slice(0, 7))) o += `<line x1="${f1(xd(today))}" x2="${f1(xd(today))}" y1="${TP}" y2="${TP + ph}" class="pp-cf-today"/>`;
    return `<svg viewBox="0 0 ${W} ${HH}" class="pp-cf-svg" dir="ltr" role="img" aria-label="${esc(T('Cash flow'))}">${o}</svg>`;
  }
  function cashHtml() {
    const c = cashData();
    if (!c) return `<p class="mp-empty">${esc(T('Add budgets and dates to see the cash flow.'))}</p>`;
    const B = sum(root(), 'budget'), k = (cls, l) => `<span class="${cls}"><i></i>${esc(T(l))}</span>`;
    return `<div class="pp-cf-kpi"><span><b dir="ltr">${money(c.toDate)}</b> ${esc(T('Planned to spend by today'))}</span><span class="act"><b dir="ltr">${money(sum(root(), 'spent'))}</b> ${esc(T('Spent so far'))}</span><span class="earn"><b dir="ltr">${money(earned())}</b> ${esc(T('Value of work done'))}</span></div>
      <div class="pp-cf-leg">${k('plan', 'Planned, added up')}${c.base ? k('base', 'Baseline') : ''}${k('act', 'Spent')}${k('earn', 'Value of work done')}${k('bar', 'Planned each month')}</div>
      ${cashSvg(c)}
      <p class="pp-more-help">${esc(T('The budget of each task is spread evenly over its days. The Spent and Value of work done lines grow from what you enter, day by day.'))}</p>
      <div class="pp-tbl"><table class="pp-cf-tbl"><thead><tr><th>${esc(T('Month'))}</th><th>${esc(T('Planned'))}</th><th>${esc(T('Added up'))}</th><th>${esc(T('Of the budget'))}</th>${c.base ? `<th>${esc(T('Baseline'))}</th>` : ''}</tr></thead><tbody>${c.rows.map((r) => `<tr><td>${esc(monthName(r.k, { month: 'long', year: 'numeric' }))}</td><td dir="ltr">${money(r.p)}</td><td dir="ltr">${money(r.cp)}</td><td dir="ltr">${pctTxt(B ? r.cp / B * 100 : 0)}</td>${c.base ? `<td dir="ltr">${money(r.cb)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
  }
  function varsHtml() {
    const V = S.vars, st = (v) => VE_ST.map((y) => `<option value="${y}"${y === (v.st || 'proposed') ? ' selected' : ''}>${esc(T(cap(y)))}</option>`).join('');
    return `<div class="pp-var-top"><p class="pp-more-help">${esc(T('Log every change order: its cost (minus for an omission), the days it adds and its status. Approved ones change the contract value and the finish date.'))}</p><button type="button" class="btn" data-addvar="1">+ ${esc(T('Add variation'))}</button></div>
      ${V.length ? `<div class="pp-tbl"><table class="pp-var"><thead><tr><th>${esc(T('No.'))}</th><th>${esc(T('Date'))}</th><th>${esc(T('Description'))}</th><th>${esc(T('Cost'))}</th><th>${esc(T('Days'))}</th><th>${esc(T('Status'))}</th><th>${esc(T('Done'))} %</th><th></th></tr></thead><tbody>${V.map((v) => `<tr data-var="${v.id}"><td><input class="sm" data-vk="no" value="${esc(String(v.no ?? ''))}" aria-label="${esc(T('No.'))}"></td><td><input type="date" data-vk="date" value="${esc(v.date || '')}" aria-label="${esc(T('Date'))}"></td><td><input data-vk="desc" value="${esc(v.desc || '')}" placeholder="${esc(T('e.g. extra room on the roof'))}" aria-label="${esc(T('Description'))}"></td><td><input inputmode="decimal" dir="ltr" data-vk="cost" value="${esc(String(v.cost ?? ''))}" aria-label="${esc(T('Cost'))}"></td><td><input class="sm" type="number" dir="ltr" data-vk="days" value="${esc(String(v.days ?? ''))}" aria-label="${esc(T('Days'))}"></td><td><select class="pp-st ${v.st || 'proposed'}" data-vk="st" aria-label="${esc(T('Status'))}">${st(v)}</select></td><td><input class="sm" type="number" min="0" max="100" dir="ltr" data-vk="done" value="${esc(String(v.done ?? 0))}" aria-label="${esc(T('Done'))}"></td><td><button type="button" class="mp-del" data-delvar="${v.id}" aria-label="${esc(T('Delete'))}" title="${esc(T('Delete'))}">×</button></td></tr>`).join('')}</tbody></table></div>` : `<p class="mp-empty">${esc(T('No variations yet.'))}</p>`}
      <div class="pp-var-sum" data-out="1">${varSum()}</div>`;
  }
  function varSum() {
    const b = sum(root(), 'budget'), ac = varTot('approved', 'cost'), ad = Math.round(varTot('approved', 'days')), pc = varTot('proposed', 'cost'), pd = varTot('proposed', 'days');
    const e = finOf(root()), nf = e && ad ? (ad > 0 ? addDays(addWork(addDays(e, 1), ad), -1) : addDays(e, ad)) : e;
    return `<span><b dir="ltr">${money(b)}</b> ${esc(T('Budget'))}</span><span class="approved"><b dir="ltr">${sgn(ac)}</b> ${esc(T('Approved variations'))}</span><span><b dir="ltr">${money(b + ac)}</b> ${esc(T('Revised contract value'))}</span><span><b>${sgn(ad)} ${esc(T('days'))}</b> ${esc(T('Approved extra time'))}</span><span><b>${esc(showDate(nf))}</b> ${esc(T('Revised finish'))}</span>${pc || pd ? `<span class="proposed"><b>${sgn(pc)} · ${sgn(pd)} ${esc(T('days'))}</b> ${esc(T('Still proposed'))}</span>` : ''}`;
  }
  function payCalc() {
    const P = S.pay, r = root();
    const work = earned(), vd = S.vars.filter((v) => (v.st || 'proposed') === 'approved').reduce((s, v) => s + snum(v.cost) * Math.min(100, Math.max(0, snum(v.done))) / 100, 0);
    const gross = work + vd, contract = sum(r, 'budget') + varTot('approved', 'cost');
    const ret = gross * num(P.ret) / 100, adv = gross * num(P.adv) / 100, net = gross - ret - adv, prev = snum(P.prev), due = net - prev, vat = due * num(P.vat) / 100;
    return { work, vd, gross, contract, ret, adv, net, prev, due, vat, total: due + vat, advPaid: contract * num(P.adv) / 100 };
  }
  function payLines(c) {
    const P = S.pay, L = [[T('Contract value (budget + approved variations)'), c.contract, 'muted'], [T('Value of work done to date'), c.work, '']];
    if (c.vd) L.push([T('Approved variations done'), c.vd, '']);
    L.push([T('Gross value to date'), c.gross, 'sub'], [`${T('Less retention')} ${num(P.ret)}%`, -c.ret, ''], [`${T('Less advance payment recovery')} ${num(P.adv)}%`, -c.adv, ''], [T('Net value to date'), c.net, 'sub'], [T('Less certified before'), -c.prev, ''], [T('Amount due now'), c.due, 'sub']);
    if (num(P.vat)) L.push([`${T('VAT')} ${num(P.vat)}%`, c.vat, '']);
    L.push([`${T('Total to pay')} (${S.cur})`, c.total, 'total']);
    return L;
  }
  function payOut() {
    const c = payCalc();
    return `<table class="pp-pay"><tbody>${payLines(c).map(([l, v, k]) => `<tr class="${k}"><td>${esc(l)}</td><td dir="ltr">${v < 0 ? '−' : ''}${money(Math.abs(v))}</td></tr>`).join('')}</tbody></table>
      <p class="pp-more-help">${esc(T('Done so far'))}: <b dir="ltr">${pctTxt(c.contract ? c.gross / c.contract * 100 : 0)}</b> ${esc(T('of the contract'))} · ${esc(T('Advance paid at the start'))}: <b dir="ltr">${money(c.advPaid)}</b></p>`;
  }
  function payHtml() {
    const P = S.pay, f = (k, l, suf, dec) => `<label><span>${esc(T(l))}</span><input ${dec ? 'inputmode="decimal"' : 'type="number" step="any"'} dir="ltr" data-pk="${k}" value="${esc(String(P[k] ?? ''))}">${suf ? `<i>${suf}</i>` : ''}</label>`;
    return `<p class="pp-more-help">${esc(T('An interim payment certificate from the progress you entered: work done, less retention and the advance payment recovery, less what was certified before.'))}</p>
      <div class="pp-pay-in">${f('no', 'Certificate no.')}${f('adv', 'Advance payment', '%')}${f('ret', 'Retention', '%')}${f('vat', 'VAT', '%')}${f('prev', 'Certified before (net)', '', true)}</div>
      <div data-out="1">${payOut()}</div>
      <div class="pp-pay-acts"><button type="button" class="btn" data-payprint="1">${esc(T('Print certificate'))}</button><button type="button" class="btn ghost" data-paynext="1">${esc(T('Start the next certificate'))}</button></div>`;
  }
  function printDiv(inner, title) {
    const p = document.createElement('div');
    p.id = 'ppPrint'; p.dir = AR ? 'rtl' : 'ltr'; p.innerHTML = inner;
    document.body.appendChild(p);
    document.documentElement.classList.add('pp-printing');
    const t0 = document.title; document.title = title;
    const done = () => { p.remove(); document.documentElement.classList.remove('pp-printing'); document.title = t0; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  function printPay() {
    printDiv(`<h1>${esc(T('Interim payment certificate'))} ${esc(T('No.'))} ${esc(String(S.pay.no))}</h1><p class="mpp-sub">${esc(S.name)} · ${esc(showDate(iso(new Date())))} · ${esc(S.cur)}</p>${payOut()}<div class="pp-sign"><span>${esc(T('Prepared by'))}: ____________________</span><span>${esc(T('Approved by'))}: ____________________</span></div><p class="mpp-foot">filemanagertoolkit.com/project-planner</p>`, 'payment-certificate-' + S.pay.no);
    log('pp-payprint');
  }

  // ---------- MS Project (XML): tasks, levels, dates, progress, links ----------
  $('ppMsp').onclick = () => {
    const rows = flat().filter((y) => startOf(y.n)), uid = new Map(rows.map((y, i) => [y.n.id, i + 1]));
    if (!rows.length) return;
    const r = root(), hrs = (d) => `PT${d * 8}H0M0S`;
    const xe = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const tasks = rows.map((y, i) => {
      const n = y.n, leaf = !n.kids.length, s = startOf(n), e = endOf(n), ms = leaf && n.ms;
      const d = ms ? 0 : leaf ? Math.max(1, num(n.days) || 1) : Math.max(1, workDiff(s, e));
      const st = `${s}T08:00:00`, fin = ms ? st : `${finOf(n)}T17:00:00`;
      const links = leaf ? depsOf(n).filter((q) => uid.has(q)).map((q) => `<PredecessorLink><PredecessorUID>${uid.get(q)}</PredecessorUID><Type>1</Type><CrossProject>0</CrossProject><LinkLag>0</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`).join('') : '';
      return `<Task><UID>${i + 1}</UID><ID>${i + 1}</ID><Name>${xe(n.name)}</Name><Type>1</Type><IsNull>0</IsNull><OutlineLevel>${y.depth + 1}</OutlineLevel><Start>${st}</Start><Finish>${fin}</Finish><Duration>${hrs(d)}</Duration><DurationFormat>7</DurationFormat><Manual>${leaf ? 1 : 0}</Manual>${leaf ? `<ManualStart>${st}</ManualStart><ManualFinish>${fin}</ManualFinish><ManualDuration>${hrs(d)}</ManualDuration>` : ''}<Milestone>${ms ? 1 : 0}</Milestone><Summary>${leaf ? 0 : 1}</Summary><PercentComplete>${Math.round(progOf(n))}</PercentComplete>${leaf && num(n.budget) ? `<FixedCost>${Math.round(num(n.budget) * 100)}</FixedCost><FixedCostAccrual>3</FixedCostAccrual>` : ''}${links}</Task>`;
    }).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Project xmlns="http://schemas.microsoft.com/project"><SaveVersion>14</SaveVersion><Name>${xe(S.name || 'Project')}.xml</Name><Title>${xe(S.name || 'Project')}</Title><ScheduleFromStart>1</ScheduleFromStart><StartDate>${startOf(r)}T08:00:00</StartDate><FinishDate>${finOf(r)}T17:00:00</FinishDate><CurrencyCode>${xe(S.cur)}</CurrencyCode><CurrencySymbol>${xe(S.cur)}</CurrencySymbol><MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>2400</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth><Tasks>\n${tasks}\n</Tasks></Project>`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
    a.download = (S.name || 'project').replace(/[\\/:*?"<>|]+/g, '-') + ' (MS Project).xml';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    log('pp-msp');
  };

  $('ppAdd').onclick = () => {
    snap();
    const h = here();
    const last = h.list[h.list.length - 1];
    const n = { id: nid(), name: T(h.node ? 'New item' : 'New section'), start: last ? endOf(last) : (h.node ? startOf(h.node) : iso(new Date())), days: 7, budget: 0, spent: 0, progress: 0, kids: [] };
    if (h.node && !h.node.kids.length) Object.assign(n, { start: h.node.start, days: h.node.days, budget: h.node.budget, spent: h.node.spent, progress: h.node.progress });
    h.list.push(n);
    save(); render();
    const inp = box.querySelector(`.pp-row[data-id="${n.id}"] .pp-name`);
    if (inp) { inp.focus(); inp.select(); }
    log('pp-add');
  };
  $('ppUndo').disabled = true;
  $('ppUndo').onclick = () => { if (!undo.length) return; S = JSON.parse(undo.pop()); $('ppUndo').disabled = !undo.length; save(); render(); };
  $('ppTpl').onchange = (e) => {
    const k = e.target.value; e.target.value = '';
    if (!k) return;
    if (!confirm(T('Start a new project from this template? Your current project will be replaced.'))) return;
    snap(); const ch = S.chart; S = fromTpl(k); if (ch) S.chart = ch; path = []; save(); render(); log('pp-tpl-' + k);
  };

  // ---------- plan file: take the work to another device ----------
  $('ppSaveFile').onclick = () => { FM.savePlanFile('fmt-project-planner', S, S.name || T('Project plan')); log('pp-savefile'); };
  $('ppOpenFile').onclick = async () => {
    let d;
    try { d = await FM.openPlanFile('fmt-project-planner'); } catch { alert(FM.noteProblem(T('This file is not a Project Planner file from this page.'))); return; }
    if (!d) return;
    if (!(d && Array.isArray(d.items))) { alert(FM.noteProblem(T('This file is not a Project Planner file from this page.'))); return; }
    snap(); S = norm(d); path = []; save(); render(); log('pp-openfile');
  };

  // ---------- Excel: table + week-by-week Gantt ----------
  function flat() {
    const out = [];
    const walk = (list, depth, pc) => list.forEach((n, i) => { const c = colorOf(list, i, pc); out.push({ n, depth, c }); walk(n.kids, depth + 1, c); });
    walk(S.items, 0, null);
    return out;
  }
  $('ppXlsx').onclick = async () => {
    try {
      const ExcelJS = await FM.excel();
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(T('Project plan'), { views: [{ rightToLeft: AR, state: 'frozen', xSplit: 2, ySplit: 3 }] });
      const r = root(), s0 = startOf(r), e0 = endOf(r), BV = S.base && S.base.v, fl = floats();
      ws.addRow(['', S.name, `${T('Budget')}: ${money(sum(r, 'budget'))} ${S.cur}`, '', `${T('Spent')}: ${money(sum(r, 'spent'))}`, '', `${T('Progress')}: ${Math.round(progOf(r))}%`]).font = { bold: true, size: 13 };
      ws.addRow([]);
      const weeks = s0 && e0 ? Math.ceil(diff(s0, e0) / 7) : 0;
      const wk = Array.from({ length: weeks }, (_, i) => addDays(s0, i * 7));
      const extra = [T('Waits for'), T('Float (days)')].concat(BV ? [T('Baseline start'), T('Baseline finish'), T('Late (days)')] : []);
      const W0 = 10 + extra.length;
      const head = ['', T('Name'), T('Budget'), T('Spent'), T('Remaining'), T('Start'), T('Finish'), T('Days'), T('Done'), ...extra, ...wk.map((d) => parse(d).toLocaleDateString(AR ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' }))];
      const hr = ws.addRow(head); FM.styleHeaderRow(ws, hr.number);
      for (const x of flat()) {
        const n = x.n, leaf = !n.kids.length, b = sum(n, 'budget'), sp = sum(n, 'spent'), s = startOf(n), e = endOf(n), b0 = BV && BV[n.id], f = leaf ? fl.get(n.id) : undefined;
        const ex = [leaf ? depsOf(n).map((d) => { const g = find(d); return g ? g.n.name : ''; }).join(', ') : '', f == null ? '' : f];
        if (BV) ex.push(b0 && b0[0] ? xday(b0[0]) : '', b0 && b0[1] ? xday(baseFin(b0)) : '', b0 && e ? diff(b0[1], e) : '');
        const row = ws.addRow(['', (leaf && n.ms ? '◆ ' : '') + n.name, b, sp, b - sp, s ? xday(s) : '', e ? xday(finOf(n)) : '', leaf ? (n.ms ? 0 : num(n.days) || '') : (s && e ? diff(s, e) : ''), progOf(n) / 100, ...ex]);
        const hex = 'FF' + toHex(x.c);
        row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hex } };
        row.getCell(2).alignment = { indent: x.depth * 2 };
        if (x.depth === 0) row.font = { bold: true };
        if (f != null && f <= 0) row.getCell(2).font = { bold: x.depth === 0, color: { argb: 'FFD23C3C' } };
        [3, 4, 5].forEach((c) => { row.getCell(c).numFmt = '#,##0'; });
        if (sp > b && b > 0) row.getCell(5).font = { color: { argb: 'FFD23C3C' }, bold: true };
        [6, 7].forEach((c) => { row.getCell(c).numFmt = 'dd mmm yyyy'; });
        row.getCell(9).numFmt = '0%';
        if (BV) { [12, 13].forEach((c) => { row.getCell(c).numFmt = 'dd mmm yyyy'; }); if (b0 && e && diff(b0[1], e) > 0) row.getCell(14).font = { color: { argb: 'FFD23C3C' }, bold: true }; }
        if (s && e) wk.forEach((w, i) => {
          const we = addDays(w, 7);
          if (leaf && n.ms) { if (s >= w && s < we) { const c = row.getCell(W0 + i); c.value = '◆'; c.font = { color: { argb: hex }, bold: true }; c.alignment = { horizontal: 'center' }; } }
          else if (s < we && e > w) row.getCell(W0 + i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hex } };
        });
      }
      const widths = [3, 30, 13, 13, 13, 13, 13, 7, 7, 26, 9].concat(BV ? [13, 13, 9] : []);
      ws.columns.forEach((col, i) => { col.width = widths[i] || 6.5; });
      const L = veList();
      if (L.length) {
        const vs = wb.addWorksheet(T('Value engineering'), { views: [{ rightToLeft: AR, state: 'frozen', ySplit: 1 }] });
        const vh = vs.addRow([T('Section'), T('Section › item'), T('What changed'), T('Saving'), T('Status'), T('Budget now'), T('Original cost')]); FM.styleHeaderRow(vs, vh.number);
        for (const x of L) {
          const st = x.n.veStatus || 'proposed', b = num(x.n.budget);
          const row = vs.addRow([x.t[0].name, x.t.slice(1).map((y) => y.name).join(' › '), x.n.veNote || '', num(x.n.ve), T(st[0].toUpperCase() + st.slice(1)), b, b + (st === 'approved' ? num(x.n.ve) : 0)]);
          [4, 6, 7].forEach((c) => { row.getCell(c).numFmt = '#,##0'; });
          row.getCell(5).font = { bold: true, color: { argb: st === 'approved' ? 'FF2E8B3C' : st === 'rejected' ? 'FF888888' : 'FFC98A00' } };
        }
        vs.addRow([]);
        const o = origOf(r), ap = veSum(r, 'approved');
        for (const [l, v, f] of [[T('Approved savings'), ap, '#,##0'], [T('Proposed savings'), veSum(r, 'proposed'), '#,##0'], [T('Original cost'), o, '#,##0'], [T('Saved of the original cost'), o ? ap / o : 0, '0.0%']]) {
          const row = vs.addRow(['', '', l, v]); row.font = { bold: true }; row.getCell(4).numFmt = f;
        }
        vs.columns.forEach((c, i) => { c.width = [20, 30, 40, 13, 12, 14, 14][i]; });
      }
      const cd = cashData();
      if (cd) {
        const cs = wb.addWorksheet(T('Cash flow'), { views: [{ rightToLeft: AR, state: 'frozen', ySplit: 1 }] });
        const ch = cs.addRow([T('Month'), T('Planned'), T('Added up'), T('Of the budget'), ...(cd.base ? [T('Baseline')] : [])]); FM.styleHeaderRow(cs, ch.number);
        const Bt = sum(r, 'budget');
        cd.rows.forEach((y) => { const row = cs.addRow([xday(y.k + '-01'), Math.round(y.p), Math.round(y.cp), Bt ? y.cp / Bt : 0, ...(cd.base ? [Math.round(y.cb)] : [])]); row.getCell(1).numFmt = 'mmm yyyy'; [2, 3, 5].forEach((k) => { row.getCell(k).numFmt = '#,##0'; }); row.getCell(4).numFmt = '0%'; });
        cs.columns.forEach((col, i) => { col.width = [14, 14, 16, 13, 16][i] || 12; });
      }
      if (S.vars.length) {
        const vv = wb.addWorksheet(T('Variations'), { views: [{ rightToLeft: AR, state: 'frozen', ySplit: 1 }] });
        const vr = vv.addRow([T('No.'), T('Date'), T('Description'), T('Cost'), T('Days'), T('Status'), T('Done')]); FM.styleHeaderRow(vv, vr.number);
        S.vars.forEach((v) => { const row = vv.addRow([v.no, xday(v.date) || '', v.desc || '', snum(v.cost), snum(v.days), T(cap(v.st || 'proposed')), Math.min(100, num(v.done)) / 100]); row.getCell(2).numFmt = 'dd mmm yyyy'; row.getCell(4).numFmt = '#,##0;[Red]-#,##0'; row.getCell(7).numFmt = '0%'; });
        vv.columns.forEach((col, i) => { col.width = [7, 13, 40, 14, 8, 12, 8][i] || 10; });
      }
      {
        const ps = wb.addWorksheet(T('Payment certificate'), { views: [{ rightToLeft: AR }] });
        ps.addRow([`${T('Interim payment certificate')} ${T('No.')} ${S.pay.no}`]).font = { bold: true, size: 13 };
        ps.addRow([S.name, showDate(iso(new Date())), S.cur]);
        ps.addRow([]);
        for (const [l, v, k] of payLines(payCalc())) { const row = ps.addRow([l, Math.round(v)]); row.getCell(2).numFmt = '#,##0;[Red]-#,##0'; if (k === 'sub' || k === 'total') row.font = { bold: true }; }
        ps.columns.forEach((col, i) => { col.width = [48, 16, 10][i] || 10; });
      }
      await FM.downloadWorkbook(wb, 'project-plan.xlsx');
      log('pp-xlsx');
    } catch (e) { FM.toast && FM.toast(e.message, 'error'); }
  };

  // ---------- PDF ----------
  $('ppPdf').onclick = () => {
    const keep = path; path = [];
    const h = here(), r = root();
    const rows = flat().map((x) => { const n = x.n, b = sum(n, 'budget'), sp = sum(n, 'spent'); return `<tr class="d${Math.min(x.depth, 3)}${sp > b && b > 0 ? ' over' : ''}"><td><i style="background:${x.c}"></i><span style="padding-inline-start:${x.depth * 16}px">${esc(n.name)}</span></td><td dir="ltr">${money(b)}</td><td dir="ltr">${money(sp)}</td><td>${esc(showDate(startOf(n)))}</td><td>${esc(showDate(finOf(n)))}</td><td dir="ltr">${Math.round(progOf(n))}%</td></tr>`; }).join('');
    const p = document.createElement('div');
    p.id = 'ppPrint'; p.dir = AR ? 'rtl' : 'ltr';
    p.innerHTML = `<h1>${esc(S.name)}</h1><p class="mpp-sub">${esc(T('Budget'))}: <b dir="ltr">${money(sum(r, 'budget'))} ${esc(S.cur)}</b> · ${esc(T('Spent'))}: <b dir="ltr">${money(sum(r, 'spent'))}</b> · ${esc(T('Progress'))}: <b>${Math.round(progOf(r))}%</b> · ${esc(showDate(startOf(r)))} → ${esc(showDate(finOf(r)))}</p>
      <div class="mpp-top"><svg viewBox="0 0 240 240">${donutSvg(h)}</svg>${ganttHtml(h, null, true)}</div>
      <table><thead><tr><th>${esc(T('Name'))}</th><th>${esc(T('Budget'))}</th><th>${esc(T('Spent'))}</th><th>${esc(T('Start'))}</th><th>${esc(T('Finish'))}</th><th>${esc(T('Done'))}</th></tr></thead><tbody>${rows}</tbody></table>
      ${(() => { const c = cashData(); return c ? `<h3 class="pp-pr-h">${esc(T('Cash flow'))}</h3>${cashSvg(c)}` : ''; })()}
      ${veList().length ? `<div class="pp-ve-print">${(veLog(), $('ppVeLog').innerHTML)}</div>` : ''}
      <p class="mpp-foot">filemanagertoolkit.com/project-planner</p>`;
    path = keep;
    document.body.appendChild(p);
    document.documentElement.classList.add('pp-printing');
    const title = document.title; document.title = 'project-plan';
    const done = () => { p.remove(); document.documentElement.classList.remove('pp-printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    log('pp-pdf');
  };

  schedule(); track();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* ignore */ }
  FM.fillCurrencies($('ppCur'), T);
  $('ppSaved').textContent = `${T('Your project is saved on this device only.')} ${T('Use Save file to open it on another device.')}`;
  render();
})();
