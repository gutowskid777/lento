// From a performance (what the fingers did, in seconds) to notation a person can read. The performance itself is never
// changed: the result is a separate score plus a list saying which printed note each played note became.
import { Q, barTicks, beatTicks, guessKey, splitLength, plainLength, TYPE_TICKS, diatonic, midiOf } from './theory.js';
import { newId, writeSheet } from './write.js';
import { events, findBars, trackBeats } from './beats.js';

/* ---------- which hand? ---------- */
// Follow two hands through the piece: each can stretch about a tenth, moves cost effort, and at any moment the left hand's
// notes lie below the right's. A beam search keeps the most comfortable reading.
export function splitHands(notes) {
  const ev = events(notes, 0.04), out = new Uint8Array(notes.length); let beam = [{ L: 45, R: 70, lt: -9, rt: -9, c: 0, prev: null, k: 0, ls: [], rs: [] }];
  for (const e of ev) {
    const ids = e.n.slice().sort((a, b) => notes[a].p - notes[b].p), ps = ids.map((i) => notes[i].p), next = [], t = e.s;
    for (const b of beam) {
      const held = (s) => s.filter((x) => x.e > t + 0.03), lh = held(b.ls), rh = held(b.rs);
      for (let k = 0; k <= ps.length; k++) {   // the lowest k notes go to the left hand
        const lo = ps.slice(0, k), hi = ps.slice(k); let c = b.c;
        const hand = (set, pos, last, heldNotes, right) => { if (!set.length) return 0; const a = set[0], z = set[set.length - 1], span = z - a, gap = Math.max(0.08, t - last), mid = (a + z) / 2, move = Math.abs(mid - pos); let v = 0.055 * move / Math.min(1.6, 0.45 + gap); if (span > 12) v += (span - 12) * 0.55; if (set.length > 5) v += (set.length - 5) * 2; for (const h of heldNotes) { const s = Math.max(z, h.p) - Math.min(a, h.p); if (s > 14) v += Math.min(2.5, (s - 14) * 0.16); } v += right ? Math.max(0, 57 - a) * 0.05 : Math.max(0, z - 63) * 0.055; return v; };
        c += hand(lo, b.L, b.lt, lh, false) + hand(hi, b.R, b.rt, rh, true);
        if (lo.length && hi.length && hi[0] - lo[lo.length - 1] < 1) c += 0.4;
        if (lo.length && rh.length && lo[lo.length - 1] > Math.min(...rh.map((x) => x.p))) c += 0.9; if (hi.length && lh.length && hi[0] < Math.max(...lh.map((x) => x.p))) c += 0.9;
        if (!lo.length && b.R - b.L < 4) c += 0.1;
        const mean = (s) => (s[0] + s[s.length - 1]) / 2;
        next.push({ L: lo.length ? 0.35 * b.L + 0.65 * mean(lo) : b.L, R: hi.length ? 0.35 * b.R + 0.65 * mean(hi) : b.R, lt: lo.length ? t : b.lt, rt: hi.length ? t : b.rt, c, prev: b, k, ls: [...lh, ...ids.slice(0, k).map((i) => ({ p: notes[i].p, e: Math.min(notes[i].e, t + 1.5) }))], rs: [...rh, ...ids.slice(k).map((i) => ({ p: notes[i].p, e: Math.min(notes[i].e, t + 1.5) }))], ids });
      }
    }
    next.sort((a, b) => a.c - b.c); const seen = new Set(); beam = []; for (const s of next) { const key = Math.round(s.L / 2) + '|' + Math.round(s.R / 2) + '|' + s.ls.length + '|' + s.rs.length; if (seen.has(key)) continue; seen.add(key); beam.push(s); if (beam.length >= 24) break; }
  }
  for (let s = beam[0]; s && s.prev; s = s.prev) s.ids.forEach((id, i) => { out[id] = i < s.k ? 0 : 1; });
  return out;
}

