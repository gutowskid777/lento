// Where is the beat in a real performance? No DOM: runs in a worker in the app and in Node for the tests.
// Idea: a run of beats is good when (1) neighbouring beats are about equally far apart, and (2) the notes between two beats
// sit at simple fractions of the way: halves, thirds, quarters. The best run of beats over the whole piece is found by
// dynamic programming, so one strange moment cannot throw off the rest.
const PIP = 0.02;
export const DEFAULTS = { sigma: 0.0582, sigmaP: 0.0669, beat: 1.07, empty: 0.971, tempo: 25.9, center: 0.845, spread: 0.644, prior: 0.912, bonus: 1.68, cap: 6.22, free: 5.2, div: { 1: 0.0, 2: 0.191, 3: 1.03, 4: 1.29, 6: 3.46, 8: 0.874 } };   // tuned on half of the test pieces, checked on the other half

// Notes struck together, as single events with a weight: loud, low, long and thick events feel like beats.
export function events(notes, join = 0.045) {
  const ev = []; let cur = null;
  for (const [i, n] of notes.entries()) { if (cur && n.s - cur.last <= join && n.s - cur.s <= join * 2.2) { cur.n.push(i); cur.last = n.s; } else ev.push(cur = { s: n.s, last: n.s, n: [i] }); }
  const vs = notes.map((n) => n.v).sort((a, b) => a - b), mid = vs[vs.length >> 1] || 64;
  ev.forEach((e, k) => { const ns = e.n.map((i) => notes[i]); let w = 0, t = 0; for (const n of ns) { const g = Math.pow(n.v / 127, 2) + 0.02; t += n.s * g; w += g; } e.t = t / w;
    const low = Math.min(...ns.map((n) => n.p)), gap = k + 1 < ev.length ? ev[k + 1].s - e.s : 1, dur = Math.max(...ns.map((n) => n.e - n.s));
    const near = []; for (let j = Math.max(0, k - 6); j < Math.min(ev.length, k + 7); j++) near.push(Math.min(...ev[j].n.map((i) => notes[i].p))); const lowest = Math.min(...near);
    e.low = low; e.v = Math.max(...ns.map((n) => n.v));
    e.w = 0.35 * Math.min(1.6, e.v / mid) + 0.18 * Math.min(4, ns.length) + 0.5 * Math.min(1, gap / 0.6) + 0.35 * Math.min(1, dur / 0.8) + (low <= lowest + 2 ? 0.45 : 0); });
  return ev;
}

