// The page: one clock, the sound, and the controls. The piano itself is scene.js (computers) or films of it (phones).
export const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k, ease = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); };
export const LOOP = [96.4, 139.4], END = 302.8, Q = new URLSearchParams(location.search), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = matchMedia('(max-width: 860px), (max-aspect-ratio: 1/1)'), APP = 'demo/app/', rec = $('#rec'), play = $('#play'), play2 = $('#play2');
narrow.addEventListener('change', () => location.reload());

// T is the second of the song everything on the page is at. where is the section on screen; rate and loop only count in practice, notes only in proof.
export const S = { T: +(Q.get('t') || 101.5), on: false, still: calm || Q.has('hold'), where: 'hero', rate: 1, loop: null, notes: false, seek: () => {}, draw: () => {}, song: null };
export const song = () => (S.loading ||= fetch(APP + 'demo/clair-de-lune.json').then((r) => r.json()).then((d) => (S.song = ringing(d))));

// ---------- the recording is the clock while it plays; without it the passage from LOOP goes round silently ----------
let fade = 0, seen = -1;
const label = () => { play.setAttribute('aria-pressed', S.on); play.querySelector('span').textContent = play2.querySelector('b').textContent = S.on ? 'Pause' : 'Play with sound'; play2.setAttribute('aria-pressed', S.on); seen = -1; };
function halt() { S.on = false; label(); clearInterval(fade); fade = setInterval(() => { rec.volume = Math.max(0, rec.volume - .08); if (!rec.volume) { clearInterval(fade); rec.pause(); } }, 40); if (rec.volume !== 0 && /iPhone|iPad/.test(navigator.userAgent)) rec.pause(); }
export async function go() { clearInterval(fade); S.on = true; S.still = false; play.classList.add('used'); label(); try { rec.volume = 1; rec.preservesPitch = true; rec.currentTime = S.T; await rec.play(); } catch (e) { if (e.name !== 'AbortError') { halt(); S.still = true; } } }
play2.onclick = play.onclick = () => { if (S.on) { S.still = true; halt(); } else go(); };
for (const e of ['pointerenter', 'focus', 'touchstart']) for (const b of [play, play2, $('.deck')]) b.addEventListener(e, () => { rec.preload = 'auto'; }, { passive: true });
export function jump(t) { S.T = t; S.seek(t); if (S.on) rec.currentTime = t; }
function clock(dt) {
  if (Q.has('film')) { S.T += dt; return; }                                       // dev/film.mjs
  const here = S.where === 'practice', r = here ? S.rate : 1, l = here ? S.loop : null; if (rec.playbackRate !== r) rec.playbackRate = r;
  if (l && (S.T >= l.b || S.T < l.a - .6)) jump(l.a);
  if (S.on) { const slip = rec.currentTime - S.T; if (rec.ended || S.T >= END) { halt(); jump(LOOP[0]); } else if (Math.abs(slip) > 1.2) jump(rec.currentTime); else S.T += dt * r * clamp(1 + 2.5 * slip, .35, 1.65); }
  else if (!S.still) { S.T += Math.min(dt, .05) * r; if (!l && S.T > LOOP[1] && S.T < LOOP[1] + 1) jump(LOOP[0]); }
}
let before = performance.now();
const keys = $$('.key, #strip, #loop'); function clear() { if (scrollY === seen) return; seen = scrollY; const p = play.getBoundingClientRect(), n = 20; play.classList.toggle('away', play.classList.contains('small') && keys.some((k) => { const r = k.getBoundingClientRect(); return r.width && r.left < p.right + n && r.right > p.left - n && r.top < p.bottom + n && r.bottom > p.top - n; }) || (narrow.matches && play2.getBoundingClientRect().bottom > 0) || (!play.classList.contains('used') && (narrow.matches || ['asks', 'end'].includes(S.where) && scrollY > innerHeight))); }
for (const a of $$('[data-song]')) a.addEventListener('click', () => { a.href = 'demo/?song=' + Math.round(S.T); });
function frame(now) { requestAnimationFrame(frame); const dt = Math.max(0, now - before) / 1000; before = now; clock(dt); listen(); strip(); clear(); S.draw(Math.min(dt, .05), now / 1000); }

