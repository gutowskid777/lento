// The whole app, playing along with the page it sits in (cover-piano, "Play with it first"). Like stage.js: the page is the clock and
// sets Live.at, but here the app keeps its own bars and buttons. The first time it is seen it goes from a pasted link to a playing song
// through its own screens, faster than it really takes: only the engine is stood in for, by the notes it wrote for this recording.
// web/build.mjs --piano puts it in live.html.
window.Live = (() => {
  const raf = window.requestAnimationFrame.bind(window), held = [], ID = 'demo-clair-de-lune', wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f) => { for (let i = 0; i < 160 && !f(); i++) await wait(50); }; let shown = true, begun = false;
  Storage.prototype.setItem = () => {}; window.requestAnimationFrame = (f) => (shown ? raf(f) : held.push(f)); Sound.load = () => Promise.resolve();
  const api = { at: 0, ready: false, playing: false, show(v) { if (v === shown) return; shown = v; if (v) for (const f of held.splice(0)) raf(f); }, seek(t) { api.at = t; if (P.song && api.playing) P.seek(t); }, run };
  async function player() { P.audioOk = true; ui.soundState(); const paper = $('#sheet'); paper.style.opacity = 0; if (Sheet.mode !== 'hybrid') Sheet.pick('hybrid'); layoutAll(); if (!P.playing) P.play(); P.seek(api.at); await until(() => Sheet.systems.length && !Sheet.busy); layoutAll(); P.seek(api.at); paper.style.transition = 'opacity .35s'; paper.style.opacity = 1; api.playing = true; }
  async function run(quick) {
    if (begun) return; begun = true; const raw = await window.lento.song(ID); if (quick) { await openSong(ID); return player(); }
    const link = $('#link'), url = 'youtube.com/watch?v=ZD3OjQE6oCI', notes = [...raw.notes].sort((a, b) => a.s - b.s); await wait(500);
    for (let i = 1; i <= url.length; i++) { link.value = url.slice(0, i); link.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: url[i - 1] })); await wait(26); } await wait(650);
    LentoEngine.make = async (_, { onStep }) => {
      onStep('audio', { pct: 12 }); for (const pct of [38, 71, 100]) { await wait(230); onStep('audio', { pct }); } onStep('listening'); await wait(250);
      onStep('heard', { duration: raw.duration, title: raw.title, artist: raw.artist, env: null }); await wait(500); const of = 26, part = raw.duration / of; for (let k = 0; k < of; k++) { onStep('writing', { seg: k + 1, of, notes: notes.filter((n) => n.s >= k * part && (n.s < (k + 1) * part || k === of - 1)) }); await wait(150); }
      await wait(500); return raw;
    };
    startJob('https://www.' + url, false, '#00e6e1'); await until(() => S.screen === 'player'); await wait(1300); await player();
  }
  (async () => {
    while (!window.__lento || !window.Sheet) await wait(30);
    const song = window.lento.song; window.lento.song = async (id) => ({ ...(await song(id)), audio: null, audioUrl: null });   // the page plays the recording
    P.clockKind = () => 'p'; P.now = () => api.at; if (new URLSearchParams(location.search).has('player')) await run(true); await wait(300); api.ready = true;
  })();
  return api;
})();
