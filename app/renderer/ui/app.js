'use strict';
/* =====================================================================================================
   Lento: the screens.
   Home: paste a link or drop a file, your songs, and a keyboard made of light that quietly replays your
   latest song. Working: the real pipeline, drawn as it happens (the swarm becomes the notes as they are
   written). Player: falling notes onto 88 keys; the score the swarm wrote becomes the scrubber.
   ===================================================================================================== */

/* ---------------------------------------------------------------- a choice between two */
const Seg = {
  init(el, onChange) {
    el._on = onChange;
    const btns = [...el.querySelectorAll('button')];
    btns.forEach((b) => b.addEventListener('click', () => { Seg.set(el, b.dataset.v); }));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); e.stopPropagation();
      const on = btns.filter((b) => !b.disabled), i = on.findIndex((b) => b.dataset.v === el.dataset.value);
      const n = on[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, on.length - 1)];
      if (n) { Seg.set(el, n.dataset.v); n.focus(); }
    });
    // press and slide the thumb across, or just click a side
    let drag = null;
    const pick = (x) => { let best = null, bd = 1e9; for (const b of btns) { if (b.disabled) continue; const r = b.getBoundingClientRect(), d = Math.abs(x - (r.left + r.width / 2)); if (d < bd) { bd = d; best = b; } } return best; };
    el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, moved: false }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (!drag) return; if (Math.abs(e.clientX - drag.x) > 4) drag.moved = true; if (drag.moved) { const b = pick(e.clientX); if (b) Seg.set(el, b.dataset.v); } });
    el.addEventListener('pointerup', (e) => { if (!drag) return; if (!drag.moved) { const b = pick(e.clientX); if (b) { Seg.set(el, b.dataset.v); b.focus({ preventScroll: true }); } } drag = null; });
    el.addEventListener('pointercancel', () => { drag = null; });
    Seg.place(el, true);
  },
  set(el, v, quiet) {
    const changed = el.dataset.value !== v;
    el.dataset.value = v;
    el.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === v; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
    Seg.place(el);
    if (changed && !quiet && el._on) el._on(v);
  },
  place(el, instant) {
    const b = el.querySelector(`button[data-v="${el.dataset.value}"]`), th = el.querySelector('.thumb');
    if (!b || !th || !b.offsetWidth) return;
    if (instant) el.classList.add('instant');
    th.style.width = b.offsetWidth + 'px'; th.style.transform = `translateX(${b.offsetLeft - (el.classList.contains('small') ? 2 : 3)}px)`;
    if (instant) requestAnimationFrame(() => el.classList.remove('instant'));
  },
};

/* ---------------------------------------------------------------- layout */
const view = { W: 0, H: 0, dpr: 1 };
function measure() {
  view.W = innerWidth; view.H = innerHeight; view.dpr = Math.min(2, devicePixelRatio || 1);
  view.L = keyLayout(view.W);
  view.homeKbTop = Math.round(view.H - clamp(view.H * 0.22, 140, 210));
  view.playKbTop = Math.round(view.H - (Neon.enabled ? Math.min(view.L.ww * 6.62, view.H * .31) : clamp(view.H * 0.15, 104, 140)));
  view.laneTop = window.Sheet ? Sheet.laneTop() : 106;
  view.gut = Math.max(64, view.W * 0.0625);
  const x0 = view.gut;
  const four = typeof JOB !== 'undefined' && JOB && JOB.mode === 'song';   // song mode has a fourth step line above the score
  view.score = { x0, x1: view.W - x0, yTop: Math.round(view.H * (four ? 0.53 : 0.47)), yBot: Math.round(view.H * 0.82) };
}
function notchOf(L, k) {   // the part of a white key's top that the black keys leave visible
  let a = k.x, b = k.x + k.w;
  const prev = L.keys[k.i - 1], next = L.keys[k.i + 1];
  if (prev && prev.black) a = prev.x + prev.w;
  if (next && next.black) b = next.x;
  return [a, b];
}
function targetsHome(N) {
  const { W, L } = view, top = view.homeKbTop, H = view.H, out = new Float32Array(N * 4), r = mulberry(7);
  const whites = L.keys.filter((k) => !k.black), blacks = L.keys.filter((k) => k.black);
  for (let i = 0; i < N; i++) {
    const u = r(), o = i * 4;
    if (u < 0.87) {
      const k = whites[Math.floor(r() * whites.length)], [a, b] = notchOf(L, k), f = r();
      out[o] = k.x + 1.6 + f * (k.w - 3.2); out[o + 1] = a + 1.6 + f * Math.max(0.5, b - a - 3.2); out[o + 2] = 0; out[o + 3] = k.i;
    } else if (u < 0.975) {
      const k = blacks[Math.floor(r() * blacks.length)], x = k.x + 1.5 + r() * (k.w - 3);
      out[o] = x; out[o + 1] = x; out[o + 2] = 1; out[o + 3] = k.i;
    } else {
      out[o] = r() * W; out[o + 1] = top - 14 - Math.pow(r(), 2.2) * H * 0.2; out[o + 2] = 2; out[o + 3] = 0;
    }
  }
  return out;
}
function homeStart(tg) {
  const top = view.homeKbTop, H = view.H, bl = (H - top) * 0.6, r = mulberry(5), out = new Float32Array(tg.length);
  for (let i = 0; i < tg.length; i += 4) {
    const kind = tg[i + 2];
    if (kind === 2) { out[i] = tg[i]; out[i + 1] = tg[i + 1]; continue; }
    const y = top + 2 + Math.pow(r(), 1.6) * ((kind === 1 ? bl : H - top) - 2);
    out[i] = y < top + bl ? tg[i + 1] : tg[i]; out[i + 1] = y; out[i + 3] = tg[i + 3];
  }
  return out;
}
function targetsPlayer(N, nextKeys) {
  const { W, L } = view, top = view.playKbTop, out = new Float32Array(N * 4), r = mulberry(11);
  for (let i = 0; i < N; i++) {
    const u = r(), o = i * 4;
    if (nextKeys && nextKeys.length && u < 0.035 * Math.min(3, nextKeys.length)) {
      const k = L.keys[nextKeys[Math.floor(r() * nextKeys.length)]];
      out[o] = k.x + k.w * 0.3 + r() * k.w * 0.4; out[o + 1] = top - 4 - Math.pow(r(), 1.6) * 70; out[o + 2] = 1; out[o + 3] = k.i;
    } else if (u < 0.62) {   // the reservoir inside the keys: hidden until a key lets it go
      out[o] = r() * W; out[o + 1] = top + 12 + r() * (view.H - top - 12); out[o + 2] = 0; out[o + 3] = 0;
    } else {                 // the line of light the notes land on
      out[o] = r() * W; out[o + 1] = top - 1 - Math.pow(r(), 3) * 9; out[o + 2] = 0; out[o + 3] = 0;
    }
  }
  return out;
}
function xKeyTable() {
  const a = new Float32Array(2048), top = view.playKbTop;
  for (let i = 0; i < 2048; i++) a[i] = keyAtX(view.L, (i + 0.5) / 2048 * view.W, top, top, 60).i;
  return a;
}

