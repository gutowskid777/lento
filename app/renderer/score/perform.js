// How a score sounds. Four ways to play it, all with the same shape, so every view and the exporter treat them alike.
// Lento picks one by itself (view.js, auto): nobody has to know the difference.
//   original(score, take)       a real performance, untouched, tied to the printed notes it became
//   expressive(score)           a page of music, shaped lightly: phrasing, voicing, pedal, rit. and fermatas, inside the printed dynamics
//   human(score, take)          a MIDI file played by a machine, given the same light touch
//   precise(score)              exactly what is printed, at the printed tempo (for exports and checks)
// Each answers { notes: [{p, s, e, v, h, ids}], pedal: [{t, v}], warp: Warp, length } in seconds.
import { Q, barTicks, beatTicks, keyAlter, midiOf, diatonic, STEPS } from './theory.js';

const LEVEL = { pppp: 18, ppp: 26, pp: 37, p: 50, mp: 62, mf: 75, f: 90, ff: 106, fff: 117, ffff: 124, sf: 0, sfz: 0, fz: 0, rf: 0, rfz: 0, sffz: 0, fp: 50, sfp: 50 }, PUSH = new Set(['sf', 'sfz', 'fz', 'rf', 'rfz', 'sffz', 'fp', 'sfp']);
const clampV = (v) => Math.max(8, Math.min(126, Math.round(v)));

// Ticks on the page to seconds in the air, and back.
export class Warp {
  constructor(points) { this.t = []; this.s = []; for (const [t, s] of points) { const k = this.t.length; if (k && (t <= this.t[k - 1] || s <= this.s[k - 1])) continue; this.t.push(t); this.s.push(s); } if (this.t.length < 2) { const t = this.t[0] || 0, s = this.s[0] || 0; this.t = [t, t + Q]; this.s = [s, s + 0.6]; } }
  static at(xs, ys, x) { let a = 0, b = xs.length - 1; while (a < b - 1) { const m = (a + b) >> 1; if (xs[m] <= x) a = m; else b = m; } return ys[a] + (x - xs[a]) * (ys[a + 1] - ys[a]) / (xs[a + 1] - xs[a]); }
  sec(tick) { return Warp.at(this.t, this.s, tick); }
  tick(sec) { return Warp.at(this.s, this.t, sec); }
}

