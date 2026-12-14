// Writes the parts every English page shares, from tools/catalog.mjs:
//   - the header, with the "All tools" menu
//   - the footer, with every tool
//   - the tool grid on the home page (between <!-- grid:start --> and <!-- grid:end -->)
// Run from the repo root, before tools/build.mjs:   node tools/layout.mjs
import fs from 'node:fs';
import path from 'node:path';
import { EXPLAIN } from './explain.mjs';
import { OPTIONS } from './explain-options.mjs';
import { CATS, TOOLS as ALL_TOOLS, icon, byHref, EVERYDAY, CALC_GROUPS, CALC_HUB } from './catalog.mjs';

// Tools shown in the menus and on the home page (hidden ones are search landing pages only).
const TOOLS = ALL_TOOLS.filter((t) => !t.hidden);

const ROOT = process.cwd();
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function header(up) {
  const cols = CATS.map((c) => {
    if (c.key === 'calc') {
      // One entry for all calculators, then its groups (CALC_GROUPS in catalog.mjs).
      const links = `<a href="${up}${CALC_HUB}"><span class="mi cat-calc">${icon('calc')}</span>Calculators</a>` +
        CALC_GROUPS.map((g) => `<a href="${up}${g.items[0][0]}" class="mi-sub">${esc(g.name)}</a>`).join('');
      return `<div class="mega-col"><h4>${esc(c.name)}</h4>${links}</div>`;
    }
    const links = TOOLS.filter((t) => t.cat === c.key)
      .map((t) => `<a href="${up}${t.href}"><span class="mi cat-${t.cat}">${icon(t.icon)}</span>${esc(t.name)}</a>`).join('');
    return `<div class="mega-col"><h4>${esc(c.name)}${EVERYDAY.includes(c.key) ? '<span class="mini-new">New</span>' : ''}</h4>${links}</div>`;
  }).join('\n          ');
  return `<header class="site-header">
    <div class="inner">
      <a class="brand" href="${up || './'}"><img src="${up}assets/favicon.ico" alt="">File Manager <span>Toolkit</span></a>
      <nav>
        <a href="${up}merge.html" class="hide-md">Merge PDF</a>
        <a href="${up}split.html" class="hide-md">Split PDF</a>
        <a href="${up}compress.html" class="hide-md">Compress PDF</a>
        <a href="${up}pdf-to-image.html" class="hide-md">PDF to JPG</a>
        <a href="${up}${CALC_HUB}" class="nav-calc">${icon('calc')}<span>Calculators</span></a>
        <div class="mega-wrap">
          <button class="mega-btn" type="button" aria-expanded="false" aria-controls="megaMenu">All tools <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
          <div class="mega" id="megaMenu" hidden>
          ${cols}
          </div>
        </div>
        <button class="theme-btn" type="button" data-theme-toggle aria-label="Switch light or dark mode"></button>
        <a class="donate-btn" href="https://www.paypal.com/paypalme/FileManagerApp/5" target="_blank" rel="noopener">♥ Donate</a>
      </nav>
    </div>
  </header>`;
}


// Every guide is linked from the footer, so each one is reachable from every page (not only from one tool).
const GUIDES = [
  ['merge-pdf-without-uploading.html', 'Merge PDFs without uploading'],
  ['list-folder-files-to-excel.html', 'List folder files to Excel'],
  ['rename-pdf-drawings-from-title-block.html', 'Rename drawings from the title block'],
  ['split-pdf-drawing-set-into-sheets.html', 'Split a drawing set into sheets'],
  ['pdf-drawings-to-excel-drawing-register.html', 'Drawing register from PDFs'],
  ['edit-title-block-text-in-pdf.html', 'Edit title block text in PDFs'],
  ['export-pdf-comments-to-excel.html', 'PDF comments to Excel'],
  ['export-bluebeam-markups-to-excel.html', 'Bluebeam markups to Excel'],
  ['check-submission-against-midp-iso-19650.html', 'Check a submission against the MIDP'],
  ['drawing-register-template-excel.html', 'Drawing register template'],
  ['document-transmittal-template-excel.html', 'Document transmittal template'],
].filter(([f]) => fs.existsSync(path.join(ROOT, 'guides', f)));

function footer(up) {
  const col = (title, keys) => `<div class="f-col"><h4>${title}</h4>${TOOLS.filter((t) => keys.includes(t.cat)).map((t) => `<a href="${up}${t.href}">${esc(t.name)}</a>`).join('')}</div>`;
  const guides = GUIDES.map(([href, text]) => `<a href="${up}guides/${href}">${text}</a>`).join('');
  return `<footer class="site-footer">
    <div class="inner">
      <div class="f-brand">
        <a class="brand" href="${up || './'}"><img src="${up}assets/favicon.ico" alt="">File Manager <span>Toolkit</span></a>
        <p>Free PDF and file tools that run in your browser. No upload, no sign-up, no limits.</p>
      </div>
      ${col('PDF tools', ['organize', 'optimize'])}
      ${col('Convert &amp; edit', ['convert', 'edit'])}
      ${col('Security &amp; files', ['security', 'files'])}
      ${col('For engineers', ['eng'])}
      ${col('Everyday tools', EVERYDAY)}
      <div class="f-col"><h4>Guides</h4>${guides}<h4 style="margin-top:14px">About</h4><a href="${up}about.html">About us</a><a href="${up}privacy.html">Privacy Policy</a><a href="${up}contact.html">Contact</a><a href="https://www.paypal.com/paypalme/FileManagerApp/5" target="_blank" rel="noopener">Donate</a><a href="https://github.com/scorpion30/file-manager-toolkit" target="_blank" rel="noopener">Source code</a></div>
    </div>
    <div class="f-bottom">© File Manager Toolkit · All processing happens locally in your browser.</div>
  </footer>`;
}

