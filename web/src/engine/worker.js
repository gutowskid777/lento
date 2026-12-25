// Lento website: the engine, in a Web Worker so the page never stutters.
// Runs Transkun (graphics chip via WebGPU when there is one, otherwise every CPU core via threaded WebAssembly) and,
// for "Song with piano", Demucs first. Models are fetched once and kept in the browser's Cache Storage.
//   in:  { type: 'warm' } | { type: 'run', job, left, right, mode }
//   out: { type: 'ready', ep } | { type: 'progress', job, step, ... } | { type: 'done', job, notes, pedal, midi } | { type: 'error', job, message }
//   step 'loading' { pct }: first-time model download (Cache Storage serves every later visit).
// The three addresses below are this folder's own copies; web/build.mjs --live swaps in the CDN and Hugging Face.
import * as ort from '../vendor/ort/ort.webgpu.min.mjs';
import { transcribe } from './transkun.js';
import { separatePiano } from './separate-core.mjs';

ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; // ORT_BASE
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 16) : 1;

const MODELS = new URL('../models/', import.meta.url).href; // MODEL_BASE
const CACHE = 'lento-models-v1';
let ep = null;
const sessions = {};

async function pickEp() {
  if (ep) return ep;
  ep = 'wasm';
  try { if (navigator.gpu && (await navigator.gpu.requestAdapter())) ep = 'webgpu'; } catch { /* no GPU */ }
  return ep;
}

// Downloads in flight share one percent, so two models fetched together read as one bar.
const dl = { got: 0, total: 0, active: 0, last: -1, job: null };
function dlTick(job) {
  if (job) dl.job = job;
  const pct = dl.total ? Math.min(99, Math.floor((dl.got / dl.total) * 100)) : 0;
  if (pct !== dl.last) { dl.last = pct; self.postMessage({ type: 'progress', job: dl.job, step: 'loading', pct }); }
}

async function modelBytes(name, job) {
  const url = MODELS + name;
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch { /* no Cache Storage */ }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download ${name} (${res.status}).`);
  const size = +res.headers.get('content-length') || 0;
  let buf;
  if (size && res.body) {
    dl.total += size; dl.active++; buf = new Uint8Array(size);
    const reader = res.body.getReader();
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, at + value.length)); b.set(buf); buf = b; }
      buf.set(value, at); at += value.length; dl.got += value.length; dlTick(job);
    }
    if (at !== buf.length) buf = buf.slice(0, at);
    if (--dl.active === 0) { dl.got = 0; dl.total = 0; dl.last = -1; self.postMessage({ type: 'progress', job: dl.job, step: 'loading', pct: null }); }
  } else buf = new Uint8Array(await res.arrayBuffer());
  try { if (cache) await cache.put(url, new Response(buf.slice(0))); } catch { /* storage full: fine, just slower next time */ }
  return buf;
}

async function session(name, prefer, job) {
  const key = name + ':' + prefer;
  if (sessions[key]) return sessions[key];
  const bytes = await modelBytes(name, job);
  try {
    sessions[key] = await ort.InferenceSession.create(bytes, { executionProviders: [prefer] });
  } catch (e) {
    if (prefer === 'wasm') throw e;
    sessions[key] = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
  }
  return sessions[key];
}

const warm = async () => {
  const p = await pickEp();
  await Promise.all([session('transkun-forward.onnx', p), session('transkun-heads.onnx', 'wasm')]);
  return p;
};
let warming = null;

self.onmessage = async ({ data }) => {
  if (data.type === 'warm') {
    warming = warming || warm().catch((e) => { warming = null; throw e; });
    try { self.postMessage({ type: 'ready', ep: await warming }); } catch (e) { self.postMessage({ type: 'error', job: null, message: e.message }); }
    return;
  }
  if (data.type !== 'run') return;
  const { job, mode } = data;
  let { left, right } = data;
  const post = (m, t) => self.postMessage({ job, ...m }, t || []);
  try {
    dl.job = job;
    warming = warming || warm();
    const p = await warming;
    if (mode === 'song') {
      post({ type: 'progress', step: 'separating', sep: 0, of: 0 });
      const demucs = await session('htdemucs_6s.onnx', 'wasm', job); // WebAssembly: the WebGPU path for Demucs is not verified yet
      [left, right] = await separatePiano({ left, right }, { ort, session: demucs,
        onChunk: (sep, of) => post({ type: 'progress', step: 'separating', sep, of }) });
    }
    post({ type: 'progress', step: 'writing', seg: 0, of: 0, notes: [] });
    const forward = await session('transkun-forward.onnx', p), heads = await session('transkun-heads.onnx', 'wasm');
    const out = await transcribe({ left, right }, { ort, forward, heads,
      onSegment: (seg, of, notes) => post({ type: 'progress', step: 'writing', seg, of, notes }) });
    post({ type: 'done', notes: out.notes, pedal: out.pedal, midi: out.midi }, [out.midi.buffer]);
  } catch (e) {
    post({ type: 'error', message: e.message || String(e) });
  }
};