// Every marking, laid out along the played order: tempo steps, loudness per hand, hairpins, pedal, rit. and accel.
function markings(score) {
  const { spans, length } = score.play(), tempo = [], loud = [[], []], hairs = [[], []], push = [[], []], pedal = [], bend = []; const openHair = {}; let openBend = null;
  const closeBend = (t) => { if (openBend) { openBend.to = Math.max(openBend.from + Q, t); bend.push(openBend); openBend = null; } };
  const byBar = new Map(); for (const t of score.tempi) { if (!byBar.has(t.bar)) byBar.set(t.bar, []); byBar.get(t.bar).push(t); }
  for (const sp of spans) {
    for (const t of byBar.get(sp.bar) || []) { closeBend(sp.t + t.at); tempo.push([sp.t + t.at, t.qpm]); }
    for (const d of score.bars[sp.bar].dirs) {
      const at = sp.t + d.at, hands = score.parts.length === 2 || !d.el.get('staff') || d.staff === 1 ? [1, 0] : [0];
      const types = d.el.tag === 'direction' ? d.el.all('direction-type') : [], words = types.flatMap((x) => x.all('words')).map((w) => w.text).join(' ').toLowerCase();
      for (const dy of types.flatMap((x) => x.all('dynamics'))) for (const k of dy.kids) { if (!(k.tag in LEVEL)) continue; for (const h of hands) { if (LEVEL[k.tag]) loud[h].push([at, LEVEL[k.tag]]); if (PUSH.has(k.tag)) push[h].push(at); } }
      const w = types.map((x) => x.get('wedge')).find(Boolean); if (w) { const k = (w.attrs.number || '1') + '|' + d.staff; if (w.attrs.type === 'stop') { const o = openHair[k]; if (o) { for (const h of o.hands) hairs[h].push({ from: o.at, to: at, up: o.up }); delete openHair[k]; } } else if (w.attrs.type !== 'continue') openHair[k] = { at, up: w.attrs.type === 'crescendo', hands }; }
      const pd = types.map((x) => x.get('pedal')).find(Boolean); if (pd) pedal.push([at, pd.attrs.type]);
      if (words) { if (/\bcresc|\bdim|\bdecresc|morendo|smorz|calando/.test(words)) for (const h of hands) hairs[h].push({ from: at, to: null, up: /cresc/.test(words) && !/decresc/.test(words) }); if (/\brit|rall|slargando|allarg|smorz|calando|morendo/.test(words)) { closeBend(at); openBend = { from: at, up: false }; } else if (/accel|string|affret|piu mosso|più mosso/.test(words)) { closeBend(at); openBend = { from: at, up: true }; } else if (/a tempo|tempo i|tempo primo|in tempo/.test(words)) closeBend(at); }
    }
    if (openBend && sp.t + sp.len - openBend.from > Q * 16) closeBend(sp.t + sp.len);   // a rit. nobody cancels does not last for pages
  }
  closeBend(length); if (!tempo.length || tempo[0][0] > 0) tempo.unshift([0, score.tempi[0].qpm]);
  for (const h of [0, 1]) { loud[h].sort((a, b) => a[0] - b[0]); hairs[h].sort((a, b) => a.from - b.from); for (const x of hairs[h]) if (x.to === null) { const nx = loud[h].find(([t]) => t > x.from), nh = hairs[h].find((y) => y.from > x.from); x.to = Math.min(nx ? nx[0] : length, nh ? nh.from : length, x.from + Q * 24); } }
  const level = (h, t) => { let v = loud[h].length ? loud[h][0][0] > t ? 66 : 66 : 66; let k = -1; for (let i = 0; i < loud[h].length && loud[h][i][0] <= t; i++) { v = loud[h][i][1]; k = loud[h][i][0]; } for (const x of hairs[h]) { if (x.from > t) break; if (x.to <= k) continue; const nx = loud[h].find(([at]) => at >= x.to - 4 && at <= x.to + Q * 2), goal = nx ? nx[1] : v + (x.up ? 16 : -14); v += (goal - v) * Math.min(1, (t - x.from) / Math.max(1, x.to - x.from)); } return v; };
  return { tempo, level, push: push.map((p) => new Set(p)), pedal, bend, spans, length };
}
function tempoWarp(tempo, length, shape) {   // shape(tick) stretches time; 1 is strict
  const pts = [[0, 0]], step = shape ? Q / 4 : Infinity; let sec = 0;
  for (let i = 0; i < tempo.length; i++) { const end = i + 1 < tempo.length ? tempo[i + 1][0] : Math.max(length, tempo[i][0]) + Q * 4; let t = tempo[i][0]; while (t < end) { const n = Math.min(end, t + step); sec += (n - t) / Q * 60 / tempo[i][1] * (shape ? shape((t + n) / 2) : 1); pts.push([n, sec]); t = n; } }
  return new Warp(pts);
}

