// Writes the everyday tool pages (no files: text, unit converters, Hijri dates, QR codes) from one template.
// Run from the repo root:  node tools/util-pages.mjs && node tools/layout.mjs && node tools/build.mjs
// Edit the page text here, not in the .html files (they are overwritten).
import fs from 'node:fs';
import vm from 'node:vm';
import { CATS, icon, byHref, CALC_GROUPS, calcGroupsNav } from './catalog.mjs';

const catName = (k) => CATS.find((c) => c.key === k).name;
const sb = {}; sb.globalThis = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync('assets/units-data.js', 'utf8'), sb);
const { U, convert, fmt } = sb.FMUnits;

const seg = (name, items) => `<div class="seg${items.length > 4 ? " wrap" : ""}" role="radiogroup">${items.map(([v, l, on]) =>
  `<label><input type="radio" name="${name}" value="${v}"${on ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;

// ------------------------------------------------------------------ bodies
function textBody(counter) {
  const stats = [['c', 'Characters with spaces'], ['cn', 'Characters without spaces'], ['w', 'Words'], ['s', 'Sentences'], ['l', 'Lines'], ['r', 'Reading time']]
    .map(([k, l]) => `<div><b id="st-${k}" translate="no">0</b><span>${l}</span></div>`).join('');
  const btn = (a, l) => `<button type="button" class="btn" data-tx="${a}">${l}</button>`;
  return `<section class="panel util-box tx${counter ? ' tx-counter' : ''}">
      ${counter ? `<div class="tx-stats">${stats}</div>` : ''}
      <textarea id="txIn" dir="auto" spellcheck="false" placeholder="Type or paste your text here" aria-label="Your text"></textarea>
      <div class="tx-groups">
        <div><h3>Change case</h3><div class="tx-btns">${btn('upper', 'UPPERCASE')}${btn('lower', 'lowercase')}${btn('title', 'Title Case')}${btn('sentence', 'Sentence case')}${btn('swap', 'Swap case')}${btn('camel', 'camelCase')}${btn('snake', 'snake_case')}${btn('kebab', 'kebab-case')}</div></div>
        <div><h3>Clean up</h3><div class="tx-btns">${btn('spaces', 'Remove extra spaces')}${btn('breaks', 'Remove line breaks')}${btn('empty', 'Remove empty lines')}${btn('dupes', 'Remove duplicate lines')}${btn('sort', 'Sort lines A → Z')}${btn('tashkeel', 'Remove Arabic diacritics')}</div></div>
        ${counter ? '' : `<div class="tx-count"><h3>Counter</h3><div class="tx-stats">${stats}</div></div>`}
      </div>
      <div class="tx-foot">
        <button type="button" class="btn primary" id="txCopy">Copy text</button>
        <button type="button" class="btn" id="txSave">Download .txt</button>
        <button type="button" class="btn ghost" id="txUndo" disabled>Undo</button>
        <button type="button" class="btn ghost" id="txClear">Clear</button>
        <span class="tx-msg" id="txMsg" role="status"></span>
      </div>
    </section>`;
}

function convBody(c) {
  const tabs = c.hub ? `<div class="conv-tabs">${seg('convCat', [...Object.entries(U).map(([k, v], i) => [k, v.name, i === 0]), ['date', 'Hijri date']])}</div>` : '';
  return `<section class="panel util-box conv" id="conv" data-cat="${c.cat}" data-from="${c.from}" data-to="${c.to}"${c.hub ? ' data-hub="1"' : ''}>
      ${tabs}
      <div id="convMain">
      <div class="conv-row">
        <label class="conv-side"><input type="text" inputmode="decimal" id="convA" value="1" dir="ltr" aria-label="Value to convert"><select id="convUA" aria-label="From"></select></label>
        <button type="button" class="conv-swap" id="convSwap" aria-label="Swap units" title="Swap units">⇄</button>
        <label class="conv-side"><input type="text" inputmode="decimal" id="convB" dir="ltr" aria-label="Result"><select id="convUB" aria-label="To"></select></label>
      </div>
      <p class="conv-formula" id="convFormula" dir="ltr" translate="no"></p>
      <div class="conv-all"><h3>The same value in every unit</h3><ul id="convAll"></ul></div>
      </div>
      ${c.hub ? `<div id="convDate" class="hj" hidden>${hijriInner()}</div>` : ''}
    </section>
    ${c.hub ? popularLinks() : ''}`;
}

function convTable(c) {
  if (!c.table) return '';
  const rows = (from, to, vals) => vals.map((v) => `<tr><td>${fmt(v)}</td><td>${fmt(convert(c.cat, from, to, v))}</td></tr>`).join('');
  const th = (u) => `<th><span>${U[c.cat].units[u].name}</span> <span translate="no">(${U[c.cat].units[u].sym})</span></th>`;
  const t = (from, to, vals) => `<table class="conv-tbl" dir="ltr"><thead><tr>${th(from)}${th(to)}</tr></thead><tbody translate="no">${rows(from, to, vals)}</tbody></table>`;
  return `<section class="panel conv-tables">
      <h2>Conversion tables</h2>
      <p class="conv-formula" dir="ltr" translate="no">1 ${U[c.cat].units[c.from].sym} = ${fmt(convert(c.cat, c.from, c.to, 1))} ${U[c.cat].units[c.to].sym} · 1 ${U[c.cat].units[c.to].sym} = ${fmt(convert(c.cat, c.to, c.from, 1))} ${U[c.cat].units[c.from].sym}</p>
      <div class="conv-tbls">${t(c.from, c.to, c.table)}${t(c.to, c.from, c.table2 || c.table)}</div>
    </section>`;
}

function hijriBody() {
  return `<section class="panel util-box hj">${hijriInner()}</section>`;
}
function hijriInner() {
  return `
      <div class="hj-today" id="hjToday" aria-live="polite"></div>
      <div class="hj-grid">
        <div class="hj-card">
          <h2>Gregorian to Hijri</h2>
          <input type="date" id="gIn" aria-label="Gregorian date">
          <div class="hj-out" id="gOut"></div>
        </div>
        <div class="hj-card">
          <h2>Hijri to Gregorian</h2>
          <div class="hj-in">
            <input type="number" id="hD" min="1" max="30" placeholder="Day" aria-label="Hijri day">
            <select id="hM" aria-label="Hijri month"></select>
            <input type="number" id="hY" min="1300" max="1600" placeholder="Year" aria-label="Hijri year">
          </div>
          <div class="hj-out" id="hOut"></div>
        </div>
      </div>
      <div class="opt"><span class="opt-label">Calendar</span>${seg('hjCal', [['islamic-umalqura', 'Umm al-Qura (Saudi Arabia)', true], ['islamic-civil', 'Standard (civil)']])}</div>
      <p class="hint">Some countries start a month one day earlier or later, after the moon is sighted.</p>`;
}

// Links from the unit converter to the single-conversion pages (they are not in the menus any more).
function popularLinks() {
  const L = [['kg-to-lbs.html', 'Kg to Lbs'], ['cm-to-inches.html', 'Cm to Inches'], ['meters-to-feet.html', 'Meters to Feet'], ['km-to-miles.html', 'Km to Miles'], ['sqm-to-sqft.html', 'Square Meters to Square Feet'], ['feddan-to-sqm.html', 'Feddan to Square Meters'], ['celsius-to-fahrenheit.html', 'Celsius to Fahrenheit'], ['liters-to-gallons.html', 'Liters to Gallons'], ['lbs-to-kg.html', 'Lbs to Kg'], ['inches-to-cm.html', 'Inches to Cm'], ['feet-to-meters.html', 'Feet to Meters'], ['miles-to-km.html', 'Miles to Km'], ['sqft-to-sqm.html', 'Square Feet to Square Meters'], ['qirat-to-sqm.html', 'Qirat to Square Meters'], ['fahrenheit-to-celsius.html', 'Fahrenheit to Celsius'], ['hijri-converter.html', 'Hijri Date Converter'], ['hijri-date-today.html', 'Today’s Hijri Date']];
  return `<section class="conv-popular"><h2>Popular conversions, with ready tables</h2><div class="chips">${L.map(([h, n]) => `<a class="chip" href="${h}">${n}</a>`).join('')}</div></section>`;
}

function qrBody() {
  const f = (t, html) => `<div class="qr-fields" data-qt="${t}"${t === 'url' ? '' : ' hidden'}>${html}</div>`;
  const inp = (id, l, type = 'text', ph = '', extra = '') => `<label class="opt"><span class="opt-label">${l}</span><input type="${type}" id="${id}" placeholder="${ph}"${extra}></label>`;
  return `<section class="util-split qr">
      <div class="panel">
        ${seg('qrType', [['url', 'Link', true], ['text', 'Text'], ['wifi', 'Wi-Fi'], ['wa', 'WhatsApp'], ['tel', 'Phone'], ['email', 'Email'], ['vcard', 'Contact']])}
        ${f('url', inp('qUrl', 'Link', 'url', 'https://example.com', ' dir="ltr" value="https://filemanagertoolkit.com"'))}
        ${f('text', '<label class="opt"><span class="opt-label">Text</span><textarea id="qText" rows="4" dir="auto" placeholder="Any text"></textarea></label>')}
        ${f('wifi', inp('qSsid', 'Network name', 'text', '', ' dir="auto"') + inp('qPass', 'Password', 'text', '', ' dir="ltr"') + `<div class="opt"><span class="opt-label">Security</span>${seg('qEnc', [['WPA', 'WPA/WPA2', true], ['WEP', 'WEP'], ['nopass', 'None']])}</div><label class="check"><input type="checkbox" id="qHidden"> Hidden network</label>`)}
        ${f('wa', inp('qWaNum', 'Phone number with country code', 'tel', '971501234567', ' dir="ltr"') + '<label class="opt"><span class="opt-label">Message (optional)</span><textarea id="qWaMsg" rows="3" dir="auto"></textarea></label>')}
        ${f('tel', inp('qTel', 'Phone number', 'tel', '+971501234567', ' dir="ltr"'))}
        ${f('email', inp('qMail', 'Email address', 'email', 'name@example.com', ' dir="ltr"') + inp('qSubj', 'Subject (optional)', 'text', '', ' dir="auto"') + '<label class="opt"><span class="opt-label">Message (optional)</span><textarea id="qBody" rows="3" dir="auto"></textarea></label>')}
        ${f('vcard', inp('qName', 'Full name', 'text', '', ' dir="auto"') + inp('qOrg', 'Company', 'text', '', ' dir="auto"') + inp('qTitle', 'Job title', 'text', '', ' dir="auto"') + inp('qPhone', 'Phone', 'tel', '', ' dir="ltr"') + inp('qVmail', 'Email', 'email', '', ' dir="ltr"') + inp('qWeb', 'Website', 'url', '', ' dir="ltr"'))}
        <details class="more qr-style" open>
          <summary>Style</summary>
          <div class="qr-colors">
            <label class="opt"><span class="opt-label">Colour</span><input type="color" id="qFg" value="#111827"></label>
            <label class="opt"><span class="opt-label">Background</span><input type="color" id="qBg" value="#ffffff"></label>
            <label class="check"><input type="checkbox" id="qTransparent"> Transparent background</label>
          </div>
          <div class="opt"><span class="opt-label">Size</span>${seg('qSize', [['512', '512 px'], ['1024', '1024 px', true], ['2048', '2048 px']])}</div>
          <div class="opt"><span class="opt-label">Error correction</span>${seg('qEc', [['L', 'Low'], ['M', 'Medium', true], ['Q', 'Good'], ['H', 'High']])}</div>
          <div class="opt"><span class="opt-label">Logo in the middle (optional)</span><div class="inline"><button type="button" class="btn" id="qLogoBtn">Choose a logo</button><button type="button" class="btn ghost" id="qLogoDel" hidden>Remove logo</button></div><input type="file" id="qLogo" accept="image/*" hidden></div>
        </details>
      </div>
      <div class="panel qr-out">
        <div class="qr-stage"><canvas id="qrCanvas" width="1024" height="1024" aria-label="QR code preview"></canvas></div>
        <p class="qr-note" id="qrNote" role="status"></p>
        <div class="dl-row">
          <button type="button" class="btn primary" id="qPng">Download PNG</button>
          <button type="button" class="btn" id="qSvg">Download SVG</button>
          <button type="button" class="btn ghost" id="qCopy">Copy image</button>
        </div>
        <p class="hint">The QR code holds your link or text itself, not a redirect, so it keeps working forever. Test it with your phone camera before you print.</p>
      </div>
    </section>`;
}

const num = (id, val = '', extra = '') => `<input type="text" inputmode="decimal" id="${id}" value="${val}" dir="ltr" translate="no" autocomplete="off"${extra}>`;

// Every calculator page starts with the grouped tab bar (groups are in tools/catalog.mjs CALC_GROUPS).
const calcNav = (cur) => calcGroupsNav(cur);
function percentBody() {
  const card = (k, q, out = '') => `<div class="pc-card" data-pc="${k}"><p class="pc-q">${q}</p><output class="pc-out" id="pc-${k}" role="status">${out}</output></div>`;
  return `${calcNav('percentage-calculator.html')}
    <section class="pc-grid">
      ${card('of', `<span>What is</span> ${num('pcOfA', '15')} <span>% of</span> ${num('pcOfB', '200')}<span>?</span>`)}
      ${card('what', `${num('pcWhatA', '30')} <span>is what percent of</span> ${num('pcWhatB', '200')}<span>?</span>`)}
      ${card('change', `<span>Percentage change from</span> ${num('pcChA', '80')} <span>to</span> ${num('pcChB', '100')}`)}
      ${card('inc', `${num('pcIncA', '200')} <span>increased by</span> ${num('pcIncB', '10')} <span>%</span>`)}
      ${card('dec', `${num('pcDecA', '200')} <span>decreased by</span> ${num('pcDecB', '10')} <span>%</span>`)}
      ${card('disc', `<span>Price</span> ${num('pcDiscA', '250')} <span>with a discount of</span> ${num('pcDiscB', '20')} <span>%</span>`)}
    </section>
    <p class="hint pc-hint">Click a result to copy it.</p>`;
}


function plannerBody() {
  const cur = [['AED', 'AED'], ['SAR', 'SAR'], ['EGP', 'EGP'], ['KWD', 'KWD'], ['QAR', 'QAR'], ['OMR', 'OMR'], ['BHD', 'BHD'], ['JOD', 'JOD'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP']];
  return `${calcNav('money-planner.html')}
    <section class="panel util-box mp" id="mp">
      <div class="mp-top">
        <label class="mp-inc"><span>Monthly income</span><input type="text" inputmode="decimal" id="mpIncome" dir="ltr" value="15000" aria-label="Monthly income"></label>
        <label class="mp-cur"><span>Currency</span><select id="mpCur">${cur.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label class="mp-cur"><span>Template</span><select id="mpTpl"><option value="">Start from a template…</option><option value="sample">Example plan</option><option value="503020">50/30/20 rule</option><option value="expat">Working abroad, sending money home</option><option value="home">Family budget at home</option><option value="abroad">Living in Europe or the US</option></select></label>
        <div class="mp-tools">
          <button type="button" class="btn" id="mpXlsx">Download Excel</button>
          <button type="button" class="btn" id="mpPdf">Download PDF</button>
          <button type="button" class="btn ghost" id="mpSaveFile">Save file</button>
          <button type="button" class="btn ghost" id="mpOpenFile">Open file</button>
          <button type="button" class="btn ghost" id="mpUndo">Undo</button>

        </div>
      </div>
      <div class="mp-cards" id="mpCards"></div>
      <nav class="mp-path" id="mpPath" aria-label="Where you are"></nav>
      <div class="mp-main">
        <div class="mp-chart"><svg id="mpDonut" viewBox="0 0 240 240" role="img" aria-label="Your money plan as a circle"></svg><p class="hint">Click a colour to open its breakdown.</p></div>
        <div class="mp-list">
          <div class="mp-head"><span></span><span>Name</span><span>Amount</span><span>Share</span><span></span></div>
          <div id="mpRows"></div>
          <button type="button" class="btn mp-add" id="mpAdd">+ Add item</button>
          <p class="mp-check" id="mpCheck" role="status"></p>
        </div>
      </div>
      <p class="mp-saved" id="mpSaved">Your plan is saved on this device only. Use Save file to open it on another device.</p>
    </section>`;
}


function projectBody() {
  const cur = ['AED', 'SAR', 'EGP', 'KWD', 'QAR', 'OMR', 'BHD', 'JOD', 'USD', 'EUR', 'GBP'];
  return `${bcNav('project-planner.html')}
    <section class="panel util-box mp pp" id="pp">
      <div class="mp-top">
        <label class="pp-pname"><span>Project name</span><input type="text" id="ppName" value="Villa" aria-label="Project name"></label>
        <label class="mp-cur"><span>Currency</span><select id="ppCur">${cur.map((v) => `<option value="${v}">${v}</option>`).join('')}</select></label>
        <label class="mp-cur"><span>Template</span><select id="ppTpl"><option value="">Start from a template…</option><option value="villa">Villa</option><option value="fitout">Apartment fit-out</option><option value="discipline">Building by discipline</option><option value="empty">Empty project</option></select></label>
        <div class="mp-tools">
          <button type="button" class="btn" id="ppXlsx">Download Excel</button>
          <button type="button" class="btn" id="ppPdf">Download PDF</button>
          <button type="button" class="btn ghost" id="ppMsp" title="Opens in Microsoft Project">MS Project file</button>
          <button type="button" class="btn ghost" id="ppSaveFile">Save file</button>
          <button type="button" class="btn ghost" id="ppOpenFile">Open file</button>
          <button type="button" class="btn ghost" id="ppUndo">Undo</button>
        </div>
      </div>
      <div class="mp-cards pp-cards" id="ppCards"></div>
      <nav class="mp-path" id="ppPath" aria-label="Where you are"></nav>
      <div class="pp-main">
        <div class="mp-chart"><svg id="ppDonut" viewBox="0 0 240 240" role="img" aria-label="Budget by trade as a circle"></svg><p class="hint">Click a colour or a bar to open its tasks.</p></div>
        <div id="ppGantt"></div>
      </div>
      <div id="ppRows"></div>
      <button type="button" class="btn mp-add" id="ppAdd">+ Add section</button>
      <div class="pp-velog" id="ppVeLog"></div>
      <p class="mp-saved" id="ppSaved">Your project is saved on this device only. Use Save file to open it on another device.</p>
    </section>`;
}

function vatBody(rate = '5') {
  const rates = [['5', 'UAE, Oman'], ['10', 'Bahrain'], ['14', 'Egypt'], ['15', 'Saudi Arabia'], ['16', 'Jordan'], ['20', 'UK, Morocco']];
  const res = (id, l) => `<button type="button" class="vat-res" id="${id}" data-copy=""><span>${l}</span><b dir="ltr" translate="no">0.00</b></button>`;
  return `${calcNav('vat-calculator.html')}
    <section class="panel util-box vat">
      ${seg('vatMode', [['add', 'Add VAT', true], ['remove', 'Remove VAT (the price includes VAT)']])}
      <div class="vat-in">
        <label class="opt"><span class="opt-label">Amount</span>${num('vAmt', '1000')}</label>
        <label class="opt vat-rate"><span class="opt-label">VAT rate (%)</span>${num('vRate', rate)}</label>
      </div>
      <div class="vat-rates" role="group" aria-label="VAT rate">${rates.map(([r, c]) => `<button type="button" class="chip" data-rate="${r}"><b translate="no">${r}%</b><small>${c}</small></button>`).join('')}</div>
      <div class="vat-out">
        ${res('vNet', 'Amount without VAT')}
        ${res('vVat', 'VAT')}
        ${res('vTot', 'Total with VAT')}
      </div>
      <p class="vat-formula" id="vFormula" dir="ltr" translate="no"></p>
      <p class="hint">Click a number to copy it. Need a full invoice? <a href="invoice-generator.html">Make one with the Invoice Generator</a>.</p>
    </section>`;
}

function passwordBody() {
  const chk = (id, l, on = true) => `<label class="check"><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${l}</label>`;
  return `<section class="panel util-box pw">
      <div class="pw-out">
        <input type="text" id="pwOut" readonly dir="ltr" translate="no" aria-label="Your new password" spellcheck="false">
        <button type="button" class="btn ghost pw-new" id="pwNew" aria-label="New password" title="New password">↻</button>
        <button type="button" class="btn primary" id="pwCopy">Copy</button>
      </div>
      <div class="pw-meter" aria-hidden="true"><i id="pwBar"></i></div>
      <p class="pw-strength" id="pwStrength" role="status"></p>
      <label class="opt pw-len"><span class="opt-label">Length</span><input type="range" id="pwLen" min="6" max="64" value="16"><b id="pwLenV" translate="no">16</b></label>
      <div class="pw-checks">
        ${chk('pwUp', 'Uppercase (A–Z)')}${chk('pwLow', 'Lowercase (a–z)')}${chk('pwNum', 'Numbers (0–9)')}${chk('pwSym', 'Symbols (!@#$…)')}${chk('pwSimilar', 'Avoid look-alike characters (O 0 l 1 I)', false)}
      </div>
      <div class="pw-more"><h3>More passwords</h3><ul id="pwList"></ul></div>
    </section>`;
}

function invoiceBody() {
  const inp = (id, l, type = 'text', extra = '') => `<label class="opt"><span class="opt-label">${l}</span><input type="${type}" id="${id}" dir="auto"${extra}></label>`;
  const area = (id, l, rows = 2) => `<label class="opt"><span class="opt-label">${l}</span><textarea id="${id}" rows="${rows}" dir="auto"></textarea></label>`;
  const cur = ['AED', 'SAR', 'EGP', 'KWD', 'QAR', 'BHD', 'OMR', 'JOD', 'USD', 'EUR', 'GBP'];
  return `<section class="util-split inv">
      <div class="panel inv-form">
        <fieldset><legend>Invoice</legend>
          <div class="opt"><span class="opt-label">Invoice language</span>${seg('invLang', [['en', 'English'], ['ar', 'العربية'], ['both', 'English + العربية']])}</div>
          <div class="inv-row2">
            ${inp('iNo', 'Invoice number', 'text', ' value="INV-0001"')}
            <label class="opt"><span class="opt-label">Currency</span><select id="iCur" translate="no">${cur.map((c) => `<option>${c}</option>`).join('')}</select></label>
          </div>
          <div class="inv-row2">
            ${inp('iDate', 'Date', 'date')}
            ${inp('iDue', 'Due date (optional)', 'date')}
          </div>
        </fieldset>
        <fieldset><legend>From (your business)</legend>
          ${inp('sName', 'Business name')}
          ${area('sAddr', 'Address')}
          <div class="inv-row2">${inp('sTrn', 'Tax number (TRN)')}${inp('sPhone', 'Phone', 'tel')}</div>
          ${inp('sMail', 'Email', 'email')}
          <div class="opt"><span class="opt-label">Logo (optional)</span><div class="inline"><button type="button" class="btn" id="sLogoBtn">Choose a logo</button><button type="button" class="btn ghost" id="sLogoDel" hidden>Remove logo</button></div><input type="file" id="sLogo" accept="image/*" hidden></div>
        </fieldset>
        <fieldset><legend>Bill to</legend>
          ${inp('cName', 'Customer name')}
          ${area('cAddr', 'Address')}
          ${inp('cTrn', 'Customer tax number (optional)')}
        </fieldset>
        <fieldset><legend>Items</legend>
          <div class="inv-items" id="iItems"></div>
          <button type="button" class="btn" id="iAdd">+ Add item</button>
          <div class="inv-row2">
            <label class="opt"><span class="opt-label">Discount (amount)</span>${num('iDisc', '0')}</label>
            <label class="opt"><span class="opt-label">VAT rate (%)</span>${num('iVat', '5')}</label>
          </div>
          ${area('iNotes', 'Notes or payment terms (optional)', 3)}
        </fieldset>
      </div>
      <div class="inv-side">
        <div class="inv-paper" id="invPaper" translate="no"></div>
        <div class="dl-row">
          <button type="button" class="btn primary" id="iPdf">Download PDF</button>
          <button type="button" class="btn" id="iNew">New invoice</button>
          <button type="button" class="btn ghost" id="iReset">Clear all</button>
        </div>
        <p class="hint">Download PDF opens the print window: choose <b>Save as PDF</b>. Your details are kept in this browser for next time, never uploaded.</p>
      </div>
    </section>`;
}

// ------------------------------------------------------------------ pages
const convHow = ['<b>Type a number</b> in either box. The other box updates as you type.', '<b>Pick other units</b> from the lists, or press ⇄ to swap them.', '<b>Copy any result</b>: click a value in the list to copy it.'];
const convFaqCommon = ['Is this converter free?', 'Yes, free and without sign-up. It works in your browser, even offline once the page has loaded.'];
const lin = (a, b, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => +(a + i * step).toFixed(4));


// Links between related landing pages (shown under the tool).
const linkRow = (title, L) => `<section class="conv-popular"><h2>${title}</h2><div class="chips">${L.map(([h, n]) => `<a class="chip" href="${h}">${n}</a>`).join('')}</div></section>`;
const vatLinks = linkRow('VAT calculator for your country', [['vat-calculator-uae.html', 'UAE VAT Calculator (5%)'], ['vat-calculator-saudi.html', 'Saudi VAT Calculator (15%)'], ['vat-calculator-egypt.html', 'Egypt VAT Calculator (14%)'], ['vat-calculator.html', 'VAT Calculator, any rate']]);
const hijriLinks = linkRow('More date tools', [['hijri-date-today.html', 'Today’s Hijri Date'], ['hijri-converter.html', 'Hijri Date Converter']]);
function hijriMonths() {
  const M = [['Muharram', '30'], ['Safar', '29'], ['Rabi al-Awwal', '30'], ['Rabi al-Thani', '29'], ['Jumada al-Ula', '30'], ['Jumada al-Akhirah', '29'], ['Rajab', '30'], ['Shaban', '29'], ['Ramadan', '30'], ['Shawwal', '29'], ['Dhu al-Qadah', '30'], ['Dhu al-Hijjah', '29 / 30']];
  return `<section class="panel conv-tables">
      <h2>The 12 Hijri months</h2>
      <p class="hint">In the tabular (civil) calendar the months take turns at 30 and 29 days. In Umm al-Qura and in countries that follow the moon sighting, any month can have 29 or 30 days.</p>
      <table class="conv-tbl"><thead><tr><th>#</th><th>Month</th><th>Days (civil)</th></tr></thead><tbody>${M.map(([m, d], i) => `<tr><td translate="no">${i + 1}</td><td>${m}</td><td translate="no">${d}</td></tr>`).join('')}</tbody></table>
    </section>`;
}
function vatCountry(o) {
  return {
    file: o.file, script: 'calc.js', cat: 'calc', icon: 'vat', body: vatBody(o.rate), extra: vatLinks,
    title: o.title, desc: o.desc, h1: o.h1, sub: o.sub,
    howto: [`<b>Choose</b> Add VAT, or Remove VAT if your price already includes the ${o.rate}%.`, '<b>Type the amount</b>. The rate is already set for you.', '<b>Read</b> the amount without VAT, the VAT and the total. Click a number to copy it.'],
    faq: o.faq,
  };
}

// ------------------------------------------------------------------ construction calculators (buildcalc.js)
const bcNav = (cur) => calcGroupsNav(cur);
const bcT = (i, m) => `<span class="bc-t" data-i="${i}" data-m="${m}">${i}</span>`;
const bcU = (i, m) => `<span class="bc-u" data-i="${i}" data-m="${m}" translate="no">${i}</span>`;
const bcUnits = `<div class="bc-top"><span class="opt-label">Units</span>${seg('bcUnits', [['i', 'Feet and inches', true], ['m', 'Meters']])}</div>`;
const qa = (v) => String(v).replace(/"/g, '&quot;');
const bcIn = (id, label, val = '', unit = '', extra = '') => `<label class="bc-f"><span>${label}${unit ? ` <small>(${unit})</small>` : ''}</span><input type="text" id="${id}" value="${qa(val)}" inputmode="decimal" dir="ltr" autocomplete="off" data-save${extra}></label>`;
const bcLen = (id, label, val, base) => `<label class="bc-f"><span>${label} <small>(${bcU(base, base === 'ft' ? 'm' : 'cm')})</small></span><input type="text" id="${id}" value="${qa(val)}" dir="ltr" autocomplete="off" spellcheck="false" data-len="${base}" data-save></label>`;
const bcChips = (id, list) => `<div class="chips bc-chips">${list.map(([v, l, vm]) => `<button type="button" class="chip" data-set="${id}" ${vm !== undefined ? `data-val-i="${qa(v)}" data-val-m="${vm}"` : `data-val="${qa(v)}"`}>${l}</button>`).join('')}</div>`;
const bcActions = `<div class="bc-actions">
        <button type="button" class="btn primary" id="bcXlsx">Download Excel</button>
        <button type="button" class="btn" id="bcLink">Copy link to this calculation</button>
        <button type="button" class="btn ghost" id="bcReset">Start over</button>
      </div>`;
const bcTip = '<p class="hint bc-tip">Type feet and inches any way you like: <code>12\' 6"</code>, <code>12 6</code>, <code>12.5</code> or <code>6 1/2"</code>. Or switch to meters.</p>';

function areaBody() {
  return `${bcNav('square-footage-calculator.html')}
    <section class="panel util-box bc" data-bc="area">
      ${bcUnits}
      <div id="bcRows" class="bc-rows"></div>
      <div class="bc-addbar"><button type="button" class="btn" id="bcAdd">+ Add another room or area</button><button type="button" class="btn ghost" id="bcAddL">+ Add an L-shaped room</button></div>
      ${bcTip}
      <div class="bc-set">
        <div>${bcIn('bcWaste', 'Extra for waste', '', '%')}${bcChips('bcWaste', [['0', 'None'], ['5', '5%'], ['10', '10%'], ['15', '15%']])}<p class="hint">Flooring and tile: 10%. Diagonal or patterned layouts: 15%.</p></div>
        <div>${bcIn('bcBox', 'Coverage of one box or bundle', '', bcU('sq ft', 'm²'), ' data-conv="area"')}<p class="hint">Printed on the box, for example 20 sq ft.</p></div>
        <div>${bcIn('bcPrice', bcT('Price per sq ft', 'Price per m²'), '', '', ' data-conv="areaPrice"')}</div>
      </div>
      <div id="bcOut" class="bc-out" aria-live="polite"></div>
      ${bcActions}
    </section>`;
}

function concreteBody() {
  const bag = (sys, sizes, d) => `<div class="seg" role="radiogroup" data-bags="${sys}">${sizes.map((s) => `<label><input type="radio" name="bcBag" value="${s}" data-sys="${sys}"${s === d ? ' data-def checked' : ''} data-save><span translate="no">${s} ${sys === 'i' ? 'lb' : 'kg'}</span></label>`).join('')}</div>`;
  return `${bcNav('concrete-calculator.html')}
    <section class="panel util-box bc" data-bc="concrete">
      ${bcUnits}
      <div id="bcRows" class="bc-rows"></div>
      <div class="bc-addbar"><button type="button" class="btn" id="bcAdd">+ Add another pour (slab, footing, column, stairs)</button></div>
      ${bcTip}
      <div class="bc-set">
        <div>${bcIn('bcWaste', 'Extra for waste and spillage', '10', '%')}${bcChips('bcWaste', [['5', '5%'], ['10', '10%'], ['15', '15%']])}<p class="hint">Flat slab on a good base: 5%. Most jobs: 10%. Uneven ground, steps or a pump: 15%.</p></div>
        <div><span class="opt-label">Bag size</span>${bag('i', [40, 60, 80], 80)}${bag('m', [20, 25, 40], 25)}</div>
        <div>${bcIn('bcPrice', bcT('Ready-mix price per yd³', 'Ready-mix price per m³'), '', '', ' data-conv="volPrice"')}</div>
        <div>${bcIn('bcBagPrice', 'Price per bag')}</div>
      </div>
      <div id="bcOut" class="bc-out" aria-live="polite"></div>
      ${bcActions}
    </section>`;
}

function roofBody() {
  return `${bcNav('roof-pitch-calculator.html')}
    <section class="panel util-box bc" data-bc="roof">
      ${bcUnits}
      <div class="bc-set bc-roof">
        <div class="bc-wide"><span class="opt-label">I know the</span>${seg('bcPitchMode', [['pitch', 'Pitch (x in 12)', true], ['angle', 'Angle'], ['rr', 'Rise and run']]).replace(/type="radio"/g, 'type="radio" data-save')}</div>
        <div data-pm="pitch">${bcIn('bcPitch', 'Rise for every 12 of run', '6', '/12')}${bcChips('bcPitch', [['3', '3/12'], ['4', '4/12'], ['6', '6/12'], ['8', '8/12'], ['10', '10/12'], ['12', '12/12']])}</div>
        <div data-pm="angle" hidden>${bcIn('bcAngle', 'Roof angle', '26.6', '°')}</div>
        <div data-pm="rr" hidden>${bcLen('bcRise', 'Rise', '6"', 'in')}${bcLen('bcRun', 'Run', '12"', 'in')}</div>
        <div class="bc-measure" id="bcMeasure" hidden>
          <button type="button" class="btn" id="bcMeasureBtn">📱 Measure the pitch with your phone</button>
          <div id="bcMeasureLive" hidden><p class="hint">Lay the phone flat on the roof or a rafter. Read the angle, then press Use.</p><b id="bcMeasureVal" dir="ltr" translate="no">–</b> <button type="button" class="btn sm primary" id="bcMeasureUse">Use this angle</button></div>
        </div>
        <div class="bc-wide"><span class="opt-label">Roof type</span>${seg('bcRoofType', [['gable', 'Gable (2 sides)', true], ['hip', 'Hip (4 sides)'], ['shed', 'Shed (1 side)']]).replace(/type="radio"/g, 'type="radio" data-save')}</div>
        <div>${bcLen('bcSpan', 'Building width (wall to wall)', "30'", 'ft')}</div>
        <div>${bcLen('bcLen', 'Building length (along the ridge)', "40'", 'ft')}</div>
        <div>${bcLen('bcOh', 'Overhang (level distance past the wall)', '12"', 'in')}</div>
        <div>${bcIn('bcWaste', 'Waste', '10', '%')}${bcChips('bcWaste', [['10', 'Gable 10%'], ['15', 'Hip 15%']])}</div>
        <div>${bcIn('bcBps', 'Bundles per square', '3')}<p class="hint">Most 3-tab and architectural shingles: 3. Check the wrapper.</p></div>
      </div>
      <div id="bcOut" class="bc-out" aria-live="polite"></div>
      ${bcActions}
    </section>`;
}
function pitchTable() {
  const rows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18].map((r) => {
    const a = Math.atan(r / 12) * 180 / Math.PI, m = Math.sqrt(1 + (r / 12) ** 2);
    return `<tr><td>${r}/12</td><td>${a.toFixed(1)}°</td><td>${(r / 12 * 100).toFixed(1)}%</td><td>${m.toFixed(3)}</td></tr>`;
  }).join('');
  return `<section class="conv-table"><h2>Roof pitch chart: angle and rafter multiplier</h2>
      <div class="table-wrap"><table><thead><tr><th>Pitch</th><th>Angle</th><th>Slope</th><th>Multiplier</th></tr></thead><tbody translate="no">${rows}</tbody></table></div>
      <p class="hint">Rafter length = run × multiplier. Roof area = flat area (with overhangs) × multiplier.</p></section>`;
}

function linearBody() {
  return `${bcNav('linear-feet-calculator.html')}
    <section class="panel util-box bc" data-bc="linear">
      ${bcUnits}
      <div class="bc-top"><span class="opt-label">I want to</span>${seg('bcLinMode', [['pieces', 'Add up pieces and plan the boards', true], ['area', 'Cover an area with boards'], ['board', 'Work out board feet']]).replace(/type="radio"/g, 'type="radio" data-save')}</div>
      <div data-lin="pieces board"><div id="bcRows" class="bc-rows"></div>
        <div class="bc-addbar"><button type="button" class="btn" id="bcAdd">+ Add another piece</button></div>${bcTip}</div>
      <div class="bc-set">
        <div data-lin="area">${bcIn('bcArea', 'Area to cover', '120', bcU('sq ft', 'm²'), ' data-conv="area"')}</div>
        <div data-lin="area">${bcLen('bcBw', 'Board width (what it covers)', '5 1/2"', 'in')}</div>
        <div data-lin="area">${bcLen('bcGap', 'Gap between boards', '0', 'in')}</div>
        <div data-lin="area">${bcIn('bcWaste', 'Waste', '10', '%')}${bcChips('bcWaste', [['5', '5%'], ['10', '10%'], ['15', '15%']])}</div>
        <div data-lin="pieces area">${bcLen('bcStock', 'Board length you buy', "8'", 'ft')}${bcChips('bcStock', [["8'", "8'", '2.4'], ["10'", "10'", '3'], ["12'", "12'", '3.6'], ["16'", "16'", '4.8']])}</div>
        <div data-lin="pieces">${bcLen('bcKerf', 'Saw cut (kerf)', '1/8"', 'in')}</div>
        <div data-lin="pieces area">${bcIn('bcBoardPrice', 'Price per board')}</div>
        <div data-lin="pieces area">${bcIn('bcLinPrice', bcT('Price per foot', 'Price per meter'), '', '', ' data-conv="lenPrice"')}</div>
        <div data-lin="board">${bcIn('bcBfPrice', 'Price per board foot')}</div>
      </div>
      <div id="bcOut" class="bc-out" aria-live="polite"></div>
      ${bcActions}
    </section>`;
}
const bcLinks = linkRow('More construction calculators', [['square-footage-calculator.html', 'Square Footage Calculator'], ['concrete-calculator.html', 'Concrete Calculator'], ['roof-pitch-calculator.html', 'Roof Pitch Calculator'], ['linear-feet-calculator.html', 'Linear Feet Calculator'], ['acres-to-square-feet.html', 'Acres to Square Feet'], ['sqft-to-sqm.html', 'Square Feet to Square Meters']]);
const bcFaqCommon = ['Is it free? Do I need an account?', 'Free, no sign-up, no pop-ups over the calculator. It works in your browser, even offline once the page has loaded. Nothing you type is sent anywhere.'];
const bcFaqShare = ['Can I save or send the calculation?', 'Yes. Download Excel gives a sheet with every row and the totals. Copy link gives a link that opens the calculator with the same numbers, for a client, a supplier or yourself on the job site.'];


// ------------------------------------------------------------------ RFI log (rfilog.js)
function rfiBody() {
  const inp = (id, l, extra = '') => `<label class="opt"><span class="opt-label">${l}</span><input type="text" id="${id}" dir="auto" autocomplete="off"${extra}></label>`;
  const dt = (id, l) => `<label class="opt"><span class="opt-label">${l}</span><input type="date" id="${id}"></label>`;
  const area = (id, l, rows, ph = '') => `<label class="opt"><span class="opt-label">${l}</span><textarea id="${id}" rows="${rows}" dir="auto"${ph ? ` placeholder="${ph}"` : ''}></textarea></label>`;
  const sel = (id, l, opts) => `<label class="opt"><span class="opt-label">${l}</span><select id="${id}">${opts.map((o) => `<option value="${o}">${o}</option>`).join('')}</select></label>`;
  const imp = ['No', 'Maybe', 'Yes'];
  return `<section class="panel util-box rfi" data-rfi>
      <details class="rf-proj" open><summary>Project details</summary>
        <div class="rf-grid">
          ${inp('rfProj', 'Project name')}${inp('rfProjNo', 'Project number (optional)')}
          ${inp('rfFrom', 'Your company (who asks)')}
          <div class="rf-grid2">${inp('rfPrefix', 'RFI number starts with', ' value="RFI-" dir="ltr"')}<label class="opt"><span class="opt-label">Days to answer</span><input type="text" id="rfDays" value="7" inputmode="numeric" dir="ltr"></label></div>
        </div>
      </details>
      <div class="rf-editor" id="rfEditor">
        <div class="rf-edhead"><b id="rfNo" dir="ltr" translate="no">RFI-001</b><button type="button" class="btn ghost sm" id="rfNew">+ New RFI</button></div>
        ${inp('rfSubj', 'Subject (a few words)')}
        ${area('rfQ', 'Question (one question only)', 3)}
        <div class="rf-grid">
          ${inp('rfRef', 'Drawing / spec reference')}
          ${inp('rfTo', 'Sent to (who must answer)', ' list="rfToList"')}
        </div>
        ${area('rfSol', 'Suggested answer', 2)}
        <div id="rfCheck" class="rf-check" aria-live="polite"></div>
        <div class="rf-grid rf-grid4">
          ${dt('rfSent', 'Date sent')}${dt('rfDue', 'Answer needed by')}
          ${sel('rfCost', 'Cost impact', imp)}${sel('rfTime', 'Time impact', imp)}
        </div>
        <details class="rf-answer" id="rfAnswer"><summary>Answer (when it comes back)</summary>
          ${area('rfAns', 'Answer', 3)}
          <div class="rf-grid rf-grid3">${inp('rfAnsBy', 'Answered by')}${dt('rfAnsOn', 'Date answered')}${sel('rfStatus', 'Status', ['Open', 'Answered', 'Closed', 'Void'])}</div>
        </details>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="rfSave">Add to the log</button>
          <button type="button" class="btn" id="rfPrint">Print RFI form (PDF)</button>
          <button type="button" class="btn" id="rfEmail">Copy as email</button>
          <button type="button" class="btn ghost" id="rfDel" hidden>Delete</button>
        </div>
      </div>
      <div class="rf-log">
        <div class="rf-loghead"><h2>RFI log</h2>
          <div class="chips rf-filters">
            <button type="button" class="chip" data-f="all">All <b>0</b></button>
            <button type="button" class="chip" data-f="open"><span data-st="Open">Open</span> <b>0</b></button>
            <button type="button" class="chip" data-f="over">Overdue <b>0</b></button>
            <button type="button" class="chip" data-f="done">Answered <b>0</b></button>
          </div>
        </div>
        <p class="hint" id="rfEmpty">No RFIs yet. Fill in the form above and press “Add to the log”, or <a href="#" id="rfExampleLink">see an example</a>.</p>
        <div class="table-wrap" id="rfTableWrap" hidden><table class="rf-table"><thead><tr><th>No</th><th>Subject</th><th>Sent to</th><th>Needed by</th><th>Days open</th><th>Status</th></tr></thead><tbody id="rfRows"></tbody></table></div>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="rfXlsx">Download Excel log</button>
          <button type="button" class="btn" id="rfOpen">Open an Excel log</button><input type="file" id="rfFile" accept=".xlsx" hidden>
          <button type="button" class="btn ghost" id="rfExample">Example</button>
          <button type="button" class="btn ghost" id="rfReset">Start over</button>
        </div>
        <p class="hint">Your log stays in this browser, on this device. Nothing is uploaded. Download the Excel to share it or keep a copy.</p>
      </div>
      <datalist id="rfToList"><option value="Architect"><option value="Structural engineer"><option value="MEP engineer"><option value="Client"><option value="Consultant"></datalist>
    </section>`;
}

// ------------------------------------------------------------------ Submittal register (submittal.js)
function subBody() {
  const inp = (id, l, extra = '') => `<label class="opt"><span class="opt-label">${l}</span><input type="text" id="${id}" dir="auto" autocomplete="off"${extra}></label>`;
  const dt = (id, l) => `<label class="opt"><span class="opt-label">${l}</span><input type="date" id="${id}"></label>`;
  const sel = (id, l, opts) => `<label class="opt"><span class="opt-label">${l}</span><select id="${id}">${opts.map((o) => `<option value="${o}">${o}</option>`).join('')}</select></label>`;
  const types = ['Shop drawings', 'Product data', 'Samples', 'Mockup', 'Test report', 'Certificate', 'O&amp;M manual / closeout', 'Other'];
  return `<section class="panel util-box rfi sub" data-sub>
      <details class="rf-proj" open><summary>Project details</summary>
        <div class="rf-grid">
          ${inp('sbProj', 'Project name')}${inp('sbProjNo', 'Project number (optional)')}
          ${inp('sbFrom', 'Your company (who submits)')}
          <label class="opt"><span class="opt-label">Review time (days)</span><input type="text" id="sbDays" value="14" inputmode="numeric" dir="ltr"></label>
        </div>
      </details>
      <div class="rf-editor" id="sbEditor">
        <div class="rf-edhead"><b id="sbNo" dir="ltr" translate="no">SUB-001</b><button type="button" class="btn ghost sm" id="sbNew">+ New submittal</button></div>
        <div class="rf-grid sb-top">
          ${inp('sbSpec', 'Spec section', ' placeholder="05 12 00" dir="ltr"')}
          ${sel('sbType', 'Type', types)}
        </div>
        ${inp('sbTitle', 'What is it? (title)')}
        <div class="rf-grid">
          ${inp('sbBy', 'Prepared by (sub or supplier)')}
          ${inp('sbTo', 'Reviewer (ball in court)', ' list="sbToList"')}
        </div>
        <div class="rf-grid rf-grid3">
          ${dt('sbNeed', 'Needed on site')}
          <label class="opt"><span class="opt-label">Lead time (weeks)</span><input type="text" id="sbLead" inputmode="decimal" dir="ltr" placeholder="6"></label>
          ${dt('sbSub', 'Date submitted')}
        </div>
        <div id="sbPlan" class="sb-plan" aria-live="polite"></div>
        <div id="sbCheck" class="rf-check" aria-live="polite"></div>
        <details class="rf-answer" id="sbReview"><summary>Review (when it comes back)</summary>
          <div class="rf-grid rf-grid3">${sel('sbResult', 'Result', ['Pending', 'Approved', 'Approved as noted', 'Revise and resubmit', 'Rejected', 'For information only'])}${dt('sbRet', 'Date returned')}${dt('sbRel', 'Released for order')}</div>
          <label class="opt"><span class="opt-label">Notes</span><textarea id="sbNotes" rows="2" dir="auto"></textarea></label>
        </details>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="sbSave">Add to the register</button>
          <button type="button" class="btn" id="sbResub" hidden>Resubmit (new revision)</button>
          <button type="button" class="btn" id="sbPrint">Print cover sheet (PDF)</button>
          <button type="button" class="btn ghost" id="sbDel" hidden>Delete</button>
        </div>
      </div>
      <div class="rf-log">
        <div class="rf-loghead"><h2>Submittal register</h2>
          <div class="chips rf-filters">
            <button type="button" class="chip" data-f="all">All <b>0</b></button>
            <button type="button" class="chip" data-f="open">Not approved yet <b>0</b></button>
            <button type="button" class="chip" data-f="late">Late <b>0</b></button>
            <button type="button" class="chip" data-f="done">Approved <b>0</b></button>
          </div>
        </div>
        <p class="hint" id="sbEmpty">No submittals yet. Fill in the form above and press “Add to the register”, or <a href="#" id="sbExampleLink">see an example</a>.</p>
        <div class="table-wrap" id="sbTableWrap" hidden><table class="rf-table"><thead><tr><th>No</th><th>Title</th><th>Reviewer</th><th>Next date</th><th>Status</th></tr></thead><tbody id="sbRows"></tbody></table></div>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="sbXlsx">Download Excel register</button>
          <button type="button" class="btn" id="sbOpen">Open an Excel register</button><input type="file" id="sbFile" accept=".xlsx" hidden>
          <button type="button" class="btn ghost" id="sbExample">Example</button>
          <button type="button" class="btn ghost" id="sbReset">Start over</button>
        </div>
        <p class="hint">Your register stays in this browser, on this device. Nothing is uploaded. Download the Excel to share it or keep a copy.</p>
      </div>
      <datalist id="sbToList"><option value="Architect"><option value="Structural engineer"><option value="MEP engineer"><option value="Client"><option value="Consultant"></datalist>
    </section>`;
}

// ------------------------------------------------------------------ Punch list (punchlist.js)
function punchBody() {
  const inp = (id, l, extra = '') => `<label class="opt"><span class="opt-label">${l}</span><input type="text" id="${id}" dir="auto" autocomplete="off"${extra}></label>`;
  const dt = (id, l) => `<label class="opt"><span class="opt-label">${l}</span><input type="date" id="${id}"></label>`;
  const sel = (id, l, opts) => `<label class="opt"><span class="opt-label">${l}</span><select id="${id}">${opts.map((o) => `<option value="${o}">${o}</option>`).join('')}</select></label>`;
  return `<section class="panel util-box rfi pl" data-punch>
      <details class="rf-proj" open><summary>Project details</summary>
        <div class="rf-grid">
          ${inp('plProj', 'Project name')}${inp('plProjNo', 'Project number (optional)')}
          ${inp('plBy', 'Inspected by')}
          <label class="opt"><span class="opt-label">Days to fix (default)</span><input type="text" id="plDays" value="7" inputmode="numeric" dir="ltr"></label>
        </div>
      </details>
      <div class="rf-editor" id="plEditor">
        <div class="rf-edhead"><b id="plNo" dir="ltr" translate="no">#001</b><button type="button" class="btn ghost sm" id="plNew">+ New item</button></div>
        <div class="rf-grid">
          ${inp('plLoc', 'Location (level, room, gridline)', ' list="plLocList" placeholder="Level 2, Room 204"')}
          ${inp('plTrade', 'Trade / who fixes it', ' list="plTradeList"')}
        </div>
        <label class="opt"><span class="opt-label">What is wrong?</span><textarea id="plDesc" rows="2" dir="auto" placeholder="Door 204 does not latch, strike plate misaligned"></textarea></label>
        <label class="opt"><span class="opt-label">What should be done? (optional)</span><input type="text" id="plFix" dir="auto" autocomplete="off"></label>
        <div class="rf-grid rf-grid3">
          ${sel('plPri', 'Priority', ['Normal', 'High', 'Low'])}
          ${dt('plFound', 'Date found')}
          ${dt('plDue', 'Fix by')}
        </div>
        <div class="pl-photos">
          <div class="pl-thumbs" id="plThumbs"></div>
          <label class="btn" id="plPhotoBtn"><input type="file" id="plPhoto" accept="image/*" capture="environment" multiple hidden>📷 <span>Add photo</span></label>
        </div>
        <div id="plCheck" class="rf-check" aria-live="polite"></div>
        <details class="rf-answer" id="plClose"><summary>Fixed and checked</summary>
          <div class="pl-flow" id="plFlow"></div>
          <div class="rf-grid rf-grid3">${dt('plFixed', 'Date fixed')}${inp('plVer', 'Checked by (name)')}${dt('plVerDate', 'Date checked')}</div>
          <label class="opt"><span class="opt-label">Notes</span><textarea id="plNotes" rows="2" dir="auto"></textarea></label>
        </details>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="plSave">Add to the list</button>
          <label class="pl-keep"><input type="checkbox" id="plKeep" checked> Keep location and trade for the next item</label>
          <button type="button" class="btn ghost" id="plDel" hidden>Delete</button>
        </div>
      </div>
      <div class="rf-log">
        <div class="rf-loghead"><h2>Punch list</h2>
          <div class="chips rf-filters">
            <button type="button" class="chip" data-f="all">All <b>0</b></button>
            <button type="button" class="chip" data-f="open">Open items <b>0</b></button>
            <button type="button" class="chip" data-f="check">Ready to check <b>0</b></button>
            <button type="button" class="chip" data-f="late">Overdue <b>0</b></button>
            <button type="button" class="chip" data-f="done">Closed <b>0</b></button>
          </div>
        </div>
        <label class="opt pl-tradef"><span class="opt-label">Trade</span><select id="plTradeF"><option value="">All trades</option></select></label>
        <p class="hint" id="plEmpty">No items yet. Walk the site and add each item above (a photo from your phone helps), or <a href="#" id="plExampleLink">see an example</a>.</p>
        <div class="table-wrap" id="plTableWrap" hidden><table class="rf-table"><thead><tr><th>#</th><th>Item</th><th>Trade</th><th>Fix by</th><th>Status</th></tr></thead><tbody id="plRows"></tbody></table></div>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="plXlsx">Download Excel (with photos)</button>
          <button type="button" class="btn" id="plPrintTrade">Print one list per trade (PDF)</button>
          <button type="button" class="btn" id="plPrintAll">Print the full list (PDF)</button>
          <button type="button" class="btn" id="plOpen">Open an Excel list</button><input type="file" id="plFile" accept=".xlsx" hidden>
          <button type="button" class="btn ghost" id="plExample">Example</button>
          <button type="button" class="btn ghost" id="plReset">Start over</button>
        </div>
        <p class="hint">Your list and photos stay in this browser, on this device. Nothing is uploaded. Download the Excel or the PDF to share it.</p>
      </div>
      <datalist id="plTradeList"><option value="General contractor"><option value="Drywall"><option value="Painting"><option value="Electrical"><option value="Plumbing"><option value="HVAC"><option value="Doors &amp; hardware"><option value="Flooring"><option value="Carpentry"><option value="Glazing"><option value="Roofing"><option value="Concrete"><option value="Landscaping"><option value="Cleaning"></datalist>
      <datalist id="plLocList"></datalist>
    </section>`;
}

// ------------------------------------------------------------------ Daily report (dailyreport.js)
function dailyBody() {
  const inp = (id, l, extra = '') => `<label class="opt"><span class="opt-label">${l}</span><input type="text" id="${id}" dir="auto" autocomplete="off"${extra}></label>`;
  const area = (id, l, ph = '', rows = 2) => `<label class="opt"><span class="opt-label">${l}</span><textarea id="${id}" rows="${rows}" dir="auto"${ph ? ` placeholder="${ph}"` : ''}></textarea></label>`;
  const sel = (id, l, opts) => `<label class="opt"><span class="opt-label">${l}</span><select id="${id}">${opts.map((o) => `<option value="${o}">${o}</option>`).join('')}</select></label>`;
  return `<section class="panel util-box rfi dr" data-daily>
      <details class="rf-proj" open><summary>Project details</summary>
        <div class="rf-grid">
          ${inp('drProj', 'Project name')}${inp('drProjNo', 'Project number (optional)')}
          ${inp('drBy', 'Report by (superintendent)')}
          ${sel('drUnit', 'Temperature', ['°F', '°C'])}
        </div>
      </details>
      <div class="rf-editor" id="drEditor">
        <div class="rf-edhead"><label class="opt dr-date"><span class="opt-label">Report date</span><input type="date" id="drDate"></label>
          <div class="dr-headbtns"><button type="button" class="btn sm" id="drCopy">Start from the last report</button><button type="button" class="btn ghost sm" id="drNew">+ New day</button></div></div>
        <h3 class="dr-h">Weather</h3>
        <div class="rf-grid rf-grid4">
          ${sel('drSky', 'Conditions', ['Clear sky', 'Partly cloudy', 'Cloudy', 'Light rain', 'Heavy rain', 'Storm', 'Windy', 'Snow', 'Extreme heat', 'Fog'])}
          <label class="opt"><span class="opt-label">High temp</span><input type="text" id="drHi" inputmode="decimal" dir="ltr"></label>
          <label class="opt"><span class="opt-label">Low temp</span><input type="text" id="drLo" inputmode="decimal" dir="ltr"></label>
          <label class="opt"><span class="opt-label">Hours lost to weather</span><input type="text" id="drWHrs" inputmode="decimal" dir="ltr" placeholder="0"></label>
        </div>
        ${inp('drWNote', 'Weather impact (which work stopped, ground conditions)')}
        <h3 class="dr-h">Manpower</h3>
        <div class="table-wrap"><table class="dr-crew"><thead><tr><th>Company</th><th>Trade</th><th>Task</th><th>Workers</th><th>Hours each</th><th></th></tr></thead><tbody id="drCrew"></tbody>
          <tfoot><tr><td colspan="3"><button type="button" class="btn ghost sm" id="drAddCrew">+ Add a crew</button></td><td id="drWorkers" dir="ltr"></td><td id="drManHrs" dir="ltr"></td><td></td></tr></tfoot></table></div>
        <div id="drSplit" aria-live="polite"></div>
        <p class="hint">Same people, two jobs in one day? Press “+ Task” on their row. <a href="#split-shift">See the worked example</a>.</p>
        <h3 class="dr-h">Work and site</h3>
        ${area('drWork', 'Work done today (where, what, how much)', 'Level 3: drywall boarding gridlines A–D finished; started taping C–D', 3)}
        <div class="rf-grid">
          ${area('drDelay', 'Delays and problems (cause, who, effect)')}
          <label class="opt"><span class="opt-label">Crew-hours lost (not weather)</span><input type="text" id="drDHrs" inputmode="decimal" dir="ltr" placeholder="0"></label>
        </div>
        <div class="rf-grid">${area('drDeliv', 'Deliveries')}${area('drVisit', 'Visitors and inspections')}</div>
        <div class="rf-grid">${area('drEquip', 'Equipment on site')}
          <div class="opt"><span class="opt-label">Safety</span><select id="drSafe"><option value="none">No incidents</option><option value="near">Near miss</option><option value="incident">Incident</option></select>
          <textarea id="drSafeNote" rows="1" dir="auto" placeholder="Toolbox talk topic, incident details"></textarea></div></div>
        ${area('drNotes', 'Other notes, instructions received')}
        <div class="pl-photos">
          <div class="pl-thumbs" id="drThumbs"></div>
          <label class="btn" id="drPhotoBtn"><input type="file" id="drPhoto" accept="image/*" capture="environment" multiple hidden>📷 <span>Add photo</span></label>
        </div>
        <div id="drCheck" class="rf-check" aria-live="polite"></div>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="drSave">Save this day</button>
          <button type="button" class="btn" id="drPrint">Print this report (PDF)</button>
          <button type="button" class="btn ghost" id="drDel" hidden>Delete</button>
        </div>
      </div>
      <div class="rf-log">
        <div class="rf-loghead"><h2>Daily log</h2><p class="hint" id="drTotals"></p></div>
        <p class="hint" id="drEmpty">No reports yet. Fill in today above and press “Save this day”, or <a href="#" id="drExampleLink">see an example</a>.</p>
        <div class="table-wrap" id="drTableWrap" hidden><table class="rf-table"><thead><tr><th>Date</th><th>Weather</th><th>Workers</th><th>Work done</th><th>Lost hours</th></tr></thead><tbody id="drRows"></tbody></table></div>
        <div class="bc-actions">
          <button type="button" class="btn primary" id="drXlsx">Download the Excel log (all days)</button>
          <button type="button" class="btn" id="drOpen">Open an Excel log</button><input type="file" id="drFile" accept=".xlsx" hidden>
          <button type="button" class="btn ghost" id="drExample">Example</button>
          <button type="button" class="btn ghost" id="drReset">Start over</button>
        </div>
        <p class="hint">Your reports and photos stay in this browser, on this device. Nothing is uploaded. Download the Excel or print the PDF to share them.</p>
      </div>
      <datalist id="drTradeList"><option value="General contractor"><option value="Concrete"><option value="Steel"><option value="Masonry"><option value="Carpentry"><option value="Drywall"><option value="Painting"><option value="Electrical"><option value="Plumbing"><option value="HVAC"><option value="Roofing"><option value="Glazing"><option value="Flooring"><option value="Landscaping"><option value="Laborers"></datalist>
    </section>`;
}

const rfiLinks = linkRow('More tools for project documents', [['daily-report-template.html', 'Daily Report'], ['punch-list-template.html', 'Punch List'], ['rfi-log-template.html', 'RFI Log'], ['submittal-log-template.html', 'Submittal Register'], ['guides/document-transmittal-template-excel.html', 'Transmittal template'], ['guides/drawing-register-template-excel.html', 'Drawing register template'], ['comments.html', 'PDF Comments to Excel'], ['preflight.html', 'Pre-flight Check'], ['list.html', 'Files to Excel']]);

// Asked for by a visitor (Certo Studio, 28 Dec 2026): one crew, two tasks and a late delivery in one shift.
const splitExample = `<section class="kit-about dr-ex" id="split-shift"><div>
        <h2>Worked example: one crew, two tasks, a late delivery</h2>
        <p>Three carpenters frame walls for six hours. The roof trusses are due at 1:30 PM and do not come, so the same three people install blocking for the last two hours of the shift.</p>
        <div class="table-wrap"><table class="rf-table"><thead><tr><th>Task</th><th>Workers</th><th>Hours each</th><th>Man-hours</th></tr></thead>
        <tbody><tr><td>Framing the walls</td><td>3</td><td>6</td><td>18</td></tr><tr><td>Blocking (same crew)</td><td>3</td><td>2</td><td>6</td></tr></tbody>
        <tfoot><tr><td><b>Total for the day</b></td><td><b>3</b></td><td><b>8</b></td><td><b>24</b></td></tr></tfoot></table></div>
        <p><b>Why the delay does not add another 6 hours.</b> The two hours of waiting for the trusses are the same two hours the crew spent on blocking. They are already in the 24. Adding 3 × 2 = 6 for the delay would give 30 man-hours, more than three people can work in an eight-hour shift. Write the late delivery in the delay note, with 0 crew-hours lost.</p>
        <p><b>If the crew had only waited:</b> log 6 hours of framing (18 man-hours) and put 6 crew-hours lost in the delay field.</p>
        <div class="bc-actions"><button type="button" class="btn" id="drSplitExample">Open this example in the form</button></div>
        <p class="hint">Certo Studio suggested this example. Their guide checks the same numbers in an Excel sheet: <a href="https://certo.studio/guides/construction-daily-report-template" target="_blank" rel="noopener">construction daily report guide</a>.</p>
      </div></section>
    `;

const PAGES = [
  {
    file: 'text-case.html', script: 'textcase.js', cat: 'text', icon: 'textcase',
    title: 'Text Case Converter: UPPERCASE, lowercase, Title Case, Free | File Manager Toolkit',
    desc: 'Change text to UPPERCASE, lowercase, Title Case, Sentence case, camelCase or snake_case. Remove extra spaces, line breaks, duplicate lines and Arabic diacritics. Free, nothing is uploaded.',
    h1: 'Text Case Converter', sub: 'Change the case, clean up spaces and lines, and count words and characters.',
    body: textBody(false),
    howto: ['<b>Paste or type</b> your text in the box.', '<b>Click a button</b>: UPPERCASE, lowercase, Title Case, or a clean-up like removing extra spaces.', '<b>Copy the result</b> or download it as a .txt file. Undo goes back one step.'],
    faq: [
      ['What is Title Case?', 'Every word starts with a capital letter, like a book title: "The Quick Brown Fox". Sentence case only capitalises the first word of each sentence.'],
      ['Can it remove the diacritics from Arabic text?', 'Yes. "Remove Arabic diacritics" takes out the tashkeel (fatha, damma, kasra, shadda and the rest) and the tatweel, and keeps the letters.'],
      ['Can it count words and characters?', 'Yes. The Counter shows characters with and without spaces, words, sentences, lines and reading time, and updates as you type.'],
      ['Is my text sent anywhere?', 'No. Everything happens in your browser. Nothing is uploaded or saved.'],
    ],
  },
  {
    file: 'word-counter.html', script: 'textcase.js', cat: 'text', icon: 'counter',
    title: 'Word Counter: Count Words and Characters Online, Free | File Manager Toolkit',
    desc: 'Count words, characters (with and without spaces), sentences, lines and reading time as you type. Works for English, Arabic and every language. Free, nothing is uploaded.',
    h1: 'Word Counter', sub: 'Words, characters, sentences and reading time, as you type.',
    body: textBody(true),
    howto: ['<b>Paste or type</b> your text in the box.', '<b>Read the counts</b> at the top: they update as you type.', '<b>Clean up</b> the text with the buttons below if you need to, then copy it.'],
    faq: [
      ['Does it count Arabic words correctly?', 'Yes. Words are counted by the spaces between them, so Arabic, English and mixed text are all counted the same way.'],
      ['How is reading time worked out?', 'At about 200 words a minute, a normal reading speed for most people.'],
      ['Is my text sent anywhere?', 'No. Everything happens in your browser. Nothing is uploaded or saved.'],
    ],
  },
  {
    file: 'unit-converter.html', cat: 'units', icon: 'units', conv: { cat: 'length', from: 'm', to: 'ft', hub: true }, extraScripts: ['hijri.js'],
    title: 'Unit Converter: Length, Weight, Area, Volume, Temperature, Speed | File Manager Toolkit',
    desc: 'Convert length, weight, area, volume, temperature and speed: metres, feet, kilograms, pounds, square metres, feddan, litres, gallons, °C and °F. Free, instant, no ads in the way.',
    h1: 'Unit Converter', sub: 'Length, weight, area, volume, temperature, speed and Hijri dates, in one place.',
    faq: [
      ['Which units are included?', 'Metric and imperial units for length, weight, area, volume, temperature and speed, plus feddan, qirat and dunam for land.'],
      ['Can it convert Hijri dates?', 'Yes. Open the Hijri date tab to change a Gregorian date to Hijri or back, with today’s date in both calendars.'],
      convFaqCommon,
    ],
  },
  {
    file: 'kg-to-lbs.html', cat: 'units', icon: 'weight', conv: { cat: 'mass', from: 'kg', to: 'lb', table: [...lin(1, 20), 25, 30, 40, 50, 60, 70, 75, 80, 90, 100] },
    title: 'Kg to Lbs Converter: Kilograms to Pounds, with Table | File Manager Toolkit',
    desc: 'Convert kilograms to pounds (kg to lbs) and pounds to kg instantly. 1 kg = 2.20462 lb. Ready conversion table from 1 to 100 kg. Free.',
    h1: 'Kg to Lbs', sub: 'Kilograms to pounds and back. 1 kg = 2.20462 lb.',
    faq: [
      ['How many pounds are in a kilogram?', 'One kilogram is 2.20462 pounds. To change kg to lbs, multiply by 2.20462. To change lbs to kg, multiply by 0.453592.'],
      convFaqCommon,
    ],
  },
  {
    file: 'cm-to-inches.html', cat: 'units', icon: 'length', conv: { cat: 'length', from: 'cm', to: 'in', table: [...lin(1, 30), 40, 50, 60, 70, 80, 90, 100, 150, 200] },
    title: 'Cm to Inches Converter: Centimetres to Inches, with Table | File Manager Toolkit',
    desc: 'Convert centimetres to inches (cm to in) and inches to cm instantly. 1 inch = 2.54 cm. Ready conversion table. Free.',
    h1: 'Cm to Inches', sub: 'Centimetres to inches and back. 1 inch = 2.54 cm.',
    faq: [
      ['How many centimetres are in an inch?', 'One inch is exactly 2.54 cm. To change cm to inches, divide by 2.54.'],
      convFaqCommon,
    ],
  },
  {
    file: 'meters-to-feet.html', cat: 'units', icon: 'length', conv: { cat: 'length', from: 'm', to: 'ft', table: [...lin(1, 20), 25, 30, 40, 50, 75, 100, 200, 500, 1000] },
    title: 'Meters to Feet Converter: m to ft, with Table | File Manager Toolkit',
    desc: 'Convert metres to feet (m to ft) and feet to metres instantly. 1 m = 3.28084 ft. Ready conversion table, feet and inches too. Free.',
    h1: 'Meters to Feet', sub: 'Metres to feet and back. 1 m = 3.28084 ft.',
    faq: [
      ['How many feet are in a metre?', 'One metre is 3.28084 feet. One foot is exactly 0.3048 metres.'],
      ['How do I write metres in feet and inches?', 'Type the metres: under the result you also get feet and inches, like 1.8 m = 5 ft 10.9 in.'],
      convFaqCommon,
    ],
  },
  {
    file: 'km-to-miles.html', cat: 'units', icon: 'length', conv: { cat: 'length', from: 'km', to: 'mi', table: [1, 2, 3, 4, 5, 10, 15, 20, 21.0975, 25, 30, 40, 42.195, 50, 60, 70, 80, 90, 100, 120, 150, 200, 500, 1000] },
    title: 'Km to Miles Converter: Kilometres to Miles, with Table | File Manager Toolkit',
    desc: 'Convert kilometres to miles (km to mi) and miles to km instantly. 1 km = 0.621371 mi. Ready table with 5K, 10K, half and full marathon. Free.',
    h1: 'Km to Miles', sub: 'Kilometres to miles and back. 1 km = 0.621371 mi.',
    faq: [
      ['How many miles is a kilometre?', 'One kilometre is 0.621371 miles. One mile is 1.609344 km.'],
      convFaqCommon,
    ],
  },
  {
    file: 'sqm-to-sqft.html', cat: 'units', icon: 'area', conv: { cat: 'area', from: 'm2', to: 'ft2', table: [1, 5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 100, 120, 150, 200, 250, 300, 400, 500, 750, 1000], table2: [10, 50, 100, 200, 300, 500, 750, 1000, 1200, 1500, 2000, 2500, 3000, 5000, 10000] },
    title: 'Square Meters to Square Feet: m² to ft² Converter, with Table | File Manager Toolkit',
    desc: 'Convert square metres to square feet (sqm to sqft) and back, for flats, villas, plots and floor plans. 1 m² = 10.7639 ft². Ready table. Free.',
    h1: 'Square Meters to Square Feet', sub: 'm² to ft² and back. 1 m² = 10.7639 ft².',
    faq: [
      ['How many square feet are in a square metre?', 'One square metre is 10.7639 square feet. To change ft² to m², multiply by 0.092903.'],
      ['Why do property listings use square feet?', 'In the UAE, the USA and the UK flats are usually sold by the square foot. Type the size here to see it in square metres.'],
      convFaqCommon,
    ],
  },
  {
    file: 'feddan-to-sqm.html', cat: 'units', icon: 'area', conv: { cat: 'area', from: 'feddan', to: 'm2', table: [0.25, 0.5, 1, 2, 3, 4, 5, 10, 20, 50, 100] },
    title: 'Feddan to Square Meters: Feddan, Qirat, Dunam, Acre Converter | File Manager Toolkit',
    desc: 'How many square metres in a feddan? 1 feddan = 4,200.83 m² = 24 qirat. Convert feddan, qirat, dunam, acre and hectare to square metres and back. Free.',
    h1: 'Feddan to Square Meters', sub: '1 feddan = 4,200.83 m² = 24 qirat. Dunam, acre and hectare too.',
    faq: [
      ['How many square metres is one feddan?', 'One feddan is 4,200.83 square metres, the same as 24 qirat. One qirat is about 175 m².'],
      ['What is a dunam?', 'A dunam is 1,000 square metres in most countries that use it today.'],
      convFaqCommon,
    ],
  },
  {
    file: 'celsius-to-fahrenheit.html', cat: 'units', icon: 'temp', conv: { cat: 'temp', from: 'c', to: 'f', table: [-40, -30, -20, -10, -5, 0, 5, 10, 15, 20, 25, 30, 35, 36.6, 37, 38, 39, 40, 45, 50, 60, 70, 80, 90, 100, 180, 200], table2: [0, 32, 50, 68, 77, 86, 95, 98.6, 100, 104, 212, 350, 400] },
    title: 'Celsius to Fahrenheit Converter: °C to °F, with Formula and Table | File Manager Toolkit',
    desc: 'Convert Celsius to Fahrenheit (°C to °F) and Fahrenheit to Celsius instantly. Formula: °F = °C × 9/5 + 32. Ready table for weather, body and oven temperatures. Free.',
    h1: 'Celsius to Fahrenheit', sub: '°C to °F and back. °F = °C × 9/5 + 32.',
    faq: [
      ['What is the formula?', 'Fahrenheit = Celsius × 9 ÷ 5 + 32. Celsius = (Fahrenheit − 32) × 5 ÷ 9.'],
      ['What is normal body temperature in Fahrenheit?', 'About 37 °C, which is 98.6 °F.'],
      convFaqCommon,
    ],
  },
  {
    file: 'liters-to-gallons.html', cat: 'units', icon: 'volume', conv: { cat: 'volume', from: 'l', to: 'galus', table: [1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 200, 500, 1000] },
    title: 'Liters to Gallons Converter: L to US and UK Gallons | File Manager Toolkit',
    desc: 'Convert litres to gallons (US or UK) and gallons to litres instantly. 1 US gallon = 3.78541 L, 1 UK gallon = 4.54609 L. Ready table. Free.',
    h1: 'Liters to Gallons', sub: 'Litres to US or UK gallons and back.',
    faq: [
      ['Is a US gallon the same as a UK gallon?', 'No. A US gallon is 3.785 litres and a UK (imperial) gallon is 4.546 litres. Pick the one you need from the list.'],
      convFaqCommon,
    ],
  },
  {
    file: 'hijri-converter.html', script: 'hijri.js', cat: 'units', icon: 'hijri',
    title: 'Hijri Date Converter: Hijri to Gregorian and Back, Today’s Hijri Date | File Manager Toolkit',
    desc: 'Convert Hijri dates to Gregorian and Gregorian to Hijri with the Umm al-Qura calendar. See today’s Hijri date and the day of the week. Free.',
    h1: 'Hijri Date Converter', sub: 'Hijri to Gregorian and back, with today’s date in both calendars.',
    body: hijriBody(), extra: hijriLinks,
    howto: ['<b>Today’s date</b> is shown at the top in both calendars.', '<b>Pick a Gregorian date</b> to see it in Hijri, or type a Hijri day, month and year to see it in Gregorian.', '<b>Choose the calendar</b>: Umm al-Qura, used in Saudi Arabia, or the standard civil one.'],
    faq: [
      ['Why can my country’s date differ by one day?', 'The Hijri month starts when the new moon is seen, and some countries announce it a day earlier or later than the Umm al-Qura calendar.'],
      ['Which years does it cover?', 'Hijri years 1300 to 1600 (about 1882 to 2174) with Umm al-Qura.'],
      ['Is it free?', 'Yes, free and without sign-up. It works in your browser.'],
    ],
  },
  {
    file: 'percentage-calculator.html', script: 'calc.js', cat: 'calc', icon: 'percent',
    title: 'Percentage Calculator: X% of Y, Increase, Decrease, Discount | File Manager Toolkit',
    desc: 'Work out X% of Y, what percent one number is of another, percentage increase or decrease and the price after a discount. Answers as you type. Free.',
    h1: 'Percentage Calculator', sub: 'X% of Y, what percent, increase, decrease and discounts. Answers as you type.',
    body: percentBody(),
    howto: ['<b>Pick the question</b> that matches yours: X% of Y, what percent, change, increase, decrease or discount.', '<b>Type your numbers</b>. The answer shows straight away.', '<b>Click the answer</b> to copy it.'],
    faq: [
      ['How do I work out a percentage of a number?', 'Multiply the number by the percentage and divide by 100. 15% of 200 = 200 × 15 ÷ 100 = 30.'],
      ['How is percentage change worked out?', '(New − Old) ÷ Old × 100. From 80 to 100 is (100 − 80) ÷ 80 × 100 = 25% up.'],
      ['How do I work out a discount?', 'Price × (1 − discount ÷ 100). 250 with 20% off is 250 × 0.8 = 200, so you save 50.'],
    ],
  },
  {
    file: 'vat-calculator.html', script: 'calc.js', cat: 'calc', icon: 'vat',
    title: 'VAT Calculator: Add or Remove VAT, 5%, 14%, 15% | File Manager Toolkit',
    desc: 'Add VAT to a price or take VAT out of a total. UAE and Oman 5%, Bahrain 10%, Egypt 14%, Saudi Arabia 15%, or any rate. Free, instant.',
    h1: 'VAT Calculator', sub: 'Add VAT to a price or take it out of a total. Any rate.',
    body: vatBody(), extra: vatLinks,
    howto: ['<b>Choose</b> Add VAT, or Remove VAT if your price already includes it.', '<b>Type the amount</b> and pick the rate: 5%, 14%, 15% or your own.', '<b>Read</b> the amount without VAT, the VAT and the total. Click a number to copy it.'],
    faq: [
      ['How do I add VAT to a price?', 'Multiply by 1 + rate ÷ 100. With 5% VAT, 1,000 becomes 1,000 × 1.05 = 1,050.'],
      ['How do I take VAT out of a price that includes it?', 'Divide by 1 + rate ÷ 100. A total of 1,050 with 5% VAT is 1,050 ÷ 1.05 = 1,000 before VAT, so the VAT is 50.'],
      ['What are the VAT rates in the Arab countries?', 'UAE and Oman 5%, Bahrain 10%, Egypt 14%, Saudi Arabia 15%, Jordan 16% (sales tax). Kuwait and Qatar have no VAT yet. Check with your tax office for special rates.'],
    ],
  },
  {
    file: 'money-planner.html', script: 'planner.js', cat: 'calc', icon: 'wallet',
    title: 'Money Planner: Budget, Spending Tracker, Goals, Debts and Zakat, Free | File Manager Toolkit',
    desc: 'Plan your salary, then track what you really spend: import your bank statement (PDF, Excel or CSV) and it is sorted for you, on your device. Goals, debt payoff, emergency fund, yearly costs, jamiya, two currencies for money sent home, net worth and zakat. Free, no sign-up.',
    h1: 'Money Planner', sub: 'Plan your salary, track what you spend, and see when you reach your goals. Nothing leaves your device.',
    body: plannerBody(),
    howto: ['<b>Type your monthly income</b> and pick your currency, or start from a template: 50/30/20, working abroad and sending money home, a family budget, or living in Europe or the US.', '<b>Change the items and amounts</b>. Click a colour or a name to break it down, for example Investments into gold, stocks and crypto.', '<b>This month</b>: write what you spent, or import your bank statement as PDF, Excel or CSV. The file is read on this device. Payments are put in your plan\'s items, and once you pick an item for a shop, its next payments follow. You see the plan against what you spent, the last 6 months, and the payments that repeat every month.', '<b>Two currencies</b>: paid in one currency, spending part of it at home? Mark those items with the home currency, type the rate, and see what you send home and what happens if the rate moves.', '<b>Goals and debts</b>: see the month you reach a goal, or what to save to make your date. For debts, see when you are free of them and how much interest the Avalanche or Snowball order saves.', '<b>Safety net, jamiya, wealth and zakat</b>: how many months your savings last, yearly costs split by month, your turn in a jamiya, your net worth with gold in grams, and the zakat on your money.', '<b>Download Excel or PDF</b>. The Excel has a sheet for each part. Use Save file to take everything to another device.'],
    faq: [
      ['Is my money data or my bank statement uploaded?', 'No. The plan, your payments and the statement you import are read and kept in your browser on this device. Nothing is sent to us or to anyone. There is no sign-up and no bank login.'],
      ['Which bank statements can it read?', 'Most banks give a statement as PDF, Excel (.xlsx) or CSV. It finds the date, the description and the amount in any of them, in English or Arabic. A scanned PDF has no text: download the Excel or CSV version from your bank instead. You check every line before it is added.'],
      ['How does it know where a payment goes?', 'It looks at the shop name: supermarkets go to food, Uber or fuel to transport, Netflix to subscriptions, and so on, into your own items. When you change one, it remembers that shop for next time.'],
      ['Can I plan in two currencies?', 'Yes. Turn on Two currencies, pick your home currency and type the rate, or get today\'s rate. Each item can be in either currency, and the plan adds them up at your rate.'],
      ['How is zakat worked out?', 'Cash, gold, silver, investments and money owed to you count; your home and the things you use do not. Debts due now are taken off. If the rest is above the nisab (85 grams of gold or 595 grams of silver at the price you type) the zakat is 2.5%. It is due on wealth held for a full Hijri year. Ask a scholar you trust about your own case.'],
      ['Does it tell me what to invest in?', 'No. It is a planner to write down and follow your own plan. It does not give financial advice.'],
    ],
  },
  {
    file: 'project-planner.html', script: 'project.js', cat: 'calc', icon: 'gantt',
    title: 'Construction Project Planner: Budget and Gantt Chart, Free | File Manager Toolkit',
    desc: 'Free construction project planner: budget by trade, Gantt chart with task links and critical path, baseline, cash flow, value engineering and payment certificates. Excel, PDF and MS Project export. No sign-up.',
    h1: 'Project Planner', sub: 'Budget by trade with a Gantt timeline. Click any trade to plan its tasks.',
    body: projectBody(),
    howto: ['<b>Start from a template</b> (villa or apartment fit-out) or an empty project, and name it.', '<b>Click a trade</b>, its colour or its bar, to open its tasks. Set the budget, what you spent, the start date, the days and how much is done.', '<b>Value engineering</b>: press VE on any item to log a saving, what changed and whether it is proposed, approved or rejected. The VE log adds them up as a share of the original cost.', '<b>Watch the colours</b>: a red line means over budget, a striped bar means late. The totals add up on every level.', '<b>Link the tasks</b>: drag the dot after a bar onto the next task, or right-click a bar. A task then waits for the one before it, and Critical path shows in red the tasks that move the finish date.', '<b>Save a baseline</b> before you start. Every bar then shows the plan under it, so you see what is late, and the Cash flow tab draws the S-curve of planned against actual spending.', '<b>Log variations and print a payment certificate</b> with retention, advance payment recovery and VAT.', '<b>Download Excel or PDF</b>. The Excel has a week-by-week Gantt in coloured cells.', '<b>MS Project file</b> opens in Microsoft Project with the tasks, their levels, dates, progress and links.'],
    faq: [
      ['Is my project uploaded?', 'No. The project is kept in your browser on this device. Nothing is sent to us.'],
      ['Can I split a task into smaller tasks?', 'Yes. Open any item and add parts inside it, as many levels as you like. The item then shows the total budget, the dates and the progress of its parts.'],
      ['How is value engineering counted?', 'Keep each item\'s budget at the new cost and enter the saving under VE. Approved savings are added up, and the original cost is the budget plus the approved savings. Proposed and rejected ideas are listed but not counted.'],
      ['How is the progress worked out?', 'Each task has its own percent done. A trade or the project is the average of its tasks, weighted by their budget.'],
      ['What is the critical path?', 'The chain of linked tasks with no spare time. If one of them is a day late, the whole project finishes a day late. Link your tasks and press Critical path to see it in red.'],
      ['Can I count working days only?', 'Yes. Press Working days, pick the days off in your week and add holidays. A task of 10 days then skips them and ends later.'],
      ['Can I open the plan in Microsoft Project?', 'Yes. MS Project file downloads an XML file that Microsoft Project opens, with the tasks, their levels, the dates, the progress and the links.'],
    ],
  },
  {
    file: 'invoice-generator.html', script: 'invoice.js', extraScripts: ['words.js'], cat: 'generate', icon: 'invoice',
    title: 'Free Invoice Generator: Arabic and English, VAT, Total in Words | File Manager Toolkit',
    desc: 'Make a clean invoice or tax invoice in English, Arabic or both, with VAT, discount, your logo and the total in words (tafqeet). Save it as PDF. Free, no sign-up, nothing uploaded.',
    h1: 'Invoice Generator', sub: 'A clean invoice with VAT and the total in words, in Arabic or English. Save it as PDF.',
    body: invoiceBody(),
    howto: ['<b>Fill in your business and your customer</b>. Your own details are remembered for next time.', '<b>Add the items</b>, the discount and the VAT rate. Totals and the amount in words update as you type.', '<b>Download PDF</b> and choose Save as PDF in the print window. New invoice moves to the next number.'],
    faq: [
      ['Is it a tax invoice?', 'When the VAT rate is above 0 the title becomes "Tax invoice" with your tax number. It is not connected to e-invoicing systems like ZATCA in Saudi Arabia or the ETA in Egypt, so use it where a printed or PDF invoice is accepted.'],
      ['Can it write the total in Arabic words?', 'Yes. The total is written in words (tafqeet) in Arabic, English or both, with the currency, for example "فقط ألف وخمسون درهماً إماراتياً لا غير".'],
      ['Are my invoices uploaded?', 'No. Everything stays in your browser. Your business details are kept on this device so you do not type them again.'],
    ],
  },
  {
    file: 'password-generator.html', script: 'password.js', cat: 'generate', icon: 'password',
    title: 'Password Generator: Strong Random Passwords, Free | File Manager Toolkit',
    desc: 'Make strong random passwords with letters, numbers and symbols, any length up to 64. Made in your browser with secure randomness: nothing is sent or saved. Free.',
    h1: 'Password Generator', sub: 'Strong random passwords, made in your browser. Nothing is sent or saved.',
    body: passwordBody(),
    howto: ['<b>Pick the length</b>: 16 or more is a good choice.', '<b>Choose the characters</b>: upper and lower case, numbers and symbols.', '<b>Copy</b> the password, or click one from the list below. Press ↻ for a new one.'],
    faq: [
      ['Is it safe to make a password here?', 'Yes. The password is made in your browser with crypto.getRandomValues, the secure random generator built into it. It is never sent anywhere or saved.'],
      ['How long should a password be?', 'At least 12 characters, and 16 or more for email and banking. Length matters more than symbols.'],
      ['How do I remember it?', 'Use a password manager, like the one built into your browser or phone. Use a different password for every site.'],
    ],
  },
  {
    file: 'qr-code.html', script: 'qr.js', cat: 'generate', icon: 'qr',
    title: 'Free QR Code Generator: Links, Wi-Fi, WhatsApp, No Expiry | File Manager Toolkit',
    desc: 'Make QR codes for links, text, Wi-Fi, WhatsApp, phone, email and contact cards. Add your colours and logo, download PNG or SVG. Free forever, no sign-up, they never expire.',
    h1: 'QR Code Generator', sub: 'Links, Wi-Fi, WhatsApp and contacts. Free forever: these QR codes never expire.',
    body: qrBody(),
    howto: ['<b>Pick what the QR code opens</b>: a link, Wi-Fi, WhatsApp, a phone number, an email or a contact card.', '<b>Fill in the details</b>. Change the colours or add your logo if you like.', '<b>Download</b> the PNG for screens or the SVG for printing at any size.'],
    faq: [
      ['Do these QR codes expire?', 'Never. The QR code holds your link or text itself. Some sites make "dynamic" QR codes that go through their server and stop working when you stop paying. These don’t.'],
      ['Can I add my logo?', 'Yes. Choose a logo and it is placed in the middle. Error correction is set to High so the code still scans.'],
      ['How does the Wi-Fi QR code work?', 'Guests point their phone camera at it and join your network without typing the password.'],
    ],
  },
  // ---------------- search landing pages (EN + AR): today's Hijri date, VAT by country, the other direction of each converter
  {
    file: 'hijri-date-today.html', script: 'hijri.js', cat: 'units', icon: 'hijri',
    title: 'Today’s Hijri Date: What Is the Islamic Date Today? | File Manager Toolkit',
    desc: 'Today’s Hijri date in the Umm al-Qura calendar, with today’s Gregorian date and the day of the week. Convert any date between Hijri and Gregorian. Free.',
    h1: 'Today’s Hijri Date', sub: 'The Islamic date today, with the Gregorian date and the day of the week.',
    body: hijriBody(), extra: hijriMonths() + hijriLinks,
    howto: ['<b>Today’s Hijri date</b> is at the top, with the Gregorian date under it. It follows your device’s date.', '<b>Pick another day</b> to see it in Hijri, or type a Hijri date to see it in Gregorian.', '<b>Choose the calendar</b>: Umm al-Qura, used in Saudi Arabia, or the standard civil one.'],
    faq: [
      ['Which calendar is today’s date taken from?', 'Umm al-Qura, the official calendar of Saudi Arabia, used by most Gulf countries. You can switch to the standard civil calendar.'],
      ['Why can today’s Hijri date differ by one day in my country?', 'Each month starts when the new moon is seen. Some countries announce it a day earlier or later than Umm al-Qura, mostly for Ramadan, Shawwal and Dhu al-Hijjah.'],
      ['How many days are in a Hijri year?', '354 or 355 days, about 11 days shorter than the Gregorian year. That is why Ramadan comes about 11 days earlier every year.'],
      ['Is it free?', 'Yes, free and without sign-up. It works in your browser.'],
    ],
  },
  vatCountry({
    file: 'vat-calculator-uae.html', rate: '5',
    title: 'UAE VAT Calculator 5%: Add or Remove VAT in AED | File Manager Toolkit',
    desc: 'Add 5% UAE VAT to a price or take it out of a total in dirhams. Amount before VAT, the VAT and the total, as you type. Free.',
    h1: 'UAE VAT Calculator (5%)', sub: 'Add 5% VAT to a price or take it out of a total, in dirhams.',
    faq: [
      ['What is the VAT rate in the UAE?', '5%. VAT started in the UAE on 1 January 2018 and is run by the Federal Tax Authority (FTA). Some supplies are 0% or exempt.'],
      ['How do I take 5% VAT out of a price?', 'Divide by 1.05. A total of AED 1,050 is AED 1,000 before VAT, so the VAT is AED 50.'],
      ['How do I add 5% VAT?', 'Multiply by 1.05. AED 1,000 plus VAT is AED 1,050.'],
      ['When must a business register for VAT?', 'When its taxable sales pass AED 375,000 a year. Between AED 187,500 and 375,000 it can register if it wants to.'],
    ],
  }),
  vatCountry({
    file: 'vat-calculator-saudi.html', rate: '15',
    title: 'Saudi VAT Calculator 15%: Add or Remove VAT in SAR | File Manager Toolkit',
    desc: 'Add 15% Saudi VAT to a price or take it out of a total in riyals. Amount before VAT, the VAT and the total, as you type. Free.',
    h1: 'Saudi VAT Calculator (15%)', sub: 'Add 15% VAT to a price or take it out of a total, in riyals.',
    faq: [
      ['What is the VAT rate in Saudi Arabia?', '15% since 1 July 2020. It was 5% when VAT started in January 2018. It is run by ZATCA.'],
      ['How do I take 15% VAT out of a price?', 'Divide by 1.15. A total of SAR 1,150 is SAR 1,000 before VAT, so the VAT is SAR 150.'],
      ['How do I add 15% VAT?', 'Multiply by 1.15. SAR 1,000 plus VAT is SAR 1,150.'],
      ['Can I use it for e-invoices (Fatoora)?', 'It works out the numbers. Tax invoices in Saudi Arabia must be issued from an e-invoicing system that meets ZATCA rules.'],
    ],
  }),
  vatCountry({
    file: 'vat-calculator-egypt.html', rate: '14',
    title: 'Egypt VAT Calculator 14%: Add or Remove VAT in EGP | File Manager Toolkit',
    desc: 'Add 14% Egyptian VAT to a price or take it out of a total in pounds. Amount before VAT, the VAT and the total, as you type. Free.',
    h1: 'Egypt VAT Calculator (14%)', sub: 'Add 14% VAT to a price or take it out of a total, in Egyptian pounds.',
    faq: [
      ['What is the VAT rate in Egypt?', '14% since July 2017 (it started at 13% in 2016). Some goods and services have other rates or are exempt. It is run by the Egyptian Tax Authority.'],
      ['How do I take 14% VAT out of a price?', 'Divide by 1.14. A total of EGP 1,140 is EGP 1,000 before VAT, so the VAT is EGP 140.'],
      ['How do I add 14% VAT?', 'Multiply by 1.14. EGP 1,000 plus VAT is EGP 1,140.'],
      ['When must a business register for VAT?', 'When its sales pass EGP 500,000 a year.'],
    ],
  }),
  {
    file: 'sqft-to-sqm.html', cat: 'units', icon: 'area', conv: { cat: 'area', from: 'ft2', to: 'm2', table: [100, 200, 300, 400, 500, 600, 700, 750, 800, 900, 1000, 1200, 1500, 1800, 2000, 2500, 3000, 4000, 5000, 10000], table2: [1, 10, 20, 50, 75, 100, 120, 150, 200, 250, 300, 500, 1000] },
    title: 'Square Feet to Square Meters: ft² to m² Converter, with Table | File Manager Toolkit',
    desc: 'Convert square feet to square metres (sqft to sqm) for flats, villas and offices. 1 ft² = 0.092903 m². Ready table from 100 to 10,000 sq ft. Free.',
    h1: 'Square Feet to Square Meters', sub: 'ft² to m² and back. 1 ft² = 0.092903 m².',
    faq: [
      ['How do I change square feet to square metres?', 'Multiply by 0.092903, or divide by 10.7639. A 1,000 sq ft flat is 92.9 m².'],
      ['Why are flats in the UAE sold in square feet?', 'Developers and listings in Dubai and the other emirates use square feet, so the size here helps you compare with square metres.'],
      convFaqCommon,
    ],
  },
  {
    file: 'lbs-to-kg.html', cat: 'units', icon: 'weight', conv: { cat: 'mass', from: 'lb', to: 'kg', table: [...lin(1, 20), 25, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 180, 200, 250, 300] },
    title: 'Lbs to Kg Converter: Pounds to Kilograms, with Table | File Manager Toolkit',
    desc: 'Convert pounds to kilograms (lbs to kg) and kg to lbs instantly. 1 lb = 0.453592 kg. Ready table from 1 to 300 lbs. Free.',
    h1: 'Lbs to Kg', sub: 'Pounds to kilograms and back. 1 lb = 0.453592 kg.',
    faq: [
      ['How many kilograms is a pound?', 'One pound is 0.453592 kg. To change lbs to kg, multiply by 0.453592, or divide by 2.20462.'],
      convFaqCommon,
    ],
  },
  {
    file: 'inches-to-cm.html', cat: 'units', icon: 'length', conv: { cat: 'length', from: 'in', to: 'cm', table: [...lin(1, 24), 30, 32, 36, 40, 42, 43, 50, 55, 60, 65, 70, 75, 85] },
    title: 'Inches to Cm Converter: Inches to Centimetres, with Table | File Manager Toolkit',
    desc: 'Convert inches to centimetres (in to cm) and cm to inches instantly. 1 inch = 2.54 cm. Ready table, TV and screen sizes too. Free.',
    h1: 'Inches to Cm', sub: 'Inches to centimetres and back. 1 inch = 2.54 cm.',
    faq: [
      ['How many centimetres is an inch?', 'Exactly 2.54 cm. To change inches to cm, multiply by 2.54.'],
      ['How big is a 55-inch TV in cm?', 'TV sizes are measured corner to corner: 55 inches is 139.7 cm diagonally.'],
      convFaqCommon,
    ],
  },
  {
    file: 'feet-to-meters.html', cat: 'units', icon: 'length', conv: { cat: 'length', from: 'ft', to: 'm', table: [...lin(1, 20), 25, 30, 40, 50, 100, 200, 500, 1000, 5000, 10000] },
    title: 'Feet to Meters Converter: ft to m, with Table | File Manager Toolkit',
    desc: 'Convert feet to metres (ft to m) and metres to feet instantly. 1 ft = 0.3048 m. Ready conversion table. Free.',
    h1: 'Feet to Meters', sub: 'Feet to metres and back. 1 ft = 0.3048 m.',
    faq: [
      ['How many metres is a foot?', 'Exactly 0.3048 metres. To change feet to metres, multiply by 0.3048.'],
      ['How do I convert feet and inches to metres?', 'Multiply the feet by 0.3048 and the inches by 0.0254, then add them. 5 ft 10 in = 1.524 + 0.254 = 1.778 m.'],
      convFaqCommon,
    ],
  },
  {
    file: 'miles-to-km.html', cat: 'units', icon: 'length', conv: { cat: 'length', from: 'mi', to: 'km', table: [1, 2, 3, 3.1, 5, 6.2, 10, 13.1, 15, 20, 25, 26.2, 30, 40, 50, 60, 70, 80, 100, 200, 500, 1000] },
    title: 'Miles to Km Converter: Miles to Kilometres, with Table | File Manager Toolkit',
    desc: 'Convert miles to kilometres (mi to km) and km to miles instantly. 1 mile = 1.609344 km. Ready table, mph to km/h too. Free.',
    h1: 'Miles to Km', sub: 'Miles to kilometres and back. 1 mile = 1.609344 km.',
    faq: [
      ['How many kilometres is a mile?', 'One mile is 1.609344 km. To change miles to km, multiply by 1.609344.'],
      ['How do I change mph to km/h?', 'The same way: multiply by 1.609344. 60 mph is 96.6 km/h.'],
      convFaqCommon,
    ],
  },
  {
    file: 'fahrenheit-to-celsius.html', cat: 'units', icon: 'temp', conv: { cat: 'temp', from: 'f', to: 'c', table: [-40, 0, 10, 20, 32, 40, 50, 60, 68, 70, 75, 77, 80, 86, 90, 95, 98.6, 100, 101, 102, 103, 104, 110, 120, 212, 300, 350, 375, 400, 425, 450], table2: [-20, -10, 0, 10, 20, 25, 30, 37, 38, 40, 100, 180, 200] },
    title: 'Fahrenheit to Celsius Converter: °F to °C, with Formula and Table | File Manager Toolkit',
    desc: 'Convert Fahrenheit to Celsius (°F to °C) and Celsius to Fahrenheit instantly. Formula: °C = (°F − 32) × 5/9. Table for fever, weather and oven. Free.',
    h1: 'Fahrenheit to Celsius', sub: '°F to °C and back. °C = (°F − 32) × 5/9.',
    faq: [
      ['What is the formula?', 'Celsius = (Fahrenheit − 32) × 5 ÷ 9. Fahrenheit = Celsius × 9 ÷ 5 + 32.'],
      ['Is 100 °F a fever?', '100 °F is 37.8 °C. A temperature of 100.4 °F (38 °C) or more is usually counted as a fever.'],
      ['What is 350 °F in an oven?', '350 °F is about 177 °C, usually set as 180 °C.'],
      convFaqCommon,
    ],
  },
  {
    file: 'qirat-to-sqm.html', cat: 'units', icon: 'area', conv: { cat: 'area', from: 'qirat', to: 'm2', table: [0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 24, 48, 72, 96, 120] },
    title: 'Qirat to Square Meters: How Many m² in a Qirat? | File Manager Toolkit',
    desc: 'How many square metres in a qirat? 1 qirat = 175.03 m², and 24 qirat = 1 feddan. Convert qirat to square metres and back, with a ready table. Free.',
    h1: 'Qirat to Square Meters', sub: '1 qirat = 175.03 m². 24 qirat = 1 feddan.',
    faq: [
      ['How many square metres is one qirat?', 'One qirat is 175.03 square metres. It is 1/24 of a feddan (4,200.83 m²).'],
      ['How many sahm are in a qirat?', '24 sahm. One sahm is about 7.29 m².'],
      convFaqCommon,
    ],
  },
  {
    file: 'rfi-log-template.html', script: 'rfilog.js', cat: 'eng', icon: 'rfi',
    title: 'Free RFI Log Template: Online Tracker, Excel Log and RFI Form',
    desc: 'Track RFIs online and download an Excel RFI log with days open, overdue flags and a summary that keep working in Excel. Print the RFI form as PDF. Free, no email, no sign-up.',
    h1: 'RFI Log', sub: 'Type each RFI in a short form. Get the Excel log, the printed RFI form and the email, all from one place.',
    body: rfiBody(), extra: rfiLinks,
    howto: ['<b>Type the subject and the question</b>, the drawing reference and who must answer. The answer date fills in by itself.', '<b>Read the quality check</b> under the question: it warns about two questions in one RFI, a missing reference or no suggested answer.', '<b>Print the RFI form</b> or copy it as an email, then <b>download the Excel log</b>. When the answer comes back, open the RFI and type it in.'],
    faq: [
      ['What is an RFI log?', 'A list of every Request for Information on a project: what was asked, who must answer, when the answer is needed, when it came back and what it changed. It shows at a glance which questions are holding up the work.'],
      ['What columns should an RFI log have?', 'RFI number, subject, question, drawing or spec reference, suggested answer, sent to (ball in court), date sent, answer needed by, date answered, answer, answered by, cost impact, time impact, status, days open and overdue. The Excel you download has all of them.'],
      ['Does the Excel keep working after I download it?', 'Yes. Days open and overdue are Excel formulas, so they update every day. Status and impact have drop-down lists, overdue rows turn red, and the Summary sheet counts open, overdue and late RFIs as you add rows. No macros.'],
      ['Why does the page warn me about my question?', 'The usual reasons an RFI waits for weeks: two questions in one RFI, no drawing reference, or no suggested answer for the designer to approve. The check catches these while you type, plus a subject that repeats an earlier RFI.'],
      ['How do I keep the log and the emails in step?', 'Use “Copy as email”. The subject line starts with the RFI number, so every reply in the thread carries it, and you can find the email from the log and the log from the email.'],
      ['Can I continue a log I already have in Excel?', 'Yes. Press “Open an Excel log” and choose the file. It reads the log you downloaded here, and most other RFI logs with headers like Subject, Question, Sent to and Status.'],
      ['Is it free? Where is my data?', 'Free, no email, no sign-up, no limit on the number of RFIs. The log stays in your browser on this device and is never uploaded. Download the Excel to share it with your team.'],
    ],
  },
  {
    file: 'daily-report-template.html', script: 'dailyreport.js', cat: 'eng', icon: 'daily',
    title: 'Free Construction Daily Report Template: Manpower, Weather Delays, Excel Log',
    desc: 'Fill in the construction daily report in two minutes: start from yesterday’s crews, log weather and lost hours every day, add photos. Print the report as PDF and keep one Excel log of every day with man-hours and delay totals. Free, no sign-up.',
    h1: 'Construction Daily Report', sub: 'Start from yesterday, change what is different, add a photo. Every day goes into one Excel log with man-hours and lost hours added up.',
    body: dailyBody(), extra: splitExample + rfiLinks,
    howto: ['<b>Press “Start from the last report”</b>: the crews and equipment from the last day are filled in. Change the numbers that are different today.', '<b>Log the weather every day</b>, also on good days, and the hours it cost. Type the work done with where and how much, and any delay with its cause. The check under the form warns when an entry is too vague to use later.', '<b>Print today’s report</b> as PDF for the client, or <b>download the Excel log</b>: one line per day, every crew, and totals of man-hours, weather days and lost hours.'],
    faq: [
      ['What goes in a construction daily report?', 'The date and weather, the crews on site (company, trade, number of workers, hours), the work done and where, deliveries, visitors and inspections, equipment, safety (toolbox talks, near misses, incidents), delays and problems with their cause, instructions received, and photos. This page has a field for each.'],
      ['The same crew did two jobs in one day. How do I log it?', 'Press “+ Task” on the crew’s row. A second row opens for the same people: type the next task and its hours. The man-hours of both rows are added, and the workers are counted once, on the page, in the printed report and in the Excel.'],
      ['Why log the weather on good days too?', 'Because a delay claim is judged against the normal days. “Clear, 68°F, no impact” every ordinary day is what makes the rainy days believable. Logging only bad days looks selective. The Excel log counts the days with weather impact and the hours lost.'],
      ['How does “Start from the last report” save time?', 'Most crews are the same as yesterday. It copies the crews, equipment and weather unit from your last saved day into a new day, so you only change what is different instead of typing the whole list again.'],
      ['Why does the page warn about my entries?', 'Daily reports are often too vague to help when something is disputed weeks later. The check warns when the work done has no location, when “as planned” stands alone, when a delay has no cause or no hours, and when the weather is missing.'],
      ['Does the Excel keep working after I download it?', 'Yes. It has a Daily log sheet (one line per day), a Manpower sheet (every crew on every day, man-hours as formulas) and a Summary with totals per company, days with weather impact and hours lost. Add days in Excel and the totals follow. No macros.'],
      ['Does it work on a phone on site?', 'Yes. The page works on a phone, the camera button adds photos to the day, and after the first visit it keeps working offline. Everything is saved in the browser as you type.'],
      ['Is it free? Where is my data?', 'Free, no email, no sign-up, no limit on days or photos. The reports and photos stay in your browser on this device and are never uploaded. Download the Excel or print the PDF to share them.'],
    ],
  },
  {
    file: 'punch-list-template.html', script: 'punchlist.js', cat: 'eng', icon: 'punch',
    title: 'Free Punch List Template: Photos, One List per Trade, Excel and PDF',
    desc: 'Walk the site and add punch items from your phone with photos. Get one printed list per trade, an Excel punch list with the photos in it and overdue flags, and close items only after they are checked. Free, no sign-up.',
    h1: 'Punch List', sub: 'Add each item on the walk, with a photo from your phone. Send every trade its own list. Close items only after someone checks the fix.',
    body: punchBody(), extra: rfiLinks,
    howto: ['<b>Walk the site and add each item</b>: where it is, what is wrong and which trade fixes it. Take the photo right there, so it is attached to the right item. The location and trade stay filled in for the next item in the same room.', '<b>Print one list per trade</b> (each trade gets its own pages, with the photos), or download the Excel punch list with the photos inside it.', '<b>When a trade says it is fixed</b>, mark it “Ready to check”. An item is closed only when someone types their name as the person who checked it.'],
    faq: [
      ['What is a punch list?', 'A list of the work that is not finished or not right near the end of a construction project: damaged finishes, missing trim, doors that do not latch, fixtures that do not work. Each item says where it is, what is wrong, who fixes it and by when. The project is not closed out until the list is done.'],
      ['Why add photos from the phone while walking?', 'Because the usual way loses time twice: notes on paper are typed up again at the desk, and the photos are matched to the items from memory. Here you take the photo on the item itself, so it can never end up on the wrong line, and it goes into the printed list and the Excel.'],
      ['Why one list per trade?', 'The painter does not need the electrician’s items. “Print one list per trade” gives each trade its own pages with only its items and photos, and a sign-off line. Hand it over or send the PDF.'],
      ['Why can I not close an item without a name?', 'An item a trade calls fixed is not closed yet. It goes to “Ready to check”, and it closes only when someone types their name as the person who checked the fix. That stops items being closed on someone’s word and coming back at the final walkthrough.'],
      ['Does the Excel keep working after I download it?', 'Yes. Days open and the overdue flag are Excel formulas, so they update every day. Status and priority have drop-down lists, overdue rows turn red, and a Summary sheet counts open, ready to check, overdue and closed items for each trade. Each item’s first photo is inside the sheet. No macros.'],
      ['Does it work on a phone and on site without signal?', 'Yes. The page works on a phone, the camera button takes the photo directly, and after the first visit it keeps working offline. Everything is saved in the phone’s browser as you go.'],
      ['Is it free? Where are my photos?', 'Free, no email, no sign-up, no limit on items or photos. The list and the photos stay in your browser on this device and are never uploaded. Download the Excel or the PDF to share them.'],
    ],
  },
  {
    file: 'submittal-log-template.html', script: 'submittal.js', cat: 'eng', icon: 'submittal',
    title: 'Free Submittal Log Template: Register with Submit-By and Order-By Dates',
    desc: 'A submittal register that works back from the date each item is needed on site: lead time and review time give the latest date to submit and to order. Excel with formulas, revisions, cover sheet. Free, no sign-up.',
    h1: 'Submittal Register', sub: 'Type when each item is needed on site and its lead time. See the latest date to submit and to order, before it is too late.',
    body: subBody(), extra: rfiLinks,
    howto: ['<b>Type the spec section and what the submittal is</b>, who prepares it and who reviews it.', '<b>Add the date it is needed on site and the lead time.</b> The page works back and shows the latest date to submit and the latest date to order, with time for one resubmission.', '<b>When the review comes back</b>, pick the result. If it says revise and resubmit, press “Resubmit”: a new revision line starts and the old one is kept. Then <b>download the Excel register</b>.'],
    faq: [
      ['What is a submittal log?', 'A list of every submittal on a project (shop drawings, product data, samples, mockups, test reports, closeout documents) with who prepares it, who reviews it, when it went out, when it came back and what the result was. It shows which items are holding up procurement.'],
      ['Why does it ask when the item is needed on site?', 'Because most late submittals were on time for review but too late for the factory. A steel package approved on its review date can still arrive weeks late if the mill needs six weeks. From the site date and the lead time, the page works back to the latest date to order and the latest date to submit, and flags them when they pass.'],
      ['How is the “submit by” date worked out?', 'Needed on site, minus the lead time, gives the order-by date. Minus two review periods (the first review and one resubmission) gives the submit-by date. Change the review time in the project details to match your contract.'],
      ['What happens when a submittal comes back “revise and resubmit”?', 'Open it and press “Resubmit”. A new line with the next revision number starts, dated today. The earlier revision is kept, marked superseded, so the history is never overwritten.'],
      ['Does the Excel keep working after I download it?', 'Yes. Review due, order by, submit by, days in review and the flag column are Excel formulas, so they update every day. Late rows turn red, resubmissions yellow, superseded revisions grey. The Summary sheet counts late, overdue and in-review items per reviewer. No macros.'],
      ['Can I continue a register I already have in Excel?', 'Yes. Press “Open an Excel register” and choose the file. It reads the register you downloaded here, and most other submittal logs with headers like Spec section, Title, Status and Date submitted.'],
      ['Is it free? Where is my data?', 'Free, no email, no sign-up, no limit on the number of submittals. The register stays in your browser on this device and is never uploaded. Download the Excel to share it with your team.'],
    ],
  },
  {
    file: 'square-footage-calculator.html', script: 'buildcalc.js', cat: 'calc', icon: 'sqft',
    title: 'Square Footage Calculator: Rooms, L-Shapes, Feet and Inches',
    desc: 'Add up the square feet of every room, L-shaped rooms, triangles and circles, in feet and inches or meters. Waste, boxes to buy and cost. Download Excel. Free, no pop-ups.',
    h1: 'Square Footage Calculator', sub: 'Every room in one list, in feet and inches or meters. Waste, boxes and cost included.',
    body: areaBody(), extra: bcLinks,
    howto: ['<b>Type the length and width</b> of the first room. Feet and inches work any way: 12\' 6", 12 6 or 12.5.', '<b>Add more rooms</b>, or choose another shape: L-shape, triangle, circle, trapezoid. Use “Cut out” for a stair hole or a kitchen island.', '<b>Add waste and the box size</b> to see how much flooring to buy, then download Excel or copy the link.'],
    faq: [
      ['How do I work out square feet?', 'Length × width, in feet. A room 12 ft 6 in by 10 ft 3 in is 12.5 × 10.25 = 128.1 sq ft. Watch the inches: 6 inches is 0.5 ft, not 0.6 ft. This calculator does that for you.'],
      ['How do I measure an L-shaped room?', 'Choose L-shape and type the overall length and width, then the size of the missing corner. Or add the room as two rectangles. Both give the same answer.'],
      ['How do I measure a lot or a room with no right angles?', 'Split it into triangles and measure the three sides of each one. The “Triangle (3 sides)” shape works out the area from the sides alone, no angles needed.'],
      ['How much extra flooring should I buy?', 'About 10% for straight layouts and 15% for diagonal or herringbone. Tile and laminate come in boxes, so type the coverage of one box and the calculator rounds up to whole boxes.'],
      ['Does the square footage of a house include the garage?', 'Not for listings and appraisals in the US. The ANSI Z765 standard counts finished, heated space above ground. Garages, unfinished basements and open porches are listed apart.'],
      bcFaqShare,
      bcFaqCommon,
    ],
  },
  {
    file: 'concrete-calculator.html', script: 'buildcalc.js', cat: 'calc', icon: 'concrete',
    title: 'Concrete Calculator: Yards and Bags for Slabs, Footings, Stairs',
    desc: 'How much concrete for a slab, footing, post holes, a round slab or stairs, all in one order. Cubic yards with waste, rounded to what the plant sells, and 40, 60 or 80 lb bags. Free.',
    h1: 'Concrete Calculator', sub: 'Slabs, footings, columns and stairs in one order. Yards rounded the way the plant sells, and bags.',
    body: concreteBody(), extra: bcLinks,
    howto: ['<b>Type the size of the slab or footing</b>: length and width in feet, thickness in inches.', '<b>Add every other pour</b> on the job, such as post holes, a round slab or steps, so you order once.', '<b>Check the waste</b> (10% is the usual margin) and read the yards to order, or the number of bags.'],
    faq: [
      ['How many yards of concrete do I need for a slab?', 'Length × width × thickness, all in feet, divided by 27. A 10 × 10 ft slab 4 inches thick is 10 × 10 × 0.333 ÷ 27 = 1.23 yd³, about 1.36 yd³ with 10% extra.'],
      ['How much extra concrete should I order?', 'About 10%. Forms bow, the ground is never perfectly flat and some spills. Running short costs more than a little left over: a second truck, a short-load fee and a weak joint where the two pours meet.'],
      ['Why does the order round up to a quarter yard?', 'Most ready-mix plants sell in steps of 1/4 yard (0.25 m³ in metric). The calculator rounds up so the number is one you can actually order.'],
      ['How many bags of concrete make a yard?', 'About 45 bags of 80 lb, 60 bags of 60 lb or 90 bags of 40 lb. An 80 lb bag makes about 0.6 cubic feet.'],
      ['Bags or a ready-mix truck?', 'Under about 1 yard, bags are usually cheaper because plants charge a short-load fee for small orders. Above that, order a truck: mixing 50+ bags by hand takes hours and the batches may not bond.'],
      ['How do I work out concrete for stairs?', 'Choose Stairs and type the number of steps, the rise and run of each step and the width. The calculator adds up each step as a solid block down to the ground, plus a top landing if you have one.'],
      bcFaqShare,
      bcFaqCommon,
    ],
  },
  {
    file: 'roof-pitch-calculator.html', script: 'buildcalc.js', cat: 'calc', icon: 'roof',
    title: 'Roof Pitch Calculator: Angle, Rafter Length, Squares, Bundles',
    desc: 'Roof pitch to angle and back, rafter length with and without overhang, hip rafters, roof area, squares and shingle bundles. Measure the pitch with your phone. Free.',
    h1: 'Roof Pitch Calculator', sub: 'Pitch, angle, rafter length with and without overhang, squares and bundles.',
    body: roofBody(), extra: pitchTable() + bcLinks,
    howto: ['<b>Type the pitch</b> (like 6 in 12), the angle, or the rise and run you measured. On a phone you can measure it with the phone itself.', '<b>Add the building width and length</b> and the overhang.', '<b>Read the rafter length</b>, shown both without and with the overhang, the roof area, squares and bundles.'],
    faq: [
      ['What does a 6/12 roof pitch mean?', 'The roof rises 6 inches for every 12 inches it runs level. That is an angle of 26.6° and a slope of 50%.'],
      ['How do I turn a roof pitch into degrees?', 'Angle = arctan(rise ÷ 12). 4/12 is 18.4°, 6/12 is 26.6°, 8/12 is 33.7°, 12/12 is 45°. See the chart below the calculator.'],
      ['Does the rafter length include the overhang?', 'Calculators differ, and that causes miscut rafters. This one shows both: the length from the wall to the ridge, and the length with the overhang measured along the slope. Seat cuts and ridge board thickness are up to you.'],
      ['How many squares is my roof?', 'A square is 100 sq ft of roof. The calculator takes the flat area with the overhangs, multiplies by the pitch factor, and divides by 100. Add 10% waste for a gable roof and about 15% for a hip roof.'],
      ['How many bundles of shingles per square?', 'Most shingles come 3 bundles to a square. Some heavy architectural shingles come 4 or 5, so check the wrapper and change the number.'],
      ['How do I measure the pitch with my phone?', 'Open this page on your phone, press “Measure the pitch with your phone” and lay the phone flat on the roof or along a rafter. It reads the angle from the phone’s tilt sensor. Be safe on the roof.'],
      bcFaqShare,
      bcFaqCommon,
    ],
  },
  {
    file: 'linear-feet-calculator.html', script: 'buildcalc.js', cat: 'calc', icon: 'ruler',
    title: 'Linear Feet Calculator: Boards to Buy, Cut List, Board Feet',
    desc: 'Add up linear feet in feet and inches, plan the boards to buy with a cut list, turn square feet into linear feet for decking or flooring, and work out board feet. Free.',
    h1: 'Linear Feet Calculator', sub: 'Total length, how many boards to buy with a cut list, and board feet.',
    body: linearBody(), extra: bcLinks,
    howto: ['<b>Choose what you need</b>: add up pieces, cover an area with boards, or board feet.', '<b>Type the pieces</b> with their length and how many, or the area and the board width.', '<b>Pick the board length you buy</b> (8, 10, 12, 16 ft). You get the number of boards and a cut list for each one.'],
    faq: [
      ['What is a linear foot?', 'Just a foot of length, measured along the board, whatever its width or thickness. Trim, baseboard, fencing and lumber are often priced by the linear foot.'],
      ['Linear feet, square feet and board feet: what is the difference?', 'Linear feet measure length. Square feet measure area (length × width). Board feet measure volume of wood: 1 board foot is 12 × 12 × 1 inch. A 2×6 that is 8 ft long is 8 linear feet and 8 board feet.'],
      ['How do I turn square feet into linear feet?', 'Divide the area by the board width in feet. 120 sq ft of 5½-inch decking is 120 ÷ 0.458 = 262 linear feet, plus waste.'],
      ['How many boards do I need?', 'Not just the total length ÷ board length: offcuts are wasted. The cut list puts the longest pieces first and fits the short ones into the offcuts, and allows for the saw cut.'],
      ['Why is a 2×4 not 2 inches by 4 inches?', '2×4 is the nominal size before drying and planing. It really measures 1½ × 3½ inches. Board feet are still worked out with the nominal size.'],
      bcFaqShare,
      bcFaqCommon,
    ],
  },
  {
    file: 'acres-to-square-feet.html', cat: 'units', icon: 'area', conv: { cat: 'area', from: 'ac', to: 'ft2', table: [0.1, 0.125, 0.15, 0.2, 0.25, 0.3, 0.33, 0.4, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 5, 10, 20, 40, 100], table2: [1000, 2000, 5000, 7500, 10000, 15000, 20000, 43560, 50000, 87120, 100000] },
    title: 'Acres to Square Feet: 1 Acre = 43,560 sq ft, with Table',
    desc: 'Convert acres to square feet for lots and land. 1 acre = 43,560 sq ft. Ready table from 0.1 to 100 acres, and square feet back to acres. Free.',
    h1: 'Acres to Square Feet', sub: 'Acres to sq ft and back. 1 acre = 43,560 square feet.', extra: bcLinks,
    faq: [
      ['How many square feet are in an acre?', '43,560 square feet. A quarter acre is 10,890 sq ft and half an acre is 21,780 sq ft.'],
      ['How big is an acre?', 'About 208.7 × 208.7 feet if it were square, or roughly 90% of an American football field without the end zones. In metric it is 4,046.86 m².'],
      ['How do I find the acreage of an odd-shaped lot?', 'Split the lot into triangles, measure the three sides of each, and add them in the Square Footage Calculator with the “Triangle (3 sides)” shape. It also shows the total in acres.'],
      convFaqCommon,
    ],
  },
  {
    file: 'square-feet-to-acres.html', cat: 'units', icon: 'area', conv: { cat: 'area', from: 'ft2', to: 'ac', table: [1000, 2000, 2500, 5000, 7000, 7500, 8000, 10000, 10890, 12000, 15000, 20000, 21780, 25000, 30000, 43560, 50000, 87120, 100000, 435600], table2: [0.1, 0.25, 0.5, 1, 2, 5, 10] },
    title: 'Square Feet to Acres: sq ft to Acres Converter, with Table',
    desc: 'Convert square feet to acres for lots, yards and land. 1 sq ft = 0.0000229568 acres. Ready table from 1,000 to 435,600 sq ft. Free.',
    h1: 'Square Feet to Acres', sub: 'sq ft to acres and back. Divide square feet by 43,560.', extra: bcLinks,
    faq: [
      ['How do I change square feet to acres?', 'Divide by 43,560. A 10,000 sq ft lot is 10,000 ÷ 43,560 = 0.23 acres.'],
      ['How many acres is a typical house lot?', 'In many US suburbs a lot is 5,000 to 10,000 sq ft, about 0.11 to 0.23 acres. A quarter-acre lot is 10,890 sq ft.'],
      ['My lot is not a rectangle. How do I get the square feet?', 'Use the Square Footage Calculator: add the lot as rectangles and triangles (3 sides each). It gives the total in square feet and acres.'],
      convFaqCommon,
    ],
  },
];

// ------------------------------------------------------------------ template
function page(p) {
  const conv = p.conv;
  const body = conv ? convBody(conv) : p.body;
  const howto = p.howto || convHow;
  const scripts = conv ? ['units-data.js', 'units.js', ...(p.extraScripts || [])] : [...(p.extraScripts || []), p.script].filter(Boolean);
  return `<!doctype html>
<html lang="en" data-lang-page="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${p.title}</title>
  <meta name="description" content="${p.desc}">
  <!-- seo:start -->
  <!-- seo:end -->
  <link rel="icon" href="assets/favicon.ico">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&family=Manrope:wght@600;700;800&display=swap">
  <link rel="stylesheet" href="assets/style.css">
  <script src="assets/theme.js"></script>
  <script src="assets/i18n.js"></script>
</head>
<body>
  <header class="site-header"></header>

  <main class="kit util cat-${p.cat}">
    <div class="tool-head">
      <div>
        <div class="crumb"><a href="./">All tools</a> / <a href="./#${p.cat}">${catName(p.cat)}</a></div>
        <div class="tool-title">
          <span class="tool-icon cat-${p.cat}">${icon(p.icon)}</span>
          <div><h1>${p.h1}</h1><p>${p.sub}</p></div>
        </div>
      </div>
    </div>

    ${body}
    ${conv ? convTable(conv) : ''}
    ${p.extra || ''}

    <section class="kit-about">
      <div>
        <h2>How to use ${p.h1}</h2>
        <ol>${howto.map((h) => `<li>${h}</li>`).join('')}</ol>
      </div>
      <div>
        <h2>Questions</h2>
        ${p.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('\n        ')}
      </div>
    </section>
  </main>

  <footer class="site-footer"></footer>

  <script src="assets/common.js"></script>
${scripts.map((s) => `  <script src="assets/${s}"></script>`).join('\n')}
</body>
</html>
`;
}

const only = process.argv.slice(2);
for (const p of PAGES) {
  if (only.length && !only.includes(p.file)) continue;
  fs.writeFileSync(p.file, page(p));
}
console.log(`util-pages: wrote ${only.length || PAGES.length} page(s)`);
export { PAGES };