/* ---------------------------------------------------------------- the score being written
   Every particle owns a slot along the song. When a chunk of real notes arrives, the particles whose slots
   fall in the stretch just written are given those notes, and condense into them as the head passes. */
const Score = {
  N: 0, tg: null, slot: null, order: null, hand: null, note: null, r1: null, r2: null, notes: [], D: 1,
  reset(N) {
    this.N = N; this.notes = []; this.D = 1;
    if (!N) return;
    this.tg = new Float32Array(N * 4); this.slot = new Float32Array(N); this.order = new Uint32Array(N);
    this.hand = new Uint8Array(N); this.note = new Int32Array(N).fill(-1); this.r1 = new Float32Array(N); this.r2 = new Float32Array(N);
    const r = mulberry(31);
    for (let i = 0; i < N; i++) this.order[i] = i;
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = this.order[i]; this.order[i] = this.order[j]; this.order[j] = t; }
    for (let k = 0; k < N; k++) { const i = this.order[k]; this.slot[i] = (k + r()) / N; this.hand[i] = r() < 0.45 ? 0 : 1; this.r1[i] = r(); this.r2[i] = r(); }
    this.layout();
  },
  pos(i) {
    const g = view.score, span = g.x1 - g.x0, H = g.yBot - g.yTop, o = i * 4, j = this.note[i];
    if (j < 0) { this.tg[o] = g.x0 + this.slot[i] * span; this.tg[o + 1] = (g.yTop + g.yBot) / 2; this.tg[o + 2] = 2; this.tg[o + 3] = this.hand[i]; return; }
    const n = this.notes[j], row = H / (PHI - PLO), D = this.D;
    this.tg[o] = g.x0 + clamp((n.s + this.r1[i] * Math.min(Math.max(0.03, n.e - n.s), 3.5)) / D, 0, 1) * span;
    this.tg[o + 1] = g.yTop + pitchFrac(n.p) * H + (this.r2[i] - 0.5) * row * 0.62;
    this.tg[o + 2] = n.s / D; this.tg[o + 3] = n.p < 60 ? 0 : 1;
  },
  layout() { for (let i = 0; i < this.N; i++) this.pos(i); },
  assign(chunk, a, b) {
    if (!this.N || !chunk.length || b <= a) return;
    const base = this.notes.length; for (const n of chunk) this.notes.push(n);
    const cum = new Float64Array(chunk.length); let tot = 0;
    chunk.forEach((n, i) => { tot += 0.16 + Math.min(1.6, n.e - n.s); cum[i] = tot; });
    const k0 = Math.floor(a * this.N), k1 = Math.min(this.N, Math.floor(b * this.N)), r = mulberry(1000 + base);
    const got = new Uint16Array(chunk.length);
    for (let k = k0; k < k1; k++) {
      const i = this.order[k], want = r() * tot; let lo = 0, hi = chunk.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < want) lo = m + 1; else hi = m; }
      if (got[lo] >= 90 + 60 * Math.min(1, chunk[lo].e - chunk[lo].s)) continue;   // stays loose and dims once written past
      got[lo]++; this.note[i] = base + lo; this.pos(i);
    }
  },
};

/* ---------------------------------------------------------------- state */
const S = { screen: null, group: null, ptr: [0, 0, 0, 90], mouse: { x: -1, y: -1, t: 0 }, drag: null,
  gain: 1, fade: 1, fadeT: 1, playerA: 0, lastT: 0, lastKey: -1, manual: new Float32Array(88), nextKeys: [], morph: null };
const U = { mode: 0, head: -1, flowRate: 0.1, swirl: 55, lift: 900, sep: -1, launch: 0.3, W: 0, H: 0,
  ptr: new Float32Array(4), kb: new Float32Array(4), river: new Float32Array(4), score: new Float32Array(4), morph: new Float32Array([0, 0, 1, 1]) };
const R = { gain: 0.2, exposure: 1.0, bloom: 0.9, thresh: 0.3, streak: 0.2, width: 0.55 };
const PERF = { id: null, notes: null, t: 0, last: 0, speed: 0.42, start: 0, end: 0 };
let CAPS = { song: false, youtube: true };
let LIB = [];
let JOB = null;

let swarm = null;
try { swarm = new Swarm($('#swarm'), 131072); } catch (e) { console.warn('Lento: the swarm is off.', e.message); $('#swarm').style.display = 'none'; }
const stage = $('#stage'), sctx = stage.getContext('2d');

function retarget(force) {
  if (!swarm) return;
  const g = S.screen === 'home' ? 'home' : S.screen === 'player' && !S.morph ? 'player' : 'score';
  if (!force && g === S.group) return;
  S.group = g;
  if (g === 'home') swarm.setTargets(targetsHome(swarm.N));
  else if (g === 'player') swarm.setTargets(targetsPlayer(swarm.N, P.playing ? null : S.nextKeys));
  else if (Score.tg) swarm.setTargets(Score.tg);
}

function layoutAll() {
  measure();
  if (swarm) { swarm.resize(view.W, view.H, view.dpr); swarm.setXKey(xKeyTable()); }
  stage.width = Math.round(view.W * view.dpr); stage.height = Math.round(view.H * view.dpr);
  const pc = $('#print'); view.stripX = 24; const pw = view.stripW = view.W - view.stripX - 24; pc.style.left = view.stripX + 'px'; pc.style.width = pw + 'px'; pc.width = Math.round(pw * view.dpr); pc.height = Math.round(34 * view.dpr);
  const g = view.score, ax = $('#waxis'); ax.style.left = g.x0 + 'px'; ax.style.width = (g.x1 - g.x0) + 'px'; ax.style.top = (g.yBot + 18) + 'px';
  KB.white = null;
  buildPrint();
  if (Score.N) Score.layout();
  placeMark();
  Seg.place($('#kindseg'), true); Seg.place($('#soundseg'), true);
  window.Sheet?.layout();
  retarget(true);
}

