'use strict';
/* The player: one clock for sight and sound, the sampled piano or the original recording, falling notes,
   the 88 keys and the song strip (the score the swarm wrote, now the scrubber). */

/* ---------------------------------------------------------------- sound */
const Sound = {
  ready: false, loading: null, taps: new Map(),
  load() {
    if (!this.loading) this.loading = LentoPiano.load('assets/piano/')
      .then(() => { this.ready = true; })
      .catch((e) => { console.warn('Lento: the piano did not load.', e && e.message); });
    return this.loading;
  },
  ctx() { return LentoPiano.ctx; },
  resume() { const c = LentoPiano.ctx; if (c && c.state === 'suspended') c.resume(); },
  running() { const c = LentoPiano.ctx; return !!c && c.state === 'running'; },
  // a short note that lets itself go (the wordmark)
  tap(p, vel, dur) {
    if (!this.ready) return; this.resume();
    const tok = (this.taps.get(p) || 0) + 1; this.taps.set(p, tok);
    P.owner.delete(p);
    LentoPiano.noteOn(p, vel, 0);
    setTimeout(() => { if (this.taps.get(p) === tok) LentoPiano.noteOff(p, 0); }, dur * 1000);
  },
  // a key held down by the mouse
  down(p, vel = 84) { if (!this.ready) return; this.resume(); this.taps.set(p, (this.taps.get(p) || 0) + 1); P.owner.delete(p); LentoPiano.noteOn(p, vel, 0); },
  up(p) { if (!this.ready) return; const tok = (this.taps.get(p) || 0) + 1; this.taps.set(p, tok); setTimeout(() => { if (this.taps.get(p) === tok) LentoPiano.noteOff(p, 0); }, 40); },
};

