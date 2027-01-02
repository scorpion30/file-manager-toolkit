/* Protect PDF: password (AES-256 / AES-128) and permissions, or removal of hidden data, for many files at once. */
(() => {
  'use strict';
  const { $, esc } = FM;
  const val = (name) => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
  const cleaning = () => val('job') === 'clean';

  /** PDF permission flags (the /P value) from the ticked boxes. */
  function permissions() {
    let p = 0xFFFFF0C0 | 512; // reserved bits + accessibility (screen readers) always allowed
    if ($('pPrint').checked) p |= 4 | 2048;
    if ($('pCopy').checked) p |= 16;
    if ($('pEdit').checked) p |= 8 | 1024;
    if ($('pAnnot').checked) p |= 32 | 256;
    return p | 0;
  }
  const randomPw = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('');
  // mupdf's option string is comma separated: a password cannot contain a comma.
  const clean = (pw) => pw.replace(/,/g, '');

  // ---------- hidden data ----------
  const some = (o) => o && !o.isNull();
  const name = (o) => (some(o) && o.isName() ? o.asName() : '');
  const text = (o) => (some(o) && o.isString() ? o.asString().trim() : '');
  // Part of the page or of a form, not a comment somebody wrote.
  const NOT_COMMENTS = new Set(['Link', 'Widget', 'FileAttachment', 'PrinterMark', 'TrapNet', 'Watermark', 'Screen', 'Movie', 'Sound', '3D', 'RichMedia', 'Redact', '']);

  /** A JPEG without its camera data (place, date, device), notes and edit history. Colour profiles stay. null = nothing to take out. */
  function cleanJpeg(b) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
    const keep = [b.subarray(0, 2)];
    let i = 2; let found = false;
    while (i + 4 <= b.length && b[i] === 0xFF) {
      const k = b[i + 1];
      if (k === 0xFF) { i++; continue; }
      if (k === 0xDA || k === 0xD9) break; // the picture itself starts
      const end = i + 2 + (b[i + 2] << 8 | b[i + 3]);
      if (end > b.length || end < i + 4) return null;
      if (k === 0xE1 || k === 0xED || k === 0xFE) found = true; else keep.push(b.subarray(i, end));
      i = end;
    }
    if (!found) return null;
    keep.push(b.subarray(i));
    const out = new Uint8Array(keep.reduce((s, x) => s + x.length, 0));
    let at = 0;
    for (const x of keep) { out.set(x, at); at += x.length; }
    return out;
  }

  /** Counts what a PDF holds besides its pages. With `take`, also takes out the ticked kinds. */
  async function hidden(doc, take, rest) {
    const r = { values: {}, info: 0, photos: 0, files: 0, notes: 0, versions: 0, layers: 0, signed: 0 };
    const trailer = doc.getTrailer(); const root = trailer.get('Root');
    const info = trailer.get('Info');
    if (some(info) && info.isDictionary()) {
      info.forEach((v, k) => { if (text(v)) { r.info++; if (/^(Author|Creator|Title|Company)$/.test(k)) r.values[k] = text(v); } });
    }
    try { r.versions = Math.max(0, doc.countVersions() - 1); } catch { /* not told */ }
    const off = root.get('OCProperties', 'D', 'OFF');
    if (some(off) && off.isArray()) r.layers = off.length;

    const direct = (o) => some(o) && !o.isIndirect() && some(o.get('EF'));
    const empty = (o) => { const keys = []; o.forEach((v, k) => keys.push(k)); keys.forEach((k) => o.delete(k)); };
    // The first edit makes a new trailer (pdf with a cross-reference stream): a delete on the one read before it is lost.
    if (take && take.info && some(info)) { if (info.isDictionary()) empty(info.resolve()); root.delete('Metadata'); doc.getTrailer().delete('Info'); }
    for (let p = 0, n = doc.countPages(); p < n; p++) {
      if (p % 50 === 49) await rest();
      const page = doc.findPage(p); const list = page.get('Annots');
      if (!some(list) || !list.isArray()) continue;
      const stay = doc.newArray(); const gone = [];
      for (let i = 0; i < list.length; i++) {
        const ref = list.get(i); const a = ref.resolve();
        if (!a.isDictionary()) { stay.push(ref); continue; }
        const kind = name(a.get('Subtype'));
        const file = kind === 'FileAttachment'; if (file && direct(a.get('FS'))) r.files++;
        const note = !NOT_COMMENTS.has(kind);
        if (note && kind !== 'Popup') r.notes++;
        if (take && ((file && take.files) || (note && take.notes))) { gone.push(a); continue; }
        if ((note || file) && (text(a.get('T')) || text(a.get('M')) || text(a.get('CreationDate')))) {
          r.info++;
          if (text(a.get('T'))) r.values.Comments = text(a.get('T'));
          if (take && take.info) for (const k of ['T', 'M', 'CreationDate']) a.delete(k);
        }
        stay.push(ref);
      }
      // Emptied as well as unlisted: a tagged PDF still points at them from its structure.
      if (gone.length) { page.put('Annots', stay); gone.forEach(empty); }
    }

    const names = root.get('Names');
    if (some(names)) {
      const leaf = (node, depth) => { // files written inside the list itself; the others are counted below
        const pairs = node.get('Names'); const kids = node.get('Kids');
        if (some(pairs)) for (let i = 1; i < pairs.length; i += 2) if (direct(pairs.get(i))) r.files++;
        if (some(kids) && depth < 20) for (let i = 0; i < kids.length; i++) leaf(kids.get(i), depth + 1);
      };
      if (some(names.get('EmbeddedFiles'))) leaf(names.get('EmbeddedFiles'), 0);
    }
    if (take && take.files) {
      if (some(names)) names.delete('EmbeddedFiles');
      root.delete('Collection');
    }
    const objects = doc.countObjects();
    for (let i = 1; i < objects; i++) {
      if (i % 3000 === 0) await rest();
      let o;
      try { o = doc.newIndirect(i).resolve(); } catch { continue; }
      if (!some(o) || !o.isDictionary()) continue;
      if (some(o.get('EF'))) { r.files++; if (take && take.files) { o.delete('EF'); o.delete('Desc'); } }
      if (take && take.files && some(o.get('AF'))) o.delete('AF');
      if (name(o.get('FT')) === 'Sig' && some(o.get('V'))) r.signed++;
      let private_ = false;
      for (const k of ['Metadata', 'PieceInfo']) if (some(o.get(k))) { private_ = true; if (take && take.info) o.delete(k); }
      if (private_) r.info++;
      if (take && take.info) { o.delete('LastModified'); o.delete('Thumb'); }
      if (name(o.get('Subtype')) !== 'Image') continue;
      const f = o.get('Filter'); const kind = name(f) || (some(f) && f.isArray() && f.length === 1 ? name(f.get(0)) : '');
      if (kind !== 'DCTDecode') continue;
      const ref = doc.newIndirect(i);
      if (!ref.isStream()) continue;
      const buf = ref.readRawStream();
      try {
        const jpg = cleanJpeg(buf.asUint8Array().slice());
        if (jpg) { r.photos++; if (take && take.info) ref.writeRawStream(jpg); }
      } finally { buf.destroy(); }
    }
    return r;
  }

  const LABELS = { Author: 'Author', Creator: 'Program', Title: 'Title', Company: 'Company', Comments: 'Comment author' };
  const row = (label, value) => `<li><span>${label}</span>${value != null ? ` <b translate="no">${esc(String(value))}</b>` : ''}</li>`;
  function listOf(all, keep) {
    const sum = (k) => all.reduce((s, r) => s + r[k], 0);
    const rows = [];
    if (keep.info) {
      for (const [k, label] of Object.entries(LABELS)) {
        const v = [...new Set(all.map((r) => r.values[k]).filter(Boolean))];
        if (v.length) rows.push(row(label, v.slice(0, 3).map((x) => (x.length > 60 ? x.slice(0, 60) + '…' : x)).join(' · ') + (v.length > 3 ? ` +${v.length - 3}` : '')));
      }
      if (sum('info') && !rows.length) rows.push(row('Dates and program details'));
      if (sum('photos')) rows.push(row('Photos with camera data or notes', sum('photos')));
    }
    if (keep.files && sum('files')) rows.push(row('Attached files', sum('files')));
    if (keep.notes && sum('notes')) rows.push(row('Comments and markups', sum('notes')));
    if (keep.versions && sum('versions')) rows.push(row('Older versions', sum('versions')));
    return rows.join('');
  }
  const warnings = (all) => [
    all.some((r) => r.layers) && 'Some layers are switched off. What is on them stays in the file.',
    all.some((r) => r.signed) && 'A digital signature here will stop being valid.',
  ].filter(Boolean).map((w) => `<p class="hint">⚠ <span>${w}</span></p>`).join('');

  // What is found is shown before anything is removed. Very long lists and very big files are not read twice.
  const MANY = 30; const BIG = 60e6;
  const seen = new WeakMap();
  async function look(items, stale) {
    const box = $('cleanFound');
    if (!cleaning()) return '';
    const now = items.filter((it) => it.file.size < BIG).slice(0, MANY);
    if (now.some((it) => !seen.has(it.file))) box.innerHTML = '<p class="hint">Looking for hidden data…</p>';
    for (const it of now) {
      if (seen.has(it.file)) continue;
      let doc = null;
      try { doc = await FM.openPdf(it.file); seen.set(it.file, await hidden(doc, null, FMKit.yieldUI)); } catch { seen.set(it.file, null); } finally { if (doc) doc.destroy(); }
      await FMKit.yieldUI();
      if (stale()) return '';
    }
    const all = now.map((it) => seen.get(it.file)).filter(Boolean);
    const rows = listOf(all, { info: 1, files: 1, notes: 1, versions: 1 });
    box.innerHTML = `<span class="opt-label">Found in these files</span>${rows ? `<ul class="found">${rows}</ul>` : '<p class="hint">Nothing hidden was found.</p>'}${warnings(all)}${now.length < items.length ? '<p class="hint">Only some of the files were checked here. All of them are cleaned.</p>' : ''}`;
    return '';
  }

  let removed = []; let left = [];
  async function runClean(items, ui) {
    const take = { info: $('cInfo').checked, files: $('cFiles').checked, notes: $('cNotes').checked, versions: true };
    const out = []; removed = []; left = [];
    const m = await FM.mupdf();
    for (const [k, it] of items.entries()) {
      ui.progress(k, items.length, it.file.name);
      await ui.yield();
      let doc = await FM.openPdf(it.file); let bytes; let had;
      try {
        had = await hidden(doc, take, ui.yield);
        bytes = doc.saveToBuffer('garbage=1,compress,objstms').asUint8Array().slice();
      } finally { doc.destroy(); }
      // The new file is opened and searched again: nothing is called clean without a look.
      doc = new m.PDFDocument(bytes);
      let after;
      try { after = await hidden(doc, null, ui.yield); } finally { doc.destroy(); }
      if ((take.info && (after.info || after.photos)) || (take.files && after.files) || (take.notes && after.notes) || after.versions) throw new Error('Some hidden data could not be removed from a file. Nothing was saved.');
      removed.push(had); left.push(after);
      const any = (take.info && (had.info || had.photos)) || (take.files && had.files) || (take.notes && had.notes) || had.versions;
      out.push({ name: FMKit.safeName(FMKit.baseOf(it.file.name) + '-clean.pdf'), bytes, type: 'application/pdf', folder: it.folder, note: any ? 'cleaned' : 'nothing hidden was found', noteKind: 'good' });
    }
    removed.take = take;
    ui.progress(1, 1);
    return out;
  }

  async function runLock(items, ui) {
    await FM.mupdf();
    const pw = $('pw1').value;
    const owner = $('pwOwner').value || randomPw();
    const opts = `encrypt=${val('enc')},user-password=${clean(pw)},owner-password=${clean(owner)},permissions=${permissions()},garbage=1,compress`;
    const out = [];
    for (const [k, it] of items.entries()) {
      ui.progress(k, items.length, it.file.name);
      await ui.yield();
      const doc = await FM.openPdf(it.file);
      const bytes = doc.saveToBuffer(opts).asUint8Array().slice();
      out.push({ name: FMKit.safeName(FMKit.baseOf(it.file.name) + '-protected.pdf'), bytes, type: 'application/pdf', folder: it.folder });
    }
    ui.progress(1, 1);
    return out;
  }

  const paint = () => {
    $('cleanOpts').hidden = !cleaning();
    $('lockOpts').hidden = cleaning();
    $('kitRun').textContent = cleaning() ? 'Remove hidden data' : 'Protect PDF';
  };
  // protect.html#clean opens on the second job.
  if (location.hash === '#clean') document.querySelector('input[name="job"][value="clean"]').checked = true;

  FMKit.init({
    key: 'protect', accept: 'pdf', runLabel: 'Protect PDF', makes: null, busyTitle: 'Working…',
    run: (items, ui) => (cleaning() ? runClean(items, ui) : runLock(items, ui)),
    zipName: () => (cleaning() ? 'clean' : 'protected'),
    onOptions: paint,
    estimate: look,
    validate() {
      if (cleaning()) return $('cInfo').checked || $('cFiles').checked || $('cNotes').checked ? true : 'Tick what to remove.';
      const a = $('pw1').value;
      if (!a) return 'Type a password.';
      if (a.includes(',')) return 'The password cannot contain a comma (,).';
      if (a !== $('pw2').value) return 'The two passwords are not the same.';
      if ($('pwOwner').value.includes(',')) return 'The owner password cannot contain a comma (,).';
      return true;
    },
    doneText: () => (cleaning() ? 'The pages look the same. The new files were checked again after cleaning.' : 'Keep the password safe: it cannot be recovered.'),
    preview(outputs, box) {
      if (!cleaning()) return;
      const t = removed.take; const rows = listOf(removed, t);
      const still = listOf(left, { info: !t.info, files: !t.files, notes: !t.notes });
      box.innerHTML = `<div class="clean-report">${rows ? `<div><b>Removed</b><ul class="found">${rows}</ul></div>` : ''}${still ? `<div><b>Still in the file</b><ul class="found">${still}</ul></div>` : ''}${warnings(left.map((r, i) => ({ layers: r.layers, signed: removed[i].signed })))}</div>`;
    },
  });
  paint();
  $('showPw').addEventListener('change', (e) => {
    ['pw1', 'pw2', 'pwOwner'].forEach((id) => { $(id).type = e.target.checked ? 'text' : 'password'; });
  });
})();
