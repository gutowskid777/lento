// LentoEngine: the one call every screen uses. make(source) -> song with notes.
// Steps reported to onStep (main's progress events drive them, so they arrive in the order the work happens):
//   'audio'      {pct?}                 getting the audio (YouTube download percent; a local file copies at once)
//   'listening'  {}                     decoding started
//   'heard'      {duration, env, title, artist, url}   decoded: length and the loudness of the whole recording
//   'separating' {sep, of}              song mode only: pulling the piano out of the mix, chunk by chunk
//   'writing'    {seg, of, notes}       each 16 s chunk's new notes as they are written
//   'done'       {id}
(function () {
  const SR = 44100;

  function encodeWav(buf) {
    const ch = Math.min(2, buf.numberOfChannels), len = buf.length;
    const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
    const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
    out.setUint32(24, SR, true); out.setUint32(28, SR * ch * 2, true); out.setUint16(32, ch * 2, true);
    out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, len * ch * 2, true);
    const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
    }
    return out.buffer;
  }

  async function decodeTo44k(bytes) {
    const ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(bytes);
    ctx.close();
    const ch = Math.min(2, decoded.numberOfChannels);
    const off = new OfflineAudioContext(ch, Math.ceil(decoded.duration * SR), SR);
    const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
    return off.startRendering();
  }

  // The loudness of the whole recording in `bins` steps (RMS, normalised to 0..1). Drawn while Lento listens.
  function envelope(buf, bins = 512) {
    const n = buf.length, ch = Math.min(2, buf.numberOfChannels), data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
    const env = new Float32Array(bins), per = n / bins;
    let mx = 0;
    for (let b = 0; b < bins; b++) {
      const a = Math.floor(b * per), z = Math.min(n, Math.floor((b + 1) * per)), step = Math.max(1, Math.floor((z - a) / 2048));
      let s = 0, k = 0;
      for (let i = a; i < z; i += step) { for (let c = 0; c < ch; c++) { const v = data[c][i]; s += v * v; } k += ch; }
      env[b] = Math.sqrt(s / Math.max(1, k)); if (env[b] > mx) mx = env[b];
    }
    for (let b = 0; b < bins; b++) env[b] = mx > 0 ? env[b] / mx : 0;
    return env;
  }

  // One listener for the life of the page; each make() call points it at its own onStep.
  let current = null;
  let listening = false;
  function listen() {
    if (listening) return; listening = true;
    window.lento.onProgress(p => { if (current) current(p.step, p); });
  }

  async function make(source, { mode = 'solo', onStep = () => {} } = {}) {
    listen();
    current = onStep;
    try {
      onStep('audio', {});
      const f = await window.lento.fetch(source);
      onStep('listening', {});
      const bytes = await window.lento.readFile(f.audioPath);
      const buf = await decodeTo44k(bytes);
      onStep('heard', { duration: buf.duration, env: envelope(buf), title: f.title, artist: f.artist, url: f.url });
      const wav = encodeWav(buf);
      // 'separating' (song mode) and 'writing' come from main as the work starts.
      const song = await window.lento.transcribe({ id: f.id, wav, title: f.title, artist: f.artist, url: f.url, mode, duration: buf.duration });
      return await window.lento.song(song.id);
    } finally {
      if (current === onStep) current = null;
    }
  }

  window.LentoEngine = { make, decodeTo44k, envelope };
})();
