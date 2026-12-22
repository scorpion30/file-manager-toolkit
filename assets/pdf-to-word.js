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

  // Letters drawn by one glyph (لا, لله) come as one wide letter and others with no width. Most PDFs give them
  // back to front (اإلشراف for الإشراف); a few give them in order. Found per page by ligatureOrder().
  let ligBackwards = true;
  const AR = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFE]/;
  const thin = (c) => c.x1 - c.x0 < 0.3;

  /** Does this page store the letters of a ligature back to front? Looks at alefs with no width beside a lam. */
  function ligatureOrder(lines) {
    let back = 0; let fwd = 0;
    for (const { chars } of lines) {
      for (let k = 0; k < chars.length; k++) {
        if (!thin(chars[k]) || !/[اأإآ]/.test(chars[k].c)) continue;
        const before = k > 0 && chars[k - 1].c === 'ل' && !thin(chars[k - 1]) && Math.abs(chars[k - 1].x0 - chars[k].x0) < 0.4;
        const after = k + 1 < chars.length && chars[k + 1].c === 'ل' && !thin(chars[k + 1]);
        if (before && !after) fwd++; else if (after && !before) back++;
      }
    }
    return back >= fwd;
  }

  /** The drawn pieces of a line in stored order: a letter with its vowel marks, or a whole ligature. */
  function pieces(chars) {
    const out = []; let wait = [];
    const flush = () => { for (const q of wait) out.push(q); wait = []; };
    for (let k = 0; k < chars.length; k++) {
      const c = chars[k];
      const t = PRES_FORMS.test(c.c) ? c.c.normalize('NFKC') : c.c;
      const last = out[out.length - 1];
      // A letter drawn as one glyph with its vowel mark (جّ, اً) comes as a space with the letter's width, the mark
      // and then the letter with no width.
      if (!t.trim() && !thin(c)) {
        let j = k + 1; let mk = '';
        while (j < chars.length && MARKS.test(chars[j].c) && Math.abs(chars[j].x0 - c.x0) < 0.4) mk += chars[j++].c;
        if (mk && j < chars.length && thin(chars[j]) && AR.test(chars[j].c) && Math.abs(chars[j].x0 - c.x0) < 0.4) {
          flush(); out.push({ t: chars[j].c + mk, x0: c.x0, x1: c.x1, c: chars[j] }); k = j; continue;
        }
      }
      // اً drawn as one glyph: the mark and its alef, both with no width.
      if (t === 'ً' && k + 1 < chars.length && chars[k + 1].c === 'ا' && thin(chars[k + 1]) && Math.abs(chars[k + 1].x0 - c.x0) < 0.4 && (!last || last.t.trim())) {
        flush(); out.push({ t: 'اً', x0: c.x0, x1: c.x0, c: chars[k + 1] }); k++; continue;
      }
      // لاً drawn as one glyph comes as the mark, a wide alef and a lam with no width.
      if (MARKS.test(t) && k + 2 < chars.length && /[اأإآ]/.test(chars[k + 1].c) && !thin(chars[k + 1]) && chars[k + 2].c === 'ل' && thin(chars[k + 2]) && chars[k + 2].x0 > chars[k + 1].x0 - 0.6 && chars[k + 2].x0 < chars[k + 1].x1 - 0.6) {
        flush(); const a = chars[k + 1]; out.push({ t: 'ل' + a.c + t, x0: a.x0, x1: a.x1, c: a, lig: true }); k += 2; continue;
      }
      if (MARKS.test(t)) {
        const near = wait[wait.length - 1] || last;
        if (near && !AR.test(near.t)) continue; // a vowel mark beside a number or a Latin letter is a stray
        const to = wait[wait.length - 1] || last; if (to) to.t += t; else out.push({ t, x0: c.x0, x1: c.x1, c }); continue;
      }
      // The gap MuPDF sees inside a wide joined pair (شر, بر) is not a space.
      if (!t.trim() && last && last.pair && Math.min(c.x1, last.x1) - Math.max(c.x0, last.x0) > (c.x1 - c.x0) * 0.8) continue;
      if (thin(c) && AR.test(t)) {
        // Two letters in one glyph, both without width (في, ين): read from the smaller x to the larger.
        let j = k + 1; if (j < chars.length && !chars[j].c.trim()) j++;
        const n = chars[j];
        if (!wait.length && n && thin(n) && AR.test(n.c) && !MARKS.test(n.c) && Math.abs(n.x0 - c.x0) > 0.5 && Math.abs(n.x0 - c.x0) < (c.size || 10) * 0.8) {
          // The space MuPDF puts where the joined glyph starts is not a real one.
          if (last && !last.t.trim() && Math.abs(last.x0 - Math.max(c.x0, n.x0)) < 0.3) out.pop();
          const two = n.x0 < c.x0 ? [n, c] : [c, n];
          out.push({ t: two[0].c + two[1].c, x0: two[0].x0, x1: two[1].x0, c }); k = j; continue;
        }
        if (last && !wait.length && AR.test(last.t) && c.x0 > last.x0 + 0.5 && c.x0 < last.x1 - 0.5) { last.t = t + last.t; last.pair = true; continue; }
        if (ligBackwards) wait.push({ t, x0: c.x0, x1: c.x1, c });
        else if (last) last.t += t; else out.push({ t, x0: c.x0, x1: c.x1, c });
        continue;
      }
      const q = { t, x0: c.x0, x1: c.x1, c };
      if (wait.length) {
        if (AR.test(t) && wait.every((w) => w.x0 >= c.x0 - 0.5 && w.x0 <= c.x1 + 0.5)) { q.t += wait.reverse().map((w) => w.t).join(''); q.lig = true; wait = []; } else flush();
      }
      out.push(q);
    }
    flush();
    return out;
  }

  // ---------------------------------------------------------------- Arabic letters as they are drawn
  // Word (and browsers) draw many Arabic pairs as one joined shape, with the dots and vowel marks as separate shapes,
  // and the PDF's own letter map often names only one of the letters (شركة → رشكة). These are the joined shapes of the
  // fonts that come with Windows: s = space, t = the stretch line, m = marks, l = joined letters (by their dots), a = other shapes of one letter.
  const GLYPH_NAMES = {"traditionalarabic":0,"traditionalarabicbold":0,"simplifiedarabic":1,"simplifiedarabicbold":2,"arialmt":3,"arialboldmt":3,"timesnewromanpsmt":4,"timesnewromanpsboldmt":4,"calibri":5,"calibribold":5,"calibrilight":6,"tahoma":7,"tahomabold":7,"sakkalmajalla":8,"sakkalmajallabold":8,"arabictypesetting":9,"segoeui":10,"segoeuibold":11,"couriernewpsmt":12,"couriernewpsboldmt":12,"andalus":13};
  const GLYPH_TABS = [{"s":3,"t":186,"m":{"197":"ً","198":"ٌ","199":"ٍ","200":"َ","201":"ُ","202":"ِ","203":"ّ","204":"ْ","217":"ٰ","269":"ًّ","270":"ٌّ","267":"َّ","268":"ُّ"},"l":{"682":"با","349":"بج","350":"بح","351":"بخ","336":"بر","312":"بم","352":"بم","337":"بن","273":"به","314":"بي","339":"بي","313":"بى","338":"بى","997":"بأ","1013":"بإ","981":"بآ","683":"تا","353":"تج","354":"تح","355":"تخ","343":"تر","315":"تم","356":"تم","340":"تن","275":"ته","316":"تي","342":"تي","341":"تى","998":"تأ","1014":"تإ","982":"تآ","684":"ثا","317":"ثم","357":"ثم","999":"ثأ","1015":"ثإ","983":"ثآ","358":"جم","359":"حم","360":"خم","361":"سم","383":"شم","319":"في","318":"فى","527":"لا","528":"لا","320":"لج","362":"لج","321":"لح","363":"لح","322":"لخ","364":"لخ","323":"لم","365":"لم","366":"له","325":"لي","324":"لى","523":"لأ","524":"لأ","525":"لإ","526":"لإ","521":"لآ","522":"لآ","367":"مج","368":"مح","369":"مخ","370":"مم","685":"نا","371":"نج","372":"نح","373":"نخ","326":"نم","374":"نم","276":"نه","328":"ني","345":"ني","327":"نى","344":"نى","1000":"نأ","1016":"نإ","984":"نآ","375":"هم","686":"يا","376":"يج","377":"يح","378":"يخ","346":"ير","329":"يم","379":"يم","347":"ين","330":"يى","348":"يى","1001":"يأ","1017":"يإ","985":"يآ","687":"ىا","1002":"ىأ","1018":"ىإ","986":"ىآ","681":"ئا","996":"ئأ","1012":"ئإ","980":"ئآ","389":"لله","614":"الله","388":"لمح","272":"لمج"},"a":{"لله":[589]}},{"s":3,"t":187,"m":{"198":"ً","199":"ٌ","200":"ٍ","201":"َ","202":"ُ","203":"ِ","204":"ّ","205":"ْ","218":"ٰ","270":"ًّ","271":"ٌّ","268":"َّ","269":"ُّ"},"l":{"411":"لا","412":"لا","407":"لأ","408":"لأ","409":"لإ","410":"لإ","405":"لآ","406":"لآ","314":"لله","498":"الله","473":"لله"},"a":{"ب":[508,515,662,688,2428],"ط":[523,524,673,674],"ظ":[525,526,675,676],"ي":[509,516,529,701,2429],"ى":[528,700],"ئ":[527,687],"م":[678,698],"ر":[667],"ت":[663,689],"ث":[664,690],"ج":[691],"ح":[692],"خ":[693],"د":[665],"ذ":[666],"ز":[668],"س":[669,694],"ش":[670,695],"ص":[671,696],"ض":[672,697],"ف":[645],"ق":[536],"ك":[537,542,677,1556,1557,1559],"ن":[679,699],"و":[680],"ؤ":[661],"إ":[514]}},{"s":3,"t":186,"m":{"197":"ً","198":"ٌ","266":"ٍ","200":"َ","201":"ُ","202":"ِ","203":"ّ","204":"ْ","217":"ٰ","269":"ًّ","270":"ٌّ","267":"َّ","268":"ُّ"},"l":{"409":"لا","410":"لا","405":"لأ","406":"لأ","407":"لإ","408":"لإ","403":"لآ","404":"لآ","312":"لله","496":"الله","471":"لله"},"a":{"ب":[506,513,660,686,2426],"ط":[521,522,671,672],"ظ":[523,524,673,674],"ي":[507,514,527,699,2427],"ى":[526,698],"م":[676,696],"ر":[665],"ت":[661,687],"ث":[662,688],"ج":[689],"ح":[690],"خ":[691],"د":[663],"ذ":[664],"ز":[666],"س":[667,692],"ش":[668,693],"ص":[669,694],"ض":[670,695],"ف":[636,637,643],"ق":[534,638,639],"ك":[535,540,675,1554,1555,1557],"ن":[677,697],"و":[678],"ؤ":[659],"ئ":[685],"إ":[512],"ع":[632,633],"غ":[634,635],"ه":[640]}},{"s":3,"t":752,"m":{"753":"ً","754":"ٌ","755":"ٍ","756":"َ","757":"ُ","758":"ِ","759":"ّ","760":"ْ","1339":"ٰ","786":"ًّ","839":"ٌّ","841":"َّ","842":"ُّ","3415":"ّٰ"},"l":{"1019":"لا","1020":"لا","1015":"لأ","1016":"لأ","1017":"لإ","1018":"لإ","1013":"لآ","1014":"لآ","895":"لله","3020":"الله"},"a":{"لله":[3778]}},{"s":3,"t":752,"m":{"753":"ً","754":"ٌ","755":"ٍ","756":"َ","757":"ُ","758":"ِ","759":"ّ","760":"ْ","1339":"ٰ","786":"ًّ","839":"ٌّ","841":"َّ","842":"ُّ","3414":"ّٰ"},"l":{"1019":"لا","1020":"لا","1015":"لأ","1016":"لأ","1017":"لإ","1018":"لإ","1013":"لآ","1014":"لآ","895":"لله","3020":"الله"},"a":{"لله":[3681]}},{"s":3,"t":4465,"m":{"4625":"ً","4626":"ٌ","4627":"ٍ","4628":"َ","4629":"ُ","4630":"ِ","4631":"ّ","4632":"ْ","4646":"ٰ","4701":"ًّ","4695":"ٌّ","4696":"ٍّ","4697":"َّ","4698":"ُّ","4699":"ِّ","4700":"ّٰ","6159":"ٍ","6162":"ِ","6157":"ً","6158":"ٌ","6160":"َ","6161":"ُ","6163":"ّ","6164":"ْ","6228":"ًّ","6222":"ٌّ","6223":"ٍّ","6224":"َّ","6225":"ُّ","6226":"ِّ"},"l":{"6338":{"6292":"بر","6247.6292":"بز","6248":"تر","6247.6248":"تز","6261":"ثر","6247.6261":"ثز","6247.6247":"نز","6293":"ير","6247.6293":"يز","":"ىر","6269":"ئر","6247.6269":"ئز"},"6348":{"6247.6292":"بن","6247.6248":"تن","6247.6261":"ثن","6247.6247":"نن","6247.6293":"ين","6247":"ىن","6247.6269":"ئن"},"6349":{"6292.6301":"بي","6292":"بى","6269.6292":"بئ","6248.6301":"تي","6248":"تى","6248.6269":"تئ","6261.6301":"ثي","6261":"ثى","6261.6269":"ثئ","6247.6301":"ني","6247":"نى","6247.6269":"نئ","6301.6301":"يي","":"ىى","6269.6269":"ئئ"},"6350":{"6292.6301":"بي","6292":"بى","6269.6292":"بئ","6248.6301":"تي","6248":"تى","6248.6269":"تئ","6261.6301":"ثي","6261":"ثى","6261.6269":"ثئ","6247.6301":"ني","6247":"نى","6247.6269":"نئ","6293.6301":"يي","6293":"يى","6269.6293":"يئ","6301":"ىي","":"ىى","6269.6301":"ئي","6269.6269":"ئئ"},"6352":{"6292.6301":"جي","6292":"جى","6269.6292":"جئ","6301":"حي","":"حى","6269":"حئ","6247.6301":"خي","6247":"خى","6247.6269":"خئ"},"6353":{"6292.6301":"جي","6292":"جى","6269.6292":"جئ","6301":"حي","":"حى","6269":"حئ","6247.6301":"خي","6247":"خى","6247.6269":"خئ"},"6339":{"":"سر","6247":"سز","6251":"شر","6247.6251":"شز"},"6340":{"":"سر","6247":"سز","6251":"شر","6247.6251":"شز"},"6354":{"6301":"سي","":"سى","6269":"سئ","6251.6301":"شي","6251":"شى","6251.6269":"شئ"},"6355":{"6301":"سي","":"سى","6269":"سئ","6251.6301":"شي","6251":"شى","6251.6269":"شئ"},"6341":{"":"صر","6247.6247":"ضز"},"6342":{"":"صر","6247.6247":"ضز"},"6356":{"6301":"صي","":"صى","6269":"صئ","6247.6301":"ضي","6247":"ضى","6247.6269":"ضئ"},"6357":{"6301":"صي","":"صى","6269":"صئ","6247.6301":"ضي","6247":"ضى","6247.6269":"ضئ"},"6358":{"6301":"طي","":"طى","6269":"طئ","6247.6301":"ظي","6247":"ظى","6247.6269":"ظئ"},"6359":{"6301":"طي","":"طى","6269":"طئ","6247.6301":"ظي","6247":"ظى","6247.6269":"ظئ"},"6360":{"6301":"عي","":"عى","6269":"عئ","6247.6301":"غي","6247":"غى","6247.6269":"غئ"},"6361":{"6301":"عي","":"عى","6269":"عئ","6247.6301":"غي","6247":"غى","6247.6269":"غئ"},"6362":{"6247.6301":"في","6247":"فى","6247.6269":"فئ","6248.6301":"قي","6248":"قى","6248.6269":"قئ"},"6363":{"6247.6301":"في","6247":"فى","6247.6269":"فئ","6248.6301":"قي","6248":"قى","6248.6269":"قئ"},"6364":{"6301":"كي","":"كى","6269":"كئ"},"6366":{"6301":"كي","":"كى","6269":"كئ"},"5461":"لا","5465":"لا","6368":{"6301":"لي","":"لى","6269":"لئ"},"6370":{"6301":"لي","":"لى","6269":"لئ"},"5459":"لأ","5463":"لأ","5460":"لإ","5464":"لإ","5458":"لآ","5462":"لآ","6372":{"6301":"مي","":"مى","6269":"مئ"},"6373":{"6301":"مي","":"مى","6269":"مئ"},"6374":{"6301":"هي","":"هى","6269":"هئ"},"6375":{"6301":"هي","":"هى","6269":"هئ"},"5467":"لله","5466":"الله"},"a":{"ب":[5590,5623,5656,5739,5821,5854],"لا":[6330,6331,6334],"ك":[5887,5907,5927,5947,5987],"ي":[5611,5644,5677,5775,5842,5875],"ت":[5691,5740],"ث":[5692,5741],"ن":[5711,5760],"ى":[5725,5774],"إ":[6043,6045],"آ":[4719],"ئ":[5721,5770],"ر":[5505],"ز":[5506],"لله":[5469],"و":[5524],"آً":[5479,5480],"ؤ":[5523]}},{"s":3,"t":4570,"m":{"4730":"ً","4731":"ٌ","4732":"ٍ","4733":"َ","4734":"ُ","4735":"ِ","4736":"ّ","4737":"ْ","4751":"ٰ","4806":"ًّ","4800":"ٌّ","4801":"ٍّ","4802":"َّ","4803":"ُّ","4804":"ِّ","4805":"ّٰ","6264":"ٍ","6267":"ِ","6262":"ً","6263":"ٌ","6265":"َ","6266":"ُ","6268":"ّ","6269":"ْ","6333":"ًّ","6327":"ٌّ","6328":"ٍّ","6329":"َّ","6330":"ُّ","6331":"ِّ"},"l":{"6443":{"6397":"بر","6352.6397":"بز","6353":"تر","6352.6353":"تز","6366":"ثر","6352.6366":"ثز","6352.6352":"نز","6398":"ير","6352.6398":"يز","":"ىر","6374":"ئر","6352.6374":"ئز"},"6453":{"6352.6397":"بن","6352.6353":"تن","6352.6366":"ثن","6352.6352":"نن","6352.6398":"ين","6352":"ىن","6352.6374":"ئن"},"6454":{"6397.6406":"بي","6397":"بى","6374.6397":"بئ","6353.6406":"تي","6353":"تى","6353.6374":"تئ","6366.6406":"ثي","6366":"ثى","6366.6374":"ثئ","6352.6406":"ني","6352":"نى","6352.6374":"نئ","6406.6406":"يي","":"ىى","6374.6374":"ئئ"},"6455":{"6397.6406":"بي","6397":"بى","6374.6397":"بئ","6353.6406":"تي","6353":"تى","6353.6374":"تئ","6366.6406":"ثي","6366":"ثى","6366.6374":"ثئ","6352.6406":"ني","6352":"نى","6352.6374":"نئ","6398.6406":"يي","6398":"يى","6374.6398":"يئ","6406":"ىي","":"ىى","6374.6406":"ئي","6374.6374":"ئئ"},"6457":{"6397.6406":"جي","6397":"جى","6374.6397":"جئ","6406":"حي","":"حى","6374":"حئ","6352.6406":"خي","6352":"خى","6352.6374":"خئ"},"6458":{"6397.6406":"جي","6397":"جى","6374.6397":"جئ","6406":"حي","":"حى","6374":"حئ","6352.6406":"خي","6352":"خى","6352.6374":"خئ"},"6444":{"":"سر","6352":"سز","6356":"شر","6352.6356":"شز"},"6445":{"":"سر","6352":"سز","6356":"شر","6352.6356":"شز"},"6459":{"6406":"سي","":"سى","6374":"سئ","6356.6406":"شي","6356":"شى","6356.6374":"شئ"},"6460":{"6406":"سي","":"سى","6374":"سئ","6356.6406":"شي","6356":"شى","6356.6374":"شئ"},"6446":{"":"صر","6352.6352":"ضز"},"6447":{"":"صر","6352.6352":"ضز"},"6461":{"6406":"صي","":"صى","6374":"صئ","6352.6406":"ضي","6352":"ضى","6352.6374":"ضئ"},"6462":{"6406":"صي","":"صى","6374":"صئ","6352.6406":"ضي","6352":"ضى","6352.6374":"ضئ"},"6463":{"6406":"طي","":"طى","6374":"طئ","6352.6406":"ظي","6352":"ظى","6352.6374":"ظئ"},"6464":{"6406":"طي","":"طى","6374":"طئ","6352.6406":"ظي","6352":"ظى","6352.6374":"ظئ"},"6465":{"6406":"عي","":"عى","6374":"عئ","6352.6406":"غي","6352":"غى","6352.6374":"غئ"},"6466":{"6406":"عي","":"عى","6374":"عئ","6352.6406":"غي","6352":"غى","6352.6374":"غئ"},"6467":{"6352.6406":"في","6352":"فى","6352.6374":"فئ","6353.6406":"قي","6353":"قى","6353.6374":"قئ"},"6468":{"6352.6406":"في","6352":"فى","6352.6374":"فئ","6353.6406":"قي","6353":"قى","6353.6374":"قئ"},"6469":{"6406":"كي","":"كى","6374":"كئ"},"6471":{"6406":"كي","":"كى","6374":"كئ"},"5566":"لا","5570":"لا","6473":{"6406":"لي","":"لى","6374":"لئ"},"6475":{"6406":"لي","":"لى","6374":"لئ"},"5564":"لأ","5568":"لأ","5565":"لإ","5569":"لإ","5563":"لآ","5567":"لآ","6477":{"6406":"مي","":"مى","6374":"مئ"},"6478":{"6406":"مي","":"مى","6374":"مئ"},"6479":{"6406":"هي","":"هى","6374":"هئ"},"6480":{"6406":"هي","":"هى","6374":"هئ"},"5572":"لله","5571":"الله"},"a":{"ب":[5695,5728,5761,5844,5926,5959],"لا":[6435,6436,6439],"ك":[5992,6012,6032,6052,6092],"ي":[5716,5749,5782,5880,5947,5980],"ت":[5796,5845],"ث":[5797,5846],"ن":[5816,5865],"ى":[5830,5879],"إ":[6148,6150],"آ":[4824],"ئ":[5826,5875],"ر":[5610],"ز":[5611],"لله":[5574],"و":[5629],"آً":[5584,5585],"ؤ":[5628]}},{"s":3,"t":752,"m":{"753":"ً","754":"ٌ","755":"ٍ","756":"َ","757":"ُ","758":"ِ","759":"ّ","760":"ْ","1249":"ٰ","786":"ًّ","839":"ٌّ","841":"َّ","842":"ُّ","3412":"ّٰ"},"l":{"1019":"لا","1020":"لا","1015":"لأ","1016":"لأ","1017":"لإ","1018":"لإ","1013":"لآ","1014":"لآ","895":"لله","2927":"الله"},"a":{"لله":[3420]}},{"s":3,"t":1356,"m":{"1358":"ً","1359":"ٌ","1360":"ٍ","1361":"َ","1362":"ُ","1363":"ِ","1364":"ّ","1365":"ْ","1369":"ٰ","1381":"ًّ","1379":"ٌّ","1382":"َّ","1383":"ُّ","1385":"ّٰ"},"l":{"1463":"لا","1466":"لا","1501":"لم","1471":"لأ","1472":"لأ","1473":"لإ","1474":"لإ","1469":"لآ","1470":"لآ","2270":"لله","1491":"الله","1885":"لم"},"a":{"ه":[632,634,1672,1730,1888,1892,2236],"ب":[522,523,524,526,1540,1617,1645,1751],"ر":[1601],"ت":[534,536,1541,1618,1646,1752],"ث":[540,542,1542,1619,1647,1753],"ز":[1602],"ن":[626,628,1543,1620,1648,1754],"ي":[647,648,649,651,655,1544,1621,1649,1755,1827],"ى":[640,642,644,1545,1622,1650,1756,1826],"ئ":[511,513,515,1539,1616,1644,1750,1825],"س":[1829,1830],"ج":[1674,1675,1894,1896,1900,1902],"ل":[1714,1716,1869,1871],"ح":[1676,1677,1903,1904,1906,1907],"خ":[1678,1679,1908,1909,1911,1912],"إ":[2898],"ش":[1831,1832],"ص":[1845,1846],"ض":[1847,1848],"ع":[1700,1701,1855,1856],"غ":[1702,1703,1857,1858],"ف":[2153,2221],"ق":[2154,2222],"ك":[608,610],"لله":[1493],"م":[1535]}},{"s":3,"t":511,"m":{"522":"ً","523":"ٌ","524":"ٍ","525":"َ","526":"ُ","527":"ِ","528":"ّ","529":"ْ","553":"ٰ","1188":"ًّ","1189":"ٌّ","1191":"َّ","1192":"ُّ","2974":"ً","2975":"ٌ","1195":"َ","1196":"ُ","1197":"ْ","2976":"ٍ","1198":"ِ"},"l":{"1332":{"":"با","532":"بإ"},"1340":"بج","1430":"بج","1350":"بح","1440":"بح","1360":"بخ","1450":"بخ","1652":"بر","1662":"بز","1530":"بم","1770":"بم","1540":"بم","1550":"بم","1780":"بن","1561":"به","1582":"به","1602":"بي","1840":"بي","1592":"بى","1830":"بى","1612":"بئ","1850":"بئ","1333":{"":"تا","532":"تإ"},"1341":"تج","1431":"تج","1351":"تح","1441":"تح","1361":"تخ","1451":"تخ","1653":"تر","1663":"تز","1531":"تم","1771":"تم","1541":"تم","1551":"تم","1781":"تن","1563":"ته","1583":"ته","1603":"تي","1841":"تي","1593":"تى","1831":"تى","1613":"تئ","1851":"تئ","1334":{"":"ثا","532":"ثإ"},"1342":"ثج","1432":"ثج","1352":"ثح","1442":"ثح","1362":"ثخ","1452":"ثخ","1654":"ثر","1664":"ثز","1532":"ثم","1772":"ثم","1542":"ثم","1552":"ثم","1782":"ثن","1565":"ثه","1584":"ثه","1604":"ثي","1842":"ثي","1594":"ثى","1832":"ثى","1614":"ثئ","1852":"ثئ","1869":"جح","1874":"جح","1878":"جم","1887":"جم","1896":"جه","1901":"جي","1898":"جى","1870":"حج","1875":"حج","2102":"حح","1871":"حم","1876":"حم","1897":"حه","1902":"حي","1899":"حى","1872":"خج","1877":"خج","1873":"خح","1879":"خم","1888":"خم","1903":"خي","1900":"خى","1904":"سج","1910":"سج","1905":"سح","1911":"سح","1906":"سخ","1912":"سخ","1916":"سر","1920":"سر","1917":"سز","1921":"سز","1924":"سم","1926":"سم","1930":"سي","1934":"سي","1928":"سى","1932":"سى","1907":"شج","1913":"شج","1908":"شح","1914":"شح","1909":"شخ","1915":"شخ","1918":"شر","1922":"شر","1919":"شز","1923":"شز","1925":"شم","1927":"شم","1931":"شي","1935":"شي","1929":"شى","1933":"شى","1936":"صج","1942":"صج","1937":"صح","1943":"صح","1938":"صخ","1944":"صخ","1948":"صر","1952":"صر","1949":"صز","1953":"صز","1956":"صم","1958":"صم","1962":"صي","1966":"صي","1960":"صى","1964":"صى","1939":"ضج","1945":"ضج","1940":"ضح","1946":"ضح","1941":"ضخ","1947":"ضخ","1950":"ضر","1954":"ضر","1951":"ضز","1955":"ضز","1957":"ضم","1959":"ضم","1963":"ضي","1967":"ضي","1961":"ضى","1965":"ضى","1968":"عج","1970":"عج","1972":"عم","1974":"عم","1969":"غج","1971":"غج","1973":"غم","1975":"غم","1976":"فج","1980":"فج","1977":"فح","1981":"فح","1978":"فخ","1982":"فخ","1984":"فم","1986":"فم","1990":"في","1988":"فى","1992":"فئ","1979":"قح","1983":"قح","1985":"قم","1987":"قم","1991":"قي","1989":"قى","1993":"قئ","2000":{"":"كا","532":"كإ"},"2001":{"":"كا","532":"كإ"},"2008":"كل","2009":"كل","2010":"كل","2011":"كل","2012":"كم","2013":"كم","2014":"كم","2015":"كم","2020":"كي","2021":"كي","2018":"كى","2019":"كى","2002":{"531":"كأ","530":"كآ"},"2003":{"531":"كأ","530":"كآ"},"1183":{"":"لا","532":"لإ"},"1184":{"":"لا","532":"لإ"},"2024":"لج","2027":"لج","2025":"لح","2028":"لح","2026":"لخ","2029":"لخ","2033":"لد","2034":"لد","2035":"لذ","2036":"لذ","2037":"لك","2038":"لك","2042":"لم","2043":"لم","2044":"لم","2048":"له","2049":"له","2053":"لي","2054":"لي","2051":"لى","2052":"لى","2022":"لة","2023":"لة","1185":{"531":"لأ","530":"لآ"},"1186":{"531":"لأ","530":"لآ"},"2059":"مج","2060":"مح","2061":"مخ","2062":"مم","2063":"مم","2064":"مه","2066":"مي","2065":"مى","1335":{"":"نا","532":"نإ"},"1343":"نج","1433":"نج","1353":"نح","1443":"نح","1363":"نخ","1453":"نخ","1655":"نر","1665":"نز","1533":"نم","1773":"نم","1543":"نم","1553":"نم","1783":"نن","1567":"نه","1585":"نه","1605":"ني","1843":"ني","1595":"نى","1833":"نى","1615":"نئ","1853":"نئ","2067":"هج","2068":"هج","2069":"هم","2070":"هم","2072":"هي","2071":"هى","1337":{"":"يا","532":"يإ"},"1344":"يج","1434":"يج","1354":"يح","1444":"يح","1364":"يخ","1454":"يخ","1656":"ير","1666":"يز","1534":"يم","1774":"يم","1544":"يم","1554":"يم","1784":"ين","1569":"يه","1586":"يه","1606":"يي","1844":"يي","1596":"يى","1834":"يى","1616":"يئ","1854":"يئ","1336":{"":"ىا","532":"ىإ"},"2086":"ىح","2087":"ىح","2096":"ىر","2088":"ىم","2098":"ىم","2089":"ىم","2090":"ىم","2091":"ىه","2093":"ىه","2095":"ىى","2100":"ىى","1339":"ئج","1429":"ئج","1349":"ئح","1439":"ئح","1359":"ئخ","1449":"ئخ","1651":"ئر","1661":"ئز","1529":"ئم","1769":"ئم","1539":"ئم","1549":"ئم","1779":"ئن","1559":"ئه","1581":"ئه","1601":"ئي","1839":"ئي","1591":"ئى","1829":"ئى","1611":"ئئ","1849":"ئئ","2040":"لله","2039":"الله","2046":"لمح","2045":"لمج","2047":"لمخ","2031":"لحم","2057":"محم","2030":"لجم"},"a":{"ك":[800,801],"ب":[713,714,716,717],"ت":[723,724,726,727],"ث":[731,733,734],"ن":[814,815,817,818],"ي":[828,829,831,832],"ى":[1114,1115,1117,1118],"ئ":[704,705,707,708],"ج":[737],"ح":[744],"خ":[749],"ع":[778],"غ":[782],"ل":[805],"لله":[2041]}},{"s":3,"t":2337,"m":{"2348":"ً","2349":"ٌ","2350":"ٍ","2351":"َ","2352":"ُ","2353":"ِ","2354":"ّ","2355":"ْ","2419":"ٰ","3682":"ًّ","2664":"ٌّ","2661":"َّ","2662":"ُّ","3685":"ّٰ"},"l":{"2417":"لله","2659":"الله"},"a":{"ل":[3980,3981],"ا":[3941],"س":[3948,3949],"ر":[3992],"ز":[3993],"ي":[4012],"ى":[4011],"ئ":[4007],"ش":[3950,3951],"ص":[3970,3971],"ض":[3972,3973],"أ":[3939],"إ":[3940],"آ":[3938],"ه":[3676]}},{"s":3,"t":2337,"m":{"2348":"ً","2349":"ٌ","2350":"ٍ","2351":"َ","2352":"ُ","2353":"ِ","2354":"ّ","2355":"ْ","2419":"ٰ","3691":"ًّ","2664":"ٌّ","2661":"َّ","2662":"ُّ","3694":"ّٰ"},"l":{"2417":"لله","2659":"الله"},"a":{"ل":[3989,3990],"ا":[3950],"س":[3957,3958],"ر":[4001],"ز":[4002],"ي":[4021],"ى":[4020],"ئ":[4016],"ش":[3959,3960],"ص":[3979,3980],"ض":[3981,3982],"أ":[3948],"إ":[3949],"آ":[3947],"ه":[3685]}},{"s":3,"t":752,"m":{"1050":"ً","1059":"ٌ","755":"ٍ","1049":"َ","1058":"ُ","758":"ِ","1055":"ّ","1054":"ْ","1057":"ٰ","1064":"ًّ","1068":"ٌّ","1063":"َّ","1067":"ُّ","3249":"ّٰ"},"l":{"1019":"لا","1020":"لا","1015":"لأ","1016":"لأ","1017":"لإ","1018":"لإ","1013":"لآ","1014":"لآ","2866":"لله","895":"الله"},"a":{"لله":[3248]}},{"s":3,"t":186,"m":{"197":"ً","198":"ٌ","199":"ٍ","200":"َ","201":"ُ","202":"ِ","203":"ّ","204":"ْ","217":"ٰ","269":"ًّ","270":"ٌّ","267":"َّ","268":"ُّ"},"l":{"455":"لا","456":"لا","451":"لأ","452":"لأ","453":"لإ","454":"لإ","449":"لآ","450":"لآ","317":"لله","543":"الله"},"a":{"ى":[514],"لله":[518]}}];
  const FLIP = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
  // Word's own bullets and ticks (fonts Symbol and Wingdings).
  const SYMBOLS = { 0xB7: '•', 0xA7: '▪', 0xA8: '▫', 0xD8: '➢', 0xFC: '✓', 0xFE: '☑', 0x76: '❖', 0x6C: '●', 0x6E: '■', 0x71: '❑', 0xE0: '→', 0xDF: '←' };
  const ALL_MARKS = /^[ً-ٰٟۖ-ۭ]+$/;

  /** Every letter drawn on the page: Arabic ones joined with their dots and marks, at the place they are drawn. */
  function drawnLetters(page, m) {
    const raw = []; const fonts = new Map(); let meta = null;
    const about = (font) => {
      let f = fonts.get(font.pointer);
      if (!f) {
        const name = (font.getName && font.getName()) || '';
        const tab = GLYPH_TABS[GLYPH_NAMES[name.replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[\s,_-]/g, '')]];
        f = { name, tab, dots: new Set(), adv: new Map(), box: new Map(), shape: new Map(), blanks: new Map(),
          bold: !!((font.isBold && font.isBold()) || /bold|black|heavy/i.test(name)), italic: !!((font.isItalic && font.isItalic()) || /italic|oblique/i.test(name)), fam: wordFont(name) };
        f.alone = new Map(); if (tab) for (const [c, ids] of Object.entries(tab.a)) for (const id of ids) f.alone.set(id, c);
        if (tab) for (const v of Object.values(tab.l)) if (typeof v !== 'string') for (const k of Object.keys(v)) k.split('.').forEach((d) => d && f.dots.add(Number(d)));
        fonts.set(font.pointer, f);
      }
      return f;
    };
    const once = (map, gid, make) => { let v = map.get(gid); if (v === undefined) { try { v = make(); } catch { v = null; } map.set(gid, v); } return v; };
    /** Where the ink of a shape is, for a letter size of 1. */
    const inkOf = (font, gid, uni) => { const t = new m.Text(); t.showGlyph(font, [1, 0, 0, 1, 0, 0], gid, uni); const b = t.getBounds(null, m.Matrix.identity); t.destroy(); return b && b[2] > b[0] ? b : null; };
    /** Which way a bracket really points: -1 for ( [ {, 1 for ) ] }. */
    const points = (font, gid, uni) => {
      const t = new m.Text(); t.showGlyph(font, [60, 0, 0, -60, 30, 70], gid, uni);
      const px = new m.Pixmap(m.ColorSpace.DeviceGray, [0, 0, 90, 100], false); px.clear(255);
      const d = new m.DrawDevice(m.Matrix.identity, px); d.fillText(t, m.Matrix.identity, m.ColorSpace.DeviceGray, [0], 1); d.close();
      const data = px.getPixels(); const w = px.getStride(); const rows = [];
      for (let y = 0; y < 100; y++) { let n = 0; let sum = 0; for (let x = 0; x < 90; x++) { const v = 255 - data[y * w + x]; if (v > 60) { n += v; sum += v * x; } } if (n) rows.push(sum / n); }
      t.destroy(); d.destroy(); px.destroy();
      if (rows.length < 8) return 0;
      const avg = (a) => a.reduce((p, q) => p + q, 0) / a.length; const k = Math.max(2, Math.round(rows.length * 0.12));
      const mid = avg(rows.slice(Math.floor(rows.length / 2) - 1, Math.floor(rows.length / 2) + 1)); const ends = avg([...rows.slice(0, k), ...rows.slice(-k)]);
      return Math.abs(mid - ends) < 0.8 ? 0 : mid < ends ? -1 : 1;
    };
    const show = (text, ctm, cs, color) => {
      const hex = hexOf(color); let last = null;
      text.walk({ showGlyph(font, trm, gid, uni) {
        const u = uni > 0 ? String.fromCodePoint(uni) : '';
        if (gid < 0) { if (last) last.u += u; return; } // the next letter of the same shape
        const a = trm[0] * ctm[0] + trm[1] * ctm[2]; const b = trm[0] * ctm[1] + trm[1] * ctm[3];
        const d = trm[2] * ctm[1] + trm[3] * ctm[3];
        const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4]; const y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
        if (Math.abs(b) > Math.abs(a) * 0.02 || a <= 0) { last = null; return; } // turned text is read the usual way
        const f = about(font); const size = Math.abs(d) || a;
        const w = once(f.adv, gid, () => font.advanceGlyph(gid, 0)) || 0;
        last = { u, gid, f, x0: x, x1: x + w * a, w, y, size, hex, n: raw.length };
        if (!w || ALL_MARKS.test(u) || (f.tab && (f.tab.m[gid] || f.dots.has(gid)))) { const k = once(f.box, gid, () => inkOf(font, gid, uni)); if (k) { last.ink = [x + k[0] * a, x + k[2] * a]; } }
        if (FLIP[u]) last.points = once(f.shape, gid, () => points(font, gid, uni));
        if (!u.trim() && w) f.blanks.set(gid, (f.blanks.get(gid) || 0) + 1);
        if (meta) meta.g.push(last);
        raw.push(last);
      } });
    };
    const dev = new m.Device({
      fillText(text, ctm, cs, color) { show(text, ctm, cs, color); },
      strokeText(text, stroke, ctm, cs, color) { show(text, ctm, cs, color); },
      beginMetatext(kind, s) { meta = /actual/i.test(String(kind)) || kind === 0 ? { s, g: [] } : meta; },
      endMetatext() {
        // The PDF says itself what a few joined shapes stand for.
        if (meta && meta.g.length && AR.test(meta.s || '') && !/\s\S/.test(meta.s)) {
          const g = meta.g; const at = new Set(g);
          const one = { ...g[0], u: '', said: meta.s, x0: Math.min(...g.map((q) => q.x0)), x1: Math.max(...g.map((q) => q.x1)) };
          for (let k = raw.length - 1; k >= 0 && at.size; k--) if (at.delete(raw[k])) raw.splice(k, 1);
          raw.push(one);
        }
        meta = null;
      },
    });
    page.run(dev, m.Matrix.identity);
    dev.close();
    const out = []; const loose = []; const seen = new Map();
    for (const r of raw) {
      // Bold made by drawing the same letter twice.
      const key = r.gid + '|' + r.f.name; const was = seen.get(key);
      if (was && was.some((q) => Math.abs(q.x0 - r.x0) < r.size * 0.06 && Math.abs(q.y - r.y) < r.size * 0.06)) continue;
      if (was) { was.push(r); if (was.length > 400) was.shift(); } else seen.set(key, [r]);
      const tab = r.f.tab;
      let t = r.said != null ? r.said : r.u;
      if (PRES_FORMS.test(t)) t = t.normalize('NFKC').trim();
      if (tab && r.said == null) {
        const mk = tab.m[r.gid];
        if (mk && (!t.trim() || t === '\uFFFD' || MARKS.test(t) || AR.test(t))) { r.mark = mk; loose.push(r); continue; }
        if (r.gid === tab.t && (!t.trim() || t === 'ـ')) { r.t = r.x1 - r.x0 > r.size * 0.12 && t === 'ـ' ? 'ـ' : ''; r.soft = ''; out.push(r); continue; }
      }
      if (t && ALL_MARKS.test(t)) { r.mark = t; loose.push(r); continue; }
      if (!r.w && (r.f.dots.has(r.gid) || AR.test(t))) { r.dot = t.trim(); loose.push(r); continue; }
      if (!t.trim()) {
        // The same "space" letter code is given to the thin lines that stretch a word; the real space is one shape.
        const main = tab ? tab.s : [...r.f.blanks].sort((p, q) => (q[0] === 3) - (p[0] === 3) || q[1] - p[1])[0];
        const sp = tab ? main : main && main[0];
        if (!t || r.gid === sp || !r.w || r.w >= 0.17) { r.t = t ? ' ' : (r.u ? ' ' : '\uFFFD'); if (!r.w) continue; } else r.t = '';
        r.soft = ''; out.push(r); continue;
      }
      if (/^[\uF020-\uF0FF]$/.test(t)) t = SYMBOLS[t.charCodeAt(0) & 255] || t;
      r.soft = '';
      if (t.length > 1 && AR.test(t)) { const ls = [...t].filter((c) => !MARKS.test(c)).join(''); r.full = t; if (ls) { r.soft = t === ls ? '' : t; t = ls; } }
      if (/^[اأإآ]ل$/.test(t)) t = 'ل' + t[0];
      r.t = t; out.push(r);
    }
    // Marks and dots go to the letter they stand on: nearly always the next or the last one drawn.
    const order = out.slice().sort((a, b) => a.n - b.n);
    const at = (n) => { let lo = 0; let hi = order.length; while (lo < hi) { const q = (lo + hi) >> 1; if (order[q].n < n) lo = q + 1; else hi = q; } return lo; };
    const stands = (l) => l && (AR.test(l.t) || (l.t === '\uFFFD' && l.f.tab && (l.f.tab.l[l.gid] || l.f.alone.has(l.gid))));
    const away = (l, q) => (!stands(l) || Math.abs(l.y - q.y) > q.size * 1.1 ? 1e9 : Math.max(0, l.x0 - q.c, q.c - l.x1));
    // Most programs draw the marks of a letter always just before it, or always just after it.
    let pre = 0; let post = 0;
    for (const q of loose) {
      q.c = q.ink ? (q.ink[0] + q.ink[1]) / 2 : (q.x0 + q.x1) / 2; q.k = at(q.n);
      // A stretch line drawn to carry the mark is not its letter.
      q.next = order[q.k]; for (let k = q.k; k < q.k + 3; k++) if (order[k] && order[k].t !== '') { q.next = order[k]; break; }
      const a = away(q.next, q); const b = away(order[q.k - 1], q); const lim = q.size * 0.15;
      if (a < lim && b >= lim) pre++; else if (b < lim && a >= lim) post++;
    }
    const side = pre > post * 4 + 1 ? 0 : post > pre * 4 + 1 ? -1 : null;
    for (const q of loose) {
      const c = q.c;
      const sure = side === 0 ? q.next : side && order[q.k - 1];
      if (sure && away(sure, q) < q.size * 0.4) { (q.mark ? (sure.marks = sure.marks || []) : (sure.dots = sure.dots || [])).push(q); continue; }
      const k = at(q.n); let best = null; let cost = 1e9;
      const weigh = (l, step) => {
        if (!stands(l) || Math.abs(l.y - q.y) > q.size * 1.1) return;
        const off = Math.max(0, l.x0 - c, c - l.x1) + Math.abs(l.y - q.y) * 0.1 + step * q.size * 0.004;
        if (off < cost) { cost = off; best = l; }
      };
      for (let d = 0; d < 8; d++) { weigh(order[k + d], d); weigh(order[k - 1 - d], d + 0.5); }
      if (cost > q.size * 0.25) for (const l of order) weigh(l, 8);
      if (best && cost < q.size * 0.6) (q.mark ? (best.marks = best.marks || []) : (best.dots = best.dots || [])).push(q);
      else if (q.dot) { q.t = q.dot; q.soft = ''; out.push(q); }
    }
    // In Arabic text (not Persian or Urdu) some fonts name their ي and ه with the Persian letters.
    const all = raw.map((r) => r.u).join('');
    const persian = /[پچژگٹڈڑں\uFB56-\uFB59\uFB7A-\uFB7D\uFB8A\uFB8B\uFB92-\uFB95\uFB66-\uFB69\uFB88\uFB89\uFB8C\uFB8D\uFBAE-\uFBB1]/.test(all);
    for (const r of out) {
      if (!persian && r.said == null) {
        if (/[\uFBFE\uFBFF]/.test(r.u)) r.t = r.t.replace(/ی/g, 'ي'); else if (/[یﯼﯽ]/.test(r.u)) r.t = r.t.replace(/ی/g, 'ى');
        r.t = r.t.replace(/ھ/g, 'ه').replace(/ک/g, 'ك');
      }
      const known = r.f.tab && r.said == null && (r.f.tab.l[r.gid] || r.f.alone.get(r.gid));
      if (known && /^\uFFFD?$/.test(r.t) && r.w) r.t = typeof known === 'string' ? known : known[(r.dots || []).map((d) => d.gid).sort((a, b) => a - b).join('.')] || r.t;
      if (!AR.test(r.t)) continue;
      const dots = (r.dots || []).sort((a, b) => b.c - a.c);
      const e = r.f.tab && r.said == null && r.f.tab.l[r.gid];
      let whole = null;
      if (e) whole = typeof e === 'string' ? e : e[dots.map((d) => d.gid).sort((a, b) => a - b).join('.')];
      // Only when the PDF's own letter is one of them: another edition of the font may number its shapes differently.
      if (whole && [...r.t].some((c) => (typeof e === 'string' ? e : Object.values(e).join('')).includes(c))) r.t = whole;
      else for (const d of dots) if (d.dot && !r.t.includes(d.dot)) r.t += d.dot;
      const ls = [...r.t]; const marks = r.marks || [];
      if (marks.length) {
        const put = ls.map(() => '');
        for (const q of marks.sort((a, b) => (/ّ/.test(b.mark) ? 1 : 0) - (/ّ/.test(a.mark) ? 1 : 0))) {
          let n = ls.length < 2 ? 0 : Math.max(0, Math.min(ls.length - 1, Math.floor(((r.x1 - q.c) / (r.x1 - r.x0 || 1)) * ls.length)));
          const same = marks.filter((o) => /ّ/.test(o.mark) === /ّ/.test(q.mark));
          if (ls.length === 2 && !/^ّ$/.test(q.mark)) { const vs = marks.filter((o) => !/^ّ$/.test(o.mark)).sort((a, b) => b.c - a.c); if (vs.length === 2) n = vs.indexOf(q); } else if (same.length > 1 && put[n]) n = Math.min(ls.length - 1, n + 1);
          if (/ً/.test(q.mark) && ls.length > 1 && /[اى]/.test(ls[ls.length - 1])) n = ls.length - 1;
          if (!put[n].includes(q.mark)) put[n] += q.mark;
        }
        r.t = ls.map((c, n) => c + put[n]).join('');
      } else if (r.soft && !whole) r.t = r.soft;
    }
    if (!persian) for (const r of out) if (/[یھک]/.test(r.t)) r.t = r.t.replace(/ی(?=.*[\u0621-\u064A])/g, 'ي').replace(/ی/g, /[\uFBFE\uFBFF]/.test(r.u) ? 'ي' : 'ى').replace(/ھ/g, 'ه').replace(/ک/g, 'ك');
    return out;
  }

  /** Puts the drawn letters in place of the ones the text layer gives, on lines that have Arabic in them. */
  function useDrawn(lines, page, m) {
    const flat = lines.filter((l) => !l.vert);
    if (!flat.some((l) => l.chars.some((c) => AR.test(c.c)))) return false;
    let drawn;
    try { drawn = drawnLetters(page, m); } catch { return false; }
    if (!drawn.length) return false;
    const rows = flat.map((l) => { const ys = l.chars.map((c) => c.y).sort((a, b) => a - b); return { l, y: ys[ys.length >> 1], got: [] }; });
    for (const g of drawn) {
      const c = (g.x0 + g.x1) / 2; let best = null; let cost = 1e9;
      for (const r of rows) {
        const dy = Math.abs(r.y - g.y); const s = r.l.size || g.size;
        if (dy > s * 0.8) continue;
        const dx = Math.max(0, r.l.bbox[0] - c, c - r.l.bbox[2]);
        if (dx > g.size * 1.2) continue;
        if (dy + dx < cost) { cost = dy + dx; best = r; }
      }
      if (best) best.got.push(g);
    }
    let i = 0;
    for (const r of rows) {
      const { l, got } = r;
      if (!got.some((g) => AR.test(g.t)) && !l.chars.some((c) => AR.test(c.c))) continue;
      const before = l.chars.filter((c) => c.c.trim() && !MARKS.test(c.c)).length;
      const after = got.reduce((n, g) => n + [...g.t].filter((c) => c.trim() && !MARKS.test(c)).length, 0);
      if (after < before * 0.6) continue; // drawn in a way that cannot be followed: keep the text layer
      l.chars = got.map((g) => ({ c: g.t, x0: g.x0, x1: Math.max(g.x1, g.x0 + 0.01), y: g.y, i: i++, size: g.size, bold: g.f.bold, italic: g.f.italic, fam: g.f.fam, color: g.hex, points: g.points, drawn: true }));
      // The order on the page, so a line is never read in the order it happened to be drawn.
      l.drawn = true;
      // Word puts a space under a slash or a joined letter; it is not a space between words.
      const solid = l.chars.filter((c) => c.c.trim());
      l.chars = l.chars.filter((c) => c.c !== ' ' || !solid.some((q) => Math.min(c.x1, q.x1) - Math.max(c.x0, q.x0) > (c.x1 - c.x0) * 0.6));
      const ink = l.chars.filter((c) => c.c.trim());
      const big = Math.max(l.size || 0, ...ink.map((c) => c.size));
      const low = ink.length ? ink.map((c) => c.y).sort((a, b) => a - b)[ink.length >> 1] : r.y;
      l.bbox = [Math.min(...l.chars.map((c) => c.x0)), low - big * 0.86, Math.max(...l.chars.map((c) => c.x1)), low + big * 0.22];
      if (ink.length) { l.bold = ink.every((c) => c.bold); for (const c of l.chars) { delete c.own; delete c.sup; } markSizes(l); }
    }
    for (let k = lines.length - 1; k >= 0; k--) if (!lines[k].chars.some((c) => c.c.trim())) lines.splice(k, 1);
    return true;
  }

  /** A left-to-right line with Arabic words in it: sorted as drawn, each Arabic stretch turned round. */
  function ltrOrder(chars) {
    const ps = chars.map((c) => ({ t: c.c, x0: c.x0, x1: c.x1, c })).sort((a, b) => (a.x0 + a.x1) - (b.x0 + b.x1));
    const out = [];
    for (const q of ps) {
      const r = out[out.length - 1];
      if (r && r.t.trim() && q.t.trim() && q.x0 - r.x1 > (q.c.size || 10) * 0.22) out.push({ t: ' ', x0: r.x1, x1: q.x0, c: q.c });
      if (q.c.points) q.t = q.c.points < 0 ? (FLIP[q.t] && /[)\]}>»]/.test(q.t) ? FLIP[q.t] : q.t) : (/[(\[{<«]/.test(q.t) ? FLIP[q.t] : q.t);
      out.push(q);
    }
    for (let i = 0; i < out.length; i++) {
      if (!AR.test(out[i].t)) continue;
      let end = i; for (let j = i; j < out.length && !/[A-Za-zÀ-ɏ]/.test(out[j].t); j++) if (AR.test(out[j].t)) end = j;
      out.splice(i, end - i + 1, ...numbersBack(out.slice(i, end + 1).reverse()));
      i = end;
    }
    return out;
  }
  /** Numbers inside a turned stretch go back to left to right. */
  function numbersBack(a) {
    const N = (q) => q && /[0-9٠-٩۰-۹]/.test(q.t);
    for (let i = 0; i < a.length; i++) { if (!N(a[i])) continue; let e = i; while (N(a[e + 1]) || (a[e + 1] && /^[-.,:/٫٬]$/.test(a[e + 1].t) && N(a[e + 2]))) e++; a.splice(i, e - i + 1, ...a.slice(i, e + 1).reverse()); i = e; }
    return a;
  }
  /** A right-to-left line in reading order: pieces sorted from right to left by where they are drawn, then
   *  Latin words and numbers turned back left to right (the same rules Word uses to lay the line out). */
  function rtlOrder(chars) {
    const drawn = chars.some((c) => c.drawn);
    const ps = (drawn ? chars.map((c) => ({ t: c.c, x0: c.x0, x1: c.x1, c })) : pieces(chars)).sort((a, b) => (b.x0 + b.x1) - (a.x0 + a.x1));
    const out = [];
    for (const q of ps) {
      const r = out[out.length - 1];
      const size = q.c.size || 10;
      const gap = r ? r.x0 - q.x1 : 0;
      // In "الاتفاق" the first alef sits at the same spot as the ligature's alef and is dropped as a double: the
      // hole it leaves is one alef wide.
      if (r && q.lig && /^لا/.test(q.t) && gap > size * 0.12 && gap < size * 0.5) out.push({ t: 'ا', x0: q.x1, x1: r.x0, c: q.c });
      else if (r && r.t.trim() && q.t.trim() && gap > size * 0.22) out.push({ t: ' ', x0: q.x1, x1: r.x0, c: q.c });
      out.push(q);
    }
    const L = (q) => q && /[A-Za-zÀ-ɏ]/.test(q.t); const N = (q) => q && /[0-9٠-٩۰-۹]/.test(q.t);
    const stop = (q) => AR.test(q.t) && !N(q) || /[·•|،؛]/.test(q.t);
    const done = new Set();
    for (let i = 0; i < out.length; i++) {
      if (!L(out[i]) && !N(out[i])) continue;
      let end = -1;
      for (let j = i; j < out.length && !stop(out[j]); j++) if (L(out[j])) end = j;
      if (end >= 0) {
        // 7C, 3D: digits stuck to the left of the Latin word belong to it.
        for (let j = end + 1; j < out.length && out[j].t.trim() && !stop(out[j]) && !FLIP[out[j].t]; j++) if (N(out[j])) end = j;
      } else {
        end = i;
        while (end + 1 < out.length && (N(out[end + 1]) || (/^[-–.,:/٫٬]$/.test(out[end + 1].t) && N(out[end + 2])))) end++;
      }
      const run = out.slice(i, end + 1).reverse();
      out.splice(i, run.length, ...run);
      const apart = end > i && (run.some(L) || run.some((q) => /[-–/]/.test(q.t)));
      run.forEach((q) => { done.add(q); if (apart) q.ltr = true; });
      i = end;
    }
    // Brackets are stored as drawn (mirrored) in many files: ]7[ instead of [7].
    for (const q of out) {
      if (!q.c.points || !FLIP[q.t]) continue;
      // The shape on the page says which bracket it is.
      const opens = /[(\[{<«]/.test(q.t); const want = done.has(q) ? q.c.points < 0 : q.c.points > 0;
      if (opens !== want) q.t = FLIP[q.t];
    }
    const br = out.filter((q) => !done.has(q) && FLIP[q.t] && !q.c.points);
    if (br.length && /[)\]}»>]/.test(br[0].t)) for (const q of br) q.t = FLIP[q.t];
    return out;
  }

  /** Signs that an Arabic text layer is damaged (common in PDFs from browsers and design programs):
   *  lam-alef stored backwards, marks split off their letter, shaped glyphs, numbers glued to words. */
  function looksBroken(text) {
    if (PRES_FORMS.test(text)) return true;
    const bad = (text.match(/(^|\s)ا[أإآ]ل|\s[ً-ٟ]|[ء-ي][0-9]|[0-9][ء-ي]/g) || []).length;
    // A few glued numbers on a long page are not worth reading the whole page as a picture.
    return bad >= 2 && bad > text.split(/\s+/).length * 0.02;
  }

  /** Signs that a text layer in any language gives wrong words: fonts without a proper letter map come
   *  out as "?" boxes, private-use codes or strings of symbols instead of words. */
  function textBroken(text, drawn) {
    if (isRtl(text)) {
      // Read from the drawn letters: the order is right, so only letters with no name at all count (3س and ب)5 are fine).
      if (drawn) { const n = (text.match(/[\uFFFD\uE000-\uF8FF]/g) || []).length; return n > 5 && n > text.length * 0.02; }
      return looksBroken(text);
    }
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
  /** Letters of one line → pieces in reading order. */
  const ordered = (chars) => {
    const raw = chars.map((c) => c.c).join('');
    // Numbers on their own (2019 - 2026) follow the direction of the page.
    const rtl = /[A-Za-zÀ-ɏ]/.test(raw) || AR.test(raw) ? lineRtl(raw) : pageRtl;
    return rtl ? rtlOrder(chars) : chars.some((c) => c.drawn) ? ltrOrder(chars) : pieces(chars);
  };
  let pageRtl = false;
  /** Direction of a line: a long Latin name inside an Arabic line of an Arabic page does not turn it round. */
  const lineRtl = (t) => isRtl(t) || (pageRtl && (t.match(RTL_CHARS) || []).length > (t.match(LTR_CHARS) || []).length * 0.2 && AR.test(t));

  /** Letters of one line → runs of text with the same look (bold, italic, colour, underline), in reading order. */
  function runsOf(chars) {
    const runs = [];
    for (const q of ordered(chars)) {
      const c = q.c; const blank = !q.t.trim();
      const last = runs[runs.length - 1];
      const st = { bold: !!c.bold, italic: !!c.italic, color: c.color || '', under: !!c.under, sup: !!c.sup, own: c.own || 0, fam: c.fam || '', ltr: !!q.ltr };
      if (last && ((blank && !last.ltr === !st.ltr) || sameLook(last, st))) last.text += q.t; else runs.push({ text: q.t, ...st });
    }
    const out = [];
    for (const r of runs) {
      let t = r.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').replace(new RegExp(` (${MARKS.source})`, 'g'), '$1');
      const last = out[out.length - 1];
      if (!last || / $/.test(last.text)) t = t.replace(/^ /, '');
      t = tanween(t);
      if (t) out.push({ ...r, text: t });
    }
    while (out.length) { const l = out[out.length - 1]; l.text = l.text.replace(/ $/, ''); if (l.text) break; out.pop(); }
    return out;
  }
  const sameLook = (a, b) => !!a.bold === !!b.bold && !!a.italic === !!b.italic && (a.color || '') === (b.color || '') && !!a.under === !!b.under && !!a.sup === !!b.sup && (a.own || 0) === (b.own || 0) && (a.fam || '') === (b.fam || '') && !a.ltr === !b.ltr;
  /** Puts runs one after the other, joined with a space (or a tab), merging those that look the same. */
  function addRuns(runs, more, glue = ' ') {
    more.forEach((r, k) => {
      const last = runs[runs.length - 1];
      let t = r.text;
      if (last && k === 0) { if (glue === ' ' && /[A-Za-z]-$/.test(last.text)) last.text = last.text.slice(0, -1); else t = glue + t; }
      if (last && sameLook(last, r)) last.text += t; else runs.push({ ...r, text: t });
    });
    return runs;
  }
  const look = (r) => ({ bold: r.bold, italic: r.italic, color: r.color, under: r.under, sup: r.sup, own: r.own, fam: r.fam, ltr: r.ltr });
  /** MuPDF drops the last alef of a line in words like جداً. The mark ً stands on a letter other than ة ء ى only when an
   *  alef follows it, so the missing one is put back. */
  const tanween = (t) => t.replace(/([بتثجحخدذرزسشصضطظعغفقكلمنهوي])ً(?![\u0600-\u06FF])/g, '$1اً');
  const runsText = (runs) => runs.map((r) => r.text).join('');

  /** Pages that have a real text layer: lines rebuilt letter by letter, so Arabic comes out in order.
   *  Tables come out as tables: ruled ones from the lines drawn in the PDF, others from text in columns. */
  function readTextLayer(page, m, opts = {}) {
    const st = page.toStructuredText('preserve-whitespace');
    const lines = [];
    let cur = null; let i = 0;
    st.walk({
      beginLine(bbox) { cur = { bbox, chars: [], size: 0, bold: true }; },
      onChar(c, origin, font, size, quad, color) {
        // Slanted letters lean over their neighbours: their place is measured along the line they stand on.
        const flat = Math.abs(quad[7] - quad[5]) < 0.01;
        const x0 = flat ? Math.min(quad[4], quad[6]) : Math.min(quad[0], quad[6]); const x1 = flat ? Math.max(quad[4], quad[6]) : Math.max(quad[2], quad[4]);
        const name = (font && font.getName && font.getName()) || '';
        const bold = !!((font && font.isBold && font.isBold()) || /bold|black|heavy/i.test(name));
        const italic = !!((font && font.isItalic && font.isItalic()) || /italic|oblique/i.test(name));
        if (/^[\uF020-\uF0FF]$/.test(c)) c = SYMBOLS[c.charCodeAt(0) & 255] || c;
        cur.chars.push({ c, x0, x1, y: origin ? origin[1] : quad[5], i: i++, size, bold, italic, fam: wordFont(name), color: hexOf(color) });
        if (Math.abs(quad[3] - quad[1]) > Math.abs(quad[2] - quad[0]) + 0.01) cur.turned = (cur.turned || 0) + 1;
        if (c.trim()) {
          cur.size = Math.max(cur.size, size);
          if (!bold) cur.bold = false;
        }
      },
      endLine() {
        if (cur && cur.chars.length) { if (cur.turned > cur.chars.length / 2) cur.vert = true; markSizes(cur); lines.push(cur); }
        cur = null;
      },
    });
    if (st.destroy) st.destroy();
    // One line that MuPDF cut in two in the middle of a word (في) is put back together.
    const mend = () => {
      for (let k = lines.length - 1; k > 0; k--) {
        const a = lines[k - 1]; const b = lines[k];
        if (a.vert || b.vert || Math.abs(a.chars[0].y - b.chars[0].y) > Math.max(1, a.size * 0.1) || Math.abs(a.size - b.size) > 1) continue;
        if (Math.min(Math.abs(a.bbox[0] - b.bbox[2]), Math.abs(b.bbox[0] - a.bbox[2])) > Math.max(a.size, b.size) * 0.35) continue;
        a.chars.push(...b.chars); a.bold = a.bold && b.bold;
        a.bbox = [Math.min(a.bbox[0], b.bbox[0]), Math.min(a.bbox[1], b.bbox[1]), Math.max(a.bbox[2], b.bbox[2]), Math.max(a.bbox[3], b.bbox[3])];
        lines.splice(k, 1);
      }
    };
    mend();
    // The same cut, with the two halves stored far from each other: one ends and the other starts with half a glyph.
    const half = (c) => c && thin(c) && AR.test(c.c) && !MARKS.test(c.c);
    const lastOf = (l) => l.chars.filter((c) => !MARKS.test(c.c)).pop();
    for (const b of lines.slice()) {
      if (b.vert || !half(b.chars[0])) continue;
      const f = b.chars[0];
      const a = lines.find((l) => { const e = lastOf(l); return l !== b && !l.vert && half(e) && Math.abs(e.y - f.y) < f.size * 0.9 && Math.abs(e.x0 - f.x0) < f.size * 0.8; });
      if (!a) continue;
      for (const c of b.chars) c.y += a.chars[0].y - f.y;
      const e = lastOf(a); a.chars.splice(a.chars.indexOf(e), 1); const [p, q] = e.x0 < f.x0 ? [e, f] : [f, e];
      f.c = p.c + q.c; f.x0 = p.x0 - f.size * 0.3; f.x1 = q.x0 + f.size * 0.2;
      a.chars.push(...b.chars); a.bold = a.bold && b.bold;
      a.bbox = [Math.min(a.bbox[0], b.bbox[0]), a.bbox[1], Math.max(a.bbox[2], b.bbox[2]), a.bbox[3]];
      lines.splice(lines.indexOf(b), 1);
    }
    const hidden = !!m && imageCover(page, m) > 0.6 && page.__hiddenText;
    const drawn = !!m && !hidden && useDrawn(lines, page, m);
    if (drawn) { mend(); page.__drawn = true; }
    ligBackwards = ligatureOrder(lines);
    pageRtl = isRtl(lines.map((l) => l.chars.map((c) => c.c).join('')).join(' '));
    const grids = m ? findGrids(page, m) : [];
    const art = m ? pageArt(page, m) : { fills: [], rules: [], dots: [] };
    if (art.tan && !drawn) {
      for (const ln of lines) {
        const near = art.tan.filter((q) => Math.abs(q.y - ln.chars[0].y) < ln.size * 0.5);
        // A mark left behind at another word.
        ln.chars = ln.chars.filter((c, k) => c.c !== 'ً' || !thin(c) || (k === ln.chars.length - 1 && k > 0 ? Math.abs(ln.chars[k - 1].x0 - c.x0) < ln.size * 1.2 && !near.length : !near.length) || (ln.chars[k + 1] && /[اء]/.test(ln.chars[k + 1].c) && Math.abs(ln.chars[k + 1].x0 - c.x0) < 0.4) || near.some((q) => Math.abs(q.x - c.x0) < ln.size));
        for (const q of near) {
          if (q.alef == null || ln.chars.some((c) => /[اﺍﺎ]/.test(c.c) && Math.abs(c.x0 - q.alef) < ln.size * 0.15)) continue;
          const k = ln.chars.findIndex((c) => AR.test(c.c) && !MARKS.test(c.c) && c.x0 > q.alef && c.x0 - q.alef < ln.size * 0.6);
          if (k < 0) continue;
          const c = ln.chars[k];
          if (ln.chars[k + 1] && ln.chars[k + 1].c === 'ً') ln.chars.splice(k + 1, 1);
          ln.chars.splice(k + 1, 0, { ...c, c: 'ا', x0: q.alef, x1: c.x0 }, { ...c, c: 'ً', x0: q.alef, x1: q.alef });
        }
      }
      for (let k = lines.length - 1; k >= 0; k--) if (!lines[k].chars.length) lines.splice(k, 1);
    }
    // On a scan with a hidden OCR layer, sizes and places are rough and text that lines up is usually stamps
    // and specks, not a table.
    const scan = hidden;
    const real = !!m && !scan;
    const items = [];
    const free = [];
    // Pictures go in as images; their labels are already in the picture, so those lines are left out.
    const pics = m && opts.pictures !== false ? findPictures(page, m, grids, lines) : [];
    const inPic = new Set(pics.flatMap((p) => p.inside));
    for (const p of pics) { try { items.push(cutPicture(page, m, p)); } catch { /* a picture that cannot be drawn is skipped */ } }
    if (real) underline(lines, art.rules, grids);
    const turned = [];
    for (const ln of lines) {
      if (inPic.has(ln)) continue;
      const [x0, y0, x1, y1] = ln.bbox;
      const yc = (y0 + y1) / 2;
      const g = grids.find((t) => yc > t.y0 && yc < t.y1 && x1 > t.x0 && x0 < t.x1);
      if (g) { g.lines.push(ln); continue; }
      // Text written up the side of the page goes after the rest, so it does not break up the lines beside it.
      if (ln.vert) { const it = lineItem(ln, ln.chars); if (it) turned.push({ text: it.text, runs: it.runs, size: Math.min(8, it.size), bold: it.bold, y: 1e6, real: true }); continue; }
      // A wide gap inside a line usually separates two cells or two columns.
      for (const part of splitAtGaps(ln.chars)) { const it = lineItem(ln, part); if (it) free.push(it); }
    }
    // A bullet or a number with a wide gap after it (Word's lists) belongs to the words beside it.
    if (real) {
      for (const b of free.slice()) {
        if (!/^([•●◦▪▫■▸►➢❖❑✓‣⁃∙·]|\(?(\d{1,2}|[a-zA-Z]|[أ-ي])[.)]|[-–—])$/.test(b.text) || b.vert) continue;
        const near = free.filter((l) => l !== b && Math.abs(l.base - b.base) < b.size * 0.35 && !l.vert).map((l) => ({ l, d: lineRtl(l.text) ? b.x0 - l.x1 : l.x0 - b.x1 })).filter((q) => q.d > -1 && q.d < b.size * 3.6).sort((p, q) => p.d - q.d)[0];
        if (!near || LIST.test(near.l.text)) continue;
        const { l } = near;
        l.runs = [{ ...l.runs[0], text: b.text + ' ', bold: b.bold, under: false }, ...l.runs]; l.text = runsText(l.runs);
        l.mark = b; free.splice(free.indexOf(b), 1);
      }
    }
    for (const g of grids) {
      const t = gridTable(g, art.fills);
      if (t) { if (real) t.real = true; items.push(t); } else for (const ln of g.lines) { const it = lineItem(ln, ln.chars); if (it) free.push(it); }
    }
    if (!real) {
      const whole = []; const seen = new Set();
      const ed = free.length ? { L: Math.min(...free.map((l) => l.x0)), R: Math.max(...free.map((l) => l.x1)) } : null;
      const left = ed ? sideColumns(free, items, ed, null) : free;
      for (const r of left) { if (seen.has(r.ln)) continue; seen.add(r.ln); const li = lineItem(r.ln, r.ln.chars); if (li) whole.push(li); }
      return [...items, ...groupLines(whole)];
    }
    items.push(...turned);
    if (!free.length) return finish(items, page);
    const ext = [...free, ...items.filter((p) => p.x0 != null)];
    const edge = { L: Math.min(...ext.map((l) => l.x0)), R: Math.max(...ext.map((l) => l.x1)) };
    const left = findAligned(sideColumns(free, items, edge, art), items, edge, art);
    return finish([...items, ...groupTyped(left, edge, art)], page);
  }

  /** The page's own size and the edges of what is on it, so Word gets the same page. */
  function finish(items, page) {
    items.drawn = !!page.__drawn;
    const b = page.getBounds();
    const w = b[2] - b[0]; const h = b[3] - b[1];
    const xs = items.filter((p) => p.x0 != null);
    items.geom = { w, h, L: xs.length ? Math.max(0, Math.min(...xs.map((p) => p.x0)) - b[0]) : 57, R: xs.length ? Math.max(0, w - (Math.max(...xs.map((p) => p.x1)) - b[0])) : 57,
      T: xs.length ? Math.max(0, Math.min(...xs.map((p) => p.y)) - b[1]) : 57, B: xs.length ? Math.max(0, h - (Math.max(...xs.map((p) => p.y1 || p.y)) - b[1])) : 57 };
    return items;
  }

  /** A MuPDF colour → RRGGBB; nothing for black and near black (Word's own text colour). */
  function hexOf(c, keepBlack) {
    if (c == null) return '';
    let a = typeof c === 'number' ? [c, c, c] : [...c];
    if (a.length === 1) a = [a[0], a[0], a[0]];
    if (a.length === 4) a = [0, 1, 2].map((k) => (1 - a[k]) * (1 - a[3]));
    if (a.length !== 3) return '';
    if (!keepBlack && Math.max(...a) < 0.2) return '';
    return a.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /** Coloured boxes (title bars, table headers) and drawn lines (underlines, rules under headings). */
  function pageArt(page, m) {
    const fills = []; const rules = []; const dots = []; const tan = [];
    const pb = page.getBounds();
    const pw = pb[2] - pb[0];
    try {
      const dev = new m.Device({
        // Where each ً followed by an alef is drawn: the text layer loses that alef at the end of a line.
        fillText(text, ctm) {
          let mark = null;
          text.walk({ showGlyph(font, trm, gid, uni) {
            const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4]; const y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
            if (uni === 0x64B) { mark = { x, y }; tan.push(mark); } else { if (mark && /[اﺍﺎ]/.test(String.fromCodePoint(Math.max(32, uni)))) mark.alef = x; mark = null; }
          } });
        },
        fillPath(path, evenOdd, ctm, cs, color, alpha) {
          const [x0, y0, x1, y1] = path.getBounds(null, ctm);
          const hex = hexOf(color, true);
          if (x1 - x0 < 8 && y1 - y0 < 8 && x1 - x0 > 1.2 && Math.abs((x1 - x0) - (y1 - y0)) < 1) dots.push({ x0, x1, y: (y0 + y1) / 2 });
          if (y1 - y0 <= 3 && x1 - x0 > 6) rules.push({ x0, x1, y: (y0 + y1) / 2, h: Math.max(0.5, y1 - y0), color: hex });
          else if (y1 - y0 > 5 && x1 - x0 > 8 && (alpha == null || alpha > 0.5)) fills.push({ x0, y0, x1, y1, hex });
        },
        strokePath(path, stroke, ctm, cs, color) {
          const [x0, y0, x1, y1] = path.getBounds(null, ctm);
          if (y1 - y0 <= 3 && x1 - x0 > 6) rules.push({ x0, x1, y: (y0 + y1) / 2, h: Math.max(0.5, Math.min(3, (stroke && stroke.getLineWidth && stroke.getLineWidth()) || 0.75)), color: hexOf(color, true) });
        },
      });
      page.run(dev, m.Matrix.identity);
      dev.close();
    } catch { return { fills: [], rules: [], dots: [] }; }
    return { fills, dots, tan, rules: rules.filter((r) => r.x1 - r.x0 <= pw && r.color !== 'FFFFFF') };
  }
  /** The colour drawn behind a place on the page ('' for white). The last box drawn is on top. */
  function fillAt(fills, x0, y0, x1, y1) {
    const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2;
    let hex = '';
    for (const f of fills) {
      if (cx < f.x0 || cx > f.x1 || cy < f.y0 || cy > f.y1) continue;
      const w = Math.min(x1, f.x1) - Math.max(x0, f.x0);
      if (w >= (x1 - x0) * 0.7) hex = f.hex;
    }
    return hex === 'FFFFFF' ? '' : hex;
  }

  /** Letters with a line drawn just below them are underlined. */
  function underline(lines, rules, grids) {
    for (const r of rules) {
      if (grids.some((g) => r.y > g.y0 - 3 && r.y < g.y1 + 3 && r.x1 > g.x0 && r.x0 < g.x1)) continue;
      for (const ln of lines) {
        const base = ln.chars[0].y; const size = ln.size || 10;
        if (r.y < base - 0.5 || r.y > base + size * 0.28) continue;
        const on = ln.chars.filter((c) => (c.x0 + c.x1) / 2 > r.x0 - 0.5 && (c.x0 + c.x1) / 2 < r.x1 + 0.5);
        if (!on.some((c) => c.c.trim())) continue;
        // Much longer than the words above it: a rule across the page, not an underline.
        const w = Math.max(...on.map((c) => c.x1)) - Math.min(...on.map((c) => c.x0));
        if (w < (r.x1 - r.x0) * 0.8) continue;
        r.used = true;
        for (const c of on) c.under = true;
      }
    }
  }

  /** The usual letter size of a line; small raised letters are superscripts, other sizes are kept per word. */
  function markSizes(ln) {
    const n = {};
    for (const c of ln.chars) if (c.c.trim()) { const k = Math.round(c.size * 2) / 2; n[k] = (n[k] || 0) + 1; }
    const keys = Object.keys(n).sort((a, b) => n[b] - n[a] || b - a);
    if (!keys.length) return;
    const main = Number(keys[0]);
    ln.size = main;
    if (keys.length < 2) return;
    const base = ln.chars.find((c) => c.c.trim() && Math.abs(c.size - main) <= 0.5).y;
    for (const c of ln.chars) {
      if (c.size < main * 0.85 && c.y < base - main * 0.12) c.sup = true;
      else if (Math.abs(c.size - main) > Math.max(0.6, main * 0.1)) c.own = Math.round(c.size * 2) / 2;
    }
  }

  function lineItem(ln, part) {
    const ink = part.filter((c) => c.c.trim());
    const runs = runsOf(part);
    const text = runsText(runs);
    if (!text) return null;
    const [, y0, , y1] = ln.bbox;
    const size = ln.size || Math.max(...ink.map((c) => c.size)) || (y1 - y0) * 0.8;
    return { text, runs, x0: Math.min(...ink.map((c) => c.x0)), x1: Math.max(...ink.map((c) => c.x1)), y0, y1, size,
      bold: ink.every((c) => c.bold), base: ink[0].sup ? y1 - size * 0.22 : ink[0].y, ln, vert: ln.vert };
  }

  /** Typed pages: lines → paragraphs that keep their place: gap above, indent, side, colour, rule below. */
  function groupTyped(segs, edge, art) {
    if (!segs.length) return [];
    const hs = segs.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
    const lh = hs[Math.floor(hs.length / 2)] || 10;
    const yc = (l) => (l.y0 + l.y1) / 2;
    const rtlPage = isRtl(segs.map((l) => l.text).join(' '));
    // Pieces on the same row become one line: with a space when they are close, with a tab when they are apart.
    const rows = [];
    for (const l of segs.slice().sort((a, b) => yc(a) - yc(b))) {
      const r = rows[rows.length - 1];
      if (r && Math.abs(yc(l) - r.yc) < Math.min(lh, l.y1 - l.y0) * 0.45 && r.ls.every((q) => l.x0 > q.x1 - 2 || l.x1 < q.x0 + 2)) r.ls.push(l); else rows.push({ yc: yc(l), ls: [l] });
    }
    const lines = rows.map(({ ls }) => {
      if (ls.length === 1) return { ...ls[0], rtl: lineRtl(ls[0].text), tabs: null };
      const rtl = lineRtl(ls.map((q) => q.text).join(' ')) || (rtlPage && !/[A-Za-z]{3}/.test(ls.map((q) => q.text).join(' ')));
      ls.sort((a, b) => (rtl ? b.x1 - a.x1 : a.x0 - b.x0));
      const runs = []; const tabs = [];
      ls.forEach((q, k) => {
        const p = ls[k - 1];
        const far = p && (rtl ? p.x0 - q.x1 : q.x0 - p.x1) > q.size * 1.6;
        if (far) {
          // The last piece usually ends at the edge (a date, a price): an end tab keeps it there.
          const end = k === ls.length - 1 && Math.abs(rtl ? q.x0 - edge.L : edge.R - q.x1) < q.size;
          tabs.push({ pos: rtl ? edge.R - (end ? q.x0 : q.x1) : (end ? q.x1 : q.x0) - edge.L, end });
        }
        addRuns(runs, q.runs, p ? (far ? '\t' : ' ') : '');
      });
      return { text: runsText(runs), runs, rtl, tabs: tabs.length ? tabs : null, x0: Math.min(...ls.map((q) => q.x0)), x1: Math.max(...ls.map((q) => q.x1)),
        y0: Math.min(...ls.map((q) => q.y0)), y1: Math.max(...ls.map((q) => q.y1)), size: Math.max(...ls.map((q) => q.size)), bold: ls.every((q) => q.bold), base: ls[0].base };
    });
    // On a right-to-left page, a line in Latin letters that starts at the right follows the page.
    const mixed = pageRtl || segs.filter((l) => AR.test(l.text)).length > segs.length * 0.25;
    for (const l of lines) if (!l.rtl && mixed && !l.tabs && edge.R - l.x1 < (l.x0 - edge.L) * 0.6) l.rtl = true;
    // Bullets drawn as small shapes instead of letters (browsers do this).
    for (const l of lines) {
      if (LIST.test(l.text) || !l.runs.length) continue;
      const d = art.dots.find((q) => q.y > l.y0 && q.y < l.y1 && (l.rtl ? q.x0 >= l.x1 && q.x0 - l.x1 < l.size * 2 : q.x1 <= l.x0 && l.x0 - q.x1 < l.size * 2));
      if (d) { l.runs = [{ text: '• ' + l.runs[0].text, ...look(l.runs[0]) }, ...l.runs.slice(1)]; l.text = runsText(l.runs); }
    }
    const W = edge.R - edge.L || 1;
    const paras = []; let cur = null; let prev = null;
    // The usual step from line to line on this page: a clearly wider one starts a new paragraph.
    const hops = lines.slice(1).map((l, k) => (Math.abs(l.size - lines[k].size) < 0.6 ? yc(l) - yc(lines[k]) : 0)).filter((d, k) => d > lines[k + 1].size * 0.9 && d < lines[k + 1].size * 2.2).sort((a, b) => a - b);
    const pitch = hops.length >= 4 ? hops[Math.floor(hops.length * 0.35)] : 0;
    for (const [at, l] of lines.entries()) {
      l.fill = fillAt(art.fills, l.x0, l.y0, l.x1, l.y1);
      const rule = art.rules.some((r) => !r.used && prev && r.y > yc(prev) && r.y < yc(l) && r.x1 - r.x0 > W * 0.3);
      const start = (q) => (q.rtl ? edge.R - q.x1 : q.x0 - edge.L);
      const end = (q) => (q.rtl ? q.x0 - edge.L : edge.R - q.x1);
      let split = !cur || rule || /^(\S+@\S+|(https?:|www\.)\S+)$/.test(prev.text);
      if (!split) {
        const step = yc(l) - yc(prev);
        const usual = cur.steps.length ? cur.steps[0] : 0;
        const widest = Math.min(...cur.ls.map(end), end(l));
        // The first word of this line would have fitted on the line before: the writer pressed Enter there.
        const first = (l.x1 - l.x0) * Math.min(1, (l.text.split(' ')[0].length + 1) / Math.max(1, l.text.length));
        const short = end(prev) - widest > first + l.size * 0.8 || (end(prev) > W * 0.12 && end(prev) > first + l.size * 0.8);
        const after = lines[at + 1] ? yc(lines[at + 1]) - yc(l) : 0;
        const wider = !usual && pitch && step > pitch * 1.3 && Math.abs(after - step) > step * 0.06;
        // Two lines both pushed to the far side (a date above a number) are two lines, not one paragraph.
        const aside = start(l) > W * 0.3 && start(prev) > W * 0.3 && end(l) < W * 0.03 && end(prev) < W * 0.03 && l.x1 - l.x0 < W * 0.45 && prev.x1 - prev.x0 < W * 0.45;
        split = wider || aside || step > Math.max(lh, l.size) * 2.1 || (usual && step > usual * 1.25) || short || !!prev.tabs || !!l.tabs || l.rtl !== cur.rtl
          || Math.abs(l.size - prev.size) > Math.max(0.8, prev.size * 0.12) || l.fill !== prev.fill || LIST.test(l.text) || (l.bold !== prev.bold && cur.ls.length === 1)
          || (!(Math.abs((l.x0 + l.x1) - (prev.x0 + prev.x1)) < 6 && start(l) > W * 0.03) && Math.abs(start(l) - start(prev)) > l.size * 1.2 && !(cur.ls.length === 1 && start(l) < start(prev) + 1) && !LIST.test(prev.text));
        if (!split) cur.steps.push(step);
      }
      if (split) { cur = { ls: [], steps: [], rtl: l.rtl }; paras.push(cur); }
      cur.ls.push(l); prev = l;
    }
    // Both edges straight: every line but the last reaches the far side.
    const straight = ({ ls, rtl }) => ls.length > 1 && ls.slice(0, -1).every((l) => !l.tabs && (rtl ? l.x0 - edge.L : edge.R - l.x1) < 1.6) && ls.slice(1).every((l) => Math.abs(rtl ? l.x1 - ls[1].x1 : l.x0 - ls[1].x0) < 1.6);
    const just = paras.some((q) => q.ls.length > 3 && straight(q));
    return paras.map(({ ls, steps, rtl }) => {
      const x0 = Math.min(...ls.map((l) => l.x0)); const x1 = Math.max(...ls.map((l) => l.x1));
      const y0 = ls[0].y0; const y1 = ls[ls.length - 1].y1;
      const runs = [];
      ls.forEach((l) => addRuns(runs, l.runs.map((r) => ({ ...r }))));
      const size = ls.map((l) => l.size).sort((a, b) => a - b)[Math.floor(ls.length / 2)];
      const lead = edge.R - x1; const trail = x0 - edge.L;
      const centred = (l) => Math.abs((l.x0 + l.x1) / 2 - (edge.L + edge.R) / 2) < Math.max(4, W * 0.015);
      const out = { text: runsText(runs), runs, size, bold: ls.every((l) => l.bold), y: y0, y1, x0, x1, real: true, rtl, edge,
        // Where Word's own line would start and end for these letters.
        top: ls[0].base - ls[0].size * 0.92, foot: ls[ls.length - 1].base + ls[ls.length - 1].size * 0.25 };
      if (!ls[0].tabs && ls.every(centred) && Math.min(lead, trail) > W * 0.04) out.center = true;
      else {
        const near = rtl ? lead : trail; const far = rtl ? trail : lead;
        // Pushed to the other side of the page (a date, a signature).
        if (near > W * 0.3 && far < W * 0.03) out.far = true;
        else {
          if (near > size * 0.6) out.indent = near;
          const rest = ls.slice(1).map((l) => (rtl ? edge.R - l.x1 : l.x0 - edge.L));
          if (rest.length) { const body = Math.min(...rest); const f = (rtl ? edge.R - ls[0].x1 : ls[0].x0 - edge.L) - body; if (Math.abs(f) > size * 0.4) { out.indent = body > size * 0.3 ? body : 0; out.first = f; } }
        }
      }
      if (just && !out.center && !out.far && straight({ ls, rtl })) out.both = true;
      if (ls[0].tabs) out.tabs = ls[0].tabs;
      if (ls[0].fill) out.fill = ls[0].fill;
      if (steps.length) out.step = steps.reduce((a, b) => a + b, 0) / steps.length;
      const below = art.rules.find((r) => !r.used && r.y >= y1 - size * 0.5 && r.y < y1 + size * 0.9 && r.x1 - r.x0 > W * 0.3 && r.x0 < x1 && r.x1 > x0);
      if (below) { below.used = true; out.rule = { color: below.color, h: below.h, gap: Math.max(1, below.y - out.foot) }; }
      return out;
    });
  }

  /** Two columns that run down the page (a CV with a side bar, a newsletter). Running text is read one column
   *  after the other; short lines stay side by side, so a CV keeps its look. */
  function sideColumns(free, items, edge, art) {
    if (free.length < 16) return free;
    const W = edge.R - edge.L; const yc = (l) => (l.y0 + l.y1) / 2;
    let best = null;
    for (let f = 0.22; f <= 0.78; f += 0.01) {
      const x = edge.L + W * f;
      const cross = [...free, ...items].filter((l) => l.x0 < x + 3 && l.x1 > x - 3).map((l) => [l.y0 != null ? l.y0 : l.y, l.y1 || l.y + 10]).sort((a, b) => a[0] - b[0]);
      let from = -1e9;
      for (const [a, b] of [...cross, [1e9, 1e9]]) {
        if (a > from) {
          const inside = free.filter((l) => yc(l) > from && yc(l) < a);
          const lft = inside.filter((l) => l.x1 <= x); const rgt = inside.filter((l) => l.x0 >= x);
          const n = Math.min(lft.length, rgt.length);
          if (n >= 7 && (!best || lft.length + rgt.length > best.n * 1.02)) best = { x, n: inside.length, lft, rgt };
        }
        from = Math.max(from, b);
      }
    }
    if (!best) return free;
    const { lft, rgt } = best;
    const box = (ls) => ({ L: Math.min(...ls.map((l) => l.x0)), R: Math.max(...ls.map((l) => l.x1)) });
    const a = box(lft); const b = box(rgt);
    // Cells of a table sit on the same rows; columns of text do not, or are full of long lines.
    const rowsOf = (ls) => ls.map(yc);
    const ys = rowsOf(rgt);
    const same = rowsOf(lft).filter((y) => ys.some((q) => Math.abs(q - y) < 1.5)).length / lft.length;
    const full = (ls, e) => ls.filter((l) => l.x1 - l.x0 > (e.R - e.L) * 0.7).length / ls.length;
    const text = full(lft, a) >= 0.55 && full(rgt, b) >= 0.55 && Math.min(a.R - a.L, b.R - b.L) > W * 0.25;
    const long = [...lft, ...rgt].reduce((t, l) => t + l.text.length, 0) / (lft.length + rgt.length);
    if (same > 0.6 && !(text && long > 25)) return free;
    if (!art && !(text && long > 25)) return free;
    const rtl = isRtl([...lft, ...rgt].map((l) => l.text).join(' '));
    const make = (ls, e) => { if (!art) return groupLines(ls); const own = []; const rest = findAligned(ls, own, e, art); return [...own, ...groupTyped(rest, e, art)].sort((p, q) => p.y - q.y); };
    const y0 = Math.min(...lft.concat(rgt).map((l) => l.y0)); const y1 = Math.max(...lft.concat(rgt).map((l) => l.y1));
    // Rules under headings show how wide a column really is.
    if (art) for (const r of art.rules) for (const e of [a, b]) if (r.x0 < e.R && r.x1 > e.L && r.y > y0 && r.y < y1 && r.x1 - r.x0 < W * 0.8 && (e === a ? r.x1 < b.L : r.x0 > a.R)) { e.L = Math.min(e.L, r.x0); e.R = Math.max(e.R, r.x1); }
    const pa = make(lft, a); const pb = make(rgt, b);
    const one = rtl ? pb : pa;
    const paras = rtl ? [...pb, ...pa] : [...pa, ...pb];
    const base = { y: y0, y1, x0: a.L, x1: b.R, real: !!art, text: paras.map((p) => p.text).join(' '), size: paras[0].size };
    if (text && long > 25) items.push({ ...base, type: 'block', paras, cols: art ? { at: [one.length], w: rtl ? [b.R - b.L, a.R - a.L] : [a.R - a.L, b.R - b.L], gap: b.L - a.R } : null });
    else {
      // A coloured side bar keeps its full width and height.
      const bar = (e) => art.fills.filter((f) => f.x0 <= e.L + 1 && f.x1 >= e.R - 1 && f.y0 <= y0 + 8 && f.y1 >= y1 - 40 && f.hex !== 'FFFFFF' && f.x1 - f.x0 < W * 0.75).pop();
      const ba = bar(a); const bb = bar(b);
      const mid = ba ? ba.x1 : bb ? bb.x0 : (a.R + b.L) / 2;
      const aL = ba ? Math.max(0, ba.x0) : a.L; const bR = bb ? bb.x1 : b.R;
      const tall = ba || bb;
      const cell = (ls, e) => { const ps = ls.flatMap((p) => (p.type === 'table' ? p.rows.map((r, k) => rowPara(r, p, k, e)) : p.type === 'block' ? p.paras : [p]));
        return { text: ps.map((p) => p.text).join(' '), paras: ps, span: 1, x0: e === a ? aL : mid, x1: e === a ? mid : bR, fill: e === a ? ba && ba.hex : bb && bb.hex }; };
      items.push({ ...base, x0: aL, x1: bR, ...(tall ? { toEnd: tall.y1 } : {}), type: 'table', borders: 'none', side: true, rtl, rows: [[cell(pa, a), cell(pb, b)]], widths: [mid - aL, bR - mid] });
    }
    const used = new Set([...lft, ...rgt]);
    return free.filter((l) => !used.has(l));
  }
  /** A row of a small aligned table inside a side column → one line with tabs. */
  function rowPara(row, t, k, e) {
    const cells = t.rtl ? row.slice().reverse() : row;
    const w = t.rtl ? t.widths.slice().reverse() : t.widths;
    const runs = []; const tabs = []; let acc = 0;
    cells.forEach((c, n) => { if (n) tabs.push({ pos: acc, end: false }); acc += w[n]; addRuns(runs, c.runs && c.runs.length ? c.runs : [{ text: c.text }], n ? '\t' : ''); });
    const h = (t.heights && t.heights[k]) || 12; const y = t.y + (t.heights || []).slice(0, k).reduce((a, b) => a + b, 0);
    return { text: runsText(runs), runs, tabs, size: cells[0].size || 10, bold: false, y, y1: y + h, x0: e.L, x1: e.R, real: true, rtl: t.rtl, font: cells[0].font || '', edge: e };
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
    pix.destroy();
    return { type: 'image', data, ext: jpeg ? 'jpeg' : 'png', w: x1 - x0, h: y1 - y0, x0, x1, y0, y1, y: y0, real: true, text: '' };
  }

  function findGrids(page, m) {
    let H = []; let V = []; const FH = []; const FV = [];
    const add = (h, v, ax, ay, bx, by) => {
      if (Math.abs(ay - by) < 1.5) h.push({ y: (ay + by) / 2, x0: Math.min(ax, bx), x1: Math.max(ax, bx) });
      else if (Math.abs(ax - bx) < 1.5) v.push({ x: (ax + bx) / 2, y0: Math.min(ay, by), y1: Math.max(ay, by) });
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
    const pale = (c) => { const h = hexOf(c, true); return !!h && parseInt(h.slice(0, 2), 16) + parseInt(h.slice(2, 4), 16) + parseInt(h.slice(4, 6), 16) > 560; };
    try {
      const dev = new m.Device({
        fillPath(path, evenOdd, ctm, cs, color) {
          const b = path.getBounds(null, ctm);
          const w = b[2] - b[0]; const h = b[3] - b[1];
          // Word fills the edge of a shaded cell with thin pale strips: they are shading, not lines.
          if (Math.min(w, h) > 1.6 && Math.min(w, h) <= 4 && pale(color)) return;
          if (h <= 3 && w > 3) H.push({ y: (b[1] + b[3]) / 2, x0: b[0], x1: b[2], ink: hexOf(color, true) });
          else if (w <= 3 && h > 3) V.push({ x: (b[0] + b[2]) / 2, y0: b[1], y1: b[3] });
          else if (w <= 3 && h <= 3) { H.push({ y: (b[1] + b[3]) / 2, x0: b[0], x1: b[2] }); V.push({ x: (b[0] + b[2]) / 2, y0: b[1], y1: b[3] }); } else if (w < 2000 && h < 2000) for (const [a, c] of segs(path, ctm)) add(FH, FV, a[0], a[1], c[0], c[1]);
        },
        strokePath(path, stroke, ctm, cs, color) { const n = H.length; for (const [a, c] of segs(path, ctm)) add(H, V, a[0], a[1], c[0], c[1]); const ink = hexOf(color, true); for (let k = n; k < H.length; k++) H[k].ink = ink; },
      });
      page.run(dev, m.Matrix.identity);
      dev.close();
    } catch { return []; }
    // A long line is often drawn in pieces, cell by cell (Word does): pieces that follow each other are one line.
    const chain = (list, at, from, to) => {
      const out = [];
      for (const s of list.sort((a, b) => Math.round(a[at]) - Math.round(b[at]) || a[from] - b[from])) {
        const long = s[to] - s[from] > 6;
        let l = null; for (let k = out.length - 1; k >= 0 && k > out.length - 40; k--) if (Math.abs(out[k][at] - s[at]) < 0.8 && s[from] <= out[k][to] + 1.2 && s[to] >= out[k][from] - 1.2) { l = out[k]; break; }
        if (l) { if (long && l.long && s[from] > l[from] + 6) (l.cuts = l.cuts || []).push(s[from]); l[from] = Math.min(l[from], s[from]); l[to] = Math.max(l[to], s[to]); l.long = l.long || long; } else out.push({ ...s, long });
      }
      return out.filter((s) => s.long && s[to] - s[from] > 6);
    };
    H = chain(H, 'y', 'x0', 'x1'); V = chain(V, 'x', 'y0', 'y1');
    // The edge of a coloured box counts only where no line is drawn beside it.
    const h0 = H.slice(); const v0 = V.slice();
    for (const s of FH) if (s.x1 - s.x0 > 6 && !h0.some((q) => Math.abs(q.y - s.y) < 6 && q.x0 < s.x1 - 1 && q.x1 > s.x0 + 1)) H.push(s);
    for (const s of FV) if (s.y1 - s.y0 > 6 && !v0.some((q) => Math.abs(q.x - s.x) < 6 && q.y0 < s.y1 - 1 && q.y1 > s.y0 + 1)) V.push(s);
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
      const joints = gv.flatMap((s) => s.cuts || []).filter((y) => !gh.some((q) => Math.abs(q.y - y) < 6));
      if (gh.length < (joints.length ? 1 : 2) || gv.length < 2) continue;
      const xs = cuts([...gv.map((s) => s.x), ...gh.flatMap((s) => [s.x0, s.x1])]);
      let ys = cuts([...gh.map((s) => s.y), ...gv.flatMap((s) => [s.y0, s.y1])]);
      // A heading block with no lines between its rows: the rows are where its upright lines were drawn in pieces.
      if (ys.length < 3) ys = cuts([...ys, ...joints]);
      if (xs.length < 3 || ys.length < 3) continue;
      const inks = {}; for (const s of g) if (s.ink) inks[s.ink] = (inks[s.ink] || 0) + 1;
      const ink = Object.keys(inks).sort((a, b) => inks[b] - inks[a])[0] || '';
      grids.push({ xs, ys, gv, area, ink: ink === 'FFFFFF' ? '' : ink, x0: xs[0], x1: xs[xs.length - 1], y0: ys[0], y1: ys[ys.length - 1], lines: [] });
    }
    return grids;
  }

  /** The letters inside a grid → a table. Cells with no vertical line between them in a row are joined. */
  function gridTable(g, boxes = []) {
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
    const cells = spans.map((row) => row.map(() => ({ lines: [], runs: [], bold: true, any: false, size: 0, font: '', x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 })));
    for (const ln of g.lines) {
      const r = rowOf((ln.bbox[1] + ln.bbox[3]) / 2);
      const byCell = new Map();
      for (const ch of ln.chars) {
        if (ln.vert && byCell.size) { byCell.values().next().value.push(ch); continue; }
        const c = colOf((ch.x0 + ch.x1) / 2);
        const k = spans[r].findIndex(([a, b]) => c >= a && c <= b);
        if (!byCell.has(k)) byCell.set(k, []);
        byCell.get(k).push(ch);
      }
      for (const [k, chars] of byCell) {
        const it = lineItem(ln, chars.length ? chars : ln.chars);
        if (!it || k < 0) continue;
        const cell = cells[r][k];
        // Two pieces of the same row of a cell come in the reading direction.
        cell.lines.push(it); cell.any = true;
        cell.size = Math.max(cell.size, it.size); cell.font = cell.font || it.font;
        cell.x0 = Math.min(cell.x0, it.x0); cell.x1 = Math.max(cell.x1, it.x1); cell.y0 = Math.min(cell.y0, it.y0); cell.y1 = Math.max(cell.y1, it.y1);
        if (!chars.every((ch) => !ch.c.trim() || ch.bold)) cell.bold = false;
      }
    }
    const rows = []; const heights = []; let pad = 5.4;
    for (let r = 0; r < nr; r++) {
      const h = ys[r + 1] - ys[r];
      // Thin empty strips between double lines are not rows; a full empty row (a blank line of a form) is.
      if (!cells[r].some((c) => c.any) && h < 9) continue;
      heights.push(h);
      rows.push(spans[r].map(([a, b], k) => {
        const c = cells[r][k];
        const cell = { text: '', bold: c.any && c.bold, span: b - a + 1 };
        const fill = fillAt(boxes, xs[a] + 1, ys[r] + 1, xs[b + 1] - 1, ys[r + 1] - 1);
        if (fill) cell.fill = fill;
        if (!c.any) return cell;
        const rtl = isRtl(c.lines.map((l) => l.text).join(' '));
        c.lines.sort((p, q) => (Math.abs((p.y0 + p.y1) - (q.y0 + q.y1)) < 5 ? (rtl ? q.x1 - p.x1 : p.x0 - q.x0) : p.y0 - q.y0));
        const runs = [];
        c.lines.forEach((l) => addRuns(runs, l.runs));
        const padL = c.x0 - xs[a]; const padR = xs[b + 1] - c.x1;
        pad = Math.min(pad, Math.max(1.5, Math.min(padL, padR) * 0.85));
        const align = Math.abs(padL - padR) < Math.max(3, (xs[b + 1] - xs[a]) * 0.04) && padL > c.size ? 'center' : padR < padL - c.size && padR < c.size * 1.5 ? 'right' : 'left';
        return { ...cell, text: runsText(runs), runs, size: c.size, vert: c.lines.every((l) => l.vert), align, middle: Math.abs((c.y0 + c.y1) - (ys[r] + ys[r + 1])) < Math.max(3, h * 0.2) };
      }));
    }
    if (rows.filter((r) => r.some((c) => c.text)).length < 2 || Math.max(...rows.map((r) => r.length)) < 2) return null;
    // A drawing frame with its title block is not a table: one "cell" would hold most of the page.
    for (let r = 0; r < nr; r++) for (const [a, b] of spans[r]) if ((xs[b + 1] - xs[a]) * (ys[r + 1] - ys[r]) > g.area * 0.3) return null;
    const words = rows.flat().map((c) => c.text).join(' ');
    const widths = xs.slice(1).map((x, c) => x - xs[c]);
    return { type: 'table', rows, widths, heights, rtl: isRtl(words), y: g.y0, y1: g.y1, x0: g.x0, x1: g.x1, text: words, size: 10, pad, ink: g.ink };
  }

  /** Tables without lines: three or more rows whose text sits in the same columns. Two wide columns of
   *  running text (a newsletter layout) are read as columns instead: the whole first column, then the second. */
  function findAligned(free, items, edge, art) {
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
        const at = []; let count = 0;
        const paras = order.flatMap((k) => { if (count) at.push(count); const col = run.flatMap((row) => row.segs.filter((s) => bandOf(s) === k)); const ps = edge ? groupTyped(col, { L: bands[k][0], R: bands[k][1] }, art) : groupLines(col); count += ps.length; return ps; });
        run.forEach((row) => row.segs.forEach((s) => used.add(s)));
        items.push({ type: 'block', paras, cols: edge ? { at, w: order.map((k) => bands[k][1] - bands[k][0]), gap: bands[1][0] - bands[0][1] } : null, real: !!edge, x0: bands[0][0], x1: bands[bands.length - 1][1], y1: run[run.length - 1].y1, y: run[0].y0, text: paras.map((p) => p.text).join(' '), size: paras[0] ? paras[0].size : 10 });
        continue;
      }
      // Cells stay left to right; the .docx writer turns right-to-left tables around.
      const order = bands.map((_, k) => k);
      const trows = run.map((row) => order.map((k) => {
        const segs = row.segs.filter((s) => bandOf(s) === k).sort((a, b) => (rtl ? b.x0 - a.x0 : a.x0 - b.x0) || a.y0 - b.y0);
        const runs = [];
        for (const s of segs) if (s.runs) addRuns(runs, s.runs);
        const cell = { text: runs.length ? runsText(runs) : segs.map((s) => s.text).join(' '), bold: segs.length > 0 && segs.every((s) => s.bold), span: 1 };
        if (edge && segs.length) {
          const [a, b] = bands[k];
          Object.assign(cell, { runs, size: segs[0].size, font: segs[0].font });
          const dl = Math.min(...segs.map((s) => s.x0)) - a; const dr = b - Math.max(...segs.map((s) => s.x1));
          cell.align = dr < 2 && dl > 4 ? 'right' : Math.abs(dl - dr) < 2 && dl > 4 ? 'center' : 'left';
          const f = art && fillAt(art.fills, segs[0].x0, segs[0].y0, segs[0].x1, segs[0].y1); if (f) cell.fill = f;
        }
        return cell;
      }));
      run.forEach((row) => row.segs.forEach((s) => used.add(s)));
      const widths = edge ? order.map((k) => (k + 1 < bands.length ? (bands[k][1] + bands[k + 1][0]) / 2 : bands[k][1] + 4) - (k ? (bands[k - 1][1] + bands[k][0]) / 2 : bands[k][0] - 4)) : order.map((k) => bands[k][1] - bands[k][0] + 12);
      const more = edge ? { real: true, heights: run.map((row, k) => (k + 1 < run.length ? run[k + 1].y0 : row.y1) - row.y0), x0: bands[0][0] - 4, x1: bands[bands.length - 1][1] + 4, y1: run[run.length - 1].y1 } : {};
      const words = trows.flat().map((c) => c.text).join(' ');
      items.push({ type: 'table', rows: trows, widths, rtl, y: run[0].y0, text: words, size: 10, plain: true, ...more });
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
    const real = pages.filter((p) => p && p.pageH && !p.isPic);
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
  const LIST = /^\s*(?:[•●◦▪▫■▸►➢❖❑✓‣⁃∙·*]|[-–—](?=\s)|\(?(?:\d{1,3}|[a-zA-Z]|[ivx]{1,4})[.)]|[٠-٩]{1,3}[.)\-]|[أ-ي][.)\-])\s+/;
  const BULLET = /^\s*(?:[•●◦▪▫■▸►➢❖❑‣⁃∙·*]|[-–—])\s+/;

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
  function getWorker(lang, ui, slot = 0) {
    const key = lang + '#' + slot;
    if (!workers[key]) {
      workers[key] = (async () => {
        if (!slot) ui.progress(0, 1, 'Loading the reading engine and language files (first time only)…');
        // The small language files read as well as the big ones in our tests and take a third less time.
        // Arabic is read with the bigger, more careful model: the light one misses more Arabic words.
        // If one kind does not start (a phone short of memory, a dropped download), the other is tried.
        const fast = { langPath: 'https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_fast@4.1.0', gzip: false, cachePath: 'fast' };
        return FM.ocrEngine(lang, /ara/.test(lang) && !window.__ocrFast ? [{}, fast] : [fast, {}]);
      })();
      workers[key].catch(() => { delete workers[key]; });
    }
    return workers[key];
  }
  const turns = {};
  /** Reads one picture. psm says what it shows: 6 a page or a block of text, 7 one line. (Reading pages as 3 is an
   *  eighth quicker, but it mixed up the order of forms and lost numbers.) Each engine does one picture at a time. */
  function readImage(lang, ctx, slot, psm, img, opts = {}, want = { text: true, blocks: true }) {
    const key = lang + '#' + slot;
    const go = async () => {
      const w = await getWorker(lang, ctx.ui, slot);
      if (w.psm !== psm) { await w.setParameters({ tessedit_pageseg_mode: psm }); w.psm = psm; }
      // An engine the phone stopped (no memory) never answers: after 5 minutes it is closed and the page is read
      // again more lightly, instead of the visitor waiting for ever.
      let timer;
      const stuck = new Promise((ok, no) => { timer = setTimeout(() => no(new Error('The reading engine stopped responding.')), 300000); });
      try { return (await Promise.race([w.recognize(img, opts, want), stuck])).data; } catch (e) {
        if (/stopped responding/.test(e.message)) { delete workers[key]; try { w.terminate(); } catch { /* gone */ } }
        throw e;
      } finally { clearTimeout(timer); }
    };
    const p = (turns[key] || Promise.resolve()).then(go, go);
    turns[key] = p.catch(() => {});
    return p;
  }
  /** Runs the small jobs of one page on all the engines that page may use. */
  async function shareOut(list, ctx, fn) {
    let k = 0;
    await Promise.all((ctx.team || [ctx.slot || 0]).map(async (slot) => { while (k < list.length) { const x = list[k++]; await fn(x, slot); } }));
  }
  /** Closes one engine (a page language no longer needed). */
  async function closeWorker(lang, slot) {
    const key = lang + '#' + slot; const w = workers[key];
    if (w) { delete workers[key]; try { await (await w).terminate(); } catch { /* already gone */ } }
  }
  /** Closes every reading engine and gives its memory back. */
  async function closeWorkers() {
    const all = Object.keys(workers).map((k) => { const w = workers[k]; delete workers[k]; return w; });
    for (const w of all) { try { await (await w).terminate(); } catch { /* already gone */ } }
  }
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

  /** Scanned pages: lines from Tesseract, grouped into paragraphs. Sizes are in points.
   *  In Arabic lines, a Latin "word" read with low confidence is almost always a misread Arabic
   *  word, so that spot is read again in Arabic only. */
  /** Cleans a scanned page before reading: evens out yellowed or unevenly lit paper, stretches faded ink
   *  to full black, and removes lone specks. Returns a PNG of the cleaned page. */
  async function cleanScan(pix, dpi = 300) {
    const { g, w, h } = pixGray(pix);
    return grayImage(cleanGray(g, w, h, dpi), w, h);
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
    // A small blob close to letters may be one of their dots (ب ت ث), so only lone ones go; a pixel or two always goes.
    const tiny = Math.max(1, Math.round(2 * (dpi / 200) ** 2)); const near = Math.round(dpi * 0.045);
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
      if (count > minArea || top) continue;
      if (count > tiny) {
        const x = blob[0] % w; const y = (blob[0] - x) / w; let ink = -count;
        for (let yy = Math.max(0, y - near); yy <= Math.min(h - 1, y + near) && ink < minArea; yy++) for (let xx = Math.max(0, x - near); xx <= Math.min(w - 1, x + near); xx++) if (g[yy * w + xx] < 140) ink++;
        if (ink >= minArea) continue;
      }
      for (const p of blob) g[p] = 255;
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

  /** A grey picture for the reading engine, written as plain bytes (PGM). Making a PNG instead took longer than some
   *  reads, and the browser slows that to about a second per picture when the visitor looks at another tab. */
  function grayImage(g, w, h) {
    const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`);
    return new Blob([head, g]);
  }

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
    const out = new Uint8ClampedArray(w * h).fill(255);
    const a = (deg * Math.PI) / 180; const F = 65536;
    const co = Math.round(Math.cos(a) * F); const si = Math.round(Math.sin(a) * F);
    const cx = w / 2; const cy = h / 2;
    for (let y = 0; y < h; y++) {
      // Where this row starts on the crooked page; every step to the right moves by (co, si).
      let sx = Math.round((cx - (cx * co) / F - ((y - cy) * si) / F) * F); let sy = Math.round((cy - (cx * si) / F + ((y - cy) * co) / F) * F);
      for (let x = 0, o = y * w; x < w; x++, o++, sx += co, sy += si) {
        const ix = Math.floor(sx / F); const iy = Math.floor(sy / F);
        if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) continue;
        const k = iy * w + ix; const p = g[k]; const q = g[k + 1]; const r = g[k + w]; const t = g[k + w + 1];
        if (p === 255 && q === 255 && r === 255 && t === 255) continue;
        const fx = (sx - ix * F) / F; const fy = (sy - iy * F) / F;
        out[o] = (p * (1 - fx) + q * fx) * (1 - fy) + (r * (1 - fx) + t * fx) * fy;
      }
    }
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
    let budget = 160; const jobs = [];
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
          jobs.push({ c, ws, conf, arTable, img: grayImage(cg, cw, ch) });
        }
      }
    }
    await shareOut(jobs, ctx, async ({ c, ws, conf, arTable, img }, slot) => {
          const tidy = (r) => ({ text: clean((r.text || '').replace(/\s+/g, ' ')).replace(/^[|\[\]_~]+|[|\[\]_~]+$/g, '').trim(), conf: r.confidence || 0 });
          let best = tidy(await readImage(lang, ctx, slot, '6', img, {}, { text: true }));
          if (arTable && /[A-Za-z]/.test(best.text)) {
            const ar = tidy(await readImage('ara', ctx, slot, '6', img, {}, { text: true }));
            if (ar.text && ar.conf >= best.conf - 10) best = ar;
          }
          const old = ws.map((x) => x.text).join(' ');
          // Keep the first reading when the second one only swaps Arabic for Latin letters.
          if (arTable && isRtl(old) && !isRtl(best.text) && /[A-Za-z]/.test(best.text)) return;
          if (best.text && best.conf >= Math.max(40, Math.min(conf, 85))) c.text = best.text;
    });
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

  async function readScan(m, page, ctx) {
    const { dpi, lang } = ctx;
    const pix = P.render(m, page, dpi, 'gray');
    const first = pixGray(pix);
    // MuPDF's memory is not freed by the browser: without this, long scans ended with "malloc failed".
    pix.destroy();
    const { w: W, h: H } = first;
    let { g } = first;
    // The page as scanned is kept for its shading (cleaning turns grey bands white).
    let raw = ctx.layout === false ? null : g.slice();
    if (ctx.clean !== false) cleanGray(g, W, H, dpi);
    // A page scanned or photographed a little crooked is turned straight, so table rules run level.
    const deg = skewAngle(g, W, H);
    if (deg) { g = rotateGray(g, W, H, deg); if (raw) raw = rotateGray(raw, W, H, deg); }
    let grids = ctx.tables === false ? [] : findGrid(g, W, H, dpi);
    const hrules = grids.hrules || [];
    for (const t of grids) eraseGrid(g, W, t);
    // rotateAuto straightens what is still crooked (not when tables were found: their cells need these exact positions).
    const data = await readImage(lang, ctx, ctx.slot || 0, '6', grayImage(g, W, H), { rotateAuto: !deg && !grids.length });
    if (grids.some((t) => t.open)) {
      const all = [];
      for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const x of l.words || []) all.push({ text: clean(x.text), conf: x.confidence, bbox: x.bbox });
      grids = grids.filter((t) => !t.open || openColumns(t, all, dpi));
    }
    const px2pt = 72 / dpi;
    const recheck = lang.includes('ara') && lang !== 'ara';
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
            const unsure = words.filter((wd) => /[A-Za-z]/.test(wd.text) && !(wd.conf >= 75) && !/@|\d/.test(wd.text));
            await shareOut(unsure, ctx, async (wd, slot) => {
              const pad = Math.round((l.bbox.y1 - l.bbox.y0) * 0.25);
              const x0 = Math.max(0, wd.bbox.x0 - pad); const y0 = Math.max(0, l.bbox.y0 - pad);
              const cw = Math.min(W, wd.bbox.x1 + pad) - x0; const ch = Math.min(H, l.bbox.y1 + pad) - y0;
              if (cw < 3 || ch < 3) return;
              const cg = new Uint8ClampedArray(cw * ch);
              for (let y = 0; y < ch; y++) cg.set(g.subarray((y0 + y) * W + x0, (y0 + y) * W + x0 + cw), y * cw);
              const t = clean((await readImage('ara', ctx, slot, '7', grayImage(cg, cw, ch), {}, { text: true })).text || '');
              wd.text = t && isRtl(t) ? t : '';
              wd.reread = true;
            });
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
    // How sure the reading engine was, on average: low means a bad scan, handwriting or the wrong language.
    const cf = []; for (const b of data.blocks || []) for (const q of b.paragraphs || []) for (const l of q.lines || []) for (const x of l.words || []) if (/[\p{L}\p{N}]/u.test(x.text)) cf.push(x.confidence);
    const all = recs.map(recText).join('');
    return { paras, latin: (all.match(/[A-Za-zÀ-ɏ]/g) || []).length, arabic: (all.match(/[؀-ۿ]/g) || []).length, conf: cf.length ? cf.reduce((a, b) => a + b, 0) / cf.length : 0, words: paras.reduce((s, p) => s + (p.text ? p.text.split(/\s+/).length : 0), 0) };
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
    let budget = 8; const jobs = [];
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
      jobs.push({ s, x0, y0, img: grayImage(cg, cw, ch) });
    }
    await shareOut(jobs, ctx, async (q, slot) => { q.res = await readImage(lang, ctx, slot, '6', q.img); });
    for (const { s, x0, y0, res } of jobs) {
      const inStrong = (x) => { const cx = (x.bbox.x0 + x.bbox.x1) / 2; const cy = (x.bbox.y0 + x.bbox.y1) / 2; return strong.some((r) => cx > r.bb.x0 && cx < r.bb.x1 && cy > r.bb.y0 && cy < r.bb.y1); };
      for (const b of res.blocks || []) {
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
    return (s, real) => {
      const r = s / (body || 11);
      // Typed pages keep the size they have in the PDF.
      if (real) return { pt: Math.max(4, Math.round(s * 2) / 2), heading: r >= 1.15 };
      if (r < 1.2) return { pt: r < 0.8 ? 10 : 12, heading: false };
      return { pt: Math.min(28, Math.round(12 * r)), heading: true };
    };
  }

  /** The PDF's font → the same family in Word. Fonts a computer may not have become their nearest common one. */
  function wordFont(name) {
    const n = String(name || '').replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[\s_-]/g, '');
    for (const [re, f] of [[/calibri|carlito/, 'Calibri'], [/cambria|caladea/, 'Cambria'], [/tahoma/, 'Tahoma'], [/verdana/, 'Verdana'], [/georgia/, 'Georgia'],
      [/segoe/, 'Segoe UI'], [/trebuc/, 'Trebuchet MS'], [/garamond/, 'Garamond'], [/comic/, 'Comic Sans MS'], [/traditionalarabic/, 'Traditional Arabic'],
      [/simplifiedarabic/, 'Simplified Arabic'], [/sakkal/, 'Sakkal Majalla'], [/arabictypesetting/, 'Arabic Typesetting'], [/andalus/, 'Andalus'], [/aptos/, 'Calibri'], [/century/, 'Century Gothic'], [/courier|mono|consol/, 'Courier New'],
      [/sans|arial|helvet/, 'Arial'], [/times|serif|roman|minion|palatino|bookman|naskh|amiri|cmr|nimbusrom|scheherazade/, 'Times New Roman']]) if (re.test(n)) return f;
    return 'Arial';
  }

  /** Text runs of one paragraph or cell: bold, italic, colour and underline where the page has them. */
  function runsXml(p, rtl, half, font, allBold) {
    const runs = p.runs && p.runs.length && (p.real || !allBold) ? p.runs : [{ text: p.text, bold: allBold || p.bold }];
    const all = runs.map((r) => r.text).join('');
    const latin = rtl && !AR.test(all) && /[A-Za-z]/.test(all);
    // Arabic letters look smaller than Latin ones at the same size, so Arabic read from a scan gets 2 pt more.
    return runs.filter((r) => r.text).map((r) => {
      const f = font || r.fam || 'Arial';
      const hs = r.own && p.real ? Math.round(r.own * 2) : half;
      const cs = p.real ? hs : half + 4;
      // White letters need the dark box behind them.
      const color = r.color && !(/^F[0-9A-F]F[0-9A-F]F/.test(r.color) && !p.fill) ? `<w:color w:val="${r.color}"/>` : '';
      const pr = `<w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>${r.bold ? '<w:b/><w:bCs/>' : ''}${r.italic ? '<w:i/><w:iCs/>' : ''}${color}<w:sz w:val="${hs}"/><w:szCs w:val="${cs}"/>${r.under ? '<w:u w:val="single"/>' : ''}${r.sup ? '<w:vertAlign w:val="superscript"/>' : ''}`;
      // In a right-to-left paragraph, words in Latin letters are written as left-to-right runs.
      if (rtl && r.ltr) {
        const [, a, t, z] = r.text.match(/^(\s*)([^]*?)(\s*)$/);
        const one = (x, dir) => (x ? `<w:r>${pr}${dir}</w:rPr>${x.split('\t').map((w) => (w ? `<w:t xml:space="preserve">${esc(w)}</w:t>` : '')).join('<w:tab/>')}</w:r>` : '');
        return one(a, '<w:rtl/>') + one(t, '') + one(z, '<w:rtl/>');
      }
      const parts = latin ? ['', r.text] : rtl ? r.text.split(/([A-Za-zÀ-ɏ](?:[^\u0600-\u06FF\t]*[A-Za-zÀ-ɏ0-9])?)/) : r.text.split(/([\u0600-\u06FF](?:[^A-Za-zÀ-ɏ\t]*[\u0600-\u06FF])?)/);
      // Arabic words inside a left-to-right paragraph are written right to left, or Word swaps them.
      return parts.map((t, k) => (t ? `<w:r>${pr}${(rtl ? !(k % 2) : k % 2) ? '<w:rtl/>' : ''}</w:rPr>${t.split('\t').map((x) => (x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('<w:tab/>')}</w:r>` : '')).join('');
    }).join('');
  }
  const shdXml = (fill) => (fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '');

  const tw = (pt) => Math.round(pt * 20);
  // The unseen mark at the end of a paragraph (and its bullet) has a size too; left at 12 pt it makes small print taller.
  const markSize = (half) => `<w:rPr><w:sz w:val="${half}"/><w:szCs w:val="${half}"/></w:rPr>`;
  function paraXml(p, size, font) {
    const rtl = p.rtl != null ? p.rtl : isRtl(p.text);
    const half = Math.round(size.pt * 2);
    const bullet = !size.heading && BULLET.test(p.text);
    const item = !bullet && !size.heading && LIST.test(p.text);
    if (bullet) {
      p = { ...p, text: p.text.replace(BULLET, '') };
      if (p.runs && p.runs.length) {
        // The bullet can be a run of its own (another font or colour).
        const rs = p.runs.map((r) => ({ ...r })); const all = rs.map((r) => r.text).join('');
        let cutN = all.length - all.replace(BULLET, '').length;
        for (const r of rs) { const k = Math.min(cutN, r.text.length); r.text = r.text.slice(k); cutN -= k; }
        p.runs = rs.filter((r) => r.text);
      }
    }
    if (p.real) return realPara(p, size, font, rtl, bullet);
    const ind = item ? '<w:ind w:left="360" w:hanging="360"/>' : p.indent && !bullet ? `<w:ind w:left="${Math.round(p.indent * 20)}"/>` : p.rightIndent ? `<w:ind w:right="${Math.round(p.rightIndent * 20)}"/>` : '';
    const jc = p.center ? 'center' : p.right ? 'right' : '';
    // Word wants these in schema order: keepNext, numPr, shd, bidi, spacing, ind, jc.
    const pPr = '<w:pPr>' + (size.heading ? '<w:keepNext/>' : '')
      + (bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '')
      + shdXml(p.fill)
      + (rtl ? '<w:bidi/>' : '')
      + `<w:spacing w:after="${size.heading ? 160 : bullet || item ? 60 : 120}" w:line="276" w:lineRule="auto"/>`
      + ind + (jc ? `<w:jc w:val="${jc}"/>` : '') + markSize(half) + '</w:pPr>';
    return `<w:p>${pPr}${runsXml(p, rtl, half, font, !!p.bold)}</w:p>`;
  }

  /** A paragraph of a typed page: the place, gap and look it has in the PDF. */
  function realPara(p, size, font, rtl, bullet) {
    const half = Math.round(size.pt * 2);
    // Word's own single line is about 1.17 times the letter size; wider steps on the page become wider lines.
    const line = p.step ? Math.round(Math.max(0.9, Math.min(3, p.step / (p.size * 1.17))) * 240) : 240;
    // These fonts leave a lot of room above and below their letters: the step on the page is kept exactly.
    const tall = p.real && /^(Traditional Arabic|Simplified Arabic|Sakkal Majalla|Arabic Typesetting|Andalus)$/.test(font || (p.runs && p.runs[0] && p.runs[0].fam) || '');
    const jc = p.center ? 'center' : p.far ? 'right' : p.both ? 'both' : '';
    const ind = [];
    const side = bullet ? Math.max(18, (p.indent || 0) + 14) : p.indent || 0;
    if (side && !p.center && !p.far) ind.push(`w:left="${tw(side)}"`);
    if (p.offFar) ind.push(`w:right="${tw(p.offFar)}"`);
    if (bullet) ind.push('w:hanging="280"');
    else if (p.first && !p.center && !p.far) ind.push(p.first > 0 ? `w:firstLine="${tw(p.first)}"` : `w:hanging="${tw(Math.min(-p.first, side || 0))}"`);
    const tabs = p.tabs && !bullet ? `<w:tabs>${p.tabs.map((t) => `<w:tab w:val="${t.end ? 'right' : 'left'}" w:pos="${tw(Math.max(1, t.pos))}"/>`).join('')}</w:tabs>` : '';
    const bdr = p.rule ? `<w:pBdr><w:bottom w:val="single" w:sz="${Math.max(4, Math.min(48, Math.round(p.rule.h * 8)))}" w:space="${Math.min(12, Math.round(p.rule.gap))}" w:color="${p.rule.color || '000000'}"/></w:pBdr>` : '';
    const pPr = '<w:pPr>' + (size.heading ? '<w:keepNext/>' : '') + (bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '')
      + bdr + shdXml(p.fill) + tabs + (rtl ? '<w:bidi/>' : '')
      + `<w:spacing w:before="${tw(Math.max(0, (p.gap || 0) - (line > 240 ? p.step - p.size * 1.17 : 0)))}" w:after="0" w:line="${tall ? tw(p.step || p.size * 1.35) : line}" w:lineRule="${tall ? 'exact' : 'auto'}"/>`
      + (ind.length ? `<w:ind ${ind.join(' ')}/>` : '') + (jc ? `<w:jc w:val="${jc}"/>` : '') + markSize(half) + '</w:pPr>';
    return `<w:p>${pPr}${runsXml(p, rtl, half, font, !!p.bold)}</w:p>`;
  }
  /** The empty space above each piece of a typed page, as it is in the PDF. */
  function withGaps(list, top) {
    let bottom = top;
    return list.map((p) => {
      if (!p.real || p.y == null || p.y > 1e5) return p;
      const from = p.top != null ? p.top : p.y; const to = p.foot != null ? p.foot : p.y1 || p.y;
      const gap = bottom == null ? 0 : Math.max(0, Math.min(400, from - bottom));
      bottom = Math.max(bottom == null ? -1e9 : bottom, p.rule ? to + p.rule.gap : to);
      return { ...p, gap };
    });
  }
  /** Indents and tabs are measured from the text edge of the page; Word measures them from the margin (or cell). */
  function based(p, L, R) {
    if (!p.edge) return p;
    const by = Math.max(0, p.rtl ? R - p.edge.R : p.edge.L - L);
    const off = Math.max(0, p.rtl ? p.edge.L - L : R - p.edge.R);
    return { ...p, offFar: p.far && off > 1.5 ? off : 0, indent: (p.indent || 0) + (by > 1.5 ? by : 0), tabs: p.tabs && p.tabs.map((t) => ({ ...t, pos: t.pos + by })) };
  }
  const spacer = (pt) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(pt))}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`;

  /** A table: borders like a normal Word table; right-to-left tables are laid out from the right.
   *  Tables read from a scan keep their look: no lines when the page has none (two blocks side by side),
   *  only the outer box when that is all the page shows, grey rows where the page has them. */
  function tableXml(t, font, sz) {
    if (t.real) t = { ...t, borders: t.plain ? 'none' : t.borders };
    const TOTAL = t.real ? Math.min(tw(t.widths.reduce((a, b) => a + b, 0)), t.room || 31000) : Math.round(9638 * Math.min(1, t.frac || 1)); // A4 width minus the margins, in twentieths of a point
    const sum = t.widths.reduce((a, b) => a + b, 0) || 1;
    let grid = t.widths.map((w) => Math.max(t.real ? 60 : 300, Math.round((w / sum) * TOTAL)));
    let rows = t.rows;
    if (t.rtl) { grid = grid.slice().reverse(); rows = rows.map((r) => r.slice().reverse()); }
    const line = (n, c) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="${c}"/>`;
    const nil = (n) => `<w:${n} w:val="nil"/>`;
    const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
    const borders = t.borders === 'none' ? sides.map(nil).join('')
      : t.borders === 'box' ? sides.map((n, k) => (k < 4 ? line(n, 'BFBFBF') : nil(n))).join('')
        : sides.map((n) => line(n, t.ink || '808080')).join('');
    const cellXml = (cell, c0, fill) => {
      const w = grid.slice(c0, c0 + cell.span).reduce((a, x) => a + x, 0);
      const rtl = isRtl(cell.text);
      const half = cell.size && sz ? Math.round(sz(cell.size, t.real).pt * 2) : 20;
      const al = t.real && rtl ? { left: 'right', right: '', center: 'center' }[cell.align] : cell.align === 'left' ? '' : !rtl || cell.align === 'center' ? cell.align : '';
      const jc = al ? `<w:jc w:val="${al}"/>` : '';
      const tcPr = `<w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cell.span > 1 ? `<w:gridSpan w:val="${cell.span}"/>` : ''}${shdXml(cell.fill || fill)}${cell.vert ? '<w:textDirection w:val="btLr"/>' : ''}${cell.middle ? '<w:vAlign w:val="center"/>' : ''}</w:tcPr>`;
      // A block of several paragraphs (side-by-side blocks) keeps its own paragraphs, sizes and alignment.
      if (cell.paras) return `<w:tc>${tcPr}${(t.real ? withGaps(cell.paras, t.y).map((q) => based(q, cell.x0, cell.x1)) : cell.paras).map((q) => paraXml(q, sz ? sz(q.size, q.real) : { pt: 12, heading: false }, font)).join('') || '<w:p/>'}</w:tc>`;
      return `<w:tc>${tcPr}<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="${t.real ? 0 : 20}" w:after="${t.real ? 0 : 20}"${t.real ? ' w:line="240" w:lineRule="auto"' : ''}/>${jc}${markSize(cell.text ? half : t.real ? 8 : 20)}</w:pPr>${cell.text ? runsXml(t.real ? { ...cell, real: true } : cell, rtl, half, font, !!cell.bold) : ''}</w:p></w:tc>`;
    };
    const trs = rows.map((row, r) => {
      let c0 = 0;
      const fill = t.fills && t.fills[r];
      return `<w:tr>${t.real && t.heights && t.heights[r] ? `<w:trPr><w:trHeight w:val="${tw(t.heights[r])}" w:hRule="atLeast"/></w:trPr>` : ''}${row.map((cell) => { const x = cellXml(cell, c0, fill); c0 += cell.span; return x; }).join('')}</w:tr>`;
    }).join('');
    const pad = t.side ? 0 : t.real ? tw(t.pad || 1.5) : 80;
    return `<w:tbl><w:tblPr>${t.rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="${t.real ? TOTAL : 0}" w:type="${t.real ? 'dxa' : 'auto'}"/>${t.real ? `<w:tblInd w:w="${tw(Math.max(0, t.inset || 0)) + (pad > 30 ? pad : 0)}" w:type="dxa"/>` : ''}<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${pad}" w:type="dxa"/><w:right w:w="${pad}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${trs}</w:tbl>${t.real ? spacer(1) : '<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>'}`;
  }

  // ---- One PDF page = one Word page. Word's letters and lines run a little larger than the PDF's, so a full page used
  // to spill a few lines onto a second one. The height of each page is worked out here the way Word lays it out, and a
  // page that is too long gets tighter gaps first, then slightly smaller letters.
  const LINE = { Arial: 1.15, Calibri: 1.221, 'Times New Roman': 1.15, Tahoma: 1.207, Georgia: 1.137, Cambria: 1.172, Verdana: 1.215, 'Courier New': 1.133, 'Segoe UI': 1.33 };
  let pen = null; const wide = new Map();
  /** Width of a word at 100 pt. */
  function wordWidth(word, font, bold) {
    const key = font + (bold ? '!' : '|') + word;
    let w = wide.get(key);
    if (w == null) {
      if (!pen) pen = new OffscreenCanvas(8, 8).getContext('2d');
      pen.font = `${bold ? 'bold ' : ''}100px "${font}", Arial`;
      w = pen.measureText(word).width;
      if (wide.size > 60000) wide.clear();
      wide.set(key, w);
    }
    return w;
  }
  const kids = (el, name) => [...el.children].filter((c) => c.localName === name);
  const kid = (el, name) => el && [...el.children].find((c) => c.localName === name);
  const num = (el, name) => Number((el && el.getAttribute('w:' + name)) || 0);
  function paraHeight(p, room) {
    const pPr = kid(p, 'pPr'); const sp = kid(pPr, 'spacing'); const ind = kid(pPr, 'ind');
    const gaps = (num(sp, 'before') + num(sp, 'after')) / 20;
    if (sp && sp.getAttribute('w:lineRule') === 'exact') return gaps + num(sp, 'line') / 20;
    const auto = (num(sp, 'line') || 240) / 240;
    const bot = kid(kid(pPr, 'pBdr'), 'bottom');
    const extra = bot ? num(bot, 'space') + num(bot, 'sz') / 8 : 0;
    const avail = Math.max(10, room - (num(ind, 'left') + num(ind, 'right')) / 20);
    const ext = p.getElementsByTagName('wp:extent')[0];
    if (ext) return gaps + Number(ext.getAttribute('cy')) / 12700 + 4;
    let x = num(ind, 'firstLine') / 20; let h = 0; let total = 0; let space = 0;
    for (const r of kids(p, 'r')) {
      const pr = kid(r, 'rPr');
      // Arabic letters take the complex-script size (szCs), which can differ from the Latin one.
      const cs = !!kid(pr, 'rtl') || /[\u0590-\u08FF\uFB1D-\uFEFC]/.test(r.textContent);
      const size = (num(kid(pr, cs && kid(pr, 'szCs') ? 'szCs' : 'sz'), 'val') || 24) / 2; const bold = !!kid(pr, 'b');
      const f = kid(pr, 'rFonts'); const font = (f && f.getAttribute('w:ascii')) || 'Arial'; const lh = size * (LINE[font] || 1.2);
      for (const c of r.children) {
        if (c.localName === 'tab') { x += size * 2; continue; }
        if (c.localName !== 't') continue;
        for (const w of c.textContent.split(/( )/)) {
          if (w === ' ') { space = size * 0.27; continue; }
          if (!w) continue;
          const ww = (wordWidth(w, font, bold) * size) / 100;
          if (x > 0 && x + space + ww > avail + 0.5) { total += h; h = 0; x = 0; space = 0; }
          if (ww > avail) { total += lh * Math.floor(ww / avail); x = ww % avail; } else x += space + ww;
          space = 0; h = Math.max(h, lh);
        }
      }
    }
    if (!h) { const m = kid(kid(pPr, 'rPr'), 'sz'); h = total ? 0 : ((m ? num(m, 'val') : 24) / 2) * 1.15; }
    return gaps + extra + (total + h) * auto;
  }
  function boxHeight(el, room) {
    let sum = 0;
    for (const c of el.children) {
      if (c.localName === 'p') sum += paraHeight(c, room);
      else if (c.localName === 'tbl') {
        const pad = num(kid(kid(kid(c, 'tblPr'), 'tblCellMar'), 'left'), 'w') / 10;
        for (const tr of kids(c, 'tr')) {
          let h = num(kid(kid(tr, 'trPr'), 'trHeight'), 'val') / 20;
          for (const tc of kids(tr, 'tc')) { const pr = kid(tc, 'tcPr'); if (!kid(pr, 'textDirection')) h = Math.max(h, boxHeight(tc, num(kid(pr, 'tcW'), 'w') / 20 - pad)); }
          sum += h + 1;
        }
      }
    }
    return sum;
  }
  function xmlHeight(xml, room, cols) {
    const parts = cols ? xml.split('<w:br w:type="column"/>') : [xml];
    const read = (x) => new DOMParser().parseFromString(`<w:body xmlns:w="w" xmlns:wp="wp" xmlns:a="a" xmlns:r="r" xmlns:pic="pic">${x}</w:body>`, 'text/xml').documentElement;
    if (!cols) return boxHeight(read(xml), room);
    // Each column is cut inside the small paragraph that holds its break: close and open that paragraph again.
    return Math.max(...parts.map((x, k) => boxHeight(read((k ? '<w:p><w:r>' : '') + x + (k < parts.length - 1 ? '</w:r></w:p>' : '')), cols.w[k] || room)));
  }
  /** The same page with letters times f and empty space times g. */
  function tighter(xml, f, g) {
    return xml
      .replace(/<w:(sz|szCs) w:val="(\d+)"\/>/g, (m, t, v) => `<w:${t} w:val="${v < 9 ? v : Math.max(8, Math.floor(v * f))}"/>`)
      .replace(/w:(before|after)="(\d+)"/g, (m, t, v) => `w:${t}="${Math.round(v * g)}"`)
      .replace(/w:line="(\d+)" w:lineRule="(exact|auto)"/g, (m, v, t) => `w:line="${t === 'exact' ? (v <= 20 ? v : Math.max(20, Math.round(v * g))) : v > 240 ? Math.round(240 + (v - 240) * g) : v}" w:lineRule="${t}"`)
      .replace(/cx="(\d+)" cy="(\d+)"/g, (m, x, y) => { const q = Math.min(1, (f + g) / 2 + 0.15); return `cx="${Math.round(x * q)}" cy="${Math.round(y * q)}"`; })
      .replace(/<w:trHeight w:val="(\d+)"/g, (m, v) => `<w:trHeight w:val="${Math.round(v * Math.min(1, (f + g) / 2 + 0.1))}"`);
  }
  const FIT = [[1, 1], [1, 0.85], [1, 0.7], [0.96, 0.7], [0.92, 0.65], [0.88, 0.6], [0.84, 0.6], [0.8, 0.55], [0.76, 0.5], [0.72, 0.5], [0.68, 0.45], [0.64, 0.4]];
  /** pieces: [{ xml, cols }] of one page. Returns their XML, made to fit room x height when that is possible. */
  function fitPage(pieces, room, height) {
    let first = 0;
    for (const [f, g] of FIT) {
      const xs = pieces.map((q) => (f === 1 && g === 1 ? q.xml : tighter(q.xml, f, g)));
      const h = xs.reduce((t, x, k) => t + xmlHeight(x, room, pieces[k].cols), 0);
      if (!first) { first = h; if (h > height * 2.6) break; }
      if (h <= height * 0.97) return xs;
    }
    return pieces.map((q) => q.xml);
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
      const k = Math.min(1, (p.room || 481.9) / p.w);
      const cx = Math.round(p.w * k * 12700); const cy = Math.round(p.h * k * 12700);
      const where = p.off != null ? `<w:spacing w:before="${tw(p.gap || 0)}" w:after="0"/><w:ind w:left="${tw(p.off)}"/>` : '<w:jc w:val="center"/>';
      return `<w:p><w:pPr>${where}</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${media[n - 1].name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    };
    const hasH = !!header; const hasF = !!(footer || pageNum);
    // Pages of the same size share a Word section; the margins are the empty edges those pages have.
    const A4 = { w: 595.3, h: 841.9, l: 56.7, r: 56.7, t: 56.7, b: 56.7 };
    const geoms = pages.map((p) => p.geom && Math.min(p.geom.w, p.geom.h) > 140 && Math.max(p.geom.w, p.geom.h) < 1580 ? p.geom : null);
    const sheets = [];
    pages.forEach((p, i) => {
      const g = geoms[i]; const last = sheets[sheets.length - 1];
      if (last && (g ? last.g && Math.abs(last.g.w - g.w) < 3 && Math.abs(last.g.h - g.h) < 3 : !last.g)) last.n.push(i); else sheets.push({ g, n: [i] });
    });
    const clampM = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    for (const sh of sheets) {
      if (!sh.g) { const land = pages[sh.n[0]].land; sh.m = land ? { ...A4, w: A4.h, h: A4.w } : A4; continue; }
      const gs = sh.n.map((i) => geoms[i]);
      const min = (k) => Math.min(...gs.map((g) => g[k]));
      const hf = hasH || hasF ? 34 : 14;
      // The bottom margin is a little smaller than on the page, so a font that runs slightly larger still fits.
      sh.m = { w: sh.g.w, h: sh.g.h, l: clampM(min('L'), 12, sh.g.w * 0.3), r: clampM(min('R') - 3, 10, sh.g.w * 0.3), t: clampM(min('T'), hf, sh.g.h * 0.3), b: clampM(min('B') * 0.6, hf, 50) };
    }
    const sectXml = (c) => { const m = c.m; return `<w:sectPr>${hasH ? '<w:headerReference w:type="default" r:id="rIdHdr"/>' : ''}${hasF ? '<w:footerReference w:type="default" r:id="rIdFtr"/>' : ''}${c.type ? `<w:type w:val="${c.type}"/>` : ''}<w:pgSz w:w="${tw(m.w)}" w:h="${tw(m.h)}"${m.w > m.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(m.t)}" w:right="${tw(m.r)}" w:bottom="${tw(m.b)}" w:left="${tw(m.l)}" w:header="${Math.min(567, tw(m.t * 0.5))}" w:footer="${Math.min(567, tw(m.b * 0.5))}" w:gutter="0"/>${c.cols ? `<w:cols w:num="${c.cols.w.length}" w:space="${tw(c.cols.gap)}" w:equalWidth="0">${c.cols.w.map((w, k) => `<w:col w:w="${tw(w)}"${k < c.cols.w.length - 1 ? ` w:space="${tw(c.cols.gap)}"` : ''}/>`).join('')}</w:cols>` : ''}${rtlDoc ? '<w:bidi/>' : ''}</w:sectPr>`; };
    const TINY = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>';
    // A chunk = a piece of the document with its own page size or columns (a Word section).
    const chunks = [];
    const open = (m, type, cols) => { chunks.push({ m, type, cols, xml: '' }); };
    const put = (xml) => { chunks[chunks.length - 1].xml += xml; };
    sheets.forEach((sh, si) => {
      const m = sh.m; const room = m.w - m.l - m.r;
      open(m, si ? 'nextPage' : '');
      sh.n.forEach((i, k) => {
        const paras = pages[i];
        if (k && breaks) {
          if (chunks[chunks.length - 1].cols) open(m, 'nextPage');
          else put(`<w:p><w:pPr>${TINY}</w:pPr><w:r><w:br w:type="page"/></w:r></w:p>`);
        } else if (k && chunks[chunks.length - 1].cols) open(m, 'continuous');
        const at = chunks.length - 1; const from = chunks[at].xml.length;
        const place = (p) => {
          if (!sh.g) return p;
          if (p.type === 'table' && p.real) return { ...p, room: tw(room + 6), inset: p.rtl ? m.w - m.r - p.x1 : p.x0 - m.l, heights: p.toEnd ? [Math.min(p.toEnd, m.h - m.b - 6) - Math.max(p.y, m.t)] : p.heights };
          if (p.type === 'image') return { ...p, room, off: rtlDoc ? Math.max(0, m.w - m.r - p.x1) : Math.max(0, p.x0 - m.l) };
          return p.real && !p.type ? based(p, m.l, m.w - m.r) : p;
        };
        for (const p of withGaps(paras, sh.g ? m.t : null).map(place)) {
          if (p.type === 'block' && p.cols && p.cols.gap > 2) {
            // Running text in columns becomes real Word columns, as on the page.
            if (p.gap > 2) put(spacer(p.gap));
            const last = chunks[chunks.length - 1];
            if (last.xml) open(m, 'continuous', p.cols); else last.cols = p.cols;
            let from = 0;
            [...p.cols.at, p.paras.length].forEach((to, c) => {
              if (c) put(`<w:p><w:pPr>${TINY}</w:pPr><w:r><w:br w:type="column"/></w:r></w:p>`);
              for (const q of withGaps(p.paras.slice(from, to), p.y)) put(paraXml(q, sz(q.size, q.real), font));
              from = to;
            });
            continue;
          }
          if (chunks[chunks.length - 1].cols) open(m, 'continuous');
          if (p.type === 'table') put((p.real && p.gap > 2 ? spacer(p.gap) : '') + tableXml(p, font, sz));
          else if (p.type === 'image') put(imageXml(p));
          else if (p.type === 'block') for (const q of p.paras[0] && p.paras[0].real ? withGaps(p.paras, p.y) : p.paras) put(paraXml(q, sz(q.size, q.real), font));
          else put(paraXml(p, sz(p.size, p.real), font));
        }
        if (!paras.length) put('<w:p/>');
        if (breaks) {
          const mine = chunks.slice(at).map((c, q) => ({ c, keep: q ? '' : c.xml.slice(0, from), xml: q ? c.xml : c.xml.slice(from), cols: c.cols }));
          try { fitPage(mine, room, m.h - m.t - m.b - 2).forEach((x, q) => { mine[q].c.xml = mine[q].keep + x; }); } catch (e) { console.warn('page not fitted', e); }
        }
      });
    });
    chunks.forEach((c, k) => { body += c.xml + (k < chunks.length - 1 ? `<w:p><w:pPr>${TINY}${sectXml(c)}</w:pPr></w:p>` : ''); });
    const sect = sectXml(chunks[chunks.length - 1]);
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}${sect}</w:body></w:document>`;
    const base = font || 'Arial';
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${base}" w:hAnsi="${base}" w:cs="${base}" w:eastAsia="${base}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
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

  /** The scanned page as a JPEG picture, as big as the text area allows, on a Word page of its own. */
  function pagePicture(m, page, paras) {
    const b = page.getBounds(); const w = b[2] - b[0]; const h = b[3] - b[1];
    const scale = Math.min(130 / 72, 1700 / Math.max(w, h));
    const pix = page.toPixmap(m.Matrix.scale(scale, scale), m.ColorSpace.DeviceRGB, false, true);
    const data = pix.asJPEG(75, false).slice(); pix.destroy();
    // Word puts a picture taller than the text area on a page of its own anyway: keep it inside the margins.
    const k = Math.min(1, (h - 90) / h);
    const pic = [{ type: 'image', data, ext: 'jpeg', w: w * k, h: h * k, x0: 0, x1: w * k, y0: 0, y1: h * k, y: 0, real: true, text: '' }];
    pic.pageH = paras.pageH; pic.land = paras.land; pic.isPic = true;
    return pic;
  }

  async function buildXlsx(pages, { font, title, header, footer, pageNum, pictures }) {
    font = font || 'Arial';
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
      const bullet = (s) => s.replace(BULLET, '• ').replace(/\t/g, '   ');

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

  // ---------------------------------------------------------------- pages kept while a long scan is read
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

  // ---------------------------------------------------------------- run
  async function run(items, ui) {
    const mode = val('read');
    const lang = langs().join('+');
    if (mode !== 'text' && !lang) throw new Error('Tick at least one language.');
    const m = await FM.mupdf();
    const dpi = Number(val('dpi'));
    const breaks = $('pageBreaks').checked;
    const pictures = !$('pictures') || $('pictures').checked;
    const scanPics = !!($('scanPics') && $('scanPics').checked);
    const font = $('font').value;
    const excel = val('out') === 'excel';
    const ctx = { dpi, lang, ui, stop: false };
    const S = mode === 'text' ? 0 : slots();
    const seen = () => markBusy(!document.hidden); const away = () => markBusy(false);
    // A long scanned file can take many minutes on a slow computer: the visitor can stop and keep what is read.
    const busy = $('kitBusy');
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button'; stopBtn.className = 'btn'; stopBtn.id = 'p2wStop'; stopBtn.hidden = true;
    stopBtn.style.marginTop = '14px';
    stopBtn.textContent = 'Stop and keep the pages read so far';
    stopBtn.addEventListener('click', () => { ctx.stop = true; stopBtn.disabled = true; FM.log('pdf2word-stop'); });
    const keepNote = document.createElement('p');
    keepNote.hidden = true; keepNote.className = 'hint'; keepNote.style.marginTop = '10px';
    keepNote.textContent = 'The pages already read are kept on this device. If this page closes, choose the same file again and it goes on from there.';
    if (busy) { busy.appendChild(stopBtn); busy.appendChild(keepNote); }
    dropPages();
    const t0 = performance.now();
    let scanMs = 0; let scanTotal = 0; let pagesTotal = 0; let fixedTotal = 0; let stopped = false; let scanTables = 0;
    const out = []; const docs = []; const finished = [];
    const sig = { conf: [], fail: '', lost: 0, light: 0, empty: 0, words: 0, n: {} };
    try {
      for (const [k, it] of items.entries()) {
        const doc = await FM.openPdf(it.file);
        docs.push(doc);
        const n = doc.countPages();
        const list = pagesIn($('optPages').value, n);
        pagesTotal += list.length;
        const pages = new Array(list.length).fill(null);
        const picOf = {}; const confs = [];
        const jobs = [];
        let scanned = 0; let typed = 0; let words = 0; let empty = 0; let fixed = 0; let tables = 0; let images = 0;
        // Pass 1: pages with good text are read straight away (fast); pages that need OCR wait for pass 2.
        for (const [j, i] of list.entries()) {
          ui.progress(k + (j / list.length) * 0.1, items.length, `${it.file.name} · page ${i + 1} of ${n}`);
          await ui.yield();
          const page = doc.loadPage(i);
          const lay = page.toStructuredText('');
          const layer = lay.asText();
          lay.destroy();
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
            if (mode === 'auto' && (pieces || textBroken(paras.map((p) => p.text).join(' '), paras.drawn))) { fixed++; ocr = true; }
            else { typed++; words += paras.reduce((s, p) => s + p.text.split(/\s+/).length, 0); paras.pageH = page.getBounds()[3] - page.getBounds()[1]; pages[j] = paras; }
          }
          page.destroy();
          if (ocr) jobs.push({ j, i });
        }
        // If the visitor leaves during the wait, the usage sheet still says what kind of file it was.
        if (ui.kind) ui.kind(`pages=${list.length}${jobs.length ? ` scanned=${jobs.length} ticked=${lang}` : ' typed'}${fixed ? ` reread=${fixed}` : ''}`);
        // Pass 2: OCR, several pages at the same time.
        if (jobs.length) {
          let next = 0; let done = 0; let before = 0;
          const keep = jobs.length > 3 ? [it.file.name, it.file.size, it.file.lastModified, dpi, lang, pictures ? 1 : 0].join('|') : '';
          if (keep) {
            const got = await keptPages(keep);
            for (const job of jobs.slice()) {
              const r = got.get(job.i); if (!r || !r.paras) continue;
              pages[job.j] = r.paras; words += r.words; scanned++; done++; before++;
              if (r.conf) confs.push(r.conf);
              if (scanPics && !excel) { const pg = doc.loadPage(job.i); try { picOf[job.j] = pagePicture(m, pg, r.paras); } finally { pg.destroy(); } }
              if (r.conf) sig.conf.push(r.conf);
              jobs.splice(jobs.indexOf(job), 1);
            }
          }
          const all = jobs.length + before;
          if (before) { sig.n.kept = before; FM.log('pdf2word-resumed'); }
          const began = performance.now();
          // How long is left, once a few pages show the speed of this device.
          const left = () => {
            if (done - before < 2 || done >= all) return '';
            const min = ((performance.now() - began) / (done - before)) * (all - done) / 60000;
            return min > 0.7 ? ` · about ${Math.max(1, Math.round(min))} min left` : ' · less than a minute left';
          };
          const tick = () => ui.progress(k + 0.1 + (done / all) * 0.9, items.length,
            `${it.file.name} · reading scanned pages ${done} / ${all}${left()}`);
          if (jobs.length > 1) stopBtn.hidden = false;
          if (keep && jobs.length > 8) keepNote.hidden = false;
          tick();
          // Arabic ticked but the pages are in English: after one page the others are read without Arabic, which is
          // much quicker. A page that then comes out unsure is read again with every ticked language.
          const less = lang.split('+').filter((x) => x !== 'ara').join('+');
          const file = { lang, sure: !less || less === lang };
          const readPage = async (job, c) => {
            const ts = performance.now();
            const pg = doc.loadPage(job.i);
            try {
              let r = await readScan(m, pg, c);
              if (c.lang !== lang && (r.conf < 78 || r.latin < 60)) {
                file.lang = lang; file.sure = true;
                r = await readScan(m, pg, { ...c, lang });
              } else if (!file.sure && r.latin > 300 && r.latin > r.arabic * 30) { file.lang = less; file.sure = true; }
              const bd = pg.getBounds();
              r.paras.pageH = bd[3] - bd[1];
              r.paras.land = bd[2] - bd[0] > r.paras.pageH;
              scanMs += performance.now() - ts;
              if (scanPics && !excel) picOf[job.j] = pagePicture(m, pg, r.paras);
              if (r.conf) confs.push(r.conf);
              pages[job.j] = r.paras; words += r.words; scanned++; done++;
              if (keep && jobs.includes(job)) keepPage(keep, job.i, { paras: r.paras, words: r.words, conf: r.conf });
              if (r.conf) sig.conf.push(r.conf);
              scanTables += r.paras.filter((x) => x.type === 'table').length;
              tick();
            } finally { pg.destroy(); }
          };
          const again = [];
          const crew = Math.min(S, jobs.length);
          // Engines without a page of their own help with the pages being read.
          const teamOf = (slot) => [...Array(S).keys()].filter((x) => x % crew === slot).slice(0, 4);
          const runner = async (slot) => {
            let mine = '';
            while (next < jobs.length && !ctx.stop) {
              // One engine ran out of memory: the others stop too, and what is left is read more lightly below.
              if (again.length) return;
              const job = jobs[next++];
              try {
                const use = file.lang;
                if (mine && mine !== use) for (const x of teamOf(slot)) await closeWorker(mine, x);
                mine = use;
                await readPage(job, { ...ctx, lang: use, slot, team: teamOf(slot) });
              } catch (e) { console.warn('page failed', job.i + 1, e); sig.fail = String((e && e.message) || e); again.push(job); return; }
            }
          };
          // The first engine loads the language files; the others start once they are cached.
          if (jobs.length) await getWorker(lang, ui, 0);
          if (phone && S > 1 && jobs.length) { markBusy(true); document.addEventListener('visibilitychange', seen); window.addEventListener('pagehide', away); }
          await Promise.all([...Array(crew).keys()].map(runner));
          // Not enough memory (or an engine that died): fresh engine, one page at a time, smaller picture. A page
          // that still fails is left out, and the rest of the file is kept.
          if (again.length) {
            const rest = [...again, ...jobs.slice(next)].sort((x, y) => x.i - y.i);
            next = jobs.length;
            const light = { ...ctx, dpi: Math.min(dpi, 200) };
            let bad = 0;
            await closeWorkers();
            for (const job of rest) {
              if (ctx.stop || bad >= 3) { if (bad >= 3) sig.lost++; continue; }
              try { await readPage(job, light); bad = 0; } catch (e) {
                console.warn('page left out', job.i + 1, e); sig.fail = String((e && e.message) || e); sig.lost++; bad++;
                await closeWorkers();
              }
            }
            sig.light = rest.length;
            if (!pages.some((x) => x)) throw new Error('This device ran out of memory. Close other tabs, or convert fewer pages at a time.');
          }
          if (ctx.stop && done < all) stopped = true;
          if (done >= all && keep) finished.push(keep);
        }
        scanTotal += scanned; fixedTotal += fixed;
        // A picture of a scanned page goes on its own Word page, after the text read from it.
        const kept = pages.flatMap((p, j) => (!p ? [] : picOf[j] ? [p, picOf[j]] : [p]));
        const hf = pullRepeats(kept);
        for (const p of kept) {
          p.sort((a, b) => a.y - b.y);
          tables += p.filter((x) => x.type === 'table').length;
          images += p.filter((x) => x.type === 'image').length;
          if (!p.length) empty++;
        }
        if (Object.keys(picOf).length) FM.log('pdf2word-scan-pictures');
        const base = FMKit.baseOf(it.file.name);
        const blob = excel ? await buildXlsx(kept, { font, title: base, pictures, ...hf }) : await buildDocx(kept, { breaks, font, title: base, ...hf });
        const bits = [];
        if (typed) bits.push(`${typed} page(s) with text`);
        if (scanned) bits.push(`${scanned} scanned page(s) read`);
        if (tables) bits.push(`${tables} table(s)`);
        if (images) bits.push(`${images} picture(s)`);
        if (fixed) bits.push(`${fixed} page(s) re-read for clean text`);
        if (empty) bits.push(`${empty} with nothing to read`);
        const hard = confs.length && !scanPics && (confs.reduce((a, b) => a + b, 0) / confs.length < 85 || Math.min(...confs) < 72);
        if (hard) { bits.push('the scan was hard to read in places: tick “Add a picture of each scanned page” (More options) and convert again, to check the text against the page'); FM.log('pdf2word-hard-scan'); }
        if (kept.length - Object.keys(picOf).length < list.length) bits.push(`${ctx.stop ? 'stopped' : 'not enough memory'}: ${list.length - kept.length} page(s) not read`);
        profile(sig, kept); sig.empty += empty; sig.words += words;
        out.push({ name: FMKit.safeName(base + (excel ? '.xlsx' : '.docx')), blob, folder: it.folder, note: bits.join(', '), noteKind: words && kept.length >= list.length && !hard ? 'good' : 'warn', words });
        if (ctx.stop) break;
      }
    } finally {
      stopBtn.remove(); keepNote.remove();
      if (phone && S > 1) { document.removeEventListener('visibilitychange', seen); window.removeEventListener('pagehide', away); markBusy(false); }
      for (const d of docs) { try { d.destroy(); } catch { /* already closed */ } }
    }
    finished.forEach(dropPages);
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
    if (window.FMsignal) window.FMsignal(describe(sig, { pagesTotal, scanTotal, scanMs, fixedTotal, total, excel, stopped, lang, mode, engines: S }));
    return out;
  }

  /** What kind of document it was, in counts only (never words, names or pictures), so a run that went
   *  wrong can be explained without asking the visitor. */
  function profile(sig, pages) {
    const n = sig.n; const add = (k, v = 1) => { n[k] = (n[k] || 0) + v; };
    for (const p of pages) {
      const txt = p.map((x) => x.text || '').join(' ');
      const ar = (txt.match(RTL_CHARS) || []).length; const la = (txt.match(LTR_CHARS) || []).length;
      add('ar', ar); add('la', la); add('chars', txt.replace(/\s/g, '').length); add('pages');
      add('broken', textBroken(txt, p.drawn) ? 1 : 0);
      for (const x of p) {
        if (x.type === 'table') { add(x.side ? 'cols' : x.plain ? 'loose' : 'tables'); if (x.widths.length > 9) add('widetables'); }
        else if (x.type === 'image') add('pics'); else if (x.type === 'block') add('cols');
      }
      if (p.geom ? p.geom.w > p.geom.h : p.land) add('land');
      if (p.geom && Math.max(p.geom.w, p.geom.h) > 900) add('big');
    }
  }
  function describe(sig, r) {
    const n = sig.n; const d = [];
    d.push(`pages=${r.pagesTotal}`, r.scanTotal ? (r.scanTotal >= r.pagesTotal ? 'scanned' : `scanned=${r.scanTotal}`) : 'typed');
    const L = (n.ar || 0) + (n.la || 0);
    d.push(`text=${!L ? 'none' : n.ar > L * 0.8 ? 'arabic' : n.ar > L * 0.15 ? 'arabic+latin' : 'latin'}`);
    if (r.scanTotal || r.mode === 'ocr') d.push(`ticked=${r.lang}`);
    for (const k of ['kept', 'tables', 'loose', 'widetables', 'pics', 'cols', 'land', 'big', 'broken']) if (n[k]) d.push(`${k}=${n[k]}`);
    if (sig.conf.length) d.push(`sure=${Math.round(sig.conf.reduce((a, b) => a + b, 0) / sig.conf.length)}%`, `worst=${Math.round(Math.min(...sig.conf))}%`);
    if (sig.empty) d.push(`empty=${sig.empty}`);
    if (r.fixedTotal) d.push(`reread=${r.fixedTotal}`);
    if (n.pages) d.push(`letters/page=${Math.round(n.chars / n.pages)}`);
    if (r.scanTotal) d.push(`engines=${r.engines}`);
    if (sig.light) d.push(`lowmemory=${sig.light}`);
    if (sig.lost) d.push(`lostpages=${sig.lost}`);
    if (r.scanTotal) d.push(`s/page=${Math.round(r.scanMs / r.scanTotal / 1000)}`);
    d.push(`took=${Math.round(r.total)}s`);
    if (r.excel) d.push('excel');
    if (r.stopped) d.push('stopped');
    return d.join(' ');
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
