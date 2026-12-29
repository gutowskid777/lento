// The app's own visualizer with nothing around it, for the top of the cover page. The page is the clock: it sets Stage.at to the
// second of the song it is at, and this draws it with the same code the app uses. web/build.mjs puts it in stage.html.
window.Stage = (() => {
  const dpr = +new URLSearchParams(location.search).get('dpr'); if (dpr) Object.defineProperty(window, 'devicePixelRatio', { get: () => dpr });   // a smaller picture for browsers that copy it slowly
  const st = document.createElement('style'), raf = window.requestAnimationFrame.bind(window), held = []; let shown = true;
  st.textContent = 'html,body{background:#000!important}body>*{visibility:hidden!important}#stage{visibility:visible!important}*{cursor:default!important}'; document.head.append(st);
  Storage.prototype.setItem = () => {};                                       // leaves the demo's own settings alone
  window.requestAnimationFrame = (f) => (shown ? (dpr ? raf(() => raf(f)) : raf(f)) : held.push(f));      // draws only while somebody can see it
  preroll = () => {}; Sound.load = () => Promise.resolve();                   // no swarm on the home screen, no piano samples
  const api = { at: 0, ready: false, show(v) { if (v === shown) return; shown = v; if (v) for (const f of held.splice(0)) raf(f); }, seek(t) { api.at = t; if (P.song) P.seek(t); } };
  (async () => {
    while (!window.__lento || !window.Sheet) await new Promise((r) => setTimeout(r, 30));
    const song = window.lento.song; window.lento.song = async (id) => ({ ...(await song(id)), audio: null, audioUrl: null });   // the page plays the recording
    Sheet.laneTop = () => -20; P.clockKind = () => 'p'; P.now = () => api.at;
    await openSong('demo-clair-de-lune'); Sheet.pick('falls'); layoutAll(); P.play(); P.seek(api.at); setTimeout(() => { layoutAll(); P.seek(api.at); api.ready = true; }, 900);
  })();
  return api;
})();
