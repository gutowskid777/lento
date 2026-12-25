// Reading and writing MIDI files, byte by byte, keeping the file's own beat grid: the tempo map, bars, keys and tracks that
// a plain list of seconds throws away. No DOM.
export function readMidi(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const str = (o, n) => String.fromCharCode(...b.subarray(o, o + n)); let o = 0;
  if (str(0, 4) === 'RIFF') o = 20;
  if (str(o, 4) !== 'MThd') throw new Error('This is not a MIDI file.');
  const tracks = dv.getUint16(o + 10), div = dv.getUint16(o + 12); o += 8 + dv.getUint32(o + 4);
  const smpte = div & 0x8000, tpq = smpte ? 480 : div || 480, evs = [], names = [], text = (d) => new TextDecoder(/[\x80-\xff]/.test(String.fromCharCode(...d)) ? 'utf-8' : 'latin1').decode(d).replace(/\0/g, '').trim();
  let order = 0, lastTick = 0;
  for (let tr = 0; tr < tracks && o + 8 <= b.length; tr++) {
    if (str(o, 4) !== 'MTrk') { o += 8 + dv.getUint32(o + 4); tr--; continue; }
    const end = Math.min(b.length, o + 8 + dv.getUint32(o + 4)); o += 8; let t = 0, run = 0;
    const vlq = () => { let v = 0, c; do { c = b[o++]; v = v * 128 + (c & 127); } while (c & 128 && o < end); return v; };
    while (o < end) {
      t += vlq(); let s = b[o]; if (s & 0x80) o++; else s = run;
      if (s === 0xff) { const type = b[o++], n = vlq(), d = b.subarray(o, o + n); o += n;
        if (type === 0x51 && n >= 3) evs.push({ t, k: 'tempo', us: d[0] << 16 | d[1] << 8 | d[2], order: order++ });
        else if (type === 0x58 && n >= 2) evs.push({ t, k: 'time', v: [d[0], 2 ** d[1]], order: order++ });
        else if (type === 0x59 && n >= 2) evs.push({ t, k: 'key', v: d[0] > 127 ? d[0] - 256 : d[0], minor: d[1] === 1, order: order++ });
        else if (type === 0x03 && n) names[tr] = text(d);
        else if (type === 0x2f) break; continue; }
      if (s === 0xf0 || s === 0xf7) { const n = vlq(); o += n; continue; }
      run = s; const cmd = s >> 4, ch = s & 15, a = b[o++], v = cmd === 0xc || cmd === 0xd ? 0 : b[o++];
      if (cmd === 9 && v > 0) evs.push({ t, k: 'on', p: a, v, ch, tr, order: order++ });
      else if (cmd === 8 || cmd === 9) evs.push({ t, k: 'off', p: a, ch, tr, order: order++ });
      else if (cmd === 0xb && (a === 64 || a === 67 || a === 66)) evs.push({ t, k: 'pedal', cc: a, v, ch, tr, order: order++ });
    }
    lastTick = Math.max(lastTick, t); o = end;
  }
  const rank = { off: 0, tempo: 1, time: 1, key: 1, pedal: 2, on: 3 };
  evs.sort((x, y) => x.t - y.t || rank[x.k] - rank[y.k] || x.order - y.order);
  // seconds from the tempo map
  const fps = smpte ? 256 - (div >> 8) : 0, tempos = []; let us = 500000, sec = 0, at = 0;
  const step = smpte ? 1 / (fps * (div & 255)) : 0;
  const open = new Map(), notes = [], pedal = [], soft = [], times = [], keys = [];
  for (const e of evs) {
    sec += smpte ? (e.t - at) * step : (e.t - at) * us / 1e6 / tpq; at = e.t;
    if (e.k === 'tempo') { us = e.us || 500000; const l = tempos[tempos.length - 1]; if (l && l.t === e.t) { l.bpm = 6e7 / us; } else tempos.push({ t: e.t, sec, bpm: 6e7 / us }); }
    else if (e.k === 'time') { const l = times[times.length - 1]; if (l && l.t === e.t) l.v = e.v; else if (!l || l.v[0] !== e.v[0] || l.v[1] !== e.v[1]) times.push({ t: e.t, v: e.v }); }
    else if (e.k === 'key') { const l = keys[keys.length - 1]; if (l && l.t === e.t) { l.v = e.v; l.minor = e.minor; } else if (!l || l.v !== e.v || l.minor !== e.minor) keys.push({ t: e.t, v: e.v, minor: e.minor }); }
    else if (e.k === 'pedal') (e.cc === 64 ? pedal : e.cc === 67 ? soft : []).push({ t: sec, v: e.v, tick: e.t });
    else if (e.ch !== 9) { const id = e.tr * 4096 + e.ch * 128 + e.p; if (e.k === 'on') { if (!open.has(id)) open.set(id, []); open.get(id).push({ p: e.p, v: e.v, s: sec, st: e.t, ch: e.ch, tr: e.tr }); } else { const q = open.get(id), n = q && q.shift(); if (n) { n.e = sec; n.et = e.t; notes.push(n); } } }
  }
  for (const q of open.values()) for (const n of q) { n.e = sec; n.et = Math.max(n.st + 1, at); notes.push(n); }
  const fine = notes.filter((n) => n.et > n.st).sort((x, y) => x.s - y.s || x.p - y.p);
  return { tpq, notes: fine, pedal, soft, tempos: tempos.length ? tempos : [{ t: 0, sec: 0, bpm: 120 }], times, keys, names, tracks, smpte: !!smpte, drums: evs.some((e) => e.ch === 9) };
}

