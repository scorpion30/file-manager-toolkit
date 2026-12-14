// Longer explanations shown under a tool, after "How to use" and "Questions".
// English only for now: tools/build.mjs leaves this block out of the Arabic and other-language copies
// until it is translated. tools/layout.mjs puts it into the page (before "Related tools").
// Each page: a list of [heading, html]. Keep it true to what the tool really does.

export const EXPLAIN = {
  // ------------------------------------------------------------------ PDF to Word
  'pdf-to-word.html': [
    ['When PDF to Word is the right tool', `
      <p>A PDF is made for reading and printing, not for editing. When you need to change a contract, update an old report, reuse a table from a quotation or fix a letter someone sent you as a PDF, turning it into a Word file is usually faster than typing it again. The .docx you get opens in Microsoft Word, Google Docs, LibreOffice and Pages.</p>
      <p>It is also the right tool for scanned paperwork: a signed letter, a stamped certificate or an old printout. Those pages are only pictures, so most editors cannot select a single word in them. Here they are read with OCR, and the text comes out as normal paragraphs and tables you can edit.</p>`],
    ['Arabic PDFs: why other converters fail', `
      <p>Many Arabic PDFs store their letters in the order they are drawn on the page, not the order they are read. That is why so many converters give Arabic text that reads backwards, with "لا" turned into "ال" and numbers jumping to the wrong side of the sentence. This tool puts the text back in reading order and sets Arabic paragraphs right-to-left in Word. When the text inside the PDF is too damaged to trust, the page is read again with OCR instead.</p>
      <p>Mixed documents, such as an Arabic letter with English product names or an English report with an Arabic table, are handled paragraph by paragraph, so each part keeps its own direction.</p>`],
    ['Tips for the best result', `
      <ul>
        <li><b>Scans:</b> 300 DPI, straight and evenly lit, gives far better OCR than a phone photo taken at an angle. If you scan the paper yourself, choose 300 DPI and black-and-white or grey.</li>
        <li><b>Tick only the languages on the page.</b> Extra languages slow OCR down and can make it guess wrong letters.</li>
        <li><b>Check names, numbers and amounts</b> after converting a scan. OCR is very good, but a stamp or a pen mark can still be read as a letter.</li>
        <li><b>Need the numbers in a spreadsheet?</b> Choose Excel under "Save as": every table becomes real cells you can add up, and a table that runs over several pages, like a bank statement, continues in one sheet.</li>
        <li><b>Only some pages?</b> Type them in Pages (for example 2-5) to get a smaller Word file faster.</li>
      </ul>`],
  ],

  // ------------------------------------------------------------------ Merge
  'merge.html': [
    ['When you need to merge PDFs', `
      <p>Merging is the everyday answer to "please send it as one file". Typical cases: a job application with a CV, certificates and a cover letter; a tender or submittal made of dozens of separate drawings and reports; monthly invoices that the accountant wants in one document; or scanned pages that came out as one PDF per page.</p>
      <p>One file is easier to send, print and archive, and nobody on the other side has to wonder whether an attachment is missing.</p>`],
    ['Getting the order right', `
      <p>Order is where most merges go wrong. Here files are sorted the way people count, so "Sheet 2" comes before "Sheet 10", which a plain alphabetical sort gets wrong. You can still drag any file to a new place, or sort by date when the newest version should come last.</p>
      <p>A simple habit saves time on large sets: start file names with a number, like 01-Cover, 02-Index, 03-Report. Then selecting the folder puts everything in the right order at once, and you only check the result instead of arranging it by hand.</p>`],
    ['Making a merged PDF easy to use', `
      <ul>
        <li><b>Bookmarks:</b> every file gets a bookmark, so the reader can jump to any part from the side panel. For a set organised in folders, choose a bookmark per folder instead.</li>
        <li><b>Table of contents:</b> tick it to add a first page with clickable links, which helps people who print or never open the bookmarks panel.</li>
        <li><b>File name on each page:</b> useful for audits and reviews, when someone needs to know which original file a page came from.</li>
        <li><b>Double-sided printing:</b> a blank page is added after files with an odd number of pages, so every document starts on a new sheet of paper.</li>
        <li><b>Too big to email afterwards?</b> Run the result through Compress PDF, or split it by size into parts.</li>
      </ul>`],
  ],

  // ------------------------------------------------------------------ Split
  'split.html': [
    ['Which way of splitting to choose', `
      <ul>
        <li><b>Page ranges</b> when you know exactly where each part starts and ends, such as chapters of a report: 1-12, 13-30, 31-.</li>
        <li><b>Every N pages</b> for documents built from parts of the same length, for example scanned forms that are always two pages each.</li>
        <li><b>By file size</b> when an email or an upload portal has a limit. Type 10 MB and the PDF is cut into parts that each stay under it, without breaking a page.</li>
        <li><b>By bookmarks</b> when the PDF already has a bookmark for each section. Each part is named after its bookmark, so you do not have to rename anything.</li>
        <li><b>Extract pages</b> to copy only the pages you need, like the signature page or one drawing, into a new PDF.</li>
        <li><b>Every page</b> to get one PDF per page.</li>
      </ul>`],
    ['Naming the parts', `
      <p>Good names save time later. The name pattern uses {name} for the original file name, {part} for the part number or bookmark title, and {pages} for the page range. "{name}-{part}" gives files like Contract-1.pdf and Contract-2.pdf, while "{name} pages {pages}" shows the range in the name, which helps when you send parts to different people.</p>`],
    ['Common situations', `
      <p><b>One scan with many documents inside:</b> when you scan a pile of papers in one go, use page ranges or Extract pages to separate them again. If each document has the same number of pages, Every N pages does it in one step.</p>
      <p><b>A file that is too large to send:</b> splitting by size is often better than heavy compression, because the pages keep their full quality. You can also compress first and split only if it is still too large.</p>
      <p><b>Many PDFs at once:</b> select several files and each one is split the same way, which is handy for a batch of reports that all need the same pages removed.</p>`],
  ],

  // ------------------------------------------------------------------ Compress
  'compress.html': [
    ['Why PDFs get so big', `
      <p>Most of a PDF's size comes from pictures. A scanned page is one large photo, and a phone camera produces images of 3 to 5 MB each, so a ten-page scan can easily reach 30 MB. PDFs exported from design software are big for another reason: CAD and BIM programs write every point of every line with five or six decimals, far more precision than paper can show.</p>
      <p>Text, on the other hand, takes very little space. That is why a 200-page typed report can be smaller than a two-page scan, and why compressing a text-only PDF changes little.</p>`],
    ['Choosing the right level', `
      <ul>
        <li><b>Recommended</b> is the right choice for most files: pictures are reduced to a sensible resolution for screens and office printers, and text stays sharp.</li>
        <li><b>Strong</b> is for scans you only need to read on screen, such as receipts or ID copies sent to an office.</li>
        <li><b>Target size</b> is for hard limits. Type the size an email or a government portal accepts, for example 2 MB, and the tool tries stronger settings until the file fits. It tells you if it cannot get that small without making the pages unreadable.</li>
      </ul>
      <p>The size each level will give is shown before you save, so you can compare and pick instead of guessing.</p>`],
    ['If the file is still too large', `
      <ul>
        <li><b>Split it:</b> Split PDF by file size cuts it into parts under your limit, with no loss of quality.</li>
        <li><b>Remove pages nobody needs,</b> such as blank pages from a duplex scan, with Organize Pages.</li>
        <li><b>Scan at 150 or 200 DPI</b> next time when the document is only for reading. 600 DPI scans are four times bigger than 300 DPI and rarely needed.</li>
        <li><b>Save the original in a safe place.</b> Compression is meant for sending and uploading, and you may want the full-quality file again for printing.</li>
      </ul>`],
  ],

  // ------------------------------------------------------------------ PDF to JPG
  'pdf-to-image.html': [
    ['Why turn PDF pages into images', `
      <p>Images go where PDFs cannot: into a presentation slide, a social media post, a chat message that shows a preview, a website, or an application form that only accepts JPG. Designers and engineers also use page images to put a drawing or a page of a report into another document without converting the whole file.</p>`],
    ['Resolution: what DPI to choose', `
      <p>DPI (dots per inch) sets how many pixels each page gets. An A4 page at 72 DPI is about 600 × 840 pixels, at 150 DPI about 1240 × 1750, and at 300 DPI about 2480 × 3500.</p>
      <ul>
        <li><b>72-96 DPI:</b> thumbnails, slides and web pages.</li>
        <li><b>150 DPI:</b> email, chat and documents that are read on screen. A good default.</li>
        <li><b>300 DPI:</b> printing, and pages with small text you want to zoom into.</li>
        <li><b>600 DPI:</b> detailed drawings, maps and archives. The files are large, so use it only when you need the detail.</li>
      </ul>`],
    ['Which image format', `
      <p><b>JPG</b> is small and works everywhere; it suits photos and scans. <b>PNG</b> keeps text and thin lines perfectly sharp, so it is better for drawings, charts and screenshots of documents, at a larger size. <b>WebP</b> is smaller than both and is supported by all modern browsers. <b>TIFF</b> is used for printing and archiving, and can hold all pages in one file.</p>
      <p>Grey or black-and-white output makes files much smaller for text documents and scans that have no colour anyway. And if you only want the photos that are inside the PDF, not whole pages, choose "Pictures inside" to save every image at its original size.</p>`],
  ],

  // ------------------------------------------------------------------ Images to PDF
  'image-to-pdf.html': [
    ['When to turn images into a PDF', `
      <p>Offices, banks, universities and government portals usually ask for documents as one PDF, but what we have on the phone are photos: a passport page, receipts, a signed form, homework pages, or screenshots. Putting them in one PDF, in the right order and on proper pages, makes them easy to send, print and keep.</p>`],
    ['Page size, margins and quality', `
      <ul>
        <li><b>Same as image</b> keeps every page exactly the size of its photo, which is best for screenshots and artwork.</li>
        <li><b>A4 or Letter</b> gives normal paper pages that print well. Photos are scaled to fit and centred, and with Auto orientation each page turns to match its photo.</li>
        <li><b>Margins</b> add a white border, which looks tidier when printed and keeps the edges away from the printer's dead zone.</li>
        <li><b>Original quality</b> places JPG photos in the PDF exactly as they are, with no loss. Choose <b>Smaller file</b> when the PDF is for email or an upload with a size limit.</li>
      </ul>`],
    ['Tips for photos of documents', `
      <ul>
        <li>Take the photo from straight above, in good light, with the page filling the frame. Shadows and angles are what make photographed documents hard to read.</li>
        <li>Photos taken sideways are turned the right way automatically, using the rotation the phone saves with each picture.</li>
        <li>Put the images in order by dragging, or sort by name or date when they were taken in sequence.</li>
        <li>Select a folder with subfolders and choose "A PDF per folder" to make one PDF for each person, project or month in one go.</li>
        <li>Want the text to be searchable afterwards? Run the PDF through OCR PDF.</li>
      </ul>`],
  ],

  // ------------------------------------------------------------------ OCR
  'ocr.html': [
    ['What OCR does, and why you need it', `
      <p>When you scan a document, the PDF holds only pictures of the pages. You can read them, but the computer cannot: search finds nothing, you cannot copy a sentence, and a screen reader stays silent. OCR (optical character recognition) reads the letters in the picture and adds the text as an invisible layer exactly over the words. The page looks the same, but now it works like a normal PDF.</p>
      <p>This matters for archives you need to search later, for contracts you want to quote from, for accessibility, and before converting a scan to Word or Excel.</p>`],
    ['Getting accurate results', `
      <ul>
        <li><b>Scan quality is everything.</b> 300 DPI, straight pages and even light give the best results. Blurry phone photos at an angle give the most mistakes.</li>
        <li><b>Tick the right languages.</b> For Arabic documents tick Arabic, and for mixed documents tick both Arabic and English. Do not tick languages that are not on the page.</li>
        <li><b>Handwriting</b> is not read reliably; OCR is made for printed text.</li>
        <li><b>Check what matters:</b> names, numbers and amounts. OCR is accurate on clean scans, but a stamp or a fold can turn into a wrong character.</li>
      </ul>`],
    ['After OCR', `
      <p>Press Ctrl+F in any PDF reader to search the document, or select text and copy it. If you need to edit the text, PDF to Word goes one step further and gives you an editable .docx, with OCR built in. If you only need a few values, such as invoice numbers or totals from many scanned files, Extract Data from PDF to Excel reads just those boxes into a table.</p>`],
  ],

  // ------------------------------------------------------------------ Protect
  'protect.html': [
    ['When to password-protect a PDF', `
      <p>Protect a PDF before it leaves your hands when it contains salaries, bank statements, medical reports, ID copies, contracts or client drawings. Email is often forwarded, attachments stay in inboxes for years, and a shared link can reach people you did not plan for. With a password, the file is useless to anyone who does not have it.</p>`],
    ['Two kinds of protection', `
      <ul>
        <li><b>Open password:</b> nobody can see the content without it. The file is encrypted with AES-256, the strongest encryption the PDF format supports.</li>
        <li><b>Permissions:</b> choose whether people who open the file may print it, copy its text or edit it. This is useful for a quotation you want read but not copied. Note that permissions are a polite barrier that respectful software follows; the real security is the open password.</li>
      </ul>`],
    ['Good password habits', `
      <ul>
        <li>Use a long password, at least 12 characters, or a phrase of several words. The Password Generator on this site makes strong ones.</li>
        <li><b>Send the password a different way from the file,</b> for example the PDF by email and the password by phone or text message. Sending both in the same email protects nothing.</li>
        <li>Keep the password somewhere safe. AES-256 cannot be broken, so a forgotten password cannot be recovered by anyone.</li>
        <li>The files and the password are processed in your browser and never leave your computer, which is exactly what you want for confidential documents.</li>
      </ul>`],
  ],

  // ------------------------------------------------------------------ Unlock
  'unlock.html': [
    ['When you need to unlock a PDF', `
      <p>Bank statements, payslips and utility bills often arrive protected with a password such as your date of birth or ID number. That is fine for one look, but annoying when you have to open the file every month, attach it to a loan application, or merge it with other documents. Other PDFs open freely but refuse to print or let you copy text, because the sender added restrictions.</p>
      <p>Unlocking saves a copy without the password and without those restrictions, so the file behaves like any normal PDF.</p>`],
    ['What it can and cannot do', `
      <ul>
        <li><b>Open password:</b> you must know it. Type it once and the unlocked copy no longer asks for it. The tool does not guess or crack passwords.</li>
        <li><b>Print, copy and edit restrictions:</b> these are removed even without the owner password, because the file is already open to you.</li>
        <li><b>Many files:</b> statements protected with the same password can be unlocked together.</li>
      </ul>
      <p>Use it only for your own files, or files you have the right to use this way.</p>`],
    ['Next steps', `
      <p>Once unlocked, the file works with every other tool here: merge a year of statements into one PDF, compress it for an upload, convert it to Excel to analyse the transactions, or protect it again with your own password before you send it on. Your files are processed in your browser and are never uploaded.</p>`],
  ],

  // ------------------------------------------------------------------ Rotate
  'rotate.html': [
    ['Why pages end up sideways', `
      <p>Scanners feed some pages upside down, phones save photos sideways, and reports often mix portrait text pages with landscape tables or drawings. A PDF viewer may let you turn a page on screen, but that only lasts until you close it. Rotating here saves the new orientation inside the PDF, so it opens and prints the right way everywhere.</p>`],
    ['Rotate only the pages that need it', `
      <ul>
        <li><b>All pages</b> when the whole scan came out sideways or upside down.</li>
        <li><b>Only landscape pages</b> or <b>only portrait pages</b> when a report mixes both. For example, turn every landscape drawing in a report so that all pages read the same way when printed in a binder.</li>
        <li><b>A list of pages</b> such as 3, 7-9 when you know exactly which ones are wrong.</li>
        <li>Turn a single file with the ↻ button on its picture before running the rest.</li>
      </ul>`],
    ['Good to know', `
      <p>Rotation is lossless: the content is not redrawn or compressed, so text and drawings stay exactly as sharp as before. You can rotate many PDFs at once, and the files never leave your computer. If you need to rotate some pages and also reorder or delete others, Organize Pages does all three on one screen.</p>`],
  ],

  // ------------------------------------------------------------------ Page numbers
  'page-numbers.html': [
    ['Why number your pages', `
      <p>Page numbers turn a pile of pages into a document people can discuss: "see page 14" works in a meeting, on the phone and in an email. They are expected in reports, theses, manuals, tender documents and legal files, and they let anyone check that a printed copy is complete.</p>`],
    ['Choosing the style', `
      <ul>
        <li><b>Position:</b> bottom centre is the classic choice; bottom right works well for documents that are printed single-sided and flipped through.</li>
        <li><b>Format:</b> a plain number, "Page 1 of 10" so readers know nothing is missing, or your own pattern with the file name.</li>
        <li><b>Skip the cover:</b> tick "Skip the first page", or type the pages to number. Set the first number when the document continues from another one, for example to start at 25.</li>
      </ul>`],
    ['Bates numbering for document sets', `
      <p>Bates numbering gives every page in a whole set of documents one unique running number with a prefix, such as CASE-000001 to CASE-000850. It is standard in legal work and disclosure, and very useful in document control and audits, because any single page can be identified and found again, even after the set is split, printed or copied.</p>
      <p>Select all the files in order, tick Bates numbering, set the prefix and the number of digits, and every file continues the count from the previous one.</p>`],
  ],

  // ------------------------------------------------------------------ Watermark
  'watermark.html': [
    ['What a watermark is for', `
      <ul>
        <li><b>Status:</b> DRAFT, FOR REVIEW or NOT FOR CONSTRUCTION tells everyone that a document is not final, even when a page is printed or forwarded on its own.</li>
        <li><b>Confidentiality:</b> CONFIDENTIAL or the name of the person a copy was sent to discourages sharing and shows where a leaked copy came from.</li>
        <li><b>Ownership:</b> your logo or company name on portfolios, quotations and sample work makes it harder to reuse without credit.</li>
        <li><b>Copies:</b> COPY or a "Received on" stamp separates copies from originals.</li>
      </ul>`],
    ['Making it look right', `
      <p>A good watermark is visible but does not stop people reading. Around 15-30% opacity works for most documents. A diagonal angle (45°) across the middle is hard to crop out; a small mark in a corner is more discreet for logos. "Over" the content is always visible; "Under" sits behind the text like a light background, but on scanned pages, which are single pictures, it can be hidden by the scan itself.</p>
      <p>Text watermarks work in any language, including Arabic with properly joined letters. The preview shows the first page before anything is saved.</p>`],
    ['Limits worth knowing', `
      <p>A watermark is a deterrent, not a lock: anyone determined can edit it out of a PDF with the right software. For documents that must stay private, combine it with a password using Protect PDF, and the watermark then shows where a copy came from if it leaks anyway.</p>`],
  ],

  // ------------------------------------------------------------------ Remove background
  'remove-bg.html': [
    ['Where a clean cut-out helps', `
      <p>Product photos for an online shop or a marketplace, a profile picture with a plain background, a logo you need on a transparent background, a person for a poster or a presentation, or furniture and plants to place into an interior or landscape render. A clean cut-out makes all of these look professional without a photo studio.</p>`],
    ['Tap to choose, or let the AI decide', `
      <p>Most background removers guess the main subject and you have to accept their choice. Here you can tap the thing you want to keep: it lights up with an outline, and you can tap more objects to keep several, or switch to Remove and tap a part to take it away. If you skip this step, the AI picks the main subject by itself.</p>
      <p>Thin details are the hard part of any cut-out. Branches against the sky, wires, fences and hair leave background showing between them. When you tap such thin dark parts against a bright background, the background between them is removed as well, and a slider sets how strongly it is cleaned. The brushes let you fix any edge by hand.</p>`],
    ['Tips and privacy', `
      <ul>
        <li>Photos with clear contrast between the subject and the background give the cleanest edges.</li>
        <li>Choose transparent PNG for design work, white for shop listings and ID photos, or any colour you like.</li>
        <li>The first time, your browser downloads the AI model once; after that, every photo starts in seconds.</li>
        <li>Everything runs on your own computer: photos are never uploaded, there are no credits, no watermark and no size limit, and you get the full-resolution image.</li>
      </ul>`],
  ],

  // ------------------------------------------------------------------ Rename
  'rename.html': [
    ['When bulk renaming saves hours', `
      <p>Renaming files one by one is fine for five files and painful for five hundred. Typical jobs: photos from a phone or camera named IMG_4821.jpg that need a project or event name; scanned documents that all start with "Scan"; drawings or reports that must follow a naming standard before a submission; or a folder of files where a word, a revision letter or a date has to change in every name.</p>`],
    ['The main ways to rename', `
      <ul>
        <li><b>Add a prefix or a suffix:</b> put a project code at the start, such as PRJ-101_, or a revision or date at the end, without touching the rest of the name.</li>
        <li><b>Find and replace:</b> change a word or a code in every name at once, for example "Rev A" to "Rev B", or remove an unwanted word by replacing it with nothing.</li>
        <li><b>Edit by hand:</b> double-click any single name in the list and type a new one for the odd file that needs something special.</li>
        <li><b>Filters:</b> limit the change to one subfolder, one file type such as only PDFs, or names that contain a word.</li>
      </ul>`],
    ['Rename safely', `
      <p>Every new name is shown next to the old one before anything changes, and the tool warns you when two files would end up with the same name. After renaming, Undo last rename puts the old names back straight away. With Chrome or Edge on a computer the files are renamed right in their folder; other browsers can preview the new names and download renamed copies as a ZIP. Nothing is uploaded.</p>
      <p>Before a big rename, export the list of names to Excel. It gives you a record of what the files were called, and the same list is a ready start for a document register or transmittal.</p>`],
  ],

  // ------------------------------------------------------------------ Extract to Excel
  'extract.html': [
    ['The problem it solves', `
      <p>Many jobs need the same few values from a pile of PDFs: the invoice number, date and total from a hundred supplier invoices; the drawing number, title and revision from every sheet of a drawing set; the name and ID from a stack of application forms. Copying them by hand is slow and error-prone, and a general PDF converter dumps every word on the page into cells, which you then have to clean up file by file.</p>
      <p>Here you mark the values once and every PDF becomes one tidy row in Excel.</p>`],
    ['How it works', `
      <p>Open one PDF and draw a box around each value you need. The same boxes are then read on every PDF in the batch. PDFs that contain real text are read directly, which is fast and exact; scanned PDFs are read with OCR in English, Arabic or both. You can name each column, choose the sheet and the start cell, so the data lands straight in your own template.</p>`],
    ['Tips for reliable results', `
      <ul>
        <li><b>Same layout, one batch.</b> The boxes work when the documents share a layout, such as all invoices from one supplier or all sheets with the same title block. Run each layout as its own batch.</li>
        <li><b>Draw boxes a little larger</b> than the value, so slightly shifted pages are still read correctly.</li>
        <li><b>Check a few rows</b> against the PDFs, especially for scans, before you use the totals.</li>
        <li><b>Long tables are a different job.</b> For a bank statement or a price list with many rows, use PDF to Word and choose Excel: every table comes out in real cells.</li>
      </ul>`],
  ],
};