/* ---------------------------------------------------------------- transport */
const P = {
  song: null, t: 0, playing: false, speed: 1, sound: 'piano', hands: [true, true], loop: { on: false, a: 0, b: 0 },
  aT: 0, aC: 0, kind: 'p', nextOn: 0, pending: [], owner: new Map(),
  audio: null, audioOk: true, live: false, rT: 0, rC: 0,
  kbIn: 1, printA: 1, lastT: 0, onEnd: null,

  clockKind() { return Sound.running() ? 'a' : 'p'; },
  clock(kind) { return kind === 'a' ? LentoPiano.ctx.currentTime : nowS(); },
  now() {
    if (!this.playing) return this.t;
    if (this.sound === 'recording' && this.live) return this.rT + (nowS() - this.rC) * this.speed;
    return this.aT + (this.clock(this.kind) - this.aC) * this.speed;
  },
  anchor() { this.kind = this.clockKind(); this.aT = this.t; this.aC = this.clock(this.kind); this.resetSched(); },
  resetSched() {
    if (Sound.ready) LentoPiano.allOff();
    this.owner.clear(); this.pending.length = 0;
    this.nextOn = this.song ? lowerBound(this.song.notes, this.t) : 0;
  },
  leadIn() { const s = this.song; return s && s.notes.length ? s.notes[0].s - 1.6 : 0; },
  minT() { return Math.min(0, this.leadIn()); },

  load(song) {
    this.pause(true);
    this.song = song; Colors.load(song); this.t = this.leadIn(); this.loop.on = false; this.hands = [true, true];
    this.audioOk = !!song.audio;
    if (!this.audio) {
      this.audio = new Audio(); this.audio.preload = 'auto'; this.audio.preservesPitch = true;
      this.audio.addEventListener('error', () => { if (this.audio.getAttribute('src')) { this.audioOk = false; if (this.sound === 'recording') setSound('piano', true); ui.soundState(); } });
      this.audio.addEventListener('ended', () => { if (this.sound === 'recording' && this.playing && !this.loop.on) { this.t = this.song.dur; this.playing = false; this.live = false; ui.playState(); } });
    }
    // the Mac app serves the library at lento://app/library/...; the website hands a blob or static URL in song.audioUrl
    if (song.audioUrl) this.audio.src = song.audioUrl;
    else if (song.audio) this.audio.src = 'library/' + encodeURIComponent(song.id) + '/' + encodeURIComponent(song.audio);
    else this.audio.removeAttribute('src');
    this.lastT = this.t;
  },
  // The same song, played another way (as it was performed, exactly as printed, or shaped): keep the place, change the notes.
  swap(song, t, audioOk) {
    const on = this.playing; if (on) this.t = this.now(); this.stopAudio(); this.resetSched();
    this.song = song; Colors.load(song); this.audioOk = audioOk; this.t = clamp(t, this.minT(), song.dur);
    if (on) { this.anchor(); if (this.sound === 'recording' && this.t >= 0) this.startAudio(this.t); } else this.resetSched();
    this.lastT = this.t; buildPrint(); ui.afterSeek();
  },
  startAudio(t) {
    const a = this.audio; if (!this.audioOk || !a) return;
    a.playbackRate = this.speed; a.preservesPitch = true;
    try { a.currentTime = Math.max(0, t); } catch (e) { /* not seekable yet */ }
    this.live = true; this.rT = Math.max(0, t); this.rC = nowS();
    const pr = a.play(); if (pr && pr.catch) pr.catch((e) => { if (e && e.name !== 'AbortError') console.warn('Lento: the recording would not play.', e.message); });
  },
  stopAudio() { if (this.audio) this.audio.pause(); this.live = false; },

  play() {
    if (!this.song) return;
    Sound.resume();
    if (this.t >= this.song.dur - 0.05) this.t = this.loop.on ? this.loop.a : this.leadIn();
    this.playing = true; this.anchor();
    if (this.sound === 'recording' && this.t >= 0) this.startAudio(this.t);
    ui.playState();
  },
  pause(silent) {
    if (this.playing) this.t = this.now();
    this.playing = false; this.stopAudio(); this.resetSched();
    if (!silent) ui.playState();
  },
  toggle() { this.playing ? this.pause() : this.play(); },
  seek(t) {
    if (!this.song) return;
    this.t = clamp(t, this.minT(), this.song.dur);
    if (this.playing) {
      this.anchor();
      if (this.sound === 'recording') { if (this.t >= 0) this.startAudio(this.t); else this.stopAudio(); }
    } else this.resetSched();
    this.lastT = this.t;
    ui.afterSeek();
  },
  setSpeed(s) {
    this.t = this.now(); this.speed = s;
    if (this.playing) { this.anchor(); if (this.sound === 'recording' && this.live) { this.audio.playbackRate = s; this.rT = this.audio.currentTime; this.rC = nowS(); } }
    else if (this.audio) this.audio.playbackRate = s;
  },
  setHands(h, on) {
    this.hands[h] = on;
    if (this.playing) { this.t = this.now(); this.anchor(); }
  },
  setSound(mode) {
    if (mode === this.sound) return;
    this.t = this.now(); this.sound = mode;
    if (this.playing) {
      this.anchor();
      if (mode === 'recording') { if (this.t >= 0) this.startAudio(this.t); }
      else this.stopAudio();
    }
  },

  update() {
    if (!this.playing || !this.song) return;
    if (this.sound === 'piano' && this.clockKind() !== this.kind) { this.t = this.now(); this.anchor(); }
    if (this.sound === 'recording') {
      if (!this.live) { if (this.now() >= 0 && this.audioOk) { const t = this.now(); this.startAudio(t); } }
      else if (!this.audio.paused && !this.audio.seeking) {
        // follow the recording's own clock, smoothly
        const at = this.audio.currentTime, pred = this.rT + (nowS() - this.rC) * this.speed, err = at - pred;
        if (Math.abs(err) > 0.08) { this.rT = at; this.rC = nowS(); } else this.rT += err * 0.08;
      }
    }
    const t = this.now();
    if (this.loop.on && t >= this.loop.b) { this.seek(this.loop.a); return; }
    if (t >= this.song.dur) { this.t = this.song.dur; this.playing = false; this.stopAudio(); this.resetSched(); ui.playState(); return; }
    this.schedule();
  },

  // Notes go to the piano a moment ahead on its own clock, so timing never depends on frame rate.
  schedule() {
    if (!this.playing || this.sound !== 'piano' || !Sound.ready || !Sound.running()) return;
    const N = this.song.notes, t = this.now(), cn = LentoPiano.ctx.currentTime, sp = this.speed, horizon = t + 0.12 * sp;
    const lim = this.loop.on ? this.loop.b : Infinity;
    while (this.nextOn < N.length && N[this.nextOn].s < horizon) {
      const n = N[this.nextOn++];
      if (n.s >= lim) { this.nextOn = N.length; break; }
      if (!this.hands[n.h] || n.s < t - 0.05) continue;
      const when = cn + Math.max(0, (n.s - t) / sp);
      LentoPiano.noteOn(n.p, n.v, when); n._on = when; this.owner.set(n.p, n); this.pending.push(n);
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const n = this.pending[i];
      if (this.owner.get(n.p) !== n) { this.pending.splice(i, 1); continue; }
      const rel = Math.min(n.rel, lim);
      if (rel < horizon && cn >= n._on + 0.012) {
        LentoPiano.noteOff(n.p, cn + Math.max(0, (rel - t) / sp));
        this.owner.delete(n.p); this.pending.splice(i, 1);
      }
    }
  },
};
setInterval(() => { if (P.playing) P.update(); }, 25);

