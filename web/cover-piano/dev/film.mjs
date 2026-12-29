// Films and stills of the scene, for phones and for the moment before the live one is ready. Frame by frame, so nothing is dropped.
//   node web/build.mjs --piano && node web/dev/serve.mjs web/piano 8856 &
//   node web/cover-piano/dev/film.mjs still <folder> [name ...]          pictures of every shot below (webp), one second each to look at
//   node web/cover-piano/dev/film.mjs film <out.mp4> <shot> <start> <seconds> [crf]
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(process.env.PLAYWRIGHT || process.env.HOME + '/.npm/_npx/e41f203b7505f1fb/node_modules/')('playwright'), HERE = path.dirname(fileURLToPath(import.meta.url)), AT = process.env.AT || 'http://127.0.0.1:8856/', FPS = 30;
const base = { ex: 1.25, key: 1.15, lamp: 1.7, gain: 3.2, rim: 1, top: .88, lane: 1.6, cut: 1, body: .12, name: 0 };
export const SHOTS = {   // window size, second of the song, camera
  poster: [1440, 900, 103.7, null],
  hero: [936, 1032, 104, { ...base, p: [3.4, 17.8, 57], t: [4.2, 8.1, -1], fov: 29, foc: [2, 4, 1], ap: 12 }],
  proof: [936, 720, 105.2, { ...base, cut: 0, p: [10.2, 15.5, 14.5], t: [2.9, .5, 1.6], fov: 34, foc: [3, 0, 2], ap: 9, key: 1, lamp: .5, top: .9, lane: 1.7 }],
  practice: [936, 720, 106, { ...base, cut: 0, p: [-12.5, 5.8, 15.5], t: [3, 2, .5], fov: 32, foc: [1, 0, 1.4], ap: 13, top: 1.35, key: .9, lamp: .7, lane: 1.7 }],
  sheet: [936, 1032, 110, { ...base, p: [6.4, 14.2, 23], t: [7.4, 12.4, -4], fov: 41, foc: [6, 12, -5], ap: 8, top: .5, lane: .7, key: .7 }],
end: [936, 790, 104, { p: [73, 35, 48], t: [8, 9.4, -15], fov: 41.8, foc: [0, 2, 0], ap: 3, ex: 1.6, key: .9, lamp: 1, gain: 5, rim: 4, top: .8, lane: 2, body: 4, name: 1, cut: 0 }] };
const [mode, out, ...rest] = process.argv.slice(2), b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--mute-audio', '--use-angle=metal', '--enable-gpu'] });
async function open([w, h, t, force], from, dpr = 1) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr }); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.addInitScript(fs.readFileSync(path.join(HERE, '../../cover/dev/film-preload.js'), 'utf8'));
  await p.goto(`${AT}?shoot=1&film=1&q=${dpr}&t=${from}`); await p.evaluate((f) => { document.documentElement.classList.add('shoot'); window.__force = f; document.body.style.overflow = 'hidden'; }, force); await p.waitForFunction(() => window.__ready, null, { timeout: 30000 }); await p.waitForTimeout(1500);
  const app = p.frames().find((f) => f.url().includes('stage.html')); return { p, step: async (ms) => { await app.evaluate((ms) => __step(ms).then(() => 0), ms); await p.evaluate((ms) => __step(ms).then(() => 0), ms); }, roll: async (T) => { await app.evaluate(() => __film()); await p.evaluate((T) => { __film(); __lab.T = T; }, T); } };
}
try {
  if (mode === 'still') for (const name of rest.length ? rest : Object.keys(SHOTS)) { const s = SHOTS[name], dpr = name === 'poster' ? 2 : 1, v = await open(s, s[2] - 3, dpr); await v.roll(s[2] - 2.6); for (let i = 0; i < 78; i++) await v.step(1000 / FPS); const png = (await v.p.screenshot()).toString('base64');
    const u = await v.p.evaluate(async ([src, W]) => { const i = new Image(); i.src = 'data:image/png;base64,' + src; await i.decode(); const k = Math.min(1, W / i.width), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/webp', .84); }, [png, name === 'poster' ? 2400 : 936]); fs.writeFileSync(path.join(out, name + '.webp'), Buffer.from(u.split(',')[1], 'base64')); console.log(name); await v.p.close(); }
  else { const [shot, start, len, crf = 27] = rest, s = SHOTS[shot], v = await open(s, +start - 3), N = Math.round(+len * FPS), ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-', '-vf', 'scale=780:-2:flags=lanczos:in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-g', '60', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-an', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    await v.roll(+start - 2); for (let i = 0; i < 2 * FPS; i++) await v.step(1000 / FPS); const t0 = Date.now(); for (let i = 0; i < N; i++) { const j = await v.p.screenshot({ type: 'jpeg', quality: 95 }); if (!ff.stdin.write(j)) await new Promise((r) => ff.stdin.once('drain', r)); await v.step(1000 / FPS); if (i % 300 === 0) console.log(shot, i, '/', N, await v.p.evaluate(() => __lab.T.toFixed(2)), Math.round((Date.now() - t0) / 1000) + ' s'); } ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
} finally { await b.close(); }