export function trackBeats(notes, opt = {}) {
  const o = { ...DEFAULTS, ...opt, div: { ...DEFAULTS.div, ...(opt.div || {}) } }, ev = events(notes); if (ev.length < 4) return null;
  const t0 = ev[0].t - 1.2, T = Math.ceil((ev[ev.length - 1].t + 1.2 - t0) / PIP) + 1, pMin = Math.round(0.26 / PIP), pMax = Math.round(1.7 / PIP), P = pMax - pMin + 1;
  // first event at or after each pip
  const first = new Int32Array(T + pMax + 2); { let k = 0; for (let i = 0; i < first.length; i++) { while (k < ev.length && ev[k].t < t0 + i * PIP) k++; first[i] = k; } }
  const meanW = ev.reduce((s, e) => s + e.w, 0) / ev.length, divs = Object.entries(o.div).map(([d, c]) => [+d, c]);
  const prior = new Float32Array(P), logp = new Float32Array(P); for (let j = 0; j < P; j++) { const p = (pMin + j) * PIP; logp[j] = Math.log(p); prior[j] = o.prior * Math.pow(Math.log(p / o.center) / o.spread, 2) / 2; }
  const best = new Float32Array(T * P).fill(1e9), from = new Int16Array(T * P).fill(-1), dv = new Uint8Array(T * P);
  const jumps = []; for (let j = 0; j < P; j++) { const l = []; for (let q = 0; q < P; q++) { const d = Math.abs(logp[j] - logp[q]); if (d < 0.32) l.push([q, o.tempo * d * d * (d > 0.12 ? 0.8 : 1)]); } jumps.push(l); }
  // cost of the stretch between beats a and b (pips): how well do its notes sit on a simple grid?
  const cap = o.cap, look = Math.max(1, Math.round(0.07 / PIP));
  const stretch = (a, b, j) => {
    const ta = t0 + a * PIP, p = (b - a) * PIP, s2 = 2 * Math.pow(o.sigma + o.sigmaP * p, 2) , i0 = first[Math.max(0, a - look)], end = t0 + b * PIP; let bestC = o.free, bestD = 0, on = 0;   // 0 = free: a run or cadenza that follows no grid
    let n = 0; for (let k = i0; k < ev.length && ev[k].t < end; k++) { const off = ev[k].t - ta; if (end - ev[k].t < 0.07 && end - ev[k].t < p * 0.18) break; if (off < -Math.min(0.07, p * 0.18)) continue; n++; if (Math.abs(off) < Math.min(0.09, p * 0.2)) on = Math.max(on, ev[k].w * Math.exp(-off * off / (2 * 0.035 * 0.035))); }
    for (const [D, c0] of divs) { let c = c0 + (D >= 6 && p < 0.45 ? 1 : 0); if (c >= bestC) continue; if (n) for (let k = i0; k < ev.length && ev[k].t < end; k++) { const off = ev[k].t - ta; if (end - ev[k].t < 0.07 && end - ev[k].t < p * 0.18) break; if (off < -Math.min(0.07, p * 0.18)) continue; const g = p / D, r = Math.round(off / g), d = off - r * g; c += Math.min(cap, d * d / s2) ; if (c >= bestC) break; } if (c < bestC) { bestC = c; bestD = D; } }
    dv[b * P + j] = bestD;
    return bestC + o.beat + (on ? -o.bonus * on / meanW : o.empty) + prior[j];
  };
  for (let i = 0; i < T; i++) for (let j = 0; j < P; j++) {
    const a = i - pMin - j; if (a < 0) continue; const at = i * P + j, pa = a * P;
    let b = 1e9, q0 = -1; if (t0 + a * PIP < ev[0].t + 0.5) { b = 0.3 * (first[a]); q0 = -2; }   // the first beat
    if (a >= pMin) for (const [q, c] of jumps[j]) { const v = best[pa + q] + c; if (v < b) { b = v; q0 = q; } }
    if (b < 1e8) { best[at] = b + stretch(a, i, j); from[at] = q0; }
  }
  let end = -1, e0 = 1e9; for (let i = first.length ? Math.max(0, T - Math.round(1.9 / PIP)) : 0; i < T; i++) for (let j = 0; j < P; j++) { const t = t0 + i * PIP; if (t < ev[ev.length - 1].t + 0.05) continue; const v = best[i * P + j]; if (v < e0) { e0 = v; end = i * P + j; } }
  if (end < 0) return null;
  const beats = [], grid = []; for (let s = end; s >= 0;) { const i = Math.floor(s / P), j = s % P; beats.push(t0 + i * PIP); grid.push(dv[s]); const a = i - pMin - j, q = from[s]; if (q < 0) { beats.push(t0 + a * PIP); break; } s = a * P + q; }
  beats.reverse(); grid.reverse();
  // move each beat onto the notes that define it
  const snapped = beats.map((t) => { let w = 0, s = 0; for (let k = Math.max(0, first[Math.max(0, Math.round((t - t0) / PIP) - 4)] - 1); k < ev.length && ev[k].t < t + 0.08; k++) { const d = Math.abs(ev[k].t - t); if (d < 0.07) { const g = ev[k].w * Math.exp(-d * d / 0.0018); w += g; s += g * ev[k].t; } } return w > 0.15 ? s / w : t; });
  for (let i = 1; i < snapped.length; i++) if (snapped[i] <= snapped[i - 1] + 0.1) snapped[i] = beats[i];
  return { ...faster(snapped, grid, ev), ev, cost: e0 / beats.length };
}

