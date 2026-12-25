// From what the page reader saw (a stream of symbols per staff) to bars, voices and notes, plus a list of doubts for the
// review screen: every note keeps where it sits on the page and how sure the reader was, and every bar is added up.
import { Q, STEPS, TYPE_TICKS, barTicks, diatonic, keyAlter, plainLength } from './theory.js';
import { newId } from './write.js';
const KERN = { 0: 'breve', 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th', 128: '128th' };
const ALT = { '#': 1, '##': 2, b: -1, bb: -2 };
const SURE = 0.9;   // the rhythm head was trained to top out here

function lengthOfToken(r) {   // note_8. , rest_4 , note_12 (a triplet eighth), note_16G (grace)
  const m = /^(?:note|rest)_(\d+)(G?)(\.*)$/.exec(r.replace(/^(\w+_\d+)(\.+)G$/, '$1G$2')); if (!m) return null;
  const k = +m[1], dots = m[3].length; let base = k, tuplet;
  if (!KERN[k]) { base = 1; while (base * 2 <= k) base *= 2; const g = gcd(k, base); let a = k / g, n = base / g; if (a === 3 && n === 2 || a === 5 || a === 7 || a === 9 || a === 11 || a === 13) tuplet = { a, n }; else tuplet = { a, n }; }
  let t = TYPE_TICKS[KERN[base]], add = t; for (let i = 0; i < dots; i++) { add /= 2; t += add; }
  if (k === 0) t = TYPE_TICKS.whole;
  return { type: k === 0 ? 'whole' : KERN[base], dots, tuplet, grace: !!m[2], dur: tuplet ? t * tuplet.n / tuplet.a : t, whole: k === 0 };
}
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };

/* ---------- where each note sits on the page ---------- */
const CLEF_BOTTOM = { G2: diatonic({ step: 'E', oct: 4 }), F4: diatonic({ step: 'G', oct: 2 }), C3: diatonic({ step: 'F', oct: 3 }), C4: diatonic({ step: 'D', oct: 3 }), C1: diatonic({ step: 'C', oct: 4 }), C2: diatonic({ step: 'A', oct: 3 }), F3: diatonic({ step: 'B', oct: 2 }), F5: diatonic({ step: 'E', oct: 2 }), G1: diatonic({ step: 'G', oct: 4 }), C5: diatonic({ step: 'B', oct: 2 }) };
function linesAt(grid, x) { let a = grid[0], b = grid[grid.length - 1]; if (x <= a.x) return a.y; if (x >= b.x) return b.y; for (let i = 1; i < grid.length; i++) if (grid[i].x >= x) { a = grid[i - 1]; b = grid[i]; break; } const f = (x - a.x) / Math.max(1e-6, b.x - a.x); return a.y.map((y, i) => y + (b.y[i] - y) * f); }
function expectedY(staff, note, lower, x, clef) {
  const y = linesAt(staff.grid, x), five = y.length === 10 ? (lower ? y.slice(5) : y.slice(0, 5)) : y, gap = (five[4] - five[0]) / 8;
  return five[4] - (diatonic(note) - (CLEF_BOTTOM[clef] ?? CLEF_BOTTOM[lower ? 'F4' : 'G2'])) * gap;
}
// Give every read note the printed notehead it most likely came from. The reader's own idea of x is only roughly right, so all
// the notes of one column vote together.
function placeNotes(staff, cols, aspect) {
  const u = staff.unit, ux = u * aspect, heads = [];
  for (const h of staff.heads) if (!heads.some((o) => Math.abs(o.x - h.x) < ux * 0.35 && Math.abs(o.y - h.y) < u * 0.35)) heads.push({ ...h, used: null });   // both staves of a pair may report one head   // one staff space, in page widths
  let prev = -1;
  for (const c of cols) {
    if (!c.notes.length) continue;
    const xs = c.syms.filter((s) => s.r !== 'chord' && s.x != null).map((s) => s.x).sort((a, b) => a - b), guess = xs[xs.length >> 1] ?? prev;
    let best = null;
    const tries = heads.filter((h) => !h.used && h.x > prev - ux * 0.6 && Math.abs(h.x - guess) < ux * 9).map((h) => h.x); tries.push(guess);
    for (const x0 of tries) {
      let cost = Math.abs(x0 - guess) / ux * 0.16, hit = [];
      for (const n of c.notes) {
        const y = expectedY(staff, n.p, n.lower, x0, n.clef); let m = null;
        for (const h of heads) { if (h.used || hit.includes(h)) continue; const dx = Math.abs(h.x - x0) / ux, dy = Math.abs(h.y - y) / u; if (dx < 1.7 && dy < 0.75) { const d = dy * 1.4 + dx * 0.4; if (!m || d < m.d) m = { h, d }; } }
        if (m) { cost += m.d - 1.5; hit.push(m.h); } else hit.push(null);
      }
      cost /= Math.sqrt(c.notes.length);
      if (!best || cost < best.cost) best = { cost, hit, x0 };
    }
    c.notes.forEach((n, i) => { const h = best.hit[i]; if (h) { h.used = n; n.x = h.x; n.y = h.y; n.size = h.rel; n.seen = true; } else { n.x = best.x0; n.y = expectedY(staff, n.p, n.lower, best.x0, n.clef); n.seen = false; } });
    c.x = best.x0; prev = Math.max(prev, c.x);
  }
  return heads.filter((h) => !h.used);
}