/* ---------------------------------------------------------------- drawing */
const PPS = 175;    // pixels per second of song
function roundRect(c, x, y, w, h, r) { w = Math.max(0.5, w); h = Math.max(0.5, h); r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

// The idle keyboard is drawn once per size into two layers (white keys, black keys); lit keys go on top.
const KB = { white: null, black: null, top: 0, H: 0 };
function buildKeyLayers() {
  const L = view.L, top = view.playKbTop, H = view.H, d = view.dpr, h = H - top, bl = Math.round(h * 0.62);
  const mk = () => { const cv = document.createElement('canvas'); cv.width = Math.round(view.W * d); cv.height = Math.round((h + 4) * d);
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 4 * d); return [cv, c]; };
  const [wc, w] = mk(), [bc, b] = mk();
  w.fillStyle = '#0E0D0C'; w.fillRect(0, -4, view.W, h + 4);
  for (const k of L.keys) {
    if (k.black) continue;
    const g = w.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#CFC6BC'); g.addColorStop(0.8, '#E6DED4'); g.addColorStop(1, '#D9D0C6');
    w.fillStyle = g; roundRect(w, k.x + 0.5, -3, k.w - 1, h + 3, 2.5); w.fill();
    if (k.p % 12 === 0) { w.fillStyle = k.p === 60 ? 'rgba(25,24,23,0.62)' : 'rgba(25,24,23,0.38)'; w.font = '500 9.5px Archivo, sans-serif'; w.textAlign = 'center'; w.fillText('C' + (k.p / 12 - 1), k.x + k.w / 2, h - 9); }
  }
  for (const k of L.keys) {
    if (!k.black) continue;
    const g = b.createLinearGradient(0, 0, 0, bl); g.addColorStop(0, '#1A1918'); g.addColorStop(0.85, '#2A2826'); g.addColorStop(1, '#1E1D1C');
    b.fillStyle = g; roundRect(b, k.x, -3, k.w, bl + 3, 2); b.fill();
  }
  Object.assign(KB, { white: wc, black: bc, top, H, h, bl });
}
function drawKeys(c, top) {
  const L = view.L, H = view.H, h = H - top, bl = KB.bl, W = view.W;
  if (!KB.white || KB.top !== view.playKbTop) buildKeyLayers();
  const lit = (k) => (K.held[k.i] > 0.5 ? K.h[k.i] : -1);
  c.drawImage(KB.white, 0, top - 4, W, h + 4);
  for (const k of L.keys) {
    if (k.black) continue;
    const hnd = lit(k), x = k.x + 0.5, w = k.w - 1;
    if (hnd >= 0) {
      const paint = Colors.held[k.i]?.paint || Colors.key(k.i);
      const g = c.createLinearGradient(0, top, 0, H); g.addColorStop(0, paint.hex); g.addColorStop(1, paint.light);
      c.fillStyle = g; roundRect(c, x, top - 3, w, h + 3, 2.5); c.fill();
      if (k.p % 12 === 0) { c.fillStyle = 'rgba(25,24,23,0.6)'; c.font = '500 9.5px Archivo, sans-serif'; c.textAlign = 'center'; c.fillText('C' + (k.p / 12 - 1), k.x + k.w / 2, H - 9); }
    }
    if (!P.playing && K.next[k.i] > 0) { c.fillStyle = (Colors.next[k.i]?.paint || Colors.key(k.i)).hex; c.fillRect(x + 3, top + 4, w - 6, 3); }
  }
  c.drawImage(KB.black, 0, top - 4, W, h + 4);
  for (const k of L.keys) {
    if (!k.black) continue;
    const hnd = lit(k);
    if (hnd >= 0) {
      const paint = Colors.held[k.i]?.paint || Colors.key(k.i);
      const g = c.createLinearGradient(0, top, 0, top + bl); g.addColorStop(0, paint.dark); g.addColorStop(1, paint.hex);
      c.fillStyle = g; roundRect(c, k.x, top - 3, k.w, bl + 3, 2); c.fill();
    }
    if (!P.playing && K.next[k.i] > 0) { c.fillStyle = (Colors.next[k.i]?.paint || Colors.key(k.i)).hex; c.fillRect(k.x + 2.5, top + 4, k.w - 5, 3); }
  }
  const lip = c.createLinearGradient(0, top - 3, 0, top + 10); lip.addColorStop(0, 'rgba(14,13,12,0.95)'); lip.addColorStop(1, 'rgba(14,13,12,0)');
  c.fillStyle = lip; c.fillRect(0, top - 3, W, 13);
  c.fillStyle = 'rgba(239,231,224,0.22)'; c.fillRect(0, top - 3, W, 1);
}