// ---------- a sampled grand (the app's) that plays the notes Lento heard. The recording stays the clock; only its sound goes ----------
function ringing(d) {                                                            // how long each note rings with the pedal down: the app's own rule (ui/core.js, prepSong)
  const downs = []; let on = null; for (const e of d.pedal) { if (e.v >= 64 && on === null) on = e.t; else if (e.v < 64 && on !== null) { downs.push([on, e.t]); on = null; } } if (on !== null) downs.push([on, d.song.duration]);
  const notes = d.notes.map((n) => ({ ...n })).sort((a, b) => a.e - b.e); let i = 0; for (const n of notes) { while (i < downs.length && downs[i][1] <= n.e) i++; const p = downs[i]; n.rel = p && n.e >= p[0] - .09 && n.e < p[1] ? Math.min(p[1], n.e + 6) : n.e; } return notes.sort((a, b) => a.s - b.s);
}
let ctx = null, getting = null; export let grand = null;
export function sampler() { ctx ||= new AudioContext(); ctx.resume(); return getting ||= (async () => { await new Promise((ok, no) => { const s = document.createElement('script'); s.src = APP + 'lento-piano.js'; s.onload = ok; s.onerror = no; document.head.append(s); }); await window.LentoPiano.load(APP + 'assets/piano/', ctx); return grand = window.LentoPiano; })(); }
const sw = $$('.switch button'); let from = 0, was = 0, sounding = [];
const choose = (notes) => { S.notes = notes; sw.forEach((b) => b.setAttribute('aria-checked', (b.dataset.v === 'notes') === notes)); if (notes) { song(); $('.switch').classList.toggle('wait', !grand); sampler().then(() => $('.switch').classList.remove('wait')); } if (!S.on) go(); };
sw.forEach((b) => { b.onclick = () => choose(b.dataset.v === 'notes'); b.onpointerenter = () => { rec.preload = 'auto'; }; });
function listen() {
  const mine = S.on && S.notes && grand && S.song; if (S.on) { const v = mine ? 0 : 1; rec.volume = Math.abs(v - rec.volume) < .06 ? v : rec.volume + Math.sign(v - rec.volume) * .05; rec.muted = !!mine && rec.volume === 0; } else if (rec.muted) rec.muted = false;
  if (!mine) { for (const n of sounding) grand.noteOff(n.p); sounding = []; from = 0; return; }
  const T = S.T; if (!from || Math.abs(T - was) > .4) { from = T; for (const n of sounding) grand.noteOff(n.p); sounding = []; } was = T;
  sounding = sounding.filter((n) => { if (n.rel > T) return true; grand.noteOff(n.p); return false; }); const now = ctx.currentTime, to = T + .06;
  for (const n of S.song) { if (n.s >= to) break; if (n.s < from) continue; sounding = sounding.filter((q) => q.p !== n.p); grand.noteOn(n.p, n.v, now + Math.max(0, n.s - T) / rec.playbackRate); sounding.push(n); } from = Math.max(from, to);
}

// ---------- practice: speed, and a stretch of the song that repeats ----------
const speeds = $$('.speeds button'), hear = () => { if (!S.on) go(); }; speeds.forEach((b) => { b.onclick = () => { hear(); S.rate = +b.dataset.r; speeds.forEach((o) => o.setAttribute('aria-checked', o === b)); }; });
for (const set of [sw, speeds]) set.forEach((b, i) => { b.onkeydown = (e) => { const n = set[i + ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key] || 0)]; if (n && n !== b) { e.preventDefault(); n.focus(); n.click(); } }; });
const btn = $('#loop'), box = $('#strip'), band = $('#band'), cv = box.querySelector('canvas'), c2 = cv.getContext('2d'); let w = [...LOOP], drag = null;
const X = (t) => (t - w[0]) / (w[1] - w[0]), show = () => { const l = S.loop; band.hidden = !l; if (l) { band.style.left = clamp(X(l.a), 0, 1) * 100 + '%'; band.style.width = (clamp(X(l.b), 0, 1) - clamp(X(l.a), 0, 1)) * 100 + '%'; } btn.setAttribute('aria-pressed', !!l); };
btn.onclick = () => { hear(); S.loop = S.loop ? null : { a: Math.max(w[0], Math.min(S.T - 1.2, w[1] - 8)), b: Math.min(w[1], Math.max(w[0] + 8, S.T - 1.2 + 8)) }; show(); };
const at = (e) => { const r = box.getBoundingClientRect(); return w[0] + clamp((e.clientX - r.left) / r.width, 0, 1) * (w[1] - w[0]); };
box.onpointerdown = (e) => { e.preventDefault(); box.setPointerCapture(e.pointerId); const t = at(e), h = e.target.dataset?.h, l = S.loop; drag = h ? { h } : l && t > l.a && t < l.b ? { h: 'm', t, l: { ...l } } : { h: 'n', t }; };
box.onpointermove = (e) => { if (!drag) return; const t = at(e), l = S.loop; if (drag.h === 'n') { if (Math.abs(t - drag.t) > .8) S.loop = { a: Math.min(t, drag.t), b: Math.max(t, drag.t) }; } else if (drag.h === 'm') { const d = clamp(t - drag.t, w[0] - drag.l.a, w[1] - drag.l.b); S.loop = { a: drag.l.a + d, b: drag.l.b + d }; } else if (drag.h === 'a') S.loop = { ...l, a: Math.min(t, l.b - 1) }; else S.loop = { ...l, b: Math.max(t, l.a + 1) }; show(); };
box.onpointerup = box.onpointercancel = (e) => { if (drag) hear(); if (drag && drag.h === 'n' && !(S.loop && Math.abs(at(e) - drag.t) > .8)) jump(drag.t); drag = null; };
function strip() {
  if (S.where !== 'practice' || !S.song) return; const T = S.T; if (T < w[0] - .5 || T > w[1] + .5) { const n = Math.floor((T - LOOP[0]) / 43); w = [LOOP[0] + n * 43, LOOP[0] + (n + 1) * 43]; S.loop = null; show(); }
  const k = Math.min(2, devicePixelRatio || 1), W = box.clientWidth, H = box.clientHeight; if (cv.width !== Math.round(W * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); } c2.setTransform(k, 0, 0, k, 0, 0); c2.clearRect(0, 0, W, H);
  for (const n of S.song) { if (n.e < w[0]) continue; if (n.s > w[1]) break; const x = X(n.s) * W, l = Math.max(2, Math.min(X(n.e), 1) * W - x), y = H - 9 - (n.p - 34) / 62 * (H - 18); c2.fillStyle = n.s <= T && n.e > T ? '#a5fffc' : n.s < T ? '#00e6e1' : '#8d867b'; c2.fillRect(x, y - 1.2, l, 2.4); }
  c2.fillStyle = '#fff'; c2.fillRect(X(T) * W - .75, 5, 1.5, H - 10);
}

