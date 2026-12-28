/* Reads the text inside drawn areas of a PDF page: real PDF text first, OCR (Tesseract)
 * when an area has no text layer. Shared by PDF to Excel and Rename from Title Block. */
(() => {
  'use strict';
  // Same character set as the desktop app: digits, A-Z without O and Q, dash, underscore.
  const CODE_WHITELIST = '0123456789ABCDEFGHIJKLMNPRSTUVWXYZ-_';
  const MAX_OCR_PIXELS = 40e6;
  // Box names that hold a code (drawing number, revision): OCR 'auto' reads them as codes only.
  const CODE_LABEL = /\b(no|nr|num|number|code|rev|revision|sheet|dwg|ref)\b|#|رقم/i;

  /** Renders one area at the OCR DPI and returns a black/white canvas (Otsu threshold). */
  function renderArea(m, page, pageRect, dpi) {
    let scale = dpi / 72;
    const [x0, y0, x1, y1] = pageRect;
    const area = (x1 - x0) * (y1 - y0) * scale * scale;
    if (area > MAX_OCR_PIXELS) scale *= Math.sqrt(MAX_OCR_PIXELS / area);
    const bbox = [Math.floor(x0 * scale), Math.floor(y0 * scale), Math.ceil(x1 * scale), Math.ceil(y1 * scale)];
    const pix = new m.Pixmap(m.ColorSpace.DeviceGray, bbox, false);
    pix.clear(255);
    // The pixmap's bbox already selects the area; the page is scaled once, by run().
    const dev = new m.DrawDevice(m.Matrix.identity, pix);
    page.run(dev, m.Matrix.scale(scale, scale));
    dev.close();
    const w = pix.getWidth();
    const h = pix.getHeight();
    const gray = pix.getPixels();
    const stride = pix.getStride();

    const hist = new Array(256).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) hist[gray[y * stride + x]]++;
    const total = w * h;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, threshold = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) ** 2;
      if (between > best) { best = between; threshold = i; }
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = gray[y * stride + x] > threshold ? 255 : 0;
        const j = (y * w + x) * 4;
        img.data[j] = img.data[j + 1] = img.data[j + 2] = v;
        img.data[j + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    pix.destroy?.();
    canvas.pageMap = { scale, x: bbox[0], y: bbox[1] }; // canvas pixel → page: (px + x) / scale
    return canvas;
  }

  let worker = null;
  let workerKey = '';

  async function ocrWorker(lang, mode, onLoading) {
    const key = lang + '|' + mode;
    if (worker && workerKey === key) return worker;
    if (worker) await worker.terminate();
    if (onLoading) onLoading(lang);
    const Tesseract = await FM.tesseract();
    worker = await Tesseract.createWorker(lang, 1);
    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      tessedit_char_whitelist: mode === 'codes' ? CODE_WHITELIST : '',
      preserve_interword_spaces: '1',
    });
    workerKey = key;
    return worker;
  }

  /** Normalises extracted text the way the desktop app did. */
  function clean(text, { upper = true, dedupe = true } = {}) {
    let t = String(text ?? '')
      .replace(/[‐-—]/g, '-')
      .replace(/ /g, ' ')
      .replace(/[​-‍﻿]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (upper) t = t.toUpperCase();
    if (dedupe) t = FM.removeDuplicateWords(t);
    return t;
  }

  /**
   * Reads every area on one page of a PDF file.
   * opts: {pageIndex, lang, dpi, mode, upper, dedupe, onOcrLoading}
   * Returns {values: string[], ocr: boolean[], pages}.
   */
  async function readAreas(file, rects, opts) {
    const doc = await FM.openPdf(file);
    try {
      const count = doc.countPages();
      if (opts.pageIndex >= count) throw new Error(`has only ${count} page(s)`);
      return { ...(await readPage(doc.loadPage(opts.pageIndex), rects, opts)), pages: count };
    } finally {
      doc.destroy?.(); // a set of hundreds of drawings must not stay in memory
    }
  }

  // ---------- anchors: the label printed next to each box ----------
  // Sheets in one set do not always share a layout: on some the title block sits elsewhere.
  // Each box remembers the label just above it on the page it was drawn on ("DRAWING TITLE:",
  // "REVISION NO."); on a page where that label is found somewhere else, the box moves with it.
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9؀-ۿ]/g, '');

  /** Text runs (lines split at wide gaps) with their boxes in page units. */
  function textRuns(chars, rect) {
    const runs = [];
    for (const line of PdfView.linesInRect(chars, rect)) {
      let run = null;
      for (const ch of line) {
        if (run && (ch.along - ch.width / 2) - run.end > (ch.size || 10) * 2) run = null;
        if (!run) { run = { text: '', x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, end: 0 }; runs.push(run); }
        run.text += ch.c;
        run.x0 = Math.min(run.x0, ch.x0); run.y0 = Math.min(run.y0, ch.y0);
        run.x1 = Math.max(run.x1, ch.x1); run.y1 = Math.max(run.y1, ch.y1);
        run.end = ch.along + ch.width / 2;
        run.size = Math.max(run.size || 0, ch.size || 0);
      }
    }
    return runs.filter((r) => /[A-Z؀-ۿ]/i.test(r.text) && norm(r.text).length >= 2);
  }

  /** Finds the label above each box on the page the boxes were drawn on: [{key, x, y} | null]. */
  async function learnAnchors(page, rects, opts) {
    const m = await FM.mupdf();
    const chars = PdfView.pageChars(page);
    const [, , pw, ph] = page.getBounds();
    const anchors = [];
    for (const r of rects) {
      const [x0, y0, x1, y1] = PdfView.toPageRect(page, r);
      const h = y1 - y0;
      const strip = [Math.max(0, x0 - (x1 - x0) * 0.3), Math.max(0, y0 - Math.max(h * 1.5, 18)), Math.min(pw, x1), Math.min(ph, y0 + h * 0.35)];
      let runs = textRuns(chars, strip);
      if (!runs.length && opts.ocr !== false) {
        try {
          const w = await ocrWorker(opts.lang, 'text', opts.onOcrLoading);
          const canvas = renderArea(m, page, strip, opts.dpi);
          const { data } = await w.recognize(canvas, {}, { blocks: true });
          const k = canvas.pageMap;
          runs = (data.blocks || []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines)
            .filter((l) => l.confidence > 50 && norm(l.text).length >= 2)
            .map((l) => ({ text: l.text.trim(), x0: (l.bbox.x0 + k.x) / k.scale, y1: (l.bbox.y1 + k.y) / k.scale }));
        } catch { runs = []; }
      }
      // the label is the run sitting lowest above the top of the box (or, failing that, just inside it)
      const lowest = (list) => list.sort((p, q) => q.y1 - p.y1)[0];
      const label = lowest(runs.filter((l) => l.y1 <= y0 + 3)) || lowest(runs.filter((l) => l.y1 <= y0 + h * 0.35));
      anchors.push(label && norm(label.text).length >= 4 ? { key: norm(label.text), x: label.x0, y: label.y1 } : null);
    }
    return anchors;
  }

  /** How far a label moved on this page, or null when it is not there (or too far to trust). */
  function shiftFor(runs, a, page) {
    const [, , pw, ph] = page.getBounds();
    let best = null;
    for (const run of runs) {
      const k = norm(run.text);
      if (!k.startsWith(a.key) && !(a.key.startsWith(k) && k.length >= a.key.length * 0.8)) continue;
      const dx = run.x0 - a.x, dy = run.y1 - a.y;
      const d = Math.hypot(dx, dy);
      if (!best || d < best.d) best = { d, dx, dy };
    }
    return best && best.d < Math.hypot(pw, ph) * 0.25 ? best : null;
  }

  /**
   * Reads every area on an already open page. opts.anchors (from learnAnchors) moves a box
   * with its label. Returns {values, ocr, moved, labelOnly}: labelOnly marks a box that only
   * caught (part of) its own label, which is reported as not read.
   */
  async function readPage(page, rects, opts) {
    const m = await FM.mupdf();
    const chars = PdfView.pageChars(page);
    const runs = opts.anchors && opts.anchors.some(Boolean) && chars.length ? textRuns(chars, page.getBounds()) : [];
    const values = [];
    const ocr = [];
    const moved = [];
    const labelOnly = [];
    for (const [i, r] of rects.entries()) {
      let pageRect = PdfView.toPageRect(page, r);
      const a = opts.anchors && opts.anchors[i];
      const s = a && runs.length ? shiftFor(runs, a, page) : null;
      if (s && s.d > 2) pageRect = [pageRect[0] + s.dx, pageRect[1] + s.dy, pageRect[2] + s.dx, pageRect[3] + s.dy];
      let text = clean(PdfView.textInRect(chars, pageRect), opts);
      let usedOcr = false;
      if (!text && opts.ocr !== false) {
        const mode = opts.mode === 'auto' ? (CODE_LABEL.test((opts.labels || [])[i] || '') ? 'codes' : 'any') : opts.mode;
        const w = await ocrWorker(opts.lang, mode, opts.onOcrLoading);
        const { data } = await w.recognize(renderArea(m, page, pageRect, opts.dpi));
        text = clean(data.text, opts);
        usedOcr = true;
      }
      const onlyLabel = !!(a && norm(text).length >= 2 && a.key.includes(norm(text)));
      values.push(onlyLabel ? '' : text);
      ocr.push(usedOcr);
      moved.push(!!(s && s.d > 2));
      labelOnly.push(onlyLabel);
    }
    return { values, ocr, moved, labelOnly };
  }

  /**
   * A column name for a box just drawn. First the label printed with it: to its left on the
   * same line ("Date   6/1/2023", even inside the box) or just above it in smaller letters
   * ("DRAWING TITLE:"). Failing that, a name from what the box holds (a sheet code → Drawing No,
   * a date → Date, a long text → Title). Real PDF text only, no OCR.
   * Returns {name, inside} or null; inside = the label is inside the box (strip it from values).
   */
  function guessLabel(page, r) {
    const chars = PdfView.pageChars(page);
    if (!chars.length) return null;
    const [, , pw, ph] = page.getBounds();
    const [x0, y0, x1, y1] = PdfView.toPageRect(page, r);
    const w = x1 - x0, h = y1 - y0;
    const isLabel = (t) => /[A-Za-z؀-ۿ]{2}/.test(t) && !/\d/.test(t) && t.trim().length <= 32 && t.trim().split(/\s+/).length <= 4;
    // horizontal text only (a rotated "NOT FOR CONSTRUCTION" stamp is not a label), values kept even with no letters
    const flat = chars.filter((c) => Math.abs(c.dir[1]) < 0.2 && c.dir[0] > 0);
    const runsIn = (rect) => {
      const out = [];
      for (const line of PdfView.linesInRect(flat, rect)) {
        let run = null;
        for (const ch of line) {
          if (run && (ch.along - ch.width / 2) - run.end > (ch.size || 10) * 2) run = null;
          if (!run) { run = { text: '', x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, end: 0, size: 0 }; out.push(run); }
          run.text += ch.c;
          run.x0 = Math.min(run.x0, ch.x0); run.y0 = Math.min(run.y0, ch.y0);
          run.x1 = Math.max(run.x1, ch.x1); run.y1 = Math.max(run.y1, ch.y1);
          run.end = ch.along + ch.width / 2;
          run.size = Math.max(run.size, ch.size || 0);
        }
      }
      return out.filter((l) => l.text.trim());
    };
    const inBox = runsIn([x0, y0, x1, y1]);
    const valueSize = Math.max(0, ...inBox.map((l) => l.size || 0));
    // runs of the rows around the box, wide enough that a label is never cut in half
    const around = runsIn([Math.max(0, x0 - w), Math.max(0, y0 - Math.max(h, 30)), Math.min(pw, x1 + w * 0.2), Math.min(ph, y1)]);
    const midY = (l) => (l.y0 + l.y1) / 2;
    const sameLine = (a, b) => Math.abs(midY(a) - midY(b)) < Math.max(a.y1 - a.y0, b.y1 - b.y0) * 0.6;

    let pick = null, inside = false;
    // 1. label at the left of a value inside the box
    const lineIn = inBox.filter((l) => inBox.some((o) => o !== l && sameLine(o, l) && o.x0 > l.x1));
    const leftIn = lineIn.filter((l) => isLabel(l.text)).sort((a, b) => a.x0 - b.x0)[0];
    if (leftIn) { pick = leftIn; inside = true; }
    // 2. label just left of the box, on the line of its value
    if (!pick && inBox.length) {
      const v = inBox[0];
      pick = around.filter((l) => l.x1 <= x0 + 2 && sameLine(l, v) && isLabel(l.text) && x0 - l.x1 < w).sort((a, b) => b.x1 - a.x1)[0] || null;
    }
    // 3. smaller label just above, that is not itself the label of a "Label  value" row
    if (!pick) {
      // it starts at the box's left edge or is centred over it
      pick = around.filter((l) => l.y1 <= y0 + 2 && y0 - l.y1 < Math.max(h, valueSize * 2) &&
        (Math.abs(l.x0 - x0) < w * 0.35 || Math.abs((l.x0 + l.x1) / 2 - (x0 + x1) / 2) < w * 0.25) &&
        isLabel(l.text) && (!valueSize || l.size <= valueSize * 0.8) &&
        // alone on its line, and nothing between it and the box
        !around.some((o) => o !== l && sameLine(o, l)) &&
        !around.some((o) => o !== l && o.y0 >= l.y1 - 1 && o.y1 <= y0 + 2 && o.x1 > x0 && o.x0 < x1)).sort((a, b) => b.y1 - a.y1)[0] || null;
    }
    if (pick) {
      const name = pick.text.replace(/[:.\s]+$/, '').replace(/\s+/g, ' ').trim();
      if (norm(name).length >= 2) return { name: titleCase(name), inside };
    }
    // 4. no label: name it from what it holds
    const value = PdfView.textInRect(chars, [x0, y0, x1, y1]).replace(/\s+/g, ' ').trim();
    if (!value) return null;
    if (/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/.test(value)) return { name: 'Date', inside: false };
    if (/^1\s*:\s*\d+|^\d+\/\d+"?\s*=/.test(value)) return { name: 'Scale', inside: false };
    if (/^[A-Z]{0,2}\d{0,2}$/i.test(value.replace(/\s/g, '')) && value.length <= 3) return { name: 'Rev', inside: false };
    if (/^[A-Z0-9][A-Z0-9._-]{1,24}$/i.test(value) && /\d/.test(value)) return { name: 'Drawing No', inside: false };
    if (value.split(' ').length >= 2 && /[A-Za-z؀-ۿ]{3}/.test(value)) return { name: 'Title', inside: false };
    return null;
  }

  /**
   * Looks for the drawing number, title and revision on a page with real text and
   * returns boxes for them as page fractions: { no, title, rev } (each may be null).
   * With the file's name, first the code on the sheet that the name repeats.
   * Then by their labels ("DRAWING NO.", "DRAWING TITLE", "REV"), then, for the
   * number only, by the biggest code-like text (A-101, P-AR-0012) in the bottom-right.
   */
  function findTitleBlock(page, fileName = '') {
    const chars = PdfView.pageChars(page);
    if (!chars.length) return { no: null, title: null, rev: null };
    const [, , pw, ph] = page.getBounds();
    const flat = chars.filter((c) => Math.abs(c.dir[1]) < 0.2 && c.dir[0] > 0);
    const runs = [];
    for (const line of PdfView.linesInRect(flat, [0, 0, pw, ph])) {
      let run = null;
      for (const ch of line) {
        // a new run at a wide gap, or where the text size jumps (a big sheet number next to a small label)
        const sz = ch.size || 10;
        if (run && ((ch.along - ch.width / 2) - run.end > Math.min(sz, run.last || sz) * 1.5 ||
          Math.max(sz, run.last || sz) > Math.min(sz, run.last || sz) * 1.6)) run = null;
        if (!run) { run = { text: '', x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, end: 0, size: 0 }; runs.push(run); }
        run.text += ch.c;
        (run.xs = run.xs || []).push(ch.x0);
        run.x0 = Math.min(run.x0, ch.x0); run.y0 = Math.min(run.y0, ch.y0);
        run.x1 = Math.max(run.x1, ch.x1); run.y1 = Math.max(run.y1, ch.y1);
        run.end = ch.along + ch.width / 2;
        run.size = Math.max(run.size, ch.size || 0);
        run.last = sz;
      }
    }
    for (const r of runs) {
      // the last number of a scale bar touching the label next to it: "10Drawing No."
      const glued = r.text.match(/^(\s*\d+\s*)(?=(?:DRAWING|DWG|SHEET|DRG)\b)/i);
      if (glued) { r.text = r.text.slice(glued[1].length); r.x0 = r.xs[glued[1].length] ?? r.x0; }
      r.t = r.text.replace(/\s+/g, ' ').trim();
    }
    const all = runs.filter((r) => r.t);
    const midY = (r) => (r.y0 + r.y1) / 2;
    const sameLine = (a, b) => Math.abs(midY(a) - midY(b)) < Math.max(a.y1 - a.y0, b.y1 - b.y0) * 0.6;
    const isDate = (t) => /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/.test(t);
    const isScale = (t) => /^(scale\s*)?1\s*:\s*\d+|^\d+\/\d+"?\s*=/i.test(t);
    const isCode = (t) => {
      // spaces around the separators are fine ("PRJ - AR - 101"), and one after a short prefix ("A 101"), not words
      const s = t.trim().replace(/\s*([-_./])\s*/g, '$1');
      if (/\s/.test(s) && !/^[A-Z]{1,4} \d+[A-Z]?$/i.test(s)) return false;
      const v = s.replace(/\s+/g, '');
      return v.length >= 3 && v.length <= 40 && /\d/.test(v) && /^[A-Z0-9]+([-_./][A-Z0-9]+)*$/i.test(v) &&
        /[A-Z]/i.test(v) && !isDate(t) && !isScale(t);
    };
    const NO = /^(DRAWING|DWG|SHEET|DRG)\.?\s*(NO|NUMBER|NUM|#)\.?\s*:?$|^رقم\s*(اللوحة|الرسم)/i;
    const TITLE = /^((DRAWING|DWG|SHEET)\s*)?TITLE\s*:?$|^عنوان\s*(اللوحة|الرسم)/i;
    const REV = /^REV(ISION)?\.?\s*(NO\.?)?\s*:?$|^المراجعة/i;
    // the value under a label (or on its line to the right)
    const valueOf = (label, ok) => {
      const lh = label.y1 - label.y0;
      const right = all.filter((r) => r !== label && sameLine(r, label) && r.x0 > label.x1 && r.x0 - label.x1 < lh * 12 && ok(r.t))
        .sort((a, b) => a.x0 - b.x0)[0];
      const below = all.filter((r) => r !== label && r.y0 >= label.y1 - 1 && r.y0 - label.y1 < Math.max(lh * 5, 40) &&
        r.x0 < label.x1 + lh && r.x1 > label.x0 - lh && Math.abs(r.x0 - label.x0) < Math.max(lh * 8, 60) && ok(r.t))
        .sort((a, b) => a.y0 - b.y0 || Math.abs(a.x0 - label.x0) - Math.abs(b.x0 - label.x0))[0];
      return below || right || null;
    };
    const lastOf = (re) => all.filter((r) => re.test(r.t)).sort((a, b) => (b.y0 + b.x0 * 0.2) - (a.y0 + a.x0 * 0.2));
    // a box around a value, wider to the right for longer values on other sheets, never into the next value
    const boxOf = (v, label, extraLines = [], wide = false) => {
      const parts = [v, ...extraLines];
      let x0 = Math.min(...parts.map((r) => r.x0)), y0 = Math.min(...parts.map((r) => r.y0));
      let x1 = Math.max(...parts.map((r) => r.x1)), y1 = Math.max(...parts.map((r) => r.y1));
      const h = v.y1 - v.y0, pad = Math.max(2, Math.min(h * 0.15, 6));
      // the next text to the right that shares any height with the value
      const next = all.filter((r) => !parts.includes(r) && r.x0 >= x1 - 1 &&
        parts.some((p) => Math.min(r.y1, p.y1) - Math.max(r.y0, p.y0) > Math.min(r.y1 - r.y0, p.y1 - p.y0) * 0.3)).sort((a, b) => a.x0 - b.x0)[0];
      const limit = next ? next.x0 - 1 : pw - 4;
      let grow = x1 + Math.max((x1 - x0) * 0.4, h * 1.5);
      if (wide && !next) {
        // titles differ in length from sheet to sheet: reach the right of the title block's column
        const col = all.filter((r) => r.x0 > x0 - h * 2 && Math.abs(midY(r) - midY(v)) < h * 8);
        grow = Math.max(grow, ...col.map((r) => r.x1 + h));
      }
      const vx0 = x0;
      x1 = Math.min(limit, grow);
      x0 = Math.max(0, Math.min(x0, label ? label.x0 : x0) - pad);
      y0 = Math.max(0, y0 - pad); y1 = Math.min(ph, y1 + pad);
      if (wide) {
        // a longer title elsewhere in the set starts further left when it is centred, and runs onto more lines:
        // take the free space around it, up to the nearest other text
        const others = all.filter((r) => !parts.includes(r));
        const left = others.filter((r) => r.x1 <= vx0 && r.y1 > y0 && r.y0 < y1).map((r) => r.x1 + 1);
        x0 = Math.max(0, Math.min(x0, Math.max(x0 - h * 1.5, ...left)));
        const over = (r) => r.x1 > x0 && r.x0 < x1;
        const under = others.filter((r) => over(r) && r.y0 >= y1 - pad).map((r) => r.y0 - 1);
        y1 = Math.max(y1, Math.min(ph, y1 + h * 2.6, ...under));
        const above = others.filter((r) => over(r) && r.y1 <= y0 + pad).map((r) => r.y1 + 1);
        y0 = Math.min(y0, Math.max(0, y0 - h * 1.3, ...above));
      }
      return { x1: x0 / pw, y1: y0 / ph, x2: x1 / pw, y2: y1 / ph };
    };

    let no = null, title = null, rev = null, noRun = null;
    // The file is usually named after the drawing: the longest code on the sheet that is part of the name.
    const flatName = norm(fileName.replace(/\.[^.]*$/, ''));
    if (flatName.length >= 3) {
      const hit = all.filter((r) => (isCode(r.t) || /^\d{4,}$/.test(r.t)) && norm(r.t).length >= 3 && flatName.includes(norm(r.t)) && !(/^[A-Z]{0,2}\d{1,2}$/i.test(r.t) && norm(r.t) !== flatName))
        .sort((a, b) => norm(b.t).length - norm(a.t).length || (b.y0 / ph + b.x0 / pw) - (a.y0 / ph + a.x0 / pw))[0];
      // half the name at least, or its end: "14001" of "PRJ-AR-14001"
      if (hit && (norm(hit.t).length >= flatName.length * 0.5 || new RegExp(norm(hit.t) + '([A-Z]?\\d{0,2})$').test(flatName))) {
        noRun = hit; no = { ...boxOf(hit, null), label: 'Drawing No' };
      }
    }
    if (!no) for (const l of lastOf(NO)) {
      const v = valueOf(l, isCode);
      if (v) { noRun = v; no = { ...boxOf(v, l), label: 'Drawing No' }; break; }
    }
    if (!no) {
      // biggest code-like text in the bottom-right part of the sheet
      // not the value of another field ("Project Number 7765328-33-A", "PLOT NO." above it)
      const OTHER = /PROJECT|JOB|PLOT|SECTOR|DATE|SCALE|FILE|CONTRACT|PERMIT|ZONE|CLIENT|TEL|FAX|P\.?O\.?\s*BOX/i;
      const otherField = (r) => {
        const h = r.y1 - r.y0;
        return all.some((o) => o !== r && OTHER.test(o.t) && !NO.test(o.t) && (
          (sameLine(o, r) && o.x1 <= r.x0 + 1 && r.x0 - o.x1 < Math.max(h * 6, 40)) ||
          (o.y1 <= r.y0 + 1 && r.y0 - o.y1 < Math.max(h * 2, 20) && o.x0 < r.x1 && o.x1 > r.x0)));
      };
      const cand = all.filter((r) => r.x0 > pw * 0.45 && r.y0 > ph * 0.5 && isCode(r.t) && !otherField(r) &&
        !/^([CPR]\d{2}|A[0-4])$/i.test(r.t)) // a revision (C00, P01) or the paper size
        .sort((a, b) => b.size - a.size || b.y0 - a.y0)[0];
      if (cand) { noRun = cand; no = { ...boxOf(cand, null), label: 'Drawing No' }; }
    }
    const isTitle = (t) => /[A-Za-z؀-ۿ]{3}/.test(t) && !NO.test(t) && !REV.test(t) && !TITLE.test(t) && !isDate(t) && !isScale(t) && t.length <= 80;
    for (const l of lastOf(TITLE)) {
      const v = valueOf(l, isTitle);
      if (!v) continue;
      // a title often runs onto a second line of the same size
      const more = [];
      let prev = v;
      for (;;) {
        const n = all.find((r) => r !== prev && !more.includes(r) && r.y0 >= prev.y1 - 1 && r.y0 - prev.y1 < (prev.y1 - prev.y0) * 0.8 &&
          (Math.abs(r.x0 - v.x0) < (v.y1 - v.y0) * 2 || Math.abs((r.x0 + r.x1) / 2 - (v.x0 + v.x1) / 2) < (v.y1 - v.y0) * 2) && Math.abs(r.size - v.size) < 1.5 && isTitle(r.t));
        if (!n || more.length >= 2) break;
        more.push(n); prev = n;
      }
      title = { ...boxOf(v, l, more, true), label: 'Title' };
      break;
    }
    const isRev = (t) => /^[A-Z]?\d{0,2}$/i.test(t.replace(/\s/g, '')) && t.replace(/\s/g, '').length >= 1 && t.replace(/\s/g, '').length <= 3;
    for (const l of lastOf(REV)) {
      const v = valueOf(l, isRev);
      if (v && v !== noRun) { rev = { ...boxOf(v, l), label: 'Revision' }; break; }
    }
    return { no, title, rev };
  }

  /** "DRAWING TITLE" → "Drawing Title"; mixed case and Arabic stay as they are. */
  function titleCase(t) {
    if (t !== t.toUpperCase()) return t;
    return t.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (m0, a, b) => a + b.toUpperCase());
  }

  /** Removes a label that was caught inside a box from the front of its value. */
  function stripLabel(value, label) {
    if (!value || !label) return value;
    const words = label.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp('^\\s*' + words.join('[\\s._-]*') + '\\s*[:.#-]?\\s*', 'i');
    const out = value.replace(re, '');
    return out || value;
  }

  window.PdfRead = { readAreas, readPage, learnAnchors, clean, guessLabel, stripLabel, findTitleBlock };
})();
