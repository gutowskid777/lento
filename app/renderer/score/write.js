// Turns Lento's plain description of a piece into MusicXML 4.0 that other notation apps can open.
// Shared by the page reader and by the performance transcriber, so both come out engraved the same way.
//
// sheet = { title, composer, bars: [{ time?, key?, clefs?: [{staff, sign, line, at}], tempo?: {bpm, unit, dots, text, at}, len, pickup?,
//   start?: 'repeat', end?: 'repeat'|'double'|'final', volta?: {n, start, stop}, newSystem?,
//   voices: [{ staff, ev: [{ at, dur, type, dots, tuplet?, grace?, rest?, hide?, notes: [{ id, step, alter, oct, tie, tied, shown? }], arts, slur, ... }] }] }] }
import { Q, TYPE_TICKS, barTicks, beatTicks, diatonic, keyAlter } from './theory.js';
const esc = (s) => String(s ?? '').replace(/[<>&"\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] || '');
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const ACC = { '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };

// Which notes need a printed accidental, bar by bar: compare with the key, then with what this line already carries.
export function printedAccidentals(notes, fifths) {   // notes in time order: {step, alter, oct, tied}; answers an array of accidental names or ''
  const line = {}, other = {};
  return notes.map((n) => {
    const k = n.step + n.oct, now = k in line ? line[k] : keyAlter(fifths, n.step), a = n.alter || 0;
    if (n.tied) return '';                      // a tied-over note keeps its accidental without printing it
    line[k] = a;
    const wary = a === now && other[n.step] !== undefined && other[n.step] !== a && !(k in other);   // courtesy: the same letter was altered in another octave
    other[n.step] = a; other[k] = 1;
    return a !== now || wary ? ACC[a] : '';
  });
}

export function beamGroups(events, time) {   // events of one voice in time order; sets ev.beams = [ 'begin' | 'continue' | 'end' | hooks ]
  const level = (e) => Math.max(0, Math.round(Math.log2(Q / TYPE_TICKS[e.type])));
  const beat = beatTicks(time), simple4 = time[0] === 4 && time[1] === 4, span = (e) => {
    if (time[1] === 4 && time[0] !== 3 && level(e) === 1 && !e.tuplet) return simple4 ? beat * 2 : beat;
    if (time[0] === 3 && time[1] === 4 && level(e) === 1 && !e.tuplet) return beat * 3;
    return beat; };
  const runs = []; let run = null;
  for (const e of events) {
    if (e.grace) continue;
    const ok = !e.rest && level(e) > 0;
    if (!ok) { run = null; continue; }
    const last = run && run[run.length - 1], w = run ? Math.min(span(e), ...run.map(span)) : span(e);
    if (run && last.at + last.dur === e.at && Math.floor(run[0].at / w) === Math.floor(e.at / w)) run.push(e); else runs.push(run = [e]);
  }
  for (const r of runs) {
    if (r.length < 2) continue;
    for (const [i, e] of r.entries()) {
      e.beams = [];
      for (let l = 1; l <= level(e); l++) {
        // Deeper beams break at the beat so the pulse stays visible.
        const joined = (a, b) => a && b && level(a) >= l && level(b) >= l && (l === 1 || Math.floor(a.at / beat) === Math.floor(b.at / beat));
        const p = joined(r[i - 1], e), n = joined(e, r[i + 1]);
        e.beams.push(p && n ? 'continue' : n ? 'begin' : p ? 'end' : i && Math.floor(r[i - 1].at / beat) === Math.floor(e.at / beat) ? 'backward hook' : r[i + 1] ? 'forward hook' : 'backward hook');
      }
    }
  }
}
// Brackets for tuplets: a group runs until its notes fill the space of the group.
export function tupletGroups(events) {
  let g = null;
  for (const e of events) {
    if (e.grace) continue;
    if (!e.tuplet) { if (g) { g.last.tupStop = true; g = null; } continue; }
    const key = `${e.tuplet.a}:${e.tuplet.n}`;
    if (g && (g.key !== key || g.end !== e.at)) { g.last.tupStop = true; g = null; }
    if (!g) { e.tupStart = true; g = { key, sum: 0, unit: 0 }; }
    g.sum += e.dur; g.end = e.at + e.dur; g.last = e; g.unit = Math.max(g.unit, TYPE_TICKS[e.type]);
    const small = Math.min(g.small || 1e9, TYPE_TICKS[e.type]); g.small = small;
    const full = [1, 2, 4].map((m) => small * m * e.tuplet.n);
    if (full.includes(g.sum)) { const beatable = g.sum >= g.unit; if (beatable) { e.tupStop = true; g = null; } }
  }
  if (g) g.last.tupStop = true;
}

let serial = 0; export const newId = () => 'n' + (++serial).toString(36) + Math.random().toString(36).slice(2, 6);

export function noteXml(e, n, i, o) {   // one <note>, children in the order the schema wants
  const x = [], len = Math.round(e.dur / o.unit), nt = [], arts = i === 0 ? e.arts || [] : [];
  if (e.grace) x.push(`<grace${e.slash ? ' slash="yes"' : ''}/>`);
  if (i > 0) x.push('<chord/>');
  if (e.rest) x.push(`<rest${e.wholeBar ? ' measure="yes"' : ''}/>`);
  else x.push(`<pitch><step>${n.step}</step>${n.alter ? `<alter>${n.alter}</alter>` : ''}<octave>${n.oct}</octave></pitch>`);
  if (!e.grace) x.push(`<duration>${len}</duration>`);
  if (n && n.tied) { x.push('<tie type="stop"/>'); nt.push('<tied type="stop"/>'); }
  if (n && n.tie) { x.push('<tie type="start"/>'); nt.push('<tied type="start"/>'); }
  x.push(`<voice>${o.voice}</voice>`);
  if (!e.wholeBar) { x.push(`<type>${e.type}</type>`); for (let d = 0; d < (e.dots || 0); d++) x.push('<dot/>'); }
  if (n && n.shown) x.push(`<accidental>${n.shown}</accidental>`);
  if (e.tuplet) x.push(`<time-modification><actual-notes>${e.tuplet.a}</actual-notes><normal-notes>${e.tuplet.n}</normal-notes></time-modification>`);
  if (o.stem && !e.rest) x.push(`<stem>${o.stem}</stem>`);
  if (o.staves > 1) x.push(`<staff>${o.staff}</staff>`);
  if (i === 0 && e.beams) e.beams.forEach((b, l) => x.push(`<beam number="${l + 1}">${b}</beam>`));
  if (i === 0) {
    for (const s of e.slurs || []) nt.push(`<slur type="${s.type}" number="${s.n || 1}"/>`);
    if (e.tupStart) nt.push(`<tuplet type="start" bracket="${e.beams ? 'no' : 'yes'}"/>`);
    if (e.tupStop) nt.push('<tuplet type="stop"/>');
    const orn = arts.filter((a) => ['trill-mark', 'turn', 'inverted-turn', 'mordent', 'inverted-mordent', 'tremolo'].includes(a));
    if (orn.length) nt.push(`<ornaments>${orn.map((a) => a === 'tremolo' ? '<tremolo type="single">3</tremolo>' : `<${a}/>`).join('')}</ornaments>`);
    const art = arts.filter((a) => ['accent', 'strong-accent', 'staccato', 'tenuto', 'detached-legato', 'staccatissimo', 'breath-mark', 'caesura', 'doit'].includes(a));
    if (art.length) nt.push(`<articulations>${art.map((a) => `<${a}/>`).join('')}</articulations>`);
    if (arts.includes('fermata')) nt.push('<fermata/>');
  }
  if (arts.includes('arpeggiate') || (e.arts || []).includes('arpeggiate')) nt.push('<arpeggiate/>');
  if (nt.length) x.push(`<notations>${nt.join('')}</notations>`);
  return `<note id="${(n && n.id) || e.id || newId()}"${e.hide ? ' print-object="no"' : ''}>${x.join('')}</note>`;
}

// Everything inside a bar's voices, given the time and key in force. Exported because the editor rebuilds single bars with it.
export function barVoicesXml(bar, { time, key, unit, staves }) {
  const parts = [], perStaff = {};
  for (const v of bar.voices) (perStaff[v.staff] = perStaff[v.staff] || []).push(v);
  // printed accidentals, across all the voices of a staff in time order
  for (const s in perStaff) {
    const all = []; for (const v of perStaff[s]) for (const e of v.ev) if (!e.rest) for (const n of e.notes) all.push({ n, at: e.at, g: e.grace ? 0 : 1 });
    all.sort((a, b) => a.at - b.at || a.g - b.g || diatonic(a.n) - diatonic(b.n));
    printedAccidentals(all.map((a) => a.n), key).forEach((acc, i) => { all[i].n.shown = acc; });
  }
  let cursor = 0;
  const move = (to) => { const d = Math.round((to - cursor) / unit); if (d < 0) parts.push(`<backup><duration>${-d}</duration></backup>`); else if (d > 0) parts.push(`<forward><duration>${d}</duration></forward>`); cursor = to; };
  for (const s of Array.from({ length: staves }, (_, i) => i + 1)) {
    const vs = perStaff[s] && perStaff[s].filter((v) => v.ev.length) || [];
    if (!vs.length) { move(0); parts.push(noteXml({ rest: true, wholeBar: true, dur: bar.len, at: 0 }, null, 0, { unit, staff: s, voice: (s - 1) * 4 + 1, staves })); cursor = bar.len; continue; }
    vs.slice(0, 4).forEach((v, vi) => {
      const ev = v.ev.slice().sort((a, b) => a.at - b.at || (a.grace ? 0 : 1) - (b.grace ? 0 : 1));
      ev.forEach((e) => { delete e.beams; delete e.tupStart; delete e.tupStop; }); tupletGroups(ev); beamGroups(ev, time);
      const o = { unit, staff: s, voice: (s - 1) * 4 + 1 + vi, staves, stem: vs.length > 1 ? (vi % 2 ? 'down' : 'up') : null };
      if (cursor !== 0) move(0);
      for (const e of ev) {
        if (!e.grace && e.at !== cursor) move(e.at);
        for (const c of (bar.clefs || []).filter((c) => !c.done && c.staff === s && c.at > 0 && c.at <= e.at)) { parts.push(`<attributes>${clefXml(c, staves)}</attributes>`); c.done = true; }
        if (e.rest) parts.push(noteXml(e, null, 0, o));
        else e.notes.slice().sort((a, b) => diatonic(a) - diatonic(b)).forEach((n, i) => parts.push(noteXml(e, n, i, o)));
        if (!e.grace) cursor = e.at + e.dur;
      }
    });
  }
  move(bar.len); (bar.clefs || []).forEach((c) => delete c.done);
  return parts.join('');
}
const clefXml = (c, staves) => `<clef${staves > 1 ? ` number="${c.staff}"` : ''}><sign>${c.sign}</sign><line>${c.line}</line></clef>`;
export const tempoXml = (t) => `<direction placement="above">${t.text ? `<direction-type><words font-weight="bold">${esc(t.text)}</words></direction-type>` : ''}${t.hideMark ? '' : `<direction-type><metronome><beat-unit>${t.unit || 'quarter'}</beat-unit>${'<beat-unit-dot/>'.repeat(t.dots || 0)}<per-minute>${Math.round(t.bpm)}</per-minute></metronome></direction-type>`}${t.staves > 1 ? '<staff>1</staff>' : ''}<sound tempo="${+(t.bpm * (TYPE_TICKS[t.unit || 'quarter'] * (t.dots ? 1.5 : 1)) / Q).toFixed(3)}"/></direction>`;

export function writeSheet(sheet) {
  const staves = sheet.staves || 2; let g = Q * 4;
  for (const b of sheet.bars) { g = gcd(g, b.len); for (const v of b.voices) for (const e of v.ev) if (!e.grace) { g = gcd(g, Math.round(e.dur)); g = gcd(g, Math.round(e.at)); } }
  const unit = Math.max(1, gcd(g, Q)), out = []; let time = [4, 4], key = 0;
  sheet.bars.forEach((b, i) => {
    const at = [], x = [];
    if (i === 0) at.push(`<divisions>${Q / unit}</divisions>`);
    if (b.key !== undefined) { key = b.key; at.push(`<key><fifths>${key}</fifths></key>`); }
    if (b.time) { time = b.time; at.push(`<time><beats>${time[0]}</beats><beat-type>${time[1]}</beat-type></time>`); }
    if (i === 0 && staves > 1) at.push(`<staves>${staves}</staves>`);
    for (const c of b.clefs || []) if (!c.at) at.push(clefXml(c, staves));
    if (b.newSystem) x.push(`<print new-system="yes"/>`);
    if (at.length) x.push(`<attributes>${at.join('')}</attributes>`);
    if (b.start === 'repeat' || (b.volta && b.volta.start)) x.push(`<barline location="left">${b.start === 'repeat' ? '<bar-style>heavy-light</bar-style>' : ''}${b.volta && b.volta.start ? `<ending number="${b.volta.n}" type="start"/>` : ''}${b.start === 'repeat' ? '<repeat direction="forward"/>' : ''}</barline>`);
    if (b.tempo) x.push(tempoXml({ ...b.tempo, staves }));
    x.push(barVoicesXml(b, { time, key, unit, staves }));
    if (b.end || (b.volta && b.volta.stop)) x.push(`<barline location="right">${b.end === 'final' || b.end === 'repeat' ? '<bar-style>light-heavy</bar-style>' : b.end === 'double' ? '<bar-style>light-light</bar-style>' : ''}${b.volta && b.volta.stop ? `<ending number="${b.volta.n}" type="${b.volta.open ? 'discontinue' : 'stop'}"/>` : ''}${b.end === 'repeat' ? '<repeat direction="backward"/>' : ''}</barline>`);
    out.push(`<measure number="${b.pickup ? 0 : i + (sheet.bars[0].pickup ? 0 : 1)}"${b.pickup ? ' implicit="yes"' : ''}>${x.join('')}</measure>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"><work><work-title>${esc(sheet.title)}</work-title></work><identification>${sheet.composer ? `<creator type="composer">${esc(sheet.composer)}</creator>` : ''}<encoding><software>Lento</software></encoding></identification><part-list><score-part id="P1"><part-name>Piano</part-name><score-instrument id="P1-I1"><instrument-name>Piano</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>1</midi-program></midi-instrument></score-part></part-list><part id="P1">${out.join('\n')}</part></score-partwise>`;
}
export { barTicks };