// notes: [{p, v, st, et, h}] in ticks when tpq is given with tempos; two tracks, right hand then left.
export function writeMidi({ notes, pedal = [], soft = [], tempos = [{ t: 0, bpm: 120 }], times = [], keys = [], tpq = 480, title = '' }) {
  const vlq = (n) => { const out = [n & 127]; while (n >>= 7) out.unshift(n & 127 | 128); return out; };
  const track = (evs) => { evs.sort((a, b) => a.t - b.t || a.r - b.r); const d = []; let at = 0; for (const e of evs) { const t = Math.max(at, Math.round(e.t)); d.push(...vlq(t - at), ...e.b); at = t; } d.push(0, 0xff, 0x2f, 0); return [0x4d, 0x54, 0x72, 0x6b, d.length >>> 24 & 255, d.length >>> 16 & 255, d.length >>> 8 & 255, d.length & 255, ...d]; };
  const meta = (type, bytes) => [0xff, type, ...vlq(bytes.length), ...bytes], utf = (s) => [...new TextEncoder().encode(s)];
  const head = [{ t: 0, r: 0, b: meta(3, utf(title || 'Lento')) }];
  for (const x of tempos) { const us = Math.min(0xffffff, Math.max(1, Math.round(6e7 / x.bpm))); head.push({ t: x.t, r: 1, b: meta(0x51, [us >> 16 & 255, us >> 8 & 255, us & 255]) }); }
  for (const x of times) head.push({ t: x.t, r: 1, b: meta(0x58, [x.v[0], Math.round(Math.log2(x.v[1])), 24, 8]) });
  for (const x of keys) head.push({ t: x.t, r: 1, b: meta(0x59, [x.v & 255, x.minor ? 1 : 0]) });
  const hands = [1, 0].map((h, i) => { const evs = [{ t: 0, r: 0, b: meta(3, utf(h ? 'Right hand' : 'Left hand')) }, { t: 0, r: 0, b: [0xc0 | i, 0] }];
    for (const n of notes) if ((n.h ?? 1) === h) { const v = Math.max(1, Math.min(127, Math.round(n.v))); evs.push({ t: n.st, r: 3, b: [0x90 | i, n.p, v] }, { t: Math.max(Math.round(n.st) + 1, n.et), r: 1, b: [0x80 | i, n.p, 0] }); }
    for (const x of pedal) evs.push({ t: x.t, r: 2, b: [0xb0 | i, 64, Math.max(0, Math.min(127, Math.round(x.v)))] }); for (const x of soft) evs.push({ t: x.t, r: 2, b: [0xb0 | i, 67, Math.max(0, Math.min(127, Math.round(x.v)))] }); return track(evs); });
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, tpq >> 8 & 255, tpq & 255, ...track(head), ...hands[0], ...hands[1]]);
}
