/* Feedback button + anonymous usage log, both sent to the site's Google Sheet
 * (Apps Script web app, source in tools/backend.gs). Off until ENDPOINT is filled in.
 *
 * Usage log: one row per page visit - page, language, seconds on the page, which buttons
 * were pressed (by id), where the visitor came from, and a random visitor number kept in
 * this browser so returning visitors can be counted. No names, no file names, no files.
 * Feedback: what the visitor types; the e-mail is optional and only used to reply. */
(() => {
  'use strict';
  const ENDPOINT = 'https://script.google.com/macros/s/AKfycbwOQ4Pxxbh48n5vvSuQliU3XUt7eYPAn0j7EfWz8D3u07ByQVKleONhLfNXs8pPNnMsIQ/exec';
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const ar = document.documentElement.lang === 'ar';
  const lang = document.documentElement.lang || 'en';
  // Other languages (fr, es, ...): the English text below, run through the page's dictionary (assets/lang/<code>.js).
  const loc = (o) => {
    if (ar || lang === 'en' || !window.FMLang) return o;
    const t = (v) => (typeof v === 'string' ? window.FMLang.t(v) : Array.isArray(v) ? v.map(t) : v);
    for (const k of Object.keys(o)) o[k] = t(o[k]);
    return o;
  };
  const page = location.pathname.replace(/^.*\/file-manager-toolkit\//, '/').replace(/index\.html$/, '') || '/';
  // The owner's own visits and test runs are not counted: open any page once with ?nolog
  // (?nolog=0 turns it back on). Automated and headless browsers (link checkers) are skipped too.
  let noLog = navigator.webdriver || /HeadlessChrome|bot|crawl|spider|facebookexternalhit/i.test(navigator.userAgent);
  try {
    const q = new URLSearchParams(location.search).get('nolog');
    if (q !== null) localStorage.setItem('fm-nolog', q === '0' ? '' : '1');
    if (localStorage.getItem('fm-nolog') === '1') noLog = true;
  } catch { /* storage blocked */ }

  function send(data, beacon) {
    if (!ENDPOINT) return Promise.resolve(false);
    const body = JSON.stringify(data);
    // text/plain keeps it a "simple" request: no CORS preflight, which Apps Script cannot answer.
    if (beacon && navigator.sendBeacon) return Promise.resolve(navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' })));
    return fetch(ENDPOINT, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body })
      .then(() => true, () => false);
  }

  // ---------- usage log ----------
  let visitor = '';
  let isNew = false;
  try {
    visitor = localStorage.getItem('fm-visitor') || '';
    if (!visitor) {
      visitor = Math.random().toString(36).slice(2, 10);
      isNew = true;
      localStorage.setItem('fm-visitor', visitor);
    }
  } catch { /* private mode: counted as new each time */ }

  const started = Date.now();
  const actions = [];
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, a');
    if (!el || el.closest('.fb-panel, .rate-box')) return;
    let key = el.id || (el.hasAttribute('data-next') ? 'next' : '') || (el.hasAttribute('data-back') ? 'back' : '');
    if (!key && el.tagName === 'A') {
      const href = el.getAttribute('href') || '';
      if (/paypal/.test(href)) key = 'donate';
      else if (/\.html|^\.\/?$|^\.\.\/$/.test(href)) key = 'go:' + href.replace(/^\.\.?\//, '').replace(/#.*/, '');
    }
    if (el.hasAttribute('data-lang-toggle')) key = 'lang';
    if (el.hasAttribute('data-theme-toggle')) key = 'theme';
    if (key && actions.length < 60) actions.push(key);
  }, { capture: true });
  // Tools note milestones too (e.g. 'list:sample-export'), shown with the buttons in the sheet.
  // A problem goes to the sheet about a second after it happens, not when the visitor leaves: most people write nothing.
  const PROBLEM = /(^|-)(error|blocked|said|hint|js|stuck|lastrun|engine-slow|rate-down)(-|$)|(^|-)file-./;
  let soon = 0;
  const sendSoon = () => { clearTimeout(soon); soon = setTimeout(() => logVisit(), 1200); };
  window.FMlog = (key) => {
    // Also a run that ends while the visitor looks at another tab: without this it stayed "waiting" in the sheet.
    if (PROBLEM.test(key) || document.visibilityState === 'hidden') sendSoon();
    // Problems are noted even after many clicks.
    if (actions.length < (PROBLEM.test(key) ? 80 : 60)) actions.push(page + ':' + key);
    // A tool just finished on the visitor's own files: ask one quick question.
    // Kit tools log '<tool>-download', '<tool>-save-folder'; others 'download', 'own-rename', 'invoice-pdf', 'excel'…
    // Runs on the example files ('sample-…') do not count.
    if (!/^(sample|said-|js-)/.test(key) && /(^|-)(download|save-folder|excel|xlsx|invoice-pdf|own-(rename|export|split))$/.test(key)) {
      setTimeout(() => { if (!actions.slice(-4).some((a) => /:sample-/.test(a))) rateCard(); }, 1500);
    }
  };

  // Something broke in the page's own code (the visitor sees a button that does nothing): the fixed words of the
  // browser's message, three kinds at most. Errors of other people's scripts and extensions are not noted.
  const broke = new Set();
  const noteBreak = (msg, where) => {
    if (!/\/assets\//.test(where || '') || !where.includes(location.host)) return;
    const file = (/assets\/([\w-]+)\.js/.exec(where) || [])[1] || 'page';
    const key = ('js-' + file + '-' + String(msg || '').replace(/^Uncaught /, '').replace(/["'“].*?["'”]/g, '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '').slice(0, 70);
    if (broke.has(key) || broke.size > 2) return;
    broke.add(key);
    window.FMlog(key);
  };
  addEventListener('error', (e) => { if (e.message) noteBreak(e.message, e.filename); });
  // A script of the page or an engine (PDF, Excel, OCR) that did not load: blocked, or the internet dropped.
  addEventListener('error', (e) => {
    const src = (e.target && e.target.tagName === 'SCRIPT' && e.target.src) || '';
    if (src && (src.includes(location.host + '/') || /jsdelivr|unpkg|cdnjs/.test(src))) noteBreak('not loaded ' + src.split('?')[0].split('/').pop(), location.host + '/assets/load.js');
  }, true);
  addEventListener('unhandledrejection', (e) => { const r = e.reason; if (r && r.name !== 'AbortError') noteBreak(r.message || r, r.stack || ''); });

  // What kind of document a tool worked on and how the run went ("typed arabic tables=2 took=4s"): counts only,
  // so a problem can be understood without asking the visitor. Kept for the last three runs on the page.
  const signals = [];
  window.FMsignal = (text) => { signals.push(String(text).slice(0, 260)); if (signals.length > 3) signals.shift(); };
  // Browser, system and screen: some faults happen only in one of them.
  const env = (() => {
    const u = navigator.userAgent;
    const b = [['edge', /Edg(?:A|iOS)?\/(\d+)/], ['opera', /OPR\/(\d+)/], ['samsung', /SamsungBrowser\/(\d+)/], ['firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['chrome', /(?:Chrome|CriOS)\/(\d+)/], ['safari', /Version\/(\d+).*Safari/]].find((x) => x[1].test(u));
    const os = /iPhone|iPad/.test(u) ? 'ios' : /Android/.test(u) ? 'android' : /Windows/.test(u) ? 'windows' : /Mac OS/.test(u) ? 'mac' : /Linux|CrOS/.test(u) ? 'linux' : 'other';
    return `on=${b ? b[0] + b[1].exec(u)[1] : 'other'}/${os}${/FBAN|FBAV|Instagram|; wv\)/.test(u) ? '/inside-an-app' : ''} screen=${screen.width}x${screen.height}`;
  })();
  const details = (always) => {
    let st = ''; try { st = (window.FMstate && window.FMstate()) || ''; } catch { /* ignore */ }
    const list = [...signals, st].filter(Boolean);
    if (list.length || always || actions.some((a) => PROBLEM.test(a.split(':').pop()))) list.push(env);
    return list.join(' | ').slice(0, 900);
  };

  let srcTag = '';
  try {
    const qs = new URLSearchParams(location.search);
    srcTag = (qs.get('src') || qs.get('utm_source') || '').replace(/[^\w.-]/g, '').slice(0, 40);
    if (qs.has('example')) actions.push(page + ':example');
  } catch { /* ignore */ }

  // Country and city of the visitor, so the owner can see which countries the posts reach. The browser asks a
  // free IP-location service (no key, no cookie); only the country and city names are kept - in this browser
  // for a day, and in the sheet - never the IP address. If it is blocked, the time zone still hints the region.
  let geo = { country: '', city: '' };
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* ignore */ }
  const regionName = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; } catch { return code; } };
  if (!local && !noLog) {
    try {
      const saved = JSON.parse(localStorage.getItem('fm-geo') || 'null');
      if (saved && saved.t > Date.now() - 86400000) geo = saved;
    } catch { /* ignore */ }
    if (!geo.t) {
      const keep = (g) => { geo = g; try { localStorage.setItem('fm-geo', JSON.stringify(g)); } catch { /* ignore */ } };
      fetch('https://get.geojs.io/v1/ip/geo.json', { credentials: 'omit' })
        .then((r) => r.json())
        .then((j) => keep({ country: String(j.country || '').slice(0, 60), city: String(j.city || '').slice(0, 60), t: Date.now() }))
        .catch(() => fetch('https://www.cloudflare.com/cdn-cgi/trace', { credentials: 'omit' })
          .then((r) => r.text())
          .then((s) => { const m = /\bloc=([A-Z]{2})/.exec(s); if (m) keep({ country: regionName(m[1]), city: '', t: Date.now() }); })
          .catch(() => { /* blocked: time zone only */ }));
    }
  }

  // One row per page visit. It is sent each time the page is hidden, with the same visit id, so the
  // backend updates the row: a tool that finishes after the visitor switched tabs still shows "done".
  const visit = Math.random().toString(36).slice(2, 12);
  let lastSent = '';
  let wrote = false;
  function logVisit() {
    if (local || noLog) return;
    const acts = actions.join(' ');
    // Sent again when the buttons changed, or when the country arrived after the first send.
    const more = details(wrote);
    const key = acts + '|' + geo.country + '|' + more;
    if (lastSent && key === lastSent) return;
    lastSent = key;
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* ignore */ }
    if (ref === location.hostname) ref = '(site)';
    // Links in our posts carry ?src=<where> (e.g. li-profile, li-g11801386, fb-g1281463125625848),
    // because LinkedIn/Facebook apps often send no referrer and the visit looked "direct".
    if (srcTag) ref = 'src:' + srcTag;
    send({
      kind: 'usage', visitor, isNew, page, lang, visit,
      seconds: Math.round((Date.now() - started) / 1000), actions: acts,
      referrer: ref, mobile: matchMedia('(max-width: 700px)').matches,
      country: geo.country, city: geo.city, tz, details: more,
    }, true);
  }
  addEventListener('pagehide', logVisit);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') logVisit(); });

  // ---------- feedback button ----------
  const T = ar ? {
    button: 'رأيك', title: 'رأيك يهمنا',
    lead: 'قابلتك مشكلة، أو عندك اقتراح، أو محتاج أداة مخصوصة لمكتبك؟ اكتب لنا.',
    type: 'الموضوع', types: [['problem', 'مشكلة في أداة'], ['idea', 'اقتراح أو أداة جديدة'], ['office', 'محتاج أداة لمكتبي'], ['thanks', 'شكر']],
    message: 'رسالتك', name: 'اسمك (اختياري)', email: 'إيميلك (اختياري، لو عايز رد)',
    privacy: 'الإيميل بيُستخدم للرد عليك بس. ملفاتك عمرها ما بتتبعت.',
    send: 'إرسال', cancel: 'إلغاء', sending: 'جاري الإرسال…',
    thanks: 'وصلتنا رسالتك، شكراً!', thanksReply: 'هنرد عليك على إيميلك قريب.',
    thanksSite: 'من غير إيميل كمان هيوصلك ردنا: هيظهر لك هنا على الموقع لما تفتحه تاني من نفس الجهاز والمتصفح.',
    replyTitle: 'رد على رسالتك', replyYours: 'رسالتك:', replyOk: 'تمام، شكراً', replyMore: 'اكتب لنا تاني',
    empty: 'اكتب رسالتك الأول.', badEmail: 'الإيميل مش مكتوب صح.', failed: 'ماقدرناش نبعت. جرّب تاني.',
    off: 'الإرسال مش شغال لسه.',
  } : {
    button: 'Feedback', title: 'Tell us what you think',
    lead: 'Hit a problem, have an idea, or need a custom tool for your office? Write to us.',
    type: 'Topic', types: [['problem', 'Problem with a tool'], ['idea', 'Idea or new tool'], ['office', 'Custom tool for my office'], ['thanks', 'Thanks']],
    message: 'Your message', name: 'Your name (optional)', email: 'Your e-mail (optional, if you want a reply)',
    privacy: 'Your e-mail is only used to reply to you. Your files are never sent.',
    send: 'Send', cancel: 'Cancel', sending: 'Sending…',
    thanks: 'Got it, thank you!', thanksReply: "We'll reply to your e-mail soon.",
    thanksSite: 'No e-mail needed: our reply will show here on the site when you open it again on this device and browser.',
    replyTitle: 'A reply to your message', replyYours: 'Your message:', replyOk: 'OK, thanks', replyMore: 'Write to us again',
    empty: 'Please write a message first.', badEmail: 'That e-mail does not look right.', failed: 'Could not send. Please try again.',
    off: 'Sending is not switched on yet.',
  };
  loc(T);

  function el(tag, attrs = {}, kids = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    }
    for (const k of kids) n.append(k);
    return n;
  }

  function buildPanel() {
    const select = el('select', { id: 'fbType' }, T.types.map(([v, t]) => el('option', { value: v, text: t })));
    const msg = el('textarea', { id: 'fbMsg', rows: '5', maxlength: '3000' });
    const name = el('input', { id: 'fbName', type: 'text', maxlength: '100', autocomplete: 'name' });
    const email = el('input', { id: 'fbEmail', type: 'email', maxlength: '200', autocomplete: 'email', dir: 'ltr' });
    const trap = el('input', { name: 'website', tabindex: '-1', autocomplete: 'off', class: 'fb-trap', 'aria-hidden': 'true' });
    const note = el('p', { class: 'fb-note', role: 'status' });
    const sendBtn = el('button', { type: 'submit', class: 'btn primary', text: T.send });
    const cancelBtn = el('button', { type: 'button', class: 'btn', text: T.cancel });
    const form = el('form', { class: 'fb-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fbTitle', translate: 'no' }, [
      el('h3', { id: 'fbTitle', text: T.title }),
      el('p', { class: 'fb-lead', text: T.lead }),
      el('label', { for: 'fbType', text: T.type }), select,
      el('label', { for: 'fbMsg', text: T.message }), msg,
      el('label', { for: 'fbName', text: T.name }), name,
      el('label', { for: 'fbEmail', text: T.email }), email, trap,
      el('p', { class: 'fb-privacy', text: T.privacy }),
      note,
      el('div', { class: 'fb-actions' }, [cancelBtn, sendBtn]),
    ]);
    const overlay = el('div', { class: 'fb-overlay', hidden: '' }, [form]);

    const close = () => { overlay.hidden = true; opener.focus(); };
    cancelBtn.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = msg.value.trim();
      const mail = email.value.trim();
      if (!text) { note.textContent = T.empty; msg.focus(); return; }
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { note.textContent = T.badEmail; email.focus(); return; }
      if (trap.value) { close(); return; }
      if (!ENDPOINT) { note.textContent = T.off; return; }
      sendBtn.disabled = true;
      note.textContent = T.sending;
      wrote = true; logVisit(); // what they were doing when they wrote goes with the message
      const ok = await send({ kind: 'feedback', type: select.value, message: text, name: name.value.trim(), email: mail, page, lang, visitor });
      sendBtn.disabled = false;
      if (!ok) { note.textContent = T.failed; return; }
      try { localStorage.setItem('fm-wrote', Date.now()); } catch { /* ignore */ }
      form.replaceChildren(
        el('h3', { text: T.thanks }),
        el('p', { class: 'fb-lead', text: mail ? T.thanksReply : T.thanksSite }),
        el('div', { class: 'fb-actions' }, [Object.assign(el('button', { type: 'button', class: 'btn primary', text: 'OK' }), { onclick: close })]),
      );
    });

    document.body.append(overlay);
    return { overlay, msg, select };
  }

  let panel = null;
  const opener = el('button', { type: 'button', class: 'fb-open', translate: 'no', 'aria-haspopup': 'dialog' }, [
    el('span', { 'aria-hidden': 'true', text: '💬' }), ` ${T.button}`,
  ]);
  function open(type) {
    if (!panel) panel = buildPanel();
    if (type) panel.select.value = type;
    panel.overlay.hidden = false;
    panel.msg.focus();
  }
  opener.addEventListener('click', () => open());
  // Any link or button with data-feedback="office" (etc.) opens the form on that topic.
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-feedback]');
    if (!t) return;
    e.preventDefault();
    open(t.getAttribute('data-feedback'));
  });
  document.addEventListener('DOMContentLoaded', () => document.body.append(opener));

  // Chrome / Edge offer to install the site as an app: keep the offer for the thank-you step below.
  let installOffer = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installOffer = e; });

  // ---------- "Did this save you time?" window after a tool finished ----------
  // A small window in the middle of the screen: one tap (yes / a little / no), an optional comment about this
  // tool or the site, an optional e-mail for a reply. Then up to three tools that usually come next.
  // Asked at most once per tool per visit; after an answer, not again for that tool for 14 days
  // (3 days after "Not now").
  const R = ar ? {
    q: 'الأداة وفّرت عليك وقت؟', yes: 'أيوه، كتير', some: 'شوية', no: 'لأ',
    about: 'عايز تقول حاجة؟ (اختياري)', aboutTool: 'عن الأداة دي', aboutSite: 'عن الموقع كله', aboutIdea: 'فكرة لأداة جديدة',
    ph: 'إيه اللي عجبك، إيه اللي ناقص، أو نحسّن إيه؟', email: 'إيميلك لو عايز نرد عليك (اختياري)',
    send: 'إرسال', later: 'مش دلوقتي', ok: 'تمام', install: '📌 ثبّت الموقع كتطبيق على جهازك', support: '♥ ادعم الموقع عشان يفضل مجاني', thanks: 'شكراً! رأيك بيوصلنا ونشتغل عليه.', next: 'ممكن تحتاج كمان:', close: 'إغلاق',
    pick: 'اختار إجابة الأول، أو اكتب تعليق.', badEmail: 'الإيميل مش مكتوب صح.',
    missing: 'إيه اللي كان ناقص؟',
  } : {
    q: 'Did this save you time?', yes: 'Yes, a lot', some: 'A little', no: 'No',
    about: 'Anything to tell us? (optional)', aboutTool: 'About this tool', aboutSite: 'About the whole site', aboutIdea: 'Idea for a new tool',
    ph: 'What did you like, what was missing, or what should we improve?', email: 'Your e-mail if you want a reply (optional)',
    send: 'Send', later: 'Not now', ok: 'OK', install: '📌 Install it as an app on your computer', support: '♥ Support the site to keep it free', thanks: 'Thank you! We read every answer and work on it.', next: 'You might also need:', close: 'Close',
    pick: 'Pick an answer first, or write a comment.', badEmail: 'That e-mail does not look right.',
    missing: 'What was missing?',
  };
  loc(R);
  // "What was missing?" answers. Each tool shows the ones that can really go wrong in it (MISS_BY_TOOL),
  // so the Feedback sheet says which part of which tool to fix. The key is what gets logged.
  const MISS = ar ? {
    tables: 'الجداول', layout: 'ترتيب الصفحة والأعمدة', pictures: 'الصور', arabic: 'النص العربي', ocr: 'كلمات غلط',
    order: 'الترتيب غلط', bookmarks: 'الإشارات المرجعية', bigfile: 'الملف كبير', folder: 'اختيار الفولدر',
    notsmall: 'مصغرش كفاية', quality: 'الجودة قلت', format: 'الصيغة اللي محتاجها', pages: 'الصفحات غلط',
    edges: 'الحواف مش نضيفة', cut: 'قص زيادة أو ناقص', pagesize: 'مقاس الصفحة والهوامش', names: 'أسماء الملفات',
    options: 'اختيارات أكتر', password: 'الباسورد', position: 'المكان على الصفحة', looks: 'الشكل',
    numbering: 'شكل الترقيم', mobile: 'صعب على الموبايل', missed: 'فوّت حاجات', fields: 'خانات ناقصة',
    excel: 'ملف الـExcel', print: 'شكل الطباعة', browser: 'مش شغال في المتصفح بتاعي', rules: 'طريقة الفرز',
    read: 'قرا كلام غلط', units: 'وحدة ناقصة', scan: 'الكود مش بيتقري', result: 'النتيجة مش مظبوطة',
    feature: 'حاجة مش موجودة', hard: 'صعب الاستخدام', slow: 'بطيء', failed: 'ما اشتغلش',
  } : {
    tables: 'Tables', layout: 'Page layout, columns', pictures: 'Pictures', arabic: 'Arabic text', ocr: 'Wrong words',
    order: 'Wrong order', bookmarks: 'Bookmarks', bigfile: 'File too big', folder: 'Choosing a folder',
    notsmall: 'Not small enough', quality: 'Quality got worse', format: 'The format I need', pages: 'Wrong pages',
    edges: 'Rough edges', cut: 'Cut too much or too little', pagesize: 'Page size, margins', names: 'File names',
    options: 'More options', password: 'Password', position: 'Position on the page', looks: 'How it looks',
    numbering: 'Numbering style', mobile: 'Hard on a phone', missed: 'It missed things', fields: 'Fields I need',
    excel: 'The Excel file', print: 'The printout', browser: 'Does not work in my browser', rules: 'Sorting rules',
    read: 'It read the wrong text', units: 'A unit I need', scan: 'The code does not scan', result: 'Wrong result',
    feature: 'A missing feature', hard: 'Hard to use', slow: 'Too slow', failed: 'It did not work',
  };
  if (!ar && lang !== 'en' && window.FMLang) for (const k of Object.keys(MISS)) MISS[k] = window.FMLang.t(MISS[k]);
  const LOGS = ['fields', 'excel', 'print', 'mobile', 'hard'];
  const CALC = ['result', 'feature', 'hard', 'mobile'];
  const MISS_BY_TOOL = {
    'merge': ['order', 'bookmarks', 'bigfile', 'folder', 'slow', 'failed'],
    'pdf-to-word': ['tables', 'layout', 'pictures', 'arabic', 'ocr', 'slow', 'failed'],
    'compress': ['notsmall', 'quality', 'slow', 'failed'],
    'pdf-to-image': ['quality', 'format', 'pages', 'slow', 'failed'],
    'remove-bg': ['edges', 'cut', 'quality', 'slow', 'failed'],
    'image-to-pdf': ['order', 'pagesize', 'quality', 'bigfile', 'failed'],
    'split': ['pages', 'names', 'options', 'failed'],
    'rotate': ['pages', 'hard', 'failed'],
    'unlock': ['password', 'failed'],
    'protect': ['password', 'options', 'failed'],
    'watermark': ['position', 'looks', 'arabic', 'failed'],
    'page-numbers': ['position', 'numbering', 'looks', 'failed'],
    'pages': ['order', 'slow', 'mobile', 'failed'],
    'ocr': ['ocr', 'arabic', 'slow', 'failed'],
    'crop': ['position', 'pages', 'failed'],
    'compare': ['missed', 'hard', 'slow', 'failed'],
    'rfi-log-template': LOGS, 'punch-list-template': LOGS, 'submittal-log-template': LOGS, 'daily-report-template': LOGS,
    'rename': ['browser', 'options', 'folder', 'names', 'failed'],
    'edit': ['position', 'looks', 'arabic', 'failed'],
    'list': ['excel', 'folder', 'slow', 'failed'],
    'organize': ['rules', 'folder', 'browser', 'failed'],
    'splitrename': ['read', 'pages', 'names', 'slow', 'failed'],
    'titleblock': ['read', 'names', 'slow', 'failed'],
    'extract': ['read', 'excel', 'ocr', 'slow', 'failed'],
    'comments': ['missed', 'excel', 'pictures', 'failed'],
    'preflight': ['missed', 'hard', 'failed'],
    'midp': ['format', 'missed', 'hard', 'failed'],
    'text-case': ['result', 'feature'], 'word-counter': ['result', 'feature'],
    'invoice-generator': ['fields', 'print', 'arabic', 'hard'],
    'password-generator': ['options', 'feature'],
    'qr-code': ['scan', 'options', 'feature'],
  };
  const missFor = (p) => {
    const k = p.replace(/^.*\//, '').replace(/\.html$/, '') || 'index';
    if (MISS_BY_TOOL[k]) return MISS_BY_TOOL[k];
    if (/calculator/.test(k)) return CALC;
    if (/-to-|converter|hijri/.test(k)) return ['units', 'result', 'mobile', 'feature'];
    return ['feature', 'hard', 'result', 'slow', 'failed'];
  };
  const rateKey = 'fm-rated:' + page.replace(/^\/(?:[a-z]{2}\/)?/, '');
  function rateCard() {
    try {
      if (sessionStorage.getItem('fm-asked:' + page)) return;
      if (Number(localStorage.getItem(rateKey) || 0) > Date.now()) return;
      sessionStorage.setItem('fm-asked:' + page, '1');
    } catch { /* ignore */ }
    if (document.querySelector('.rate-overlay') || document.querySelector('.fb-overlay:not([hidden]), dialog[open], .modal-backdrop:not([hidden])')) return;
    const later = (days) => { try { localStorage.setItem(rateKey, String(Date.now() + days * 86400000)); } catch { /* ignore */ } };
    const tool = (document.querySelector('main h1, h1')?.textContent || document.title).trim().slice(0, 80);

    let vote = '';
    const voteBtns = [['yes', '😀', R.yes], ['some', '🙂', R.some], ['no', '🙁', R.no]].map(([v, ico, label]) => {
      const b = el('button', { type: 'button', class: 'rate-vote', 'data-v': v, 'aria-pressed': 'false' }, [el('span', { class: 'rv-ico', 'aria-hidden': 'true', text: ico }), el('span', { text: label })]);
      b.onclick = () => {
        vote = v;
        voteBtns.forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
        window.FMlog(v === 'no' ? 'rate-down' : v === 'some' ? 'rate-some' : 'rate-up');
        missBox.hidden = v === 'yes';
        if (v === 'yes') msg.focus();
      };
      return b;
    });
    // After "A little" or "No": one tap on what was missing, so the answer says why.
    const missing = new Set();
    const missChips = missFor(page).map((k) => [k, MISS[k]]).map(([k, label]) => {
      const c = el('button', { type: 'button', class: 'rate-chip', 'aria-pressed': 'false', text: label });
      c.onclick = () => { if (missing.has(k)) missing.delete(k); else missing.add(k); c.setAttribute('aria-pressed', missing.has(k) ? 'true' : 'false'); };
      return c;
    });
    const missBox = el('div', { class: 'rate-missing', hidden: '' }, [el('label', { text: R.missing }), el('div', { class: 'rate-chips' }, missChips)]);
    const topic = el('select', { class: 'rate-topic', 'aria-label': R.about }, [
      el('option', { value: 'tool', text: R.aboutTool }), el('option', { value: 'site', text: R.aboutSite }), el('option', { value: 'idea', text: R.aboutIdea })]);
    const msg = el('textarea', { class: 'rate-msg', rows: '3', maxlength: '2000', placeholder: R.ph, 'aria-label': R.ph });
    const email = el('input', { class: 'rate-email', type: 'email', maxlength: '200', dir: 'ltr', placeholder: R.email, 'aria-label': R.email, autocomplete: 'email' });
    const note = el('p', { class: 'rate-note', role: 'status' });
    const sendBtn = el('button', { type: 'submit', class: 'btn primary', text: R.send });
    const laterBtn = el('button', { type: 'button', class: 'btn', text: R.later });
    const x = el('button', { type: 'button', class: 'rate-x', 'aria-label': R.close, text: '✕' });
    const box = el('form', { class: 'rate-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rateQ', translate: 'no' }, [
      x,
      el('h3', { id: 'rateQ', text: R.q }),
      el('p', { class: 'rate-tool', text: tool }),
      el('div', { class: 'rate-votes' }, voteBtns),
      missBox,
      el('div', { class: 'rate-about' }, [el('label', { text: R.about }), topic]),
      msg, email, note,
      el('div', { class: 'rate-actions' }, [laterBtn, sendBtn]),
    ]);
    const overlay = el('div', { class: 'rate-overlay' }, [box]);
    const opener = document.activeElement;
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); try { opener && opener.focus(); } catch { /* ignore */ } };
    const dismiss = () => {
      // A tap on an answer still counts, even if they close without pressing Send.
      if (vote) submit(true); else { later(3); close(); }
    };
    const onKey = (e) => { if (e.key === 'Escape') dismiss(); };
    document.addEventListener('keydown', onKey);
    x.onclick = dismiss;
    laterBtn.onclick = dismiss;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });

    function submit(quiet) {
      const text = msg.value.trim();
      const mail = email.value.trim();
      if (!quiet) {
        if (!vote && !text) { note.textContent = R.pick; return; }
        if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { note.textContent = R.badEmail; email.focus(); return; }
      }
      const saved = { yes: 'yes, a lot', some: 'a little', no: 'no' }[vote] || '-';
      const message = `${vote === 'no' ? '👎' : vote === 'some' ? '🙂' : vote ? '👍' : '💬'} Saved time: ${saved} | ${tool} | about: ${topic.value}`
        + (vote !== 'yes' && missing.size ? ` | missing: ${[...missing].join(', ')}` : '') + (text ? `\n${text}` : '');
      if (!local && !noLog) send({ kind: 'feedback', type: vote === 'no' ? 'problem' : topic.value === 'idea' ? 'idea' : 'rating', message, name: '', email: quiet ? '' : mail, page, lang, visitor });
      if (text) { window.FMlog('rate-comment'); try { localStorage.setItem('fm-wrote', Date.now()); } catch { /* ignore */ } }
      if (vote !== 'yes') missing.forEach((k) => window.FMlog('rate-missing-' + k));
      later(14);
      if (quiet) { close(); return; }
      // Thank you + the tools that usually come next (the page's own "Related tools", already in its language).
      const next = [...document.querySelectorAll('.related-tools .tool-card')].slice(0, 3).map((c) => {
        const a = el('a', { href: c.getAttribute('href'), class: 'rate-next-card' });
        const ico = c.querySelector('.icon');
        if (ico) a.append(ico.cloneNode(true));
        a.append(el('span', { text: c.querySelector('h3')?.textContent || '' }));
        a.addEventListener('click', () => window.FMlog('rate-next'));
        return a;
      });
      const ok = el('button', { type: 'button', class: 'btn primary', text: R.ok });
      ok.onclick = close;
      const extra = [];
      if (installOffer) {
        const ib = el('button', { type: 'button', class: 'rate-extra', text: R.install });
        ib.onclick = async () => {
          window.FMlog('rate-install');
          try { installOffer.prompt(); await installOffer.userChoice; } catch { /* ignore */ }
          installOffer = null; ib.remove();
        };
        extra.push(ib);
      }
      const pay = document.querySelector('a[href*="paypal"]');
      if (vote !== 'no' && pay) {
        const sa = el('a', { href: pay.getAttribute('href'), target: '_blank', rel: 'noopener', class: 'rate-extra', text: R.support });
        sa.addEventListener('click', () => window.FMlog('rate-donate'));
        extra.push(sa);
      }
      box.replaceChildren(x, el('h3', { text: R.thanks }),
        ...(next.length ? [el('p', { class: 'rate-tool', text: R.next }), el('div', { class: 'rate-next' }, next)] : []),
        ...extra,
        el('div', { class: 'rate-actions' }, [ok]));
      x.onclick = close;
      ok.focus();
    }
    box.addEventListener('submit', (e) => { e.preventDefault(); submit(false); });
    document.body.append(overlay);
    voteBtns[0].focus();
  }

  // ---------- phone note ----------
  // The tools open folders and PDFs from the disk, so on a phone they can only be looked at.
  // Most visitors arrive from WhatsApp/LinkedIn on their phone: let them send the link to
  // themselves to open at their desk, instead of leaving.
  const P = ar ? {
    text: 'الأدوات دي بتشتغل على الكمبيوتر، لأنها بتفتح الفولدرات وملفات الـ PDF من جهازك. ابعت اللينك لنفسك وافتحه على مكتبك.',
    share: 'ابعتلي اللينك', copy: 'انسخ اللينك', copied: 'اتنسخ ✓', how: 'شوف بتشتغل إزاي ↓', close: 'إغلاق',
    shareText: 'افتحه على الكمبيوتر:',
  } : {
    text: 'These tools work on a computer, because they open folders and PDFs from your disk. Send yourself the link and open it at your desk.',
    share: 'Send me the link', copy: 'Copy link', copied: 'Copied ✓', how: 'See how it works ↓', close: 'Close',
    shareText: 'Open on my computer:',
  };
  loc(P);
  function phoneNote() {
    const phone = matchMedia('(pointer: coarse) and (max-width: 820px)').matches;
    let closed = false;
    try { closed = sessionStorage.getItem('fm-phone-note') === 'closed'; } catch { /* ignore */ }
    // Everyday tools (text, converters, Hijri, QR) and the PDF tools that take single files (PDF to Word, OCR, Merge...)
    // work on a phone, so no note there: it told a third of the phone visitors to leave a tool that would have worked.
    if (!phone || closed || document.querySelector('.phone-note, main.util, main.kit')) return;

    const url = location.origin + location.pathname;
    const title = document.title;
    const shareBtn = el('button', { type: 'button', id: 'phoneShareBtn', class: 'btn primary', text: P.share });
    const copyBtn = el('button', { type: 'button', id: 'phoneCopyBtn', class: 'btn', text: P.copy });
    const closeBtn = el('button', { type: 'button', id: 'phoneCloseBtn', class: 'phone-note-x', 'aria-label': P.close, text: '×' });
    const btns = el('div', { class: 'phone-note-btns' }, [shareBtn, copyBtn]);
    const howit = document.querySelector('.howit');
    if (howit) {
      const how = el('a', { href: '#', class: 'phone-note-how', text: P.how });
      how.addEventListener('click', (e) => { e.preventDefault(); howit.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      btns.append(how);
    }
    const bar = el('div', { class: 'phone-note', role: 'note', translate: 'no' }, [
      el('span', { class: 'phone-note-ico', 'aria-hidden': 'true', text: '💻' }),
      el('div', { class: 'phone-note-body' }, [el('p', { text: P.text }), btns]),
      closeBtn,
    ]);

    shareBtn.addEventListener('click', async () => {
      if (navigator.share) {
        try { await navigator.share({ title, text: P.shareText, url }); window.FMlog('phone-shared'); } catch { /* cancelled */ }
      } else {
        location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(P.shareText + ' ' + url)}`;
      }
    });
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const t = el('textarea', {}); t.value = url; document.body.append(t); t.select();
        try { document.execCommand('copy'); } catch { /* ignore */ }
        t.remove();
      }
      copyBtn.textContent = P.copied;
      window.FMlog('phone-copied');
    });
    closeBtn.addEventListener('click', () => {
      bar.remove();
      try { sessionStorage.setItem('fm-phone-note', 'closed'); } catch { /* ignore */ }
    });

    const header = document.querySelector('.site-header');
    if (header) header.after(bar); else document.body.prepend(bar);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', phoneNote); else phoneNote();

  // ---------- replies shown on the site ----------
  // Most people write without an e-mail. The owner's answer (column "Your reply" in the sheet) is shown here the next
  // time they open any page in the same browser, found by their random visitor number. Asked at most every 6 hours,
  // and on every visit for a month after writing to us. The sheet is told when it was seen.
  async function showReplies() {
    const test = /[?&]replytest\b/.test(location.search);
    if (!ENDPOINT || !visitor || (local && !test)) return;
    let seen = []; let wrote = 0; let last = 0;
    try {
      seen = JSON.parse(localStorage.getItem('fm-replies-seen') || '[]');
      wrote = Number(localStorage.getItem('fm-wrote') || 0); last = Number(localStorage.getItem('fm-reply-check') || 0);
    } catch { return; }
    if (!test && Date.now() - wrote > 30 * 864e5 && Date.now() - last < 6 * 36e5) return;
    try { localStorage.setItem('fm-reply-check', Date.now()); } catch { /* ignore */ }
    let list = [];
    try { list = await (await fetch(`${ENDPOINT}?action=reply&v=${encodeURIComponent(visitor)}`, { credentials: 'omit' })).json(); } catch { return; }
    const fresh = (Array.isArray(list) ? list : []).filter((r) => r && r.id && r.reply && (test || !seen.includes(r.id)));
    if (!fresh.length) return;
    const box = el('div', { class: 'fb-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fbReplyTitle', translate: 'no' });
    box.append(el('h3', { id: 'fbReplyTitle', text: T.replyTitle }));
    for (const r of fresh) {
      box.append(el('p', { class: 'fb-reply', dir: 'auto', text: r.reply }));
      if (r.message) box.append(el('p', { class: 'fb-privacy', text: T.replyYours }), el('p', { class: 'fb-reply-yours', dir: 'auto', text: r.message }));
    }
    const ok = el('button', { type: 'button', class: 'btn primary', text: T.replyOk });
    const more = el('button', { type: 'button', class: 'btn', text: T.replyMore });
    box.append(el('div', { class: 'fb-actions' }, [more, ok]));
    const overlay = el('div', { class: 'fb-overlay' }, [box]);
    const done = () => {
      overlay.remove();
      try { localStorage.setItem('fm-replies-seen', JSON.stringify(seen.concat(fresh.map((r) => r.id)).slice(-50))); } catch { /* ignore */ }
      if (!noLog || test) send({ kind: 'reply-seen', visitor, ids: fresh.map((r) => r.id), page });
    };
    ok.addEventListener('click', done);
    more.addEventListener('click', () => { done(); open('problem'); });
    document.body.append(overlay);
    ok.focus();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(showReplies, 1500)); else setTimeout(showReplies, 1500);
})();
