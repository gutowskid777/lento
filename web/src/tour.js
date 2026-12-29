// The app doing one thing at a time, for the cover page's tour. It is the real app in demo/app/tour.html, worked by a drawn mouse
// through its own buttons. The page is the clock, as in stage.js: Tour.at is the second of Clair de lune it is at. What the app does
// to time goes back the other way: Tour.rate (its speed), Tour.loop (what it repeats) and Tour.want (where it asked to jump).
window.Tour = (() => {
  const SONG = 'demo-clair-de-lune', st = document.createElement('style'), raf = window.requestAnimationFrame.bind(window), held = []; let shown = true, seq = 0, dead = false, busy = Promise.resolve(), mine = true, own = { t: 0, c: 0 };
  st.textContent = '*{cursor:none!important}.pbar{padding-left:16px!important}#reading{padding-left:17vw!important}#hand{position:fixed;z-index:99;left:0;top:0;width:30px;height:36px;pointer-events:none;opacity:0;transition:opacity .3s;filter:drop-shadow(0 2px 5px #000a)}#hand svg{display:block;width:100%;height:100%;transform-origin:4px 3px;transition:transform .12s}#hand.down svg{transform:scale(.8)}';
  document.head.append(st); Storage.prototype.setItem = () => {}; Element.prototype.setPointerCapture = () => {};   // leaves the demo's settings alone; a drawn mouse cannot be captured
  window.requestAnimationFrame = (f) => (shown ? raf(f) : held.push(f)); Sound.load = () => Promise.resolve();       // draws only while it is seen; the page has the sound
  const hand = document.createElement('div'); hand.id = 'hand'; hand.innerHTML = '<svg viewBox="0 0 22 27"><path d="M3 2v19.4l5-4.6 3.3 7.8 3.9-1.7-3.3-7.6h6.8z" fill="#EFE7E0" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>'; document.body.append(hand);
  const api = { at: 96.4, on: false, ready: false, rate: 1, loop: null, want: null, calm: false, step, show(v) { if (v === shown) return; shown = v; if (v) for (const f of held.splice(0)) raf(f); else { seq++; dead = true; } } };

  const STOP = {}, sec = () => performance.now() / 1000, pos = { x: innerWidth * .6, y: innerHeight * .8 };
  // One script at a time: when the page moves on, the running one stops at its next wait, and only then does the next begin.
  const live = () => !dead, wait = async (ms) => { const end = performance.now() + ms; do { await new Promise((r) => setTimeout(r, Math.min(60, Math.max(0, end - performance.now())))); if (dead) throw STOP; } while (performance.now() < end); }, until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await wait(50); };
  const put = () => { hand.style.transform = `translate(${pos.x - 4}px,${pos.y - 3}px)`; }, box = (q) => (typeof q === 'string' ? $(q) : q).getBoundingClientRect(), mid = (q) => { const r = box(q); return [r.left + r.width / 2, r.top + r.height / 2]; };
  async function glide([x, y], ms = 700, each) { hand.style.opacity = 1; const a = { ...pos }, t0 = sec(); for (;;) { const k = Math.min(1, (sec() - t0) * 1000 / ms), e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; pos.x = a.x + (x - a.x) * e; pos.y = a.y + (y - a.y) * e; put(); each && each(e); if (k === 1) return; await new Promise((r) => raf(r)); if (dead) throw STOP; } }
  const fire = (type, target) => (target || document.elementFromPoint(pos.x, pos.y) || document.body).dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, bubbles: true, cancelable: true }));
  async function press(q, ms) { await glide(mid(q), ms); await wait(120); hand.classList.add('down'); await wait(110); const el = typeof q === 'string' ? $(q) : q; fire('pointerdown', el); el.click(); hand.classList.remove('down'); await wait(120); }
  async function type(q, text, each = 90) { const el = $(q); for (let i = 1; i <= text.length; i++) { el.value = text.slice(0, i); el.dispatchEvent(new Event('input', { bubbles: true })); await wait(each); } }
  const hide = () => { hand.style.opacity = 0; };

  // the app, put back the way a new song finds it
  function tidy() { hide(); hand.classList.remove('down'); if (Colors.open) Colors.close(); $('#exportmenu').hidden = true; $('#linkmsg').textContent = ''; api.loop = null; api.want = null; api.rate = 1; if (P.song) { setLoop(false); setSpeed(100); } if (Sheet.night) Sheet.setNight(false); if (P.song) $('#color-reset').click(); }
  async function song(view) {
    mine = true; if (window.Edit?.on) await Edit.stop(); if (!live()) throw STOP;
    if (S.screen !== 'player' || Sheet.raw?.id !== SONG) { Sheet.want = view; await openSong(SONG); if (!live()) throw STOP; P.seek(api.at); P.play(); } else { if (Sheet.mode !== view) Sheet.pick(view); if (!P.playing) P.play(); }
    if (view !== 'falls') await until(() => Sheet.systems.length && !Sheet.busy && Sheet.drawnAt === Sheet.scale()); api.want = null;
  }
  const drag = async (to, ms = 1300) => { const r = box('#speed'), x = (p) => r.left + 5.5 + (p - 25) / 175 * (r.width - 11), from = P.speed * 100; await glide([x(from), r.top + r.height / 2], 600); hand.classList.add('down'); await wait(150); await glide([x(to), r.top + r.height / 2 + 1], ms, (e) => { const p = Math.round((from + (to - from) * e) / 5) * 5; if (Math.abs(p - P.speed * 100) > 1) setSpeed(p); }); setSpeed(to); hand.classList.remove('down'); };

  const STEPS = {
    async start() {
      const link = $('#link'); link.value = ''; link.dispatchEvent(new Event('input', { bubbles: true })); if (S.screen !== 'home') go('home'); P.pause(true); await wait(900);
      for (;;) { await glide([box('#link').left + 60, mid('#link')[1]], 800); await press('#link', 100); await wait(300); link.value = 'youtube.com/watch?v=ZD3OjQE6oCI'; link.dispatchEvent(new Event('input', { bubbles: true })); await wait(1100); await glide(mid('#go'), 900); if (api.calm) return; await wait(3600); link.value = ''; link.dispatchEvent(new Event('input', { bubbles: true })); hide(); await wait(1200); }
    },
    async page() {
      for (;;) {
        Import.screen([{ name: 'gymnopedie.pdf' }]); P.pause(true); await Import.paint({ blob: await page, w: 1000 }); if (!live()) throw STOP; const say = (a, b, h) => { $('#rd-say').textContent = a; $('#rd-count').textContent = b; $('#rd-light').style.height = h + '%'; };
        say('Finding the staves on page 1', '', 12); await wait(1100); for (let i = 1; i <= 5; i++) { say('Reading page 1', `line ${i} of 5`, 25 + i * 15); await wait(720); } await wait(350);
        mine = false; own = { t: 0, c: sec() }; Import.open({ ...(await read), id: 'gymnopedie' }, 'hybrid'); P.seek(0); if (!api.on) P.play(); await until(() => Sheet.systems.length && !Sheet.busy); own = { t: 0, c: sec() }; if (api.calm) return; await wait(11000);
      }
    },
    async speed() { await song('falls'); await wait(700); for (;;) { await drag(50); if (api.calm) return; await wait(3600); await drag(200, 1700); await wait(2400); await press('#tempov', 700); $('#tempov').focus(); await type('#tempov', '60', 240); await wait(200); $('#tempov').blur(); await wait(3600); } },
    async loop() {
      await song('hybrid'); await wait(900);
      for (;;) {
        const lines = Sheet.systems, tick = Sheet.song.warp.tick(P.now()), sp = Sheet.score.play().spans, k = Math.max(0, sp.findIndex((s) => s.t + s.len > tick)), line = lines.find((l) => sp[k].bar >= l.from && sp[k].bar < l.to), last = Math.min(line.to - 1, Math.max(sp[k].bar + 1, line.from + 2)), a = Math.max(line.from, last - 1), g = line.geo?.bars, r = line.el.getBoundingClientRect();
        if (!g) { await wait(400); continue; } const y = r.top + r.height * .5; await glide([r.left + g[a - line.from].l + 26, y], 800); hand.classList.add('down'); fire('pointerdown', $('#roll')); await wait(160); const end = r.left + g[last - line.from].r - 24, x0 = pos.x; await glide([end, y + 4], 1300, () => { if (pos.x > x0 + 9) fire('pointermove', $('#roll')); }); fire('pointerup', $('#roll')); hand.classList.remove('down');
        api.loop = P.loop.on ? { a: P.loop.a, b: P.loop.b } : null; await wait(500); await glide([pos.x + 40, innerHeight * .72], 700); await wait(400); hide(); if (api.calm) return; await wait(14000); setLoop(false); api.loop = null; await wait(2500);
      }
    },
    async colors() {
      await song('hybrid'); await wait(600); await press('#settings', 800); await wait(700);
      for (;;) { await press('#color-modes [data-mode=hands]', 600); await wait(2300); await press('#color-modes [data-mode=gradient]', 500); if (api.calm) return; await wait(2600); const sets = [...document.querySelectorAll('.color-presets button')]; for (const i of [2, 5]) if (sets[i]) { await press(sets[i], 500); await wait(1900); } const n = $('#night'); if (n) { n.scrollIntoView({ block: 'center', behavior: 'smooth' }); await wait(600); await press(n, 600); await wait(2600); await press(n, 300); await wait(900); } $('#color-modes').scrollIntoView({ block: 'center', behavior: 'smooth' }); await wait(500); await press('#color-modes [data-mode=single]', 600); await wait(1500); }
    },
    async edit() {
      await song('sheet'); let n = null, wrong = 0; const line = Sheet.systems.find((l) => l.to > 0 && Sheet.score.bars[l.from].notes.length && Sheet.song.warp.sec(Sheet.score.play().spans[l.from].t) >= P.now() - 1) || Sheet.systems[2];
      try {
        await Edit.start(); if (!live()) throw STOP; Edit.list = []; n = Sheet.score.bars[line.from + 1].notes.filter((x) => !x.rest && !x.grace && !x.chord && x.staff === 1 && x.p > 60).sort((a, b) => b.p - a.p)[0]; const id = n.id, was = { ...n.pitch }, find = Edit.find; Edit.find = function () { this.list = []; };   // the questions are another story
        try {
          for (;;) {
            Sheet.score.shift(id, { steps: -3 }); wrong = 3; Edit.sel = null; Edit.refresh(); await wait(900); Sheet.reveal(line.from + 1); await wait(1000); const at = () => { const l = Sheet.systems.find((q) => line.from + 1 >= q.from && line.from + 1 < q.to), h = l?.geo?.notes.get(id), r = l?.el.getBoundingClientRect(); return h && [r.left + h.x + h.w / 2, r.top + h.y + h.h / 2]; };
            await until(at); await glide(at(), 900); hand.classList.add('down'); await wait(140); Edit.sel = id; Edit.focusBar = line.from + 1; Edit.show(); hand.classList.remove('down'); await wait(700);
            for (let i = 0; i < 3; i++) { await press('#ed-pitch [data-do=up]', i ? 60 : 800); wrong--; Sheet.reveal(line.from + 1); await wait(620); } Sheet.score.setPitch(id, was); Edit.refresh(); wrong = 0; await wait(300); await glide([pos.x + 150, pos.y - 70], 700); if (api.calm) return; await wait(4200); hide();
          }
        } finally { Edit.find = find; if (wrong && Sheet.raw?.id === SONG) { Sheet.score.setPitch(id, was); Sheet.changed(); } }
      } finally { if (Edit.on && S.screen === 'player') Edit.stop(); }
    },
    async take() { await song('sheet'); await wait(700); for (;;) { await press('#export', 800); await wait(500); for (const x of ['pdf', 'xml', 'played', 'pdf']) { const el = $(`#exportmenu [data-x=${x}]`); document.querySelectorAll('#exportmenu button').forEach((b) => { b.style.background = b === el ? 'var(--ink-12, #ffffff1c)' : ''; }); await glide([box(el).left + 90, mid(el)[1]], 550); if (api.calm) return; await wait(1500); } document.querySelectorAll('#exportmenu button').forEach((b) => { b.style.background = ''; }); $('#exportmenu').hidden = true; hide(); await wait(1800); } },
  };
  async function step(name) { const me = ++seq; dead = true; await busy; if (me !== seq) return; dead = false; tidy(); busy = STEPS[name]().catch((e) => { if (e !== STOP) console.warn('Lento tour:', name, e && e.message); }); }

  const page = fetch('demo/tour/gymnopedie.webp').then((r) => r.blob()), read = fetch('demo/tour/gymnopedie.json').then((r) => r.json());
  (async () => {
    while (!window.__lento || !window.Sheet || !window.Import || !window.Edit) await new Promise((r) => setTimeout(r, 30));
    const sounds = ui.soundState.bind(ui); ui.soundState = () => { if (mine) P.audioOk = true; sounds(); if (mine) Seg.set($('#soundseg'), 'recording', true); };   // what you hear is the recording, played by the page
    const song = window.lento.song; window.lento.song = async (id) => ({ ...(await song(id)), audio: null, audioUrl: null }); window.lento.saveScore = async () => true;
    P.clockKind = () => 'p'; P.now = () => (mine ? api.at : P.playing ? own.t + sec() - own.c : own.t); const seek = P.seek.bind(P), speed = P.setSpeed.bind(P), over = P.update.bind(P); P.seek = (t) => { seek(t); if (mine) api.want = t; else own = { t, c: sec() }; }; P.setSpeed = (s) => { speed(s); api.rate = s; }; P.update = () => { if (!mine || !P.loop.on) over(); };   // the page turns the loop around
    setTimeout(() => { layoutAll(); api.ready = true; }, 500);
  })();
  return api;
})();
