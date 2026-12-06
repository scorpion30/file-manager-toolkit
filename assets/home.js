/* Home page: tool filter (All / File / PDF / Review / Favourites), search box and favourite stars.
 * The header links #files, #pdf and #review pick the matching filter, so they keep working.
 * Favourites are kept in this browser only (localStorage). */
(() => {
  'use strict';
  // Filters: the home sections (data-group on each card) and, for old links like ./#organize, the tool categories (data-cat).
  const groups = { unique: 1, pdf: 1, convert: 1, files: 1, eng: 1, calc: 1, everyday: 1, organize: 1, optimize: 1, edit: 1, security: 1, text: 1, units: 1, generate: 1, review: 'eng' };
  const KEY = 'fm-favs';
  const ar = document.documentElement.lang === 'ar';
  let filter = 'all';
  let favs = [];
  try { favs = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { favs = []; }
  const saveFavs = () => { try { localStorage.setItem(KEY, JSON.stringify(favs)); } catch { /* ignore */ } };
  const norm = (t) => (t || '').toLowerCase().replace(/[ً-ْ]/g, '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ');

  function apply() {
    const q = norm(document.getElementById('toolSearch')?.value.trim());
    let shown = 0;
    document.querySelectorAll('.filter [data-filter]').forEach((b) => {
      const on = b.dataset.filter === filter;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.querySelectorAll('.all-tools .tool-wrap').forEach((w) => {
      const card = w.querySelector('.tool-card');
      const href = card.getAttribute('href');
      const cat = card.dataset.cat;
      const okFilter = filter === 'all' || filter === cat || filter === card.dataset.group || (filter === 'fav' && favs.includes(href)) || (filter === 'unique' && card.dataset.unique);
      const okSearch = !q || norm(card.innerText).includes(q);
      const show = okFilter && okSearch && !(filter !== 'all' && cat === 'request');
      w.hidden = !show;
      if (show) shown++;
    });
    // Hide a home section when none of its tools match.
    document.querySelectorAll('.home-sec').forEach((sec) => { sec.hidden = !sec.querySelector('.tool-wrap:not([hidden])'); });
    // "Most used" only shows on the full list, not while filtering or searching.
    const top = document.getElementById('topTools');
    if (top) top.hidden = filter !== 'all' || !!q;
    const none = document.getElementById('noResults');
    if (none) none.hidden = shown > 0;
    if (q && !shown) reportMiss();
  }

  // A search that finds no tool is a request: send the words (nothing else personal) to the Search Radar sheet,
  // once per word per visit, after the visitor stops typing.
  const MISS_API = 'https://script.google.com/macros/s/AKfycbyCnBkRcDDEacfhfqEE1KKnFHkFFXRaTmgkp_YiOiTrU2fKCtFFm4Ml6KKCEZUtu4vf/exec';
  const missSent = new Set();
  let missTimer = 0;
  function reportMiss() {
    clearTimeout(missTimer);
    missTimer = setTimeout(() => {
      const raw = (document.getElementById('toolSearch')?.value || '').trim().slice(0, 100);
      if (raw.length < 3 || missSent.has(raw.toLowerCase()) || navigator.webdriver) return;
      if (document.querySelector('.all-tools .tool-wrap:not([hidden])')) return;
      missSent.add(raw.toLowerCase());
      const qs = new URLSearchParams({ action: 'miss', q: raw, lang: document.documentElement.lang || '', page: location.pathname, site: 'fmt' });
      fetch(MISS_API + '?' + qs.toString(), { mode: 'no-cors' }).catch(() => {});
    }, 1800);
  }

  function wrapCards() {
    document.querySelectorAll('.tool-grid > .tool-card').forEach((card) => {
      const wrap = document.createElement('div');
      wrap.className = 'tool-wrap' + (card.classList.contains('featured') ? ' featured-wrap' : '');
      card.replaceWith(wrap);
      wrap.append(card);
      if (card.classList.contains('request')) return;
      const href = card.getAttribute('href');
      const name = card.querySelector('h3')?.textContent || '';
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'fav-btn';
      star.setAttribute('translate', 'no');
      const paint = () => {
        const on = favs.includes(href);
        star.textContent = on ? '★' : '☆';
        star.setAttribute('aria-pressed', on ? 'true' : 'false');
        star.setAttribute('aria-label', (ar ? (on ? 'إزالة من المفضلة: ' : 'إضافة للمفضلة: ') : (on ? 'Remove from favourites: ' : 'Add to favourites: ')) + name);
      };
      paint();
      star.addEventListener('click', () => {
        favs = favs.includes(href) ? favs.filter((h) => h !== href) : favs.concat(href);
        saveFavs();
        paint();
        apply();
      });
      wrap.append(star);
    });
  }

  function fromHash() {
    const id = location.hash.slice(1);
    if (groups[id]) {
      filter = typeof groups[id] === 'string' ? groups[id] : id;
      apply();
      document.querySelector('.tools-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }


  // ---------- drop a folder / PDFs on a top card to open it in that tool ----------
  // Saves the dropped handles in IndexedDB (same store as FM.saveHandoff in common.js) and opens
  // the tool with ?dropped, so the visitor skips the "choose a folder" step. Chrome / Edge only.
  const T = (en, arText) => (ar ? arText : en);
  function homeToast(msg) {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.id = 'toasts'; document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }
  function saveHandoff(handles) {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('fm-drop', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('h');
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction('h', 'readwrite');
        tx.objectStore('h').put({ at: Date.now(), handles }, 'last');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }
  const log = (k) => { try { window.FMlog && window.FMlog(k); } catch { /* ignore */ } };

  function wireCardDrop() {
    const cards = [...document.querySelectorAll('.top-card[data-drop], .all-tools .tool-card[data-drop]')];
    if (!cards.length) return;
    const supported = typeof DataTransferItem !== 'undefined' && 'getAsFileSystemHandle' in DataTransferItem.prototype;
    const hasFiles = (e) => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files');
    // A file dropped next to the cards must not make the browser open it instead of the site.
    document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    document.addEventListener('drop', (e) => { if (hasFiles(e)) e.preventDefault(); });

    if (supported && matchMedia('(pointer: fine)').matches) {
      const tip = document.createElement('p');
      tip.className = 'hx-droptip';
      tip.innerHTML = T('<b>Tip:</b> drag a folder from your computer onto a card to open it straight in that tool.',
        '<b>نصيحة:</b> اسحب فولدر من جهازك وارميه على أي كارت، يفتح على طول في الأداة دي.');
      document.querySelector('.top-grid')?.after(tip);
    }

    cards.forEach((card) => {
      const kind = card.dataset.drop;
      const pdf = kind === 'pdf' || kind === 'image';
      const href = card.matches('a') ? card.getAttribute('href') : card.querySelector('.btn.primary').getAttribute('href');
      const veil = document.createElement('div');
      veil.className = 'hx-drop';
      veil.setAttribute('aria-hidden', 'true');
      veil.innerHTML = `<span class="hx-drop-ico">📂</span><b>${kind === 'image' ? T('Drop images or a folder', 'ارمي صور أو فولدر') : pdf ? T('Drop PDFs or a folder', 'ارمي ملفات PDF أو فولدر') : T('Drop the folder here', 'ارمي الفولدر هنا')}</b>
        <small>${T('It opens in this tool', 'هيفتح في الأداة دي')}</small>`;
      card.appendChild(veil);
      let depth = 0;
      card.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; depth++; card.classList.add('dragover'); });
      card.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) card.classList.remove('dragover'); });
      card.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
      card.addEventListener('drop', async (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        depth = 0;
        card.classList.remove('dragover');
        if (!supported) {
          homeToast(T('Dropping works in Chrome and Edge. Opening the tool…', 'السحب والإفلات شغال في Chrome و Edge. بنفتحلك الأداة…'));
          setTimeout(() => { location.href = href; }, 1500);
          return;
        }
        // getAsFileSystemHandle() must be called for every item before the first await.
        const pending = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => i.getAsFileSystemHandle());
        let handles = (await Promise.all(pending.map((p) => p.catch(() => null)))).filter(Boolean);
        const okFile = kind === 'image' ? /\.(jpe?g|png|webp|gif|bmp|avif|tiff?)$/i : /\.pdf$/i;
        handles = pdf ? handles.filter((h) => h.kind === 'directory' || okFile.test(h.name))
          : handles.filter((h) => h.kind === 'directory').slice(0, 1);
        if (!handles.length) {
          homeToast(kind === 'image' ? T('Drop images or a folder.', 'ارمي صور أو فولدر.') : pdf ? T('Drop PDF files or a folder.', 'ارمي ملفات PDF أو فولدر.') : T('Drop a folder, not a file.', 'ارمي فولدر، مش ملف.'));
          return;
        }
        card.classList.add('opening');
        log('home-drop-' + href.replace(/\.html.*$/, ''));
        try { await saveHandoff(handles); location.href = href + (href.includes('?') ? '&' : '?') + 'dropped'; }
        catch { location.href = href; }
      });
    });
  }

  // ---------- "Most used" follows real use ----------
  // assets/top-tools.json is refreshed every day from the usage sheet (tools/top-tools.mjs). When it lists other
  // tools than the ones baked into this page, rebuild the cards from the matching cards in the tool grid below
  // (already in this page's language). The first one is the big card.
  let topLocked = false; // set once the cards are wired for drag and drop: too late to swap them then
  async function freshTop() {
    const grid = document.querySelector('#topTools .top-grid');
    if (!grid) return;
    const base = (document.querySelector('script[src*="home.js"]')?.getAttribute('src') || 'assets/home.js').replace(/assets\/home\.js.*$/, '');
    let list;
    try {
      const r = await fetch(base + 'assets/top-tools.json', { cache: 'no-cache' });
      list = (await r.json()).tools;
    } catch { return; }
    const now = [...grid.querySelectorAll('.top-card')].map((c) => c.getAttribute('href'));
    if (!Array.isArray(list) || list.join() === now.join()) return;
    const pick = list.map((h) => document.querySelector(`.all-tools .tool-card[href="${h}"]`)).filter(Boolean);
    if (pick.length < 3) return;
    const btnText = grid.querySelector('.tm-btn')?.textContent || '';
    const cards = pick.slice(0, 6).map((src, i) => {
      const a = document.createElement('a');
      a.href = src.getAttribute('href');
      a.className = 'top-card ' + [...src.classList].filter((c) => c.startsWith('cat-')).join(' ') + (i ? '' : ' top-main');
      if (src.dataset.drop) a.dataset.drop = src.dataset.drop;
      const ico = src.querySelector('.icon').cloneNode(true);
      const name = src.querySelector('h3').textContent;
      if (i) {
        const b = document.createElement('b'); b.textContent = name;
        a.append(ico, b);
      } else {
        const text = document.createElement('span'); text.className = 'tm-text';
        const b = document.createElement('b'); b.textContent = name;
        const sm = document.createElement('small'); sm.textContent = src.querySelector('p')?.textContent || '';
        text.append(b, sm);
        a.append(ico, text);
        if (btnText && src.dataset.drop === 'pdf') {
          const btn = document.createElement('span'); btn.className = 'btn primary tm-btn'; btn.textContent = btnText;
          a.append(btn);
        }
      }
      return a;
    });
    if (!topLocked) grid.replaceChildren(...cards);
  }

  document.addEventListener('DOMContentLoaded', () => {
    wrapCards();
    // Drop targets are wired once the "Most used" cards are final (or after 1.5 s at most).
    Promise.race([freshTop(), new Promise((r) => setTimeout(r, 1500))]).catch(() => {}).then(() => { topLocked = true; wireCardDrop(); });
    document.querySelectorAll('.filter [data-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        filter = b.dataset.filter;
        apply();
        history.replaceState(null, '', filter === 'all' || filter === 'fav' ? '#tools' : '#' + filter);
      });
    });
    const search = document.getElementById('toolSearch');
    search?.addEventListener('input', apply);
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && search && document.activeElement !== search && !/input|textarea/i.test(document.activeElement?.tagName || '')) {
        e.preventDefault();
        search.focus();
        search.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    apply();
    fromHash();
  });
  addEventListener('hashchange', fromHash);
})();
