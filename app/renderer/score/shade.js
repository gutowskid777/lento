// Loud and soft, written down. A performance says how hard every key was struck; a page says p, a hairpin, f. This turns one into
// the other the way an engraver would: few marks, each one true for a while, nothing where the playing is even.
import { El } from './xml.js';
import { Q } from './theory.js';
import { original } from './perform.js';
export const STEPS_OF_LOUDNESS = [['ppp', 30], ['pp', 42], ['p', 54], ['mp', 64], ['mf', 74], ['f', 86], ['ff', 99], ['fff', 112]];
const nameOf = (v) => STEPS_OF_LOUDNESS.reduce((b, s) => (Math.abs(s[1] - v) < Math.abs(b[1] - v) ? s : b))[0], rank = (n) => STEPS_OF_LOUDNESS.findIndex((s) => s[0] === n);
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }, mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

export const hasDynamics = (score) => score.bars.some((b) => b.dirs.some((d) => d.el.tag === 'direction' && d.el.all('direction-type').some((t) => t.get('dynamics') || t.get('wedge'))));

// The loudness of each bar as an ear hears it: the stronger notes decide, and a bar leans on its neighbours.
function loudness(score, notes, spans) {
  const raw = spans.map(() => []); let k = 0; for (const n of notes.slice().sort((a, b) => a.at - b.at)) { while (k + 1 < spans.length && spans[k + 1].t <= n.at) k++; raw[k].push(n.v); }
  const own = raw.map((v) => { if (!v.length) return null; v.sort((a, b) => b - a); return mean(v.slice(0, Math.max(1, Math.ceil(v.length * 0.4)))); });
  let last = own.find((v) => v !== null) ?? 64; const full = own.map((v) => (last = v ?? last)); return { own, smooth: full.map((v, i) => (full[Math.max(0, i - 1)] + 2 * v + full[Math.min(full.length - 1, i + 1)]) / 4) };
}
// Cut the piece where the loudness really changes: the fewest pieces that still explain it.
function pieces(v, price, least) {
  const n = v.length, S = [0], T = [0]; v.forEach((x, i) => { S.push(S[i] + x); T.push(T[i] + x * x); }); const cost = (a, b) => T[b] - T[a] - (S[b] - S[a]) ** 2 / (b - a), best = [0], from = [0];
  for (let b = 1; b <= n; b++) { best[b] = Infinity; for (let a = Math.max(0, b - 64); a < b; a++) { if (b - a < least && !(a === 0 && b === n)) continue; const c = best[a] + cost(a, b) + price; if (c < best[b]) { best[b] = c; from[b] = a; } } }
  const out = []; for (let b = n; b > 0; b = from[b]) { if (!Number.isFinite(best[b])) return [{ a: 0, b: n, v: mean(v) }]; out.unshift({ a: from[b], b, v: (S[b] - S[from[b]]) / (b - from[b]) }); } return out;
}
// What to write: { marks: [{ bar, name }], hairs: [{ from, to, up }] } in bars.
export function plan(score, notes, { price = 300, least = 2, reach = 1.25 } = {}) {
  const spans = score.play().spans, { own, smooth } = loudness(score, notes, spans), vs = notes.map((n) => n.v).sort((a, b) => a - b); if (spans.length < 2 || vs.length < 12 || vs[Math.floor(vs.length * 0.95)] - vs[Math.floor(vs.length * 0.05)] <= 6) return { marks: [], hairs: [] };
  // microphones and pianos differ, so half of a piece's overall level is taken as the recording and not the playing
  const lean = Math.max(-9, Math.min(9, (66 - med(smooth)) * 0.5)), mid = med(smooth), v = smooth.map((x) => mid + lean + (x - mid) * reach); let seg = pieces(v, price, least);
  const join = (i) => { const p = seg[i], q = seg[i + 1]; seg.splice(i, 2, { a: p.a, b: q.b, v: (p.v * (p.b - p.a) + q.v * (q.b - q.a)) / (q.b - p.a) }); };
  for (let i = 0; i + 1 < seg.length;) { if (nameOf(seg[i].v) === nameOf(seg[i + 1].v) || Math.abs(seg[i].v - seg[i + 1].v) < 6) { join(i); i = Math.max(0, i - 1); } else i++; }
  for (const s of seg) s.name = nameOf(s.v);
  // a staircase of short steps in one direction is one long hairpin
  const marks = [{ bar: seg[0].a, name: seg[0].name }], hairs = [];
  for (let i = 0; i + 1 < seg.length;) { const up = seg[i + 1].v > seg[i].v; let j = i + 1; while (j + 1 < seg.length && (seg[j + 1].v > seg[j].v) === up && seg[j].b - seg[j].a <= 3 && rank(seg[j + 1].name) !== rank(seg[j].name)) j++;
    const A = seg[i], B = seg[j], d = B.v - A.v; let start = seg[i + 1].a; for (const back of [1, 2, 3]) { const k = seg[i + 1].a - back; if (k <= A.a || (v[k] - A.v) * Math.sign(d) < Math.abs(d) * 0.22) break; start = k; }
    if (B.a - start >= 1 && Math.abs(d) >= 7) hairs.push({ from: start, to: B.a, up }); if (B.name !== marks[marks.length - 1].name) marks.push({ bar: B.a, name: B.name }); i = j; }
  // a swell and its fall inside an even stretch
  const busy = (a, b) => hairs.some((h) => h.from < b + 1 && h.to > a - 1) || marks.some((m) => m.bar > a - 1 && m.bar <= b); let free = -9;
  for (let k = 2; k + 2 < v.length; k++) { if (k - free < 6 || v[k] < v[k - 1] || v[k] <= v[k + 1] || own[k] === null) continue; if (v[k] - v[k - 2] < 9 || v[k] - v[k + 2] < 9 || busy(k - 2, k + 2)) continue; hairs.push({ from: k - 2, to: k, up: true }, { from: k, to: k + 2, up: false }); free = k; }
  return { marks, hairs: hairs.sort((a, b) => a.from - b.from) };
}

