// "Every button and option" sections, one per tool, shown after the explanation in tools/explain.mjs.
// Names in <b> must match the labels on screen exactly. English only for now (see explain.mjs).

// The same file buttons appear on every PDF/image tool built from tools/kit-pages.mjs.
const files = (what = 'PDFs') => `
        <li><b>Select … files / 📁 Select a folder:</b> open your ${what} or a whole folder with its subfolders. You can also drop them on the box.</li>
        <li><b>+ Add files / + Folder:</b> add more after the first ones. <b>Clear</b> removes them all and starts again.</li>`;
const sort = `
        <li><b>Sort…:</b> put the files in order by name (A → Z or Z → A), oldest or newest first, or smallest first. You can also drag any file to a new place.</li>`;
const pages = (what = 'to work on') => `
        <li><b>Pages:</b> leave it empty for all pages, or type the pages ${what}, such as <code>1-3, 5, 8-</code> ("8-" means page 8 to the end).</li>`;
const result = `
        <li><b>Download / Download all (ZIP)</b> saves the result. <b>Save into a folder</b> (Chrome and Edge) writes the files straight into a folder you pick.</li>
        <li><b>← Change the options</b> goes back with the same files to try other settings; <b>Start over with other files</b> clears everything.</li>
        <li><b>Continue with the result</b> sends the new file to another tool, for example compress a PDF you just merged.</li>`;
const ul = (items) => `
      <ul>${items}
      </ul>`;