function placeMark() {
  const el = $('#mark'), b = Mark;
  if (S.screen === 'player') {
    const s = (view.W <= 1040 ? 18 : 22) / b.h, ms = $('.pback .markspace');
    const mw = Math.ceil(b.w * b.spread * s) + 'px';
    if (ms.style.width !== mw) ms.style.width = mw;
    const r = ms.getBoundingClientRect();
    el.style.transform = `translate(${(r.left - b.padX * s).toFixed(1)}px, ${(32 - (b.h * s) / 2 - b.padY * s).toFixed(1)}px) scale(${s.toFixed(4)})`;
  } else el.style.transform = `translate(${(view.gut - b.padX).toFixed(1)}px, ${46 - b.padY}px) scale(1)`;
}

/* ---------------------------------------------------------------- screens */
function go(screen) {
  const prev = S.screen;
  if (prev === 'player' && screen !== 'player') { Colors.close(); P.pause(); window.Sheet?.leave(); }
  if (prev === 'home') closeAbout();
  S.screen = screen; document.body.dataset.screen = screen;
  if (prev && prev !== screen) S.gain = Math.min(S.gain, 0.3);   // the swarm dims while it travels to its new place
  for (const id of ['home', 'working', 'reading', 'player']) $('#' + id).classList.toggle('on', id === screen);
  Mark.setSpeed(screen === 'player' ? P.speed : 1);
  placeMark();
  if (screen === 'home') { renderLibrary(); }
  if (screen === 'player') requestAnimationFrame(() => { layoutAll(); });
  retarget(false);
}

/* ---------------------------------------------------------------- per frame */
function strikeNotes(N, t0, t1, hands, amp) {
  if (!(t1 > t0)) return;
  for (let i = lowerBound(N, t0); i < N.length && N[i].s <= t1; i++) {
    const n = N[i]; if (n.s > t0 && (!hands || hands[n.h])) strike(n.k, amp ? amp(n) : 0.45 + 0.55 * Math.min(1, n.v / 70), n.h);
  }
}
function holdNotes(N, t, hands) {
  for (let i = lowerBound(N, t - 8); i < N.length && N[i].s <= t; i++) { const n = N[i]; if (n.e > t && (!hands || hands[n.h])) { K.held[n.k] = 1; K.h[n.k] = n.h; Colors.held[n.k] = n; } }
}

function update(dt) {
  const t = nowS();
  const idle = t - S.mouse.t;
  const ptrOn = S.screen !== 'player' && S.mouse.x >= 0 && !Hold.key ? Math.max(0, 1 - Math.max(0, idle - 1.2) / 1.2) : 0;
  U.ptr[0] = S.mouse.x; U.ptr[1] = S.mouse.y; U.ptr[2] = ptrOn * 0.8; U.ptr[3] = 95;
  if (S.drag) { U.ptr[0] = S.drag.x; U.ptr[1] = S.drag.y; U.ptr[2] = -1; U.ptr[3] = 1600; }
  U.W = view.W; U.H = view.H;
  const g = view.score;
  U.river[0] = (g.yTop + g.yBot) / 2; U.river[1] = (g.yBot - g.yTop) * 0.3; U.river[2] = 210;
  U.score[0] = g.x0; U.score[1] = g.x1; U.score[2] = g.yTop; U.score[3] = g.yBot;
  U.morph[0] = 0; U.morph[1] = 0; U.morph[2] = 1; U.morph[3] = 1; U.sep = -1;
  let gainT = 1, lift = 900, swirl = 55, streakT = 0.2;
  K.held.fill(0); Colors.held.length = 0;

  if (S.screen === 'home') {
    U.mode = 0; U.head = -1; U.launch = 0.3;
    U.kb[0] = view.homeKbTop; U.kb[1] = view.H; U.kb[2] = (view.H - view.homeKbTop) * 0.6; U.kb[3] = view.W;
    if (PERF.notes) {   // the keyboard quietly replays your latest song, slowly, in light only
      PERF.t += dt * PERF.speed;
      if (PERF.t > PERF.end) { PERF.t = PERF.start; PERF.last = PERF.start; }
      strikeNotes(PERF.notes, PERF.last, PERF.t, null, (n) => 0.32 + 0.22 * Math.min(1, n.v / 90)); holdNotes(PERF.notes, PERF.t); PERF.last = PERF.t;
    }
  } else if (S.screen === 'working') {
    const job = JOB;
    U.kb[0] = view.H; U.kb[3] = view.W;
    if (job) {
      U.mode = job.step === 'audio' ? 1 : job.step === 'writing' || job.finished ? 3 : 2;
      job.head += (job.headT - job.head) * (1 - Math.exp(-dt * 2.2));
      job.sepF += (job.sepT - job.sepF) * (1 - Math.exp(-dt * 2.0));
      U.head = U.mode === 3 ? job.head : -1;
      U.sep = job.mode === 'song' && (job.step === 'separating' || job.step === 'writing' || job.finished) ? job.sepF * 1.0001 : -1;
      if (job.error) { gainT = 0.3; swirl = 30; }   // it stopped: the sound settles down behind the message
    } else { U.mode = 1; U.head = -1; }
    streakT = U.mode === 3 ? 0.15 : 0.22;
  } else if (S.screen === 'player') {
    U.kb[0] = view.playKbTop; U.kb[1] = view.H; U.kb[2] = (view.H - view.playKbTop) * 0.62; U.kb[3] = view.W;
    if (S.morph) {   // the written score shrinks into the strip, then the song starts by itself
      const m = S.morph, k = ease((t - m.t0) / m.dur);
      U.mode = 3; U.head = 1.01; U.sep = m.sep;
      for (let i = 0; i < 4; i++) U.morph[i] = (i < 2 ? 0 : 1) + (m.to[i] - (i < 2 ? 0 : 1)) * k;
      gainT = 1 - 0.68 * k; streakT = 0.04; R.streak = Math.min(R.streak, 0.05);
      if (k >= 1 && !m.landed) m.landed = t;
      if (m.landed) {
        const f = (t - m.landed) / 0.5;
        P.printA = clamp(f, 0, 1); S.fadeT = 0;
        if (!m.played) { m.played = true; const song = P.song; Sound.load().then(() => { if (S.screen === 'player' && P.song === song && !P.playing) P.play(); }); }
        if (f >= 1.1 && S.fade < 0.03) {
          S.morph = null; S.fade = 0; S.fadeT = 1;
          if (swarm) { swarm.place(targetsPlayer(swarm.N, null), 4, 0); }
          retarget(true);
        }
      }
    } else { U.mode = 4; U.head = -1; streakT = 0.12; }
    U.launch = 0.32;
    P.update();
    const pt = P.now();
    if (pt < S.lastT - 1e-4 || pt - S.lastT > 1) S.lastT = pt;
    if (P.song) { if (P.playing) strikeNotes(P.song.notes, S.lastT, pt, P.hands); holdNotes(P.song.notes, pt, P.hands); }
    S.lastT = pt;
    gainT *= 0.8; lift = 820; swirl = 50 * (0.55 + 0.45 * P.speed);   // the field slows with the music
    P.kbIn = Math.min(1, P.kbIn + dt * 1.3);
    const tn = fmt(pt); if (tn !== S.tnow) { S.tnow = tn; $('#tnow').textContent = tn; }
  }
  for (let k = 0; k < 88; k++) if (S.manual[k] > t) { K.held[k] = 1; K.h[k] = k + 21 < 60 ? 0 : 1; }
  S.playerA += ((S.screen === 'player' ? 1 : 0) - S.playerA) * (1 - Math.exp(-dt * 5));
  if (REDUCED) { lift *= 0.35; swirl *= 0.35; }
  U.lift = lift; U.swirl = swirl;
  S.gain += (gainT - S.gain) * (1 - Math.exp(-dt * 2.5));
  S.fade += (S.fadeT - S.fade) * (1 - Math.exp(-dt * (S.fadeT > S.fade ? 1.6 : 7)));
  R.scoreColor = U.mode === 2 || U.mode === 3 ? JOB?.scoreColor : null;
  R.gain = 0.2 * S.gain * S.fade;
  R.streak += (streakT - R.streak) * (1 - Math.exp(-dt * 2));
  const packed = packKeys(dt);
  R.palette = U.mode === 4 && !Neon.enabled && P.song ? Colors.classic : null;
  if (R.palette) for (let k=0;k<88;k++) {
    const note = Colors.held[k] || Colors.next[k];
    packed[k*4+1] = (note?.paint || Colors.key(k)).index;
  }
  if (swarm) swarm.setKeys(packed);
}

