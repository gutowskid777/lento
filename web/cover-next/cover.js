'use strict';
/* One clock for the whole page. The visualizer at the top is the app itself (demo/app/stage.html), the three views are films of the
   app, and all of them show the same moment of Clair de lune. They play silently until somebody asks for the sound; then the
   recording is the clock, and it plays to the end of the song however the page is scrolled. */
(() => {
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const LOOP = [96.4, 139.4], END = 302.8;                                    // the passage that plays silently, in seconds of the song; where the last note has died away
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, ua = navigator.userAgent, phone = /iPhone|iPad|Android|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), mac = /Macintosh/.test(ua) && !phone;
  const play = $('#play'), rec = $('#rec'), stage = $('#stage'); let T = LOOP[0], on = false, still = calm, fade = 0, stageSeen = true, viewsSeen = false;

  // ---------- the app at the top: live on a computer, a film of it on a phone ----------
  let live = null; const load = () => $$('.film video:first-child').forEach((v) => { v.preload = 'auto'; }); setTimeout(load, phone ? 0 : 5000);   // the live one first, then the films
  if (phone) stage.append($('.film').cloneNode(true));
  else { const f = document.createElement('iframe'); f.src = 'demo/app/stage.html'; f.tabIndex = -1; f.title = 'Lento’s visualizer'; stage.append(f); const wait = setInterval(() => { const s = f.contentWindow && f.contentWindow.Stage; if (!s) return; if (!live) { live = s; s.seek(T); } if (s.ready) { clearInterval(wait); stage.classList.add('ready'); load(); s.show(stageSeen); wake(); } }, 60); }

  // ---------- the bottom: the app's keyboard of light, which plays along and answers the mouse ----------
  let end = null, endSeen = false; const last = $('#download'), foot = $('#end');
  if (phone) { const i = new Image(); i.src = 'end.webp'; i.alt = ''; i.onload = () => foot.classList.add('ready'); foot.append(i); }
  else {
    new IntersectionObserver((es, o) => { if (!es[0].isIntersecting) return; o.disconnect(); const f = document.createElement('iframe'); f.src = 'demo/app/end.html'; f.tabIndex = -1; f.title = 'Lento’s keyboard'; foot.append(f);
      const wait = setInterval(() => { const e = f.contentWindow && f.contentWindow.End; if (!e || !e.ready) { if (e && e.ready === null) { clearInterval(wait); f.remove(); } return; } clearInterval(wait); end = e; e.at = T; e.show(endSeen); foot.classList.add('ready'); }, 80); }, { rootMargin: '120% 0px' }).observe(last);
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerleave']) last.addEventListener(type, (e) => { if (!end || e.pointerType === 'touch') return; const r = foot.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, on = y > end.top() && y < r.height && !e.target.closest('a, button'); last.classList.toggle('keys', on); if (type === 'pointerdown' && !on) return; if (on && type === 'pointerdown') e.preventDefault(); end.mouse(type, e, x, y); });
  }

  // ---------- the tour: the app itself, doing one thing for each stretch of scrolling. On a small screen, a picture of each instead ----------
  const tourEl = $('#tour'), steps = $$('#tour .steps li'), stops = $$('#tour .stops button'), narrow = matchMedia('(max-width: 860px)'), pictures = phone || narrow.matches; let tour = null, tourSeen = false, at = -1;
  if (pictures) { tourEl.classList.add('pictures'); steps.forEach((li) => { const i = li.querySelector('img'); i.src = i.dataset.src; }); }
  else {
    tourEl.style.setProperty('--n', steps.length); steps.forEach((li) => li.querySelector('img').remove());
    new IntersectionObserver((es, o) => { if (!es[0].isIntersecting) return; o.disconnect(); const f = document.createElement('iframe'); f.src = 'demo/app/tour.html'; f.tabIndex = -1; f.title = 'Lento'; $('#app').append(f);
      const wait = setInterval(() => { const t = f.contentWindow && f.contentWindow.Tour; if (!t || !t.ready) return; clearInterval(wait); tour = t; t.calm = calm; t.at = T; t.on = on; t.show(tourSeen); $('#app').classList.add('ready'); if (tourSeen && at >= 0) t.step(steps[at].dataset.step); wake(); }, 80); }, { rootMargin: '100% 0px' }).observe(tourEl);
    stops.forEach((b, i) => { b.onclick = () => scrollTo({ top: tourEl.offsetTop + (tourEl.offsetHeight - innerHeight) * (i + .35) / steps.length, behavior: calm ? 'auto' : 'smooth' }); });
  }
  let settle = 0;
  function walk() {
    if (pictures) return; const k = clamp((scrollY - tourEl.offsetTop) / (tourEl.offsetHeight - innerHeight), 0, .9999) * steps.length, i = Math.floor(k); stops.forEach((b, j) => b.style.setProperty('--k', clamp(k - j, 0, 1)));
    if (i === at) return; at = i; steps.forEach((li, j) => li.classList.toggle('now', j === i)); stops.forEach((b, j) => b.setAttribute('aria-current', j === i ? 'step' : 'false')); clearTimeout(settle); if (tour) settle = setTimeout(() => tourSeen && tour.step(steps[at].dataset.step), 160);
  }
  addEventListener('scroll', walk, { passive: true }); addEventListener('resize', walk); walk();

  // ---------- the films: one for the silent passage, one for the rest of the song ----------
  const films = $$('.film').flatMap((el) => { const [a, b] = el.querySelectorAll('video'); return [{ v: a, el, from: 95.9, to: 139.5 }, { v: b, el, from: 138, to: 302.9, late: true }]; });
  function wind() {
    if (!(viewsSeen || (phone && stageSeen))) return;
    if (T > 132 && on) for (const f of films) if (f.late && !f.v.src) { f.v.preload = 'auto'; f.v.src = f.v.dataset.src; }
    for (const f of films) {
      const v = f.v, t = Math.max(0, T - f.from), off = t - v.currentTime, mine = T >= f.from && T < f.to; if (f.late) f.el.classList.toggle('late', T >= 139.3 && (v.readyState > 1 || f.el.classList.contains('late'))); if (v.readyState < 1) continue;
      if (!still && mine) { if (v.paused) v.play().catch(() => {}); if (v.seeking) continue; if (Math.abs(off) > .3) v.currentTime = t; else v.playbackRate = Math.abs(off) < .025 ? 1 : 1 + clamp(off * 1.4, -.1, .1); }
      else { if (!v.paused) v.pause(); if (mine && !v.seeking && Math.abs(off) > .03) v.currentTime = t; } }
  }

  // ---------- the strings: every note runs down its own string and arrives where, and when, it starts to fall in that view ----------
  const strings = (() => {
    const cv = $('#strings'), c = cv.getContext('2d'), base = document.createElement('canvas'), dot = document.createElement('canvas'), LOW = 36, HIGH = 88, WHITE = 31, RUN = .95, LEAD = [3.08, 0, 1.88];   // the keys the films show; seconds to run down; how early each view shows a note
    const step = [0, .5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6], at = (p) => { const k = p - LOW; return (Math.floor(k / 12) * 7 + step[k % 12] + .5) / WHITE; };
    let notes = [], W = 0, H = 0, from = [], to = [], dirty = true;
    fetch('demo/app/demo/clair-de-lune.json').then((r) => r.json()).then((d) => { notes = d.notes.filter((n) => n.p >= LOW && n.p <= HIGH).sort((a, b) => a.s - b.s); dirty = true; wake(); }).catch(() => {});
    dot.width = dot.height = 64; { const d = dot.getContext('2d'), g = d.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(190,255,253,.95)'); g.addColorStop(.25, 'rgba(0,230,225,.5)'); g.addColorStop(1, 'rgba(0,230,225,0)'); d.fillStyle = g; d.fillRect(0, 0, 64, 64); }
    // the string to key position f of view v; a white key's string comes from one source, the next one's from the other
    const ends = (v, f, side) => { const [l, w] = to[v], k = to.length > 1 ? v - 1 : 0; return [from[side] + (k * .3 + (f - .5) * .24) * Math.min(120, W * .1), l + f * w]; };
    const point = (a, b, u) => { const q = 1 - u, y = 3 * q * u * (q * .52 + u * .48) + u * u * u; return [a * (q * q * q + 3 * q * q * u) + b * (3 * q * u * u + u * u * u), y * H]; };
    function measure() {
      const box = cv.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); W = box.width; H = box.height; cv.width = base.width = Math.round(W * k); cv.height = base.height = Math.round(H * k);
      from = $$('#into .src').map((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2 - box.left; }); to = $$('.views .film').map((e) => { const r = e.getBoundingClientRect(); return [r.left - box.left, r.width]; }); if (to[1][0] === to[0][0]) to = [to[0]];
      const b = base.getContext('2d'), g = b.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,230,225,0)'); g.addColorStop(.3, 'rgba(0,230,225,.5)'); g.addColorStop(1, 'rgba(0,230,225,.34)'); b.setTransform(k, 0, 0, k, 0, 0); b.clearRect(0, 0, W, H); b.strokeStyle = g;
      for (const wide of [true, false]) { b.lineWidth = wide ? 5 : 1; b.globalAlpha = wide ? .13 : 1; for (let v = 0; v < to.length; v++) for (let i = 0; i < WHITE; i++) { const [x0, x1] = ends(v, (i + .5) / WHITE, i % 2); b.beginPath(); b.moveTo(x0, 0); b.bezierCurveTo(x0, H * .52, x1, H * .48, x1, H); b.stroke(); } }
      c.setTransform(k, 0, 0, k, 0, 0); c.lineCap = 'round'; c.lineJoin = 'round'; dirty = false;
    }
    addEventListener('resize', () => { dirty = true; wake(); }); document.fonts.ready.then(() => { dirty = true; wake(); });
    return () => {
      if (dirty) measure(); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H); c.drawImage(base, 0, 0, W, H); c.globalCompositeOperation = 'lighter';
      for (let v = 0; v < to.length; v++) {
        const t = T + LEAD[v]; let lo = 0, hi = notes.length; while (lo < hi) { const m = (lo + hi) >> 1; if (notes[m].s < t - .55) lo = m + 1; else hi = m; }
        for (let i = lo; i < notes.length && notes[i].s < t + RUN; i++) {
          const n = notes[i], f = at(n.p), u = 1 - (n.s - t) / RUN, [x0, x1] = ends(v, f, Math.floor(f * WHITE) % 2), force = .55 + .45 * Math.min(1, n.v / 80), a = Math.max(0, u - .34), z = Math.min(1, u);
          if (a < z) { c.beginPath(); for (let s = 0; s <= 12; s++) { const q = point(x0, x1, a + (z - a) * s / 12); s ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } const dim = Math.min(1, u * 4) * force; c.strokeStyle = `rgba(0,230,225,${.2 * dim})`; c.lineWidth = 8; c.stroke(); c.strokeStyle = `rgba(120,255,251,${.95 * dim})`; c.lineWidth = 1.8; c.stroke(); }
          const head = point(x0, x1, z), glow = u < 1 ? .55 * Math.min(1, u * 4) : Math.max(0, 1 - (u - 1) * RUN / .5), r = u < 1 ? 11 : 20; if (glow > 0) { c.globalAlpha = glow * force; c.drawImage(dot, head[0] - r, head[1] - r, r * 2, r * 2); c.globalAlpha = 1; }
        }
      }
    };
  })();

  // ---------- one clock ----------
  let running = false, before = 0;
  const wanted = () => on || (!still && (stageSeen || viewsSeen || endSeen || tourSeen));
  function wake() { if (!running) { running = true; before = performance.now(); requestAnimationFrame(frame); } }
  function jump(t, sound) { T = t; if (live) live.seek(T); if (sound && on) rec.currentTime = t; }
  function frame(now) {
    const dt = Math.max(0, now - before) / 1000; before = now;
    const led = tour && tourSeen, rate = led ? tour.rate : 1; if (on && rec.playbackRate !== rate) rec.playbackRate = rate;      // in the tour, the app says how fast and what to repeat
    if (led) { const l = tour.loop; if (tour.want !== null) { const w = tour.want; tour.want = null; if (Math.abs(w - T) > .05) jump(clamp(w, 0, END - 1), true); } if (l && (T >= l.b || T < l.a - 1)) jump(l.a, true); }
    if (on) { const slip = rec.currentTime - T; if (rec.ended || T >= END) { halt(); jump(LOOP[0]); } else if (Math.abs(slip) > 1.2) jump(rec.currentTime); else T += dt * rate * clamp(1 + 2.5 * slip, .35, 1.65); }   // eases into step with the sound
    else if (!still) { T += Math.min(dt, .05) * rate; if (T > LOOP[1] && T < LOOP[1] + 1) jump(LOOP[0]); }
    if (live) live.at = T; if (end) { end.at = T; end.on = on; } if (tour) { tour.at = T; tour.on = on; } wind(); if (viewsSeen) strings(); play.classList.toggle('small', scrollY > innerHeight * .5);
    if (wanted()) requestAnimationFrame(frame); else { running = false; wind(); }
  }
  const watch = (el, set) => new IntersectionObserver(([e]) => { set(e.isIntersecting); wake(); }, { rootMargin: '10% 0px' }).observe(el);
  watch(stage, (v) => { stageSeen = v; if (live) live.show(v); if (!v && phone) films.forEach((f) => f.v.pause()); }); watch(last, (v) => { endSeen = v; if (end) end.show(v); }); if (!pictures) new IntersectionObserver(([e]) => { const v = e.isIntersecting; if (v === tourSeen) return; tourSeen = v; if (tour) { tour.show(v); if (v) tour.step(steps[Math.max(0, at)].dataset.step); } wake(); }).observe(tourEl); watch($('#into'), (v) => { viewsSeen = v; if (!v) films.forEach((f) => f.v.pause()); });

  // ---------- the sound ----------
  function label() { play.setAttribute('aria-pressed', on); play.setAttribute('aria-label', on ? 'Pause' : 'Play with sound'); play.querySelector('.lab').textContent = on ? 'Pause' : 'Play with sound'; }
  function halt() { on = false; label(); clearInterval(fade); fade = setInterval(() => { rec.volume = Math.max(0, rec.volume - .08); if (!rec.volume) { clearInterval(fade); rec.pause(); } }, 40); }
  async function go() {
    clearInterval(fade); on = true; still = false; label(); wake();
    try { rec.volume = 1; rec.currentTime = T; await rec.play(); } catch (e) { if (e.name !== 'AbortError') { halt(); still = true; } }
  }
  play.onclick = () => { if (on) { still = true; halt(); wake(); } else go(); };
  for (const e of ['pointerenter', 'focus', 'touchstart']) play.addEventListener(e, () => { rec.preload = 'auto'; }, { passive: true });
  addEventListener('scroll', () => { play.classList.toggle('small', scrollY > innerHeight * .5); }, { passive: true });

  // ---------- who is here ----------
  const needs = $('#needs'), dl = $('#hero [data-download]'), demo = $('#hero [data-demo]'), send = $('#send');
  if (phone) {
    dl.hidden = demo.hidden = true; send.hidden = false; needs.textContent = 'Lento is a free app for M1 Macs and newer.'; document.documentElement.classList.add('phone');
    send.onclick = async () => { const link = location.origin + location.pathname; try { if (navigator.share) await navigator.share({ title: 'Lento', url: link }); else { await navigator.clipboard.writeText(link); send.textContent = 'Link copied'; } } catch { /* closed the sheet */ } };
    const twin = document.createElement('button'); twin.className = 'go'; twin.textContent = 'Send this to your Mac'; twin.onclick = send.onclick; $('.get [data-download]').replaceWith(twin);
  } else if (!mac) { demo.className = 'go'; dl.className = 'try'; dl.querySelector('svg').remove(); dl.before(demo); needs.textContent = 'Free. The app is for M1 Macs and newer; the demo runs in any browser.'; }
  label(); wake();
})();
