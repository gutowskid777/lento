// Dynamics on a printed page. homr reads the notes; the letters, the words and the hairpins between them are found here.
// Everything works on the picture as decoded and answers in fractions of the page.
const at = (grid, x) => { let a = grid[0], b = grid[grid.length - 1]; if (x <= a.x) return a.y; if (x >= b.x) return b.y; for (let i = 1; i < grid.length; i++) if (grid[i].x >= x) { a = grid[i - 1]; b = grid[i]; break; } const f = (x - a.x) / Math.max(1e-6, b.x - a.x); return a.y.map((y, i) => y + (b.y[i] - y) * f); };

// The strips of paper that hold dynamics: above a system, between its two staves, below it.
export function strips(staves) {
  const out = [], systems = [...new Set(staves.map((s) => s.system))].map((n) => staves.filter((s) => s.system === n).sort((a, b) => a.box.y0 - b.box.y0));
  systems.forEach((g, i) => {
    const u = g[0].unit, x0 = Math.min(...g.map((s) => s.box.x0)), x1 = Math.max(...g.map((s) => s.box.x1)), prev = systems[i - 1], next = systems[i + 1], first = g[0], last = g[g.length - 1];
    const roof = prev ? (Math.max(...prev.map((s) => s.box.y1)) + first.box.y0) / 2 : Math.max(0, first.box.y0 - 9 * u), floor = next ? (last.box.y1 + Math.min(...next.map((s) => s.box.y0))) / 2 : Math.min(1, last.box.y1 + 9 * u);
    const line = (s, n) => (x) => { const y = at(s.grid, x); return y[n < 0 ? y.length + n : n]; };
    out.push({ system: g[0].system, where: 'above', x0, x1, top: () => roof, bottom: line(first, 0), u });
    for (const [k, s] of g.entries()) { if (s.grand) out.push({ system: s.system, where: 'between', x0, x1, top: line(s, 4), bottom: line(s, 5), u: s.unit }); if (g[k + 1]) out.push({ system: s.system, where: 'between', x0, x1, top: line(s, -1), bottom: line(g[k + 1], 0), u: s.unit }); }
    out.push({ system: last.system, where: 'below', x0, x1, top: line(last, -1), bottom: () => floor, u });
  });
  return out;
}

/* ---------- ink ---------- */
export function inkOf(image) {
  const { width: W, height: H, data } = image, ch = data.length / (W * H), g = new Uint8Array(W * H); for (let i = 0, j = 0; i < g.length; i++, j += ch) g[i] = ch >= 3 ? (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8 : data[j]; return { W, H, g };
}
// Dark against its own surroundings, so a shadow across the paper does not matter.
function dark(ink, x0, y0, w, h, r) {
  const { W, H, g } = ink, sum = new Float64Array((w + 1) * (h + 1)), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[Math.min(H - 1, y0 + y) * W + Math.min(W - 1, x0 + x)]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = Math.max(0, x - r), b = Math.min(w, x + r + 1), c = Math.max(0, y - r), d = Math.min(h, y + r + 1), m = (sum[d * (w + 1) + b] - sum[c * (w + 1) + b] - sum[d * (w + 1) + a] + sum[c * (w + 1) + a]) / ((b - a) * (d - c)); if (g[Math.min(H - 1, y0 + y) * W + Math.min(W - 1, x0 + x)] < m * 0.8) out[y * w + x] = 1; }
  return out;
}

