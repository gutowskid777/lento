// Files to pictures of pages, and pictures to notes. Both happen on this machine: pdf.js draws the PDF, and the page reader
// runs in a worker that is switched off again as soon as it is done, because its models are large.
const LIB = new URL('../score-lib/', import.meta.url).href; let lib = null;
async function pdfjs() { if (!lib) { lib = await import(LIB + 'pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.mjs'; } return lib; }
const ext = (n) => (/\.([a-z0-9]+)$/i.exec(n) || [, ''])[1].toLowerCase();
export const kindOf = (name) => { const e = ext(name); return /^(mid|midi|kar|smf)$/.test(e) ? 'midi' : e === 'mxl' ? 'mxl' : /^(musicxml|xml)$/.test(e) ? 'xml' : e === 'pdf' ? 'pdf' : /^(png|jpe?g|webp|heic|heif|avif|gif|bmp|tiff?)$/.test(e) ? 'image' : 'audio'; };
export class Told extends Error {}   // a message written for the person, shown as it is
const WIDTH = 2480, MOST = 60;

// A PDF made by a notation program still holds its dynamics and words as text, which beats reading them off the picture.
async function wordsOf(page, v) {
  try { const { items } = await page.getTextContent(); return items.filter((i) => i.str.trim() && i.str.length < 60).map((i) => { const [, , , d, x, y] = i.transform, h = Math.abs(d) || i.height || 8; return { text: i.str.trim(), score: 1, typed: true, font: i.fontName, x0: x / v.width, x1: (x + (i.width || h * 0.6)) / v.width, y0: 1 - (y + h * 0.7) / v.height, y1: 1 - y / v.height }; }); } catch { return []; }
}
// files: [{ name, bytes }]. Answers one picture per page: [{ blob, w, h, name }]
export async function pagesOf(files, tell = () => {}) {
  const out = [];
  for (const f of files) {
    if (kindOf(f.name) === 'pdf') {
      const js = await pdfjs(); let doc; try { doc = await js.getDocument({ data: new Uint8Array(f.bytes.slice(0)), wasmUrl: LIB + 'pdf/', standardFontDataUrl: LIB + 'pdf/', isEvalSupported: false }).promise; } catch (e) { throw new Told(e && e.name === 'PasswordException' ? 'This PDF is locked with a password. Open it in Preview, save a copy without the password, and try that one.' : 'This PDF could not be opened. It may be damaged.'); }
      if (doc.numPages + out.length > MOST) throw new Told(`That is ${doc.numPages} pages. Lento reads up to ${MOST} at a time, so split it into movements first.`);
      for (let p = 1; p <= doc.numPages; p++) { tell(p, doc.numPages); const page = await doc.getPage(p), v0 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: WIDTH / v0.width }), c = new OffscreenCanvas(Math.round(v.width), Math.round(v.height)), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await page.render({ canvas: null, canvasContext: g, viewport: v }).promise; out.push({ words: await wordsOf(page, v0), blob: await c.convertToBlob({ type: 'image/png' }), w: c.width, h: c.height, name: f.name }); page.cleanup(); }
      await doc.loadingTask.destroy();
    } else {
      let blob = new Blob([f.bytes]), bmp = null; try { bmp = await createImageBitmap(blob); } catch { if (window.lento.toJpeg) try { blob = new Blob([await window.lento.toJpeg({ name: f.name, bytes: f.bytes })], { type: 'image/jpeg' }); bmp = await createImageBitmap(blob); } catch { /* said below */ } }
      if (!bmp) throw new Told(/^hei[cf]$/.test(ext(f.name)) ? 'This browser cannot open iPhone HEIC photos. Export the photo as a JPEG, or use the Mac app.' : 'That picture could not be opened.');
      if (Math.min(bmp.width, bmp.height) < 500) throw new Told('That picture is too small to read. Use one where the notes are sharp when you zoom in.');
      const k = Math.min(1, 4200 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k)); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close(); out.push({ blob: await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 }), w: c.width, h: c.height, name: f.name });   // drawn once, so a sideways phone photo is stored the right way up
    }
  }
  return out;
}

// pages in, readings out. tell({ page, of, stage, done, total }); call the returned stop() to give up.
export function readPages(pages, tell = () => {}) {
  const base = new URL(typeof CAPS !== 'undefined' && typeof CAPS.omr === 'string' ? CAPS.omr : 'omr/', document.baseURI).href; let w, stopped = false, fail;
  const done = (async () => {
    w = new Worker(LIB + 'omr-worker.js', { type: 'module' }); const waiting = {}, got = {}; const died = new Promise((_, no) => { fail = no; }); died.catch(() => {}); w.onerror = (e) => fail(new Error(e.message || 'The reader stopped.'));
    let cur = 0; w.onmessage = ({ data }) => { if (data.type === 'ready') waiting.init.ok(data); else if (data.type === 'page') waiting[data.result.id].ok(data.result); else if (data.type === 'progress') tell({ page: cur + 1, of: pages.length, stage: data.stage, done: data.done, total: data.total }); else if (data.type === 'model') { got[data.artifact] = data.received; tell({ page: 1, of: pages.length, stage: 'model', done: Object.values(got).reduce((a, b) => a + b, 0) }); } else if (data.type === 'error') { const e = Object.assign(new Error(data.message), { code: data.code }); (waiting[data.id] || waiting.init).no(e); } };
    const ask = (id, msg) => Promise.race([died, new Promise((ok, no) => { waiting[id] = { ok, no }; w.postMessage(msg); })]);
    try {
      let info; try { info = await ask('init', { type: 'init', models: base, wasm: LIB + 'ort/', prefer: 'webgpu' }); } catch (e) { if (stopped) return null; console.warn('Lento: the page reader would not start.', e.message); throw new Told('The page reader could not start. Quit Lento, open it again and retry.'); }
      const out = [], skipped = []; for (; cur < pages.length; cur++) { if (stopped) return null; try { out.push({ page: cur, res: await ask('p' + cur, { type: 'page', id: 'p' + cur, page: pages[cur].blob, words: pages[cur].words, text: cur === 0 }) }); } catch (e) { if (stopped || e.code === 'cancelled') return null; console.warn(`Lento: page ${cur + 1} was not read.`, e.message); skipped.push({ page: cur + 1, code: e.code }); } }
      if (!out.length) throw new Told(skipped.every((s) => s.code === 'not_music') ? 'No printed music was found here. Lento reads printed sheet music, straight on and in focus. It cannot read handwriting.' : 'This page could not be read. Try a sharper, flatter picture with the whole page in it.');
      return { out, skipped, info };
    } finally { w.terminate(); }
  })();
  return { done, stop() { stopped = true; if (fail) fail(new Error('cancelled')); if (w) w.terminate(); } };
}
