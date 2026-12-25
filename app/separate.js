// Lento: pull the piano out of a full song, as its own process (Electron in Node mode, ELECTRON_RUN_AS_NODE=1),
// so the window never freezes.   separate.js <in.wav> <out-piano.wav> <htdemucs_6s.onnx>
// The work itself lives in separate-core.mjs (shared with the website). Prints one JSON line per chunk: {"sep": i, "of": n}.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
// onnxruntime-web (WebAssembly): the native onnxruntime-node addon crashes under Electron's V8 sandbox.
const ort = require('onnxruntime-web');
ort.env.wasm.numThreads = require('os').cpus().length;
const SR = 44100;

// ---------- WAV in/out (16-bit PCM, what Lento writes) ----------
function readWav(path) {
  const b = fs.readFileSync(path);
  let o = 12, fmt = null, data = null;
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === 'data') data = b.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data || fmt.bits !== 16 || fmt.sr !== SR) throw new Error('expected 16-bit 44.1 kHz WAV');
  const n = data.length / 2 / fmt.ch, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = data.readInt16LE((i * fmt.ch) * 2) / 32768;
    R[i] = data.readInt16LE((i * fmt.ch + (fmt.ch > 1 ? 1 : 0)) * 2) / 32768;
  }
  return [L, R];
}

function writeWav(path, [L, R]) {
  const n = L.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  const clip = v => Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
  for (let i = 0; i < n; i++) { b.writeInt16LE(clip(L[i]), 44 + i * 4); b.writeInt16LE(clip(R[i]), 46 + i * 4); }
  fs.writeFileSync(path, b);
}

async function main() {
  const [inPath, outPath, modelPath] = process.argv.slice(2);
  const { separatePiano } = await import(pathToFileURL(path.join(__dirname, 'separate-core.mjs')).href);
  const [left, right] = readWav(inPath);
  const session = await ort.InferenceSession.create(fs.readFileSync(modelPath), { executionProviders: ['wasm'] });
  const out = await separatePiano({ left, right }, { ort, session,
    onChunk: (i, of) => process.stdout.write(JSON.stringify({ sep: i, of }) + '\n') });
  writeWav(outPath, out);
}

main().then(() => process.exit(0)).catch(e => { console.error(e.stack || e.message); process.exit(1); });