export const OPTIONS = {
  'pdf-to-word.html': ul(`${files()}${sort}
        <li><b>Save as: Word (.docx)</b> for text you want to edit, or <b>Excel (.xlsx)</b> when you need the tables as cells you can add up.</li>
        <li><b>Read: Automatic</b> reads the text inside the PDF and uses OCR only on scanned pages. <b>Read every page</b> forces OCR, for PDFs whose text is damaged or reversed. <b>Text only</b> skips OCR, which is fastest for typed PDFs.</li>
        <li><b>Languages in the document:</b> tick the languages on the page (Arabic, English, French, Urdu, Turkish, Hindi). Only used for OCR.</li>
        <li><b>Accuracy: Fast (200 DPI)</b> or <b>Accurate (250 DPI)</b>. Accurate reads small print better and takes longer.</li>${pages('to convert')}
        <li><b>More options → Start each PDF page on a new Word page</b> keeps the page breaks of the PDF; untick it for one flowing document.</li>
        <li><b>More options → Copy pictures and drawings:</b> untick it for text only and a smaller Word file.</li>${result}`),

  'merge.html': ul(`${files()}${sort}
        <li><b>Bookmarks: One per file</b> adds a bookmark named after each file. <b>By folder</b> adds one per folder, with the files under it. <b>None</b> adds no bookmarks.</li>
        <li><b>Keep the bookmarks inside each file:</b> the bookmarks each PDF already had are kept under its own bookmark.</li>
        <li><b>Add a table of contents page:</b> a first page that lists every file, with links to its first page.</li>
        <li><b>More options → Print the file name at the bottom of each page</b> shows which file each page came from.</li>
        <li><b>More options → Double-sided printing</b> adds a blank page after files with an odd number of pages, so each file starts on a new sheet.</li>
        <li><b>File name:</b> the name of the merged PDF, merged.pdf unless you change it.</li>${result}`),

  'split.html': ul(`${files()}
        <li><b>Split: Page ranges</b> makes a file for each range you type, such as <code>1-3, 4-6, 7-</code>.</li>
        <li><b>Every N pages:</b> type the <b>Pages per file</b>, for example 2 for a pile of two-page forms.</li>
        <li><b>By file size:</b> type the <b>Largest file size</b> in MB; each part stays under it.</li>
        <li><b>By bookmarks:</b> a file for each bookmark, named after it. <b>Bookmark level</b> chooses the top-level bookmarks or the ones under them.</li>
        <li><b>Extract pages:</b> the <b>Pages to extract</b> are copied into one new PDF, in the order you type them.</li>
        <li><b>Every page:</b> one PDF per page.</li>
        <li><b>File names:</b> the pattern for the new files. {name} = PDF name, {part} = part number or bookmark, {pages} = page range.</li>${result}`),

  'compress.html': ul(`${files()}
        <li><b>Compression: Light</b> keeps the best quality and shrinks the least. <b>Recommended</b> is the balance for most files. <b>Strong</b> gives the smallest file, for reading on screen. The size each level gives is worked out on your first file and shown before you start.</li>
        <li><b>Target size:</b> type the <b>Target size per file</b> in MB, such as 2 for an email limit. Stronger settings are tried until each file fits.</li>
        <li><b>More options → Convert pictures to grey</b> makes scans and photos black-and-grey, which saves a lot more space.</li>
        <li><b>More options → Remove document details</b> clears the author, title and keywords stored inside the PDF.</li>${result}`),

  'pdf-to-image.html': ul(`${files()}${sort}
        <li><b>Convert: Every page</b> turns each page into an image. <b>Pictures inside</b> saves the photos and images inside the PDF at their original size instead.</li>
        <li><b>Format:</b> JPG, PNG, WebP or TIFF.</li>
        <li><b>Resolution:</b> 72 (screen), 150 (email), 300 (print), 600 (archive), or <b>Other</b> to type any value from 20 to 1200 DPI.</li>
        <li><b>Colour:</b> Colour, Grey, or Black &amp; white for the smallest files.</li>
        <li><b>Quality:</b> for JPG and WebP; 85 is sharp and small, higher means larger files.</li>${pages('to convert')}
        <li><b>More options → File names:</b> {name} = PDF name, {page} = page number, {total} = page count.</li>
        <li><b>More options → One multi-page TIFF for each PDF</b> puts all pages in a single TIFF file.</li>
        <li><b>More options → Transparent background</b> (PNG and WebP) leaves the white page background see-through.</li>${result}`),

  'image-to-pdf.html': ul(`${files('images')}${sort}
        <li><b>Page size: Same as image</b> makes each page exactly the size of its image. <b>A4, A3</b> or <b>Letter</b> gives paper-size pages with the image scaled to fit.</li>
        <li><b>Orientation: Auto</b> turns each page to match its image; <b>Portrait</b> or <b>Landscape</b> makes every page the same.</li>
        <li><b>Margin:</b> None, Small or Big white border around each image.</li>
        <li><b>Make: One PDF</b> with all images, <b>A PDF per image</b>, or <b>A PDF per folder</b> when you selected a folder with subfolders.</li>
        <li><b>Image quality: Original</b> places the images unchanged. <b>Smaller file</b> reduces them to 150 DPI for email.</li>
        <li><b>File name:</b> the name of the PDF when you make one PDF.</li>${result}`),

  'ocr.html': ul(`${files()}
        <li><b>Languages in the document:</b> tick each language written in the PDF: English, Arabic, French, German, Spanish, Urdu, Hindi or Turkish.</li>
        <li><b>Accuracy: Fast (200 DPI)</b> for clear, large print, or <b>Accurate (300 DPI)</b> for small text and average scans.</li>${pages('to read')}
        <li><b>Skip pages that already have text:</b> pages that are already searchable are left as they are, which saves time on mixed PDFs.</li>${result}`),

  'protect.html': ul(`${files()}
        <li><b>What to do: Add a password</b> locks the PDF. <b>Remove hidden data</b> shows what each PDF holds besides its pages, and takes out what you tick.</li>
        <li><b>Password</b> and <b>Type it again:</b> the password people need to open the PDF. <b>Show the password</b> lets you check what you typed.</li>
        <li><b>People who open it can:</b> tick what is allowed: <b>Print</b>, <b>Copy text and images</b>, <b>Add comments and fill forms</b>, and <b>Edit, and add or remove pages</b>.</li>
        <li><b>More options → Owner password:</b> a second password that lets you change these permissions later. Leave it empty and a random one is used.</li>${result}`),

  'unlock.html': ul(`${files()}
        <li><b>🔒 on a file</b> means it needs a password to open. Files without the lock only block printing or copying, and are unlocked without a password.</li>
        <li><b>Password:</b> type the password that opens the locked files. <b>Show the password</b> lets you check it.</li>${result}`),

  'rotate.html': ul(`${files()}
        <li><b>↻ on a file's picture</b> turns that one file only, before you run the rest.</li>
        <li><b>Rotate: ↻ 90° right</b>, <b>180°</b> (upside down) or <b>↺ 90° left</b>.</li>
        <li><b>Which pages: All</b>, only <b>Landscape</b> pages, only <b>Portrait</b> pages, or <b>Choose…</b> to type a list such as <code>1-3, 5</code>.</li>${result}`),

  'page-numbers.html': ul(`${files()}${sort}
        <li><b>Position:</b> click one of the nine spots on the small page: top, middle or bottom, left, centre or right.</li>
        <li><b>Text:</b> how the number reads: <b>1</b>, <b>Page 1</b>, <b>Page 1 of 10</b>, <b>1 / 10</b>, <b>- 1 -</b>, or <b>Custom…</b> with {n} = number, {total} = last number and {file} = file name.</li>
        <li><b>First number:</b> where counting starts, for example 25 for a document that continues another one.</li>
        <li><b>Pages to number:</b> all pages, or a list such as <code>2-</code>. <b>Skip the first page (cover)</b> leaves the cover without a number.</li>
        <li><b>More options → Size and colour</b> of the numbers, and <b>Bold</b>.</li>
        <li><b>More options → Double-sided:</b> swaps left and right on even pages, so numbers stay on the outer edge of a printed book.</li>
        <li><b>More options → Bates numbering:</b> one running number across all the files, with a <b>Prefix</b> (DOC- by default) and a number of <b>Digits</b> (6 gives DOC-000001).</li>${result}`),

  'watermark.html': ul(`${files()}
        <li><b>Watermark: Text</b> or <b>Image or logo</b>.</li>
        <li><b>Text:</b> the words to stamp (CONFIDENTIAL to start with), their colour and <b>Bold</b>. <b>Image:</b> <b>Choose image…</b> picks a PNG or JPG logo; PNG keeps a transparent background.</li>
        <li><b>Position:</b> one of nine spots on the page, or <b>Repeat across the page</b> to cover it in a pattern.</li>
        <li><b>Size:</b> the width of the watermark as a share of the page width (50% to start).</li>
        <li><b>Angle:</b> 0°, 45°, 90° or -45°.</li>
        <li><b>Opacity:</b> how solid it looks; 30% is visible but easy to read through.</li>
        <li><b>More options → Layer: Over the content</b> is always visible; <b>Under the content</b> sits behind text and drawings.</li>
        <li><b>More options → Pages:</b> all pages, or only the ones you type.</li>
        <li>The <b>preview</b> shows the first page with your settings before anything is saved.</li>${result}`),

  'remove-bg.html': ul(`${files('photos')}${sort}
        <li><b>✓ Keep:</b> tap an object in the photo to keep it; tap more objects to keep them too.</li>
        <li><b>✕ Remove:</b> tap a part to take it away from what is kept.</li>
        <li><b>Erase brush / Restore brush:</b> paint over what should go, or what should stay, to fix edges by hand.</li>
        <li><b>↶ Undo</b> takes back the last tap; <b>Start over</b> clears all taps on that photo; <b>Preview</b> shows the cut-out.</li>
        <li><b>Clean between thin parts (less ↔ more):</b> how much background is removed between branches, wires or hair.</li>
        <li><b>Background:</b> Transparent, White, or any Colour.</li>
        <li><b>Format:</b> PNG (keeps transparency), WebP (smaller, keeps transparency) or JPG (no transparency, so the background becomes white).</li>
        <li><b>Edges: Soft</b> for hair and fur, <b>Sharp</b> for products with clean outlines.</li>
        <li><b>Crop to the subject</b> trims the empty space around what you kept.</li>${result}`),

  'rename.html': `
      <ul>
        <li><b>Select Folder</b> (or drop a folder): Chrome and Edge ask permission to edit the files in it. <b>📋 Use example files</b> opens a made-up folder to practise on.</li>
        <li><b>Change</b> picks another folder; <b>↻ Refresh</b> reads the folder again after you change files outside the page.</li>
        <li><b>Current folder only / All subfolders / Select subfolders…</b> choose which files are in the list. <b>File types</b> limits it to some extensions, such as only PDF.</li>
        <li><b>Prefix / Suffix:</b> type a <b>Prefix</b> (added at the start) or a <b>Suffix</b> (added before the extension) and press <b>Apply</b>. <b>Only names containing</b> limits it to names with a word.</li>
        <li><b>Find / Replace:</b> type what to <b>Find</b> and what to <b>Replace with</b> (leave it empty to remove the text), tick <b>Match case</b> if capitals matter, then press <b>Replace</b>.</li>
        <li><b>New name</b> column: double-click any name to edit it by hand. The <b>Original name</b> stays next to it until you apply.</li>
        <li><b>Delete files:</b> filter with <b>Show names containing</b>, tick files or use <b>Select all / Unselect all</b>, then <b>Delete</b>. Files are deleted permanently, not moved to the Recycle Bin, and you are asked to confirm first.</li>
        <li><b>Apply Rename</b> renames the files on your computer. <b>Discard changes</b> clears the new names without renaming anything. <b>Undo last rename</b> puts the old names back.</li>
        <li><b>Export to Excel</b> saves the list of files, with folders and names, as an Excel sheet.</li>
      </ul>`,

  'extract.html': `
      <ul>
        <li><b>Choose PDF files / Choose a folder</b> (or drop them): the PDFs to read. <b>📋 Use example files</b> opens 8 example drawings to practise on. <b>Remove all</b> clears the list; <b>Next: mark the areas →</b> moves on.</li>
        <li><b>Drag on the drawing</b> to draw a box around each value. Each box becomes a column in <b>Areas</b>, where you can rename or delete it; <b>Remove all areas</b> starts again.</li>
        <li><b>🔍 Find it for me</b> looks for a drawing title block and marks the drawing number, title and revision for you.</li>
        <li><b>Showing</b> switches which PDF you see while marking; <b>Page to read</b> chooses the page of each PDF that holds the values.</li>
        <li><b>← Back / Next: read →</b> move between the steps. After reading, click any cell in the table to fix it, and press <b>Read again</b> after you change an option.</li>
        <li><b>⬇ Download Excel</b> saves the table.</li>
        <li><b>Excel options: Sheet name</b> and <b>Start cell</b> set where the data goes. <b>Include header</b> adds the column names; <b>Include file name</b> adds a column with each PDF's name. <b>Compare area 1 with the file name</b> adds a Match column that shows whether the first value (such as a drawing number) appears in the file name.</li>
        <li><b>Add to an existing Excel…</b> writes into your own workbook instead of a new one; <b>Insert mode</b> writes into the sheet without clearing what is already there.</li>
        <li><b>Reading options: OCR language</b> (English, Arabic, or both) and <b>OCR DPI</b> (300 to 1200; higher reads tiny text better but is slower) for scanned PDFs.</li>
        <li><b>OCR reads: Automatic</b> reads codes only in number and revision boxes and any text elsewhere; <b>Codes only</b> reads letters, digits, - and _; <b>Any text</b> reads everything.</li>
        <li><b>Convert to UPPER CASE</b> and <b>Remove repeated words</b> tidy the values before they go into Excel.</li>
      </ul>`,
};