function drawStage() {
  const c = sctx;
  c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); c.clearRect(0, 0, view.W, view.H);
  if (!swarm && S.screen === 'home') { c.globalAlpha = 0.35; const sv = view.playKbTop; view.playKbTop = view.homeKbTop; drawKeys(c, view.homeKbTop); view.playKbTop = sv; c.globalAlpha = 1; KB.white = null; return; }
  if (S.playerA > 0.01 && P.song) drawPlayer(c, S.playerA);
}

/* ---------------------------------------------------------------- the player */
const ui = {
  playState() {
    const on = P.playing, b = $('#pp');
    b.setAttribute('aria-label', on ? 'Pause' : 'Play');
    $('#ppicon').innerHTML = on ? '<rect x="2.5" y="1.5" width="3" height="11" fill="currentColor"/><rect x="8.5" y="1.5" width="3" height="11" fill="currentColor"/>' : '<path d="M3 1.5v11l9-5.5z" fill="currentColor"/>';
    updateNext();
  },
  afterSeek() { S.lastT = P.t; if (!P.playing) updateNext(); },
  soundState() {
    const rec = $('#soundseg button[data-v="recording"]');
    const never = !P.audioOk && !!(window.Sheet?.raw?.from || window.Sheet?.raw?.sheetOnly), box = $('#soundseg'); if ((box.style.display === 'none') !== never) { box.style.display = never ? 'none' : ''; if (!never) Seg.place(box, true); }   // a page has no recording to choose
    rec.disabled = !P.audioOk;
    rec.title = P.audioOk ? 'The original recording, with the notes following it' : 'The recording for this song is missing';
  },
};
function updateNext() {
  K.next.fill(0); Colors.next.length = 0; S.nextKeys = [];
  if (P.song && S.screen === 'player' && !P.playing) {
    const N = P.song.notes, t = P.now(); let i = lowerBound(N, t + 0.01);
    while (i < N.length && !P.hands[N[i].h]) i++;
    if (i < N.length) { const s0 = N[i].s; for (; i < N.length && N[i].s < s0 + 0.09; i++) if (P.hands[N[i].h]) { K.next[N[i].k] = N[i].h + 1; Colors.next[N[i].k] = N[i]; S.nextKeys.push(N[i].k); } }
  }
  if (S.screen === 'player' && !S.morph) retarget(true);
}

function showSong(song) {
  $('#ptitle').textContent = song.title; $('#partist').textContent = byline(song);
  $('#tdur').textContent = fmt(song.dur); S.tnow = ''; $('#pmsg').textContent = '';
  document.querySelectorAll('.hand').forEach((b) => b.setAttribute('aria-pressed', 'true'));
  setLoop(false); setSpeed(100);
  ui.soundState();
  if (!P.audioOk && P.sound === 'recording') setSound('piano', true);
  buildPrint(); window.Sheet?.shown(song);
}
async function openSong(id) {
  let raw = null;
  try { raw = await window.lento.song(id); } catch (e) { console.warn('Lento: could not open the song.', e.message); }
  if (!raw) { renderLibrary(); return; }
  const song = window.Sheet ? Sheet.prepare(raw) : prepSong(raw);
  P.load(song); showSong(song);
  P.printA = 1; P.kbIn = 1; S.lastT = P.t;
  go('player');
  setTimeout(() => Sound.load().then(() => { if (S.screen === 'player' && P.song === song && !P.playing) P.play(); }), 650);
}

function initPlayer() {
  Neon.init(); Colors.init();
  $('#pp').addEventListener('click', () => P.toggle());
  $('#pback').addEventListener('click', () => { if (!window.Edit || Edit.leave()) go('home'); });
  $('#speed').addEventListener('input', (e) => setSpeed(+e.target.value)); $('#speed').addEventListener('dblclick', () => setSpeed(100));
  const nowSpeed = () => Math.round(P.speed * 100) + '%'; typeBox($('#speedv'), (v) => { const p = v.trim() === nowSpeed() ? null : typedSpeed(v); if (p) setSpeed(p); }, () => { $('#speedv').value = nowSpeed(); });
  $('#loop').addEventListener('click', () => setLoop(!P.loop.on));
  document.querySelectorAll('.hand').forEach((b) => b.addEventListener('click', () => {
    const h = +b.dataset.h, on = !P.hands[h]; P.setHands(h, on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (!P.playing) updateNext();
  }));
  Seg.init($('#soundseg'), (v) => P.setSound(v));
  $('#export').addEventListener('click', async () => {
    if (!P.song) return;
    let r = null; try { r = await window.lento.exportMidi(P.song.id); } catch (e) { console.warn('Lento: export failed.', e.message); }
    const el = $('#saved'); if (!r) return;
    el.firstElementChild.textContent = 'Saved ' + r.split('/').pop(); el.classList.add('on');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 2600);
  });
  initStrip();
}

