/* Construction daily report (daily-report-template.html). One report per day, kept in this browser, out of which
 * come a printed report for the day and one Excel log of every day. What other daily report templates miss and
 * this one adds (from what superintendents and claims people complain about):
 *  - "Start from the last report" copies yesterday's crews and equipment, so nobody retypes the same list daily;
 *  - weather is logged every day with the hours it cost, so the rainy days are believable next to the normal ones;
 *  - a check warns about entries too vague to help in a dispute ("work continued as planned", no location,
 *    a delay with no cause or no hours);
 *  - a crew that did two jobs in one day is split into tasks (6 h framing + 2 h blocking): the hours add up and
 *    the people are counted once;
 *  - the Excel keeps every day in one file: a Daily log, every crew on a Manpower sheet, and a Summary of
 *    man-hours per company, weather days and lost hours. Photos stay in IndexedDB. Nothing is uploaded. */
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.querySelector('[data-daily]');
  if (!root) return;
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = (s) => esc(s).replace(/\n/g, '<br>');
  const log = (k) => { if (window.FMlog) window.FMlog(k); };
  const KEY = 'fm-daily-v1';
  const DAY = 86400000;

  // ---------------------------------------------------------------- dates and numbers
  const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const today = () => iso(new Date());
  const toMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : NaN);
  const addDays = (s, n) => (isFinite(toMs(s)) ? new Date(toMs(s) + n * DAY).toISOString().slice(0, 10) : '');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const nice = (s) => (isFinite(toMs(s)) ? `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : '');
  const wday = (s) => (isFinite(toMs(s)) ? T(WD[new Date(toMs(s)).getUTCDay()]) : '');
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');

  // ---------------------------------------------------------------- photos (IndexedDB: id -> JPEG data URL)
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const rq = indexedDB.open('fm-daily-photos', 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('p');
    rq.onsuccess = () => ok(rq.result);
    rq.onerror = () => no(rq.error);
  }));
  const idb = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const tx = d.transaction('p', mode); const r = fn(tx.objectStore('p')); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }); };
  const photoPut = (id, data) => idb('readwrite', (s) => s.put(data, id));
  const photoGet = (id) => idb('readonly', (s) => s.get(id)).catch(() => null);
  const photoDel = (id) => idb('readwrite', (s) => s.delete(id)).catch(() => {});
  const photoClear = () => idb('readwrite', (s) => s.clear()).catch(() => {});
  const cache = new Map();
  const photo = async (id) => { if (!cache.has(id)) cache.set(id, await photoGet(id)); return cache.get(id); };
  async function shrink(src, max, q = 0.72) {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  const readFile = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });

  // ---------------------------------------------------------------- state
  const SKY = ['Clear sky', 'Partly cloudy', 'Cloudy', 'Light rain', 'Heavy rain', 'Storm', 'Windy', 'Snow', 'Extreme heat', 'Fog'];
  const BAD_SKY = ['Light rain', 'Heavy rain', 'Storm', 'Snow', 'Extreme heat', 'Windy'];
  const SAFE = { none: 'No incidents', near: 'Near miss', incident: 'Incident' };
  // same: true = the same people as the crew row above, on another task that day. Their hours count, their heads do not.
  const crew = () => ({ co: '', trade: '', n: '', h: '8', task: '' });
  const blank = () => ({ id: Date.now() + Math.random(), date: today(), sky: 'Clear sky', hi: '', lo: '', wHrs: '', wNote: '', crews: [crew()], work: '', delay: '', dHrs: '', deliv: '', visit: '', equip: '', safe: 'none', safeNote: '', notes: '', photos: [] });
  let S = { proj: '', projNo: '', by: '', unit: '°F', days: [] };
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = { ...S, ...saved, days: Array.isArray(saved.days) ? saved.days : [] }; } catch { /* ignore */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { FM.toast(T('This browser is out of space for the reports. Download the Excel now.'), 'hint'); } };
  let cur = null;

  const workers = (d) => d.crews.reduce((s, c) => s + (c.same ? 0 : num(c.n)), 0);
  const manHrs = (d) => d.crews.reduce((s, c) => s + num(c.n) * num(c.h), 0);
  const used = (c) => c.co.trim() || c.trade.trim() || num(c.n) || (c.task || '').trim();
  // Crews with more than one task: the row they start on and the hours each person worked on all of them.
  function splits(d) {
    const out = [];
    d.crews.forEach((c, i) => {
      if (c.same || !d.crews[i + 1]?.same) return;
      const rows = [c];
      for (let j = i + 1; d.crews[j]?.same; j++) rows.push(d.crews[j]);
      const whole = rows.every((r) => num(r.n) === num(c.n)); // everyone moved to the next task together
      out.push({ i, rows, whole, each: rows.reduce((s, r) => s + num(r.h), 0), hrs: rows.reduce((s, r) => s + num(r.n) * num(r.h), 0) });
    });
    return out;
  }
  const sorted = () => [...S.days].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const lastDay = () => sorted().find((d) => d !== cur);

  // ---------------------------------------------------------------- project fields
  const PF = { drProj: 'proj', drProjNo: 'projNo', drBy: 'by', drUnit: 'unit' };
  for (const [id, k] of Object.entries(PF)) {
    $(id).value = S[k] ?? '';
    $(id).addEventListener('input', () => { S[k] = $(id).value; save(); drawList(); });
    $(id).addEventListener('change', () => { S[k] = $(id).value; save(); drawList(); });
  }

  // ---------------------------------------------------------------- editor
  const EF = { drDate: 'date', drSky: 'sky', drHi: 'hi', drLo: 'lo', drWHrs: 'wHrs', drWNote: 'wNote', drWork: 'work', drDelay: 'delay', drDHrs: 'dHrs', drDeliv: 'deliv', drVisit: 'visit', drEquip: 'equip', drSafe: 'safe', drSafeNote: 'safeNote', drNotes: 'notes' };
  function edit(d) {
    cur = d;
    for (const [id, k] of Object.entries(EF)) $(id).value = d[k] ?? '';
    head(); drawCrew(); check(); thumbs();
  }
  function head() {
    const inList = S.days.includes(cur);
    $('drSave').textContent = T(inList ? 'Save changes' : 'Save this day');
    $('drDel').hidden = !inList;
    $('drCopy').hidden = !lastDay() || inList;
  }
  root.addEventListener('input', (e) => {
    const k = EF[e.target.id];
    if (!k || !cur) return;
    cur[k] = e.target.value;
    if (S.days.includes(cur)) { save(); drawList(); }
    check();
  });
  root.addEventListener('change', (e) => { if (EF[e.target.id]) e.target.dispatchEvent(new Event('input', { bubbles: true })); });

  // Crews table
  function drawCrew() {
    $('drCrew').innerHTML = cur.crews.map((c, i) => `<tr data-i="${i}"${c.same ? ' class="dr-same"' : ''}>
      ${c.same ? `<td colspan="2"><span class="dr-samelbl">↳ ${esc(T('Same crew, next task'))}</span></td>` : `<td><input type="text" data-k="co" value="${esc(c.co)}" dir="auto" aria-label="${esc(T('Company'))}" placeholder="${esc(T('Company'))}"></td>
      <td><input type="text" data-k="trade" value="${esc(c.trade)}" dir="auto" list="drTradeList" aria-label="${esc(T('Trade'))}" placeholder="${esc(T('Trade'))}"></td>`}
      <td><input type="text" data-k="task" value="${esc(c.task)}" dir="auto" aria-label="${esc(T('Task'))}" placeholder="${esc(T(c.same ? 'Second task, like blocking' : 'Task (optional)'))}"></td>
      <td data-l="${esc(T('Workers'))}"><input type="text" data-k="n" value="${esc(c.n)}" inputmode="numeric" dir="ltr" aria-label="${esc(T('Workers'))}" placeholder="${esc(T('Workers'))}"></td>
      <td data-l="${esc(T('Hours each'))}"><input type="text" data-k="h" value="${esc(c.h)}" inputmode="decimal" dir="ltr" aria-label="${esc(T('Hours each'))}" title="${esc(T('Hours each'))}"></td>
      <td><button type="button" class="dr-split" data-split="${i}" title="${esc(T('Same crew did another task: split the hours'))}" aria-label="${esc(T('Same crew did another task: split the hours'))}">+ ${esc(T('Task'))}</button><button type="button" class="pl-x dr-x" data-rm="${i}" aria-label="${esc(T('Remove'))}">×</button></td></tr>`).join('');
    totals();
  }
  function totals() {
    $('drWorkers').textContent = `${fmt(workers(cur))} ${T('workers')}`;
    $('drManHrs').textContent = `${fmt(manHrs(cur))} ${T('man-hours')}`;
    $('drSplit').innerHTML = splits(cur).filter((g) => num(g.rows[0].n)).map((g) => `<p class="hint"><b>${esc(g.rows[0].co || g.rows[0].trade || T('Crew'))}</b>: <bdi dir="ltr">${g.rows.map((r) => fmt(num(r.n) * num(r.h))).join(' + ')} = ${fmt(g.hrs)}</bdi> ${esc(T('man-hours'))}${g.whole ? ` · <bdi dir="ltr">${g.rows.map((r) => fmt(num(r.h))).join(' + ')} = ${fmt(g.each)}</bdi> ${esc(T('hours each'))}` : ''} · ${esc(T('workers counted once'))}: <bdi dir="ltr">${fmt(num(g.rows[0].n))}</bdi></p>`).join('');
  }
  $('drCrew').addEventListener('input', (e) => {
    const k = e.target.dataset.k, i = +e.target.closest('tr')?.dataset.i;
    if (!k || !cur.crews[i]) return;
    const old = cur.crews[i][k];
    cur.crews[i][k] = e.target.value;
    // The next tasks of the same crew follow its company, trade and number of workers.
    if (k !== 'h' && k !== 'task' && !cur.crews[i].same) for (let j = i + 1; cur.crews[j]?.same; j++) {
      if (k === 'n' && cur.crews[j].n !== old) continue;
      cur.crews[j][k] = e.target.value;
      if (k === 'n') $('drCrew').querySelector(`tr[data-i="${j}"] [data-k="n"]`).value = e.target.value;
    }
    totals();
    if (S.days.includes(cur)) { save(); drawList(); }
    check();
  });
  $('drCrew').addEventListener('click', (e) => {
    const sp = e.target.closest('[data-split]')?.dataset.split;
    if (sp != null) {
      const c = cur.crews[+sp];
      cur.crews.splice(+sp + 1, 0, { co: c.co, trade: c.trade, n: c.n, h: '', task: '', same: true });
      drawCrew(); check();
      if (S.days.includes(cur)) { save(); drawList(); }
      $('drCrew').querySelector(`tr[data-i="${c.task ? +sp + 1 : +sp}"] [data-k="task"]`)?.focus();
      log('daily-split');
      return;
    }
    const i = e.target.closest('[data-rm]')?.dataset.rm;
    if (i == null) return;
    const [gone] = cur.crews.splice(+i, 1);
    if (!gone.same && cur.crews[+i]?.same) delete cur.crews[+i].same;
    if (!cur.crews.length) cur.crews.push(crew());
    drawCrew(); check();
    if (S.days.includes(cur)) { save(); drawList(); }
  });
  $('drAddCrew').addEventListener('click', () => { cur.crews.push(crew()); drawCrew(); $('drCrew').querySelector('tr:last-child input')?.focus(); });

  // ---------------------------------------------------------------- the check: entries too vague to use later
  function check() {
    if (!cur) return;
    const tips = [];
    const w = cur.work.trim();
    const dup = S.days.find((d) => d !== cur && d.date === cur.date);
    if (dup) tips.push(['warn', T('There is already a report for this date. Open it from the log below instead.')]);
    if (toMs(cur.date) > toMs(today())) tips.push(['warn', T('This date is in the future.')]);
    if (!workers(cur)) tips.push(['', T('Add the crews on site. The manpower record is what shows later how long the work really took.')]);
    for (const g of splits(cur)) {
      if (g.rows.some((r) => !num(r.h))) tips.push(['', T('Same crew on two tasks: type the hours each person spent on each task.')]);
      else if (g.whole && g.each > 8) tips.push(['', `${T('Same crew, all tasks together')}: ${fmt(g.each)} ${T('hours each')}. ${T('If that is longer than the shift, some hours are in twice. Waiting time goes in the delay note, not as extra hours.')}`]);
    }
    if (!w) tips.push(['', T('Type the work done today: where, what and how much.')]);
    else {
      if (w.length < 70 && /as planned|as scheduled|on schedule|continued|ongoing|same as yesterday|general work|no change/i.test(w)) tips.push(['warn', T('“As planned” alone will not help if something is disputed later. Say where, what and how much, like “Level 3 drywall, gridlines A–D boarded”.')]);
      else if (!/\d|level|floor|room|grid|area|zone|block|wing|roof|basement|east|west|north|south|دور|غرفة|منطقة|محور|سطح|بدروم/i.test(w)) tips.push(['', T('Add where the work was done (level, area, gridline), so each entry can be traced to the schedule.')]);
    }
    if (BAD_SKY.includes(cur.sky) && cur.wHrs === '') tips.push(['', T('Bad weather but no hours lost typed. Type 0 if work went on, so that is on record too.')]);
    if (num(cur.wHrs) > 0 && !cur.wNote.trim()) tips.push(['warn', T('Hours lost to weather: say which work stopped and why, so the day counts in a delay claim.')]);
    if (cur.delay.trim() && cur.dHrs === '') tips.push(['warn', T('A delay with no crew-hours lost. Type how many hours it cost.')]);
    if (num(cur.dHrs) > 0 && !cur.delay.trim()) tips.push(['warn', T('Crew-hours lost but no cause. Say what caused it and who.')]);
    if (cur.safe !== 'none' && !cur.safeNote.trim()) tips.push(['warn', T('Describe the near miss or incident: what happened, who, and what was done.')]);
    $('drCheck').innerHTML = tips.length ? tips.map(([c, x]) => `<p class="rf-tip ${c}">${esc(x)}</p>`).join('') : `<p class="rf-tip ok">${esc(T('✓ Crews, weather and specific work are in. This report will hold up if it is needed later.'))}</p>`;
  }

  // ---------------------------------------------------------------- photos on the day
  async function thumbs() {
    const d = cur, html = [];
    for (const id of d.photos) {
      const src = await photo(id);
      if (d !== cur) return;
      if (src) html.push(`<figure class="pl-thumb"><img src="${src}" alt=""><button type="button" class="pl-x" data-del="${id}" aria-label="${esc(T('Remove photo'))}">×</button></figure>`);
    }
    $('drThumbs').innerHTML = html.join('');
    $('drPhotoBtn').querySelector('span').textContent = T(d.photos.length ? 'Add another photo' : 'Add photo');
  }
  $('drPhoto').addEventListener('change', async () => {
    const files = [...$('drPhoto').files];
    $('drPhoto').value = '';
    const d = cur;
    for (const f of files.slice(0, 12)) {
      try {
        const data = await shrink(await readFile(f), 1600);
        const id = `dp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        await photoPut(id, data); cache.set(id, data); d.photos.push(id);
      } catch (err) { console.error(err); FM.toast(T('Could not read that photo.'), 'error'); }
    }
    if (S.days.includes(d)) { save(); drawList(); }
    thumbs();
    log('daily-photo');
  });
  $('drThumbs').addEventListener('click', (e) => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id) return;
    cur.photos = cur.photos.filter((x) => x !== id);
    if (S.days.includes(cur)) { save(); drawList(); photoDel(id); }
    thumbs();
  });

  // ---------------------------------------------------------------- new day, copy, save, delete
  $('drNew').addEventListener('click', () => { const d = blank(); const used = new Set(S.days.map((x) => x.date)); while (used.has(d.date)) d.date = addDays(d.date, 1); edit(d); });
  $('drCopy').addEventListener('click', () => {
    const last = lastDay();
    if (!last) return;
    // A split day goes back to one line per crew with the whole shift: today's tasks are different.
    cur.crews = last.crews.filter((c) => !c.same).map((c) => ({ ...c }));
    for (const g of splits(last)) if (g.whole) { const c = cur.crews[last.crews.slice(0, g.i).filter((x) => !x.same).length]; c.h = String(g.each); c.task = ''; }
    cur.equip = last.equip;
    for (const [id, k] of Object.entries(EF)) $(id).value = cur[k] ?? '';
    drawCrew(); check();
    FM.toast(`${T('Crews and equipment copied from')} ${nice(last.date)}. ${T('Change what is different today.')}`);
    log('daily-copy');
  });
  $('drSave').addEventListener('click', () => {
    if (!isFinite(toMs(cur.date))) { $('drDate').focus(); FM.toast(T('Pick the report date first.'), 'hint'); return; }
    if (S.days.find((d) => d !== cur && d.date === cur.date)) { FM.toast(T('There is already a report for this date. Open it from the log below instead.'), 'hint'); return; }
    cur.crews = cur.crews.filter((c, i) => (c.same ? (c.task || '').trim() || num(c.h) : used(c)) || i === 0);
    const isNew = !S.days.includes(cur);
    if (isNew) S.days.push(cur);
    save(); drawList(); head(); drawCrew();
    FM.toast(`${nice(cur.date)} ${T(isNew ? 'saved to the log.' : 'saved.')}`);
    log(isNew ? 'daily-add' : 'daily-save');
  });
  $('drDel').addEventListener('click', () => {
    if (!S.days.includes(cur) || !confirm(`${T('Delete the report of')} ${nice(cur.date)}?`)) return;
    for (const id of cur.photos) photoDel(id);
    S.days = S.days.filter((d) => d !== cur);
    save(); drawList(); edit(blank());
  });

  // ---------------------------------------------------------------- the log
  function drawList() {
    const list = sorted();
    $('drEmpty').hidden = list.length > 0;
    $('drTableWrap').hidden = !list.length;
    const wDays = list.filter((d) => num(d.wHrs) > 0).length;
    const lost = list.reduce((s, d) => s + num(d.wHrs) + num(d.dHrs), 0);
    $('drTotals').textContent = list.length ? `${list.length} ${T(list.length === 1 ? 'day' : 'days')} · ${fmt(list.reduce((s, d) => s + manHrs(d), 0))} ${T('man-hours')} · ${wDays} ${T(wDays === 1 ? 'day with weather impact' : 'days with weather impact')} · ${fmt(lost)} ${T('hours lost')}` : '';
    $('drRows').innerHTML = list.map((d) => `<tr data-id="${d.id}" class="${d === cur ? 'cur' : ''}${num(d.wHrs) + num(d.dHrs) > 0 ? ' st-late' : ''}" tabindex="0">
      <td dir="ltr">${esc(nice(d.date))}<br><small>${esc(wday(d.date))}</small></td>
      <td>${esc(T(d.sky))}${d.hi ? ` <small dir="ltr">${esc(d.hi)}${esc(S.unit)}</small>` : ''}</td>
      <td dir="ltr">${fmt(workers(d))}</td>
      <td class="rf-subj">${esc(d.work.slice(0, 90))}${d.work.length > 90 ? '…' : ''}</td>
      <td dir="ltr">${num(d.wHrs) + num(d.dHrs) ? fmt(num(d.wHrs) + num(d.dHrs)) : ''}</td></tr>`).join('');
  }
  const pick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const d = S.days.find((x) => String(x.id) === tr.dataset.id);
    if (!d) return;
    edit(d); drawList();
    $('drEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('drRows').addEventListener('click', pick);
  $('drRows').addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(e); });

  // ---------------------------------------------------------------- printed report
  $('drPrint').addEventListener('click', async () => {
    const d = cur;
    const sec = (l, v) => (String(v || '').trim() ? `<div class="rp-f wide"><small>${esc(T(l))}</small><div>${lines(v)}</div></div>` : '');
    const crews = d.crews.filter(used), tasks = crews.some((c) => (c.task || '').trim() || c.same);
    const pics = [];
    for (const id of d.photos.slice(0, 8)) { const src = await photo(id); if (src) pics.push(`<img src="${src}" alt="">`); }
    const html = `<div class="rp">
      <header class="rp-head"><div><h1>${esc(T('Daily report'))}</h1><p>${esc([S.proj, S.projNo].filter(Boolean).join(' · '))}</p></div><div class="rp-no" dir="ltr">${esc(nice(d.date))}<small class="dr-wd">${esc(wday(d.date))}</small></div></header>
      <div class="rp-grid">
        <div class="rp-f"><small>${esc(T('Weather'))}</small><div>${esc(T(d.sky))}${d.hi || d.lo ? ` · <span dir="ltr">${esc(d.hi)}${d.lo ? ` / ${esc(d.lo)}` : ''} ${esc(S.unit)}</span>` : ''}</div></div>
        <div class="rp-f"><small>${esc(T('Hours lost to weather'))}</small><div dir="ltr">${esc(d.wHrs || '0')}</div></div>
      </div>
      ${sec('Weather impact', d.wNote)}
      <h2>${esc(T('Manpower'))}</h2>
      <table class="pp-table"><thead><tr><th>${esc(T('Company'))}</th><th>${esc(T('Trade'))}</th>${tasks ? `<th>${esc(T('Task'))}</th>` : ''}<th>${esc(T('Workers'))}</th><th>${esc(T('Hours each'))}</th><th>${esc(T('Man-hours'))}</th></tr></thead>
      <tbody>${crews.map((c) => `<tr>${c.same ? `<td colspan="2">↳ ${esc(T('Same crew, next task'))}</td>` : `<td>${esc(c.co)}</td><td>${esc(c.trade)}</td>`}${tasks ? `<td>${esc(c.task)}</td>` : ''}<td dir="ltr">${c.same ? `(${esc(c.n)})` : esc(c.n)}</td><td dir="ltr">${esc(c.h)}</td><td dir="ltr">${fmt(num(c.n) * num(c.h))}</td></tr>`).join('')}
      <tr class="dr-tot"><td colspan="${tasks ? 3 : 2}"><b>${esc(T('Total'))}</b></td><td dir="ltr"><b>${fmt(workers(d))}</b></td><td></td><td dir="ltr"><b>${fmt(manHrs(d))}</b></td></tr></tbody></table>
      ${crews.some((c) => c.same) ? `<p class="dr-note">${esc(T('A crew that did more than one task is counted once. Its hours are split between the tasks. Delay time is in the delay note and is not added to the man-hours.'))}</p>` : ''}
      <h2>${esc(T('Work and site'))}</h2>
      ${sec('Work done today', d.work)}
      ${sec('Delays and problems', d.delay ? `${d.delay}${d.dHrs ? `\n${T('Crew-hours lost')}: ${d.dHrs}` : ''}` : '')}
      <div class="rp-grid">${sec('Deliveries', d.deliv)}${sec('Visitors and inspections', d.visit)}</div>
      <div class="rp-grid">${sec('Equipment on site', d.equip)}<div class="rp-f"><small>${esc(T('Safety'))}</small><div>${esc(T(SAFE[d.safe]))}${d.safeNote ? `<br>${lines(d.safeNote)}` : ''}</div></div></div>
      ${sec('Other notes, instructions received', d.notes)}
      ${pics.length ? `<h2>${esc(T('Photos'))}</h2><div class="dr-pics">${pics.join('')}</div>` : ''}
      <div class="rp-grid rp-sign"><div><small>${esc(T('Report by'))}: ${esc(S.by)}</small></div><div><small>${esc(T('Received by'))}</small></div></div>
    </div>`;
    document.getElementById('rfiPrint')?.remove();
    const box = document.createElement('div');
    box.id = 'rfiPrint'; box.className = 'pp'; box.dir = document.documentElement.dir || 'ltr'; box.innerHTML = html;
    document.body.append(box);
    await Promise.all([...box.querySelectorAll('img')].map((i) => (i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; }))));
    document.documentElement.classList.add('rfi-printing');
    const title = document.title;
    document.title = `Daily report ${d.date} ${S.projNo || S.proj || ''}`.trim().replace(/[\\/:*?"<>|]/g, '-');
    const done = () => { box.remove(); document.documentElement.classList.remove('rfi-printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    log('daily-pdf');
  });

  // ---------------------------------------------------------------- Excel: Daily log + Manpower + Summary
  const LOG = [['Date', 13], ['Day', 11], ['Conditions', 14], ['High temp', 8], ['Low temp', 8], ['Weather hours lost', 10], ['Weather impact', 28], ['Workers', 9], ['Man-hours', 10],
    ['Work done', 48], ['Delays and problems', 30], ['Crew-hours lost', 10], ['Deliveries', 24], ['Visitors and inspections', 24], ['Equipment on site', 22], ['Safety', 13], ['Safety notes', 24], ['Notes', 26], ['Photos', 8]];
  const dateCell = (s) => (isFinite(toMs(s)) ? new Date(toMs(s)) : null);
  $('drXlsx').addEventListener('click', async () => {
    if (!S.days.length) { FM.toast(T('Save at least one day first.'), 'hint'); return; }
    const ExcelJS = await FM.excel();
    const wb = new ExcelJS.Workbook();
    wb.calcProperties.fullCalcOnLoad = true;
    const days = [...S.days].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const names = new Set();
    const nm = (s) => { const n = FM.safeSheetName(T(s), names); names.add(n.toLowerCase()); return n; };
    const ws = wb.addWorksheet(nm('Daily log'), { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
    const mp = wb.addWorksheet(nm('Manpower'), { views: [{ state: 'frozen', ySplit: 1 }] });
    const sh = wb.addWorksheet(nm('Summary'));
    const Lm = `'${mp.name.replace(/'/g, "''")}'!`, Ll = `'${ws.name.replace(/'/g, "''")}'!`;
    ws.columns = LOG.map(([h, w]) => ({ header: h === 'High temp' || h === 'Low temp' ? `${T(h)} (${S.unit})` : T(h), width: w }));
    mp.columns = [['Date', 13], ['Company', 24], ['Trade', 18], ['Workers', 9], ['Hours each', 9], ['Man-hours', 10], ['Task', 26], ['Same crew as above', 12]].map(([h, w]) => ({ header: T(h), width: w }));
    for (const s of [ws, mp]) { FM.styleHeaderRow(s); s.getRow(1).alignment = { vertical: 'middle', wrapText: true }; s.getRow(1).height = 30; }
    mp.getCell('H1').note = T('Yes = the same people as the row above, on another task that day. Example: 3 carpenters, 6 hours framing and 2 hours blocking = 18 + 6 = 24 man-hours, 3 workers. A late delivery in between goes in the Daily log as a delay. It does not add hours here.');
    // Manpower first: one line per crew per day.
    let m = 2;
    for (const d of days) for (const c of d.crews.filter(used)) {
      mp.getRow(m).values = [dateCell(d.date), c.co, c.trade, num(c.n), num(c.h), null, c.task || null, c.same ? T('Yes') : null];
      mp.getCell(`F${m}`).value = { formula: `IF(D${m}="","",D${m}*E${m})`, result: num(c.n) * num(c.h) };
      mp.getCell(`A${m}`).numFmt = 'dd-mmm-yyyy';
      m++;
    }
    const mLast = Math.max(m + 400, 1000);
    for (let i = m; i <= mLast; i++) { mp.getCell(`F${i}`).value = { formula: `IF(D${i}="","",D${i}*E${i})`, result: '' }; mp.getCell(`A${i}`).numFmt = 'dd-mmm-yyyy'; }
    for (let i = 2; i <= mLast; i++) mp.getCell(`H${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${T('Yes')}"`] };
    mp.autoFilter = { from: 'A1', to: `H${Math.max(m - 1, 1)}` };
    const mr = (c) => `${Lm}$${c}$2:$${c}$${mLast}`;
    const once = `${mr('H')},"<>${T('Yes')}"`; // people on their second task of the day are not counted again
    const lLast = Math.max(days.length + 1, 60) + 300;
    for (let i = 2; i <= lLast; i++) {
      const d = days[i - 2];
      if (d) ws.getRow(i).values = [dateCell(d.date), null, T(d.sky), d.hi === '' ? null : num(d.hi), d.lo === '' ? null : num(d.lo), d.wHrs === '' ? null : num(d.wHrs), d.wNote, null, null, d.work, d.delay, d.dHrs === '' ? null : num(d.dHrs), d.deliv, d.visit, d.equip, T(SAFE[d.safe]), d.safeNote, d.notes, d.photos.length || null];
      ws.getCell(`B${i}`).value = { formula: `IF(A${i}="","",TEXT(A${i},"dddd"))`, result: d ? WD[new Date(toMs(d.date)).getUTCDay()] : '' };
      ws.getCell(`H${i}`).value = { formula: `IF(A${i}="","",SUMIFS(${mr('D')},${mr('A')},A${i},${once}))`, result: d ? workers(d) : '' };
      ws.getCell(`I${i}`).value = { formula: `IF(A${i}="","",SUMIFS(${mr('F')},${mr('A')},A${i}))`, result: d ? manHrs(d) : '' };
      ws.getCell(`A${i}`).numFmt = 'dd-mmm-yyyy';
      ws.getCell(`C${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${SKY.map((x) => T(x)).join(',')}"`] };
      ws.getCell(`P${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${Object.values(SAFE).map((x) => T(x)).join(',')}"`] };
      if (d) ws.getRow(i).alignment = { vertical: 'top', wrapText: true };
    }
    ws.autoFilter = { from: 'A1', to: `S${days.length + 1}` };
    ws.addConditionalFormatting({ ref: `A2:S${lLast}`, rules: [
      { type: 'expression', formulae: ['$F2>0'], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFDBEAFE' } } }, priority: 2 },
      { type: 'expression', formulae: [`$P2="${T('Incident')}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFDE2E1' } }, font: { color: { argb: 'FF9B1C1C' } } }, priority: 1 },
    ] });
    const lr = (c) => `${Ll}$${c}$2:$${c}$${lLast}`;
    sh.columns = [{ width: 34 }, { width: 14 }, { width: 14 }, { width: 14 }];
    sh.addRow([T('Project'), [S.proj, S.projNo].filter(Boolean).join(' / ')]);
    sh.addRow([T('Report by'), S.by]);
    sh.addRow([]);
    const sum = [
      ['Days reported', `COUNT(${lr('A')})`], ['First day', `IFERROR(MIN(${lr('A')}),"")`, true], ['Last day', `IFERROR(MAX(${lr('A')}),"")`, true],
      ['Total man-hours', `SUM(${mr('F')})`], ['Days with weather impact', `COUNTIF(${lr('F')},">0")`], ['Hours lost to weather', `SUM(${lr('F')})`],
      ['Crew-hours lost (not weather)', `SUM(${lr('L')})`], ['Near misses', `COUNTIF(${lr('P')},"${T('Near miss')}")`], ['Incidents', `COUNTIF(${lr('P')},"${T('Incident')}")`],
    ];
    for (const [l, f, isDate] of sum) { const r = sh.addRow([T(l), { formula: f }]); r.getCell(1).font = { bold: true }; if (isDate) r.getCell(2).numFmt = 'dd-mmm-yyyy'; }
    sh.addRow([]);
    const hr = sh.addRow([T('Company'), T('Crew-days'), T('Worker-days'), T('Man-hours')]);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F81BD' } }; });
    for (const co of [...new Set(days.flatMap((d) => d.crews.map((c) => c.co.trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b))) {
      const q = co.replace(/"/g, '""');
      sh.addRow([co, { formula: `COUNTIFS(${mr('B')},"${q}",${once})` }, { formula: `SUMIFS(${mr('D')},${mr('B')},"${q}",${once})` }, { formula: `SUMIFS(${mr('F')},${mr('B')},"${q}")` }]);
    }
    const name = (S.projNo || S.proj || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60);
    await FM.downloadWorkbook(wb, `Daily-log-${name}.xlsx`);
    log('daily-xlsx');
  });

  // ---------------------------------------------------------------- open an Excel log (the one downloaded here)
  const cellText = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return iso(new Date(v.getTime() + v.getTimezoneOffset() * 60000));
    if (typeof v === 'object') { if ('result' in v) return cellText(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); if (v.text) return String(v.text); return ''; }
    return String(v).trim();
  };
  const back = (val, list) => { const t = String(val || '').trim().toLowerCase(); return list.find((x) => x.toLowerCase() === t || T(x).toLowerCase() === t) || ''; };
  const headMap = (ws) => { const map = {}; ws.getRow(1).eachCell((c, col) => { map[cellText(c.value).toLowerCase().replace(/\s*\(.*\)$/, '')] = col; }); return map; };
  const H = (map, ...keys) => { for (const k of keys) { const c = map[k.toLowerCase()] || map[T(k).toLowerCase()]; if (c) return c; } return 0; };
  $('drOpen').addEventListener('click', () => $('drFile').click());
  $('drFile').addEventListener('change', async () => {
    const f = $('drFile').files[0];
    $('drFile').value = '';
    if (!f) return;
    try {
      const ExcelJS = await FM.excel();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await f.arrayBuffer());
      let logWs = null, mpWs = null;
      wb.eachSheet((ws) => { const m = headMap(ws); if (!logWs && H(m, 'Date') && H(m, 'Work done')) logWs = ws; else if (!mpWs && H(m, 'Date') && H(m, 'Company')) mpWs = ws; });
      if (!logWs) { FM.toast(T('No daily log found in that file. Open an Excel log downloaded from this page.'), 'hint'); return; }
      const m = headMap(logWs);
      const g = (row, ...k) => { const c = H(m, ...k); return c ? cellText(row.getCell(c).value) : ''; };
      const out = new Map();
      for (let i = 2; i <= logWs.rowCount; i++) {
        const row = logWs.getRow(i);
        const date = g(row, 'Date');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const d = { ...blank(), id: Math.random(), date, crews: [] };
        Object.assign(d, { sky: back(g(row, 'Conditions'), SKY) || 'Clear sky', hi: g(row, 'High temp', 'High'), lo: g(row, 'Low temp', 'Low'), wHrs: g(row, 'Weather hours lost'), wNote: g(row, 'Weather impact'), work: g(row, 'Work done'), delay: g(row, 'Delays and problems'), dHrs: g(row, 'Crew-hours lost'), deliv: g(row, 'Deliveries'), visit: g(row, 'Visitors and inspections'), equip: g(row, 'Equipment on site'), safeNote: g(row, 'Safety notes'), notes: g(row, 'Notes') });
        d.safe = Object.keys(SAFE).find((k) => back(g(row, 'Safety'), [SAFE[k]])) || 'none';
        out.set(date, d);
      }
      if (mpWs) {
        const mm = headMap(mpWs);
        for (let i = 2; i <= mpWs.rowCount; i++) {
          const row = mpWs.getRow(i);
          const gg = (k) => { const c = H(mm, k); return c ? cellText(row.getCell(c).value) : ''; };
          const d = out.get(gg('Date'));
          if (d && (gg('Company') || gg('Trade') || gg('Workers'))) d.crews.push({ co: gg('Company'), trade: gg('Trade'), n: gg('Workers'), h: gg('Hours each'), task: gg('Task'), ...(back(gg('Same crew as above'), ['Yes']) && d.crews.length ? { same: true } : {}) });
        }
      }
      const days = [...out.values()];
      for (const d of days) if (!d.crews.length) d.crews.push(crew());
      if (!days.length) { FM.toast(T('That sheet has headers but no days under them.'), 'hint'); return; }
      if (S.days.length && !confirm(`${T('Replace the')} ${S.days.length} ${T('days here with the')} ${days.length} ${T('from the file?')}`)) return;
      await photoClear(); cache.clear();
      S.days = days; save(); drawList(); edit(blank());
      FM.toast(`${days.length} ${T('days opened from')} ${f.name}`);
      log('daily-open');
    } catch (err) {
      console.error(err);
      FM.toast(T('Could not read that file. Save it as .xlsx and try again.'), 'error');
    }
  });

  // ---------------------------------------------------------------- example, start over
  $('drExample').addEventListener('click', async () => {
    if (S.days.length && !confirm(T('Replace your reports with the example?'))) return;
    const t = today();
    S = { ...S, proj: S.proj || 'Riverside Offices', projNo: S.projNo || 'P-2041', by: S.by || 'Site superintendent' };
    const crews = () => [{ co: 'Main contractor', trade: 'Laborers', n: '6', h: '8' }, { co: 'Apex Drywall', trade: 'Drywall', n: '8', h: '8' }, { co: 'Volt Electric', trade: 'Electrical', n: '4', h: '8' }];
    const mk = (o) => ({ ...blank(), id: Math.random(), crews: crews(), equip: 'Scissor lift (2), telehandler', ...o });
    S.days = [
      mk({ date: addDays(t, -3), sky: 'Clear sky', hi: '68', lo: '51', wHrs: '0', work: 'Level 3: drywall boarding gridlines A–D finished. Electrical rough-in level 4 east wing, 60%.', deliv: 'Drywall boards, 2 trucks (Apex)', safeNote: 'Toolbox talk: ladder use' }),
      mk({ date: addDays(t, -2), sky: 'Heavy rain', hi: '55', lo: '47', wHrs: '4', wNote: 'Roof membrane and site drainage stopped from 10:00. Ground too wet for the telehandler.', work: 'Level 3: taping gridlines A–C. Indoor work only after 10:00.', delay: 'Inspector did not arrive for the level 4 electrical rough-in inspection; rebooked for tomorrow.', dHrs: '6', visit: 'Client representative, 14:00' }),
      mk({ date: addDays(t, -1), sky: 'Partly cloudy', hi: '61', lo: '49', wHrs: '0', work: 'Level 4 east: electrical rough-in inspection passed. Level 3: taping C–D, sanding A–B.', visit: 'City electrical inspector, passed', safe: 'near', safeNote: 'Unsecured board fell from a cart on level 3; area taped off, carts checked.' }),
    ];
    for (const [id, k] of Object.entries(PF)) $(id).value = S[k] ?? '';
    await photoClear(); cache.clear();
    save(); drawList(); edit(blank());
    log('daily-example');
  });
  // The worked example lower on the page: one crew, two tasks, a late delivery. It opens as a new day and is
  // not saved until the visitor presses Save.
  $('drSplitExample')?.addEventListener('click', () => {
    const typed = cur && !S.days.includes(cur) && (cur.work.trim() || cur.delay.trim() || cur.crews.some(used));
    if (typed && !confirm(T('Replace what you typed for this day with the example?'))) return;
    const d = { ...blank(), hi: S.unit === '°C' ? '21' : '70', lo: S.unit === '°C' ? '12' : '54', wHrs: '0',
      crews: [{ co: 'Main contractor', trade: 'Carpentry', n: '3', h: '6', task: 'Framing' }, { co: 'Main contractor', trade: 'Carpentry', n: '3', h: '2', task: 'Blocking', same: true }],
      work: 'Level 2 north: wall framing gridlines 1–4 finished. Blocking installed in the bedroom walls.',
      delay: 'Roof trusses due 13:30, not on site by 15:30 (supplier). The crew moved to blocking, so no hours were lost.', dHrs: '0' };
    const taken = new Set(S.days.map((x) => x.date));
    while (taken.has(d.date)) d.date = addDays(d.date, -1);
    edit(d); drawList();
    $('drCrew').closest('.table-wrap').scrollIntoView({ behavior: 'smooth', block: 'center' });
    log('daily-split-example');
  });
  $('drExampleLink').addEventListener('click', (e) => { e.preventDefault(); $('drExample').click(); });
  $('drReset').addEventListener('click', async () => {
    if (S.days.length && !confirm(T('Clear every report, the photos and the project details? Download the Excel first if you need it.'))) return;
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    await photoClear();
    location.reload();
  });

  if (S.proj && S.by) root.querySelector('.rf-proj').open = false;
  // Open today's report if it was started, otherwise a new day.
  edit(S.days.find((d) => d.date === today()) || blank());
  drawList();
  window.__daily = { get state() { return S; }, workers, manHrs, get cur() { return cur; } };
})();
