/* RFI log (rfi-log-template.html): type each RFI in a short form instead of a 25-column sheet.
 * The log is kept in localStorage on this device. Out of it come:
 *  - an Excel log that keeps working after download (days open, overdue flags, status lists, a summary sheet),
 *  - a printed RFI form (Save as PDF) for any RFI,
 *  - the RFI as an email, with the RFI number in the subject so the thread and the log match.
 * A quality check under the question catches what slows answers: two questions in one RFI,
 * no drawing reference, no suggested answer, a repeat of an earlier RFI.
 * "Open an Excel log" reads a log made here (or any sheet with similar headers) back in. Nothing is uploaded. */
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.querySelector('[data-rfi]');
  if (!root) return;
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = (s) => esc(s).replace(/\n/g, '<br>');
  const log = (k) => { if (window.FMlog) window.FMlog(k); };
  const KEY = 'fm-rfi-v1';
  const DAY = 86400000;

  // ---------------------------------------------------------------- dates (ISO yyyy-mm-dd strings, local time)
  const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const today = () => iso(new Date());
  const toMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : NaN);
  const addDays = (s, n) => (isFinite(toMs(s)) ? new Date(toMs(s) + n * DAY).toISOString().slice(0, 10) : '');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nice = (s) => (isFinite(toMs(s)) ? `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : '');

  // ---------------------------------------------------------------- state
  const STATUS = ['Open', 'Answered', 'Closed', 'Void'];
  // "Open" is already the verb (the Open button) in the dictionaries, so statuses look up "<status>|status" first.
  const stT = (s) => { const k = `${s}|status`; const t = T(k); return t === k ? T(s) : t; };
  const IMPACT = ['No', 'Maybe', 'Yes'];
  const blank = () => ({ id: Date.now() + Math.random(), n: 0, subj: '', q: '', ref: '', sol: '', to: '', sent: today(), due: '', cost: 'No', time: 'No', ans: '', ansBy: '', ansOn: '', status: 'Open' });
  let S = { proj: '', projNo: '', from: '', prefix: 'RFI-', days: '7', list: [] };
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = { ...S, ...saved, list: Array.isArray(saved.list) ? saved.list : [] }; } catch { /* ignore */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* full or blocked */ } };
  let cur = null; // the RFI in the editor (not yet in the list when new)
  let filter = 'all';

  const pad = (n) => String(n).padStart(3, '0');
  const label = (r) => `${S.prefix || ''}${pad(r.n)}`;
  const nextN = () => S.list.reduce((m, r) => Math.max(m, r.n || 0), 0) + 1;
  const daysNum = () => { const n = parseInt(S.days, 10); return n > 0 && n < 366 ? n : 7; };
  const daysOpen = (r) => { const a = toMs(r.sent); if (!isFinite(a)) return ''; const b = isFinite(toMs(r.ansOn)) ? toMs(r.ansOn) : toMs(today()); return Math.max(0, Math.round((b - a) / DAY)); };
  const overdue = (r) => r.status === 'Open' && !r.ansOn && isFinite(toMs(r.due)) && toMs(today()) > toMs(r.due);

  // ---------------------------------------------------------------- project fields
  const PF = { rfProj: 'proj', rfProjNo: 'projNo', rfFrom: 'from', rfPrefix: 'prefix', rfDays: 'days' };
  for (const [id, k] of Object.entries(PF)) {
    $(id).value = S[k] ?? '';
    $(id).addEventListener('input', () => { S[k] = $(id).value; save(); if (k === 'prefix') { drawEditorHead(); drawList(); } });
  }

  // ---------------------------------------------------------------- editor
  const EF = { rfSubj: 'subj', rfQ: 'q', rfRef: 'ref', rfSol: 'sol', rfTo: 'to', rfSent: 'sent', rfDue: 'due', rfCost: 'cost', rfTime: 'time', rfAns: 'ans', rfAnsBy: 'ansBy', rfAnsOn: 'ansOn', rfStatus: 'status' };
  function edit(r) {
    cur = r;
    for (const [id, k] of Object.entries(EF)) $(id).value = r[k] ?? '';
    $('rfAnswer').open = !!(r.ans || r.ansOn || r.status !== 'Open');
    drawEditorHead(); check();
  }
  function newRfi() {
    const r = blank();
    r.n = nextN();
    r.due = addDays(r.sent, daysNum());
    const last = S.list[S.list.length - 1];
    if (last) r.to = last.to; // usually the same designer
    edit(r);
  }
  function drawEditorHead() {
    if (!cur) return;
    const inList = S.list.includes(cur);
    $('rfNo').textContent = label(cur);
    $('rfSave').textContent = T(inList ? 'Save changes' : 'Add to the log');
    $('rfDel').hidden = !inList;
  }
  root.addEventListener('input', (e) => {
    const k = EF[e.target.id];
    if (!k || !cur) return;
    const before = cur.sent;
    cur[k] = e.target.value;
    if (k === 'sent' && (!cur.due || cur.due === addDays(before, daysNum()))) { cur.due = addDays(cur.sent, daysNum()); $('rfDue').value = cur.due; }
    if ((k === 'ans' || k === 'ansOn') && cur.status === 'Open' && cur.ans.trim()) {
      cur.status = 'Answered'; $('rfStatus').value = 'Answered';
      if (!cur.ansOn) { cur.ansOn = today(); $('rfAnsOn').value = cur.ansOn; }
    }
    if (S.list.includes(cur)) { save(); drawList(); }
    check();
  });
  root.addEventListener('change', (e) => { if (EF[e.target.id]) e.target.dispatchEvent(new Event('input', { bubbles: true })); });

  // Quality check: the mistakes every RFI guide lists, shown while typing.
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function check() {
    if (!cur) return;
    const tips = [];
    const q = cur.q.trim();
    if (!cur.subj.trim() && !q) { $('rfCheck').innerHTML = ''; return; }
    const qm = (q.match(/[?؟]/g) || []).length;
    if (qm > 1) tips.push(['warn', T('This looks like more than one question. One question per RFI gets answered faster, so split it into two RFIs.')]);
    if (q && !cur.ref.trim()) tips.push(['', T('Add the drawing or spec reference, so the designer finds the spot at once.')]);
    if (q && !cur.sol.trim()) tips.push(['', T('Suggest an answer. When the designer only has to say yes, the answer comes back faster.')]);
    const s = norm(cur.subj);
    const twin = s && S.list.find((r) => r !== cur && norm(r.subj) === s);
    if (twin) tips.push(['warn', `${T('Same subject as')} ${label(twin)}. ${T('Is it the same question? Add to that RFI instead of opening a new one.')}`]);
    if (isFinite(toMs(cur.due)) && isFinite(toMs(cur.sent)) && toMs(cur.due) < toMs(cur.sent)) tips.push(['warn', T('The answer is needed before the RFI is sent. Check the dates.')]);
    $('rfCheck').innerHTML = tips.length
      ? tips.map(([c, t]) => `<p class="rf-tip ${c}">${esc(t)}</p>`).join('')
      : `<p class="rf-tip ok">${esc(T('✓ Clear RFI: one question, a reference and a suggested answer.'))}</p>`;
  }

  $('rfSave').addEventListener('click', () => {
    if (!cur) return;
    if (!cur.subj.trim() && !cur.q.trim()) { $('rfSubj').focus(); FM.toast(T('Type the subject or the question first.'), 'hint'); return; }
    const isNew = !S.list.includes(cur);
    if (isNew) S.list.push(cur);
    save(); drawList();
    log(isNew ? 'rfi-add' : 'rfi-save');
    FM.toast(`${label(cur)} ${T(isNew ? 'added to the log.' : 'saved.')}`);
    if (isNew) { newRfi(); $('rfSubj').focus(); } else drawEditorHead();
  });
  $('rfNew').addEventListener('click', () => { newRfi(); $('rfSubj').focus(); });
  $('rfDel').addEventListener('click', () => {
    if (!cur || !S.list.includes(cur)) return;
    if (!confirm(`${T('Delete')} ${label(cur)}?`)) return;
    S.list = S.list.filter((r) => r !== cur);
    save(); drawList(); newRfi();
  });

  // ---------------------------------------------------------------- the log list
  function drawList() {
    const all = S.list;
    const cnt = { all: all.length, open: all.filter((r) => r.status === 'Open').length, over: all.filter(overdue).length, done: all.filter((r) => r.status === 'Answered' || r.status === 'Closed').length };
    root.querySelectorAll('[data-f]').forEach((b) => {
      const f = b.dataset.f;
      b.querySelector('b').textContent = cnt[f];
      b.classList.toggle('on', f === filter);
      b.setAttribute('aria-pressed', f === filter);
    });
    const show = all.filter((r) => filter === 'all' || (filter === 'open' && r.status === 'Open') || (filter === 'over' && overdue(r)) || (filter === 'done' && (r.status === 'Answered' || r.status === 'Closed')));
    $('rfEmpty').hidden = all.length > 0;
    $('rfTableWrap').hidden = !all.length;
    $('rfRows').innerHTML = show.map((r) => {
      const od = overdue(r);
      return `<tr data-id="${r.id}" class="${od ? 'od' : ''}${r === cur ? ' cur' : ''}" tabindex="0">
        <td translate="no" dir="ltr">${esc(label(r))}</td>
        <td class="rf-subj">${esc(r.subj || r.q.slice(0, 80))}</td>
        <td>${esc(r.to)}</td>
        <td dir="ltr">${esc(nice(r.due))}</td>
        <td dir="ltr" translate="no">${daysOpen(r)}</td>
        <td><span class="rf-st st-${r.status.toLowerCase()}">${esc(od ? T('Overdue') : stT(r.status))}</span></td>
      </tr>`;
    }).join('') || `<tr><td colspan="6" class="hint">${esc(T('Nothing here.'))}</td></tr>`;
  }
  root.querySelector('.rf-filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    filter = b.dataset.f; drawList();
  });
  const pick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const r = S.list.find((x) => String(x.id) === tr.dataset.id);
    if (!r) return;
    edit(r); drawList();
    $('rfEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('rfRows').addEventListener('click', pick);
  $('rfRows').addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(e); });

  // ---------------------------------------------------------------- email
  function emailText(r) {
    const subj = `${label(r)}: ${r.subj || T('Request for information')}${S.proj ? ` | ${S.proj}` : ''}`;
    const L = [
      `${T('Project')}: ${[S.proj, S.projNo].filter(Boolean).join(' / ')}`,
      `${T('RFI No')}: ${label(r)}`,
      r.ref && `${T('Drawing / spec reference')}: ${r.ref}`,
      `${T('Answer needed by')}: ${nice(r.due)}`,
      '',
      `${T('Question')}:`, r.q,
      r.sol && '', r.sol && `${T('Suggested answer')}:`, r.sol,
      '',
      `${T('Cost impact')}: ${T(r.cost)} · ${T('Time impact')}: ${T(r.time)}`,
      '',
      `${T('Please reply to this email and keep the RFI number in the subject.')}`,
      S.from && `${T('From')}: ${S.from}`,
    ].filter((x) => x !== false && x !== undefined && x !== null);
    return { subj, body: L.join('\n') };
  }
  $('rfEmail').addEventListener('click', async () => {
    if (!cur) return;
    const { subj, body } = emailText(cur);
    try { await navigator.clipboard.writeText(`${subj}\n\n${body}`); FM.toast(T('Copied. Paste it into a new email: the first line is the subject.')); }
    catch { FM.toast(T('Could not copy. Your browser blocked it.'), 'hint'); }
    log('rfi-email');
  });

  // ---------------------------------------------------------------- printed form
  function formHtml(r) {
    const box = (on) => `<span class="rp-box">${on ? '✓' : ''}</span>`;
    const imp = (v) => IMPACT.map((x) => `${box(v === x)} ${esc(T(x))}`).join('&nbsp;&nbsp;&nbsp;');
    const field = (l, v, cls = '') => `<div class="rp-f ${cls}"><small>${esc(T(l))}</small><div>${v ? lines(v) : '&nbsp;'}</div></div>`;
    return `<div class="rp">
      <header class="rp-head"><div><h1>${esc(T('Request for Information'))}</h1><p>${esc([S.proj, S.projNo].filter(Boolean).join(' · '))}</p></div><div class="rp-no" dir="ltr">${esc(label(r))}</div></header>
      <div class="rp-grid">
        ${field('To', r.to)}${field('From', S.from)}
        ${field('Date sent', nice(r.sent))}${field('Answer needed by', nice(r.due))}
      </div>
      ${field('Subject', r.subj, 'wide')}
      ${field('Drawing / spec reference', r.ref, 'wide')}
      ${field('Question', r.q, 'wide big')}
      ${field('Suggested answer', r.sol, 'wide')}
      <div class="rp-grid"><div class="rp-f"><small>${esc(T('Cost impact'))}</small><div>${imp(r.cost)}</div></div><div class="rp-f"><small>${esc(T('Time impact'))}</small><div>${imp(r.time)}</div></div></div>
      <h2>${esc(T('Answer'))}</h2>
      ${field('Answer', r.ans, 'wide big')}
      <div class="rp-grid">${field('Answered by', r.ansBy)}${field('Date answered', nice(r.ansOn))}</div>
      <div class="rp-grid rp-sign"><div><small>${esc(T('Signature (asked by)'))}</small></div><div><small>${esc(T('Signature (answered by)'))}</small></div></div>
    </div>`;
  }
  $('rfPrint').addEventListener('click', () => {
    if (!cur) return;
    document.getElementById('rfiPrint')?.remove();
    const box = document.createElement('div');
    box.id = 'rfiPrint';
    box.dir = document.documentElement.dir || 'ltr';
    box.innerHTML = formHtml(cur);
    document.body.append(box);
    document.documentElement.classList.add('rfi-printing');
    const title = document.title;
    document.title = `${label(cur)} ${cur.subj || ''}`.trim().replace(/[\\/:*?"<>|]/g, '-');
    const done = () => { box.remove(); document.documentElement.classList.remove('rfi-printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    log('rfi-pdf');
  });

  // ---------------------------------------------------------------- Excel
  const COLS = [
    ['RFI No', 12], ['Subject', 30], ['Question', 50], ['Drawing / spec reference', 22], ['Suggested answer', 36], ['Sent to (ball in court)', 22],
    ['Date sent', 13], ['Answer needed by', 15], ['Date answered', 14], ['Answer', 44], ['Answered by', 18],
    ['Cost impact', 11], ['Time impact', 11], ['Status', 12], ['Days open', 10], ['Overdue', 11],
  ];
  const dateCell = (s) => (isFinite(toMs(s)) ? new Date(toMs(s)) : null); // UTC midnight = the same calendar day in Excel
  $('rfXlsx').addEventListener('click', async () => {
    if (!S.list.length) { FM.toast(T('Add at least one RFI first.'), 'hint'); return; }
    const ExcelJS = await FM.excel();
    const wb = new ExcelJS.Workbook();
    wb.calcProperties.fullCalcOnLoad = true;
    const st = Object.fromEntries(STATUS.map((s) => [s, stT(s)]));
    const im = IMPACT.map((s) => T(s));
    const OD = T('OVERDUE');
    const ws = wb.addWorksheet(FM.safeSheetName(T('RFI Log'), new Set()), { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
    ws.columns = COLS.map(([h, w]) => ({ header: T(h), width: w }));
    FM.styleHeaderRow(ws);
    ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };
    ws.getRow(1).height = 30;
    const rows = [...S.list].sort((a, b) => a.n - b.n);
    const last = Math.max(rows.length + 1, 200) + 300; // room to keep adding RFIs in Excel; no row limit
    for (let i = 2; i <= last; i++) {
      const r = rows[i - 2];
      if (r) ws.getRow(i).values = [label(r), r.subj, r.q, r.ref, r.sol, r.to, dateCell(r.sent), dateCell(r.due), dateCell(r.ansOn), r.ans, r.ansBy, T(r.cost), T(r.time), st[r.status] || r.status];
      const doneRes = r ? daysOpen(r) : '';
      ws.getCell(`O${i}`).value = { formula: `IF(G${i}="","",IF(I${i}<>"",I${i}-G${i},TODAY()-G${i}))`, result: doneRes === '' ? '' : doneRes };
      ws.getCell(`P${i}`).value = { formula: `IF(AND(N${i}="${st.Open}",H${i}<>"",I${i}="",TODAY()>H${i}),"${OD}","")`, result: r && overdue(r) ? OD : '' };
      for (const c of ['G', 'H', 'I']) ws.getCell(`${c}${i}`).numFmt = 'dd-mmm-yyyy';
      ws.getCell(`N${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${STATUS.map((s) => st[s]).join(',')}"`] };
      for (const c of ['L', 'M']) ws.getCell(`${c}${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${im.join(',')}"`] };
      if (r) ws.getRow(i).alignment = { vertical: 'top', wrapText: true };
    }
    ws.autoFilter = { from: 'A1', to: `P${rows.length + 1}` };
    ws.addConditionalFormatting({ ref: `A2:P${last}`, rules: [
      { type: 'expression', formulae: [`$P2="${OD}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFDE2E1' } }, font: { color: { argb: 'FF9B1C1C' } } }, priority: 1 },
      { type: 'expression', formulae: [`OR($N2="${st.Answered}",$N2="${st.Closed}")`], style: { font: { color: { argb: 'FF4B5563' } } }, priority: 2 },
    ] });

    // Summary: all formulas, so it stays right as the log grows in Excel.
    const sh = wb.addWorksheet(FM.safeSheetName(T('Summary'), new Set([ws.name.toLowerCase()])));
    const L = `'${ws.name.replace(/'/g, "''")}'!`;
    const rng = (c) => `${L}$${c}$2:$${c}$${last}`;
    sh.columns = [{ width: 34 }, { width: 18 }];
    sh.addRow([T('Project'), [S.proj, S.projNo].filter(Boolean).join(' / ')]);
    sh.addRow([T('From'), S.from]);
    sh.addRow([T('Standard answer time (days)'), daysNum()]);
    sh.addRow([]);
    const sum = [
      ['RFIs in the log', `COUNTA(${rng('A')})`],
      ['Open', `COUNTIF(${rng('N')},"${st.Open}")`],
      ['Overdue', `COUNTIF(${rng('P')},"${OD}")`],
      ['Answered', `COUNTIF(${rng('N')},"${st.Answered}")`],
      ['Closed', `COUNTIF(${rng('N')},"${st.Closed}")`],
      ['Average days to answer', `IFERROR(ROUND(AVERAGEIFS(${rng('O')},${rng('I')},"<>"),1),"")`],
      ['Answered late', `SUMPRODUCT((${rng('I')}<>"")*(${rng('H')}<>"")*(${rng('I')}>${rng('H')}))`],
      ['With a cost impact (Yes or Maybe)', `COUNTIF(${rng('L')},"${im[2]}")+COUNTIF(${rng('L')},"${im[1]}")`],
      ['With a time impact (Yes or Maybe)', `COUNTIF(${rng('M')},"${im[2]}")+COUNTIF(${rng('M')},"${im[1]}")`],
    ];
    for (const [l, f] of sum) sh.addRow([STATUS.includes(l) ? stT(l) : T(l), { formula: f }]);
    sh.addRow([]);
    const hr = sh.addRow([T('Open RFIs by who has them (ball in court)'), stT('Open')]);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F81BD' } }; });
    const who = [...new Set(rows.map((r) => r.to.trim()).filter(Boolean))];
    for (const w of who) sh.addRow([w, { formula: `COUNTIFS(${rng('F')},"${w.replace(/"/g, '""')}",${rng('N')},"${st.Open}")` }]);
    sh.getColumn(1).font = { bold: false };
    for (let i = 5; i <= 5 + sum.length; i++) sh.getCell(`A${i}`).font = { bold: true };
    wb.views = [{ activeTab: 0 }];
    const name = (S.projNo || S.proj || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60);
    await FM.downloadWorkbook(wb, `RFI-log-${name}.xlsx`);
    log('rfi-xlsx');
  });

  // ---------------------------------------------------------------- open an Excel log
  const HEAD = {
    n: ['rfi no', 'rfi #', 'rfi number', 'no', 'ref no', 'number'],
    subj: ['subject', 'title', 'description'], q: ['question', 'query', 'request'],
    ref: ['drawing / spec reference', 'drawing / spec ref', 'drawing ref', 'reference', 'spec ref', 'drawing'],
    sol: ['suggested answer', 'suggested solution', 'proposed solution'],
    to: ['sent to (ball in court)', 'ball in court', 'sent to', 'assigned to', 'to', 'addressed to'],
    sent: ['date sent', 'submitted', 'date submitted', 'date issued', 'raised', 'sent'],
    due: ['answer needed by', 'response due', 'due date', 'required by', 'needed by', 'date required'],
    ansOn: ['date answered', 'response date', 'answered', 'date received', 'date returned'],
    ans: ['answer', 'response'], ansBy: ['answered by', 'responded by'],
    cost: ['cost impact', 'cost'], time: ['time impact', 'schedule impact', 'time'], status: ['status'],
  };
  const keyOf = (h) => {
    const t = String(h || '').trim().toLowerCase();
    for (const [k, list] of Object.entries(HEAD)) if (list.includes(t) || list.some((x) => T(x).toLowerCase() === t)) return k;
    for (const [k, list] of Object.entries(HEAD)) if (list.some((x) => x.length > 4 && t.startsWith(x))) return k;
    return null;
  };
  const cellText = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return iso(new Date(v.getTime() + v.getTimezoneOffset() * 60000));
    if (typeof v === 'object') { if ('result' in v) return cellText(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); if (v.text) return String(v.text); return ''; }
    return String(v).trim();
  };
  const back = (val, list) => { const t = String(val || '').trim().toLowerCase(); return list.find((x) => x.toLowerCase() === t || T(x).toLowerCase() === t || stT(x).toLowerCase() === t) || ''; };
  $('rfOpen').addEventListener('click', () => $('rfFile').click());
  $('rfFile').addEventListener('change', async () => {
    const f = $('rfFile').files[0];
    $('rfFile').value = '';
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
          if ((map.subj || map.q) && score >= 3 && (!best || score > best.score)) best = { ws, r, map, score };
        }
      });
      if (!best) { FM.toast(T('No RFI log found in that file. The first rows need headers like Subject, Question, Status.'), 'hint'); return; }
      const out = [];
      for (let i = best.r + 1; i <= best.ws.rowCount; i++) {
        const row = best.ws.getRow(i);
        const g = (k) => (best.map[k] ? cellText(row.getCell(best.map[k]).value) : '');
        const subj = g('subj'), q = g('q');
        if (!subj && !q) continue;
        const r = blank();
        Object.assign(r, { subj, q, ref: g('ref'), sol: g('sol'), to: g('to'), ans: g('ans'), ansBy: g('ansBy') });
        for (const k of ['sent', 'due', 'ansOn']) r[k] = g(k);
        r.cost = back(g('cost'), IMPACT) || 'No';
        r.time = back(g('time'), IMPACT) || 'No';
        r.status = back(g('status'), STATUS) || (r.ansOn || r.ans ? 'Answered' : 'Open');
        const m = g('n').match(/(\d+)\s*$/);
        r.n = m ? +m[1] : 0;
        out.push(r);
      }
      const dk = ['sent', 'due', 'ansOn']; // all date columns together, so one 04/25/2026 settles the order for the file
      FM.readDates(dk.flatMap((k) => out.map((r) => r[k]))).forEach((v, i) => { out[i % out.length][dk[Math.floor(i / out.length)]] = v; });
      if (!out.length) { FM.toast(T('That sheet has headers but no RFIs under them.'), 'hint'); return; }
      if (S.list.length && !confirm(`${T('Replace the')} ${S.list.length} ${T('RFIs here with the')} ${out.length} ${T('from the file?')}`)) return;
      let n = 0;
      for (const r of out) { if (!r.n || out.some((x) => x !== r && x.n === r.n && out.indexOf(x) < out.indexOf(r))) r.n = 0; n = Math.max(n, r.n); }
      for (const r of out) if (!r.n) r.n = ++n;
      const m0 = cellText(best.ws.getRow(best.r + 1).getCell(best.map.n || 1).value).match(/^(.*?)(\d+)\s*$/);
      if (best.map.n && m0) { S.prefix = m0[1]; $('rfPrefix').value = S.prefix; }
      S.list = out; save(); filter = 'all'; drawList(); newRfi();
      FM.toast(`${out.length} ${T('RFIs opened from')} ${f.name}`);
      log('rfi-open');
    } catch (err) {
      console.error(err);
      FM.toast(T('Could not read that file. Save it as .xlsx and try again.'), 'error');
    }
  });

  // ---------------------------------------------------------------- example, start over
  $('rfExample').addEventListener('click', () => {
    if (S.list.length && !confirm(T('Replace your log with the example?'))) return;
    const t = today();
    S = { ...S, proj: S.proj || 'Riverside Offices', projNo: S.projNo || 'P-2041', from: S.from || 'Main contractor' };
    const mk = (n, o) => ({ ...blank(), id: n + Math.random(), n, ...o });
    S.list = [
      mk(1, { subj: 'Door D-12 clashes with the column', q: 'Door D-12 on level 2 (grid C/4) opens into column C4. Can the door move 300 mm east?', ref: 'A-201 rev C, detail 5', sol: 'Move D-12 300 mm east, same width.', to: 'Architect', sent: addDays(t, -20), due: addDays(t, -13), ans: 'Agreed. Move the door 300 mm east.', ansBy: 'Architect', ansOn: addDays(t, -15), status: 'Closed' }),
      mk(2, { subj: 'Slab thickness at the plant room', q: 'Drawing S-104 shows a 200 mm slab but the section on S-301 shows 250 mm. Which is right?', ref: 'S-104 rev B, S-301 rev A', sol: '250 mm, as in the section, because of the plant load.', to: 'Structural engineer', sent: addDays(t, -12), due: addDays(t, -5), cost: 'Maybe', status: 'Open' }),
      mk(3, { subj: 'Floor finish in the lobby', q: 'The finishes schedule lists porcelain tile in the lobby, but the spec calls for natural stone. Which one do we order?', ref: 'Finishes schedule F-01, spec 09 30 00', sol: 'Porcelain tile as scheduled.', to: 'Architect', sent: addDays(t, -6), due: addDays(t, 1), cost: 'Yes', time: 'Maybe', status: 'Open' }),
      mk(4, { subj: 'Sleeve size for the fire main', q: 'What size sleeve is needed where the 150 mm fire main passes through the core wall?', ref: 'FP-110, grid B/2', sol: '200 mm sleeve with fire sealant.', to: 'MEP engineer', sent: addDays(t, -9), due: addDays(t, -2), ans: '200 mm sleeve, fire-rated sealant to the spec.', ansBy: 'MEP engineer', ansOn: addDays(t, -1), status: 'Answered' }),
    ];
    for (const [id, k] of Object.entries(PF)) $(id).value = S[k] ?? '';
    save(); filter = 'all'; drawList(); newRfi();
    log('rfi-example');
  });
  $('rfExampleLink').addEventListener('click', (e) => { e.preventDefault(); $('rfExample').click(); });
  $('rfReset').addEventListener('click', () => {
    if (S.list.length && !confirm(T('Clear the whole log and the project details? Download the Excel first if you need it.'))) return;
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    location.reload();
  });

  if (S.proj && S.from) root.querySelector('.rf-proj').open = false; // filled in once, then out of the way
  root.querySelectorAll('[data-st]').forEach((el) => { el.textContent = stT(el.dataset.st); });
  $('rfStatus').querySelectorAll('option').forEach((o) => { o.textContent = stT(o.value); });
  newRfi();
  drawList();
  window.__rfi = { get state() { return S; }, get cur() { return cur; }, daysOpen, overdue, emailText, keyOf };
})();
