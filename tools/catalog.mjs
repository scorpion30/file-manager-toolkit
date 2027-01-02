// Every tool on the site. hidden: true = the page stays online (and in the sitemap) but is not in the menus or the home grid.
// tools/layout.mjs uses it for the header menu ("All tools"), the home grid and the footer.
// Category colours are in assets/style.css (.cat-<key>).

export const CATS = [
  { key: 'organize', name: 'Organize PDF' },
  { key: 'optimize', name: 'Optimize PDF' },
  { key: 'convert', name: 'Convert' },
  { key: 'edit', name: 'Edit & review' },
  { key: 'security', name: 'PDF security' },
  { key: 'files', name: 'File tools' },
  { key: 'eng', name: 'For engineers' },
  { key: 'text', name: 'Text tools' },
  { key: 'units', name: 'Converters' },
  { key: 'calc', name: 'Calculators' },
  { key: 'generate', name: 'Generators' },
];
// The everyday tools (not about files): their own block on the home page.
export const EVERYDAY = ['text', 'units', 'calc', 'generate'];

const I = {
  merge: '<rect x="3" y="3" width="8" height="11" rx="1"/><rect x="13" y="10" width="8" height="11" rx="1"/><path d="M7 14v3a2 2 0 0 0 2 2h4"/>',
  split: '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M2 12h5M17 12h5"/>',
  pages: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7M17.5 14v7"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  compress: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="M12 10v3M12 17v1M10 11.5l2 2 2-2M10 16.5l2-2 2 2"/>',
  ocr: '<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3"/><path d="M8 9h8M8 12h8M8 15h5"/>',
  removebg: '<path d="M4 20 20 4"/><circle cx="9" cy="8" r="3"/><path d="M4 19c1-3 3-5 5-5"/><path d="M14 20h6v-6" stroke-dasharray="2 2"/>',
  toword: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="m8 11 1.5 6 2.5-4.5 2.5 4.5L16 11"/>',
  toimg: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  topdf: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="m8 17 3-4 2 2 1.5-1.5L17 17Z"/>',
  numbers: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="M10 15.5l1.5-1.5v5M10 19h3"/>',
  watermark: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5"/><path d="m8 17 8-6"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  edit: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h5"/><path d="M14 3v5h5"/><path d="M19.5 12.5a1.8 1.8 0 0 1 2.5 2.5L16 21l-3 .5.5-3Z"/>',
  compare: '<rect x="3" y="4" width="8" height="16" rx="1"/><rect x="13" y="4" width="8" height="16" rx="1"/><path d="M6 9h2M16 9h2M6 13h2M15 13h4"/>',
  protect: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  rename: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  list: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  organize: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M8 13h8M12 9v8"/>',
  titleblock: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9Z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  splitrename: '<rect x="3" y="3" width="8" height="18" rx="1"/><path d="M14 7h7M14 12h7M14 17h4"/>',
  extract: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/><path d="M13 13h5M13 17h3"/>',
  comments: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/><path d="M8 9h8M8 13h5"/>',
  preflight: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  textcase: '<path d="M3 18 7.5 6 12 18M4.7 14h5.6"/><path d="M15 12.5a3 3 0 1 1 0 4.6M21 11v7"/>',
  counter: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15v6M20 18h-6"/>',
  units: '<path d="M3 17 17 3l4 4L7 21Z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
  weight: '<path d="M6 8h12l2 12H4Z"/><circle cx="12" cy="5" r="2"/>',
  sqft: '<path d="M3 21V3h10v8h8v10Z"/><path d="M7 17h2M13 17h4M7 7v2"/>',
  concrete: '<path d="M3 19h18"/><path d="M5 19 8 9h8l3 10"/><path d="M8 9V5h8v4"/><path d="M10 13h.01M14 15h.01M12 16.5h.01"/>',
  roof: '<path d="M2 13 12 5l10 8"/><path d="M5 11v8h14v-8"/><path d="M14 19v-4h-4v4"/>',
  ruler: '<rect x="2" y="8" width="20" height="8" rx="1"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/>',
  length: '<path d="M2 12h20M5 9v6M19 9v6"/><path d="m8 9-3 3 3 3M16 9l3 3-3 3"/>',
  area: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h3M4 14h3M9 4v3M14 4v3"/>',
  temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0Z"/><path d="M12 10v6"/>',
  volume: '<path d="M7 3h10M8 3v4l-3 5v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8l-3-5V3"/><path d="M5 14h14"/>',
  hijri: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M14.5 13.5a3 3 0 1 0 1 4.5 2.4 2.4 0 0 1-1-4.5Z"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 18h.01M12 18h4"/>',
  wallet: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1Z"/><path d="M4 7V6a2 2 0 0 1 2-2h9v3"/><path d="M15 13.5h2"/>',
  gantt: '<path d="M4 4v16h16"/><path d="M8 7h6M10 11h7M8 15h5"/>',
  percent: '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  vat: '<path d="M4 4h16v16l-2.5-1.5L15 20l-3-1.5L9 20l-2.5-1.5L4 20Z"/><path d="M15 8.5 9 14.5"/><circle cx="9.5" cy="9" r="1"/><circle cx="14.5" cy="14" r="1"/>',
  password: '<rect x="3" y="10" width="18" height="11" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/><path d="M8 15.5h.01M12 15.5h.01M16 15.5h.01"/>',
  invoice: '<path d="M6 2h9l5 5v15H6Z"/><path d="M15 2v5h5"/><path d="M9 12h7M9 16h7M9 8h3"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M17 20h4v-3M14 20v.01"/>',
  daily: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 2v4M16 2v4M4 9h16"/><path d="M8 13h8M8 17h5"/>',
  punch: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v2h6V3"/><path d="m8.5 11 1.5 1.5L13 9.5M8.5 16.5 10 18l3-3M15 11h1.5M15 16.5h1.5"/>',
  submittal: '<path d="M4 4h10l4 4v12H4Z"/><path d="M14 4v4h4"/><path d="m8 14 2.5 2.5L16 11"/>',
  rfi: '<path d="M5 3h14v18H5Z"/><path d="M9 8h6M9 12h6M9 16h3"/><circle cx="16.5" cy="16.5" r="0.6"/>',
  midp: '<path d="M4 4h10l6 6v10H4Z"/><path d="M14 4v6h6"/><path d="m8 15 2.5 2.5L16 12"/>',
};
export const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