/* ---------- one staff (or grand staff) into columns, cut at the barlines ---------- */
function toBars(staff, aspect) {
  const bars = []; let cur = { cols: [], marks: [] }, key = 0, clef = { upper: 'G2', lower: 'F4' }, join = false, all = [];
  const push = () => { bars.push(cur); cur = { cols: [], marks: [] }; };
  for (const s of staff.symbols) {
    if (s.r === 'chord') { join = true; continue; }
    const lower = staff.grand ? s.at === 'lower' : staff.lowerStaff;
    if (/^(note|rest)_/.test(s.r)) {
      if (/m$/.test(s.r)) { cur.multiRest = +s.r.match(/\d+/)[0]; join = false; continue; }
      const len = lengthOfToken(s.r); if (!len) { join = false; continue; }
      let c = cur.cols[cur.cols.length - 1];
      if (!join || !c || c.closed) { c = { syms: [], notes: [], ev: [] }; cur.cols.push(c); all.push(c); }
      join = false; c.syms.push(s);
      const isRest = s.r.startsWith('rest') || !/^[A-G]\d/.test(s.p);
      const conf = Math.min(1, s.cr / SURE), e = { lower, len, rest: isRest, sym: s, conf };
      if (!isRest) { const p = { step: s.p[0], oct: +s.p[1], alter: ALT[s.l] || 0 };
        const n = { id: newId(), p, lower, clef: lower ? clef.lower : clef.upper, key, conf: Math.min(conf, s.cp, s.cl, s.ca), cr: conf, cp: s.cp, cl: s.cl, alt: s.altP || s.altR, a: s.a, s: s.s, x: s.x }; e.note = n; c.notes.push(n); }
      c.ev.push(e); continue;
    }
    join = false; const last = cur.cols[cur.cols.length - 1]; if (last) last.closed = true;
    if (s.r.startsWith('clef_')) { const cl = s.r.slice(5); clef[lower ? 'lower' : 'upper'] = cl; cur.marks.push({ k: 'clef', lower, sign: cl[0], line: +cl[1], col: cur.cols.length }); }
    else if (s.r.startsWith('keySignature_')) { key = +s.r.slice(13); cur.marks.push({ k: 'key', v: key, col: cur.cols.length, conf: Math.min(1, s.cr / SURE) }); }
    else if (s.r.startsWith('timeSignature/')) cur.marks.push({ k: 'time', den: +s.r.slice(14), col: cur.cols.length });
    else if (s.r === 'repeatStart') { if (cur.cols.length) push(); cur.start = 'repeat'; cur.x0 = s.x; }
    else if (s.r.startsWith('volta')) { if (s.r === 'voltaStart') cur.voltaStart = true; else { const b = cur.cols.length ? cur : bars[bars.length - 1] || cur; b.voltaStop = s.r === 'voltaStop' ? 'stop' : 'open'; } }
    else if (/barline|repeat/.test(s.r)) {
      cur.end = s.r === 'repeatEnd' || s.r === 'repeatEndStart' ? 'repeat' : s.r === 'doublebarline' ? 'double' : s.r === 'bolddoublebarline' ? 'final' : null; cur.x1 = s.x;
      if (cur.cols.length || cur.multiRest) push(); else if (bars.length) { const b = bars[bars.length - 1]; b.end = cur.end || b.end; const keep = cur; cur = { cols: [], marks: keep.marks }; }
      if (s.r === 'repeatEndStart') cur.start = 'repeat';
    }
  }
  if (cur.cols.length) push(); else if (cur.voltaStop && bars.length) bars[bars.length - 1].voltaStop = cur.voltaStop;
  const missed = checkHeights(staff, all, placeNotes(staff, all, aspect), aspect);
  return { bars, missed };
}

/* ---------- when does each column sound? ---------- */
// A new column starts where some voice's previous note ends. Usually that is the earliest ending; when it is not (a voice that
// simply stops), a small search finds the reading where the bar adds up. Each hand is also added up on its own: in print a
// staff is never silent without a rest, so a hole means something was misread.
export function timeColumns(cols, want, width = 40) {
  let beam = [{ t: 0, ends: [], times: [], cov: [0, 0], stops: [[], []], cost: 0, holes: 0 }];
  for (const [i, c] of cols.entries()) {
    const real = c.ev.filter((e) => !e.len.grace && !e.fill), next = [];
    for (const b of beam) {
      const later = [...new Set(b.ends.filter((e) => e > b.t))].sort((x, y) => x - y);
      if (!real.length) { next.push({ ...b, times: [...b.times, i === 0 ? 0 : later[0] ?? b.t] }); continue; }
      const opts = i === 0 || !b.ends.length ? [b.t] : later.slice(0, 4);
      (opts.length ? opts : [b.t]).forEach((t, k) => {
        const cov = b.cov.slice(); let holes = 0, over = 0; const ends = b.ends.filter((e) => e > t);
        for (const st of [0, 1]) if (real.some((e) => +e.lower === st)) { if (cov[st] < t) holes += (t - cov[st]) / Q; else if (cov[st] > t && !b.stops[st].includes(t)) holes += 0.3; }   // a note that starts while every voice of its staff is still busy
        const stops = b.stops.map((x) => x.slice());
        for (const e of real) { const end = t + (e.len.whole && want ? Math.max(want - t, 0) : e.len.dur); ends.push(end); stops[+e.lower].push(end); cov[+e.lower] = Math.max(cov[+e.lower], end); if (want && end > want) over = Math.max(over, (end - want) / Q); }
        next.push({ t, ends, cov, stops, times: [...b.times, t], holes: b.holes + holes, cost: b.cost + k * 0.7 + (holes ? 0.8 + holes : 0) + (over ? 2 + over : 0) });
      });
    }
    next.sort((x, y) => x.cost - y.cost || x.t - y.t); beam = next.slice(0, width);
  }
  const used = [0, 1].filter((st) => cols.some((c) => c.ev.some((e) => +e.lower === st && !e.len.grace && !e.fill)));
  const done = beam.map((b) => { const end = Math.max(0, ...b.cov); let miss = 0; for (const st of used) miss += Math.abs((want || end) - b.cov[st]) / Q;
    return { ...b, end, miss, total: b.cost + (miss ? 1 + miss * 2 : 0) }; }).sort((a, b) => a.total - b.total);
  return done[0] || { times: [], end: 0, cov: [0, 0], total: 0, miss: 0, holes: 0 };
}
const naive = (cols) => timeColumns(cols, 0).end;

