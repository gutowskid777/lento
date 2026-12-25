// Lento: pull the piano out of a full song (Demucs htdemucs_6s by Meta, MIT license). Shared by the Mac app
// (separate.js, Electron in Node mode) and the website (a Web Worker). The ONNX file is only the network core;
// the spectrogram (STFT) before it and the inverse after it are done here, mirroring demucs/htdemucs.py
// (_spec, _magnitude, _mask, _ispec) and demucs/apply.py (7.8 s chunks, 25% overlap, triangle cross-fade).
//   separatePiano({ left, right }, { ort, session, onChunk }) -> [pianoLeft, pianoRight]   (Float32Array, 44.1 kHz)

const SR = 44100, NFFT = 4096, HOP = 1024, BINS = 2048;
const SEG = 343980;                    // int(7.8 * 44100), the model's fixed input length
const STRIDE = Math.floor(0.75 * SEG); // overlap 0.25
const LE = Math.ceil(SEG / HOP);       // 336 spectrogram frames per chunk
const PAD = (HOP / 2) * 3;             // 1536
const PIANO = 5;                       // sources: drums, bass, other, vocals, guitar, piano

// ---------- FFT (radix-2, size 4096) ----------
const LOG = 12, rev = new Uint16Array(NFFT), cosT = new Float64Array(NFFT / 2), sinT = new Float64Array(NFFT / 2);
for (let i = 0; i < NFFT; i++) { let r = 0; for (let b = 0; b < LOG; b++) r |= ((i >> b) & 1) << (LOG - 1 - b); rev[i] = r; }
for (let i = 0; i < NFFT / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / NFFT); sinT[i] = Math.sin(2 * Math.PI * i / NFFT); }
function fft(re, im, inverse) {
  for (let i = 0; i < NFFT; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  const s = inverse ? 1 : -1;
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size;
    for (let i = 0; i < NFFT; i += size) for (let k = 0; k < half; k++) {
      const c = cosT[k * step], sn = s * sinT[k * step], a = i + k, b = a + half;
      const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}
const WIN = new Float64Array(NFFT); for (let i = 0; i < NFFT; i++) WIN[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NFFT); // periodic Hann
const NORM = 1 / Math.sqrt(NFFT);

// torch reflect padding (mirror, edge sample not repeated)
function reflectPad(x, left, right) {
  const n = x.length, out = new Float64Array(n + left + right);
  for (let i = 0; i < out.length; i++) {
    let j = i - left;
    while (j < 0 || j >= n) j = j < 0 ? -j : 2 * (n - 1) - j;
    out[i] = x[j];
  }
  return out;
}

// standalone_spec + magnitude(cac) for one stereo chunk -> Float32Array [4][2048][336] (L re, L im, R re, R im)
function spec(chunk) {
  const padded = chunk.map(c => reflectPad(c, PAD, PAD + LE * HOP - SEG));   // 347136
  const centered = padded.map(c => reflectPad(c, NFFT / 2, NFFT / 2));       // torch.stft center=True
  const mag = new Float32Array(4 * BINS * LE);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  for (let t = 0; t < LE; t++) {
    const start = (t + 2) * HOP; // frames 2 .. 2+LE of the full stft
    for (let i = 0; i < NFFT; i++) { re[i] = centered[0][start + i] * WIN[i]; im[i] = centered[1][start + i] * WIN[i]; }
    fft(re, im, false);
    for (let k = 0; k < BINS; k++) { // split the two real channels packed as re + i*im
      const kk = (NFFT - k) % NFFT;
      const lr = (re[k] + re[kk]) / 2, li = (im[k] - im[kk]) / 2;
      const rr = (im[k] + im[kk]) / 2, ri = -(re[k] - re[kk]) / 2;
      const o = k * LE + t;
      mag[0 * BINS * LE + o] = lr * NORM; mag[1 * BINS * LE + o] = li * NORM;
      mag[2 * BINS * LE + o] = rr * NORM; mag[3 * BINS * LE + o] = ri * NORM;
    }
  }
  return mag;
}

// standalone_ispec for the piano source: x is the model's [6][4][2048][336] output -> two channels of SEG samples
function ispecPiano(x) {
  const frames = LE + 4, total = NFFT + HOP * (frames - 1);       // OLA length before trimming
  const y = [new Float64Array(total), new Float64Array(total)], env = new Float64Array(total);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  const base = PIANO * 4 * BINS * LE;
  for (let f = 0; f < frames; f++) {
    const t = f - 2; // two zero frames padded on each side
    re.fill(0); im.fill(0);
    if (t >= 0 && t < LE) {
      for (let k = 0; k < BINS; k++) { // bin 2048 (Nyquist) is the zero row padded back on
        const o = k * LE + t;
        const lr = x[base + o], li = x[base + BINS * LE + o], rr = x[base + 2 * BINS * LE + o], ri = x[base + 3 * BINS * LE + o];
        // Z = L + i*R, with each of L and R Hermitian
        // the inverse real FFT ignores the imaginary part of the DC bin, so drop it there
        if (k === 0) { re[0] = lr; im[0] = rr; continue; }
        re[k] = lr - ri; im[k] = li + rr;
        const kk = NFFT - k; re[kk] = lr + ri; im[kk] = -li + rr;
      }
    }
    fft(re, im, true);
    const off = f * HOP;
    for (let i = 0; i < NFFT; i++) {
      const w = WIN[i];
      y[0][off + i] += (re[i] / NFFT) * w / NORM; y[1][off + i] += (im[i] / NFFT) * w / NORM;
      env[off + i] += w * w;
    }
  }
  const out = [new Float32Array(SEG), new Float32Array(SEG)];
  for (let i = 0; i < SEG; i++) {
    const j = NFFT / 2 + PAD + i, e = env[j] > 1e-11 ? env[j] : 1;
    out[0][i] = y[0][j] / e; out[1][i] = y[1][j] / e;
  }
  return out;
}

export async function separatePiano({ left, right }, { ort, session, onChunk = () => {} }) {
  const L = left, R = right || left, n = L.length;
  // normalize by the mono reference, like demucs.separate
  let mean = 0; for (let i = 0; i < n; i++) mean += (L[i] + R[i]) / 2; mean /= n;
  let v = 0; for (let i = 0; i < n; i++) { const d = (L[i] + R[i]) / 2 - mean; v += d * d; }
  const std = Math.sqrt(v / Math.max(1, n - 1)) || 1;
  const wav = [L, R].map(c => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = (c[i] - mean) / std; return o; });

  const weight = new Float32Array(SEG);
  for (let i = 0; i < SEG; i++) weight[i] = i < SEG / 2 ? (i + 1) : (SEG - i);
  const wmax = Math.max(...[weight[Math.floor(SEG / 2) - 1], weight[Math.floor(SEG / 2)]]);
  for (let i = 0; i < SEG; i++) weight[i] /= wmax;

  const out = [new Float32Array(n), new Float32Array(n)], sumW = new Float32Array(n);
  const offsets = []; for (let o = 0; o < n; o += STRIDE) offsets.push(o);
  for (let ci = 0; ci < offsets.length; ci++) {
    const offset = offsets[ci], len = Math.min(SEG, n - offset);
    const delta = SEG - len, start = offset - Math.floor(delta / 2);
    const chunk = [new Float64Array(SEG), new Float64Array(SEG)];
    for (let i = 0; i < SEG; i++) { const j = start + i; if (j >= 0 && j < n) { chunk[0][i] = wav[0][j]; chunk[1][i] = wav[1][j]; } }
    const mix = new Float32Array(2 * SEG); mix.set(Float32Array.from(chunk[0]), 0); mix.set(Float32Array.from(chunk[1]), SEG);
    const res = await session.run({ mix: new ort.Tensor('float32', mix, [1, 2, SEG]), mag: new ort.Tensor('float32', spec(chunk), [1, 4, BINS, LE]) });
    const freq = ispecPiano(res.x.data), xt = res.xt.data, xtBase = PIANO * 2 * SEG;
    const trim = Math.floor(delta / 2); // center_trim back to the real chunk length
    for (let i = 0; i < len; i++) {
      const w = weight[i], k = trim + i;
      out[0][offset + i] += w * (freq[0][k] + xt[xtBase + k]);
      out[1][offset + i] += w * (freq[1][k] + xt[xtBase + SEG + k]);
      sumW[offset + i] += w;
    }
    onChunk(ci + 1, offsets.length);
  }
  for (let i = 0; i < n; i++) { out[0][i] = out[0][i] / sumW[i] * std + mean; out[1][i] = out[1][i] / sumW[i] * std + mean; }
  return out;
}
