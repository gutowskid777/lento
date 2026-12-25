// Lento web engine: piano transcription in the browser.
// The neural network (Transkun V2, Yujia Yan and Zhiyao Duan) runs in onnxruntime-web (WebGPU when available).
// Everything around it is a line-by-line JavaScript port of Neothesia's Rust port (neothesia-ai/src/transkun.rs and
// midi.rs, github.com/PolyMeilex/Neothesia, GPL-3): frame making, the semi-CRF Viterbi decode, the interval heads,
// chunk merging and overlap resolution. f32 rounding is kept where the Rust code works in f32, so results match.
//
// transcribe({ left, right }, { ort, forward, heads, onSegment }) -> { notes: [{p,s,e,v}], pedal: [{t,v}], midi: Uint8Array }
//   left/right: Float32Array at 44.1 kHz. forward/heads: ort.InferenceSession for transkun-forward.onnx / transkun-heads.onnx.
//   onSegment(seg, of, newNotes): after each 16 s chunk, with the notes that chunk added.

const SR = 44100, HOP = 1024, WIN = 4096, SEG_S = 16, HOP_S = 8, NT = 90; // 2 pedals + 88 keys
const f32 = Math.fround;

function eventPitchOrPedal(kind) { return kind < 2 ? { pedal: kind === 0 ? 64 : 67 } : { pitch: kind - 2 + 21 }; }
function sortKey(kind) { return kind < 2 ? -(kind === 0 ? 64 : 67) : kind - 2 + 21; }
function sortEvents(ev) { ev.sort((a, b) => (a.start - b.start) || (a.end - b.end) || (sortKey(a.kind) - sortKey(b.kind))); }

function makeFrames(x, i, j, segmentSize) {
  const nFrame = Math.ceil(segmentSize / HOP) + 1, lPad = WIN / 2;
  const out = new Float32Array(2 * nFrame * WIN), len = j - i;
  for (let ch = 0; ch < 2; ch++) {
    const c = x[ch];
    for (let f = 0; f < nFrame; f++) {
      const base = (ch * nFrame + f) * WIN, s0 = f * HOP - lPad;
      for (let t = 0; t < WIN; t++) { const idx = s0 + t; if (idx >= 0 && idx < len) out[base + t] = c[i + idx]; }
    }
  }
  return { data: out, nFrame };
}

// score for one event type p: [T_end][T_begin] at data[off + end*T + begin]
function viterbiBackward(score, off, T, forcedStart) {
  const diag = i => score[off + i * T + i];
  const q = new Float32Array(T), ptr = new Int32Array(Math.max(0, T - 1)).fill(-1);
  q[T - 1] = Math.max(diag(T - 1), 0);
  for (let i = 1; i < T; i++) {
    const pos = T - i - 1;
    let best = q[pos + 1], sel = -1;
    for (let end = pos + 1; end < T; end++) {
      const v = f32(q[end] + score[off + end * T + pos]);
      if (v > best) { best = v; sel = end - pos - 1; }
    }
    ptr[i - 1] = sel;
    q[pos] = best + Math.max(diag(pos), 0);
  }
  const result = [];
  let j = forcedStart;
  while (j + 1 < T) {
    const sel = ptr[T - j - 2];
    if (diag(j) > 0) result.push([j, j]);
    if (sel < 0) j += 1; else { const k = sel + j + 1; result.push([j, k]); j = k; }
  }
  if (diag(T - 1) > 0) result.push([T - 1, T - 1]);
  return result;
}

function refinedOfValue(logit) {
  const p = f32(1 / (1 + Math.exp(-logit)));
  let mean;
  if (p <= 0.499 || p > 0.501) mean = p / (2 * p - 1) + 1 / (Math.log1p(-p) - Math.log(p));
  else { const x = p - 0.5; mean = 0.5 + (1 / 3 + 16 / 45 * x * x) * x; }
  return Math.min(0.5, Math.max(-0.5, (mean - 0.5) / 0.99));
}