function drawPlayer(c, alpha) {
  const W = view.W, L = view.L, lane = view.laneTop, song = P.song;
  if (!song || alpha <= 0.001) return;
  if (view.mode === 'sheet') { if (Neon.enabled) { c.globalAlpha = alpha; c.fillStyle = '#000'; c.fillRect(0, 0, W, view.H); c.globalAlpha = 1; } return; }
  const kbH = view.H - view.playKbTop, top = view.playKbTop + (1 - ease(P.kbIn)) * (kbH + 8);
  const t = P.now();
  const na = alpha * (S.morph ? P.printA : 1);   // after a new song is written, the notes wait for the score to land
  if (Neon.enabled) {
    if (na > .001) Neon.draw(c, t, top, na);
    return;
  }
  c.globalAlpha = na;
  c.fillStyle = 'rgba(239,231,224,0.05)';   // octave guides at every C, so the eye can find its place
  for (const k of L.keys) if (k.p % 12 === 0) c.fillRect(Math.round(k.x), lane, 1, top - lane);
  const ahead = (top - lane) / PPS, N = song.notes, i0 = lowerBound(N, t - 6);
  for (const black of [false, true]) {
    for (let i = i0; i < N.length && N[i].s < t + ahead + 0.1; i++) {
      const n = N[i], k = L.keys[n.k]; if (k.black !== black || n.e <= t) continue;
      let yb = top - (n.s - t) * PPS; const yt = Math.min(top - (n.e - t) * PPS, yb - 3);
      yb = Math.min(yb, top);
      const inset = black ? 0.5 : 1.5, x = k.x + inset, w = k.w - inset * 2, h = yb - yt;
      if (h <= 0) continue;
      const col = black ? n.paint.dark : n.paint.hex;
      if (P.hands[n.h]) {
        if (black) { c.fillStyle = '#191817'; roundRect(c, x - 1, yt - 1, w + 2, h + 2, 3.5); c.fill(); }
        c.fillStyle = col; roundRect(c, x, yt, w, h, 3); c.fill();
        c.fillStyle = n.s <= t ? 'rgba(255,250,240,0.55)' : 'rgba(255,248,236,0.28)';
        c.fillRect(x + 1, yb - 2, w - 2, 2);
      } else {   // this hand is yours: hollow notes, and the piano leaves them out
        c.strokeStyle = col; c.globalAlpha = na * 0.7; c.lineWidth = 1.2; roundRect(c, x + 0.6, yt + 0.6, w - 1.2, h - 1.2, 3); c.stroke(); c.globalAlpha = na;
      }
    }
  }
  // notes arrive out of the dark
  c.globalCompositeOperation = 'destination-out';
  const fade = c.createLinearGradient(0, lane, 0, lane + 70); fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = fade; c.fillRect(0, 0, W, lane + 70);
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = alpha;
  drawKeys(c, top);
  c.globalAlpha = 1;
}

