/* Construction calculators: square footage, concrete, roof pitch, linear feet.
 * Feet and inches typed any way (12' 6", 12 6, 12.5, 6 1/2"), or metric. Several rooms / pours /
 * pieces in one calculation, Excel download and a link that brings the same numbers back. */
(() => {
  'use strict';
  const root = document.querySelector('[data-bc]');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const kind = root.dataset.bc;
  const FT = 0.3048, IN = 0.0254, FT2 = FT * FT, YD3 = 0.764554857984, FT3 = FT * FT * FT, ACRE = 4046.8564224;
  const log = (k) => { try { window.FM && FM.log && FM.log(k); } catch { /* ignore */ } };

  // ---------------------------------------------------------------- numbers and lengths
  const digits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/٫/g, '.').replace(/[’′‘`]/g, "'").replace(/[”″“]/g, '"').replace(/''/g, '"');
  // 6 · 6.5 · 6 1/2 · 6-1/2 · 1/2
  function num(s) {
    s = digits(s).trim().replace(/,(?=\d{3}\b)/g, '').replace(/,/g, '.');
    if (!s) return NaN;
    const m = s.match(/^(?:(\d*\.?\d+)(?:[\s-]+(\d+)\/(\d+))?|(\d+)\/(\d+))$/);
    if (!m) return NaN;
    if (m[4]) return +m[5] ? m[4] / m[5] : NaN;
    return +m[1] + (m[2] ? (+m[3] ? m[2] / m[3] : NaN) : 0);
  }
  const BASE = { ft: FT, in: IN, m: 1, cm: 0.01 };
  /** A length in metres, from what the person typed. base: what a bare number means. */
  function parseLen(raw, base) {
    let s = digits(raw).toLowerCase().trim();
    if (!s) return NaN;
    let m = s.match(/^(.+?)\s*(mm|cm|m|meters?|metres?)$/);
    if (m) return num(m[1]) * ({ mm: 0.001, cm: 0.01 }[m[2]] || 1);
    s = s.replace(/\s*(feet|foot|ft)\.?/g, "'").replace(/\s*(inches|inch|in)\.?(?=\s|$)/g, '"');
    m = s.match(/^([^'"]*)'\s*-?\s*([^'"]*?)\s*"?$/);
    if (m) {
      const f = m[1].trim() ? num(m[1]) : 0, i = m[2].trim() ? num(m[2]) : 0;
      return f * FT + i * IN;
    }
    m = s.match(/^([^'"]+)"$/);
    if (m) return num(m[1]) * IN;
    // "12 6" / "12-6" in a feet box = 12 ft 6 in (but "12 1/2" is twelve and a half)
    if (base === 'ft') {
      m = s.match(/^(\d+)[\s-]+(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)$/);
      if (m) return num(m[1]) * FT + num(m[2]) * IN;
    }
    return num(s) * BASE[base];
  }
  const fmt = (n, d = 2) => (isFinite(n) ? Number(n.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d }) : '–');
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  /** Metres shown the way a builder writes it: 14' 3 5/8" (to 1/16"), or 4.35 m. */
  function showLen(m, base) {
    if (!isFinite(m)) return '–';
    if (base === 'm') return `${fmt(m, 3)} m`;
    if (base === 'cm') return `${fmt(m * 100, 1)} cm`;
    let sixteenths = Math.round(Math.abs(m) / IN * 16);
    const feet = base === 'ft' ? Math.floor(sixteenths / 192) : 0;
    sixteenths -= feet * 192;
    const whole = Math.floor(sixteenths / 16), frac = sixteenths % 16;
    const g = frac ? gcd(frac, 16) : 1;
    const inch = `${whole || (!frac && !feet) ? whole : ''}${frac ? `${whole ? ' ' : ''}${frac / g}/${16 / g}` : ''}"`;
    if (base === 'ft') return feet ? `${feet}'${whole || frac ? ' ' + inch : ''}` : inch;
    return inch;
  }

  // ---------------------------------------------------------------- units
  let metric = document.documentElement.lang === 'ar';
  try { const v = localStorage.getItem('fm-bc-units'); if (v) metric = v === 'm'; } catch { /* private mode */ }
  const baseOf = (b) => (metric ? { ft: 'm', in: 'cm' }[b] || b : b);
  const PH = { ft: "12' 6\"", in: '4"', m: '3.8', cm: '10' };
  const areaU = () => (metric ? 'm²' : 'sq ft');

  // ---------------------------------------------------------------- calculators
  // Each field: [key, label, kind ('len' | 'num' | 'int'), base for len ('ft' | 'in'), default text]
  const CALC = {
    area: {
      rowName: 'Room',
      types: {
        rect: { label: 'Rectangle', f: [['l', 'Length', 'len', 'ft', "12'"], ['w', 'Width', 'len', 'ft', "10'"]], a: (v) => v.l * v.w },
        lshape: { label: 'L-shape', f: [['l', 'Overall length', 'len', 'ft'], ['w', 'Overall width', 'len', 'ft'], ['cl', 'Missing corner length', 'len', 'ft'], ['cw', 'Missing corner width', 'len', 'ft']], a: (v) => v.l * v.w - v.cl * v.cw },
        tri: { label: 'Triangle (3 sides)', f: [['a', 'Side A', 'len', 'ft'], ['b', 'Side B', 'len', 'ft'], ['c', 'Side C', 'len', 'ft']], a: (v) => { const s = (v.a + v.b + v.c) / 2; const q = s * (s - v.a) * (s - v.b) * (s - v.c); return q >= 0 ? Math.sqrt(q) : NaN; } },
        circle: { label: 'Circle', f: [['d', 'Diameter', 'len', 'ft']], a: (v) => Math.PI * v.d * v.d / 4 },
        half: { label: 'Half circle', f: [['d', 'Diameter', 'len', 'ft']], a: (v) => Math.PI * v.d * v.d / 8 },
        trap: { label: 'Trapezoid', f: [['a', 'Top side', 'len', 'ft'], ['b', 'Bottom side', 'len', 'ft'], ['h', 'Height', 'len', 'ft']], a: (v) => (v.a + v.b) / 2 * v.h },
      },
      sign: true,
      show: (x) => `${fmt(metric ? x : x / FT2)} ${areaU()}`,
    },
    concrete: {
      rowName: 'Pour',
      types: {
        slab: { label: 'Slab, footing or wall', f: [['l', 'Length', 'len', 'ft', "10'"], ['w', 'Width', 'len', 'ft', "10'"], ['d', 'Thickness', 'len', 'in', '4"']], a: (v) => v.l * v.w * v.d },
        tube: { label: 'Round column or post hole', f: [['d', 'Diameter', 'len', 'in'], ['h', 'Depth or height', 'len', 'ft']], a: (v) => Math.PI * v.d * v.d / 4 * v.h },
        round: { label: 'Round slab', f: [['d', 'Diameter', 'len', 'ft'], ['t', 'Thickness', 'len', 'in']], a: (v) => Math.PI * v.d * v.d / 4 * v.t },
        stairs: { label: 'Stairs', f: [['n', 'Steps', 'int', '', '3'], ['r', 'Rise per step', 'len', 'in', '7"'], ['g', 'Run per step', 'len', 'in', '11"'], ['w', 'Stair width', 'len', 'ft', "4'"], ['p', 'Top landing depth (0 if none)', 'len', 'ft', '0']],
          a: (v) => v.w * v.r * v.g * v.n * (v.n + 1) / 2 + v.w * (v.p || 0) * v.n * v.r },
      },
      show: (x) => (metric ? `${fmt(x, 3)} m³` : `${fmt(x / YD3, 2)} yd³`),
    },
    linear: {
      rowName: 'Piece',
      types: { piece: { label: 'Piece', f: [['l', 'Length', 'len', 'ft', "6'"]], a: (v) => v.l } },
      show: (x) => showLen(x, baseOf('ft')),
    },
    board: {
      rowName: 'Board',
      types: { board: { label: 'Board', f: [['t', 'Thickness (in)', 'num', '', '2'], ['w', 'Width (in)', 'num', '', '6'], ['l', 'Length', 'len', 'ft', "8'"]], a: (v) => v.t * v.w * (v.l / FT) / 12 } },
      show: (x) => `${fmt(x, 2)} BF`,
    },
  };

  // ---------------------------------------------------------------- state
  let rows = [];
  let nextId = 1;
  const def = () => CALC[kind === 'linear' ? linMode() === 'board' ? 'board' : 'linear' : kind];
  function newRow(type) {
    const c = def();
    type = type || Object.keys(c.types)[0];
    const t = {};
    for (const [k, , kd, b, d] of c.types[type].f) t[k] = d !== undefined ? (kd === 'len' && metric ? showLen(parseLen(d, b), baseOf(b)).replace(/ (m|cm)$/, '') : d) : '';
    return { id: nextId++, name: '', type, t, qty: '1', sign: '+' };
  }
  function valOf(row) {
    const c = def(), ty = c.types[row.type];
    if (!ty) return { v: NaN, bad: true };
    const v = {};
    let bad = false;
    for (const [k, , kd, b] of ty.f) {
      const raw = row.t[k];
      if (kd === 'len') v[k] = parseLen(raw, baseOf(b));
      else v[k] = num(raw);
      if ((raw === '' || raw === undefined) && k === 'p') v[k] = 0;
      if (!isFinite(v[k]) || v[k] < 0) bad = true;
    }
    const q = num(row.qty === '' ? '1' : row.qty);
    const one = bad ? NaN : ty.a(v);
    return { v, one, total: one * (isFinite(q) ? q : NaN), bad: bad || !isFinite(one) };
  }
  const settingVal = (id, fallback = NaN) => { const el = $(id); if (!el) return fallback; const n = num(el.value); return el.value.trim() === '' ? fallback : n; };
  const linMode = () => (document.querySelector('input[name="bcLinMode"]:checked') || {}).value || 'pieces';

  // ---------------------------------------------------------------- rows UI
  const box = $('bcRows');
  function renderRows() {
    if (!box) return;
    const c = def();
    box.innerHTML = rows.map((r, i) => {
      const ty = c.types[r.type];
      const types = Object.keys(c.types);
      const fields = ty.f.map(([k, label, kd, b]) => `<label class="bc-f"><span>${esc(T(label))}${kd === 'len' ? ` <small translate="no">(${baseOf(b)})</small>` : ''}</span>
        <input type="text" data-k="${k}" value="${esc(r.t[k] ?? '')}" inputmode="${kd === 'len' ? 'text' : 'decimal'}" dir="ltr" autocomplete="off" spellcheck="false" placeholder="${kd === 'len' ? esc(PH[baseOf(b)]) : ''}"></label>`).join('');
      return `<div class="bc-row" data-id="${r.id}">
        <div class="bc-row-head">
          <input type="text" class="bc-name" data-k="name" value="${esc(r.name)}" placeholder="${esc(T(c.rowName))} ${i + 1}" aria-label="${esc(T('Name'))}" dir="auto">
          ${types.length > 1 ? `<select data-k="type" aria-label="${esc(T('Shape'))}">${types.map((t) => `<option value="${t}"${t === r.type ? ' selected' : ''}>${esc(T(c.types[t].label))}</option>`).join('')}</select>` : ''}
          ${c.sign ? `<select data-k="sign" aria-label="${esc(T('Add or cut out'))}"><option value="+"${r.sign === '+' ? ' selected' : ''}>${esc(T('Add'))}</option><option value="-"${r.sign === '-' ? ' selected' : ''}>${esc(T('Cut out'))}</option></select>` : ''}
          <button type="button" class="icon-btn danger" data-act="del" title="${esc(T('Remove'))}" aria-label="${esc(T('Remove'))}">✕</button>
        </div>
        <div class="bc-fields">${fields}
          <label class="bc-f bc-qty"><span>${esc(T('Quantity'))}</span><input type="text" data-k="qty" value="${esc(r.qty)}" inputmode="numeric" dir="ltr" autocomplete="off"></label>
          <output class="bc-row-out" aria-live="polite"></output>
        </div>
      </div>`;
    }).join('');
    update();
  }
  if (box) {
    box.addEventListener('input', (e) => {
      const el = e.target, rowEl = el.closest('.bc-row');
      if (!rowEl || el.tagName === 'SELECT') return;
      const r = rows.find((x) => x.id === +rowEl.dataset.id);
      const k = el.dataset.k;
      if (k === 'name') r.name = el.value; else if (k === 'qty') r.qty = el.value; else r.t[k] = el.value;
      update();
    });
    box.addEventListener('change', (e) => {
      const el = e.target, rowEl = el.closest('.bc-row');
      if (!rowEl || el.tagName !== 'SELECT') return;
      const r = rows.find((x) => x.id === +rowEl.dataset.id);
      if (el.dataset.k === 'type') { const n = newRow(el.value); r.type = n.type; r.t = n.t; renderRows(); }
      if (el.dataset.k === 'sign') { r.sign = el.value; update(); }
    });
    box.addEventListener('click', (e) => {
      if (e.target.dataset.act !== 'del') return;
      const id = +e.target.closest('.bc-row').dataset.id;
      rows = rows.filter((x) => x.id !== id);
      if (!rows.length) rows.push(newRow());
      renderRows();
    });
  }
  $('bcAdd') && ($('bcAdd').onclick = () => { rows.push(newRow()); renderRows(); box.lastElementChild.querySelector('input:not(.bc-name)')?.focus(); log('bc-add-' + kind); });
  $('bcAddL') && ($('bcAddL').onclick = () => { rows.push(newRow('lshape')); renderRows(); });

  // ---------------------------------------------------------------- results
  const out = $('bcOut');
  const item = (label, value, copy, strong = false) => `<div class="bc-res${strong ? ' main' : ''}"><span>${esc(T(label))}</span><b dir="ltr" translate="no" data-copy="${esc(String(copy ?? '').replace(/,/g, ''))}">${esc(value)}</b></div>`;
  const note = (html, cls = '') => `<p class="bc-note ${cls}">${html}</p>`;
  let lastExport = null;

  function rowTotals() {
    const c = def();
    let sum = 0, bad = 0;
    box && box.querySelectorAll('.bc-row').forEach((el) => {
      const r = rows.find((x) => x.id === +el.dataset.id);
      const res = valOf(r);
      const o = el.querySelector('.bc-row-out');
      const empty = Object.values(r.t).every((x) => String(x).trim() === '' || String(x).trim() === '0');
      el.classList.toggle('bad', res.bad && !empty);
      o.textContent = res.bad ? (empty ? '' : T('Check the numbers')) : `${r.sign === '-' ? '−' : '='} ${c.show(res.total)}`;
      if (!res.bad) sum += (r.sign === '-' ? -1 : 1) * res.total; else if (!empty) bad++;
    });
    return { sum, bad };
  }

  function update() {
    if (!out) return;
    const fn = { area: outArea, concrete: outConcrete, roof: outRoof, linear: outLinear }[kind];
    out.innerHTML = fn();
    saveHash();
  }

  function outArea() {
    const { sum } = rowTotals();
    const w = settingVal('bcWaste', 0) / 100 || 0;
    const ft2 = sum / FT2, withW = sum * (1 + w);
    const per = settingVal('bcBox'), price = settingVal('bcPrice');
    let html = `<div class="bc-res-grid">
      ${item('Total area', `${fmt(metric ? sum : ft2)} ${areaU()}`, metric ? sum : ft2, true)}
      ${metric ? item('In square feet', `${fmt(ft2)} sq ft`, ft2) : item('In square meters', `${fmt(sum)} m²`, sum)}
      ${item('In square yards', `${fmt(sum / 0.83612736)} sq yd`, sum / 0.83612736)}
      ${item('In acres', `${fmt(sum / ACRE, 4)} ac`, sum / ACRE)}
      ${w ? item(`With ${fmt(w * 100, 1)}% extra for waste`, `${fmt(metric ? withW : withW / FT2)} ${areaU()}`, metric ? withW : withW / FT2, true) : ''}
      ${isFinite(per) && per > 0 ? item('Boxes or bundles to buy', `${Math.ceil((metric ? withW : withW / FT2) / per - 1e-9)}`, Math.ceil((metric ? withW : withW / FT2) / per - 1e-9), true) : ''}
      ${isFinite(price) && price > 0 ? item('Cost', fmt((metric ? withW : withW / FT2) * price), ((metric ? withW : withW / FT2) * price).toFixed(2)) : ''}
    </div>`;
    if (sum < 0) html += note(T('The cut-outs are bigger than the areas. Check the Add / Cut out choice on each row.'), 'warn');
    lastExport = { sheet: 'Square footage', rows: exportRows(), sum: [['Total area', metric ? sum : ft2, areaU()], ['With waste', metric ? withW : withW / FT2, areaU()], ['Square meters', sum, 'm²'], ['Square feet', ft2, 'sq ft'], ['Acres', sum / ACRE, 'ac']] };
    return html;
  }

  function outConcrete() {
    const { sum } = rowTotals();
    const w = (isFinite(settingVal('bcWaste')) ? settingVal('bcWaste') : 10) / 100;
    const v = sum * (1 + w);
    const step = metric ? 0.25 : 0.25 * YD3;
    const order = Math.ceil(v / step - 1e-9) * step;
    const bagSizes = metric ? [20, 25, 40] : [40, 60, 80];
    const bagM3 = (s) => (metric ? s * 0.000468 : { 40: 0.30, 60: 0.45, 80: 0.60 }[s] * FT3);
    const chosen = +(document.querySelector('input[name="bcBag"]:checked') || {}).value || bagSizes[bagSizes.length - 1];
    const bags = (s) => Math.ceil(v / bagM3(s) - 1e-9);
    const pYd = settingVal('bcPrice'), pBag = settingVal('bcBagPrice');
    const yd = v / YD3, orderShown = metric ? order : order / YD3;
    let html = `<div class="bc-res-grid">
      ${item('Concrete needed', metric ? `${fmt(sum, 3)} m³` : `${fmt(sum / YD3, 2)} yd³`, metric ? sum.toFixed(3) : (sum / YD3).toFixed(2))}
      ${item(`With ${fmt(w * 100, 1)}% extra`, metric ? `${fmt(v, 3)} m³` : `${fmt(yd, 2)} yd³`, metric ? v.toFixed(3) : yd.toFixed(2))}
      ${item('Order from the plant', metric ? `${fmt(order, 2)} m³` : `${fmt(orderShown, 2)} yd³`, orderShown.toFixed(2), true)}
      ${item(`${chosen} ${metric ? 'kg' : 'lb'} bags`, `${bags(chosen)}`, bags(chosen), true)}
      ${metric ? item('In cubic yards', `${fmt(yd, 2)} yd³`, yd.toFixed(2)) : item('In cubic meters', `${fmt(v, 3)} m³`, v.toFixed(3))}
      ${metric ? '' : item('In cubic feet', `${fmt(v / FT3, 1)} ft³`, (v / FT3).toFixed(1))}
      ${isFinite(pYd) && pYd > 0 ? item('Ready-mix cost', fmt(orderShown * pYd), (orderShown * pYd).toFixed(2)) : ''}
      ${isFinite(pBag) && pBag > 0 ? item('Bags cost', fmt(bags(chosen) * pBag), (bags(chosen) * pBag).toFixed(2)) : ''}
    </div>
    <p class="bc-bags">${bagSizes.map((s) => `<span><b dir="ltr" translate="no">${bags(s)}</b> × ${s} ${metric ? 'kg' : 'lb'}</span>`).join('')}</p>`;
    if (sum > 0) {
      if (yd < 1) html += note(`<b>${esc(T('Under 1 cubic yard: bags are usually cheaper.'))}</b> ${esc(T('Many plants have a minimum order or charge a short-load fee for small trucks. Call and ask before you order.'))}`, 'tip');
      else if (bags(chosen) > 40) html += note(`<b>${esc(T('Order a truck.'))}</b> ${esc(T('Mixing this many bags by hand takes hours, and concrete poured in batches can crack where the batches meet.'))}`, 'tip');
      if (w < 0.05) html += note(esc(T('Less than 5% extra is risky. Running short means a second delivery and a cold joint. 10% is the usual safety margin.')), 'warn');
    }
    lastExport = { sheet: 'Concrete', rows: exportRows(), sum: [['Concrete needed', metric ? sum : sum / YD3, metric ? 'm³' : 'yd³'], ['With waste', metric ? v : yd, metric ? 'm³' : 'yd³'], ['Order (rounded up)', orderShown, metric ? 'm³' : 'yd³'], ...bagSizes.map((s) => [`${s} ${metric ? 'kg' : 'lb'} bags`, bags(s), 'bags'])] };
    return html;
  }

  // ---------------- roof
  function pitchRatio() {
    const mode = (document.querySelector('input[name="bcPitchMode"]:checked') || {}).value || 'pitch';
    if (mode === 'angle') { const a = settingVal('bcAngle'); return a > 0 && a < 90 ? Math.tan(a * Math.PI / 180) : NaN; }
    if (mode === 'rr') { const r = parseLen($('bcRise').value, baseOf('in')), u = parseLen($('bcRun').value, baseOf('in')); return u > 0 ? r / u : NaN; }
    const typed = digits($('bcPitch').value).trim().match(/^(\d*\.?\d+)\s*[/:]\s*(\d*\.?\d+)$/); // 6/12 or 6:12 typed whole
    if (typed) return +typed[2] ? typed[1] / typed[2] : NaN;
    const p = settingVal('bcPitch'); return p >= 0 ? p / 12 : NaN;
  }
  function outRoof() {
    const p = pitchRatio();
    const type = (document.querySelector('input[name="bcRoofType"]:checked') || {}).value || 'gable';
    const W = parseLen($('bcSpan').value, baseOf('ft')), L = parseLen($('bcLen').value, baseOf('ft'));
    const ohRaw = $('bcOh').value.trim(), oh = ohRaw ? parseLen(ohRaw, baseOf('in')) : 0;
    const w = (isFinite(settingVal('bcWaste')) ? settingVal('bcWaste') : 10) / 100, bps = settingVal('bcBps', 3) || 3;
    if (!isFinite(p)) return note(esc(T('Type the pitch to see the results.')), 'tip');
    const ang = Math.atan(p) * 180 / Math.PI, mult = Math.sqrt(1 + p * p);
    let html = `<div class="bc-res-grid">
      ${item('Pitch', `${fmt(p * 12, 2)}/12`, (p * 12).toFixed(2), true)}
      ${item('Angle', `${fmt(ang, 1)}°`, ang.toFixed(1), true)}
      ${item('Slope', `${fmt(p * 100, 1)}%`, (p * 100).toFixed(1))}
      ${item('Rafter multiplier', fmt(mult, 4), mult.toFixed(4))}`;
    let sum = [['Pitch', p * 12, '/12'], ['Angle', ang, '°'], ['Multiplier', mult, '']];
    if (W > 0) {
      const run = type === 'shed' ? W : W / 2, rise = run * p, raft = run * mult, ohS = (isFinite(oh) ? oh : 0) * mult;
      html += item('Roof rise (wall top to ridge)', showLen(rise, baseOf('ft')), (metric ? rise : rise / FT).toFixed(3))
        + item('Rafter length, no overhang (wall to ridge)', showLen(raft, baseOf('ft')), (metric ? raft : raft / FT).toFixed(3), true)
        + item('Overhang measured along the rafter', showLen(ohS, baseOf('ft')), (metric ? ohS : ohS / FT).toFixed(3))
        + item('Rafter length with overhang', showLen(raft + ohS, baseOf('ft')), (metric ? raft + ohS : (raft + ohS) / FT).toFixed(3), true)
        + (type === 'hip' ? item('Hip rafter length, no overhang', showLen(run * Math.sqrt(2 + p * p), baseOf('ft')), (run * Math.sqrt(2 + p * p) / (metric ? 1 : FT)).toFixed(3)) : '');
      sum.push(['Rise', metric ? rise : rise / FT, metric ? 'm' : 'ft'], ['Rafter, no overhang', metric ? raft : raft / FT, metric ? 'm' : 'ft'], ['Rafter with overhang', metric ? raft + ohS : (raft + ohS) / FT, metric ? 'm' : 'ft']);
      if (L > 0) {
        const o = isFinite(oh) ? oh : 0;
        const area = (L + 2 * o) * (W + 2 * o) * mult, ft2 = area / FT2, sq = ft2 / 100;
        const bundles = Math.ceil(sq * (1 + w) * bps - 1e-9);
        html += item('Roof area, with overhangs', metric ? `${fmt(area)} m²` : `${fmt(ft2)} sq ft`, (metric ? area : ft2).toFixed(1), true)
          + item('Roofing squares (100 sq ft)', fmt(sq, 2), sq.toFixed(2))
          + item(`Squares with ${fmt(w * 100, 1)}% waste`, fmt(sq * (1 + w), 2), (sq * (1 + w)).toFixed(2))
          + item(`Shingle bundles (${fmt(bps, 1)} per square)`, `${bundles}`, bundles, true);
        sum.push(['Roof area', metric ? area : ft2, metric ? 'm²' : 'sq ft'], ['Squares', sq, ''], ['Bundles', bundles, '']);
      }
    }
    html += '</div>';
    if (!(W > 0)) html += note(esc(T('Add the building width to get the rafter length, and the length to get the roof area and shingles.')), 'tip');
    if (p * 12 < 2) html += note(esc(T('Under 2/12, shingles are not allowed by most makers. Low-slope roofs need membrane roofing.')), 'warn');
    else if (p * 12 < 4) html += note(esc(T('Between 2/12 and 4/12, shingles need a double layer of underlayment. Check the shingle maker’s rules.')), 'warn');
    lastExport = { sheet: 'Roof', rows: [], sum };
    return html;
  }

  // ---------------- linear feet
  function outLinear() {
    const mode = linMode();
    const stock = parseLen($('bcStock').value, baseOf('ft'));
    const kerfRaw = $('bcKerf') ? $('bcKerf').value.trim() : '';
    const kerf = kerfRaw ? parseLen(kerfRaw, baseOf('in')) : 0;
    const pBoard = settingVal('bcBoardPrice'), pLin = settingVal('bcLinPrice');
    if (mode === 'board') {
      const { sum } = rowTotals();
      const price = settingVal('bcBfPrice');
      lastExport = { sheet: 'Board feet', rows: exportRows(), sum: [['Board feet', sum, 'BF']] };
      return `<div class="bc-res-grid">${item('Board feet', `${fmt(sum, 2)} BF`, sum.toFixed(2), true)}${item('In cubic meters', `${fmt(sum * 0.00235974, 4)} m³`, (sum * 0.00235974).toFixed(4))}${isFinite(price) && price > 0 ? item('Cost', fmt(sum * price), (sum * price).toFixed(2)) : ''}</div>`
        + note(esc(T('Board feet use the nominal size: a 2×6 counts as 2" × 6", even though it measures 1½" × 5½".')), 'tip');
    }
    if (mode === 'area') {
      const a = settingVal('bcArea'), bw = parseLen($('bcBw').value, baseOf('in')), gap = $('bcGap').value.trim() ? parseLen($('bcGap').value, baseOf('in')) : 0;
      const w = (isFinite(settingVal('bcWaste')) ? settingVal('bcWaste') : 10) / 100;
      if (!(a > 0) || !(bw > 0)) { lastExport = null; return note(esc(T('Type the area and the board width.')), 'tip'); }
      const areaM2 = metric ? a : a * FT2;
      const lin = areaM2 / (bw + (gap || 0)) * (1 + w);
      const boards = stock > 0 ? Math.ceil(lin / stock - 1e-9) : NaN;
      lastExport = { sheet: 'Linear feet', rows: [], sum: [['Linear feet', lin / FT, 'ft'], ['Linear meters', lin, 'm'], ['Boards', boards, '']] };
      return `<div class="bc-res-grid">${item('Linear feet', `${fmt(lin / FT, 1)} ft`, (lin / FT).toFixed(1), true)}${item('Linear meters', `${fmt(lin, 2)} m`, lin.toFixed(2))}
        ${isFinite(boards) ? item(`Boards of ${showLen(stock, baseOf('ft'))}`, `${boards}`, boards, true) : ''}
        ${isFinite(pLin) && pLin > 0 ? item('Cost', fmt((metric ? lin : lin / FT) * pLin), ((metric ? lin : lin / FT) * pLin).toFixed(2)) : ''}
        ${isFinite(pBoard) && pBoard > 0 && isFinite(boards) ? item('Cost by the board', fmt(boards * pBoard), (boards * pBoard).toFixed(2)) : ''}</div>`;
    }
    // pieces: total length, then a cut list on stock boards (longest piece first, into the first board it fits)
    const { sum } = rowTotals();
    const pieces = [];
    for (const r of rows) {
      const res = valOf(r);
      if (res.bad) continue;
      const q = Math.round(num(r.qty === '' ? '1' : r.qty));
      for (let i = 0; i < q && pieces.length < 2000; i++) pieces.push({ len: res.one, name: r.name || `${T('Piece')} ${rows.indexOf(r) + 1}` });
    }
    let html = `<div class="bc-res-grid">${item('Total length', metric ? `${fmt(sum, 2)} m` : `${fmt(sum / FT, 2)} ft`, (metric ? sum : sum / FT).toFixed(2), true)}
      ${metric ? item('In feet', `${fmt(sum / FT, 2)} ft`, (sum / FT).toFixed(2)) : item('In meters', `${fmt(sum, 2)} m`, sum.toFixed(2))}`;
    const plan = [];
    let tooLong = 0;
    if (stock > 0) {
      pieces.sort((a, b) => b.len - a.len);
      for (const pc of pieces) {
        if (pc.len > stock + 1e-6) { tooLong++; continue; }
        let b = plan.find((x) => x.left + 1e-6 >= pc.len + (x.cuts.length ? kerf : 0));
        if (!b) { b = { cuts: [], left: stock }; plan.push(b); }
        b.left -= pc.len + (b.cuts.length ? kerf : 0);
        b.cuts.push(pc);
      }
      const waste = plan.reduce((s, b) => s + Math.max(0, b.left), 0);
      html += item(`Boards of ${showLen(stock, baseOf('ft'))} to buy`, `${plan.length}`, plan.length, true)
        + item('Left over (offcuts)', showLen(waste, baseOf('ft')), (metric ? waste : waste / FT).toFixed(2));
      if (isFinite(pBoard) && pBoard > 0) html += item('Cost', fmt(plan.length * pBoard), (plan.length * pBoard).toFixed(2));
    }
    if (isFinite(pLin) && pLin > 0) html += item('Cost by the foot', fmt((metric ? sum : sum / FT) * pLin), ((metric ? sum : sum / FT) * pLin).toFixed(2));
    html += '</div>';
    if (tooLong) html += note(esc(T('Some pieces are longer than the board. Choose a longer board, or join two boards.')), 'warn');
    if (plan.length) {
      html += `<details class="bc-plan" open><summary>${esc(T('Cut list: what to cut from each board'))}</summary><ol>${plan.slice(0, 200).map((b) =>
        `<li><span dir="ltr" translate="no">${b.cuts.map((c) => showLen(c.len, baseOf('ft'))).join(' + ')}</span> <small>· ${esc(T('left over'))} <span dir="ltr" translate="no">${showLen(Math.max(0, b.left), baseOf('ft'))}</span></small></li>`).join('')}</ol></details>`;
    }
    lastExport = { sheet: 'Cut list', rows: exportRows(), sum: [['Total length', metric ? sum : sum / FT, metric ? 'm' : 'ft'], ['Boards', plan.length, '']], plan };
    return html;
  }

  // ---------------------------------------------------------------- Excel, link
  function exportRows() {
    const c = def();
    return rows.map((r, i) => {
      const res = valOf(r), ty = c.types[r.type];
      return { name: r.name || `${T(c.rowName)} ${i + 1}`, shape: T(ty.label), sign: r.sign, dims: ty.f.map(([k, label]) => `${T(label)}: ${r.t[k] ?? ''}`).join(' · '), qty: r.qty || '1', total: res.bad ? '' : c.show(res.total) };
    });
  }
  $('bcXlsx') && ($('bcXlsx').onclick = async () => {
    if (!lastExport) return;
    try {
      const ExcelJS = await FM.excel();
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(T(lastExport.sheet));
      if (lastExport.rows.length) {
        ws.addRow([T('Name'), T('Shape'), T('Dimensions'), T('Quantity'), T('Result')]);
        FM.styleHeaderRow(ws, 1);
        for (const r of lastExport.rows) ws.addRow([r.name + (r.sign === '-' ? ` (${T('Cut out')})` : ''), r.shape, r.dims, r.qty, r.total]);
        ws.addRow([]);
      }
      const head = ws.addRow([T('Result'), T('Value'), T('Unit')]);
      head.eachCell((cell) => { cell.font = { bold: true }; });
      for (const [l, v, u] of lastExport.sum) ws.addRow([T(l), isFinite(v) ? +(+v).toFixed(4) : '', u]);
      if (lastExport.plan && lastExport.plan.length) {
        ws.addRow([]);
        ws.addRow([T('Board'), T('Cuts'), T('Left over')]).eachCell((cell) => { cell.font = { bold: true }; });
        lastExport.plan.forEach((b, i) => ws.addRow([i + 1, b.cuts.map((x) => showLen(x.len, baseOf('ft'))).join(' + '), showLen(Math.max(0, b.left), baseOf('ft'))]));
      }
      ws.addRow([]);
      ws.addRow([location.href]);
      ws.columns.forEach((col, i) => { col.width = [28, 26, 60, 10, 18][i] || 16; });
      await FM.downloadWorkbook(wb, `${kind}-calculation.xlsx`);
      log('bc-xlsx-' + kind);
    } catch (e) { FM.toast && FM.toast(e.message, 'error'); }
  });
  function stateObj() {
    const s = { u: metric ? 'm' : 'i', r: rows.map((r) => [r.name, r.type, r.t, r.qty, r.sign]), s: {} };
    root.querySelectorAll('[data-save]').forEach((el) => {
      if (el.type === 'radio') { if (el.checked) s.s[el.name] = el.value; } else s.s[el.id] = el.value;
    });
    return s;
  }
  let hashTimer = 0;
  function saveHash() {
    clearTimeout(hashTimer);
    hashTimer = setTimeout(() => { try { history.replaceState(null, '', '#c=' + encodeURIComponent(JSON.stringify(stateObj()))); } catch { /* ignore */ } }, 400);
  }
  function loadHash() {
    const m = location.hash.match(/^#c=(.+)$/);
    if (!m) return false;
    try {
      const s = JSON.parse(decodeURIComponent(m[1]));
      metric = s.u === 'm';
      for (const [k, v] of Object.entries(s.s || {})) {
        const el = $(k);
        if (el) el.value = v;
        else root.querySelectorAll(`input[type=radio][name="${k}"]`).forEach((r) => { r.checked = r.value === v; });
      }
      // radios are saved by their value under the group name
      root.querySelectorAll('input[type=radio][data-save]').forEach((r) => { if (s.s[r.name] !== undefined) r.checked = r.value === s.s[r.name]; });
      rows = (s.r || []).map(([name, type, t, qty, sign]) => ({ id: nextId++, name, type, t, qty, sign }));
      return true;
    } catch { return false; }
  }
  $('bcLink') && ($('bcLink').onclick = async () => {
    saveHash();
    await new Promise((r) => setTimeout(r, 450));
    try { await navigator.clipboard.writeText(location.href); FM.toast && FM.toast(T('Link copied. Anyone who opens it sees these numbers.'), 'success'); } catch { FM.toast && FM.toast(location.href); }
    log('bc-link-' + kind);
  });
  $('bcReset') && ($('bcReset').onclick = () => { history.replaceState(null, '', location.pathname); location.reload(); });

  // ---------------------------------------------------------------- unit switch and settings
  function convertField(el, from, to) {
    const v = el.value.trim();
    if (!v) return;
    const m = parseLen(v, from);
    if (isFinite(m)) el.value = showLen(m, to).replace(/ (m|cm)$/, '');
  }
  function applyUnits(prev) {
    root.querySelectorAll('.bc-u').forEach((el) => { el.textContent = el.dataset[metric ? 'm' : 'i']; });
    root.querySelectorAll('.bc-t').forEach((el) => { el.textContent = T(el.dataset[metric ? 'm' : 'i']); });
    root.querySelectorAll('input[data-len]').forEach((el) => {
      const b = el.dataset.len;
      if (prev !== undefined && prev !== metric) convertField(el, prev ? { ft: 'm', in: 'cm' }[b] : b, baseOf(b));
      el.placeholder = PH[baseOf(b)];
    });
    if (prev !== undefined && prev !== metric) {
      const c = def();
      for (const r of rows) for (const [k, , kd, b] of c.types[r.type].f) {
        if (kd !== 'len' || !String(r.t[k]).trim()) continue;
        const m = parseLen(r.t[k], prev ? { ft: 'm', in: 'cm' }[b] : b);
        if (isFinite(m)) r.t[k] = showLen(m, baseOf(b)).replace(/ (m|cm)$/, '');
      }
      // plain numbers that are per area, volume or length: change them with the units
      const F = { area: FT2, areaPrice: 1 / FT2, volPrice: 1 / YD3, lenPrice: 1 / FT };
      root.querySelectorAll('input[data-conv]').forEach((el) => {
        const n = num(el.value), f = F[el.dataset.conv];
        if (!el.value.trim() || !isFinite(n)) return;
        el.value = String(+(prev ? n / f : n * f).toFixed(el.dataset.conv === 'area' ? 2 : 2));
      });
    }
    root.querySelectorAll('[data-bags]').forEach((el) => { el.hidden = el.dataset.bags !== (metric ? 'm' : 'i'); });
    const bag = document.querySelector(`input[name="bcBag"][data-sys="${metric ? 'm' : 'i'}"]:checked`) || document.querySelector(`input[name="bcBag"][data-sys="${metric ? 'm' : 'i'}"][data-def]`);
    if (bag) bag.checked = true;
    const u = root.querySelector(`input[name="bcUnits"][value="${metric ? 'm' : 'i'}"]`);
    if (u) u.checked = true;
  }
  root.addEventListener('change', (e) => {
    if (e.target.name === 'bcUnits') {
      const prev = metric;
      metric = e.target.value === 'm';
      try { localStorage.setItem('fm-bc-units', metric ? 'm' : 'i'); } catch { /* ignore */ }
      applyUnits(prev);
      renderRows();
      if (!box) update();
      log('bc-units-' + (metric ? 'm' : 'i'));
      return;
    }
    if (e.target.name === 'bcLinMode') { showLinMode(); rows = [newRow()]; renderRows(); update(); return; }
    if (e.target.name === 'bcPitchMode') showPitchMode();
    if (!e.target.closest('.bc-row')) update();
  });
  root.addEventListener('input', (e) => { if (!e.target.closest('.bc-row')) update(); });
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-set]');
    if (!chip) return;
    const el = $(chip.dataset.set);
    el.value = (metric ? chip.dataset.valM : chip.dataset.valI) ?? chip.dataset.val;
    update();
  });
  function showLinMode() {
    const m = linMode();
    root.querySelectorAll('[data-lin]').forEach((el) => { el.hidden = !el.dataset.lin.split(' ').includes(m); });
  }
  function showPitchMode() {
    const m = (document.querySelector('input[name="bcPitchMode"]:checked') || {}).value || 'pitch';
    root.querySelectorAll('[data-pm]').forEach((el) => { el.hidden = el.dataset.pm !== m; });
  }

  // ---------------------------------------------------------------- measure the pitch with the phone
  const meas = $('bcMeasure');
  if (meas && 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches) {
    meas.hidden = false;
    let live = NaN, on = false;
    const onOri = (e) => {
      if (e.beta === null) return;
      const b = e.beta * Math.PI / 180, g = (e.gamma || 0) * Math.PI / 180;
      live = Math.acos(Math.min(1, Math.abs(Math.cos(b) * Math.cos(g)))) * 180 / Math.PI;
      $('bcMeasureVal').textContent = `${fmt(live, 1)}° · ${fmt(Math.tan(live * Math.PI / 180) * 12, 1)}/12`;
    };
    $('bcMeasureBtn').onclick = async () => {
      if (on) return;
      try { if (typeof DeviceOrientationEvent.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') return; } catch { return; }
      window.addEventListener('deviceorientation', onOri);
      on = true;
      $('bcMeasureLive').hidden = false;
      log('bc-measure');
    };
    $('bcMeasureUse').onclick = () => {
      if (!isFinite(live)) return;
      const r = root.querySelector('input[name="bcPitchMode"][value="angle"]');
      r.checked = true; showPitchMode();
      $('bcAngle').value = (Math.round(live * 2) / 2).toString();
      update();
    };
  }

  // ---------------------------------------------------------------- start
  const restored = loadHash();
  if (!restored && box) rows = kind === 'area' ? [newRow()] : [newRow()];
  if (restored && box && !rows.length) rows = [newRow()];
  applyUnits();
  if (kind === 'linear') showLinMode();
  if (kind === 'roof') showPitchMode();
  if (box) renderRows(); else update();
  window.__bc = { parseLen, showLen, num, rows: () => rows, update };
})();
