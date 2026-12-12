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
  const addDays = (s, n) => { const d = parse(s) || new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const diff = (a, b) => Math.round((parse(b) - parse(a)) / DAY);
  const showDate = (s) => { const d = parse(s); return d ? d.toLocaleDateString(AR ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };

  // ---------- templates ----------
  const TPL = {
    villa: {
      en: 'Villa', ar: 'فيلا',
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
      items: [
        ['Demolition', 'الهدم والتكسير', [['Strip out', 'الفك والتكسير', 0, 5, 8000], ['Debris removal', 'نقل المخلفات', 5, 2, 3000]]],
        ['MEP', 'الكهرباء والسباكة', [['Electrical', 'الكهرباء', 7, 10, 25000], ['Plumbing', 'السباكة', 7, 8, 18000], ['Air conditioning', 'التكييف', 12, 6, 30000]]],
        ['Finishes', 'التشطيبات', [['Gypsum ceilings', 'الجبس بورد', 17, 8, 20000], ['Tiles', 'البلاط', 20, 12, 35000], ['Paint', 'الدهانات', 32, 8, 12000], ['Kitchen', 'المطبخ', 34, 6, 30000]]],
        ['Handover', 'التسليم', [['Cleaning and snags', 'النظافة والملاحظات', 40, 4, 3000]]],
      ],
    },
    discipline: {
      en: 'Building by discipline', ar: 'مبنى حسب التخصص',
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
    const start = iso(d0);
    const today = diff(start, iso(new Date()));
    const items = (t ? t.items : []).map(([en, ar, kids]) => ({
      id: nid(), name: AR ? ar : en, kids: kids.map(([e, a, off, days, budget, spent, ve]) => {
        const done = off + days <= today ? 100 : off < today ? Math.round((today - off) / days * 100) : 0;
        const v = ve ? { ve: ve[0], veStatus: ve[1], veNote: AR ? ve[3] : ve[2] } : {};
        return { id: nid(), name: AR ? a : e, start: addDays(start, off), days, budget, spent: spent != null ? spent : Math.round(budget * done / 100), progress: done, ...v, kids: [] };
      }),
    }));
    return { v: 1, name: t ? (AR ? t.ar : t.en) : (AR ? 'مشروعي' : 'My project'), cur: AR ? 'EGP' : 'AED', items };
  }

  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S || !Array.isArray(S.items)) S = fromTpl('villa');
  let path = [];
  const undo = [];
  const veOpen = new Set();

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
  const endOf = (n) => (n.kids.length ? n.kids.map(endOf).filter(Boolean).sort().pop() || '' : (n.start ? addDays(n.start, Math.max(1, num(n.days) || 1)) : ''));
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

  // ---------- save / undo ----------
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(S));
        const d = new Date();
        $('ppSaved').textContent = `${T('Your project is saved on this device only.')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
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
    const sl = h.list.map((n, i) => ({ n, v: sum(n, 'budget'), c: colorOf(h.list, i, h.color) })).filter((x) => x.v > 0);
    const whole = sl.reduce((s, x) => s + x.v, 0);
    let a = 0, out = '';
    if (!sl.length) out += '<circle cx="120" cy="120" r="86" fill="none" stroke="#c3c8d2" stroke-width="34" stroke-dasharray="4 6"/>';
    for (const x of sl) {
      const b = a + (2 * Math.PI * x.v) / whole, gap = sl.length > 1 ? 0.012 : 0;
      const w = hl === x.n.id ? 42 : 34, over = sum(x.n, 'spent') > x.v;
      const tip = `${esc(x.n.name)}: ${money(x.v)} (${pctTxt(x.v / whole * 100)})${over ? ' · ' + esc(T('Over budget')) : ''}`;
      out += b - a >= 2 * Math.PI - 0.001
        ? `<circle cx="120" cy="120" r="86" stroke="${x.c}" stroke-width="${w}" fill="none" data-id="${x.n.id}" class="mp-sl"><title>${tip}</title></circle>`
        : `<path d="${arc(86, a + gap, b - gap)}" stroke="${x.c}" stroke-width="${w}" fill="none" data-id="${x.n.id}" class="mp-sl"><title>${tip}</title></path>`;
      if (over) out += `<path d="${arc(108, a + gap, b - gap)}" stroke="#e04848" stroke-width="4" fill="none" stroke-linecap="round"/>`;
      a = b;
    }
    const node = h.node || root();
    out += `<text x="120" y="112" text-anchor="middle" class="mp-c1" dir="ltr">${money(sum(node, 'budget'))}</text>`;
    out += `<text x="120" y="132" text-anchor="middle" class="mp-c2">${esc(S.cur)} · ${esc(T('budget'))}</text>`;
    out += `<text x="120" y="150" text-anchor="middle" class="mp-c2">${esc(T('spent'))} ${money(sum(node, 'spent'))}</text>`;
    return out;
  }

  // ---------- Gantt ----------
  function ganttHtml(h, hl, print) {
    const list = h.list;
    const rows = list.map((n, i) => ({ n, c: colorOf(list, i, h.color), s: startOf(n), e: endOf(n), p: progOf(n) })).filter((r) => r.s && r.e);
    if (!rows.length) return `<p class="mp-empty">${esc(T('Add items with a start date to see the timeline.'))}</p>`;
    const s0 = rows.map((r) => r.s).sort()[0], e0 = rows.map((r) => r.e).sort().pop();
    const span = Math.max(7, diff(s0, e0));
    const x = (d) => (diff(s0, d) / span) * 100;
    // month marks
    let marks = '';
    const d = parse(s0); d.setDate(1);
    while (iso(d) <= e0) {
      const at = Math.max(0, x(iso(d)));
      if (at < 100) marks += `<span style="inset-inline-start:${at}%">${d.toLocaleDateString(AR ? 'ar-EG' : 'en-GB', { month: 'short', year: span > 300 ? '2-digit' : undefined })}</span>`;
      d.setMonth(d.getMonth() + 1);
    }
    const today = iso(new Date());
    const tl = today >= s0 && today <= e0 ? `<i class="pp-today" style="inset-inline-start:${x(today)}%" title="${esc(T('Today'))}"></i>` : '';
    return `<div class="pp-gantt${print ? ' print' : ''}">
      <div class="pp-g-row pp-g-head"><span></span><div class="pp-g-track pp-months">${marks}</div></div>
      ${rows.map((r) => {
        const over = sum(r.n, 'spent') > sum(r.n, 'budget') && sum(r.n, 'budget') > 0;
        const late = r.e < today && r.p < 100;
        return `<div class="pp-g-row${hl === r.n.id ? ' hl' : ''}" data-id="${r.n.id}" style="--c:${r.c}">
          <button type="button" class="pp-g-name" data-open="${r.n.id}">${esc(r.n.name)}</button>
          <div class="pp-g-track">${tl}<div class="pp-bar${over ? ' over' : ''}${late ? ' late' : ''}" data-open="${r.n.id}" style="inset-inline-start:${x(r.s)}%;width:${Math.max(0.8, x(r.e) - x(r.s))}%" title="${esc(r.n.name)} · ${showDate(r.s)} → ${showDate(r.e)} · ${Math.round(r.p)}%"><b style="width:${r.p}%"></b><span class="${r.p < 18 ? 'lo' : ''}">${Math.round(r.p)}%</span></div></div>
        </div>`;
      }).join('')}
    </div>`;
  }

  // ---------- page ----------
  function cards() {
    const r = root(), b = sum(r, 'budget'), sp = sum(r, 'spent'), p = progOf(r), e = endOf(r);
    const over = sp > b;
    const card = (c, l, v, sub, cls = '') => `<div class="mp-card ${cls}" style="--c:${c}"><span>${esc(T(l))}</span><b dir="ltr">${v}</b><i>${sub}</i></div>`;
    return card('#2d6be9', 'Budget', money(b), esc(S.cur))
      + card(over ? '#e04848' : '#f59624', 'Spent', money(sp), `${pctTxt(b ? sp / b * 100 : 0)} ${esc(T('of budget'))}`, over ? 'over' : '')
      + card(over ? '#e04848' : '#12a38a', over ? 'Over budget' : 'Remaining', money(Math.abs(b - sp)), esc(S.cur), over ? 'over' : '')
      + card('#7b5cf0', 'Progress', `${Math.round(p)}%`, `<span class="pp-mini"><b style="width:${p}%"></b></span>`)
      + card('#9a6b3f', 'Finish', esc(showDate(e)), `${esc(T('Start'))} ${esc(showDate(startOf(r)))}`)
      + veCard(r, card);
  }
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
    $('ppDonut').innerHTML = donutSvg(h);
    $('ppGantt').innerHTML = ganttHtml(h);
    const B = sum(h.node || root(), 'budget');
    if (!keepRows) $('ppRows').innerHTML = h.list.length ? h.list.map((n, i) => {
      const c = colorOf(h.list, i, h.color), parts = n.kids.length, b = sum(n, 'budget'), sp = sum(n, 'spent');
      const ro = parts ? ` readonly title="${esc(T('Total of its parts'))}"` : '';
      return `<div class="pp-row${sp > b && b > 0 ? ' over' : ''}" data-id="${n.id}" style="--c:${c}">
        <label class="mp-sw" title="${esc(T('Change colour'))}"><input type="color" value="${/^#/.test(c) ? c : '#888888'}" data-k="color" aria-label="${esc(T('Change colour'))}"></label>
        <input type="text" class="pp-name" value="${esc(n.name)}" data-k="name" aria-label="${esc(T('Name'))}">
        <label><span>${esc(T('Budget'))}</span><input type="text" inputmode="decimal" dir="ltr" value="${parts ? money(b) : (n.budget ?? '')}" data-k="budget"${ro}></label>
        <label><span>${esc(T('Spent'))}</span><input type="text" inputmode="decimal" dir="ltr" value="${parts ? money(sp) : (n.spent ?? '')}" data-k="spent"${ro}></label>
        <label><span>${esc(T('Start'))}</span><input type="date" value="${startOf(n)}" data-k="start"${parts ? ' readonly' : ''}></label>
        <label><span>${esc(T('Days'))}</span><input type="number" min="1" dir="ltr" value="${parts ? diff(startOf(n), endOf(n)) || '' : (n.days ?? '')}" data-k="days"${ro}></label>
        <label><span>${esc(T('Done'))}</span><input type="number" min="0" max="100" dir="ltr" value="${Math.round(progOf(n))}" data-k="progress"${ro}></label>
        <span class="pp-share" dir="ltr" title="${esc(T('Share of the budget'))}">${pctTxt(B ? b / B * 100 : 0)}</span>
        <span class="mp-acts">${veBtn(n)}<button type="button" class="mp-open" data-open="${n.id}">${parts ? `${parts} ${esc(T(parts === 1 ? 'part' : 'parts'))}` : esc(T('Break down'))} ›</button><button type="button" class="mp-del" data-del="${n.id}" aria-label="${esc(T('Delete'))}" title="${esc(T('Delete'))}">×</button></span>
        ${!parts && veOpen.has(n.id) ? vePanel(n) : ''}
      </div>`;
    }).join('') : `<p class="mp-empty">${esc(T(h.node ? 'Split this item into tasks, for example survey, excavation and backfill.' : 'Add your first trade.'))}</p>`;
    $('ppAdd').textContent = h.node ? `+ ${T('Add item')}` : `+ ${T('Add section')}`;
    veLog();
  }
  function veBtn(n) {
    if (n.kids.length) {
      const ap = veSum(n, 'approved'), pr = veSum(n, 'proposed');
      return ap || pr ? `<span class="pp-ve-tag" title="${esc(T('Value engineering'))}">VE ${money(ap || pr)}</span>` : '';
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
    const L = veList(), r = root(), o = origOf(r);
    if (!L.length) { $('ppVeLog').innerHTML = ''; return; }
    const tot = (st) => L.filter((x) => (x.n.veStatus || 'proposed') === st).reduce((a, x) => a + num(x.n.ve), 0);
    $('ppVeLog').innerHTML = `<h3>${esc(T('Value engineering log'))}</h3>
      <div class="pp-ve-sum">${VE_ST.map((st) => `<span class="${st}"><b dir="ltr">${money(tot(st))}</b> ${esc(T(st[0].toUpperCase() + st.slice(1)))}</span>`).join('')}<span><b dir="ltr">${pctTxt(o ? tot('approved') / o * 100 : 0)}</b> ${esc(T('of the original cost'))}</span></div>
      <table><thead><tr><th>${esc(T('Section › item'))}</th><th>${esc(T('What changed'))}</th><th>${esc(T('Saving'))}</th><th>${esc(T('Status'))}</th></tr></thead><tbody>${L.map((x) => {
        const st = x.n.veStatus || 'proposed';
        return `<tr data-go="${x.n.id}"><td><button type="button" data-go="${x.n.id}">${x.t.map((y) => esc(y.name)).join(' › ')}</button></td><td>${esc(x.n.veNote || '')}</td><td dir="ltr">${money(num(x.n.ve))}</td><td><span class="pp-st ${st}">${esc(T(st[0].toUpperCase() + st.slice(1)))}</span></td></tr>`;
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
    $('ppGantt').innerHTML = ganttHtml(h);
    const B = sum(h.node || root(), 'budget');
    box.querySelectorAll('.pp-row').forEach((r) => {
      const f = find(r.dataset.id); if (!f) return;
      const b = sum(f.n, 'budget'), sp = sum(f.n, 'spent');
      r.querySelector('.pp-share').textContent = pctTxt(B ? b / B * 100 : 0);
      r.classList.toggle('over', sp > b && b > 0);
      const vb = r.querySelector('.pp-ve-btn');
      if (vb) { const v = num(f.n.ve); vb.textContent = 'VE' + (v ? ' ' + money(v) : ''); vb.className = `pp-ve-btn${v ? ' has ' + (f.n.veStatus || 'proposed') : ''}${veOpen.has(f.n.id) ? ' on' : ''}`; }
    });
    veLog();
  }

  function open(id) {
    const h = here();
    if (h.list.some((n) => n.id === id)) path.push(id); else return;
    render(); log('pp-open');
    $('ppPath').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ---------- events ----------
  box.addEventListener('focusin', (e) => { if (e.target.matches('.pp-row input, .pp-row select, #ppName')) snap(); });
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'ppName') { S.name = t.value; save(); return; }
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
  });
  box.addEventListener('click', (e) => {
    const t = e.target.closest('button, .mp-sl, .pp-bar, tr[data-go]');
    if (!t) return;
    if (t.dataset.go) return goTo(t.dataset.go);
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
    // thicken the slice in place: redrawing the circle here swallowed the first click on a slice
    $('ppDonut').querySelectorAll('.mp-sl').forEach((s) => s.setAttribute('stroke-width', s.dataset.id === id ? 42 : 34));
    box.querySelectorAll('.pp-row, .pp-g-row').forEach((x) => x.classList.toggle('hl', x.dataset.id === id));
  });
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
    snap(); S = fromTpl(k); path = []; save(); render(); log('pp-tpl-' + k);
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
      const r = root(), s0 = startOf(r), e0 = endOf(r);
      ws.addRow(['', S.name, `${T('Budget')}: ${money(sum(r, 'budget'))} ${S.cur}`, '', `${T('Spent')}: ${money(sum(r, 'spent'))}`, '', `${T('Progress')}: ${Math.round(progOf(r))}%`]).font = { bold: true, size: 13 };
      ws.addRow([]);
      const weeks = s0 && e0 ? Math.ceil(diff(s0, e0) / 7) : 0;
      const wk = Array.from({ length: weeks }, (_, i) => addDays(s0, i * 7));
      const head = ['', T('Name'), T('Budget'), T('Spent'), T('Remaining'), T('Start'), T('Finish'), T('Days'), T('Done'), ...wk.map((d) => parse(d).toLocaleDateString(AR ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' }))];
      const hr = ws.addRow(head); FM.styleHeaderRow(ws, hr.number);
      for (const x of flat()) {
        const n = x.n, b = sum(n, 'budget'), sp = sum(n, 'spent'), s = startOf(n), e = endOf(n);
        const row = ws.addRow(['', n.name, b, sp, b - sp, s ? parse(s) : '', e ? parse(e) : '', s && e ? diff(s, e) : '', progOf(n) / 100]);
        const hex = 'FF' + toHex(x.c);
        row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hex } };
        row.getCell(2).alignment = { indent: x.depth * 2 };
        if (x.depth === 0) row.font = { bold: true };
        [3, 4, 5].forEach((c) => { row.getCell(c).numFmt = '#,##0'; });
        if (sp > b && b > 0) row.getCell(5).font = { color: { argb: 'FFD23C3C' }, bold: true };
        [6, 7].forEach((c) => { row.getCell(c).numFmt = 'dd mmm yyyy'; });
        row.getCell(9).numFmt = '0%';
        if (s && e) wk.forEach((w, i) => { const we = addDays(w, 7); if (s < we && e > w) row.getCell(10 + i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: hex } }; });
      }
      ws.columns.forEach((col, i) => { col.width = i === 0 ? 3 : i === 1 ? 30 : i < 5 ? 13 : i < 7 ? 13 : i < 9 ? 7 : 6.5; });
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
      await FM.downloadWorkbook(wb, 'project-plan.xlsx');
      log('pp-xlsx');
    } catch (e) { FM.toast && FM.toast(e.message, 'error'); }
  };

  // ---------- PDF ----------
  $('ppPdf').onclick = () => {
    const keep = path; path = [];
    const h = here(), r = root();
    const rows = flat().map((x) => { const n = x.n, b = sum(n, 'budget'), sp = sum(n, 'spent'); return `<tr class="d${Math.min(x.depth, 3)}${sp > b && b > 0 ? ' over' : ''}"><td><i style="background:${x.c}"></i><span style="padding-inline-start:${x.depth * 16}px">${esc(n.name)}</span></td><td dir="ltr">${money(b)}</td><td dir="ltr">${money(sp)}</td><td>${esc(showDate(startOf(n)))}</td><td>${esc(showDate(endOf(n)))}</td><td dir="ltr">${Math.round(progOf(n))}%</td></tr>`; }).join('');
    const p = document.createElement('div');
    p.id = 'ppPrint'; p.dir = AR ? 'rtl' : 'ltr';
    p.innerHTML = `<h1>${esc(S.name)}</h1><p class="mpp-sub">${esc(T('Budget'))}: <b dir="ltr">${money(sum(r, 'budget'))} ${esc(S.cur)}</b> · ${esc(T('Spent'))}: <b dir="ltr">${money(sum(r, 'spent'))}</b> · ${esc(T('Progress'))}: <b>${Math.round(progOf(r))}%</b> · ${esc(showDate(startOf(r)))} → ${esc(showDate(endOf(r)))}</p>
      <div class="mpp-top"><svg viewBox="0 0 240 240">${donutSvg(h)}</svg>${ganttHtml(h, null, true)}</div>
      <table><thead><tr><th>${esc(T('Name'))}</th><th>${esc(T('Budget'))}</th><th>${esc(T('Spent'))}</th><th>${esc(T('Start'))}</th><th>${esc(T('Finish'))}</th><th>${esc(T('Done'))}</th></tr></thead><tbody>${rows}</tbody></table>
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

  render();
})();