/* ---------------------------------------------------------------- the song strip */
const STRIP = { dim: null, lit: null, hover: -1, drag: null };
function buildPrint() {
  const cv = $('#print'); if (!P.song) return;
  const w = cv.width, h = cv.height, d = view.dpr, song = P.song;
  const make = (alpha) => { const o = document.createElement('canvas'); o.width = w; o.height = h; const c = o.getContext('2d');
    for (const n of song.notes) { c.fillStyle = n.paint.hex; c.globalAlpha = alpha * (0.55 + 0.45 * Math.min(1, n.v / 70));
      const x = n.s / song.dur * w, ww = Math.max(1.2 * d, (n.e - n.s) / song.dur * w), y = d + pitchFrac(n.p) * (h - 3 * d); c.fillRect(x, y, ww, 1.8 * d); }
    return o; };
  STRIP.dim = make(0.42); STRIP.lit = make(1);
}
function drawPrint() {
  const cv = $('#print'), c = cv.getContext('2d'), w = cv.width, h = cv.height, d = view.dpr;
  c.clearRect(0, 0, w, h);
  if (!STRIP.dim || !P.song || P.printA <= 0.001) return;
  const song = P.song, t = clamp(P.now(), 0, song.dur), x = t / song.dur * w;
  c.globalAlpha = P.printA;
  const lp = STRIP.drag && STRIP.drag.moved ? STRIP.drag : P.loop.on ? P.loop : null;
  if (lp) { const a = lp.a / song.dur * w, b = lp.b / song.dur * w; c.fillStyle = 'rgba(239,231,224,0.08)'; c.fillRect(a, 0, b - a, h);
    c.fillStyle = 'rgba(239,231,224,0.5)'; c.fillRect(a, 0, d, h); c.fillRect(b - d, 0, d, h); }
  c.drawImage(STRIP.dim, 0, 0);
  c.save(); c.beginPath(); c.rect(0, 0, x, h); c.clip(); c.drawImage(STRIP.lit, 0, 0); c.restore();
  if (STRIP.hover >= 0 && !STRIP.drag) { c.fillStyle = 'rgba(239,231,224,0.25)'; c.fillRect(STRIP.hover * d, 0, d, h); }
  c.fillStyle = '#EFE7E0'; c.fillRect(Math.round(x - d / 2), 0, d, h);
  c.globalAlpha = 1;
}
function initStrip() {
  const cv = $('#print');
  const tAt = (e) => { const r = cv.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * (P.song ? P.song.dur : 0); };
  cv.addEventListener('pointerdown', (e) => { if (!P.song) return; STRIP.drag = { x: e.clientX, t: tAt(e), a: 0, b: 0, moved: false }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect(); STRIP.hover = e.clientX - r.left;
    const dr = STRIP.drag; if (!dr) return;
    if (Math.abs(e.clientX - dr.x) > 5) dr.moved = true;
    if (dr.moved) { const t = tAt(e); dr.a = Math.min(dr.t, t); dr.b = Math.max(dr.t, t); }
  });
  cv.addEventListener('pointerleave', () => { STRIP.hover = -1; });
  cv.addEventListener('pointerup', (e) => {
    const dr = STRIP.drag; STRIP.drag = null; if (!dr) return;
    if (dr.moved && dr.b - dr.a > 0.5) { setLoop(true, dr.a, dr.b); P.seek(dr.a); }
    else { const t = tAt(e); if (P.loop.on && (t < P.loop.a || t > P.loop.b)) setLoop(false); P.seek(t); }
  });
}

/* ---------------------------------------------------------------- controls */
function setSpeed(pct) {
  pct = clamp(pct, 25, 200); P.setSpeed(pct / 100);
  $('#speed').value = pct; $('#speedv').value = Math.round(pct) + '%';
  $('#speed').style.setProperty('--fill', ((pct - 25) / 175 * 100) + '%');
  Mark.setSpeed(pct / 100); window.Sheet?.showTempo();
}
const stepSpeed = (d) => { const p = Math.round(P.speed * 100); setSpeed(d > 0 ? Math.floor(p / 5) * 5 + 5 : Math.ceil(p / 5) * 5 - 5); };
// What somebody types in the speed box: 85, 85%, 1.5x, 1.5 or 96 bpm.
function typedSpeed(text) {
  const m = /^\s*(\d*[.,]?\d+)\s*(%|x|×|bpm)?\s*$/i.exec(text); if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.')), unit = (m[2] || '').toLowerCase();
  if (unit === 'bpm') { const at = window.Sheet?.bpm(); return at ? n / at * 100 : null; }
  return unit === 'x' || unit === '×' || (!unit && n <= 4) ? n * 100 : n;
}
// A box in the toolbar: a click selects it, Enter keeps what was typed, Escape puts back what was there.
function typeBox(el, take, show) {
  el.addEventListener('focus', () => setTimeout(() => el.select()));
  el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { show(); el.blur(); } else if (e.key === 'Enter') { take(el.value); show(); el.blur(); } });
  el.addEventListener('blur', () => { take(el.value); show(); getSelection()?.removeAllRanges(); });
}
function setLoop(on, a, b) {
  const lp = P.loop;
  if (on && P.song) { if (a === undefined) { const t = Math.max(0, P.now()); [a, b] = window.Sheet?.loopHere() || [Math.max(0, t - 0.5), Math.min(P.song.dur, Math.max(0, t - 0.5) + 8)]; } lp.a = a; lp.b = b; lp.on = true; }
  else lp.on = false;
  $('#loop').setAttribute('aria-pressed', lp.on ? 'true' : 'false');
  $('#loop').title = lp.on ? `Looping ${fmt(lp.a)} to ${fmt(lp.b)}. Press L or click to stop.` : 'Loop 8 seconds from here (L). Or drag across the song strip.';
}
function setSound(mode, quiet) {
  P.setSound(mode);
  Seg.set($('#soundseg'), mode, quiet);
}