// Trills, turns, mordents and tremolos written out. Answers [[pitch, from 0 to 1, to]] or null.
function ornament(n, seconds) {
  const src = n.src, near = (d) => { const p = { ...src.pitch }, x = diatonic(p) + d; p.step = STEPS[((x % 7) + 7) % 7]; p.oct = Math.floor(x / 7); p.alter = keyAlter(src.key, p.step); return midiOf(p); }, up = near(1), down = near(-1), m = n.p;
  if (src.trill) { const k = Math.max(4, Math.round(seconds * 11 / 2) * 2); return Array.from({ length: k }, (_, i) => [i % 2 ? up : m, i / k, (i + 1) / k]).concat([]).map((x, i, a) => i === a.length - 1 ? [m, x[1], 1] : x); }
  const u = Math.min(0.09 / seconds, 0.2); if (src.prall) return [[m, 0, u], [up, u, 2 * u], [m, 2 * u, 1]]; if (src.mordent) return [[m, 0, u], [down, u, 2 * u], [m, 2 * u, 1]];
  if (src.turn) { const w = Math.min(0.11 / seconds, 0.125), a = Math.max(0, 1 - 4 * w); return [...(a > 0.2 ? [[m, 0, a]] : []), [up, a, a + w], [m, a + w, a + 2 * w], [down, a + 2 * w, a + 3 * w], [m, a + 3 * w, 1]]; }
  if (src.tremolo) { const k = Math.max(2, Math.round(n.dur / (Q / 2 ** src.tremolo))); return Array.from({ length: Math.min(k, 400) }, (_, i) => [m, i / k, (i + 0.92) / k]); }
  return null;
}
// Tiny unevenness, from -1 to 1, that is the same every time the same note is played.
const grain = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 2147483648 - 1; };
// The touch of a hand: the tune a little above its chords, the line leaning into its high notes, the beat just felt. All of it
// together stays smaller than one printed step of loudness, so a p is still a p.
function touch(notes) {
  const topOf = new Map(), smooth = new Map(); for (const n of notes) { const k = n.at + '|' + n.h; topOf.set(k, n.h ? Math.max(topOf.get(k) ?? 0, n.p) : Math.min(topOf.get(k) ?? 200, n.p)); }
  for (const h of [0, 1]) { let avg = null; for (const n of notes) if (n.h === h) { avg = avg === null ? n.p : avg * 0.85 + n.p * 0.15; smooth.set(n, n.p - avg); } }
  const top = (n) => topOf.get(n.at + '|' + n.h) === n.p;
  return {
    weight: (n, inBar, bar) => (n.h ? (top(n) ? 4 : -4) : (top(n) ? -1 : -5)) + Math.max(-3, Math.min(4, (smooth.get(n) || 0) * 0.35)) + (inBar % barTicks(bar.time) === 0 ? 2 : inBar % beatTicks(bar.time) === 0 ? 0.5 : -1) + grain(n.at, n.p) * 1.2,
    early: (n) => (n.h && top(n) ? -0.007 : 0) + grain(n.p, n.at) * 0.004,
  };
}
function lay(score, m, warp, { strict }) {
  const { notes } = score.play(), out = [], nextSame = new Map(), feel = strict ? null : touch(notes);
  const again = new Array(notes.length); for (let i = notes.length - 1; i >= 0; i--) { again[i] = nextSame.get(notes[i].p); nextSame.set(notes[i].p, notes[i].at); }
  notes.forEach((n, i) => {
    const src = n.src, sp = m.spans[n.k], bar = score.bars[n.bar], inBar = n.at - sp.t, s0 = warp.sec(n.at), s1 = warp.sec(n.at + n.dur), full = Math.max(0.03, s1 - s0); let s = s0, hold = 1, v = m.level(n.h, n.at);
    if (src.staccatissimo) hold = 0.3; else if (src.staccato) hold = src.tenuto ? 0.75 : 0.5; else if (!strict && src.tenuto) hold = 1;
    if (src.accent) v += 13; if (src.marcato) v += 18; if (m.push[n.h].has(n.at)) v += 20;
    if (!strict) { v += feel.weight(n, inBar, bar); s += feel.early(n); }
    if (src.arp) { const mates = notes.filter((x) => x.at === n.at && x.src.arp && x.k === n.k).sort((a, b) => a.p - b.p); s += mates.indexOf(n) * Math.min(0.045, full * 0.35 / mates.length); }
    let e = s0 + full * hold; if (hold === 1 && again[i] !== undefined && again[i] <= n.at + n.dur + 4) e = Math.min(e, warp.sec(again[i]) - Math.min(0.045, full * 0.2)); else if (hold === 1 && !strict) e += Math.min(0.03, full * 0.1);
    e = Math.max(s + 0.03, e); const base = { h: n.h, ids: n.ids, spans: n.spans, at: n.at };
    if (n.graces && n.graces.length) { const g = n.graces, one = Math.min(0.085, full * 0.45 / g.length, 0.32 / g.length); g.forEach((x, k) => { const gs = Math.max(0, s - (g.length - k) * one); out.push({ p: x.p, s: gs, e: gs + one * 1.05, v: clampV(v - 10), h: n.h, ids: [x.id], at: n.at, grace: true }); }); }
    const orn = ornament(n, full); if (orn) orn.forEach(([p, a, b], k) => out.push({ p, s: s + (e - s) * a, e: Math.max(s + (e - s) * a + 0.025, s + (e - s) * b - 0.004), v: clampV(v - (k % 2 ? 6 : 0)), ...base })); else out.push({ p: n.p, s, e, v: clampV(v), ...base });
  });
  return out.sort((a, b) => a.s - b.s || a.p - b.p);
}
const written = (m, warp) => { const out = []; for (const [t, type] of m.pedal.slice().sort((a, b) => a[0] - b[0])) { const s = warp.sec(t); if (type === 'start' || type === 'resume' || type === 'sostenuto') out.push({ t: s + 0.02, v: 127 }); else if (type === 'change') out.push({ t: s, v: 0 }, { t: s + 0.07, v: 127 }); else if (type === 'stop' || type === 'discontinue') out.push({ t: s, v: 0 }); } return out; };
const finish = (notes, pedal, warp, length) => ({ notes, pedal, warp, length: Math.max(warp.sec(length), ...notes.slice(-60).map((n) => n.e)) });