async function transcribeFrames(ort, forward, heads, frames, nFrame, forcedStart, lastFrameIdx) {
  const r = await forward.run({ frames: new ort.Tensor('float32', frames, [1, 2, nFrame, WIN]) });
  const score = r.score.data, ctx = r.ctx.data;
  const T = r.score.dims[1], D = r.ctx.dims[2];
  const paths = [];
  for (let p = 0; p < NT; p++) paths.push(viterbiBackward(score, p * T * T, T, forcedStart[p]));
  const nIntervals = paths.reduce((a, b) => a + b.length, 0);
  if (nIntervals === 0) return { events: [], lastP: new Array(NT).fill(0) };

  const attr = new Float32Array(nIntervals * 3 * D);
  let row = 0;
  for (let p = 0; p < NT; p++) for (const [b, e] of paths[p]) {
    const ao = (p * T + b) * D, bo = (p * T + e) * D, o = row * 3 * D;
    for (let k = 0; k < D; k++) { const a = ctx[ao + k], c = ctx[bo + k]; attr[o + k] = a; attr[o + D + k] = c; attr[o + 2 * D + k] = f32(a * c); }
    row++;
  }
  const h = await heads.run({ attr: new ort.Tensor('float32', attr, [nIntervals, 3 * D]) });
  const vel = h.velocity.data, of = h.of.data, VD = h.velocity.dims[1];
  const frameDur = HOP / SR;
  const events = [], lastP = [];
  row = 0;
  for (let kind = 0; kind < NT; kind++) {
    let lastEnd = 0, curLastP = 0;
    for (const [begin, end] of paths[kind]) {
      let vb = 0; for (let k = 1; k < VD; k++) if (vel[row * VD + k] > vel[row * VD + vb]) vb = k;
      const o = row * 4;
      const onsetShift = refinedOfValue(of[o]), offsetShift = refinedOfValue(of[o + 1]);
      const hasOnset = begin > 0 || of[o + 2] > 0, hasOffset = end < lastFrameIdx || of[o + 3] > 0;
      const start = Math.max((begin + onsetShift) * frameDur, lastEnd);
      const endTime = Math.max((end + offsetShift) * frameDur, start + 1e-8);
      lastEnd = endTime;
      events.push({ kind, start, end: endTime, velocity: vb, hasOnset, hasOffset });
      if (hasOffset) curLastP = end;
      row++;
    }
    lastP.push(curLastP);
  }
  sortEvents(events);
  return { events, lastP };
}

function resolveOverlapping(events) {
  sortEvents(events);
  const last = new Array(NT).fill(-1);
  for (let i = 0; i < events.length; i++) {
    const k = events[i].kind, prev = last[k];
    if (prev >= 0 && events[prev].end > events[i].start) events[prev].end = events[i].start;
    last[k] = i;
  }
  sortEvents(events);
  return events.filter(e => e.start < e.end);
}

