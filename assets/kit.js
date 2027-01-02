/* Tool kit: the shared page flow of the PDF tools.
 *   1. pick files or a whole folder (or drop them, or get them from the previous tool)
 *   2. see every file (thumbnail, pages, size), set the options in the side panel
 *   3. run, then download one file / a ZIP, save into a folder, or send the result to another tool
 * A tool page calls FMKit.init({...}) with its own run() function. Needs common.js (window.FM). */
(() => {
  'use strict';
  const KIT_SRC = document.currentScript ? document.currentScript.src : '';
  const { $, esc, toast, formatBytes } = FM;
  const ar = () => document.documentElement.lang === 'ar';

  const ACCEPT = {
    pdf: { re: /\.pdf$/i, input: 'application/pdf,.pdf', label: 'PDF' },
    image: { re: /\.(jpe?g|png|webp|gif|bmp|avif|tiff?|jfif|hei[cf])$/i, input: 'image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff,.avif', label: 'image' },
  };
  // Tools a result can be sent to, by the type of file it makes.
  const NEXT_TOOLS = {
    pdf: [
      ['merge.html', 'Merge PDF', 'merge', 'organize'], ['compress.html', 'Compress PDF', 'compress', 'optimize'],
      ['page-numbers.html', 'Add Page Numbers', 'numbers', 'edit'], ['watermark.html', 'Add Watermark', 'watermark', 'edit'],
      ['protect.html', 'Protect PDF', 'protect', 'security'], ['pdf-to-image.html', 'PDF to JPG', 'toimg', 'convert'],
      ['split.html', 'Split PDF', 'split', 'organize'], ['pages.html', 'Organize Pages', 'pages', 'organize'],
      ['rotate.html', 'Rotate PDF', 'rotate', 'organize'], ['ocr.html', 'OCR PDF', 'ocr', 'optimize'], ['pdf-to-word.html', 'PDF to Word', 'toword', 'convert'], ['crop.html', 'Crop PDF', 'crop', 'edit'],
    ],
    image: [['image-to-pdf.html', 'JPG to PDF', 'topdf', 'convert'], ['remove-bg.html', 'Remove Background', 'removebg', 'convert']],
  };
  const ICONS = {
    merge: '<rect x="3" y="3" width="8" height="11" rx="1"/><rect x="13" y="10" width="8" height="11" rx="1"/><path d="M7 14v3a2 2 0 0 0 2 2h4"/>',
    split: '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M2 12h5M17 12h5"/>',
    pages: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7M17.5 14v7"/>',
    rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    compress: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="M12 10v3M12 17v1M10 11.5l2 2 2-2M10 16.5l2-2 2 2"/>',
    removebg: '<path d="M4 20 20 4"/><circle cx="9" cy="8" r="3"/><path d="M4 19c1-3 3-5 5-5"/><path d="M14 20h6v-6" stroke-dasharray="2 2"/>',
    toword: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="m8 11 1.5 6 2.5-4.5 2.5 4.5L16 11"/>',
    ocr: '<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3"/><path d="M8 9h8M8 12h8M8 15h5"/>',
    toimg: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
    topdf: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="m8 17 3-4 2 2 1.5-1.5L17 17Z"/>',
    numbers: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="M10 15.5l1.5-1.5v5M10 19h3"/>',
    watermark: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="m8 17 8-6"/>',
    protect: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ''}</svg>`;

  // Lets the page repaint between steps. A MessageChannel is used rather than setTimeout, which
  // background tabs slow down to once a second.
  const yq = [];
  const ych = new MessageChannel();
  ych.port1.onmessage = () => { const r = yq.shift(); if (r) r(); };
  const yieldUI = () => new Promise((r) => { yq.push(r); ych.port2.postMessage(0); });
  const extOf = (n) => (n.match(/\.([^.]+)$/) || ['', ''])[1].toLowerCase();
  const baseOf = (n) => n.replace(/\.[^.]+$/, '');
  /** A safe file name: no characters Windows refuses. */
  const safeName = (n) => n.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+$/, '').slice(0, 180) || 'file';

  // ---------- handing files from one tool to the next (IndexedDB, same store as FM.saveHandoff) ----------
  function db() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('fm-drop', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('h');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function putFiles(files) {
    const d = await db();
    await new Promise((resolve, reject) => {
      const tx = d.transaction('h', 'readwrite');
      tx.objectStore('h').put({ at: Date.now(), files }, 'kit');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    d.close();
  }
  async function takeFiles() {
    const params = new URLSearchParams(location.search);
    if (!params.has('from')) return null;
    params.delete('from');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
    try {
      const d = await db();
      const rec = await new Promise((resolve, reject) => {
        const tx = d.transaction('h', 'readwrite');
        const st = tx.objectStore('h');
        const g = st.get('kit');
        g.onsuccess = () => { st.delete('kit'); resolve(g.result); };
        g.onerror = () => reject(g.error);
      });
      d.close();
      if (!rec || Date.now() - rec.at > 30 * 60000) return null;
      return rec.files.map((f) => ({ file: new File([f.blob], f.name, { type: f.blob.type }), folder: f.folder || '' }));
    } catch { return null; }
  }

  // ---------- reading folders ----------
  async function filesFromHandles(handles, re) {
    const out = [];
    const walk = async (dir, path) => {
      const entries = [];
      try { for await (const e of dir.values()) entries.push(e); } catch { return; }
      for (const e of entries) {
        if (e.kind === 'file') { if (re.test(e.name)) out.push({ file: await e.getFile(), folder: path }); }
        else await walk(e, path ? path + '/' + e.name : e.name);
      }
    };
    for (const h of handles) {
      if (h.kind === 'directory') await walk(h, '');
      else if (re.test(h.name)) out.push({ file: await h.getFile(), folder: '' });
    }
    return out;
  }

  // ---------- downloads ----------
  async function zipOutputs(outputs, onProgress) {
    const JSZip = await FM.jszip();
    const zip = new JSZip();
    const used = new Set();
    for (const o of outputs) {
      let p = (o.folder ? o.folder + '/' : '') + o.name;
      let k = 2;
      while (used.has(p.toLowerCase())) { p = (o.folder ? o.folder + '/' : '') + baseOf(o.name) + ` (${k++}).` + extOf(o.name); }
      used.add(p.toLowerCase());
      zip.file(p, o.blob);
    }
    return zip.generateAsync({ type: 'blob', compression: 'STORE' }, (meta) => onProgress && onProgress(meta.percent));
  }
  async function saveToFolder(outputs) {
    const dir = await window.showDirectoryPicker({ id: 'fm-save', mode: 'readwrite' });
    let n = 0;
    for (const o of outputs) {
      let d = dir;
      for (const part of (o.folder || '').split('/').filter(Boolean)) d = await d.getDirectoryHandle(safeName(part), { create: true });
      const fh = await d.getFileHandle(safeName(o.name), { create: true });
      const w = await fh.createWritable();
      await w.write(o.blob);
      await w.close();
      n++;
    }
    return { n, name: dir.name };
  }

  // Why a file could not be opened, and what the visitor can do about it.
  const PROBLEMS = {
    locked: 'A file here needs a password to open. If you know the password, remove it with Unlock PDF, then add the new file here.',
    damaged: 'A file here cannot be opened: it is damaged, or it is not really a PDF. Download it again, or open it in a PDF reader and save a new copy.',
    cut: 'A file here is not complete: the download or the copy stopped before the end. Download it or copy it again, then add the new file.',
    empty: 'A file here is empty. Download it or copy it again, then add the new file.',
    notpdf: 'A file here is not a PDF, although its name ends in .pdf. Open it in the program it came from and save it as PDF.',
    'notpdf-office': 'A file here is a Word, Excel or PowerPoint file, although its name ends in .pdf. Open it in that program and save it as PDF, or only put back the right ending: .docx, .xlsx or .pptx.',
    'notpdf-picture': 'A file here is a picture, although its name ends in .pdf. Change the ending to .jpg or .png, then turn it into a PDF with Images to PDF.',
    'notpdf-web': 'A file here is a web page, not a PDF: the site saved its page instead of the file. Download the file again, then add the new one.',
    'too-big': 'This file is too big for the memory of this browser. Close other tabs, or use fewer files at a time.',
    'over-2gb': FM.OVER_2GB,
    engine: 'The PDF reader did not load. Check your internet connection, then reload the page.',
    heic: 'This is an iPhone HEIC photo, and this browser cannot open it. Open the page on the iPhone itself, or save the photo as JPG first, then add it again.',
    picture: 'A file here is not a picture that can be opened: it is damaged, or it has the wrong ending. Save it again as JPG or PNG, then add the new file.',
    unreadable: 'Your browser could not read a file. Save it on your device first, then add it again.',
  };

  /** What a file with a wrong .pdf ending really is, from its first bytes: '-office', '-picture', '-web', or '' when not known. */
  async function realKind(file) {
    try {
      const t = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
      if (/^\xd0\xcf\x11\xe0/.test(t) || (/^PK\x03\x04/.test(t) && /\[Content_Types\]|_rels\/|docProps\/|word\/|xl\/|ppt\//.test(t))) return '-office';
      if (/^(\xff\xd8\xff|\x89PNG|GIF8|II\*\0|MM\0\*|RIFF[^]{4}WEBP)/.test(t) || /^[^]{4}ftyp(hei|hev|mif1|msf1|avif)/.test(t)) return '-picture';
      if (/^\s*(<!doctype html|<html|<head|<script)/i.test(t.replace(/^\xef\xbb\xbf/, ''))) return '-web';
    } catch { /* not known */ }
    return '';
  }

  /** '' when the file starts like a picture; 'heic' (and this browser cannot show it) or 'picture' when it does not. */
  async function pictureProblem(file) {
    const b = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const t = String.fromCharCode(...b);
    if (/^(\xff\xd8|\x89PNG|GIF8|BM|II\*|MM\0\*|RIFF....WEBP)/s.test(t)) return '';
    const heic = /^....ftyp(hei|hev|mif1|msf1)/s.test(t) && !/avif|avis/.test(t);
    try { (await createImageBitmap(file)).close(); return ''; } catch { return heic ? 'heic' : 'picture'; }
  }
  /** Names of the files that could not be used in a run, told once at its end. */
  const tellSkipped = (names) => { if (names.length) FM.toast(`Left out, the picture could not be opened: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}`, 'error'); };

  // ---------- the page ----------
  /**
   * opts:
   *  key            short name for the usage log
   *  accept         'pdf' | 'image'
   *  multiple       more than one file (default true)
   *  view           'grid' (thumbnails, default) | 'rows' (a list once there are more than 8 files; big thumbnails below that)
   *  sortable       drag to reorder (default: true when multiple)
   *  allowLocked    keep password-protected PDFs (Unlock PDF)
   *  runLabel       text of the main button
   *  options        the side panel element is #kitOpts in the page; onOptions() is called when it changes
   *  estimate(items) -> string | Promise<string>   short line under the main button
   *  validate(items) -> true | message
   *  run(items, ui) -> outputs [{name, blob | bytes, type, folder, note, noteKind, thumb}]
   *  doneTitle(outputs, items) / doneText(outputs, items)
   *  preview(outputs, el)  optional extra result view
   *  makes          'pdf' | 'image' | null   which tools to suggest next
   *  onItems(items) after the list changes
   */
  function init(opts) {
    const o = Object.assign({ multiple: true, view: 'grid', accept: 'pdf', makes: 'pdf', runLabel: 'Start' }, opts);
    if (o.sortable == null) o.sortable = o.multiple;
    const acc = ACCEPT[o.accept];
    const root = document.querySelector('main.kit');
    const els = {
      drop: $('kitDrop'), work: $('kitWork'), busy: $('kitBusy'), done: $('kitDone'),
      list: $('kitFiles'), count: $('kitCount'), run: $('kitRun'), est: $('kitEst'), opts: $('kitOpts'),
    };
    let items = [];
    let nextId = 1;
    let outputs = [];
    let estTimer = null;
    let estToken = 0;
    let dragId = null;
    let busy = false;

    const log = (k) => FM.log(o.key + '-' + k);
    // What happened to the last run, for the usage sheet: still waiting (and how far it got), finished but not
    // downloaded, converted again, options changed. Only counts and option names: never a file's name or words.
    let told = false;
    const story = { runs: 0, again: 0, pct: 0, from: 0, state: '', files: '', opts: {}, changed: new Set() };
    const optionsNow = () => {
      const v = {};
      if (els.opts) for (const x of els.opts.querySelectorAll('input, select')) { const k = x.name || x.id; if (!k || x.type === 'text' || x.type === 'password') continue; v[k] = (v[k] || '') + (x.type === 'radio' || x.type === 'checkbox' ? (x.checked ? x.value + ',' : '') : x.value); }
      return v;
    };
    // How many files and how big, in round numbers: a failed run often depends on it.
    const sizeWord = (n) => (n < 1e6 ? 'under1mb' : n < 1e9 ? `${Number((n / 1e6).toPrecision(1))}mb` : `${(n / 1e9).toFixed(1)}gb`);
    const filesNow = () => `files=${items.length} total=${sizeWord(items.reduce((s, it) => s + it.file.size, 0))} biggest=${sizeWord(Math.max(0, ...items.map((it) => it.file.size)))}${items.some((it) => it.error) ? ` notopened=${items.filter((it) => it.error).length}` : ''}`;
    window.FMstate = () => {
      if (!story.runs) return items.length ? `${loading ? `reading-after-${Math.round((Date.now() - story.added) / 1000)}s` : 'added-not-run'} ${filesNow()}` : '';
      const d = [busy ? `waiting=${story.pct}%-after-${Math.round((Date.now() - story.from) / 1000)}s` : story.state];
      if (story.kind && (busy || story.state === 'failed')) d.push(story.kind);
      if (busy || story.state === 'failed') d.push(filesNow());
      if (story.again) d.push(`same-file-again=${story.again}`);
      if (story.changed.size) d.push(`changed=${[...story.changed].join('+')}`);
      d.push(`device=${FM.isPhone() ? 'phone' : 'computer'}/${navigator.hardwareConcurrency || '?'}cores${navigator.deviceMemory ? '/' + navigator.deviceMemory + 'gb' : ''}`);
      return d.join(' ');
    };

    // A run that never ended: a page that the browser closes for lack of memory cannot tell us. So a run leaves a mark
    // in this browser while it works, and the next page that opens says how far it got and whether the visitor left
    // ("left") or the page died ("crashed"). A mark that still moves belongs to another open tab.
    const RUN = 'fm-run';
    const STUCK = 180000;
    const running = (() => {
      let last = 0;
      const save = (left) => { try { localStorage.setItem(RUN, JSON.stringify({ tool: o.key, pct: story.pct, s: Math.round((Date.now() - story.from) / 1000), files: filesNow(), t: Date.now(), left })); } catch { /* storage blocked */ } };
      addEventListener('pagehide', () => { if (busy) save(1); });
      addEventListener('load', () => setTimeout(() => {
        try {
          const r = JSON.parse(localStorage.getItem(RUN) || 'null');
          if (!r || busy || (!r.left && Date.now() - r.t < 120000)) return;
          localStorage.removeItem(RUN);
          const how = r.left ? 'left' : 'crashed';
          log('lastrun-' + how);
          if (window.FMsignal) window.FMsignal(`lastrun=${r.tool}-${how}-at-${r.pct}%-after-${r.s}s lastrun-${r.files}`);
        } catch { /* storage blocked */ }
      }, 0));
      return {
        beat(now) { if (now || Date.now() - last > 5000) { last = Date.now(); save(0); } },
        end() { try { localStorage.removeItem(RUN); } catch { /* storage blocked */ } },
      };
    })();

    // ----- loading files -----
    async function loadItem(it) {
      if (o.accept === 'pdf') {
        let doc = null; let page = null;
        try {
          let m;
          try { m = await FM.mupdf(); } catch (e) { it.why = 'engine'; throw e; }
          if (it.file.size > FM.MAX_FILE) { it.why = 'over-2gb'; throw new Error(FM.OVER_2GB); }
          try { doc = await FM.openDoc(m, it.file, true); } catch (e) { if (e.read) { it.why = 'unreadable'; throw e; } throw FM.openError(e); }
          if (!doc.asPDF()) throw new Error('Not a valid PDF file'); // a web page or picture saved as .pdf opens, but no tool can use it
          if (doc.needsPassword()) {
            it.locked = true;
            if (!o.allowLocked) it.why = 'locked';
            if (!o.allowLocked) throw new Error('Password-protected. Unlock it first with Unlock PDF.');
            it.pages = null;
          } else {
            it.pages = doc.countPages();
            page = doc.loadPage(0);
            const b = page.getBounds();
            it.size0 = [b[2] - b[0], b[3] - b[1]];
            // The small picture is drawn later (makeThumbs), so a folder of big drawings is counted at once.
            // A CAD sheet of many MB per page takes seconds to draw: its picture is drawn in a worker (thumbWorker).
            // From half a MB per page on a computer: 74 such sheets drawn on the page froze it for 36 s. A phone has less
            // memory for a second engine, so only the really big ones go there.
            it.heavy = it.file.size / Math.max(1, it.pages) > (FM.isPhone() ? 6e6 : 5e5);
            if (doc.getMetaData('encryption') && doc.getMetaData('encryption') !== 'None') it.restricted = true;
          }
        } catch (e) {
          // Each reason has its own advice (PROBLEMS). What the engine says about a broken page means nothing to a visitor.
          const err = it.why ? e : FM.openError(e);
          it.why = it.why || (/too big/.test(err.message) ? 'too-big' : await FM.whyDamaged(it.file));
          if (it.why === 'notpdf') it.why += await realKind(it.file);
          it.error = it.why === 'engine' || it.why === 'unreadable' || it.why === 'over-2gb' ? PROBLEMS[it.why] : err.message;
        } finally {
          // Closed at once: every file left open here took its whole size from the engine's 2 GB.
          if (page) page.destroy();
          if (doc) doc.destroy();
        }
      } else {
        it.thumb = URL.createObjectURL(it.file);
        try {
          it.why = await pictureProblem(it.file);
          if (it.why) it.error = it.why === 'heic' ? 'iPhone HEIC photo: save it as JPG first.' : 'Not a picture that can be opened.';
        } catch { it.why = 'unreadable'; it.error = PROBLEMS.unreadable; }
      }
      if (o.load) { try { await o.load(it); } catch (e) { it.error = it.error || e.message; } }
      if (it.error && !it.why) it.why = 'other';
      it.loaded = true;
    }

    // Heavy pages are drawn in workers, so the page never waits on them. One sheet of 30 MB of lines takes about
    // 6 s whatever the picture size (going through the lines is the cost), so several workers draw side by side:
    // a third of the processor's cores, 1 to 6 (at most 2 with 4 GB of memory or less). 14 sheets on 20 cores:
    // 1 worker 85 s, 4 workers 18 s, 6 workers 13 s, 8 workers 12 s.
    const POOL = Math.max(1, Math.min((navigator.deviceMemory || 8) <= 4 ? 2 : 6, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
    const workers = [];
    let workerFail = false, wid = 0;
    const waiting = new Map();
    function newWorker() {
      const w = new Worker(KIT_SRC.replace(/kit\.js/, 'thumb-worker.js'), { type: 'module' });
      w.onmessage = (e) => { const cb = waiting.get(e.data.id); waiting.delete(e.data.id); if (cb) cb(e.data); };
      w.onerror = () => { workerFail = true; waiting.forEach((cb) => cb({ error: 'worker' })); waiting.clear(); };
      return w;
    }
    function thumbWorker(it, slot) {
      if (workerFail || !KIT_SRC || typeof Worker === 'undefined') return Promise.reject(new Error('no worker'));
      try { if (!workers[slot]) workers[slot] = newWorker(); } catch { workerFail = true; return Promise.reject(new Error('no worker')); }
      const id = ++wid;
      return new Promise((ok, no) => {
        waiting.set(id, (d) => (d.png ? ok(d.png) : no(new Error(d.error))));
        workers[slot].postMessage({ id, file: it.file, size: 300, lib: FM.LIBS.mupdf });
      });
    }
    // Drawn pictures of heavy sheets are kept on this device (name + size + date as the key, last 300), so the same
    // drawings show at once the next time. Only the small picture is kept, never the file.
    const TDB = 'fm-thumbs';
    let tdb = null;
    function thumbDb() {
      if (!tdb) tdb = new Promise((ok) => {
        try {
          const r = indexedDB.open(TDB, 1);
          r.onupgradeneeded = () => r.result.createObjectStore('t');
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ok(null);
        } catch { ok(null); }
      });
      return tdb;
    }
    const tkey = (it) => `${it.file.name}|${it.file.size}|${it.file.lastModified}`;
    async function thumbGet(it) {
      const db = await thumbDb();
      if (!db) return null;
      return new Promise((ok) => {
        try { const r = db.transaction('t').objectStore('t').get(tkey(it)); r.onsuccess = () => ok(r.result ? r.result.png : null); r.onerror = () => ok(null); } catch { ok(null); }
      });
    }
    async function thumbPut(it, png) {
      const db = await thumbDb();
      if (!db) return;
      try {
        const st = db.transaction('t', 'readwrite').objectStore('t');
        st.put({ png, at: Date.now() }, tkey(it));
        const c = st.count();
        c.onsuccess = () => { if (c.result > 300) { const k = st.getAllKeys(null, c.result - 300); k.onsuccess = () => k.result.forEach((x) => st.delete(x)); } };
      } catch { /* not kept: drawn again next time */ }
    }

    // Each worker takes the next heavy file in list order until none is left. Kept pictures show first.
    async function heavyThumbs(list) {
      for (const it of list) {
        const png = await thumbGet(it);
        if (png && !it.thumb) it.thumb = URL.createObjectURL(new Blob([png], { type: 'image/png' }));
      }
      if (list.some((it) => it.thumb)) render();
      const queue = list.filter((it) => !it.thumb);
      queue.forEach((it) => { it.drawing = true; });
      if (queue.length) render();
      const lane = async (slot) => {
        for (let it; (it = queue.shift()); ) {
          if (it.thumb || it.error || it.locked || !items.includes(it)) { it.drawing = false; continue; }
          while (busy) await new Promise((r) => setTimeout(r, 500)); // a run has the processor: pictures wait
          try {
            const png = await thumbWorker(it, slot);
            it.thumb = URL.createObjectURL(new Blob([png], { type: 'image/png' }));
            thumbPut(it, png);
          } catch { /* the icon stays */ }
          it.drawing = false;
          showThumb(it);
        }
      };
      await Promise.all(Array.from({ length: Math.min(POOL, queue.length) }, (_, k) => lane(k)));
    }

    // 300 px on the long side: sharp on high-DPI screens in the big grid, so text on simple pages shows.
    // Heavy files go to the workers at once; the light ones are drawn on the page meanwhile (they are quick).
    async function makeThumbs(list) {
      if (o.accept !== 'pdf') return;
      const light = list.filter((it) => !it.heavy);
      const jobs = [heavyThumbs(list.filter((it) => it.heavy))];
      const slow = await pageThumbs(light, !FM.isPhone());
      if (slow.length) jobs.push(heavyThumbs(slow)); // small in MB but slow to draw: the rest goes to the workers
      await Promise.all(jobs);
      if (workerFail) await pageThumbs(light, false); // no workers in this browser
    }
    // Draws on the page. With `stop`, gives back the files left as soon as one takes long enough to be felt.
    async function pageThumbs(list, stop) {
      for (const [k, it] of list.entries()) {
        if (it.thumb || it.error || it.locked || !items.includes(it)) continue;
        while (busy) await new Promise((r) => setTimeout(r, 500)); // a run has the page: pictures wait
        await yieldUI();
        const t0 = performance.now();
        let doc = null; let page = null; let pix = null;
        try {
          const m = await FM.mupdf();
          doc = await FM.openDoc(m, it.file, true);
          page = doc.loadPage(0);
          const s = 300 / Math.max(it.size0[0], it.size0[1]);
          pix = page.toPixmap(m.Matrix.scale(s, s), m.ColorSpace.DeviceRGB, false, true);
          it.thumb = URL.createObjectURL(new Blob([pix.asPNG().slice()], { type: 'image/png' }));
        } catch { /* the name is enough */ } finally { for (const x of [pix, page, doc]) if (x) x.destroy(); }
        showThumb(it);
        if (stop && !workerFail && performance.now() - t0 > 150) return list.slice(k + 1);
      }
      return [];
    }

    async function addFiles(list) {
      const fresh = list.filter((x) => acc.re.test(x.file.name)).map((x) => ({ id: nextId++, file: x.file, folder: x.folder || '', pages: null, loaded: false }));
      if (!fresh.length) { toast(o.accept === 'pdf' ? 'No PDF files there.' : 'No images there.'); return; }
      if (!o.multiple) { items.forEach(drop); items = []; fresh.length = 1; }
      items.push(...fresh);
      log('added');
      runError = '';
      showWork();
      render();
      // The button waits until every file is read: before, a click during reading ran only the files read so far.
      loading++; story.added = Date.now();
      let shown = performance.now();
      setLoading();
      try {
        for (const [k, it] of fresh.entries()) {
          setLoading(k, fresh.length);
          await loadItem(it);
          // The whole list is written again: with hundreds of files, a few times a second is enough.
          if (fresh.length < 30 || performance.now() - shown > 400) { render(); shown = performance.now(); }
          await yieldUI();
        }
      } finally { loading--; setLoading(); render(); }
      // Files that did not open, for the usage sheet: the kind of problem only, never the name.
      for (const why of new Set(fresh.filter((it) => it.error).map((it) => it.why))) log('file-' + why);
      onChange();
      makeThumbs(fresh);
    }
    let loading = 0;
    // Under the files: why a file did not open and what to do about it.
    let noteBox = null; let noteHtml = '';
    let runError = ''; // the last run failed: what it said stays on the page, with a button to tell us
    function showProblems() {
      const bad = items.filter((it) => it.error && PROBLEMS[it.why]);
      const kinds = [...new Set(bad.map((it) => it.why))];
      const html = kinds.map((w) => `<p>${esc(PROBLEMS[w])}</p>${w === 'locked' ? '<a class="btn" href="unlock.html"><span>Open Unlock PDF</span></a>' : ''}`).join('')
        + (kinds.length && items.some((it) => !it.error) ? '<p>Files with a problem will be left out.</p>' : '')
        + (runError ? `<p>${esc(runError)}</p>` : '')
        + (runError || kinds.some((w) => w !== 'locked') ? '<button type="button" class="btn" data-feedback="problem"><span>Tell us about this problem</span></button>' : '');
      if (html === noteHtml) return;
      noteHtml = html;
      if (!noteBox) { noteBox = document.createElement('div'); noteBox.className = 'kit-problem'; noteBox.setAttribute('role', 'status'); els.list.after(noteBox); }
      noteBox.innerHTML = html;
      noteBox.hidden = !html;
    }
    // While files are read the main button is off and a bar shows how far reading has got.
    function setLoading(k, n) {
      els.run.disabled = loading > 0;
      if (loading > 0) {
        const pct = n ? Math.round((100 * k) / n) : 0;
        els.est.innerHTML = `<span>Reading the files…</span> <b translate="no">${n ? `${k + 1} / ${n}` : ''}</b><span class="kit-loadbar"><i style="width:${pct}%"></i></span>`;
        els.est.classList.add('kit-loading');
      } else { els.est.classList.remove('kit-loading'); els.est.textContent = ''; } // it said "Reading… 3 / 3" for ever in tools with no estimate
    }
    // Listing a big folder takes a moment before any file shows: the drop area says so.
    async function listing(job) {
      els.drop.classList.add('kit-listing');
      let note = els.drop.querySelector('.kit-reading');
      if (!note) { note = document.createElement('div'); note.className = 'kit-reading'; note.innerHTML = '<span>Reading the folder…</span><span class="kit-loadbar ind"><i></i></span>'; els.drop.appendChild(note); }
      try { return await job(); } finally { els.drop.classList.remove('kit-listing'); }
    }
    function drop(it) { if (it.thumb) URL.revokeObjectURL(it.thumb); }

    function showWork() {
      const has = items.length > 0;
      els.drop.hidden = has;
      els.work.hidden = !has;
      els.done.hidden = true;
      els.busy.hidden = true;
    }

    // ----- list -----
    // One picture is ready: only its own place changes, so a long list does not jump or lose a click.
    const thumbHtml = (it) => (it.thumb ? `<img src="${it.thumb}" alt="" loading="lazy" style="${it.rot ? `transform:rotate(${it.rot}deg)` : ''}">` : `<span class="ph">${it.loaded ? (it.locked ? '🔒' : it.drawing ? '<i class="kit-spin"></i>' : 'PDF') : '…'}</span>`);
    function showThumb(it) {
      const box = els.list.querySelector(`[data-id="${it.id}"] .kit-thumb`);
      if (box) box.innerHTML = thumbHtml(it);
    }
    function render() {
      const pages = items.reduce((s, it) => s + (it.pages || 0), 0);
      const total = items.reduce((s, it) => s + it.file.size, 0);
      els.count.textContent = o.accept === 'pdf'
        ? `${items.length} file(s) · ${pages} page(s) · ${formatBytes(total)}`
        : `${items.length} image(s) · ${formatBytes(total)}`;
      els.list.className = 'kit-files' + (o.view === 'rows' && items.length > 8 ? ' rows' : '');
      els.list.innerHTML = items.map((it, i) => `<li class="kit-file" data-id="${it.id}" ${o.sortable ? 'draggable="true"' : ''}>
        ${o.multiple ? `<span class="kf-idx">${i + 1}</span>` : ''}
        <div class="kit-thumb">${thumbHtml(it)}</div>
        <div class="kf-info">
          <div class="fname" translate="no" title="${esc(it.file.name)}">${esc(it.file.name)}</div>
          ${it.folder ? `<div class="kit-folder" translate="no">📁 ${esc(it.folder)}</div>` : ''}
          <div class="meta">${it.pages != null ? `${it.pages} p · ` : ''}${formatBytes(it.file.size)}${it.locked ? ' · 🔒' : ''}</div>
          ${it.error ? `<div class="err">${esc(it.error)}</div>` : ''}
        </div>
        <div class="kf-btns">${o.sortable && items.length > 1 ? `<button type="button" class="kf-move" data-act="up" title="Move up" aria-label="Move up"${i ? '' : ' disabled'}>↑</button><button type="button" class="kf-move" data-act="down" title="Move down" aria-label="Move down"${i < items.length - 1 ? '' : ' disabled'}>↓</button>` : ''}${o.itemButtons ? o.itemButtons(it) : ''}<button type="button" data-act="remove" title="Remove" aria-label="Remove">✕</button></div>
      </li>`).join('');
      showProblems();
      if (o.onItems) o.onItems(items);
    }

    els.list.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const id = Number(b.closest('.kit-file').dataset.id);
      const it = items.find((x) => x.id === id);
      if (b.dataset.act === 'up' || b.dataset.act === 'down') { // touch screens cannot drag a file to a new place
        const from = items.indexOf(it); const to = from + (b.dataset.act === 'up' ? -1 : 1);
        if (to < 0 || to >= items.length) return;
        items.splice(from, 1); items.splice(to, 0, it);
      } else if (b.dataset.act === 'remove') {
        drop(it);
        items = items.filter((x) => x.id !== id);
        if (!items.length) { showWork(); return; }
      } else if (o.onItemAction) o.onItemAction(b.dataset.act, it);
      render();
      onChange();
    });
    if (o.sortable) {
      els.list.addEventListener('dragstart', (e) => {
        const li = e.target.closest('.kit-file');
        if (!li) return;
        dragId = Number(li.dataset.id);
        li.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      els.list.addEventListener('dragover', (e) => {
        if (dragId === null) return;
        e.preventDefault();
        e.stopPropagation();
        els.list.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before'));
        const li = e.target.closest('.kit-file');
        if (li) li.classList.add('drop-before');
      });
      els.list.addEventListener('drop', (e) => {
        if (dragId === null) return;
        e.preventDefault();
        e.stopPropagation();
        const li = e.target.closest('.kit-file');
        const from = items.findIndex((x) => x.id === dragId);
        const [moved] = items.splice(from, 1);
        const to = li ? items.findIndex((x) => x.id === Number(li.dataset.id)) : items.length;
        items.splice(to === -1 ? items.length : to, 0, moved);
        dragId = null;
        render();
        onChange();
      });
      els.list.addEventListener('dragend', () => { dragId = null; render(); });
    }

    // ----- sort -----
    const sortSel = $('kitSort');
    if (sortSel) {
      sortSel.addEventListener('change', () => {
        const v = sortSel.value;
        const key = (it) => (it.folder ? it.folder + '/' : '') + it.file.name;
        if (v === 'name') items.sort((a, b) => FM.collator.compare(key(a), key(b)));
        if (v === 'name-desc') items.sort((a, b) => FM.collator.compare(key(b), key(a)));
        if (v === 'date') items.sort((a, b) => a.file.lastModified - b.file.lastModified);
        if (v === 'date-desc') items.sort((a, b) => b.file.lastModified - a.file.lastModified);
        if (v === 'size') items.sort((a, b) => a.file.size - b.file.size);
        render();
        onChange();
      });
    }

    // ----- options + estimate -----
    function onChange() {
      if (o.onOptions) o.onOptions(items);
      if (!o.estimate) return;
      clearTimeout(estTimer);
      const token = ++estToken;
      estTimer = setTimeout(async () => {
        if (!items.length) { els.est.textContent = ''; return; }
        try {
          const txt = await o.estimate(items.filter((x) => !x.error), () => token !== estToken);
          if (token === estToken) els.est.textContent = txt || '';
        } catch (e) { if (token === estToken) els.est.textContent = ''; }
      }, 250);
    }
    if (els.opts) {
      els.opts.addEventListener('input', onChange);
      els.opts.addEventListener('change', onChange);
    }

    // ----- run -----
    // The screen stays on while a run is working: a phone that goes dark stops the page in the middle.
    let awake = null;
    const stayAwake = async () => {
      if (!busy || awake || !navigator.wakeLock || document.visibilityState !== 'visible') return;
      try {
        const w = await navigator.wakeLock.request('screen');
        if (!busy) { w.release().catch(() => {}); return; }
        awake = w; w.addEventListener('release', () => { if (awake === w) awake = null; });
      } catch { /* low battery or not allowed: the run goes on */ }
    };
    const letSleep = () => { if (awake) { awake.release().catch(() => {}); awake = null; } };
    document.addEventListener('visibilitychange', stayAwake);

    function setBusy(on, title) {
      busy = on;
      if (on) stayAwake(); else letSleep();
      els.busy.hidden = !on;
      els.work.hidden = on;
      if (on) {
        $('kitBusyTitle').textContent = title || 'Working…';
        $('kitBar').style.width = '0%';
        $('kitBusyText').textContent = '';
        els.busy.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    const ui = {
      progress(done, total, text) {
        story.pct = Math.round((100 * done) / Math.max(1, total));
        $('kitBar').style.width = story.pct + '%';
        if (story.pct + '|' + text !== story.seen) { story.seen = story.pct + '|' + text; story.moved = Date.now(); }
        running.beat();
        if (text != null) $('kitBusyText').textContent = text;
      },
      yield: yieldUI,
      kind: (text) => { story.kind = text; },
      safeName, baseOf, extOf,
    };

    els.run.addEventListener('click', async () => {
      if (busy) return;
      if (loading) { toast('Wait a moment: the files are still being read.'); return; }
      const good = items.filter((x) => !x.error && x.loaded);
      const bad = items.find((x) => x.error);
      if (!good.length) {
        if (bad) {
          toast(PROBLEMS[bad.why] || bad.error, 'error');
          log('blocked-' + bad.why);
          if (noteBox && !noteBox.hidden) noteBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else toast(items.length ? 'Wait until the files are read, or remove the ones with errors.' : 'Add files first.');
        return;
      }
      if (o.validate) {
        const v = o.validate(good);
        if (v !== true) { toast(v); log('blocked-options'); return; }
      }
      runError = ''; showProblems();
      setBusy(true, o.busyTitle || 'Working…');
      log('run');
      const files = good.map((x) => x.file.name + x.file.size).join('|'); const opts = optionsNow();
      if (story.runs && files === story.files) {
        if (story.state !== 'failed') story.again++;
        for (const k of Object.keys(opts)) if (opts[k] !== story.opts[k]) story.changed.add(k);
      }
      Object.assign(story, { runs: story.runs + 1, files, opts, pct: 0, kind: '',  from: Date.now() });
      told = false; running.beat(true);
      story.moved = Date.now(); story.seen = '';
      // Nothing has moved for 3 minutes: noted once in a run, while it is still going on.
      const watch = setInterval(() => { if (busy && Date.now() - story.moved > STUCK) { clearInterval(watch); log('stuck'); } }, 15000);
      const t0 = performance.now();
      try {
        const res = await o.run(good, ui);
        outputs = res.map((x) => ({ ...x, blob: x.blob || new Blob([x.bytes], { type: x.type || 'application/octet-stream' }) }));
        outputs.forEach((x) => { delete x.bytes; });
        if (!outputs.length) throw new Error(o.emptyMessage || 'Nothing was made. Check the options.');
        running.end(); clearInterval(watch);
        showDone(good, performance.now() - t0);
        story.state = 'ready-not-downloaded';
        log('done');
      } catch (e) {
        console.error(e);
        clearInterval(watch);
        story.state = 'failed';
        setBusy(false);
        runError = (e && e.message) || String(e);
        if (/alloc|out of memory/i.test(runError)) runError = PROBLEMS['too-big']; // "realloc (827430261 bytes) failed" helps nobody
        running.end();
        toast(runError, 'error');
        showProblems();
        // Shows in the usage sheet as e.g. "pdf2word-error-password-protected", so failed runs can be counted.
        log('error-' + String((e && (e.log || e.message)) || e || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40));
      }
    });
    // A visitor who leaves or switches tabs while a run is still working (noted once per run).
    // A phone stops the page while it is out of sight: that time is not the tool standing still.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') story.moved = Date.now(); });
    document.addEventListener('visibilitychange', () => { if (busy && !told && document.visibilityState === 'hidden') { told = true; log('hidden-busy'); } }, { capture: true });

    // ----- result -----
    function showDone(good, ms) {
      busy = false;
      letSleep();
      els.busy.hidden = true;
      els.work.hidden = true;
      els.done.hidden = false;
      const totalOut = outputs.reduce((s, x) => s + x.blob.size, 0);
      $('kitDoneTitle').textContent = o.doneTitle ? o.doneTitle(outputs, good) : (outputs.length === 1 ? 'Your file is ready' : `${outputs.length} files are ready`);
      $('kitDoneText').textContent = o.doneText ? o.doneText(outputs, good) : `${formatBytes(totalOut)} · done in ${(ms / 1000).toFixed(1)} s, on your computer`;
      const row = $('kitDl');
      const single = outputs.length === 1;
      row.innerHTML = `<button type="button" class="btn primary lg" data-dl="main">⬇ <span>${single ? 'Download' : 'Download all (ZIP)'}</span></button>
        ${!single && FM.canDirectAccess ? '<button type="button" class="btn lg" data-dl="folder">📁 <span>Save into a folder</span></button>' : ''}
        ${single && FM.canDirectAccess ? '<button type="button" class="btn lg" data-dl="folder">📁 <span>Save into a folder</span></button>' : ''}`;
      $('kitOut').innerHTML = outputs.length > 1 || outputs[0].note ? outputs.map((x, i) => `<li>
          ${x.thumb ? `<img src="${x.thumb}" alt="">` : ''}
          <span class="o-name" translate="no">${esc((x.folder ? x.folder + '/' : '') + x.name)}</span>
          ${x.note ? `<span class="${x.noteKind === 'warn' ? 'o-warn' : 'o-good'}">${esc(x.note)}</span>` : ''}
          <span class="o-size">${formatBytes(x.blob.size)}</span>
          <button type="button" class="btn o-dl" data-one="${i}">Download</button></li>`).join('') : '';
      $('kitOut').hidden = !$('kitOut').innerHTML;
      const pv = $('kitPreview');
      if (pv) { pv.innerHTML = ''; if (o.preview) o.preview(outputs, pv, good); }
      // next tools
      const next = (NEXT_TOOLS[o.makes] || []).filter(([href]) => !location.pathname.endsWith('/' + href) && !(location.pathname.endsWith('/') && href === 'index.html'));
      $('kitNext').hidden = !next.length;
      $('kitNextChips').innerHTML = next.slice(0, 8).map(([href, name, ic, cat]) => `<button type="button" data-next="${href}"><span class="mi cat-${cat}">${svg(ic)}</span><span>${name}</span></button>`).join('');
      els.done.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    els.done.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      try {
        if (b.dataset.dl === 'main') {
          if (outputs.length === 1) FM.downloadBlob(outputs[0].blob, outputs[0].name);
          else {
            b.disabled = true;
            const zip = await zipOutputs(outputs);
            FM.downloadBlob(zip, (o.zipName ? o.zipName(outputs) : o.key) + '.zip');
            b.disabled = false;
          }
          log('download'); story.state = 'downloaded';
        } else if (b.dataset.dl === 'folder') {
          const r = await saveToFolder(outputs);
          toast(`Saved ${r.n} file(s) into “${r.name}”.`, 'success');
          log('save-folder'); story.state = 'downloaded';
        } else if (b.dataset.one != null) {
          const x = outputs[Number(b.dataset.one)];
          FM.downloadBlob(x.blob, x.name); story.state = 'downloaded';
        } else if (b.dataset.next) {
          await putFiles(outputs.map((x) => ({ blob: x.blob, name: x.name, folder: x.folder || '' })));
          log('next-' + b.dataset.next.replace('.html', ''));
          location.href = b.dataset.next + '?from=' + o.key;
        } else if (b.id === 'kitBack') {
          showWork();
          render();
        } else if (b.id === 'kitRestart') {
          items.forEach(drop);
          items = [];
          outputs = [];
          showWork();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        toast((err && err.message) || String(err), 'error');
        b.disabled = false;
      }
    });

    // ----- picking -----
    function chooseFiles() {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = acc.input;
      input.multiple = o.multiple;
      // Each step is noted, so a visitor who never got to a run shows where they stopped.
      log('choose');
      input.addEventListener('cancel', () => log('choose-closed'));
      input.addEventListener('change', () => { if (input.files.length) addFiles([...input.files].map((file) => ({ file }))); });
      input.click();
    }
    async function chooseFolder() {
      try {
        const src = await FM.pickFolder({ id: 'kit-' + o.accept });
        if (!src) return;
        let list;
        if (src.mode === 'fs') list = await listing(() => filesFromHandles([src.handle], acc.re));
        else list = [...src.fileList].filter((f) => acc.re.test(f.name)).map((f) => ({ file: f, folder: (f.webkitRelativePath || '').split('/').slice(1, -1).join('/') }));
        list.sort((a, b) => FM.collator.compare(a.folder, b.folder) || FM.collator.compare(a.file.name, b.file.name));
        log('folder');
        addFiles(list);
      } catch (e) { toast(e.message, 'error'); }
    }
    root.querySelectorAll('[data-kit="files"]').forEach((b) => b.addEventListener('click', chooseFiles));
    root.querySelectorAll('[data-kit="folder"]').forEach((b) => { if (!o.multiple || (!FM.canDirectAccess && FM.isPhone())) b.hidden = true; /* phones cannot open a folder */ else b.addEventListener('click', chooseFolder); });
    root.querySelectorAll('[data-kit="clear"]').forEach((b) => b.addEventListener('click', () => { items.forEach(drop); items = []; showWork(); }));

    // Drop files or folders anywhere on the page.
    const hasFiles = (e) => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files');
    document.addEventListener('dragover', (e) => { if (hasFiles(e) && dragId === null) { e.preventDefault(); els.drop.classList.add('dragover'); } });
    document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) els.drop.classList.remove('dragover'); });
    document.addEventListener('drop', async (e) => {
      if (!hasFiles(e) || dragId !== null) return;
      e.preventDefault();
      els.drop.classList.remove('dragover');
      if (busy) return;
      const dt = e.dataTransfer;
      const canHandles = dt.items && dt.items.length && 'getAsFileSystemHandle' in DataTransferItem.prototype;
      if (canHandles) {
        const pending = [...dt.items].filter((i) => i.kind === 'file').map((i) => i.getAsFileSystemHandle().catch(() => null));
        const handles = (await Promise.all(pending)).filter(Boolean);
        const list = await listing(() => filesFromHandles(handles, acc.re));
        addFiles(list);
      } else addFiles([...dt.files].map((file) => ({ file })));
    });

    // Files handed over by another tool, or a folder dropped on the home page.
    (async () => {
      const handed = await takeFiles();
      if (handed && handed.length) { addFiles(handed); log('from-tool'); return; }
      FM.useDropped(async (handles) => addFiles(await filesFromHandles(handles, acc.re)));
    })();

    const api = {
      get items() { return items; },
      get outputs() { return outputs; },
      refresh: () => { render(); onChange(); },
      render, onChange, addFiles,
    };
    window.__kit = api;
    return api;
  }

  /**
   * Text drawn by the browser as a PNG, for writing on PDF pages in any language (Arabic is joined
   * and right-to-left). Returns { bytes, w, h } in pixels; draw it at w/scale x h/scale points.
   */
  async function textPng(text, { size = 40, color = '#000000', bold = false, scale = 4 } = {}) {
    const font = `${bold ? '700' : '400'} ${size * scale}px "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif`;
    try { await document.fonts.load(font, text); } catch { /* use what is there */ }
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    ctx.font = font;
    const mt = ctx.measureText(text);
    const w = Math.ceil(mt.width + size * scale * 0.2);
    const h = Math.ceil(size * scale * 1.35);
    c.width = Math.max(1, w); c.height = h;
    const ctx2 = c.getContext('2d');
    ctx2.font = font;
    ctx2.fillStyle = color;
    ctx2.textBaseline = 'middle';
    ctx2.direction = /[֐-ࣿ]/.test(text) ? 'rtl' : 'ltr';
    ctx2.textAlign = 'center';
    ctx2.fillText(text, w / 2, h / 2);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h, scale };
  }
  const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

  window.FMKit = { init, safeName, baseOf, extOf, yieldUI, zipOutputs, textPng, hexRgb, tellSkipped };
})();
