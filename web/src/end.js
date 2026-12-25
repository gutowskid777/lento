// The app's home screen with only its keyboard of light left, for the bottom of the cover page. The page is the clock, as in stage.js:
// End.at is the second of the song, End.on whether it sounds. The page passes the mouse on, so the keys answer it and can be played.
window.End = (() => {
  const st = document.createElement('style'), raf = window.requestAnimationFrame.bind(window), held = [], piano = Sound.load.bind(Sound); let shown = true, notes = null, last = 0;
  st.textContent = 'html,body{background:#000!important}body>*{visibility:hidden!important}#swarm{visibility:visible!important}'; document.head.append(st);
  Storage.prototype.setItem = () => {}; window.requestAnimationFrame = (f) => (shown ? raf(f) : held.push(f)); Sound.load = () => Promise.resolve();
  if (swarm) swarm.ground = [0, 0, 0];
  const api = { at: 0, on: false, ready: !swarm ? null : false, show(v) { if (v === shown) return; shown = v; if (v) for (const f of held.splice(0)) raf(f); },
    top: () => view.homeKbTop, mouse(type, e, x, y) { if (y > view.homeKbTop - 60 && !Sound.ready && !Sound.loading) piano(); document.body.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: e.button, buttons: e.buttons, pointerId: e.pointerId, bubbles: true, cancelable: true })); if (type === 'pointerleave') S.mouse.x = -1; } };
  const step = update; update = (dt) => {                                     // the app replays your latest song on these keys; here it is the page's song, at the page's second
    if (notes && S.screen === 'home') { if (api.at < last || api.at - last > 1) last = api.at; PERF.notes = notes; PERF.start = 0; PERF.end = Infinity; PERF.speed = 0; PERF.t = api.at; PERF.last = last; last = api.at; }
    step(dt);
  };
  const soft = strikeNotes; strikeNotes = (N, a, b, hands, amp) => soft(N, a, b, hands, amp && ((n) => (api.on ? .5 : .34) + .4 * Math.min(1, n.v / 90)));
  (async () => { while (!window.__lento) await new Promise((r) => setTimeout(r, 30)); notes = prepSong(await window.lento.song('demo-clair-de-lune')).notes; last = api.at; if (swarm) api.ready = true; })();
  return api;
})();
