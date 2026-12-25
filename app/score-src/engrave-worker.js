// Verovio (LGPL-3) draws the notation. It lives in a worker so laying out a long piece never blocks the music.
import createVerovioModule from 'verovio/wasm';
import { VerovioToolkit } from 'verovio/esm';
let tk = null;
const ready = createVerovioModule().then((m) => { tk = new VerovioToolkit(m); });
self.onmessage = async ({ data }) => {
  const { id, xml, options, pages } = data;
  try {
    await ready;
    const t0 = performance.now();
    tk.setOptions(options);
    if (xml !== undefined) { if (!tk.loadData(xml)) throw new Error('Verovio could not read this score. ' + String(tk.getLog()).slice(0, 300)); }
    else tk.redoLayout();
    const n = tk.getPageCount(), out = [];
    for (let p = 1; p <= n; p++) if (!pages || pages.includes(p)) out.push(tk.renderToSVG(p, false));
    self.postMessage({ id, svgs: out, pages: n, log: String(tk.getLog() || '').slice(0, 2000), version: tk.getVersion(), ms: Math.round(performance.now() - t0) });
  } catch (e) { self.postMessage({ id, error: String((e && e.message) || e) }); }
};
