// Saves the tools people really used in the last 30 days to assets/top-tools.json.
// The home page's "Most used" cards follow it (assets/home.js reorders them live; tools/layout.mjs bakes it
// into the HTML on the next build). Source: the usage sheet's web app (?action=top), page names and counts only.
// Run by .github/workflows/top-tools.yml every day; also fine to run by hand: node tools/top-tools.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS } from './catalog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'top-tools.json');
const API = 'https://script.google.com/macros/s/AKfycbwOQ4Pxxbh48n5vvSuQliU3XUt7eYPAn0j7EfWz8D3u07ByQVKleONhLfNXs8pPNnMsIQ/exec?action=top';
// Always on the list when usage alone gives fewer than 6 tools.
const FILL = ['merge.html', 'pdf-to-word.html', 'compress.html', 'split.html', 'pdf-to-image.html', 'image-to-pdf.html', 'remove-bg.html', 'rename.html'];
const COUNT = 6;

const shown = new Set(TOOLS.filter((t) => !t.hidden).map((t) => t.href));
const res = await fetch(API);
if (!res.ok) throw new Error('usage sheet answered ' + res.status);
const data = await res.json();
if (!Array.isArray(data.tools)) throw new Error('unexpected answer: ' + JSON.stringify(data).slice(0, 200));
const used = data.tools.filter((t) => shown.has(t.page) && t.users >= 2).map((t) => t.page);
const list = [...new Set([...used, ...FILL.filter((h) => shown.has(h))])].slice(0, COUNT);

let old = {};
try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* first run */ }
if (JSON.stringify(old.tools) === JSON.stringify(list)) {
  console.log('top tools unchanged:', list.join(', '));
} else {
  fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), days: data.days, tools: list }, null, 1) + '\n');
  console.log('top tools updated:', list.join(', '));
}
