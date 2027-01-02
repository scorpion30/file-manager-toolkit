/* Shared helpers for all tool pages. Exposes window.FM. */
(() => {
  'use strict';

  const LIBS = {
    excel: 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
    zip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    mupdf: 'https://cdn.jsdelivr.net/npm/mupdf@1.28.1/dist/mupdf.js',
    tesseract: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js',
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const canDirectAccess = typeof window.showDirectoryPicker === 'function';

  function splitName(name) {
    const i = name.lastIndexOf('.');
    if (i <= 0) return { base: name, ext: '' };
    return { base: name.slice(0, i), ext: name.slice(i) };
  }

  function formatBytes(n) {
    if (n == null) return '';
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
    return n.toFixed(n < 10 ? 1 : 0) + ' ' + units[i];
  }

  // ---------- toast & dialog ----------
  function ensureChrome() {
    if (!$('toasts')) {
      const t = document.createElement('div');
      t.className = 'toasts';
      t.id = 'toasts';
      document.body.appendChild(t);
    }
    if (!$('dlg')) {
      const d = document.createElement('dialog');
      d.id = 'dlg';
      d.innerHTML = `<div class="d-head"><h2 id="dlgTitle"></h2></div>
        <div class="d-body" id="dlgBody"></div>
        <div class="d-foot"><button type="button" class="btn" id="dlgCancel">Cancel</button>
        <button type="button" class="btn primary" id="dlgOk">OK</button></div>`;
      document.body.appendChild(d);
    }
  }

  // Error messages people saw, for the usage sheet: the fixed words only. Anything that could be a file's or a
  // folder's name (before the first ": ", in quotes, or with an ending such as .pdf) is left out.
  const noted = new Set();
  function noteMessage(msg, as = 'said-') {
    let t = String(msg || '').replace(/^.*\.\w{2,5}: /, '').replace(/[“"'«‘].*?[”"'»’]/g, '');
    if (!/^(Could not (read|split)|Export failed)/.test(t)) t = t.split(': ')[0];
    if (/[^\s(“]\.[a-z]{3,5}\b/i.test(t) || /[\\/]/.test(t)) return;
    const key = t.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
    if (!key || noted.has(key) || noted.size > 7) return;
    noted.add(key);
    log(as + key);
  }
  /** For an error that is shown in a list or a window of its own, not as a message: notes it and gives the text back. */
  const noteProblem = (msg) => { noteMessage(msg); return msg; };
  /** Notes a message as it is shown. Rename has its own messages and calls this too. */
  function noteToast(msg, kind = '') {
    if (kind === 'error') noteMessage(msg);
    else if (kind === 'hint') noteMessage(msg, 'hint-');
    // Not an error, but the visitor cannot go on as they tried ("No PDF files there.", "needs Chrome or Edge").
    else if (!kind && /^(No |Drop |Could not|Choose |Add |Access |Your browser|This browser|That |Nothing found|Wait )|needs Chrome/.test(msg)) noteMessage(msg, 'hint-');
  }
  function toast(msg, kind = '') {
    ensureChrome();
    noteToast(msg, kind);
    const el = document.createElement('div');
    el.className = 'toast ' + (kind === 'hint' ? '' : kind);
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), kind === 'error' ? 7000 : 4000);
  }

  function dialog({ title, html, okText = 'OK', okClass = 'primary', cancel = true, cancelText = 'Cancel' }) {
    ensureChrome();
    const dlg = $('dlg');
    $('dlgTitle').textContent = title;
    $('dlgBody').innerHTML = html;
    $('dlgOk').textContent = okText;
    $('dlgOk').className = 'btn ' + okClass;
    $('dlgCancel').textContent = cancelText;
    $('dlgCancel').hidden = !cancel;
    dlg.showModal();
    $('dlgOk').focus();
    // Resolve from the buttons directly; the dialog 'close' event is not fired reliably everywhere.
    return new Promise((resolve) => {
      const finish = (value) => {
        $('dlgOk').removeEventListener('click', onOk);
        $('dlgCancel').removeEventListener('click', onCancel);
        dlg.removeEventListener('cancel', onEscape);
        if (dlg.open) dlg.close();
        resolve(value);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onEscape = (e) => { e.preventDefault(); finish(false); };
      $('dlgOk').addEventListener('click', onOk);
      $('dlgCancel').addEventListener('click', onCancel);
      dlg.addEventListener('cancel', onEscape);
    });
  }

  // ---------- libraries ----------
  const scriptCache = new Map();
  function loadScript(src) {
    if (!scriptCache.has(src)) {
      scriptCache.set(src, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => {
          scriptCache.delete(src);
          reject(new Error('Could not load a required library. Check your internet connection.'));
        };
        document.head.appendChild(s);
      }));
    }
    return scriptCache.get(src);
  }

  async function excel() { await loadScript(LIBS.excel); return window.ExcelJS; }
  async function jszip() { await loadScript(LIBS.zip); return window.JSZip; }
  async function tesseract() { await loadScript(LIBS.tesseract); return window.Tesseract; }
  /** Starts a reading engine (Tesseract). On phones the first try often fails (a download that dropped, or no memory
   *  free for a moment), so each way is tried twice. If none starts, the error says in plain words what to do, and
   *  err.log says where it stopped (for the usage sheet). */
  const ENGINE_WAIT = { each: 60000, last: 480000 };
  async function ocrEngine(lang, ways = [{}]) {
    const T = await tesseract();
    let stage = 'start'; let why = '';
    // A download that stops half way gives no error: the page used to wait at 0% for ever. After a minute the next way
    // is tried as well, while the first goes on; whichever is ready first is used. After 10 minutes it gives up.
    const going = new Set(); let slow = false;
    const start = (opts) => {
      const j = {};
      j.p = Promise.resolve().then(() => T.createWorker(lang, 1, { ...opts, logger: (m) => { if (m && m.status) stage = m.status; }, errorHandler: () => {} })).then((w) => ({ w, j }), (e) => ({ e: e || {}, j }));
      going.add(j);
    };
    const next = async (ms) => {
      let timer;
      const r = await Promise.race([...[...going].map((j) => j.p), new Promise((ok) => { timer = setTimeout(ok, ms); })]);
      clearTimeout(timer);
      if (r) { going.delete(r.j); if (r.e) why = r.e.message || (typeof r.e === 'string' ? r.e : '') || 'no-message'; }
      return r;
    };
    const use = (w) => { going.forEach((j) => j.p.then((r) => { if (r.w) r.w.terminate(); })); return w; };
    for (const opts of ways) {
      for (let k = 0; k < 2; k++) {
        start(opts);
        const r = await next(ENGINE_WAIT.each);
        if (r && r.w) return use(r.w);
        if (!r) {
          if (!slow) log('engine-slow');
          slow = true;
          toast('Your internet connection is slow: the reading files are still downloading. Keep this page open.', 'error');
          break;
        }
        await new Promise((ok) => setTimeout(ok, 1500));
      }
    }
    for (const until = Date.now() + ENGINE_WAIT.last; going.size && Date.now() < until;) {
      const r = await next(until - Date.now());
      if (r && r.w) return use(r.w);
    }
    if (slow) why = 'too-slow';
    const err = new Error(slow
      ? 'The reading files did not finish downloading. Check your internet connection, then try again.'
      : 'The reading engine could not start in this browser. Close other tabs and apps, then try again, or open this page in Chrome or on a computer.');
    err.log = ('engine-' + stage + '-' + why).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    throw err;
  }
  // ---------- reading scans (OCR PDF, PDF to Word) ----------
  const readers = (() => {
    // Marked while several engines work on a phone; cleared when they are done and when the visitor looks away or
    // leaves. A mark that is still there means the phone closed the page itself: the next read is lighter.
    const BUSY = 'fm-read-busy';
    const crashed = () => { try { return Date.now() - Number(localStorage.getItem(BUSY) || 0) < 2 * 864e5; } catch { return false; } };
    const markBusy = (on) => { try { if (on) localStorage.setItem(BUSY, Date.now()); else localStorage.removeItem(BUSY); } catch { /* private mode */ } };
    /** How many pages to read at once: each engine needs its own memory, so phones get fewer. */
    const phone = /Android|iPhone|iPad/i.test(navigator.userAgent);
    function slots() {
      const cores = navigator.hardwareConcurrency || 2;
      const mem = navigator.deviceMemory || 4;
      // An engine needs about 100 MB. Safari does not say how much memory there is; its phones have 6 cores.
      // A phone that closed the page during a long read gets one engine the next time.
      if (phone) return mem <= 2 || crashed() ? 1 : cores >= 8 ? (mem >= 8 ? 4 : 3) : cores >= 4 ? 2 : 1;
      if (mem <= 2) return 1;
      return Math.max(1, Math.min(cores >= 12 ? 6 : 4, cores - 1, Math.floor(mem / 1.3)));
    }
    return { phone, slots, markBusy };
  })();
  const kept = (() => {
    // A phone often closes a page that works for long. Each scanned page is kept on this device as soon as it is read
    // (never sent anywhere), so choosing the same file again goes on from there. It is deleted once the file is made,
    // and in any case after two days.
    const READ_DB = 'fm-read'; let readDb = null;
    const keepDb = () => (readDb = readDb || new Promise((ok) => {
      try {
        const r = indexedDB.open(READ_DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('p');
        r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null);
      } catch { ok(null); }
    }));
    const keyRange = (key) => IDBKeyRange.bound(key + '|', key + '|\uffff');
    async function keepPage(key, i, r) {
      const db = await keepDb(); if (!db) return;
      try { db.transaction('p', 'readwrite').objectStore('p').put({ r, at: Date.now() }, key + '|' + String(i).padStart(5, '0')); } catch { /* not kept: it would be read again */ }
    }
    async function keptPages(key) {
      const db = await keepDb(); const got = new Map(); if (!db) return got;
      return new Promise((ok) => {
        try {
          const q = db.transaction('p').objectStore('p').openCursor(keyRange(key));
          q.onsuccess = () => { const c = q.result; if (!c) { ok(got); return; } got.set(Number(String(c.key).split('|').pop()), c.value.r); c.continue(); };
          q.onerror = () => ok(got);
        } catch { ok(got); }
      });
    }
    async function dropPages(key) {
      const db = await keepDb(); if (!db) return;
      try {
        const st = db.transaction('p', 'readwrite').objectStore('p');
        if (key) { st.delete(keyRange(key)); return; }
        const old = Date.now() - 2 * 864e5;
        const q = st.openCursor(); q.onsuccess = () => { const c = q.result; if (c) { if (c.value.at < old) c.delete(); c.continue(); } };
      } catch { /* nothing to delete */ }
    }
    return { keepPage, keptPages, dropPages };
  })();

  let mupdfPromise = null;
  function mupdf() {
    if (!mupdfPromise) {
      mupdfPromise = import(LIBS.mupdf).catch((e) => {
        mupdfPromise = null;
        throw new Error('Could not load the PDF engine. Check your internet connection. (' + e.message + ')');
      });
    }
    return mupdfPromise;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    try { window.FMlog && window.FMlog('download'); } catch { /* ignore */ }
  }

  // ---------- folders ----------
  /** Hidden files that Windows and macOS keep in folders: never part of the user's documents. */
  const isSystemFile = (name) => /^(thumbs\.db|desktop\.ini|\.ds_store)$/i.test(name);

  /** Recursively reads a directory handle. Returns {rootName, files, folders}. */
  async function scanDirectory(handle, onProgress) {
    const files = [];
    const folders = [];
    async function walk(dir, path, depth) {
      folders.push({ path, depth, handle: dir });
      const entries = [];
      try {
        for await (const entry of dir.values()) entries.push(entry);
      } catch {
        return; // folder we are not allowed to read
      }
      for (const entry of entries) {
        if (entry.kind === 'file') {
          if (isSystemFile(entry.name)) continue;
          files.push({ name: entry.name, ...splitName(entry.name), folder: path, dirHandle: dir, handle: entry });
          if (onProgress && files.length % 200 === 0) onProgress(files.length);
        } else {
          await walk(entry, path ? path + '/' + entry.name : entry.name, depth + 1);
        }
      }
    }
    await walk(handle, '', 0);
    sortListing(files, folders);
    return { rootName: handle.name, files, folders };
  }

  /** Builds the same shape from an <input webkitdirectory> FileList. */
  function scanFileList(fileList) {
    const list = Array.from(fileList);
    const rootName = list.length ? (list[0].webkitRelativePath || list[0].name).split('/')[0] : '';
    const folderMap = new Map([['', 0]]);
    const files = list.filter((file) => !isSystemFile(file.name)).map((file) => {
      const parts = (file.webkitRelativePath || file.name).split('/');
      const name = parts.pop();
      for (let i = 1; i < parts.length; i++) folderMap.set(parts.slice(1, i + 1).join('/'), i);
      return { name, ...splitName(name), folder: parts.slice(1).join('/'), file };
    });
    const folders = [...folderMap].map(([path, depth]) => ({ path, depth }));
    sortListing(files, folders);
    return { rootName, files, folders };
  }

  function sortListing(files, folders) {
    files.sort((a, b) => collator.compare(a.folder, b.folder) || collator.compare(a.name, b.name));
    folders.sort((a, b) => collator.compare(a.path, b.path));
  }

  /**
   * Asks the user for a folder. Must be called straight from a click handler.
   * Resolves to {mode: 'fs', handle} or {mode: 'input', fileList}, or null if cancelled.
   */
  function pickFolder({ write = false, id = 'fm' } = {}) {
    const viaInput = () => new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.webkitdirectory = true;
      input.multiple = true;
      input.addEventListener('change', () => resolve(input.files.length ? { mode: 'input', fileList: input.files } : null));
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    });
    if (!canDirectAccess && isPhone()) { phoneFolderNotice(); return Promise.resolve(null); }
    if (!canDirectAccess) return viaInput();
    return window.showDirectoryPicker({ id, mode: write ? 'readwrite' : 'read' })
      .then((handle) => ({ mode: 'fs', handle }))
      .catch((e) => {
        if (e.name === 'AbortError') return null;
        if (e.name === 'SecurityError') return viaInput();
        throw e;
      });
  }

  // Phones cannot hand a whole folder to a web page (the folder input does nothing there),
  // so say so instead of leaving the button dead.
  async function phoneFolderNotice() {
    log('phone-folder');
    const link = location.href.split('#')[0].split('?')[0];
    const wa = 'https://wa.me/?text=' + encodeURIComponent(link);
    const hasSample = !!document.getElementById('sampleBtn');
    const ok = await dialog({
      title: 'Folders need a computer',
      html: `<p>Phones don't let websites open a whole folder. Open this page on a computer, in Chrome or Edge, to use your own files. Free, no sign-up.</p>
        ${hasSample ? '<p>You can still try it here with our example files.</p>' : ''}
        <div class="sd-actions" style="margin-top:12px">
          <a class="btn primary" href="${wa}" target="_blank" rel="noopener" id="pfWaBtn">Send the link to myself on WhatsApp</a>
          <button class="btn" type="button" id="pfCopyBtn">Copy the link</button>
        </div>`,
      okText: hasSample ? 'Try the example' : 'OK',
      cancel: hasSample,
      cancelText: 'Close',
    });
    if (ok && hasSample) document.getElementById('sampleBtn').click();
  }
  document.addEventListener('click', async (e) => {
    const t = e.target.closest && e.target.closest('#pfCopyBtn, #pfWaBtn');
    if (!t) return;
    if (t.id === 'pfWaBtn') { log('phone-folder-wa'); return; }
    log('phone-folder-copy');
    const link = location.href.split('#')[0].split('?')[0];
    try { await navigator.clipboard.writeText(link); toast('Link copied.', 'success'); } catch { toast(link); }
  });

  async function ensurePermission(handle, mode = 'readwrite') {
    if (!handle.queryPermission) return true;
    if ((await handle.queryPermission({ mode })) === 'granted') return true;
    return (await handle.requestPermission({ mode })) === 'granted';
  }

  async function fileOf(entry) {
    return entry.file || entry.handle.getFile();
  }

  // ---------- extension filter popover ----------
  /**
   * Wires a "File types" button + popover.
   * getCounts() -> Map(extKey -> count); selected is a Set kept in sync; onChange() after edits.
   */
  function extensionFilter({ button, popover, label, getCounts, selected, onChange }) {
    const update = () => {
      const keys = [...getCounts().keys()];
      const on = keys.filter((k) => selected.has(k)).length;
      label.textContent = keys.length === 0 ? 'none' : on === keys.length ? 'All' : `${on} of ${keys.length}`;
    };
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!popover.hidden) { popover.hidden = true; return; }
      const counts = getCounts();
      const allOn = [...counts.keys()].every((k) => selected.has(k));
      popover.innerHTML = `<label><input type="checkbox" data-ext="*" ${allOn ? 'checked' : ''}> <b>All</b></label><hr>` +
        [...counts].map(([k, n]) => `<label><input type="checkbox" data-ext="${esc(k)}" ${selected.has(k) ? 'checked' : ''}> ${esc(k || '(no extension)')}<span class="count">${n}</span></label>`).join('');
      popover.hidden = false;
    });
    popover.addEventListener('click', (e) => e.stopPropagation());
    popover.addEventListener('change', (e) => {
      const key = e.target.dataset.ext;
      if (key === '*') {
        [...getCounts().keys()].forEach((k) => (e.target.checked ? selected.add(k) : selected.delete(k)));
        popover.querySelectorAll('input').forEach((i) => { i.checked = e.target.checked; });
      } else {
        if (e.target.checked) selected.add(key); else selected.delete(key);
        const boxes = [...popover.querySelectorAll('input:not([data-ext="*"])')];
        popover.querySelector('[data-ext="*"]').checked = boxes.every((b) => b.checked);
      }
      update();
      onChange();
    });
    document.addEventListener('click', () => { popover.hidden = true; });
    return { update };
  }

  /** Dialog listing folders with checkboxes. Resolves to a Set of paths or null. */
  async function chooseFolders(folders, rootName, current) {
    const items = folders.map((fd) => {
      const name = fd.path ? fd.path.split('/').pop() : `${rootName} (everything)`;
      return `<label style="padding-left:${fd.depth * 20}px"><input type="checkbox" value="${esc(fd.path)}" ${current.has(fd.path) ? 'checked' : ''}> ${esc(name)}</label>`;
    }).join('');
    const ok = await dialog({
      title: 'Select folders',
      html: `<p>Files in the checked folders (and the folders inside them) will be included.</p><div class="folder-tree" id="folderTree">${items}</div>`,
      okText: 'Confirm',
    });
    if (!ok) return null;
    const chosen = new Set([...document.querySelectorAll('#folderTree input:checked')].map((i) => i.value));
    if (!chosen.size) { toast('No folders were selected.'); return null; }
    return chosen;
  }

  /** Scope test shared by folder-based tools: 'current' | 'all' | 'select'. */
  function inScope(folder, include, selected) {
    if (include === 'current') return folder === '';
    if (include === 'all') return true;
    for (const s of selected) if (s === '' || folder === s || folder.startsWith(s + '/')) return true;
    return false;
  }

  // ---------- Excel ----------
  function safeSheetName(name, used) {
    const base = name.replace(/[\\/]/g, '_').replace(/[[\]:*?]/g, '').replace(/^'+|'+$/g, '').slice(0, 31) || 'Sheet';
    let candidate = base;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      const tag = ` (${n++})`;
      candidate = base.slice(0, 31 - tag.length) + tag;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  }

  function styleHeaderRow(ws, rowNumber = 1) {
    ws.getRow(rowNumber).eachCell((c) => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F81BD' } };
    });
  }

  /** Excel has no time zones: shift so the sheet shows the local time Windows shows. */
  function excelDate(ms) {
    if (ms == null) return null;
    return new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  }

  async function downloadWorkbook(wb, filename) {
    const buf = await wb.xlsx.writeBuffer();
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
  }

  /** Text clean-up used by the old desktop app (dashes, invisible spaces, upper case). */
  function cleanText(text) {
    return String(text ?? '')
      .replace(/[‐-—]/g, '-')
      .replace(/ /g, ' ')
      .replace(/[​-‍﻿]/g, '')
      .replace(/[\t\n\r\x0b\x0c]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  /** Text drawn twice in a CAD export ("PLAN PLAN", "ROOF PLAN ROOF PLAN") counts once. A word that simply comes
   *  back later ("GROUND FLOOR PLAN - FIRST FLOOR PLAN") is part of the title and stays. */
  function removeDuplicateWords(text) {
    if (!text) return text;
    const w = text.split(/\s+/);
    for (let n = 1; n <= w.length / 2; n++) {
      if (w.length % n === 0 && w.every((x, i) => x === w[i % n])) return w.slice(0, n).join(' ');
    }
    if (w.length > 2 && w.length % 2 === 0 && w.every((x, i) => i % 2 === 0 || x === w[i - 1])) return w.filter((_, i) => i % 2 === 0).join(' ');
    return text;
  }

  // ---------- PDF ----------
  /** Why a PDF did not open: a damaged file, or no memory left for it (that used to say "not a valid PDF" too). */
  // No browser reads a file of more than 2 GB into a page. The PDF engine cannot count past 2 GB either, even piece by piece (fileStream).
  const MAX_FILE = 2 ** 31 - 1;
  const OVER_2GB = 'This file is bigger than 2 GB, the most a browser can open. Save it as smaller parts, then add the parts.';
  function openError(e) {
    return new Error(/alloc|memory/i.test((e && e.message) || '') ? 'This file is too big for the memory of this browser. Close other tabs, or use fewer files at a time.' : 'Not a valid PDF file');
  }
  // Files that did not open, noted once per kind for the usage sheet (the kind of problem only, never the name).
  const notedFiles = new Set();
  const noteFile = (why) => { if (!notedFiles.has(why)) { notedFiles.add(why); log('file-' + why); } };
  /** A big file for the PDF engine, read from the disk piece by piece when the engine asks. The engine has 2 GB of
   *  memory in all, and a file put in whole left no room to work: one PDF of over about 1 GB could never be merged.
   *  The engine cannot wait for an answer, so each piece is read with a request that does not return until it is done. */
  const BIG_FILE = 700e6; // below this the whole file is faster (0.6 s against 6 s for 25,000 pages) and still fits
  function readPiece(file, from, to) {
    const url = URL.createObjectURL(file.slice(from, to));
    try {
      const x = new XMLHttpRequest();
      x.open('GET', url, false);
      x.overrideMimeType('text/plain; charset=x-user-defined');
      x.send();
      const t = x.responseText;
      if (t.length !== to - from) throw new Error('read');
      const b = new Uint8Array(t.length);
      for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
      return b;
    } finally { URL.revokeObjectURL(url); }
  }
  /** Pieces of 64 KB, and up to 4 MB at a time once the engine reads straight on: opening a PDF needs only its index
   *  and a few small parts, so a file on a slow network drive opens without waiting for all of it. The last 32 MB
   *  read are kept. */
  const PIECE = 65536;
  function fileStream(m, file) {
    const kept = new Map(); // piece number -> bytes
    let next = -1; let run = 1;
    const load = (k) => {
      run = k === next ? Math.min(run * 2, 64) : 1;
      const from = k * PIECE;
      const b = readPiece(file, from, Math.min(file.size, from + run * PIECE));
      for (let i = 0; i * PIECE < b.length; i++) kept.set(k + i, b.subarray(i * PIECE, (i + 1) * PIECE));
      next = k + run;
      while (kept.size > 512) kept.delete(kept.keys().next().value);
      return kept.get(k);
    };
    return new m.Stream({
      fileSize: () => file.size,
      close() { kept.clear(); },
      read(mem, addr, size, pos) {
        if (pos >= file.size) return 0;
        const k = Math.floor(pos / PIECE);
        const b = kept.get(k) || load(k);
        const at = pos - k * PIECE;
        const part = b.subarray(at, Math.min(b.length, at + size));
        mem.set(part, addr);
        return part.length;
      },
    });
  }
  /** Opens a PDF: a big one piece by piece, any other whole. With `look` (only to count the pages or draw the first
   *  one) every file over 2 MB is read piece by piece: 51 files of 8 GB in all took a visitor 17 minutes to add.
   *  Throws an error with .read when the file itself cannot be read. */
  async function openDoc(m, file, look) {
    if (file.size > (look ? 2e6 : BIG_FILE)) {
      let ok = false;
      try { readPiece(file, 0, 16); ok = true; } catch { /* read whole below */ }
      if (ok) {
        const st = fileStream(m, file);
        try { return m.Document.openDocument(st, 'application/pdf'); } finally { st.destroy(); }
      }
    }
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (e) { throw Object.assign(new Error('read'), { read: true }); }
    return m.Document.openDocument(bytes, 'application/pdf');
  }
  /** What is wrong with a PDF that does not open, from its first and last bytes: 'empty', 'cut' (the download or copy
   *  stopped half way), 'notpdf' (a web page, a picture...), or 'damaged'. */
  async function whyDamaged(file) {
    try {
      if (!file.size) return 'empty';
      const text = async (from, to) => new TextDecoder('latin1').decode(await file.slice(from, to).arrayBuffer());
      const head = await text(0, 1024);
      if (/^\0+$/.test(head)) return 'empty';
      if (!/%PDF-/.test(head)) return 'notpdf';
      return /%%EOF/.test(await text(Math.max(0, file.size - 2048), file.size)) ? 'damaged' : 'cut';
    } catch { return 'damaged'; }
  }
  async function openPdf(file) {
    const m = await mupdf();
    if (file.size > MAX_FILE) { noteFile('over-2gb'); throw new Error(OVER_2GB); }
    let doc;
    try {
      doc = await openDoc(m, file);
    } catch (e) {
      if (e.read) { noteFile('unreadable'); throw new Error('Your browser could not read a file. Save it on your device first, then add it again.'); }
      const err = openError(e);
      noteFile(/too big/.test(err.message) ? 'too-big' : await whyDamaged(file));
      throw err;
    }
    if (!doc.asPDF()) { doc.destroy(); noteFile(await whyDamaged(file)); throw new Error('Not a valid PDF file'); }
    if (doc.needsPassword()) { doc.destroy(); noteFile('locked'); throw new Error('Password-protected. Unlock it first with Unlock PDF.'); }
    return doc.asPDF();
  }

  /** Accepts dropped files on a zone; calls onFiles(File[]) with PDFs only. */
  function wireDropzone(zone, onFiles, accept = /\.pdf$/i) {
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');
      const files = [...e.dataTransfer.files].filter((f) => accept.test(f.name));
      if (files.length) onFiles(files); else toast('Drop PDF files here.');
    });
  }

  /** Opens a file chooser for PDFs. Must be called from a click handler. */
  function choosePdfFiles(multiple = true) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf,.pdf';
      input.multiple = multiple;
      input.addEventListener('change', () => resolve([...input.files]));
      input.addEventListener('cancel', () => resolve([]));
      input.click();
    });
  }

  /** Lets the user pick a folder and returns all PDFs in it and its subfolders. */
  async function choosePdfFolder() {
    const source = await pickFolder({ id: 'pdf-folder' });
    if (!source) return [];
    const listing = source.mode === 'fs' ? await scanDirectory(source.handle) : scanFileList(source.fileList);
    const pdfs = listing.files.filter((f) => /\.pdf$/i.test(f.name));
    const files = await Promise.all(pdfs.map((f) => fileOf(f)));
    files.picked = true; // a folder was chosen (empty or not), not cancelled
    return files;
  }

  /**
   * Step-by-step pages: `.stepper .step` buttons and `.step-panel` sections in the
   * same order. canEnter(i) returns true, or a message explaining what is missing.
   * Buttons with data-next / data-back move forward and back.
   */
  function wizard({ canEnter = () => true, onEnter = () => {} } = {}) {
    const tabs = [...document.querySelectorAll('.stepper .step')];
    const panels = [...document.querySelectorAll('.step-panel')];
    let current = 0;
    const paint = () => {
      tabs.forEach((t, i) => {
        t.classList.toggle('active', i === current);
        t.classList.toggle('done', i < current);
      });
      panels.forEach((p, i) => { p.hidden = i !== current; });
    };
    const go = (i) => {
      if (i < 0 || i >= panels.length || i === current) return;
      for (let k = current + 1; k <= i; k++) {
        const ok = canEnter(k);
        if (ok !== true) { toast(ok); return; }
      }
      current = i;
      paint();
      // Bring the step bar to the top so the whole step (and the drawing) fits on screen.
      const top = document.querySelector('.stepper').getBoundingClientRect().top + window.scrollY - 70;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      onEnter(i);
    };
    tabs.forEach((t, i) => t.addEventListener('click', () => go(i)));
    document.querySelectorAll('[data-next]').forEach((b) => b.addEventListener('click', () => go(current + 1)));
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => go(current - 1)));
    paint();
    return { go, get current() { return current; } };
  }


  // ---------- example files ("Use example files") ----------
  const log = (key) => { try { window.FMlog && window.FMlog(key); } catch { /* ignore */ } };
  const isPhone = () => matchMedia('(max-width: 700px), (pointer: coarse)').matches;

  /**
   * Shows the "it worked" card after a visitor used the example files.
   * points: short lines about what they got; onOwn: runs the tool on their own files.
   */
  // Made-up A3 drawings in assets/samples (tools/make-samples.py), with where their title block values are.
  const SAMPLE_PDFS = Array.from({ length: 8 }, (_, i) => `Sheet_00${i + 1}.pdf`);
  const SAMPLE_BOXES = {
    no: { x1: 0.6933, y1: 0.9287, x2: 0.8361, y2: 0.9715, label: 'Drawing No' },
    title: { x1: 0.6933, y1: 0.8575, x2: 0.979, y2: 0.8979, label: 'Title' },
    rev: { x1: 0.8429, y1: 0.9287, x2: 0.8966, y2: 0.9715, label: 'Revision' },
  };
  async function samplePdfs() {
    const base = new URL('assets/samples/', document.querySelector('script[src*="common.js"]').src.replace(/assets\/common\.js.*$/, '')).href;
    return Promise.all(SAMPLE_PDFS.map(async (name) => {
      const res = await fetch(base + name);
      if (!res.ok) throw new Error('Could not load the example files. Check your connection and try again.');
      return new File([await res.blob()], name, { type: 'application/pdf', lastModified: Date.now() });
    }));
  }

  /**
   * Dates typed as text in someone's Excel sheet -> yyyy-mm-dd ('' when it is not a date). Give a whole column:
   * 03/04/2026 is read as day/month, unless another date of the column can only be month/day (04/25/2026).
   */
  function readDates(values) {
    const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const num = values.map((v) => String(v || '').trim().match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})(?!\d)/));
    const us = num.some((m) => m && +m[2] > 12 && +m[1] <= 12) && !num.some((m) => m && +m[1] > 12);
    const make = (y, m, d) => {
      y = +y < 100 ? 2000 + +y : +y;
      const t = new Date(Date.UTC(y, m - 1, d));
      return t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : '';
    };
    return values.map((v, i) => {
      const s = String(v || '').trim();
      let m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/);
      if (m) return make(m[1], +m[2], +m[3]);
      if (num[i]) return us ? make(num[i][3], +num[i][1], +num[i][2]) : make(num[i][3], +num[i][2], +num[i][1]);
      m = s.match(/^(\d{1,2})[\s/.-]*([a-z]{3})[a-z]*[\s/.,-]*(\d{4}|\d{2})(?!\d)/i);
      if (m && MON.includes(m[2].toLowerCase())) return make(m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]);
      m = s.match(/^([a-z]{3})[a-z]*[\s.]*(\d{1,2})[\s,]+(\d{4})(?!\d)/i);
      if (m && MON.includes(m[1].toLowerCase())) return make(m[3], MON.indexOf(m[1].toLowerCase()) + 1, +m[2]);
      return '';
    });
  }

  function sampleDone(box, { title, points = [], ownText, onOwn }) {
    const link = location.href.split('#')[0].split('?')[0];
    const wa = 'https://wa.me/?text=' + encodeURIComponent(link);
    box.innerHTML = `
      <div class="sd-head"><span class="sd-check">✓</span><h2>${esc(title)}</h2></div>
      <ul>${points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <div class="sd-actions">
        ${isPhone() ? '' : `<button class="btn primary lg" id="sdOwnBtn">${esc(ownText)}</button>`}
        ${isPhone() ? `<a class="btn primary lg" id="sdWaBtn" href="${wa}" target="_blank" rel="noopener">Send the link to myself on WhatsApp</a>
          <button class="btn lg" id="sdCopyBtn">Copy the link</button>` : ''}
      </div>
      <p class="sd-note">${isPhone()
        ? 'Your own folders work on a computer, in Chrome or Edge. Free, no sign-up.'
        : 'Free, no sign-up. Your files stay on your computer.'}</p>`;
    box.hidden = false;
    const own = box.querySelector('#sdOwnBtn');
    if (own) own.onclick = onOwn;
    const copy = box.querySelector('#sdCopyBtn');
    if (copy) copy.onclick = async () => {
      try { await navigator.clipboard.writeText(link); toast('Link copied.', 'success'); } catch { toast(link); }
    };
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ---------- handing a folder / files to another tool ----------
  // The home cards (home.js) and the "What's next" card save the dropped folder's handle in
  // IndexedDB and open the tool with ?dropped. The tool picks it up with FM.useDropped().
  const DROP_DB = 'fm-drop';
  function dropDb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DROP_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('h');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function saveHandoff(handles) {
    const db = await dropDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('h', 'readwrite');
      tx.objectStore('h').put({ at: Date.now(), handles }, 'last');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }
  async function takeHandoff() {
    const params = new URLSearchParams(location.search);
    if (!params.has('dropped')) return null;
    params.delete('dropped');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    try {
      const db = await dropDb();
      const rec = await new Promise((resolve, reject) => {
        const tx = db.transaction('h', 'readwrite');
        const st = tx.objectStore('h');
        const g = st.get('last');
        g.onsuccess = () => { st.delete('last'); resolve(g.result); };
        g.onerror = () => reject(g.error);
      });
      db.close();
      if (!rec || Date.now() - rec.at > 10 * 60000 || !rec.handles || !rec.handles.length) return null;
      return rec.handles;
    } catch { return null; }
  }

  /**
   * Runs onReady(handles) with the folder / files handed over from the home page or another tool.
   * If the browser wants the visitor to confirm access again, shows a bar with one "Open" button.
   */
  async function useDropped(onReady, { write = false } = {}) {
    const handles = await takeHandoff();
    if (!handles) return;
    const mode = write ? 'readwrite' : 'read';
    const allGranted = async () => {
      for (const h of handles) { if ((await h.queryPermission({ mode })) !== 'granted') return false; }
      return true;
    };
    const go = () => { log('handoff-open'); onReady(handles); };
    if (await allGranted()) { go(); return; }
    const bar = document.createElement('div');
    bar.className = 'drop-ready';
    bar.setAttribute('role', 'status');
    const name = handles.length === 1 ? handles[0].name : handles.map((h) => h.name).slice(0, 3).join(', ') + (handles.length > 3 ? '…' : '');
    bar.innerHTML = `<span class="dr-ico" aria-hidden="true">${handles.some((h) => h.kind === 'directory') ? '📂' : '📄'}</span>
      <div class="dr-text"><b translate="no">${esc(name)}</b><span>Your files are ready. Click Open so this page can read them.</span></div>
      <button type="button" class="btn primary" data-open>Open</button>
      <button type="button" class="btn ghost dr-x" data-close aria-label="Close">✕</button>`;
    const main = document.querySelector('main') || document.body;
    main.prepend(bar);
    bar.querySelector('[data-close]').onclick = () => bar.remove();
    bar.querySelector('[data-open]').onclick = async () => {
      try {
        for (const h of handles) {
          if ((await h.requestPermission({ mode })) !== 'granted') { toast('Access was not given. Use the button to choose the folder.'); return; }
        }
        bar.remove();
        go();
      } catch (e) { toast(e.message, 'error'); }
    };
  }

  // ---------- "What's next" card after a tool finished on the visitor's own files ----------
  const NEXT = {
    list: { href: 'rename.html', tool: 'Rename Files', text: 'Need to fix names in this folder? Add a prefix or fix the revision in every name at once.' },
    rename: { href: 'list.html', tool: 'Files to Excel', text: 'Make an Excel list of the renamed files, with a count of each file type.' },
    titleblock: { href: 'extract.html', tool: 'PDF to Excel', text: 'Make a drawing register in Excel from the same PDFs: number, title and revision.' },
    extract: { href: 'preflight.html', tool: 'Pre-flight Check', text: 'Check a submission folder against this drawing list before you send it.' },
  };
  /** Shows the next-tool card once per page visit. handles: the same folder, opened straight in the next tool. */
  function suggestNext(key, handles) {
    const n = NEXT[key];
    if (!n || document.querySelector('.next-step')) return;
    try { if (sessionStorage.getItem('fm-next-x-' + key)) return; } catch { /* ignore */ }
    const list = (handles || []).filter(Boolean);
    const usable = list.length > 0 && canDirectAccess;
    const card = document.createElement('aside');
    card.className = 'next-step';
    card.setAttribute('aria-label', 'What’s next?');
    card.innerHTML = `<button type="button" class="ns-x" aria-label="Close">✕</button>
      <span class="ns-kicker">What’s next?</span>
      <p>${esc(n.text)}</p>
      <a class="btn primary" href="${n.href}"><span>${usable ? 'Open this folder in' : 'Open'}</span> <span>${esc(n.tool)}</span> <span aria-hidden="true">→</span></a>`;
    document.body.appendChild(card);
    requestAnimationFrame(() => card.classList.add('in'));
    log('next-shown-' + key);
    card.querySelector('.ns-x').onclick = () => {
      try { sessionStorage.setItem('fm-next-x-' + key, '1'); } catch { /* ignore */ }
      card.remove();
    };
    card.querySelector('a').onclick = async (e) => {
      log('next-click-' + key);
      if (!usable) return;
      e.preventDefault();
      try { await saveHandoff(list); location.href = n.href + '?dropped'; } catch { location.href = n.href; }
    };
  }

  // Plan files: the planners keep work in this browser; a plan file carries it to another device.
  // The file is plain JSON on the user's own device. Nothing is sent anywhere.
  function savePlanFile(app, data, name) {
    const body = JSON.stringify({ app, v: 1, saved: new Date().toISOString(), data }, null, 1);
    const safe = String(name || app).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || app;
    downloadBlob(new Blob([body], { type: 'application/json' }), `${safe}.json`);
  }
  function openPlanFile(app) {
    return new Promise((resolve, reject) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return resolve(null);
        try {
          const j = JSON.parse(await f.text());
          if (!j || j.app !== app || !j.data) throw new Error('wrong file');
          resolve(j.data);
        } catch (e) { reject(e); }
      };
      inp.click();
    });
  }

  // Every currency in use today (ISO 4217), for the currency boxes. The options already in the
  // <select> stay on top as the common ones; the rest follow, each with its name in the page language.
  const CURRENCIES = ('AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD '
    + 'CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD '
    + 'HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD '
    + 'MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG '
    + 'QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS '
    + 'UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWG').split(' ');
  function fillCurrencies(sel, T = (s) => s) {
    if (!sel || sel.dataset.all) return;
    const lang = document.documentElement.lang || 'en';
    let dn = null;
    try { dn = new Intl.DisplayNames([lang, 'en'], { type: 'currency' }); } catch { /* old browser: codes only */ }
    const label = (c) => { let n = ''; try { n = dn ? dn.of(c) : ''; } catch { /* ignore */ } return n && n !== c ? `${c} · ${n}` : c; };
    const common = [...sel.options].map((o) => o.value);
    const rest = CURRENCIES.filter((c) => !common.includes(c));
    const opt = (c) => `<option value="${c}">${esc(label(c))}</option>`;
    const keep = sel.value;
    sel.innerHTML = `<optgroup label="${esc(T('Common currencies'))}">${common.map(opt).join('')}</optgroup>`
      + `<optgroup label="${esc(T('All currencies'))}">${rest.map(opt).join('')}</optgroup>`;
    sel.value = keep;
    sel.dataset.all = '1';
  }

  window.FM = {
    useDropped, saveHandoff, suggestNext,
    wizard,
    openPdf, wireDropzone, choosePdfFiles, choosePdfFolder,
    $, esc, collator, canDirectAccess, splitName, formatBytes,
    LIBS, toast, dialog, loadScript, excel, jszip, mupdf, tesseract, ocrEngine, readers, kept, noteProblem, noteToast, openError, openDoc, whyDamaged, MAX_FILE, OVER_2GB, ENGINE_WAIT, downloadBlob,
    scanDirectory, scanFileList, pickFolder, ensurePermission, fileOf,
    extensionFilter, chooseFolders, inScope,
    safeSheetName, styleHeaderRow, excelDate, downloadWorkbook,
    cleanText, removeDuplicateWords, isSystemFile,
    log, isPhone, phoneFolderNotice, sampleDone, samplePdfs, readDates, SAMPLE_BOXES, fillCurrencies, savePlanFile, openPlanFile,
  };
})();
