// A piece of sheet music, read from MusicXML and kept as MusicXML, so nothing in the original file is lost by opening it.
// Knows what sounds when, plays repeats in order, and can be edited one bar at a time with undo.
import { El, parseXml } from './xml.js';
import { Q, STEPS, TYPE_TICKS, TYPES, barTicks, diatonic, keyAlter, lengthOf, midiOf, plainLength } from './theory.js';
import { beamGroups, newId, printedAccidentals, tupletGroups } from './write.js';
import { TEMPO_BPM } from './read-page.js';
const SLACK = Q / 7;   // files round their triplets; a bar this close to full is full
const NOTE_ORDER = ['grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'instrument', 'footnote', 'level', 'voice', 'type', 'dot', 'accidental', 'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play'];
const sortNote = (el) => { el.kids.sort((a, b) => NOTE_ORDER.indexOf(a.tag) - NOTE_ORDER.indexOf(b.tag)); return el; };
const pitchOf = (el) => { const p = el.get('pitch'); return p ? { step: p.val('step') || 'C', alter: Math.round(p.num('alter', 0)), oct: p.num('octave', 4) } : null; };
const setPitchEl = (el, p) => { let q = el.get('pitch'); if (!q) { el.drop('rest'); el.drop('unpitched'); q = el.add('pitch'); } q.kids = []; q.add('step', p.step); if (p.alter) q.add('alter', p.alter); q.add('octave', p.oct); sortNote(el); };
const lenOf = (el) => { const type = el.val('type'), tm = el.get('time-modification'); return { type: type || 'quarter', typed: !!type, dots: el.all('dot').length, tuplet: tm ? { a: tm.num('actual-notes', 3), n: tm.num('normal-notes', 2) } : undefined }; };

export class Score {
  constructor(xml) {
    let root = typeof xml === 'string' ? parseXml(xml) : xml;
    if (root.tag === 'score-timewise') root = partwise(root);
    if (root.tag !== 'score-partwise') throw new Error('This file is not a MusicXML score.');
    this.root = root; this.undoStack = []; this.redoStack = []; this.dropped = [];
    this.choosePiano(); this.tidy(); this.index();
  }
  toString() { return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' + this.root.toString(); }
  get title() { return this.root.find('work', 'work-title')?.text.trim() || this.root.val('movement-title') || ''; }
  set title(t) { let w = this.root.get('work'); if (!w) { w = new El('work'); this.root.kids.unshift(w); } let e = w.get('work-title'); if (!e) e = w.add('work-title'); e.text = t; const m = this.root.get('movement-title'); if (m) m.text = t; }
  get composer() { return this.root.get('identification')?.all('creator').find((c) => (c.attrs.type || 'composer') === 'composer')?.text.trim() || ''; }

  // Lento is a piano app: keep the piano part and set the others aside (the original file is kept untouched beside the song).
  choosePiano() {
    const parts = this.root.all('part'), info = parts.map((p) => { const sp = this.root.get('part-list')?.all('score-part').find((s) => s.attrs.id === p.attrs.id), name = sp?.val('part-name') || '', prog = parseInt(sp?.find('midi-instrument', 'midi-program')?.text || '0', 10); let staves = 1; for (const m of p.kids.slice(0, 3)) for (const a of m.all('attributes')) staves = Math.max(staves, a.num('staves', 1)); return { p, name, staves, keys: /piano|klavier|clavier|keyboard|harpsichord|organ|celesta|synth/i.test(name) || (prog >= 1 && prog <= 24) }; });
    if (!info.length) throw new Error('There is no music in this file.');
    let keep = info.filter((i) => i.staves >= 2 && i.keys); if (!keep.length) keep = info.filter((i) => i.staves >= 2); keep = keep.slice(0, 1);
    if (!keep.length) { const k = info.filter((i) => i.keys); keep = k.length === 2 ? k : info.length <= 2 ? info : k.length ? k.slice(0, 2) : info; }
    this.dropped = info.filter((i) => !keep.includes(i)).map((i) => i.name || 'another part');
    this.root.kids = this.root.kids.filter((k) => k.tag !== 'part' || keep.some((i) => i.p === k));
    const pl = this.root.get('part-list'); if (pl) pl.kids = pl.kids.filter((k) => k.tag === 'score-part' && keep.some((i) => i.p.attrs.id === k.attrs.id));
    this.parts = keep.map((i) => i.p); this.solo = keep.length === 1 && keep[0].staves < 2;
  }
  // Page furniture (margins, forced line breaks, stray credits) belongs to somebody else's paper size. Every note gets a name.
  tidy() {
    this.root.kids = this.root.kids.filter((k) => k.tag !== 'credit' && k.tag !== 'defaults');
    const seen = new Set(); let any = false;
    for (const p of this.parts) for (const m of p.all('measure')) { m.drop('print'); for (const n of m.all('note')) { if (!n.attrs.id || seen.has(n.attrs.id) || !/^[A-Za-z_][\w.-]*$/.test(n.attrs.id)) n.attrs.id = newId(); seen.add(n.attrs.id); for (const a of ['default-x', 'default-y', 'relative-x', 'relative-y']) delete n.attrs[a]; const st = n.get('stem'); if (st) for (const a of Object.keys(st.attrs)) delete st.attrs[a]; if (n.get('pitch')) any = true; } }
    if (!any) throw new Error('This score has no notes in it.');
  }

  /* ---------- reading ---------- */
  index() {
    const count = Math.max(...this.parts.map((p) => p.all('measure').length)), bars = this.bars = Array.from({ length: count }, (_, i) => ({ i, len: 0, notes: [], dirs: [] })), all = this.notes = [], byId = this.byId = new Map();
    this.parts.forEach((part, pi) => {
      let div = 1, time = [4, 4], key = 0, octave = {}; const clefs = {};
      part.all('measure').forEach((m, mi) => {
        const bar = bars[mi]; let at = 0, last = 0, max = 0; if (pi === 0) { bar.el = m; bar.number = m.attrs.number; bar.implicit = m.attrs.implicit === 'yes'; }
        bar.els = bar.els || []; bar.els[pi] = m;
        for (const k of m.kids) {
          if (k.tag === 'attributes') { div = k.num('divisions', div); const ks = k.get('key'), ts = k.get('time'); if (ks && ks.get('fifths')) { key = Math.round(ks.num('fifths', 0)); if (at === 0 && pi === 0) bar.keyHere = true; } if (ts && ts.get('beats') && !ts.get('senza-misura')) { const b = ts.all('beats').map((x) => x.text.split('+').reduce((s, v) => s + (parseInt(v, 10) || 0), 0)).reduce((s, v) => s + v, 0); time = [b || 4, ts.num('beat-type', 4)]; if (pi === 0) bar.timeHere = true; } for (const c of k.all('clef')) clefs[+(c.attrs.number || 1)] = (c.val('sign') || 'G') + (c.val('line') || ''); }
          else if (k.tag === 'backup') at = Math.max(0, at - k.num('duration', 0) / div * Q);
          else if (k.tag === 'forward') { at += k.num('duration', 0) / div * Q; max = Math.max(max, at); }
          else if (k.tag === 'direction' || k.tag === 'sound') { if (pi === 0 || k.get('direction-type')?.get('dynamics') || k.get('direction-type')?.get('wedge')) bar.dirs.push({ el: k, at: Math.max(0, Math.round(at + (k.tag === 'direction' ? k.num('offset', 0) / div * Q : 0))), staff: (k.num('staff', 1)) }); }
          else if (k.tag === 'barline') { const rep = k.get('repeat'), end = k.get('ending'); if (rep) { if (rep.attrs.direction === 'forward') bar.repStart = true; else { bar.repEnd = true; bar.times = parseInt(rep.attrs.times || '2', 10) || 2; } } if (end) { const ns = String(end.attrs.number || '1').split(/[\s,]+/).map(Number).filter(Boolean); if (end.attrs.type === 'start') bar.volta = ns; else bar.voltaEnd = true; } }
          else if (k.tag === 'note') {
            const grace = !!k.get('grace'), chord = !!k.get('chord'), dur = grace ? 0 : k.num('duration', 0) / div * Q, start = chord ? last : at; if (!chord) { last = at; if (!grace) at += dur; } max = Math.max(max, at);
            const pitch = pitchOf(k), staff = k.num('staff', 1), voice = k.val('voice') || '1', nt = k.all('notations'), has = (...p) => nt.some((n) => p.reduce((e, t) => e && e.get(t), n));
            const hand = this.parts.length === 2 ? (pi === 0 ? 1 : 0) : this.solo ? (pitch ? (midiOf(pitch) >= 60 || /^G/.test(clefs[1] || 'G') ? 1 : 0) : 1) : staff === 1 ? 1 : 0;
            const n = { id: k.attrs.id, el: k, bar: mi, part: pi, staff, voice, hand, at: Math.round(start), dur: Math.round(dur), grace, chord, rest: !pitch, pitch, p: pitch ? midiOf(pitch) : 0, tie: k.all('tie').some((t) => t.attrs.type === 'start') || nt.some((x) => x.all('tied').some((t) => t.attrs.type === 'start')), tied: k.all('tie').some((t) => t.attrs.type === 'stop') || nt.some((x) => x.all('tied').some((t) => t.attrs.type === 'stop')), hidden: k.attrs['print-object'] === 'no',
              staccato: has('articulations', 'staccato'), staccatissimo: has('articulations', 'staccatissimo') || has('articulations', 'spiccato'), accent: has('articulations', 'accent'), marcato: has('articulations', 'strong-accent'), tenuto: has('articulations', 'tenuto'), fermata: has('fermata'), arp: has('arpeggiate'), trill: has('ornaments', 'trill-mark'), mordent: has('ornaments', 'mordent'), prall: has('ornaments', 'inverted-mordent'), turn: has('ornaments', 'turn') || has('ornaments', 'inverted-turn'), tremolo: nt.map((x) => x.find('ornaments', 'tremolo')).filter((t) => t && (t.attrs.type || 'single') === 'single').map((t) => parseInt(t.text, 10) || 3)[0],
              slurs: nt.flatMap((x) => x.all('slur')).map((s) => s.attrs.type), silent: k.attrs.dynamics === '0' || !!k.get('cue'), key };
            bar.notes.push(n); all.push(n); byId.set(n.id, n);
          }
        }
        if (pi === 0) { bar.time = time; bar.key = key; bar.div = div; bar.clefs = { ...clefs }; } bar.divs = bar.divs || []; bar.divs[pi] = div;
        bar.len = Math.max(bar.len, Math.round(max)); void octave;
      });
    });
    // Files are not exact: triplets are rounded, and long runs are often stored a little short or long.
    bars.forEach((b, i) => { b.time = b.time || (bars[i - 1] || {}).time || [4, 4]; const full = barTicks(b.time), sound = Math.max(0, ...b.notes.filter((n) => !n.rest).map((n) => n.at + n.dur)); if (!b.len || Math.abs(b.len - full) <= SLACK || (b.len > full && sound <= full + SLACK && sound > full * 0.5) || (b.notes.length > 12 && b.len < full && b.len >= full * 0.87 && !b.implicit && !b.repEnd && !b.repStart && !b.volta && !b.voltaEnd && !(bars[i + 1] && (bars[i + 1].repStart || bars[i + 1].volta)) && !(bars[0].implicit && Math.abs(bars[0].len + b.len - full) < SLACK) && !(bars[i + 1] && Math.abs(bars[i + 1].len + b.len - full) < SLACK) && !(bars[i - 1] && Math.abs(bars[i - 1].len + b.len - full) < SLACK))) b.len = full; else for (const g of [1, 2, 4, 3, 8, 6]) { const near = Math.round(b.len * g / Q) * Q / g; if (Math.abs(near - b.len) <= Q * 0.07) { b.len = near; break; } } if (i === 0 && !b.implicit && b.len < barTicks(b.time)) b.implicit = true; });
    let t = 0; for (const b of bars) { b.start = t; t += b.len; } this.length = t;
    this.order = this.unfold(); this.tempi = this.readTempi(); this._play = null;
  }
  // The order the bars are actually played in: repeats, first and second endings, D.C., D.S., Fine and Coda.
  unfold() {
    const b = this.bars, out = [], n = b.length, mark = (i, k) => b[i].dirs.some((d) => { const s = d.el.tag === 'sound' ? d.el : d.el.get('sound'); return s && s.attrs[k] !== undefined; }) || (b[i].el && b[i].el.all('sound').some((s) => s.attrs[k] !== undefined));
    const endOf = (i) => { let j = i; while (j < n - 1 && !b[j].voltaEnd) j++; return j; };
    let i = 0, from = 0, pass = 1, jumped = false, guard = 0; const taken = new Map();
    while (i < n && guard++ < 20000) {
      if (b[i].repStart && from !== i) { from = i; pass = 1; }
      if (b[i].volta && !(jumped ? b[i].volta.includes(Math.max(...b[i].volta)) && !hasLater(b, i) : b[i].volta.includes(pass))) { i = endOf(i) + 1; continue; }
      out.push(i);
      if (jumped && mark(i, 'fine')) break;
      if (jumped && mark(i, 'tocoda')) { const c = b.findIndex((_, k) => k > i && mark(k, 'coda')); if (c > 0) { i = c; continue; } }
      if (b[i].repEnd && !jumped) { const k = taken.get(i) || 1; if (k < b[i].times) { taken.set(i, k + 1); pass = k + 1; i = from; continue; } if (!(b[i + 1] && b[i + 1].volta)) { from = i + 1; pass = 1; } }
      if (!jumped && mark(i, 'dacapo')) { jumped = true; i = 0; from = 0; continue; }
      if (!jumped && mark(i, 'dalsegno')) { jumped = true; const s = b.findIndex((_, k) => mark(k, 'segno')); i = Math.max(0, s); continue; }
      i++;
    }
    return out.length ? out : b.map((_, k) => k);
  }
  readTempi() {   // [{bar, at, qpm, word?}] quarter notes a minute
    const out = []; let guess = null;
    this.bars.forEach((b) => b.dirs.forEach((d) => { const s = d.el.tag === 'sound' ? d.el : d.el.get('sound'), qpm = s && parseFloat(s.attrs.tempo); let v = Number.isFinite(qpm) && qpm > 0 ? qpm : null;
      const mm = d.el.all('direction-type').map((x) => x.get('metronome')).find(Boolean); if (!v && mm && mm.get('per-minute')) { const per = parseFloat(mm.val('per-minute').replace(/[^\d.]/g, ' ')), u = lengthOf({ type: mm.val('beat-unit') || 'quarter', dots: mm.all('beat-unit-dot').length }) / Q; if (per > 0) v = per * u; }
      const words = d.el.all('direction-type').flatMap((x) => x.all('words')).map((w) => w.text).join(' '); if (!v && words) { const w = TEMPO_BPM.find(([re]) => re.test(words)); if (w && b.i === 0 && !guess) guess = { bar: b.i, at: d.at, qpm: w[1] * (b.time[1] === 8 && b.time[0] % 3 === 0 ? 1.0 : 1), guess: true }; }
      if (v) out.push({ bar: b.i, at: d.at, qpm: Math.min(400, Math.max(10, v)), el: d.el }); }));
    if (!out.length || out[0].bar > 0 || out[0].at > 0) out.unshift(guess || { bar: 0, at: 0, qpm: out.length ? out[0].qpm : 96, guess: true });
    return out;
  }
  get guessedTempo() { return !!this.tempi[0].guess; }

  /* ---------- what sounds ---------- */
  // The notes in playing order, on one long count of ticks: repeats unrolled, ties joined. Each knows every printed note it
  // comes from, so the page can light up all of them.
  play() {
    if (this._play) return this._play;
    const spans = [], out = []; let t = 0; this.order.forEach((bi, k) => { spans.push({ bar: bi, k, t, len: this.bars[bi].len }); t += this.bars[bi].len; });
    const open = new Map();
    for (const s of spans) { const ns = this.bars[s.bar].notes.filter((n) => !n.rest && !n.silent).sort((a, b) => a.at - b.at || (a.grace ? 0 : 1) - (b.grace ? 0 : 1));
      const graces = {}; for (const n of ns) { const at = s.t + n.at, key = n.p + '|' + n.hand; if (n.grace) { (graces[n.at + '|' + n.staff + '|' + n.voice] = graces[n.at + '|' + n.staff + '|' + n.voice] || []).push(n); continue; }
        if (n.tied) { const o = open.get(key); if (o && Math.abs(o.at + o.dur - at) < 8) { o.dur += n.dur; o.ids.push(n.id); o.spans.push([at, at + n.dur, n.id]); if (!n.tie) open.delete(key); if (n.fermata) o.fermata = true; continue; } }
        const e = { p: n.p, at, dur: n.dur, h: n.hand, ids: [n.id], spans: [[at, at + n.dur, n.id]], src: n, bar: s.bar, k: s.k, graces: graces[n.at + '|' + n.staff + '|' + n.voice], fermata: n.fermata }; delete graces[n.at + '|' + n.staff + '|' + n.voice]; out.push(e); if (n.tie) open.set(key, e); } }
    // the same key struck twice at once in two voices is one key on a piano
    const seen = new Map(), one = []; for (const e of out.sort((a, b) => a.at - b.at || a.p - b.p)) { const k = e.p + '@' + e.at, o = seen.get(k); if (o) { o.ids.push(...e.ids); o.spans.push(...e.spans); o.dur = Math.max(o.dur, e.dur); } else { seen.set(k, e); one.push(e); } }
    return this._play = { notes: one, spans, length: t };
  }

  /* ---------- does this bar add up? ---------- */
  check(i) {
    const b = this.bars[i], want = barTicks(b.time), out = []; if (!b.notes.length) return out;
    for (let pi = 0; pi < this.parts.length; pi++) { const name = this.rowsOf(i, pi), mine = b.notes.filter((n) => n.part === pi && !n.grace && !n.chord); for (const staff of [...new Set(mine.map((n) => n.staff))]) {
      const cover = mine.filter((n) => n.staff === staff || name(n.staff, n.voice).startsWith(staff + '|')).map((n) => [n.at, n.at + n.dur]).sort((x, y) => x[0] - y[0]); let end = 0, hole = 0; for (const [s, e] of cover) { if (s > end + SLACK) hole += s - end; end = Math.max(end, e); }
      const hand = this.parts.length === 2 ? (pi ? 0 : 1) : staff === 1 ? 1 : 0; if (end > want + SLACK) out.push({ kind: 'long', hand, got: end, want }); else if ((end < want - SLACK || hole > SLACK * 2) && !this.mayBeShort(i, end)) out.push({ kind: 'short', hand, got: end - hole, want });
    } }
    return out;
  }
  mayBeShort(i, end) { const b = this.bars[i]; end = Math.abs(end - b.len) <= SLACK ? b.len : end; const p = this.bars[i - 1], x = this.bars[i + 1]; if (i === 0 || i === this.bars.length - 1 || b.implicit) return end === b.len; return end === b.len && (b.repEnd || b.repStart || b.volta || b.voltaEnd || (p && (p.repEnd || p.voltaEnd)) || (x && x.repStart)); }

  /* ---------- editing: one bar at a time ---------- */
  snapshot(list, more) { const bars = [...new Set(list.flatMap((i) => [i - 1, i, i + 1]))].filter((i) => this.bars[i]);   // ties and note values can reach into the neighbours
    this.undoStack.push({ bars: bars.map((i) => [i, this.bars[i].els.map((e) => e && e.clone())]), ...more }); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; }
  swap(from, to) { const s = from.pop(); if (!s) return null; const now = { bars: s.bars.map(([i, els]) => { const cur = this.bars[i].els; els.forEach((e, pi) => { if (!e) return; const part = this.parts[pi], at = part.kids.indexOf(cur[pi]); part.kids[at] = e; }); return [i, cur]; }) }; if (s.count !== undefined || s.whole) { now.whole = this.parts.map((p) => p.kids.slice()); s.whole.forEach((k, pi) => { this.parts[pi].kids = k; }); } to.push(now); this.index(); return s.bars.map(([i]) => i); }
  undo() { return this.swap(this.undoStack, this.redoStack); }
  redo() { return this.swap(this.redoStack, this.undoStack); }

  // Files number voices in two ways: a voice that weaves between the staves, or the same number used once on each staff. If the
  // notes under one number overlap in time, it is really two voices.
  rowsOf(i, pi) { const by = {}; for (const n of this.bars[i].notes) if (n.part === pi && !n.chord && !n.grace) (by[n.voice] = by[n.voice] || []).push(n); const key = new Map(); for (const v in by) { const ns = by[v].slice().sort((a, b) => a.at - b.at), split = ns.some((n, k) => k && n.at < ns[k - 1].at + ns[k - 1].dur - SLACK), home = {}; for (const n of ns) home[n.staff] = (home[n.staff] || 0) + 1; const h = +Object.entries(home).sort((a, b) => b[1] - a[1])[0][0]; key.set(v, split ? null : h); } return (staff, voice) => `${key.get(voice) ?? staff}|${voice}`; }
  // A bar as movable pieces: each voice a row of events laid end to end, everything else pinned to its moment.
  open(i, pi = 0) {
    const m = this.bars[i].els[pi], div = this.bars[i].divs[pi], voices = new Map(), pins = [], name = this.rowsOf(i, pi); let at = 0, last = null;
    for (const k of m.kids) {
      if (k.tag === 'backup') at = Math.max(0, at - Math.round(k.num('duration', 0) / div * Q)); else if (k.tag === 'forward') at += Math.round(k.num('duration', 0) / div * Q);
      else if (k.tag === 'note') { const v = name(k.num('staff', 1), k.val('voice') || '1'); if (k.get('chord') && last) { last.els.push(k); continue; } const grace = !!k.get('grace'), dur = grace ? 0 : Math.round(k.num('duration', 0) / div * Q); if (!voices.has(v)) voices.set(v, []); const row = voices.get(v), prev = row[row.length - 1], gap = at - (prev ? prev.at + prev.dur : 0); if (gap > 0) row.push({ gap: true, at: at - gap, dur: gap, els: [] }); row.push(last = { at, dur, grace, els: [k] }); at += dur; }
      else pins.push({ el: k, at, end: k.tag === 'barline' && (k.attrs.location || 'right') === 'right' });
    }
    return { i, pi, m, div, voices, pins };
  }
  // Put the bar back together. Voices listed in `touched` get fresh beams and tuplet brackets; printed accidentals are recounted.
  close(o, touched = []) {
    const { m, voices, pins, i, pi } = o, bar = this.bars[i], time = bar.time, key = bar.key; let unit = Q / o.div; const need = [];
    for (const row of voices.values()) for (const e of row) need.push(e.dur); const g = need.reduce((a, d) => { while (d) [a, d] = [d, a % d]; return a; }, Q); if (g && (g / unit) % 1) { unit = Math.min(unit, g); }
    let scale = 1; if (Q / unit !== o.div) { scale = (Q / unit) / o.div; if (scale % 1) { unit = 1; scale = Q / o.div; } }
    for (const v of touched) { const row = (voices.get(v) || []).filter((e) => !e.gap && e.els.length); const ev = row.map((e) => { const l = lenOf(e.els[0]); return { at: e.at, dur: e.dur, type: l.type, dots: l.dots, tuplet: l.tuplet, grace: e.grace, rest: !e.els[0].get('pitch'), row: e }; }); tupletGroups(ev); beamGroups(ev, time);
      for (const e of ev) e.row.els.forEach((el, k) => { el.drop('beam'); for (const nt of el.all('notations')) { nt.drop('tuplet'); } if (k === 0) { (e.beams || []).forEach((b, l) => el.add('beam', b, { number: String(l + 1) })); if (e.tupStart || e.tupStop) { let nt = el.get('notations'); if (!nt) nt = el.add('notations'); if (e.tupStart) nt.add('tuplet', undefined, { type: 'start', bracket: e.beams ? 'no' : 'yes' }); if (e.tupStop) nt.add('tuplet', undefined, { type: 'stop' }); } } el.kids = el.kids.filter((x) => x.tag !== 'notations' || x.kids.length); sortNote(el); }); }
    const kids = [], dur = (t) => String(Math.round(t / unit)); let at = 0; const move = (to) => { if (to < at) kids.push(new El('backup')) && kids[kids.length - 1].add('duration', dur(at - to)); else if (to > at) { kids.push(new El('forward')); kids[kids.length - 1].add('duration', dur(to - at)); } at = to; };
    const head = pins.filter((p) => p.at === 0 && !p.end), mid = pins.filter((p) => p.at > 0 && !p.end); for (const p of head) kids.push(p.el);
    const rows = [...voices.entries()].filter(([, r]) => r.some((e) => !e.gap)).sort(([a], [b]) => { const [s1, v1] = a.split('|'), [s2, v2] = b.split('|'); return s1 - s2 || v1 - v2 || (v1 < v2 ? -1 : 1); });
    rows.forEach(([, row], ri) => { move(0); for (const e of row) { if (ri === 0) while (mid.length && mid[0].at <= e.at) { const p = mid.shift(); if (p.at !== at && p.at < e.at) move(p.at); kids.push(p.el); } if (e.gap) continue; if (e.at !== at) move(e.at); e.els.forEach((el, k) => { if (k) { if (!el.get('chord')) el.add('chord'); } else el.drop('chord'); if (!e.grace) { el.drop('duration'); el.add('duration', dur(e.dur)); } sortNote(el); kids.push(el); }); at = e.at + e.dur; } });
    while (mid.length) { const p = mid.shift(); move(p.at); kids.push(p.el); }
    const full = Math.max(...rows.map(([, r]) => r.reduce((t, e) => Math.max(t, e.at + e.dur), 0)), 0); if (at < full) move(full);
    for (const p of pins.filter((x) => x.end)) kids.push(p.el); m.kids = kids;
    if (unit !== Q / o.div) { let a = m.get('attributes'); if (!a) { a = new El('attributes'); m.kids.unshift(a); } a.drop('divisions'); a.kids.unshift(Object.assign(new El('divisions'), { text: String(Q / unit) })); const nx = this.parts[pi].all('measure')[i + 1]; if (nx && !(nx.get('attributes') && nx.get('attributes').get('divisions'))) { let b = nx.kids[0] && nx.kids[0].tag === 'attributes' ? nx.kids[0] : null; if (!b) { b = new El('attributes'); nx.kids.unshift(b); } b.kids.unshift(Object.assign(new El('divisions'), { text: String(o.div) })); } }
    this.accidentals(m, key);
  }
  accidentals(m, key) {   // which sharps, flats and naturals have to be printed in this bar
    const by = {}; let at = 0, last = 0, k0 = key; for (const k of m.kids) { if (k.tag === 'attributes' && k.get('key')) k0 = Math.round(k.get('key').num('fifths', k0)); if (k.tag === 'backup') at -= k.num('duration', 0); else if (k.tag === 'forward') at += k.num('duration', 0); else if (k.tag === 'note') { const start = k.get('chord') ? last : at; if (!k.get('chord')) { last = at; if (!k.get('grace')) at += k.num('duration', 0); } if (k.get('pitch')) { const s = k.num('staff', 1); (by[s] = by[s] || []).push({ k, start, p: pitchOf(k), tied: k.all('tie').some((t) => t.attrs.type === 'stop') }); } } }
    for (const s in by) { by[s].sort((a, b) => a.start - b.start || diatonic(a.p) - diatonic(b.p)); printedAccidentals(by[s].map((x) => ({ ...x.p, tied: x.tied })), k0).forEach((acc, i) => { const el = by[s][i].k; el.drop('accidental'); if (acc) { el.add('accidental', acc); sortNote(el); } }); }
  }
  locate(id) { const n = this.byId.get(id); if (!n) return null; const o = this.open(n.bar, n.part), [v, row] = [...o.voices.entries()].find(([, r]) => r.some((x) => x.els.includes(n.el))), e = row.find((x) => x.els.includes(n.el)); return { n, o, v, row, e, k: e.els.indexOf(n.el) }; }
  relay(row) { let t = 0; for (const e of row) { e.at = t; t += e.dur; } }
  edit(bars, fn) { this.snapshot(bars); const r = fn(); this.index(); return r === undefined ? true : r; }
  setPitch(id, p) { const L = this.locate(id); if (!L) return false; const { n, o, e } = L; if (!n.rest && e.els.some((x) => x !== n.el && x.get('pitch') && diatonic(pitchOf(x)) === diatonic(p) && (pitchOf(x).alter || 0) === (p.alter || 0))) return false;
    const chain = this.chain(n); return this.edit([...new Set(chain.map((c) => c.bar))], () => { for (const c of chain) setPitchEl(c.el, p); for (const b of new Set(chain.map((c) => c.bar))) { const q = this.open(b, n.part); this.close(q); } void o; }); }
  chain(n) {   // a tied note is one sound: change its pitch everywhere it is written
    const out = [n]; const step = (cur, dir) => { const at = this.bars[cur.bar].start + (dir > 0 ? cur.at + cur.dur : cur.at); return this.notes.find((x) => !x.rest && x.p === n.p && x.part === n.part && x.hand === n.hand && x !== cur && (dir > 0 ? x.tied && this.bars[x.bar].start + x.at === at : x.tie && this.bars[x.bar].start + x.at + x.dur === at)); };
    for (let c = n; c.tie;) { const x = step(c, 1); if (!x || out.includes(x)) break; out.push(x); c = x; } for (let c = n; c.tied;) { const x = step(c, -1); if (!x || out.includes(x)) break; out.push(x); c = x; } return out; }
  shift(id, { steps = 0, semis = 0, octaves = 0 }) { const n = this.byId.get(id); if (!n || n.rest) return false; const p = { ...n.pitch }; if (octaves) p.oct += octaves; if (steps) { const d = diatonic(p) + steps; p.step = STEPS[((d % 7) + 7) % 7]; p.oct = Math.floor(d / 7); p.alter = keyAlter(this.bars[n.bar].key, p.step); } if (semis) { const a = (p.alter || 0) + semis; if (Math.abs(a) <= 1) p.alter = a; else { const d = diatonic(p) + Math.sign(semis), want = midiOf(p) + semis; p.step = STEPS[((d % 7) + 7) % 7]; p.oct = Math.floor(d / 7); p.alter = 0; p.alter = want - midiOf(p); } } const m = midiOf(p); if (m < 21 || m > 108) return false; return this.setPitch(id, p); }
  // Change how long a note, chord or rest lasts. What follows in the same voice moves up or back with it.
  setLength(id, { type, dots = 0, tuplet }) { const L = this.locate(id); if (!L || L.e.grace) return false; return this.edit([L.n.bar], () => { const { o, v, row, e } = L; for (const el of e.els) { el.drop('type'); el.drop('dot'); el.drop('time-modification'); el.add('type', type); for (let i = 0; i < dots; i++) el.add('dot'); if (tuplet) { const tm = el.add('time-modification'); tm.add('actual-notes', tuplet.a); tm.add('normal-notes', tuplet.n); } const r = el.get('rest'); if (r) delete r.attrs.measure; sortNote(el); } e.dur = Math.round(lengthOf({ type, dots, tuplet })); this.relay(row); this.close(o, [v]); }); }
  remove(id) { const L = this.locate(id); if (!L) return false; const { n, o, v, row, e } = L, chain = [n]; return this.edit([n.bar], () => { void chain; if (e.els.length > 1) { e.els = e.els.filter((x) => x !== n.el); } else if (n.rest || e.grace) { row.splice(row.indexOf(e), 1); this.relay(row); if (!row.some((x) => !x.gap)) o.voices.delete(v); } else { this.toRest(n.el); } this.close(o, [v]); this.unpairTies(n.bar); }); }
  toRest(el) { el.kids = el.kids.filter((k) => ['chord', 'duration', 'voice', 'type', 'dot', 'time-modification', 'staff'].includes(k.tag)); el.drop('chord'); el.add('rest'); sortNote(el); }
  unpairTies(i) { this.index(); for (const n of this.notes) { if (Math.abs(n.bar - i) > 1) continue; if (n.tie && !this.partner(n)) this.untie(n, 'start'); if (n.tied && !this.notes.some((x) => x.tie && x.p === n.p && x.part === n.part && this.bars[x.bar].start + x.at + x.dur === this.bars[n.bar].start + n.at)) this.untie(n, 'stop'); } }
  partner(n) { const end = this.bars[n.bar].start + n.at + n.dur; return this.notes.find((x) => !x.rest && !x.grace && x !== n && x.p === n.p && x.part === n.part && this.bars[x.bar].start + x.at === end); }
  untie(n, type) { n.el.kids = n.el.kids.filter((k) => !(k.tag === 'tie' && k.attrs.type === type)); for (const nt of n.el.all('notations')) nt.kids = nt.kids.filter((k) => !(k.tag === 'tied' && k.attrs.type === type)); n.el.kids = n.el.kids.filter((k) => k.tag !== 'notations' || k.kids.length); }
  // Join a note to the next one of the same pitch, or cut the tie if there is one.
  toggleTie(id) { const n = this.byId.get(id); if (!n || n.rest) return false; const x = this.partner(n); if (!x) return false; return this.edit([...new Set([n.bar, x.bar])], () => { if (n.tie) { this.untie(n, 'start'); this.untie(x, 'stop'); } else for (const [y, type] of [[n, 'start'], [x, 'stop']]) { y.el.add('tie', undefined, { type }); let nt = y.el.get('notations'); if (!nt) nt = y.el.add('notations'); nt.kids.unshift(new El('tied', { type })); sortNote(y.el); } for (const b of new Set([n.bar, x.bar])) this.close(this.open(b, n.part)); }); }
  // Add a note to a chord, or turn a rest into a note.
  addNote(id, p) { const L = this.locate(id); if (!L) return false; const { n, o, v, e } = L; if (n.rest) { const ok = this.edit([n.bar], () => { const r = n.el.get('rest'), whole = r && r.attrs.measure === 'yes'; setPitchEl(n.el, p); if (!n.el.get('type')) { const pl = plainLength(e.dur) || { type: 'whole', dots: 0 }; n.el.add('type', pl.type); for (let i = 0; i < pl.dots; i++) n.el.add('dot'); sortNote(n.el); } void whole; this.close(o, [v]); }); return ok && id; }
    if (e.els.some((x) => { const q = pitchOf(x); return q && midiOf(q) === midiOf(p); })) return false; const el = new El('note', { id: newId() }); for (const k of e.els[0].kids) if (['grace', 'duration', 'voice', 'type', 'dot', 'time-modification', 'staff', 'stem'].includes(k.tag)) el.kids.push(k.clone()); el.add('chord'); setPitchEl(el, p); this.edit([n.bar], () => { e.els.push(el); this.close(o, [v]); }); return el.attrs.id; }
  // Put a new note or rest right after this one in the same voice.
  insertAfter(id, p, len) { const L = this.locate(id); if (!L) return false; const { n, o, v, row, e } = L, el = new El('note', { id: newId() }), l = len || lenOf(e.els[0]); if (p) setPitchEl(el, p); else el.add('rest'); el.add('voice', n.voice); el.add('type', l.type); for (let i = 0; i < (l.dots || 0); i++) el.add('dot'); if (l.tuplet) { const tm = el.add('time-modification'); tm.add('actual-notes', l.tuplet.a); tm.add('normal-notes', l.tuplet.n); } if (n.el.get('staff')) el.add('staff', n.staff); sortNote(el); this.edit([n.bar], () => { row.splice(row.indexOf(e) + 1, 0, { at: 0, dur: Math.round(lengthOf(l)), grace: false, els: [el] }); this.relay(row); this.close(o, [v]); }); return el.attrs.id; }
  // The other hand plays this note. It joins a chord of the same moment and length there if there is one, else gets a voice of its own.
  otherHand(id) { const L = this.locate(id); if (!L || this.parts.length > 1 || this.solo) return false; const { n, o, v, row, e } = L, to = n.staff === 1 ? 2 : 1; return this.edit([n.bar], () => { if (e.els.length > 1) e.els = e.els.filter((x) => x !== n.el); else { const r = n.el.clone(); r.attrs.id = newId(); this.toRest(r); e.els = [r]; if (n.rest) return; } n.el.drop('staff'); n.el.add('staff', to); n.el.drop('chord'); n.el.drop('beam'); n.el.drop('stem');
      const rows = [...o.voices.entries()].filter(([k]) => +k.split('|')[0] === to), twin = rows.flatMap(([k, r]) => r.filter((x) => !x.gap && !x.grace && x.at === e.at && x.dur === e.dur).map((x) => ({ k, x }))).sort((a, b) => (a.x.els[0].get('pitch') ? 0 : 1) - (b.x.els[0].get('pitch') ? 0 : 1))[0]; let tv;
      if (twin) { tv = twin.k; n.el.drop('voice'); n.el.add('voice', tv.split('|')[1]); if (twin.x.els[0].get('pitch')) twin.x.els.push(n.el); else twin.x.els = [n.el]; }
      else { const free = rows.find(([, r]) => !r.some((x) => !x.gap && x.els[0].get('pitch') && x.at < e.at + e.dur && x.at + x.dur > e.at) && !r.some((x) => !x.gap)); let name = free ? free[0].split('|')[1] : null; if (!name) { const used = new Set([...o.voices.keys()].map((k) => k.split('|')[1])); let k = to === 2 ? 5 : 1; while (used.has(String(k))) k++; name = String(k); } tv = `${to}|${name}`; n.el.drop('voice'); n.el.add('voice', name); const r = []; if (e.at) r.push({ gap: true, at: 0, dur: e.at, els: [] }); r.push({ at: e.at, dur: e.dur, grace: e.grace, els: [n.el] }); o.voices.set(tv, r); }
      sortNote(n.el); void row; this.close(o, [v, tv]); }); }
  attributesOf(i, pi = 0) { const m = this.bars[i].els[pi]; let a = m.kids.find((k) => k.tag === 'attributes'); if (!a) { a = new El('attributes'); m.kids.splice(m.kids.findIndex((k) => k.tag !== 'barline' || (k.attrs.location !== 'left')) || 0, 0, a); } return a; }
  setKey(i, fifths) { const bars = this.stretch(i, 'keyHere'); return this.edit(bars, () => { this.parts.forEach((_, pi) => { const a = this.attributesOf(i, pi); a.drop('key'); const k = new El('key'); k.add('fifths', fifths); a.kids.splice(a.get('divisions') ? 1 : 0, 0, k); }); this.index(); for (const b of bars) this.parts.forEach((_, pi) => this.accidentals(this.bars[b].els[pi], fifths)); }); }
  setTime(i, [b, t]) { const bars = this.stretch(i, 'timeHere'); return this.edit(bars, () => { this.parts.forEach((_, pi) => { const a = this.attributesOf(i, pi); a.drop('time'); const k = new El('time'); k.add('beats', b); k.add('beat-type', t); const at = a.kids.findIndex((x) => !['divisions', 'key'].includes(x.tag)); a.kids.splice(at < 0 ? a.kids.length : at, 0, k); }); this.index(); for (const x of bars) this.parts.forEach((_, pi) => { const o = this.open(x, pi); this.close(o, [...o.voices.keys()]); }); }); }
  stretch(i, flag) { const out = [i]; for (let k = i + 1; k < this.bars.length && !this.bars[k][flag]; k++) out.push(k); return out; }
  // A piece with several tempo marks keeps their proportions.
  // What is printed at a note: a dynamic's name, 'crescendo', 'diminuendo', or ''.
  dynamicAt(id) { const n = this.byId.get(id); if (!n) return ''; for (const d of this.bars[n.bar].dirs) { if (d.el.tag !== 'direction' || Math.abs(d.at - n.at) > 1) continue; for (const t of d.el.all('direction-type')) { const y = t.get('dynamics'), w = t.get('wedge'); if (y && y.kids.length) return y.kids[0].tag; if (w && w.attrs.type !== 'stop' && w.attrs.type !== 'continue') return w.attrs.type; } } return ''; }
  // els: [{ el, at }] to print at this note instead of what is there. A hairpin that goes takes its end with it.
  setDynamic(id, els) {
    const n = this.byId.get(id); if (!n) return false; const has = (p, k) => p.el.tag === 'direction' && p.el.all('direction-type').some((t) => t.get(k)), kind = (p) => p.el.all('direction-type').map((t) => t.get('wedge')).find(Boolean)?.attrs, gone = this.open(n.bar, 0).pins.filter((p) => Math.abs(p.at - n.at) <= 1 && (has(p, 'dynamics') || (has(p, 'wedge') && kind(p).type !== 'stop'))), open = gone.filter((p) => has(p, 'wedge')), ends = [];
    for (const w of open) { const num = kind(w).number || '1'; for (let b = n.bar; b < Math.min(this.bars.length, n.bar + 12); b++) { const e = this.open(b, 0).pins.find((p) => has(p, 'wedge') && kind(p).type === 'stop' && (kind(p).number || '1') === num && (b > n.bar || p.at > n.at)); if (e) { ends.push({ b, el: e.el }); break; } } }
    return this.edit([...new Set([n.bar, ...ends.map((e) => e.b)])], () => { for (const { b, el } of ends) if (b !== n.bar) { const o = this.open(b, 0); o.pins = o.pins.filter((p) => p.el !== el); this.close(o); } const o = this.open(n.bar, 0), out = new Set([...gone.map((p) => p.el), ...ends.map((e) => e.el)]); o.pins = o.pins.filter((p) => !out.has(p.el)).concat(els).sort((a, b) => a.at - b.at); this.close(o); });
  }
  setTempo(to) { const list = this.tempi.slice(), k = to / list[0].qpm, first = this.bars[0]; return this.edit([...new Set([0, ...list.map((t) => t.bar)])], () => { for (const t of list) { const qpm = t === list[0] ? to : t.qpm * k; if (t.el) { const s = t.el.tag === 'sound' ? t.el : t.el.get('sound') || t.el.add('sound'); s.attrs.tempo = String(+qpm.toFixed(2)); const mm = t.el.all('direction-type').map((x) => x.get('metronome')).find(Boolean); if (mm && mm.get('per-minute')) { const u = lengthOf({ type: mm.val('beat-unit') || 'quarter', dots: mm.all('beat-unit-dot').length }) / Q; mm.get('per-minute').text = String(Math.round(qpm / u)); } } else { const compound = first.time[1] === 8 && first.time[0] % 3 === 0, d = new El('direction', { placement: 'above' }), mm = d.add('direction-type').add('metronome'); mm.add('beat-unit', 'quarter'); if (compound) mm.add('beat-unit-dot'); mm.add('per-minute', Math.round(compound ? qpm / 1.5 : qpm)); d.add('sound', undefined, { tempo: String(+qpm.toFixed(2)) }); const m = first.el; m.kids.splice(m.kids.findIndex((k) => k.tag === 'note'), 0, d); } } }); }
  addBar(i) { this.snapshot([], { whole: this.parts.map((p) => p.kids.slice()) }); this.parts.forEach((p, pi) => { const m = new El('measure', { number: String(i + 2) }), staves = this.solo || this.parts.length > 1 ? 1 : 2, len = barTicks(this.bars[i].time), nx = this.bars[i + 1], div = this.bars[i].divs[pi]; for (let s = 1; s <= staves; s++) { if (s > 1) m.add('backup').add('duration', Math.round(len / Q * div)); const n = new El('note', { id: newId() }); n.add('rest', undefined, { measure: 'yes' }); n.add('duration', Math.round(len / Q * div)); n.add('voice', s > 1 ? 5 : 1); if (staves > 1) n.add('staff', s); m.kids.push(n); } void nx; const at = p.kids.indexOf(this.bars[i].els[pi]); p.kids = p.kids.slice(); p.kids.splice(at + 1, 0, m); }); this.renumber(); this.index(); return true; }
  removeBar(i) { if (this.bars.length < 2) return false; this.snapshot([], { whole: this.parts.map((p) => p.kids.slice()) }); this.parts.forEach((p, pi) => { const m = this.bars[i].els[pi], nx = this.bars[i + 1] && this.bars[i + 1].els[pi], a = m.get('attributes'); if (a && nx) { const c = nx.clone(), b = c.kids.find((k) => k.tag === 'attributes'); if (!b) c.kids.unshift(a.clone()); else for (const k of a.kids) if (!b.get(k.tag)) b.kids.unshift(k.clone()); p.kids = p.kids.map((x) => x === nx ? c : x); } p.kids = p.kids.filter((x) => x !== m); }); this.renumber(); this.index(); return true; }
  renumber() { this.parts.forEach((p) => { let k = p.kids[0] && p.kids[0].attrs.implicit === 'yes' ? 0 : 1; p.all('measure').forEach((m) => { m.attrs.number = String(k++); }); }); }
}
const hasLater = (b, i) => { for (let k = i + 1; k < b.length; k++) { if (b[k].repStart) return false; if (b[k].volta) return true; if (b[k].repEnd && !b[k].volta) return false; } return false; };
function partwise(t) { const root = new El('score-partwise', { ...t.attrs }), parts = new Map(); for (const k of t.kids) { if (k.tag !== 'measure') { root.kids.push(k); continue; } for (const p of k.all('part')) { if (!parts.has(p.attrs.id)) parts.set(p.attrs.id, new El('part', { id: p.attrs.id })); const m = new El('measure', { ...k.attrs }, p.kids); parts.get(p.attrs.id).kids.push(m); } } root.kids.push(...parts.values()); return root; }
export { TYPES, TYPE_TICKS };