/* ---------- hairpins: two straight thin strokes that start together and spread ---------- */
export function hairpins(ink, strip) {
  const { W, H } = ink, u = strip.u * H, X0 = Math.max(0, Math.floor(strip.x0 * W)), X1 = Math.min(W, Math.ceil(strip.x1 * W)), w = X1 - X0; if (u < 5 || w < u * 6) return [];
  let lo = 1, hi = 0; for (let k = 0; k <= 10; k++) { const x = strip.x0 + (strip.x1 - strip.x0) * k / 10; lo = Math.min(lo, strip.top(x)); hi = Math.max(hi, strip.bottom(x)); }
  const Y0 = Math.max(0, Math.floor(lo * H)), h = Math.min(H, Math.ceil(hi * H)) - Y0; if (h < u * 1.2) return []; const b = dark(ink, X0, Y0, w, h, Math.round(u * 2.5));
  // follow every thin stroke from left to right, letting it pass behind a barline or a stem
  const live = [], done = [], thin = Math.max(2, u * 0.42), jump = u * 1.3;
  for (let x = 0; x < w; x++) {
    const px = (X0 + x) / W, a = Math.max(0, Math.floor(strip.top(px) * H - Y0 + u * 0.35)), z = Math.min(h, Math.ceil(strip.bottom(px) * H - Y0 - u * 0.35)), runs = [];
    for (let y = a; y < z; y++) if (b[y * w + x]) { const s = y; while (y < z && b[y * w + x]) y++; if (y - s <= thin) runs.push((s + y - 1) / 2); }
    const taken = new Set(); live.sort((p, q) => q.x.length - p.x.length);
    for (const t of live) { const dx = x - t.last, say = t.y[t.y.length - 1] + t.slope * dx; let m = -1, md = Math.max(1.2, u * 0.13) + dx * 0.06; runs.forEach((y, i) => { const d = Math.abs(y - say); if (d < md) { md = d; m = i; } }); if (m >= 0 && !(taken.has(m) && t.x.length < u)) { t.x.push(x); t.y.push(runs[m]); t.last = x; taken.add(m); if (t.x.length > u * 0.8) { const n = Math.min(t.x.length - 1, Math.round(u * 4)), e = t.x.length - 1; t.slope = (t.y[e] - t.y[e - n]) / (t.x[e] - t.x[e - n]); } } }
    for (let i = live.length - 1; i >= 0; i--) if (x - live[i].last > jump) done.push(live.splice(i, 1)[0]);
    runs.forEach((y, i) => { if (!taken.has(i)) live.push({ x: [x], y: [y], last: x, slope: 0 }); });
  }
  done.push(...live); const lines = [];
  // a stroke that bends at a gap is two: the open end of one hairpin often runs straight into the next
  const straight = (x, y) => {
    const n = x.length, len = n ? x[n - 1] - x[0] : 0; if (len < u * 2 || n < len * 0.72) return; const mx = x.reduce((p, q) => p + q, 0) / n, my = y.reduce((p, q) => p + q, 0) / n; let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; } const k = sxy / sxx, err = Math.sqrt(y.reduce((p, v, i) => p + (v - my - k * (x[i] - mx)) ** 2, 0) / n);
    if (err <= Math.max(0.75, u * 0.05)) { lines.push({ a: x[0], b: x[n - 1], y: (q) => my + k * (q - mx), k }); return; }
    const off = (i) => Math.abs(y[i] - (y[0] + (y[n - 1] - y[0]) * (x[i] - x[0]) / len)); let cut = 0; for (let i = 1; i < n - 1; i++) if (x[i] - x[i - 1] > u * 0.3 && (!cut || off(i) > off(cut))) cut = i; if (cut) { straight(x.slice(0, cut), y.slice(0, cut)); straight(x.slice(cut), y.slice(cut)); }
  };
  for (const t of done) straight(t.x, t.y);
  const out = [], pairs = [], edge = strip.where === 'above' ? strip.bottom : strip.top, tilt = (edge(strip.x1) - edge(strip.x0)) * H / ((strip.x1 - strip.x0) * W);
  for (let i = 0; i < lines.length; i++) for (let j = 0; j < lines.length; j++) { if (i === j) continue; const p = lines[i], q = lines[j], a = Math.max(p.a, q.a), z = Math.min(p.b, q.b), A = Math.min(p.a, q.a), Z = Math.max(p.b, q.b); if (z - a < (Z - A) * 0.6 || z - a < u * 1.6 || Z - A < u * 2.4) continue; const gA = q.y(A) - p.y(A), gZ = q.y(Z) - p.y(Z), open = Math.max(gA, gZ), shut = Math.min(gA, gZ); if (open < u * 0.55 || open > u * 3.2 || Math.abs(shut) > Math.max(u * 0.45, open * 0.3) || Math.abs(p.k - q.k) < 0.012 || Math.abs((p.k + q.k) / 2 - tilt) > Math.abs(q.k - p.k) * 0.3) continue; pairs.push({ i, j, A, Z, up: gZ > gA, y: (p.y((A + Z) / 2) + q.y((A + Z) / 2)) / 2, len: Z - A }); }
  const kept = []; for (const p of pairs.sort((x, y) => y.len - x.len)) { if (kept.some((o) => Math.abs(o.y - p.y) < u * 1.5 && Math.min(o.Z, p.Z) - Math.max(o.A, p.A) > p.len * 0.25)) continue; kept.push(p); out.push({ x0: (X0 + p.A) / W, x1: (X0 + p.Z) / W, y: (Y0 + p.y) / H, up: p.up, system: strip.system, where: strip.where }); }
  return out;
}

/* ---------- letters and words ---------- */
export async function lettering(ocr, image, list, cut) {
  const out = [];
  for (const s of list) {
    let lo = 1, hi = 0; for (let k = 0; k <= 10; k++) { const x = s.x0 + (s.x1 - s.x0) * k / 10; lo = Math.min(lo, s.top(x)); hi = Math.max(hi, s.bottom(x)); } if (s.where === 'above') lo = Math.max(lo, hi - 8 * s.u); if (s.where === 'below') hi = Math.min(hi, lo + 10 * s.u);
    const y0 = Math.max(0, Math.floor(lo * image.height)), rows = Math.min(image.height, Math.ceil(hi * image.height)) - y0; if (rows < 12) continue;
    for (const t of await ocr.read(cut(image, y0, rows), 0.4)) { const xs = t.box.map((p) => p[0]), ys = t.box.map((p) => p[1]); out.push({ text: t.text.trim(), score: t.score, x0: Math.min(...xs) / image.width, x1: Math.max(...xs) / image.width, y0: (y0 + Math.min(...ys)) / image.height, y1: (y0 + Math.max(...ys)) / image.height, system: s.system, where: s.where }); }
  }
  return out;
}
