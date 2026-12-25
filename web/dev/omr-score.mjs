// How right is the page reader? Compares its reading of a real printed page with the MIDI the publisher made from the same edition.
//   node web/dev/omr-score.mjs <dir with *-pN.json> <dir with the .mid files> [-v]
import fs from 'node:fs'; import path from 'node:path';
import { assemble } from '../../app/renderer/score/read-page.js';
import { writeSheet } from '../../app/renderer/score/write.js';
import { midiOf, Q } from '../../app/renderer/score/theory.js';
import { readMidi } from '../../app/renderer/score/midi.js';
const [dir, mids, v] = process.argv.slice(2), groups = {};
for (const f of fs.readdirSync(dir).filter((f) => /-p\d+\.json$/.test(f))) { const [, n, p] = /^(.*)-p(\d+)\.json$/.exec(f); (groups[n] = groups[n] || [])[+p - 1] = JSON.parse(fs.readFileSync(path.join(dir, f))); }
const rows = [], why = {}, all = { n: 0, bad: 0, caught: 0 };   // how often each kind of doubt was a real mistake
for (const [name, pages] of Object.entries(groups)) {
  if (pages.some((p) => !p || !p.staves)) { console.log(name, 'not read:', JSON.stringify(pages[0]).slice(0, 120)); continue; }
  const r = assemble(pages), midFile = path.join(mids, name.replace(/-(a4|let)(-.*)?$/, '') + '.mid'); if (!fs.existsSync(midFile)) { console.log(name, 'no MIDI to compare'); continue; }
  fs.writeFileSync(path.join(dir, name + '.musicxml'), writeSheet(r.sheet));
  // the reading as sounding notes, ties joined, once with repeats played and once without; whichever fits is the edition's own choice
  const flat = (repeats) => { const order = []; let i = 0, from = 0, done = new Set(), pass = 1; const B = r.sheet.bars; while (i < B.length) { if (B[i].start === 'repeat' && !done.has('s' + i)) { from = i; pass = 1; done.add('s' + i); } const vo = B[i].volta; order.push(i); if (repeats && B[i].end === 'repeat' && !done.has(i)) { done.add(i); i = from; pass = 2; continue; } i++; void vo; void pass; }
    const out = []; let t = 0; for (const bi of order) { const b = B[bi]; for (const vv of b.voices) for (const e of vv.ev) if (!e.rest && !e.grace) for (const n of e.notes) { if (n.tied) { const p = out.findLast((o) => o.p === midiOf(n) && Math.abs(o.e - (t + e.at) / Q) < 0.02); if (p) { p.e += e.dur / Q; continue; } } out.push({ id: n.id, p: midiOf(n), b: bi + '/' + done.size, s: (t + e.at) / Q, e: (t + e.at + e.dur) / Q }); } t += b.len; } return out; };
  const m = readMidi(fs.readFileSync(midFile)), truth = m.notes.map((n) => ({ p: n.p, s: n.st / m.tpq, e: n.et / m.tpq }));
  let best = null;
  // Two scores. "in place": every note at the right count from the start of the piece. "right": the count may slip at a bar (one
  // bar of the wrong length then costs only itself), which is what a person proofreading would call right.
  for (const rep of [false, true]) { const got = flat(rep), bars = [...new Set(got.map((g) => g.b))]; let off = 0, slips = -1, hit = 0, len = 0; const wrong = new Set(); const used = new Set(), miss = [], at = new Map(); truth.forEach((n, i) => { const k = n.p; if (!at.has(k)) at.set(k, []); at.get(k).push(i); });
    const find = (g, o) => { let bi = -1, bd = 0.13; for (const i of at.get(g.p) || []) { if (used.has(i)) continue; const d = Math.abs(truth[i].s - g.s - o); if (d < bd) { bd = d; bi = i; } } return bi; };
    let first = null;
    for (const bar of bars) { const ns = got.filter((g) => g.b === bar), count = (o) => ns.reduce((c, g) => c + (find(g, o) >= 0), 0); let bo = off, bc = count(off) + (first === null ? 0 : 0.5);
      if (bc < ns.length * 0.8) for (let d = -8; d <= 8; d += 0.25) { const c = count(off + d) - Math.abs(d) * 0.02; if (c > bc + 1) { bc = c; bo = off + d; } }
      if (bo !== off || first === null) { slips++; off = bo; first = off; }
      for (const g of ns) { const i = find(g, off); if (i >= 0) { used.add(i); hit++; if (Math.abs((truth[i].e - truth[i].s) - (g.e - g.s)) < 0.26 * Math.max(0.25, truth[i].e - truth[i].s) + 0.05) len++; else wrong.add(g.id); } else { miss.push(g); wrong.add(g.id); } } }
    const f = 2 * hit / (got.length + truth.length || 1); if (!best || f > best.f) best = { f, prec: hit / got.length, rec: hit / truth.length, len: len / (hit || 1), got: got.length, truth: truth.length, rep, slips, miss, wrong, lost: truth.filter((_, i) => !used.has(i)) }; }
  for (const [id, m] of Object.entries(r.marks)) { const bad = best.wrong.has(id); all.n++; if (bad) all.bad++; if (bad && m.why.length) all.caught++; for (const w of m.why) { const q = why[w] ||= { n: 0, bad: 0, alone: 0, aloneBad: 0 }; q.n++; if (bad) q.bad++; if (m.why.length === 1) { q.alone++; if (bad) q.aloneBad++; } } }
  const flagged = r.bars.filter((b) => b.flags.length).length, doubt = Object.values(r.marks).filter((x) => x.why.length).length, unseen = Object.values(r.marks).filter((x) => x.why.includes('place')).length, missed = r.bars.reduce((s, b) => s + (b.missed || []).length, 0);
  rows.push([name, best.f]); console.log(`${name.padEnd(32)} right ${(best.f * 100).toFixed(1)}%  (found ${(best.rec * 100).toFixed(1)}%, of what it wrote ${(best.prec * 100).toFixed(1)}%, lengths ${(best.len * 100).toFixed(0)}%, bars that slip the count ${best.slips})  notes ${best.got}/${best.truth}${best.rep ? ' with repeats' : ''}  bars ${r.sheet.bars.length}, flagged ${flagged}; doubtful notes ${doubt} (${unseen} unplaced), stray noteheads ${missed}; "${r.sheet.title}" / "${r.sheet.composer}" / "${r.sheet.tempoText}" ${r.say.join(' ')}`);
  if (v) { console.log('   flagged bars:', r.bars.map((b, i) => b.flags.length ? i + ':' + b.flags.map((f) => f.kind + (f.got ? ' ' + f.got / Q + '/' + f.want / Q : '')).join('+') : '').filter(Boolean).join('  ')); console.log('   why:', JSON.stringify(Object.values(r.marks).flatMap((m) => m.why).reduce((o, w) => (o[w] = (o[w] || 0) + 1, o), {}))); console.log('   extra:', best.miss.slice(0, 14).map((g) => `${g.p}@${g.s.toFixed(2)}(bar ${g.b.split('/')[0]})`).join(' ')); console.log('   lost: ', best.lost.slice(0, 14).map((g) => `${g.p}@${g.s.toFixed(2)}`).join(' ')); }
}
console.log('mean', (rows.reduce((s, r) => s + r[1], 0) / rows.length * 100).toFixed(1) + '%');
if (v) { console.log(`wrong notes ${all.bad} of ${all.n}, of which doubted ${all.caught}`); for (const [k, q] of Object.entries(why)) console.log(`  ${k.padEnd(11)} ${q.n} doubts, ${q.bad} real; as the only reason ${q.alone}, ${q.aloneBad} real`); }
