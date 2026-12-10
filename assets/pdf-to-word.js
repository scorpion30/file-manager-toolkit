/* PDF to Word: turns PDF pages into an editable .docx. Pages with real text are read directly;
 * scanned pages are read with Tesseract (Arabic, English and more). Arabic paragraphs are written
 * right-to-left, so they open the right way round in Word. Nothing is uploaded. */
(() => {
  'use strict';
  const P = window.PdfOps;
  const { $ } = FM;
  const val = (name) => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
  const langs = () => [...document.querySelectorAll('input[name="lang"]:checked')].map((x) => x.value);

  function pagesIn(spec, count) {
    if (!spec.trim()) return [...Array(count).keys()];
    try { return P.parsePages(spec, count); } catch (e) {
      if (/outside/.test(e.message)) return P.parsePages(spec, 100000).filter((i) => i < count);
      throw e;
    }
  }

  // ---------------------------------------------------------------- text helpers
  const RTL_CHARS = /[֐-ࣿיִ-﷿ﹰ-﻿]/g;
  const LTR_CHARS = /[A-Za-zÀ-ɏ]/g;
  const isRtl = (s) => (s.match(RTL_CHARS) || []).length > (s.match(LTR_CHARS) || []).length;
  // Arabic presentation forms = text stored in visual order (shaped glyphs, right to left already laid out).
  const PRES_FORMS = /[ﭐ-﷿ﹰ-﻿]/;

  /** A line of PDF text stored as shaped Arabic glyphs in visual order → normal Arabic in reading order. */
  function fixVisualArabic(s) {
    if (!PRES_FORMS.test(s)) return s;
    const norm = s.normalize('NFKC');
    // Reverse the whole line, then turn runs of Latin letters and digits back the right way.
    const rev = [...norm].reverse().join('');
    return rev.replace(/[A-Za-z0-9À-ɏ@#%&+\-=/.,:;'"()[\]{}<>_ ]*[A-Za-z0-9À-ɏ][A-Za-z0-9À-ɏ@#%&+\-=/.,:;'"_]*/g,
      (run) => [...run].reverse().join(''));
  }

  // Bidi control marks (Tesseract wraps Latin words in Arabic lines with them) and control characters.
  const clean = (s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
  const MARKS = /[ً-ٰٟۖ-ۭ]/;

  /** Sorts the letters of a right-to-left line by their position, then turns Latin and number runs back. */
  function rtlLine(chars) {
    // Many PDFs (browsers, Word) already store Arabic in reading order. Sorting those by position breaks
    // ligatures such as لا, whose second letter has no width (الاسم came out as السام), so they are kept.
    const ar = chars.filter((c) => /[\u0621-\u064A]/.test(c.c) && c.x1 - c.x0 > 0.3);
    let dec = 0;
    for (let k = 1; k < ar.length; k++) if (ar[k].x0 <= ar[k - 1].x0 + 0.5) dec++;
    if (ar.length >= 4 && dec / (ar.length - 1) >= 0.7) {
      // A line can be stored as several pieces, each in reading order (words, numbers): a new piece starts
      // where a letter does not sit next to the one before it. The pieces then go right to left.
      const pieces = [];
      let cur = []; let last = null;
      for (const c of chars) {
        if (last && c.c.trim() && c.x1 - c.x0 > 0.3) {
          const tol = Math.max(1.5, (c.size || 10) * 0.5);
          const near = Math.abs(c.x1 - last.x0) <= tol || Math.abs(c.x0 - last.x1) <= tol;
          if (!near) { pieces.push(cur); cur = []; }
        }
        cur.push(c);
        if (c.x1 - c.x0 > 0.3) last = c;
      }
      if (cur.length) pieces.push(cur);
      const right = (p) => Math.max(...p.map((c) => c.x1));
      let text = pieces.sort((p, q) => right(q) - right(p)).map((p) => p.map((c) => c.c).join('')).join(' ');
      // Some PDFs store the brackets as drawn (mirrored) in right-to-left lines: ]7[ instead of [7].
      if (/^[^()[\]{}]*[)\]}]/.test(text)) text = text.replace(/[()[\]{}]/g, (b) => ({ '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{' })[b]);
      return text;
    }
    const s = chars.slice().sort((a, b) => b.x1 - a.x1 || a.i - b.i).map((c) => c.c).join('');
    return s.replace(/[A-Za-z0-9À-ɏ][A-Za-z0-9À-ɏ@#%&+\-=/.,:_' ]*[A-Za-z0-9À-ɏ]|[A-Za-z0-9À-ɏ]/g,
      (run) => [...run].reverse().join(''));
  }

  /** Signs that an Arabic text layer is damaged (common in PDFs from browsers and design programs):
   *  lam-alef stored backwards, marks split off their letter, shaped glyphs, numbers glued to words. */
  function looksBroken(text) {
    if (PRES_FORMS.test(text)) return true;
    const bad = (text.match(/(^|\s)ا[أإآ]ل|\s[ً-ٟ]|[ء-ي][0-9]|[0-9][ء-ي]/g) || []).length;
    return bad >= 2;
  }

  /** Signs that a text layer in any language gives wrong words: fonts without a proper letter map come
   *  out as "?" boxes, private-use codes or strings of symbols instead of words. */
  function textBroken(text) {
    if (isRtl(text)) return looksBroken(text);
    // Dot leaders in a table of contents (.....) and blank form lines (____) are not broken text.
    const s = text.replace(/(?:[.\-_·…•] ?){3,}/g, '').replace(/\s/g, '');
    if (s.length < 40) return false;
    const odd = (s.match(/[�-\u0000-\u001F]/g) || []).length;
    if (odd / s.length > 0.03) return true;
    // Text whose "letters" are mostly symbols: !"#$%&'()*+ ... is what a font with no letter map gives.
    const sym = (s.match(/[!-/:-@[-`{-~]/g) || []).length;
    // Tables of numbers (12.5%, 1,250.00) are full of symbols too, so pages with many digits do not count.
    const digits = (s.match(/[0-9]/g) || []).length;
    if (sym / s.length > 0.3 && digits / s.length < 0.15) return true;
    // Latin words with no vowel at all, again and again, are letters mapped to the wrong codes.
    const words = text.match(/[A-Za-z]{4,}/g) || [];
    if (words.length >= 20) {
      const novowel = words.filter((w) => !/[aeiouyAEIOUY]/.test(w)).length;
      if (novowel / words.length > 0.35) return true;
    }
    return false;
  }

  /** Share of the page covered by pictures. A scan with a stamp, a page number or a typed line on top
   *  has a small text layer but is still mostly a picture, so it must be read with OCR. */
  function imageCover(page, m) {
    const pb = page.getBounds();
    const pw = pb[2] - pb[0]; const ph = pb[3] - pb[1];
    let area = 0; let shown = 0; let hidden = 0;
    try {
      const dev = new m.Device({
        fillText() { shown++; },
        strokeText() { shown++; },
        // Invisible text (render mode 3) is what OCR programs put over a scanned picture.
        ignoreText() { hidden++; },
        fillImage(image, ctm) {
          const [a, b, c, d, e, f] = ctm;
          const xs = [e, a + e, c + e, a + c + e]; const ys = [f, b + f, d + f, b + d + f];
          const x0 = Math.max(pb[0], Math.min(...xs)); const x1 = Math.min(pb[2], Math.max(...xs));
          const y0 = Math.max(pb[1], Math.min(...ys)); const y1 = Math.min(pb[3], Math.max(...ys));
          if (x1 > x0 && y1 > y0) area = Math.max(area, (x1 - x0) * (y1 - y0));
        },
      });
      page.run(dev, m.Matrix.identity);
      dev.close();
    } catch { return 0; }
    page.__hiddenText = hidden > shown;
    return area / Math.max(1, pw * ph);
  }

  // ---------------------------------------------------------------- reading a page
  /** Text of some letters of one line: right-to-left lines are sorted by position, shaped Arabic fixed. */
  function textOf(chars) {
    const raw = chars.map((c) => c.c).join('');
    return clean(fixVisualArabic(isRtl(raw) ? rtlLine(chars) : raw)).replace(new RegExp(` (${MARKS.source})`, 'g'), '$1');
  }

  /** Pages that have a real text layer: lines rebuilt letter by letter, so Arabic comes out in order.
   *  Tables come out as tables: ruled ones from the lines drawn in the PDF, others from text in columns. */
  function readTextLayer(page, m, opts = {}) {
    const st = page.toStructuredText('preserve-whitespace');
    const lines = [];
    let cur = null; let i = 0;
    st.walk({
      beginLine(bbox) { cur = { bbox, chars: [], size: 0, bold: true }; },
      onChar(c, origin, font, size, quad) {
        const x0 = Math.min(quad[0], quad[6]); const x1 = Math.max(quad[2], quad[4]);
        const name = (font && font.getName && font.getName()) || '';
        const bold = !!((font && font.isBold && font.isBold()) || /bold|black|heavy/i.test(name));
        cur.chars.push({ c, x0, x1, i: i++, size, bold });
        if (c.trim()) {
          cur.size = Math.max(cur.size, size);
          if (!bold) cur.bold = false;
        }
      },
      endLine() { if (cur && cur.chars.length) lines.push(cur); cur = null; },
    });
    const grids = m ? findGrids(page, m) : [];
    const items = [];
    const free = [];
    // Pictures go in as images; their labels are already in the picture, so those lines are left out.
    const pics = m && opts.pictures !== false ? findPictures(page, m, grids, lines) : [];
    const inPic = new Set(pics.flatMap((p) => p.inside));
    for (const p of pics) { try { items.push(cutPicture(page, m, p)); } catch { /* a picture that cannot be drawn is skipped */ } }
    for (const ln of lines) {
      if (inPic.has(ln)) continue;
      const [x0, y0, x1, y1] = ln.bbox;
      const yc = (y0 + y1) / 2;
      const g = grids.find((t) => yc > t.y0 && yc < t.y1 && x1 > t.x0 && x0 < t.x1);
      if (g) { g.lines.push(ln); continue; }
      // A wide gap inside a line usually separates two cells or two columns. Parts that end up in no table
      // are put back together as the whole line (below).
      for (const part of splitAtGaps(ln.chars)) {
        const text = textOf(part);
        if (!text) continue;
        const size = Math.max(...part.map((c) => (c.c.trim() ? c.size : 0))) || (y1 - y0) * 0.8;
        free.push({ text, x0: Math.min(...part.map((c) => c.x0)), x1: Math.max(...part.map((c) => c.x1)), y0, y1, size,
          bold: part.every((c) => !c.c.trim() || c.bold), ln });
      }
    }
    for (const g of grids) { const t = gridTable(g); if (t) items.push(t); else free.push(...g.lines.map(lineItem).filter(Boolean)); }
    // On a scan with a hidden OCR layer, text that lines up is usually stamps and specks, not a table.
    const rest = m && imageCover(page, m) > 0.6 && page.__hiddenText ? free : findAligned(free, items);
    const whole = [];
    const seen = new Set();
    for (const r of rest) {
      if (!r.ln) { whole.push(r); continue; }
      if (seen.has(r.ln)) continue;
      seen.add(r.ln);
      const parts = rest.filter((x) => x.ln === r.ln);
      const all = free.filter((x) => x.ln === r.ln);
      if (parts.length === all.length && all.length > 1) { const li = lineItem(r.ln); if (li) whole.push(li); } else whole.push(...parts);
    }
    return [...items, ...groupLines(whole)];
  }

  function lineItem(ln) {
    const text = textOf(ln.chars);
    if (!text) return null;
    const [x0, y0, x1, y1] = ln.bbox;
    return { text, x0, x1, y0, y1, size: ln.size || (y1 - y0) * 0.8, bold: ln.bold };
  }

  /** Splits the letters of a line where the space between two letters is wider than three letters. */
  function splitAtGaps(chars) {
    const ink = chars.filter((c) => c.c.trim());
    if (ink.length < 2) return [chars];
    const sorted = chars.slice().sort((a, b) => a.x0 - b.x0);
    const size = ink.reduce((s, c) => s + c.size, 0) / ink.length || 10;
    const parts = [[]];
    let lastX = null;
    for (const c of sorted) {
      if (c.c.trim()) {
        if (lastX != null && c.x0 - lastX > size * 1.6) parts.push([]);
        lastX = c.x1;
      }
      parts[parts.length - 1].push(c);
    }
    // Back to reading order inside each part.
    return parts.filter((p) => p.some((c) => c.c.trim())).map((p) => p.sort((a, b) => a.i - b.i));
  }

  /** Ruled tables: the horizontal and vertical lines drawn on the page, joined into grids. */
  /** Pictures on a typed page: photos (images) and drawings (charts, logos, diagrams made of shapes).
   *  Each one is cut out of the page as an image, labels included, so it can go into Word where it sits.
   *  Full-page scans are not pictures (they are read with OCR), nor are backgrounds with text on them. */
  function findPictures(page, m, grids, lines) {
    const pb = page.getBounds();
    const pw = pb[2] - pb[0]; const ph = pb[3] - pb[1];
    const boxes = [];
    const clip = (b) => [Math.max(pb[0], b[0]), Math.max(pb[1], b[1]), Math.min(pb[2], b[2]), Math.min(pb[3], b[3])];
    const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
    try {
      const add = (b, kind) => {
        b = clip(b);
        const w = b[2] - b[0]; const h = b[3] - b[1];
        if (w <= 0 || h <= 0) return;
        if (kind === 'path' && (w <= 3 || h <= 3)) return; // table and underline strokes
        if (area(b) > pw * ph * 0.85) return; // page backgrounds and scans
        // Big shapes are panel and box backgrounds: they would glue everything on them into one picture.
        if (kind === 'path' && area(b) > pw * ph * 0.2) return;
        // A shaded strip behind a line of text (a title bar, a coloured cell) belongs to the text.
        if (kind === 'path' && lines.some((ln) => { const cx = (ln.bbox[0] + ln.bbox[2]) / 2; const cy = (ln.bbox[1] + ln.bbox[3]) / 2;
          return cx > b[0] && cx < b[2] && cy > b[1] && cy < b[3] && h < (ln.bbox[3] - ln.bbox[1]) * 3; })) return;
        boxes.push({ b, kind, n: 1 });
      };
      const dev = new m.Device({
        fillImage(image, ctm) {
          const [a, b, c, d, e, f] = ctm;
          const xs = [e, a + e, c + e, a + c + e]; const ys = [f, b + f, d + f, b + d + f];
          add([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 'image');
        },
        fillPath(path, evenOdd, ctm) { add(path.getBounds(null, ctm), 'path'); },
        strokePath(path, stroke, ctm) { add(path.getBounds(stroke, ctm), 'path'); },
      });
      page.run(dev, m.Matrix.identity);
      dev.close();
    } catch { return []; }
    if (!boxes.length) return [];
    // Shapes that touch or nearly touch are one drawing.
    const near = (p, q, d) => p[0] - d < q[2] && q[0] - d < p[2] && p[1] - d < q[3] && q[1] - d < p[3];
    const groups = [];
    for (const bx of boxes) {
      let g = { b: bx.b.slice(), paths: bx.kind === 'path' ? 1 : 0, images: bx.kind === 'image' ? 1 : 0 };
      for (let k = groups.length - 1; k >= 0; k--) {
        const o = groups[k];
        if (!near(o.b, g.b, 6)) continue;
        g = { b: [Math.min(o.b[0], g.b[0]), Math.min(o.b[1], g.b[1]), Math.max(o.b[2], g.b[2]), Math.max(o.b[3], g.b[3])],
          paths: o.paths + g.paths, images: o.images + g.images };
        groups.splice(k, 1);
      }
      groups.push(g);
    }
    // Merging can make groups overlap again: repeat until stable.
    for (let changed = true; changed;) {
      changed = false;
      for (let a = 0; a < groups.length && !changed; a++) {
        for (let c = a + 1; c < groups.length; c++) {
          if (!near(groups[a].b, groups[c].b, 6)) continue;
          const o = groups[c]; const g = groups[a];
          groups[a] = { b: [Math.min(o.b[0], g.b[0]), Math.min(o.b[1], g.b[1]), Math.max(o.b[2], g.b[2]), Math.max(o.b[3], g.b[3])],
            paths: o.paths + g.paths, images: o.images + g.images };
          groups.splice(c, 1); changed = true; break;
        }
      }
    }
    const pics = [];
    for (const g of groups) {
      const [x0, y0, x1, y1] = g.b;
      const w = x1 - x0; const h = y1 - y0;
      if (w < 24 || h < 24) continue; // icons, bullets, check boxes
      if (!g.images && (g.paths < 8 || area(g.b) < pw * ph * 0.015 || w < 40 || h < 40)) continue;
      if (area(g.b) > pw * ph * 0.85) continue;
      // Drawn tables are tables, not pictures.
      if (grids.some((t) => area([Math.max(t.x0, x0), Math.max(t.y0, y0), Math.min(t.x1, x1), Math.min(t.y1, y1)]) > area(g.b) * 0.5)) continue;
      // A box full of text is a shaded panel or a background, not a picture: keep its text as text.
      const inside = lines.filter((ln) => { const cx = (ln.bbox[0] + ln.bbox[2]) / 2; const cy = (ln.bbox[1] + ln.bbox[3]) / 2; return cx > x0 && cx < x1 && cy > y0 && cy < y1; });
      const chars = inside.reduce((s, ln) => s + ln.chars.filter((c) => c.c.trim()).length, 0);
      if (chars > 150 || (!g.images && chars > 60)) continue;
      pics.push({ x0, y0, x1, y1, photo: g.images > 0 && g.paths < 4, inside });
    }
    return pics;
  }

  /** Cuts a picture out of the page: about 150 DPI, at most 1800 pixels on the long side. */
  function cutPicture(page, m, pic) {
    const pad = 2;
    const x0 = pic.x0 - pad; const y0 = pic.y0 - pad; const x1 = pic.x1 + pad; const y1 = pic.y1 + pad;
    const scale = Math.min(150 / 72, 1800 / Math.max(x1 - x0, y1 - y0));
    const bbox = [Math.floor(x0 * scale), Math.floor(y0 * scale), Math.ceil(x1 * scale), Math.ceil(y1 * scale)];
    const pix = new m.Pixmap(m.ColorSpace.DeviceRGB, bbox, false);
    pix.clear(255);
    const dev = new m.DrawDevice(m.Matrix.identity, pix);
    page.run(dev, m.Matrix.scale(scale, scale));
    dev.close();
    const jpeg = pic.photo;
    const data = (jpeg ? pix.asJPEG(82, false) : pix.asPNG()).slice();
    return { type: 'image', data, ext: jpeg ? 'jpeg' : 'png', w: x1 - x0, h: y1 - y0, x0, x1, y0, y1, y: y0, text: '' };
  }

  function findGrids(page, m) {
    const H = []; const V = [];
    const add = (ax, ay, bx, by) => {
      if (Math.abs(ay - by) < 1.5 && Math.abs(ax - bx) > 6) H.push({ y: (ay + by) / 2, x0: Math.min(ax, bx), x1: Math.max(ax, bx) });
      else if (Math.abs(ax - bx) < 1.5 && Math.abs(ay - by) > 6) V.push({ x: (ax + bx) / 2, y0: Math.min(ay, by), y1: Math.max(ay, by) });
    };
    const segs = (path, ctm) => {
      const tp = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
      const out = []; let start = null; let at = null;
      path.walk({
        moveTo(x, y) { at = start = tp(x, y); },
        lineTo(x, y) { const p = tp(x, y); if (at) out.push([at, p]); at = p; },
        curveTo(x1, y1, x2, y2, x, y) { at = tp(x, y); },
        closePath() { if (at && start) out.push([at, start]); at = start; },
      });
      return out;
    };
    try {
      const dev = new m.Device({
        fillPath(path, evenOdd, ctm) {
          const b = path.getBounds(null, ctm);
          const w = b[2] - b[0]; const h = b[3] - b[1];
          if (h <= 3 && w > 6) H.push({ y: (b[1] + b[3]) / 2, x0: b[0], x1: b[2] });
          else if (w <= 3 && h > 6) V.push({ x: (b[0] + b[2]) / 2, y0: b[1], y1: b[3] });
          else if (w < 2000 && h < 2000) for (const [a, c] of segs(path, ctm)) add(a[0], a[1], c[0], c[1]);
        },
        strokePath(path, stroke, ctm) { for (const [a, c] of segs(path, ctm)) add(a[0], a[1], c[0], c[1]); },
      });
      page.run(dev, m.Matrix.identity);
      dev.close();
    } catch { return []; }
    if (H.length < 3 || V.length < 3) return [];
    // Lines that touch belong to the same grid.
    const all = [...H.map((s) => ({ ...s, h: true })), ...V.map((s) => ({ ...s, h: false }))];
    const up = all.map((_, k) => k);
    const find = (k) => (up[k] === k ? k : (up[k] = find(up[k])));
    const tol = 2.5;
    for (let a = 0; a < all.length; a++) {
      for (let b = a + 1; b < all.length; b++) {
        const s = all[a]; const t = all[b];
        let touch = false;
        if (s.h !== t.h) {
          const h = s.h ? s : t; const v = s.h ? t : s;
          touch = v.x >= h.x0 - tol && v.x <= h.x1 + tol && h.y >= v.y0 - tol && h.y <= v.y1 + tol;
        } else if (s.h) touch = Math.abs(s.y - t.y) < tol && s.x0 <= t.x1 + tol && t.x0 <= s.x1 + tol;
        else touch = Math.abs(s.x - t.x) < tol && s.y0 <= t.y1 + tol && t.y0 <= s.y1 + tol;
        if (touch) up[find(a)] = find(b);
      }
    }
    const groups = new Map();
    all.forEach((s, k) => { const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
    const cuts = (vals) => {
      const out = [];
      for (const v of vals.sort((p, q) => p - q)) if (!out.length || v - out[out.length - 1] > tol) out.push(v);
      return out;
    };
    const grids = [];
    const pb = page.getBounds();
    const area = (pb[2] - pb[0]) * (pb[3] - pb[1]);
    for (const g of groups.values()) {
      const gh = g.filter((s) => s.h); const gv = g.filter((s) => !s.h);
      if (gh.length < 2 || gv.length < 2) continue;
      const xs = cuts([...gv.map((s) => s.x), ...gh.flatMap((s) => [s.x0, s.x1])]);
      const ys = cuts([...gh.map((s) => s.y), ...gv.flatMap((s) => [s.y0, s.y1])]);
      if (xs.length < 3 || ys.length < 3) continue;
      grids.push({ xs, ys, gv, area, x0: xs[0], x1: xs[xs.length - 1], y0: ys[0], y1: ys[ys.length - 1], lines: [] });
    }
    return grids;
  }

  /** The letters inside a grid → a table. Cells with no vertical line between them in a row are joined. */
  function gridTable(g) {
    const { xs, ys, gv } = g;
    const nc = xs.length - 1; const nr = ys.length - 1;
    const colOf = (x) => { for (let c = 0; c < nc; c++) if (x < xs[c + 1]) return c; return nc - 1; };
    const rowOf = (y) => { for (let r = 0; r < nr; r++) if (y < ys[r + 1]) return r; return nr - 1; };
    const hasWall = (c, r) => {
      const x = xs[c]; const ya = ys[r] + 1; const yb = ys[r + 1] - 1;
      return gv.some((v) => Math.abs(v.x - x) < 2.5 && v.y0 <= ya + 2 && v.y1 >= yb - 2);
    };
    // spans[r] = [[c0, c1], ...] for each cell of row r
    const spans = [];
    for (let r = 0; r < nr; r++) {
      const row = []; let c0 = 0;
      for (let c = 1; c < nc; c++) if (hasWall(c, r)) { row.push([c0, c - 1]); c0 = c; }
      row.push([c0, nc - 1]);
      spans.push(row);
    }
    const cells = spans.map((row) => row.map(() => ({ lines: [], bold: true, any: false })));
    for (const ln of g.lines) {
      const r = rowOf((ln.bbox[1] + ln.bbox[3]) / 2);
      const byCell = new Map();
      for (const ch of ln.chars) {
        const c = colOf((ch.x0 + ch.x1) / 2);
        const k = spans[r].findIndex(([a, b]) => c >= a && c <= b);
        if (!byCell.has(k)) byCell.set(k, []);
        byCell.get(k).push(ch);
      }
      for (const [k, chars] of byCell) {
        const t = textOf(chars);
        if (!t) continue;
        const cell = cells[r][k];
        cell.lines.push(t); cell.any = true;
        if (!chars.every((ch) => !ch.c.trim() || ch.bold)) cell.bold = false;
      }
    }
    const rows = [];
    for (let r = 0; r < nr; r++) {
      if (!cells[r].some((c) => c.any)) continue;
      rows.push(spans[r].map(([a, b], k) => ({ text: joinLines(cells[r][k].lines), bold: cells[r][k].any && cells[r][k].bold, span: b - a + 1 })));
    }
    if (rows.length < 2 || Math.max(...rows.map((r) => r.length)) < 2) return null;
    // A drawing frame with its title block is not a table: one "cell" would hold most of the page.
    for (let r = 0; r < nr; r++) for (const [a, b] of spans[r]) if ((xs[b + 1] - xs[a]) * (ys[r + 1] - ys[r]) > g.area * 0.3) return null;
    const words = rows.flat().map((c) => c.text).join(' ');
    const widths = xs.slice(1).map((x, c) => x - xs[c]);
    return { type: 'table', rows, widths, rtl: isRtl(words), y: g.y0, text: words, size: 10 };
  }

  /** Tables without lines: three or more rows whose text sits in the same columns. Two wide columns of
   *  running text (a newsletter layout) are read as columns instead: the whole first column, then the second. */
  function findAligned(free, items) {
    if (free.length < 6) return free;
    const hs = free.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
    const lh = hs[Math.floor(hs.length / 2)] || 10;
    const pageL = Math.min(...free.map((l) => l.x0)); const pageR = Math.max(...free.map((l) => l.x1));
    const width = pageR - pageL || 1;
    // rows of segments
    const sorted = free.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    const rows = [];
    for (const s of sorted) {
      const yc = (s.y0 + s.y1) / 2;
      const row = rows[rows.length - 1];
      if (row && Math.abs(yc - row.yc) < lh * 0.5) { row.segs.push(s); row.y1 = Math.max(row.y1, s.y1); } else rows.push({ yc, y0: s.y0, y1: s.y1, segs: [s] });
    }
    const used = new Set();
    let r = 0;
    while (r < rows.length) {
      if (rows[r].segs.length < 2) { r++; continue; }
      let e = r;
      while (e + 1 < rows.length && rows[e + 1].segs.length >= 2 && rows[e + 1].y0 - rows[e].y1 < lh * 1.6) e++;
      const run = rows.slice(r, e + 1);
      r = e + 1;
      if (run.length < 3) continue;
      // columns = x ranges that never overlap between segments
      const iv = run.flatMap((row) => row.segs.map((s) => [s.x0, s.x1])).sort((a, b) => a[0] - b[0]);
      const bands = [];
      for (const [a, b] of iv) { const last = bands[bands.length - 1]; if (last && a <= last[1] + 3) last[1] = Math.max(last[1], b); else bands.push([a, b]); }
      if (bands.length < 2) continue;
      const bandOf = (s) => bands.findIndex(([a, b]) => s.x0 >= a - 1 && s.x1 <= b + 1);
      const rtl = isRtl(run.flatMap((row) => row.segs.map((s) => s.text)).join(' '));
      const wide = bands.every(([a, b]) => b - a > width * 0.33);
      // Running text in 2-4 columns (newsletters, guides, papers): most lines fill their column, unlike
      // table cells, and there are many of them. Such pages are read column after column, not as a table.
      const segs = run.flatMap((row) => row.segs);
      const full = segs.filter((sg) => { const k = bandOf(sg); return k >= 0 && sg.x1 - sg.x0 >= (bands[k][1] - bands[k][0]) * 0.7; }).length / segs.length;
      const textCols = bands.length <= 4 && bands.every(([a, b]) => b - a > width * 0.2) && full >= 0.6 && run.length >= 8
        && segs.reduce((t, sg) => t + sg.text.length, 0) / segs.length > 25;
      if ((bands.length === 2 && wide) || textCols) {
        // columns of running text
        const order = rtl ? bands.map((_, k) => bands.length - 1 - k) : bands.map((_, k) => k);
        const paras = order.flatMap((k) => groupLines(run.flatMap((row) => row.segs.filter((s) => bandOf(s) === k))));
        run.forEach((row) => row.segs.forEach((s) => used.add(s)));
        items.push({ type: 'block', paras, y: run[0].y0, text: paras.map((p) => p.text).join(' '), size: paras[0] ? paras[0].size : 10 });
        continue;
      }
      // Cells stay left to right; the .docx writer turns right-to-left tables around.
      const order = bands.map((_, k) => k);
      const trows = run.map((row) => order.map((k) => {
        const segs = row.segs.filter((s) => bandOf(s) === k).sort((a, b) => (rtl ? b.x0 - a.x0 : a.x0 - b.x0) || a.y0 - b.y0);
        return { text: segs.map((s) => s.text).join(' '), bold: segs.length > 0 && segs.every((s) => s.bold), span: 1 };
      }));
      run.forEach((row) => row.segs.forEach((s) => used.add(s)));
      const widths = order.map((k) => bands[k][1] - bands[k][0] + 12);
      const words = trows.flat().map((c) => c.text).join(' ');
      items.push({ type: 'table', rows: trows, widths, rtl, y: run[0].y0, text: words, size: 10, plain: true });
    }
    return free.filter((s) => !used.has(s));
  }

  /** Lines (top to bottom, with boxes in points) → paragraphs. A new paragraph starts after a bigger
   *  gap, a change of text size, or a line that stops well short of the margin. */
  function groupLines(lines, sizeJump = 0.18) {
    if (!lines.length) return [];
    lines.sort((a, b) => a.y0 - b.y0 || b.x1 - a.x1);
    const hs = lines.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
    const lh = hs[Math.floor(hs.length / 2)] || 10;
    const left = Math.min(...lines.map((l) => l.x0));
    const right = Math.max(...lines.map((l) => l.x1));
    const width = right - left || 1;
    // Line steps (centre to centre). Double-spaced pages (typewriter letters) have a big step on every line,
    // and hidden OCR text often has tall boxes that overlap, so a new paragraph needs a step clearly bigger
    // than the usual one on this page.
    const yc = (l) => (l.y0 + l.y1) / 2;
    const steps = [];
    for (let k = 1; k < lines.length; k++) { const d = yc(lines[k]) - yc(lines[k - 1]); if (d > lh * 0.3 && d < lh * 3) steps.push(d); }
    steps.sort((a, b) => a - b);
    const usual = steps.length >= 4 ? steps[Math.floor(steps.length / 2)] : 0;
    const lhEff = usual && usual < lh * 1.2 ? usual / 1.2 : lh;
    const paraStep = Math.max(lhEff * 1.75, usual && usual < lh * 2.5 ? usual * 1.4 : 0);
    const paras = [];
    let cur = null; let prev = null;
    for (const l of lines) {
      const rtl = isRtl(l.text);
      let split = !cur;
      if (!split) {
        const step = yc(l) - yc(prev);
        const prevShort = isRtl(prev.text) ? prev.x0 - left > width * 0.18 : right - prev.x1 > width * 0.18;
        split = step > paraStep || step < lhEff * 0.4 || prevShort || l.para !== prev.para
          || Math.abs(l.size - cur.size) > Math.max(1.2, cur.size * sizeJump) || rtl !== cur.rtl || LIST.test(l.text);
      }
      if (split) {
        // A short line in the middle of the text area, like a title, stays centred.
        const center = lines.length > 2 && (l.x1 - l.x0) < width * 0.7 && Math.abs((l.x0 + l.x1) / 2 - (left + right) / 2) < width * 0.05;
        cur = { lines: [], sizes: [], size: l.size, bold: l.bold, y: l.y0, rtl, center };
        paras.push(cur);
      }
      cur.lines.push(l.text);
      cur.sizes.push(l.size);
      cur.bold = cur.bold && l.bold;
      prev = l;
    }
    const mid = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    return paras.map((p) => ({ text: joinLines(p.lines), size: mid(p.sizes), bold: p.bold, y: p.y, center: p.center }));
  }

  /** Lines repeated at the top or bottom of most pages (running titles, page numbers) are taken out of
   *  the text. A fixed title goes into the Word header; page numbers become Word's own page numbers. */
  function pullRepeats(pages) {
    const real = pages.filter((p) => p && p.pageH);
    if (real.length < 3) return {};
    const key = (t) => t.replace(/[0-9٠-٩]+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
    const bands = { top: new Map(), bottom: new Map() };
    const where = (p, x) => (x.y < p.pageH * 0.09 ? 'top' : x.y > p.pageH * 0.9 ? 'bottom' : null);
    for (const p of real) {
      const seen = new Set();
      for (const x of p) {
        if (x.type || !x.text) continue;
        const b = where(p, x);
        if (!b) continue;
        const k = b + '|' + key(x.text);
        if (seen.has(k)) continue;
        seen.add(k);
        const m = bands[b];
        if (!m.has(k)) m.set(k, { n: 0, text: x.text });
        m.get(k).n++;
      }
    }
    const need = Math.max(3, Math.ceil(real.length * 0.5));
    const drop = new Set();
    let header = null; let footer = null; let pageNum = false;
    for (const b of ['top', 'bottom']) {
      for (const [k, v] of bands[b]) {
        if (v.n < need) continue;
        drop.add(k);
        const bare = k.slice(k.indexOf('|') + 1);
        if (/^(page |صفحة )?#( (of|من|\/) #)?$/.test(bare) || bare === '- # -') { pageNum = true; continue; }
        if (bare.includes('#')) continue;
        if (b === 'top' && !header) header = v.text;
        if (b === 'bottom' && !footer) footer = v.text;
      }
    }
    if (!drop.size) return {};
    for (const p of real) {
      for (let i = p.length - 1; i >= 0; i--) {
        const x = p[i];
        if (x.type || !x.text) continue;
        const b = where(p, x);
        if (b && drop.has(b + '|' + key(x.text))) p.splice(i, 1);
      }
    }
    return { header, footer, pageNum };
  }

  // A list item starts with a bullet, a number or a letter: 1. 2) a) (iv) أ) ١-
  const LIST = /^\s*(?:[•●◦▪■▸►‣⁃∙·*]|[-–—](?=\s)|\(?(?:\d{1,3}|[a-zA-Z]|[ivx]{1,4})[.)]|[٠-٩]{1,3}[.)\-]|[أ-ي][.)\-])\s+/;
  const BULLET = /^\s*(?:[•●◦▪■▸►‣⁃∙·*]|[-–—])\s+/;

  /** Joins the lines of one paragraph; a hyphen at the end of a Latin line joins the word. */
  function joinLines(lines) {
    let out = '';
    for (const l of lines) {
      if (!out) { out = l; continue; }
      if (/[A-Za-z]-$/.test(out)) out = out.slice(0, -1) + l;
      else out += ' ' + l;
    }
    return out;
  }

  const workers = {};
  /** One reading engine per language set and slot. Several slots read several pages at the same time. */
  function getWorker(lang, ui, psm, slot = 0) {
    const key = lang + (psm || '') + '#' + slot;
    if (!workers[key]) {
      workers[key] = (async () => {
        if (!slot) ui.progress(0, 1, 'Loading the reading engine and language files (first time only)…');
        const Tesseract = await FM.tesseract();
        const w = await Tesseract.createWorker(lang, 1);
        if (psm) await w.setParameters({ tessedit_pageseg_mode: psm });
        return w;
      })();
      workers[key].catch(() => { delete workers[key]; });
    }
    return workers[key];
  }
  /** How many pages to read at once: each engine needs its own memory, so phones get fewer. */
  function slots() {
    const cores = navigator.hardwareConcurrency || 2;
    const mem = navigator.deviceMemory || 4;
    const phone = /Android|iPhone|iPad/i.test(navigator.userAgent);
    if (phone || mem <= 2) return 1;
    return Math.max(1, Math.min(4, Math.floor(cores / 2), Math.floor(mem / 2)));
  }

  /** Scanned pages: lines from Tesseract, grouped into paragraphs. Sizes are in points.
   *  In Arabic lines, a Latin "word" read with low confidence is almost always a misread Arabic
   *  word, so that spot is read again in Arabic only. */
  /** Cleans a scanned page before reading: evens out yellowed or unevenly lit paper, stretches faded ink
   *  to full black, and removes lone specks. Returns a PNG of the cleaned page. */
  async function cleanScan(pix, dpi = 300) {
    const w = pix.getWidth(); const h = pix.getHeight();
    const n = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
    const stride = pix.getStride();
    const src = pix.getPixels();
    const g = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = src[y * stride + x * n];
    // 1. Paper level: mean of 32 px blocks, then the brightest block nearby (ink darkens a block, paper does not).
    const B = 32; const bw = Math.ceil(w / B); const bh = Math.ceil(h / B);
    const mean = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let s = 0; let c = 0;
        for (let y = by * B; y < Math.min(h, by * B + B); y += 2) for (let x = bx * B; x < Math.min(w, bx * B + B); x += 2) { s += g[y * w + x]; c++; }
        mean[by * bw + bx] = s / c;
      }
    }
    const paper = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let mx = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const yy = by + dy; const xx = bx + dx;
          if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) mx = Math.max(mx, mean[yy * bw + xx]);
        }
        paper[by * bw + bx] = Math.max(mx, 40);
      }
    }
    // 2. Divide by the paper level (smoothly between blocks), so the page becomes white and ink stays dark.
    const hist = new Uint32Array(256);
    for (let y = 0; y < h; y++) {
      const fy = Math.min(bh - 1.001, Math.max(0, y / B - 0.5)); const y0 = Math.floor(fy); const ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(bw - 1.001, Math.max(0, x / B - 0.5)); const x0 = Math.floor(fx); const tx = fx - x0;
        const p = (paper[y0 * bw + x0] * (1 - tx) + paper[y0 * bw + x0 + 1] * tx) * (1 - ty)
          + (paper[(y0 + 1) * bw + x0] * (1 - tx) + paper[(y0 + 1) * bw + x0 + 1] * tx) * ty;
        const v = Math.min(255, (g[y * w + x] * 255) / p);
        g[y * w + x] = v; hist[g[y * w + x]]++;
      }
    }
    // 3. Faded ink: the darkest 1% of the page becomes black.
    let acc = 0; let low = 0;
    for (; low < 200; low++) { acc += hist[low]; if (acc > w * h * 0.01) break; }
    const k = 255 / Math.max(1, 255 - low);
    for (let i = 0; i < g.length; i++) g[i] = (g[i] - low) * k;
    // 4. Specks: dark blobs much smaller than an Arabic dot or a full stop (about 3 x 3 px at 300 DPI).
    // They would otherwise be read as dots, turning ر into ز or adding junk letters.
    const minArea = Math.max(4, Math.round(15 * (dpi / 300) ** 2));
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(minArea * 8 + 16);
    for (let i = 0; i < g.length; i++) {
      if (seen[i] || g[i] >= 140) continue;
      // Flood the blob, but stop as soon as it is big enough to be real ink.
      let top = 0; let count = 0; const blob = [];
      stack[top++] = i; seen[i] = 1;
      while (top && count <= minArea) {
        const p = stack[--top]; count++; blob.push(p);
        const x = p % w; const y = (p - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (!seen[q] && g[q] < 140 && top < stack.length) { seen[q] = 1; stack[top++] = q; }
        }
      }
      if (count <= minArea && !top) for (const p of blob) g[p] = 255;
    }
    const c = new OffscreenCanvas(w, h);
    const cx = c.getContext('2d');
    const img = cx.createImageData(w, h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = g[i]; img.data[j + 3] = 255; }
    cx.putImageData(img, 0, 0);
    return c.convertToBlob({ type: 'image/png' });
  }

  async function readScan(m, page, ctx, w) {
    const { dpi, lang } = ctx;
    const pix = P.render(m, page, dpi, 'gray');
    const png = ctx.clean === false ? new Blob([pix.asPNG().slice()], { type: 'image/png' }) : await cleanScan(pix, dpi);
    // rotateAuto straightens pages that were scanned a little crooked, which gives fewer wrong words.
    const { data } = await w.recognize(png, { rotateAuto: true }, { text: true, blocks: true });
    const px2pt = 72 / dpi;
    const recheck = lang.includes('ara') && lang !== 'ara';
    let bmp = null;
    const lines = [];
    let pi = 0;
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs || []) {
        pi++;
        for (const l of p.lines || []) {
          if (l.confidence != null && l.confidence < 30) continue;
          let words = (l.words || []).map((x) => ({ text: clean(x.text), conf: x.confidence, bbox: x.bbox }));
          // Specks and smudges come out as junk "words" (~~, ©, |, 0, he) that Tesseract itself is unsure of.
          words = words.filter((x) => {
            const letters = (x.text.match(/[\p{L}\p{N}]/gu) || []).length;
            if (!letters) return x.conf != null && x.conf >= 88;
            if (letters <= 2 && x.conf != null && x.conf < 30) return false;
            // A lone Arabic letter (other than و) that Tesseract is not sure of is a smudge.
            if (letters === 1 && isRtl(x.text) && x.text !== 'و' && x.conf != null && x.conf < 75) return false;
            return true;
          });
          if (!words.length) continue;
          if (words.length >= 2 && words.reduce((t, x) => t + (x.conf || 0), 0) / words.length < 45) continue;
          // Noise in an empty area reads as a run of 1-2 letter fragments; real lines have real words.
          if (words.length >= 4 && words.filter((x) => (x.text.match(/[\p{L}\p{N}]/gu) || []).length <= 2).length / words.length >= 0.6) continue;
          // With Arabic and English both ticked, specks on an English page are read as single Arabic letters.
          if (lang.includes('ara') && !isRtl(words.map((x) => x.text).join(' '))) {
            const latin = words.filter((x) => /[A-Za-z]{2}/.test(x.text)).length;
            if (latin >= 2) words = words.filter((x) => !(isRtl(x.text) && (x.text.length === 1 || (x.text.length <= 3 && (x.conf == null || x.conf < 80)))));
          }
          const lineText = words.map((x) => x.text).join(' ');
          if (recheck && isRtl(lineText)) {
            for (const wd of words) {
              if (!/[A-Za-z]/.test(wd.text) || wd.conf >= 75 || /@|\d/.test(wd.text)) continue;
              if (!bmp) bmp = await createImageBitmap(png);
              const pad = Math.round((l.bbox.y1 - l.bbox.y0) * 0.25);
              const x = Math.max(0, wd.bbox.x0 - pad); const y = Math.max(0, l.bbox.y0 - pad);
              const cw = Math.min(bmp.width - x, wd.bbox.x1 - wd.bbox.x0 + 2 * pad); const ch = Math.min(bmp.height - y, l.bbox.y1 - l.bbox.y0 + 2 * pad);
              const c = new OffscreenCanvas(cw, ch);
              const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
              g.drawImage(bmp, x, y, cw, ch, 0, 0, cw, ch);
              const aw = await getWorker('ara', ctx.ui, '7');
              const r = await aw.recognize(await c.convertToBlob({ type: 'image/png' }));
              const t = clean(r.data.text || '');
              wd.text = t && isRtl(t) ? t : '';
              wd.reread = true;
            }
            // Re-read words that sat next to each other were an LTR run: put them back right to left.
            for (let a = 0; a < words.length; a++) {
              if (!words[a].reread) continue;
              let z = a; while (z + 1 < words.length && words[z + 1].reread) z++;
              const run = words.slice(a, z + 1).sort((p, q) => q.bbox.x1 - p.bbox.x1);
              words.splice(a, run.length, ...run);
              a = z;
            }
            words = words.filter((x) => x.text);
          }
          const text = words.map((x) => x.text).join(' ');
          if (!text) continue;
          const bb = l.bbox;
          lines.push({ text, x0: bb.x0 * px2pt, x1: bb.x1 * px2pt, y0: bb.y0 * px2pt, y1: bb.y1 * px2pt,
            // A line box is a bit taller than the letters; ~0.75 of it is close to the font size.
            size: (bb.y1 - bb.y0) * px2pt * 0.75, bold: false, para: pi });
        }
      }
    }
    if (bmp) bmp.close();
    // OCR line boxes change height with tall letters and marks, so only a big jump means a new size.
    const paras = groupLines(lines, 0.35);
    return { paras, words: paras.reduce((s, p) => s + p.text.split(/\s+/).length, 0) };
  }

  // ---------------------------------------------------------------- writing the .docx
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /** Body sizes become 12 pt in Word; headings keep their size relative to the body. */
  function sizeMap(allParas) {
    const weights = [];
    for (const p of allParas) weights.push([p.size, p.text.length]);
    weights.sort((a, b) => a[0] - b[0]);
    const total = weights.reduce((s, x) => s + x[1], 0);
    let acc = 0; let body = 11;
    for (const [s, n] of weights) { acc += n; if (acc >= total / 2) { body = s; break; } }
    return (s) => {
      const r = s / (body || 11);
      if (r < 1.2) return { pt: r < 0.8 ? 10 : 12, heading: false };
      return { pt: Math.min(28, Math.round(12 * r)), heading: true };
    };
  }

  function paraXml(p, size, font) {
    const rtl = isRtl(p.text);
    const half = Math.round(size.pt * 2);
    // Arabic letters look smaller than Latin ones at the same size, so Arabic gets 2 pt more.
    const halfCs = half + 4;
    const bold = p.bold || size.heading;
    const rPr = `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${half}"/><w:szCs w:val="${halfCs}"/>${rtl ? '<w:rtl/>' : ''}</w:rPr>`;
    const bullet = !size.heading && BULLET.test(p.text);
    const item = !bullet && !size.heading && LIST.test(p.text);
    if (bullet) p = { ...p, text: p.text.replace(BULLET, '') };
    // Word wants these in schema order: keepNext, numPr, bidi, spacing, ind, jc.
    const pPr = '<w:pPr>' + (size.heading ? '<w:keepNext/>' : '')
      + (bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '')
      + (rtl ? '<w:bidi/>' : '')
      + `<w:spacing w:after="${size.heading ? 160 : bullet || item ? 60 : 120}" w:line="276" w:lineRule="auto"/>`
      + (item ? '<w:ind w:left="360" w:hanging="360"/>' : '')
      + (p.center ? '<w:jc w:val="center"/>' : '') + '</w:pPr>';
    return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(p.text)}</w:t></w:r></w:p>`;
  }

  /** A table: borders like a normal Word table; right-to-left tables are laid out from the right. */
  function tableXml(t, font) {
    const TOTAL = 9638; // A4 width minus the margins, in twentieths of a point
    const sum = t.widths.reduce((a, b) => a + b, 0) || 1;
    let grid = t.widths.map((w) => Math.max(300, Math.round((w / sum) * TOTAL)));
    let rows = t.rows;
    if (t.rtl) { grid = grid.slice().reverse(); rows = rows.map((r) => r.slice().reverse()); }
    const b = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
    const cellXml = (cell, c0) => {
      const w = grid.slice(c0, c0 + cell.span).reduce((a, x) => a + x, 0);
      const rtl = isRtl(cell.text);
      const rPr = `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${cell.bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="20"/><w:szCs w:val="24"/>${rtl ? '<w:rtl/>' : ''}</w:rPr>`;
      const run = cell.text ? `<w:r>${rPr}<w:t xml:space="preserve">${esc(cell.text)}</w:t></w:r>` : '';
      return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cell.span > 1 ? `<w:gridSpan w:val="${cell.span}"/>` : ''}</w:tcPr><w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="20" w:after="20"/></w:pPr>${run}</w:p></w:tc>`;
    };
    const trs = rows.map((row) => {
      let c0 = 0;
      return `<w:tr>${row.map((cell) => { const x = cellXml(cell, c0); c0 += cell.span; return x; }).join('')}</w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${t.rtl ? '<w:bidiVisual/>' : ''}<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${trs}</w:tbl><w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
  }

  async function buildDocx(pages, { breaks, font, title, header, footer, pageNum }) {
    // Paragraphs only (tables have their own size), with the paragraphs of column blocks.
    const all = pages.flat().flatMap((p) => (p.type === 'block' ? p.paras : p.type ? [] : [p]));
    const sz = sizeMap(all.length ? all : [{ size: 11, text: 'x' }]);
    const rtlDoc = all.filter((p) => isRtl(p.text)).reduce((s, p) => s + p.text.length, 0) > all.reduce((s, p) => s + p.text.length, 0) / 2;
    let body = '';
    const media = [];
    // A picture as an inline image in its own centred paragraph, as wide as on the page (at most the text width).
    const imageXml = (p) => {
      const n = media.length + 1;
      media.push({ name: `image${n}.${p.ext === 'jpeg' ? 'jpeg' : 'png'}`, data: p.data, id: `rIdImg${n}` });
      const k = Math.min(1, 481.9 / p.w);
      const cx = Math.round(p.w * k * 12700); const cy = Math.round(p.h * k * 12700);
      return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${media[n - 1].name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    };
    pages.forEach((paras, i) => {
      if (i && breaks) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      for (const p of paras) {
        if (p.type === 'table') body += tableXml(p, font);
        else if (p.type === 'image') body += imageXml(p);
        else if (p.type === 'block') for (const q of p.paras) body += paraXml(q, sz(q.size), font);
        else body += paraXml(p, sz(p.size), font);
      }
      if (!paras.length) body += '<w:p/>';
    });
    const hasH = !!header; const hasF = !!(footer || pageNum);
    const sect = `<w:sectPr>${hasH ? '<w:headerReference w:type="default" r:id="rIdHdr"/>' : ''}${hasF ? '<w:footerReference w:type="default" r:id="rIdFtr"/>' : ''}${rtlDoc ? '<w:bidi/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}${sect}</w:body></w:document>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
    const JSZip = await FM.jszip();
    const zip = new JSZip();
    zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${hasH ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${hasF ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
    zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
    zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${hasH ? '<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${hasF ? '<Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}${media.map((x) => `<Relationship Id="${x.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${x.name}"/>`).join('')}</Relationships>`);
    for (const x of media) zip.file('word/media/' + x.name, x.data);
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    // Bullets: one list style, used by every bulleted paragraph.
    zip.file('word/numbering.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`);
    const small = (t) => `<w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="20"/>${isRtl(t) ? '<w:rtl/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    const hfPara = (t) => `<w:p><w:pPr>${isRtl(t) ? '<w:bidi/>' : ''}<w:jc w:val="center"/></w:pPr>${small(t)}</w:p>`;
    if (hasH) zip.file('word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${W}>${hfPara(header)}</w:hdr>`);
    if (hasF) {
      const num = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
      const body2 = (footer ? hfPara(footer) : '') + (pageNum ? `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${num}</w:p>` : '');
      zip.file('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${W}>${body2}</w:ftr>`);
    }
    zip.file('word/document.xml', doc);
    zip.file('word/styles.xml', styles);
    zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>File Manager Toolkit</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`);
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  // ---------------------------------------------------------------- run
  async function run(items, ui) {
    const mode = val('read');
    const lang = langs().join('+');
    if (mode !== 'text' && !lang) throw new Error('Tick at least one language.');
    const m = await FM.mupdf();
    const dpi = Number(val('dpi'));
    const breaks = $('pageBreaks').checked;
    const pictures = !$('pictures') || $('pictures').checked;
    const font = $('font').value;
    const ctx = { dpi, lang, ui, stop: false };
    const S = mode === 'text' ? 0 : slots();
    // A long scanned file can take many minutes on a slow computer: the visitor can stop and keep what is read.
    const busy = $('kitBusy');
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button'; stopBtn.className = 'btn'; stopBtn.id = 'p2wStop'; stopBtn.hidden = true;
    stopBtn.style.marginTop = '14px';
    stopBtn.textContent = 'Stop and keep the pages read so far';
    stopBtn.addEventListener('click', () => { ctx.stop = true; stopBtn.disabled = true; FM.log('pdf2word-stop'); });
    if (busy) busy.appendChild(stopBtn);
    const t0 = performance.now();
    let scanMs = 0; let scanTotal = 0; let pagesTotal = 0; let fixedTotal = 0; let stopped = false;
    const out = [];
    try {
      for (const [k, it] of items.entries()) {
        const doc = await FM.openPdf(it.file);
        const n = doc.countPages();
        const list = pagesIn($('optPages').value, n);
        pagesTotal += list.length;
        const pages = new Array(list.length).fill(null);
        const jobs = [];
        let scanned = 0; let typed = 0; let words = 0; let empty = 0; let fixed = 0; let tables = 0; let images = 0;
        // Pass 1: pages with good text are read straight away (fast); pages that need OCR wait for pass 2.
        for (const [j, i] of list.entries()) {
          ui.progress(k + (j / list.length) * 0.1, items.length, `${it.file.name} · page ${i + 1} of ${n}`);
          await ui.yield();
          const page = doc.loadPage(i);
          const layer = page.toStructuredText('').asText();
          const chars = layer.replace(/\s/g, '').length;
          let ocr = mode === 'ocr' || chars <= 30;
          // Mostly a picture with only a little typed text on it (a stamp, a page number): a scan.
          const cover = mode === 'auto' && !ocr ? imageCover(page, m) : 0;
          // A scan fills the whole page; a typed cover page over a photo usually does not.
          if (cover > 0.9 && chars < 400) ocr = true;
          if (mode === 'text') ocr = false;
          if (!ocr) {
            const paras = readTextLayer(page, m, { pictures });
            // Damaged text layers (any language) give wrong words: reading the page itself is cleaner.
            // A scan whose hidden OCR text falls apart into one-word pieces was read badly by another program.
            const words1 = paras.filter((p) => !p.type).map((p) => p.text.split(/\s+/).length).sort((a, b) => a - b);
            const pieces = cover > 0.6 && page.__hiddenText && words1.length >= 15 && words1[Math.floor(words1.length / 2)] <= 2;
            if (mode === 'auto' && (pieces || textBroken(paras.map((p) => p.text).join(' ')))) { fixed++; ocr = true; }
            else { typed++; words += paras.reduce((s, p) => s + p.text.split(/\s+/).length, 0); paras.pageH = page.getBounds()[3] - page.getBounds()[1]; pages[j] = paras; }
          }
          if (ocr) jobs.push({ j, i });
        }
        // Pass 2: OCR, several pages at the same time.
        if (jobs.length) {
          let next = 0; let done = 0;
          const tick = () => ui.progress(k + 0.1 + (done / jobs.length) * 0.9, items.length,
            `${it.file.name} · reading scanned pages ${done} / ${jobs.length}`);
          if (jobs.length > 1) stopBtn.hidden = false;
          tick();
          const runner = async (slot) => {
            const w = await getWorker(lang, ui, null, slot);
            while (next < jobs.length && !ctx.stop) {
              const job = jobs[next++];
              const ts = performance.now();
              const pg = doc.loadPage(job.i);
              const r = await readScan(m, pg, ctx, w);
              r.paras.pageH = pg.getBounds()[3] - pg.getBounds()[1];
              scanMs += performance.now() - ts;
              pages[job.j] = r.paras; words += r.words; scanned++; done++;
              tick();
            }
          };
          // The first engine loads the language files; the others start once they are cached.
          await getWorker(lang, ui, null, 0);
          await Promise.all([...Array(Math.min(S, jobs.length)).keys()].map(runner));
          if (ctx.stop && done < jobs.length) stopped = true;
        }
        scanTotal += scanned; fixedTotal += fixed;
        const kept = pages.filter((p) => p);
        const hf = pullRepeats(kept);
        for (const p of kept) {
          p.sort((a, b) => a.y - b.y);
          tables += p.filter((x) => x.type === 'table').length;
          images += p.filter((x) => x.type === 'image').length;
          if (!p.length) empty++;
        }
        const base = FMKit.baseOf(it.file.name);
        const blob = await buildDocx(kept, { breaks, font, title: base, ...hf });
        const bits = [];
        if (typed) bits.push(`${typed} page(s) with text`);
        if (scanned) bits.push(`${scanned} scanned page(s) read`);
        if (tables) bits.push(`${tables} table(s)`);
        if (images) bits.push(`${images} picture(s)`);
        if (fixed) bits.push(`${fixed} page(s) re-read for clean text`);
        if (empty) bits.push(`${empty} with nothing to read`);
        if (kept.length < list.length) bits.push(`stopped: ${list.length - kept.length} page(s) not read`);
        out.push({ name: FMKit.safeName(base + '.docx'), blob, folder: it.folder, note: bits.join(', '), noteKind: words && kept.length === list.length ? 'good' : 'warn', words });
        if (ctx.stop) break;
      }
    } finally {
      stopBtn.remove();
    }
    ui.progress(1, 1);
    // Counted in the usage sheet, so slow or wrong runs can be traced to scanned files, broken text or size.
    const bucket = (x) => (x <= 1 ? String(x) : x <= 5 ? '2-5' : x <= 20 ? '6-20' : x <= 50 ? '21-50' : '50plus');
    FM.log('pdf2word-pages-' + bucket(pagesTotal));
    if (scanTotal) {
      FM.log('pdf2word-scanned-' + bucket(scanTotal));
      const per = scanMs / scanTotal / 1000;
      FM.log('pdf2word-sec-per-scan-' + (per < 5 ? 'under5' : per < 15 ? '5-15' : per < 30 ? '15-30' : 'over30'));
    }
    if (fixedTotal) FM.log('pdf2word-reread-' + bucket(fixedTotal));
    if (stopped) FM.log('pdf2word-stopped');
    const total = (performance.now() - t0) / 1000;
    FM.log('pdf2word-total-' + (total < 30 ? 'under30s' : total < 120 ? '30s-2m' : total < 600 ? '2-10m' : 'over10m'));
    return out;
  }

  FMKit.init({
    key: 'pdf2word', accept: 'pdf', runLabel: 'Convert to Word', makes: null, busyTitle: 'Reading the pages…',
    run,
    zipName: () => 'word',
    doneText: (outs) => {
      const words = outs.reduce((s, x) => s + (x.words || 0), 0);
      return words ? `About ${words.toLocaleString('en')} words. Open the file in Word, Google Docs or LibreOffice and edit it.` : 'No text was found. Try "Read every page" with the right language ticked.';
    },
    estimate: async (items) => {
      const pages = items.reduce((s, it) => s + (it.pages || 0), 0);
      if (!pages) return '';
      if (val('read') === 'text') return `${pages} page(s) · a few seconds`;
      const sec = Math.max(1, Math.round(pages * (val('dpi') === '300' ? 4 : 2.5)));
      return `${pages} page(s) · up to ${sec < 90 ? `${sec} seconds` : `${Math.round(sec / 60)} minutes`} if they are scanned`;
    },
    onOptions: () => {
      const scan = val('read') !== 'text';
      for (const id of ['langOpt', 'dpiOpt']) { const el = $(id); if (el) el.hidden = !scan; }
    },
  });

  // Exposed for the browser tests.
  window.__pdf2word = { readScan, getWorker, cleanScan, fixVisualArabic, isRtl, buildDocx, readTextLayer, looksBroken, textBroken, imageCover };
})();