/* ---------------------------------------------------------------- playing the keys with the mouse
   Press a key to hear it; hold and slide across the keyboard and every key you cross plays. */
const Hold = { id: null, key: null };
function keyboardAt(x, y, strict) {
  if (S.screen === 'player' && view.mode === 'sheet') return null;   // no keys on the page
  const top = S.screen === 'player' ? view.playKbTop : S.screen === 'home' ? view.homeKbTop : -1;
  if (top < 0 || (strict && y < top)) return null;
  const bl = (view.H - top) * (S.screen === 'player' ? (Neon.enabled ? .655 : .62) : .6);
  return keyAtX(view.L, clamp(x, 0, view.W - 1), Math.max(y, top + 1), top, bl);
}
function pressKey(k) {
  const hand = k.p < 60 ? 0 : 1;
  if (S.screen === 'player') Neon.down(k.i);
  Sound.down(k.p, 84); strike(k.i, 1, hand); K.h[k.i] = hand; S.manual[k.i] = Infinity;
}
function releaseKey(k) { if (!k) return; Neon.up(k.i); Sound.up(k.p); S.manual[k.i] = nowS() + 0.12; }
function endHold() { if (Hold.key) releaseKey(Hold.key); Hold.id = null; Hold.key = null; }
window.addEventListener('pointerdown', (e) => {
  Sound.resume();
  if (e.button !== 0 || e.target.closest('.live, button, input, #mark, .seg')) return;
  const k = keyboardAt(e.clientX, e.clientY, true); if (!k) return;
  e.preventDefault(); endHold();
  Hold.id = e.pointerId; Hold.key = k; pressKey(k);
});
window.addEventListener('pointermove', (e) => {
  S.mouse.x = e.clientX; S.mouse.y = e.clientY; S.mouse.t = nowS();
  if (Hold.key && e.pointerId === Hold.id) {
    if (!(e.buttons & 1)) { endHold(); return; }
    const k = keyboardAt(e.clientX, e.clientY, false);
    if (k && k.i !== Hold.key.i) { releaseKey(Hold.key); Hold.key = k; pressKey(k); }
    return;
  }
  if (S.screen === 'home' && e.clientY > view.homeKbTop && !e.buttons) {   // run the cursor along the keys and they answer, in light
    const k = keyboardAt(e.clientX, e.clientY, true);
    if (k && k.i !== S.lastKey) { strike(k.i, 0.35, k.p < 60 ? 0 : 1); S.lastKey = k.i; }
  } else S.lastKey = -1;
});
window.addEventListener('pointerup', (e) => { if (e.pointerId === Hold.id) endHold(); });
window.addEventListener('pointercancel', (e) => { if (e.pointerId === Hold.id) endHold(); });
window.addEventListener('blur', endHold);
document.documentElement.addEventListener('pointerleave', () => { S.mouse.x = -1; });

/* ---------------------------------------------------------------- keys */
window.addEventListener('keydown', (e) => {
  if (S.screen === 'player') {
    if (Colors.open && e.key === 'Escape') { e.preventDefault(); Colors.close(true); return; }
    if (e.target.closest?.('.player-settings') && (Colors.open || e.code === 'Space')) return;
    if (e.target && e.target.id === 'speed' && /Arrow/.test(e.code)) return;
    if (e.code === 'Space') { e.preventDefault(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); P.toggle(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); P.seek(P.now() - 5); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); P.seek(P.now() + 5); }
    else if (e.code === 'ArrowUp') { e.preventDefault(); stepSpeed(1); }
    else if (e.code === 'ArrowDown') { e.preventDefault(); stepSpeed(-1); }
    else if (e.code === 'KeyL' && !e.metaKey) setLoop(!P.loop.on);
    else if (/^Digit[123]$/.test(e.code) && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) window.Sheet?.pick(['falls', 'sheet', 'hybrid'][e.code.slice(-1) - 1]);
    else if (e.code === 'Escape') { if (!window.Edit || Edit.leave()) go('home'); }
  } else if (S.screen === 'working' && e.code === 'Escape' && JOB && !JOB.finished) go('home');
  else if (S.screen === 'home' && e.code === 'Escape') { closeAbout(); $$('.library li.confirm').forEach((li) => li.classList.remove('confirm')); }
});

