/* OCR PDF: reads scanned pages with Tesseract (Arabic, English and more) and lays an invisible text
 * layer over each page, so the PDF can be searched and copied. The pages themselves are not touched. */
(() => {
  'use strict';
  const P = window.PdfOps;
  const { $ } = FM;
  const val = (name) => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;

  function pagesIn(spec, count) {
    if (!spec.trim()) return [...Array(count).keys()];
    try { return P.parsePages(spec, count); } catch (e) {
      if (/outside/.test(e.message)) return P.parsePages(spec, 100000).filter((i) => i < count);
      throw e;
    }
  }
  const langs = () => [...document.querySelectorAll('input[name="lang"]:checked')].map((x) => x.value);

  let worker = null; let workerLang = '';
  async function getWorker(lang, ui) {
    if (worker && workerLang === lang) return worker;
    if (worker) { await worker.terminate(); worker = null; }
    ui.progress(0, 1, 'Loading the reading engine and language files (first time only)…');
    worker = await FM.ocrEngine(lang);
    workerLang = lang;
    return worker;
  }

  /** Concatenated content stream(s) of a page object. */
  function contentOf(pageObj) {
    const c = pageObj.get('Contents');
    if (!c || c.isNull()) return '';
    if (c.isArray()) { let s = ''; c.forEach((x) => { s += x.readStream().asString() + '\n'; }); return s; }
    return c.readStream().asString();
  }

  /** Tesseract writes Arabic words mirrored (matrix -1 0 0 1), and PDF readers then copy them backwards.
   *  Writes every right-to-left line again the usual way: left to right, letters in the order they are seen. */
  const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const PAIR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
  const hex = (t) => [...Array(t.length).keys()].map((i) => t.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('');
  function seen(word) {
    const w = word.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
    if (!RTL.test(w)) return w;
    // numbers and Latin parts keep their own order inside the turned word
    const parts = w.match(/[0-9\u0660-\u0669\u06f0-\u06f9A-Za-z]+(?:[.,:/\-\u066b\u066c][0-9\u0660-\u0669\u06f0-\u06f9A-Za-z]+)*|[\s\S]/g) || [];
    return parts.reverse().map((x) => PAIR[x] || x).join('');
  }
  function rtlLines(content) {
    const T = /(-?1) 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm|(-?[\d.]+) (-?[\d.]+) Td|\/(\S+) ([\d.]+) Tf|([\d.]+) Tz|\[ <([0-9A-Fa-f]*)> \] TJ|\n|BT|ET/g;
    if (!/-1 0 0 1 /.test(content)) return content;
    let out = ''; let last = 0; let from = -1; let dir = 1; let x = 0; let y = 0; let font = ''; let size = 0; let tz = 100; let line = [];
    const num = (n) => String(Math.round(n * 1000) / 1000);
    const flush = () => {
      line.sort((a, b) => a.x - b.x).forEach((w, i) => {
        out += `1 0 0 1 ${num(w.x)} ${num(w.y)} Tm /${w.font} ${w.size} Tf ${num(w.tz)} Tz [ <${hex(w.t)}> ] TJ`;
        const gap = line[i + 1] ? line[i + 1].x - w.x - w.w : 0; // a space exactly as wide as the gap to the next word
        out += gap > 0 ? ` ${num(gap / (w.size * 0.5) * 100)} Tz [ <0020> ] TJ\n` : '\n';
      });
      line = [];
    };
    for (let g; (g = T.exec(content));) {
      if (g[1]) {
        const d = Number(g[1]);
        if (d < 0 && dir > 0) { out += content.slice(last, g.index); from = g.index; }
        if (d > 0 && dir < 0) { flush(); last = g.index; out += `/${font} ${size} Tf ${tz} Tz `; from = -1; }
        dir = d; x = Number(g[2]); y = Number(g[3]);
      } else if (g[4]) { x += dir * Number(g[4]); y += Number(g[5]); }
      else if (g[6]) { font = g[6]; size = Number(g[7]); }
      else if (g[8]) tz = Number(g[8]);
      else if (g[9] !== undefined) {
        if (dir > 0) continue;
        const raw = (g[9].match(/.{4}/g) || []).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
        const all = raw.length * size * 0.5 * tz / 100; // every glyph of this font is half an em wide
        const t = seen(raw);
        if (!t) continue;
        const room = / $/.test(raw) ? all / raw.length : 0; // Tesseract's space after the word
        line.push({ x: x - all + room, y, w: all - room, font, size, t, tz: tz * (raw.length - (room ? 1 : 0)) / t.length });
      } else if (g[0] === '\n') { if (dir < 0) flush(); }
      else if (g[0] === 'ET' && from >= 0) { flush(); last = g.index; from = -1; dir = 1; }
    }
    return out + content.slice(last);
  }

  /** Puts Tesseract's text-only page (an invisible text layer) over a page of doc, scaled to fit. */
  function addTextLayer(m, doc, page, textPdf) {
    const src = new m.PDFDocument(textPdf);
    const sp = src.findPage(0);
    const box = sp.getInheritable('MediaBox');
    const tw = box.get(2).asNumber() - box.get(0).asNumber();
    const th = box.get(3).asNumber() - box.get(1).asNumber();
    const content = rtlLines(contentOf(sp));
    if (!/Tj|TJ/.test(content)) return 0; // nothing was read on this page
    const res = doc.graftObject(sp.getInheritable('Resources'));
    const bbox = doc.newArray();
    [0, 0, tw, th].forEach((v) => bbox.push(v));
    const dict = doc.newDictionary();
    dict.put('Type', doc.newName('XObject'));
    dict.put('Subtype', doc.newName('Form'));
    dict.put('BBox', bbox);
    dict.put('Resources', res);
    const form = doc.addStream(content, dict);
    const name = P.addResource(doc, page.getObject(), 'XObject', form);
    const { W, H } = P.pageSpace(m, page);
    P.appendContent(m, doc, page, `${P.num(W / tw)} 0 0 ${P.num(H / th)} 0 0 cm /${name} Do`);
    return 1;
  }

  async function run(items, ui) {
    const lang = langs().join('+');
    if (!lang) throw new Error('Tick at least one language.');
    const m = await FM.mupdf();
    const dpi = Number(val('dpi'));
    const skip = $('skipText').checked;
    const w = await getWorker(lang, ui);
    const out = [];
    for (const [k, it] of items.entries()) {
      const doc = await FM.openPdf(it.file);
      const n = doc.countPages();
      const list = pagesIn($('optPages').value, n);
      let read = 0; let had = 0; let words = 0;
      for (const [j, i] of list.entries()) {
        ui.progress(k + j / list.length, items.length, `${it.file.name} · reading page ${i + 1} of ${n}`);
        await ui.yield();
        const page = doc.loadPage(i);
        if (skip && page.toStructuredText('').asText().replace(/\s/g, '').length > 30) { had++; continue; }
        const png = P.render(m, page, dpi, 'gray').asPNG().slice();
        const { data } = await w.recognize(new Blob([png], { type: 'image/png' }), { pdfTitle: 'ocr', pdfTextOnly: true }, { pdf: true, text: true });
        words += (data.text || '').split(/\s+/).filter(Boolean).length;
        read += addTextLayer(m, doc, page, new Uint8Array(data.pdf));
      }
      const bytes = doc.saveToBuffer('garbage=1,compress').asUint8Array().slice();
      let note = `${read} page(s) made searchable`;
      if (had) note += `, ${had} already had text`;
      out.push({ name: FMKit.safeName(FMKit.baseOf(it.file.name) + '-searchable.pdf'), bytes, type: 'application/pdf', folder: it.folder, note, noteKind: read ? 'good' : 'warn', words });
    }
    ui.progress(1, 1);
    return out;
  }

  FMKit.init({
    key: 'ocr', accept: 'pdf', runLabel: 'Make searchable', makes: 'pdf', busyTitle: 'Reading the pages…',
    run,
    zipName: () => 'searchable',
    doneText: (outs) => {
      const words = outs.reduce((s, x) => s + (x.words || 0), 0);
      return words ? `About ${words.toLocaleString('en')} words found. Open the PDF and press Ctrl+F to search it.` : 'No new text was found.';
    },
    estimate: async (items) => {
      const pages = items.reduce((s, it) => s + (it.pages || 0), 0);
      const sec = Math.max(1, Math.round(pages * (val('dpi') === '300' ? 4 : 2.5)));
      return pages ? `${pages} page(s) · about ${sec < 90 ? `${sec} seconds` : `${Math.round(sec / 60)} minutes`}` : '';
    },
  });
})();
