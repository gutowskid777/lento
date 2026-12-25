// Notes, keys and note lengths. No DOM, no audio: this file also runs in Node for the tests.
// Time inside a score is counted in ticks, 3360 to a quarter note, so triplets, quintuplets, septuplets and 128ths all land
// on whole numbers.
export const Q = 3360;
export const STEPS = 'CDEFGAB', SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const TYPES = [['breve', Q * 8], ['whole', Q * 4], ['half', Q * 2], ['quarter', Q], ['eighth', Q / 2], ['16th', Q / 4], ['32nd', Q / 8], ['64th', Q / 16], ['128th', Q / 32]];
export const TYPE_TICKS = Object.fromEntries(TYPES);
export const midiOf = (p) => 12 * (p.oct + 1) + SEMI[p.step] + (p.alter || 0);
export const diatonic = (p) => p.oct * 7 + STEPS.indexOf(p.step);
const FIFTHS = 'FCGDAEB';
// The accidental a key signature puts on a step: +1, -1 or 0.
export const keyAlter = (fifths, step) => { const i = FIFTHS.indexOf(step); return fifths > 0 ? (i < fifths ? 1 : 0) : (6 - i < -fifths ? -1 : 0); };
export const KEY_NAMES = { major: ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'], minor: ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'] };
export const keyName = (f) => `${KEY_NAMES.major[f + 7]} major or ${KEY_NAMES.minor[f + 7]} minor`;
const ALTER = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };
export const pitchName = (p) => p.step + ALTER[p.alter || 0] + p.oct;

export const lengthOf = ({ type, dots = 0, tuplet }) => { let t = TYPE_TICKS[type], a = t; for (let i = 0; i < dots; i++) { a /= 2; t += a; } return tuplet ? t * tuplet.n / tuplet.a : t; };
// A length as one printed note, if there is one: {type, dots}. Null when it needs a tie or a tuplet.
export function plainLength(ticks) {
  for (const [type, t] of TYPES) { if (t === ticks) return { type, dots: 0 }; if (t * 1.5 === ticks) return { type, dots: 1 }; if (t * 1.75 === ticks) return { type, dots: 2 }; }
  return null;
}
export const barTicks = ([b, t]) => Math.round(b * Q * 4 / t);
// Where the beats fall. 6/8, 9/8 and 12/8 beat in dotted quarters.
export const beatTicks = ([b, t]) => (t >= 8 && b % 3 === 0 && b > 3) || (t >= 8 && b === 3) ? 3 * Q * 4 / t : Q * 4 / t;

// Cut a stretch of time into printable notes, breaking where a reader expects to see the beat.
export function splitLength(at, dur, time) {
  const out = [], beat = beatTicks(time), bar = barTicks(time), compound = beat % Q !== 0 || (time[1] >= 8 && time[0] % 3 === 0);
  let guard = 0;
  while (dur > 0 && guard++ < 64) {
    let take = null;
    const whole = plainLength(dur), off = at % beat, toBeat = beat - off;
    const half = !compound && time[0] === 4 && time[1] === 4 ? bar / 2 : 0;
    const crossesHalf = half && at % bar < half && at % bar + dur > half && at % bar !== 0;
    if (whole && !crossesHalf && (off === 0 || dur <= toBeat || (dur === Q && off === Q / 2 && beat === Q))) take = dur;   // fits as it is, or an ordinary off-beat quarter
    if (!take) {
      const limit = Math.min(dur, crossesHalf ? half - at % bar : off ? toBeat : dur);
      for (const [, t] of TYPES) for (const m of [1.75, 1.5, 1]) { const v = t * m; if (v <= limit && Number.isInteger(v) && (off === 0 || v <= toBeat || m === 1) && (m < 1.75 || t >= Q) && !take) take = v; }
    }
    if (!take) take = dur;
    const pl = plainLength(take); if (!pl) { out.push({ at, dur: take, type: 'quarter', dots: 0, odd: true }); break; }
    out.push({ at, dur: take, ...pl }); at += take; dur -= take;
  }
  return out;
}

/* ---------- which key is this? ---------- */
// Temperley's revision of the Krumhansl-Kessler profiles: how much each scale degree is expected to sound.
const MAJ = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4], MIN = [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4];
const corr = (a, b) => { const ma = a.reduce((x, y) => x + y) / 12, mb = b.reduce((x, y) => x + y) / 12; let n = 0, d1 = 0, d2 = 0; for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); d1 += (a[i] - ma) ** 2; d2 += (b[i] - mb) ** 2; } return n / Math.sqrt(d1 * d2 || 1); };
export function guessKey(weights) {   // weights: 12 numbers, how long each pitch class sounds
  let best = { r: -2 };
  for (let t = 0; t < 12; t++) { const w = weights.map((_, i) => weights[(i + t) % 12]);
    for (const [prof, minor] of [[MAJ, 0], [MIN, 1]]) { const r = corr(w, prof); if (r > best.r) { let f = (t * 7 + (minor ? -3 : 0)) % 12; f = ((f % 12) + 12) % 12; if (f > 6) f -= 12; best = { r, fifths: f, minor: !!minor, tonic: t }; } } }
  return best;
}
// Spell a midi number so it reads naturally in a key: the seven notes of the key, then the raised or lowered neighbours that key uses.
export function spell(midi, fifths, minor = false) {
  const pc = ((midi % 12) + 12) % 12, tonic = minor ? fifths + 3 : fifths;   // place on the line of fifths
  let best = null;
  for (let lof = -15; lof <= 19; lof++) {   // F=-1 C=0 G=1 ...
    if ((((lof * 7) % 12) + 12) % 12 !== pc) continue;
    const centre = tonic + (minor ? 0.6 : 2.2), d = Math.abs(lof - centre) + (Math.abs(alterAt(lof)) > 1 ? 3 : 0);
    if (!best || d < best.d) best = { lof, d };
  }
  const step = 'FCGDAEB'[(((best.lof + 1) % 7) + 7) % 7], alter = alterAt(best.lof);
  return { step, alter, oct: Math.floor((midi - alter) / 12) - 1 };
}
const alterAt = (lof) => Math.floor((lof + 1) / 7);
