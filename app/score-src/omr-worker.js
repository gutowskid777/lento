// Lento's sheet-music reader. Runs in its own worker so the page never stutters while it reads.
// homr (Christian Liebhardt, AGPL-3) does the seeing: it finds the staves and turns each one into symbols. This worker
// drives homr's stages itself, through the homr-web port, instead of calling its one-shot function, because that one
// throws away the two things a review screen needs: how sure the model was of each symbol, and where on the page it is.
// Nothing here talks to the network except to load the model files from Lento's own folder (or its own site).
import { Tensor } from 'onnxruntime-web';
import {
  loadOpenCv, decodePage, startRuntime, browserCache, ModelStore, preprocessPage, segmentPage, DEFAULT_SEGNET_BATCH,
  createInputPredictions, detectStaffsInImage, ensureSameNumberOfStaffs, staffRegions, prepareStaffImageAndPageX,
  encodeCanvas, canvasXToPage, symbolsOfKind, readFloat32, tokenAt, tokenIndex, RapidOcr,
  DECODER_CACHE_IN, DECODER_CACHE_OUT, MAX_SEQ_LEN, DetectionError,
} from 'homr-web/internal';
import { strips, inkOf, hairpins, lettering } from './marks.js';

// When a photo has a table around the paper, homr cuts the paper out first; this maps its answer back onto the photo.
const pageCrop = (paper, page) => paper === null ? { x0: 0, x1: 1, y0: 0, y1: 1 }
  : { x0: paper.x / page.width, x1: (paper.x + paper.width) / page.width, y0: paper.y / page.height, y1: (paper.y + paper.height) / page.height };
let engine = null, cancelled = new Set();
const post = (m, t) => self.postMessage(m, t || []);

async function init({ models, wasm, prefer }) {
  const runtime = await startRuntime({ maxBackend: prefer || 'webgpu', wasmPaths: wasm });
  const cv = await loadOpenCv();
  // The Mac app reads its models straight from disk; only the website keeps a browser copy.
  const none = { kind: 'none', read: async () => undefined, write: async () => {}, drop: async () => {} };
  let cache = none;
  if (/^https?:/.test(models)) { try { cache = await browserCache(); } catch { /* private window: load again next time */ } }
  const store = new ModelStore({ baseUrl: models, runtime, cache, onEvent: (e) => {
    if (e.kind === 'download') post({ type: 'model', artifact: e.artifact, received: e.received });
  } });
  engine = { cv, store, runtime, open: async (role, batch) => { await store.prefetch([role]); return store.open(role, batch === undefined ? {} : { batch }); } };
  return { backend: runtime.backend, threads: runtime.numThreads, reason: runtime.reason };
}

/* ---------- the decoder, one symbol at a time, keeping its doubts ---------- */
const EOS = tokenIndex('rhythm', 'EOS'), BOS = tokenIndex('rhythm', 'BOS');
const FED = [['rhythm', 'rhythms'], ['pitch', 'pitchs'], ['lift', 'lifts'], ['articulation', 'articulations'], ['slur', 'slurs']];
// The winner, its share of the total, and the runner-up.
function pick(logits) {
  let a = 0, b = -1, mx = -Infinity;
  for (let i = 0; i < logits.length; i++) if (logits[i] > mx) { mx = logits[i]; a = i; }
  let sum = 0, second = -Infinity;
  for (let i = 0; i < logits.length; i++) { sum += Math.exp(logits[i] - mx); if (i !== a && logits[i] > second) { second = logits[i]; b = i; } }
  return { id: a, p: 1 / sum, alt: b, q: Math.exp(second - mx) / sum };
}
async function decodeStaff(decoder, context, job) {
  const ids = { rhythm: BigInt64Array.of(BigInt(BOS)), pitch: new BigInt64Array(1), lift: new BigInt64Array(1), articulation: new BigInt64Array(1), slur: new BigInt64Array(1) };
  const cacheLen = new BigInt64Array(1), feeds = {};
  for (const [head, input] of FED) feeds[input] = new Tensor('int64', ids[head], [1, 1]);
  feeds.cache_len = new Tensor('int64', cacheLen, [1]); feeds.context = context;
  const reduced = new Tensor('float32', context.data.slice(0, 512), [1, 1, 512]);
  for (const n of DECODER_CACHE_IN) feeds[n] = new Tensor('float32', new Float32Array(0), [1, 8, 0, 64]);
  const out = [];
  try {
    for (let step = 0; step < MAX_SEQ_LEN; step++) {
      if (cancelled.has(job)) throw new Error('cancelled');
      cacheLen[0] = BigInt(step);
      const o = await decoder.session.run(feeds);
      DECODER_CACHE_IN.forEach((n, i) => { feeds[n].dispose(); feeds[n] = o[DECODER_CACHE_OUT[i]]; });
      if (step === 0) feeds.context = reduced;
      const h = {};
      for (const [head, name] of [['rhythm', 'out_rhythms'], ['pitch', 'out_pitchs'], ['lift', 'out_lifts'], ['position', 'out_positions'], ['articulation', 'out_articulations'], ['slur', 'out_slurs']]) h[head] = pick(await readFloat32(o[name]));
      const at = await readFloat32(o.attention);
      if (h.rhythm.id === EOS) break;
      for (const [head] of FED) ids[head][0] = BigInt(h[head].id);
      const t = (head) => tokenAt(head, h[head].id), r3 = (x) => Math.round(x * 1000) / 1000;
      out.push({ r: t('rhythm'), p: t('pitch'), l: t('lift'), a: t('articulation'), s: t('slur'), at: t('position'),
        cr: r3(h.rhythm.p), cp: r3(h.pitch.p), cl: r3(h.lift.p), ca: r3(h.position.p), ax: at[0],
        altR: h.rhythm.q > 0.12 ? tokenAt('rhythm', h.rhythm.alt) : undefined, altP: h.pitch.q > 0.12 ? tokenAt('pitch', h.pitch.alt) : undefined });
    }
  } finally { for (const n of DECODER_CACHE_IN) feeds[n]?.dispose(); }
  return out;
}