/* ---------- is the file already on a beat grid? ---------- */
export function onGrid(midi) {   // a sequenced file, or a score exported to MIDI, already knows its beats
  if (midi.smpte || midi.notes.length < 8) return false; const t = midi.tpq; let hit = 0, weight = 0; const slack = Math.max(1, t / 120);
  for (const n of midi.notes) { const ph = n.st % t; let ok = false; for (const d of [4, 6]) { const g = t / d, r = Math.abs(ph - Math.round(ph / g) * g); if (r <= slack) ok = true; } hit += ok ? 1 : 0; weight++; }
  return hit / weight > 0.86;   // by chance only about 1 note in 6 would land this close
}

/* ---------- time inside a beat ---------- */
// For the notes between two beats, choose the simplest grid that fits, and give each onset its place on it.
const GRIDS = [[1, 0], [2, 0.25], [4, 0.75], [3, 1.7], [6, 2.4], [8, 1.9], [12, 3.6], [16, 3.8]];
// A finer grid has to be earned by the number of notes in the beat: a pianist's push and pull is not a dotted 32nd.
const EARN = { 1: 0, 2: 0, 4: 0, 3: 2, 6: 4, 8: 5, 12: 7, 16: 9 };
function quantiseBeat(phis, p, prefer) {
  const groups = phis.filter((f) => !f.near).length; let best = null; const s = Math.min(0.12, 0.05 + 0.014 / p);
  for (const [D, c0] of GRIDS) { if (p / D < 0.045 || (D > 2 && groups < EARN[D])) continue; let c = c0 - (prefer === D ? 0.55 : prefer && (prefer === 3 || prefer === 6) === (D === 3 || D === 6) ? 0.2 : 0); const used = new Map(), pos = []; for (const f of phis) { const k = Math.round(f.x * D), d = f.x - k / D; c += Math.min(5, d * d / (2 * s * s)); if (used.has(k) && !f.near) c += 1.5; used.set(k, 1); pos.push(k / D); } if (!best || c < best.c) best = { c, D, pos }; }
  return best;
}

