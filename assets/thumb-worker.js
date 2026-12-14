/* Draws the small picture of page 1 of a PDF away from the page, so a heavy drawing sheet (30 MB of lines)
 * takes its seconds here and the page stays free. kit.js sends { id, file, size } and gets { id, png } back. */
let engine = null;
self.onmessage = async (e) => {
  const { id, file, size, lib } = e.data;
  try {
    if (!engine) engine = import(lib);
    const m = await engine;
    const doc = m.Document.openDocument(new Uint8Array(await file.arrayBuffer()), 'application/pdf');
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