// When a bar does not add up, try the small changes a careful proofreader would try: the reader's own second choice, a run of
// triplets printed without its 3, a dot, a tiny notehead that is a grace note, two stacked notes that belong side by side.
// Every change has a price, and a change is kept only when it buys a bar that adds up better than it did.
const EVEN = 0.01;
function repair(cols, want, dry) {   // dry: only say how well it could be made to fit
  const base = timeColumns(cols, want); if (base.total < EVEN || !cols.length) return dry ? base.total : { ...base, changed: [] };
  const same = (a, b) => a.type === b.type && a.dots === b.dots && !!a.tuplet === !!b.tuplet && a.grace === b.grace, up = (t, k) => Object.keys(TYPE_TICKS).find((x) => TYPE_TICKS[x] === TYPE_TICKS[t] * k);
  const mk = (type, dots) => ({ type, dots, grace: false, dur: plainDur({ type, dots }) }), tripled = (l) => ({ ...l, tuplet: { a: 3, n: 2 }, dur: plainDur(l) * 2 / 3 }), untripled = (l) => ({ ...l, tuplet: undefined, dur: plainDur(l) });
  const relen = (group, f, cost, id) => ({ id, cost, group, run() { const old = group.map((e) => e.len); group.forEach((e) => { e.len = f(e.len); }); return () => group.forEach((e, i) => { e.len = old[i]; }); } });
  const listMoves = () => { const mv = [];
    cols.forEach((c, ci) => {
      for (const st of [0, 1]) { const seen = []; for (const e of c.ev) { if (+e.lower !== st || e.fill || e.len.whole || seen.some((l) => same(l, e.len))) continue; seen.push(e.len);
        const group = c.ev.filter((x) => +x.lower === st && same(x.len, e.len)), conf = Math.min(...group.map((x) => x.conf)), l = e.len, k = `${ci}.${st}.${seen.length}`, add = (len, cost, w) => mv.push(relen(group, () => len, cost, k + w));
        const alt = e.sym.altR && e.sym.altR.slice(0, 4) === e.sym.r.slice(0, 4) && lengthOfToken(e.sym.altR); if (alt && !same(alt, l)) add(alt, 0.15 + Math.max(0, conf - 0.5), 'a');
        if (l.grace) { if (conf < 0.9) add(mk(l.type, l.dots), 1.1, 'g'); continue; }
        if (!e.rest) add({ ...l, grace: true }, group.every((x) => x.note && x.note.size && x.note.size < 0.78) ? 0.25 : 1.8, 'G');
        if (!l.tuplet) { if (l.dots) add(mk(l.type, l.dots - 1), 0.7 + conf * 0.6, 'd'); else add(mk(l.type, 1), 0.7 + conf * 0.6, 'D'); if (up(l.type, 2)) add(mk(up(l.type, 2), l.dots), 0.9 + conf, 'u'); if (up(l.type, 0.5)) add(mk(up(l.type, 0.5), l.dots), 0.9 + conf, 'v'); } } }
      const hi = c.ev.filter((e) => !e.lower), lo = c.ev.filter((e) => e.lower), unseen = c.notes.some((n) => !n.seen);
      const split = (first, second, w) => { if (ci && first.length && second.length) mv.push({ id: ci + w, cost: unseen ? 0.45 : 1.1, group: second, run() { const at = cols.indexOf(c); cols.splice(at, 1, { ...c, ev: first, notes: first.map((e) => e.note).filter(Boolean) }, { ...c, ev: second, notes: second.map((e) => e.note).filter(Boolean) }); return () => cols.splice(cols.findIndex((x) => x.ev === first), 2, c); } }); };
      split(lo, hi, 's'); split(hi, lo, 'S');
      const nx = cols[ci + 1]; if (nx && c.x != null && nx.x != null) mv.push({ id: ci + 'j', cost: nx.ev.some((e) => e.sym.altR === 'chord') || Math.abs(nx.x - c.x) < 0.006 ? 0.4 : 1.6, group: nx.ev, run() { const at = cols.indexOf(c), both = { ...c, ev: [...c.ev, ...nx.ev], notes: [...c.notes, ...nx.notes] }; cols.splice(at, 2, both); return () => cols.splice(cols.indexOf(both), 1, c, nx); } });
    });
    for (const st of [0, 1]) {   // runs of equal notes as a whole, because one wrong triplet drags its neighbours along
      let run = []; const flush = () => { const n = run.length; if (n) { const g = run.flat(); if (run[0][0].len.tuplet) mv.push(relen(g, untripled, n % 3 ? 0.35 : 1.4, st + 'p' + cols.findIndex((c) => c.ev.includes(run[0][0])))); else if (n % 3 === 0) mv.push(relen(g, tripled, n >= 6 ? 0.8 : 1.3, st + 't' + cols.findIndex((c) => c.ev.includes(run[0][0])))); else if (n > 3) { mv.push(relen(run.slice(0, 3).flat(), tripled, 1.5, st + 'tf'), relen(run.slice(-3).flat(), tripled, 1.5, st + 'tl')); } } run = []; };
      for (const c of cols) { const g = c.ev.filter((e) => +e.lower === st && !e.len.grace && !e.len.whole); if (!g.length) continue; const l = g[0].len, ok = g.every((e) => same(e.len, l)) && !l.dots && TYPE_TICKS[l.type] < Q * 2; if (run.length && (!ok || !same(run[0][0].len, l))) flush(); if (ok) run.push(g); } flush();
    }
    return mv; };
  let states = [{ ms: [], cost: 0, r: base, j: base.total }], best = states[0];
  const replay = (ids) => { const undo = [], used = []; for (const id of ids) { const m = listMoves().find((x) => x.id === id); if (!m) break; used.push(m); undo.push(m.run()); } return { used, back: () => { while (undo.length) undo.pop()(); } }; };
  for (let depth = 0; depth < 4 && best.r.total > EVEN; depth++) {
    const next = [];
    for (const s of states) { const { back } = replay(s.ms);
      for (const m of listMoves()) { if (s.cost + m.cost >= best.j || s.ms.includes(m.id)) continue; const undo = m.run(), r = timeColumns(cols, want, 10); undo(); const j = r.total + s.cost + m.cost; next.push({ ms: [...s.ms, m.id], cost: s.cost + m.cost, r, j }); }
      back(); }
    next.sort((x, y) => x.j - y.j); states = next.slice(0, 5); if (!states.length) break; if (states[0].j < best.j - 0.05) best = states[0]; else if (depth > 1) break;
  }
  if (!best.ms.length || (best.r.total > EVEN && best.j > base.total * 0.7)) return dry ? base.total : { ...base, changed: [] };
  if (dry) return best.j;
  const { used } = replay(best.ms); return { ...timeColumns(cols, want), changed: used.flatMap((m) => m.group) };
}
const half0 = (type) => TYPE_TICKS[type];
const plainDur = (l) => { let t = TYPE_TICKS[l.type], a = t; for (let i = 0; i < l.dots; i++) { a /= 2; t += a; } return t; };