// drop: what a home card accepts when a folder / files are dropped on it (home.js).
// Order = what people search for most first. unique: true = tools other PDF sites
// (iLovePDF and the like) don't have; the home grid shows them in their own group with a NEW badge.
export const TOOLS = [
  { href: 'merge.html', cat: 'organize', icon: 'merge', name: 'Merge PDF', desc: 'Combine PDFs, or a whole folder with its subfolders, into one file with a bookmark for each.', drop: 'pdf' },
  { href: 'pdf-to-word.html', ai: 'Editable Word (.docx) or Excel (.xlsx) from PDFs, scanned ones too: keeps the layout, bold and font sizes, rebuilds tables (also from scans), pictures, lists, headers, footers and columns. Arabic stays right-to-left.', cat: 'convert', icon: 'toword', name: 'PDF to Word', desc: 'Editable Word files from PDFs, scanned ones too. Arabic stays right-to-left.', drop: 'pdf' },
  { href: 'compress.html', cat: 'optimize', icon: 'compress', name: 'Compress PDF', desc: 'Make PDFs smaller. Pick a target size, like under 2 MB for email.', drop: 'pdf' },
  { href: 'pdf-to-image.html', cat: 'convert', icon: 'toimg', name: 'PDF to JPG', desc: 'Pages to JPG, PNG, WebP or TIFF, at the resolution you choose.', drop: 'pdf' },
  { href: 'remove-bg.html', cat: 'convert', icon: 'removebg', name: 'Remove Background', desc: 'Cut the background out of photos with AI. Transparent PNG, white or any colour.', drop: 'image' },
  { href: 'image-to-pdf.html', cat: 'convert', icon: 'topdf', name: 'JPG to PDF', desc: 'Photos and images to PDF: one file, or one per image or folder.', drop: 'image' },
  { href: 'split.html', cat: 'organize', icon: 'split', name: 'Split PDF', desc: 'By page ranges, every few pages, file size or bookmarks.', drop: 'pdf' },
  { href: 'rotate.html', cat: 'organize', icon: 'rotate', name: 'Rotate PDF', desc: 'Turn pages the right way in many files at once, or only the landscape ones.', drop: 'pdf' },
  { href: 'unlock.html', cat: 'security', icon: 'unlock', name: 'Unlock PDF', desc: 'Remove the password and restrictions from PDFs you can open.', drop: 'pdf' },
  { href: 'protect.html', cat: 'security', icon: 'protect', name: 'Protect PDF', desc: 'Add a password, or remove hidden data (metadata) before you send a PDF.', drop: 'pdf' },
  { href: 'watermark.html', cat: 'edit', icon: 'watermark', name: 'Add Watermark', desc: 'Stamp text in any language, or a logo, on every page.', drop: 'pdf' },
  { href: 'page-numbers.html', cat: 'edit', icon: 'numbers', name: 'Add Page Numbers', desc: 'Page numbers or Bates numbers, on many PDFs at once.', drop: 'pdf' },
  { href: 'pages.html', cat: 'organize', icon: 'pages', name: 'Organize Pages', desc: 'See every page. Drag to reorder, rotate, delete or add blank pages.', drop: 'pdf' },
  { href: 'ocr.html', cat: 'optimize', icon: 'ocr', name: 'OCR PDF', desc: 'Make scanned PDFs searchable and copyable, in English and Arabic.', drop: 'pdf' },
  { href: 'crop.html', cat: 'edit', icon: 'crop', name: 'Crop PDF', desc: 'Draw the area to keep, or trim the white margins automatically.', drop: 'pdf' },
  { href: 'compare.html', cat: 'edit', icon: 'compare', name: 'Compare PDF', desc: 'Two versions laid over each other: what was removed and what was added.' },
  { href: 'rfi-log-template.html', cat: 'eng', icon: 'rfi', name: 'RFI Log', desc: 'Track RFIs in a short form. Excel log with overdue flags, printed RFI form and email.', unique: true },
  { href: 'daily-report-template.html', cat: 'eng', icon: 'daily', name: 'Daily Report', desc: 'Construction daily report that starts from yesterday’s crews. Weather and lost hours every day, photos, one Excel log.', unique: true },
  { href: 'punch-list-template.html', cat: 'eng', icon: 'punch', name: 'Punch List', desc: 'Punch items with phone photos, one printed list per trade, Excel with photos. Closed only after a check.', unique: true },
  { href: 'submittal-log-template.html', cat: 'eng', icon: 'submittal', name: 'Submittal Register', desc: 'Submittal log that works back from the site date to the latest day to submit and order. Excel with revisions.', unique: true },
  { href: 'rename.html', cat: 'files', icon: 'rename', name: 'Rename Files', desc: 'Prefix, suffix, find and replace in hundreds of names, with undo.', drop: 'folder', unique: true },
  { href: 'edit.html', cat: 'edit', icon: 'edit', name: 'Edit PDF Text', desc: 'Replace a value inside an area, across many PDFs at once.', drop: 'pdf', unique: true },
  { href: 'list.html', cat: 'files', icon: 'list', name: 'Files to Excel', desc: 'Every file in a folder and its subfolders, listed in Excel.', drop: 'folder', unique: true },
  { href: 'organize.html', cat: 'files', icon: 'organize', name: 'Organize Files', desc: 'Move or copy files into folders by type or by a word in the name.', drop: 'folder', unique: true },
  { href: 'splitrename.html', cat: 'eng', icon: 'splitrename', name: 'Split & Rename PDF', desc: 'One PDF per sheet from a combined set, named from each title block.', unique: true },
  { href: 'titleblock.html', cat: 'eng', icon: 'titleblock', name: 'Rename from Title Block', desc: 'Name each PDF drawing after the number and title in its title block.', drop: 'folder', unique: true },
  { href: 'extract.html', cat: 'eng', icon: 'extract', name: 'PDF to Excel', desc: 'Pull the same fields from many PDFs (invoices, forms, drawings) into one Excel table. OCR included.', drop: 'pdf', unique: true },
  { href: 'comments.html', cat: 'eng', icon: 'comments', name: 'PDF Comments to Excel', desc: 'Review comments to an Excel response sheet, with a picture of each.', unique: true },
  { href: 'preflight.html', cat: 'eng', icon: 'preflight', name: 'Pre-flight Check', desc: 'Duplicate numbers, wrong names and missing drawings, before you send.', unique: true },
  { href: 'midp.html', cat: 'eng', icon: 'midp', name: 'MIDP Check', desc: 'A whole submission against the MIDP and TIDPs: missing, extra, wrong revisions.', unique: true },
  // everyday tools (EVERYDAY categories)
  { href: 'text-case.html', cat: 'text', icon: 'textcase', name: 'Text Case Converter', desc: 'UPPERCASE, lowercase, Title Case, clean-ups, and a word and character counter.' },
  { href: 'word-counter.html', hidden: true, cat: 'text', icon: 'counter', name: 'Word Counter', desc: 'Words, characters, sentences, lines and reading time, as you type.' },
  { href: 'unit-converter.html', cat: 'units', icon: 'units', name: 'Unit Converter', desc: 'Length, weight, area, volume, temperature, speed and Hijri dates, in one place.' },
  { href: 'kg-to-lbs.html', hidden: true, cat: 'units', icon: 'weight', name: 'Kg to Lbs', desc: 'Kilograms to pounds and back, with a ready table.' },
  { href: 'cm-to-inches.html', hidden: true, cat: 'units', icon: 'length', name: 'Cm to Inches', desc: 'Centimetres to inches and back, with a ready table.' },
  { href: 'meters-to-feet.html', hidden: true, cat: 'units', icon: 'length', name: 'Meters to Feet', desc: 'Metres to feet and back, with feet and inches.' },
  { href: 'km-to-miles.html', hidden: true, cat: 'units', icon: 'length', name: 'Km to Miles', desc: 'Kilometres to miles and back, with a ready table.' },
  { href: 'sqm-to-sqft.html', hidden: true, cat: 'units', icon: 'area', name: 'Square Meters to Square Feet', desc: 'm² to ft² and back, for flats, plots and floor plans.' },
  { href: 'feddan-to-sqm.html', hidden: true, cat: 'units', icon: 'area', name: 'Feddan to Square Meters', desc: 'Feddan, qirat, dunam, acre and hectare to m² and back.' },
  { href: 'celsius-to-fahrenheit.html', hidden: true, cat: 'units', icon: 'temp', name: 'Celsius to Fahrenheit', desc: '°C to °F and back, with the formula and a ready table.' },
  { href: 'liters-to-gallons.html', hidden: true, cat: 'units', icon: 'volume', name: 'Liters to Gallons', desc: 'Litres to US or UK gallons and back.' },
  { href: 'hijri-converter.html', hidden: true, cat: 'units', icon: 'hijri', name: 'Hijri Date Converter', desc: 'Hijri to Gregorian and back, and today’s date in both calendars.' },
  { href: 'percentage-calculator.html', cat: 'calc', icon: 'percent', name: 'Percentage Calculator', desc: 'X% of Y, what percent, increase, decrease and discounts. Answers as you type.' },
  { href: 'vat-calculator.html', cat: 'calc', icon: 'vat', name: 'VAT Calculator', desc: 'Add VAT to a price or take it out. 5%, 14%, 15% or any rate.' },
  { href: 'money-planner.html', ai: 'Plan a salary in any currency, import a bank statement (PDF, Excel or CSV, read on the device) to track spending against the plan, goals with ready dates, debt payoff (avalanche or snowball), emergency fund, yearly costs, jamiya, net worth and zakat, and a second home currency for people working abroad. Excel, PDF and a plan file.', cat: 'calc', icon: 'wallet', name: 'Money Planner', desc: 'Plan your salary, track what you spend from your bank statement, and see when you reach your goals.' },
  { href: 'square-footage-calculator.html', cat: 'calc', icon: 'sqft', name: 'Square Footage Calculator', desc: 'Rooms, L-shapes, triangles and circles in feet and inches. Waste, boxes and cost.' },
  { href: 'concrete-calculator.html', cat: 'calc', icon: 'concrete', name: 'Concrete Calculator', desc: 'Slabs, footings, columns and stairs in one order. Yards, bags and waste.' },
  { href: 'roof-pitch-calculator.html', cat: 'calc', icon: 'roof', name: 'Roof Pitch Calculator', desc: 'Pitch, angle, rafter length with and without overhang, squares and bundles.' },
  { href: 'linear-feet-calculator.html', cat: 'calc', icon: 'ruler', name: 'Linear Feet Calculator', desc: 'Total length, boards to buy with a cut list, and board feet.' },
  { href: 'project-planner.html', ai: 'Construction project planner: budget by trade, Gantt timeline (day to year scale, drag bars), task links and critical path, baseline, cash flow, working days, value engineering, variations and payment certificates. Excel, PDF and Microsoft Project export.', cat: 'calc', icon: 'gantt', name: 'Project Planner', desc: 'Construction budget by trade with a Gantt timeline. Click any trade to plan its tasks.' },
  { href: 'invoice-generator.html', cat: 'generate', icon: 'invoice', name: 'Invoice Generator', desc: 'A clean invoice with VAT and the total in words, in Arabic or English. Save it as PDF.' },
  { href: 'password-generator.html', cat: 'generate', icon: 'password', name: 'Password Generator', desc: 'Strong random passwords, made in your browser. Nothing is sent or saved.' },
  { href: 'qr-code.html', cat: 'generate', icon: 'qr', name: 'QR Code Generator', desc: 'QR codes for links, Wi-Fi, WhatsApp and contacts. Free forever, they never expire.' },
  { href: 'hijri-date-today.html', hidden: true, cat: 'units', icon: 'hijri', name: 'Today’s Hijri Date', desc: 'The Islamic date today, with the Gregorian date and the day of the week.' },
  { href: 'vat-calculator-uae.html', hidden: true, cat: 'calc', icon: 'vat', name: 'UAE VAT Calculator (5%)', desc: 'Add 5% VAT to a price or take it out of a total, in dirhams.' },
  { href: 'vat-calculator-saudi.html', hidden: true, cat: 'calc', icon: 'vat', name: 'Saudi VAT Calculator (15%)', desc: 'Add 15% VAT to a price or take it out of a total, in riyals.' },
  { href: 'vat-calculator-egypt.html', hidden: true, cat: 'calc', icon: 'vat', name: 'Egypt VAT Calculator (14%)', desc: 'Add 14% VAT to a price or take it out of a total, in Egyptian pounds.' },
  { href: 'sqft-to-sqm.html', hidden: true, cat: 'units', icon: 'area', name: 'Square Feet to Square Meters', desc: 'ft² to m² and back, for flats, villas and offices.' },
  { href: 'lbs-to-kg.html', hidden: true, cat: 'units', icon: 'weight', name: 'Lbs to Kg', desc: 'Pounds to kilograms and back, with a ready table.' },
  { href: 'inches-to-cm.html', hidden: true, cat: 'units', icon: 'length', name: 'Inches to Cm', desc: 'Inches to centimetres and back, with a ready table.' },
  { href: 'feet-to-meters.html', hidden: true, cat: 'units', icon: 'length', name: 'Feet to Meters', desc: 'Feet to metres and back, with a ready table.' },
  { href: 'miles-to-km.html', hidden: true, cat: 'units', icon: 'length', name: 'Miles to Km', desc: 'Miles to kilometres and back, with a ready table.' },
  { href: 'fahrenheit-to-celsius.html', hidden: true, cat: 'units', icon: 'temp', name: 'Fahrenheit to Celsius', desc: '°F to °C and back, with the formula and a ready table.' },
  { href: 'acres-to-square-feet.html', hidden: true, cat: 'units', icon: 'area', name: 'Acres to Square Feet', desc: '1 acre = 43,560 sq ft. Acres to square feet and back, with a table.' },
  { href: 'square-feet-to-acres.html', hidden: true, cat: 'units', icon: 'area', name: 'Square Feet to Acres', desc: 'Square feet to acres for lots and land, with a table.' },
  { href: 'qirat-to-sqm.html', hidden: true, cat: 'units', icon: 'area', name: 'Qirat to Square Meters', desc: '1 qirat = 175.03 m². Qirat to square metres and back.' },
];

