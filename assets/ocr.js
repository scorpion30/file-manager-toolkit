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

  // One reading engine per slot; several read pages at the same time (as in PDF to Word).
  const { slots, phone, markBusy } = FM.readers;
  const engines = {};
  function getEngine(lang, slot) {
    if (engines[slot] && engines[slot].lang !== lang) closeEngine(slot);
    if (!engines[slot]) {
      const fast = { langPath: 'https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_fast@4.1.0', gzip: false, cachePath: 'fast' };
      const p = FM.ocrEngine(lang, /ara/.test(lang) ? [{}, fast] : [fast, {}]);
      engines[slot] = { lang, p };
      p.catch(() => { delete engines[slot]; });
    }
    return engines[slot].p;
  }
  function closeEngine(slot) {
    const e = engines[slot]; delete engines[slot];
    if (e) e.p.then((w) => w.terminate()).catch(() => {});
  }
  /** Reads one page picture. An engine that does not answer for 5 minutes (no memory) is closed. */
  async function recognize(lang, slot, png) {
    const w = await getEngine(lang, slot);
    let timer;
    const stuck = new Promise((ok, no) => { timer = setTimeout(() => no(new Error('The reading engine stopped responding.')), 300000); });
    try {
      const { data } = await Promise.race([w.recognize(new Blob([png], { type: 'image/png' }), { pdfTitle: 'ocr', pdfTextOnly: true }, { pdf: true, text: true }), stuck]);
      return { pdf: new Uint8Array(data.pdf), words: (data.text || '').split(/\s+/).filter(Boolean).length };
    } catch (e) { closeEngine(slot); throw e; } finally { clearTimeout(timer); }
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
    if (!/Tj|TJ/.test(content)) { sp.destroy(); src.destroy(); return 0; } // nothing was read on this page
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
    sp.destroy(); src.destroy();
    return 1;
  }

  async function run(items, ui) {
    const lang = langs().join('+');
    if (!lang) throw new Error('Tick at least one language.');
    const m = await FM.mupdf();
    const dpi = Number(val('dpi'));
    const skip = $('skipText').checked;
    const S = slots();
    const t0 = performance.now();
    const sum = { pages: 0, scanned: 0, kept: 0, lost: 0, ms: 0 };
    let stop = false;
    // A long scan can be stopped with the pages read so far, and goes on from there if the page was closed.
    const busy = $('kitBusy');
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button'; stopBtn.className = 'btn'; stopBtn.hidden = true; stopBtn.style.marginTop = '14px';
    stopBtn.textContent = 'Stop and keep the pages read so far';
    stopBtn.addEventListener('click', () => { stop = true; stopBtn.disabled = true; FM.log('ocr-stop'); });
    const keepNote = document.createElement('p');
    keepNote.hidden = true; keepNote.className = 'hint'; keepNote.style.marginTop = '10px';
    keepNote.textContent = 'The pages already read are kept on this device. If this page closes, choose the same file again and it goes on from there.';
    if (busy) { busy.appendChild(stopBtn); busy.appendChild(keepNote); }
    const seen = () => markBusy(!document.hidden); const away = () => markBusy(false);
    FM.kept.dropPages();
    ui.progress(0, 1, 'Loading the reading engine and language files (first time only)…');
    const out = []; const finished = [];
    try {
      for (const [k, it] of items.entries()) {
        const doc = await FM.openPdf(it.file);
        try {
          const n = doc.countPages();
          const list = pagesIn($('optPages').value, n);
          sum.pages += list.length;
          let read = 0; let had = 0; let words = 0; let done = 0; let before = 0; let lost = 0;
          let jobs = [];
          for (const [j, i] of list.entries()) {
            if (j % 20 === 0) await ui.yield();
            if (skip) {
              const page = doc.loadPage(i); const st = page.toStructuredText('');
              const typed = st.asText().replace(/\s/g, '').length > 30;
              st.destroy(); page.destroy();
              if (typed) { had++; continue; }
            }
            jobs.push(i);
          }
          sum.scanned += jobs.length;
          ui.kind(`pages=${sum.pages} scanned=${sum.scanned} ticked=${lang} engines=${S}`);
          const all = jobs.length;
          const add = (i, r) => {
            const page = doc.loadPage(i);
            try { read += addTextLayer(m, doc, page, r.pdf); } finally { page.destroy(); }
            words += r.words; done++;
          };
          const keep = all > 3 ? ['ocr', it.file.name, it.file.size, it.file.lastModified, dpi, lang].join('|') : '';
          if (keep) {
            const got = await FM.kept.keptPages(keep);
            jobs = jobs.filter((i) => { const r = got.get(i); if (!r || !r.pdf) return true; add(i, r); before++; return false; });
            if (before) { sum.kept += before; FM.log('ocr-resumed'); }
          }
          const began = performance.now();
          const left = () => {
            if (done - before < 2 || done >= all) return '';
            const min = ((performance.now() - began) / (done - before)) * (all - done) / 60000;
            return min > 0.7 ? ` · about ${Math.max(1, Math.round(min))} min left` : ' · less than a minute left';
          };
          const tick = () => ui.progress(k + (all ? done / all : 1), items.length, `${it.file.name} · reading scanned pages ${done} / ${all}${left()}`);
          if (jobs.length > 1) stopBtn.hidden = false;
          if (keep && jobs.length > 8) keepNote.hidden = false;
          const readPage = async (i, slot, d) => {
            const ts = performance.now();
            const page = doc.loadPage(i); let pix = null; let png;
            try { pix = P.render(m, page, d, 'gray'); png = pix.asPNG().slice(); } finally { if (pix) pix.destroy(); page.destroy(); }
            const r = await recognize(lang, slot, png);
            sum.ms += performance.now() - ts;
            add(i, r);
            if (keep) FM.kept.keepPage(keep, i, r);
            tick();
          };
          if (jobs.length) {
            await getEngine(lang, 0); // it loads the language files; the others then find them ready
            tick();
            if (phone && S > 1) { markBusy(true); document.addEventListener('visibilitychange', seen); window.addEventListener('pagehide', away); }
            let next = 0; const again = [];
            await Promise.all(Array.from({ length: Math.min(S, jobs.length) }, async (_, slot) => {
              while (next < jobs.length && !stop) {
                const i = jobs[next++];
                try { await readPage(i, slot, dpi); } catch (e) { console.warn('page failed', i + 1, e); again.push(i); return; }
              }
            }));
            // A page that failed (no memory, an engine that died) and any left over: one at a time, lighter. One bad
            // page no longer loses the whole file.
            const rest = [...again, ...jobs.slice(next)];
            if (again.length && !stop) {
              for (let slot = 0; slot < S; slot++) closeEngine(slot);
              let bad = 0;
              for (const i of rest) {
                if (stop) break;
                if (bad >= 3) { lost++; continue; }
                try { await readPage(i, 0, Math.min(dpi, 200)); bad = 0; } catch (e) { console.warn('page left out', i + 1, e); lost++; bad++; }
              }
              if (!done) throw new Error('This device ran out of memory. Close other tabs, or convert fewer pages at a time.');
            }
            sum.lost += lost;
          }
          if (keep && done >= all) finished.push(keep);
          await ui.yield();
          let blob;
          const enc = doc.getMetaData('encryption');
          if (it.file.size > 50e6 && (!enc || enc === 'None')) {
            const big = P.bigSaver(m, doc);
            await big.take();
            blob = await big.save('garbage=1,compress');
          } else {
            const buf = doc.saveToBuffer('garbage=1,compress');
            blob = new Blob([buf.asUint8Array()], { type: 'application/pdf' });
            buf.destroy();
          }
          let note = `${read} page(s) made searchable`;
          if (had) note += `, ${had} already had text`;
          if (done < all) note += `, ${stop ? 'stopped' : 'not enough memory'}: ${all - done} page(s) not read`;
          out.push({ name: FMKit.safeName(FMKit.baseOf(it.file.name) + '-searchable.pdf'), blob, type: 'application/pdf', folder: it.folder, note, noteKind: read && done >= all ? 'good' : 'warn', words });
        } finally { doc.destroy(); }
        if (stop) break;
      }
    } finally {
      stopBtn.remove(); keepNote.remove();
      if (phone && S > 1) { document.removeEventListener('visibilitychange', seen); window.removeEventListener('pagehide', away); markBusy(false); }
    }
    finished.forEach((x) => FM.kept.dropPages(x));
    ui.progress(1, 1);
    // Counts only, for the usage sheet: how big the job was and how fast this device read it.
    if (window.FMsignal) window.FMsignal(`pages=${sum.pages} scanned=${sum.scanned} ticked=${lang} engines=${S}${sum.kept ? ` kept=${sum.kept}` : ''}${sum.lost ? ` lostpages=${sum.lost}` : ''}${stop ? ' stopped' : ''} s/page=${Math.round(sum.ms / Math.max(1, sum.scanned - sum.kept) / 1000)} took=${Math.round((performance.now() - t0) / 1000)}s`);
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
      const sec = Math.max(1, Math.round(pages * (val('dpi') === '300' ? 4 : 2.5) / Math.min(slots(), Math.max(1, pages)) * 1.4));
      return pages ? `${pages} page(s) · about ${sec < 90 ? `${sec} seconds` : `${Math.round(sec / 60)} minutes`}` : '';
    },
  });
})();
