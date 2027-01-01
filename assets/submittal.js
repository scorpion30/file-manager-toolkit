/* Submittal register (submittal-log-template.html). Same idea as the RFI log: a short form per submittal,
 * kept in localStorage, out of which come an Excel register that keeps working, and a printed cover sheet.
 * What other submittal logs miss and this one adds:
 *  - it works backwards from the date the item is needed on site: lead time + review time (with room for one
 *    resubmission) give the latest date to submit and the latest date to order, and it warns when they pass;
 *  - every resubmission is its own revision line, the old one is kept and marked superseded;
 *  - reviews that sit past their due date, and items not ordered in time, are flagged. Nothing is uploaded. */
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.querySelector('[data-sub]');
  if (!root) return;
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = (s) => esc(s).replace(/\n/g, '<br>');
  const log = (k) => { if (window.FMlog) window.FMlog(k); };
  const KEY = 'fm-submittal-v1';
  const DAY = 86400000;

  // ---------------------------------------------------------------- dates (ISO yyyy-mm-dd)
  const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const today = () => iso(new Date());
  const toMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : NaN);
  const addDays = (s, n) => (isFinite(toMs(s)) && isFinite(n) ? new Date(toMs(s) + n * DAY).toISOString().slice(0, 10) : '');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nice = (s) => (isFinite(toMs(s)) ? `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : '');
  const past = (s) => isFinite(toMs(s)) && toMs(today()) > toMs(s);
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : NaN; };

  // ---------------------------------------------------------------- state
  const TYPES = ['Shop drawings', 'Product data', 'Samples', 'Mockup', 'Test report', 'Certificate', 'O&M manual / closeout', 'Other'];
  const RESULTS = ['Pending', 'Approved', 'Approved as noted', 'Revise and resubmit', 'Rejected', 'For information only'];
  const OK = ['Approved', 'Approved as noted', 'For information only'];
  const BAD = ['Revise and resubmit', 'Rejected'];
  const blank = () => ({ id: Date.now() + Math.random(), n: 0, rev: 0, spec: '', title: '', type: 'Shop drawings', by: '', to: '', sub: '', need: '', lead: '', ret: '', result: 'Pending', rel: '', notes: '' });
  let S = { proj: '', projNo: '', from: '', days: '14', list: [] };
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = { ...S, ...saved, list: Array.isArray(saved.list) ? saved.list : [] }; } catch { /* ignore */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* full or blocked */ } };
  let cur = null;
  let filter = 'all';

  const pad = (n) => String(n).padStart(3, '0');
  const label = (r) => `${r.spec ? `${r.spec.trim()}-` : 'SUB-'}${pad(r.n)}`;
  const revLabel = (r) => `Rev ${r.rev || 0}`;
  const reviewDays = () => { const n = parseInt(S.days, 10); return n > 0 && n < 181 ? n : 14; };
  const nextN = (spec) => S.list.filter((r) => (r.spec || '').trim() === (spec || '').trim()).reduce((m, r) => Math.max(m, r.n || 0), 0) + 1;
  const latest = (r) => !S.list.some((x) => x !== r && x.n === r.n && (x.spec || '').trim() === (r.spec || '').trim() && (x.rev || 0) > (r.rev || 0));

  // The schedule worked backwards from the site date.
  function plan(r) {
    const d = reviewDays();
    const lead = num(r.lead);
    const orderBy = r.need && isFinite(lead) ? addDays(r.need, -Math.round(lead * 7)) : '';
    const submitBy = orderBy ? addDays(orderBy, -2 * d) : '';
    const due = r.sub ? addDays(r.sub, d) : '';
    const inReview = r.sub ? Math.max(0, Math.round(((isFinite(toMs(r.ret)) ? toMs(r.ret) : toMs(today())) - toMs(r.sub)) / DAY)) : '';
    return { orderBy, submitBy, due, inReview };
  }
  // One status word per line, worst first.
  function status(r) {
    const p = plan(r);
    if (!latest(r)) return { k: 'super', t: 'Superseded' };
    if (!r.sub) return past(p.submitBy) ? { k: 'late', t: 'Late to submit' } : { k: 'todo', t: 'Not submitted' };
    if (r.result === 'Pending') return past(p.due) && !r.ret ? { k: 'late', t: 'Review overdue' } : { k: 'review', t: 'In review' };
    if (BAD.includes(r.result)) return { k: 'warn', t: 'Resubmit' };
    if (OK.includes(r.result) && !r.rel && past(p.orderBy) && r.result !== 'For information only') return { k: 'late', t: 'Order late' };
    return { k: 'ok', t: r.result };
  }

  // ---------------------------------------------------------------- project fields
  const PF = { sbProj: 'proj', sbProjNo: 'projNo', sbFrom: 'from', sbDays: 'days' };
  for (const [id, k] of Object.entries(PF)) {
    $(id).value = S[k] ?? '';
    $(id).addEventListener('input', () => { S[k] = $(id).value; save(); showPlan(); drawList(); });
  }

  // ---------------------------------------------------------------- editor
  const EF = { sbSpec: 'spec', sbTitle: 'title', sbType: 'type', sbBy: 'by', sbTo: 'to', sbSub: 'sub', sbNeed: 'need', sbLead: 'lead', sbRet: 'ret', sbResult: 'result', sbRel: 'rel', sbNotes: 'notes' };
  function edit(r) {
    cur = r;
    for (const [id, k] of Object.entries(EF)) $(id).value = r[k] ?? '';
    $('sbReview').open = !!(r.ret || r.rel || r.result !== 'Pending');
    head(); showPlan(); check();
  }
  function newSub() {
    const r = blank();
    const last = S.list[S.list.length - 1];
    if (last) { r.to = last.to; r.spec = ''; }
    r.n = nextN(r.spec);
    edit(r);
  }
  function head() {
    if (!cur) return;
    const inList = S.list.includes(cur);
    $('sbNo').textContent = `${label(cur)} · ${revLabel(cur)}`;
    $('sbSave').textContent = T(inList ? 'Save changes' : 'Add to the register');
    $('sbDel').hidden = !inList;
    $('sbResub').hidden = !(inList && BAD.includes(cur.result) && latest(cur));
  }
  root.addEventListener('input', (e) => {
    const k = EF[e.target.id];
    if (!k || !cur) return;
    cur[k] = e.target.value;
    if (k === 'spec' && !S.list.includes(cur)) cur.n = nextN(cur.spec);
    if ((k === 'ret') && cur.ret && cur.result === 'Pending') { /* leave the result to the user, but open the section */ $('sbReview').open = true; }
    if (S.list.includes(cur)) { save(); drawList(); }
    head(); showPlan(); check();
  });
  root.addEventListener('change', (e) => {
    // A spec section typed on a line already in the register can meet a line that has the same number there.
    if (e.target.id !== 'sbSpec' || !cur || !S.list.includes(cur)) return;
    const same = (x) => (x.spec || '').trim() === (cur.spec || '').trim() && x.n === cur.n && (x.rev || 0) === (cur.rev || 0);
    if (S.list.some((x) => x !== cur && same(x))) { cur.n = 0; cur.n = nextN(cur.spec); save(); drawList(); head(); }
  });
  root.addEventListener('change', (e) => { if (EF[e.target.id]) e.target.dispatchEvent(new Event('input', { bubbles: true })); });

  function showPlan() {
    if (!cur) return;
    const p = plan(cur);
    const d = reviewDays();
    let h = '';
    if (p.submitBy) {
      h = `<div class="sb-dates">
        <div class="${!cur.sub && past(p.submitBy) ? 'late' : ''}"><small>${esc(T('Submit by'))}</small><b dir="ltr">${esc(nice(p.submitBy))}</b></div>
        <div class="${!cur.rel && past(p.orderBy) ? 'late' : ''}"><small>${esc(T('Order by'))}</small><b dir="ltr">${esc(nice(p.orderBy))}</b></div>
        <div><small>${esc(T('Needed on site'))}</small><b dir="ltr">${esc(nice(cur.need))}</b></div>
      </div><p class="hint">${esc(T('Worked back from the site date: the lead time, then'))} ${2 * d} ${esc(T('days for review and one resubmission.'))}</p>`;
    } else h = `<p class="hint">${esc(T('Add the date it is needed on site and the lead time, to see the latest date to submit and to order.'))}</p>`;
    if (cur.sub) h += `<p class="hint">${esc(T('Review due'))}: <b dir="ltr">${esc(nice(p.due))}</b> · ${esc(T('Days in review'))}: <b dir="ltr">${p.inReview}</b></p>`;
    $('sbPlan').innerHTML = h;
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function check() {
    if (!cur) return;
    const tips = [];
    if (!cur.title.trim()) { $('sbCheck').innerHTML = ''; return; }
    if (!cur.spec.trim()) tips.push(['', T('Add the spec section (like 05 12 00), so the reviewer knows which requirements to check it against.')]);
    if (!cur.need || !cur.lead) tips.push(['', T('Add when it is needed on site and the lead time. Most late submittals were on time for review but too late for the factory.')]);
    const p = plan(cur);
    if (!cur.sub && past(p.submitBy)) tips.push(['warn', T('The latest date to submit has passed. Ask the reviewer for a quick turnaround, or plan for a later delivery.')]);
    if (cur.sub && cur.result === 'Pending' && past(p.due) && !cur.ret) tips.push(['warn', T('The review is overdue. Send a reminder today.')]);
    const t = norm(cur.title);
    const twin = S.list.find((r) => r !== cur && r.n !== cur.n && norm(r.title) === t && (r.spec || '').trim() === (cur.spec || '').trim());
    if (twin) tips.push(['warn', `${T('Same title as')} ${label(twin)}. ${T('If this is a resubmission, open that one and press “Resubmit” instead.')}`]);
    $('sbCheck').innerHTML = tips.length ? tips.map(([c, x]) => `<p class="rf-tip ${c}">${esc(x)}</p>`).join('') : `<p class="rf-tip ok">${esc(T('✓ Spec section, site date and lead time are in. The dates above keep you on schedule.'))}</p>`;
  }

  $('sbSave').addEventListener('click', () => {
    if (!cur) return;
    if (!cur.title.trim()) { $('sbTitle').focus(); FM.toast(T('Type what the submittal is first.'), 'hint'); return; }
    const isNew = !S.list.includes(cur);
    if (isNew) S.list.push(cur);
    save(); drawList();
    log(isNew ? 'sub-add' : 'sub-save');
    FM.toast(`${label(cur)} ${T(isNew ? 'added to the register.' : 'saved.')}`);
    if (isNew) { newSub(); $('sbSpec').focus(); } else head();
  });
  $('sbNew').addEventListener('click', () => { newSub(); $('sbSpec').focus(); });
  $('sbDel').addEventListener('click', () => {
    if (!cur || !S.list.includes(cur)) return;
    if (!confirm(`${T('Delete')} ${label(cur)} ${revLabel(cur)}?`)) return;
    S.list = S.list.filter((r) => r !== cur);
    save(); drawList(); newSub();
  });
  // A resubmission is a new revision line; the old one stays, marked superseded.
  $('sbResub').addEventListener('click', () => {
    if (!cur) return;
    const r = { ...cur, id: Date.now() + Math.random(), rev: (cur.rev || 0) + 1, sub: today(), ret: '', result: 'Pending', rel: '', notes: '' };
    S.list.push(r);
    save(); edit(r); drawList();
    FM.toast(`${label(r)} ${revLabel(r)} ${T('added. The earlier revision is kept.')}`);
    log('sub-resubmit');
  });

  // ---------------------------------------------------------------- the register list
  const isOpen = (r) => latest(r) && !OK.includes(r.result);
  const isLate = (r) => status(r).k === 'late';
  function drawList() {
    const all = S.list;
    const cnt = { all: all.filter(latest).length, open: all.filter(isOpen).length, late: all.filter(isLate).length, done: all.filter((r) => latest(r) && OK.includes(r.result)).length };
    root.querySelectorAll('[data-f]').forEach((b) => { b.querySelector('b').textContent = cnt[b.dataset.f]; b.classList.toggle('on', b.dataset.f === filter); b.setAttribute('aria-pressed', b.dataset.f === filter); });
    const sorted = [...all].sort((a, b) => (a.spec || '').localeCompare(b.spec || '') || a.n - b.n || (a.rev || 0) - (b.rev || 0));
    const show = sorted.filter((r) => filter === 'all' || (filter === 'open' && isOpen(r)) || (filter === 'late' && isLate(r)) || (filter === 'done' && latest(r) && OK.includes(r.result)));
    $('sbEmpty').hidden = all.length > 0;
    $('sbTableWrap').hidden = !all.length;
    $('sbRows').innerHTML = show.map((r) => {
      const s = status(r), p = plan(r);
      const key = s.k === 'super' ? '' : !r.sub ? p.submitBy : r.result === 'Pending' ? p.due : p.orderBy;
      return `<tr data-id="${r.id}" class="st-${s.k}${r === cur ? ' cur' : ''}" tabindex="0">
        <td translate="no" dir="ltr">${esc(label(r))} <small>${esc(revLabel(r))}</small></td>
        <td class="rf-subj">${esc(r.title)}<br><small>${esc(T(r.type))}</small></td>
        <td>${esc(r.to)}</td>
        <td dir="ltr">${esc(nice(key))}</td>
        <td><span class="rf-st sb-${s.k}">${esc(T(s.t))}</span></td>
      </tr>`;
    }).join('') || `<tr><td colspan="5" class="hint">${esc(T('Nothing here.'))}</td></tr>`;
  }
  root.querySelector('.rf-filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; drawList(); });
  const pick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const r = S.list.find((x) => String(x.id) === tr.dataset.id);
    if (!r) return;
    edit(r); drawList();
    $('sbEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('sbRows').addEventListener('click', pick);
  $('sbRows').addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(e); });

  // ---------------------------------------------------------------- printed cover sheet
  function coverHtml(r) {
    const box = (on) => `<span class="rp-box">${on ? '✓' : ''}</span>`;
    const field = (l, v, cls = '') => `<div class="rp-f ${cls}"><small>${esc(T(l))}</small><div>${v ? lines(v) : '&nbsp;'}</div></div>`;
    const p = plan(r);
    return `<div class="rp">
      <header class="rp-head"><div><h1>${esc(T('Submittal'))}</h1><p>${esc([S.proj, S.projNo].filter(Boolean).join(' · '))}</p></div><div class="rp-no" dir="ltr">${esc(label(r))} · ${esc(revLabel(r))}</div></header>
      <div class="rp-grid">${field('To', r.to)}${field('From', S.from)}${field('Spec section', r.spec)}${field('Type', T(r.type))}${field('Date submitted', nice(r.sub))}${field('Review due', nice(p.due))}</div>
      ${field('Title', r.title, 'wide')}
      ${field('Prepared by', r.by, 'wide')}
      <div class="rp-grid">${field('Needed on site', nice(r.need))}${field('Lead time (weeks)', r.lead)}</div>
      ${field('Notes', r.notes, 'wide')}
      <h2>${esc(T('Review'))}</h2>
      <div class="rp-f wide"><small>${esc(T('Result'))}</small><div>${RESULTS.slice(1).map((x) => `${box(r.result === x)} ${esc(T(x))}`).join('&nbsp;&nbsp;&nbsp;')}</div></div>
      ${field('Comments', '', 'wide big')}
      <div class="rp-grid">${field('Reviewed by', '')}${field('Date returned', nice(r.ret))}</div>
      <div class="rp-grid rp-sign"><div><small>${esc(T('Signature (submitted by)'))}</small></div><div><small>${esc(T('Signature (reviewed by)'))}</small></div></div>
    </div>`;
  }
  $('sbPrint').addEventListener('click', () => {
    if (!cur) return;
    document.getElementById('rfiPrint')?.remove();
    const box = document.createElement('div');
    box.id = 'rfiPrint';
    box.dir = document.documentElement.dir || 'ltr';
    box.innerHTML = coverHtml(cur);
    document.body.append(box);
    document.documentElement.classList.add('rfi-printing');
    const title = document.title;
    document.title = `${label(cur)} ${revLabel(cur)} ${cur.title || ''}`.trim().replace(/[\\/:*?"<>|]/g, '-');
    const done = () => { box.remove(); document.documentElement.classList.remove('rfi-printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    log('sub-pdf');
  });

  // ---------------------------------------------------------------- Excel
  const COLS = [
    ['Submittal No', 15], ['Rev', 6], ['Spec section', 12], ['Title', 34], ['Type', 16], ['Prepared by', 18], ['Reviewer (ball in court)', 20],
    ['Review days', 9], ['Date submitted', 13], ['Review due', 13], ['Date returned', 13], ['Result', 18],
    ['Needed on site', 13], ['Lead time (weeks)', 10], ['Order by', 13], ['Submit by', 13], ['Released for order', 13], ['Days in review', 10], ['Flag', 16], ['Notes', 30],
  ];
  const dateCell = (s) => (isFinite(toMs(s)) ? new Date(toMs(s)) : null);
  $('sbXlsx').addEventListener('click', async () => {
    if (!S.list.length) { FM.toast(T('Add at least one submittal first.'), 'hint'); return; }
    const ExcelJS = await FM.excel();
    const wb = new ExcelJS.Workbook();
    wb.calcProperties.fullCalcOnLoad = true;
    const R = Object.fromEntries(RESULTS.map((x) => [x, T(x)]));
    const F = { lateSub: T('LATE TO SUBMIT'), overdue: T('REVIEW OVERDUE'), resub: T('RESUBMIT'), orderLate: T('ORDER LATE') };
    const ws = wb.addWorksheet(FM.safeSheetName(T('Submittal register'), new Set()), { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
    ws.columns = COLS.map(([h, w]) => ({ header: T(h), width: w }));
    FM.styleHeaderRow(ws);
    ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };
    ws.getRow(1).height = 32;
    const rows = [...S.list].sort((a, b) => (a.spec || '').localeCompare(b.spec || '') || a.n - b.n || (a.rev || 0) - (b.rev || 0));
    const last = Math.max(rows.length + 1, 200) + 300;
    const d = reviewDays();
    for (let i = 2; i <= last; i++) {
      const r = rows[i - 2];
      if (r) ws.getRow(i).values = [label(r), r.rev || 0, r.spec, r.title, T(r.type), r.by, r.to, d, dateCell(r.sub), null, dateCell(r.ret), R[r.result] || r.result, dateCell(r.need), isFinite(num(r.lead)) ? num(r.lead) : null];
      else ws.getCell(`H${i}`).value = d;
      const p = r ? plan(r) : {};
      ws.getCell(`J${i}`).value = { formula: `IF(I${i}="","",I${i}+H${i})`, result: dateCell(p.due) || '' };
      ws.getCell(`O${i}`).value = { formula: `IF(OR(M${i}="",N${i}=""),"",M${i}-ROUND(N${i}*7,0))`, result: dateCell(p.orderBy) || '' };
      ws.getCell(`P${i}`).value = { formula: `IF(O${i}="","",O${i}-2*H${i})`, result: dateCell(p.submitBy) || '' };
      if (r) ws.getCell(`Q${i}`).value = dateCell(r.rel);
      ws.getCell(`R${i}`).value = { formula: `IF(I${i}="","",IF(K${i}<>"",K${i}-I${i},TODAY()-I${i}))`, result: p.inReview === '' || p.inReview === undefined ? '' : p.inReview };
      if (r && !latest(r)) ws.getCell(`S${i}`).value = T('Superseded');
      else {
        const s = r ? status(r) : null;
        const res = !s ? '' : s.t === 'Late to submit' ? F.lateSub : s.t === 'Review overdue' ? F.overdue : s.t === 'Resubmit' ? F.resub : s.t === 'Order late' ? F.orderLate : '';
        ws.getCell(`S${i}`).value = { formula: `IF(D${i}="","",IF(AND(I${i}="",P${i}<>"",TODAY()>P${i}),"${F.lateSub}",IF(AND(I${i}<>"",K${i}="",L${i}="${R.Pending}",TODAY()>J${i}),"${F.overdue}",IF(OR(L${i}="${R['Revise and resubmit']}",L${i}="${R.Rejected}"),"${F.resub}",IF(AND(OR(L${i}="${R.Approved}",L${i}="${R['Approved as noted']}"),Q${i}="",O${i}<>"",TODAY()>O${i}),"${F.orderLate}","")))))`, result: res };
      }
      if (r) ws.getCell(`T${i}`).value = r.notes;
      for (const c of ['I', 'J', 'K', 'M', 'O', 'P', 'Q']) ws.getCell(`${c}${i}`).numFmt = 'dd-mmm-yyyy';
      ws.getCell(`L${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${RESULTS.map((x) => R[x]).join(',')}"`] };
      ws.getCell(`E${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${TYPES.map((x) => T(x).replace(/,/g, ' ')).join(',')}"`] };
      if (r) ws.getRow(i).alignment = { vertical: 'top', wrapText: true };
    }
    ws.autoFilter = { from: 'A1', to: `T${rows.length + 1}` };
    const red = { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFDE2E1' } }, font: { color: { argb: 'FF9B1C1C' } } };
    ws.addConditionalFormatting({ ref: `A2:T${last}`, rules: [
      { type: 'expression', formulae: [`OR($S2="${F.lateSub}",$S2="${F.overdue}",$S2="${F.orderLate}")`], style: red, priority: 1 },
      { type: 'expression', formulae: [`$S2="${F.resub}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF3C7' } } }, priority: 2 },
      { type: 'expression', formulae: [`$S2="${T('Superseded')}"`], style: { font: { color: { argb: 'FF9CA3AF' }, strike: true } }, priority: 3 },
    ] });

    const sh = wb.addWorksheet(FM.safeSheetName(T('Summary'), new Set([ws.name.toLowerCase()])));
    const L = `'${ws.name.replace(/'/g, "''")}'!`;
    const rng = (c) => `${L}$${c}$2:$${c}$${last}`;
    sh.columns = [{ width: 38 }, { width: 18 }];
    sh.addRow([T('Project'), [S.proj, S.projNo].filter(Boolean).join(' / ')]);
    sh.addRow([T('From'), S.from]);
    sh.addRow([T('Review time (days)'), d]);
    sh.addRow([]);
    const sum = [
      ['Submittal lines (all revisions)', `COUNTA(${rng('D')})`],
      ['Late to submit', `COUNTIF(${rng('S')},"${F.lateSub}")`],
      ['Review overdue', `COUNTIF(${rng('S')},"${F.overdue}")`],
      ['To resubmit', `COUNTIF(${rng('S')},"${F.resub}")`],
      ['Order late', `COUNTIF(${rng('S')},"${F.orderLate}")`],
      ['Approved or approved as noted', `COUNTIF(${rng('L')},"${R.Approved}")+COUNTIF(${rng('L')},"${R['Approved as noted']}")`],
      ['Average days in review (returned)', `IFERROR(ROUND(AVERAGEIFS(${rng('R')},${rng('K')},"<>"),1),"")`],
    ];
    for (const [l, f] of sum) { const row = sh.addRow([T(l), { formula: f }]); row.getCell(1).font = { bold: true }; }
    sh.addRow([]);
    const hr = sh.addRow([T('In review, by reviewer (ball in court)'), T('In review')]);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F81BD' } }; });
    for (const w of [...new Set(rows.map((r) => r.to.trim()).filter(Boolean))]) sh.addRow([w, { formula: `COUNTIFS(${rng('G')},"${w.replace(/"/g, '""')}",${rng('L')},"${R.Pending}",${rng('I')},"<>")` }]);
    const name = (S.projNo || S.proj || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60);
    await FM.downloadWorkbook(wb, `Submittal-register-${name}.xlsx`);
    log('sub-xlsx');
  });

  // ---------------------------------------------------------------- open an Excel register
  const HEAD = {
    no: ['submittal no', 'submittal #', 'submittal number', 'no', 'number', 'ref'],
    rev: ['rev', 'revision'], spec: ['spec section', 'spec', 'specification section', 'section'],
    title: ['title', 'description', 'item', 'submittal'], type: ['type', 'submittal type'],
    by: ['prepared by', 'subcontractor', 'supplier', 'responsible contractor'],
    to: ['reviewer (ball in court)', 'reviewer', 'ball in court', 'sent to', 'approver'],
    sub: ['date submitted', 'submitted', 'date sent', 'sent'], ret: ['date returned', 'returned', 'response date'],
    result: ['result', 'status', 'review status', 'action'], need: ['needed on site', 'required on site', 'required by', 'need by'],
    lead: ['lead time (weeks)', 'lead time', 'lead time weeks'], rel: ['released for order', 'released', 'ordered', 'released for fabrication'], notes: ['notes', 'remarks', 'comments'],
  };
  const keyOf = (h) => {
    const t = String(h || '').trim().toLowerCase();
    for (const [k, list] of Object.entries(HEAD)) if (list.includes(t) || list.some((x) => T(x).toLowerCase() === t)) return k;
    return null;
  };
  const cellText = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return iso(new Date(v.getTime() + v.getTimezoneOffset() * 60000));
    if (typeof v === 'object') { if ('result' in v) return cellText(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); if (v.text) return String(v.text); return ''; }
    return String(v).trim();
  };
  const back = (val, list) => { const t = String(val || '').trim().toLowerCase(); return list.find((x) => x.toLowerCase() === t || T(x).toLowerCase() === t) || ''; };
  $('sbOpen').addEventListener('click', () => $('sbFile').click());
  $('sbFile').addEventListener('change', async () => {
    const f = $('sbFile').files[0];
    $('sbFile').value = '';
    if (!f) return;
    try {
      const ExcelJS = await FM.excel();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await f.arrayBuffer());
      let best = null;
      wb.eachSheet((ws) => {
        for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
          const map = {};
          ws.getRow(r).eachCell((c, col) => { const k = keyOf(cellText(c.value)); if (k && !(k in map)) map[k] = col; });
          const score = Object.keys(map).length;
          if (map.title && score >= 3 && (!best || score > best.score)) best = { ws, r, map, score };
        }
      });
      if (!best) { FM.toast(T('No submittal register found in that file. The first rows need headers like Title, Spec section, Status.'), 'hint'); return; }
      const out = [];
      for (let i = best.r + 1; i <= best.ws.rowCount; i++) {
        const row = best.ws.getRow(i);
        const g = (k) => (best.map[k] ? cellText(row.getCell(best.map[k]).value) : '');
        if (!g('title')) continue;
        const r = blank();
        Object.assign(r, { spec: g('spec'), title: g('title'), by: g('by'), to: g('to'), lead: g('lead'), notes: g('notes') });
        for (const k of ['sub', 'ret', 'need', 'rel']) r[k] = g(k);
        r.type = back(g('type'), TYPES) || 'Other';
        r.result = back(g('result'), RESULTS) || 'Pending';
        r.rev = parseInt((g('rev').match(/\d+/) || [0])[0], 10) || 0;
        const m = g('no').match(/(\d+)\s*$/);
        r.n = m ? +m[1] : 0;
        out.push(r);
      }
      const dk = ['sub', 'ret', 'need', 'rel']; // all date columns together, so one 04/25/2026 settles the order for the file
      FM.readDates(dk.flatMap((k) => out.map((r) => r[k]))).forEach((v, i) => { out[i % out.length][dk[Math.floor(i / out.length)]] = v; });
      if (!out.length) { FM.toast(T('That sheet has headers but no submittals under them.'), 'hint'); return; }
      if (S.list.length && !confirm(`${T('Replace the')} ${S.list.length} ${T('lines here with the')} ${out.length} ${T('from the file?')}`)) return;
      const seq = {};
      for (const r of out) { const s = r.spec.trim(); if (!r.n) r.n = (seq[s] = (seq[s] || out.filter((x) => x.spec.trim() === s).reduce((mx, x) => Math.max(mx, x.n || 0), 0)) + 1); }
      S.list = out; save(); filter = 'all'; drawList(); newSub();
      FM.toast(`${out.length} ${T('lines opened from')} ${f.name}`);
      log('sub-open');
    } catch (err) {
      console.error(err);
      FM.toast(T('Could not read that file. Save it as .xlsx and try again.'), 'error');
    }
  });

  // ---------------------------------------------------------------- example, start over
  $('sbExample').addEventListener('click', () => {
    if (S.list.length && !confirm(T('Replace your register with the example?'))) return;
    const t = today();
    S = { ...S, proj: S.proj || 'Riverside Offices', projNo: S.projNo || 'P-2041', from: S.from || 'Main contractor' };
    const mk = (o) => ({ ...blank(), id: Math.random(), ...o });
    S.list = [
      mk({ n: 1, spec: '05 12 00', title: 'Structural steel shop drawings, level 1 to 3', type: 'Shop drawings', by: 'Steel fabricator', to: 'Structural engineer', sub: addDays(t, -30), ret: addDays(t, -18), result: 'Revise and resubmit', need: addDays(t, 60), lead: '6' }),
      mk({ n: 1, rev: 1, spec: '05 12 00', title: 'Structural steel shop drawings, level 1 to 3', type: 'Shop drawings', by: 'Steel fabricator', to: 'Structural engineer', sub: addDays(t, -16), result: 'Pending', need: addDays(t, 60), lead: '6' }),
      mk({ n: 1, spec: '08 44 13', title: 'Curtain wall system and finishes', type: 'Product data', by: 'Façade contractor', to: 'Architect', need: addDays(t, 75), lead: '10' }),
      mk({ n: 1, spec: '09 30 00', title: 'Porcelain floor tile samples', type: 'Samples', by: 'Tiling subcontractor', to: 'Architect', sub: addDays(t, -20), ret: addDays(t, -9), result: 'Approved', need: addDays(t, 40), lead: '4', rel: addDays(t, -7) }),
      mk({ n: 1, spec: '23 73 13', title: 'Air handling units', type: 'Product data', by: 'Mechanical subcontractor', to: 'MEP engineer', sub: addDays(t, -10), ret: addDays(t, -3), result: 'Approved as noted', need: addDays(t, 70), lead: '12' }),
    ];
    for (const [id, k] of Object.entries(PF)) $(id).value = S[k] ?? '';
    save(); filter = 'all'; drawList(); newSub();
    log('sub-example');
  });
  $('sbExampleLink').addEventListener('click', (e) => { e.preventDefault(); $('sbExample').click(); });
  $('sbReset').addEventListener('click', () => {
    if (S.list.length && !confirm(T('Clear the whole register and the project details? Download the Excel first if you need it.'))) return;
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    location.reload();
  });

  if (S.proj && S.from) root.querySelector('.rf-proj').open = false;
  newSub();
  drawList();
  window.__sub = { get state() { return S; }, plan, status, latest };
})();
