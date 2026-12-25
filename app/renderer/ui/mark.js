'use strict';
/* The wordmark: "Lento" set in Archivo, sampled into a grid of dots. Every dot is a note.
   Run the cursor over it and the dots you touch sound and light in their hand's colour (high rows are the right
   hand, low rows the left). Click it and a playhead sweeps the word as a short tune. In the player it is
   small and doubles as the way home, and its dots spread apart as you slow the music down: Lento means slowly. */
const Mark = {
  el: null, cv: null, c: null, dots: [], rows: 0, cols: 0, g: 4, r: 1.4, w: 0, h: 0, padX: 10, padY: 10,
  spread: 1, spreadT: 1, sweep: null, last: -1, lastT: 0, dirty: true, glowLeft: 0,

  init(el) {
    this.el = el; this.cv = el.querySelector('canvas'); this.c = this.cv.getContext('2d');
    this.build();
    this.cv.addEventListener('pointermove', (e) => this.hover(e));
    this.cv.addEventListener('pointerleave', () => { this.last = -1; });
  },

  build() {
    // Rasterise the word large, then sample it on a grid. Rows count the letter height in dots.
    const g = this.g, rowsTall = 13;
    const probe = document.createElement('canvas').getContext('2d');
    const font = (px) => `600 ${px}px Archivo, ui-sans-serif, system-ui, sans-serif`;
    probe.font = font(100); probe.fontStretch = 'semi-expanded';
    const m = probe.measureText('Lento');
    const capH = m.actualBoundingBoxAscent;               // "Lento" has no descenders
    const size = (rowsTall * g) / (capH / 100);
    const off = document.createElement('canvas'), x = off.getContext('2d');
    x.font = font(size); x.fontStretch = 'semi-expanded';
    const mm = x.measureText('Lento');
    const left = Math.ceil(mm.actualBoundingBoxLeft || 0), asc = Math.ceil(mm.actualBoundingBoxAscent);
    const w = Math.ceil(mm.actualBoundingBoxRight + left) + 4, h = asc + 4;
    off.width = w; off.height = h;
    x.font = font(size); x.fontStretch = 'semi-expanded'; x.fillStyle = '#000'; x.fillText('Lento', left + 2, asc + 2);
    const d = x.getImageData(0, 0, w, h).data;
    const cols = Math.floor(w / g), rows = Math.floor(h / g);
    const ox = (w - cols * g) / 2 + g / 2, oy = (h - rows * g) / 2 + g / 2;
    const dots = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      let a = 0, n = 0;   // coverage over a small patch, so thin strokes still land on the grid
      for (let sy = -1; sy <= 1; sy++) for (let sx = -1; sx <= 1; sx++) {
        const px = Math.floor(ox + i * g + sx * g * 0.28), py = Math.floor(oy + j * g + sy * g * 0.28);
        if (px >= 0 && py >= 0 && px < w && py < h) { a += d[(py * w + px) * 4 + 3]; n++; }
      }
      if (a / n > 118) dots.push({ x: ox + i * g, y: oy + j * g, i, j, lit: 0, hand: 0 });
    }
    // every dot is a note: low rows the left hand, high rows the right, in A minor pentatonic
    const deg = [0, 3, 5, 7, 10];
    for (const dt of dots) { const b = rows - 1 - dt.j; dt.p = 45 + 12 * Math.floor(b / 5) + deg[b % 5]; dt.hand = dt.p < 60 ? 0 : 1; }
    Object.assign(this, { dots, rows, cols, w, h });
    this.resize();
  },

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.ceil(this.w * 1.32 + this.padX * 2), H = Math.ceil(this.h + this.padY * 2);
    this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
    this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); this.dpr = dpr;
    this.cssW = W; this.cssH = H; this.dirty = true;
  },

  // The word's natural size in CSS px (without glow padding), for layout.
  get box() { return { w: this.w * this.spread, h: this.h, padX: this.padX, padY: this.padY }; },

  setSpeed(speed) { this.spreadT = 1 + 0.3 * clamp((1 - speed) / 0.75, 0, 1); },

  xOf(dt) { return this.padX + dt.x * this.spread; },

  hover(e) {
    if (!Mark.playable()) return;
    const r = this.cv.getBoundingClientRect(), sc = r.width / this.cssW;
    const mx = (e.clientX - r.left) / sc, my = (e.clientY - r.top) / sc;
    let best = -1, bd = (this.g * 1.6) ** 2;
    this.dots.forEach((dt, i) => { const dx = this.xOf(dt) - mx, dy = this.padY + dt.y - my, q = dx * dx + dy * dy; if (q < bd) { bd = q; best = i; } });
    if (best < 0 || best === this.last) return;
    this.last = best;
    const t = nowS(); if (t - this.lastT < 0.035) return; this.lastT = t;
    this.play(best, 46);
  },

  play(i, vel) {
    const dt = this.dots[i]; if (!dt) return;
    dt.lit = 1; this.dirty = true;
    Sound.tap(dt.p, vel, 0.5);
  },

  sweepPlay() {
    if (this.sweep) return;
    const cols = new Map();
    this.dots.forEach((dt, i) => { if (!cols.has(dt.i)) cols.set(dt.i, []); cols.get(dt.i).push(i); });
    this.sweep = { t0: nowS() + 0.05, dur: 3.2, col: -1, cols, lastTop: -1, lastBot: -1, sinceTop: 9, sinceBot: 9 };
  },

  tick(dt) {
    if (Math.abs(this.spreadT - this.spread) > 0.0005) { this.spread += (this.spreadT - this.spread) * (1 - Math.exp(-dt * 3)); this.dirty = true; if (typeof placeMark === 'function' && S.screen === 'player') placeMark(); }
    const sw = this.sweep;
    if (sw) {
      const k = (nowS() - sw.t0) / sw.dur;
      if (k >= 1) this.sweep = null;
      else if (k >= 0) {
        const col = Math.floor(k * this.cols);
        while (sw.col < col) {
          sw.col++; sw.sinceTop++; sw.sinceBot++;
          const ids = sw.cols.get(sw.col); if (!ids) continue;
          ids.forEach((id) => { this.dots[id].lit = Math.max(this.dots[id].lit, 0.75); });
          let top = ids[0], bot = ids[0];
          for (const id of ids) { if (this.dots[id].j < this.dots[top].j) top = id; if (this.dots[id].j > this.dots[bot].j) bot = id; }
          if (this.dots[top].j !== sw.lastTop || sw.sinceTop >= 3) { this.play(top, 62); sw.lastTop = this.dots[top].j; sw.sinceTop = 0; }
          if (this.dots[bot].j !== sw.lastBot || sw.sinceBot >= 5) { this.play(bot, 44); sw.lastBot = this.dots[bot].j; sw.sinceBot = 0; }
        }
      }
      this.dirty = true;
    }
    let any = false;
    for (const d of this.dots) if (d.lit > 0) { d.lit = Math.max(0, d.lit - dt / 0.9); any = true; }
    if (any) this.dirty = true;
    if (this.dirty) this.draw();
  },

  draw() {
    this.dirty = false;
    const c = this.c, d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, this.cssW, this.cssH);
    c.fillStyle = 'rgba(239,231,224,0.9)';
    c.beginPath();
    for (const dt of this.dots) { if (dt.lit > 0) continue; const x = this.xOf(dt), y = this.padY + dt.y; c.moveTo(x + this.r, y); c.arc(x, y, this.r, 0, Math.PI * 2); }
    c.fill();
    for (const dt of this.dots) {
      if (dt.lit <= 0) continue;
      const x = this.xOf(dt), y = this.padY + dt.y, col = Neon.enabled ? '#00e6e1' : dt.hand ? COL.R : COL.L, a = Math.min(1, dt.lit * 1.4);
      c.globalAlpha = 1 - a; c.fillStyle = 'rgba(239,231,224,0.9)'; c.beginPath(); c.arc(x, y, this.r, 0, Math.PI * 2); c.fill();
      c.globalAlpha = a; c.shadowColor = col; c.shadowBlur = 8 * dt.lit;
      c.fillStyle = col; c.beginPath(); c.arc(x, y, this.r * (1 + 0.35 * dt.lit), 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0;
    }
    c.globalAlpha = 1;
  },

  playable() { return typeof S !== 'undefined' && S.screen !== 'player'; },
};
