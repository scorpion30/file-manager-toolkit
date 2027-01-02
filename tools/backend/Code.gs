/**
 * File Manager Toolkit - feedback and usage backend.
 * Lives in a Google Sheet (Extensions > Apps Script), deployed as a web app that anyone can call.
 * The site (assets/backend.js) posts two kinds of rows:
 *   feedback -> sheet "Feedback": what the visitor wrote, optional name and e-mail
 *   usage    -> sheet "Usage": one row per page visit, anonymous
 * Replying: write your answer in the "Your reply" column. Within 5 minutes it is e-mailed to the person
 * with their original message (or right away with menu Feedback > Send replies). People who left no e-mail
 * see the reply on the site the next time they open it in the same browser (found by their visitor number);
 * "Replied at" and "Notes" then say when it was seen.
 */

const SITE = 'https://filemanagertoolkit.com/';
const FROM_NAME = 'File Manager Toolkit';

const FEEDBACK = 'Feedback';
const USAGE = 'Usage';
const DASHBOARD = 'Dashboard';
const FEEDBACK_HEADERS = ['Date', 'Type', 'Message', 'Name', 'Email', 'Page', 'Lang', 'Visitor', 'Your reply', 'Replied at', 'Notes'];
const USAGE_HEADERS = ['Date', 'Visitor', 'New visitor', 'Page', 'Lang', 'Seconds', 'Buttons pressed', 'Came from', 'Mobile', 'Visit', 'Country', 'City', 'Time zone', 'Details'];
const TOOLS = 'Tools';
const COUNTRIES = 'Countries';
const REPEAT = 'Repeat visitors';
const P2W = 'PDF to Word';
const PROBLEMS = 'Problems';
// What a visitor saw go wrong, as the site notes it: never a finished job, whatever words it has in it.
const WENT_WRONG = /^(?:[a-z0-9]+-)?(?:error|blocked|said|hint|js|stuck|engine-slow|lastrun|file-(?:damaged|cut|empty|notpdf|too-big|over-2gb|unreadable|locked|engine|heic|picture|other))(?:-|$)/;
// Countries worth reaching (big English and Arabic audiences): the Countries tab lists those with no visitors yet.
const KEY_COUNTRIES = ['United States', 'United Kingdom', 'Canada', 'Australia', 'India', 'Pakistan', 'Philippines', 'Nigeria',
  'South Africa', 'Kenya', 'Malaysia', 'Singapore', 'Ireland', 'New Zealand', 'Germany', 'France', 'Brazil', 'Indonesia',
  'United Arab Emirates', 'Saudi Arabia', 'Egypt', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Jordan', 'Lebanon', 'Iraq',
  'Morocco', 'Algeria', 'Tunisia', 'Libya', 'Sudan', 'Palestine', 'Syria', 'Yemen'];
const COL = { email: 5, name: 4, message: 3, lang: 7, reply: 9, repliedAt: 10, notes: 11 };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Feedback')
    .addItem('Send replies', 'sendReplies')
    .addItem('Refresh reports (Tools, Countries, Repeat visitors, PDF to Word, Problems)', 'refreshReports')
    .addSeparator()
    .addItem('Set up sheets', 'setup')
    .addToUi();
}

function doGet(e) {
  const action = e && e.parameter && e.parameter.action;
  if (action === 'top') {
    return ContentService.createTextOutput(JSON.stringify(topTools())).setMimeType(ContentService.MimeType.JSON);
  }
  if (action === 'reply') {
    return ContentService.createTextOutput(JSON.stringify(repliesFor(String(e.parameter.v || '')))).setMimeType(ContentService.MimeType.JSON);
  }
  if (action === 'refresh') {
    // Rebuilds the report tabs now (at most once every 5 minutes). Only says "ok": no data leaves the sheet.
    const cache = CacheService.getScriptCache();
    if (!cache.get('refreshed')) { cache.put('refreshed', '1', 300); refreshReports(); }
    return ContentService.createTextOutput('ok');
  }
  return ContentService.createTextOutput('ok');
}

/**
 * The tools people really used in the last 30 days, most first: for each tool page, how many different
 * visitors used it (finished a job, or stayed 40 s or more). Only page names and counts leave the sheet.
 * The home page's "Most used" cards follow this list (a GitHub Action saves it to assets/top-tools.json once a day).
 */
function topTools() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('top30');
  if (hit) return JSON.parse(hit);
  const sh = SpreadsheetApp.getActive().getSheetByName(USAGE);
  const rows = sh ? sh.getDataRange().getValues().slice(1) : [];
  const since = Date.now() - 30 * 86400000;
  const finished = /(download|done|own-(rename|export|split|file|folder)|export|excel|xlsx|invoice-pdf|save-folder|^text-|copy|convert|^run$|rate-up)/i;
  const users = {};
  for (const r of rows) {
    const when = r[0] instanceof Date ? r[0].getTime() : 0;
    if (when < since) continue;
    const page = String(r[3] || '').replace(/^[a-z]{2}\//, '');
    if (!page || page === 'home' || page.indexOf('/') >= 0) continue;
    const seconds = Number(r[5]) || 0;
    const did = String(r[6] || '').split(/\s+/).some((t) => {
      const key = t.split(':').pop();
      return key && !/^sample/.test(key) && finished.test(key) && !WENT_WRONG.test(key);
    });
    if (!did && seconds < 40) continue;
    (users[page] = users[page] || {})[String(r[1])] = 1;
  }
  const tools = Object.keys(users).map((p) => ({ page: p + '.html', users: Object.keys(users[p]).length }))
    .sort((a, b) => b.users - a.users).slice(0, 20);
  const out = { days: 30, tools };
  cache.put('top30', JSON.stringify(out), 3 * 3600);
  return out;
}

