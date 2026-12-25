// The dynamics, hairpins, words and pedal signs of a scanned page, put at the right beat of the right bar.
// Notes come first: every read note knows where it sits on the paper, so a mark takes the time of the notes around it.
import { El } from './xml.js';
import { Q } from './theory.js';
import { dynamicEl, wedgeEl, wordsEl } from './shade.js';
import { TEMPO_BPM } from './read-page.js';
const DYN = /^(p{1,4}|f{1,4}|m[pf]|sfz?|sffz|fz|rfz?|fp|sfp)$/;
// Music fonts give their dynamics private codes.
const CODES = { '\ue520': 'p', '\ue521': 'm', '\ue522': 'f', '\ue523': 'r', '\ue524': 's', '\ue525': 'z', '\ue52b': 'pp', '\ue52a': 'ppp', '\ue529': 'pppp', '\ue52c': 'mp', '\ue52d': 'mf', '\ue52f': 'ff', '\ue530': 'fff', '\ue531': 'ffff', '\ue534': 'fp', '\ue536': 'sf', '\ue537': 'sfp', '\ue539': 'sfz', '\ue53b': 'sffz' };
const WORD = /\b(cresc|crescendo|dim|dimin|diminuendo|decresc|decrescendo|rit|ritard|ritardando|riten|ritenuto|rall|rallentando|accel|accelerando|stretto|stringendo|smorz|smorzando|calando|morendo|perdendosi|a tempo|tempo|rubato|dolce|espress|espressivo|cantabile|legato|leggiero|marcato|sostenuto|semplice|sempre|sotto voce|mezza voce|una corda|tre corde|staccato|stacc|pesante|agitato|tranquillo|simile|poco|pi[uù]|meno|molto|subito|con (moto|brio|fuoco|anima|forza|grazia|ped)|expressif|douloureux)\b/i;
const PED = /^[*✱※米崇羊]?\s*[PSRLXK][ea][do]?[do]?[.,。:]?$/, STAR = /^[*✱※米崇羊来]$/;
export const plainMarks = (t) => [...t].map((c) => CODES[c] || c).join('').trim();

