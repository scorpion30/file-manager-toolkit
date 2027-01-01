/* Punch list (punch-list-template.html). Same family as the RFI log and the submittal register: a short form
 * per item, kept in this browser, out of which come an Excel punch list that keeps working and printed lists.
 * What other punch list templates miss and this one adds (from what superintendents complain about):
 *  - the photo is taken on the item itself, from the phone, so nobody matches photos to lines from memory later;
 *    photos go into the printed lists and into the Excel (first photo of each item);
 *  - "one list per trade": each trade gets its own pages with only its items, photos and a sign-off line;
 *  - an item a trade calls fixed goes to "Ready to check"; it closes only with the name of the person who checked it;
 *  - location and trade stay filled in for the next item, so walking a room is fast; vague items get a warning.
 * The list is in localStorage, the photos in IndexedDB. Nothing is uploaded. */
(() => {
  const $ = (id) => document.getElementById(id);
  const root = document.querySelector('[data-punch]');
  if (!root) return;
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = (s) => esc(s).replace(/\n/g, '<br>');
  const log = (k) => { if (window.FMlog) window.FMlog(k); };
  // "Open" is already the verb (the Open button) in the dictionaries, so status words look up "<word>|punch" first.
  const stT = (s) => { const k = `${s}|punch`; const t = T(k); return t === k ? T(s) : t; };
  const KEY = 'fm-punch-v1';
  const DAY = 86400000;

  // ---------------------------------------------------------------- dates (ISO yyyy-mm-dd)
  const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
  const today = () => iso(new Date());
  const toMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) : NaN);
  const addDays = (s, n) => (isFinite(toMs(s)) && isFinite(n) ? new Date(toMs(s) + n * DAY).toISOString().slice(0, 10) : '');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const nice = (s) => (isFinite(toMs(s)) ? `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : '');
  const past = (s) => isFinite(toMs(s)) && toMs(today()) > toMs(s);

  // ---------------------------------------------------------------- photos (IndexedDB: id -> JPEG data URL)
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const rq = indexedDB.open('fm-punch-photos', 1);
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
  // Shrink to fit `max` px on the long side, as JPEG.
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
  const STATUS = ['Open', 'Ready to check', 'Closed'];
  const PRI = ['Normal', 'High', 'Low'];
  const blank = () => ({ id: Date.now() + Math.random(), n: 0, loc: '', trade: '', desc: '', fix: '', pri: 'Normal', found: today(), due: '', status: 'Open', fixed: '', ver: '', verDate: '', notes: '', photos: [] });
  let S = { proj: '', projNo: '', by: '', days: '7', list: [] };
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved) S = { ...S, ...saved, list: Array.isArray(saved.list) ? saved.list : [] }; } catch { /* ignore */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { FM.toast(T('This browser is out of space for the list. Download the Excel now.'), 'hint'); } };
  let cur = null;
  let filter = 'all';
  let tradeF = '';

  const pad = (n) => String(n).padStart(3, '0');
  const label = (r) => `#${pad(r.n)}`;
  const fixDays = () => { const n = parseInt(S.days, 10); return n > 0 && n < 366 ? n : 7; };
  const nextN = () => S.list.reduce((m, r) => Math.max(m, r.n || 0), 0) + 1;
  const isLate = (r) => r.status !== 'Closed' && past(r.due);
  function status(r) {
    if (r.status === 'Closed') return { k: 'ok', t: 'Closed' };
    if (isLate(r)) return { k: 'late', t: 'Overdue' };
    if (r.status === 'Ready to check') return { k: 'review', t: 'Ready to check' };
    return { k: 'todo', t: 'Open' };
  }

  // ---------------------------------------------------------------- project fields
  const PF = { plProj: 'proj', plProjNo: 'projNo', plBy: 'by', plDays: 'days' };
  for (const [id, k] of Object.entries(PF)) {
    $(id).value = S[k] ?? '';
    $(id).addEventListener('input', () => { S[k] = $(id).value; save(); });
  }

  // ---------------------------------------------------------------- editor
  const EF = { plLoc: 'loc', plTrade: 'trade', plDesc: 'desc', plFix: 'fix', plPri: 'pri', plFound: 'found', plDue: 'due', plFixed: 'fixed', plVer: 'ver', plVerDate: 'verDate', plNotes: 'notes' };
  function edit(r) {
    cur = r;
    for (const [id, k] of Object.entries(EF)) $(id).value = r[k] ?? '';
    $('plClose').open = r.status !== 'Open' || !!r.fixed;
    head(); flow(); check(); thumbs();
  }
  function newItem(keep) {
    const r = blank();
    r.n = nextN();
    r.due = addDays(r.found, fixDays());
    if (keep && cur) { r.loc = cur.loc; r.trade = cur.trade; }
    edit(r);
  }
  function head() {
    if (!cur) return;
    const inList = S.list.includes(cur);
    $('plNo').textContent = `${label(cur)} · ${stT(status(cur).t)}`;
    $('plSave').textContent = T(inList ? 'Save changes' : 'Add to the list');
    $('plDel').hidden = !inList;
  }
  root.addEventListener('input', (e) => {
    const k = EF[e.target.id];
    if (!k || !cur) return;
    cur[k] = e.target.value;
    if (k === 'found' && cur.found && !S.list.includes(cur)) { cur.due = addDays(cur.found, fixDays()); $('plDue').value = cur.due; }
    if (S.list.includes(cur)) { save(); drawList(); }
    head(); flow(); check();
  });
  root.addEventListener('change', (e) => { if (EF[e.target.id]) e.target.dispatchEvent(new Event('input', { bubbles: true })); });

  // The buttons that move an item along: Open -> Ready to check -> Closed (only with a name).
  function flow() {
    if (!cur) return;
    const b = (id, t, cls = '') => `<button type="button" class="btn sm ${cls}" data-flow="${id}">${esc(T(t))}</button>`;
    let h = `<p class="pl-now">${esc(T('Status'))}: <span class="rf-st sb-${status(cur).k}">${esc(stT(status(cur).t))}</span></p>`;
    if (cur.status === 'Open') h += b('fixed', 'Trade says fixed → ready to check', 'primary');
    else if (cur.status === 'Ready to check') h += b('close', 'Checked, close it', 'primary') + b('reopen', 'Not fixed, reopen');
    else h += b('reopen', 'Reopen');
    if (cur.status === 'Ready to check' && !cur.ver.trim()) h += `<p class="hint">${esc(T('To close it, type the name of the person who checked the fix.'))}</p>`;
    $('plFlow').innerHTML = h;
  }
  $('plFlow').addEventListener('click', (e) => {
    const k = e.target.closest('[data-flow]')?.dataset.flow;
    if (!k || !cur) return;
    if (k === 'fixed') { cur.status = 'Ready to check'; if (!cur.fixed) cur.fixed = today(); }
    if (k === 'close') {
      if (!cur.ver.trim()) { $('plVer').focus(); FM.toast(T('Type who checked the fix first. An item is closed only after a check.'), 'hint'); return; }
      cur.status = 'Closed'; if (!cur.verDate) cur.verDate = today(); if (!cur.fixed) cur.fixed = cur.verDate;
    }
    if (k === 'reopen') { cur.status = 'Open'; cur.verDate = ''; cur.fixed = ''; }
    for (const [id, f] of Object.entries(EF)) $(id).value = cur[f] ?? '';
    if (S.list.includes(cur)) { save(); drawList(); }
    head(); flow(); check();
    log(`punch-${k}`);
  });

  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function check() {
    if (!cur) return;
    const tips = [];
    if (!cur.desc.trim()) { $('plCheck').innerHTML = ''; return; }
    if (!cur.loc.trim()) tips.push(['warn', T('Add where it is (level, room or gridline). Without a location the trade has to search for it.')]);
    if (!cur.trade.trim()) tips.push(['warn', T('Add which trade fixes it, so it lands on the right list.')]);
    if (norm(cur.desc).split(' ').length < 4) tips.push(['', T('Say what is wrong and exactly where, like “Door 204 does not latch, strike plate misaligned”. Short items come back as “couldn’t find it”.')]);
    if (!cur.photos.length) tips.push(['', T('A photo saves an argument later. Press “Add photo”.')]);
    const d = norm(cur.desc), l = norm(cur.loc);
    const twin = S.list.find((r) => r !== cur && r.status !== 'Closed' && norm(r.loc) === l && norm(r.desc) === d);
    if (twin) tips.push(['warn', `${T('Same location and description as')} ${label(twin)}.`]);
    $('plCheck').innerHTML = tips.length ? tips.map(([c, x]) => `<p class="rf-tip ${c}">${esc(x)}</p>`).join('') : `<p class="rf-tip ok">${esc(T('✓ Location, trade, a clear description and a photo. The trade can fix this without calling you.'))}</p>`;
  }

  // ---------------------------------------------------------------- photos on the item
  async function thumbs() {
    if (!cur) return;
    const r = cur;
    const html = [];
    for (const id of r.photos) {
      const src = await photo(id);
      if (r !== cur) return;
      if (src) html.push(`<figure class="pl-thumb"><img src="${src}" alt=""><button type="button" class="pl-x" data-del="${id}" aria-label="${esc(T('Remove photo'))}">×</button></figure>`);
    }
    $('plThumbs').innerHTML = html.join('');
    $('plPhotoBtn').querySelector('span').textContent = T(r.photos.length ? 'Add another photo' : 'Add photo');
  }
  $('plPhoto').addEventListener('change', async () => {
    const files = [...$('plPhoto').files];
    $('plPhoto').value = '';
    if (!files.length || !cur) return;
    const r = cur;
    for (const f of files.slice(0, 6)) {
      try {
        const data = await shrink(await readFile(f), 1600);
        const id = `ph-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        await photoPut(id, data);
        cache.set(id, data);
        r.photos.push(id);
      } catch (err) { console.error(err); FM.toast(T('Could not read that photo.'), 'error'); }
    }
    if (S.list.includes(r)) { save(); drawList(); }
    thumbs(); check();
    log('punch-photo');
  });
  $('plThumbs').addEventListener('click', (e) => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id || !cur) return;
    cur.photos = cur.photos.filter((x) => x !== id);
    if (S.list.includes(cur)) { save(); drawList(); photoDel(id); }
    thumbs(); check();
  });

  // ---------------------------------------------------------------- save, new, delete
  $('plSave').addEventListener('click', () => {
    if (!cur) return;
    if (!cur.desc.trim()) { $('plDesc').focus(); FM.toast(T('Type what is wrong first.'), 'hint'); return; }
    const isNew = !S.list.includes(cur);
    if (isNew) S.list.push(cur);
    save(); drawList();
    log(isNew ? 'punch-add' : 'punch-save');
    FM.toast(`${label(cur)} ${T(isNew ? 'added to the list.' : 'saved.')}`);
    if (isNew) { newItem($('plKeep').checked); ($('plKeep').checked && cur.loc ? $('plDesc') : $('plLoc')).focus(); } else head();
  });
  $('plNew').addEventListener('click', () => { newItem(false); $('plLoc').focus(); });
  $('plDel').addEventListener('click', () => {
    if (!cur || !S.list.includes(cur)) return;
    if (!confirm(`${T('Delete')} ${label(cur)}?`)) return;
    for (const id of cur.photos) photoDel(id);
    S.list = S.list.filter((r) => r !== cur);
    save(); drawList(); newItem(false);
  });

  // ---------------------------------------------------------------- the list
  const inFilter = (r) => (filter === 'all' || (filter === 'open' && r.status === 'Open') || (filter === 'check' && r.status === 'Ready to check')
    || (filter === 'late' && isLate(r)) || (filter === 'done' && r.status === 'Closed')) && (!tradeF || r.trade.trim() === tradeF);
  const trades = () => [...new Set(S.list.map((r) => r.trade.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  function drawList() {
    const all = S.list.filter((r) => !tradeF || r.trade.trim() === tradeF);
    const cnt = { all: all.length, open: all.filter((r) => r.status === 'Open').length, check: all.filter((r) => r.status === 'Ready to check').length, late: all.filter(isLate).length, done: all.filter((r) => r.status === 'Closed').length };
    root.querySelectorAll('[data-f]').forEach((b) => { b.querySelector('b').textContent = cnt[b.dataset.f]; b.classList.toggle('on', b.dataset.f === filter); b.setAttribute('aria-pressed', b.dataset.f === filter); });
    const tr = trades();
    if (tradeF && !tr.includes(tradeF)) tradeF = '';
    $('plTradeF').innerHTML = `<option value="">${esc(T('All trades'))}</option>${tr.map((t) => `<option${t === tradeF ? ' selected' : ''}>${esc(t)}</option>`).join('')}`;
    $('plTradeF').closest('.pl-tradef').hidden = tr.length < 2;
    $('plLocList').innerHTML = [...new Set(S.list.map((r) => r.loc.trim()).filter(Boolean))].map((l) => `<option value="${esc(l)}">`).join('');
    const sorted = [...S.list].sort((a, b) => a.n - b.n);
    const show = sorted.filter(inFilter);
    $('plEmpty').hidden = S.list.length > 0;
    $('plTableWrap').hidden = !S.list.length;
    $('plRows').innerHTML = show.map((r) => {
      const s = status(r);
      return `<tr data-id="${r.id}" class="st-${s.k}${r === cur ? ' cur' : ''}" tabindex="0">
        <td translate="no" dir="ltr">${esc(label(r))}${r.pri === 'High' ? ` <small class="pl-hi">${esc(T('High'))}</small>` : ''}</td>
        <td class="rf-subj"><span class="pl-ph" data-ph="${esc(r.photos[0] || '')}"></span>${esc(r.desc)}<br><small>${esc(r.loc)}</small></td>
        <td>${esc(r.trade)}</td>
        <td dir="ltr">${esc(nice(r.due))}</td>
        <td><span class="rf-st sb-${s.k}">${esc(stT(s.t))}</span></td>
      </tr>`;
    }).join('') || `<tr><td colspan="5" class="hint">${esc(T('Nothing here.'))}</td></tr>`;
    // Thumbnails after the table is drawn (they come from IndexedDB).
    $('plRows').querySelectorAll('[data-ph]').forEach(async (el) => { const id = el.dataset.ph; if (!id) return; const src = await photo(id); if (src) el.innerHTML = `<img src="${src}" alt="">`; });
  }
  root.querySelector('.rf-filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; drawList(); });
  $('plTradeF').addEventListener('change', () => { tradeF = $('plTradeF').value; drawList(); });
  const pick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const r = S.list.find((x) => String(x.id) === tr.dataset.id);
    if (!r) return;
    edit(r); drawList();
    $('plEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('plRows').addEventListener('click', pick);
  $('plRows').addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(e); });

  // ---------------------------------------------------------------- printed lists
  async function itemRows(list, withTrade) {
    const out = [];
    for (const r of list) {
      const src = r.photos[0] ? await photo(r.photos[0]) : null;
      const more = r.photos.length > 1 ? `<small>+${r.photos.length - 1}</small>` : '';
      out.push(`<tr>
        <td class="pp-box"><span class="rp-box">${r.status === 'Closed' ? '✓' : ''}</span></td>
        <td dir="ltr"><b>${esc(label(r))}</b>${r.pri === 'High' ? `<br><small>${esc(T('High'))}</small>` : ''}</td>
        <td>${esc(r.loc)}</td>
        <td>${lines(r.desc)}${r.fix ? `<br><small>${esc(T('Do'))}: ${esc(r.fix)}</small>` : ''}${withTrade && r.trade ? `<br><small>${esc(r.trade)}</small>` : ''}</td>
        <td class="pp-img">${src ? `<img src="${src}" alt="">${more}` : ''}</td>
        <td dir="ltr">${esc(nice(r.due))}</td>
        <td>${esc(stT(status(r).t))}</td>
        <td class="pp-ini"></td>
      </tr>`);
    }
    return out.join('');
  }
  const tableHead = () => `<thead><tr><th></th><th>#</th><th>${esc(T('Location'))}</th><th>${esc(T('What is wrong'))}</th><th>${esc(T('Photo'))}</th><th>${esc(T('Fix by'))}</th><th>${esc(T('Status'))}</th><th>${esc(T('Done (initials)'))}</th></tr></thead>`;
  const pageHead = (title, sub) => `<header class="rp-head"><div><h1>${esc(title)}</h1><p>${esc([S.proj, S.projNo].filter(Boolean).join(' · '))}</p></div><div class="pp-meta">${sub}</div></header>`;
  async function printPages(html, name) {
    document.getElementById('rfiPrint')?.remove();
    const box = document.createElement('div');
    box.id = 'rfiPrint';
    box.className = 'pp';
    box.dir = document.documentElement.dir || 'ltr';
    box.innerHTML = html;
    document.body.append(box);
    await Promise.all([...box.querySelectorAll('img')].map((i) => (i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; }))));
    document.documentElement.classList.add('rfi-printing');
    const title = document.title;
    document.title = name.replace(/[\\/:*?"<>|]/g, '-');
    const done = () => { box.remove(); document.documentElement.classList.remove('rfi-printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  $('plPrintTrade').addEventListener('click', async () => {
    const open = S.list.filter((r) => r.status !== 'Closed');
    if (!open.length) { FM.toast(T(S.list.length ? 'Every item is closed. Nothing to send to the trades.' : 'Add at least one item first.')); return; }
    const groups = new Map();
    for (const r of [...open].sort((a, b) => a.loc.localeCompare(b.loc) || a.n - b.n)) { const t = r.trade.trim() || T('No trade given'); if (!groups.has(t)) groups.set(t, []); groups.get(t).push(r); }
    const pages = [];
    for (const [t, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
      const late = list.filter(isLate).length;
      pages.push(`<section class="pp-page">${pageHead(`${T('Punch list')}: ${t}`, `<b>${list.length}</b> ${esc(T('items'))}${late ? ` · <b>${late}</b> ${esc(T('overdue'))}` : ''}<br>${esc(T('Printed'))} <span dir="ltr">${esc(nice(today()))}</span>${S.by ? `<br>${esc(T('Inspected by'))}: ${esc(S.by)}` : ''}`)}
        <table class="pp-table">${tableHead()}<tbody>${await itemRows(list, false)}</tbody></table>
        <p class="pp-note">${esc(T('Tick each item when it is fixed and write your initials. Return this sheet, or tell us, so the items can be checked.'))}</p>
        <div class="rp-grid rp-sign"><div><small>${esc(T('Signature (trade)'))}</small></div><div><small>${esc(T('Date'))}</small></div></div></section>`);
    }
    await printPages(pages.join(''), `Punch list by trade ${S.projNo || S.proj || ''}`.trim());
    log('punch-pdf-trade');
  });
  $('plPrintAll').addEventListener('click', async () => {
    if (!S.list.length) { FM.toast(T('Add at least one item first.'), 'hint'); return; }
    const list = [...S.list].sort((a, b) => a.loc.localeCompare(b.loc) || a.n - b.n);
    const c = { open: list.filter((r) => r.status !== 'Closed').length, late: list.filter(isLate).length, done: list.filter((r) => r.status === 'Closed').length };
    const html = `<section class="pp-page">${pageHead(T('Punch list'), `<b>${c.open}</b> ${esc(T('open'))} · <b>${c.late}</b> ${esc(T('overdue'))} · <b>${c.done}</b> ${esc(T('closed'))}<br>${esc(T('Printed'))} <span dir="ltr">${esc(nice(today()))}</span>`)}
      <table class="pp-table">${tableHead()}<tbody>${await itemRows(list, true)}</tbody></table></section>`;
    await printPages(html, `Punch list ${S.projNo || S.proj || ''}`.trim());
    log('punch-pdf-all');
  });

  // ---------------------------------------------------------------- Excel
  const COLS = [['#', 8], ['Location', 22], ['Trade', 18], ['What is wrong', 40], ['What should be done', 28], ['Priority', 10], ['Date found', 13], ['Fix by', 13],
    ['Status', 15], ['Date fixed', 13], ['Checked by', 16], ['Date checked', 13], ['Days open', 10], ['Flag', 18], ['Notes', 26], ['Photo', 22], ['Photos', 8]];
  const dateCell = (s) => (isFinite(toMs(s)) ? new Date(toMs(s)) : null);
  $('plXlsx').addEventListener('click', async () => {
    if (!S.list.length) { FM.toast(T('Add at least one item first.'), 'hint'); return; }
    FM.toast(T('Making the Excel…'));
    const ExcelJS = await FM.excel();
    const wb = new ExcelJS.Workbook();
    wb.calcProperties.fullCalcOnLoad = true;
    const St = Object.fromEntries(STATUS.map((x) => [x, stT(x)]));
    const F = { late: T('OVERDUE'), nocheck: T('CLOSED, NOT CHECKED') };
    const ws = wb.addWorksheet(FM.safeSheetName(T('Punch list'), new Set()), { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
    ws.columns = COLS.map(([h, w]) => ({ header: T(h), width: w }));
    FM.styleHeaderRow(ws);
    ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };
    ws.getRow(1).height = 30;
    const rows = [...S.list].sort((a, b) => a.n - b.n);
    const last = Math.max(rows.length + 1, 200) + 300;
    for (let i = 2; i <= last; i++) {
      const r = rows[i - 2];
      if (r) ws.getRow(i).values = [label(r), r.loc, r.trade, r.desc, r.fix, T(r.pri), dateCell(r.found), dateCell(r.due), St[r.status] || r.status, dateCell(r.fixed), r.ver, dateCell(r.verDate)];
      const open = r ? Math.max(0, Math.round(((r.status === 'Closed' && isFinite(toMs(r.verDate)) ? toMs(r.verDate) : toMs(today())) - toMs(r.found)) / DAY)) : '';
      ws.getCell(`M${i}`).value = { formula: `IF(OR(D${i}="",G${i}=""),"",IF(AND(I${i}="${St.Closed}",L${i}<>""),L${i}-G${i},TODAY()-G${i}))`, result: r && isFinite(open) ? open : '' };
      const flag = !r ? '' : isLate(r) ? F.late : r.status === 'Closed' && !r.ver.trim() ? F.nocheck : '';
      ws.getCell(`N${i}`).value = { formula: `IF(D${i}="","",IF(AND(I${i}<>"${St.Closed}",H${i}<>"",TODAY()>H${i}),"${F.late}",IF(AND(I${i}="${St.Closed}",K${i}=""),"${F.nocheck}","")))`, result: flag };
      if (r) { ws.getCell(`O${i}`).value = r.notes; ws.getCell(`Q${i}`).value = r.photos.length || null; }
      for (const c of ['G', 'H', 'J', 'L']) ws.getCell(`${c}${i}`).numFmt = 'dd-mmm-yyyy';
      ws.getCell(`I${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${STATUS.map((x) => St[x]).join(',')}"`] };
      ws.getCell(`F${i}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${PRI.map((x) => T(x)).join(',')}"`] };
      if (r) ws.getRow(i).alignment = { vertical: 'top', wrapText: true };
    }
    // First photo of each item, inside the sheet.
    for (let k = 0; k < rows.length; k++) {
      const id = rows[k].photos[0];
      const src = id ? await photo(id) : null;
      if (!src) continue;
      try {
        const small = await shrink(src, 360, 0.7);
        const img = wb.addImage({ base64: small, extension: 'jpeg' });
        ws.getRow(k + 2).height = 84;
        ws.addImage(img, { tl: { col: 15.05, row: k + 1.05 }, ext: { width: 148, height: 106 }, editAs: 'oneCell' });
      } catch (err) { console.error(err); }
    }
    ws.autoFilter = { from: 'A1', to: `Q${rows.length + 1}` };
    const red = { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFDE2E1' } }, font: { color: { argb: 'FF9B1C1C' } } };
    ws.addConditionalFormatting({ ref: `A2:Q${last}`, rules: [
      { type: 'expression', formulae: [`$N2="${F.late}"`], style: red, priority: 1 },
      { type: 'expression', formulae: [`$N2="${F.nocheck}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF3C7' } } }, priority: 2 },
      { type: 'expression', formulae: [`$I2="${St['Ready to check']}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFE0E7FF' } } }, priority: 3 },
      { type: 'expression', formulae: [`$I2="${St.Closed}"`], style: { font: { color: { argb: 'FF6B7280' } } }, priority: 4 },
    ] });

    const sh = wb.addWorksheet(FM.safeSheetName(T('Summary'), new Set([ws.name.toLowerCase()])));
    const L = `'${ws.name.replace(/'/g, "''")}'!`;
    const rng = (c) => `${L}$${c}$2:$${c}$${last}`;
    sh.columns = [{ width: 30 }, { width: 12 }, { width: 16 }, { width: 12 }, { width: 12 }, { width: 12 }];
    sh.addRow([T('Project'), [S.proj, S.projNo].filter(Boolean).join(' / ')]);
    sh.addRow([T('Inspected by'), S.by]);
    sh.addRow([]);
    const hr = sh.addRow([T('Trade'), stT('Open'), stT('Ready to check'), stT('Overdue'), stT('Closed'), T('Total')]);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F81BD' } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
    const tr = [...new Set(rows.map((r) => r.trade.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    for (const t of tr) {
      const q = t.replace(/"/g, '""');
      sh.addRow([t, { formula: `COUNTIFS(${rng('C')},"${q}",${rng('I')},"${St.Open}")` }, { formula: `COUNTIFS(${rng('C')},"${q}",${rng('I')},"${St['Ready to check']}")` },
        { formula: `COUNTIFS(${rng('C')},"${q}",${rng('N')},"${F.late}")` }, { formula: `COUNTIFS(${rng('C')},"${q}",${rng('I')},"${St.Closed}")` }, { formula: `COUNTIFS(${rng('C')},"${q}",${rng('D')},"<>")` }]);
    }
    const tot = sh.addRow([T('All trades'), { formula: `COUNTIF(${rng('I')},"${St.Open}")` }, { formula: `COUNTIF(${rng('I')},"${St['Ready to check']}")` },
      { formula: `COUNTIF(${rng('N')},"${F.late}")` }, { formula: `COUNTIF(${rng('I')},"${St.Closed}")` }, { formula: `COUNTA(${rng('D')})` }]);
    tot.font = { bold: true };
    const name = (S.projNo || S.proj || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60);
    await FM.downloadWorkbook(wb, `Punch-list-${name}.xlsx`);
    log('punch-xlsx');
  });

  // ---------------------------------------------------------------- open an Excel list
  const HEAD = {
    no: ['no', 'item', 'item no', 'item #', '#', 'number', 'ref'], loc: ['location', 'area', 'room', 'level', 'zone'],
    trade: ['trade', 'trade / who fixes it', 'responsible', 'assigned to', 'subcontractor', 'contractor', 'responsible party'],
    desc: ['what is wrong', 'description', 'issue', 'deficiency', 'defect', 'item description'], fix: ['what should be done', 'action', 'action required', 'corrective action', 'fix'],
    pri: ['priority'], found: ['date found', 'date', 'date added', 'date identified'], due: ['fix by', 'due', 'due date', 'target date'],
    status: ['status'], fixed: ['date fixed', 'date completed', 'completed'], ver: ['checked by', 'verified by', 'inspected by'], verDate: ['date checked', 'date verified', 'verified'], notes: ['notes', 'remarks', 'comments'],
  };
  const keyOf = (h) => { const t = String(h || '').trim().toLowerCase(); for (const [k, list] of Object.entries(HEAD)) if (list.includes(t) || list.some((x) => T(x).toLowerCase() === t)) return k; return null; };
  const cellText = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return iso(new Date(v.getTime() + v.getTimezoneOffset() * 60000));
    if (typeof v === 'object') { if ('result' in v) return cellText(v.result); if (v.richText) return v.richText.map((x) => x.text).join(''); if (v.text) return String(v.text); return ''; }
    return String(v).trim();
  };
  const back = (val, list) => { const t = String(val || '').trim().toLowerCase(); return list.find((x) => x.toLowerCase() === t || T(x).toLowerCase() === t || stT(x).toLowerCase() === t) || ''; };
  const statusOf = (v) => { const s = back(v, STATUS); if (s) return s; const t = String(v || '').toLowerCase(); if (/closed|complete|done|verified/.test(t)) return 'Closed'; if (/ready|fixed|review/.test(t)) return 'Ready to check'; return 'Open'; };
  $('plOpen').addEventListener('click', () => $('plFile').click());
  $('plFile').addEventListener('change', async () => {
    const f = $('plFile').files[0];
    $('plFile').value = '';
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
          if (map.desc && score >= 2 && (!best || score > best.score)) best = { ws, r, map, score };
        }
      });
      if (!best) { FM.toast(T('No punch list found in that file. The first rows need headers like Location, Description, Trade, Status.'), 'hint'); return; }
      const out = [];
      for (let i = best.r + 1; i <= best.ws.rowCount; i++) {
        const row = best.ws.getRow(i);
        const g = (k) => (best.map[k] ? cellText(row.getCell(best.map[k]).value) : '');
        if (!g('desc')) continue;
        const r = blank();
        Object.assign(r, { loc: g('loc'), trade: g('trade'), desc: g('desc'), fix: g('fix'), ver: g('ver'), notes: g('notes') });
        for (const k of ['found', 'due', 'fixed', 'verDate']) r[k] = g(k);
        r.pri = back(g('pri'), PRI) || 'Normal';
        r.status = statusOf(g('status'));
        const m = g('no').match(/(\d+)\s*$/);
        r.n = m ? +m[1] : 0;
        out.push(r);
      }
      const dk = ['found', 'due', 'fixed', 'verDate']; // all date columns together, so one 04/25/2026 settles the order for the file
      FM.readDates(dk.flatMap((k) => out.map((r) => r[k]))).forEach((v, i) => { out[i % out.length][dk[Math.floor(i / out.length)]] = v; });
      if (!out.length) { FM.toast(T('That sheet has headers but no items under them.'), 'hint'); return; }
      if (S.list.length && !confirm(`${T('Replace the')} ${S.list.length} ${T('items here with the')} ${out.length} ${T('from the file?')}`)) return;
      let n = out.reduce((m, r) => Math.max(m, r.n || 0), 0);
      for (const r of out) if (!r.n) r.n = ++n;
      await photoClear(); cache.clear();
      S.list = out; save(); filter = 'all'; tradeF = ''; drawList(); newItem(false);
      FM.toast(`${out.length} ${T('items opened from')} ${f.name}`);
      log('punch-open');
    } catch (err) {
      console.error(err);
      FM.toast(T('Could not read that file. Save it as .xlsx and try again.'), 'error');
    }
  });

  // ---------------------------------------------------------------- example, start over
  $('plExample').addEventListener('click', async () => {
    if (S.list.length && !confirm(T('Replace your list with the example?'))) return;
    const t = today();
    S = { ...S, proj: S.proj || 'Riverside Offices', projNo: S.projNo || 'P-2041', by: S.by || 'Site superintendent' };
    const mk = (o) => ({ ...blank(), id: Math.random(), ...o });
    S.list = [
      mk({ n: 1, loc: 'Level 2, Room 204', trade: 'Doors & hardware', desc: 'Door 204 does not latch, strike plate misaligned', fix: 'Adjust strike plate', pri: 'High', found: addDays(t, -9), due: addDays(t, -2) }),
      mk({ n: 2, loc: 'Level 2, Room 204', trade: 'Painting', desc: 'Scuff marks and roller lines on the north wall', fix: 'Touch up, one full coat', found: addDays(t, -9), due: addDays(t, 5) }),
      mk({ n: 3, loc: 'Level 2, Corridor', trade: 'Electrical', desc: 'Two ceiling lights out near the stair door', found: addDays(t, -9), due: addDays(t, 3), status: 'Ready to check', fixed: addDays(t, -1) }),
      mk({ n: 4, loc: 'Level 2, WC', trade: 'Plumbing', desc: 'Basin tap drips, cold side', fix: 'Replace cartridge', found: addDays(t, -12), due: addDays(t, -5), status: 'Closed', fixed: addDays(t, -6), ver: 'Site superintendent', verDate: addDays(t, -5) }),
      mk({ n: 5, loc: 'Level 1, Lobby', trade: 'Flooring', desc: 'Cracked porcelain tile at the entrance mat well', fix: 'Replace one tile', pri: 'High', found: addDays(t, -4), due: addDays(t, 3) }),
      mk({ n: 6, loc: 'Level 1, Lobby', trade: 'Painting', desc: 'Paint on the glass of the entrance door', fix: 'Clean the glass', pri: 'Low', found: addDays(t, -4), due: addDays(t, 3) }),
    ];
    for (const [id, k] of Object.entries(PF)) $(id).value = S[k] ?? '';
    await photoClear(); cache.clear();
    save(); filter = 'all'; tradeF = ''; drawList(); newItem(false);
    log('punch-example');
  });
  $('plExampleLink').addEventListener('click', (e) => { e.preventDefault(); $('plExample').click(); });
  $('plReset').addEventListener('click', async () => {
    if (S.list.length && !confirm(T('Clear the whole list, its photos and the project details? Download the Excel first if you need it.'))) return;
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    await photoClear();
    location.reload();
  });

  if (S.proj && S.by) root.querySelector('.rf-proj').open = false;
  newItem(false);
  drawList();
  window.__punch = { get state() { return S; }, status, isLate, photo };
})();
