'use strict';
/* Lento: shared pieces. Helpers, colours, the 88-key layout, key energies, song preparation. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fmt = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + String(s).padStart(2, '0'); };
const nowS = () => performance.now() / 1000;
const ease = (x) => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const num = (n) => n.toLocaleString('en-US');

const COL = { L: '#3CCAB0', R: '#F2A93B', Ld: '#2B9E89', Rd: '#C98628', Ll: '#7EDCCB', Rl: '#F7C978', ink: '#EFE7E0', ground: '#191817' };
const hexLin = (h) => { const n = parseInt(h.slice(1), 16); const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return [f(n >> 16), f((n >> 8) & 255), f(n & 255)]; };
function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The pitch range the score and the song strip draw (anything outside sits on the edge).
const PLO = 28, PHI = 100;
const pitchFrac = (p) => clamp((PHI - p) / (PHI - PLO), 0, 1);

/* ---------------------------------------------------------------- the keyboard */
const BLACK = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
function keyLayout(W) {
  const ww = W / 52, bw = ww * 0.6, keys = []; let wi = 0;
  const off = { 1: -0.12, 3: 0.12, 6: -0.15, 8: 0, 10: 0.15 };
  for (let p = 21; p <= 108; p++) {
    const pc = p % 12;
    if (BLACK.has(pc)) keys.push({ p, i: p - 21, black: true, x: wi * ww - bw / 2 + off[pc] * bw, w: bw });
    else { keys.push({ p, i: p - 21, black: false, x: wi * ww, w: ww }); wi++; }
  }
  return { keys, ww, bw };
}
function keyAtX(L, x, y, kbTop, blackLen) {
  if (y === undefined || y < kbTop + blackLen) for (const k of L.keys) if (k.black && x >= k.x && x < k.x + k.w) return k;
  const wi = clamp(Math.floor(x / L.ww), 0, 51); let c = 0;
  for (const k of L.keys) if (!k.black) { if (c === wi) return k; c++; }
  return L.keys[0];
}

/* Key energies shared by the swarm and the player: struck (decays), hand, held, next-to-play. */
const K = { e: new Float32Array(88), h: new Float32Array(88), held: new Float32Array(88), next: new Float32Array(88), packed: new Float32Array(352) };
function strike(k, amt, hand) { if (k < 0 || k > 87) return; K.e[k] = Math.max(K.e[k], amt); K.h[k] = hand; }
function packKeys(dt) {
  const d = Math.exp(-dt * 6.5);
  for (let k = 0; k < 88; k++) { K.e[k] *= d; const o = k * 4; K.packed[o] = K.e[k]; K.packed[o + 1] = K.h[k]; K.packed[o + 2] = K.held[k]; K.packed[o + 3] = K.next[k]; }
  return K.packed;
}

/* ---------------------------------------------------------------- songs */
function lowerBound(N, t) { let lo = 0, hi = N.length; while (lo < hi) { const m = (lo + hi) >> 1; if (N[m].s < t) lo = m + 1; else hi = m; } return lo; }

// A song from window.lento.song(), ready to play: hands split at middle C, and every note's real release
// (a note let go while the sustain pedal is down keeps sounding until the pedal comes up). A pianist changing pedal lets the
// new bass note go a moment before the pedal catches it, while its string still rings: measured on the demo's recording, notes
// let go up to 0.09 s before the pedal go on ringing, and later ones are silent.
const PEDAL_CATCH = 0.09;
function prepSong(raw) {
  const downs = []; let on = null;
  for (const e of raw.pedal || []) { if (e.v >= 64 && on === null) on = e.t; else if (e.v < 64 && on !== null) { downs.push([on, e.t]); on = null; } }
  const last = (raw.notes || []).reduce((m, n) => Math.max(m, n.e), 0);
  const dur = Math.max(raw.duration || 0, last);
  if (on !== null) downs.push([on, dur]);
  let di = 0;
  const notes = (raw.notes || []).map((n) => ({ p: n.p, s: n.s, e: Math.max(n.e, n.s + 0.03), v: n.v || 64, h: n.h === undefined ? (n.p < 60 ? 0 : 1) : n.h, k: n.p - 21, ids: n.ids, spans: n.spans }))
    .filter((n) => n.k >= 0 && n.k < 88).sort((a, b) => a.s - b.s || a.p - b.p);
  const byEnd = notes.map((n, i) => i).sort((a, b) => notes[a].e - notes[b].e);
  for (const i of byEnd) {
    const n = notes[i];
    while (di < downs.length && downs[di][1] <= n.e) di++;
    const d = downs[di];
    n.rel = d && n.e >= d[0] - PEDAL_CATCH && n.e < d[1] ? Math.min(d[1], n.e + 6) : n.e;
  }
  return { id: raw.id, title: raw.title || 'Untitled', artist: raw.artist || '', url: raw.url || null, mode: raw.mode || 'solo',
    audio: raw.audio || null, audioUrl: raw.audioUrl || null, dur, notes, pedal: downs, warp: raw.warp || null, raw };
}
const byline = (s) => s.artist || (s.url ? 'YouTube' : 'From a file');