export const byHref = (href) => TOOLS.find((t) => t.href === href);

// All calculators live under one "Calculators" button that opens the first one (VAT), with these groups as tabs on top.
// The tab bar on every calculator page, the calculators page, the home page and the menu are built from this list.
// To add a group (e.g. personal expenses, delivery driver earnings): add one entry here with its calculators
// (each calculator page must also be in TOOLS above with cat: 'calc'), then run util-pages, layout and build.
// items: [page, short tab name]. also: other pages that show a tab as the current one (country VAT pages).
export const CALC_GROUPS = [
  {
    key: 'money', name: 'Business & Money', desc: 'Prices, VAT, percentages and your monthly money plan.',
    items: [['vat-calculator.html', 'VAT'], ['percentage-calculator.html', 'Percentage'], ['money-planner.html', 'Money planner']],
    also: { 'vat-calculator-uae.html': 'vat-calculator.html', 'vat-calculator-saudi.html': 'vat-calculator.html', 'vat-calculator-egypt.html': 'vat-calculator.html' },
  },
  {
    key: 'build', name: 'Construction', desc: 'Site quantities, and your project budget and timeline.',
    items: [['square-footage-calculator.html', 'Square footage'], ['concrete-calculator.html', 'Concrete'], ['roof-pitch-calculator.html', 'Roof pitch'], ['linear-feet-calculator.html', 'Linear feet'], ['project-planner.html', 'Project planner']],
  },
];
// The Calculators button (header, menu, home card) opens this page. calculators.html only forwards here (build.mjs).
export const CALC_HUB = CALC_GROUPS[0].items[0][0];

// The tab bar on top of every calculator page: groups side by side, each with its own tabs.
// On phones it becomes a row of group names with the tabs of the current group under it (style.css .calc-groups).
export function calcGroupsNav(cur) {
  const curPage = CALC_GROUPS.reduce((c, g) => (g.also && g.also[c]) || c, cur);
  const groups = CALC_GROUPS.map((g) => {
    const on = g.items.some(([h]) => h === curPage);
    const tabs = g.items.map(([h, n]) => `<a href="${h}"${h === curPage ? ' aria-current="page"' : ''}>${n}</a>`).join('');
    return `<div class="cg${on ? ' on' : ''}" data-g="${g.key}"><a class="cg-name" href="${g.items[0][0]}">${g.name}</a><div class="seg calc-nav">${tabs}</div></div>`;
  }).join('');
  return `<nav class="calc-groups" aria-label="Calculators">${groups}</nav>`;
}
