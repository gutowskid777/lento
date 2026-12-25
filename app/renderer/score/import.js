// Files of notes come in here: MIDI, MusicXML (plain or compressed), PDFs and photos. Recordings go the way they always did.
import { Sheet } from './view.js'; import { Edit, plain } from './edit.js'; import { Score } from './score.js'; import { precise } from './perform.js'; import { readMidi } from './midi.js'; import { textOf } from './xml.js'; import { kindOf, pagesOf, readPages, Told } from './pages.js'; import { assemble } from './read-page.js'; import { writeSheet } from './write.js'; import { printedMarks } from './printed.js';
const bare = (n) => n.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled', base = (p) => String(p).split(/[\\/]/).pop();
export const Import = {
  job: null,
  // tokens: what the file picker or a drop hands over. Answers false for a recording, so the caller carries on as before.
  take(tokens) { const list = tokens.map((t) => ({ t, name: base(t), kind: kindOf(base(t)) })); if (!list.length || list.every((f) => f.kind === 'audio')) return false; this.start(list.filter((f) => f.kind !== 'audio')); return true; },
  async start(list) {
    if (this.job) return; if (!Edit.leave()) return; if (typeof CAPS !== 'undefined' && CAPS && CAPS.omr === false && list.some((f) => f.kind === 'pdf' || f.kind === 'image')) return this.fail('This copy of Lento does not have the page reader. It can still open MIDI and MusicXML files.'); const job = this.job = {}; let how = null;
    try {
      const paper = list.filter((f) => f.kind === 'pdf' || f.kind === 'image'), pick = paper.length ? paper : [list[0]], files = []; how = pick[0].kind; if (paper.length) { this.screen(pick); } for (const f of pick) files.push({ name: f.name, bytes: await window.lento.readFile(f.t) });
      if (paper.length) await this.paper(files, job); else if (how === 'midi') await this.midi(files[0]); else await this.xml(files[0], how);
    } catch (e) { if (!job.stopped) { if (!(e instanceof Told)) console.warn('Lento: the import stopped.', e && e.message); this.fail(e instanceof Told ? e.message : how === 'midi' ? 'This MIDI file could not be read. It may be damaged.' : how === 'xml' || how === 'mxl' ? (/no notes|no music|not a MusicXML/.test(e.message) ? e.message : 'This MusicXML file could not be read. It may be damaged.') : 'Something went wrong while reading this page.'); } } finally { this.job = null; }
  },
  async midi(f) {
    const m = readMidi(new Uint8Array(f.bytes)), notes = m.notes.filter((n) => n.p >= 21 && n.p <= 108); if (!notes.length) throw new Told('There are no piano notes in this MIDI file.'); m.notes = notes; const title = (m.names || []).find((n) => /\p{L}{3}/u.test(n) && !/^(track|piano|right|left|staff|instrument|acoustic|grand|untitled|midi)\b/i.test(n)); void title;
    const song = await window.lento.newSheet({ title: bare(f.name), artist: '', from: 'midi', notes: notes.map(({ p, s, e, v }) => ({ p, s, e, v })), pedal: m.pedal, midi: new Uint8Array(f.bytes), duration: Math.max(...notes.map((n) => n.e)), files: [f] });
    Colors.imported(song.id, Colors.choosePreset(LIB)); await refreshLibrary(); const raw = await window.lento.song(song.id); raw.grid = m; this.open(raw, 'sheet');
  },
  async xml(f, kind) {
    const bytes = new Uint8Array(f.bytes), src = kind === 'mxl' || (bytes[0] === 0x50 && bytes[1] === 0x4b) ? await (await import('./mxl.js')).readMxl(bytes) : textOf(bytes), score = new Score(src), r = precise(score), title = score.title || bare(f.name); Object.assign(Sheet, { score, raw: { title }, takes: { exact: r } }); const midi = await Sheet.midi('exact');
    const song = await window.lento.newSheet({ title, artist: score.composer, from: 'musicxml', sheetOnly: true, score: score.toString(), sheet: { from: 'musicxml', dropped: score.dropped }, notes: plain(r.notes), pedal: r.pedal, midi, duration: r.length, files: [f] });
    Colors.imported(song.id, Colors.choosePreset(LIB)); await refreshLibrary(); this.open(await window.lento.song(song.id), 'sheet'); if (score.dropped.length) Sheet.say(`Lento kept the piano part and left out ${score.dropped.slice(0, 3).join(', ')}${score.dropped.length > 3 ? ' and others' : ''}.`);
  },
  async paper(files, job) {
    const say = (t) => { $('#rd-say').textContent = t; }; const pages = await pagesOf(files, (p, n) => say(n > 1 ? `Opening page ${p} of ${n}` : 'Opening the page')); if (job.stopped) return; await this.paint(pages[0]); let shown = 0;
    const run = readPages(pages, (q) => { if (q.page - 1 !== shown) { shown = q.page - 1; this.paint(pages[shown]); } const of = pages.length > 1 ? `page ${q.page} of ${pages.length}` : 'the page'; const f = q.stage === 'read' || q.stage === 'again' ? 0.25 + 0.75 * (q.done || 0) / Math.max(1, q.total || 1) : q.stage === 'text' || q.stage === 'marks' ? 1 : 0.12; $('#rd-light').style.height = f * 100 + '%'; say(q.stage === 'model' ? `Getting the page reader ready, ${Math.round(q.done / 1e6)} MB` : q.stage === 'look' ? `Finding the staves on ${of}` : q.stage === 'marks' ? `Reading the dynamics on ${of}` : `Reading ${of}`); $('#rd-count').textContent = q.stage === 'read' ? `line ${Math.min(q.total, (q.done || 0) + 1)} of ${q.total}` : ''; }); job.stop = run.stop;
    const got = await run.done; if (!got || job.stopped) return; const read = got.out.map((o) => o.res), used = got.out.map((o) => pages[o.page]), { sheet, marks, bars, say: notes } = assemble(read); if (!bars.length) throw new Told('No bars of music could be read from this page.');
    sheet.title ||= bare(files[0].name); const score = new Score(writeSheet(sheet)), lines = {}; try { printedMarks(score, read, bars, marks); } catch (e) { console.warn('Lento: the dynamics were left out.', e.message); } score.bars.forEach((b, i) => { b.els.forEach((e) => { e.attrs.id = 'b' + i; }); if (bars[i]) lines['b' + i] = bars[i]; }); const r = precise(score);
    // the picture numbers have to match the files kept beside the song, so a skipped page keeps its number
    const num = got.out.map((o) => o.page); for (const l of Object.values(lines)) l.page = num[l.page]; for (const m of Object.values(marks)) m.page = num[m.page]; void used;
    const raw = { id: null, draft: true, from: files.every((f) => kindOf(f.name) === 'pdf') ? 'pdf' : 'photo', sheetOnly: true, title: sheet.title, artist: sheet.composer || '', score: score.toString(), sheet: { from: 'page', marks, lines, done: {} }, notes: plain(r.notes), pedal: r.pedal, duration: r.length, files, pages };
    this.open(raw, 'sheet'); P.pause(); await Edit.start(); const lost = got.skipped.map((s) => s.page), told = [lost.length ? `Page ${lost.join(', ')} had no music Lento could read.` : '', ...notes].filter(Boolean).join(' '); if (told) Sheet.say(told); this.last = { ms: read.map((x) => x.ms), backend: got.info?.backend };
  },
  open(raw, mode) { Sheet.want = mode; const song = Sheet.prepare(raw); P.load(song); P.printA = 1; P.kbIn = 1; showSong(song); S.lastT = P.t; go('player'); },

  /* ---------- the reading screen ---------- */
  screen(list) { $('#reading').classList.remove('failed'); $('#rd-name').textContent = list.length > 1 ? `${list.length} pictures` : list[0].name; $('#rd-say').textContent = 'Opening the page'; $('#rd-count').textContent = ''; $('#rd-light').style.height = '0%'; const c = $('#rd-page'); c.width = c.height = 1; go('reading'); },
  async paint(page) { try { const b = await createImageBitmap(page.blob, { resizeWidth: Math.min(1400, page.w), resizeQuality: 'high' }), c = $('#rd-page'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); b.close(); } catch { /* only a picture */ } },
  fail(text) { if (S.screen !== 'reading') { this.screen([{ name: '' }]); } $('#reading').classList.add('failed'); $('#rd-say').textContent = text; $('#rd-count').textContent = ''; },
  init() { $('#rd-back').addEventListener('click', () => { if (this.job) { this.job.stopped = true; this.job.stop?.(); } go('home'); }); },
};