// ---------- a phone can't run a Mac app, so its button sends the page over ----------
const ua = navigator.userAgent, phone = /iPhone|iPad|Android|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
if (phone) document.documentElement.classList.add('phone');
if (phone) for (const a of $$('[data-download]')) { const b = document.createElement('button'); b.className = a.className; b.textContent = 'Send this to your Mac'; b.type = 'button'; b.onclick = async () => { const url = location.origin + location.pathname; try { if (navigator.share) await navigator.share({ title: 'Lento', url }); else { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } } catch { /* closed the sheet */ } }; a.replaceWith(b); }

// ---------- phones: the same piano, filmed. The films follow the clock, so they stay with the sound ----------
function films() {
  const all = $$('[data-film]').map((el) => ({ el, name: el.dataset.film, near: false, clip: null, rest: null })), OFF = 95.9;
  const reel = (f, file) => { const v = document.createElement('video'); v.muted = v.playsInline = true; v.preload = 'auto'; v.src = `film/${file}.mp4`; v.onplaying = () => { v.style.opacity = 1; }; f.el.append(v); return v; };
  const io = new IntersectionObserver((es) => { for (const e of es) all.find((f) => f.el === e.target).near = e.isIntersecting; }, { rootMargin: '25% 0px' }); all.forEach((f) => io.observe(f.el));
  const write = document.createElement('video'); write.muted = write.loop = write.playsInline = true; write.preload = 'none'; write.src = 'film/write.mp4'; $('#try .app').append(write); new IntersectionObserver((es) => { if (es[0].isIntersecting && !calm) write.play().catch(() => {}); else write.pause(); }, { rootMargin: '10% 0px' }).observe(write);
  const secs = $$('main > section[id]'); song();
  S.draw = () => {
    const mid = innerHeight * .55; for (const s of secs) { const r = s.getBoundingClientRect(); if (r.top <= mid && r.bottom > mid) S.where = s.id; } play.classList.toggle('small', scrollY > innerHeight * .4);
    const T = S.T, first = T >= OFF && T < LOOP[1] + 1, r = S.where === 'practice' ? S.rate : 1;
    for (const f of all) { const rest = !first && f.name === 'hero' && T > 138, v = !f.near || (S.still && !f.clip) ? null : rest ? (f.rest ||= reel(f, 'hero-rest')) : (f.clip ||= reel(f, f.name)); for (const o of [f.clip, f.rest]) if (o && o !== v) { o.pause(); if (v) o.style.opacity = 0; }
      if (!v) continue; const want = rest ? T - 138 : (((T - OFF) % 44) + 44) % 44, off = want - v.currentTime; if (S.still) { v.pause(); continue; } if (Math.abs(off) > .3 && v.readyState > 1 && !v.seeking) v.currentTime = want; else v.playbackRate = r * clamp(1 + off, .8, 1.25); if (v.paused) v.play().catch(() => {}); }
  };
}

label(); requestAnimationFrame(frame);
if (narrow.matches && !Q.has('shoot')) films();
else import('./scene.js').then((m) => m.start()).catch((e) => { console.error(e); const d = document.documentElement, low = $('#try'); d.classList.add('flat'); S.draw = () => { const mid = innerHeight * .55; d.classList.toggle('low', low.getBoundingClientRect().top < mid); for (const s of $$('main > section[id]')) { const r = s.getBoundingClientRect(); s.style.setProperty('--o', 1); if (r.top <= mid && r.bottom > mid) S.where = s.id; } }; song(); });   // no 3D here: the still picture stays and everything else works
