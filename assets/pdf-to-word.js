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

  /** Scanned pages: pieces of text that line up in columns (an invoice table without column lines, labels
   *  and their values, a logo block beside an address block) become a Word table, so everything stays where
   *  it is on the page. The table gets lines only where the page has them, and grey rows where it has them. */
  function scanAligned(free, items, { rules = [], shade, pageL, pageR }) {
    if (free.length < 4) return free;
    const hs = free.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
    const lh = hs[Math.floor(hs.length / 2)] || 10;
    const width = pageR - pageL || 1;
    const sorted = free.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    const rows = [];
    for (const s of sorted) {
      const yc = (s.y0 + s.y1) / 2;
      const row = rows[rows.length - 1];
      if (row && Math.abs(yc - row.yc) < lh * 0.5) { row.segs.push(s); row.y1 = Math.max(row.y1, s.y1); row.y0 = Math.min(row.y0, s.y0); } else rows.push({ yc, y0: s.y0, y1: s.y1, segs: [s] });
    }
    const near = (a, b, k = 1.6) => b.y0 - a.y1 < lh * k;
    const used = new Set();
    let r = 0;
    while (r < rows.length) {
      if (rows[r].segs.length < 2) { r++; continue; }
      let e = r;
      for (;;) {
        // Table rows are often further apart than lines of text.
        if (e + 1 < rows.length && rows[e + 1].segs.length >= 2 && near(rows[e], rows[e + 1], 2.6)) { e++; continue; }
        // One cell across the whole table ("no items found") can sit between two rows.
        if (e + 2 < rows.length && rows[e + 1].segs.length === 1 && rows[e + 2].segs.length >= 2 && near(rows[e], rows[e + 1]) && near(rows[e + 1], rows[e + 2])) { e += 2; continue; }
        break;
      }
      const run = rows.slice(r, e + 1);
      r = e + 1;
      const multi = run.filter((row) => row.segs.length >= 2);
      if (run.length < 3 || multi.length < 2) continue;
      // Columns: x ranges that no two pieces of the same column overlap, from the rows with two or more pieces.
      const iv = multi.flatMap((row) => row.segs.map((s) => [s.x0, s.x1])).sort((a, b) => a[0] - b[0]);
      const bands = [];
      for (const [a, b] of iv) { const last = bands[bands.length - 1]; if (last && a <= last[1] + 3) last[1] = Math.max(last[1], b); else bands.push([a, b]); }
      if (bands.length < 2) continue;
      const segs = run.flatMap((row) => row.segs);
      const rtl = isRtl(segs.map((s) => s.text).join(' '));
      // Every column needs words or numbers in it, not only dots and marks.
      if (bands.some(([a, b]) => !segs.some((sg) => sg.x0 >= a - 1 && sg.x1 <= b + 1 && nLetters(sg.text) >= 2))) continue;
      const one = (s) => bands.findIndex(([a, b]) => s.x0 >= a - 1 && s.x1 <= b + 1);
      // Running text in columns (a newsletter) is read column after column, not as a table.
      const msegs = multi.flatMap((row) => row.segs);
      const full = msegs.filter((sg) => { const k = one(sg); return k >= 0 && sg.x1 - sg.x0 >= (bands[k][1] - bands[k][0]) * 0.7; }).length / msegs.length;
      const textCols = bands.length <= 4 && bands.every(([a, b]) => b - a > width * 0.2) && full >= 0.6 && run.length >= 8
        && msegs.reduce((t, sg) => t + sg.text.length, 0) / msegs.length > 25;
      if (textCols || (run.length > 6 && bands.length === 2 && bands.every(([a, b]) => b - a > width * 0.33))) {
        const order = rtl ? bands.map((_, k) => bands.length - 1 - k) : bands.map((_, k) => k);
        const paras = order.flatMap((k) => groupLines(segs.filter((s) => one(s) === k || (one(s) < 0 && k === 0))));
        segs.forEach((s) => used.add(s));
        items.push({ type: 'block', paras, y: run[0].y0, text: paras.map((p) => p.text).join(' '), size: paras[0] ? paras[0].size : 10 });
        continue;
      }
      // Two columns of long pieces are lines of running text that happen to have a wide gap, not a table.
      if (bands.length === 2 && msegs.reduce((t, sg) => t + sg.text.length, 0) / msegs.length > 28) continue;
      // Lines above and below the text: a boxed table. Its box gives the real table edges.
      const T0 = bands[0][0]; const T1 = bands[bands.length - 1][1];
      const covers = (q) => Math.min(q.x1, T1) - Math.max(q.x0, T0) > (T1 - T0) * 0.6;
      const top = rules.filter((q) => covers(q) && q.y > run[0].y0 - lh * 2.5 && q.y < run[0].y0 + lh * 0.3).pop();
      const bottom = rules.find((q) => covers(q) && q.y > run[run.length - 1].y1 - lh * 0.3 && q.y < run[run.length - 1].y1 + lh * 2.5);
      const boxed = !!(top || bottom);
      const edge = [top, bottom].filter(Boolean);
      const X0 = Math.min(T0 - 4, ...edge.map((q) => q.x0)); const X1 = Math.max(T1 + 4, ...edge.map((q) => q.x1));
      const xs = [X0, ...bands.slice(1).map(([a], k) => (bands[k][1] + a) / 2), X1];
      // Each piece goes in the column(s) it covers: a piece across several columns becomes a merged cell.
      const span = (s) => {
        const ks = bands.map(([a, b], k) => (Math.min(b, s.x1) - Math.max(a, s.x0) > 0 ? k : -1)).filter((k) => k >= 0);
        if (ks.length) return [ks[0], ks[ks.length - 1]];
        const c = (s.x0 + s.x1) / 2; const k = xs.findIndex((x, i) => i < xs.length - 1 && c < xs[i + 1]);
        const kk = k < 0 ? bands.length - 1 : k;
        return [kk, kk];
      };
      // How each column is aligned: the edge (or the middle) that stays in place from row to row.
      const align = bands.map((_, k) => {
        const own = segs.filter((s) => { const [a, b] = span(s); return a === k && b === k; });
        if (own.length < 2) return null;
        const spread = (f) => { const v = own.map(f); return Math.max(...v) - Math.min(...v); };
        const l = spread((s) => s.x0); const rr = spread((s) => s.x1); const c = spread((s) => (s.x0 + s.x1) / 2);
        if (rr + 2 < l && rr < lh * 0.6) return 'right';
        if (c + 2 < Math.min(l, rr) && c < lh * 0.6) return 'center';
        return 'left';
      });
      const alignOne = (s, a, b) => {
        if (a === b && align[a]) return align[a];
        const L = xs[a]; const R = xs[b + 1]; const w = R - L; const gl = s.x0 - L; const gr = R - s.x1;
        if (gl > w * 0.12 && gr > w * 0.12 && Math.abs(gl - gr) < w * 0.2) return 'center';
        if (gr < w * 0.08 && gl > w * 0.25) return 'right';
        return 'left';
      };
      const trows = run.map((row) => {
        const slots = row.segs.map((s) => { const [a, b] = span(s); return { a, b, segs: [s] }; }).sort((p, q) => p.a - q.a);
        for (let k = 1; k < slots.length; k++) {
          if (slots[k].a > slots[k - 1].b) continue;
          slots[k - 1].b = Math.max(slots[k - 1].b, slots[k].b); slots[k - 1].segs.push(...slots[k].segs); slots.splice(k, 1); k--;
        }
        const cells = [];
        let c = 0;
        for (const sl of slots) {
          while (c < sl.a) { cells.push({ text: '', span: 1 }); c++; }
          const ss = sl.segs.sort((p, q) => (rtl ? q.x0 - p.x0 : p.x0 - q.x0));
          const runs = [];
          for (const s of ss) for (const rn of s.runs || [{ text: s.text, bold: !!s.bold }]) {
            const last = runs[runs.length - 1]; const t = (last ? ' ' : '') + rn.text;
            if (last && last.bold === rn.bold) last.text += t; else runs.push({ text: last ? t : rn.text, bold: rn.bold });
          }
          const box = { x0: Math.min(...ss.map((s) => s.x0)), x1: Math.max(...ss.map((s) => s.x1)) };
          cells.push({ text: ss.map((s) => s.text).join(' '), runs: runs.length > 1 ? runs : null, bold: runs.every((x) => x.bold),
            span: sl.b - sl.a + 1, size: Math.max(...ss.map((s) => s.size)), align: alignOne(box, sl.a, sl.b) });
          c = sl.b + 1;
        }
        while (c < bands.length) { cells.push({ text: '', span: 1 }); c++; }
        return cells;
      });
      const fills = shade ? run.map((row) => shade(X0 + 2, row.y0 - lh * 0.2, X1 - 2, row.y1 + lh * 0.2)) : null;
      // Arabic books often have wide gaps inside lines; two such columns are only a table when lined or shaded.
      if (rtl && bands.length === 2 && !boxed && !(fills && fills.some(Boolean))) continue;
      segs.forEach((s) => used.add(s));
      const text = trows.flat().map((c) => c.text).filter(Boolean).join(' ');
      items.push({ type: 'table', rows: trows, widths: xs.slice(1).map((x, k) => x - xs[k]), rtl, y: run[0].y0, text, size: 10,
        borders: boxed ? 'box' : 'none', fills: fills && fills.some(Boolean) ? fills : null, frac: Math.min(1, (X1 - X0) / width + 0.02) });
    }
    return free.filter((s) => !used.has(s));
  }

  /** Lines (top to bottom, with boxes in points) → paragraphs. A new paragraph starts after a bigger
   *  gap, a change of text size, or a line that stops well short of the margin. */
  function groupLines(lines, sizeJump = 0.18, bounds = null) {
    if (!lines.length) return [];
    lines.sort((a, b) => a.y0 - b.y0 || b.x1 - a.x1);
    if (bounds) {
      // Scans: pieces on the same row are read in the line's direction (a number before its text).
      const h = lines.map((l) => l.y1 - l.y0).sort((a, b) => a - b)[Math.floor(lines.length / 2)] || 10;
      const rows = [];
      for (const l of lines.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1))) {
        const r = rows[rows.length - 1];
        if (r && Math.abs((l.y0 + l.y1) / 2 - r.yc) < h * 0.5) r.ls.push(l); else rows.push({ yc: (l.y0 + l.y1) / 2, ls: [l] });
      }
      lines.length = 0;
      for (const r of rows) lines.push(...r.ls.sort((a, b) => (isRtl(a.text) ? b.x1 - a.x1 : a.x0 - b.x0)));
    }
    const hs = lines.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
    const lh = hs[Math.floor(hs.length / 2)] || 10;
    // Scans pass the edges of the text on the whole page (tables and side blocks are taken out first).
    const left = bounds ? Math.min(bounds.left, ...lines.map((l) => l.x0)) : Math.min(...lines.map((l) => l.x0));
    const right = bounds ? Math.max(bounds.right, ...lines.map((l) => l.x1)) : Math.max(...lines.map((l) => l.x1));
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
          || Math.abs(l.size - cur.size) > Math.max(1.2, cur.size * sizeJump) || rtl !== cur.rtl || LIST.test(l.text) || (l.fill || '') !== (prev.fill || '');
      }
      if (split) {
        // A short line in the middle of the text area, like a title, stays centred.
        const center = lines.length > 2 && (l.x1 - l.x0) < width * 0.7 && Math.abs((l.x0 + l.x1) / 2 - (left + right) / 2) < width * 0.05
          // On scans, a numbered or lettered item indented the same on both sides is not a title.
          && !(bounds && (LIST.test(l.text) || l.x0 - left < width * 0.1));
        cur = { lines: [], items: [], sizes: [], size: l.size, bold: l.bold, y: l.y0, rtl, center };
        paras.push(cur);
      }
      cur.lines.push(l.text);
      cur.items.push(l);
      cur.sizes.push(l.size);
      cur.bold = cur.bold && l.bold;
      prev = l;
    }
    const mid = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    // Where the text sits: a block pushed to the right (an address, a date) stays on the right, and a block
    // that starts well in from the margin keeps its indent. Stray marks at the page edge do not count.
    const xs0 = lines.map((l) => l.x0).sort((a, b) => a - b); const xs1 = lines.map((l) => l.x1).sort((a, b) => a - b);
    const L = bounds ? bounds.left : xs0[Math.floor((xs0.length - 1) * 0.05)]; const R = bounds ? bounds.right : xs1[Math.ceil((xs1.length - 1) * 0.95)];
    const W = R - L || 1;
    const at = new Map();
    // Word's text width (A4 with its margins) against the width of the text on this page.
    const k = Math.max(0.5, Math.min(1.5, 481.9 / W));
    const res = paras.map((p) => {
      const out = { text: joinLines(p.lines), size: mid(p.sizes), bold: p.bold, y: p.y, center: p.center };
      const x0 = Math.min(...p.items.map((l) => l.x0)); const x1 = Math.max(...p.items.map((l) => l.x1));
      at.set(out, { x0, x1, rtl: p.rtl });
      // Scanned pages only: typed PDFs already keep their columns and tables, and justified text there would
      // look pushed to the side.
      if (bounds && !p.rtl && !p.center) {
        if (x0 - L > W * 0.3 && R - x1 < W * 0.05) out.right = true;
        else if (x0 - L > Math.max(18, W * 0.06)) out.indent = Math.min(x0 - L, W * 0.6) * k;
      }
      // Bold words inside a paragraph (a label, a name) keep their own bold.
      const runs = [];
      for (const l of p.items) {
        for (const [k, r] of (l.runs || [{ text: l.text, bold: !!l.bold }]).entries()) {
          const last = runs[runs.length - 1];
          let t = r.text;
          // Same joining as joinLines: a word broken with a hyphen at the line end is put back together.
          if (last && k === 0 && /[A-Za-z]-$/.test(last.text)) last.text = last.text.slice(0, -1); else if (last) t = ' ' + t;
          if (last && last.bold === r.bold) last.text += t; else runs.push({ text: last ? t : r.text, bold: r.bold });
        }
      }
      if (runs.length > 1 && runs.some((r) => r.bold)) out.runs = runs;
      const fills = new Set(p.items.map((l) => l.fill || ''));
      if (fills.size === 1 && p.items[0].fill) out.fill = p.items[0].fill;
      return out;
    });
    // Lines in the right half that end at the same point but start at different points (an address block
    // beside a logo) were right-aligned on the page.
    const tol = W * 0.015;
    const side = !bounds ? [] : res.filter((p) => { const a = at.get(p); return !a.rtl && !p.center && a.x0 - L > W * 0.3; });
    for (let i = 0; i < side.length;) {
      let j = i;
      while (j + 1 < side.length && Math.abs(at.get(side[j + 1]).x1 - at.get(side[i]).x1) < tol && side[j + 1].y - side[j].y < side[j].size * 3.5) j++;
      const grp = side.slice(i, j + 1);
      const x0s = grp.map((p) => at.get(p).x0);
      if (grp.length >= 2 && Math.max(...x0s) - Math.min(...x0s) > tol) {
        const gap = R - Math.max(...grp.map((p) => at.get(p).x1));
        for (const p of grp) { p.right = true; delete p.indent; if (gap > W * 0.02) p.rightIndent = gap * k; }
      }
      i = j + 1;
    }
    return res;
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
    const { g, w, h } = pixGray(pix);
    return grayPNG(cleanGray(g, w, h, dpi), w, h);
  }

  function cleanGray(g, w, h, dpi = 300) {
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
    return g;
  }

  /** Gray pixels (one byte each) of a MuPDF pixmap. */
  function pixGray(pix) {
    const w = pix.getWidth(); const h = pix.getHeight();
    const n = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
    const stride = pix.getStride();
    const src = pix.getPixels();
    const g = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = src[y * stride + x * n];
    return { g, w, h };
  }

  function grayCanvas(g, w, h) {
    const c = new OffscreenCanvas(w, h);
    const cx = c.getContext('2d');
    const img = cx.createImageData(w, h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = g[i]; img.data[j + 3] = 255; }
    cx.putImageData(img, 0, 0);
    return c;
  }
  const grayPNG = (g, w, h) => grayCanvas(g, w, h).convertToBlob({ type: 'image/png' });

  /** How many degrees the page was turned when it was scanned or photographed (lines of text and table
   *  rules are sharpest when the page is straight). 0 when there is too little or too much ink to tell. */
  function skewAngle(g, w, h) {
    const step = Math.max(2, Math.round(Math.sqrt((w * h) / 400000)));
    const pts = [];
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (g[y * w + x] < 128) pts.push(x, y);
    const n = pts.length / 2;
    if (n < 400 || n > ((w * h) / (step * step)) * 0.3) return 0;
    const score = (deg) => {
      const t = Math.tan((deg * Math.PI) / 180);
      const off = Math.ceil((Math.abs(t) * w) / step) + 2;
      const H = new Float32Array(Math.ceil(h / step) + 2 * off);
      for (let i = 0; i < pts.length; i += 2) H[Math.round((pts[i + 1] - pts[i] * t) / step) + off]++;
      let s = 0; for (let i = 0; i < H.length; i++) s += H[i] * H[i];
      return s;
    };
    let best = 0; let bs = score(0);
    for (let d = -4; d <= 4.001; d += 0.1) { const s = score(d); if (s > bs * 1.0001) { bs = s; best = d; } }
    const c = best;
    for (let d = c - 0.1; d <= c + 0.1001; d += 0.02) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    return Math.abs(best) < 0.05 ? 0 : best;
  }

  function rotateGray(g, w, h, deg) {
    const src = grayCanvas(g, w, h);
    const c = new OffscreenCanvas(w, h);
    const cx = c.getContext('2d');
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
    cx.translate(w / 2, h / 2); cx.rotate((-deg * Math.PI) / 180); cx.drawImage(src, -w / 2, -h / 2);
    const d = cx.getImageData(0, 0, w, h).data;
    const out = new Uint8ClampedArray(w * h);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
    return out;
  }

  /** Ruled tables in a scanned page: long horizontal rules stacked with the same width, and in the
   *  bands between them, vertical rules that run from one horizontal rule to the next. */
  function findGrid(g, w, h, dpi) {
    const minLen = Math.round(dpi * 0.8);
    const maxThick = Math.max(3, Math.round(dpi * 0.035));
    // Rules in photos are often thin and grey, so they count as ink at a lighter level than letters.
    const INK = 150; const gapMax = Math.max(2, Math.round(dpi * 0.017));
    // Light grey rules (printed invoices) only stand out against the paper right next to them.
    const D = maxThick + 2;
    const hInk = (i, y) => g[i] < INK || (g[i] < 225 && y >= D && y < h - D && g[i] < g[i - D * w] - 12 && g[i] < g[i + D * w] - 12);
    const vInk = (i, x) => g[i] < INK || (g[i] < 225 && x >= D && x < w - D && g[i] < g[i - D] - 12 && g[i] < g[i + D] - 12);
    const lines = [];
    for (let y = 0; y < h; y++) {
      const row = y * w; let x = 0;
      while (x < w) {
        if (!hInk(row + x, y)) { x++; continue; }
        const s = x; let e = x; let gap = 0;
        while (x < w && gap <= gapMax) { if (hInk(row + x, y)) { e = x; gap = 0; } else gap++; x++; }
        if (e - s + 1 < minLen) continue;
        const l = lines.find((q) => y - q.y1 <= 1 && Math.min(q.x1, e) - Math.max(q.x0, s) > 0.8 * Math.min(q.x1 - q.x0, e - s));
        if (l) { l.y1 = y; l.x0 = Math.min(l.x0, s); l.x1 = Math.max(l.x1, e); } else lines.push({ y0: y, y1: y, x0: s, x1: e });
      }
    }
    // Pieces of one rule (broken by a faded spot, or one pixel row off) become one rule.
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < lines.length && !again; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          const a = lines[i]; const b = lines[j];
          if (Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) > maxThick || Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1) > dpi * 0.5) continue;
          a.x0 = Math.min(a.x0, b.x0); a.x1 = Math.max(a.x1, b.x1); a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1);
          lines.splice(j, 1); again = true; break;
        }
      }
    }
    const hl = lines.filter((l) => l.y1 - l.y0 + 1 <= maxThick).sort((a, b) => a.y0 - b.y0);
    // Rules of one table have (almost) the same left and right ends.
    const chains = [];
    for (const l of hl) {
      const same = (q) => Math.min(q.x1, l.x1) - Math.max(q.x0, l.x0) > 0.85 * Math.max(q.x1 - q.x0, l.x1 - l.x0);
      const ch = chains.find((c) => { const q = c[c.length - 1]; return same(q) && l.y0 - q.y1 < h * 0.3; });
      if (!ch) { chains.push([l]); continue; }
      const q = ch[ch.length - 1];
      if (l.y0 - q.y1 < dpi * 0.08) { q.y1 = Math.max(q.y1, l.y1); q.x0 = Math.min(q.x0, l.x0); q.x1 = Math.max(q.x1, l.x1); } else ch.push(l);
    }
    // Two tables of the same width, one under the other (items, then a summary), are split where the
    // gap between rules is far bigger than the usual row.
    for (let i = 0; i < chains.length; i++) {
      const ch = chains[i];
      if (ch.length < 4) continue;
      const gaps = ch.slice(1).map((l, k) => l.y0 - ch[k].y1);
      const med = gaps.slice().sort((p, q) => p - q)[Math.floor(gaps.length / 2)];
      const k = gaps.findIndex((x) => x > med * 3);
      if (k >= 0) chains.splice(i + 1, 0, ch.splice(k + 1));
    }
    const tables = [];
    for (let ci = 0; ci < chains.length; ci++) {
      const ch = chains[ci];
      if (ch.length < 3) continue;
      const X0 = Math.min(...ch.map((l) => l.x0)); const X1 = Math.max(...ch.map((l) => l.x1));
      const bands = [];
      for (let k = 0; k + 1 < ch.length; k++) {
        const ya = ch[k].y1 + 2; const yb = ch[k + 1].y0 - 2;
        const band = { y0: ch[k].y0, y1: ch[k + 1].y1, ya, yb, seps: [] };
        bands.push(band);
        if (yb - ya < dpi * 0.06) { band.short = true; continue; }
        let run = null;
        for (let x = Math.max(1, X0 - 4); x <= Math.min(w - 2, X1 + 4); x++) {
          let c = 0;
          for (let y = ya; y <= yb; y++) { const i = y * w + x; if (vInk(i, x) || vInk(i - 1, x - 1) || vInk(i + 1, x + 1)) c++; }
          const on = c >= (yb - ya + 1) * 0.9;
          if (on) { if (run) run.x1 = x; else run = { x0: x, x1: x }; }
          if ((!on || x === X1 + 4) && run) { if (run.x1 - run.x0 <= maxThick * 2) band.seps.push(run); run = null; }
        }
      }
      const tol = Math.max(4, dpi * 0.04);
      // A boxed table has its side rules in every row; a row without them is the gap to the next table.
      const edged = (b) => b.short || (b.seps.some((sp) => sp.x0 <= X0 + tol) && b.seps.some((sp) => sp.x1 >= X1 - tol));
      const nEdged = bands.filter(edged).length;
      if (nEdged >= bands.length * 0.6 && nEdged < bands.length) {
        const k = bands.findIndex((b) => !edged(b));
        chains.push(ch.slice(0, k + 1), ch.slice(k + 1));
        continue;
      }
      // A table needs at least two rows with a rule inside them (two or more columns).
      const inner = (b) => b.seps.filter((s) => s.x0 > X0 + tol && s.x1 < X1 - tol).length;
      if (bands.filter((b) => inner(b) >= 1).length < 2) {
        // Rows ruled across but no column rules (common in invoices): the columns come from the words later.
        for (const b of bands) b.seps = b.seps.filter((sp) => !(sp.x0 > X0 + tol && sp.x1 < X1 - tol));
        tables.push({ x0: X0, x1: X1, y0: ch[0].y0, y1: ch[ch.length - 1].y1, xs: [X0, X1], bands, rules: ch, open: true });
        continue;
      }
      // Column edges: the rules found in all rows, plus the two ends.
      const xs = [X0, X1];
      for (const b of bands) for (const s of b.seps) { const c = (s.x0 + s.x1) / 2; if (!xs.some((x) => Math.abs(x - c) <= tol)) xs.push(c); }
      xs.sort((a, b) => a - b);
      for (const b of bands) {
        const at = [0, xs.length - 1];
        for (const s of b.seps) { const c = (s.x0 + s.x1) / 2; const k = xs.findIndex((x) => Math.abs(x - c) <= tol); if (k > 0 && k < xs.length - 1) at.push(k); }
        const cut = [...new Set(at)].sort((p, q) => p - q);
        b.cells = cut.slice(0, -1).map((k, i) => ({ c0: k, span: cut[i + 1] - k, words: [] }));
      }
      tables.push({ x0: X0, x1: X1, y0: ch[0].y0, y1: ch[ch.length - 1].y1, xs, bands, rules: ch });
    }
    // Every long rule, also outside ruled tables: a box around a table without column lines.
    tables.hrules = hl;
    return tables;
  }

  /** Columns of a table without column rules: the vertical strips that no word touches in any row. */
  function openColumns(t, words, dpi) {
    const ws = words.filter((x) => { const cx = (x.bbox.x0 + x.bbox.x1) / 2; const cy = (x.bbox.y0 + x.bbox.y1) / 2; return realWord(x) && cx > t.x0 && cx < t.x1 && cy > t.y0 && cy < t.y1; });
    if (ws.length < 4) return false;
    const X0 = Math.round(t.x0); const X1 = Math.round(t.x1);
    const cover = new Uint8Array(X1 - X0 + 1);
    for (const x of ws) cover.fill(1, Math.max(0, x.bbox.x0 - X0), Math.min(cover.length, x.bbox.x1 - X0 + 1));
    const minGap = dpi * 0.08;
    const xs = [X0];
    let k = 0;
    while (k < cover.length && !cover[k]) k++;
    for (let a = -1; k < cover.length; k++) {
      if (!cover[k]) { if (a < 0) a = k; continue; }
      if (a >= 0 && k - a >= minGap) xs.push(X0 + (a + k) / 2);
      a = -1;
    }
    xs.push(X1);
    // Three columns at least: lined note paper with a margin line would otherwise look like a 2-column table.
    if (xs.length < 4) return false;
    // Tables ruled only under each row have their heading row above the first rule.
    const rowH = t.bands.map((b) => b.y1 - b.y0).sort((a, b) => a - b)[Math.floor(t.bands.length / 2)];
    const above = words.filter((x) => { const cx = (x.bbox.x0 + x.bbox.x1) / 2; const cy = (x.bbox.y0 + x.bbox.y1) / 2; return realWord(x) && cx > t.x0 && cx < t.x1 && cy < t.y0 && cy > t.y0 - rowH * 1.2; });
    if (above.length >= 2 && above.every((x) => !xs.some((v, i) => i > 0 && i < xs.length - 1 && x.bbox.x0 < v && x.bbox.x1 > v))) {
      const top = Math.min(...above.map((x) => x.bbox.y0)) - 4;
      t.bands.unshift({ y0: top, y1: t.y0, ya: top, yb: t.rules[0].y0 - 2, seps: [] });
      t.y0 = top;
    }
    // A real table: at least three rows with words in two or more columns.
    let good = 0;
    for (const b of t.bands) {
      const cols = new Set(ws.filter((x) => { const cy = (x.bbox.y0 + x.bbox.y1) / 2; return cy >= b.y0 && cy <= b.y1; })
        .map((x) => xs.findIndex((v, i) => i < xs.length - 1 && (x.bbox.x0 + x.bbox.x1) / 2 < xs[i + 1])));
      if (cols.size >= 2) good++;
    }
    if (good < 3) return false;
    t.xs = xs;
    for (const b of t.bands) b.cells = xs.slice(0, -1).map((_, c0) => ({ c0, span: 1, words: [] }));
    return true;
  }

  /** Paints the table rules white, so they are not read as | or l, and letters next to them read better. */
  function eraseGrid(g, w, t) {
    const pad = 2;
    for (const l of t.rules) for (let y = Math.max(0, l.y0 - pad); y <= l.y1 + pad; y++) g.fill(255, y * w + Math.max(0, l.x0 - pad), y * w + Math.min(w, l.x1 + pad + 1));
    for (const b of t.bands) for (const s of b.seps) for (let y = b.ya - 3; y <= b.yb + 3; y++) g.fill(255, y * w + s.x0 - pad, y * w + s.x1 + pad + 1);
  }

  /** Puts an OCR word in its table cell; false when it is outside every table. */
  function wordToCell(grids, x) {
    const cx = (x.bbox.x0 + x.bbox.x1) / 2; const cy = (x.bbox.y0 + x.bbox.y1) / 2;
    for (const t of grids) {
      if (cx < t.x0 || cx > t.x1 || cy < t.y0 || cy > t.y1) continue;
      const b = t.bands.find((q) => cy >= q.y0 && cy <= q.y1);
      const cell = b && b.cells.find((c) => cx >= t.xs[c.c0] && cx <= t.xs[c.c0 + c.span]);
      if (cell) { cell.words.push(x); return true; }
    }
    return false;
  }

  const realWord = (x) => /[\p{L}\p{N}]/u.test(x.text) ? x.conf == null || x.conf >= 20 : x.conf != null && x.conf >= 60;

  /** Cells that came out empty or unsure are cut out and read on their own: a page-wide read often
   *  skips short cells (a lone number, a one-letter heading) or mixes them with the rules nearby. */
  async function rereadCells(grids, g, W, H, lang, ctx) {
    let budget = 160;
    for (const t of grids) {
      // In an Arabic table a cell read as a few Latin letters is usually an Arabic word misread.
      const arTable = lang.includes('ara') && isRtl(t.bands.flatMap((b) => b.cells.flatMap((c) => c.words.map((x) => x.text))).join(' '));
      for (const b of t.bands) {
        for (const c of b.cells) {
          const ws = c.words.filter(realWord);
          const conf = ws.length ? ws.reduce((s, x) => s + (x.conf || 0), 0) / ws.length : 0;
          const latin = arTable && ws.some((x) => /[A-Za-z]/.test(x.text));
          if (ws.length && conf >= 90 && !latin) continue;
          const x0 = Math.round(t.xs[c.c0]) + 4; const x1 = Math.round(t.xs[c.c0 + c.span]) - 4;
          const y0 = b.ya + 1; const y1 = b.yb - 1;
          if (x1 - x0 < 6 || y1 - y0 < 6 || budget <= 0) continue;
          let ink = 0;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g[y * W + x] < 128) ink++;
          if (ink < 12) { if (!ws.length) c.text = ''; continue; }
          budget--;
          const P = 12; const cw = x1 - x0 + 1 + 2 * P; const ch = y1 - y0 + 1 + 2 * P;
          const cg = new Uint8ClampedArray(cw * ch).fill(255);
          for (let y = y0; y <= y1; y++) cg.set(g.subarray(y * W + x0, y * W + x1 + 1), (y - y0 + P) * cw + P);
          const img = await grayPNG(cg, cw, ch);
          const tidy = (r) => ({ text: clean((r.data.text || '').replace(/\s+/g, ' ')).replace(/^[|\[\]_~]+|[|\[\]_~]+$/g, '').trim(), conf: r.data.confidence || 0 });
          let best = tidy(await (await getWorker(lang, ctx.ui, '6')).recognize(img));
          if (arTable && /[A-Za-z]/.test(best.text)) {
            const ar = tidy(await (await getWorker('ara', ctx.ui, '6')).recognize(img));
            if (ar.text && ar.conf >= best.conf - 10) best = ar;
          }
          const old = ws.map((x) => x.text).join(' ');
          // Keep the first reading when the second one only swaps Arabic for Latin letters.
          if (arTable && isRtl(old) && !isRtl(best.text) && /[A-Za-z]/.test(best.text)) continue;
          if (best.text && best.conf >= Math.max(40, Math.min(conf, 85))) c.text = best.text;
        }
      }
    }
  }

  /** A found table → the same table item the typed-PDF reader makes. */
  function scanTable(t, px2pt) {
    const cellText = (ws) => {
      if (!ws.length) return '';
      const rtl = isRtl(ws.map((x) => x.text).join(' '));
      const hgt = ws.reduce((s, x) => s + x.bbox.y1 - x.bbox.y0, 0) / ws.length;
      const rows = [];
      for (const x of ws.slice().sort((a, b) => a.bbox.y0 - b.bbox.y0)) {
        const r = rows.find((q) => Math.abs(q.y - (x.bbox.y0 + x.bbox.y1) / 2) < hgt * 0.6);
        if (r) r.ws.push(x); else rows.push({ y: (x.bbox.y0 + x.bbox.y1) / 2, ws: [x] });
      }
      return rows.map((r) => r.ws.sort((a, b) => (rtl ? b.bbox.x0 - a.bbox.x0 : a.bbox.x0 - b.bbox.x0)).map((x) => x.text).join(' ')).join(' ');
    };
    const rows = t.bands.map((b) => b.cells.map((c) => ({ text: c.text != null ? c.text : cellText(c.words.filter(realWord)), bold: false, span: c.span })));
    const text = rows.flat().map((c) => c.text).filter(Boolean).join(' ');
    const widths = t.xs.slice(1).map((x, k) => (x - t.xs[k]) * px2pt);
    return { type: 'table', rows, widths, rtl: isRtl(text), y: t.y0 * px2pt, text, size: 10 };
  }


  // The lower middle value: of two word sizes, the smaller (a word box swollen by a pen mark is the bigger one).
  const median = (a) => { const s = a.slice().sort((p, q) => p - q); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
  const nLetters = (t) => (t.match(/[\p{L}\p{N}]/gu) || []).length;

  /** Font size of a scanned word in pixels, from the height of its letters and which letters it has: tall
   *  letters and capitals reach about 0.72 of the font size, small letters 0.52, a tail below the line adds
   *  about 0.21. Line boxes take in pen marks, stamps and bits of the next line, which turned whole lines
   *  into huge headings; one odd word does not change the median of a line. */
  function wordEm(g, W, x) {
    const t = x.text.normalize('NFD');
    if (!/[A-Za-z0-9]/.test(t) || isRtl(t)) return 0;
    const h = x.bbox.y1 - x.bbox.y0 + 1;
    if (h < 4) return 0;
    // White letters on a dark box: the box is in the word's frame.
    let ink = 0; let n = 0;
    for (let y = x.bbox.y0; y <= x.bbox.y1; y += 2) for (let xx = x.bbox.x0; xx <= x.bbox.x1; xx += 2) { n++; if (g[y * W + xx] < 128) ink++; }
    if (ink > n * 0.6) return 0;
    const up = /[A-Z0-9bdfhkltij!?%&#/\\'"$()[\]{}|̀-ͯ]/.test(t);
    const down = /[gjpqy@$()[\]{}|]/.test(t);
    const k = up && down ? 0.93 : up ? 0.72 : down ? 0.73 : 0.52;
    return h / k;
  }
  // Arabic and other scripts: most words are about as tall as the font size.
  const OTHER_EM = 1;

  /** How thick the strokes of a word are (mean length of the ink runs across it) and how much of its box is ink. */
  function strokeOf(g, W, bb) {
    let ink = 0; let runs = 0;
    for (let y = bb.y0; y <= bb.y1; y++) {
      let on = false; const r = y * W;
      for (let x = bb.x0; x <= bb.x1; x++) { const d = g[r + x] < 128; if (d) { ink++; if (!on) runs++; } on = d; }
    }
    return { run: runs ? ink / runs : 0, fill: ink / Math.max(1, (bb.x1 - bb.x0 + 1) * (bb.y1 - bb.y0 + 1)) };
  }

  /** Paper brightness around each spot of the page as scanned, from wide blocks: a grey band or box behind
   *  some text is shading, not paper. */
  function paperOf(raw, W, H) {
    const B = 64; const bw = Math.ceil(W / B); const bh = Math.ceil(H / B);
    const mean = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let s = 0; let c = 0;
        for (let y = by * B; y < Math.min(H, by * B + B); y += 4) for (let x = bx * B; x < Math.min(W, bx * B + B); x += 4) { s += raw[y * W + x]; c++; }
        mean[by * bw + bx] = s / c;
      }
    }
    const p = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let mx = 0;
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
          const yy = by + dy; const xx = bx + dx;
          if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) mx = Math.max(mx, mean[yy * bw + xx]);
        }
        p[by * bw + bx] = mx;
      }
    }
    // How much the paper itself changes across the page: a lot in a phone photo (light falls unevenly).
    let lo = 255; let hi = 0;
    for (let by = 1; by < bh - 1; by++) for (let bx = 1; bx < bw - 1; bx++) { lo = Math.min(lo, p[by * bw + bx]); hi = Math.max(hi, p[by * bw + bx]); }
    const at = (x, y) => p[Math.min(bh - 1, Math.max(0, Math.floor(y / B))) * bw + Math.min(bw - 1, Math.max(0, Math.floor(x / B)))];
    at.range = hi - lo;
    return at;
  }

  /** The background of a box when it is shaded evenly (a grey band behind a heading or a table row): the
   *  Word colour for it, or '' for plain paper. */
  function shadeOf(raw, W, H, paper, x0, y0, x1, y1) {
    x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W - 1, Math.round(x1)); y0 = Math.max(0, Math.round(y0)); y1 = Math.min(H - 1, Math.round(y1));
    const vals = [];
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 3) vals.push(raw[y * W + x]);
    if (vals.length < 40) return '';
    vals.sort((a, b) => a - b);
    // Letters cover part of the box; the paper behind them is the brighter half.
    const bg = vals[Math.floor(vals.length * 0.7)]; const hi = vals[Math.floor(vals.length * 0.92)];
    const pp = paper((x0 + x1) / 2, (y0 + y1) / 2);
    const d = pp - bg;
    // Even the brightest spots are darker than the paper around: the whole box is shaded.
    if (d < 10 || bg < 150 || pp - hi < 7) return '';
    const hx = Math.round(Math.max(200, 255 - d)).toString(16).padStart(2, '0').toUpperCase();
    return hx + hx + hx;
  }

  /** Words of one OCR line, cleaned of specks → pieces of text (split at wide gaps) with their size.
   *  Pieces Tesseract was unsure of are marked weak: their spot is read again on its own. */
  let lineSeq = 0;
  function linePieces(words, g, W, pi, minConf = 0) {
    // Specks and smudges come out as junk "words" (~~, ©, |, 0, he) that Tesseract itself is unsure of.
    words = words.filter((x) => {
      const letters = nLetters(x.text);
      if (!letters) return x.conf != null && x.conf >= 88;
      if (letters <= 2 && x.conf != null && x.conf < 30) return false;
      // A lone Arabic letter (other than و) that Tesseract is not sure of is a smudge.
      if (letters === 1 && isRtl(x.text) && x.text !== 'و' && x.conf != null && x.conf < 75) return false;
      return true;
    });
    if (!words.length) return [];
    const ems = words.map((x) => wordEm(g, W, x)).filter((v) => v > 0);
    const hs = words.map((x) => x.bbox.y1 - x.bbox.y0);
    const other = (ws) => median(ws.map((x) => x.bbox.y1 - x.bbox.y0)) * (isRtl(ws.map((x) => x.text).join(" ")) ? OTHER_EM : 0.8);
    let em = ems.length ? median(ems) : other(words);
    // A pen stroke or a stamp read as a letter is far taller than the words around it.
    if (words.length >= 2) {
      const ref = median(hs);
      words = words.filter((x) => x.bbox.y1 - x.bbox.y0 <= Math.max(ref, em) * 1.8);
      if (!ems.length && words.length) em = other(words);
    }
    const rtl = isRtl(words.map((x) => x.text).join(' '));
    const src = ++lineSeq;
    for (const x of words) { const s = strokeOf(g, W, x.bbox); x.run = s.run / (em || 1); x.fill = s.fill; }
    // A wide gap splits a line into pieces: a label and its value, two blocks side by side, table cells.
    const parts = [[]];
    for (const [k, x] of words.entries()) {
      if (k) {
        const q = words[k - 1];
        const gap = rtl ? q.bbox.x0 - x.bbox.x1 : x.bbox.x0 - q.bbox.x1;
        // Justified Arabic lines stretch the spaces, so they need a wider gap.
        if (gap > em * (rtl ? 2.5 : 1.5)) parts.push([]);
      }
      parts[parts.length - 1].push(x);
    }
    return parts.map((ws) => {
      const conf = ws.reduce((t, x) => t + (x.conf || 0), 0) / ws.length;
      // Noise in an empty area reads as a run of 1-2 letter fragments; real lines have real words.
      const frag = ws.length >= 4 && ws.filter((x) => nLetters(x.text) <= 2 && (x.conf == null || x.conf < 85)).length / ws.length >= 0.6;
      const weak = frag || conf < minConf || (ws.length >= 2 ? conf < 45 : conf < 40);
      const bb = { x0: Math.min(...ws.map((x) => x.bbox.x0)), x1: Math.max(...ws.map((x) => x.bbox.x1)),
        y0: Math.min(...ws.map((x) => x.bbox.y0)), y1: Math.max(...ws.map((x) => x.bbox.y1)) };
      return { words: ws, em, pi, rtl: isRtl(ws.map((x) => x.text).join(' ')), weak, conf, bb, src };
    });
  }

  async function readScan(m, page, ctx, w) {
    const { dpi, lang } = ctx;
    const pix = P.render(m, page, dpi, 'gray');
    const { w: W, h: H } = pixGray(pix);
    let { g } = pixGray(pix);
    // The page as scanned is kept for its shading (cleaning turns grey bands white).
    let raw = ctx.layout === false ? null : g.slice();
    if (ctx.clean !== false) cleanGray(g, W, H, dpi);
    // A page scanned or photographed a little crooked is turned straight, so table rules run level.
    const deg = skewAngle(g, W, H);
    if (deg) { g = rotateGray(g, W, H, deg); if (raw) raw = rotateGray(raw, W, H, deg); }
    let grids = ctx.tables === false ? [] : findGrid(g, W, H, dpi);
    const hrules = grids.hrules || [];
    for (const t of grids) eraseGrid(g, W, t);
    const png = await grayPNG(g, W, H);
    // rotateAuto straightens what is still crooked (not when tables were found: their cells need these exact positions).
    const { data } = await w.recognize(png, { rotateAuto: !deg && !grids.length }, { text: true, blocks: true });
    if (grids.some((t) => t.open)) {
      const all = [];
      for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const x of l.words || []) all.push({ text: clean(x.text), conf: x.confidence, bbox: x.bbox });
      grids = grids.filter((t) => !t.open || openColumns(t, all, dpi));
    }
    const px2pt = 72 / dpi;
    const recheck = lang.includes('ara') && lang !== 'ara';
    let bmp = null;
    let recs = [];
    let pi = 0;
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs || []) {
        pi++;
        for (const l of p.lines || []) {
          let words = (l.words || []).map((x) => ({ text: clean(x.text), conf: x.confidence, bbox: x.bbox }));
          // Words inside a table go to their cell as they are; weak cells are read again below.
          if (grids.length) words = words.filter((x) => !wordToCell(grids, x));
          if (!words.length) continue;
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
              const g2 = c.getContext('2d'); g2.fillStyle = '#fff'; g2.fillRect(0, 0, cw, ch);
              g2.drawImage(bmp, x, y, cw, ch, 0, 0, cw, ch);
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
              const run = words.slice(a, z + 1).sort((p2, q) => q.bbox.x1 - p2.bbox.x1);
              words.splice(a, run.length, ...run);
              a = z;
            }
            words = words.filter((x) => x.text);
          }
          if (words.length) recs.push(...linePieces(words, g, W, pi));
        }
      }
    }
    if (bmp) bmp.close();
    // Spots Tesseract could not make out (text beside a logo, under a stamp, white on a dark box) are read
    // again on their own, as one block. What is still unclear after that is left out.
    if (ctx.layout !== false) recs = await rereadWeak(recs, g, W, H, lang, ctx, () => ++pi);
    recs = recs.filter((r) => !r.weak);
    // Big letters that Tesseract is unsure of are pen marks or stamps, not headings.
    const bodyEm = median(recs.map((r) => r.em));
    recs = recs.filter((r) => !(r.em > bodyEm * 2.2 && r.conf < 60) && !(r.em < bodyEm * 0.45 && r.conf < 80));
    // With Arabic ticked, pen strokes on a page in a Latin script come back as stray Arabic letters:
    // on such a page, short or unsure Arabic pieces are dropped.
    const recText = (r) => r.words.map((x) => x.text).join(' ');
    const latinN = recs.reduce((s, r) => s + (recText(r).match(/[A-Za-zÀ-ɏ]/g) || []).length, 0);
    const arabN = recs.reduce((s, r) => s + (recText(r).match(/[؀-ۿ]/g) || []).length, 0);
    if (latinN > 200 && latinN >= arabN * 6) {
      const arab = (t) => (t.match(/[؀-ۿ]/g) || []).length;
      recs = recs.filter((r) => { const a = arab(recText(r)); return !a || (a >= 4 && r.conf >= 75) || a * 2 < nLetters(recText(r)); });
      // A stray Arabic word inside a Latin line goes, the line stays.
      for (const r of recs) {
        const a = arab(recText(r));
        if (a && a * 2 < nLetters(recText(r))) r.words = r.words.filter((x) => !arab(x.text) || (arab(x.text) >= 3 && x.conf >= 80));
      }
    }
    if (grids.length) await rereadCells(grids, g, W, H, lang, ctx);
    // Bold: strokes clearly thicker than the usual text of this page, for the size of the letters.
    const sample = recs.flatMap((r) => r.words.filter((x) => x.fill < 0.45 && (x.conf || 0) >= 60 && nLetters(x.text) >= 3).map((x) => x.run));
    // The usual stroke is taken from the lighter part of the page, so a page with many bold words still has a fair measure.
    const usual = sample.length >= 5 ? sample.sort((a, b) => a - b)[Math.floor(sample.length * 0.3)] : 0;
    let paper = raw ? paperOf(raw, W, H) : null;
    // On unevenly lit photos, darker spots are shadows, not grey shading.
    if (paper && paper.range > 30) paper = null;
    const shadePx = (x0, y0, x1, y1) => (paper ? shadeOf(raw, W, H, paper, x0, y0, x1, y1) : '');
    const lines = [];
    for (const r of recs) {
      // A piece is bold when its letters on the whole are thick; single words differ from it only when clearly so.
      const lw = r.words.filter((x) => nLetters(x.text) >= 2 && x.fill < 0.6);
      const n = lw.reduce((t, x) => t + nLetters(x.text), 0);
      const mean = n ? lw.reduce((t, x) => t + x.run * nLetters(x.text), 0) / n : 0;
      const pieceBold = !!usual && mean > usual * 1.2;
      let prevBold = pieceBold;
      for (const x of r.words) {
        // Marks and short words take the boldness of the word before them.
        if (r.rtl) x.bold = pieceBold;
        else if (nLetters(x.text) < 3 || x.fill >= 0.6 || !usual) x.bold = prevBold;
        else x.bold = pieceBold ? x.run > usual * 1.12 : x.run > usual * 1.6;
        prevBold = x.bold;
      }
      const ws = r.words;
      // Height from the words of normal height.
      const tall = ws.filter((x) => x.bbox.y1 - x.bbox.y0 <= r.em * 1.4);
      const yb = tall.length ? tall : ws;
      const bb = { x0: r.bb.x0, x1: r.bb.x1, y0: Math.min(...yb.map((x) => x.bbox.y0)), y1: Math.max(...yb.map((x) => x.bbox.y1)) };
      const runs = [];
      for (const x of ws) { const last = runs[runs.length - 1]; if (last && last.bold === x.bold) last.text += ' ' + x.text; else runs.push({ text: x.text, bold: x.bold }); }
      const pad = r.em * 0.3;
      lines.push({ text: ws.map((x) => x.text).join(' '), x0: bb.x0 * px2pt, x1: bb.x1 * px2pt, y0: bb.y0 * px2pt, y1: bb.y1 * px2pt,
        size: r.em * px2pt, bold: runs.every((x) => x.bold), runs: runs.length > 1 ? runs : null, para: r.pi, src: r.src, rtl: r.rtl,
        fill: shadePx(bb.x0 - pad, bb.y0 - pad, bb.x1 + pad, bb.y1 + pad) });
    }
    if (ctx.debug) Object.assign(ctx.debug, { recs, hrules, usual, lines, blocks: data.blocks });
    const items = grids.map((t) => scanTable(t, px2pt));
    let rest = lines;
    let bounds = null;
    if (lines.length) {
      const xs0 = lines.map((l) => l.x0).sort((a, b) => a - b); const xs1 = lines.map((l) => l.x1).sort((a, b) => a - b);
      bounds = { left: xs0[Math.floor((xs0.length - 1) * 0.05)], right: xs1[Math.ceil((xs1.length - 1) * 0.95)] };
    }
    if (ctx.layout !== false && lines.length) {
      rest = scanAligned(lines, items, {
        rules: hrules.map((q) => ({ x0: q.x0 * px2pt, x1: q.x1 * px2pt, y: ((q.y0 + q.y1) / 2) * px2pt })).sort((a, b) => a.y - b.y),
        shade: paper ? (x0, y0, x1, y1) => shadePx(x0 / px2pt, y0 / px2pt, x1 / px2pt, y1 / px2pt) : null,
        pageL: bounds.left, pageR: bounds.right,
      });
    }
    if (ctx.layout !== false && rest.length) rest = joinPieces(sideBySide(rest, items, bounds));
    // OCR line boxes change height with tall letters and marks, so only a big jump means a new size.
    const paras = groupLines(rest, 0.35, bounds).concat(items);
    return { paras, words: paras.reduce((s, p) => s + (p.text ? p.text.split(/\s+/).length : 0), 0) };
  }

  /** Pieces of one line that ended up in no table go back together as the line they came from
   *  (a paragraph number and its text, a label and its value). */
  function joinPieces(lines) {
    const out = []; const seen = new Map();
    for (const l of lines) {
      const prev = seen.get(l.src);
      // Far apart on the line (a date on the right, a footer code), the pieces stay apart.
      const far = prev && Math.max(l.x0 - prev.x1, prev.x0 - l.x1) > Math.max(l.size, prev.size) * 4;
      if (!prev || far) { const c = { ...l }; seen.set(l.src, c); out.push(c); continue; }
      const a = (l.rtl ? l.x0 > prev.x0 : l.x0 < prev.x0) ? [l, prev] : [prev, l];
      const runs = [...(a[0].runs || [{ text: a[0].text, bold: !!a[0].bold }]), ...(a[1].runs || [{ text: a[1].text, bold: !!a[1].bold }]).map((r, k) => (k ? r : { ...r, text: ' ' + r.text }))];
      const merged = [];
      for (const r of runs) { const last = merged[merged.length - 1]; if (last && last.bold === r.bold) last.text += r.text; else merged.push({ ...r }); }
      Object.assign(prev, { text: a[0].text + ' ' + a[1].text, x0: Math.min(prev.x0, l.x0), x1: Math.max(prev.x1, l.x1), y0: Math.min(prev.y0, l.y0), y1: Math.max(prev.y1, l.y1),
        bold: merged.every((r) => r.bold), runs: merged.length > 1 ? merged : null, fill: prev.fill === l.fill ? prev.fill : '' });
    }
    return out;
  }

  /** Two blocks side by side (a logo or a sender on the left, an address on the right): a table without
   *  lines, one cell for each block, so both stay where they are on the page. */
  function sideBySide(lines, items, bounds) {
    const L = bounds.left; const R = bounds.right; const W = R - L || 1;
    const sorted = lines.slice().sort((a, b) => a.y0 - b.y0);
    const used = new Set();
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      if (used.has(a) || a.x0 - L < W * 0.4 || isRtl(a.text)) continue;
      const right = [a]; let y1 = a.y1;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        if (b.y0 - y1 > (b.y1 - b.y0) * 2.5) break;
        if (!used.has(b) && b.x0 - L >= W * 0.4) { right.push(b); y1 = Math.max(y1, b.y1); }
      }
      const gx = Math.min(...right.map((l) => l.x0));
      const left = sorted.filter((l) => !right.includes(l) && !used.has(l) && l.y1 > a.y0 - 2 && l.y0 < y1 + 2);
      // Only when nothing on the left runs into the right block (body text across the page does).
      if (right.length < 2 || !left.length || left.some((l) => l.x1 > gx - 6 || isRtl(l.text))) continue;
      // Both blocks need real words (specks and marks are not a block).
      if (nLetters(left.map((l) => l.text).join('')) < 6 || nLetters(right.map((l) => l.text).join('')) < 6) continue;
      const lx = Math.max(...left.map((l) => l.x1)); const split = (lx + gx) / 2;
      const cell = (ls, x0, x1) => {
        const paras = groupLines(ls, 0.35, { left: x0, right: x1 });
        // Lines that end at the same point but start at different points were right-aligned.
        const e1 = ls.map((l) => l.x1); const e0 = ls.map((l) => l.x0); const tol = (x1 - x0) * 0.03;
        if (ls.length >= 2 && Math.max(...e1) - Math.min(...e1) < tol && Math.max(...e0) - Math.min(...e0) > tol) for (const p of paras) { p.right = true; delete p.indent; delete p.rightIndent; p.center = false; }
        return { paras, text: paras.map((p) => p.text).join(' '), span: 1 };
      };
      const cl = cell(left, L, split); const cr = cell(right, split, R);
      [...left, ...right].forEach((l) => used.add(l));
      items.push({ type: 'table', rows: [[cl, cr]], widths: [split - L, R - split], rtl: false, y: Math.min(a.y0, ...left.map((l) => l.y0)),
        text: cl.text + ' ' + cr.text, size: 10, borders: 'none', frac: 1 });
    }
    return lines.filter((l) => !used.has(l));
  }

  /** Weak pieces close together form a spot that is cut out and read again as one block of text. */
  async function rereadWeak(recs, g, W, H, lang, ctx, nextPi) {
    const weak = recs.filter((r) => r.weak);
    if (!weak.length) return recs;
    const spots = [];
    for (const r of weak.sort((a, b) => a.bb.y0 - b.bb.y0)) {
      const d = r.em;
      const s = spots.find((q) => r.bb.x0 < q.x1 + d && r.bb.x1 > q.x0 - d && r.bb.y0 < q.y1 + d * 1.5 && r.bb.y1 > q.y0 - d * 1.5);
      if (s) { s.x0 = Math.min(s.x0, r.bb.x0); s.x1 = Math.max(s.x1, r.bb.x1); s.y0 = Math.min(s.y0, r.bb.y0); s.y1 = Math.max(s.y1, r.bb.y1); s.em = Math.max(s.em, d); s.recs.push(r); } else spots.push({ ...r.bb, em: d, recs: [r] });
    }
    const strong = recs.filter((r) => !r.weak);
    const out = strong.slice();
    let budget = 8;
    for (const s of spots) {
      if (budget-- <= 0 || (s.x1 - s.x0) * (s.y1 - s.y0) > W * H * 0.25) continue;
      s.got = 0;
      const P = Math.round(s.em * 0.5);
      const x0 = Math.max(0, s.x0 - P); const y0 = Math.max(0, s.y0 - P); const x1 = Math.min(W - 1, s.x1 + P); const y1 = Math.min(H - 1, s.y1 + P);
      const cw = x1 - x0 + 1; const ch = y1 - y0 + 1;
      if (cw < 8 || ch < 8) continue;
      const cg = new Uint8ClampedArray(cw * ch);
      let sum = 0;
      for (let y = 0; y < ch; y++) { cg.set(g.subarray((y0 + y) * W + x0, (y0 + y) * W + x1 + 1), y * cw); }
      for (const v of cg) sum += v;
      // White letters on a dark box: turned round to dark on white.
      if (sum / cg.length < 120) for (let i = 0; i < cg.length; i++) cg[i] = 255 - cg[i];
      const img = await grayPNG(cg, cw, ch);
      const res = await (await getWorker(lang, ctx.ui, '6')).recognize(img, {}, { text: true, blocks: true });
      const inStrong = (x) => { const cx = (x.bbox.x0 + x.bbox.x1) / 2; const cy = (x.bbox.y0 + x.bbox.y1) / 2; return strong.some((r) => cx > r.bb.x0 && cx < r.bb.x1 && cy > r.bb.y0 && cy < r.bb.y1); };
      for (const b of res.data.blocks || []) {
        for (const p of b.paragraphs || []) {
          const pi = nextPi();
          for (const l of p.lines || []) {
            const words = (l.words || []).map((x) => ({ text: clean(x.text), conf: x.confidence,
              bbox: { x0: x.bbox.x0 + x0, x1: x.bbox.x1 + x0, y0: x.bbox.y0 + y0, y1: x.bbox.y1 + y0 } })).filter((x) => x.text && !inStrong(x));
            if (words.length) { const got = linePieces(words, g, W, pi, 50).filter((x) => !x.weak); s.got += got.length; out.push(...got); }
          }
        }
      }
    }
    // A spot that gave nothing better keeps the words of it that Tesseract was fairly sure of.
    for (const s of spots) {
      if (s.got) continue;
      for (const r of s.recs) if (r.words.every((x) => (x.conf || 0) >= 20 && nLetters(x.text) >= 3)) { r.weak = false; out.push(r); }
    }
    return out;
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

  /** Text runs of one paragraph or cell: bold where the page has bold (a bold heading stays bold). */
  function runsXml(p, rtl, half, font, allBold) {
    const runs = p.runs && !allBold ? p.runs : [{ text: p.text, bold: allBold || p.bold }];
    // Arabic letters look smaller than Latin ones at the same size, so Arabic gets 2 pt more.
    return runs.filter((r) => r.text).map((r) => `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${r.bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${half}"/><w:szCs w:val="${half + 4}"/>${rtl ? '<w:rtl/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`).join('');
  }
  const shdXml = (fill) => (fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '');

  function paraXml(p, size, font) {
    const rtl = isRtl(p.text);
    const half = Math.round(size.pt * 2);
    const bullet = !size.heading && BULLET.test(p.text);
    const item = !bullet && !size.heading && LIST.test(p.text);
    if (bullet) {
      p = { ...p, text: p.text.replace(BULLET, '') };
      if (p.runs) p.runs = p.runs.map((r, k) => (k ? r : { ...r, text: r.text.replace(BULLET, '') }));
    }
    const ind = item ? '<w:ind w:left="360" w:hanging="360"/>' : p.indent && !bullet ? `<w:ind w:left="${Math.round(p.indent * 20)}"/>` : p.rightIndent ? `<w:ind w:right="${Math.round(p.rightIndent * 20)}"/>` : '';
    const jc = p.center ? 'center' : p.right ? 'right' : '';
    // Word wants these in schema order: keepNext, numPr, shd, bidi, spacing, ind, jc.
    const pPr = '<w:pPr>' + (size.heading ? '<w:keepNext/>' : '')
      + (bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '')
      + shdXml(p.fill)
      + (rtl ? '<w:bidi/>' : '')
      + `<w:spacing w:after="${size.heading ? 160 : bullet || item ? 60 : 120}" w:line="276" w:lineRule="auto"/>`
      + ind + (jc ? `<w:jc w:val="${jc}"/>` : '') + '</w:pPr>';
    return `<w:p>${pPr}${runsXml(p, rtl, half, font, !!p.bold)}</w:p>`;
  }

  /** A table: borders like a normal Word table; right-to-left tables are laid out from the right. */
  /** A table: borders like a normal Word table; right-to-left tables are laid out from the right.
   *  Tables read from a scan keep their look: no lines when the page has none (two blocks side by side),
   *  only the outer box when that is all the page shows, grey rows where the page has them. */
  function tableXml(t, font, sz) {
    const TOTAL = Math.round(9638 * Math.min(1, t.frac || 1)); // A4 width minus the margins, in twentieths of a point
    const sum = t.widths.reduce((a, b) => a + b, 0) || 1;
    let grid = t.widths.map((w) => Math.max(300, Math.round((w / sum) * TOTAL)));
    let rows = t.rows;
    if (t.rtl) { grid = grid.slice().reverse(); rows = rows.map((r) => r.slice().reverse()); }
    const line = (n, c) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="${c}"/>`;
    const nil = (n) => `<w:${n} w:val="nil"/>`;
    const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
    const borders = t.borders === 'none' ? sides.map(nil).join('')
      : t.borders === 'box' ? sides.map((n, k) => (k < 4 ? line(n, 'BFBFBF') : nil(n))).join('')
        : sides.map((n) => line(n, '808080')).join('');
    const cellXml = (cell, c0, fill) => {
      const w = grid.slice(c0, c0 + cell.span).reduce((a, x) => a + x, 0);
      const rtl = isRtl(cell.text);
      const half = cell.size && sz ? Math.round(sz(cell.size).pt * 2) : 20;
      const jc = !rtl && cell.align && cell.align !== 'left' ? `<w:jc w:val="${cell.align}"/>` : '';
      const tcPr = `<w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cell.span > 1 ? `<w:gridSpan w:val="${cell.span}"/>` : ''}${shdXml(cell.fill || fill)}</w:tcPr>`;
      // A block of several paragraphs (side-by-side blocks) keeps its own paragraphs, sizes and alignment.
      if (cell.paras) return `<w:tc>${tcPr}${cell.paras.map((q) => paraXml(q, sz ? sz(q.size) : { pt: 12, heading: false }, font)).join('') || '<w:p/>'}</w:tc>`;
      return `<w:tc>${tcPr}<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="20" w:after="20"/>${jc}</w:pPr>${cell.text ? runsXml(cell, rtl, half, font, !!cell.bold) : ''}</w:p></w:tc>`;
    };
    const trs = rows.map((row, r) => {
      let c0 = 0;
      const fill = t.fills && t.fills[r];
      return `<w:tr>${row.map((cell) => { const x = cellXml(cell, c0, fill); c0 += cell.span; return x; }).join('')}</w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${t.rtl ? '<w:bidiVisual/>' : ''}<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${trs}</w:tbl><w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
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
        if (p.type === 'table') body += tableXml(p, font, sz);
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

  // ---------------------------------------------------------------- writing the .xlsx
  /** A cell that holds only a number becomes a real number (sums work); leading zeros and codes stay text. */
  function asNumber(s) {
    const t0 = String(s || '').trim();
    // 1.234,50 or 45,00: a decimal comma.
    const eu = t0.match(/^([-+]?)(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})$/);
    const t = eu ? eu[1] + eu[2].replace(/\./g, ',') + '.' + eu[3] : t0;
    const m = t.match(/^([-+]?)((?:\d{1,3}(?:,\d{3})+)|\d+)(?:\.(\d+))?$/);
    if (!m || (/^0\d/.test(m[2]))) return null;
    const v = Number(m[1] + m[2].replace(/,/g, '') + (m[3] ? '.' + m[3] : ''));
    if (!Number.isFinite(v) || m[2].replace(/,/g, '').length > 15) return null;
    const dec = m[3] ? '.' + '0'.repeat(m[3].length) : '';
    return { v, fmt: (m[2].includes(',') ? '#,##0' : '0') + dec };
  }

  /** The first table of a page that holds most of it: a long table that runs over several pages
   *  (a statement, a price list) continues on the same sheet instead of starting a new one. */
  const mainTable = (items) => items.filter((x) => x.type === 'table' && x.borders !== 'none')
    .sort((a, b) => b.rows.length * b.widths.length - a.rows.length * a.widths.length)[0];
  const rowText = (row) => row.map((c) => (c.text || '').trim()).join('|');

  async function buildXlsx(pages, { font, title, header, footer, pageNum, pictures }) {
    const ExcelJS = await FM.excel();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'File Manager Toolkit'; wb.title = title;
    const all = pages.flat().flatMap((p) => (p.type === 'block' ? p.paras : p.type ? [] : [p]));
    const sz = sizeMap(all.length ? all : [{ size: 11, text: 'x' }]);
    // Each sheet reads right to left when its pages are mostly Arabic.
    const rtlOf = (items) => { const t = items.map((p) => p.text || '').join(' '); return (t.match(/[؀-ۿ]/g) || []).length > (t.match(/[A-Za-z]/g) || []).length; };
    const TOTAL = 92; // A4 text width in Excel column units (about one digit each)
    const hfText = (s) => String(s).replace(/&/g, '&&');

    // Pages that carry on the table of the page before share its sheet.
    const groups = [];
    for (const [i, items] of pages.entries()) {
      const prev = groups[groups.length - 1];
      const firstBig = items.find((x) => x.type === 'table' || (x.text && x.text.trim().length > 2));
      const t = mainTable(items);
      if (prev && prev.table && t && firstBig === t && t.widths.length === prev.table.widths.length && groups.length) {
        prev.pages.push(i); prev.table = t;
      } else groups.push({ pages: [i], table: t });
    }

    for (const [gi, g] of groups.entries()) {
      const p0 = g.pages[0] + 1; const p1 = g.pages[g.pages.length - 1] + 1;
      const rtlBook = rtlOf(g.pages.flatMap((i) => pages[i]));
      const name = (p0 === p1 ? `Page ${p0}` : `Pages ${p0}-${p1}`).slice(0, 31);
      const ws = wb.addWorksheet(groups.length > 1 ? name : (title || 'Sheet1').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1', {
        views: [{ rightToLeft: rtlBook, showGridLines: false }],
        pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
      });
      if (header) ws.headerFooter.oddHeader = '&C' + hfText(header);
      if (footer || pageNum) ws.headerFooter.oddFooter = '&C' + (footer ? hfText(footer) : '') + (pageNum ? (footer ? '  ' : '') + '&P' : '');
      // Columns follow the biggest table of the sheet, so its cells line up with Excel's columns.
      const t0 = mainTable(g.pages.flatMap((i) => pages[i]));
      let widths;
      if (t0) {
        const sum = t0.widths.reduce((a, b) => a + b, 0) || 1;
        widths = t0.widths.map((w) => Math.max(4, Math.round((w / sum) * TOTAL * Math.min(1, t0.frac || 1) * 10) / 10));
        // A right-to-left sheet starts at the right, so its first column is the page's last.
        if (rtlBook) widths.reverse();
      } else widths = Array(8).fill(TOTAL / 8);
      const setCols = () => { ws.columns = widths.map((w) => ({ width: w })); };
      setCols();
      const NC = () => widths.length;
      const edge = (k) => widths.slice(0, k).reduce((a, b) => a + b, 0);
      const colAt = (chars) => { let k = 0; while (k < NC() - 1 && edge(k + 1) <= chars + widths[k] * 0.3) k++; return k + 1; };
      const need = (n) => { while (widths.length < n) widths.push(12); setCols(); };

      let r = 1;
      const fontOf = (pt, bold, rtl) => ({ name: font, size: Math.round((rtl ? pt + 1 : pt) * 2) / 2, bold: !!bold });
      const richOf = (p, pt, rtl) => {
        if (p.runs && !p.bold && p.runs.some((x) => x.bold) && p.runs.some((x) => !x.bold && x.text.trim())) {
          return { richText: p.runs.filter((x) => x.text).map((x) => ({ text: x.text, font: fontOf(pt, x.bold, rtl) })) };
        }
        return null;
      };
      const fillOf = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + hex } });
      const height = (row, pt, lines = 1) => { const h = Math.max(15, Math.ceil(pt * 1.35 * lines)); if (!row.height || row.height < h) row.height = h; };
      const bullet = (s) => s.replace(BULLET, '• ');

      const putPara = (p, startCol = 1, endCol = NC(), forceRight = false) => {
        const size = sz(p.size);
        const rtl = isRtl(p.text);
        const text = bullet(p.text);
        const row = ws.getRow(r);
        const span = edge(endCol) - edge(startCol - 1);
        const fits = text.length * (size.pt / 11) <= span * 1.05;
        let col = startCol;
        const al = { vertical: 'top', readingOrder: rtl ? 'rtl' : 'ltr' };
        if (p.center && fits) { if (endCol > startCol) ws.mergeCells(r, startCol, r, endCol); al.horizontal = 'center'; }
        else if ((p.right || forceRight) && fits && !rtl) { col = rtlBook ? startCol : endCol; al.horizontal = 'right'; }
        else if (!fits) {
          if (endCol > startCol) ws.mergeCells(r, startCol, r, endCol);
          al.wrapText = true; al.horizontal = p.center ? 'center' : rtl ? 'right' : 'left';
          height(row, size.pt, Math.ceil((text.length * (size.pt / 11)) / (span * 0.95)));
        } else if (p.indent && !rtl) col = Math.min(endCol, startCol - 1 + colAt(p.indent / 5.25 + edge(startCol - 1)) - (startCol - 1));
        const cell = row.getCell(col);
        const rich = richOf({ ...p, runs: p.runs && p.runs.map((x, k) => (k ? x : { ...x, text: bullet(x.text) })) }, size.pt, rtl);
        const num = !rich && asNumber(text);
        cell.value = rich || (num ? num.v : text);
        if (num) cell.numFmt = num.fmt;
        cell.font = fontOf(size.pt, p.bold, rtl);
        cell.alignment = al;
        if (p.fill) for (let c = startCol; c <= endCol; c++) row.getCell(c).fill = fillOf(p.fill);
        height(row, size.pt);
        r++;
      };

      const putTable = (t, skipFirst) => {
        let rows = t.rows; let fills = t.fills || [];
        if (skipFirst) { rows = rows.slice(1); fills = fills.slice(1); }
        const n = t.widths.length;
        // Cells are kept left to right as on the page; a right-to-left sheet starts at the right.
        if (rtlBook) rows = rows.map((row) => row.slice().reverse());
        // Each column of the table starts at the sheet column nearest to where it starts on the page,
        // so a small table beside a big one is not squeezed into the big one's narrow columns.
        const tw = rtlBook ? t.widths.slice().reverse() : t.widths;
        const tsum = tw.reduce((a, b) => a + b, 0) || 1;
        let at = [1]; let acc = 0;
        for (const w of tw) {
          acc += w;
          const chars = (acc / tsum) * TOTAL * Math.min(1, t.frac || 1);
          let k = 1; while (k < NC() && Math.abs(edge(k + 1) - chars) < Math.abs(edge(k) - chars)) k++;
          at.push(Math.max(k + 1, at[at.length - 1] + 1));
        }
        if (at[n] - 1 > NC()) { at = [...Array(n + 1).keys()].map((k) => k + 1); need(n); }
        const last = at[n] - 1;
        const thin = (c) => ({ style: 'thin', color: { argb: 'FF' + c } });
        const sizeCell = (c) => (c.size ? sz(c.size).pt : 10);
        rows.forEach((row, ri) => {
          const xr = ws.getRow(r);
          let tc = 0; let maxPt = 10;
          for (const cell of row) {
            const c0 = at[tc]; const c1 = at[Math.min(n, tc + cell.span)] - 1;
            if (c1 > c0) ws.mergeCells(r, c0, r, c1);
            const x = xr.getCell(c0);
            const rtl = isRtl(cell.text || '');
            const pt = sizeCell(cell); maxPt = Math.max(maxPt, pt);
            const rich = richOf(cell, pt, rtl);
            const num = !rich && asNumber(cell.text);
            x.value = rich || (num ? num.v : (cell.text || '').trim());
            if (num) x.numFmt = num.fmt;
            x.font = fontOf(pt, cell.bold, rtl);
            x.alignment = { vertical: 'top', wrapText: true, readingOrder: rtl ? 'rtl' : 'ltr', horizontal: num && !cell.align ? 'right' : (!rtl && cell.align) || (rtl ? 'right' : 'left') };
            const fill = cell.fill || fills[ri];
            for (let c = c0; c <= c1; c++) {
              const y = xr.getCell(c);
              if (fill) y.fill = fillOf(fill);
              if (t.borders !== 'none') {
                const box = t.borders === 'box';
                const b = {};
                if (!box || ri === 0) b.top = thin(box ? 'BFBFBF' : '808080');
                if (!box || ri === rows.length - 1) b.bottom = thin(box ? 'BFBFBF' : '808080');
                if (!box || c === 1) b.left = thin(box ? 'BFBFBF' : '808080');
                if (!box || c === last) b.right = thin(box ? 'BFBFBF' : '808080');
                y.border = b;
              }
            }
            // Wrapped text: rows get taller when a cell's text is longer than its column.
            const w = edge(c1) - edge(c0 - 1);
            const len = (cell.text || '').length * (pt / 11);
            height(xr, pt, Math.max(1, Math.ceil(len / Math.max(4, w * 0.95))));
            tc += cell.span;
          }
          height(xr, maxPt);
          r++;
        });
      };

      // Blocks side by side (a logo beside an address): each block keeps its own column.
      const putSide = (t) => {
        const sum = t.widths.reduce((a, b) => a + b, 0) || 1;
        let cells = t.rows[0]; let ws0 = t.widths;
        if (rtlBook) { cells = cells.slice().reverse(); ws0 = ws0.slice().reverse(); }
        const start = r; let end = r;
        let acc = 0;
        const spans = cells.map((cell, k) => {
          const a = colAt(acc / sum * TOTAL * (t.frac || 1));
          acc += ws0.slice(k, k + cell.span).reduce((x, y) => x + y, 0);
          return a;
        });
        // Every block gets a column of its own, even when two would start in the same one.
        for (let k = 1; k < spans.length; k++) spans[k] = Math.max(spans[k], spans[k - 1] + 1);
        need(spans[spans.length - 1]);
        cells.forEach((cell, k) => {
          r = start;
          const from = spans[k]; const to = k + 1 < spans.length ? Math.max(from, spans[k + 1] - 1) : NC();
          for (const q of cell.paras || [{ text: cell.text || '', size: cell.size || 10, bold: cell.bold }]) putPara(q, from, to, false);
          end = Math.max(end, r);
        });
        r = end;
      };

      let lastTable = null;
      for (const [k, pi] of g.pages.entries()) {
        for (const p of pages[pi]) {
          if (p.type === 'table') {
            if (p.borders === 'none' && p.rows.length === 1 && p.rows[0].some((c) => c.paras)) { putSide(p); continue; }
            const cont = k > 0 && p === mainTable(pages[pi]) && lastTable && p.rows.length && lastTable.rows.length && rowText(p.rows[0]) === rowText(lastTable.rows[0]);
            if (r > 1 && !(k > 0 && p === mainTable(pages[pi]))) r++;
            putTable(p, cont);
            lastTable = p;
            r++;
          } else if (p.type === 'image') {
            if (!pictures) continue;
            const kk = Math.min(1, 481.9 / p.w);
            const wpx = p.w * kk * 1.333; const hpx = p.h * kk * 1.333;
            let bin = ''; const u = p.data instanceof Uint8Array ? p.data : new Uint8Array(p.data);
            for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
            const ext = p.ext === 'jpeg' ? 'jpeg' : 'png';
            const id = wb.addImage({ base64: `data:image/${ext};base64,` + btoa(bin), extension: ext });
            ws.addImage(id, { tl: { col: 0, row: r - 1 }, ext: { width: wpx, height: hpx }, editAs: 'oneCell' });
            r += Math.ceil(hpx / 20) + 1;
          } else if (p.type === 'block') {
            for (const q of p.paras) putPara(q);
          } else {
            if (sz(p.size).heading && r > 1) r++;
            putPara(p);
          }
        }
        if (k < g.pages.length - 1 && !(pages[g.pages[k + 1]] && mainTable(pages[g.pages[k + 1]]))) r++;
      }
      if (r === 1) ws.getCell(1, 1).value = '';
    }
    const buf = await wb.xlsx.writeBuffer();
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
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
    const excel = val('out') === 'excel';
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
    let scanMs = 0; let scanTotal = 0; let pagesTotal = 0; let fixedTotal = 0; let stopped = false; let scanTables = 0;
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
              scanTables += r.paras.filter((x) => x.type === 'table').length;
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
        const blob = excel ? await buildXlsx(kept, { font, title: base, pictures, ...hf }) : await buildDocx(kept, { breaks, font, title: base, ...hf });
        const bits = [];
        if (typed) bits.push(`${typed} page(s) with text`);
        if (scanned) bits.push(`${scanned} scanned page(s) read`);
        if (tables) bits.push(`${tables} table(s)`);
        if (images) bits.push(`${images} picture(s)`);
        if (fixed) bits.push(`${fixed} page(s) re-read for clean text`);
        if (empty) bits.push(`${empty} with nothing to read`);
        if (kept.length < list.length) bits.push(`stopped: ${list.length - kept.length} page(s) not read`);
        out.push({ name: FMKit.safeName(base + (excel ? '.xlsx' : '.docx')), blob, folder: it.folder, note: bits.join(', '), noteKind: words && kept.length === list.length ? 'good' : 'warn', words });
        if (ctx.stop) break;
      }
    } finally {
      stopBtn.remove();
    }
    ui.progress(1, 1);
    // Counted in the usage sheet, so slow or wrong runs can be traced to scanned files, broken text or size.
    const bucket = (x) => (x <= 1 ? String(x) : x <= 5 ? '2-5' : x <= 20 ? '6-20' : x <= 50 ? '21-50' : '50plus');
    FM.log('pdf2word-pages-' + bucket(pagesTotal));
    if (excel) FM.log('pdf2word-excel');
    if (scanTotal) {
      FM.log('pdf2word-scanned-' + bucket(scanTotal));
      const per = scanMs / scanTotal / 1000;
      FM.log('pdf2word-sec-per-scan-' + (per < 5 ? 'under5' : per < 15 ? '5-15' : per < 30 ? '15-30' : 'over30'));
    }
    if (fixedTotal) FM.log('pdf2word-reread-' + bucket(fixedTotal));
    if (scanTables) FM.log('pdf2word-scan-tables-' + bucket(scanTables));
    if (stopped) FM.log('pdf2word-stopped');
    const total = (performance.now() - t0) / 1000;
    FM.log('pdf2word-total-' + (total < 30 ? 'under30s' : total < 120 ? '30s-2m' : total < 600 ? '2-10m' : 'over10m'));
    return out;
  }

  FMKit.init({
    key: 'pdf2word', accept: 'pdf', runLabel: 'Convert to Word', makes: null, busyTitle: 'Reading the pages…',
    run,
    zipName: () => (val('out') === 'excel' ? 'excel' : 'word'),
    doneText: (outs) => {
      const words = outs.reduce((s, x) => s + (x.words || 0), 0);
      return words ? `About ${words.toLocaleString('en')} words. ${val('out') === 'excel' ? 'Open the file in Excel, Google Sheets or LibreOffice: tables are in real cells.' : 'Open the file in Word, Google Docs or LibreOffice and edit it.'}` : 'No text was found. Try "Read every page" with the right language ticked.';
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
      outLabel();
    },
  });

  // Word or Excel: the button says which, and the Word-only page-break choice hides for Excel.
  function outLabel() {
    const excel = val('out') === 'excel';
    const run = $('kitRun'); if (run) run.textContent = excel ? 'Convert to Excel' : 'Convert to Word';
    const pb = $('pageBreaks'); if (pb && pb.closest('label')) pb.closest('label').hidden = excel;
  }
  // A link from the PDF to Excel page opens with Excel chosen.
  if (/[?&]to=excel\b/.test(location.search)) { const r = document.querySelector('input[name="out"][value="excel"]'); if (r) r.checked = true; }
  outLabel();

  // Exposed for the browser tests.
  window.__pdf2word = { readScan, wordEm, strokeOf, scanAligned, groupLines, getWorker, cleanScan, findGrid, skewAngle, pixGray, cleanGray, rotateGray, fixVisualArabic, isRtl, buildDocx, buildXlsx, asNumber, readTextLayer, looksBroken, textBroken, imageCover };
})();