// Home page, under the hero:
//   1. "Most used" (<!-- top:start --> … <!-- top:end -->): Merge PDF as the big first card, then the next five.
//      A visitor who came for one PDF job sees it on the first screen.
//   2. Category buttons and search (in index.html), then the tools in sections, one per HOME_GROUPS entry
//      (<!-- grid:start --> … <!-- grid:end -->). Calculators show one card per calculator group.
// The order follows real use: assets/top-tools.json (written daily by tools/top-tools.mjs from the usage sheet).
// assets/home.js applies a newer list live, so the page never waits for a rebuild.
const SHORT = { 'pdf-to-image.html': 'PDF to JPG', 'image-to-pdf.html': 'JPG to PDF' };
let topList = ['merge.html', 'pdf-to-word.html', 'compress.html', 'split.html', 'pdf-to-image.html', 'image-to-pdf.html'];
try { topList = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'top-tools.json'), 'utf8')).tools.filter((h) => byHref(h)); } catch { /* keep the default */ }
const TOP = topList.map((h) => [h, SHORT[h] || byHref(h).name]);
const HOME_GROUPS = [
  { key: 'pdf', name: 'PDF tools', cats: ['organize', 'optimize', 'edit', 'security'] },
  { key: 'convert', name: 'Convert', cats: ['convert'] },
  { key: 'files', name: 'Files & folders', cats: ['files'] },
  { key: 'eng', name: 'For engineers', cats: ['eng'] },
  { key: 'calc', name: 'Calculators & planners', cats: ['calc'] },
  { key: 'everyday', name: 'Everyday tools', cats: ['text', 'units', 'generate'] },
];
const groupOf = (cat) => (HOME_GROUPS.find((g) => g.cats.includes(cat)) || {}).key;

function top() {
  const [first, ...rest] = TOP.map(([h, n]) => ({ ...byHref(h), short: n }));
  const small = (t) => `<a class="top-card cat-${t.cat}" href="${t.href}"${t.drop ? ` data-drop="${t.drop}"` : ''}><span class="icon">${icon(t.icon)}</span><b>${esc(t.short)}</b></a>`;
  return `<!-- top:start -->
  <section class="top-tools" id="topTools" aria-labelledby="topTitle">
    <h2 id="topTitle" class="sec-title">Most used</h2>
    <div class="top-grid">
      <a class="top-card top-main cat-${first.cat}" href="${first.href}"${first.drop ? ` data-drop="${first.drop}"` : ''}>
        <span class="icon">${icon(first.icon)}</span>
        <span class="tm-text"><b>${esc(first.short)}</b><small>${esc(first.desc)}</small></span>
        ${first.drop === 'pdf' ? '<span class="btn primary tm-btn">Select PDF files</span>' : ''}
      </a>
      ${rest.map(small).join('\n      ')}
    </div>
  </section>
  <!-- top:end -->`;
}

function grid() {
  const card = (t) => `<a class="tool-card cat-${t.cat}${t.unique ? ' unique' : ''}" href="${t.href}" data-cat="${t.cat}" data-group="${groupOf(t.cat)}"${t.unique ? ' data-unique="1"' : ''}${t.drop ? ` data-drop="${t.drop}"` : ''}>
          ${t.unique ? '<span class="badge new-badge">New</span>' : ''}<span class="icon">${icon(t.icon)}</span>
          <h3>${esc(t.name)}</h3>
          <p>${esc(t.desc)}</p>
        </a>`;
  // One card for all calculators: it opens the VAT calculator, and the tabs on top lead to the rest.
  const calcCards = () => `<a class="tool-card cat-calc calc-group-card" href="${CALC_HUB}" data-cat="calc" data-group="calc">
          <span class="icon">${icon('calc')}</span>
          <h3>Calculators</h3>
          <p>VAT, percentages, square footage, concrete, roof pitch and linear feet.</p>
          <span class="cg-list">${CALC_GROUPS.map((g) => `<span>${esc(g.name)}</span>`).join('')}</span>
        </a>`;
  const sections = HOME_GROUPS.map((g) => {
    // The calculators share one card; the planners are tools of their own, so they get their own cards next to it.
    const planners = () => ['money-planner.html', 'project-planner.html'].map(byHref).filter(Boolean).map(card).join('\n        ');
    const cards = g.key === 'calc' ? [calcCards(), planners()].join('\n        ') : TOOLS.filter((t) => g.cats.includes(t.cat)).map(card).join('\n        ');
    const more = '';
    return `<section class="home-sec" id="sec-${g.key}" data-group="${g.key}" aria-labelledby="h-${g.key}">
        <div class="sec-head"><h2 id="h-${g.key}">${esc(g.name)}</h2>${more}</div>
        <div class="tool-grid all-tools">
        ${cards}
        </div>
      </section>`;
  }).join('\n      ');
  return `<!-- grid:start -->
      ${sections}
      <div class="tool-grid all-tools home-ask">
        <a class="tool-card request" href="#feedback" data-feedback="idea" data-cat="request">
          <span class="icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>
          <h3>Need another tool?</h3>
          <p>Tell us what you still do by hand. The most requested tools get built next.</p>
        </a>
      </div>
      <!-- grid:end -->`;
}