export function precise(score) { const m = markings(score), warp = tempoWarp(m.tempo, m.length, null); return finish(lay(score, m, warp, { strict: true }), written(m, warp), warp, m.length); }

// Phrases, and how time bends inside them. marks: whether printed rit., accel. and fermatas are played too.
function phrasing(score, m, marks) {
  const { notes } = score.play(), holds = marks ? notes.filter((n) => n.fermata).map((n) => [n.at, n.at + n.dur]) : [];
  // a breath after a rest or a long note in the melody, else every four bars
  const ends = new Set([m.length]), tune = notes.filter((n) => n.h === 1), onsets = [...new Set(tune.map((n) => n.at))]; for (let i = 1; i < onsets.length; i++) { const gap = onsets[i] - onsets[i - 1], near = onsets.slice(Math.max(0, i - 9), i).map((t, k, a) => k ? t - a[k - 1] : null).filter((x) => x), usual = near.length ? near.sort((a, b) => a - b)[near.length >> 1] : gap; if (gap >= usual * 2.9 && gap >= Q) ends.add(onsets[i]); }
  const cuts = [0, ...[...ends].sort((a, b) => a - b)]; const phrases = []; for (let i = 1; i < cuts.length; i++) { const a = cuts[i - 1], b = cuts[i]; if (b - a < Q * 3 && phrases.length) { phrases[phrases.length - 1][1] = b; continue; } const inside = m.spans.filter((s) => s.t > a + Q * 2 && s.t < b - Q * 2); let from = a; inside.forEach((s, k) => { if ((k + 1) % 4 === 0) { phrases.push([from, s.t]); from = s.t; } }); phrases.push([from, b]); }
  const lastBar = m.spans[m.spans.length - 1], tail = lastBar ? lastBar.t - lastBar.len * 0.25 : 0, starts = phrases.map((p) => p[0]);
  const inPhrase = (t) => { let a = 0, b = starts.length - 1; while (a < b) { const c = (a + b + 1) >> 1; if (starts[c] <= t) a = c; else b = c - 1; } const p = phrases[a]; return p ? Math.max(0, Math.min(1, (t - p[0]) / Math.max(1, p[1] - p[0]))) : 0; };
  const shape = (t) => { const x = inPhrase(t); let k = 0.99 + 0.03 * Math.pow(2 * x - 1, 2) + (x > 0.94 ? 0.03 : 0) + 0.005 * Math.sin(t / Q * 1.7) + 0.004 * Math.sin(t / Q * 0.61 + 1); if (marks) { for (const b of m.bend) if (t >= b.from && t < b.to) { const y = (t - b.from) / (b.to - b.from); k *= b.up ? 1 - 0.16 * y : 1 + 0.32 * y; } for (const [a, b] of holds) if (t >= a && t < b) { k *= 1.6; break; } } if (t > tail) k *= 1 + 0.16 * Math.min(1, (t - tail) / Math.max(1, m.length - tail)); return k; };
  return { shape, swell: (t) => 3.5 * Math.sin(Math.PI * Math.min(1, inPhrase(t) * 1.15)) - 1.5 };
}