/* ---------------------------------------------------------------- home */
const link = $('#link'), goBtn = $('#go');
const PENTA = [0, 3, 5, 7, 10];
function typedKey(ch) { const c = ch.charCodeAt(0) % 20; return 45 + 12 * Math.floor(c / 5) + PENTA[c % 5] - 21; }   // typing plays the keyboard of light
let pendingLink = null;
function youtubeId(value) {
  try {
    const u = new URL(value);
    if (!['http:','https:'].includes(u.protocol) || u.username || u.password || u.port) return null;
    const host = u.hostname.replace(/^www\./,'');
    const id = host === 'youtu.be' ? u.pathname.slice(1) :
      ['youtube.com','m.youtube.com','music.youtube.com'].includes(host) ?
        (u.pathname === '/watch' ? u.searchParams.get('v') : u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1]) : null;
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
}
function normLink(s) {
  s = (s || '').trim(); if (!s) return null;
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  if (/^((www|m|music)\.)?(youtube\.com|youtu\.be)\/\S+$/i.test(s)) return 'https://' + s;
  return null;
}
function initHome() {
  $('#songs').addEventListener('scroll', listFade, { passive: true });
  link.addEventListener('input', (e) => {
    if (pendingLink) dismissRights();
    goBtn.disabled = link.value.trim().length === 0;
    link.classList.toggle('long', link.value.length > 22);
    $('#linkmsg').textContent = '';
    if (e.inputType === 'insertText' && e.data) for (const ch of e.data) { const k = typedKey(ch); strike(k, 0.62, k + 21 < 60 ? 0 : 1); }
  });
  link.addEventListener('paste', (e) => {   // a pasted link runs up the keys as an arpeggio
    const s = (e.clipboardData && e.clipboardData.getData('text')) || 'paste';
    [...s.slice(0, 26)].forEach((ch, i) => setTimeout(() => { const k = clamp(15 + i * 2 + (ch.charCodeAt(0) % 3), 0, 87); strike(k, 0.7, k + 21 < 60 ? 0 : 1); }, i * 34));
  });
  link.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !goBtn.disabled) submitLink(); });
  goBtn.addEventListener('click', submitLink);
  $('#pick').addEventListener('click', async () => {
    let p = []; try { p = window.lento.pickFiles ? await window.lento.pickFiles() : [await window.lento.pickFile()].filter(Boolean); } catch (e) { console.warn('Lento: the file picker failed.', e.message); }
    if (p.length && !(window.Import && Import.take(p))) startJob(p[0], true);
  });
  $('#rightscheck').onchange = e => { $('#rightsok').disabled = !e.target.checked; };
  $('#rightscancel').onclick = () => { dismissRights(); link.focus(); };
  $('#rightsok').addEventListener('click', () => {
    if (!pendingLink || !$('#rightscheck').checked || normLink(link.value) !== pendingLink) return;
    const u = pendingLink; dismissRights(); startJob(u, false);
  });
  Seg.init($('#kindseg'), (v) => {
    $('#kindnote').textContent = v === 'solo' ? 'Just a piano playing. The most accurate.' : 'A full song. The piano gets pulled out first.';
  });
  $('#about').addEventListener('click', (e) => { e.stopPropagation(); const open = $('#aboutp').hidden; $('#aboutp').hidden = !open; $('#about').setAttribute('aria-expanded', open ? 'true' : 'false'); });
  document.addEventListener('click', (e) => { if (!e.target.closest('#aboutp, #about')) closeAbout(); });
  // drop a file anywhere: the swarm turns toward it
  let depth = 0;
  const canDrop = () => S.screen === 'home' || S.screen === 'player';
  window.addEventListener('dragenter', (e) => { e.preventDefault(); if (S.screen !== 'home') return; depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragover', (e) => { e.preventDefault(); if (S.screen === 'home') S.drag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging'); S.drag = null; } });
  window.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dragging'); S.drag = null;
    if (!canDrop()) return;
    const p = []; for (const f of (e.dataTransfer && e.dataTransfer.files) || []) try { const q = window.lento.pathForFile(f); if (q) p.push(q); } catch (err) { /* not a file on disk */ }
    if (p.length && !(window.Import && Import.take(p))) startJob(p[0], true);
  });
  $('#mark').addEventListener('click', () => { if (S.screen !== 'player') Mark.sweepPlay(); });
  $('#wback').addEventListener('click', () => go('home'));
  $('#wback2').addEventListener('click', () => { if (JOB) JOB.dismissed = true; go('home'); });
  $('#wretry').addEventListener('click', () => { const j = JOB; if (j && !j.running) startJob(j.source, j.isFile, j.color); });
}
function closeAbout() { $('#aboutp').hidden = true; $('#about').setAttribute('aria-expanded', 'false'); }
function dismissRights() {
  pendingLink = null; $('#rightscheck').checked = false; $('#rightsok').disabled = true;
  $('#rights').hidden = true; $('#under').hidden = false; $('#kind').hidden = !CAPS.song;
  Seg.place($('#kindseg'), true);
}
function submitLink() {
  const url = normLink(link.value);
  if (!url) { $('#linkmsg').textContent = 'That does not look like a link. Paste the address of a YouTube video.'; return; }
  if (!youtubeId(url)) { $('#linkmsg').textContent = 'Paste a link to one YouTube video.'; return; }
  pendingLink = url; $('#under').hidden = true; $('#kind').hidden = true;
  $('#rights').hidden = false; $('#rightscheck').focus();
}

/* ---------------------------------------------------------------- your songs */
const ICON_EXPORT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8.2M4.6 7l3.4 3.4L11.4 7" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 11v2.5h11V11" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';
const ICON_TRASH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.2h11M6.2 4V2.6h3.6V4M4 4.2l.7 9.3h6.6l.7-9.3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
async function refreshLibrary() {
  try { LIB = await window.lento.library(); } catch (e) { console.warn('Lento: could not read your songs.', e.message); LIB = []; }
  renderLibrary();
  const first = LIB[0];
  if (first && first.id !== PERF.id) {
    PERF.id = first.id;
    try {
      const raw = await window.lento.song(first.id);
      if (raw && PERF.id === first.id) {
        const s = prepSong(raw); PERF.notes = s.notes;
        PERF.start = s.notes.length ? Math.max(0, s.notes[0].s - 0.5) : 0; PERF.end = Math.min(s.dur, PERF.start + 60);
        PERF.t = PERF.last = PERF.start;
      }
    } catch (e) { /* the keyboard just stays quiet */ }
  } else if (!first) { PERF.id = null; PERF.notes = null; }
}
function jobLine(job) {
  if (job.error) return 'Did not finish';
  if (job.step === 'audio') return 'Getting the audio';
  if (job.step === 'listening') return 'Listening';
  if (job.step === 'separating') return 'Pulling out the piano, ' + Math.round(job.sepT * 100) + '%';
  return 'Writing the notes, ' + num(job.count) + ' so far';
}
function renderLibrary() {
  const ol = $('#songs'); ol.textContent = '';
  const job = JOB && (JOB.running || JOB.error) && !JOB.dismissed ? JOB : null;
  if (job) {
    const li = document.createElement('li'); li.className = 'job';
    const b = document.createElement('button'); b.className = 'open';
    b.innerHTML = '<span class="t"></span><span class="d"></span><span class="s"></span>';
    b.querySelector('.t').textContent = job.title; b.querySelector('.s').textContent = jobLine(job); b.id = 'jobrow';
    b.addEventListener('click', () => { S.group = null; go('working'); });
    li.appendChild(b); ol.appendChild(li);
  }
  for (const s of LIB) {
    const li = document.createElement('li');
    const b = document.createElement('button'); b.className = 'open';
    b.innerHTML = '<span class="t"></span><span class="d"></span><span class="s"></span>';
    b.querySelector('.t').textContent = s.title || 'Untitled';
    b.querySelector('.d').textContent = s.duration ? fmt(s.duration) : '';
    b.querySelector('.s').textContent = byline(s);
    b.addEventListener('click', () => openSong(s.id));
    const acts = document.createElement('div'); acts.className = 'acts';
    const ex = document.createElement('button'); ex.className = 'ico'; ex.innerHTML = ICON_EXPORT; ex.title = 'Export MIDI'; ex.setAttribute('aria-label', 'Export MIDI for ' + s.title);
    ex.addEventListener('click', async () => { try { await window.lento.exportMidi(s.id); } catch (e) { console.warn('Lento: export failed.', e.message); } });
    const rm = document.createElement('button'); rm.className = 'ico'; rm.innerHTML = ICON_TRASH; rm.title = 'Move to the Trash'; rm.setAttribute('aria-label', 'Move ' + s.title + ' to the Trash');
    rm.addEventListener('click', () => { $$('.library li.confirm').forEach((x) => x.classList.remove('confirm')); li.classList.add('confirm'); li.querySelector('.no').focus(); });
    acts.append(ex, rm);
    const ask = document.createElement('div'); ask.className = 'ask2';
    ask.innerHTML = '<span></span><div class="acts2"><button class="yes">Move to Trash</button><button class="no">Keep</button></div>';
    ask.querySelector('span').textContent = 'Move ' + (s.title || 'this song') + ' to the Trash?';
    ask.querySelector('.no').addEventListener('click', () => li.classList.remove('confirm'));
    ask.querySelector('.yes').addEventListener('click', async () => {
      try { await window.lento.remove(s.id); } catch (e) { console.warn('Lento: could not move it to the Trash.', e.message); }
      if (P.song && P.song.id === s.id) { P.pause(true); P.song = null; }
      refreshLibrary();
    });
    li.append(b, acts, ask); ol.appendChild(li);
  }
  $('#empty').hidden = LIB.length > 0 || !!job;
  requestAnimationFrame(listFade);
}
function listFade() { const ol = $('#songs'); ol.classList.toggle('more', ol.scrollHeight - ol.scrollTop - ol.clientHeight > 4); }

