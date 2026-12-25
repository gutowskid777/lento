// Runs Lento's sheet reader over real files in a hidden window and writes what it saw, one JSON per page.
//   app/node_modules/.bin/electron web/dev/omr-read.cjs <out dir> [--wasm] [--picture: ignore a PDF's own text] <pdf or image> [more files]
// Used by the accuracy test (web/dev/omr-score.mjs). Nothing leaves the machine: a request to any other host fails the run.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const LENTO = path.resolve(__dirname, '../..'), args = process.argv.slice(2), wasm = args.includes('--wasm');
const [out, ...files] = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(a));
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'lento-omr-')));
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.onnx': 'application/octet-stream' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  const file = u === '/' ? null : u.startsWith('/models/') ? path.join(LENTO, 'engine/models/omr', u.slice(8)) : u.startsWith('/file/') ? files[+u.slice(6)] : path.join(LENTO, 'app/renderer', u);
  const head = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store' };
  if (!file) { r.writeHead(200, { ...head, 'Content-Type': 'text/html' }); return r.end('<!doctype html><title>omr</title>'); }
  if (!fs.existsSync(file)) { r.writeHead(404, head); return r.end(); }
  r.writeHead(200, { ...head, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': fs.statSync(file).size }); fs.createReadStream(file).pipe(r);
});
app.whenReady().then(() => server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`, strays = [];
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => { const ok = d.url.startsWith(base) || /^(blob|data|devtools):/.test(d.url); if (!ok) strays.push(d.url); cb({ cancel: !ok }); });
  const win = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { backgroundThrottling: false } });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || /Lento/.test(e.message)) console.log('  page:', e.message.slice(0, 300)); });
  const run = (c) => win.webContents.executeJavaScript(c);
  await win.loadURL(base + '/');
  const ready = await run(`(async () => {
    const pdfjs = await import('/score-lib/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/score-lib/pdf.worker.min.mjs'; window.pdfjs = pdfjs;
    const w = window.w = new Worker('/score-lib/omr-worker.js', { type: 'module' }); window.waiting = {};
    w.onerror = (e) => console.error('worker', e.message);
    w.onmessage = ({ data }) => { if (data.type === 'ready') waiting.init(data); else if (data.type === 'page') waiting[data.result.id](data.result); else if (data.type === 'error') (waiting[data.id] || waiting.init)(data); };
    return new Promise((ok) => { waiting.init = ok; w.postMessage({ type: 'init', models: location.origin + '/models/', wasm: location.origin + '/score-lib/ort/', prefer: ${wasm ? "'wasm-threads'" : "'webgpu'"} }); });
  })()`);
  console.log(JSON.stringify(ready));
  fs.mkdirSync(out, { recursive: true });
  for (const [i, f] of files.entries()) {
    const name = path.basename(f, path.extname(f)), pages = await run(`(async () => {
      const b = await (await fetch('/file/${i}')).arrayBuffer(); window.pages = [];
      if (${JSON.stringify(path.extname(f).toLowerCase())} === '.pdf') {
        const { pagesOf } = await import('/score/pages.js'); for (const p of await pagesOf([{ name: 'a.pdf', bytes: b }])) { if (${args.includes('--picture')}) p.words = null; pages.push(p.blob); (window.words = window.words || {})['${i}-' + (pages.length - 1)] = p.words; }
      } else pages.push(new Blob([b]));
      return pages.length; })()`);
    for (let p = 0; p < pages; p++) {
      const t0 = Date.now(), res = await run(`new Promise((ok) => { const id = 'p${i}-${p}'; waiting[id] = ok; w.postMessage({ type: 'page', id, page: pages[${p}], words: (window.words || {})['${i}-${p}'], text: ${p === 0} }); })`);
      fs.writeFileSync(path.join(out, `${name}-p${p + 1}.json`), JSON.stringify(res));
      console.log(name, `page ${p + 1}/${pages}`, res.staves ? `${res.staves.length} staves, ${res.staves.reduce((n, s) => n + s.symbols.length, 0)} symbols, text: ${res.texts.map((t) => t.text).join(' | ').slice(0, 120)}` : JSON.stringify(res), ((Date.now() - t0) / 1000).toFixed(1) + 's');
    }
  }
  if (strays.length) console.log('BLOCKED outside requests:', strays); else console.log('No request left this machine.');
  app.quit();
}));