// pages: what the reader answered, info: one row per bar { page, box }, places: note id -> { bar, x }.
export function printedMarks(score, pages, info, places) {
  const cols = info.map(() => []); for (const [id, m] of Object.entries(places)) { const n = score.byId.get(id); if (n && !n.grace && Number.isFinite(m.x) && cols[n.bar]) cols[n.bar].push({ x: m.x, at: n.at }); }
  const points = cols.map((c, i) => { const by = new Map(); for (const p of c) { if (!by.has(p.at)) by.set(p.at, []); by.get(p.at).push(p.x); } const out = [...by].map(([at, xs]) => ({ at, x: xs.sort((a, b) => a - b)[xs.length >> 1] })).sort((a, b) => a.at - b.at).filter((p, k, all) => !k || p.x > all[k - 1].x); if (!out.length && info[i].box) out.push({ at: 0, x: info[i].box.x0 }); return out; });
  // the line of music a height on the page belongs to, and in it the bar under x
  const barAt = (page, y, x) => { let best = -1, bd = Infinity; info.forEach((b, i) => { if (b.page !== page || !b.box) return; const dy = Math.max(0, b.box.y0 - y, y - b.box.y1) / Math.max(0.002, b.unit), dx = Math.max(0, b.box.x0 - x, x - b.box.x1), d = dy * 10 + dx; if (d < bd) { bd = d; best = i; } }); return bd < 140 ? best : -1; };
  const snap = (i, x) => points[i].reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a), points[i][0])?.at ?? 0;
  const flow = (i, x) => { const p = points[i], end = { at: score.bars[i].len, x: info[i].box.x1 }, all = [...p, end]; if (!p.length || x <= p[0].x) return p[0]?.at ?? 0; for (let k = 1; k < all.length; k++) if (x < all[k].x) return Math.round((all[k - 1].at + (all[k].at - all[k - 1].at) * (x - all[k - 1].x) / Math.max(1e-6, all[k].x - all[k - 1].x)) / (Q / 4)) * Q / 4; return end.at; };
  const put = new Map(), add = (bar, at, el, first) => { if (!put.has(bar)) put.set(bar, []); put.get(bar).push({ at: Math.max(0, Math.min(score.bars[bar].len, at)), el, first }); }, got = { dynamics: 0, hairpins: 0, words: 0, pedal: 0 };
  const seat = (el, where) => { el.attrs.placement = where === 'above' ? 'above' : 'below'; const s = el.get('staff'); if (s) s.text = where === 'below' ? '2' : '1'; return el; };
  pages.forEach((page, pi) => {
    const all = (page.letters || []).map((t) => ({ ...t, text: plainMarks(t.text) })), count = {};
    // Older PDFs number their music signs any way they like, so an "f" there may be a rest, and to a reader of pictures a beam can look like one. A letter that keeps landing on the staff, or twice in one bar, is not a dynamic.
    for (const t of all) if (DYN.test(t.text)) { const x = (t.x0 + t.x1) / 2, y = (t.y0 + t.y1) / 2, c = count[t.font + t.text] ||= { on: 0, bars: new Map() }, b = barAt(pi, y, x); if (onLines(page, x, y)) c.on++; if (b >= 0) c.bars.set(b, (c.bars.get(b) || 0) + 1); }
    const own = all.filter((t) => { const c = count[t.font + t.text]; return !c || (c.on < 2 && ![...c.bars.values()].some((n) => n > 2) && [...c.bars.values()].filter((n) => n > 1).length < 2); }), typed = own.some((t) => t.typed && DYN.test(t.text)), worded = own.some((t) => t.typed && WORD.test(t.text)), seen = [], peds = [], once = new Set();
    for (const t of own.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
      const y = (t.y0 + t.y1) / 2, x = (t.x0 + t.x1) / 2, bar = barAt(pi, y, x); if (bar < 0) continue; const b = info[bar], unit = b.unit, inside = y > b.box.y0 && y < b.box.y1, where = t.where || (inside ? 'between' : y < b.box.y0 ? 'above' : 'below'); if (seen.some((s) => s.bar === bar && s.text === t.text && Math.abs(s.x - x) < 0.02 && Math.abs(s.y - y) < unit * 3)) continue;
      let text = t.text.replace(/^[\d\s:;.,°]+(?=\p{L})/u, '').replace(/[\s\-–—_.]*[-–—_]+$/, '').trim(), lead = /^(p{1,3}|f{1,3}|m[pf]|sf)\s+(?=\p{L}{3})/.exec(text); const note = () => seen.push({ bar, text: t.text, x, y });
      const dyn = (d, xx) => { note(); const at = snap(bar, xx), k = `${bar}|${at}|${d}`; if (once.has(k)) return; once.add(k); add(bar, at, seat(dynamicEl(d), where)); got.dynamics++; };
      if (!t.typed && DYN.test(text) && onLines(page, x, y)) continue;
      if (DYN.test(text)) { if (t.typed || (!typed && text.length < 4 && t.score >= (text.length > 1 ? 0.55 : 0.9) && t.text === text)) dyn(text, x); continue; }
      if (lead && (t.typed || !typed)) { dyn(lead[1], t.x0); text = text.slice(lead[0].length); }
      if (PED.test(text) && where !== 'above' && t.score >= 0.6) { peds.push({ bar, x: t.x0, y, on: true }); note(); continue; } if (STAR.test(text) && where !== 'above') { peds.push({ bar, x, y, on: false }); continue; }
      if (!WORD.test(text) || (worded && !t.typed) || text.length > 40 || (t.score ?? 1) < 0.75 || (pi === 0 && y < info[0].box.y0 && bar === 0 && TEMPO_BPM.some(([re]) => re.test(text)))) continue;   // the first tempo word is kept by the heading
      add(bar, flow(bar, t.x0), seat(wordsEl(text, 1, 'above'), where)); got.words++; note();
    }
    for (const h of page.hairs || []) { const a = barAt(pi, h.y, h.x0 + 0.004), z = barAt(pi, h.y, h.x1 - 0.004); if (a < 0 || z < a || info[a].box.y0 !== info[z].box.y0) continue; const from = snapFrom(points[a], h.x0, info[a].unit), to = flow(z, h.x1); if (z === a && to <= from) continue; const num = String(1 + (got.hairpins % 6)), w = seat(wedgeEl(h.up ? 'crescendo' : 'diminuendo'), h.where), e = seat(wedgeEl('stop'), h.where); for (const el of [w, e]) el.get('direction-type').get('wedge').attrs.number = num; add(a, from, w); add(z, to, e, true); got.hairpins++; }
    // a pedal sign holds until its star, or until the next sign, and never past the line it is printed on
    peds.sort((p, q) => p.bar - q.bar || p.x - q.x); const at = (p) => flow(p.bar, p.x), when = (p) => p.bar * 1e6 + at(p); peds.filter((p) => p.on).forEach((p, i, on) => { const next = on[i + 1], star = peds.find((q) => !q.on && when(q) > when(p) && (!next || when(q) <= when(next))), end = star ? { bar: star.bar, at: at(star) } : next && next.bar - p.bar <= 1 ? { bar: next.bar, at: at(next) } : { bar: p.bar, at: score.bars[p.bar].len }; if (end.bar === p.bar && end.at <= at(p)) return; add(p.bar, snap(p.bar, p.x), pedalEl('start')); add(end.bar, end.at, pedalEl('stop'), true); got.pedal++; });
  });
  for (const [bar, list] of put) { const o = score.open(bar); for (const p of list.sort((x, y) => (y.first ? 1 : 0) - (x.first ? 1 : 0))) o.pins.push({ el: p.el, at: p.at }); o.pins.sort((x, y) => x.at - y.at); score.close(o); }
  if (put.size) score.index(); return got;
}
function onLines(page, x, y) { return (page.staves || []).some((s) => { if (x < s.box.x0 || x > s.box.x1) return false; const g = s.grid.reduce((a, q) => (Math.abs(q.x - x) < Math.abs(a.x - x) ? q : a), s.grid[0]).y; for (let k = 0; k + 4 < g.length; k += 5) if (y > g[k] - s.unit * 0.2 && y < g[k + 4] + s.unit * 0.2) return true; return false; }); }
// A hairpin starts at the note it is printed under, which may begin a little before its point.
function snapFrom(points, x, unit) { let a = points[0]?.at ?? 0; for (const p of points) if (p.x <= x + unit * 1.4) a = p.at; return a; }
const pedalEl = (type) => { const d = new El('direction', { placement: 'below' }); d.add('direction-type').add('pedal', undefined, { type, line: 'no', sign: 'yes' }); d.add('staff', 2); return d; };
