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

  let S; // loaded at the end, once every helper it needs is ready
  let path = []; // ids from the top down to the open item
  const undo = [];

  // ---------- numbers ----------
  const num = (v) => { const n = parseFloat(String(v).replace(/[,\s]/g, '')); return isFinite(n) && n > 0 ? n : 0; };
  // an item kept in the home currency counts at the rate (see Two currencies)
  const leafV = (n) => (n.home && S.home && S.home.on && num(S.home.rate) ? num(n.amount) / num(S.home.rate) : num(n.amount));
  const val = (n) => (n.kids.length ? n.kids.reduce((s, k) => s + val(k), 0) : leafV(n));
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

  function homeCard() {
    if (!twoOn()) return '';
    const s = leafList().filter((l) => l.n.home).reduce((a, l) => a + num(l.n.amount), 0);
    return s ? `<button type="button" class="mp-card home" data-tab="two" style="--c:#1597c9"><span>${esc(T('Sent home'))}</span><b dir="ltr">${money(s)} ${esc(hcur())}</b><i dir="ltr">= ${money(s / rate())} ${esc(S.cur)}</i></button>` : '';
  }
  function render(keepRows) {
    const h = here();
    box.classList.toggle('two', twoOn());
    $('mpIncome').value = S.income;
    $('mpCur').value = S.cur;
    // summary cards: always the top level
    const inc = num(S.income), top = S.items.map((n, i) => ({ n, v: val(n), c: colorOf(S.items, i, null) }));
    const used = top.reduce((s, x) => s + x.v, 0);
    $('mpCards').innerHTML = top.map((x) => `<button type="button" class="mp-card" data-open="${x.n.id}" style="--c:${x.c}"><span>${esc(x.n.name)}</span><b dir="ltr">${money(x.v)}</b><i>${pctTxt(pct(x.v, inc))} ${esc(T('of income'))}</i></button>`).join('')
      + homeCard()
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
        <span class="mp-amtw"><input type="text" class="mp-amt" inputmode="decimal" dir="ltr" value="${parts ? money(v) : (n.amount || '')}" data-k="amount" aria-label="${esc(T('Amount'))}"${parts ? ` readonly title="${esc(T('Total of its parts'))}"` : ''}>${!parts && twoOn() ? `<button type="button" class="mp-hc${n.home ? ' on' : ''}" data-hc="${n.id}" title="${esc(T('Switch the currency of this amount'))}">${esc(n.home ? hcur() : S.cur)}</button>` : ''}</span>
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
    const hcd = box.querySelector('.mp-card.home');
    if (hcd) { const s = leafList().filter((l) => l.n.home).reduce((a, l) => a + num(l.n.amount), 0); hcd.querySelector('b').textContent = `${money(s)} ${hcur()}`; hcd.querySelector('i').textContent = `= ${money(s / rate())} ${S.cur}`; }
    renderMore();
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

  // =====================================================================================
  // More than a plan: track each month, two currencies, goals, debts, safety net, jamiya,
  // wealth and zakat. Everything stays in this browser like the plan itself.
  // =====================================================================================
  const AD = (s) => String(s == null ? '' : s).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/٫/g, '.').replace(/٬/g, ',');
  const pad2 = (n) => String(n).padStart(2, '0');
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  const ym = (iso) => String(iso || '').slice(0, 7);
  const addM = (m, k) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + k, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
  const mDiff = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
  const LOC = AR ? 'ar-EG-u-nu-latn' : 'en-GB';
  const MON = (m) => { if (!/^\d{4}-\d{2}/.test(m || '')) return ''; const [y, mm] = m.split('-').map(Number); return new Date(y, mm - 1, 1).toLocaleDateString(LOC, { month: 'short', year: 'numeric' }); };
  const MONL = (m) => { const [y, mm] = m.split('-').map(Number); return new Date(y, mm - 1, 1).toLocaleDateString(LOC, { month: 'long', year: 'numeric' }); };
  const MNAME = (k) => new Date(2026, k - 1, 1).toLocaleDateString(LOC, { month: 'long' });
  const r2 = (v) => Math.round(v * 100) / 100;
  const rate = () => num(S.home && S.home.rate) || 1;
  const twoOn = () => !!(S.home && S.home.on && num(S.home.rate));
  const hcur = () => (S.home && S.home.cur) || 'EGP';

  function norm(o) {
    o.home = Object.assign({ on: false, cur: o.cur === 'EGP' ? 'USD' : 'EGP', rate: '' }, o.home || {});
    for (const k of ['tx', 'goals', 'debts', 'yearly', 'jam']) if (!Array.isArray(o[k])) o[k] = [];
    if (!o.rules || typeof o.rules !== 'object') o.rules = {};
    o.emerg = Object.assign({ saved: '', months: 6, ess: null, monthly: '' }, o.emerg || {});
    o.debt = Object.assign({ extra: '', way: 'avalanche' }, o.debt || {});
    o.wealth = Object.assign({ gold: '', silver: '', basis: 'gold', assets: [], liab: [] }, o.wealth || {});
    if (!o.nw || typeof o.nw !== 'object') o.nw = {};
    if (!/^\d{4}-\d{2}$/.test(o.month || '')) o.month = todayIso().slice(0, 7);
    if (!o.tab) o.tab = 'track';
    return o;
  }

  // ---------- templates ----------
  function template(k) {
    const L = (en, ar) => (AR ? ar : en);
    const H = (n) => { n.home = true; return n; };
    if (k === '503020') {
      return { v: 1, cur: (S && S.cur) || (AR ? 'EGP' : 'USD'), income: 10000, items: [
        N(L('Needs (50%)', 'الضروريات (50%)'), 0, [N(L('Rent', 'الإيجار'), 3000), N(L('Food and groceries', 'الأكل والبقالة'), 1200), N(L('Transport', 'المواصلات'), 500), N(L('Bills and phone', 'الفواتير والموبايل'), 300)]),
        N(L('Wants (30%)', 'الرغبات (30%)'), 0, [N(L('Eating out and fun', 'الخروج والمطاعم'), 1200), N(L('Shopping', 'التسوق'), 1000), N(L('Subscriptions', 'الاشتراكات'), 300), N(L('Travel', 'السفر'), 500)]),
        N(L('Savings and debt (20%)', 'التوفير والديون (20%)'), 0, [N(L('Emergency fund', 'صندوق الطوارئ'), 1000), N(L('Investments', 'الاستثمار'), 600), N(L('Extra debt payment', 'سداد ديون زيادة'), 400)]),
      ] };
    }
    if (k === 'expat') {
      return { v: 1, cur: 'AED', income: 20000, home: { on: true, cur: 'EGP', rate: '13' }, items: [
        N(L('Living here', 'المعيشة هنا'), 0, [N(L('Rent', 'الإيجار'), 6000), N(L('Food and groceries', 'الأكل والبقالة'), 2500), N(L('Transport', 'المواصلات'), 1200), N(L('Bills and phone', 'الفواتير والموبايل'), 600), N(L('School', 'المدرسة'), 1500)]),
        N(L('Family at home', 'الأهل في البلد'), 0, [H(N(L('Family monthly money', 'مصروف البيت'), 20000)), H(N(L('Parents', 'الوالدين'), 5000))]),
        N(L('Savings', 'التوفير'), 0, [N(L('Emergency fund', 'صندوق الطوارئ'), 1500), N(L('Goal: flat at home', 'هدف: شقة في البلد'), 2000)]),
        N(L('Fun and going out', 'الخروج والترفيه'), 700),
      ] };
    }
    if (k === 'home') {
      return { v: 1, cur: 'EGP', income: 25000, items: [
        N(L('Housing', 'السكن'), 0, [N(L('Rent', 'الإيجار'), 6000), N(L('Electricity, water and gas', 'كهرباء ومياه وغاز'), 900)]),
        N(L('Food and groceries', 'الأكل والبقالة'), 7000), N(L('Transport', 'المواصلات'), 2000), N(L('Children\'s school', 'مدارس الأولاد'), 3000),
        N(L('Bills and internet', 'الفواتير والإنترنت'), 800), N(L('Health', 'الصحة والعلاج'), 700),
        N(L('Savings', 'التوفير'), 0, [N(L('Emergency fund', 'صندوق الطوارئ'), 1500), N(L('Gold', 'دهب'), 1500)]),
      ] };
    }
    if (k === 'abroad') {
      return { v: 1, cur: 'EUR', income: 3000, items: [
        N(L('Rent', 'الإيجار'), 1100), N(L('Food and groceries', 'الأكل والبقالة'), 400), N(L('Transport', 'المواصلات'), 90),
        N(L('Bills, phone and internet', 'الفواتير والموبايل والإنترنت'), 150), N(L('Insurance', 'التأمين'), 120), N(L('Fun and going out', 'الخروج والترفيه'), 250),
        N(L('Savings', 'التوفير'), 0, [N(L('Emergency fund', 'صندوق الطوارئ'), 300), N(L('Investments', 'الاستثمار'), 200)]), N(L('Trip home', 'زيارة البلد'), 150),
      ] };
    }
    return sample();
  }

  // ---------- items as categories ----------
  function leafList() {
    const out = [];
    S.items.forEach((t, i) => { const c = colorOf(S.items, i, null); const walk = (n) => { if (!n.kids.length) out.push({ id: n.id, name: n.name, top: t, c, n }); n.kids.forEach(walk); }; walk(t); });
    return out;
  }
  const leavesOf = (n) => (n.kids.length ? n.kids.flatMap(leavesOf) : [n]);
  function catOptions(cur, withSpecial = true) {
    let h = `<option value="">${esc(T('Not sorted'))}</option>`;
    S.items.forEach((t) => {
      if (!t.kids.length) { h += `<option value="${t.id}"${cur === t.id ? ' selected' : ''}>${esc(t.name)}</option>`; return; }
      h += `<optgroup label="${esc(t.name)}">` + leavesOf(t).map((k) => `<option value="${k.id}"${cur === k.id ? ' selected' : ''}>${esc(k.name)}</option>`).join('') + '</optgroup>';
    });
    if (withSpecial) h += `<option value="_in"${cur === '_in' ? ' selected' : ''}>${esc(T('Money in'))}</option><option value="_skip"${cur === '_skip' ? ' selected' : ''}>${esc(T('Not spending (between my accounts)'))}</option>`;
    return h;
  }

  // ---------- sorting payments into the plan ----------
  const STOP = /^(pos|purchase|card|debit|credit|payment|visa|mastercard|mc|apple|pay|google|txn|trx|ref|no|transfer|online|intl|international|local|fee|charges?|ecom|retail|sale|شراء|بطاقة|عملية|دفع|سداد|مشتريات|من|إلى|الى)$/;
  function merchantKey(desc) {
    const w = AD(desc).toLowerCase().replace(/[^a-z؀-ۿ\s&]/g, ' ').split(/\s+/).filter((x) => x.length > 1 && !STOP.test(x));
    return w.slice(0, 2).join(' ');
  }
  const KW = [
    ['home', /western union|moneygram|al ?ansari|lulu exchange|uae exchange|al fardan|\bwise\b|remit|instapay|تحويل|صراف/i],
    ['rent', /\brent\b|ejari|landlord|mortgage|service charge|إيجار|ايجار/i],
    ['eat', /talabat|deliveroo|careem food|noon food|zomato|uber ?eats|doordash|just ?eat|mcdonald|kfc|starbucks|costa|tim hortons|restaurant|cafe|coffee|pizza|burger|shawarma|cinema|\bvox\b|reel|movie|cineplex|bowling|سينما|مطعم|كافيه|قهوة/i],
    ['food', /carrefour|lulu|spinneys|waitrose|choithram|panda|danube|othaim|tamimi|hyper|supermarket|grocer|kazyon|kheir zaman|seoudi|gourmet|aldi|lidl|tesco|sainsbury|asda|morrisons|walmart|costco|kroger|rewe|edeka|bakery|butcher|ماركت|بقالة|كارفور|سوبر|خضار|فاكهة/i],
    ['transport', /uber|careem|lyft|bolt|taxi|metro|\brta\b|salik|\bnol\b|enoc|adnoc|eppco|emarat|petrol|fuel|parking|swvl|indrive|train|rail|bahn|\btfl\b|sncf|renfe|\bbus\b|بنزين|وقود|مواصلات|مترو|تاكسي|موقف/i],
    ['subs', /netflix|spotify|shahid|\bosn\b|disney|youtube|apple\.com|icloud|google (one|storage|play)|prime video|anghami|chatgpt|openai|adobe|microsoft 365|اشتراك/i],
    ['power', /dewa|sewa|addc|aadc|fewa|electric|water|\bgas\b|كهرباء|مياه|غاز/i],
    ['phone', /etisalat|\be&|\bdu\b|\bstc\b|mobily|zain|ooredoo|vodafone|orange|\bwe\b|telecom|internet|broadband|verizon|at&t|t-mobile|\bee\b|\bo2\b|اتصالات|فودافون|انترنت|إنترنت/i],
    ['bills', /\bbill\b|فاتورة/i],
    ['health', /pharmacy|aster|boots|clinic|hospital|dental|medical|doctor|صيدلية|مستشفى|عيادة|دكتور|تحاليل/i],
    ['school', /school|university|college|tuition|nursery|course|udemy|coursera|مدرس|مدرسة|جامعة|حضانة|كورس/i],
    ['gold', /\bgold\b|jewel|malabar|joyalukkas|ذهب|دهب|مجوهرات|صاغة/i],
    ['shop', /amazon|\bnoon\b|namshi|ikea|h&m|zara|shein|centrepoint|max fashion|\bmall\b|temu|aliexpress|ebay|ملابس|مول/i],
  ];
  const KIND = {
    home: /home|family|parents|send|أهل|عيلة|الأهل|والد|تحويل|البلد/i, rent: /rent|housing|إيجار|ايجار|سكن/i, eat: /\beat|restaurant|going out|\bfun\b|takeaway|wants|خروج|ترفيه|مطاعم|رغبات/i,
    food: /food|grocer|supermarket|أكل|بقال|طعام/i, transport: /transport|fuel|taxi|مواصلات|عربية|بنزين/i, subs: /subscri|streaming|اشتراك/i,
    bills: /bill|utilit|فواتير|فاتورة/i, power: /electric|water|utilit|كهرباء|مياه/i, phone: /phone|mobile|internet|موبايل|إنترنت|انترنت/i, health: /health|medic|doctor|health insur|صحة|علاج|دكتور|تأمين/i,
    school: /school|educat|tuition|study|مدرس|تعليم|دراس/i, gold: /gold|دهب|ذهب/i, shop: /shop|clothes|تسوق|ملابس|مشتريات/i,
  };
  const CHAIN = { power: ['bills'], phone: ['bills'], eat: ['food'], subs: ['eat', 'bills'], shop: ['eat'], food: ['eat'], gold: ['shop'] };
  function matchKind(k) {
    const L = leafList();
    if (k === 'home') {
      const h = L.find((l) => l.n.home && /family|parents|send|أهل|والد|عيلة/i.test(l.name)) || L.find((l) => /family|parents|أهل|والد|عيلة/i.test(l.name)) || L.find((l) => l.n.home);
      if (h) return h.id;
    }
    const re = KIND[k]; if (!re) return '';
    const SAVE = /sav|invest|goal|emergenc|توفير|ادخار|استثمار|هدف|طوارئ/i;
    const ok = (l) => k === 'gold' || !SAVE.test(l.top.name + ' ' + l.name);
    const leaf = L.find((l) => ok(l) && re.test(l.name)); if (leaf) return leaf.id;
    const top = L.find((l) => ok(l) && re.test(l.top.name)); return top ? top.id : '';
  }
  function guessCat(desc) {
    const key = merchantKey(desc);
    const r = key && S.rules[key];
    if (r && (r[0] === '_' || find(r))) return r;
    for (const [kind, re] of KW) {
      if (!re.test(desc)) continue;
      for (const k of [kind, ...(CHAIN[kind] || [])]) { const hit = matchKind(k); if (hit) return hit; }
      return '';
    }
    return '';
  }
  function learn(tx) {
    const key = merchantKey(tx.desc); if (!key || !tx.cat) return 0;
    S.rules[key] = tx.cat;
    let k = 0;
    for (const x of S.tx) if (x !== tx && !x.cat && merchantKey(x.desc) === key) { x.cat = tx.cat; k++; }
    return k;
  }

  // ---------- month numbers ----------
  function spentMap(m) {
    const map = new Map(); let un = 0, inn = 0, all = 0;
    for (const x of S.tx) {
      if (ym(x.d) !== m) continue;
      const a = num(x.amt);
      if (x.cat === '_in') { inn += a; continue; }
      if (x.cat === '_skip') continue;
      all += a;
      if (!x.cat || !find(x.cat)) { un += a; continue; }
      map.set(x.cat, (map.get(x.cat) || 0) + a);
    }
    return { map, un, inn, all };
  }
  const spentOf = (n, map) => n.kids.reduce((s, k) => s + spentOf(k, map), 0) + (map.get(n.id) || 0);
  function recurring() {
    const g = new Map();
    for (const x of S.tx) {
      if (x.cat === '_in' || x.cat === '_skip') continue;
      const k = merchantKey(x.desc); if (!k) continue;
      if (!g.has(k)) g.set(k, { name: x.desc, ms: new Map() });
      const e = g.get(k); e.ms.set(ym(x.d), (e.ms.get(ym(x.d)) || 0) + num(x.amt)); e.name = x.desc;
    }
    const out = [];
    for (const [k, e] of g) {
      if (e.ms.size < 2) continue;
      const a = [...e.ms.values()], mx = Math.max(...a), mn = Math.min(...a);
      if (mx <= 0 || (mx - mn) / mx > 0.2) continue;
      out.push({ k, name: e.name, avg: a.reduce((s, v) => s + v, 0) / a.length, n: e.ms.size });
    }
    return out.sort((p, q) => q.avg - p.avg).slice(0, 12);
  }

  // ---------- small drawing helpers ----------
  const kpi = (label, value, cls = '', sub = '') => `<span class="${cls}">${esc(label)}<b dir="ltr">${value}</b>${sub ? `<i>${sub}</i>` : ''}</span>`;
  const bar = (p, c) => `<span class="mp-bar"><b style="width:${Math.max(0, Math.min(100, p)).toFixed(1)}%;background:${c}"></b></span>`;
  const inp = (b, v, extra = '') => `<input type="text" inputmode="decimal" dir="ltr" data-b="${b}" value="${esc(v == null ? '' : v)}"${extra}>`;
  const txt = (b, v, extra = '') => `<input type="text" data-b="${b}" value="${esc(v == null ? '' : v)}"${extra}>`;
  const del = (act, id) => `<button type="button" class="mp-x" data-act="${act}" data-id="${id}" aria-label="${esc(T('Delete'))}" title="${esc(T('Delete'))}">×</button>`;
  const btn = (act, label, cls = 'btn ghost', extra = '') => `<button type="button" class="${cls}" data-act="${act}"${extra}>${esc(T(label))}</button>`;
  function lineSvg(series, labels, { h = 170, fmt = money } = {}) {
    // series: [{v:[...], c, dash, name, kind:'line'|'bar'}]
    const W = 640, H = h, L = 58, R = 30, Tp = 10, B = 24;
    const all = series.flatMap((s) => s.v).filter((v) => isFinite(v));
    const raw = Math.max(1, ...all) * 1.05, p10 = 10 ** Math.floor(Math.log10(raw)), mx = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * p10).find((v) => v >= raw), n = labels.length;
    const X = (i) => L + (n > 1 ? i * (W - L - R) / (n - 1) : (W - L - R) / 2), Y = (v) => Tp + (H - Tp - B) * (1 - v / mx);
    let s = '';
    for (let k = 0; k <= 4; k++) { const v = mx * k / 4, y = Y(v); s += `<line x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="pp-cf-grid"/><text x="${L - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="pp-cf-ax">${esc(fmt(v))}</text>`; }
    const step = Math.max(1, Math.ceil(n / 12));
    labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) s += `<text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="pp-cf-ax">${esc(l)}</text>`; });
    for (const se of series) {
      if (se.kind === 'bar') {
        const bw = Math.min(34, (W - L - R) / Math.max(1, n) * 0.55);
        se.v.forEach((v, i) => { if (v > 0) s += `<rect x="${(X(i) - bw / 2).toFixed(1)}" y="${Y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(0) - Y(v)).toFixed(1)}" rx="3" fill="${se.c}" opacity=".85"><title>${esc(se.name)} ${esc(labels[i])}: ${money(v)}</title></rect>`; });
      } else {
        const pts = se.v.map((v, i) => (isFinite(v) ? `${X(i).toFixed(1)},${Y(v).toFixed(1)}` : null)).filter(Boolean);
        if (pts.length > 1) s += `<polyline points="${pts.join(' ')}" fill="none" stroke="${se.c}" stroke-width="2.5"${se.dash ? ' stroke-dasharray="6 5"' : ''} stroke-linejoin="round"/>`;
        if (!se.dash && pts.length < 40) se.v.forEach((v, i) => { if (isFinite(v)) s += `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3.5" fill="${se.c}"><title>${esc(se.name || '')} ${esc(labels[i])}: ${money(v)}</title></circle>`; });
      }
    }
    return `<svg class="pp-cf-svg" viewBox="0 0 ${W} ${H}" dir="ltr" role="img">${s}</svg>`;
  }
  const legend = (items) => `<div class="pp-cf-leg">${items.map(([c, l, dash]) => `<span><i style="background:${dash ? 'none' : c};border-top:${dash ? `2px dashed ${c}` : '0'}"></i>${esc(T(l))}</span>`).join('')}</div>`;
  const short = (v) => (v >= 1e6 ? Math.round(v / 1e5) / 10 + 'M' : v >= 1e3 ? Math.round(v / 100) / 10 + 'k' : money(Math.round(v)));

  // ---------- tab: this month ----------
  let pending = null; // statement lines waiting to be added
  function trackHtml() {
    const m = S.month, sm = spentMap(m), inc = num(S.income);
    const plan = S.items.reduce((s, n) => s + val(n), 0);
    const row = (name, p, a, c, d) => `<tr class="d${d}"><td><i class="mp-dot" style="background:${c}"></i>${esc(name)}</td><td dir="ltr">${money(p)}</td><td dir="ltr">${money(a)}</td><td dir="ltr" class="${a > p + 0.005 ? 'bad' : 'ok'}">${a > p + 0.005 ? '+' + money(a - p) : money(p - a)}</td><td>${bar(p ? a / p * 100 : a ? 100 : 0, a > p + 0.005 ? '#e04848' : c)}</td></tr>`;
    let rows = '';
    S.items.forEach((t, i) => {
      const c = colorOf(S.items, i, null);
      rows += row(t.name, val(t), spentOf(t, sm.map), c, 0);
      if (t.kids.length) leavesOf(t).forEach((l) => { const p = val(l), a = sm.map.get(l.id) || 0; if (p || a) rows += row(l.name, p, a, c, 1); });
    });
    if (sm.un) rows += row(T('Not sorted'), 0, sm.un, LEFT, 0);
    const months = [-5, -4, -3, -2, -1, 0].map((k) => addM(m, k));
    const spent = months.map((x) => spentMap(x).all), inns = months.map((x) => spentMap(x).inn);
    const has = S.tx.length > 0;
    const list = S.tx.filter((x) => ym(x.d) === m).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
    const rec = recurring();
    const left = (sm.inn || inc) - sm.all;
    return `<div class="mp-mhead"><div class="mp-mnav"><button type="button" class="btn ghost" data-act="mprev" aria-label="${esc(T('Previous month'))}">‹</button><b>${esc(MONL(m))}</b><button type="button" class="btn ghost" data-act="mnext" aria-label="${esc(T('Next month'))}">›</button></div>
      <div class="mp-mbtns">${btn('import', 'Import bank statement', 'btn')}${btn('addtx', '+ Add spending', 'btn ghost')}</div></div>
      <p class="pp-more-help">${esc(T('Write what you spent, or import your bank statement (PDF, Excel or CSV). It is read on this device, nothing is uploaded. Pick a group for a shop once and its next payments follow.'))}</p>
      ${pending ? importHtml() : ''}
      <div class="pp-cf-kpi">${kpi(T('Planned'), money(plan))}${kpi(T('Spent'), money(sm.all), 'act')}${kpi(T(sm.all > plan ? 'Over the plan' : 'Left in the plan'), money(Math.abs(plan - sm.all)), sm.all > plan ? 'bad' : 'earn')}${kpi(T('Money in'), sm.inn ? money(sm.inn) : '–', 'earn', sm.inn ? '' : esc(T('Planned income')) + ' ' + money(inc))}${kpi(T(left < 0 ? 'Spent more than came in' : 'Kept this month'), money(Math.abs(left)), left < 0 ? 'bad' : 'earn')}</div>
      <div class="pp-tbl"><table class="mp-pva"><thead><tr><th>${esc(T('Item'))}</th><th>${esc(T('Plan'))}</th><th>${esc(T('Spent'))}</th><th>${esc(T('Left / over'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${has ? `<h4 class="mp-h4">${esc(T('Last 6 months'))}</h4>${legend([['#f59624', 'Spent'], ['#12a38a', 'Money in'], ['#2d6be9', 'Plan', true]])}${lineSvg([{ v: spent, c: '#f59624', kind: 'bar', name: T('Spent') }, { v: inns.map((v) => v || NaN), c: '#12a38a', name: T('Money in') }, { v: months.map(() => plan), c: '#2d6be9', dash: true }], months.map(MON), { fmt: short })}` : ''}
      <h4 class="mp-h4">${esc(T('Payments in'))} ${esc(MONL(m))} <small>(${list.length})</small></h4>
      ${list.length ? `<div class="pp-tbl pp-var mp-tx"><table><thead><tr><th>${esc(T('Date'))}</th><th>${esc(T('Description'))}</th><th>${esc(T('Amount'))}</th><th>${esc(T('Group'))}</th><th></th></tr></thead><tbody>${list.slice(0, 400).map((x) => `<tr class="${x.cat === '_in' ? 'in' : ''}"><td><input type="date" data-b="tx.${x.id}.d" value="${esc(x.d)}"></td><td>${txt(`tx.${x.id}.desc`, x.desc)}</td><td>${inp(`tx.${x.id}.amt`, x.amt)}</td><td><select data-b="tx.${x.id}.cat" class="${x.cat ? '' : 'unsorted'}">${catOptions(x.cat)}</select></td><td>${del('deltx', x.id)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="mp-empty">${esc(T('Nothing yet this month.'))}</p>`}
      ${rec.length ? `<h4 class="mp-h4">${esc(T('Payments that repeat every month'))}</h4><p class="pp-more-help">${esc(T('Subscriptions and fixed bills found in your payments. Each one costs you this much a year.'))}</p><div class="pp-tbl"><table><thead><tr><th>${esc(T('Payment'))}</th><th>${esc(T('Each month'))}</th><th>${esc(T('Months seen'))}</th><th>${esc(T('Each year'))}</th></tr></thead><tbody>${rec.map((x) => `<tr><td>${esc(x.name)}</td><td dir="ltr">${money(x.avg)}</td><td dir="ltr">${x.n}</td><td dir="ltr"><b>${money(x.avg * 12)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}`;
  }
  function importHtml() {
    const p = pending, out = p.rows.filter((r) => r.cat !== '_in'), keep = p.rows.filter((r) => r.keep).length;
    const ds = p.rows.map((r) => r.d).sort();
    return `<div class="mp-imp"><p><b>${esc(p.name)}</b>: ${esc(T('found'))} ${out.length} ${esc(T('payments and'))} ${p.rows.length - out.length} ${esc(T('lines of money in'))}${ds.length ? ` · ${esc(ds[0])} → ${esc(ds[ds.length - 1])}` : ''}. ${esc(T('Check the groups, untick what you do not want, then add.'))}</p>
      ${twoOn() ? `<label class="mp-inl">${esc(T('Amounts are in'))} <select data-b="pend.cur"><option value="main"${p.cur !== 'home' ? ' selected' : ''}>${esc(S.cur)}</option><option value="home"${p.cur === 'home' ? ' selected' : ''}>${esc(hcur())}</option></select></label>` : ''}
      <div class="pp-tbl pp-var mp-tx"><table><thead><tr><th><input type="checkbox" data-act="impall"${keep === p.rows.length ? ' checked' : ''} aria-label="${esc(T('All'))}"></th><th>${esc(T('Date'))}</th><th>${esc(T('Description'))}</th><th>${esc(T('Amount'))}</th><th>${esc(T('Group'))}</th></tr></thead><tbody>
      ${p.rows.map((r, i) => `<tr class="${r.dup ? 'dup' : ''}${r.cat === '_in' ? ' in' : ''}"><td><input type="checkbox" data-b="pend.${i}.keep"${r.keep ? ' checked' : ''}></td><td dir="ltr">${esc(r.d)}</td><td>${esc(r.desc)}${r.dup ? ` <small>(${esc(T('already added'))})</small>` : ''}</td><td dir="ltr">${money(r.amt)}</td><td><select data-b="pend.${i}.cat" class="${r.cat ? '' : 'unsorted'}">${catOptions(r.cat)}</select></td></tr>`).join('')}
      </tbody></table></div><div class="mp-mbtns"><button type="button" class="btn" data-act="impok">${esc(T('Add'))} ${keep} ${esc(T('lines'))}</button>${btn('impno', 'Cancel')}</div></div>`;
  }

  // ---------- reading a bank statement (CSV, Excel or PDF), all on this device ----------
  const MN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, 'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'إبريل': 4, 'مايو': 5, 'يونيو': 6, 'يوليو': 7, 'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12 };
  const monOf = (w) => MN[w] || MN[w.slice(0, 3)] || 0;
  function dateRaw(v) {
    if (v instanceof Date && !isNaN(v)) return { iso: `${v.getUTCFullYear()}-${pad2(v.getUTCMonth() + 1)}-${pad2(v.getUTCDate())}` };
    const s = AD(v).trim().toLowerCase();
    if (!s || s.length > 30) return null;
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
    if (m) return { iso: `${m[1]}-${pad2(m[2])}-${pad2(m[3])}` };
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?!\d)/);
    if (m) return { a: +m[1], b: +m[2], y: m[3].length === 2 ? 2000 + +m[3] : +m[3] };
    m = s.match(/^(\d{1,2})[\s\-/.]*([a-z؀-ۿ]{3,9})\.?[\s\-/.,]*(\d{2}|\d{4})(?!\d)/);
    if (m && monOf(m[2])) return { iso: `${m[3].length === 2 ? 2000 + +m[3] : m[3]}-${pad2(monOf(m[2]))}-${pad2(m[1])}` };
    m = s.match(/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
    if (m && monOf(m[1])) return { iso: `${m[3]}-${pad2(monOf(m[1]))}-${pad2(m[2])}` };
    return null;
  }
  function dateOrder(raws) {
    let dmy = 0, mdy = 0;
    for (const r of raws) if (r && r.a) { if (r.a > 12) dmy++; if (r.b > 12) mdy++; }
    return mdy > dmy ? 'mdy' : 'dmy';
  }
  function isoOf(r, order) {
    if (!r) return '';
    if (r.iso) return r.iso;
    const [d, mo] = order === 'mdy' ? [r.b, r.a] : [r.a, r.b];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return `${r.y}-${pad2(mo)}-${pad2(d)}`;
  }
  function parseAmt(raw, strict) {
    if (typeof raw === 'number') return { v: Math.abs(raw), neg: raw < 0, cr: false };
    let s = AD(raw).trim();
    if (!s || s.length > 30) return null;
    if (strict && !/^[(\-−+]?\s*([a-z]{3}\s?)?[(\-−]?\d[\d,.\s]*[.,]\d{2}\)?\s*-?\s*(cr|dr)?\.?$/i.test(s)) return null;
    if (!strict && /[a-z؀-ۿ]{4,}/i.test(s.replace(/\b(cr|dr|aed|sar|egp|usd|eur|gbp|kwd|qar|omr|bhd|jod)\b/gi, ''))) return null;
    const neg = /^\(.*\)$/.test(s) || /^[-−]|[-−]$/.test(s) || /\bdr\b/i.test(s);
    const cr = /\bcr\b/i.test(s);
    s = s.replace(/[^\d.,]/g, '');
    if (!/\d/.test(s)) return null;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc > -1) s = /,\d{1,2}$/.test(s) && (s.match(/,/g) || []).length === 1 ? s.replace(',', '.') : s.replace(/,/g, '');
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
    const v = parseFloat(s);
    return isFinite(v) ? { v: Math.abs(v), neg, cr } : null;
  }
  const HDR = [
    ['bal', /balance|رصيد|saldo|solde|kontostand/i],
    ['debit', /debit|withdraw|paid out|money out|^out$|مدين|سحب|مسحوب|خصم|منصرف/i],
    ['credit', /credit|deposit|paid in|money in|^in$|دائن|إيداع|ايداع|وارد/i],
    ['date', /date|تاريخ|datum|fecha|^data$|posted|booking|التاريخ/i],
    ['amt', /amount|المبلغ|مبلغ|betrag|montant|importe|valor|قيمة/i],
    ['desc', /desc|detail|narrat|particular|merchant|payee|reference|memo|transaction|البيان|الوصف|التفاصيل|بيان|beschreibung|libell|concepto/i],
    ['type', /^(type|dr\/cr|cr\/dr|نوع|النوع|d\/c)$/i],
  ];
  function headerOf(cells) {
    const c = {};
    cells.forEach((v, j) => { const s = String(v == null ? '' : v).trim(); if (!s || s.length > 40) return; for (const [k, re] of HDR) if (c[k] == null && re.test(s)) { c[k] = j; break; } });
    return c.date != null && (c.amt != null || c.debit != null || c.credit != null) ? c : null;
  }
  const cellStr = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return v;
    if (typeof v === 'object') { if (v.result != null) return cellStr(v.result); if (v.text != null) return String(v.text); if (v.richText) return v.richText.map((x) => x.text).join(''); return ''; }
    return typeof v === 'number' ? v : String(v);
  };
  function tableTx(rows) {
    rows = rows.map((r) => r.map(cellStr));
    let hi = -1, col = null;
    for (let i = 0; i < Math.min(rows.length, 30); i++) { const c = headerOf(rows[i]); if (c) { hi = i; col = c; break; } }
    if (!col) {
      // no header: the column with most dates, the ones with money, the longest text
      const W = Math.max(...rows.slice(0, 60).map((r) => r.length)), cnt = (f) => [...Array(W).keys()].map((j) => rows.slice(0, 60).filter((r) => f(r[j])).length);
      const dc = cnt((v) => !!dateRaw(v)), ac = cnt((v) => v !== '' && !dateRaw(v) && !!parseAmt(v)), tl = [...Array(W).keys()].map((j) => rows.slice(0, 60).reduce((s, r) => s + (typeof r[j] === 'string' && !parseAmt(r[j]) && !dateRaw(r[j]) ? r[j].length : 0), 0));
      const date = dc.indexOf(Math.max(...dc)); if (dc[date] < 2) return [];
      const amts = ac.map((n, j) => [n, j]).filter(([n, j]) => j !== date && n >= dc[date] * 0.5).map(([, j]) => j);
      if (!amts.length) return [];
      col = { date, amt: amts[0], desc: tl.indexOf(Math.max(...tl)) };
    }
    const body = rows.slice(hi + 1).filter((r) => r[col.date] !== '' && dateRaw(r[col.date]));
    const order = dateOrder(body.map((r) => dateRaw(r[col.date])));
    const signs = col.amt != null ? body.map((r) => parseAmt(r[col.amt])).filter(Boolean) : [];
    const mixed = signs.some((a) => a.neg) && signs.some((a) => !a.neg);
    const descCols = col.desc != null ? [col.desc] : rows[hi] ? rows[hi].map((_, j) => j).filter((j) => !Object.values(col).includes(j)) : [];
    const out = [];
    for (const r of body) {
      const d = isoOf(dateRaw(r[col.date]), order); if (!d) continue;
      const desc = descCols.map((j) => String(r[j] instanceof Date ? '' : r[j] || '').trim()).filter((s) => s && !parseAmt(s)).join(' ').replace(/\s+/g, ' ').slice(0, 140);
      let amt = 0, isIn = false;
      if (col.debit != null || col.credit != null) {
        const de = col.debit != null ? parseAmt(r[col.debit]) : null, cr = col.credit != null ? parseAmt(r[col.credit]) : null;
        if (de && de.v) amt = de.v; else if (cr && cr.v) { amt = cr.v; isIn = true; }
      } else {
        const a = parseAmt(r[col.amt]); if (!a) continue;
        amt = a.v;
        const ty = col.type != null ? String(r[col.type]).toLowerCase() : '';
        isIn = /^(cr|c|credit|in|دائن|إيداع)/.test(ty) || a.cr || (mixed && !a.neg);
      }
      if (amt > 0) out.push({ d, desc: desc || '—', amt: r2(amt), isIn });
    }
    return out;
  }
  function parseCsv(text) {
    const first = text.split(/\r?\n/).slice(0, 8).join('\n');
    const dl = [',', ';', '\t', '|'].map((c) => [c, (first.match(new RegExp(c === '|' ? '\\|' : c, 'g')) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
      if (ch === '"') q = true;
      else if (ch === dl) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }
  async function pdfTx(file) {
    const doc = await FM.openPdf(file);
    const words = [];
    for (let p = 0; p < doc.countPages(); p++) {
      const page = doc.loadPage(p);
      let cur = null;
      page.toStructuredText('preserve-whitespace').walk({
        beginLine() { cur = null; },
        onChar(c, origin, font, size, quad) {
          const x0 = Math.min(quad[0], quad[6]), x1 = Math.max(quad[2], quad[4]), y = origin[1] + p * 5000;
          if (!c.trim()) { cur = null; return; }
          if (cur && Math.abs(cur.y - y) < size * 0.5 && x0 - cur.x1 < size * 0.35) { cur.t += c; cur.x1 = x1; return; }
          cur = { t: c, x0, x1, y, s: size }; words.push(cur);
        },
        endLine() { cur = null; },
      });
    }
    if (!words.length) throw new Error(T('This PDF has no text (it is a scan). Download the statement as Excel or CSV from your bank, or read it first with the OCR tool.'));
    // rows by height; each row keeps its words (columns can touch, so cells are only used to find the header)
    words.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    const lines = [];
    for (const w of words) { const l = lines[lines.length - 1]; if (l && Math.abs(l.y - w.y) < w.s * 0.45) l.w.push(w); else lines.push({ y: w.y, w: [w] }); }
    const fixAr = (s) => (/^[؀-ۿ]+$/.test(s) ? [...s].reverse().join('') : s);
    const rows = lines.map((l) => { l.w.sort((a, b) => a.x0 - b.x0); return l.w.map((w) => ({ t: fixAr(w.t), x0: w.x0, x1: w.x1, s: w.s })); });
    const cellsOf = (r) => { const cells = []; for (const w of r) { const c = cells[cells.length - 1]; if (c && w.x0 - c.x1 < w.s * 0.9) { c.t += ' ' + w.t; c.x1 = w.x1; } else cells.push({ t: w.t, x0: w.x0, x1: w.x1 }); } return cells; };
    let head = null, headRow = -1;
    rows.forEach((r, i) => { const cells = cellsOf(r), c = headerOf(cells.map((x) => x.t)); if (c && !head) { head = {}; headRow = i; for (const k in c) head[k] = (cells[c[k]].x0 + cells[c[k]].x1) / 2; } });
    const dateAt = (r) => { for (let j = 0; j < Math.min(3, r.length); j++) if (dateRaw(r[j].t)) return j; return -1; };
    const order = dateOrder(rows.map((r) => { const j = dateAt(r); return j < 0 ? null : dateRaw(r[j].t); }));
    const out = []; let last = null, prevBal = null, buf = [];
    const SKIP = /opening balance|closing balance|balance (brought|carried)|brought forward|carried forward|رصيد افتتاحي|الرصيد الافتتاحي|رصيد سابق|رصيد ختامي|الرصيد المرحل/i;
    const flush = () => { if (buf.length && last) last.desc = (last.desc === '—' ? '' : last.desc + ' ') + buf.join(' '); buf = []; };
    rows.forEach((r, i) => {
      if (i <= headRow) return;
      const di = dateAt(r);
      const amts = r.map((w, j) => ({ w, j, a: parseAmt(w.t, true) })).filter((x) => x.a && !dateRaw(x.w.t));
      const text = r.filter((w, j) => !amts.some((x) => x.j === j) && !dateRaw(w.t)).map((w) => w.t).join(' ').replace(/\s+/g, ' ').trim().slice(0, 140);
      if (di < 0) { if (!amts.length && text && !headerOf(cellsOf(r).map((x) => x.t))) buf.push(text); return; }
      const d = isoOf(dateRaw(r[di].t), order); if (!d) return;
      if (SKIP.test(text)) { flush(); const b = amts[amts.length - 1]; if (b) prevBal = b.a.v * (b.a.neg ? -1 : 1); last = null; return; }
      if (!amts.length) return;
      let desc = text;
      if (!desc && buf.length) { desc = buf.join(' '); buf = []; } else flush();
      let amt = 0, isIn = false, bal = null;
      if (head && (head.debit != null || head.credit != null || head.amt != null)) {
        for (const x of amts) {
          const cx = (x.w.x0 + x.w.x1) / 2;
          let best = null, bd = 1e9;
          for (const k of ['debit', 'credit', 'amt', 'bal']) if (head[k] != null && Math.abs(head[k] - cx) < bd) { bd = Math.abs(head[k] - cx); best = k; }
          if (best === 'bal') bal = x.a.v * (x.a.neg ? -1 : 1);
          else if (best === 'debit' && !amt) amt = x.a.v;
          else if (best === 'credit' && !amt) { amt = x.a.v; isIn = true; }
          else if (best === 'amt' && !amt) { amt = x.a.v; isIn = x.a.cr; }
        }
      } else {
        const a = amts[0].a; amt = a.v;
        if (amts.length > 1) { const b = amts[amts.length - 1].a; bal = b.v * (b.neg ? -1 : 1); }
        isIn = a.cr || false;
      }
      if (bal != null && prevBal != null && Math.abs(Math.abs(bal - prevBal) - amt) < 0.02) isIn = bal > prevBal;
      if (bal != null) prevBal = bal;
      if (amt > 0) { last = { d, desc: desc || '—', amt: r2(amt), isIn }; out.push(last); } else last = null;
    });
    flush();
    return out;
  }
  async function importFile(f) {
    let found = [];
    try {
      if (/\.pdf$/i.test(f.name)) found = await pdfTx(f);
      else if (/\.xlsx$/i.test(f.name)) {
        const ExcelJS = await FM.excel(); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await f.arrayBuffer());
        let best = null; wb.eachSheet((ws) => { if (!best || ws.rowCount > best.rowCount) best = ws; });
        const rows = []; best.eachRow({ includeEmpty: false }, (r) => { const a = []; r.eachCell({ includeEmpty: true }, (c, j) => { a[j - 1] = c.value; }); rows.push(Array.from(a, (v) => (v === undefined ? '' : v))); });
        found = tableTx(rows);
      } else if (/\.xls$/i.test(f.name)) { FM.toast(T('Old .xls files cannot be read here. Open it in Excel and save it as .xlsx or CSV.'), 'error'); return; }
      else found = tableTx(parseCsv(await f.text()));
    } catch (e) { FM.toast(e.message || String(e), 'error'); return; }
    if (!found.length) { FM.toast(T('No payments found in this file. Try the CSV or Excel version of the statement.'), 'error'); return; }
    const seen = new Set(S.tx.map((x) => `${x.d}|${r2(num(x.amt))}|${x.desc}`));
    pending = { name: f.name, cur: 'main', rows: found.map((x) => { const dup = seen.has(`${x.d}|${x.amt}|${x.desc}`); return { d: x.d, desc: x.desc, amt: x.amt, cat: x.isIn ? '_in' : guessCat(x.desc), keep: !dup, dup }; }) };
    log('mp-import');
    renderMore(true);
    const el = $('mpTab').querySelector('.mp-imp'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function importOk() {
    const rows = pending.rows.filter((r) => r.keep);
    snap();
    const k = pending.cur === 'home' && twoOn() ? 1 / rate() : 1;
    for (const r of rows) S.tx.push({ id: nid(), d: r.d, desc: r.desc, amt: String(r2(r.amt * k)), cat: r.cat });
    const ms = {}; rows.forEach((r) => { ms[ym(r.d)] = (ms[ym(r.d)] || 0) + 1; });
    const top = Object.entries(ms).sort((a, b) => b[1] - a[1])[0];
    if (top) S.month = top[0];
    pending = null; save(); renderMore(true);
    FM.toast(`${rows.length} ${T('lines added')}`);
  }

  // ---------- tab: goals ----------
  function goalCalc(g) {
    const target = num(g.target), saved = num(g.saved), left = Math.max(0, target - saved);
    const f = g.from ? find(g.from) : null;
    const monthly = f ? val(f.n) : num(g.monthly);
    const now = todayIso().slice(0, 7);
    const r = { left, monthly, pct: target ? Math.min(100, saved / target * 100) : 0 };
    if (target && !left) r.done = true;
    else if (monthly > 0 && left) { r.months = Math.ceil(left / monthly); r.when = addM(now, r.months); }
    if (/^\d{4}-\d{2}/.test(g.by || '') && left) { const k = Math.max(1, mDiff(now, g.by.slice(0, 7))); r.need = left / k; r.late = monthly < r.need - 0.005; }
    return r;
  }
  function goalsHtml() {
    const rows = S.goals.map((g) => {
      const r = goalCalc(g);
      const res = r.done ? `<b class="ok">${esc(T('Reached'))}</b>`
        : [r.when ? `${esc(T('Ready in'))} <b>${r.months}</b> ${esc(T(r.months === 1 ? 'month' : 'months'))} (${esc(MON(r.when))})` : esc(T('Put an amount each month to see when')),
          r.need ? `<span class="${r.late ? 'bad' : 'ok'}">${esc(T('By'))} ${esc(MON(g.by))}: ${money(r.need)} ${esc(T('a month'))}</span>` : ''].filter(Boolean).join('<br>');
      return `<tr><td>${txt(`g.${g.id}.name`, g.name)}</td><td>${inp(`g.${g.id}.target`, g.target)}</td><td>${inp(`g.${g.id}.saved`, g.saved)}</td>
        <td>${g.from ? `<span class="mp-ro" dir="ltr">${money(r.monthly)}</span>` : inp(`g.${g.id}.monthly`, g.monthly)}<select data-b="g.${g.id}.from" class="mp-from" title="${esc(T('Take the amount from an item of your plan'))}"><option value="">${esc(T('I type it'))}</option>${leafList().map((l) => `<option value="${l.id}"${g.from === l.id ? ' selected' : ''}>${esc(T('From plan'))}: ${esc(l.name)}</option>`).join('')}</select></td>
        <td><input type="month" data-b="g.${g.id}.by" value="${esc(g.by || '')}"></td><td class="mp-res">${bar(r.pct, r.done ? '#12a38a' : '#2d6be9')}<small dir="ltr">${Math.round(r.pct)}%</small><div>${res}</div></td><td>${del('delgoal', g.id)}</td></tr>`;
    }).join('');
    return `<div class="pp-var-top"><p class="pp-more-help">${esc(T('A car, a flat, Hajj, a wedding, school fees: write the target and what you put aside each month. You see the month you get there, or what to save each month to make your date.'))}</p>${btn('addgoal', '+ Add goal', 'btn')}</div>
      ${S.goals.length ? `<div class="pp-tbl pp-var mp-goals"><table><thead><tr><th>${esc(T('Goal'))}</th><th>${esc(T('Target'))}</th><th>${esc(T('Saved now'))}</th><th>${esc(T('Each month'))}</th><th>${esc(T('By (optional)'))}</th><th>${esc(T('Progress'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="mp-empty">${esc(T('No goals yet.'))}</p>`}`;
  }

  // ---------- tab: debts ----------
  function simDebts(list, extra, way, roll = true) {
    const ds = list.map((d) => ({ id: d.id, b: num(d.bal), r: num(d.rate) / 1200, min: num(d.min) })).filter((d) => d.b > 0);
    const out = { months: 0, interest: 0, off: {}, curve: [ds.reduce((s, d) => s + d.b, 0)], never: false };
    if (!ds.length) return out;
    const budget = ds.reduce((s, d) => s + d.min, 0) + (roll ? extra : 0);
    for (let m = 1; m <= 600; m++) {
      for (const d of ds) if (d.b > 0) { const i = d.b * d.r; d.b += i; out.interest += i; }
      let pool = budget;
      for (const d of ds) if (d.b > 0) { const p = Math.min(d.b, d.min); d.b -= p; pool -= p; }
      if (roll) {
        const order = ds.filter((d) => d.b > 0.005).sort(way === 'snowball' ? (a, b) => a.b - b.b : (a, b) => b.r - a.r || a.b - b.b);
        for (const d of order) { if (pool <= 0.005) break; const p = Math.min(d.b, pool); d.b -= p; pool -= p; }
      }
      for (const d of ds) if (d.b <= 0.005 && !out.off[d.id]) { d.b = 0; out.off[d.id] = m; }
      const tot = ds.reduce((s, d) => s + d.b, 0); out.curve.push(tot);
      if (tot <= 0.005) { out.months = m; return out; }
    }
    out.never = true; out.months = 600; return out;
  }
  function debtsHtml() {
    const extra = num(S.debt.extra), way = S.debt.way, now = todayIso().slice(0, 7);
    const plan = simDebts(S.debts, extra, way), other = simDebts(S.debts, extra, way === 'snowball' ? 'avalanche' : 'snowball'), mins = simDebts(S.debts, 0, way, false);
    const total = S.debts.reduce((s, d) => s + num(d.bal), 0), minSum = S.debts.reduce((s, d) => s + num(d.min), 0);
    const when = (r) => (r.never ? T('Never at this pace') : `${MON(addM(now, r.months))} · ${r.months} ${T(r.months === 1 ? 'month' : 'months')}`);
    const rows = S.debts.map((d) => `<tr><td>${txt(`d.${d.id}.name`, d.name)}</td><td>${inp(`d.${d.id}.bal`, d.bal)}</td><td>${inp(`d.${d.id}.rate`, d.rate, ' class="sm"')}</td><td>${inp(`d.${d.id}.min`, d.min)}</td><td dir="ltr">${plan.off[d.id] ? esc(MON(addM(now, plan.off[d.id]))) : num(d.bal) ? '–' : ''}</td><td>${del('deldebt', d.id)}</td></tr>`).join('');
    const diff = other.interest - plan.interest;
    const n = Math.max(plan.curve.length, mins.never ? 0 : mins.curve.length);
    const len = Math.min(Math.max(n, 2), 241);
    const lab = [...Array(len).keys()].map((k) => MON(addM(now, k)));
    const pad = (c) => [...Array(len).keys()].map((k) => (k < c.length ? c[k] : 0));
    return `<div class="pp-var-top"><p class="pp-more-help">${esc(T('Loans, credit cards, car or phone instalments. Pay the minimum on each, then put the extra on one debt at a time. Avalanche pays the highest rate first and costs the least; Snowball pays the smallest first so you see debts disappear sooner.'))}</p>${btn('adddebt', '+ Add debt', 'btn')}</div>
      ${S.debts.length ? `<div class="pp-tbl pp-var"><table><thead><tr><th>${esc(T('Debt'))}</th><th>${esc(T('Still owed'))}</th><th>${esc(T('Yearly rate %'))}</th><th>${esc(T('Minimum each month'))}</th><th>${esc(T('Paid off'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="mp-ctl"><label>${esc(T('Extra each month'))} ${inp('debt.extra', S.debt.extra)}</label><label>${esc(T('Order'))} <select data-b="debt.way"><option value="avalanche"${way !== 'snowball' ? ' selected' : ''}>${esc(T('Avalanche: highest rate first'))}</option><option value="snowball"${way === 'snowball' ? ' selected' : ''}>${esc(T('Snowball: smallest debt first'))}</option></select></label>${btn('debtplan', 'Put the payments in my plan')}</div>
      <div class="pp-cf-kpi">${kpi(T('You owe'), money(total))}${kpi(T('Debt-free with your plan'), esc(when(plan)), 'earn', `${esc(T('Interest'))} ${money(plan.interest)} · ${money(minSum + extra)} ${esc(T('a month'))}`)}${kpi(T('Paying only the minimum'), esc(when(mins)), 'bad', mins.never ? '' : `${esc(T('Interest'))} ${money(mins.interest)}`)}</div>
      <p class="mp-note">${!mins.never && mins.interest - plan.interest > 1 ? `${esc(T('Your plan saves'))} <b dir="ltr">${money(mins.interest - plan.interest)}</b> ${esc(T('in interest and'))} <b>${mins.months - plan.months}</b> ${esc(T('months against paying only the minimum.'))} ` : ''}${Math.abs(diff) > 1 ? `${esc(T(way === 'snowball' ? 'Avalanche' : 'Snowball'))} ${esc(T(diff > 0 ? 'would cost' : 'would save'))} <b dir="ltr">${money(Math.abs(diff))}</b> ${esc(T(diff > 0 ? 'more in interest.' : 'in interest.'))}` : ''}${plan.never ? `<b class="bad">${esc(T('The payments do not cover the interest. Raise the minimum or the extra.'))}</b>` : ''}</p>
      ${legend([['#12a38a', 'Your plan'], ['#e04848', 'Only the minimum', true]])}${lineSvg([{ v: pad(plan.curve), c: '#12a38a' }, { v: pad(mins.curve), c: '#e04848', dash: true }], lab, { fmt: short })}` : `<p class="mp-empty">${esc(T('No debts. Add one to see when you are free of it.'))}</p>`}`;
  }

  // ---------- tab: safety net (emergency fund, yearly costs) ----------
  const NOT_ESS = /sav|invest|fun|going out|wants|goal|travel|shopping|توفير|استثمار|ترفيه|خروج|رغبات|هدف|سفر|تسوق/i;
  const essIds = () => (Array.isArray(S.emerg.ess) ? S.emerg.ess : S.items.filter((n) => !NOT_ESS.test(n.name) && n.kind !== 'yearly').map((n) => n.id));
  const YEAR_SUGGEST = ['School fees', 'Ramadan and Eid', 'Summer holiday', 'Car insurance and licence', 'Flights home', 'Gifts and occasions'];
  function safetyHtml() {
    const ids = essIds(), ess = S.items.filter((n) => ids.includes(n.id)).reduce((s, n) => s + val(n), 0);
    const saved = num(S.emerg.saved), months = num(S.emerg.months) || 6, target = ess * months, gap = Math.max(0, target - saved), mon = num(S.emerg.monthly);
    const cover = ess ? saved / ess : 0;
    const totY = S.yearly.reduce((s, y) => s + num(y.amt), 0);
    const cm = new Date().getMonth() + 1;
    const next = [...S.yearly].filter((y) => num(y.amt)).sort((a, b) => ((+a.m - cm + 12) % 12) - ((+b.m - cm + 12) % 12)).slice(0, 3);
    return `<h4 class="mp-h4">${esc(T('Emergency fund'))}</h4>
      <p class="pp-more-help">${esc(T('If your income stopped tomorrow, how many months could you live? Tick what you cannot stop paying.'))}</p>
      <div class="mp-ess">${S.items.map((n) => `<label><input type="checkbox" data-b="ess.${n.id}"${ids.includes(n.id) ? ' checked' : ''}> ${esc(n.name)} <small dir="ltr">${money(val(n))}</small></label>`).join('')}</div>
      <div class="mp-ctl"><label>${esc(T('Saved for emergencies'))} ${inp('emerg.saved', S.emerg.saved)}</label><label>${esc(T('Target'))} <select data-b="emerg.months">${[3, 6, 9, 12].map((k) => `<option value="${k}"${months === k ? ' selected' : ''}>${k} ${esc(T('months'))}</option>`).join('')}</select></label><label>${esc(T('I add each month'))} ${inp('emerg.monthly', S.emerg.monthly)}</label></div>
      <div class="pp-cf-kpi">${kpi(T('Must-pay each month'), money(ess))}${kpi(T('Your savings last'), `${Math.round(cover * 10) / 10} ${esc(T('months'))}`, cover >= months ? 'earn' : cover >= 3 ? 'act' : 'bad')}${kpi(T('Target'), money(target), '', `${months} ${esc(T('months'))}`)}${kpi(T(gap ? 'Still to save' : 'Target reached'), money(gap), gap ? 'act' : 'earn', gap && mon ? `${esc(T('Ready in'))} ${Math.ceil(gap / mon)} ${esc(T('months'))} (${esc(MON(addM(todayIso().slice(0, 7), Math.ceil(gap / mon))))})` : '')}</div>
      ${bar(target ? saved / target * 100 : 0, cover >= months ? '#12a38a' : '#f59624')}
      <h4 class="mp-h4">${esc(T('Costs that come once a year'))}</h4>
      <div class="pp-var-top"><p class="pp-more-help">${esc(T('School fees, Ramadan and Eid, the summer trip, insurance. Split them over 12 months so they never surprise you.'))}</p>${btn('addyear', '+ Add yearly cost', 'btn')}</div>
      <div class="mp-chips">${YEAR_SUGGEST.filter((s) => !S.yearly.some((y) => y.name === T(s))).map((s) => `<button type="button" class="mp-chip" data-act="yearchip" data-name="${esc(T(s))}">+ ${esc(T(s))}</button>`).join('')}</div>
      ${S.yearly.length ? `<div class="pp-tbl pp-var"><table><thead><tr><th>${esc(T('Cost'))}</th><th>${esc(T('Amount'))}</th><th>${esc(T('Due in'))}</th><th>${esc(T('Each month'))}</th><th></th></tr></thead><tbody>${S.yearly.map((y) => `<tr><td>${txt(`y.${y.id}.name`, y.name)}</td><td>${inp(`y.${y.id}.amt`, y.amt)}</td><td><select data-b="y.${y.id}.m">${[...Array(12).keys()].map((k) => `<option value="${k + 1}"${+y.m === k + 1 ? ' selected' : ''}>${esc(MNAME(k + 1))}</option>`).join('')}</select></td><td dir="ltr">${money(num(y.amt) / 12)}</td><td>${del('delyear', y.id)}</td></tr>`).join('')}</tbody></table></div>
      <div class="pp-cf-kpi">${kpi(T('Each year'), money(totY))}${kpi(T('Put aside each month'), money(totY / 12), 'earn')}${next.length ? kpi(T('Coming next'), next.map((y) => `${esc(y.name)} · ${esc(MNAME(+y.m))}`).join('<br>'), 'act') : ''}</div>
      <div class="mp-ctl">${btn('yearplan', 'Put the monthly amount in my plan')}</div>` : ''}`;
  }

  // ---------- tab: jamiya (rotating savings with family or friends) ----------
  function jamCalc(j) {
    const share = num(j.share), n = Math.max(1, Math.round(num(j.members)) || 1), turn = Math.min(n, Math.max(1, Math.round(num(j.turn)) || 1));
    const start = /^\d{4}-\d{2}/.test(j.start || '') ? j.start.slice(0, 7) : todayIso().slice(0, 7);
    const now = todayIso().slice(0, 7), paid = Math.max(0, Math.min(n, mDiff(start, now) + 1));
    return { share, n, turn, start, payout: share * n, when: addM(start, turn - 1), end: addM(start, n - 1), paid, left: n - paid, got: mDiff(addM(start, turn - 1), now) >= 0 };
  }
  function jamHtml() {
    const two = twoOn();
    const rows = S.jam.map((j) => {
      const r = jamCalc(j), cur = j.home && two ? hcur() : S.cur;
      return `<tr><td>${txt(`j.${j.id}.name`, j.name)}</td><td>${inp(`j.${j.id}.share`, j.share)}${two ? `<select data-b="j.${j.id}.home" class="mp-from"><option value="">${esc(S.cur)}</option><option value="1"${j.home ? ' selected' : ''}>${esc(hcur())}</option></select>` : ''}</td><td>${inp(`j.${j.id}.members`, j.members, ' class="sm"')}</td><td>${inp(`j.${j.id}.turn`, j.turn, ' class="sm"')}</td><td><input type="month" data-b="j.${j.id}.start" value="${esc(j.start || '')}"></td><td>${del('deljam', j.id)}</td></tr>
        <tr class="mp-jres"><td colspan="6">${r.share ? `<b>${esc(T(r.got ? 'You got' : 'You get'))} <span dir="ltr">${money(r.payout)} ${esc(cur)}</span> ${esc(T('in'))} ${esc(MONL(r.when))}</b> · ${esc(T('turn'))} ${r.turn} ${esc(T('of'))} ${r.n} · ${esc(T('paid'))} ${r.paid} ${esc(T('of'))} ${r.n} · ${esc(T('ends'))} ${esc(MON(r.end))}<br><small>${esc(T(r.turn <= r.n / 2 ? 'An early turn works like a loan without interest: you get the money first and pay it back each month.' : 'A late turn works like saving: you pay first and get it all at once later.'))}</small>` : esc(T('Write the monthly share and the number of people.'))}</td></tr>`;
    }).join('');
    return `<div class="pp-var-top"><p class="pp-more-help">${esc(T('A jamiya (gameya, hagbah, committee): a group pays the same share every month and each month one person takes it all. Write yours to see your month and what is left to pay.'))}</p>${btn('addjam', '+ Add jamiya', 'btn')}</div>
      ${S.jam.length ? `<div class="pp-tbl pp-var mp-jam"><table><thead><tr><th>${esc(T('Name'))}</th><th>${esc(T('Share each month'))}</th><th>${esc(T('People'))}</th><th>${esc(T('My turn'))}</th><th>${esc(T('First month'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div><div class="mp-ctl">${btn('jamplan', 'Put the shares in my plan')}</div>` : `<p class="mp-empty">${esc(T('No jamiya yet.'))}</p>`}`;
  }

  // ---------- tab: wealth and zakat ----------
  const ATYPES = [['cash', 'Cash and bank'], ['gold', 'Gold'], ['silver', 'Silver'], ['invest', 'Stocks and funds'], ['owed', 'Money owed to you'], ['property', 'Property'], ['other', 'Other']];
  const ZAKAT_DEF = { cash: true, gold: true, silver: true, invest: true, owed: true, property: false, other: false };
  function assetVal(a) {
    if (a.type === 'gold') return num(a.grams) * (num(a.karat) || 24) / 24 * num(S.wealth.gold);
    if (a.type === 'silver') return num(a.grams) * num(S.wealth.silver);
    return num(a.amt);
  }
  function wealthCalc() {
    const W = S.wealth;
    const assets = W.assets.reduce((s, a) => s + assetVal(a), 0);
    const debts = S.debts.reduce((s, d) => s + num(d.bal), 0);
    const liab = W.liab.reduce((s, l) => s + num(l.amt), 0) + debts;
    const zak = W.assets.filter((a) => a.zakat).reduce((s, a) => s + assetVal(a), 0) - W.liab.filter((l) => l.due).reduce((s, l) => s + num(l.amt), 0);
    const nisab = W.basis === 'silver' ? 595 * num(W.silver) : 85 * num(W.gold);
    return { assets, liab, debts, net: assets - liab, zak: Math.max(0, zak), nisab, due: nisab && zak >= nisab ? zak * 0.025 : 0 };
  }
  function wealthHtml() {
    const W = S.wealth, c = wealthCalc(), cur = esc(S.cur);
    const nws = Object.entries(S.nw).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-24);
    const arows = W.assets.map((a) => {
      const g = a.type === 'gold' || a.type === 'silver';
      return `<tr><td>${txt(`wa.${a.id}.name`, a.name)}</td><td><select data-b="wa.${a.id}.type">${ATYPES.map(([k, l]) => `<option value="${k}"${a.type === k ? ' selected' : ''}>${esc(T(l))}</option>`).join('')}</select></td>
        <td>${g ? `<span class="mp-gr">${inp(`wa.${a.id}.grams`, a.grams, ` placeholder="${esc(T('grams'))}"`)}${a.type === 'gold' ? `<select data-b="wa.${a.id}.karat">${[24, 22, 21, 18].map((k) => `<option value="${k}"${(+a.karat || 24) === k ? ' selected' : ''}>${k}K</option>`).join('')}</select>` : ''}</span>` : inp(`wa.${a.id}.amt`, a.amt)}</td>
        <td dir="ltr">${money(assetVal(a))}</td><td><label class="mp-ck"><input type="checkbox" data-b="wa.${a.id}.zakat"${a.zakat ? ' checked' : ''}> ${esc(T('Zakat'))}</label></td><td>${del('delasset', a.id)}</td></tr>`;
    }).join('');
    const lrows = W.liab.map((l) => `<tr><td>${txt(`wl.${l.id}.name`, l.name)}</td><td>${inp(`wl.${l.id}.amt`, l.amt)}</td><td><label class="mp-ck"><input type="checkbox" data-b="wl.${l.id}.due"${l.due ? ' checked' : ''}> ${esc(T('Due now'))}</label></td><td>${del('delliab', l.id)}</td></tr>`).join('')
      + (c.debts ? `<tr><td>${esc(T('Debts (from the Debts tab)'))}</td><td dir="ltr">${money(c.debts)}</td><td></td><td></td></tr>` : '');
    const needGold = (W.basis !== 'silver' && !num(W.gold)) || (W.basis === 'silver' && !num(W.silver));
    return `<p class="pp-more-help">${esc(T('What you own minus what you owe. Gold is counted in grams at the price you type, so it stays right when the price moves.'))}</p>
      <div class="mp-ctl"><label>${esc(T('Gold price per gram (24K)'))} ${inp('wealth.gold', W.gold)}</label><label>${esc(T('Silver price per gram'))} ${inp('wealth.silver', W.silver)}</label><span class="mp-cur-tag">${cur}</span></div>
      <h4 class="mp-h4">${esc(T('What you own'))} ${btn('addasset', '+ Add', 'btn ghost mp-sm')}</h4>
      ${W.assets.length ? `<div class="pp-tbl pp-var mp-w"><table><thead><tr><th>${esc(T('Name'))}</th><th>${esc(T('Type'))}</th><th>${esc(T('Amount or grams'))}</th><th>${esc(T('Value'))}</th><th></th><th></th></tr></thead><tbody>${arows}</tbody></table></div>` : `<p class="mp-empty">${esc(T('Add your bank balance, gold, investments…'))}</p>`}
      <h4 class="mp-h4">${esc(T('What you owe'))} ${btn('addliab', '+ Add', 'btn ghost mp-sm')}</h4>
      ${lrows ? `<div class="pp-tbl pp-var mp-w"><table><tbody>${lrows}</tbody></table></div>` : ''}
      <div class="pp-cf-kpi">${kpi(T('You own'), money(c.assets), 'earn')}${kpi(T('You owe'), money(c.liab), 'bad')}${kpi(T('Net worth'), money(c.net), c.net < 0 ? 'bad' : '')}</div>
      <div class="mp-ctl">${btn('nwsave', 'Save net worth for this month')}</div>
      ${nws.length > 1 ? lineSvg([{ v: nws.map((x) => x[1]), c: '#7b5cf0' }], nws.map((x) => MON(x[0])), { h: 140, fmt: short }) : ''}
      <h4 class="mp-h4">${esc(T('Zakat on money'))}</h4>
      <div class="mp-ctl"><label>${esc(T('Nisab by'))} <select data-b="wealth.basis"><option value="gold"${W.basis !== 'silver' ? ' selected' : ''}>${esc(T('Gold: 85 grams'))}</option><option value="silver"${W.basis === 'silver' ? ' selected' : ''}>${esc(T('Silver: 595 grams'))}</option></select></label></div>
      ${needGold ? `<p class="mp-note">${esc(T('Type the gold price per gram above to work out the nisab.'))}</p>` : `<div class="pp-cf-kpi">${kpi(T('Nisab'), money(c.nisab))}${kpi(T('Wealth that counts for zakat'), money(c.zak))}${kpi(T('Zakat due (2.5%)'), c.due ? money(c.due) : '0', c.due ? 'earn' : '', c.due ? '' : esc(T('Below the nisab')))}</div>`}
      <p class="mp-note">${esc(T('Zakat is due on wealth you held for a full Hijri year. Debts marked Due now are taken off. Your home, car and things you use are not counted. Ask a scholar you trust about your own case.'))}</p>`;
  }

  // ---------- tab: two currencies ----------
  function twoHtml() {
    const H = S.home, on = !!H.on, R = num(H.rate);
    const leaves = leafList().filter((l) => l.n.home);
    const homeSum = leaves.reduce((s, l) => s + num(l.n.amount), 0), inc = num(S.income);
    const plan = S.items.reduce((s, n) => s + val(n), 0);
    const scen = [-10, -5, 0, 5, 10].map((p) => { const r = R * (1 + p / 100), cost = r ? homeSum / r : 0, rest = plan - (R ? homeSum / R : 0) + cost; return { p, r, cost, left: inc - rest }; });
    return `<p class="pp-more-help">${esc(T('Paid here, spent at home: salary in one currency, family, rent or a flat back home in another. Mark those items with the home currency and the plan adds them up at your rate.'))}</p>
      <div class="mp-ctl"><label class="mp-ck"><input type="checkbox" data-b="home.on"${on ? ' checked' : ''}> ${esc(T('I pay some things in a second currency'))}</label></div>
      ${on ? `<div class="mp-ctl"><label>${esc(T('Home currency'))} <select data-b="home.cur" id="mpHomeCur"><option value="${esc(H.cur)}">${esc(H.cur)}</option></select></label>
        <label class="mp-rate">1 ${esc(S.cur)} = ${inp('home.rate', H.rate, ' class="sm"')} ${esc(H.cur)}</label>${btn('rate', 'Today\'s rate')}</div>
        ${R ? `<p class="mp-note">${esc(T('In the plan, press the currency next to an amount to switch it between'))} ${esc(S.cur)} ${esc(T('and'))} ${esc(H.cur)}.</p>
        <div class="pp-cf-kpi">${kpi(T('Sent home each month'), `${money(homeSum)} ${esc(H.cur)}`, 'act', `= ${money(homeSum / R)} ${esc(S.cur)} · ${pctTxt(pct(homeSum / R, inc))} ${esc(T('of income'))}`)}${kpi(T('Each year'), `${money(homeSum * 12)} ${esc(H.cur)}`)}</div>
        ${leaves.length ? `<div class="pp-tbl"><table><thead><tr><th>${esc(T('Item'))}</th><th>${esc(H.cur)}</th><th>${esc(S.cur)}</th></tr></thead><tbody>${leaves.map((l) => `<tr><td><i class="mp-dot" style="background:${l.c}"></i>${esc(l.name)}</td><td dir="ltr">${money(num(l.n.amount))}</td><td dir="ltr">${money(num(l.n.amount) / R)}</td></tr>`).join('')}</tbody></table></div>
        <h4 class="mp-h4">${esc(T('If the rate moves'))}</h4><div class="pp-tbl"><table><thead><tr><th>${esc(T('Rate'))}</th><th>1 ${esc(S.cur)} =</th><th>${esc(T('Home items cost you'))}</th><th>${esc(T('Left of your income'))}</th></tr></thead><tbody>${scen.map((x) => `<tr class="${x.p ? '' : 'now'}"><td dir="ltr">${x.p ? (x.p > 0 ? '+' : '') + x.p + '%' : esc(T('Now'))}</td><td dir="ltr">${money(x.r)} ${esc(H.cur)}</td><td dir="ltr">${money(x.cost)} ${esc(S.cur)}</td><td dir="ltr" class="${x.left < 0 ? 'bad' : 'ok'}">${money(x.left)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="mp-empty">${esc(T('No item is in the home currency yet.'))}</p>`}` : `<p class="mp-note">${esc(T('Type how much one unit of your income currency is worth at home.'))}</p>`}` : ''}`;
  }

  // ---------- the tab box ----------
  const TABS = [['track', 'This month'], ['goals', 'Goals'], ['debts', 'Debts'], ['safety', 'Safety net'], ['jam', 'Jamiya'], ['wealth', 'Wealth and zakat'], ['two', 'Two currencies']];
  const TAB_HTML = { track: trackHtml, goals: goalsHtml, debts: debtsHtml, safety: safetyHtml, jam: jamHtml, wealth: wealthHtml, two: twoHtml };
  function renderMore() {
    const tab = $('mpTab'); if (!tab) return;
    const k = TAB_HTML[S.tab] ? S.tab : 'track';
    box.querySelectorAll('[data-tab]').forEach((b) => { const on = b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const a = document.activeElement, f = a && tab.contains(a) && a.dataset && a.dataset.b;
    let sel = null; try { sel = f && a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null; } catch { /* ignore */ }
    tab.innerHTML = TAB_HTML[k]();
    const hc = $('mpHomeCur'); if (hc) { FM.fillCurrencies(hc, T); hc.value = S.home.cur; }
    if (f) { const el = tab.querySelector(`[data-b="${CSS.escape(f)}"]`); if (el) { el.focus({ preventScroll: true }); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* ignore */ } } }
  }
  const COLL = { g: () => S.goals, d: () => S.debts, y: () => S.yearly, j: () => S.jam, wa: () => S.wealth.assets, wl: () => S.wealth.liab, tx: () => S.tx };
  function setBound(el) {
    const b = el.dataset.b, p = b.split('.'), v = el.type === 'checkbox' ? el.checked : el.value;
    if (p[0] === 'pend') { if (!pending) return; if (p[1] === 'cur') pending.cur = v; else { const r = pending.rows[+p[1]]; if (r) r[p[2]] = v; } return 'pend'; }
    if (p[0] === 'ess') { const ids = essIds().filter((x) => x !== p[1]); if (v) ids.push(p[1]); S.emerg.ess = ids; return; }
    if (COLL[p[0]]) {
      const it = COLL[p[0]]().find((x) => x.id === p[1]); if (!it) return;
      it[p[2]] = p[0] === 'j' && p[2] === 'home' ? !!v : v;
      if (p[0] === 'wa' && p[2] === 'type') it.zakat = !!ZAKAT_DEF[v];
      if (p[0] === 'tx' && p[2] === 'cat') { const k = learn(it); if (k) FM.toast(`${T('Also sorted')} ${k} ${T('more from the same place')}`); }
      return p[0];
    }
    let o = S; for (let i = 0; i < p.length - 1; i++) o = o[p[i]];
    o[p[p.length - 1]] = v;
    return p[0];
  }
  function putInPlan(kind, name, amount, kids) {
    snap();
    let n = S.items.find((x) => x.kind === kind);
    if (!n) { n = N(name, 0); n.kind = kind; S.items.push(n); }
    if (kids) { n.kids = kids; n.amount = 0; } else { n.kids = []; n.amount = String(r2(amount)); }
    save(); render();
    FM.toast(`${T('Added to your plan')}: ${n.name}`);
  }
  function moreClick(e) {
    const t = e.target.closest('[data-tab], [data-act]'); if (!t || !$('mpMore').contains(t)) return;
    if (t.dataset.tab) { S.tab = t.dataset.tab; save(); renderMore(); log('mp-tab-' + S.tab); return; }
    const a = t.dataset.act, id = t.dataset.id;
    const rm = (list) => { const i = list.findIndex((x) => x.id === id); if (i > -1) { snap(); list.splice(i, 1); } };
    const now = todayIso();
    switch (a) {
      case 'mprev': S.month = addM(S.month, -1); break;
      case 'mnext': S.month = addM(S.month, 1); break;
      case 'addtx': snap(); S.tx.push({ id: nid(), d: ym(now) === S.month ? now : `${S.month}-01`, desc: '', amt: '', cat: '' }); break;
      case 'deltx': rm(S.tx); break;
      case 'import': $('mpStmt').click(); return;
      case 'impall': if (pending) { const on = t.checked; pending.rows.forEach((r) => { r.keep = on; }); } renderMore(); return;
      case 'impok': if (pending) importOk(); return;
      case 'impno': pending = null; renderMore(); return;
      case 'addgoal': snap(); S.goals.push({ id: nid(), name: T('New goal'), target: '', saved: '', monthly: '', from: '', by: '' }); break;
      case 'delgoal': rm(S.goals); break;
      case 'adddebt': snap(); S.debts.push({ id: nid(), name: T('New debt'), bal: '', rate: '', min: '' }); break;
      case 'deldebt': rm(S.debts); break;
      case 'debtplan': putInPlan('debt', T('Debt payments'), S.debts.reduce((s, d) => s + num(d.min), 0) + num(S.debt.extra)); return;
      case 'addyear': snap(); S.yearly.push({ id: nid(), name: T('New yearly cost'), amt: '', m: new Date().getMonth() + 1 }); break;
      case 'yearchip': snap(); S.yearly.push({ id: nid(), name: t.dataset.name, amt: '', m: new Date().getMonth() + 1 }); break;
      case 'delyear': rm(S.yearly); break;
      case 'yearplan': putInPlan('yearly', T('Yearly costs (put aside)'), S.yearly.reduce((s, y) => s + num(y.amt), 0) / 12); return;
      case 'addjam': snap(); S.jam.push({ id: nid(), name: T('Jamiya'), share: '', members: '10', turn: '1', start: now.slice(0, 7), home: false }); break;
      case 'deljam': rm(S.jam); break;
      case 'jamplan': putInPlan('jam', T('Jamiya'), 0, S.jam.filter((j) => num(j.share)).map((j) => { const n = N(j.name, j.share); if (j.home && twoOn()) n.home = true; return n; })); return;
      case 'addasset': snap(); S.wealth.assets.push({ id: nid(), name: T('Bank account'), type: 'cash', amt: '', grams: '', karat: 21, zakat: true }); break;
      case 'delasset': rm(S.wealth.assets); break;
      case 'addliab': snap(); S.wealth.liab.push({ id: nid(), name: T('Owed'), amt: '', due: false }); break;
      case 'delliab': rm(S.wealth.liab); break;
      case 'nwsave': S.nw[now.slice(0, 7)] = r2(wealthCalc().net); FM.toast(T('Saved. Do it each month to see your net worth grow.')); break;
      case 'rate': getRate(); return;
      default: return;
    }
    save(); renderMore();
    if (/^add/.test(a)) { const rows = $('mpTab').querySelectorAll('input[data-b$=".name"], input[data-b$=".desc"]'); const last = rows[rows.length - 1]; if (last && a !== 'addtx') { last.focus(); last.select(); } else if (a === 'addtx') { const d = $('mpTab').querySelector(`input[data-b$=".desc"][value=""]`); if (d) d.focus(); } }
    log('mp-' + a);
  }
  async function getRate() {
    try {
      const r = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(S.cur)}`);
      const j = await r.json();
      const v = j && j.rates && j.rates[S.home.cur];
      if (!v) throw new Error('no rate');
      snap(); S.home.rate = String(Math.round(v * 10000) / 10000); save(); render();
      FM.toast(`1 ${S.cur} = ${S.home.rate} ${S.home.cur}`);
    } catch { FM.toast(T('Could not get the rate now. Type it yourself.'), 'error'); }
  }
  function moreInput(e) {
    const el = e.target; if (!el.dataset || !el.dataset.b || !$('mpMore').contains(el)) return;
    if (el.type === 'checkbox' && e.type === 'input') return;
    if (el.tagName === 'SELECT' && e.type === 'input') return;
    if (el.type === 'month' && e.type === 'input') return;
    const k = setBound(el);
    if (k !== 'pend') save();
    if (k === 'home') render(); else renderMore();
  }

  // ---------- events ----------
  box.addEventListener('focusin', (e) => { if (e.target.matches('.mp-row input, #mpIncome, #mpMore input, #mpMore select')) snap(); });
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
    if (t.dataset.hc) {
      const f = find(t.dataset.hc); if (!f) return;
      snap(); const a = num(f.n.amount);
      f.n.home = !f.n.home;
      if (a) f.n.amount = String(r2(f.n.home ? a * rate() : a / rate()));
      log('mp-hc'); return changed();
    }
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
  // ---------- load the plan (or start with the example) ----------
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; }
  if (!S || !Array.isArray(S.items)) S = sample();
  norm(S);

  $('mpDonut').insertAdjacentHTML('beforebegin', chartPicker(S.chart || 'donut'));
  $('mpSaved').insertAdjacentHTML('beforebegin', `<section class="pp-more mp-more" id="mpMore"><div class="mp-charts pp-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${esc(T(l))}</button>`).join('')}</div><div id="mpTab" role="tabpanel"></div></section><input type="file" id="mpStmt" accept=".csv,.txt,.xlsx,.xls,.pdf" hidden>`);
  $('mpMore').addEventListener('click', moreClick);
  box.addEventListener('click', (e) => { const hc = e.target.closest('.mp-card[data-tab]'); if (!hc) return; S.tab = hc.dataset.tab; save(); renderMore(); $('mpMore').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('mpMore').addEventListener('input', moreInput);
  $('mpMore').addEventListener('change', moreInput);
  $('mpStmt').onchange = () => { const f = $('mpStmt').files[0]; $('mpStmt').value = ''; if (f) importFile(f); };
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
  $('mpUndo').onclick = () => { if (!undo.length) return; S = norm(JSON.parse(undo.pop())); $('mpUndo').disabled = !undo.length; changed(); };
  $('mpTpl').onchange = () => {
    const k = $('mpTpl').value; $('mpTpl').value = '';
    if (!k || !confirm(T('Start from this template? Your plan items will be replaced. Your payments, goals and the rest stay.'))) return;
    snap();
    const t = template(k), keep = S;
    S = norm(Object.assign({}, keep, { cur: t.cur, income: t.income, items: t.items, home: t.home || Object.assign({}, keep.home, { on: false }) }));
    path = []; changed(); log('mp-tpl-' + k);
  };

  // ---------- plan file: take the work to another device ----------
  $('mpSaveFile').onclick = () => { FM.savePlanFile('fmt-money-planner', S, T('Money plan')); log('mp-savefile'); };
  $('mpOpenFile').onclick = async () => {
    let d;
    try { d = await FM.openPlanFile('fmt-money-planner'); } catch { alert(FM.noteProblem(T('This file is not a Money Planner file from this page.'))); return; }
    if (!d) return;
    if (!(d && Array.isArray(d.items))) { alert(FM.noteProblem(T('This file is not a Money Planner file from this page.'))); return; }
    snap(); S = norm(d); pending = null; path = []; save(); render(); log('mp-openfile');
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
      if (twoOn()) {
        ws.addRow([]);
        ws.addRow(['', `${T('Two currencies')}: 1 ${S.cur} = ${S.home.rate} ${hcur()}`]).font = { bold: true };
        for (const l of leafList().filter((x) => x.n.home)) { const r = ws.addRow(['', l.name, num(l.n.amount), hcur(), r2(num(l.n.amount) / rate()), S.cur]); r.getCell(3).numFmt = '#,##0.00'; r.getCell(5).numFmt = '#,##0.00'; }
      }
      // one sheet per tab that has something in it
      const used = new Set([ws.name.toLowerCase()]);
      const sheet = (name, head, widths) => {
        const s = wb.addWorksheet(FM.safeSheetName(T(name), used), { views: [{ rightToLeft: AR }] });
        used.add(s.name.toLowerCase());
        const hr = s.addRow(head.map((h) => T(h))); FM.styleHeaderRow(s, hr.number);
        s.columns.forEach((c, i) => { c.width = widths[i] || 14; });
        return s;
      };
      const fmt = (row, cols, f = '#,##0.00') => cols.forEach((c) => { row.getCell(c).numFmt = f; });
      const catName = (c) => (c === '_in' ? T('Money in') : c === '_skip' ? T('Not spending (between my accounts)') : c && find(c) ? find(c).n.name : T('Not sorted'));
      if (S.tx.length) {
        const sm = spentMap(S.month);
        const s1 = sheet('Plan vs spent', ['Item', 'Plan', 'Spent', 'Left / over'], [34, 14, 14, 14]);
        s1.getRow(1).getCell(1).value = `${T('Item')} · ${MONL(S.month)}`;
        for (const top of S.items) {
          const add = (n, d) => { const p = val(n), a = spentOf(n, sm.map); const r = s1.addRow([n.name, r2(p), r2(a), r2(p - a)]); r.getCell(1).alignment = { indent: d * 2 }; if (!d) r.font = { bold: true }; if (a > p + 0.005) r.getCell(4).font = { color: { argb: 'FFD23C3C' }, bold: !d }; fmt(r, [2, 3, 4]); };
          add(top, 0); if (top.kids.length) leavesOf(top).forEach((l) => add(l, 1));
        }
        if (sm.un) fmt(s1.addRow([T('Not sorted'), 0, r2(sm.un), r2(-sm.un)]), [2, 3, 4]);
        const s2 = sheet('Payments', ['Date', 'Description', 'Amount', 'Group'], [12, 44, 14, 28]);
        [...S.tx].sort((x, y) => (x.d < y.d ? -1 : 1)).forEach((x) => fmt(s2.addRow([x.d, x.desc, r2(num(x.amt)), catName(x.cat)]), [3]));
      }
      if (S.goals.length) {
        const s = sheet('Goals', ['Goal', 'Target', 'Saved now', 'Each month', 'By (optional)', 'Ready in'], [28, 14, 14, 14, 14, 16]);
        S.goals.forEach((g) => { const r = goalCalc(g); fmt(s.addRow([g.name, num(g.target), num(g.saved), r2(r.monthly), g.by ? MON(g.by) : '', r.done ? T('Reached') : r.when ? MON(r.when) : '']), [2, 3, 4]); });
      }
      if (S.debts.length) {
        const plan = simDebts(S.debts, num(S.debt.extra), S.debt.way), now = todayIso().slice(0, 7);
        const s = sheet('Debts', ['Debt', 'Still owed', 'Yearly rate %', 'Minimum each month', 'Paid off'], [28, 14, 14, 18, 16]);
        S.debts.forEach((d) => fmt(s.addRow([d.name, num(d.bal), num(d.rate), num(d.min), plan.off[d.id] ? MON(addM(now, plan.off[d.id])) : '']), [2, 4]));
        s.addRow([]);
        fmt(s.addRow([T('Extra each month'), num(S.debt.extra)]), [2]);
        fmt(s.addRow([T('Interest'), r2(plan.interest)]), [2]);
        s.addRow([T('Debt-free with your plan'), plan.never ? T('Never at this pace') : MON(addM(now, plan.months))]);
      }
      if (S.yearly.length) {
        const s = sheet('Costs that come once a year', ['Cost', 'Amount', 'Due in', 'Each month'], [30, 14, 14, 14]);
        S.yearly.forEach((y) => fmt(s.addRow([y.name, num(y.amt), MNAME(+y.m), r2(num(y.amt) / 12)]), [2, 4]));
      }
      if (S.jam.length) {
        const s = sheet('Jamiya', ['Name', 'Share each month', 'People', 'My turn', 'First month', 'You get', 'in'], [24, 16, 10, 10, 14, 14, 14]);
        S.jam.forEach((j) => { const r = jamCalc(j); fmt(s.addRow([j.name, r.share, r.n, r.turn, MON(r.start), r.payout, MON(r.when)]), [2, 6]); });
      }
      if (S.wealth.assets.length || S.wealth.liab.length) {
        const c = wealthCalc();
        const s = sheet('Wealth and zakat', ['Name', 'Type', 'Value'], [30, 22, 16]);
        S.wealth.assets.forEach((a) => fmt(s.addRow([a.name, T((ATYPES.find((x) => x[0] === a.type) || ATYPES[6])[1]) + (a.type === 'gold' ? ` · ${num(a.grams)} g ${a.karat || 24}K` : a.type === 'silver' ? ` · ${num(a.grams)} g` : ''), r2(assetVal(a))]), [3]));
        S.wealth.liab.forEach((l) => fmt(s.addRow([l.name, T('What you owe'), -num(l.amt)]), [3]));
        if (c.debts) fmt(s.addRow([T('Debts (from the Debts tab)'), T('What you owe'), -r2(c.debts)]), [3]);
        s.addRow([]);
        for (const [k, v] of [['Net worth', c.net], ['Nisab', c.nisab], ['Wealth that counts for zakat', c.zak], ['Zakat due (2.5%)', c.due]]) { const r = s.addRow([T(k), '', r2(v)]); r.font = { bold: true }; fmt(r, [3]); }
      }
      await FM.downloadWorkbook(wb, 'money-plan.xlsx');
      log('mp-xlsx');
    } catch (e) { FM.toast && FM.toast(e.message, 'error'); }
  };

  // ---------- PDF (print only the plan) ----------
  function monthPrint() {
    const sm = spentMap(S.month); if (!sm.all && !sm.inn) return '';
    const rows = S.items.map((n, i) => { const p = val(n), a = spentOf(n, sm.map); return `<tr class="d0"><td><i style="background:${colorOf(S.items, i, null)}"></i><span>${esc(n.name)}</span></td><td dir="ltr">${money(p)}</td><td dir="ltr">${money(a)}</td><td dir="ltr"${a > p + 0.005 ? ' style="color:#d23c3c"' : ''}>${a > p + 0.005 ? '+' + money(a - p) : money(p - a)}</td></tr>`; }).join('');
    return `<h2 style="margin:18px 0 6px;font-size:14pt">${esc(T('Plan vs spent'))} · ${esc(MONL(S.month))}</h2><table><thead><tr><th>${esc(T('Item'))}</th><th>${esc(T('Plan'))}</th><th>${esc(T('Spent'))}</th><th>${esc(T('Left / over'))}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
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
      ${monthPrint()}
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