/* ---------- put it together ---------- */
// input: { notes: [{p, s, e, v, h?}], midi? (from readMidi), title, composer, beats? (seconds, chosen by the person), perBar?, compound?, first? }
// Many MIDI files say "three eighths in a bar" but not that the piece opens with an upbeat, or that a repeat cut a bar short.
// The music says so: low notes, long notes and full chords fall on the first beat. This finds the bar starts that collect the
// most of them, with a price on every short bar, so a piece that is already regular is left exactly as it was.
export function barSeams(notes, starts, ends, hands, time, total) {
  const OPEN = 3, CUT = 5, len = barTicks(time), u = Math.min(Q, Q * 4 / time[1]), n = Math.ceil(total / u) + 1, k = Math.round(len / u); if (k < 2 || k > 12 || n > 40000) return null;
  const low = new Array(n).fill(0), long = new Array(n).fill(0), many = new Array(n).fill(0); notes.forEach((x, i) => { const t = starts[i] / u, b = Math.round(t); if (Math.abs(t - b) > 0.02 || b >= n) return; const d = Math.min(1, (ends[i] - starts[i]) / len); if (!hands[i]) low[b] = Math.max(low[b], 0.5 + Math.max(0, Math.min(1, (60 - x.p) / 24))); long[b] = Math.max(long[b], d); many[b]++; });
  const w = low.map((x, i) => x + long[i] + Math.min(1, many[i] / 5)), mean = w.reduce((a, b) => a + b, 0) / n || 1, A = w.map((x) => x / mean);
  const best = new Array(n + k).fill(-Infinity), from = new Array(n + k).fill(-1); for (let t = 0; t < k && t < n; t++) best[t] = A[t] - (t ? OPEN : 0);
  for (let t = 1; t < n + k; t++) for (let d = 1; d <= k; d++) { const p = t - d; if (p < 0 || p >= n || best[p] === -Infinity) continue; const v = best[p] + (A[t] || 0) - (d === k ? 0 : CUT); if (v > best[t]) { best[t] = v; from[t] = p; } }
  let end = n; for (let t = n; t < n + k; t++) if (best[t] > best[end]) end = t; const out = []; for (let t = end; t >= 0; t = from[t]) out.unshift(t * u); if (out[0] > 0) out.unshift(0); while (out.length > 1 && out[out.length - 1] >= total) out.pop();
  // Believed only in two shapes: one upbeat and then regular bars, with evidence all the way through; or an upbeat whose missing
  // half turns up as one short bar later, which is how a printed repeat is counted.
  let flat = 0, bars = 0; for (let t = 0; t < n; t += k) { flat += A[t]; bars++; } const first = out[1], gain = best[end] - flat, cut = out.slice(2).map((t, i) => t - out[i + 1]).filter((d) => d < len);
  return first < len && ((!cut.length && gain / bars >= 0.15) || (cut.length === 1 && cut[0] + first === len && gain > 0.5)) ? out : null;
}
export function transcribe(input) {
  const notes = input.notes, grid = !input.beats && input.midi && onGrid(input.midi); let beats, time, compound = false, warp, anchor = 0, tickOf, key = null, tempoBpm;
  const hands = notes.some((n) => n.h !== undefined) && new Set(notes.map((n) => n.h)).size === 2 ? Uint8Array.from(notes, (n) => n.h) : splitHands(notes);
  const starts = new Array(notes.length), ends = new Array(notes.length); let count = null, times = null, origin = 0, source;
  if (grid) {   // the file knows
    const m = input.midi, u = Q / m.tpq; source = 'file'; time = m.times.length ? m.times[0].v : [4, 4]; times = m.times.length ? m.times.map((t) => ({ at: Math.round(t.t * u), v: t.v })) : [{ at: 0, v: [4, 4] }]; if (times[0].at > 0) times.unshift({ at: 0, v: [4, 4] });
    notes.forEach((n, i) => { const g = (t) => { const x = t * u; for (const d of [Q / 4, Q / 6, Q / 8, Q / 12]) { const r = Math.round(x / d) * d; if (Math.abs(r - x) <= Q / 60) return r; } return Math.round(x / (Q / 12)) * (Q / 12); }; starts[i] = g(n.st); ends[i] = Math.max(starts[i] + Q / 16, Math.round(n.et * u / (Q / 24)) * (Q / 24)); });
    if (m.keys.length && !(m.keys.length === 1 && m.keys[0].v === 0)) key = { fifths: Math.max(-7, Math.min(7, m.keys[0].v)), minor: m.keys[0].minor };
    const end = Math.max(...notes.map((n) => n.et)); warp = []; const secAt = (tick) => { let k = m.tempos.length - 1; while (k > 0 && m.tempos[k].t > tick) k--; const t = m.tempos[k]; return (t.t ? t.sec : 0) + (tick - t.t) * 60 / t.bpm / m.tpq; }; for (let t = 0; t <= end + m.tpq; t += m.tpq / 2) warp.push([Math.round(t * u), secAt(t)]);
    const w = new Map(); m.tempos.forEach((t, i) => { const len = (m.tempos[i + 1] ? m.tempos[i + 1].t : end) - t.t, k = Math.round(t.bpm); w.set(k, (w.get(k) || 0) + Math.max(0, len)); }); tempoBpm = m.tempos.length > 6 ? 60 * (end / m.tpq) / Math.max(1, secAt(end)) : [...w.entries()].sort((a, b) => b[1] - a[1])[0][0]; void tickOf;
  } else {
    let tr = input.beats ? { beats: input.beats.slice(), grid: input.beats.map(() => 2), ev: events(notes) } : trackBeats(notes); if (!tr) tr = { beats: Array.from({ length: Math.ceil((notes[notes.length - 1].e + 1) / 0.6) + 1 }, (_, i) => notes[0].s + i * 0.6), grid: [], ev: events(notes) };
    source = input.beats ? 'person' : 'heard'; beats = tr.beats.slice(); while (beats[0] > notes[0].s + 0.05) beats.unshift(beats[0] - (beats[1] - beats[0])); const last = Math.max(...notes.map((n) => n.s)); while (beats[beats.length - 1] < last + 0.02) beats.push(beats[beats.length - 1] + (beats[beats.length - 1] - beats[beats.length - 2])); beats.push(beats[beats.length - 1] + (beats[beats.length - 1] - beats[beats.length - 2]));
    const g = tr.grid.length ? tr.grid : beats.map(() => 2), bars = findBars(notes, beats, tr.ev, g); let perBar = input.perBar || bars.perBar; count = bars.count; if (input.perBar && input.perBar !== bars.perBar) count = beats.map((_, i) => i % perBar); if (input.first !== undefined) count = beats.map((_, i) => ((i - input.first) % perBar + perBar) % perBar); else if (!input.perBar) { const votes = new Array(perBar).fill(0); count.forEach((c, i) => { votes[((i - c) % perBar + perBar) % perBar]++; }); const ph = votes.indexOf(Math.max(...votes)); count = beats.map((_, i) => ((i - ph) % perBar + perBar) % perBar); }
    compound = input.compound ?? bars.compound; const beatLen = compound ? Q * 1.5 : Q; time = compound ? [perBar * 3, 8] : [perBar, 4]; origin = count[0] ? -(perBar - 0) : 0; const lead = count[0] === 0 ? 0 : count[0];
    warp = beats.map((s, i) => [(i + lead) * beatLen, s]); anchor = lead * beatLen; times = [{ at: 0, v: time }];
    // onsets, beat by beat; onsets struck together share one place
    const evs = tr.ev; let bi = 0, prefer = 0; const place = new Map(); const groups = new Map(); for (const e of evs) { while (bi + 1 < beats.length && e.t >= beats[bi + 1] - Math.min(0.06, (beats[bi + 1] - beats[bi]) * 0.11)) bi++; if (!groups.has(bi)) groups.set(bi, []); groups.get(bi).push(e); }
    for (const [b, list] of groups) { const p = beats[b + 1] - beats[b] || 0.6, phis = list.map((e, i) => ({ x: Math.max(0, (e.t - beats[b]) / p), near: i > 0 && e.t - list[i - 1].t < 0.075 })); let q; if (compound) { q = quantiseThree(phis, p); } else q = quantiseBeat(phis, p, prefer); prefer = q.D; list.forEach((e, i) => place.set(e, Math.round((b + lead + q.pos[i]) * beatLen))); }
    for (const e of evs) for (const i of e.n) starts[i] = place.get(e);
    const at = (t) => { let k = 0, hi = beats.length - 1; while (k < hi - 1) { const m = (k + hi) >> 1; if (beats[m] <= t) k = m; else hi = m; } return (k + lead + (t - beats[k]) / (beats[k + 1] - beats[k])) * beatLen; }; notes.forEach((n, i) => { ends[i] = at(n.e); });
    const gaps = beats.slice(1).map((x, i) => x - beats[i]).sort((a, b) => a - b); tempoBpm = 60 / gaps[gaps.length >> 1] * (compound ? 1.5 : 1); void origin; void anchor;
  }

  /* the key, and a spelling for every note that leans on what is around it */
  if (!key) { const w = new Array(12).fill(0); for (const n of notes) w[n.p % 12] += Math.min(1.2, Math.max(0.08, n.e - n.s)) * (n.v / 80); key = guessKey(w); if (input.fifths !== undefined) key = { fifths: input.fifths, minor: false }; }
  const spelled = spellAll(notes, starts, key), total = Math.max(...starts) + Q;

  /* bars */
  const bars = []; const seams = grid && times.length === 1 ? barSeams(notes, starts, ends, hands, times[0].v, total) : null;
  if (seams) seams.forEach((t, i) => bars.push({ start: t, len: (seams[i + 1] ?? t + barTicks(times[0].v)) - t, time: times[0].v }));
  else for (let t = 0, ti = 0; t < total;) { while (ti + 1 < times.length && times[ti + 1].at <= t) ti++; const v = times[ti].v; bars.push({ start: t, len: barTicks(v), time: v }); t += barTicks(v); }
  const at = (t) => { let a = 0, b = bars.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (bars[m].start <= t) a = m; else b = m - 1; } return a; };
  const finish = bars[bars.length - 1].start + bars[bars.length - 1].len;   // a last note that rings on stops at the final barline (the performance keeps its full length)
  const link = new Array(notes.length).fill(null), sheetBars = bars.map((b, i) => ({ len: b.len, voices: [], ...(i === 0 ? { time: b.time, key: key.fifths, clefs: [{ staff: 1, sign: 'G', line: 2, at: 0 }, { staff: 2, sign: 'F', line: 4, at: 0 }] } : b.time !== bars[i - 1].time ? { time: b.time } : {}) }));
  for (const hand of [1, 0]) {
    const mine = notes.map((_, i) => i).filter((i) => hands[i] === hand), by = new Map(); for (const i of mine) { if (!by.has(starts[i])) by.set(starts[i], []); by.get(starts[i]).push(i); }
    const slots = [...by.keys()].sort((a, b) => a - b), streams = [[], []];
    // two layers at most: notes that ring on while the hand keeps playing go to the second one
    let heldUntil = -1;
    slots.forEach((t, k) => { const nx = slots[k + 1] ?? t + Q * 4, ids = by.get(t).sort((a, b) => notes[a].p - notes[b].p), seen = new Set(), uniq = ids.filter((i) => { if (seen.has(notes[i].p)) { link[i] = 'same'; return false; } seen.add(notes[i].p); return true; }); const step = nx - t, ring = uniq.filter((i) => ends[i] - t >= Math.max(step * 2.1, Q * 1.4) && k + 1 < slots.length); let hold = []; if (ring.length && ring.length < uniq.length && t >= heldUntil) hold = ring; else if (ring.length && ring.length === uniq.length && t >= heldUntil && uniq.length === 1 && step <= Q / 2 && ends[ring[0]] - t >= Math.max(Q, step * 2.6) && slots[k + 2] && ends[ring[0]] > slots[k + 2]) hold = ring;
      const rest = uniq.filter((i) => !hold.includes(i)); if (hold.length) { const until = Math.min(...hold.map((i) => ends[i])), d = tidy(t, until - t, bars[at(t)]); heldUntil = t + d; streams[1].push({ t, d, ids: hold }); }
      if (rest.length) { const longest = Math.max(...rest.map((i) => ends[i])) - t; let d = step; if (longest < step * 0.4 && step >= Q * 1.5) d = Math.min(step, tidy(t, Math.max(longest, Q), bars[at(t)])); if (step >= Q * 4 && longest < step) d = Math.min(step, tidy(t, longest, bars[at(t)])); streams[0].push({ t, d, ids: rest }); } else streams[0].push({ t, d: 0, ids: [], skip: true }); });
    const upper = streams[1].length ? meanPitch(streams[1], notes) > meanPitch(streams[0], notes) : false;
    streams.forEach((st, layer) => { const real = st.filter((x) => !x.skip); if (!real.length) return; const voice = bars.map(() => []);
      for (const x of real) { let t = x.t, left = Math.min(x.d, finish - x.t), first = true; const idset = x.ids; let prev = null; while (left > 0) { const b = at(t), room = bars[b].start + bars[b].len - t, take = Math.min(left, room); for (const piece of cut(t - bars[b].start, take, bars[b].time)) { const ns = idset.map((i) => ({ id: newId(), ...spelled[i], tied: !first })); if (prev) prev.forEach((n) => { n.tie = true; }); if (first) idset.forEach((i, j) => { link[i] = ns[j].id; }); voice[b].push({ ...piece, notes: ns }); prev = ns; first = false; } t += take; left -= take; } }
      voice.forEach((ev, b) => { if (!ev.length) return; const full = []; let c = 0; ev.sort((p, q) => p.at - q.at); for (const e of ev) { if (e.at > c) for (const r of cut(c, e.at - c, bars[b].time)) full.push({ ...r, rest: true, id: newId(), hide: layer === 1 }); full.push(e); c = Math.max(c, e.at + e.dur); } if (c < bars[b].len) for (const r of cut(c, bars[b].len - c, bars[b].time)) full.push({ ...r, rest: true, id: newId(), hide: layer === 1 }); sheetBars[b].voices.push({ staff: hand ? 1 : 2, ev: full, layer, upper }); }); });
  }
  for (const b of sheetBars) for (const st of [1, 2]) { const vs = b.voices.filter((v) => v.staff === st); if (vs.length === 2 && vs[0].upper) vs.reverse(); if (vs.length === 1) for (const e of vs[0].ev) delete e.hide; b.voices = [...b.voices.filter((v) => v.staff !== st), ...vs].sort((p, q) => p.staff - q.staff); }
  // a left hand that stays high reads better in the treble clef, and the other way round
  chooseClefs(sheetBars);
  // an upbeat: the first bar starts with silence in both hands
  const firstAt = Math.min(...starts); if (firstAt > 0 && sheetBars.length > 1 && !grid) { const cutAt = Math.floor(firstAt / beatTicks(time)) * beatTicks(time); if (cutAt > 0) { const b = sheetBars[0]; for (const v of b.voices) { v.ev = v.ev.filter((e) => e.at + e.dur > cutAt).map((e) => { if (e.at < cutAt) { const d = e.at + e.dur - cutAt, pl = plainLength(d) || { type: 'quarter', dots: 0 }; return { ...e, at: 0, dur: d, ...pl }; } return { ...e, at: e.at - cutAt }; }); } b.len -= cutAt; b.pickup = true; warp = warp.map(([t, s]) => [t - cutAt, s]); } }
  sheetBars[sheetBars.length - 1].end = 'final';
  const unit = compound ? { unit: 'quarter', dots: 1, bpm: tempoBpm / 1.5 } : { unit: 'quarter', bpm: tempoBpm }; sheetBars[0].tempo = unit;
  const xml = writeSheet({ title: input.title || '', composer: input.composer || '', bars: sheetBars, staves: 2 });
  return { xml, link: link.map((l) => l === 'same' ? null : l), warp, hands: Array.from(hands), source, qpm: tempoBpm, perBar: time[0], beats: beats || null, downbeat: count ? count.indexOf(0) : null, compound, key: key.fifths };
}
function quantiseThree(phis, p) { let best = null; const s = Math.min(0.1, 0.045 + 0.014 / p); for (const [D, c0] of [[1, 0], [3, 0.2], [6, 0.9], [2, 1.8], [12, 2.6], [4, 2.8]]) { if (p / D < 0.045) continue; let c = c0; const used = new Set(), pos = []; for (const f of phis) { const k = Math.round(f.x * D), d = f.x - k / D; c += Math.min(5, d * d / (2 * s * s)); if (used.has(k) && !f.near) c += 1.5; used.add(k); pos.push(k / D); } if (!best || c < best.c) best = { c, D, pos }; } return best; }
const meanPitch = (st, notes) => { let s = 0, c = 0; for (const x of st) for (const i of x.ids) { s += notes[i].p; c++; } return c ? s / c : 60; };
// Round a held length to something printable that ends on a sensible spot.
function tidy(t, d, bar) { const beat = beatTicks(bar.time), g = d >= beat * 1.5 ? beat : beat / (beat % Q ? 3 : 2), r = Math.max(g, Math.round(d / g) * g); return Math.round(r); }
// Cut a stretch into printable notes; pieces that sit on a triplet grid are written as triplets.
export function cut(at, dur, time) {
  const beat = beatTicks(time); if (beat % Q !== 0) return splitLength(at, dur, time);
  const bin = Q / 32, offGrid = (x) => Math.abs(x / bin - Math.round(x / bin)) > 1e-6; if (!offGrid(at) && !offGrid(at + dur)) { return splitLength(at, dur, time); }
  const out = []; let t = at; const end = at + dur;
  while (t < end - 1) { const b = Math.floor(t / Q + 1e-9) * Q, stop = Math.min(end, b + Q), d = stop - t; if (!offGrid(t) && !offGrid(stop)) { const long = Math.floor((end - t) / Q) * Q; if (t === b && long > Q && !offGrid(end)) { out.push(...splitLength(t, end - t, time)); break; } if (t === b && long >= Q) { out.push(...splitLength(t, long, time)); t += long; continue; } out.push(...splitLength(t, d, time)); t = stop; continue; }
    // thirds of a beat, sixths, twelfths
    let left = d; const parts = []; for (const [type, x] of Object.entries(TYPE_TICKS)) { const v = x * 2 / 3; if (v > Q) continue; while (left >= v - 1e-6 && parts.length < 8) { parts.push({ type, v }); left -= v; } } if (left > 1 || !parts.length) { const near = plainLength(Math.max(Q / 32, Math.round(d / (Q / 16)) * (Q / 16))) || { type: '16th', dots: 0 }; out.push({ at: t, dur: d, ...near }); t = stop; continue; }
    for (const p of parts) { out.push({ at: Math.round(t), dur: Math.round(p.v), type: p.type, dots: 0, tuplet: { a: 3, n: 2 } }); t += p.v; } t = stop; }
  return out;
}
function spellAll(notes, starts, key) {   // the line of fifths: prefer names near the key and near the last few notes
  const centre = key.fifths + (key.minor ? 3.6 : 2.2), recent = [], out = new Array(notes.length), order = notes.map((_, i) => i).sort((a, b) => starts[a] - starts[b] || notes[a].p - notes[b].p);
  for (const i of order) { const pc = notes[i].p % 12; let lean = 0, w = 0; for (const r of recent) { lean += r.l * r.w; w += r.w; } const c = w ? 0.55 * centre + 0.45 * lean / w : centre; let best = null; for (let l = -11; l <= 17; l++) { if ((((l * 7) % 12) + 12) % 12 !== pc) continue; const alter = Math.floor((l + 1) / 7), d = Math.abs(l - c) + (Math.abs(alter) > 1 ? 4 : 0) + (alter && Math.sign(alter) !== Math.sign(key.fifths || 0) && Math.abs(key.fifths) > 2 ? 1.2 : 0); if (!best || d < best.d) best = { l, d, alter }; } const step = 'FCGDAEB'[(((best.l + 1) % 7) + 7) % 7]; out[i] = { step, alter: best.alter, oct: Math.floor((notes[i].p - best.alter) / 12) - 1 }; recent.push({ l: best.l, w: 1 }); if (recent.length > 24) recent.shift(); }
  return out;
}
function chooseClefs(bars) { for (const st of [1, 2]) { let now = st === 1 ? 'G' : 'F'; const mean = bars.map((b) => { const ps = b.voices.filter((v) => v.staff === st).flatMap((v) => v.ev).filter((e) => e.notes).flatMap((e) => e.notes.map(midiOf)); return ps.length ? { lo: Math.min(...ps), hi: Math.max(...ps), m: ps.reduce((a, c) => a + c, 0) / ps.length } : null; }); bars.forEach((b, i) => { const w = mean.slice(i, i + 3).filter(Boolean); if (w.length < 2) return; const want = now === 'F' && w.every((x) => x.m > 64 && x.lo >= 55) ? 'G' : now === 'G' && w.every((x) => x.m < 56 && x.hi <= 65) ? 'F' : now; if (want !== now) { now = want; b.clefs = (b.clefs || []).filter((c) => c.staff !== st).concat({ staff: st, sign: now, line: now === 'G' ? 2 : 4, at: 0 }); } }); } }
export { diatonic };
