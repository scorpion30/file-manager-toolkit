/* Remove background, in the browser. Nothing is uploaded.
 * - Tap to choose: tap what to keep (SAM 2.1 small, Apache-2.0) and it is cut out; tap with "Remove" to take a part away.
 *   Thin parts against a bright background (branches, wires) get the background between them removed by a colour step.
 *   Erase / Restore brushes fix the rest.
 * - Automatic: photos nobody tapped on are cut out by ORMBG (Apache-2.0), which finds the main subject.
 * Both models are served from this site (/models/), with Hugging Face as the fallback, and kept by the browser after
 * the first download. A dropped connection is retried. */
(() => {
  'use strict';
  const { $ } = FM;
  const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.1/dist/transformers.min.js';
  const MODELS = new URL('../models/', document.currentScript.src).href;
  const AUTO_MODEL = 'onnx-community/ormbg-ONNX'; // about 45 MB
  const PICK_MODEL = 'onnx-community/sam2.1-hiera-small-ONNX'; // about 92 MB
  const MAX_PX = 5000; // longest side kept; bigger photos are scaled down to stay inside the browser's memory
  const WORK_PX = 1600; // longest side of the picture you tap on
  const val = (name) => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ------------------------------------------------------------------ models
  let libPromise = null;
  function lib() {
    if (!libPromise) {
      libPromise = import(LIB).then((T) => {
        T.env.allowLocalModels = true; // models from this site (/models/), Hugging Face only if that fails (withRetry)
        T.env.localModelPath = MODELS;
        return T;
      });
      libPromise.catch(() => { libPromise = null; });
    }
    return libPromise;
  }
  async function hasWebGPU() {
    try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { return false; }
  }
  /** Progress text for a download that may be made of several files. */
  function progress(onStatus, what) {
    const files = new Map();
    return (p) => {
      if (p.status !== 'progress' || !p.total) return;
      files.set(p.file, [p.loaded, p.total]);
      let a = 0; let b = 0;
      files.forEach(([l, t]) => { a += l; b += t; });
      onStatus(`Downloading ${what}, first time only: ${Math.round(a / 1048576)} of ${Math.round(b / 1048576)} MB`, a / b);
    };
  }
  /** Runs load() up to 3 times: a dropped connection starts again, files already downloaded are kept. */
  async function withRetry(load, onStatus) {
    const T = await lib();
    for (let attempt = 1; ; attempt++) {
      // first try: this site only (no requests to Hugging Face at all); then Hugging Face as the fallback
      T.env.allowRemoteModels = attempt > 1;
      try { return await load(); } catch (e) {
        if (attempt >= 3) throw new Error('The download stopped. Check your internet connection and press the button again.');
        console.warn('Model download failed, trying again', e);
        onStatus(`The connection dropped. Trying again (${attempt + 1} of 3)…`, 0);
        await sleep(1500 * attempt);
      }
    }
  }

  let autoPromise = null;
  function autoModel(onStatus) {
    if (autoPromise) return autoPromise;
    autoPromise = (async () => {
      const T = await lib();
      // model and processor loaded on their own: the 'background-removal' pipeline skips the processor when only this site is used
      const proc = await withRetry(() => T.AutoProcessor.from_pretrained(AUTO_MODEL), onStatus);
      const model = await withRetry(() => T.AutoModel.from_pretrained(AUTO_MODEL,
        { device: 'wasm', dtype: 'q8', progress_callback: progress(onStatus, 'the AI model') }), onStatus);
      return { proc, model, T };
    })();
    autoPromise.catch(() => { autoPromise = null; });
    return autoPromise;
  }

  let pickPromise = null;
  function pickModel(onStatus) {
    if (pickPromise) return pickPromise;
    pickPromise = (async () => {
      const T = await lib();
      const proc = await withRetry(() => T.AutoProcessor.from_pretrained(PICK_MODEL), onStatus);
      const load = (device) => withRetry(() => T.Sam2Model.from_pretrained(PICK_MODEL,
        { dtype: 'fp16', device, progress_callback: progress(onStatus, 'the selection tool') }), onStatus);
      let model = null;
      if (await hasWebGPU()) { try { model = await load('webgpu'); } catch (e) { console.warn('WebGPU failed, using WASM', e); } }
      if (!model) model = await load('wasm');
      return { model, proc, T };
    })();
    pickPromise.catch(() => { pickPromise = null; });
    return pickPromise;
  }

  // ------------------------------------------------------------------ pictures
  /** The photo drawn upright on a canvas, no bigger than max on the long side. */
  async function loadPhoto(file, max = MAX_PX) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) {
      if (!/\.tiff?$/i.test(file.name)) throw e;
      const m = await FM.mupdf(); // browsers cannot show TIFF, the PDF engine can
      bmp = await createImageBitmap(new Blob([new m.Image(new Uint8Array(await file.arrayBuffer())).toPixmap().asPNG().slice()], { type: 'image/png' }));
    }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)); const h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return c;
  }
  const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // running max over 2r+1 values, in O(n) whatever r is (van Herk / Gil-Werman)
  function maxLine(src, off, step, n, r, out) {
    const k = 2 * r + 1; const g = new Float32Array(n); const h = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = src[off + i * step]; g[i] = (i % k === 0) ? v : Math.max(g[i - 1], v); }
    for (let i = n - 1; i >= 0; i--) { const v = src[off + i * step]; h[i] = (i === n - 1 || (i + 1) % k === 0) ? v : Math.max(h[i + 1], v); }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - r); const b = Math.min(n - 1, i + r);
      out[off + i * step] = Math.max(h[a], g[b]);
    }
  }
  function maxFilter(src, W, H, r) {
    const tmp = new Float32Array(W * H); const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) maxLine(src, y * W, 1, W, r, tmp);
    for (let x = 0; x < W; x++) maxLine(tmp, x, W, H, r, out);
    return out;
  }
  function boxBlur(src, W, H, r) {
    const tmp = new Float32Array(W * H); const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      let s = 0; let n = 0; const o = y * W;
      for (let i = 0; i < Math.min(W, r + 1); i++) { s += src[o + i]; n++; }
      for (let x = 0; x < W; x++) { tmp[o + x] = s / n; const add = x + r + 1; const del = x - r; if (add < W) { s += src[o + add]; n++; } if (del >= 0) { s -= src[o + del]; n--; } }
    }
    for (let x = 0; x < W; x++) {
      let s = 0; let n = 0;
      for (let i = 0; i < Math.min(H, r + 1); i++) { s += tmp[i * W + x]; n++; }
      for (let y = 0; y < H; y++) { out[y * W + x] = s / n; const add = y + r + 1; const del = y - r; if (add < H) { s += tmp[add * W + x]; n++; } if (del >= 0) { s -= tmp[del * W + x]; n--; } }
    }
    return out;
  }
  // grow / shrink a 0/255 mask by r pixels (square), through the same O(n) max filter
  function dilate(m, W, H, r) { const f = new Float32Array(m); const o = maxFilter(f, W, H, r); const out = new Uint8Array(W * H); for (let p = 0; p < W * H; p++) out[p] = o[p] > 0 ? 255 : 0; return out; }
  function erode(m, W, H, r) { const f = new Float32Array(W * H); for (let p = 0; p < W * H; p++) f[p] = m[p] ? 0 : 255; const o = maxFilter(f, W, H, r); const out = new Uint8Array(W * H); for (let p = 0; p < W * H; p++) out[p] = o[p] > 0 ? 0 : 255; return out; }

  // ------------------------------------------------------------------ the picture you tap on
  // One per photo: it.pick = { W, H, work, px, gray, bg, emb, objs, brush, history }
  let kit = null;
  let cur = null; // the item shown
  let tool = 'keep'; // keep | remove | erase | restore
  let previewOn = false;
  let anim = null; // { obj, t0 }
  let raf = 0;

  async function prepare(it) {
    if (it.pick) return it.pick;
    const work = await loadPhoto(it.file, WORK_PX);
    const W = work.width; const H = work.height;
    const px = work.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const gray = canvasOf(W, H);
    const gd = new ImageData(W, H);
    for (let p = 0; p < W * H; p++) {
      const l = 0.3 * px[p * 4] + 0.59 * px[p * 4 + 1] + 0.11 * px[p * 4 + 2];
      gd.data[p * 4] = gd.data[p * 4 + 1] = gd.data[p * 4 + 2] = l * 0.55 + 6; gd.data[p * 4 + 3] = 255;
    }
    gray.getContext('2d').putImageData(gd, 0, 0);
    it.pick = { W, H, work, px, gray, bg: null, emb: null, objs: [], brush: new Int8Array(W * H), history: [], strength: 0.3 };
    return it.pick;
  }

  /** Background colour behind thin dark parts: the photo with lines up to ~20 px wide removed, smoothed. Made once per photo. */
  function background(P) {
    if (P.bg) return P.bg;
    const { W, H, px } = P;
    const k = Math.max(W, H) / 550;
    const r = Math.max(3, Math.round(10 * k)); const br = Math.max(2, Math.round(6 * k));
    P.bg = [0, 1, 2].map((c) => {
      const a = new Float32Array(W * H);
      for (let p = 0; p < W * H; p++) a[p] = px[p * 4 + c];
      return boxBlur(boxBlur(maxFilter(a, W, H, r), W, H, br), W, H, br);
    });
    return P.bg;
  }

  /** For a region SAM found: is it thin dark detail on a bright background (branches, wires)? If so, the alpha without the background. */
  function refine(P, obj) {
    const { W, H, px } = P;
    const B = background(P);
    const reg = obj.region;
    const idx = []; for (let p = 0; p < W * H; p++) if (reg[p]) idx.push(p);
    if (!idx.length) { obj.thin = false; return; }
    // darkest 5% of the region = the colour of the thin parts (a histogram of brightness finds the cut-off)
    const hist = new Uint32Array(256); const lumOf = (p) => (0.299 * px[p * 4] + 0.587 * px[p * 4 + 1] + 0.114 * px[p * 4 + 2]) | 0;
    for (const p of idx) hist[lumOf(p)]++;
    let cut = 0; for (let acc = 0; cut < 255 && acc + hist[cut] < idx.length * 0.05; cut++) acc += hist[cut];
    const take = idx.filter((p) => lumOf(p) <= cut);
    const F = [0, 1, 2].map((c) => take.reduce((s, p) => s + px[p * 4 + c], 0) / take.length);
    const raw = new Float32Array(W * H);
    let bs = [0, 0, 0]; let n = 0;
    for (const p of idx) {
      let num = 0; let den = 1e-3;
      for (let c = 0; c < 3; c++) { const d = B[c][p] - F[c]; num += (B[c][p] - px[p * 4 + c]) * d; den += d * d; bs[c] += B[c][p]; }
      raw[p] = Math.min(1, Math.max(0, num / den)); n++;
    }
    const contrast = Math.hypot(bs[0] / n - F[0], bs[1] / n - F[1], bs[2] / n - F[2]);
    let kept = 0; for (const p of idx) if ((raw[p] - 0.3) / 0.45 > 0.5) kept++;
    const fill = kept / n;
    obj.F = F; obj.raw = raw;
    // Thin detail (branches, wires) only when much of what SAM found is the same colour as the background
    // around it (sky between the branches). People, animals, products: almost none of it is, so they keep
    // their own colours and solid shape.
    obj.thin = fill < 0.55 && contrast > 90 && skyInside(P, obj.sam, 0.299 * F[0] + 0.587 * F[1] + 0.114 * F[2]) > 0.15;
  }

  /** Share of the mask whose colour matches the background just outside it (outside colours spread inwards)
   * and is clearly brighter than the thin parts (sky behind branches, not dark leaves around a dark arm). */
  function skyInside(P, mask, darkLum) {
    const { W, H, px } = P; const N = W * H; const r = Math.max(4, Math.round(Math.max(W, H) / 25));
    const out = new Float32Array(N); for (let p = 0; p < N; p++) out[p] = mask[p] ? 0 : 1;
    const w = boxBlur(boxBlur(out, W, H, r), W, H, r);
    const B = [0, 1, 2].map((c) => { const a = new Float32Array(N); for (let p = 0; p < N; p++) a[p] = px[p * 4 + c] * out[p]; return boxBlur(boxBlur(a, W, H, r), W, H, r); });
    let n = 0; let close = 0;
    for (let p = 0; p < N; p++) {
      if (!mask[p]) continue; n++;
      const k = 1 / Math.max(1e-6, w[p]);
      if (w[p] > 1e-4 && 0.299 * px[p * 4] + 0.587 * px[p * 4 + 1] + 0.114 * px[p * 4 + 2] > darkLum + 60 && Math.hypot(px[p * 4] - B[0][p] * k, px[p * 4 + 1] - B[1][p] * k, px[p * 4 + 2] - B[2][p] * k) < 35) close++;
    }
    return n ? close / n : 0;
  }

  /** Pixels of the enclosed holes in a mask (not touching the photo's edge) smaller than frac of the kept area. */
  function smallHoles(A, W, H, frac) {
    const N = W * H; let kept = 0; for (let p = 0; p < N; p++) if (A[p] > 127) kept++;
    const seen = new Uint8Array(N); const stack = new Int32Array(N); const out = [];
    for (let s0 = 0; s0 < N; s0++) {
      if (seen[s0] || A[s0] > 127) continue;
      let top = 0; stack[top++] = s0; seen[s0] = 1; const start = out.length; let edge = false;
      while (top) {
        const p = stack[--top]; out.push(p);
        const x = p % W; const y = (p / W) | 0;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        if (x > 0 && !seen[p - 1] && A[p - 1] <= 127) { seen[p - 1] = 1; stack[top++] = p - 1; }
        if (x < W - 1 && !seen[p + 1] && A[p + 1] <= 127) { seen[p + 1] = 1; stack[top++] = p + 1; }
        if (y > 0 && !seen[p - W] && A[p - W] <= 127) { seen[p - W] = 1; stack[top++] = p - W; }
        if (y < H - 1 && !seen[p + W] && A[p + W] <= 127) { seen[p + W] = 1; stack[top++] = p + W; }
      }
      if (edge || out.length - start >= frac * kept) out.length = start;
    }
    return out;
  }

  /** The final alpha (and the tint for thin parts) at work size, from the taps and brush strokes. */
  function compose(P) {
    const { W, H } = P; const N = W * H;
    const A = new Uint8Array(N); const tint = new Int16Array(N).fill(-1); // index of the thin object that coloured the pixel
    const s = P.strength; const span = 0.45;
    P.objs.forEach((o, i) => {
      if (o.label !== 1) return;
      if (o.thin) {
        for (let p = 0; p < N; p++) {
          if (!o.region[p]) continue;
          const a = Math.round(Math.min(1, Math.max(0, (o.raw[p] - s) / span)) * 255);
          if (a > A[p]) { A[p] = a; tint[p] = i; }
        }
      } else {
        const sf = o.soft || o.sam;
        for (let p = 0; p < N; p++) if (sf[p] > A[p]) { A[p] = sf[p]; tint[p] = -1; }
      }
    });
    // small holes the AI leaves inside what is kept (a fish in a hand, water drops, the gap between two people
    // sitting close) are filled; real openings (between the legs) are bigger and stay
    const key = P.objs.map((o) => o.id).join(',') + '|' + s;
    if (P.holesKey !== key) {
      P.holesKey = key; P.holes = null;
      const solid = P.objs.filter((o) => o.label === 1 && !o.thin);
      if (solid.length) {
        const S = new Uint8Array(N); for (const o of solid) { const sf = o.soft || o.sam; for (let p = 0; p < N; p++) if (sf[p] > S[p]) S[p] = sf[p]; }
        P.holes = smallHoles(S, W, H, 0.03);
      }
    }
    if (P.holes) for (const p of P.holes) { A[p] = 255; tint[p] = -1; }
    P.objs.forEach((o) => { if (o.label === 0) { const sf = o.soft || o.sam; for (let p = 0; p < N; p++) if (sf[p]) A[p] = Math.min(A[p], 255 - sf[p]); } });
    const br = P.brush;
    for (let p = 0; p < N; p++) { if (br[p] > 0) { A[p] = 255; tint[p] = -1; } else if (br[p] < 0) A[p] = 0; }
    P.alpha = A; P.tint = tint;
    return P;
  }

  /** The cut-out at work size (photo colours, thin parts darkened so no sky colour is left on their edges). */
  function cutCanvas(P) {
    const { W, H, px, alpha, tint } = P;
    const c = canvasOf(W, H); const d = new ImageData(W, H);
    for (let p = 0; p < W * H; p++) {
      const t = tint[p];
      if (t >= 0) { const F = P.objs[t].F; for (let k = 0; k < 3; k++) d.data[p * 4 + k] = F[k] + (px[p * 4 + k] - F[k]) * 0.25; } else { d.data[p * 4] = px[p * 4]; d.data[p * 4 + 1] = px[p * 4 + 1]; d.data[p * 4 + 2] = px[p * 4 + 2]; }
      d.data[p * 4 + 3] = alpha[p];
    }
    c.getContext('2d').putImageData(d, 0, 0);
    return c;
  }

  /** Outline around what is kept: the regions SAM found, smoothed so branches get one clean line. */
  function outline(P) {
    const { W, H } = P; const N = W * H;
    let m = new Uint8Array(N);
    P.objs.forEach((o) => { if (o.label === 1) for (let p = 0; p < N; p++) if (o.region[p]) m[p] = 255; });
    P.objs.forEach((o) => { if (o.label === 0) for (let p = 0; p < N; p++) if (o.sam[p]) m[p] = 0; });
    for (let p = 0; p < N; p++) { if (P.brush[p] > 0) m[p] = 255; else if (P.brush[p] < 0) m[p] = 0; }
    const k = Math.max(1, Math.round(Math.max(W, H) / 550));
    m = erode(dilate(m, W, H, 3 * k), W, H, 2 * k);
    const inner = erode(m, W, H, 2 * k);
    const c = canvasOf(W, H); const d = new ImageData(W, H);
    let any = false;
    for (let p = 0; p < N; p++) if (m[p] && !inner[p]) { d.data[p * 4] = d.data[p * 4 + 1] = d.data[p * 4 + 2] = 255; d.data[p * 4 + 3] = 255; any = true; }
    c.getContext('2d').putImageData(d, 0, 0);
    // a soft orange glow, drawn once
    const glow = canvasOf(W, H); const gx = glow.getContext('2d');
    gx.filter = `blur(${3 * k}px)`; gx.drawImage(c, 0, 0); gx.drawImage(c, 0, 0);
    gx.filter = 'none'; gx.globalCompositeOperation = 'source-in'; gx.fillStyle = '#ff9a3c'; gx.fillRect(0, 0, W, H);
    P.edge = any ? c : null; P.glow = any ? glow : null;
  }

  function refresh(P) {
    compose(P);
    P.cut = cutCanvas(P);
    outline(P);
    const keep = P.objs.some((o) => o.label === 1) || P.brush.some((v) => v > 0);
    P.used = keep || P.objs.length > 0 || P.brush.some((v) => v);
    const thin = P.objs.some((o) => o.label === 1 && o.thin);
    $('pickFine').hidden = !thin;
    $('pickStatus').textContent = keep ? (thin ? 'Thin parts found: the background between them is removed. Move the slider if some is left.' : 'Kept. Tap more things to keep them too. Undo takes back the last tap.') : 'Tap what you want to keep. Or skip this: the AI then picks the main subject.';
    markList();
    if (kit && kit.onChange) kit.onChange();
  }
  let listItems = [];
  function markList() {
    document.querySelectorAll('#kitFiles .kit-file').forEach((li) => {
      const it = listItems.find((x) => x.id === Number(li.dataset.id));
      li.classList.toggle('picked', !!(it && it.pick && it.pick.used));
      li.classList.toggle('editing', !!it && it === cur);
      const b = li.querySelector('[data-act="pick"]'); if (b) b.classList.toggle('on', !!it && it === cur);
    });
  }

  // ------------------------------------------------------------------ drawing
  const stripe = (() => { const c = canvasOf(16, 16); const x = c.getContext('2d'); x.fillStyle = '#ff8a2a'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, 0); x.lineTo(8, 0); x.lineTo(16, 8); x.lineTo(16, 16); x.closePath(); x.fill(); x.beginPath(); x.moveTo(0, 8); x.lineTo(8, 16); x.lineTo(0, 16); x.closePath(); x.fill(); return c; })();
  let checker = null;

  function frame(now) {
    raf = 0;
    const cv = $('pickCanvas');
    if (!cur || !cur.pick || $('pickStage').hidden || !cv.isConnected) return;
    const P = cur.pick;
    const x = cv.getContext('2d');
    const sx = cv.width / P.W;
    x.setTransform(sx, 0, 0, sx, 0, 0);
    x.globalAlpha = 1; x.filter = 'none'; x.shadowColor = 'transparent'; x.globalCompositeOperation = 'source-over';
    const has = P.used;
    if (previewOn) {
      if (!checker) { checker = x.createPattern((() => { const c = canvasOf(20, 20); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 20, 20); g.fillStyle = '#e3e6ea'; g.fillRect(0, 0, 10, 10); g.fillRect(10, 10, 10, 10); return c; })(), 'repeat'); }
      x.fillStyle = checker; x.fillRect(0, 0, P.W, P.H);
      if (has) x.drawImage(P.cut, 0, 0); else x.drawImage(P.work, 0, 0);
      return;
    }
    now = performance.now(); const t = anim ? Math.max(0, now - anim.t0) : 9999;
    const ease = (a, b) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return 1 - Math.pow(1 - k, 3); };
    x.drawImage(P.work, 0, 0);
    if (has) {
      x.globalAlpha = anim ? ease(0, 350) : 1; x.drawImage(P.gray, 0, 0); x.globalAlpha = 1;
      // the new object lifts with a soft shadow while the rest is already cut out
      const o = anim && anim.obj;
      const lift = o && o.label === 1 ? Math.sin(Math.min(1, t / 900) * Math.PI) : 0;
      x.drawImage(P.cut, 0, 0);
      if (lift > 0) {
        x.save(); x.translate(o.cx, o.cy); x.scale(1 + 0.035 * lift, 1 + 0.035 * lift); x.translate(-o.cx, -o.cy - 4 * lift);
        x.shadowColor = `rgba(0,0,0,${0.5 * lift})`; x.shadowBlur = 22 * lift * sx; x.shadowOffsetY = 10 * lift * sx;
        x.drawImage(o.canvas, 0, 0); x.restore();
      }
      // thin parts get a light glow so they stand out from the dark background
      if (P.objs.some((q) => q.label === 1 && q.thin)) {
        x.save(); x.globalAlpha = 0.9; x.shadowColor = 'rgba(255,236,210,.95)'; x.shadowBlur = 4 * sx; x.drawImage(P.cut, 0, 0); x.restore();
      }
      // shine sweeping across the new object
      if (o && o.label === 1 && t > 300 && t < 1000) {
        const sh = (t - 300) / 700; const [bx0, by0, bx1, by1] = o.box; const span = (bx1 - bx0) + (by1 - by0);
        const tmp = canvasOf(P.W, P.H); const tx = tmp.getContext('2d'); tx.drawImage(o.canvas, 0, 0); tx.globalCompositeOperation = 'source-atop';
        const pos = bx0 - 60 + sh * (span + 120); const gr = tx.createLinearGradient(pos - 50, by0, pos + 50, by0 + 70);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        tx.fillStyle = gr; tx.fillRect(0, 0, P.W, P.H); x.drawImage(tmp, 0, 0);
      }
      // glowing outline with moving stripes
      if (P.edge) {
        x.globalAlpha = anim ? ease(250, 600) : 1;
        x.drawImage(P.glow, 0, 0);
        const m = canvasOf(P.W, P.H); const mx = m.getContext('2d');
        mx.drawImage(P.edge, 0, 0); mx.globalCompositeOperation = 'source-in';
        const pat = mx.createPattern(stripe, 'repeat'); const ph = (now / 40) % 16; pat.setTransform(new DOMMatrix([1, 0, 0, 1, ph, 0]));
        mx.fillStyle = pat; mx.fillRect(0, 0, P.W, P.H);
        x.drawImage(m, 0, 0); x.globalAlpha = 1;
      }
    }
    // tap ripple
    if (anim && t < 450) {
      const rp = t / 450; const [px_, py_] = anim.obj.pt; const r0 = 6 / sx;
      x.beginPath(); x.arc(px_, py_, r0 + (34 / sx) * rp, 0, 7); x.strokeStyle = anim.obj.label === 1 ? `rgba(255,255,255,${1 - rp})` : `rgba(255,90,90,${1 - rp})`; x.lineWidth = 3 / sx; x.stroke();
    }
    if (waitDot) {
      const ph = (now % 900) / 900; const r1 = (7 + 10 * ph) / sx;
      x.beginPath(); x.arc(waitDot.x, waitDot.y, r1, 0, 7); x.strokeStyle = waitDot.label === 1 ? `rgba(255,255,255,${1 - ph})` : `rgba(255,90,90,${1 - ph})`; x.lineWidth = 3 / sx; x.stroke();
      x.beginPath(); x.arc(waitDot.x, waitDot.y, 5 / sx, 0, 7); x.fillStyle = waitDot.label === 1 ? '#22c55e' : '#ef4444'; x.fill();
      x.lineWidth = 2 / sx; x.strokeStyle = '#fff'; x.stroke();
    }
    if (anim && t > 1800) anim = null;
    if (has || anim || waitDot) raf = requestAnimationFrame(frame);
  }
  const redraw = () => { if (!raf) raf = requestAnimationFrame(frame); };

  function sizeCanvas() {
    const cv = $('pickCanvas'); const P = cur && cur.pick;
    if (!P) return;
    const wrap = $('pickWrap');
    const maxW = wrap.clientWidth || 600; const maxH = Math.max(320, Math.min(window.innerHeight * 0.7, 900));
    const k = Math.min(maxW / P.W, maxH / P.H);
    const w = Math.round(P.W * k); const h = Math.round(P.H * k);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    redraw();
  }

  // ------------------------------------------------------------------ taps and brushes
  function busy(text) {
    const b = $('pickBusy');
    b.hidden = !text;
    if (text) $('pickBusyText').textContent = text;
  }

  function embeddings(P) {
    if (P.emb) return Promise.resolve(P.emb);
    const mine = (text) => { if (cur && cur.pick === P) busy(text); };
    if (!P.embP) {
      P.embP = (async () => {
        const { model, proc, T } = await pickModel(mine);
        mine('Getting the photo ready…');
        await sleep(30);
        const raw = new T.RawImage(new Uint8ClampedArray(P.px), P.W, P.H, 4).rgb();
        P.raw = raw;
        P.emb = await model.get_image_embeddings(await proc(raw));
        return P.emb;
      })().catch((e) => { P.embP = null; throw e; });
    }
    return P.embP;
  }

  let objSeq = 0;
  async function tap(x, y, label) {
    const it = cur; const P = it.pick;
    try {
      const emb = await embeddings(P);
      busy('');
      const { model, proc } = await pickModel(() => {});
      const inputs = await proc(P.raw, { input_points: [[[x, y]]], input_labels: [[1]] });
      const out = await model({ ...inputs, ...emb });
      // the model's confidence per pixel (not just yes/no), so the edges can be soft instead of jagged
      const masks = await proc.post_process_masks(out.pred_masks, inputs.original_sizes, inputs.reshaped_input_sizes, { binarize: false });
      const sc = out.iou_scores.data; const m = masks[0]; const N = P.W * P.H;
      const area = (i) => { let s = 0; for (let p = 0; p < N; p++) if (m.data[i * N + p] > 0) s++; return s; };
      let best = 0;
      if (label === 1) {
        // the most confident answer; but when a bigger one is almost as confident, the whole thing (both wings,
        // the whole person) beats a part of it. Never something that fills most of the photo (that is the background).
        const ar = [...sc].map((_, i) => area(i));
        for (let i = 1; i < sc.length; i++) if (sc[i] > sc[best]) best = i;
        if (ar[best] > 0.45 * N) { let alt = -1; for (let i = 0; i < sc.length; i++) if (ar[i] > 0 && ar[i] <= 0.45 * N && sc[i] >= 0.25 && (alt < 0 || sc[i] > sc[alt])) alt = i; if (alt >= 0) best = alt; }
        for (let i = 0; i < sc.length; i++) if (ar[i] > ar[best] && ar[i] <= 0.45 * N && sc[i] >= sc[best] - 0.1) best = i;
      } else {
        // to take a part away, the smallest good mask (a leg, not the whole bench)
        let bestA = Infinity; for (let i = 0; i < sc.length; i++) { if (sc[i] < 0.6) continue; const a = area(i); if (a > 0 && a < bestA) { bestA = a; best = i; } }
      }
      const sam = new Uint8Array(N); let sx = 0; let sy = 0; let n = 0; let x0 = P.W; let y0 = P.H; let x1 = 0; let y1 = 0;
      const soft = new Uint8Array(N);
      for (let p = 0; p < N; p++) { const v = m.data[best * N + p]; const a = v > 3 ? 255 : v < -3 ? 0 : Math.round(255 / (1 + Math.exp(-v * 6))); soft[p] = a < 48 ? 0 : a; } // soft only right at the border, no haze
      for (let p = 0; p < N; p++) if (m.data[best * N + p] > 0) { sam[p] = 255; const px_ = p % P.W; const py_ = (p / P.W) | 0; sx += px_; sy += py_; n++; if (px_ < x0) x0 = px_; if (px_ > x1) x1 = px_; if (py_ < y0) y0 = py_; if (py_ > y1) y1 = py_; }
      if (!n) { FM.toast('Nothing found there. Tap right on the object.'); return; }
      const k = Math.max(1, Math.round(Math.max(P.W, P.H) / 550));
      const obj = { id: ++objSeq, label, pt: [x, y], sam, soft, region: dilate(sam, P.W, P.H, 6 * k), cx: sx / n, cy: sy / n, box: [x0, y0, x1, y1] };
      if (label === 1) refine(P, obj);
      P.objs.push(obj);
      P.history.push({ kind: 'obj' });
      refresh(P);
      if (label === 1) {
        // this object alone, for the lift and the shine
        const c = canvasOf(P.W, P.H); const d = P.cut.getContext('2d').getImageData(0, 0, P.W, P.H);
        const own = obj.thin ? obj.region : obj.sam; for (let p = 0; p < N; p++) if (!own[p]) d.data[p * 4 + 3] = 0;
        c.getContext('2d').putImageData(d, 0, 0); obj.canvas = c;
      }
      if (it === cur) { anim = { obj, t0: performance.now() }; redraw(); }
    } catch (e) {
      console.error(e);
      busy('');
      FM.toast((e && e.message) || String(e), 'error');
    }
  }

  let stroke = null; let tapBusy = false; let queued = []; var waitDot = null;
  function toImage(e) {
    const cv = $('pickCanvas'); const r = cv.getBoundingClientRect(); const P = cur.pick;
    return [Math.max(0, Math.min(P.W - 1, (e.clientX - r.left) / r.width * P.W)), Math.max(0, Math.min(P.H - 1, (e.clientY - r.top) / r.height * P.H))];
  }
  function paint(P, [x, y]) {
    const rad = 16 / ($('pickCanvas').getBoundingClientRect().width / P.W); const v = tool === 'restore' ? 1 : -1;
    const r2 = rad * rad;
    for (let yy = Math.max(0, Math.floor(y - rad)); yy <= Math.min(P.H - 1, Math.ceil(y + rad)); yy++) {
      for (let xx = Math.max(0, Math.floor(x - rad)); xx <= Math.min(P.W - 1, Math.ceil(x + rad)); xx++) {
        if ((xx - x) ** 2 + (yy - y) ** 2 <= r2) P.brush[yy * P.W + xx] = v;
      }
    }
  }
  let paintQueued = false;
  function bindCanvas() {
    const cv = $('pickCanvas');
    cv.addEventListener('pointerdown', (e) => {
      if (!cur || !cur.pick || previewOn) return;
      const P = cur.pick; const p = toImage(e);
      if (tool === 'erase' || tool === 'restore') {
        cv.setPointerCapture(e.pointerId);
        P.history.push({ kind: 'brush', before: P.brush.slice() });
        if (P.history.length > 30) P.history.splice(P.history.findIndex((h) => h.kind === 'brush'), 1);
        stroke = true; paint(P, p); refresh(P); redraw();
      } else {
        stroke = { x: e.clientX, y: e.clientY, p };
      }
    });
    cv.addEventListener('pointermove', (e) => {
      if (stroke !== true || !cur || !cur.pick) return;
      paint(cur.pick, toImage(e));
      if (!paintQueued) { paintQueued = true; requestAnimationFrame(() => { paintQueued = false; if (cur && cur.pick) { refresh(cur.pick); redraw(); } }); }
    });
    const up = async (e) => {
      const s = stroke; stroke = null;
      if (!s || s === true || !cur || !cur.pick) return;
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 12) return;
      const job = { it: cur, p: s.p, label: tool === 'remove' ? 0 : 1 };
      // a tap while the AI is still busy waits its turn instead of being lost
      waitDot = { x: s.p[0], y: s.p[1], label: job.label }; redraw();
      queued.push(job);
      if (tapBusy) return;
      tapBusy = true;
      try {
        while (queued.length) { const j = queued.shift(); if (j.it === cur) await tap(j.p[0], j.p[1], j.label); }
      } finally { tapBusy = false; waitDot = null; redraw(); }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', () => { stroke = null; });
  }

  async function show(it) {
    if (!it || it.error) { $('pickStage').hidden = true; cur = null; return; }
    cur = it; anim = null;
    $('pickStage').hidden = false;
    const P = await prepare(it);
    if (cur !== it) return;
    $('pickName').textContent = it.file.name;
    $('pickStrength').value = Math.round((P.strength - 0.12) / 0.5 * 100);
    refresh(P);
    sizeCanvas();
    // get the AI ready at once, so the first tap answers straight away
    if (!P.emb) {
      embeddings(P).then(() => { if (cur && cur.pick === P) { busy(''); if (!P.objs.length) $('pickStatus').textContent = 'Ready. Tap what you want to keep.'; } })
        .catch((e) => { if (cur && cur.pick === P) { busy(''); FM.toast((e && e.message) || String(e), 'error'); } });
    }
  }

  function setTool(t) {
    tool = t;
    document.querySelectorAll('#pickTools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    $('pickCanvas').dataset.tool = t;
  }

  function bindStage() {
    $('pickTools').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !cur || !cur.pick) return;
      const P = cur.pick;
      if (b.dataset.tool) { setTool(b.dataset.tool); if (previewOn) { previewOn = false; $('pickPreview').classList.remove('on'); redraw(); } return; }
      if (b.id === 'pickUndo') {
        const h = P.history.pop(); if (!h) return;
        if (h.kind === 'obj') P.objs.pop(); else if (h.kind === 'del') P.objs.splice(h.i, 0, h.obj); else P.brush = h.before;
        anim = null; refresh(P); redraw();
      } else if (b.id === 'pickReset') {
        P.objs = []; P.brush = new Int8Array(P.W * P.H); P.history = []; anim = null; refresh(P); redraw();
      } else if (b.id === 'pickPreview') {
        previewOn = !previewOn; b.classList.toggle('on', previewOn); redraw();
      }
    });
    $('pickStrength').addEventListener('input', () => {
      if (!cur || !cur.pick) return;
      cur.pick.strength = 0.12 + Number($('pickStrength').value) / 100 * 0.5;
      refresh(cur.pick); redraw();
    });
    window.addEventListener('resize', () => { if (cur) sizeCanvas(); });
    bindCanvas();
  }

  // ------------------------------------------------------------------ the run
  function settings() {
    const format = val('format');
    let bg = val('bg');
    if (format === 'jpg' && bg === 'none') bg = 'white';
    return { bg, color: $('bgColor').value, format, edge: val('edge'), crop: $('cropSubject').checked };
  }

  function paintOpts() {
    $('bgColorRow').hidden = val('bg') !== 'color';
    $('jpgNote').hidden = !(val('format') === 'jpg' && val('bg') === 'none');
  }

  /** Subject box from the mask (alpha > 24), with a small margin. */
  function bbox(alpha, w, h) {
    let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (alpha[row + x] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) return null;
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.03);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /** Mask (and colours) of a photo someone tapped on, at the photo's full size. */
  function pickedMask(P, photo, data) {
    const w = photo.width; const h = photo.height;
    // alpha, scaled up smoothly
    const a = canvasOf(P.W, P.H); const ad = new ImageData(P.W, P.H);
    const tintC = canvasOf(P.W, P.H); const td = new ImageData(P.W, P.H);
    for (let p = 0; p < P.W * P.H; p++) {
      ad.data[p * 4 + 3] = P.alpha[p];
      const t = P.tint[p];
      if (t >= 0) { const F = P.objs[t].F; td.data[p * 4] = F[0]; td.data[p * 4 + 1] = F[1]; td.data[p * 4 + 2] = F[2]; td.data[p * 4 + 3] = 191; }
    }
    a.getContext('2d').putImageData(ad, 0, 0); tintC.getContext('2d').putImageData(td, 0, 0);
    const big = canvasOf(w, h); const bx = big.getContext('2d', { willReadFrequently: true });
    bx.imageSmoothingQuality = 'high';
    bx.drawImage(a, 0, 0, w, h); const A = bx.getImageData(0, 0, w, h).data;
    bx.clearRect(0, 0, w, h); bx.drawImage(tintC, 0, 0, w, h); const Tn = bx.getImageData(0, 0, w, h).data;
    const mask = new Uint8ClampedArray(w * h);
    for (let p = 0; p < w * h; p++) {
      mask[p] = A[p * 4 + 3];
      const ta = Tn[p * 4 + 3] / 255;
      if (ta > 0) for (let k = 0; k < 3; k++) data[p * 4 + k] = data[p * 4 + k] + (Tn[p * 4 + k] - data[p * 4 + k]) * ta;
    }
    return mask;
  }

  async function autoMask(it, photo, data, ui) {
    const { proc, model, T } = await autoModel((text, f) => ui.progress(f, 1, text));
    const w = photo.width; const h = photo.height;
    const { pixel_values } = await proc(new T.RawImage(data, w, h, 4).rgb());
    const res = await model({ pixel_values });
    // the model's mask (its own size, 0..1) scaled to the photo with a canvas
    const t = Object.values(res)[0]; const [mh, mw] = t.dims.slice(-2); const src = t.data;
    const mc = new OffscreenCanvas(mw, mh); const md = new ImageData(mw, mh);
    for (let p = 0; p < mw * mh; p++) md.data[p * 4 + 3] = Math.round(Math.min(1, Math.max(0, src[p])) * 255);
    mc.getContext('2d').putImageData(md, 0, 0);
    const big = new OffscreenCanvas(w, h); const bctx = big.getContext('2d'); bctx.imageSmoothingQuality = 'high'; bctx.drawImage(mc, 0, 0, w, h);
    const bd = bctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8ClampedArray(w * h);
    for (let p = 0; p < mask.length; p++) mask[p] = bd[p * 4 + 3];
    return mask;
  }

  async function run(items, ui) {
    const s = settings();
    ui.progress(0, 1, 'Starting…');
    const out = []; const skipped = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const picked = it.pick && it.pick.used;
      ui.progress(i, items.length, picked ? `Cutting out what you chose: ${it.file.name}` : `Finding the subject: ${it.file.name}`);
      await ui.yield();
      let photo;
      try { photo = await loadPhoto(it.file); } catch { skipped.push(it.file.name); continue; }
      const { width: w, height: h } = photo;
      const ctx = photo.getContext('2d', { willReadFrequently: true });
      const data = ctx.getImageData(0, 0, w, h);
      const mask = picked ? pickedMask(compose(it.pick), photo, data.data) : await autoMask(it, photo, data.data, ui);
      if (s.edge === 'sharp') for (let p = 0; p < mask.length; p++) mask[p] = mask[p] > 127 ? 255 : 0;
      for (let p = 0; p < mask.length; p++) data.data[p * 4 + 3] = mask[p];
      ctx.putImageData(data, 0, 0);

      const box = s.crop ? bbox(mask, w, h) : null;
      const r = box || { x: 0, y: 0, w, h };
      const outC = canvasOf(r.w, r.h);
      const octx = outC.getContext('2d');
      if (s.bg !== 'none') { octx.fillStyle = s.bg === 'white' ? '#ffffff' : s.color; octx.fillRect(0, 0, r.w, r.h); }
      octx.drawImage(photo, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      const type = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' }[s.format];
      const blob = await new Promise((ok) => outC.toBlob(ok, type, 0.92));
      const tk = Math.min(1, 96 / Math.max(r.w, r.h));
      const thumbC = canvasOf(Math.max(1, Math.round(r.w * tk)), Math.max(1, Math.round(r.h * tk)));
      thumbC.getContext('2d').drawImage(outC, 0, 0, thumbC.width, thumbC.height);
      out.push({
        name: FMKit.safeName(`${FMKit.baseOf(it.file.name)}-no-bg.${s.format}`), blob, type, folder: it.folder || '',
        thumb: thumbC.toDataURL('image/png'), url: URL.createObjectURL(blob), before: it.file,
      });
    }
    if (!out.length) throw new Error('These pictures could not be opened. Save them again as JPG or PNG, then try again.');
    FMKit.tellSkipped(skipped);
    ui.progress(1, 1);
    return out;
  }

  function preview(outputs, el) {
    el.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'rbg-grid' + (outputs.length === 1 ? ' one' : '');
    outputs.slice(0, 6).forEach((o) => {
      const fig = document.createElement('figure');
      fig.className = 'rbg-pair';
      const before = URL.createObjectURL(o.before);
      fig.innerHTML = `<div class="rbg-before"><img src="${before}" alt=""><span>Before</span></div><div class="rbg-after"><img src="${o.url}" alt=""><span>After</span></div>`;
      grid.appendChild(fig);
    });
    el.appendChild(grid);
  }

  kit = FMKit.init({
    key: 'removebg', accept: 'image', runLabel: 'Remove background', makes: 'image', busyTitle: 'Removing the background…',
    run, preview,
    zipName: () => 'no-background',
    doneTitle: (o) => (o.length === 1 ? 'Background removed' : `Background removed from ${o.length} photos`),
    itemButtons: (it) => `<button type="button" data-act="pick" title="Choose what to keep" aria-label="Choose what to keep" class="${cur === it ? 'on' : ''}">✂</button>`,
    onItemAction: (act, it) => { if (act === 'pick') { show(it); $('pickStage').scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
    onItems: (items) => {
      listItems = items;
      if (!items.includes(cur)) show(items.find((x) => !x.error && x.loaded) || null);
      markList();
    },
    estimate: async (items) => {
      paintOpts();
      const chosen = items.filter((x) => x.pick && x.pick.used).length;
      if (!chosen) return `${items.length} photo(s): the AI picks the main subject`;
      if (chosen === items.length) return `${items.length} photo(s), cut out as you chose`;
      return `${chosen} photo(s) as you chose, ${items.length - chosen} picked by the AI`;
    },
  });
  $('kitOpts').addEventListener('change', paintOpts);
  $('kitOpts').addEventListener('input', paintOpts);
  paintOpts();
  bindStage();
  setTool('keep');
  window.__removebg = { autoModel, pickModel, get cur() { return cur; } };
})();