export function expressive(score) {
  const m = markings(score), { notes } = score.play(), ph = phrasing(score, m, true), warp = tempoWarp(m.tempo, m.length, ph.shape), out = lay(score, m, warp, { strict: false }); for (const n of out) n.v = clampV(n.v + ph.swell(n.at));
  let pedal = written(m, warp); if (!pedal.length) pedal = ownPedal(score, m, notes, warp); if (pedal.length) pedal.push({ t: warp.sec(m.length) + 0.4, v: 0 });
  return finish(out, pedal.sort((a, b) => a.t - b.t), warp, m.length);
}
// No pedal written: change it with the bass, and leave it up where the hands are short and dry or where running notes would blur.
function ownPedal(score, m, notes, warp) {
  const pedal = [], by = new Map(); for (const n of notes) { if (!by.has(n.k)) by.set(n.k, []); by.get(n.k).push(n); } const up = (t) => pedal.push({ t: warp.sec(t), v: 0 });
  for (const sp of m.spans) {
    const ns = by.get(sp.k); if (!ns) continue; if (ns.filter((n) => n.src.staccato || n.src.staccatissimo).length > ns.length * 0.3) { up(sp.t); continue; }
    const bass = new Map(); for (const n of ns) bass.set(n.at, Math.min(bass.get(n.at) ?? 200, n.p)); const marks = [sp.t], beat = beatTicks(score.bars[sp.bar].time); let low = bass.get(sp.t) ?? 200;
    for (const [t, p] of [...bass.entries()].sort((a, b) => a[0] - b[0])) if (t - marks[marks.length - 1] >= beat * 1.9 && p < 55 && p !== low && p <= low + 7) { marks.push(t); low = p; }
    const muddy = (a, b) => { const pcs = new Set(ns.filter((n) => n.at < b && n.at + n.dur > a && n.p < 84).map((n) => n.p % 12)); return pcs.size > 5; };
    marks.forEach((t, i) => { const end = marks[i + 1] ?? sp.t + sp.len; if (muddy(t, end)) up(t); else { const s = warp.sec(t); pedal.push({ t: s, v: 0 }, { t: s + 0.09, v: 100 }); } });
  }
  return pedal;
}

