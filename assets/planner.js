/* Money Planner (money-planner.html): monthly income split into items, each item can be broken into parts
 * (any depth). Colour circle per level, click a colour or "Open" to go inside, path on top to go back.
 * Kept in localStorage (fm-planner-v1) on this device. Excel (ExcelJS via FM.excel) and PDF (print of #mpPrint). */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const T = (s) => (window.FMLang && FMLang.t ? FMLang.t(s) : s);
  const log = (k) => { try { window.FM && FM.log && FM.log(k); } catch { /* ignore */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const box = $('mp');
  if (!box) return;

  const KEY = 'fm-planner-v1';
  const AR = (document.documentElement.lang || '').startsWith('ar');
  const PAL = ['#2d6be9', '#f59624', '#12a38a', '#7b5cf0', '#e2558f', '#3c9a3c', '#c99400', '#1597c9', '#9a6b3f', '#e04848'];
  const LEFT = '#c3c8d2';
  let uid = 1;
  const nid = () => 'n' + Date.now().toString(36) + (uid++);
  const N = (name, amount, kids) => ({ id: nid(), name, amount: kids ? 0 : amount, kids: kids || [] });

  function sample() {
    const L = AR
      ? ['السكن', 'الإيجار', 'كهرباء ومياه', 'الأكل والبقالة', 'المواصلات', 'الفواتير والموبايل', 'الخروج والترفيه', 'التوفير', 'صندوق الطوارئ', 'هدف: عربية', 'الاستثمار', 'دهب', 'أسهم / ETF', 'كريبتو', 'صندوق عقاري']
      : ['Housing', 'Rent', 'Electricity and water', 'Food and groceries', 'Transport', 'Bills and phone', 'Fun and going out', 'Savings', 'Emergency fund', 'Goal: car', 'Investments', 'Gold', 'Stocks / ETF', 'Crypto', 'Real estate fund'];
    return {
      v: 1, cur: AR ? 'EGP' : 'AED', income: 15000,
      items: [
        N(L[0], 0, [N(L[1], 4000), N(L[2], 500)]),
        N(L[3], 2000), N(L[4], 1200), N(L[5], 500), N(L[6], 800),
        N(L[7], 0, [N(L[8], 1200), N(L[9], 800)]),
        N(L[10], 0, [N(L[11], 1000), N(L[12], 1200), N(L[13], 300), N(L[14], 500)]),
      ],
    };
  }

  let S;
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S || !Array.isArray(S.items)) S = sample();
  let path = []; // ids from the top down to the open item
  const undo = [];

  // ---------- numbers ----------
  const num = (v) => { const n = parseFloat(String(v).replace(/[,\s]/g, '')); return isFinite(n) && n > 0 ? n : 0; };
  const val = (n) => (n.kids.length ? n.kids.reduce((s, k) => s + val(k), 0) : num(n.amount));
  const money = (v) => (Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const pct = (a, b) => (b > 0 ? (a / b * 100) : 0);
  const pctTxt = (p) => (p >= 10 || p === 0 ? Math.round(p) : Math.round(p * 10) / 10) + '%';

  // ---------- colours: top items from the palette, parts are shades of their parent ----------
  function hexToHsl(h) {
    const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let hh = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60;
    }
    return [hh, s * 100, l * 100];
  }
  const hsl = (h, s, l) => `hsl(${Math.round((h + 360) % 360)} ${Math.round(s)}% ${Math.round(l)}%)`;
  function colorOf(list, i, parentColor) {
    const n = list[i];
    if (n.color) return n.color;
    if (!parentColor) return PAL[i % PAL.length];
    const [h, s, l] = parentColor.startsWith('#') ? hexToHsl(parentColor) : parentColor.match(/[\d.]+/g).map(Number);
    const k = list.length, t = k > 1 ? i / (k - 1) : 0.5;
    return hsl(h + (t - 0.5) * 36, Math.min(90, s + 4), 34 + t * 30 + (l - 50) * 0.2);
  }

  // ---------- where we are ----------
  function trail() {
    const out = []; let list = S.items, color = null;
    for (const id of path) {
      const i = list.findIndex((n) => n.id === id);
      if (i < 0) break;
      color = colorOf(list, i, color);
      out.push({ node: list[i], color });
      list = list[i].kids;
    }
    return out;
  }
  function here() {
    const t = trail();
    if (t.length !== path.length) path = t.map((x) => x.node.id);
    const last = t[t.length - 1];
    return { t, list: last ? last.node.kids : S.items, node: last ? last.node : null, color: last ? last.color : null };
  }

  // ---------- save / undo ----------
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(S));
        const d = new Date();
        $('mpSaved').textContent = `${T('Your plan is saved on this device only.')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${T('Use Save file to open it on another device.')}`;
      } catch { /* storage full or blocked */ }
    }, 250);
  }
  function snap() { undo.push(JSON.stringify(S)); if (undo.length > 60) undo.shift(); $('mpUndo').disabled = false; }
  function changed(full = true) { save(); if (full) render(); else update(); }

  // ---------- drawing ----------
  function arc(r, a0, a1) {
    const P = (a) => [120 + r * Math.sin(a), 120 - r * Math.cos(a)];
    const [x0, y0] = P(a0), [x1, y1] = P(a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  function slicesOf(h) {
    const sl = h.list.map((n, i) => ({ n, v: val(n), c: colorOf(h.list, i, h.color) }));
    const used = sl.reduce((s, x) => s + x.v, 0);
    const whole = h.node ? used : Math.max(num(S.income), used);
    if (!h.node && whole > used) sl.push({ left: true, v: whole - used, c: LEFT });
    return { sl, used, whole };
  }
  function donutSvg(h, hl) {
    const { sl, whole } = slicesOf(h);
    const title = h.node ? h.node.name : T('Monthly income');
    const items = sl.map((x) => ({ id: x.n ? x.n.id : null, name: x.left ? T('Left over') : x.n.name, v: x.v, c: x.c }));
    return chartSvg(S.chart || 'donut', items, whole, [money(h.node ? val(h.node) : num(S.income)), `${S.cur} · ${title.length > 22 ? title.slice(0, 21) + '…' : title}`], hl);
  }
  // ---------- charts: the user picks donut, pie, bars, columns or blocks; every shape opens its item ----------
  const CHARTS = [['donut', 'Donut'], ['pie', 'Pie'], ['bars', 'Bars'], ['columns', 'Columns'], ['treemap', 'Blocks']];
  const CH_ICON = {
    donut: '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="4"/>',
    pie: '<path d="M11 3.5a8.5 8.5 0 1 0 9.5 9.5H11z" fill="currentColor"/><path d="M13 1.5V11h9.5A9.5 9.5 0 0 0 13 1.5z" fill="currentColor" opacity=".55"/>',
    bars: '<rect x="3" y="4" width="17" height="4" rx="1" fill="currentColor"/><rect x="3" y="10" width="12" height="4" rx="1" fill="currentColor" opacity=".75"/><rect x="3" y="16" width="7" height="4" rx="1" fill="currentColor" opacity=".55"/>',
    columns: '<rect x="4" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="10" y="9" width="4" height="11" rx="1" fill="currentColor" opacity=".75"/><rect x="16" y="14" width="4" height="6" rx="1" fill="currentColor" opacity=".55"/>',
    treemap: '<rect x="3" y="3" width="10" height="18" rx="1.5" fill="currentColor"/><rect x="15" y="3" width="6" height="10" rx="1.5" fill="currentColor" opacity=".7"/><rect x="15" y="15" width="6" height="6" rx="1.5" fill="currentColor" opacity=".45"/>',
  };
  const chartPicker = (cur) => `<div class="mp-charts" role="group" aria-label="${esc(T('Chart type'))}">${CHARTS.map(([k, l]) => `<button type="button" data-chart="${k}" class="${k === cur ? 'on' : ''}" title="${esc(T(l))}" aria-label="${esc(T(l))}" aria-pressed="${k === cur}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">${CH_ICON[k]}</svg></button>`).join('')}</div>`;
  // items: [{id, name, v, c, over}] · whole: what 100 % is · ctr: [big number, line, line] · hl: id to highlight
  function chartSvg(type, items, whole, ctr, hl) {
    const live = items.filter((x) => x.v > 0);
    const W = whole || live.reduce((s, x) => s + x.v, 0) || 1;
    const cls = (x, k = '') => (x.id ? ` data-id="${x.id}" class="mp-sl ${k}${hl === x.id ? ' on' : ''}"` : (k ? ` class="${k}"` : ''));
    const tip = (x) => `<title>${esc(x.name)}: ${money(x.v)} (${pctTxt(x.v / W * 100)})${x.over ? ' · ' + esc(T('Over budget')) : ''}</title>`;
    const cut = (s, n) => (n < 2 ? '' : s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s);
    const txt = (x, y, s, sz, fill, anchor = 'middle', wt = 700) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-size="${sz}" font-weight="${wt}" fill="${fill}" class="mp-lbl">${esc(s)}</text>`;
    const red = (x) => (x.over ? ' stroke="#e04848" stroke-width="3"' : '');
    const ink = (c) => { if (c[0] === '#') { const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16); return 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#1f2937' : '#fff'; } const m = c.match(/[\d.]+/g); return m && +m[2] >= 60 ? '#1f2937' : '#fff'; };
    const middle = () => `<text x="120" y="${ctr.length > 2 ? 112 : 114}" text-anchor="middle" class="mp-c1" dir="ltr">${esc(ctr[0])}</text>` + ctr.slice(1).map((t, i) => `<text x="120" y="${(ctr.length > 2 ? 132 : 136) + i * 18}" text-anchor="middle" class="mp-c2">${esc(t)}</text>`).join('');
    const head = () => `<text x="120" y="17" text-anchor="middle" class="mp-c2 mp-head"><tspan class="mp-hb" dir="ltr">${esc(ctr[0])}</tspan> ${esc(ctr[1] || '')}</text>`;
    if (!live.length) return '<circle cx="120" cy="120" r="86" fill="none" stroke="#c3c8d2" stroke-width="34" stroke-dasharray="4 6"/>' + middle();
    let out = '';
    if (type === 'pie') {
      const cx = 120, cy = 132, r = 100;
      let a = 0;
      for (const x of live) {
        const b = a + (2 * Math.PI * x.v) / W, P = (t, rr = r) => [cx + rr * Math.sin(t), cy - rr * Math.cos(t)];
        const [x0, y0] = P(a), [x1, y1] = P(b);
        out += b - a >= 2 * Math.PI - 0.001
          ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</circle>`
          : `<path d="M${cx} ${cy}L${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z" fill="${x.c}" stroke="#fff" stroke-width="1.5"${cls(x, 'mp-shape')}>${tip(x)}</path>`;
        if (x.over && b - a < 2 * Math.PI - 0.001) out += `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" fill="none" stroke="#e04848" stroke-width="4" class="mp-lbl"/>`;
        if (b - a > 0.38) { const [lx, ly] = P((a + b) / 2, r * 0.64); out += txt(lx, ly + 4, pctTxt(x.v / W * 100), 12, ink(x.c)); }
        a = b;
      }
      return head() + out;
    }
    if (type === 'bars') {
      const n = live.length, top = 30, row = 206 / n, fs = Math.max(8, Math.min(11, row * 0.34)), th = Math.max(4, Math.min(18, row - fs - 7));
      const max = Math.max(...live.map((x) => x.v));
      live.forEach((x, i) => {
        const y0 = top + i * row, w = Math.max(2, (x.v / max) * 186);
        out += txt(6, y0 + fs, cut(x.name, 34), fs, 'currentColor', 'start', 600);
        out += `<rect x="6" y="${(y0 + fs + 3).toFixed(1)}" width="${w.toFixed(1)}" height="${th.toFixed(1)}" rx="3" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</rect>`;
        out += txt(6 + w + 4, y0 + fs + 3 + th / 2 + 3.5, pctTxt(x.v / W * 100), 10, 'currentColor', 'start');
      });
      return head() + out;
    }
    if (type === 'columns') {
      const n = live.length, slot = 228 / n, cw = Math.min(38, slot * 0.72), base = 212, max = Math.max(...live.map((x) => x.v));
      out += `<line x1="4" x2="236" y1="${base}" y2="${base}" stroke="currentColor" stroke-opacity=".25"/>`;
      live.forEach((x, i) => {
        const hh = Math.max(2, (x.v / max) * 160), xx = 6 + i * slot + (slot - cw) / 2;
        out += `<rect x="${xx.toFixed(1)}" y="${(base - hh).toFixed(1)}" width="${cw.toFixed(1)}" height="${hh.toFixed(1)}" rx="3" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</rect>`;
        out += txt(xx + cw / 2, base - hh - 4, pctTxt(x.v / W * 100), slot < 30 ? 8 : 10, 'currentColor');
        out += txt(xx + cw / 2, base + 13, cut(x.name, Math.floor(slot / 5.6)), 9, 'currentColor', 'middle', 600);
      });
      return head() + out;
    }
    if (type === 'treemap') {
      const rects = [];
      const split = (list, x, y, w, h) => {
        if (!list.length) return;
        if (list.length === 1) { rects.push([list[0], x, y, w, h]); return; }
        const tot = list.reduce((s, z) => s + z.v, 0);
        let s = 0, k = 0;
        while (k < list.length - 1 && s + list[k].v / 2 < tot / 2) { s += list[k].v; k++; }
        if (k === 0) { s = list[0].v; k = 1; }
        const f = s / tot;
        if (w >= h) { split(list.slice(0, k), x, y, w * f, h); split(list.slice(k), x + w * f, y, w * (1 - f), h); }
        else { split(list.slice(0, k), x, y, w, h * f); split(list.slice(k), x, y + h * f, w, h * (1 - f)); }
      };
      split([...live].sort((p, q) => q.v - p.v), 4, 28, 232, 208);
      for (const [x, rx, ry, rw, rh] of rects) {
        out += `<rect x="${(rx + 1).toFixed(1)}" y="${(ry + 1).toFixed(1)}" width="${Math.max(1, rw - 2).toFixed(1)}" height="${Math.max(1, rh - 2).toFixed(1)}" rx="4" fill="${x.c}"${red(x)}${cls(x, 'mp-shape')}>${tip(x)}</rect>`;
        if (rw > 34 && rh > 26) {
          out += txt(rx + 7, ry + 16, cut(x.name, Math.floor((rw - 10) / 5.6)), 10, ink(x.c), 'start', 600);
          out += txt(rx + 7, ry + 30, pctTxt(x.v / W * 100), 12, ink(x.c), 'start', 800);
        }
      }
      return head() + out;
    }
    // donut
    let a = 0;
    for (const x of live) {
      const b = a + (2 * Math.PI * x.v) / W, gap = live.length > 1 ? 0.012 : 0;
      out += b - a >= 2 * Math.PI - 0.001
        ? `<circle cx="120" cy="120" r="86" stroke="${x.c}" stroke-width="34" fill="none"${cls(x, 'mp-arc')}>${tip(x)}</circle>`
        : `<path d="${arc(86, a + gap, b - gap)}" stroke="${x.c}" stroke-width="34" fill="none"${cls(x, 'mp-arc')}>${tip(x)}</path>`;
      if (x.over) out += `<path d="${arc(108, a + gap, b - gap)}" stroke="#e04848" stroke-width="4" fill="none" stroke-linecap="round" class="mp-lbl"/>`;
      a = b;
    }
    return out + middle();
  }
  const hlChart = (svg, id) => svg.querySelectorAll('.mp-sl').forEach((s) => s.classList.toggle('on', !!id && s.dataset.id === id));

  function render(keepRows) {
    const h = here();
    $('mpIncome').value = S.income;
    $('mpCur').value = S.cur;
    // summary cards: always the top level
    const inc = num(S.income), top = S.items.map((n, i) => ({ n, v: val(n), c: colorOf(S.items, i, null) }));
    const used = top.reduce((s, x) => s + x.v, 0);
    $('mpCards').innerHTML = top.map((x) => `<button type="button" class="mp-card" data-open="${x.n.id}" style="--c:${x.c}"><span>${esc(x.n.name)}</span><b dir="ltr">${money(x.v)}</b><i>${pctTxt(pct(x.v, inc))} ${esc(T('of income'))}</i></button>`).join('')
      + `<div class="mp-card left${used > inc ? ' over' : ''}" style="--c:${used > inc ? '#e04848' : LEFT}"><span>${esc(T(used > inc ? 'Over your income' : 'Left over'))}</span><b dir="ltr">${money(Math.abs(inc - used))}</b><i>${pctTxt(pct(Math.abs(inc - used), inc))} ${esc(T('of income'))}</i></div>`;
    // path
    const crumbs = [`<button type="button" data-path="0">${esc(T('All income'))}</button>`]
      .concat(h.t.map((x, i) => `<span aria-hidden="true">›</span><button type="button" data-path="${i + 1}" style="--c:${x.color}">${esc(x.node.name)}</button>`));
    $('mpPath').innerHTML = crumbs.join('');
    $('mpPath').lastElementChild.classList.add('on');
    // rows (kept as they are after a rename, so a click on the next box is not lost)
    const { whole } = slicesOf(h);
    if (!keepRows) $('mpRows').innerHTML = h.list.length ? h.list.map((n, i) => {
      const v = val(n), c = colorOf(h.list, i, h.color), parts = n.kids.length;
      return `<div class="mp-row" data-id="${n.id}" style="--c:${c}">
        <label class="mp-sw" title="${esc(T('Change colour'))}"><input type="color" value="${/^#/.test(c) ? c : '#888888'}" data-k="color" aria-label="${esc(T('Change colour'))}"></label>
        <input type="text" class="mp-name" value="${esc(n.name)}" data-k="name" aria-label="${esc(T('Item name'))}">
        <input type="text" class="mp-amt" inputmode="decimal" dir="ltr" value="${parts ? money(v) : (n.amount || '')}" data-k="amount" aria-label="${esc(T('Amount'))}"${parts ? ` readonly title="${esc(T('Total of its parts'))}"` : ''}>
        <span class="mp-pct" dir="ltr">${pctTxt(pct(v, whole))}</span>
        <span class="mp-acts"><button type="button" class="mp-open" data-open="${n.id}">${parts ? `${parts} ${esc(T(parts === 1 ? 'part' : 'parts'))}` : esc(T('Break down'))} ›</button><button type="button" class="mp-del" data-del="${n.id}" aria-label="${esc(T('Delete'))}" title="${esc(T('Delete'))}">×</button></span>
      </div>`;
    }).join('') : `<p class="mp-empty">${esc(T(h.node ? 'Split this item into parts, for example gold, stocks and crypto.' : 'Add your first item.'))}</p>`;
    $('mpAdd').textContent = h.node ? `+ ${T('Add part')}` : `+ ${T('Add item')}`;
    update();
  }

  // light refresh while typing (keeps focus in the inputs)
  function update(hl) {
    const h = here();
    box.querySelectorAll('[data-chart]').forEach((x) => { const on = x.dataset.chart === (S.chart || 'donut'); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    $('mpDonut').innerHTML = donutSvg(h, hl);
    const { sl, used, whole } = slicesOf(h);
    box.querySelectorAll('.mp-row').forEach((r) => {
      const x = sl.find((s) => s.n && s.n.id === r.dataset.id);
      if (x) r.querySelector('.mp-pct').textContent = pctTxt(pct(x.v, whole));
    });
    const inc = num(S.income);
    const top = S.items.reduce((s, n) => s + val(n), 0);
    const chk = $('mpCheck');
    if (!h.node) {
      chk.className = 'mp-check ' + (top > inc ? 'bad' : top === inc ? 'ok' : '');
      chk.textContent = top > inc ? `${T('Planned more than your income by')} ${money(top - inc)} ${S.cur}`
        : top === inc ? T('Every bit of your income has a job.')
          : `${T('Left over')}: ${money(inc - top)} ${S.cur}`;
    } else {
      chk.className = 'mp-check';
      chk.textContent = `${h.node.name}: ${money(used)} ${S.cur} · ${pctTxt(pct(used, inc))} ${T('of income')}`;
    }
    box.querySelectorAll('.mp-card[data-open]').forEach((c) => {
      const n = S.items.find((x) => x.id === c.dataset.open);
      if (n) { c.querySelector('b').textContent = money(val(n)); c.querySelector('i').textContent = `${pctTxt(pct(val(n), inc))} ${T('of income')}`; }
    });
    const lc = box.querySelector('.mp-card.left');
    if (lc) {
      lc.classList.toggle('over', top > inc);
      lc.style.setProperty('--c', top > inc ? '#e04848' : LEFT);
      lc.querySelector('span').textContent = T(top > inc ? 'Over your income' : 'Left over');
      lc.querySelector('b').textContent = money(Math.abs(inc - top));
      lc.querySelector('i').textContent = `${pctTxt(pct(Math.abs(inc - top), inc))} ${T('of income')}`;
    }
  }

  function find(id, list = S.items) {
    for (const n of list) { if (n.id === id) return { n, list }; const f = find(id, n.kids); if (f) return f; }
    return null;
  }
  function open(id) {
    // the id may be a top card (from any level) or a row/slice of the current level
    const h = here();
    if (h.list.some((n) => n.id === id)) path.push(id);
    else if (S.items.some((n) => n.id === id)) path = [id];
    else return;
    render();
    log('mp-open');
    $('mpPath').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // ---------- events ----------
  box.addEventListener('focusin', (e) => { if (e.target.matches('.mp-row input, #mpIncome')) snap(); });
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'mpIncome') { S.income = t.value; return changed(false); }
    const row = t.closest('.mp-row'); if (!row) return;
    const f = find(row.dataset.id); if (!f) return;
    const k = t.dataset.k;
    if (k === 'name') { f.n.name = t.value; save(); update(); }
    else if (k === 'amount' && !f.n.kids.length) { f.n.amount = t.value; changed(false); }
    else if (k === 'color') { f.n.color = t.value; row.style.setProperty('--c', t.value); changed(false); }
  });
  box.addEventListener('change', (e) => {
    if (e.target.id === 'mpCur') { snap(); S.cur = e.target.value; changed(); }
    else if (e.target.matches('.mp-name')) render(true); // refresh path and cards with the new name, keep the rows
  });
  box.addEventListener('click', (e) => {
    const t = e.target.closest('button, .mp-sl');
    if (!t) return;
    if (t.dataset.chart) { S.chart = t.dataset.chart; save(); box.querySelectorAll('[data-chart]').forEach((x) => { x.classList.toggle('on', x === t); x.setAttribute('aria-pressed', x === t); }); update(); log('mp-chart-' + S.chart); return; }
    if (t.dataset.open) return open(t.dataset.open);
    if (t.classList.contains('mp-sl')) return open(t.dataset.id);
    if (t.dataset.path != null) { path = path.slice(0, +t.dataset.path); return render(); }
    if (t.dataset.del) {
      const f = find(t.dataset.del); if (!f) return;
      if (f.n.kids.length && !confirm(T('Delete this item and all its parts?'))) return;
      snap(); f.list.splice(f.list.indexOf(f.n), 1); log('mp-del'); return changed();
    }
  });
  box.addEventListener('mouseover', (e) => {
    const r = e.target.closest('.mp-row, .mp-sl');
    const id = r && (r.dataset.id);
    if (id !== box.dataset.hl) { box.dataset.hl = id || ''; hlChart($('mpDonut'), id); box.querySelectorAll('.mp-row').forEach((x) => x.classList.toggle('hl', x.dataset.id === id)); }
  });
  $('mpDonut').insertAdjacentHTML('beforebegin', chartPicker(S.chart || 'donut'));
  $('mpAdd').onclick = () => {
    snap();
    const h = here();
    const n = N(T(h.node ? 'New part' : 'New item'), 0);
    if (h.node && !h.node.kids.length) n.amount = h.node.amount; // first part takes the whole amount, total stays the same
    h.list.push(n);
    changed();
    const inp = box.querySelector(`.mp-row[data-id="${n.id}"] .mp-name`);
    if (inp) { inp.focus(); inp.select(); }
    log('mp-add');
  };
  $('mpUndo').disabled = true;
  $('mpUndo').onclick = () => { if (!undo.length) return; S = JSON.parse(undo.pop()); $('mpUndo').disabled = !undo.length; changed(); };
  $('mpReset').onclick = () => {
    if (!confirm(T('Start again with the example plan? Your current plan will be replaced.'))) return;
    snap(); const ch = S.chart; S = sample(); if (ch) S.chart = ch; path = []; changed();
  };

  // ---------- plan file: take the work to another device ----------
  $('mpSaveFile').onclick = () => { FM.savePlanFile('fmt-money-planner', S, T('Money plan')); log('mp-savefile'); };
  $('mpOpenFile').onclick = async () => {
    let d;
    try { d = await FM.openPlanFile('fmt-money-planner'); } catch { alert(T('This file is not a Money Planner file from this page.')); return; }
    if (!d) return;
    if (!(d && Array.isArray(d.items))) { alert(T('This file is not a Money Planner file from this page.')); return; }
    snap(); S = d; path = []; save(); render(); log('mp-openfile');
  };

  // ---------- Excel ----------
  function flat() {
    const out = [], inc = num(S.income);
    const walk = (list, depth, parentColor, parentVal) => list.forEach((n, i) => {
      const c = colorOf(list, i, parentColor), v = val(n);
      out.push({ n, depth, c, v, ofParent: pct(v, parentVal), ofIncome: pct(v, inc) });
      walk(n.kids, depth + 1, c, v);
    });
    walk(S.items, 0, null, Math.max(inc, S.items.reduce((s, n) => s + val(n), 0)));
    return out;
  }
  const toHex = (c) => {
    if (c.startsWith('#')) return c.slice(1).toUpperCase();
    const [h, s, l] = c.match(/[\d.]+/g).map(Number), a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const f = (k) => { const m = (k + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(m - 3, 9 - m, 1)))).toString(16).padStart(2, '0'); };
    return (f(0) + f(8) + f(4)).toUpperCase();
  };
  $('mpXlsx').onclick = async () => {
    try {
      const ExcelJS = await FM.excel();
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(T('Money plan'), { views: [{ rightToLeft: AR }] });
      const inc = num(S.income), top = S.items.reduce((s, n) => s + val(n), 0);
      ws.addRow(['', T('Monthly income'), inc, S.cur]).font = { bold: true };
      ws.addRow(['', T('Planned'), top, S.cur]);
      ws.addRow(['', T(top > inc ? 'Over your income' : 'Left over'), Math.abs(inc - top), S.cur]);
      for (const r of [1, 2, 3]) ws.getCell('C' + r).numFmt = '#,##0.00';
      ws.addRow([]);
      const hr = ws.addRow(['', T('Name'), T('Amount'), T('Share of its group'), T('Share of income')]);
      FM.styleHeaderRow(ws, hr.number);
      for (const r of flat()) {
        const row = ws.addRow(['', r.n.name, Math.round(r.v * 100) / 100, r.ofParent / 100, r.ofIncome / 100]);
        row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + toHex(r.c) } };
        row.getCell(2).alignment = { indent: r.depth * 2 };
        if (r.depth === 0) row.font = { bold: true };
        row.getCell(3).numFmt = '#,##0.00';
        row.getCell(4).numFmt = '0.0%'; row.getCell(5).numFmt = '0.0%';
      }
      ws.columns.forEach((col, i) => { col.width = [4, 34, 16, 18, 16][i]; });
      await FM.downloadWorkbook(wb, 'money-plan.xlsx');
      log('mp-xlsx');
    } catch (e) { FM.toast && FM.toast(e.message, 'error'); }
  };

  // ---------- PDF (print only the plan) ----------
  $('mpPdf').onclick = () => {
    const keep = path; path = [];
    const d = new Date();
    const rows = flat().map((r) => `<tr class="d${Math.min(r.depth, 3)}"><td><i style="background:${r.c}"></i><span style="padding-inline-start:${r.depth * 18}px">${esc(r.n.name)}</span></td><td dir="ltr">${money(r.v)}</td><td dir="ltr">${pctTxt(r.ofIncome)}</td></tr>`).join('');
    const inc = num(S.income), top = S.items.reduce((s, n) => s + val(n), 0);
    const p = document.createElement('div');
    p.id = 'mpPrint';
    p.dir = AR ? 'rtl' : 'ltr';
    p.innerHTML = `<h1>${esc(T('Money plan'))}</h1><p class="mpp-sub">${d.toLocaleDateString(AR ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} · ${esc(T('Monthly income'))}: <b dir="ltr">${money(inc)} ${esc(S.cur)}</b> · ${esc(T(top > inc ? 'Over your income' : 'Left over'))}: <b dir="ltr">${money(Math.abs(inc - top))}</b></p>
      <div class="mpp-top"><svg viewBox="0 0 240 240">${donutSvg(here())}</svg>
      <div class="mpp-cards">${S.items.map((n, i) => `<div style="--c:${colorOf(S.items, i, null)}"><span>${esc(n.name)}</span><b dir="ltr">${money(val(n))}</b><i>${pctTxt(pct(val(n), inc))}</i></div>`).join('')}</div></div>
      <table><thead><tr><th>${esc(T('Name'))}</th><th>${esc(T('Amount'))} (${esc(S.cur)})</th><th>${esc(T('Share of income'))}</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="mpp-foot">filemanagertoolkit.com/money-planner</p>`;
    path = keep;
    document.body.appendChild(p);
    document.documentElement.classList.add('mp-printing');
    const title = document.title; document.title = 'money-plan';
    const done = () => { p.remove(); document.documentElement.classList.remove('mp-printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    log('mp-pdf');
  };

  FM.fillCurrencies($('mpCur'), T);
  $('mpSaved').textContent = `${T('Your plan is saved on this device only.')} ${T('Use Save file to open it on another device.')}`;
  render();
})();
