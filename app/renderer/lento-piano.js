// LentoPiano: a sampled grand piano (Salamander Grand Piano by Alexander Holm, CC-BY 3.0).
// 30 samples a minor third apart; each note plays the nearest sample, re-pitched. Sustain pedal holds releases.
(function () {
  const NAMES = ['A0','C1','Ds1','Fs1','A1','C2','Ds2','Fs2','A2','C3','Ds3','Fs3','A3','C4','Ds4','Fs4','A4','C5','Ds5','Fs5','A5','C6','Ds6','Fs6','A6','C7','Ds7','Fs7','A7','C8'];
  const MIDI = n => { const pc = { C: 0, Ds: 3, Fs: 6, A: 9 }[n.slice(0, -1)]; return 12 * (+n.slice(-1) + 1) + pc; };
  let ctx, out, samples = [], voices = new Map(), pedal = false, held = new Set();

  async function load(base = 'assets/piano/', audioCtx) {
    ctx = audioCtx || new AudioContext();
    out = ctx.createGain(); out.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    out.connect(comp).connect(ctx.destination);
    samples = await Promise.all(NAMES.map(async n => ({ midi: MIDI(n),
      buf: await ctx.decodeAudioData(await (await fetch(base + n + '.mp3')).arrayBuffer()) })));
    return ctx;
  }

  function noteOn(p, vel = 80, when = 0) {
    if (!ctx) return;
    const t = Math.max(ctx.currentTime, when || 0);
    noteOff(p, t, true);
    const s = samples.reduce((a, b) => Math.abs(b.midi - p) < Math.abs(a.midi - p) ? b : a);
    const src = ctx.createBufferSource(); src.buffer = s.buf; src.playbackRate.value = Math.pow(2, (p - s.midi) / 12);
    const g = ctx.createGain(); const v = Math.pow(vel / 127, 1.6) * 0.95 + 0.05;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.004);
    src.connect(g).connect(out); src.start(t);
    voices.set(p, { src, g, v });
  }

  function noteOff(p, when = 0, now = false) {
    const vc = voices.get(p); if (!vc) return;
    if (pedal && !now) { held.add(p); return; }
    const t = Math.max(ctx.currentTime, when || 0), rel = now ? 0.05 : 0.35;
    vc.g.gain.cancelScheduledValues(t); vc.g.gain.setValueAtTime(vc.g.gain.value, t);
    vc.g.gain.exponentialRampToValueAtTime(0.0001, t + rel); vc.src.stop(t + rel + 0.05);
    voices.delete(p);
  }

  function sustain(on, when = 0) {
    pedal = on;
    if (!on) { held.forEach(p => noteOff(p, when)); held.clear(); }
  }

  function allOff() { pedal = false; held.clear(); [...voices.keys()].forEach(p => noteOff(p, 0, true)); }

  window.LentoPiano = { load, noteOn, noteOff, sustain, allOff, get ctx() { return ctx; } };
})();