// A notehead's height against the staff spacing: about 1 for a full note, clearly less for a grace note.
function headSize(box, unit) { const h = box.kind === 'axis' ? box.y2 - box.y1 : box.rect ? Math.min(box.rect.w, box.rect.h) : NaN; return Number.isFinite(h) ? Math.round(h / unit * 100) / 100 : undefined; }

/* ---------- one page ---------- */
// Find the staves in an image and read each one. All positions come back as fractions of the image given.
async function scan(image, id, say) {
  const { cv } = engine, alive = () => { if (cancelled.has(id)) throw new Error('cancelled'); };
  say('look', 0, 1);
  const { paper, preprocessed, resized } = await preprocessPage(image, cv);
  const segnet = await engine.open('segnet', DEFAULT_SEGNET_BATCH); alive();
  const { masks } = await segmentPage(segnet, preprocessed, { batch: DEFAULT_SEGNET_BATCH, onProgress: (d, n) => say('look', d, n) }); alive();
  const found = detectStaffsInImage(cv, createInputPredictions(resized, preprocessed, masks));
  const work = found.preprocessed, crop = pageCrop(paper, image);
  const X = (x) => crop.x0 + (x / work.width) * (crop.x1 - crop.x0), Y = (y) => crop.y0 + (y / work.height) * (crop.y1 - crop.y0);
  const encoder = await engine.open('encoder'), decoder = await engine.open('decoder'); alive();
  const systems = ensureSameNumberOfStaffs(found.multiStaffs, work.height), regions = staffRegions(systems);
  const total = systems.reduce((n, s) => n + s.staffs.length, 0), staves = [];
  let done = 0; say('read', 0, total);
  for (const [si, system] of systems.entries()) for (const [vi, staff] of system.staffs.entries()) {
    alive();
    const { canvas, toPageX } = prepareStaffImageAndPageX(cv, staff, work, regions);
    const context = await encodeCanvas(encoder, decoder, canvas.image);
    let symbols;
    try { symbols = await decodeStaff(decoder, context, id); } finally { context.dispose(); }
    if (!staff.isGrandstaff) symbols = symbols.filter((s) => s.at !== 'lower');
    for (const s of symbols) { s.x = Number.isFinite(s.ax) ? X(canvasXToPage(toPageX, s.ax)) : null; delete s.ax; }
    const every = Math.max(1, Math.floor(staff.grid.length / 40));
    staves.push({
      system: si, voice: vi, grand: staff.isGrandstaff, unit: staff.averageUnitSize / work.height * (crop.y1 - crop.y0),
      box: { x0: X(staff.minX), x1: X(staff.maxX), y0: Y(staff.minY), y1: Y(staff.maxY) },
      grid: staff.grid.filter((_, i) => i % every === 0 || i === staff.grid.length - 1).map((g) => ({ x: X(g.x), y: g.y.map(Y) })),
      heads: symbolsOfKind(staff.symbols, 'note').map((n) => ({ x: X(n.center.x), y: Y(n.center.y), s: headSize(n.box, staff.averageUnitSize) })),
      bars: symbolsOfKind(staff.symbols, 'barLine').map((b) => X(b.center.x)),
      symbols,
    });
    say('read', ++done, total);
  }
  return { crop, staves };
}
async function readPage({ id, page, text, words }) {   // words: the page's own text, when it is a PDF that has some
  const t0 = performance.now(), say = (stage, done, total) => post({ type: 'progress', id, stage, done, total });
  const image = await decodePage(page), first = await scan(image, id, say); let { staves } = first;
  // Second look. When most lines on a page are two staves joined by a brace and one line is not, a staff was overlooked:
  // cut that strip out of the page and read it on its own.
  const systems = [...new Set(staves.map((s) => s.system))].map((n) => staves.filter((s) => s.system === n)), full = systems.filter((g) => g.some((s) => s.grand));
  if (full.length && full.length < systems.length) {
    const tall = Math.max(...full.map((g) => Math.max(...g.map((s) => s.box.y1)) - Math.min(...g.map((s) => s.box.y0))));
    for (const [i, g] of systems.entries()) {
      if (full.includes(g) || g.length !== 1) continue;
      const up = systems[i - 1], down = systems[i + 1], y0 = Math.min(...g.map((s) => s.box.y0)), y1 = Math.max(...g.map((s) => s.box.y1));
      const top = Math.max(up ? Math.max(...up.map((s) => s.box.y1)) : 0, y0 - tall * 1.6), bottom = Math.min(down ? Math.min(...down.map((s) => s.box.y0)) : 1, y1 + tall * 1.6), r0 = Math.floor(top * image.height), rows = Math.ceil(bottom * image.height) - r0;
      if (rows < 40) continue;
      try {
        const again = await scan(cutRows(image, r0, rows), id, () => say('again', i, systems.length)), Y = (y) => (r0 + y * rows) / image.height, got = again.staves.filter((s) => s.grand);
        if (got.length !== 1 || got[0].symbols.length <= g[0].symbols.length) continue;
        const s = got[0]; s.system = g[0].system; s.voice = 0; s.second = true; s.unit *= rows / image.height; s.box = { ...s.box, y0: Y(s.box.y0), y1: Y(s.box.y1) }; s.grid.forEach((q) => { q.y = q.y.map(Y); }); s.heads.forEach((h) => { h.y = Y(h.y); });
        staves = staves.filter((x) => !g.includes(x)).concat(s);
      } catch (e) { if (/cancelled/.test(e.message)) throw e; }
    }
    staves.sort((p, q) => p.system - q.system || p.voice - q.voice);
  }
  let texts = [], hairs = [], letters = [];
  const ocrOpen = async () => new RapidOcr(engine.cv, { detect: await engine.open('ocrDetect'), classify: await engine.open('ocrClassify'), recognize: await engine.open('ocrRecognize') });
  if (staves.length) try {
    say('marks', 0, 1); const list = strips(staves), ink = inkOf(image); hairs = list.flatMap((q) => hairpins(ink, q)); letters = [...(words || []), ...await lettering(await ocrOpen(), image, list, cutRows)];
  } catch (e) { console.warn('Lento: the dynamics were not read.', e && e.message); }
  if (text) {   // the title and composer, from the band above the first staff
    try {
      say('text', 0, 1);
      const ocr = await ocrOpen();
      const top = Math.min(...staves.map((s) => s.box.y0)), h = Math.max(24, Math.floor(top * image.height));
      const read = await ocr.read(cutRows(image, 0, h), 0.5);
      texts = read.map((t) => normaliseText(t, image.width, image.height)).filter(Boolean);
    } catch (e) { console.warn('Lento: the heading was not read.', e && e.message); }
  }
  return { id, width: image.width, height: image.height, crop: first.crop, staves, texts, hairs, letters, ms: Math.round(performance.now() - t0) };
}
function cutRows(image, from, rows) {   // the image is interleaved, whatever its channel count
  const w = image.width * (image.data.length / (image.width * image.height));
  return { ...image, height: rows, data: image.data.slice(from * w, (from + rows) * w) };
}
function normaliseText(t, W, H) {
  const pts = t.box || t.points || t.quad; const s = (t.text || '').trim(); if (!s) return null;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  if (Array.isArray(pts)) for (const p of pts) { const x = p.x ?? p[0], y = p.y ?? p[1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  else if (pts) { x0 = pts.x0 ?? pts.x; y0 = pts.y0 ?? pts.y; x1 = pts.x1 ?? x0 + pts.width; y1 = pts.y1 ?? y0 + pts.height; }
  else if (t.x0 !== undefined) ({ x0, y0, x1, y1 } = t);
  return { text: s, score: t.score ?? 1, x0: x0 / W, y0: y0 / H, x1: x1 / W, y1: y1 / H };
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.type === 'cancel') { cancelled.add(data.id); return; }
  queue = queue.then(async () => {
    try {
      if (data.type === 'init') post({ type: 'ready', ...(await init(data)) });
      else if (data.type === 'page') post({ type: 'page', result: await readPage(data) });
      else if (data.type === 'close') { await engine?.store.close(); post({ type: 'closed' }); }
    } catch (e) {
      const code = e instanceof DetectionError ? (['no-noteheads', 'no-staffs'].includes(e.code) ? 'not_music' : 'engine') : /cancelled/.test(e?.message) ? 'cancelled' : 'engine';
      post({ type: 'error', id: data.id, code, message: String((e && e.message) || e) });
    }
  });
};