// "Related tools" at the end of every tool page: the others in its category, then the most used ones.
const POPULAR = ['merge.html', 'pdf-to-word.html', 'remove-bg.html', 'compress.html', 'split.html', 'pdf-to-image.html', 'pages.html', 'rename.html', 'watermark.html', 'ocr.html'];
// Hidden pages (one-conversion landing pages like kg-to-lbs) are not in the menus, so they link to each other here:
// the reverse conversion first, then the nearest ones on both sides in the catalog, so each gets links from several pages.
const flip = (n) => n.split(' to ').reverse().join(' to ');
function hiddenSiblings(me) {
  const list = ALL_TOOLS.filter((t) => t.hidden && t.cat === me.cat);
  const at = list.indexOf(me);
  const near = [];
  for (let d = 1; d < list.length; d++) for (const k of [at + d, at - d]) near.push(list[((k % list.length) + list.length) % list.length]);
  const rev = list.filter((t) => t.name === flip(me.name));
  return [...rev, ...near].filter((t, i, all) => t !== me && all.indexOf(t) === i);
}
function related(file) {
  const me = byHref(file);
  const sameCat = TOOLS.filter((t) => t.cat === me.cat && t.href !== file);
  const picks = [...(me.hidden ? sameCat.slice(0, 1) : sameCat), ...hiddenSiblings(me), ...POPULAR.map(byHref)]
    .filter((t, i, all) => t.href !== file && all.findIndex((x) => x.href === t.href) === i).slice(0, 6);
  const cards = picks.map((t) => `<a class="tool-card cat-${t.cat}" href="${t.href}">
          <span class="icon">${icon(t.icon)}</span>
          <h3>${esc(t.name)}</h3>
          <p>${esc(t.desc)}</p>
        </a>`).join('\n        ');
  return `<!-- related:start -->
    <section class="related-tools">
      <h2>Related tools</h2>
      <div class="tool-grid">
        ${cards}
      </div>
    </section>
    <!-- related:end -->`;
}

const pages = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).map((f) => ({ file: f, up: '' })),
  ...fs.readdirSync(path.join(ROOT, 'guides')).filter((f) => f.endsWith('.html')).map((f) => ({ file: 'guides/' + f, up: '../' })),
];
let n = 0;
for (const { file, up } of pages) {
  const p = path.join(ROOT, file);
  let html = fs.readFileSync(p, 'utf8');
  if (!html.includes('<header class="site-header">')) continue;
  const before = html;
  html = html.replace(/<header class="site-header">[\s\S]*?<\/header>/, header(up));
  html = html.replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, footer(up));
  if (file === 'index.html') html = html.replace(/<!-- grid:start -->[\s\S]*?<!-- grid:end -->/, grid()).replace(/<!-- top:start -->[\s\S]*?<!-- top:end -->/, top()).replace(/\n?\s*<!-- quick:start -->[\s\S]*?<!-- quick:end -->/, '');
  else if (byHref(file)) {
    html = html.replace(/\n?\s*<!-- related:start -->[\s\S]*?<!-- related:end -->/, '');
    html = html.replace(/(\n\s*)<\/main>/, (m, ws) => `\n    ${related(file)}${ws}</main>`);
  }
  // Longer explanation (tools/explain.mjs), just before Related tools. English only: build.mjs drops it from translations.
  html = html.replace(/\n?\s*<!-- explain:start -->[\s\S]*?<!-- explain:end -->/, '');
  if (EXPLAIN[file]) {
    const block = `<!-- explain:start -->
    <section class="kit-explain">
${[...EXPLAIN[file], ...(OPTIONS[file] ? [['Every button and option, explained', OPTIONS[file]]] : [])]
  .map(([h, body]) => `      <h2>${h}</h2>${body.trimEnd()}`).join('\n')}
    </section>
    <!-- explain:end -->`;
    html = html.includes('<!-- related:start -->')
      ? html.replace(/(\n\s*)<!-- related:start -->/, (m, ws) => `${ws}${block}${ws}<!-- related:start -->`)
      : html.replace(/(\n\s*)<\/main>/, (m, ws) => `${ws}${block}${ws}</main>`);
  }
  if (html !== before) { fs.writeFileSync(p, html); n++; }
}
console.log(`layout: updated ${n} page(s), ${TOOLS.length} tools`);