// Heard at half speed? Nobody writes a beat slower than about 43 a minute, and a slow beat full of thirty-second notes is really two
// beats. Then every beat is cut in two, at the note nearest its middle.
function faster(beats, grid, ev) {
  const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b), mid = gaps[gaps.length >> 1]; if (!(mid > 1.1)) return { beats, grid };
  let odd = 0, all = 0, k = 0; for (const e of ev) { while (k + 2 < beats.length && e.t >= beats[k + 1] - 0.03) k++; const x = (e.t - beats[k]) / (beats[k + 1] - beats[k]) * 8; all++; if (grid[k] === 8 && Math.round(x) % 2) odd++; }
  if (mid < 1.4 && odd / all < 0.15) return { beats, grid };
  const b = [beats[0]], g = []; for (let i = 0; i + 1 < beats.length; i++) { const m = (beats[i] + beats[i + 1]) / 2, r = (beats[i + 1] - beats[i]) * 0.07; let near = null; for (const e of ev) { if (e.t > m + r) break; if (e.t >= m - r && (!near || Math.abs(e.t - m) < Math.abs(near.t - m))) near = e; } const h = { 8: 4, 6: 3, 4: 2, 2: 1 }[grid[i]] || grid[i]; b.push(near ? near.t : m, beats[i + 1]); g.push(h, h); }
  return { beats: b, grid: g };
}

// Which beats begin the bars, and how many beats to a bar.
export function findBars(notes, beats, ev, grid) {
  const n = beats.length, f = new Float64Array(n), bass = new Float64Array(n), pcs = Array.from({ length: n }, () => new Float64Array(12));
  for (const e of ev) { let i = beats.findIndex((b, k) => e.t < (k + 1 < n ? beats[k + 1] : 1e9) - 0.06 && e.t >= b - 0.06); if (i < 0) continue; const p = i + 1 < n ? beats[i + 1] - beats[i] : 0.6, on = Math.abs(e.t - beats[i]) < Math.min(0.08, p * 0.17); if (on) f[i] = Math.max(f[i], e.w); if (on) bass[i] = Math.max(bass[i], (72 - Math.min(72, e.low)) / 40); for (const k of e.n) pcs[i][notes[k].p % 12] += Math.min(1, notes[k].e - notes[k].s) * (notes[k].p < 60 ? 1.5 : 1); }
  const change = new Float64Array(n); for (let i = 1; i < n; i++) { let d = 0, a = 0, b = 0; for (let c = 0; c < 12; c++) { const x = pcs[i - 1][c] + 0.6 * (i > 1 ? pcs[i - 2][c] : 0), y = pcs[i][c] + 0.6 * (i + 1 < n ? pcs[i + 1][c] : 0); d += x * y; a += x * x; b += y * y; } change[i] = a && b ? 1 - d / Math.sqrt(a * b) : 0; }
  const z = (a) => { const m = a.reduce((x, y) => x + y, 0) / n, s = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / n) || 1; return a.map((x) => (x - m) / s); };
  const zf = z(Array.from(f)), zb = z(Array.from(bass)), zc = z(Array.from(change)), score = zf.map((x, i) => 0.55 * x + 0.75 * zb[i] + 0.6 * zc[i]);
  const pref = { 2: 0.0, 3: 0.12, 4: 0.17, 6: 0.0 }; let best = null;
  for (const m of [2, 3, 4]) for (let ph = 0; ph < m; ph++) { let s = 0, c = 0; for (let i = ph; i < n; i += m) { s += score[i]; c++; } const v = s / Math.sqrt(c) / Math.sqrt(n / m) * Math.sqrt((m - 1) / m) + pref[m] - ph * 0.004; if (!best || v > best.v) best = { v, m, ph }; }
  // allow the count to slip where the evidence is strong (a lost or extra beat in the tracking)
  const D = new Float64Array(n * best.m).fill(-1e9), B = new Int16Array(n * best.m); const m = best.m;
  for (let c = 0; c < m; c++) D[c] = c === 0 ? score[0] : -0.02 * c;
  for (let i = 1; i < n; i++) for (let c = 0; c < m; c++) for (let q = 0; q < m; q++) { const slip = (q + 1) % m === c ? 0 : 5.5, v = D[(i - 1) * m + q] - slip + (c === 0 ? score[i] : 0); if (v > D[i * m + c]) { D[i * m + c] = v; B[i * m + c] = q; } }
  let c = 0; for (let q = 1; q < m; q++) if (D[(n - 1) * m + q] > D[(n - 1) * m + c]) c = q; const count = new Array(n); for (let i = n - 1; i >= 0; i--) { count[i] = c; c = B[i * m + c]; }
  const threes = grid.filter((g) => g === 3 || g === 6).length / grid.length;
  return { perBar: m, count, downbeats: beats.filter((_, i) => count[i] === 0), compound: threes > 0.5 };
}
