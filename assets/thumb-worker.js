/* Draws the small picture of page 1 of a PDF away from the page, so a heavy drawing sheet (30 MB of lines)
 * takes its seconds here and the page stays free. kit.js sends { id, file, size } and gets { id, png } back. */
let engine = null;
/** The file for the engine, read when it asks: 64 KB, and up to 4 MB at a time once it reads straight on (as fileStream in common.js). */
function pieces(m, file) {
  const PIECE = 65536;
  const rd = new FileReaderSync();
  const kept = new Map();
  let next = -1; let run = 1;
  return new m.Stream({
    fileSize: () => file.size,
    close() { kept.clear(); },
    read(mem, addr, n, pos) {
      if (pos >= file.size) return 0;
      const k = Math.floor(pos / PIECE);
      if (!kept.has(k)) {
        run = k === next ? Math.min(run * 2, 64) : 1;
        const b = new Uint8Array(rd.readAsArrayBuffer(file.slice(k * PIECE, (k + run) * PIECE)));
        for (let i = 0; i * PIECE < b.length; i++) kept.set(k + i, b.subarray(i * PIECE, (i + 1) * PIECE));
        next = k + run;
        while (kept.size > 512) kept.delete(kept.keys().next().value);
      }
      const b = kept.get(k);
      const at = pos - k * PIECE;
      const part = b.subarray(at, Math.min(b.length, at + n));
      mem.set(part, addr);
      return part.length;
    },
  });
}
self.onmessage = async (e) => {
  const { id, file, size, lib } = e.data;
  try {
    if (!engine) engine = import(lib);
    const m = await engine;
    // Only the parts page 1 needs are read, never the whole file: several workers holding files of 1 GB each
    // filled the memory of the browser.
    const from = file.size > 2e6 ? pieces(m, file) : new Uint8Array(await file.arrayBuffer());
    const doc = m.Document.openDocument(from, 'application/pdf');
    const page = doc.loadPage(0);
    const b = page.getBounds();
    const s = size / Math.max(b[2] - b[0], b[3] - b[1]);
    const pix = page.toPixmap(m.Matrix.scale(s, s), m.ColorSpace.DeviceRGB, false, true);
    const png = pix.asPNG().slice();
    pix.destroy(); page.destroy(); doc.destroy();
    self.postMessage({ id, png }, [png.buffer]);
  } catch (err) {
    engine = engine && engine.catch(() => null);
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