/* ---------------------------------------------------------------- working: the real pipeline */
function about(s) {
  if (s < 50) return 'About ' + Math.max(10, Math.round(s / 5) * 5) + ' seconds';
  if (s < 80) return 'About a minute';
  if (s < 110) return 'About a minute and a half';
  return 'About ' + Math.round(s / 60) + ' minutes';
}
function estimate(job) {
  const D = job.D || 210;
  let s = 3 + D / 8.5 + (job.mode === 'song' ? D / 4.5 : 0);
  if (!job.D && !job.isFile) s += 15;
  return about(s) + '. Nothing is uploaded.';
}
function shortSource(job) {
  if (job.isFile) return job.source.split('/').pop();
  return job.source.replace(/^https?:\/\/(www\.)?/, '').slice(0, 44);
}
function humanError(e, job) {
  const m = String((e && e.message) || e || '');
  if (!job.isFile && m.startsWith('YouTube: ')) return ['Couldn’t import this video.', m.slice(9)];
  if (!job.isFile && /unavailable|private|sign in|not available|removed|members|age|copyright|HTTP Error 4|Unsupported URL|not a valid URL|Incomplete|no video/i.test(m))
    return ['That video would not download.', 'It may be private, age-restricted or removed. Try another link.'];
  if (!job.isFile && /network|resolve|timed out|getaddrinfo|connection|offline|ENOTFOUND|ECONNRESET/i.test(m))
    return ['Lento could not reach YouTube.', 'Check the internet connection, then try again.'];
  if (/decode|EncodingError|Unable to decode|unknown content|no audio/i.test(m))
    return ['That file could not be read as audio.', 'Try an mp3, m4a, wav or flac file.'];
  return ['The notes could not be written.', m.split('\n')[0].replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 180)];
}

async function startJob(source, isFile, retryColor) {
  if (JOB && JOB.running) { S.group = null; go('working'); return; }
  if (pendingLink) dismissRights();
  const mode = CAPS.song ? $('#kindseg').dataset.value : 'solo';
  const color = retryColor || Colors.choosePreset(LIB);
  const job = { source, isFile, color, scoreColor: hexLin(color), mode, step: 'audio', pct: null, title: '', artist: '', D: 0, count: 0,
    head: 0, headT: 0, sepF: 0, sepT: 0, assigned: 0, frontier: 0, running: true, error: null, finished: false, dismissed: false };
  job.title = shortSource(job);
  JOB = job; measure(); layoutAll();
  Score.reset(swarm ? swarm.N : 0);
  if (swarm) swarm.setEnv(new Float32Array(512).fill(0.3));
  const w = $('#working'); w.classList.remove('finished', 'failed');
  $('#wsteps li[data-step="separating"]').hidden = mode !== 'song';
  $('#waxis').classList.add('off');
  link.value = ''; goBtn.disabled = true; link.classList.remove('long'); link.blur();
  if (P.playing) P.pause();
  S.group = null; go('working');
  workingUI(job);
  try {
    const raw = await LentoEngine.make(source, { mode, onStep: (s, p) => { if (JOB === job) onStep(job, s, p); } });
    Colors.imported(raw.id, job.color);
    job.running = false;
    await refreshLibrary();
    if (JOB !== job) return;
    if (S.screen === 'working') finishJob(job, raw);
    else job.dismissed = true;   // finished while you were elsewhere: it is in your songs now
  } catch (e) {
    job.running = false; job.error = e;
    console.warn('Lento: the job stopped.', e && e.message);
    if (JOB === job) failJob(job, e);
    renderLibrary();
  }
}

function onStep(job, step, p) {
  if (step === 'audio') { job.step = 'audio'; if (p && p.pct != null) job.pct = p.pct; }
  else if (step === 'listening') job.step = 'listening';
  else if (step === 'loading') job.loadPct = p && p.pct != null ? p.pct : null; // website only: first-time model download
  else if (step === 'heard') {
    job.D = p.duration || 0; Score.D = job.D || 1;
    if (p.title) job.title = p.title; job.artist = p.artist || '';
    if (swarm && p.env) { const e = new Float32Array(512); for (let i = 0; i < 512; i++) e[i] = Math.pow(p.env[i] || 0, 0.7); swarm.setEnv(e); }
    $('#wdur').textContent = fmt(job.D); $('#waxis').classList.remove('off');
    Score.layout(); if (swarm && S.group === 'score') swarm.setTargets(Score.tg);
  } else if (step === 'separating') {
    job.step = 'separating';
    if (p && p.of) { job.sepT = clamp(p.sep / p.of, 0, 1); job.loadPct = null; }
  } else if (step === 'writing') {
    if (job.step !== 'writing' && job.mode === 'song') job.sepT = 1;
    job.step = 'writing'; job.loadPct = null;
    if (p && p.of && p.notes) {
      const D = job.D || 1; let fr = job.frontier;
      for (const n of p.notes) fr = Math.max(fr, n.s / D);
      job.frontier = fr; job.count += p.notes.length;
      const b = p.seg >= p.of ? 1 : clamp(Math.max(fr + 0.004, p.seg / p.of - 0.06), job.assigned, 1);
      Score.assign(p.notes, job.assigned, b);
      job.assigned = b; job.headT = b;
      if (swarm && S.group === 'score') swarm.setTargets(Score.tg);
    }
  }
  workingUI(job);
}

