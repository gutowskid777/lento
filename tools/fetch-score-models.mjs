// Download the sheet-music reading models (homr 0.7.0's, plus RapidOCR's three small text models) into engine/models/omr.
// Every file is checked against the SHA-256 pinned in homr-web's manifest before it is kept. Safe to run twice.
//   node tools/fetch-score-models.mjs
// These are only the files Lento uses: nothing for guitar tablature.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const LENTO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { ARTIFACTS } = await import(path.join(LENTO, 'app/node_modules/homr-web/dist/models/manifest.js'));
const OUT = path.join(LENTO, 'engine/models/omr');
const HOMR = 'https://github.com/liebharc/homr/releases/download/onnx_checkpoints/';
const RAPID = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.2/onnx/';
const SOURCE = {   // what each file is published as
  'segnet-308-fp16': (n) => HOMR + n.replace('.onnx', '.zip'), 'segnet-308-fp32': (n) => HOMR + n.replace('.onnx', '.zip'),
  'encoder-396-fp16': (n) => HOMR + n.replace('.onnx', '.zip'), 'encoder-396-fp32': (n) => HOMR + n.replace('.onnx', '.zip'),
  'decoder-396-fp32': (n) => HOMR + n.replace('.onnx', '.zip'),
  'ppocr-v6-det-small': (n) => RAPID + 'PP-OCRv6/det/' + n, 'ppocr-v6-rec-small': (n) => RAPID + 'PP-OCRv6/rec/' + n,
  'ppocr-v2-cls-mobile': (n) => RAPID + 'PP-OCRv4/cls/' + n,
};
const sha = (b) => createHash('sha256').update(b).digest('hex');

// The .onnx inside a single-file zip, read through its central directory.
function unzipOne(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  let o = buf.readUInt32LE(e + 16); const n = buf.readUInt16LE(e + 10);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(o + 10), size = buf.readUInt32LE(o + 20), nl = buf.readUInt16LE(o + 28), xl = buf.readUInt16LE(o + 30), cl = buf.readUInt16LE(o + 32), at = buf.readUInt32LE(o + 42);
    const name = buf.toString('utf8', o + 46, o + 46 + nl);
    if (name.endsWith('.onnx') && !name.startsWith('__MACOSX')) {
      const s = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(s, s + size);
      return method === 0 ? raw : inflateRawSync(raw);
    }
    o += 46 + nl + xl + cl;
  }
  throw new Error('no .onnx in the zip');
}

let total = 0;
await Promise.all(Object.entries(SOURCE).map(async ([id, url]) => {
  const a = ARTIFACTS[id]; if (!a) throw new Error('homr-web no longer lists ' + id);
  const name = a.urlPath.split('/').pop(), dest = path.join(OUT, a.urlPath);
  if (fs.existsSync(dest) && sha(fs.readFileSync(dest)) === a.sha256) { total += a.bytes; console.log('have  ', name); return; }
  const r = await fetch(url(name)); if (!r.ok) throw new Error(`${name}: ${r.status} from ${url(name)}`);
  let b = Buffer.from(await r.arrayBuffer()); if (url(name).endsWith('.zip')) b = unzipOne(b);
  if (sha(b) !== a.sha256) throw new Error(`${name}: the download does not match its published SHA-256, so it was not kept`);
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, b); total += a.bytes;
  console.log('fetched', name, (b.length / 1e6).toFixed(1), 'MB');
}));
console.log('models:', (total / 1e6).toFixed(0), 'MB in', path.relative(LENTO, OUT));
