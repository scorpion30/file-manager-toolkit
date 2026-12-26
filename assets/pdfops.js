/* PDF operations shared by the tool pages (MuPDF). No page / DOM code here, so the same file
 * runs in the browser (window.PdfOps) and in Node for tests (globalThis.PdfOps).
 * Every function takes the mupdf module `m` as its first argument. */
(function (root) {
  'use strict';
  const P = {};

  // ---------- page numbers typed by people: "1-3, 5, 8-" ----------
  /** Returns 0-based page indexes, in the order typed, without duplicates. Empty = all pages. */
  P.parsePages = function (spec, count) {
    // People type words too: "all pages", "الكل", "pages 1-3", "2 to end", Arabic digits.
    const text = String(spec || '').trim().toLowerCase()
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .replace(/(?:^|\s)(?:pages?|pp?\.|pgs?\.?)\s*/g, ' ').replace(/(?:الصفحات|صفحات|صفحة|من)\s*/g, ' ')
      .replace(/\s+(?:and|&|و)\s*/g, ',').replace(/(?:last page|\bend\b|الأخيرة|الاخيرة|آخر|اخر)/g, 'last')
      .replace(/\s*(?:إلى|الى|لحد|حتى)\s*/g, '-').replace(/\s+(?:les|the|of|them|pages?)\b/g, '').trim();
    if (!text || (!/\d|last/.test(text) && /(?:^|\s)(?:all|every|everything|whole|entire|tout|tous|toutes|todo|todos|todas|tudo|semua|hepsi|tüm|tümü|tamamı|सभी|सब)(?:\s|$)|كل|جميع/.test(text))) return Array.from({ length: count }, (_, i) => i);
    const out = [];
    const seen = new Set();
    // "11-12-13-14" and "3 5 9" are lists of single pages, not one range.
    const parts = text.split(/[,،;]/).flatMap((x) => (/^\s*\d+(?:\s*[-–]\s*\d+){2,}\s*$|^\s*\d+(?:\s+\d+)+\s*$/.test(x) ? x.trim().split(/\s*[-–\s]\s*/) : [x]));
    for (let part of parts) {
      part = part.trim().toLowerCase();
      if (!part) continue;
      let a; let b;
      if (part === 'last') { a = b = count; } else {
        const mm = part.match(/^(\d+|last)?\s*(?:-|–|to)\s*(\d+|last)?$/) || part.match(/^(\d+)$/);
        if (!mm) throw new Error(`“${part}” is not a page or range.`);
        const num = (v, d) => (v === undefined ? d : v === 'last' ? count : Number(v));
        if (mm.length === 2 || mm[0] === mm[1]) { a = b = Number(mm[1]); } else { a = num(mm[1], 1); b = num(mm[2], count); }
      }
      if (a < 1 || b < 1 || a > count || b > count) throw new Error(`Pages go from 1 to ${count}: “${part}” is outside.`);
      const step = a <= b ? 1 : -1;
      for (let p = a; step > 0 ? p <= b : p >= b; p += step) {
        if (!seen.has(p)) { seen.add(p); out.push(p - 1); }
      }
    }
    if (!out.length) throw new Error('No pages selected.');
    return out;
  };

  // ---------- saving big files ----------
  /**
   * The PDF engine has 2 GB of memory in a browser, and saving needs room for the whole file about twice, so
   * folders of drawings over ~400 MB failed ("realloc (551620174 bytes) failed"). Here the big streams (pictures,
   * drawings) are taken out of the engine into Blobs as soon as they arrive, each leaving a 16-letter mark; the
   * small file that is left is saved, and the Blobs are put back at the marks with the file's index corrected.
   *   const big = P.bigSaver(m, doc); await big.take(); ... const blob = await big.save('garbage=2,compress');
   * take() can be called after each file is added. Not for a document that will be saved encrypted.
   */
  P.bigSaver = function (m, doc, { min = 100000 } = {}) {
    const blobs = [];
    let seen = 1;
    const deflate = async (bytes) => new Blob([await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()]);
    return {
      async take() {
        const n = doc.countObjects();
        for (; seen < n; seen++) {
          const o = doc.newIndirect(seen);
          try {
            if (!o.isStream()) continue;
            const len = o.get('Length');
            if (!len || !len.isNumber() || len.asNumber() < min) continue;
            const raw = o.readRawStream();
            const bytes = raw.asUint8Array().slice();
            raw.destroy();
            const filter = o.get('Filter');
            const plain = !filter || filter.isNull() || (filter.isArray() && !filter.length);
            const blob = plain ? await deflate(bytes) : new Blob([bytes]);
            if (plain) { o.delete('DecodeParms'); o.put('Filter', doc.newName('FlateDecode')); }
            const mark = new m.Buffer('FMTBIG' + String(blobs.length).padStart(10, '0'));
            o.writeRawStream(mark);
            mark.destroy();
            blobs.push(blob);
          } finally { o.destroy(); }
        }
      },
      async save(options) {
        const buf = doc.saveToBuffer(options);
        const b = buf.asUint8Array().slice();
        buf.destroy();
        const text = (from, to) => { let t = ''; for (let i = from; i < to; i++) t += String.fromCharCode(b[i]); return t; };
        const tail = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text(Math.max(0, b.length - 200), b.length));
        const at = tail ? Number(tail[1]) : -1;
        if (at < 0 || text(at, at + 4) !== 'xref') throw new Error('The PDF could not be saved.');
        // The index: one 20-letter line for each object.
        const rows = [];
        let p = at + 4;
        for (;;) {
          while (b[p] <= 32) p++;
          const head = /^(\d+) (\d+)\s*?\n/.exec(text(p, p + 40));
          if (!head) break;
          p += head[0].length;
          for (let i = 0; i < Number(head[2]); i++, p += 20) if (b[p + 17] === 110) rows.push({ p, off: Number(text(p, p + 10)) });
        }
        rows.sort((x, y) => x.off - y.off);
        // Each mark: the length written before it is corrected, and the Blob takes its place.
        const edits = [];
        let r = 0;
        for (let i = b.indexOf(70); i >= 0 && i < at; i = b.indexOf(70, i + 1)) {
          if (b[i + 1] !== 77 || b[i + 2] !== 84 || b[i + 3] !== 66) continue;
          const mark = /^FMTBIG(\d{10})\s*endstream/.exec(text(i, i + 30));
          if (!mark) continue;
          while (r + 1 < rows.length && rows[r + 1].off < i) r++;
          const dict = text(rows[r].off, i);
          const len = /\/Length 16(?!\d)/.exec(dict);
          const blob = blobs[Number(mark[1])];
          if (!len || !blob) throw new Error('The PDF could not be saved.');
          edits.push({ at: rows[r].off + len.index + 8, cut: 2, put: String(blob.size), size: String(blob.size).length });
          edits.push({ at: i, cut: 16, put: blob, size: blob.size });
        }
        let by = 0; let e = 0;
        for (const row of rows) {
          while (e < edits.length && edits[e].at < row.off) { by += edits[e].size - edits[e].cut; e++; }
          const t = String(row.off + by).padStart(10, '0');
          for (let i = 0; i < 10; i++) b[row.p + i] = t.charCodeAt(i);
        }
        const parts = []; let from = 0; let grown = 0;
        for (const x of edits) { parts.push(b.subarray(from, x.at), x.put); from = x.at + x.cut; grown += x.size - x.cut; }
        const end = b.length - tail[0].length;
        parts.push(b.subarray(from, end), `startxref\n${at + grown}\n%%EOF\n`);
        return new Blob(parts, { type: 'application/pdf' });
      },
    };
  };

  // ---------- drawing on top of (or under) a page ----------
  /**
   * The page as people see it: W x H, origin bottom-left, y up, rotation already applied.
   * M turns those coordinates into the page's own PDF coordinates (for a "cm" operator).
   */
  P.pageSpace = function (m, page) {
    const b = page.getBounds();
    const W = b[2] - b[0];
    const H = b[3] - b[1];
    const flip = [1, 0, 0, -1, b[0], b[3]];
    const M = m.Matrix.concat(flip, m.Matrix.invert(page.getTransform()));
    return { W, H, M };
  };

  const num = (v) => (Math.abs(v) < 1e-6 ? '0' : String(Math.round(v * 10000) / 10000));
  P.num = num;

  /** Adds a resource (Font / XObject / ExtGState) to the page itself and returns its name. */
  P.addResource = function (doc, pageObj, kind, ref) {
    let res = pageObj.get('Resources');
    if (!res || res.isNull()) {
      const inherited = pageObj.getInheritable('Resources');
      res = doc.newDictionary();
      if (inherited && !inherited.isNull()) inherited.forEach((v, k) => res.put(k, v));
      pageObj.put('Resources', res);
    }
    let dict = res.get(kind);
    if (!dict || dict.isNull()) { dict = doc.newDictionary(); res.put(kind, dict); }
    let i = 1;
    while (!dict.get('FMT' + i).isNull()) i++;
    const name = 'FMT' + i;
    dict.put(name, ref);
    return name;
  };

  /**
   * Appends PDF operators drawn in the page's visual space (see pageSpace).
   * under = true puts them below the existing content (a background stamp).
   */
  const isMark = (o) => { try { return o.isStream() && o.readStream().asString() === 'q\n'; } catch { return false; } };
  P.appendContent = function (m, doc, page, ops, { under = false } = {}) {
    const pageObj = page.getObject();
    const { M } = P.pageSpace(m, page);
    const body = `q ${M.map(num).join(' ')} cm\n${ops}\nQ\n`;
    const old = pageObj.get('Contents');
    const arr = doc.newArray();
    const push = (o) => { if (o.isArray()) o.forEach((x) => arr.push(x)); else arr.push(o); };
    if (under) {
      arr.push(doc.addStream(body, {}));
      if (old && !old.isNull()) push(old);
    } else if (old && old.isArray() && old.length > 1 && isMark(old.get(0))) {
      // the old content is already wrapped in q / Q by an earlier stamp: just add this one
      old.forEach((x) => arr.push(x));
      arr.push(doc.addStream(body, {}));
    } else {
      arr.push(doc.addStream('q\n', {}));
      if (old && !old.isNull()) push(old);
      arr.push(doc.addStream('Q\n' + body, {}));
    }
    pageObj.put('Contents', arr);
  };

  // ---------- text with the built-in Helvetica (Latin letters, digits, common symbols) ----------
  P.isLatin = (s) => /^[\x20-\x7e]*$/.test(s);
  P.pdfStr = (s) => '(' + String(s).replace(/[\\()]/g, (c) => '\\' + c) + ')';
  const fonts = new WeakMap();
  P.helvetica = function (m, doc, bold = false) {
    let f = fonts.get(doc);
    if (!f) { f = {}; fonts.set(doc, f); }
    const key = bold ? 'b' : 'r';
    if (!f[key]) {
      const font = new m.Font(bold ? 'Helvetica-Bold' : 'Helvetica');
      f[key] = { font, ref: doc.addSimpleFont(font) };
    }
    return f[key];
  };
  P.textWidth = function (font, text, size) {
    let w = 0;
    for (const ch of text) w += font.advanceGlyph(font.encodeCharacter(ch.codePointAt(0)), 0);
    return w * size;
  };
  P.opacityState = function (doc, alpha) {
    return doc.addObject({ Type: doc.newName('ExtGState'), ca: alpha, CA: alpha });
  };
  const rgb = (c) => c.map((v) => num(v)).join(' ');

  /**
   * Draws one line of Latin text. x, y = anchor in visual space; align: 'left' | 'center' | 'right'
   * around x; angle in degrees, counter-clockwise, around the anchor.
   */
  P.drawText = function (m, doc, page, { text, x, y, size = 12, color = [0, 0, 0], align = 'left', angle = 0, opacity = 1, bold = false, under = false, background = null, middle = false }) {
    const pageObj = page.getObject();
    const { font, ref } = P.helvetica(m, doc, bold);
    const fname = P.addResource(doc, pageObj, 'Font', ref);
    const w = P.textWidth(font, text, size);
    const dx = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
    const dy = middle ? -size * 0.36 : 0;
    const r = (angle * Math.PI) / 180;
    const c = Math.cos(r); const s = Math.sin(r);
    let ops = '';
    if (opacity < 1) ops += `/${P.addResource(doc, pageObj, 'ExtGState', P.opacityState(doc, opacity))} gs\n`;
    ops += `${num(c)} ${num(s)} ${num(-s)} ${num(c)} ${num(x)} ${num(y)} cm\n`;
    if (background) ops += `${rgb(background)} rg ${num(dx - size * 0.3)} ${num(-size * 0.28)} ${num(w + size * 0.6)} ${num(size * 1.12)} re f\n`;
    ops += `BT /${fname} ${num(size)} Tf ${rgb(color)} rg ${num(dx)} ${num(dy)} Td ${P.pdfStr(text)} Tj ET`;
    P.appendContent(m, doc, page, ops, { under });
    return w;
  };

  /** Draws an image XObject (ref from doc.addImage) with its lower-left corner at x, y. */
  P.drawImage = function (m, doc, page, imgRef, { x, y, w, h, angle = 0, opacity = 1, under = false, cx = null, cy = null }) {
    const pageObj = page.getObject();
    const name = P.addResource(doc, pageObj, 'XObject', imgRef);
    let ops = '';
    if (opacity < 1) ops += `/${P.addResource(doc, pageObj, 'ExtGState', P.opacityState(doc, opacity))} gs\n`;
    if (angle) {
      // rotate around the image centre (or cx, cy)
      const r = (angle * Math.PI) / 180;
      const c = Math.cos(r); const s = Math.sin(r);
      const ox = cx == null ? x + w / 2 : cx;
      const oy = cy == null ? y + h / 2 : cy;
      ops += `1 0 0 1 ${num(ox)} ${num(oy)} cm ${num(c)} ${num(s)} ${num(-s)} ${num(c)} 0 0 cm 1 0 0 1 ${num(-ox)} ${num(-oy)} cm\n`;
    }
    ops += `${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /${name} Do`;
    P.appendContent(m, doc, page, ops, { under });
  };

  // ---------- page rotation ----------
  P.getRotation = (page) => {
    const r = page.getObject().getInheritable('Rotate');
    return r && !r.isNull() ? ((r.asNumber() % 360) + 360) % 360 : 0;
  };
  P.setRotation = (page, deg) => { page.getObject().put('Rotate', ((deg % 360) + 360) % 360); };

  // ---------- rendering ----------
  /** mode: 'color' | 'gray' | 'bw'. Returns a Pixmap at `dpi` (white background unless alpha). */
  P.render = function (m, page, dpi, mode = 'color', alpha = false) {
    const s = dpi / 72;
    const cs = mode === 'color' ? m.ColorSpace.DeviceRGB : m.ColorSpace.DeviceGray;
    const pix = page.toPixmap(m.Matrix.scale(s, s), cs, alpha, true);
    if (mode === 'bw') {
      const px = pix.getPixels();
      const n = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
      for (let i = 0; i < px.length; i += n) px[i] = px[i] < 160 ? 0 : 255;
    }
    pix.setResolution(Math.round(dpi), Math.round(dpi));
    return pix;
  };

  /** Draws an Image into a new w x h pixmap on white. */
  P.imagePixmap = function (m, img, w, h, gray = false) {
    const pix = new m.Pixmap(gray ? m.ColorSpace.DeviceGray : m.ColorSpace.DeviceRGB, [0, 0, w, h], false);
    pix.clear(255);
    const dev = new m.DrawDevice(m.Matrix.identity, pix);
    dev.fillImage(img, [w, 0, 0, h, 0, 0], 1);
    dev.close();
    return pix;
  };

  // ---------- compression: re-save big images as smaller JPEGs ----------
  /** Largest page side (in points) each image object is drawn on, by object number. */
  function imageUse(doc) {
    const use = new Map();
    let maxSide = 0;
    const visit = (res, side, depth, seen) => {
      if (!res || res.isNull() || depth > 4) return;
      const xo = res.get('XObject');
      if (!xo || xo.isNull()) return;
      xo.forEach((ref) => {
        if (!ref.isIndirect()) return;
        const n = ref.asIndirect();
        const o = ref;
        const sub = o.get('Subtype');
        if (sub.isName() && sub.asName() === 'Image') use.set(n, Math.max(use.get(n) || 0, side));
        else if (sub.isName() && sub.asName() === 'Form' && !seen.has(n)) { seen.add(n); visit(o.get('Resources'), side, depth + 1, seen); }
      });
    };
    const count = doc.countPages();
    for (let i = 0; i < count; i++) {
      const page = doc.loadPage(i);
      const b = page.getBounds();
      const side = Math.max(b[2] - b[0], b[3] - b[1]);
      maxSide = Math.max(maxSide, side);
      visit(page.getObject().getInheritable('Resources'), side, 0, new Set());
    }
    return { use, maxSide: maxSide || 842 };
  }

  /**
   * Re-encodes images larger than `dpi` (judged against the page they are drawn on) as JPEG at
   * `quality`, optionally in grey. Keeps the old image when the new one is not smaller.
   * onProgress(done, total) is called per image. Returns { images, replaced }.
   */
  P.compressImages = async function (m, doc, { dpi = 150, quality = 70, gray = false, onProgress = null, yieldEvery = null } = {}) {
    const { use, maxSide } = imageUse(doc);
    const nums = [];
    for (let i = 1; i < doc.countObjects(); i++) {
      const o = doc.newIndirect(i);
      let ok = false;
      try { ok = o.isStream() && o.get('Subtype').isName() && o.get('Subtype').asName() === 'Image'; } catch { ok = false; }
      if (ok) nums.push(i);
    }
    let replaced = 0;
    for (const [k, n] of nums.entries()) {
      if (onProgress) onProgress(k, nums.length);
      if (yieldEvery) await yieldEvery();
      const ref = doc.newIndirect(n);
      const o = ref;
      try {
        if (o.get('ImageMask').isBoolean() && o.get('ImageMask').asBoolean()) continue;
        const mask = o.get('Mask');
        if (mask && mask.isArray()) continue;
        const bpc = o.get('BitsPerComponent');
        if (bpc.isNumber() && bpc.asNumber() === 1) continue; // line-art scans: JPEG would make them bigger and blurry
        const w0 = o.get('Width').asNumber();
        const h0 = o.get('Height').asNumber();
        if (w0 * h0 < 64 * 64) continue;
        const side = use.get(n) || maxSide;
        const maxPx = Math.max(16, Math.round((side / 72) * dpi));
        const scale = Math.min(1, maxPx / Math.max(w0, h0));
        const w = Math.max(1, Math.round(w0 * scale));
        const h = Math.max(1, Math.round(h0 * scale));
        const img = doc.loadImage(ref);
        const cs = img.getColorSpace();
        const isGray = gray || (cs && cs.isGray && cs.isGray());
        const pix = P.imagePixmap(m, img, w, h, isGray);
        const jpg = pix.asJPEG(quality, false);
        const oldLen = o.readRawStream().length;
        if (jpg.length >= oldLen * 0.92 && scale === 1 && !gray) continue;
        if (jpg.length >= oldLen) continue;
        o.writeRawStream(jpg);
        o.put('Filter', doc.newName('DCTDecode'));
        o.delete('DecodeParms');
        o.delete('Decode');
        o.put('Width', w);
        o.put('Height', h);
        o.put('BitsPerComponent', 8);
        o.put('ColorSpace', doc.newName(isGray ? 'DeviceGray' : 'DeviceRGB'));
        replaced++;
      } catch { /* leave this image as it is */ }
    }
    if (onProgress) onProgress(nums.length, nums.length);
    return { images: nums.length, replaced };
  };

  // ---------- vector drawings ----------
  // CAD programs write every coordinate with five or six decimals (a hundred-thousandth of a point),
  // which makes a drawing sheet tens of MB. Only the coordinates of lines and shapes are shortened;
  // text, scales and colours keep every digit. 2 decimals is 1/100 of a point (0.0035 mm on paper).
  const PATH_OPS = new Set(['m', 'l', 'c', 'v', 'y', 're']);
  const isWs = (b) => b === 32 || b === 10 || b === 13 || b === 9 || b === 12 || b === 0;
  const isDelim = (b) => b === 40 || b === 41 || b === 60 || b === 62 || b === 91 || b === 93 || b === 123 || b === 125 || b === 47 || b === 37;
  const isNumStart = (b) => (b >= 48 && b <= 57) || b === 45 || b === 43 || b === 46;

  /** Rewrites one decoded content stream. Returns a new Uint8Array (never longer than the input). */
  P.slimContent = function (u, decimals) {
    const n = u.length;
    const out = new Uint8Array(n);
    const f = 10 ** decimals;
    let o = 0; let emit = 0; let i = 0;
    let nums = []; let bad = false;
    const copy = (to) => { out.set(u.subarray(emit, to), o); o += to - emit; emit = to; };
    while (i < n) {
      const b = u[i];
      if (isWs(b)) { i++; continue; }
      if (b === 37) { while (i < n && u[i] !== 10 && u[i] !== 13) i++; continue; } // comment
      if (b === 40) { // (string)
        let depth = 0;
        for (; i < n; i++) {
          const c = u[i];
          if (c === 92) { i++; continue; }
          if (c === 40) depth++;
          else if (c === 41 && --depth === 0) { i++; break; }
        }
        bad = true; continue;
      }
      if (b === 60) { if (u[i + 1] === 60) { i += 2; bad = true; continue; } while (i < n && u[i] !== 62) i++; i++; bad = true; continue; }
      if (b === 62) { i += u[i + 1] === 62 ? 2 : 1; continue; }
      if (b === 91 || b === 93 || b === 123 || b === 125) { i++; bad = true; continue; }
      if (b === 47) { i++; while (i < n && !isWs(u[i]) && !isDelim(u[i])) i++; bad = true; continue; }
      const s = i;
      while (i < n && !isWs(u[i]) && !isDelim(u[i])) i++;
      if (isNumStart(b)) { nums.push(s, i); continue; }
      // An operator.
      const len = i - s;
      let op = '';
      if (len <= 3) for (let k = s; k < i; k++) op += String.fromCharCode(u[k]);
      if (op === 'BI') {
        // Inline image: its data is binary and ends at "EI" between white space.
        let k = i;
        while (k < n - 1 && !(u[k] === 73 && u[k + 1] === 68 && isWs(u[k - 1]) && (k + 2 >= n || isWs(u[k + 2])))) k++;
        k += 3;
        while (k < n - 2 && !(isWs(u[k - 1]) && u[k] === 69 && u[k + 1] === 73 && (k + 2 >= n || isWs(u[k + 2])))) k++;
        i = k + 2; nums = []; bad = false; continue;
      }
      if (!bad && nums.length && PATH_OPS.has(op)) {
        for (let k = 0; k < nums.length; k += 2) {
          const a = nums[k]; const z = nums[k + 1];
          let str = '';
          for (let q = a; q < z; q++) str += String.fromCharCode(u[q]);
          const v = Number(str);
          if (!Number.isFinite(v)) continue;
          const r = String(Math.round(v * f) / f);
          if (r.length >= z - a || r.includes('e')) continue;
          copy(a);
          for (let q = 0; q < r.length; q++) out[o++] = r.charCodeAt(q);
          emit = z;
        }
      }
      nums = []; bad = false;
    }
    copy(n);
    return out.subarray(0, o);
  };

  async function deflate(bytes) {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    w.write(bytes); w.close();
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  /** Content streams of the pages and of the drawings they reuse (form XObjects). */
  function contentStreams(doc) {
    const nums = new Set();
    const add = (ref) => { if (ref && ref.isIndirect && ref.isIndirect()) nums.add(ref.asIndirect()); };
    const count = doc.countPages();
    for (let p = 0; p < count; p++) {
      const c = doc.findPage(p).get('Contents');
      if (c.isArray()) for (let k = 0; k < c.length; k++) add(c.get(k)); else add(c);
    }
    let scale = 1;
    for (let i = 1; i < doc.countObjects(); i++) {
      const o = doc.newIndirect(i);
      try {
        if (!o.isStream()) continue;
        const sub = o.get('Subtype');
        if (!(sub.isName() && sub.asName() === 'Form')) continue;
        nums.add(i);
        const mx = o.get('Matrix');
        if (mx.isArray()) for (let k = 0; k < 4; k++) scale = Math.max(scale, Math.abs(mx.get(k).asNumber()));
      } catch { /* not a drawing */ }
    }
    return { nums: [...nums], scale };
  }

  /**
   * Shortens the coordinates of vector drawings to `decimals` places. Drawings that are scaled up
   * (a "cm" or form matrix above 1) keep more places, so nothing moves by more than 1/10^decimals pt.
   */
  P.slimVectors = async function (m, doc, { decimals = 2, onProgress = null, yieldEvery = null } = {}) {
    const { nums, scale: formScale } = contentStreams(doc);
    let saved = 0;
    const done = [];
    // First pass: the largest scale used, so a scaled-up drawing keeps enough places.
    let scale = formScale;
    const cm = /(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+-?[\d.]+\s+-?[\d.]+\s+cm\b/g;
    const data = [];
    for (const [k, n] of nums.entries()) {
      if (onProgress) onProgress(k, nums.length * 2);
      if (yieldEvery) await yieldEvery();
      const o = doc.newIndirect(n);
      let raw; let dec;
      try { raw = o.readRawStream().length; dec = o.readStream().asUint8Array(); } catch { continue; }
      if (dec.length < 20000) continue;
      // Only the start of a big stream is turned into text to look for scales: that is where they are set.
      const head = new TextDecoder('latin1').decode(dec.subarray(0, Math.min(dec.length, 2e6)));
      for (const mm of head.matchAll(cm)) for (let q = 1; q <= 4; q++) scale = Math.max(scale, Math.abs(Number(mm[q])) || 0);
      data.push({ n, raw });
    }
    const places = Math.min(6, decimals + (scale > 1 ? Math.ceil(Math.log10(scale)) : 0));
    for (const [k, { n, raw }] of data.entries()) {
      if (onProgress) onProgress(nums.length + (k * nums.length) / Math.max(1, data.length), nums.length * 2);
      if (yieldEvery) await yieldEvery();
      const o = doc.newIndirect(n);
      const slim = P.slimContent(o.readStream().asUint8Array(), places);
      const z = await deflate(slim);
      if (z.length >= raw * 0.97) continue;
      o.writeRawStream(z);
      o.put('Filter', doc.newName('FlateDecode'));
      o.delete('DecodeParms');
      saved += raw - z.length;
      done.push(n);
    }
    if (onProgress) onProgress(1, 1);
    return { streams: done.length, saved, places };
  };

  P.SAVE = 'garbage=4,compress,compress-fonts,compress-images,objstms';

  // ---------- bookmarks ----------
  /** items: [{title, page (0-based), children: [...]}] written as the document outline. */
  P.writeOutline = function (m, doc, items) {
    const it = doc.outlineIterator();
    const uri = (p) => doc.formatLinkURI({ chapter: 0, page: p, type: 'Fit', x: 0, y: 0, width: 0, height: 0, zoom: 0 });
    const add = (list) => {
      for (const item of list) {
        it.insert({ title: item.title, uri: uri(item.page), open: false });
        if (item.children && item.children.length) {
          it.prev();
          if (it.down() !== 0) { /* fresh child list */ }
          add(item.children);
          it.up();
          it.next();
        }
      }
    };
    add(items);
  };

  root.PdfOps = P;
})(typeof window !== 'undefined' ? window : globalThis);