/* ---------- second opinion on pitch ---------- */
// The reader names pitches from the look of the whole line; the printed notehead says exactly which line or space it is on.
// Where a note has no head and a spare head sits in the same column, the paper wins, and the review says so.
function checkHeights(staff, cols, spare, aspect) {
  const u = staff.unit, ux = u * aspect, fixes = []; let run = [];
  const settle = () => { for (const f of run) fixes.push(f); run = []; };
  for (const c of cols) {
    const lost = c.notes.filter((n) => !n.seen), here = spare.filter((h) => !h.taken && Math.abs(h.x - c.x) < ux * 1.8);
    for (const n of lost) {
      const y = linesAt(staff.grid, c.x), five = y.length === 10 ? (n.lower ? y.slice(5) : y.slice(0, 5)) : y, gap = (five[4] - five[0]) / 8, bottom = CLEF_BOTTOM[n.clef] ?? CLEF_BOTTOM[n.lower ? 'F4' : 'G2'];
      const cand = here.filter((h) => !h.taken).map((h) => { const exact = bottom + (five[4] - h.y) / gap, own = diatonic(n.p), oct = [own - 7, own + 7].find((o) => Math.abs(o - exact) < 0.9), d = oct ?? Math.round(exact); return { h, d, off: oct !== undefined ? 0 : Math.abs(exact - d), jump: d - diatonic(n.p) }; }).filter((k) => k.off < 0.36 && Math.abs(k.jump) <= 9 && !c.notes.some((o) => o !== n && o.lower === n.lower && diatonic(o.p) === k.d)).sort((a, b) => (a.jump % 7 === 0 ? 0 : 1) - (b.jump % 7 === 0 ? 0 : 1) || Math.abs(a.jump) - Math.abs(b.jump))[0];
      if (cand && cand.jump) { cand.h.taken = true; run.push({ n, ...cand, step: STEPS[((cand.d % 7) + 7) % 7], oct: Math.floor(cand.d / 7) }); }
    }
  }
  settle();
  const octave = fixes.filter((f) => Math.abs(f.jump) === 7), sureOctave = octave.length && octave.every((f) => f.n.cp > 0.97);
  for (const f of fixes) {
    f.n.x = f.h.x; f.n.y = f.h.y; f.h.used = f.n;
    if (Math.abs(f.jump) === 7 && sureOctave) { f.n.octaveMark = true; continue; }   // consistently sure and exactly an octave off: probably an 8va line
    f.n.was = { ...f.n.p }; f.n.p = { step: f.step, oct: f.oct, alter: f.step === f.n.p.step ? f.n.p.alter : keyAlter(f.n.key || 0, f.step) }; f.n.moved = true;
  }
  return spare.filter((h) => !h.used);
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
// The most common length among bars, leaning on plain bar lengths.
function usualLength(ends) { const n = new Map(); for (const e of ends) if (e > 0) n.set(e, (n.get(e) || 0) + 1); let best = [0, 0]; for (const [e, c] of n) if (c > best[1] || (c === best[1] && e > best[0])) best = [e, c]; return best[0] || Q * 4; }

/* ---------- the whole piece ---------- */
// pages: the worker's results in order. Answers { sheet, marks: {noteId: {...}}, bars: [{page, box, flags}], notes: [strings for the person] }
export function assemble(pages) {
  const bars = [], marks = {}, say = [], missed = [];
  let dropped = 0;
  for (const [pi, page] of pages.entries()) {
    const aspect = page.height / page.width, systems = [];
    for (const s of page.staves) { (systems[s.system] = systems[s.system] || []).push(s); const z = s.heads.map((h) => h.s).filter(Boolean), mid = z.length > 4 ? median(z) : 0; if (mid) for (const h of s.heads) h.rel = h.s / mid; }
    for (const sys of systems.filter(Boolean)) {
      sys.sort((a, b) => a.voice - b.voice);
      let use = sys.filter((s) => s.grand);
      if (use.length) { dropped += sys.length - 1; use = [use[use.length - 1]]; } else if (sys.length > 2) { dropped += sys.length - 2; use = sys.slice(-2); } else use = sys;
      use.forEach((s, i) => { s.lowerStaff = i === 1; });
      const read = use.map((s) => toBars(s, aspect)), n = Math.max(...read.map((r) => r.bars.length));
      const y0 = Math.min(...use.map((s) => s.box.y0)), y1 = Math.max(...use.map((s) => s.box.y1)), sx0 = Math.min(...use.map((s) => s.box.x0)), sx1 = Math.max(...use.map((s) => s.box.x1));
      const reach = use[0].unit * 4.5; read.forEach((r) => r.missed.forEach((h) => { if (h.y > y0 - reach && h.y < y1 + reach && !(h.rel && h.rel < 0.7)) missed.push({ page: pi, ...h, y0, y1 }); }));
      if (use.length === 1 && !use[0].grand && page.staves.some((s) => s.grand)) say.push(`Page ${pi + 1}, line ${sys[0].system + 1}: only one hand was found.`);
      if (read.length === 2 && read[0].bars.length !== read[1].bars.length) say.push(`Page ${pi + 1}: the two hands were read with a different number of bars on one line.`);
      for (let i = 0; i < n; i++) {
        const parts = read.map((r) => r.bars[i]).filter(Boolean), first = parts[0], xs = parts.flatMap((p) => p.cols.map((c) => c.x)).filter((x) => x != null);
        const g = (k) => parts.map((p) => p[k]).find((v) => v);
        bars.push({ parts: parts.map((p) => p.cols), marks: parts.flatMap((p) => p.marks), start: g('start'), end: g('end'), voltaStart: g('voltaStart'), voltaStop: g('voltaStop'), multiRest: g('multiRest'), page: pi, unit: use[0].unit,
          newSystem: i === 0 && bars.length > 0, sys: { x0: sx0, x1: sx1, y0, y1 }, minX: xs.length ? Math.min(...xs) : null, maxX: xs.length ? Math.max(...xs) : null, i, n, first });
      }
    }
  }
  // the box of each bar on the page: halfway between the last note of one bar and the first of the next is close enough to a barline
  bars.forEach((b, i) => { const nx = bars[i + 1], pv = bars[i - 1];
    b.box = { x0: b.i === 0 ? b.sys.x0 : pv && pv.box ? pv.box.x1 : b.sys.x0, x1: b.i === b.n - 1 || !nx || nx.minX == null || b.maxX == null ? b.sys.x1 : b.maxX + (nx.minX - b.maxX) * 0.52, y0: b.sys.y0, y1: b.sys.y1 }; });

  bars.forEach((b) => b.parts.forEach((cols) => { for (const lower of [false, true]) { const ev = cols.flatMap((c) => c.ev).filter((e) => e.lower === lower); if (ev.length === 1 && ev[0].rest && cols.flatMap((c) => c.ev).length > 1) ev[0].fill = true; } }));
  /* metre: the page gives the lower number; the upper one comes from how long the bars are */
  bars.forEach((b) => { b.raw = Math.max(0, ...b.parts.map(naive)); });
  const sections = []; bars.forEach((b, i) => { const t = b.marks.find((m) => m.k === 'time' ); if (i === 0 || (t && (t.den !== sections[sections.length - 1].den || true) )) sections.push({ from: i, den: t ? t.den : 4, given: !!t }); });
  sections.forEach((s, k) => { s.to = k + 1 < sections.length ? sections[k + 1].from : bars.length;
    const len = usualLength(bars.slice(s.from, s.to).map((b) => b.raw)); let beats = len * s.den / (Q * 4); if (!Number.isInteger(beats)) { if (Number.isInteger(beats * 2) && s.den < 16) { s.den *= 2; beats *= 2; } else beats = Math.max(1, Math.round(beats)); }
    s.time = [beats, s.den]; s.len = barTicks(s.time); });
  // two sections with the same metre are one
  const clefNow = {}, sheetBars = [], info = []; let key = null, time = null, volta = 0, lastVolta = -9;
  bars.forEach((b, i) => {
    const s = sections.filter((x) => x.from <= i).pop(), out = { voices: [], len: s.len }, flags = [];
    const k = b.marks.find((m) => m.k === 'key'); if (k && k.v !== key) { out.key = key = k.v; } else if (i === 0) out.key = key = 0;
    if (!time || time[0] !== s.time[0] || time[1] !== s.time[1]) out.time = time = s.time;
    const nearRepeat = b.end === 'repeat' || b.end === 'double' || b.start === 'repeat' || (bars[i - 1] && /repeat|double/.test(bars[i - 1].end || '')) || b.voltaStart || b.voltaStop, mayBeShort = i === 0 || i === bars.length - 1 || nearRepeat;
    const plain = b.parts.map((cols) => timeColumns(cols, 0)), full = b.parts.map((cols) => timeColumns(cols, s.len)), short = mayBeShort && full.some((t) => t.total > 0.01) && plain.every((t) => t.total < 0.01 && t.end === plain[0].end) && plain[0].end < s.len;
    // an upbeat that was misread: it still ends where one of the two hands says it ends
    let want = s.len; if (mayBeShort && !short && plain.every((t) => t.end < s.len * 0.8)) { const j = (w) => b.parts.reduce((a, cols) => a + repair(cols, w, true), 0); let low = j(s.len); for (const w of new Set(plain.flatMap((t) => t.cov))) if (w > 0 && w < s.len && w % (Q / 4) === 0) { const v = j(w) + 0.1; if (v < low && v < 1) { low = v; want = w; } } }
    const timed = b.parts.map((cols, pi) => short ? { cols, ...plain[pi], changed: [] } : { cols, ...repair(cols, want) }), end = Math.max(0, ...timed.map((t) => t.end));
    for (const t of timed) for (const e of t.changed) if (e.note) e.note.relength = true;
    // a short first bar is an upbeat; a short last bar completes it; short halves around a repeat are normal
    if (i === 0 && end < s.len && end > 0) { out.pickup = true; out.len = end; }
    else if ((i === bars.length - 1 || nearRepeat) && end < s.len && end > 0) out.len = end;
    else if (end !== s.len && end > 0) { flags.push({ kind: 'sum', got: end, want: s.len }); if (end > s.len) out.len = end; }
    else if (timed.some((t) => t.total > 0.5)) flags.push({ kind: 'gap' });
    const seenClef = new Set();
    for (const m of b.marks.filter((m) => m.k === 'clef')) { const at = m.col === 0 ? 0 : (timed[m.lower && timed[1] ? 1 : 0].times[m.col] ?? out.len); if (at < out.len) (out.clefs = out.clefs || []).push({ staff: m.lower ? 2 : 1, sign: m.sign, line: m.line, at }); seenClef.add(m.lower); }
    if (i === 0) for (const l of [false, true]) if (!seenClef.has(l)) (out.clefs = out.clefs || []).push({ staff: l ? 2 : 1, sign: l ? 'F' : 'G', line: l ? 4 : 2, at: 0 });
    // every printed line repeats its clef; only a real change is written down
    if (out.clefs) { out.clefs = out.clefs.sort((a, c) => a.at - c.at).filter((c) => { const v = c.sign + c.line, same = clefNow[c.staff] === v; clefNow[c.staff] = v; return !same; }); if (!out.clefs.length) delete out.clefs; }
    if (b.start) out.start = b.start; if (b.end) out.end = b.end; if (b.newSystem) out.newSystem = false;
    if (b.voltaStart) { volta = i === lastVolta + 1 ? volta + 1 : 1; out.volta = { n: volta, start: true }; }
    if (b.voltaStop) { out.volta = { n: volta || 1, ...out.volta, stop: true, open: b.voltaStop === 'open' }; lastVolta = i; }
    /* voices: notes that start together, last as long and share a staff are one chord; then each chord takes the first free voice */
    const chords = []; let order = 0;
    for (const t of timed) t.cols.forEach((c, ci) => {
      const at = t.times[ci] ?? 0, by = new Map();
      for (const e of c.ev) { const kx = `${e.lower}|${e.rest}|${e.len.type}|${e.len.dots}|${e.len.tuplet ? e.len.tuplet.a : 0}|${e.len.grace}`; if (!by.has(kx)) by.set(kx, []); by.get(kx).push(e); }
      for (const list of by.values()) { const e0 = list[0], dur = e0.fill || e0.len.whole ? out.len - at : e0.len.dur, slurs = [], arts = new Set(); let tie = false, tied = false;
        for (const e of list) if (e.note) { for (const a of String(e.sym.a || '').split('_')) { if (a === 'tieStart') { e.note.tie = tie = true; } else if (a === 'tieStop') { e.note.tied = tied = true; } else if (ARTS[a]) arts.add(ARTS[a]); else if (a === 'slurStart') slurs.push('start'); else if (a === 'slurStop') slurs.push('stop'); }
          const sl = String(e.sym.s || ''); if (sl.includes('slurStop')) slurs.push('stop'); if (sl.includes('slurStart')) slurs.push('start'); }
        for (const e of list) if (e.note) { const sl = String(e.sym.s || '') + '_' + String(e.sym.a || ''); e.note.opens = sl.includes('slurStart') || sl.includes('tieStart'); e.note.shuts = sl.includes('slurStop') || sl.includes('tieStop'); }
        const ev = { at, dur: e0.len.grace ? 0 : dur, type: e0.len.type, dots: e0.len.dots, tuplet: e0.len.tuplet, grace: e0.len.grace, slash: e0.len.grace, order: order++, arts: [...arts], slurRaw: [...new Set(slurs)] };
        if (e0.len.whole && !e0.rest) { const pl = plainLength(dur); if (pl) { ev.type = pl.type; ev.dots = pl.dots; } }
        if (e0.rest) { ev.rest = true; ev.id = newId(); ev.wholeBar = e0.fill || e0.len.whole || (at === 0 && e0.len.type === 'whole' && dur >= out.len); if (ev.wholeBar) ev.dur = out.len; }
        else ev.notes = list.map((e) => ({ id: e.note.id, ...e.note.p, tie: e.note.tie, tied: e.note.tied, opens: e.note.opens, shuts: e.note.shuts, src: e.note }));
        chords.push({ staff: e0.lower ? 2 : 1, ev }); }
    });
    for (const st of [1, 2]) {
      const mine = chords.filter((c) => c.staff === st).map((c) => c.ev), vs = []; mine.sort((a, b2) => a.at - b2.at || (a.grace ? 0 : 1) - (b2.grace ? 0 : 1) || top(b2) - top(a));
      const real = mine.filter((e) => !(e.rest && e.wholeBar && mine.some((o) => o !== e && !o.rest)));
      for (const e of real) {
        if (e.grace) { e.pending = true; continue; }
        const free = vs.filter((v) => v.end <= e.at); let v;
        if (free.length > 1) v = free.sort((p, q) => Math.abs(p.pitch - top(e)) - Math.abs(q.pitch - top(e)) || (q.end - p.end))[0]; else v = free[0];
        if (!v && vs.length < 4) vs.push(v = { end: 0, ev: [], pitch: top(e) });
        if (!v) { flags.push({ kind: 'crowded' }); continue; }
        v.ev.push(e); v.end = e.at + e.dur; if (!e.rest) v.pitch = top(e);
      }
      for (const e of real.filter((x) => x.pending)) { delete e.pending; const v = vs.find((q) => q.ev.some((x) => x.at === e.at && !x.grace && !x.rest)) || vs[0]; if (v) v.ev.push(e); }
      vs.sort((p, q) => q.pitch - p.pitch);
      for (const v of vs) { const only = v.ev.every((e) => e.rest); if (only && vs.length > 1) continue; v.ev.sort((a, b2) => a.at - b2.at || (a.grace ? 0 : 1) - (b2.grace ? 0 : 1) || a.order - b2.order); out.voices.push({ staff: st, ev: v.ev }); }
    }
    info.push({ page: b.page, box: b.box, unit: b.unit, flags }); sheetBars.push(out);
  });
  loneFermatas(sheetBars); pairTies(sheetBars); pairSlurs(sheetBars);
  // notes the reader was unsure of, or that have no printed notehead where they should
  sheetBars.forEach((b, i) => b.voices.forEach((v) => v.ev.forEach((e) => (e.notes || []).forEach((n) => { const r = n.src; delete n.src; if (!r) return;
    const why = []; if (r.cp < 0.8) why.push('pitch'); if (r.cl < 0.75) why.push('accidental'); if (r.cr < 0.8) why.push('length'); if (!r.seen && !r.moved && !r.octaveMark && !e.grace) why.push('place'); if (r.moved) why.push('moved'); if (r.octaveMark) why.push('octave'); if (r.relength) why.push('relength');
    marks[n.id] = { page: info[i].page, bar: i, x: r.x, y: r.y, conf: +r.conf.toFixed(3), alt: r.alt, was: r.was, why }; }))));
  for (const k of Object.keys(marks)) { const m = marks[k]; if (!m.why.includes('place')) continue; const b = info[m.bar], asp = pages[m.page].height / pages[m.page].width, h = missed.filter((q) => q.page === m.page && !q.gone && Math.abs(q.y - m.y) < b.unit * 0.65 && Math.abs(q.x - m.x) < b.unit * asp * 7).sort((p, q) => Math.abs(p.x - m.x) - Math.abs(q.x - m.x))[0]; if (h) { h.gone = true; m.x = h.x; m.y = h.y; m.why = m.why.filter((w) => w !== 'place'); } }
  for (const m of missed) { if (m.gone || Object.values(marks).some((k) => k.page === m.page && Math.abs(k.y - m.y) < 0.012 && Math.abs(k.x - m.x) < 0.012)) continue; const i = info.findIndex((b) => b.page === m.page && b.box.y0 === m.y0 && m.x >= b.box.x0 && m.x < b.box.x1); if (i >= 0) (info[i].missed = info[i].missed || []).push({ x: m.x, y: m.y }); }
  if (dropped) say.push('This page has more staves than a piano part. Lento read the piano part and left the others out.');
  const head = readHeading(pages[0]);
  return { sheet: { title: head.title, composer: head.composer, tempoText: head.tempoText, bars: sheetBars, staves: 2 }, marks, bars: info, say };
}
const top = (e) => e.notes ? Math.max(...e.notes.map(diatonic)) : 30;
const ARTS = { fermata: 'fermata', arpeggiate: 'arpeggiate', accent: 'accent', staccato: 'staccato', staccatissimo: 'staccatissimo', tenuto: 'tenuto', caesura: 'caesura', breathMark: 'breath-mark', trill: 'trill-mark', turn: 'turn', tremolo: 'tremolo' };
const eachVoice = (bars, fn) => { for (const st of [1, 2]) for (let v = 0; v < 4; v++) fn(bars.map((b) => b.voices.filter((x) => x.staff === st)[v]), st); };
function pairSlurs(bars) {   // a slur that never closes, or never opened, is dropped rather than drawn across the page
  for (const st of [1, 2]) { const open = []; bars.forEach((b, i) => { const ev = b.voices.filter((v) => v.staff === st).flatMap((v) => v.ev).filter((e) => e.slurRaw && e.slurRaw.length).sort((a, c) => a.at - c.at);
    for (const e of ev) { e.slurs = e.slurs || []; if (e.slurRaw.includes('stop') && open.length) { const o = open.pop(); o.e.slurs.push({ type: 'start', n: st }); e.slurs.unshift({ type: 'stop', n: st }); } if (e.slurRaw.includes('start')) { open.length = 0; open.push({ e, i }); } } while (open.length && i - open[0].i > 8) open.shift(); }); }
  bars.forEach((b) => b.voices.forEach((v) => v.ev.forEach((e) => { delete e.slurRaw; delete e.order; if (e.slurs && !e.slurs.length) delete e.slurs; })));
}
// Printed music puts a fermata over both hands at once. One hand alone, while the other one plays, is a pencil mark or a stain.
function loneFermatas(bars) {
  const has = (e) => e.arts && e.arts.includes('fermata'); for (const b of bars) { const by = [1, 2].map((st) => b.voices.filter((v) => v.staff === st).flatMap((v) => v.ev)); by.forEach((ev, k) => { if (by[1 - k].some((e) => !e.rest) && !by[1 - k].some(has)) for (const e of ev) if (has(e)) e.arts = e.arts.filter((x) => x !== 'fermata'); }); }
}
function pairTies(bars) {
  // A tie joins a note to the same pitch right after it. The reader often calls a tie a slur; a "slur" from a note to the very
  // next note of the same pitch can only be a tie.
  let t0 = 0; const all = []; bars.forEach((b) => { b.voices.forEach((v) => v.ev.forEach((e) => (e.notes || []).forEach((n) => { if (!e.grace) all.push({ n, ev: e, st: v.staff, s: t0 + e.at, e: t0 + e.at + e.dur, k: diatonic(n) + '|' + (n.alter || 0) }); }))); t0 += b.len; });
  const starts = new Map(); for (const a of all) { const k = a.k + '@' + a.s; if (!starts.has(k)) starts.set(k, []); starts.get(k).push(a); }
  // A chord held into the same chord is tied note by note, but the reader marks only one of its notes, and may put the end of
  // the curve on another voice.
  const evs = new Map(); for (const a of all) { if (!evs.has(a.ev)) evs.set(a.ev, []); evs.get(a.ev).push(a); }
  for (const list of evs.values()) { if (!list.some((a) => a.n.tie || a.n.opens)) continue; const a = list[0], at = all.filter((b) => b.s === a.e && b.st === a.st), same = [...new Set(at.map((b) => b.ev))].find((ev) => { const q = evs.get(ev); return q.length === list.length && list.every((x) => q.some((y) => y.k === x.k)); }); if (!same || !at.some((b) => b.n.shuts || b.n.tied)) continue; if (list.length === 1 && !list[0].n.tie && !evs.get(same)[0].n.shuts && a.ev.dur < Q * 2) continue; for (const x of list) { x.n.opens = x.n.opens || !x.n.tie; } for (const y of evs.get(same)) y.n.shuts = true; }
  const got = new Set();
  for (const a of all) { const wants = a.n.tie || a.n.opens, nx = wants && (starts.get(a.k + '@' + a.e) || []).find((b) => !got.has(b) && (a.n.tie || b.n.shuts || b.n.tied));
    if (nx) { got.add(nx); a.n.tie = true; nx.n.tied = true; if (a.n.opens && nx.n.shuts) { a.tieOnly = true; nx.tieEnd = true; } } else a.n.tie = false; }
  for (const a of all) if (a.n.tied && !got.has(a)) a.n.tied = false;
  // the slur marks used up by ties are no longer slurs
  const byEv = new Map(); for (const a of all) { if (!byEv.has(a.ev)) byEv.set(a.ev, []); byEv.get(a.ev).push(a); }
  for (const [ev, list] of byEv) { if (!ev.slurRaw) continue; if (list.some((a) => a.tieOnly) && !list.some((a) => a.n.opens && !a.tieOnly)) ev.slurRaw = ev.slurRaw.filter((x) => x !== 'start'); if (list.some((a) => a.tieEnd) && !list.some((a) => a.n.shuts && !a.tieEnd)) ev.slurRaw = ev.slurRaw.filter((x) => x !== 'stop'); }
  for (const a of all) { delete a.n.opens; delete a.n.shuts; }
}

/* ---------- title, composer, tempo word ---------- */
const TEMPO = /\b(grave|largo|larghetto|lento|adagio|adagietto|andante|andantino|moderato|allegretto|allegro|vivace|vivo|presto|prestissimo|tempo di|langsam|lebhaft|mässig|schnell|ruhig|lent|vite|modéré|animé|douloureux|cantabile|con moto|maestoso)\b/i;
export const TEMPO_BPM = [[/prestissimo/i, 200], [/\bpresto/i, 180], [/vivace|vivo|schnell/i, 156], [/allegro\s+(ma\s+)?(non\s+)?(troppo|moderato)/i, 116], [/allegro|animé|\bvite/i, 132], [/allegretto/i, 108], [/moderato|modéré|mässig/i, 104], [/andantino/i, 88], [/andante/i, 76], [/adagietto/i, 70], [/adagio/i, 62], [/larghetto/i, 62], [/lento|lent\b|langsam/i, 56], [/largo/i, 48], [/grave/i, 42]];
export function readHeading(page) {
  const t = (page && page.texts || []).filter((x) => x.score > 0.6 && /\p{L}/u.test(x.text)), h = (x) => x.y1 - x.y0, mid = (x) => (x.x0 + x.x1) / 2, credit = /^\s*(composed|music|written|arranged|arr|trans?cribed|words|lyrics|edited)\b\.?\s*(and\s+\w+\s+)?by\b[:\s]*/i;
  const top = Math.min(1, ...(page.staves || []).map((q) => q.box ? q.box.y0 : 1)), name = (x) => x !== tempo && !/=\s*\d/.test(x.text) && !credit.test(x.text) && x.score > 0.8 && (x.text.match(/\p{L}/gu) || []).length >= 3 && x.y0 < top;   // a page from the middle of a piece has no title, only stray marks
  const tempo = t.find((x) => TEMPO.test(x.text) && x.x0 < 0.45 && h(x) < 0.03), cent = t.filter((x) => name(x) && Math.abs(mid(x) - 0.5) < 0.14).sort((a, b) => h(b) - h(a));
  const title = cent[0] || t.filter(name).sort((a, b) => h(b) - h(a))[0];
  const by = t.find((x) => /^\s*(composed|music|written)\b/i.test(x.text) && credit.test(x.text)), comp = by ? { text: by.text.replace(credit, '') } : t.filter((x) => x !== title && x !== tempo && x.y0 < top && (x.text.match(/\p{L}/gu) || []).length >= 3 && mid(x) > 0.6 && !/\b(op|opus|no|nr|bwv|k\.?v|arr|edited|copyright)\b/i.test(x.text)).sort((a, b) => h(b) - h(a))[0];
  return { title: title ? title.text.replace(/^[`'"“‘]+|[`'"”’]+$/g, '') : '', composer: comp ? comp.text.replace(/\s*\([^)]*\d{3,4}[^)]*\)\s*/g, '').trim() : '', tempoText: tempo ? tempo.text : '' };
}
