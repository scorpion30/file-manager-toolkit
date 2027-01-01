/* New Year 2027 greeting: the page's own tool icons fly off, form 2027 and go back to their places (9 seconds).
 * 1 to 7 January 2027 only. The small loader in the page head
 * (tools/build.mjs, NEW_YEAR) adds this file in that week, or on any date with ?newyear=1.
 * - Plays by itself once per visitor, on whichever page they open first; the party-hat button plays it again.
 * - Everything lives in this file (styles and words too), so after the week it can be deleted in one go:
 *   this file + NEW_YEAR in tools/build.mjs, then build. */
(() => {
  'use strict';
  const KEY = 'fm-newyear-2027';
  const forced = /[?&]newyear=1(&|$)/.test(location.search);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WORDS = {
    en: ['Play the New Year show', 'New Year show', 'Close'],
    ar: ['شغّل عرض السنة الجديدة', 'عرض السنة الجديدة', 'إغلاق'],
    fr: ['Lancer le spectacle du Nouvel An', 'Spectacle du Nouvel An', 'Fermer'],
    es: ['Ver el espectáculo de Año Nuevo', 'Espectáculo de Año Nuevo', 'Cerrar'],
    pt: ['Ver o show de Ano Novo', 'Show de Ano Novo', 'Fechar'],
    id: ['Putar pertunjukan Tahun Baru', 'Pertunjukan Tahun Baru', 'Tutup'],
    tr: ['Yeni Yıl gösterisini oynat', 'Yeni Yıl gösterisi', 'Kapat'],
    hi: ['नए साल का शो चलाएँ', 'नए साल का शो', 'बंद करें'],
  };
  const [PLAY, NAME, CLOSE] = WORDS[document.documentElement.lang] || WORDS.en;

  const END = 8.7, COL = ['#5b9dff', '#ffd23f', '#35d9a8', '#ff8fb8'], NAVY = '#0b1130';
  const cl = (v) => Math.max(0, Math.min(1, v)), io = (u) => { u = cl(u); return u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
  const out = (u) => 1 - Math.pow(1 - cl(u), 3);
  const back = (u) => { u = cl(u); const c = 1.9; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
  const bounce = (u) => { u = cl(u); const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) return n * (u -= 1.5 / d) * u + .75; if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + .9375; return n * (u -= 2.625 / d) * u + .984375; };

  async function toolPictures() {
    // the tools' own pictures
    const mi = [...document.querySelectorAll('.mega .mi svg')];
    return Promise.all(mi.map(async (s) => {
      const k = s.cloneNode(true); k.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); k.setAttribute('width', 96); k.setAttribute('height', 96);
      k.setAttribute('style', 'fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round');
      const im = new Image(); im.src = 'data:image/svg+xml,' + encodeURIComponent(k.outerHTML);
      try { await im.decode(); } catch { return null; }
      return { im, col: getComputedStyle(s.parentElement).color, key: s.innerHTML };
    })).then((a) => a.filter(Boolean));
  }

  // Draws on a canvas that fills the screen. play() runs it, still() shows 2027 once, stop() ends it and puts the icons back.
  function toolsShow(cv, tools, onEnd) {
    const W = innerWidth, H = innerHeight, D = Math.min(devicePixelRatio || 1, 2), tall = H > W * 1.15;
    cv.width = W * D; cv.height = H * D;
    const c = cv.getContext('2d'); c.scale(D, D);

    // where 2027 stands: one line on a wide screen, two on a phone
    const fs = tall ? Math.min(W * .68, H * .36) : Math.min(W * .34, H * .62);
    const gap = Math.max(11, fs / (tall ? 17 : 17.5)), S = gap * .92;
    const o = document.createElement('canvas'); o.width = W; o.height = H; const g = o.getContext('2d', { willReadFrequently: true });
    g.font = `900 ${fs}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const cap = fs * .715, step = fs * .69, cy = H * (tall ? .5 : .55), cx = W / 2;
    const at = tall ? [[cx - step / 2, cy - cap * .12], [cx + step / 2, cy - cap * .12], [cx - step / 2, cy + cap * 1.13], [cx + step / 2, cy + cap * 1.13]]
      : [-1.5, -.5, .5, 1.5].map((k) => [cx + k * step, cy + cap / 2]);
    const cover = (d, X, Y) => { let k = 0, n = 0; const h = gap * .42; for (let a = -1; a <= 1; a += .5) for (let e = -1; e <= 1; e += .5) { n++; const xx = (X + a * h) | 0, yy = (Y + e * h) | 0; if (xx >= 0 && yy >= 0 && xx < W && yy < H && d[(yy * W + xx) * 4 + 3] > 120) k++; } return k / n; };
    const pts = [], face = { x: at[1][0], y: at[1][1] - cap / 2, r: cap * .5 };
    '2027'.split('').forEach((ch, i) => {
      g.clearRect(0, 0, W, H); g.fillStyle = '#fff';
      if (i === 1) { g.beginPath(); g.arc(face.x, face.y, face.r, 0, 7); g.fill(); } else g.fillText(ch, at[i][0], at[i][1]);
      const d = g.getImageData(0, 0, W, H).data; let row = 0;
      for (let yy = at[i][1] - cap - gap * .2; yy < at[i][1] + gap; yy += gap * .9, row++) for (let xx = at[i][0] - fs * .5 + (row % 2) * gap / 2; xx < at[i][0] + fs * .5; xx += gap) {
        const X = xx | 0, Y = yy | 0; if (X >= 0 && Y >= 0 && X < W && Y < H && cover(d, X, Y) > .5) pts.push([xx, yy, i]);
      }
    });

    // where they fly from: the icons that are on screen now
    let src = [...document.querySelectorAll('.top-card .icon, .tool-card .icon, .tool-icon, .kit-drop .icon, .brand img')].map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter((s) => s.r.width > 8 && s.r.bottom > 0 && s.r.top < H && s.r.left < W && s.r.right > 0);
    if (!src.length) src = [{ e: null, r: { left: W / 2 - 20, top: -50, width: 40, height: 40 } }];
    src.forEach((s) => { s.x = s.r.left + s.r.width / 2; s.y = s.r.top + s.r.height / 2; s.w = s.r.width; s.logo = !!s.e && s.e.tagName === 'IMG'; const v = s.e && s.e.querySelector('svg'); s.tool = v && tools.find((t) => t.key === v.innerHTML); });

    const cache = new Map(), px = Math.ceil(Math.max(S, 48) * D);
    const tile = (t, col) => {
      let m = cache.get(t); if (!m) cache.set(t, m = {}); if (m[col]) return m[col];
      const q = document.createElement('canvas'); q.width = q.height = px; const h = q.getContext('2d');
      h.fillStyle = col; h.beginPath(); h.roundRect(1, 1, px - 2, px - 2, px * .26); h.fill();
      const l = h.createLinearGradient(0, 0, 0, px); l.addColorStop(0, 'rgba(255,255,255,.28)'); l.addColorStop(.5, 'rgba(255,255,255,0)'); h.fillStyle = l; h.fill();
      if (COL.includes(col)) { h.globalAlpha = .6; h.filter = 'brightness(0)'; }
      h.drawImage(t.im, px * .17, px * .17, px * .66, px * .66);
      return (m[col] = q);
    };
    const P = pts.map(([tx, ty, i], n) => {
      const s = src[n % src.length], first = n < src.length && !s.logo, a = Math.random() * 6.3;
      return { tx, ty, i, s, t: (first && s.tool) || tools[(Math.random() * tools.length) | 0], first, d0: first ? .45 : .6 + Math.random() * .95, d1: 6.8 + Math.random() * .55,
        bx: Math.cos(a) * W * .28, by: Math.sin(a) * H * .28 - H * .12, sp: (Math.random() - .5) * 9, k: .8 + Math.random() * .6 };
    });
    for (const p of P) { tile(p.t, p.t.col); tile(p.t, COL[p.i]); }
    const stars = Array.from({ length: 110 }, () => [Math.random() * W, Math.random() * H, .6 + Math.random() * 1.3, Math.random() * 6.3]);
    let fw = [], nb = 3.5, raf = 0, t0 = 0, last = 0, dead = false, lifted = false, landed = false;
    const boom = (T) => {
      const X = W * (.08 + Math.random() * .84), Y = H * (.07 + Math.random() * .3), k = COL[(Math.random() * 4) | 0], v0 = Math.min(W, H) * .42;
      for (let i = 0; i < 70; i++) { const a = Math.random() * 6.3, v = v0 * (.25 + Math.random() * .75); fw.push([X, Y, Math.cos(a) * v, Math.sin(a) * v, T, .9 + Math.random() * .7, k]); }
    };
    const icons = (v) => src.forEach((s) => { if (s.e && !s.logo) s.e.style.opacity = v; });

    function frame(now) {
      if (dead) return;
      if (!t0) { t0 = last = now; } const t = (now - t0) / 1000, dt = Math.min(.05, (now - last) / 1000); last = now;
      if (t > END) { onEnd(); return; }
      try { draw(t, dt); } catch { onEnd(); return; }
      raf = requestAnimationFrame(frame);
    }
    function draw(t, dt) {
      const night = io(t / .9) * (1 - io((t - 7.3) / 1.1));
      c.clearRect(0, 0, W, H);
      c.globalAlpha = night; const bg = c.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) * .6); bg.addColorStop(0, '#1b2a63'); bg.addColorStop(.55, NAVY); bg.addColorStop(1, '#060a1e'); c.fillStyle = bg; c.fillRect(0, 0, W, H);
      c.fillStyle = '#fff'; for (const s of stars) { c.globalAlpha = night * (.35 + .35 * Math.sin(t * 2 + s[3])); c.fillRect(s[0], s[1], s[2], s[2]); }
      if (!lifted && t > .45) { lifted = true; icons('0'); }
      if (t > nb && t < 6.4) { boom(t); nb = t + .3; }
      c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.lineWidth = 2.2;
      fw = fw.filter((f) => t - f[4] < f[5]);
      for (const f of fw) { const k = Math.exp(-2 * dt); f[2] *= k; f[3] = f[3] * k + 70 * dt; f[0] += f[2] * dt; f[1] += f[3] * dt; c.globalAlpha = night * (1 - (t - f[4]) / f[5]); c.strokeStyle = f[6]; c.beginPath(); c.moveTo(f[0], f[1]); c.lineTo(f[0] - f[2] * .07, f[1] - f[3] * .07); c.stroke(); }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;

      const yaw = Math.sin((t - 1.4) * 1.25) * .34 * cl((t - 1.2) / 1) * (1 - io((t - 6.3) / .7)), cyw = Math.cos(yaw), syw = Math.sin(yaw), F = Math.max(W, 700) * 1.3;
      const proj = (X, Y, Z) => { const dx = X - cx, z = dx * syw + Z * cyw, q = F / (F + z); return [cx + (dx * cyw - Z * syw) * q, cy + (Y - cy) * q, q]; };
      for (const p of P) {
        const u = io((t - p.d0) / 1.45), v = io((t - p.d1) / 1.15), m = u * (1 - v), s = p.s;
        if (t < p.d0 && !p.first) continue;
        if (v >= 1) { if (!p.first) continue; }
        const nx = (p.tx - cx) / (W * .5), wave = Math.sin(t * 3.2 - nx * 4) * S * .22 * m, fl = cl((t - 3 - (nx + 1) * .32 - (p.ty - cy) / H * .35) / .5), un = cl((t - 6.55 - (nx + 1) * .1) / .3);
        const q = proj(p.tx, p.ty + wave, 0), arc = Math.sin(Math.PI * u) * (1 - v) + Math.sin(Math.PI * v) * .55;
        const X = s.x + (q[0] - s.x) * m + p.bx * arc * p.k, Y = s.y + (q[1] - s.y) * m + p.by * arc * p.k;
        let size = (s.w + (S * q[2] - s.w) * (v > 0 ? m : u)) * (1 + arc * .25); if (!p.first) size *= Math.min(1, cl((t - p.d0) / .25) + 0) * (v > 0 ? 1 - Math.pow(v, 5) : 1);
        if (v >= 1) size *= 1 + .18 * Math.sin(Math.PI * cl((t - p.d1 - 1.15) / .35));
        const turn = fl > 0 && un < 1 ? (un > 0 ? 1 - un : fl) : 0, face2 = turn > .5, sx = Math.max(.06, Math.abs(Math.cos(Math.PI * turn)));
        c.save(); c.translate(X, Y); c.rotate(p.sp * arc * .5); c.scale(sx * (m > .98 ? cyw : 1), 1);
        const hop = turn > 0 && turn < 1 ? 1 + .35 * Math.sin(Math.PI * turn) : 1;
        c.drawImage(tile(p.t, face2 ? COL[p.i] : p.t.col), -size * hop / 2, -size * hop / 2, size * hop, size * hop); c.restore();
      }
      // the zero wakes up, and its hat drops on
      const gone = 1 - cl((t - 6.5) / .25), e = back((t - 3.95) / .4) * gone;
      if (t > 3.95 && gone > 0) {
        const wy = Math.sin(t * 3.2 - (face.x - cx) / (W * .5) * 4) * S * .22, f = proj(face.x, face.y + wy, -8), R = face.r * f[2];
        c.save(); c.translate(f[0], f[1]); c.scale(cyw, 1); c.rotate(Math.sin(t * 3) * .07); c.globalAlpha = cl(e);
        c.strokeStyle = NAVY; c.lineWidth = R * .13; c.lineCap = 'round'; const shut = (t % 1.7) < .12 || t > 5.7;
        [-1, 1].forEach((d) => { c.beginPath(); if (shut) { c.arc(d * R * .36, -R * .02, R * .15, Math.PI, 0); c.stroke(); } else { c.fillStyle = NAVY; c.arc(d * R * .36, -R * .08, R * .17 * e, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(d * R * .36 - R * .05, -R * .14, R * .06, 0, 7); c.fill(); } c.fillStyle = '#ff7fae'; c.beginPath(); c.arc(d * R * .63, R * .22, R * .13, 0, 7); c.fill(); });
        c.beginPath(); c.arc(0, R * .17, R * .27 * e, .2, Math.PI - .2); c.stroke();
        const hb = bounce((t - 4.15) / .7), hy = -H * (1 - hb) ; c.translate(0, hy - R * .8); c.rotate(-.06);
        c.fillStyle = '#ff5f73'; c.beginPath(); c.moveTo(-R * .62, 0); c.quadraticCurveTo(0, R * .2, R * .62, 0); c.lineTo(0, -R * 1.15); c.closePath(); c.fill(); c.save(); c.clip(); c.strokeStyle = '#ffd23f'; c.lineWidth = R * .11; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(-R, -R * .05 - i * R * .33); c.lineTo(R, R * .22 - i * R * .33 - R * .35); c.stroke(); } c.restore();
        c.fillStyle = '#fff'; c.beginPath(); c.arc(0, -R * 1.17, R * .17, 0, 7); c.fill(); c.restore();
      }
      if (!landed && t > 8.5) { landed = true; icons(''); }
    }
    return {
      play() { raf = requestAnimationFrame(frame); },
      still() { lifted = landed = true; nb = Infinity; draw(5.3, 0); },
      stop() { dead = true; cancelAnimationFrame(raf); icons(''); },
    };
  }

  const CSS = `
.ny-hat { position: fixed; inset-inline-end: 18px; bottom: 72px; z-index: 39; width: 44px; height: 44px; padding: 0; display: grid; place-items: center;
  border-radius: 50%; border: 2px solid #ffd23f; background: #0b1130; cursor: pointer; box-shadow: 0 4px 14px rgba(10, 14, 25, .3); }
.ny-hat svg { width: 26px; height: 26px; }
.ny-hat:hover { transform: scale(1.08); }
.ny-hat:focus-visible { outline: 3px solid #5fb0ff; outline-offset: 2px; }
.ny-show { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; box-shadow: none; border-radius: 0;
  overflow: hidden; cursor: pointer; touch-action: none; transition: opacity .25s; }
.ny-show::backdrop { background: none; }
.ny-show.out { opacity: 0; }
.ny-show canvas { display: block; width: 100%; height: 100%; }
.ny-x { position: absolute; top: max(14px, env(safe-area-inset-top)); inset-inline-end: 14px; display: grid; place-items: center; width: 44px; height: 44px; margin: 0; padding: 0; border: 0; border-radius: 50%;
  background: rgba(11, 17, 48, .7); color: #fff; font: 700 18px/1 Arial, sans-serif; cursor: pointer; }
.ny-x:hover { background: rgba(60, 72, 130, .9); }
.ny-x:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
/* Phone: there is no free corner at the bottom (it sat on fields and buttons), so it waits in the empty corner under the header. */
.ny-corner { position: relative; height: 0; }
@media (max-width: 820px) { .ny-hat { position: absolute; top: 8px; bottom: auto; inset-inline-end: 12px; z-index: 5; width: 40px; height: 40px; }
  .ny-hat svg { width: 23px; height: 23px; } }
@media print { .ny-corner, .ny-show { display: none !important; } }`;

  let box = null; // the open show, one at a time
  let busy = false;

  async function open(still) {
    if (box || busy) return;
    busy = true;
    let show = null;
    const d = document.createElement('dialog');
    const turned = () => { if (innerWidth !== w0) d.close(); }; // not the height: a phone's address bar changes it
    const w0 = innerWidth;
    const done = () => {
      if (box !== d) return;
      box = null;
      removeEventListener('pagehide', done);
      removeEventListener('resize', turned);
      try { if (show) show.stop(); } catch { /* ignore */ }
      d.remove(); // the browser already gave the focus back to where it was
    };
    const leave = () => { if (d.classList.contains('out')) return; try { if (show) show.stop(); } catch { /* ignore */ } d.classList.add('out'); setTimeout(() => d.close(), 250); };
    try {
      const tools = await toolPictures();
      if (!tools.length || (document.querySelector('dialog[open]'))) return;
      d.className = 'ny-show';
      d.setAttribute('aria-label', NAME);
      const x = document.createElement('button');
      x.type = 'button'; x.id = 'newYearClose'; x.className = 'ny-x'; x.textContent = '✕';
      x.setAttribute('aria-label', CLOSE);
      const cv = document.createElement('canvas');
      cv.setAttribute('aria-hidden', 'true');
      d.append(cv, x);
      d.addEventListener('click', leave);
      d.addEventListener('wheel', leave, { passive: true });
      d.addEventListener('close', done); // also Escape and the phone's back button
      show = toolsShow(cv, tools, () => d.close());
      document.body.append(d);
      box = d;
      d.showModal();
      addEventListener('pagehide', done);
      addEventListener('resize', turned);
      if (still) show.still(); else show.play();
    } catch {
      box = d; done();
    } finally { busy = false; }
  }

  function hat() {
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'newYearHat'; b.className = 'ny-hat'; b.title = PLAY;
    b.setAttribute('aria-label', PLAY);
    b.setAttribute('aria-haspopup', 'dialog');
    b.innerHTML = '<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M13 4 21 21.5Q13 25 5 21.5Z" fill="#ff6b7a"/><path d="m10.6 9.3 6.3 3.2M8.3 14.3l10.9 4.3" stroke="#ffd23f" stroke-width="2" stroke-linecap="round"/><circle cx="13" cy="4" r="2.6" fill="#fff"/></svg>';
    b.addEventListener('click', () => open(calm));
    const corner = document.createElement('div');
    corner.className = 'ny-corner';
    corner.append(b);
    const top = document.querySelector('.phone-note') || document.querySelector('.site-header');
    if (top) top.after(corner); else document.body.prepend(corner);
  }

  // By itself: once per visitor, only in a tab that is being looked at, and never over someone who already started
  // working or over another open window (then it waits for their next page).
  function auto() {
    if (calm || /bot|crawl|spider|lighthouse/i.test(navigator.userAgent)) return;
    const go = () => {
      if (document.hidden) { document.addEventListener('visibilitychange', go, { once: true }); return; }
      if (window.FMused || // set by the loader in the page head, so a click before this file arrives counts too
        document.querySelector('dialog[open], .fb-overlay:not([hidden]), .rate-overlay, .modal-backdrop:not([hidden])')) return;
      if (!forced) {
        try {
          if (localStorage.getItem(KEY)) return;
          localStorage.setItem(KEY, '1');
          if (!localStorage.getItem(KEY)) return;
        } catch { return; } // cannot remember it: it would play on every page, so only the button
      }
      open(false);
    };
    let seen = false;
    try { seen = !forced && !!localStorage.getItem(KEY); } catch { /* go() decides */ }
    if (seen) return;
    let once = false;
    const start = () => { if (!once) { once = true; setTimeout(go, 400); } };
    if (document.readyState === 'complete') start();
    else { addEventListener('load', start, { once: true }); setTimeout(start, 2500); } // not held up by a slow ad
  }

  try {
    if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.append(st);
    hat();
    auto();
  } catch { /* the greeting is never worth an error */ }
})();
