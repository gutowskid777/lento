// Bundle the sheet-music libraries into app/renderer/score-lib (gitignored output). Run after `npm install` in app/.
//   node tools/build-score.mjs
import { build } from '../app/node_modules/esbuild/lib/main.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const LENTO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(LENTO, 'app'), NM = path.join(APP, 'node_modules'), OUT = path.join(APP, 'renderer/score-lib');
const ORT = path.join(NM, 'homr-web/node_modules/onnxruntime-web/dist');   // the exact runtime homr-web was tested with
fs.mkdirSync(path.join(OUT, 'ort'), { recursive: true });
await build({
  entryPoints: { 'omr-worker': 'score-src/omr-worker.js', 'engrave-worker': 'score-src/engrave-worker.js', 'pdf-export': 'score-src/pdf-export.js' },
  absWorkingDir: APP, outdir: OUT, bundle: true, format: 'esm', platform: 'browser', target: 'chrome120', minify: true, legalComments: 'none',
  alias: { 'onnxruntime-web': path.join(ORT, 'ort.min.mjs') },   // one copy, with its WebAssembly kept as a separate file
  external: ['node:*', 'fs', 'path', 'crypto', 'module', 'html2canvas', 'dompurify', 'canvg'], logLevel: 'warning',
});
const cp = (a, b) => fs.copyFileSync(path.join(NM, a), path.join(OUT, b));
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cp('pdfjs-dist/build/' + f, f);
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) fs.copyFileSync(path.join(ORT, f), path.join(OUT, 'ort', f));
// scanned PDFs hold JBIG2 and JPEG 2000 pictures, which pdf.js opens with these
fs.mkdirSync(path.join(OUT, 'pdf'), { recursive: true }); for (const f of ['wasm/jbig2.wasm', 'wasm/openjpeg.wasm', 'wasm/qcms_bg.wasm']) cp('pdfjs-dist/' + f, 'pdf/' + path.basename(f)); for (const f of fs.readdirSync(path.join(NM, 'pdfjs-dist/standard_fonts'))) cp('pdfjs-dist/standard_fonts/' + f, 'pdf/' + f);
// licenses travel with the code
const lic = [['homr and homr-web', 'homr-web/LICENSE'], ['homr-web notices', 'homr-web/NOTICE'], ['jsPDF', 'jspdf/LICENSE'], ['svg2pdf.js', 'svg2pdf.js/LICENSE'], ['pdf.js', 'pdfjs-dist/LICENSE']];
const text = lic.filter(([, f]) => fs.existsSync(path.join(NM, f))).map(([n, f]) => `==== ${n} ====\n\n${fs.readFileSync(path.join(NM, f), 'utf8')}`);
text.unshift('==== Verovio ====\n\nVerovio, by the RISM Digital Center (rism.digital). LGPL-3.0. Source: https://github.com/rism-digital/verovio\n');
fs.writeFileSync(path.join(OUT, 'LICENSES.txt'), text.join('\n\n'));
const mb = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? mb(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log('score-lib:', (mb(OUT) / 1e6).toFixed(0), 'MB');
