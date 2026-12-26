// The page: engraved lines of music that scroll with the song, noteheads that light up in the song's own colours as they
// sound, and sparks where they are struck. Click a note to jump there, drag across bars to loop them.
import { Score } from './score.js';
import { precise, expressive, original, human, played } from './perform.js';
import { shade } from './shade.js';
import { beatTicks, Q } from './theory.js';
import { ask } from './workers.js';
import { dress, lift } from './dress.js';

const NOTHING = { score: null, sheet: null, song: null, reading: 'take' };
export const Sheet = {
  ...NOTHING, mode: 'falls', systems: [], barAt: [], version: 0, busy: false, freeUntil: 0, now: -1, lit: new Map(), sparks: [], lastT: 0,
  get on() { return this.mode !== 'falls' && S.screen === 'player'; },
  laneTop() { return this.mode === 'hybrid' ? 104 + this.height() : 106; },
  // Hybrid shows one line of music at a time, so its strip is as tall as this song's lines are. A rare very tall line shrinks to fit.
  // Its notes are drawn smaller than Sheet Music's: more bars on the line, and most of the window stays with the falling notes.
  scale(mode = this.mode) { const small = this.width() < 560; return mode === 'hybrid' ? (small ? 28 : 34) : small ? 36 : 50; },
  height() { const h = this.systems.map((s) => s.full).sort((a, b) => a - b), n = h.length - 1; return Math.round(clamp(n < 0 ? 220 : Math.max(h[Math.floor(n * 0.8)], h[n] * 0.74) + 4, 110, innerHeight * 0.46)); },
  size() { const h = this.height(); if (h !== this.tall) { this.tall = h; document.documentElement.style.setProperty('--sheeth', h + 'px'); if (this.mode === 'hybrid') layoutAll(); } this.place(); },
  // Sheet Music stacks the lines. In Hybrid each line has the whole strip to itself, and the strip turns from one to the next.
  place() { const one = this.mode === 'hybrid', room = this.tall; let y = 6; for (const s of this.systems) { const h = one ? Math.min(s.full, room - 4) : s.full; if (h !== s.h) { s.h = h; s.el.style.height = h + 'px'; if (s.geo) { s.svg = s.el.querySelector('svg').outerHTML; s.el.textContent = ''; s.geo = s.band = null; } } if (one) s.y = s.i * room + Math.round((room - s.h) / 2); else { if (s.src) y += s.src.h + 22; s.y = y; y += s.h + 6; } s.el.style.top = s.y + 'px'; } if (this.systems.length) $('#pagein').style.height = (one ? this.systems.length * room : y + 200) + 'px'; this.now = -1; },

  /* ---------- a song arrives ---------- */
  prepare(raw) {
    Object.assign(this, NOTHING, { raw, takes: {}, systems: [], barAt: [] }); this.cuts = new Map(); this.lit.clear(); this.sparks.length = 0; this.version++; $('#pagein').textContent = ''; $('#roll').scrollTop = 0;
    if (raw.score) try { this.score = new Score(raw.score); this.sheet = raw.sheet || {}; } catch (e) { console.warn('Lento: this song’s sheet music could not be read.', e.message); }
    if (this.score && this.sheet.from === 'performance' && !this.sheet.shaded) this.unsaved = this.shade();   // sheet music from before Lento wrote dynamics
    this.reading = this.auto(); return this.play(this.reading);
  },
  get take() { return { notes: this.raw.notes, pedal: this.raw.pedal, link: this.sheet.link, hands: this.sheet.hands }; },
  // Nobody has to choose how a song is played. A recording, or a MIDI file somebody really played, is left exactly as it is, and so
  // is its sheet music. A page, or a MIDI file typed in by a machine, gets a light human touch inside its own dynamics.
  auto() { if (!this.score) return 'take'; if (this.raw.sheetOnly) return 'shaped'; if (this.raw.audio || this.raw.audioUrl) return 'take'; return (this.takes.feel ||= played(this.score, this.take)).steady ? 'human' : 'take'; },
  shade() { this.sheet.shaded = 1; try { return shade(this.score, this.take); } catch (e) { console.warn('Lento: dynamics could not be written.', e.message); return 0; } },
  render(kind) { return this.takes[kind] ||= kind === 'exact' ? precise(this.score) : kind === 'shaped' ? expressive(this.score) : kind === 'human' ? human(this.score, this.take) : original(this.score, this.take); },
  play(kind) { const raw = this.raw; if (!this.score) return this.song = prepSong(raw); const r = this.render(kind); return this.song = { ...prepSong({ ...raw, notes: r.notes, pedal: r.pedal, warp: r.warp, duration: kind === 'take' ? raw.duration : r.length }), raw }; },
  shown() { this.controls(); if (this.unsaved) { this.unsaved = 0; this.save(); } this.setMode(this.want || (this.score && this.raw.sheetOnly ? 'sheet' : 'falls')); },
  leave() { this.lit.clear(); this.sparks.length = 0; },

  /* ---------- controls ---------- */
  init() {
    const b = $('#views'), m = $('#viewmenu'), items = [...m.children], shut = (focus) => { m.hidden = true; b.setAttribute('aria-expanded', 'false'); if (focus) b.focus({ preventScroll: true }); };
    b.addEventListener('click', () => { if (!m.hidden) return shut(); m.hidden = false; b.setAttribute('aria-expanded', 'true'); items.find((i) => i.dataset.v === this.mode).focus({ preventScroll: true }); });
    m.addEventListener('click', (e) => { const i = e.target.closest('button'); if (i) { shut(true); this.pick(i.dataset.v); } });
    m.addEventListener('keydown', (e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) items[(items.indexOf(document.activeElement) + d + items.length) % items.length].focus(); else if (e.key === 'Escape') shut(true); else if (e.key !== 'Enter' && e.key !== ' ') { if (e.key === 'Tab') shut(); return; } e.stopPropagation(); if (d || e.key === 'Escape') e.preventDefault(); });
    for (const ev of ['pointerdown', 'focusin']) document.addEventListener(ev, (e) => { if (!m.hidden && !e.target.closest('.viewpick')) shut(); }, true);
    // On a phone the toolbar keeps play, the view, settings and export; speed, loop, sound and tempo wait in settings.
    const small = matchMedia('(max-width: 640px)'), moved = ['.speed', '#loop', '#soundseg', '#tempo'].map((q) => $(q)), before = $('.viewpick'), fit = () => { const home = $('#settings-play'); home.hidden = !small.matches; for (const el of moved) small.matches ? home.append(el) : before.before(el); }; fit(); small.addEventListener('change', fit);
    let dark = false; try { dark = localStorage.getItem('lento.paper') === 'dark'; } catch {} this.setNight(dark); $('#night').addEventListener('click', () => { this.setNight(!this.night); try { localStorage.setItem('lento.paper', this.night ? 'dark' : 'white'); } catch {} });
    $('#tempov').addEventListener('change', (e) => { const v = clamp(+e.target.value || 0, 20, 300); this.setTempo(v); }); $('#tempov').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); });
    const roll = $('#roll'); for (const ev of ['wheel', 'touchmove']) roll.addEventListener(ev, () => { this.chase = false; this.freeUntil = nowS() + 4; }, { passive: true });
    roll.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; const at = this.hit(e); if (!at) return; this.drag = { x: e.clientX, y: e.clientY, a: at, b: at, moved: false }; roll.setPointerCapture(e.pointerId); });
    roll.addEventListener('pointermove', (e) => { const d = this.drag; if (!d) return; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) d.moved = true; if (d.moved) { d.b = this.hit(e) || d.b; this.bands(); } });
    roll.addEventListener('pointerup', () => { const d = this.drag; this.drag = null; if (!d) return; if (!d.moved && this.editor?.on && this.editor.click(d.a)) { this.bands(); return; } if (!d.moved) { const t = this.song.warp.sec(d.a.tick); if (P.loop.on && (t < P.loop.a - 0.01 || t > P.loop.b)) setLoop(false); P.seek(t); } else { const [k0, k1] = this.range(d); const sp = this.score.play().spans; setLoop(true, this.song.warp.sec(sp[k0].t), Math.min(this.song.dur, this.song.warp.sec(sp[k1].t + sp[k1].len))); P.seek(P.loop.a); } this.bands(); });
    roll.addEventListener('pointercancel', () => { this.drag = null; this.bands(); });
  },
  controls() {
    $('#tempo').hidden = !this.score || !this.raw?.sheetOnly;
    if (this.score) { const t = this.score.bars[0].time, beat = beatTicks(t) / Q; this.beat = beat; $('#tempov').value = Math.round(this.score.tempi[0].qpm / beat); $('#tempo').classList.toggle('dotted', beat === 1.5); }
  },
  say(text) { $('#sheetmsg').textContent = text || ''; },
  pick(mode) { this.want = mode; this.setMode(mode); },
  // Night: light notes on black. Off, the page is white paper and every colour turns into an ink that reads on it.
  setNight(on) { this.night = on; document.body.classList.toggle('day', !on); $('#night').setAttribute('aria-pressed', String(on)); this.songColour = null; },
  // After a correction: same place, new notes, redrawn line by line.
  changed() { const tick = this.song.warp.tick(P.now()); this.takes = {}; this.reading = this.auto(); const s = this.play(this.reading), lp = P.loop.on ? [this.song.warp.tick(P.loop.a), this.song.warp.tick(P.loop.b)] : null; P.swap(s, s.warp.sec(tick), this.reading === 'take' && !!s.audio); this.after(s, lp); this.engrave({ keep: true }); },
  async midi(kind) { const { writeMidi } = await import('./midi.js'), r = this.render(kind), tpq = 480, k = tpq / Q, sc = this.score, warp = r.warp, spans = sc.play().spans; const strict = kind === 'exact', T = (sec) => Math.max(0, Math.round(warp.tick(sec) * k)); const tempos = []; if (strict) { for (const sp of spans) for (const t of sc.tempi) if (t.bar === sp.bar) tempos.push({ t: Math.round((sp.t + t.at) * k), bpm: t.qpm }); if (!tempos.length || tempos[0].t) tempos.unshift({ t: 0, bpm: sc.tempi[0].qpm }); } else { let last = null; for (let i = 0; i + 1 < warp.t.length; i++) { const bpm = 60 * (warp.t[i + 1] - warp.t[i]) / Q / (warp.s[i + 1] - warp.s[i]); if (last === null || Math.abs(bpm - last) > last * 0.004) { tempos.push({ t: Math.max(0, Math.round(warp.t[i] * k)), bpm: clamp(bpm, 5, 900) }); last = bpm; } } } const times = [], keys = []; for (const sp of spans) { const b = sc.bars[sp.bar], v = b.time, l = times[times.length - 1], q = keys[keys.length - 1]; if (!l || l.v[0] !== v[0] || l.v[1] !== v[1]) times.push({ t: Math.round(sp.t * k), v }); if (!q || q.v !== b.key) keys.push({ t: Math.round(sp.t * k), v: b.key }); } return writeMidi({ notes: r.notes.map((n) => ({ p: n.p, v: n.v, h: n.h, st: T(n.s), et: Math.max(T(n.s) + 1, T(n.e)) })), pedal: (r.pedal || []).map((e) => ({ t: T(e.t), v: e.v })), tempos, times, keys, tpq, title: this.raw.title || '' }); },
  reveal(bar) { const s = this.barAt[bar], roll = $('#roll'); if (!s) return; this.chase = false; this.freeUntil = nowS() + 6; const top = s.y - (s.src ? s.src.h + 20 : 16); roll.scrollTo({ top: Math.max(0, top - Math.max(0, (roll.clientHeight - (s.y + s.h - top)) / 2)), behavior: REDUCED ? 'auto' : 'smooth' }); },
  marks() {   // doubts, as small lamps over the notes and under the bars
    const E = this.editor; for (const s of this.systems) { if (!s.geo) continue; s.el.querySelectorAll('.doubt').forEach((e) => e.remove()); if (!E?.on) continue; for (const q of E.list) { if (q.bar < s.from || q.bar >= s.to) continue; const b = s.geo.bars[q.bar - s.from], put = (cls, css) => { const el = document.createElement('i'); el.className = cls; el.style.cssText = css; s.el.append(el); }; if (!b) continue; const ids = q.id ? [q.id] : q.ids || []; let any = false; const near = E.score.bars[q.bar].notes.map((n) => [n, s.geo.notes.get(n.id)]).filter((x) => x[1]); for (const id of ids) { const h = s.geo.notes.get(id), me = E.score.byId.get(id); if (h) { any = true; put('doubt', `left:${h.x + h.w / 2}px;top:${Math.min(...near.filter(([n, g]) => n.staff === me.staff && Math.abs(g.x - h.x) < h.w * 1.3).map(([, g]) => g.y)) - 10}px`); } } if (!any) put('doubt wide', `left:${b.l + 6}px;top:${Math.max(b.bot, ...near.map(([, g]) => g.y + g.h)) + 9}px;width:${b.r - b.l - 12}px`); if (q === E.list[E.at] && !q.id && !E.sel) { put('barlit', `left:${b.l}px;top:${b.top - 26}px;width:${b.r - b.l}px;height:${b.bot - b.top + 52}px`); const l = E.lineOf(q.bar), o = s.src; if (l && o && l.page === o.page) { const X = (x) => o.left + (x - o.x0) / (o.x1 - o.x0) * o.w, Y = (y) => -o.h - 6 + (y - o.y0) / (o.y1 - o.y0) * o.h, pad = l.unit * 1.4; put('barlit', `left:${X(l.box.x0)}px;top:${Y(l.box.y0 - pad)}px;width:${X(l.box.x1) - X(l.box.x0)}px;height:${Y(l.box.y1 + pad) - Y(l.box.y0 - pad)}px`); } } } }
  },
  async setMode(mode) {
    this.mode = mode; view.mode = mode; document.body.dataset.view = mode; $('#sheet').hidden = mode === 'falls'; const vb = $('#views'), on = $(`#viewmenu [data-v=${mode}]`), name = on.querySelector('span').textContent; vb.dataset.value = mode; vb.setAttribute('aria-label', 'View: ' + name); $('#viewname').textContent = name; $('#viewicon').innerHTML = on.querySelector('svg').outerHTML; for (const i of $('#viewmenu').children) i.setAttribute('aria-checked', String(i === on));
    const other = mode !== 'falls' && this.systems.length && this.drawnAt !== this.scale(), ready = other && this.cuts.get(this.width() + '|' + this.scale()); if (ready && ready.xml === this.page()) { this.version++; this.draw(ready); }
    this.size(); layoutAll(); if (mode === 'falls') return; if (this.systems.length) this.frame(0, true);
    if (!this.score) await this.write(); else if (!this.systems.length || this.drawnAt !== this.scale()) await this.engrave(); this.controls();
  },
  after(s, lp) { $('#tdur').textContent = fmt(s.dur); if (lp) setLoop(true, Math.max(0, s.warp.sec(lp[0])), Math.min(s.dur, s.warp.sec(lp[1]))); ui.soundState(); this.controls(); this.bands(); },
  setTempo(bpm) { this.score.setTempo(bpm * (this.beat || 1)); this.changed(); if (!this.raw.draft) this.save(); },
  loopHere() { if (!this.on || !this.score || !this.song.warp) return null; const sp = this.score.play().spans, k = this.spanAt(this.song.warp.tick(P.now())), z = Math.min(sp.length - 1, k + 1); return [Math.max(0, this.song.warp.sec(sp[k].t)), Math.min(this.song.dur, this.song.warp.sec(sp[z].t + sp[z].len))]; },
  async save() { if (!this.score || !window.lento.saveScore || this.raw.draft) return; const id = this.raw.id, p = { id, score: this.score.toString(), sheet: this.sheet, title: this.raw.title, artist: this.raw.artist }; if (this.raw.sheetOnly) { const r = this.render('exact'); Object.assign(p, { notes: r.notes.map(({ p: q, s, e, v, h }) => ({ p: q, s: +s.toFixed(4), e: +e.toFixed(4), v, h })), pedal: r.pedal, duration: r.length, midi: await this.midi('exact') }); } try { await window.lento.saveScore(p); this.raw.score = p.score; } catch (e) { this.say('That change could not be saved.'); console.warn('Lento: saving the sheet music failed.', e.message); } },

  // No notation yet: write it from the performance, which stays exactly as it is.
  async write(options = {}) {
    if (this.busy) return; this.busy = true; const raw = this.raw, v = this.version; this.say('Writing the sheet music…');
    try {
      const { result: r } = await ask('transcribe', { input: { notes: raw.grid ? raw.notes.map((n, i) => ({ ...n, st: raw.grid.notes[i].st, et: raw.grid.notes[i].et })) : raw.notes, midi: raw.grid || undefined, title: raw.title, composer: raw.artist, ...options } }); if (v !== this.version) return;
      this.score = new Score(r.xml); this.sheet = { from: 'performance', link: r.link, hands: r.hands, heard: { perBar: r.perBar, compound: r.compound, qpm: r.qpm, beats: r.beats, downbeat: r.downbeat, source: r.source } }; this.takes = {}; this.shade();
      const t = P.now(); this.reading = this.auto(); const s = this.play(this.reading); P.swap(s, this.reading === 'take' ? t : s.warp.sec(this.render('take').warp.tick(t)), !!raw.audio); this.after(s); this.say(''); await this.engrave(); this.save();
    } catch (e) { console.warn('Lento: the sheet music could not be written.', e.message); this.say('The sheet music could not be written.'); } finally { this.busy = false; }
  },

  /* ---------- engraving ---------- */
  layout() { if (this.mode === 'falls' || !this.score) return; clearTimeout(this.later); const w = this.width(); if (this.systems.length && w !== this.engravedAt) this.later = setTimeout(() => this.engrave({ keep: true }), 160); },
  width() { return Math.min(1320, $('#roll').clientWidth || innerWidth) - ($('#roll').clientWidth > 700 ? 48 : 12); },
  page() { return dress(this.score, { starts: this.editor?.starts() || null }); },
  async cut(xml, scale) {   // the lines at one size, kept until the music or the window changes
    const starts = this.editor?.starts() || null, W = this.width(), key = W + '|' + scale, had = this.cuts.get(key); if (had?.xml === xml) return had;
    const r = await ask('engrave', { xml, options: { pageWidth: Math.round(W * 100 / scale), pageHeight: 400, scale, adjustPageHeight: true, breaks: starts ? 'encoded' : 'auto', minLastJustification: starts ? 0 : 0.8, header: 'none', footer: 'none', pageMarginTop: 24, pageMarginBottom: 24, pageMarginLeft: 20, pageMarginRight: 20, svgViewBox: true, svgAdditionalAttribute: ['staff@n'] } }), made = { xml, W, scale, svgs: r.svgs };
    for (const k of this.cuts.keys()) if (!k.startsWith(W + '|')) this.cuts.delete(k); this.cuts.set(key, made); return made;
  },
  async engrave({ keep } = {}) {
    const v = ++this.version, xml = this.page(), cuts = this.cuts; this.engravedAt = this.width(); const r = await this.cut(xml, this.scale()); if (v !== this.version) return; this.draw(r, keep);
    // the other size, made ahead so switching views is instant
    if (!this.editor?.on) setTimeout(() => { if (v === this.version && cuts === this.cuts) this.cut(xml, this.scale(this.mode === 'hybrid' ? 'sheet' : 'hybrid')).catch(() => {}); }, 400);
  },
  draw({ svgs, W, scale }, keep) {
    const E = this.editor; this.engravedAt = W; this.drawnAt = scale; this.k = this.mode === 'hybrid' ? 0.75 : 1;
    const host = $('#pagein'), where = $('#roll').scrollTop; host.textContent = ''; host.style.width = W + 'px'; let b = 0; this.barAt = [];
    this.systems = svgs.map(lift).map((svg, i) => { const h = parseFloat(/viewBox="[\d.]+ [\d.]+ [\d.]+ ([\d.]+)"/.exec(svg)[1]), n = (svg.match(/class="measure"/g) || []).length, el = document.createElement('div'); el.className = 'sys'; el.style.height = h + 'px'; host.appendChild(el); const s = { i, svg, el, y: 0, h, full: h, from: b, to: b + n, geo: null }; if (E?.on) E.strip(s, W); for (let k = 0; k < n; k++) this.barAt[b + k] = s; b += n; return s; }); this.size();
    if (b !== this.score.bars.length) console.warn(`Lento: ${b} bars drawn of ${this.score.bars.length}.`);
    this.fx = document.createElement('canvas'); this.fx.id = 'fx'; host.appendChild(this.fx); this.pad = 80; const H = Math.max(...this.systems.map((s) => s.h)) + this.pad * 2; this.fx.width = Math.round(W * view.dpr); this.fx.height = Math.round(H * view.dpr); this.fx.style.width = W + 'px'; this.fx.style.height = H + 'px'; this.fxH = H; this.now = -1; this.lit.clear(); this.sparks.length = 0; if (keep) { $('#roll').scrollTop = this.scrollAt = where; } this.frame(0, keep && this.mode !== 'hybrid' ? 'keep' : true); this.bands(); this.marks();
  },
  // Lines are put on the page as they come near, and measured once.
  mount(s) {
    if (s.geo) return s.geo; s.el.insertAdjacentHTML('afterbegin', s.svg); s.svg = null; const o = s.el.getBoundingClientRect(), notes = new Map(), bars = []; const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; };
    s.el.querySelectorAll('g.measure').forEach((m, i) => { const lines = [...m.querySelectorAll('g.staff')].map((st) => [...st.children].filter((c) => c.tagName === 'path').map(rect)).filter((a) => a.length); const all = lines.flat(); if (!all.length) return; bars[i] = { l: all[0].x, r: all[0].x + all[0].w, top: Math.min(...all.map((q) => q.y)), bot: Math.max(...all.map((q) => q.y)), staves: lines.map((a) => [a[0].y, a[a.length - 1].y]), xs: null }; });
    s.el.querySelectorAll('g.note').forEach((g) => { const u = g.querySelector('g.notehead use'); if (!u) return; const id = (u.getAttribute('xlink:href') || u.getAttribute('href') || '').slice(1); notes.set(g.id, { ...rect(u), glyph: this.glyph(id, s.el) }); });
    s.el.querySelectorAll('g.rest').forEach((g) => { if (g.id) notes.set(g.id, { ...rect(g), glyph: null, rest: true }); }); if (s.src) this.editor.paint(s);
    for (let i = 0; i < s.to - s.from; i++) { const bar = this.score.bars[s.from + i], g = bars[i]; if (!g) continue; const at = new Map(); for (const n of bar.notes) { if (n.grace || n.rest) continue; const q = notes.get(n.id); if (q) at.set(n.at, Math.min(at.get(n.at) ?? 1e9, q.x + q.w / 2)); } const xs = [...at.entries()].sort((a, b) => a[0] - b[0]); let last = -1e9; g.xs = xs.filter(([, x]) => x > last && (last = x, true)); if (!g.xs.length || g.xs[0][0] > 0) g.xs.unshift([0, Math.min(g.l + 14, g.xs.length ? g.xs[0][1] - 4 : g.r)]); g.xs.push([bar.len, g.r]); }
    // the dynamics and hairpins of each bar, in the order they are written
    s.marks = new Map(); s.el.querySelectorAll('g.measure').forEach((m, i) => { for (const [cls, k] of [['dynam', 'd'], ['hairpin', 'h']]) m.querySelectorAll('g.' + cls).forEach((g, j) => s.marks.set(`${s.from + i}|${k}|${j}`, g)); }); this.markNow = null;
    s.geo = { notes, bars }; this.bands(); this.marks(); return s.geo;
  },
  glyph(id, el) { const code = id.split('-')[0]; this.glyphs ||= new Map(); if (!this.glyphs.has(code)) { const p = el.querySelector('#' + CSS.escape(id)), path = p && (p.tagName === 'path' ? p : p.querySelector('path')); if (!path) return null; const b = path.getBBox(); this.glyphs.set(code, { path: new Path2D(path.getAttribute('d')), b }); } return this.glyphs.get(code); },
  // Which dynamic is in force, and which hairpin the music is inside.
  loud() { if (this.takes.loud) return this.takes.loud; const out = [], sp = this.score.play().spans, open = {}; let last = null; for (const q of sp) { let d = 0, h = 0; for (const x of this.score.bars[q.bar].dirs) { if (x.el.tag !== 'direction') continue; for (const t of x.el.all('direction-type')) { if (t.get('dynamics')) { const m = { key: `${q.bar}|d|${d++}`, t: q.t + x.at, end: Infinity }; if (last && last.t < m.t) last.end = m.t; last = m; out.push(m); } const w = t.get('wedge'); if (w) { const k = w.attrs.number || '1'; if (w.attrs.type === 'stop') { if (open[k]) { open[k].end = q.t + x.at; delete open[k]; } } else if (w.attrs.type !== 'continue') out.push(open[k] = { key: `${q.bar}|h|${h++}`, t: q.t + x.at, end: q.t + q.len }); } } } } return this.takes.loud = out; },
  lightMarks(tick) { const keys = this.loud().filter((m) => m.t <= tick + 8 && tick + 8 < m.end).map((m) => m.key), now = keys.join(); if (now === this.markNow) return; this.markNow = now; for (const s of this.systems) if (s.marks) for (const [k, g] of s.marks) g.classList.toggle('now', keys.includes(k)); },
  spanAt(tick) { const sp = this.score.play().spans; let a = 0, b = sp.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (sp[m].t <= tick) a = m; else b = m - 1; } return a; },
  xAt(bar, tick) { const s = this.barAt[bar], g = s && this.mount(s).bars[bar - s.from]; if (!g) return null; const xs = g.xs; let i = 0; while (i < xs.length - 2 && xs[i + 1][0] <= tick) i++; const [t0, x0] = xs[i], [t1, x1] = xs[i + 1] || xs[i]; return x0 + (t1 > t0 ? clamp((tick - t0) / (t1 - t0), 0, 1) : 0) * (x1 - x0); },
  hit(e) {
    if (!this.score || !this.systems.length || !this.song.warp) return null; const r = $('#pagein').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, s = this.systems.reduce((b, q) => (Math.abs(q.y + q.h / 2 - y) < Math.abs(b.y + b.h / 2 - y) ? q : b)), g = this.mount(s); let i = g.bars.findIndex((b) => b && x < b.r); if (i < 0) i = g.bars.length - 1; const b = g.bars[i]; if (!b) return null;
    let best = b.xs[0]; for (const q of b.xs.slice(0, -1)) if (Math.abs(q[1] - x) < Math.abs(best[1] - x)) best = q; const bar = s.from + i, sp = this.score.play().spans, cur = this.spanAt(this.song.warp.tick(P.now())); let k = -1; sp.forEach((q, j) => { if (q.bar === bar && (k < 0 || Math.abs(j - cur) < Math.abs(k - cur))) k = j; }); if (k < 0) return null; const out = { k, bar, tick: sp[k].t + best[0], tickIn: best[0] }, ly = y - s.y; let near = 13; for (const [id, h] of g.notes) { const d = Math.hypot(h.x + h.w / 2 - x, h.y + h.h / 2 - ly); if (d < near) { near = d; out.note = id; } } const st = b.staves.map(([a, z], j) => ({ j, a, z, d: ly < a ? a - ly : ly > z ? ly - z : 0 })).sort((p, q) => p.d - q.d)[0]; if (st && st.d < 60) { const clef = this.score.bars[bar].clefs[st.j + 1] || (st.j ? 'F4' : 'G2'), low = { G2: 30, F4: 18, C3: 24, C4: 22 }[clef] ?? 30; out.staff = st.j + 1; out.dia = low + Math.round((st.z - ly) / ((st.z - st.a) / 8)); } return out;
  },
  range(d) { return [Math.min(d.a.k, d.b.k), Math.max(d.a.k, d.b.k)]; },
  bands() {   // the looped bars, marked on the page
    let set = null; if (this.score && this.song?.warp) { const sp = this.score.play().spans; if (this.drag?.moved) { const [a, b] = this.range(this.drag); set = new Set(sp.slice(a, b + 1).map((q) => q.bar)); } else if (P.loop.on) { const a = this.song.warp.tick(P.loop.a) + Q / 8, b = this.song.warp.tick(P.loop.b) - Q / 8; set = new Set(sp.filter((q) => q.t < b && q.t + q.len > a).map((q) => q.bar)); } }
    for (const s of this.systems) { let el = s.band; const on = []; if (set && s.geo) for (let i = s.from; i < s.to; i++) if (set.has(i) && s.geo.bars[i - s.from]) on.push(s.geo.bars[i - s.from]); if (!on.length) { if (el) el.hidden = true; continue; } if (!el) { el = s.band = document.createElement('i'); el.className = 'band'; s.el.prepend(el); } el.hidden = false; const l = on[0], r = on[on.length - 1]; el.style.cssText = `left:${l.l}px;width:${r.r - l.l}px;top:${l.top - 16}px;height:${l.bot - l.top + 32}px`; }
  },

  /* ---------- every frame ---------- */
  frame(dt, force) {
    if (!this.on || !this.systems.length || !this.song?.warp) return; const t = P.now(), key = P.loop.on ? P.loop.a + '|' + P.loop.b : ''; if (key !== this.bandKey) { this.bandKey = key; this.bands(); }
    const roll = $('#roll'); roll.classList.toggle('mute-0', !P.hands[0]); roll.classList.toggle('mute-1', !P.hands[1]);
    const tick = this.song.warp.tick(Math.max(0, t)), sp = this.score.play().spans, k = this.spanAt(tick), q = sp[k], sys = this.barAt[q.bar]; if (!sys) return; const vh = roll.clientHeight;
    // what is on screen, plus one line ahead; one new line a frame so nothing stutters
    let budget = force ? 9 : 1; for (const s of this.systems) { if (budget && !s.geo && s.y + s.h > roll.scrollTop - 60 && s.y < roll.scrollTop + vh + 260) { this.mount(s); budget--; } } this.mount(sys);
    const one = this.mode === 'hybrid', goal = one ? sys.i * this.tall : clamp(sys.y - 16, 0, Math.max(0, $('#pagein').offsetHeight - vh)), follow = !this.drag && nowS() > this.freeUntil && (P.playing || (this.chase ||= Math.abs(t - this.lastT) > 0.001));
    if (one && !force) { if (follow && Math.abs(roll.scrollTop - goal) > 1) { roll.scrollTop = this.scrollAt = goal; this.chase = false; if (!REDUCED) sys.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' }); } } else if (force === true) roll.scrollTop = this.scrollAt = goal; else if (follow) { if (Math.abs((this.scrollAt ?? goal) - roll.scrollTop) > 2) this.scrollAt = roll.scrollTop; const d = goal - this.scrollAt; if (Math.abs(d) <= 0.3) this.chase = false; else { this.scrollAt += REDUCED ? d : d * (1 - Math.exp(-dt * 5.5)); roll.scrollTop = this.scrollAt; } }
    if (this.now !== sys.i) { const old = this.systems[this.now], top = Math.max(-this.pad, sys.y - this.pad); if (this.now >= 0) for (const p of this.sparks) p.y += this.fxTop - top; this.fxTop = top; this.fx.style.transform = `translateY(${top}px)`; this.now = sys.i; void old; }
    /* light */
    const N = this.song.notes, c = this.fx.getContext('2d'), neon = Neon.enabled, back = t < this.lastT - 1e-4 || t - this.lastT > 1; if (back) this.lastT = t;
    for (const [id, o] of this.lit) { o.a -= dt / 0.28; o.on = false; if (o.a <= 0) this.lit.delete(id); }
    for (let i = lowerBound(N, t - 12); i < N.length && N[i].s <= t; i++) { const n = N[i]; if (n.e <= t || !P.hands[n.h] || !n.ids) continue; n.spans && n.spans.length > 1 ? n.spans.forEach(([a, , id]) => { if (a <= tick + 8) this.lit.set(id, { a: 1, paint: n.paint, v: n.v }); }) : n.ids.forEach((id) => this.lit.set(id, { a: 1, paint: n.paint, v: n.v })); }
    if (neon && P.playing && this.mode === 'sheet' && !REDUCED) for (let i = lowerBound(N, this.lastT); i < N.length && N[i].s <= t; i++) { const n = N[i]; if (n.s <= this.lastT || !P.hands[n.h] || !n.ids?.length) continue; const s = this.sysOf(n.ids[0]); if (s !== sys) continue; const h = sys.geo.notes.get(n.ids[0]); if (h) this.burst(h.x + h.w / 2, h.y + h.h / 2 + sys.y - this.fxTop, n); }
    this.lastT = t; c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); c.clearRect(0, 0, this.engravedAt, this.fxH); const day = !this.night, tone = (p) => (day ? p.ink : p.hex), pal = Colors.palette;
    if (this.songColour !== pal) { this.songColour = pal; this.lines = null; $('#roll').style.setProperty('--song', day ? pal[pal.length - 1].ink : pal[pal.length - 1].light); } this.lightMarks(tick);
    const bar = sys.geo.bars[q.bar - sys.from], x = this.xAt(q.bar, tick - q.t), oy = sys.y - this.fxTop; if (bar && x !== null) { const y0 = oy + bar.top - 20 * this.k, y1 = oy + bar.bot + 20 * this.k, g = c.createLinearGradient(0, y0, 0, y1), hi = tone(pal[pal.length - 1]), lo = tone(pal[0]), [r1, r2, r3] = this.lines ||= [hi, Colors.blend(hi, lo, 0.5), lo]; g.addColorStop(0, r1 + '00'); g.addColorStop(0.2, r1 + 'e6'); g.addColorStop(0.36, r1 + 'e6'); g.addColorStop(0.5, r2 + 'e6'); g.addColorStop(0.64, r3 + 'e6'); g.addColorStop(0.8, r3 + 'e6'); g.addColorStop(1, r3 + '00'); c.fillStyle = g; c.fillRect(x - 1, y0, 2, y1 - y0); }
    for (const [id, o] of this.lit) { const s = this.sysOf(id), h = s && s.geo && s.geo.notes.get(id); if (!h || Math.abs(s.i - sys.i) > 1) continue; const cx = h.x + h.w / 2, cy = h.y + h.h / 2 + s.y - this.fxTop; if (neon) { const r = (15 + 13 * o.v / 127) * this.k; c.globalCompositeOperation = day ? 'source-over' : 'lighter'; c.globalAlpha = o.a * (day ? 0.6 : 0.85); c.drawImage(this.lamp(o.paint), cx - r, cy - r, r * 2, r * 2); c.globalCompositeOperation = 'source-over'; } c.globalAlpha = o.a; c.fillStyle = day ? o.paint.ink : neon ? o.paint.light : o.paint.hex; if (h.glyph) { const k2 = h.w / h.glyph.b.width; c.save(); c.translate(h.x - h.glyph.b.x * k2, h.y + s.y - this.fxTop + (h.glyph.b.y + h.glyph.b.height) * k2); c.scale(k2, -k2); c.fill(h.glyph.path); c.restore(); } else { c.beginPath(); c.ellipse(cx, cy, h.w / 2, h.h / 2, -0.35, 0, 7); c.fill(); } }
    c.globalAlpha = 1; if (this.sparks.length) this.fly(c, dt); this.ring();
  },
  // The chosen note, circled here and on the original page above.
  ring() { const E = this.editor; for (const k of ['ringA', 'ringB']) if (!this[k]) { this[k] = document.createElement('i'); this[k].className = 'ring'; } const s = E?.on && (E.sel ? this.sysOf(E.sel) : this.barAt[E.focusBar ?? -1]), h = s && s.geo && E.sel && s.geo.notes.get(E.sel), o = s && s.geo && E.spot(s), put = (el, x, y, r) => { if (el.parentNode !== s.el) s.el.append(el); el.hidden = false; el.style.cssText = `left:${x - r}px;top:${y - r}px;width:${r * 2}px;height:${r * 2}px`; }; h ? put(this.ringA, h.x + h.w / 2, h.y + h.h / 2, Math.max(15, h.h * 0.75)) : (this.ringA.hidden = true); o ? put(this.ringB, o.x, o.y, 17) : (this.ringB.hidden = true); },
  sysOf(id) { const n = this.score.byId.get(id); return n && this.barAt[n.bar]; },
  lamp(paint) { this.lamps ||= new Map(); if (!this.lamps.has(paint.hex)) { const k = document.createElement('canvas'); k.width = k.height = 96; const c = k.getContext('2d'), g = c.createRadialGradient(48, 48, 0, 48, 48, 48), [r, a, b] = paint.rgb; g.addColorStop(0, `rgba(${r},${a},${b},.95)`); g.addColorStop(0.28, `rgba(${r},${a},${b},.42)`); g.addColorStop(0.62, `rgba(${r},${a},${b},.1)`); g.addColorStop(1, `rgba(${r},${a},${b},0)`); c.fillStyle = g; c.fillRect(0, 0, 96, 96); this.lamps.set(paint.hex, k); } return this.lamps.get(paint.hex); },
  burst(x, y, n) { const k = Math.min(26, 8 + Math.round(n.v / 6)), room = 640 - this.sparks.length; for (let i = 0; i < Math.min(k, room); i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.3, v = (40 + 150 * Math.random() ** 1.6) * (0.6 + n.v / 160); this.sparks.push({ x: x + (Math.random() - 0.5) * 7, y: y - 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.32 + Math.random() * 0.62, age: 0, paint: n.paint, hot: Math.random() }); } },
  fly(c, dt) { const day = !this.night; c.globalCompositeOperation = day ? 'source-over' : 'lighter'; c.lineCap = 'round'; const keep = []; for (const p of this.sparks) { p.age += dt; if (p.age >= p.life) continue; const drag = Math.exp(-dt * 2.6); p.vx *= drag; p.vy = p.vy * drag + 150 * dt; p.x += p.vx * dt; p.y += p.vy * dt; const f = 1 - p.age / p.life, tail = 0.028; c.globalAlpha = f * f * 0.95; c.strokeStyle = day ? (p.hot > 0.4 ? p.paint.ink : p.paint.hex) : p.hot > 0.72 && f > 0.55 ? '#fff' : p.hot > 0.35 ? p.paint.light : p.paint.hex; c.lineWidth = (day ? 1 : 0.7) + 0.9 * f; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * tail, p.y - p.vy * tail); c.stroke(); keep.push(p); } this.sparks = keep; c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; },
};