function workingUI(job) {
  const order = ['audio', 'listening', 'separating', 'writing'].filter((s) => s !== 'separating' || job.mode === 'song');
  const cur = order.indexOf(job.step);
  $$('#wsteps li').forEach((li) => {
    const i = order.indexOf(li.dataset.step);
    li.className = i < 0 ? '' : i < cur ? 'done' : i === cur ? 'now' : '';
    const c = li.querySelector('.wcount');
    let txt = '';
    if (li.dataset.step === 'audio' && i === cur && job.pct != null && !job.isFile && job.pct < 100) txt = Math.round(job.pct) + '%';
    if (li.dataset.step === 'separating' && i === cur) txt = Math.round(job.sepT * 100) + '%';
    if (li.dataset.step === 'writing' && i === cur && job.count) txt = num(job.count) + ' notes';
    if (i === cur && job.loadPct != null && (li.dataset.step === 'listening' || li.dataset.step === 'separating')) txt = 'getting ready ' + job.loadPct + '%';
    c.textContent = txt;
  });
  const D = job.D;
  $('#wsrct').textContent = job.title;
  $('#wsrcs').textContent = D ? (job.artist ? job.artist + ', ' : '') + fmt(D) : job.isFile ? 'Audio file' : 'YouTube';
  $('#wfoot').textContent = estimate(job);
  const jr = $('#jobrow'); if (jr) { jr.querySelector('.t').textContent = job.title; jr.querySelector('.s').textContent = jobLine(job); }
}

function failJob(job, e) {
  const [h, p] = humanError(e, job);
  $('#werrh').textContent = h; $('#werrp').textContent = p;
  $('#working').classList.add('failed');
  if (swarm && S.screen === 'working') { job.headT = job.head; }
}

// Done: the count lands, then the written score shrinks into the strip and the song starts by itself.
function finishJob(job, raw) {
  const song = window.Sheet ? Sheet.prepare(raw) : prepSong(raw);
  job.finished = true; job.headT = 1; job.sepT = 1; job.dismissed = true;
  $('#wdoneh').textContent = num(song.notes.length) + ' notes.';
  $('#wdonep').textContent = song.title + ', all written down.';
  $('#working').classList.add('finished');
  // tidy the strokes to the final notes (a chunk's notes can still grow a little after it is first written)
  setTimeout(() => {
    if (S.screen !== 'working' || JOB !== job) return;
    P.load(song); showSong(song);
    P.printA = 0; P.kbIn = 0; S.lastT = P.t;
    const g = view.score, sx = view.stripW / (g.x1 - g.x0) * ((job.D || song.dur) / song.dur), sy = 31 / (g.yBot - g.yTop);
    S.morph = { t0: nowS(), dur: 1.05, to: [view.stripX - g.x0 * sx, 64 + 1.9 - g.yTop * sy, sx, sy], landed: 0, played: false, sep: job.mode === 'song' ? 1.0001 : -1 };
    if (!swarm) { S.morph = null; P.printA = 1; setTimeout(() => P.play(), 600); }
    go('player');
  }, 1400);
}

/* ---------------------------------------------------------------- boot */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  update(dt);
  if (swarm && !(Neon.enabled && S.screen === 'player' && !S.morph && S.playerA > .999)) {
    swarm.step(dt, U); swarm.render(R); adapt(dt);
  }
  drawStage(); drawPrint(); window.Sheet?.frame(dt); Mark.tick(dt);
  FPS.n++;
}
const FPS = { n: 0 };
let slow = 0, frames = 0;
function adapt(dt) {   // keep it smooth: draw fewer streaks if frames run long
  frames++; if (frames < 90) return;
  slow = slow * 0.95 + (dt > 0.024 ? 1 : 0) * 0.05;
  if (slow > 0.5 && swarm.drawN > 32768) { swarm.drawN = Math.floor(swarm.drawN * 0.75); slow = 0; console.info('Lento: drawing', swarm.drawN, 'streaks'); }
}
function preroll(seconds) { if (!swarm) return; const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) { update(1 / 60); swarm.step(1 / 60, U); } }

window.addEventListener('resize', () => layoutAll());
(async () => {
  try { await Promise.all([document.fonts.load('600 100px Archivo'), document.fonts.load('300 60px Archivo'), document.fonts.load('400 15px Archivo')]); } catch (e) { /* system font */ }
  Mark.init($('#mark'));
  Sound.load();
  try { CAPS = await window.lento.caps(); } catch (e) { CAPS = { song: false, youtube: true }; }
  $('#kind').hidden = !CAPS.song;
  if (CAPS.omr === false) $('#takes').textContent = 'A piano recording, MIDI or MusicXML.';
  if (CAPS.web) {
    $('#rightsinfo').textContent = 'Lento sends this video ID to its server to fetch audio. Transcription stays in your browser.';
    $('#aboutline').textContent = 'Lento transcribes files in your browser. YouTube imports send the video ID to Lento’s server. Made by Dylan Gutowski.';
    document.querySelectorAll('.webonly').forEach(el => { el.hidden = false; });
  }
  if (!CAPS.youtube) {
    $('#link').closest('.field').hidden = true; $('#go').hidden = true;
    $('#dropline').hidden = false; $('#dropline').addEventListener('click', () => $('#pick').click());
    $('#aboutline').textContent = 'Lento writes down every note a piano plays, right in your browser. Nothing is uploaded. Made by Dylan Gutowski.';
    document.querySelectorAll('.appsonly').forEach((el) => { el.hidden = true; });
    document.querySelectorAll('.webonly').forEach((el) => { el.hidden = false; });
  }
  initHome(); initPlayer();
  measure();
  if (swarm) { swarm.resize(view.W, view.H, view.dpr); swarm.setXKey(xKeyTable()); }
  S.screen = 'home'; retarget(true);
  if (swarm) swarm.place(homeStart(targetsHome(swarm.N)), 0);
  layoutAll();
  go('home');
  await refreshLibrary();
  preroll(1.4);
  requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
  window.__lento = { S, P, U, R, JOB: () => JOB, swarm: () => swarm, Score, Mark, FPS, view, K };
})();