/* ---------- onto the page ---------- */
export const dynamicEl = (name) => { const d = new El('direction', { placement: 'below' }); d.add('direction-type').add('dynamics').add(name); d.add('staff', 1); return d; };
export const wedgeEl = (type) => { const d = new El('direction', { placement: 'below' }); d.add('direction-type').add('wedge', undefined, { type }); d.add('staff', 1); return d; };
export const wordsEl = (text, staff, place) => { const d = new El('direction', { placement: place }); d.add('direction-type').add('words', text, { 'font-style': 'italic' }); d.add('staff', staff); return d; };
const short = (r) => r < 0.42;

// take: the performance, as original() wants it. Answers how many marks were written; the caller re-reads the score.
export function shade(score, take) {
  if (hasDynamics(score) || score.parts.length > 1) return 0; const o = original(score, take), spans = score.play().spans, linked = o.notes.filter((n) => n.at !== null && n.ids.length); if (!linked.length || spans.length !== score.bars.length) return 0;
  const { marks, hairs } = plan(score, linked), put = new Map(), at = (bar, t, el, first) => { if (!put.has(bar)) put.set(bar, []); put.get(bar).push({ at: t, el, first }); };
  // a mark belongs to a note, not to the rest in front of it
  const firstNote = (bar) => { const ns = score.bars[bar].notes.filter((n) => !n.rest && !n.grace && !n.tied); return ns.length ? Math.min(...ns.map((n) => n.at)) : 0; };
  for (const m of marks) at(m.bar, firstNote(m.bar), dynamicEl(m.name)); for (const h of hairs) { at(h.from, marks.some((m) => m.bar === h.from) ? firstNote(h.from) + Q / 2 : 0, wedgeEl(h.up ? 'crescendo' : 'diminuendo')); at(h.to - 1, score.bars[h.to - 1].len, wedgeEl('stop'), true); }
  // the pedal: said once where it starts being used, and once more where it is left alone for a good while
  const downs = []; let on = null; for (const e of take.pedal || []) { if (e.v >= 64 && on === null) on = e.t; else if (e.v < 64 && on !== null) { downs.push([on, e.t]); on = null; } } if (on !== null) downs.push([on, o.length]);
  const held = spans.map((s) => { const a = o.warp.sec(s.t), b = o.warp.sec(s.t + s.len); return downs.reduce((t, [x, y]) => t + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0) / Math.max(0.01, b - a); }), wet = held.map((_, i) => mean(held.slice(Math.max(0, i - 1), i + 2)) > 0.45); let state = false;
  for (let i = 0; i < wet.length; i++) if (wet[i] !== state && wet.slice(i, i + 4).every((w) => w === wet[i]) && i + 3 < wet.length + (state ? 0 : 2)) { state = wet[i]; at(i, 0, wordsEl(state ? 'con Ped.' : 'senza Ped.', 2, 'below')); }
  // slowing down into the last bars
  const n = spans.length, slow = spans.map((s) => (o.warp.sec(s.t + s.len) - o.warp.sec(s.t)) / s.len), usual = med(slow.slice(Math.max(0, n - 14), n - 3)); if (n > 8 && slow[n - 2] > usual * 1.17 && slow[n - 2] >= slow[n - 3]) at(slow[n - 3] > usual * 1.1 && slow[n - 3] >= slow[n - 4] * 0.99 ? n - 3 : n - 2, 0, wordsEl('rit.', 1, 'above'));
  let count = 0; for (const [bar, list] of put) { const b = score.open(bar); for (const p of list.sort((x, y) => (y.first ? 1 : 0) - (x.first ? 1 : 0))) { b.pins.push({ el: p.el, at: p.at }); count++; } b.pins.sort((x, y) => x.at - y.at); score.close(b); }
  count += touches(score, linked, downs); if (count) score.index(); return count;
}
// Accents that stand well out of what is around them, and staccato where a hand keeps playing short with the pedal up.
function touches(score, notes, downs) {
  let count = 0; const wet = (t) => { let a = 0, b = downs.length - 1; while (a <= b) { const m = (a + b) >> 1; if (downs[m][1] < t) a = m + 1; else if (downs[m][0] > t) b = m - 1; else return true; } return false; };
  const add = (id, tag) => { const n = score.byId.get(id); if (!n) return; const root = score.bars[n.bar].notes.find((x) => x.staff === n.staff && x.voice === n.voice && x.at === n.at && !x.chord && !x.grace && !x.rest) || n; let nt = root.el.get('notations'); if (!nt) { nt = root.el.add('notations'); const at = root.el.kids.findIndex((k) => k.tag === 'lyric' || k.tag === 'play'); if (at >= 0) { root.el.kids.pop(); root.el.kids.splice(at, 0, nt); } } let ar = nt.get('articulations'); if (!ar) ar = nt.add('articulations'); if (!ar.get(tag)) { ar.add(tag); count++; } };
  for (const h of [0, 1]) {
    const by = new Map(); for (const n of notes) if (n.h === h) { if (!by.has(n.at)) by.set(n.at, []); by.get(n.at).push(n); } const line = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([at, ns]) => { const w = Math.max(...ns.map((n) => score.byId.get(n.ids[0])?.dur || Q)), sec = Math.max(...ns.map((n) => n.e - n.s)); return { at, ns, v: Math.max(...ns.map((n) => n.v)), id: ns[0].ids[0], bar: score.byId.get(ns[0].ids[0])?.bar, dur: w, sec, wet: ns.every((n) => wet(n.e - 0.01)), full: 0 }; });
    line.forEach((x, i) => { x.full = line[i + 1] ? Math.min(...line[i + 1].ns.map((n) => n.s)) - Math.min(...x.ns.map((n) => n.s)) : 0; });
    const strong = line.filter((x, i) => { const near = line.slice(Math.max(0, i - 6), i + 7).filter((y) => y !== x).map((y) => y.v); if (near.length < 6) return false; const m = med(near), dev = med(near.map((y) => Math.abs(y - m))); return x.v - m >= Math.max(17, dev * 3.2) && x.v >= 58; }), per = new Map(); for (const x of strong) per.set(x.bar, (per.get(x.bar) || 0) + 1); if (strong.length < line.length * 0.05) for (const x of strong) if (per.get(x.bar) === 1) add(x.id, 'accent');
    const dry = line.map((x) => !x.wet && x.full > 0.14 && x.full < 1.2 && x.dur <= Q && short(x.sec / x.full)); for (let i = 0; i < line.length;) { if (!dry[i]) { i++; continue; } let j = i; while (j < line.length && dry[j]) j++; if (j - i >= 4) for (let k = i; k < j; k++) add(line[k].id, 'staccato'); i = j; }
  }
  return count;
}