function doPost(e) {
  let data;
  try {
    data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return ContentService.createTextOutput('bad json');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let problem = false; // something went wrong: the Problems tab is written again right away
  try {
    const ss = SpreadsheetApp.getActive();
    if (data.kind === 'feedback') {
      const message = clip(data.message, 3000);
      if (!message) return ContentService.createTextOutput('empty');
      const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email || '')) ? clip(data.email, 200) : '';
      const row = [new Date(), clip(data.type, 20), message, clip(data.name, 100), email,
        clip(data.page, 100), clip(data.lang, 5), clip(data.visitor, 20), '', '', ''];
      sheet(ss, FEEDBACK, FEEDBACK_HEADERS).appendRow(row.map(safe));
      notifyOwner(row);
      problem = data.type === 'problem';
    } else if (data.kind === 'reply-seen') {
      replySeen(data);
    } else if (data.kind === 'usage') {
      const page = clip(data.page, 100);
      const name = pageName(page);
      const buttons = clip(data.actions, 3000).split(/\s+/).filter(Boolean).map((a) => name + ':' + a).join(' ');
      const us = sheet(ss, USAGE, USAGE_HEADERS);
      const seconds = Math.min(Number(data.seconds) || 0, 86400);
      // A page sends its row again each time it is hidden (so a run that finishes after a tab switch is not
      // lost). The same visit id updates its row (seconds and buttons) instead of adding a new visit.
      const visit = clip(data.visit, 20).replace(/[^\w]/g, '');
      const place = [clip(data.country, 60), clip(data.city, 60), clip(data.tz, 40)].map(safe);
      const details = safe(clip(data.details, 900));
      const wrong = (b, d) => plainProblems(String(b).split(/\s+/).map((t) => t.split(':').pop()).filter(Boolean), String(d)).length > 0;
      problem = wrong(buttons, details);
      if (us.getRange(1, 14).getValue() === '') {
        us.getRange(1, 1, 1, USAGE_HEADERS.length).setValues([USAGE_HEADERS]).setFontWeight('bold');
      }
      if (visit) {
        const last = us.getLastRow();
        const n = Math.min(300, last - 1);
        if (n > 0) {
          const ids = us.getRange(last - n + 1, 10, n, 1).getValues();
          for (let i = n - 1; i >= 0; i--) {
            if (ids[i][0] === visit) {
              const row = last - n + 1 + i;
              const was = us.getRange(row, 7, 1, 8).getValues()[0];
              if (was[0] === safe(buttons) && was[7] === details) problem = false; // nothing new
              else if (!problem) problem = wrong(was[0], was[7]); // it ended well after all: the row leaves the tab
              us.getRange(row, 6, 1, 2).setValues([[seconds, safe(buttons)]]);
              if (details) us.getRange(row, 14).setValue(details);
              // The country often arrives with the second send (the location lookup takes a moment).
              if (place[0] && us.getRange(row, 11).getValue() === '') us.getRange(row, 11, 1, 3).setValues([place]);
              return finish(problem, lock);
            }
          }
        }
      }
      us.appendRow([new Date(), clip(data.visitor, 20), data.isNew ? 'yes' : 'no',
        name, clip(data.lang, 5), seconds, buttons,
        clip(data.referrer, 100), data.mobile ? 'yes' : 'no', visit].map(safe).concat(place, [details]));
      reportsTrigger();
    }
    return finish(problem, lock);
  } finally {
    lock.releaseLock();
  }
}

/** The row is saved: others may write now. After a problem, the Problems tab is written again at once. */
function finish(problem, lock) {
  if (problem) {
    SpreadsheetApp.flush();
    lock.releaseLock();
    try { problemsNow(); } catch (err) { console.warn('problems tab', err); }
  }
  return ContentService.createTextOutput('ok');
}

/** Writes the Problems tab from the last visits. Two at the same moment wait for each other. */
function problemsNow() {
  const own = LockService.getDocumentLock();
  if (!own.tryLock(25000)) return; // the hourly refresh writes it
  try {
    const ss = SpreadsheetApp.getActive();
    const us = ss.getSheetByName(USAGE);
    const last = us.getLastRow();
    const n = Math.min(last - 1, 4000);
    const tz = ss.getSpreadsheetTimeZone();
    const fmt = (d) => Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm');
    problemsReport(ss, us.getRange(last - n + 1, 1, n, 14).getValues(), 'Updated ' + fmt(new Date()) + ' · written again the moment a visitor has a problem', fmt);
    SpreadsheetApp.flush();
  } finally { own.releaseLock(); }
}

/** Replies typed for one visitor number: only what that person wrote and our answer to it. */
function repliesFor(visitor) {
  if (!/^[a-z0-9]{6,20}$/.test(visitor)) return [];
  const rows = sheet(SpreadsheetApp.getActive(), FEEDBACK, FEEDBACK_HEADERS).getDataRange().getValues();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const reply = String(r[COL.reply - 1] || '').trim();
    if (!reply || String(r[7]) !== visitor) continue;
    const at = r[0] instanceof Date ? r[0].getTime() : i;
    out.push({ id: String(at), reply: reply.slice(0, 3000), message: String(r[COL.message - 1] || '').slice(0, 400) });
  }
  return out;
}

/** The site showed the replies to that visitor: note it next to each one. */
function replySeen(data) {
  const visitor = String(data.visitor || '');
  const ids = (Array.isArray(data.ids) ? data.ids : []).map(String);
  if (!/^[a-z0-9]{6,20}$/.test(visitor) || !ids.length) return;
  const sh = sheet(SpreadsheetApp.getActive(), FEEDBACK, FEEDBACK_HEADERS);
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const at = r[0] instanceof Date ? String(r[0].getTime()) : String(i);
    if (String(r[7]) !== visitor || !ids.includes(at) || !String(r[COL.reply - 1] || '').trim()) continue;
    if (!r[COL.repliedAt - 1]) sh.getRange(i + 1, COL.repliedAt).setValue(new Date());
    sh.getRange(i + 1, COL.notes).setValue('Seen on the site ' + Utilities.formatDate(new Date(), 'Asia/Dubai', 'yyyy-MM-dd HH:mm'));
  }
}