// Was this played by a person or by a machine? A machine strikes every note of a chord in the same instant and keeps one tempo, or
// a few. A person does neither, and a sequencer file with a drawn-in tempo curve does not do the second.
export function played(score, take) {
  const o = original(score, take), at = new Map(); for (const n of o.notes) if (n.at !== null) { if (!at.has(n.at)) at.set(n.at, []); at.get(n.at).push(n.s); } const ticks = [...at.keys()].sort((a, b) => a - b); if (ticks.length < 8) return { steady: false, flat: false };
  let chords = 0, tight = 0; for (const ss of at.values()) if (ss.length > 1) { chords++; if (Math.max(...ss) - Math.min(...ss) < 0.003) tight++; }
  const runs = []; let from = ticks[0], total = 0; for (const t of ticks) { if (t - from < Q) continue; runs.push([(Math.min(...at.get(t)) - Math.min(...at.get(from))) / (t - from), t - from]); total += t - from; from = t; } runs.sort((a, b) => a[0] - b[0]);
  const groups = []; for (const [r, w] of runs) { const g = groups[groups.length - 1]; if (g && r <= g.r * 1.012) g.w += w; else groups.push({ r, w }); } groups.sort((a, b) => b.w - a.w); let covered = 0, need = 0; for (const g of groups) { if (covered >= total * 0.85) break; covered += g.w; need++; }
  const vs = take.notes.map((n) => n.v).sort((a, b) => a - b), flat = vs[Math.floor(vs.length * 0.95)] - vs[Math.floor(vs.length * 0.05)] <= 6;
  return { steady: (!chords || tight / chords > 0.7) && need <= Math.max(3, score.bars.length / 12), flat };   // on 55 test files people were under 0.13 and machines over 0.81
}
// The file's own notes on a clock that breathes. Loudness is the file's, unless every note in it has the same loudness.
export function human(score, take) {
  const o = original(score, take), m = markings(score), ph = phrasing(score, m, false), { notes } = score.play(), feel = touch(notes), flat = played(score, take).flat, w0 = o.warp, end = m.length + Q * 8, step = Q / 4, pts = [[0, w0.sec(0)]]; let sec = pts[0][1];
  const cut = m.length - Q * 4; let was = 0, now = 0; for (let t = 0; t < cut; t += step) { const d = w0.sec(t + step) - w0.sec(t); was += d; now += d * ph.shape(t + step / 2); } const even = now > 0 ? was / now : 1;   // as long as the file, apart from the last bar
  for (let t = 0; t < end; t += step) { sec += (w0.sec(t + step) - w0.sec(t)) * ph.shape(t + step / 2) * even; pts.push([t + step, sec]); }
  const warp = new Warp(pts), move = (s) => warp.sec(w0.tick(s)), where = new Map(); for (const n of notes) for (const id of n.ids) if (!where.has(id)) where.set(id, n);
  const out = o.notes.map((n) => { const w = n.ids.length ? where.get(n.ids[0]) : null, d = w ? feel.early(w) : 0, s = Math.max(0, move(n.s) + d); return { ...n, s, e: Math.max(s + 0.03, move(n.e) + d), v: flat && w ? clampV(n.v + feel.weight(w, w.at - m.spans[w.k].t, score.bars[w.bar]) + ph.swell(w.at)) : n.v }; }).sort((a, b) => a.s - b.s || a.p - b.p);
  return finish(out, (take.pedal || []).map((e) => ({ ...e, t: move(e.t) })), warp, m.length);
}

// take: { notes: [{p, s, e, v}], pedal, link: [printed note id or null] }. The notes keep their own times to the millisecond.
export function original(score, take) {
  const where = new Map(); for (const n of score.play().notes) for (const id of n.ids) if (!where.has(id)) where.set(id, n); const at = new Map(), length = score.play().length;
  const notes = take.notes.map((n, i) => { const w = take.link && take.link[i] ? where.get(take.link[i]) : null; if (w) { if (!at.has(w.at)) at.set(w.at, []); at.get(w.at).push(n.s); } return { p: n.p, s: n.s, e: n.e, v: n.v, h: w ? w.h : take.hands ? take.hands[i] : n.p >= 60 ? 1 : 0, ids: w ? w.ids : [], spans: w ? w.spans : [], at: w ? w.at : null }; });
  const pts = [...at.entries()].sort((a, b) => a[0] - b[0]).map(([t, ss]) => [t, ss.sort((a, b) => a - b)[ss.length >> 1]]); if (pts.length > 1) { const [a, b] = [pts[0], pts[Math.min(8, pts.length - 1)]], r = (b[1] - a[1]) / (b[0] - a[0]); if (a[0] > 0) pts.unshift([0, a[1] - a[0] * r]); const y = pts[pts.length - 1], x = pts[Math.max(0, pts.length - 9)], q = Math.max(1e-5, (y[1] - x[1]) / (y[0] - x[0])); if (y[0] < length) pts.push([length, y[1] + (length - y[0]) * q]); }
  const warp = new Warp(pts); return { ...finish(notes, take.pedal || [], warp, length), unlinked: take.link ? take.link.filter((l) => !l || !where.has(l)).length : notes.length };
}