export async function transcribe({ left, right }, { ort, forward, heads, onSegment = () => {} }) {
  const padBegin = SEG_S - HOP_S, pad = Math.ceil(padBegin * SR);
  const n0 = left.length, x = [new Float32Array(n0 + 2 * pad), new Float32Array(n0 + 2 * pad)];
  x[0].set(left, pad); x[1].set(right || left, pad);
  // Exact digital silence makes the model's log-spectrogram hit log(0) = -inf in onnxruntime (rten tolerates it).
  // An inaudible dither (1e-7, far below 16-bit resolution of 3e-5) keeps every frame finite; notes are unchanged.
  let seed = 12345;
  for (const c of x) for (let k = 0; k < c.length; k++) { seed = (seed * 1664525 + 1013904223) >>> 0; c[k] += (seed / 4294967296 - 0.5) * 2e-7; }
  const nSample = x[0].length;
  let startPos = new Array(NT).fill(Math.floor(padBegin * SR / HOP));
  const stepSize = Math.ceil(HOP_S * SR / HOP) * HOP, segmentSize = Math.ceil(SEG_S * SR);
  const lastFrameIdx = Math.round(segmentSize / HOP), stepFrames = Math.floor(stepSize / HOP);
  const byType = Array.from({ length: NT }, () => []);
  const nSegments = Math.ceil(nSample / stepSize);

  for (let seg = 0, i = 0; i < nSample; i += stepSize, seg++) {
    const j = Math.min(i + segmentSize, nSample), beginTime = i / SR - padBegin;
    const { data, nFrame } = makeFrames(x, i, j, segmentSize);
    const { events, lastP } = await transcribeFrames(ort, forward, heads, data, nFrame, startPos, lastFrameIdx);
    startPos = lastP.map(k => Math.max(0, k - stepFrames));
    const fresh = [];
    for (const e of events) {
      e.start = Math.max(e.start + beginTime, 0); e.end = Math.max(e.end + beginTime, e.start);
      const list = byType[e.kind], lastE = list[list.length - 1];
      if (lastE && e.start < lastE.end) {
        if (e.hasOnset) list[list.length - 1] = e;
        else { lastE.hasOffset = e.hasOffset; lastE.end = Math.max(e.end, lastE.end); }
        continue;
      }
      if (e.hasOnset) {
        if (e.kind >= 2) fresh.push({ p: e.kind - 2 + 21, s: +e.start.toFixed(3), e: +e.end.toFixed(3), v: Math.max(1, e.velocity) });
        list.push(e);
      }
    }
    onSegment(seg + 1, nSegments, fresh);
  }
  for (const list of byType) if (list.length) list[list.length - 1].hasOffset = true;
  const events = resolveOverlapping(byType.flat().filter(e => e.hasOffset));

  const notes = [], ccs = [];
  for (const e of events) {
    if (e.kind >= 2) notes.push({ pitch: e.kind - 2 + 21, start: e.start, end: e.end, velocity: Math.max(1, e.velocity) });
    else { const cc = e.kind === 0 ? 64 : 67; ccs.push({ controller: cc, value: e.velocity, time: e.start }, { controller: cc, value: 0, time: e.end }); }
  }
  return {
    notes: notes.map(n => ({ p: n.pitch, s: +n.start.toFixed(3), e: +n.end.toFixed(3), v: n.velocity }))
      .sort((a, b) => a.s - b.s || a.p - b.p),
    pedal: ccs.filter(c => c.controller === 64).map(c => ({ t: +c.time.toFixed(3), v: c.value })).sort((a, b) => a.t - b.t),
    midi: writeMidi(notes, ccs),
  };
}

// Port of midi.rs create_midi_file: format 1, 384 ticks per beat at 120 bpm (2 beats per second).
export function writeMidi(notes, ccs) {
  const tpb = 384, ticks = t => Math.max(0, Math.round(t * tpb * 2));
  const roll = [];
  for (const n of notes) { roll.push([ticks(n.end), 0, [0x80, n.pitch, 0]]); roll.push([ticks(n.start), 1, [0x90, n.pitch, n.velocity]]); }
  for (const c of ccs) roll.push([ticks(c.time), 1, [0xb0, c.controller, c.value]]);
  roll.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const vlq = v => { const b = [v & 0x7f]; while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80); return b; };
  const track = events => { const body = events.flat(); return [0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body]; };
  const u32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const t0 = [[...vlq(0), 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20], [...vlq(0), 0xff, 0x58, 0x04, 4, 2, 24, 8], [...vlq(1), 0xff, 0x2f, 0x00]];
  let prev = 0; const t1 = [];
  for (const [tk, , msg] of roll) { t1.push([...vlq(tk - prev), ...msg]); prev = tk; }
  t1.push([...vlq(1), 0xff, 0x2f, 0x00]);
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 2, (tpb >> 8) & 255, tpb & 255];
  return new Uint8Array([...header, ...track(t0), ...track(t1)]);
}