/** Sends every reply typed in "Your reply" that has not gone out yet. */
function sendReplies() {
  const sh = sheet(SpreadsheetApp.getActive(), FEEDBACK, FEEDBACK_HEADERS);
  const rows = sh.getDataRange().getValues();
  let sent = 0;
  let noEmail = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const reply = String(r[COL.reply - 1] || '').trim();
    if (!reply || r[COL.repliedAt - 1]) continue;
    const email = String(r[COL.email - 1] || '').trim();
    if (!email) {
      noEmail++;
      if (!r[COL.notes - 1]) sh.getRange(i + 1, COL.notes).setValue('No e-mail: shown on the site when this visitor comes back');
      continue;
    }
    const ar = r[COL.lang - 1] === 'ar';
    const name = String(r[COL.name - 1] || '').trim();
    const original = String(r[COL.message - 1] || '');
    const subject = ar ? 'رد على رسالتك - File Manager Toolkit' : 'Reply to your message - File Manager Toolkit';
    const hello = ar ? `أهلاً${name ? ' ' + name : ''}،` : `Hi${name ? ' ' + name : ''},`;
    const thanks = ar ? 'شكراً إنك كتبت لنا. ده ردنا على رسالتك:' : 'Thank you for writing to us. Here is our reply:';
    const yours = ar ? 'رسالتك:' : 'Your message:';
    const more = ar ? 'لو عندك أي سؤال تاني، رد على الإيميل ده.' : 'If you have anything else, just reply to this e-mail.';
    const dir = ar ? 'rtl' : 'ltr';
    const html = `<div dir="${dir}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#141a2b">
      <p>${esc(hello)}</p><p>${esc(thanks)}</p>
      <div style="border-${ar ? 'right' : 'left'}:4px solid #2f6fde;padding:4px 12px;margin:12px 0">${esc(reply).replace(/\n/g, '<br>')}</div>
      <p style="color:#5d667b;font-size:13px;margin-top:20px">${esc(yours)}</p>
      <div style="color:#5d667b;font-size:13px;border-${ar ? 'right' : 'left'}:3px solid #dfe3ec;padding:2px 10px">${esc(original).replace(/\n/g, '<br>')}</div>
      <p>${esc(more)}</p>
      <p><a href="${SITE}${ar ? 'ar/' : ''}">File Manager Toolkit</a></p></div>`;
    const plain = `${hello}\n\n${thanks}\n\n${reply}\n\n${yours}\n${original}\n\n${more}\n${SITE}${ar ? 'ar/' : ''}`;
    MailApp.sendEmail({ to: email, subject, body: plain, htmlBody: html, name: FROM_NAME });
    sh.getRange(i + 1, COL.repliedAt).setValue(new Date());
    sent++;
  }
  const msg = `Replies sent: ${sent}` + (noEmail ? ` · ${noEmail} reply(s) have no e-mail to send to` : '');
  try { SpreadsheetApp.getActive().toast(msg, 'Feedback', 8); } catch (err) { /* run by the timer: no screen */ }
}

/** Creates the sheets, headers and the dashboard. Safe to run again. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone());
  if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'sendReplies')) {
    ScriptApp.newTrigger('sendReplies').timeBased().everyMinutes(5).create();
  }
  const fb = sheet(ss, FEEDBACK, FEEDBACK_HEADERS);
  fb.setColumnWidth(3, 380); fb.setColumnWidth(COL.reply, 380);
  fb.getRange('C:C').setWrap(true); fb.getRange('I:I').setWrap(true);
  fb.getRange(1, COL.reply).setBackground('#e6eefc').setNote('Write your answer here. It is e-mailed within 5 minutes (or now: menu Feedback > Send replies).');
  const us = sheet(ss, USAGE, USAGE_HEADERS);
  us.setColumnWidth(7, 380);

  let d = ss.getSheetByName(DASHBOARD);
  if (!d) d = ss.insertSheet(DASHBOARD, 0);
  d.clear();
  const blocks = [
    ['A1', 'Summary', [
      ['Visits (all time)', '=COUNTA(Usage!A2:A)'],
      ['Visits, last 7 days', '=COUNTIF(Usage!A2:A,">="&(TODAY()-7))'],
      ['Visits, last 30 days', '=COUNTIF(Usage!A2:A,">="&(TODAY()-30))'],
      ['Different visitors', '=COUNTUNIQUE(Usage!B2:B)'],
      ['Visitors who came back', '=IFERROR(ROWS(UNIQUE(FILTER(Usage!B2:B,Usage!C2:C="no"))),0)'],
      ['Arabic visits', '=COUNTIF(Usage!E2:E,"ar")'],
      ['Mobile visits', '=COUNTIF(Usage!I2:I,"yes")'],
      ['Average seconds on a page', '=IFERROR(ROUND(AVERAGE(Usage!F2:F)),0)'],
      ['Feedback messages', '=COUNTA(Feedback!A2:A)'],
      ['Waiting for a reply', '=COUNTIFS(Feedback!E2:E,"<>",Feedback!J2:J,"")'],
    ]],
  ];
  d.getRange('A1').setValue('Summary').setFontWeight('bold').setFontSize(13);
  blocks[0][2].forEach((r, i) => { d.getRange(i + 2, 1).setValue(r[0]); d.getRange(i + 2, 2).setFormula(r[1]); });
  d.getRange('D1').setValue('Visits per page').setFontWeight('bold').setFontSize(13);
  d.getRange('D2').setFormula('=IFERROR(QUERY(Usage!A:I,"select D, count(A) where A is not null group by D order by count(A) desc label D \'Page\', count(A) \'Visits\'",1),"No visits yet")');
  d.getRange('G1').setValue('Buttons pressed most').setFontWeight('bold').setFontSize(13);
  d.getRange('G2').setFormula('=IFERROR(QUERY(FLATTEN(SPLIT(FILTER(Usage!G2:G,Usage!G2:G<>"")," ")),"select Col1, count(Col1) where Col1 <> \'\' group by Col1 order by count(Col1) desc label Col1 \'Page:button\', count(Col1) \'Clicks\'",0),"No clicks yet")');
  d.getRange('J1').setValue('Where visitors came from').setFontWeight('bold').setFontSize(13);
  d.getRange('J2').setFormula('=IFERROR(QUERY(Usage!A:I,"select H, count(A) where A is not null and H <> \'(site)\' group by H order by count(A) desc label H \'Came from\', count(A) \'Visits\'",1),"No visits yet")');
  d.getRange('M1').setValue('Visits per day').setFontWeight('bold').setFontSize(13);
  d.getRange('M2').setFormula('=IFERROR(QUERY(ARRAYFORMULA(IF(Usage!A2:A="",,INT(Usage!A2:A))),"select Col1, count(Col1) where Col1 is not null group by Col1 order by Col1 desc label Col1 \'Day\', count(Col1) \'Visits\'",0),"No visits yet")');
  d.getRange('M:M').setNumberFormat('yyyy-mm-dd');
  d.setColumnWidth(1, 210); d.setColumnWidth(4, 140); d.setColumnWidth(7, 220); d.setColumnWidth(10, 180);
  d.setFrozenRows(1);
  const blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  SpreadsheetApp.getActive().toast('Sheets are ready.', 'Feedback', 5);
}

// ---------- report tabs: Tools, Countries, Repeat visitors ----------

/** Installs the hourly refresh of the report tabs once (checked at most every 6 hours). */
function reportsTrigger() {
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get('trig')) return;
    cache.put('trig', '1', 6 * 3600);
    if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'refreshReports')) {
      ScriptApp.newTrigger('refreshReports').timeBased().everyHours(1).create();
    }
  } catch (err) {
    console.warn('trigger', err);
  }
}

/**
 * Rebuilds three tabs from the Usage rows (every hour, or menu Feedback > Refresh reports):
 *   Tools            - which tools people really use
 *   Countries        - visitors and visits per country and city, and key countries with nobody yet
 *   Repeat visitors  - the same browser (random visitor number) on two days or more, and what it used
 * A visitor's country is the last country seen for that visitor number, so their older visits count too.
 */
function refreshReports() {
  const ss = SpreadsheetApp.getActive();
  const us = ss.getSheetByName(USAGE);
  if (!us || us.getLastRow() < 2) return;
  const rows = us.getRange(2, 1, us.getLastRow() - 1, Math.max(14, us.getLastColumn())).getValues();
  const tz = ss.getSpreadsheetTimeZone();
  const day = (d) => Utilities.formatDate(d, tz, 'yyyy-MM-dd');
  const since30 = Date.now() - 30 * 86400000;
  const finished = /(download|done|own-(rename|export|split|file|folder)|export|excel|xlsx|invoice-pdf|save-folder|^text-|copy|convert|^run$|rate-up)/i;
  const UNKNOWN = '(unknown)';

  // One record per visitor number.
  const V = {};
  for (const r of rows) {
    if (!(r[0] instanceof Date)) continue;
    const id = String(r[1] || '');
    if (!id || /^test/.test(id)) continue;
    const v = V[id] || (V[id] = { id, days: {}, views: 0, tools: {}, done: {}, first: r[0], last: r[0], src: '', country: '', city: '', mobile: 0 });
    v.views++;
    v.days[day(r[0])] = 1;
    if (r[0] < v.first) v.first = r[0];
    if (r[0] > v.last) v.last = r[0];
    if (r[8] === 'yes') v.mobile++;
    const from = String(r[7] || '');
    if (!v.src && from && from !== '(site)') v.src = from;
    if (r[10]) { v.country = String(r[10]); v.city = String(r[11] || ''); }
    const page = String(r[3] || '').replace(/^[a-z]{2}\//, '');
    if (!page || page === 'home' || page.indexOf('/') >= 0) continue;
    const did = String(r[6] || '').split(/\s+/).some((t) => {
      const key = t.split(':').pop();
      return key && !/^sample/.test(key) && finished.test(key) && !WENT_WRONG.test(key);
    });
    const t = v.tools[page] || (v.tools[page] = { views: 0, used: false, recent: false });
    t.views++;
    if (did || Number(r[5]) >= 40) { t.used = true; if (r[0].getTime() >= since30) t.recent = true; }
    if (did) v.done[page] = 1;
  }
  const visitors = Object.keys(V).map((k) => V[k]);
  visitors.forEach((v) => { v.ndays = Object.keys(v.days).length; v.country = v.country || UNKNOWN; });
  const stamp = 'Updated ' + Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm') +
    ' · from the Usage tab · refreshes every hour (or menu Feedback > Refresh reports)';

  // --- Tools ---
  const T = {};
  for (const v of visitors) {
    for (const p of Object.keys(v.tools)) {
      const t = T[p] || (T[p] = { views: 0, visitors: 0, used: 0, done: 0, recent: 0, back: 0, countries: {} });
      const x = v.tools[p];
      t.views += x.views; t.visitors++;
      if (x.used) { t.used++; if (v.country !== UNKNOWN) t.countries[v.country] = 1; }
      if (v.done[p]) t.done++;
      if (x.recent) t.recent++;
      if (x.used && v.ndays > 1) t.back++;
    }
  }
  const toolRows = Object.keys(T).map((p) => {
    const t = T[p];
    return [p, t.used, t.done, t.recent, t.visitors, t.views, t.back, Object.keys(t.countries).length];
  }).sort((a, b) => b[1] - a[1] || b[4] - a[4]);
  writeTab(ss, TOOLS, stamp, [
    ['Most-used tools', ['Tool', 'Visitors who used it', 'Visitors who finished a job', 'Used, last 30 days', 'Visitors who opened it', 'Page views', 'Users who came back another day', 'Countries'], toolRows,
      '"Used" = finished a job on their own files or stayed 40 s or more. Example-file runs do not count as a finished job.'],
  ]);

  // --- Countries ---
  const C = {};
  const cities = {};
  for (const v of visitors) {
    const c = C[v.country] || (C[v.country] = { visitors: 0, views: 0, used: 0, back: 0, mobile: 0, src: {}, tools: {} });
    c.visitors++; c.views += v.views;
    if (Object.keys(v.tools).some((p) => v.tools[p].used)) c.used++;
    if (v.ndays > 1) c.back++;
    if (v.mobile > v.views / 2) c.mobile++;
    if (v.src) c.src[v.src] = (c.src[v.src] || 0) + 1;
    Object.keys(v.tools).forEach((p) => { if (v.tools[p].used) c.tools[p] = (c.tools[p] || 0) + 1; });
    if (v.country !== UNKNOWN && v.city) {
      const k = v.city + '|' + v.country;
      const ct = cities[k] || (cities[k] = { visitors: 0, views: 0 });
      ct.visitors++; ct.views += v.views;
    }
  }
  const top = (o, n) => Object.keys(o).sort((a, b) => o[b] - o[a]).slice(0, n).map((k) => k + ' (' + o[k] + ')').join(', ');
  const countryRows = Object.keys(C).map((k) => {
    const c = C[k];
    return [k, c.visitors, c.views, c.used, c.back, c.visitors ? Math.round(100 * c.mobile / c.visitors) + '%' : '', top(c.src, 4), top(c.tools, 4)];
  }).sort((a, b) => (a[0] === UNKNOWN) - (b[0] === UNKNOWN) || b[1] - a[1]);
  const cityRows = Object.keys(cities).map((k) => [k.split('|')[0], k.split('|')[1], cities[k].visitors, cities[k].views])
    .sort((a, b) => b[2] - a[2]).slice(0, 100);
  const missing = KEY_COUNTRIES.filter((k) => !C[k]).map((k) => [k]);
  writeTab(ss, COUNTRIES, stamp, [
    ['Visitors by country', ['Country', 'Visitors', 'Visits (page views)', 'Visitors who used a tool', 'Came back another day', 'Mostly on phone', 'Came from (visitors)', 'Tools used (visitors)'], countryRows,
      UNKNOWN + ' = visits before 13 Dec 2026, when the country was not recorded yet, or the lookup was blocked.'],
    ['Top cities', ['City', 'Country', 'Visitors', 'Visits'], cityRows, ''],
    ['Key countries with no visitors yet', ['Country'], missing, 'Big English and Arabic audiences that none of the posts reached so far.'],
  ]);

  // --- Repeat visitors ---
  const fmt = (d) => Utilities.formatDate(d, tz, 'yyyy-MM-dd HH:mm');
  const repeatRows = visitors.filter((v) => v.ndays > 1).map((v) => [
    v.id, v.ndays, v.views,
    Object.keys(v.tools).sort((a, b) => v.tools[b].views - v.tools[a].views)
      .map((p) => p + (v.done[p] ? ' ✓' : '') + (v.tools[p].views > 1 ? ' ×' + v.tools[p].views : '')).join(', ') || '(home page only)',
    v.country, v.city, fmt(v.first), fmt(v.last), v.src,
  ]).sort((a, b) => b[1] - a[1] || (b[7] > a[7] ? 1 : -1));
  const once = visitors.filter((v) => v.ndays === 1).length;
  writeTab(ss, REPEAT, stamp, [
    ['Visitors who came back (2 days or more): ' + repeatRows.length + ' of ' + visitors.length + ' visitors · ' + once + ' came once',
      ['Visitor number', 'Days visited', 'Page views', 'Tools opened (✓ finished a job, ×n times)', 'Country', 'City', 'First visit', 'Last visit', 'First came from'], repeatRows,
      'Visitor number = a random number kept in that browser. Another browser or phone, or cleared data, counts as a new visitor.'],
  ]);

  pdfToWordReport(ss, rows, stamp, fmt);
  problemsReport(ss, rows, stamp, fmt);
}

/**
 * "Problems": every visit of the last 30 days, in any tool, where something went wrong, newest first: what happened,
 * what it means and what to look at, the files, the steps, and what the visitor wrote if they wrote anything.
 */
function problemsReport(ss, rows, stamp, fmt) {
  const since = Date.now() - 30 * 86400000;
  const kinds = {}; const tools = {}; const list = [];
  const toolOf = (p) => String(p || '').replace(/^[a-z]{2}\//, '');
  const steps = (r) => String(r[6] || '').split(/\s+/).map((t) => t.split(':').pop()).filter(Boolean);
  const good = (keys) => keys.some((k) => !WENT_WRONG.test(k) && /(^|-)(done|download|save-folder)$/.test(k));
  // Messages sent as "problem" belong to the visit they were written in (the same visitor and tool, within an hour).
  const fb = ss.getSheetByName(FEEDBACK);
  const wrote = {};
  const notes = (fb && fb.getLastRow() > 1 ? fb.getRange(2, 1, fb.getLastRow() - 1, 8).getValues() : [])
    .filter((m) => m[0] instanceof Date && m[0].getTime() >= since && m[1] === 'problem' && !/^test/.test(String(m[7])));
  for (const m of notes) {
    let best = -1; let gap = 3600000;
    rows.forEach((r, i) => {
      if (!(r[0] instanceof Date) || String(r[1]) !== String(m[7]) || toolOf(r[3]) !== toolOf(pageName(m[5]))) return;
      const d = Math.abs(r[0].getTime() - m[0].getTime());
      if (d < gap) { gap = d; best = i; }
    });
    if (best >= 0) wrote[best] = (wrote[best] ? wrote[best] + ' / ' : '') + String(m[2]).slice(0, 300);
    else list.push([m[0], toolOf(pageName(m[5])), 'Wrote to us about a problem', advice(['Wrote to us'], [], ''), 'not known', String(m[2]).slice(0, 300), '', '', '', '', '', String(m[7]), '']);
  }
  rows.forEach((r, i) => {
    if (!(r[0] instanceof Date) || r[0].getTime() < since) return;
    if (/^test/.test(String(r[1])) && r[0].getTime() < Date.now() - 600000) return; // a test shows for 10 minutes
    const keys = steps(r);
    const details = String(r[13] || '');
    const what = plainProblems(keys, details);
    if (wrote[i]) what.push('Wrote to us about a problem');
    if (!what.length) return;
    const tool = toolOf(r[3]);
    let result = good(keys) ? 'yes' : 'NO';
    if (result === 'NO') {
      const later = rows.find((x) => x[0] instanceof Date && String(x[1]) === String(r[1]) && toolOf(x[3]) === tool && x[0] > r[0] && x[0].getTime() < r[0].getTime() + 86400000 && good(steps(x)));
      if (later) result = 'yes, later (' + fmt(later[0]).slice(11) + ')';
      else if (what.every((w) => /^Saw a hint|^Added files|^The run before/.test(w))) result = 'did not run it';
    }
    what.forEach((w) => { const k = w.replace(/ \(.*/, ''); (kinds[k] = kinds[k] || {})[r[1]] = 1; });
    (tools[tool] = tools[tool] || {})[r[1]] = 1;
    const part = (name) => (details.match(new RegExp('(?:^|\\s)' + name + '=(\\S+)')) || [])[1] || '';
    const files = [part('files') && part('files') + ' file(s), ' + part('total') + ' in all, biggest ' + part('biggest'), part('pages') && part('pages') + ' pages'].filter(Boolean).join(', ');
    const device = (r[8] === 'yes' || /device=phone/.test(details) ? 'phone' : 'computer') + (part('on') ? ' · ' + part('on').replace(/\//g, ' ') : '') + (part('device') ? ' · ' + part('device').split('/').slice(1).join(' ') : '');
    list.push([r[0], tool, what.join(' + '), advice(what, keys, details), result, wrote[i] || '', String(r[10] || ''), device, files, Number(r[5]) || 0,
      keys.map((k) => k.replace(/^(pdf2word|kit)-?/, '')).join(' → ').slice(0, 300), String(r[1] || ''), details.slice(0, 500)]);
  });
  list.sort((a, b) => b[0] - a[0]);
  list.forEach((x) => { x[0] = fmt(x[0]); });
  const people = (o) => Object.keys(o).map((k) => [k, Object.keys(o[k]).length]).sort((a, b) => b[1] - a[1]);
  writeTab(ss, PROBLEMS, stamp, [
    ['Each visit with a problem, last 30 days', ['When', 'Tool', 'What happened', 'المعنى والحل', 'Got a result in the end', 'What they wrote', 'Country', 'Device', 'Files', 'Seconds on page', 'Steps', 'Visitor', 'Details'], list.slice(0, 300), 'NO = this person left without a result: look at these first.'],
    ['What went wrong', ['Problem', 'People'], people(kinds), ''],
    ['By tool', ['Tool', 'People'], people(tools), ''],
  ]);
  const sh = ss.getSheetByName(PROBLEMS);
  const n = Math.min(300, list.length);
  sh.getRange(5, 1, Math.max(1, sh.getMaxRows() - 4), sh.getMaxColumns()).setBackground(null);
  if (!n) return;
  sh.getRange(5, 3, n, 2).setWrap(true); sh.getRange(5, 6, n, 1).setWrap(true); sh.setColumnWidth(3, 260); sh.setColumnWidth(4, 380);
  sh.getRange(5, 1, n, 13).setVerticalAlignment('top')
    .setBackgrounds(list.slice(0, n).map((x) => Array(13).fill(x[4] === 'NO' ? '#fdecec' : null)));
}

/** What a problem means and where to look, for the owner. */
function advice(what, keys, details) {
  const t = what.join(' | '); const out = [];
  const say = (re, text) => { if (re.test(t)) out.push(text); };
  say(/\(load: not loaded/, 'ملف من ملفات الموقع أو محرك خارجي منزلش عنده: النت وقع أو في مانع.');
  say(/Fault in the page itself \((?!load: not loaded)/, 'عطل في كود الموقع نفسه: لازم يتصلح. اسم الملف والرسالة مكتوبين جنبه.');
  say(/memory|too big/i, 'الملفات أكبر من ذاكرة المتصفح. شوف الحجم في Files.');
  say(/over 2 GB/, 'ملف واحد أكبر من 2 جيجا، وده أقصى حد. الحل إنه يقسمه.');
  say(/is damaged/, 'الملف تالف ومش بيتفتح. لو اتكرر مع ناس كتير يبقى العيب من الموقع.');
  say(/not complete/, 'الملف ناقص: التنزيل عنده وقف في النص. المشكلة من الملف.');
  say(/is empty|not really a PDF|File is really|Not a real picture/, 'الملف نفسه مش سليم. المشكلة من الملف.');
  say(/could not read the file/, 'المتصفح مقدرش يقرا الملف: غالبًا اتنقل أو اتغير أو على درايف مش متنزل.');
  say(/has a password|password/, 'الملف عليه باسورد. الموقع بيوجهه لأداة Unlock PDF.');
  say(/engine|Slow internet/i, 'محرك القراءة منزلش أو بطيء: النت عنده ضعيف أو محجوب.');
  say(/Nothing moved/, 'الشغل وقف أكتر من 3 دقايق من غير تقدم. لو اتكرر يبقى لازم نصلحه.');
  say(/browser closed the page/, 'المتصفح قفل الصفحة وهي شغالة: غالبًا الذاكرة خلصت.');
  say(/Left while waiting/, 'خرج أو غيّر التاب والشغل لسه ماشي: غالبًا بطء. شوف النسبة والوقت.');
  say(/files were being read/, 'خرج والملفات لسه بتتقرا: غالبًا ملفات كبيرة.');
  say(/never pressed/, 'ضاف الملفات ومضغطش الزرار: يا إما غيّر رأيه، يا إما الخطوة مش واضحة.');
  say(/Options not complete|Saw a hint/, 'الموقع طلب منه حاجة قبل ما يكمل (مكتوبة جنبه).');
  say(/Pressed No/, 'خلص بس النتيجة معجبتوش.');
  if (/Wrote to us/.test(t) && !out.length) {
    const ran = keys.some((k) => /(^|-)run$/.test(k));
    out.push(ran ? 'كتب لنا مشكلة والأداة اشتغلت عنده من غير خطأ: شوف كلامه والنتيجة.' : !keys.length && !details ? 'كتب لنا مشكلة، وما اتسجلش إنه شغّل الأداة في الزيارة دي (زيارة قديمة: اختيار الملف ما كانش بيتسجل).' : 'كتب لنا مشكلة قبل ما يشغّل الأداة: شوف الخطوات.');
  }
  if (/^Error|\| Error/.test(t) && !out.length) out.push('خطأ أثناء الشغل: الرسالة مكتوبة جنبه. لازم نجربه ونصلحه.');
  if (keys.some((k) => /^pdf2word-run$/.test(k)) && /Pressed No|Wrote to us|Left while/.test(t)) {
    const x = explainRun(keys.map((k) => k.replace(/^pdf2word-/, '')), details, true, true, 0);
    if (x.what.length || /Wrote/.test(t)) { const w = x.why.filter((v, i, a) => a.indexOf(v) === i); if (w.length) out.push('السبب المحتمل: ' + w.join(', ')); }
  }
  return out.join(' ') || 'شوف الرسالة والخطوات.';
}

/** The problems of one visit in plain words. */
function plainProblems(keys, details) {
  const FILES = { damaged: 'File is damaged', cut: 'File is not complete (download stopped)', empty: 'File is empty', notpdf: 'File is not really a PDF', 'notpdf-office': 'File is really Word, Excel or PowerPoint', 'notpdf-picture': 'File is really a picture', 'notpdf-web': 'File is really a web page',
    'too-big': 'File too big for the browser', 'over-2gb': 'File over 2 GB', unreadable: 'Browser could not read the file', locked: 'File has a password',
    engine: 'PDF engine did not load', heic: 'iPhone HEIC photo', picture: 'Not a real picture', other: 'File did not open' };
  const out = []; const add = (t) => { if (out.indexOf(t) < 0) out.push(t); };
  const failed = keys.some((k) => /(^|-)error-/.test(k)); const hints = [];
  for (const k of keys) {
    let m;
    if ((m = k.match(/(?:^|-)error-(.+)$/)) && !/^(js|said|hint)-/.test(k)) add('Error (' + (/alloc|memory/.test(m[1]) ? 'browser ran out of memory' : m[1].replace(/-/g, ' ')) + ')');
    else if ((m = k.match(/^js-([a-z0-9]+)-(.+)$/))) add('Fault in the page itself (' + m[1] + ': ' + m[2].replace(/-/g, ' ') + ')');
    else if ((m = k.match(/^said-(.+)$/))) { if (!failed) add('Saw a message (' + m[1].replace(/-/g, ' ') + ')'); }
    else if ((m = k.match(/(?:^|-)(?:file|blocked)-(.+)$/)) && FILES[m[1]]) add(FILES[m[1]]);
    else if (/(^|-)blocked-options$/.test(k)) add('Options not complete');
    else if (/engine-slow$/.test(k)) add('Slow internet: reading files still downloading');
    else if (/(^|-)stuck$/.test(k)) add('Nothing moved for 3 minutes');
    else if ((m = k.match(/^hint-(.+)$/))) hints.push(m[1].replace(/-/g, ' '));
    else if (/lastrun-crashed$/.test(k)) add('The run before this one: the browser closed the page');
    else if (/^rate-down$/.test(k)) add('Pressed No');
  }
  // A hint is normal on the way to a result. It is a problem only when they got none.
  if (hints.length && !keys.some((k) => /(^|-)(done|download|save-folder|export|xlsx|excel)$/.test(k))) add('Saw a hint (' + hints.join(', ') + ')');
  const wait = details.match(/(?:^|\s)waiting=(\d+)%-after-(\d+)s/);
  if (wait) add('Left while waiting (at ' + wait[1] + '% after ' + wait[2] + ' s)');
  const reading = details.match(/(?:^|\s)reading-after-(\d+)s/);
  if (reading) add('Left while the files were being read (after ' + reading[1] + ' s)');
  if (/(^|\s)added-not-run(\s|$)/.test(details) && !out.some((w) => /^File|^Browser|^iPhone|^Not a|^PDF engine/.test(w))) add('Added files but never pressed the button');
  return out;
}

/**
 * "PDF to Word": every run that went wrong, with what happened and the likely reason, worked out from what the
 * visitor did (left while waiting, converted the same file again, never downloaded, pressed No) and from the
 * counts the tool sends about the document. Nobody is asked anything.
 */
function pdfToWordReport(ss, rows, stamp, fmt) {
  const since = Date.now() - 30 * 86400000;
  const C = { runs: 0, done: 0, down: 0, bad: 0 };
  const kinds = {}; const causes = {}; const list = [];
  for (const r of rows) {
    if (!(r[0] instanceof Date) || r[0].getTime() < since || /^test/.test(String(r[1]))) continue;
    if (String(r[3] || '').replace(/^[a-z]{2}\//, '') !== 'pdf-to-word') continue;
    const keys = String(r[6] || '').split(/\s+/).map((t) => t.split(':').pop().replace(/^pdf2word-/, ''));
    if (keys.indexOf('run') < 0) continue;
    C.runs++;
    const done = keys.indexOf('done') >= 0; const down = keys.some((k) => k === 'download' || k === 'save-folder');
    if (done) C.done++;
    if (down) C.down++;
    const { what, why } = explainRun(keys, String(r[13] || ''), done, down, Number(r[5]) || 0);
    if (!what.length) continue;
    C.bad++;
    what.forEach((w) => { const k = w.replace(/ \(.*/, ''); kinds[k] = (kinds[k] || 0) + 1; });
    why.forEach((w) => { causes[w] = (causes[w] || 0) + 1; });
    list.push([r[0], what.join(' + '), why.join(', ') || 'not known (old visit, no details)', String(r[10] || ''), r[8] === 'yes' ? 'phone' : 'computer', Number(r[5]) || 0, String(r[4] || ''), String(r[1] || ''), String(r[13] || keys.filter((k) => /-/.test(k)).join(' ')).slice(0, 400)]);
  }
  list.sort((a, b) => b[0] - a[0]);
  list.forEach((x) => { x[0] = fmt(x[0]); });
  const table = (o) => Object.keys(o).sort((a, b) => o[b] - o[a]).map((k) => [k, o[k], C.runs ? Math.round(100 * o[k] / C.runs) + '%' : '']);
  writeTab(ss, P2W, stamp, [
    ['PDF to Word, last 30 days', ['What', 'Visits', 'Of visits that ran it'], table({ 'Ran the tool': C.runs, 'Finished': C.done, 'Downloaded': C.down, 'Had a problem': C.bad }), ''],
    ['What went wrong', ['Problem', 'Visits', 'Of visits that ran it'], table(kinds), ''],
    ['Likely reasons', ['Reason', 'Visits', 'Of visits that ran it'], table(causes), 'Worked out from counts about the document, not from asking the visitor.'],
    ['Each problem visit', ['When', 'What happened', 'Likely reason', 'Country', 'Device', 'Seconds on page', 'Page language', 'Visitor', 'Details'], list.slice(0, 300), ''],
  ]);
}

/** One visit that ran PDF to Word → what went wrong and the likely reasons. */
function explainRun(keys, details, done, down, seconds) {
  const what = []; const why = [];
  const has = (re) => keys.some((k) => re.test(k));
  const num = (name) => { const m = details.match(new RegExp('(?:^|\\s)' + name + '=(\\d+)')); return m ? Number(m[1]) : null; };
  const word = (w) => new RegExp('(^|\\s)' + w + '(\\s|$)').test(details);
  const errs = keys.filter((k) => /^error-/.test(k));
  if (has(/^rate-down$/)) what.push('Pressed No');
  if (errs.length) what.push('Error (' + errs[errs.length - 1].slice(6, 46) + ')');
  if (has(/^(stop|stopped)$/)) what.push('Pressed Stop');
  const wait = details.match(/waiting=(\d+)%-after-(\d+)s/);
  if (wait) what.push('Left while waiting (at ' + wait[1] + '% after ' + wait[2] + ' s)');
  else if (!done && !errs.length && !has(/^stop/)) what.push('Left while waiting (after ' + seconds + ' s)');
  if (done && !down) what.push('Finished but not downloaded');
  if (num('same-file-again')) what.push('Converted the same file again');
  const changed = details.match(/changed=(\S+)/);
  if (changed) why.push('looked for other settings: ' + changed[1]);
  if (!what.length) return { what, why };
  if (errs.some((k) => /malloc|memory|createimagedata|attempting-to-read|unexpected-end-of-json/.test(k)) || num('lowmemory')) why.push('device ran out of memory');
  if (errs.some((k) => /password/.test(k))) why.push('file has a password');
  const per = num('s/page');
  if ((per != null && per >= 12) || has(/^sec-per-scan-(15-30|over30)$/) || ((wait || !done) && seconds > 60)) why.push('slow: scanned pages take long on this device');
  const sure = num('sure');
  if (sure != null && sure < 75) why.push('scan is hard to read (' + (sure < 60 ? 'very low' : 'low') + ' certainty)');
  const ticked = (details.match(/ticked=(\S+)/) || [])[1] || '';
  if (ticked && /text=arabic/.test(details) && ticked.indexOf('ara') < 0) why.push('Arabic was not ticked');
  if (num('lostpages')) why.push('some pages could not be read');
  if (word('text=none') || num('empty')) why.push('pages with nothing to read');
  if (num('broken') || num('reread') || has(/^reread-/)) why.push('text inside the PDF is damaged');
  if (num('widetables')) why.push('very wide table');
  else if (num('tables') || num('loose') || has(/^scan-tables-/)) why.push('has tables');
  if (num('cols')) why.push('page in columns');
  if (num('pics')) why.push('has pictures');
  if (num('big')) why.push('drawing or very large page');
  return { what, why };
}

/** Writes one tab: a stamp line, then blocks side by side (title, note, header, rows). */
function writeTab(ss, name, stamp, blocks) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name, Math.min(1, ss.getNumSheets()));
  sh.clear();
  sh.getRange(1, 1).setValue(stamp).setFontColor('#5d667b');
  let col = 1;
  for (const [title, head, rows, note] of blocks) {
    sh.getRange(2, col).setValue(title).setFontWeight('bold').setFontSize(13);
    if (note) sh.getRange(3, col).setValue(note).setFontColor('#5d667b').setFontStyle('italic');
    sh.getRange(4, col, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#e6eefc').setWrap(true);
    const body = rows.length ? rows : [[('nothing yet')].concat(Array(head.length - 1).fill(''))];
    sh.getRange(5, col, body.length, head.length).setValues(body.map((r) => r.map(safe)));
    col += head.length + 1;
  }
  sh.setFrozenRows(4);
  const last = Math.max(1, col - 2);
  sh.autoResizeColumns(1, last);
  for (let c = 1; c <= last; c++) sh.setColumnWidth(c, Math.min(Math.max(sh.getColumnWidth(c), 70), 320));
  sh.getRange(4, 1, 1, last).setVerticalAlignment('top');
}

// ---------- helpers ----------

function sheet(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function notifyOwner(row) {
  try {
    const owner = Session.getEffectiveUser().getEmail();
    if (!owner) return;
    const [, type, message, name, email, page, lang] = row;
    // With an e-mail, "Reply" in Gmail goes straight to the visitor (that reply is not logged in the sheet).
    const how = email
      ? 'Press Reply to answer them directly, or write in "Your reply" in the sheet:'
      : 'They left no e-mail, so they cannot get a reply. Sheet:';
    const mail = {
      to: owner,
      subject: `New feedback (${type}) from ${name || email || 'a visitor'} - File Manager Toolkit`,
      body: `${message}\n\nFrom: ${name || '-'} ${email ? '<' + email + '>' : '(no e-mail)'}\nPage: ${page} (${lang})\n\n` +
        `${how} ${SpreadsheetApp.getActive().getUrl()}`,
      name: FROM_NAME,
    };
    if (email) mail.replyTo = email;
    MailApp.sendEmail(mail);
  } catch (err) {
    console.warn('notify failed', err);
  }
}

function pageName(page) {
  const p = String(page || '').replace(/^\/?(ar\/)?/, '').replace(/\.html$/, '');
  return p || 'home';
}

function clip(v, n) {
  return String(v == null ? '' : v).slice(0, n).trim();
}

/** Stops text that starts with = + - @ from running as a formula in the sheet. */
function safe(v) {
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
