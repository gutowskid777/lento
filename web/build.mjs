// Build the Lento website from the Mac app's screens plus the web engine.
//   node web/build.mjs          -> web/site: everything self-hosted (local preview, dev/serve.mjs)
//                                  Its /demo/app/ is the full version that listens in the browser: only the tests use it now.
//   node web/build.mjs --live   -> web/live: what gets deployed. Its /demo/app/ is the app's own screens with one song and
//                                  nothing to import (web/src/demo-only.js), so there is no engine and no model on the site.
//   node web/build.mjs --live --try -> the same, to look at on this Mac: the download is the local dist/Lento.dmg, nobody is counted.
// What it makes: / is the cover page (web/cover), /demo/ is the demo with its banner, /demo/app/ is the app itself.
// Sources: app/renderer (the same screens as the Mac app), app/separate-core.mjs, web/src (browser shim, engine, demo),
// onnxruntime-web from app/node_modules, models from engine/models. web/site is output only (gitignored); it is
// overwritten in place, never wiped.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const LENTO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = process.argv.includes('--live');
const ROOT = path.join(LENTO, LIVE ? 'web/live' : 'web/site'), OUT = path.join(ROOT, 'demo/app');   // the site, and the app inside it
const cp = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
function cpDir(from, to, skip = () => false) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (skip(a)) continue;
    if (e.isDirectory()) cpDir(a, b, skip); else cp(a, b);
  }
}

const SITE = 'https://lento.dylangutowski.com/';
const DESC = 'A beautiful, free MIDI visualizer for Mac. Turn a YouTube video or MP3 of a piano song into falling notes and sheet music. Try the demo in your browser.';
const HOSTING = JSON.parse(fs.readFileSync(path.join(LENTO, 'web/hosting.json'), 'utf8'));

// 1. the screens
const R = path.join(LENTO, 'app/renderer');
// The live demo imports nothing, so it leaves out the page reader (AGPL-3).
const PAGES = !LIVE, READER = ['omr-worker.js', 'ort', 'pdf', 'pdf.min.mjs', 'pdf.worker.min.mjs'].map((f) => path.join(R, 'score-lib', f));
cpDir(R, OUT, (p) => p === path.join(R, 'index.html') || (!PAGES && READER.includes(p)));
let html = fs.readFileSync(path.join(R, 'index.html'), 'utf8');
html = html
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, '')
  .replace('<title>Lento</title>', `<title>Lento demo</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="../../icon.png">`)
  .replace('<script src="lento-engine.js"></script>', `<script src="${LIVE ? 'demo-only.js' : 'lento-web.js'}"></script>\n<script src="lento-engine.js"></script>`)
  .replace('<body data-screen="home">', LIVE ? '<body data-screen="home" class="demo-only">' : '<body data-screen="home">')
  .replace('<link rel="stylesheet" href="lento.css">', '<link rel="stylesheet" href="lento.css">\n<link rel="stylesheet" href="web.css">')
  .replace('<div class="dropveil">', `<div class="phone">
    <h1>A beautiful, free MIDI visualizer.</h1>
    <p>The demo is made for a computer. Open this page on your laptop to try it.</p>
    <p class="credit">Free.</p>
  </div>
  <div class="dropveil">`);
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.writeFileSync(path.join(OUT, 'stage.html'), html.replace('</body>', '<script src="stage.js"></script>\n</body>'));   // the visualizer alone, for the cover page
fs.writeFileSync(path.join(OUT, 'end.html'), html.replace('<script type="module" src="score/index.js"></script>\n', '').replace('</body>', '<script src="end.js"></script>\n</body>'));   // the home screen's keyboard of light alone, for the bottom of it

// the cover page and the demo's frame
const C = path.join(LENTO, 'web/cover'), HEAD = `<meta name="description" content="${DESC}">
<link rel="canonical" href="${SITE}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}">
<meta property="og:title" content="Lento: a free MIDI visualizer. YouTube and MP3 to sheet music">
<meta property="og:description" content="${DESC}">
<meta property="og:image" content="${SITE}og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Lento', url: SITE,
  applicationCategory: 'MultimediaApplication', operatingSystem: 'macOS 13 or later (Apple chip)', isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, description: DESC, image: SITE + 'og.jpg',
  author: { '@type': 'Person', name: 'Dylan Gutowski', url: 'https://dylangutowski.com' },
})}</script>`;
const MARK = fs.readFileSync(path.join(C, 'dev/mark.svg'), 'utf8').trim();
// The download: a file on GitHub Releases (GitHub counts every download) once hosting.json names it; a local copy until then.
const dmg = path.join(LENTO, 'dist/Lento.dmg'), TRY = process.argv.includes('--try'), GET = LIVE && !TRY ? HOSTING.download : 'Lento.dmg', bytes = fs.existsSync(dmg) ? fs.statSync(dmg).size : 0;
if (LIVE && !TRY && !(HOSTING.download && HOSTING.source)) throw new Error('web/hosting.json: set "download" to the address of Lento.dmg and "source" to the public code (the GPL asks for both together)');
if ((TRY || !LIVE) && bytes) cp(dmg, path.join(ROOT, 'Lento.dmg'));
const COUNT = LIVE && !TRY ? '<script defer src="/_vercel/insights/script.js"></script>' : '';   // Vercel's visit counter: no cookies
const REST = ['falls', 'sheet', 'hybrid'].map((v) => v + '-rest.mp4').filter((f) => !fs.existsSync(path.join(C, f)));   // too big for git: made by cover/dev/film.cjs and encode.sh
if (LIVE && REST.length) throw new Error('web/cover is missing ' + REST.join(', ') + ' (see web/cover/dev/encode.sh)');
const page = (f) => fs.readFileSync(path.join(C, f), 'utf8').replace('<!--count-->', COUNT);
fs.writeFileSync(path.join(ROOT, 'index.html'), page('index.html').replace('<!--head-->', HEAD).replace('<!--mark-->', MARK).replaceAll('data-download href="Lento.dmg"', `data-download href="${GET}"`)
  .replace('<!--size-->', bytes ? `, ${Math.round(bytes / 1e6)} MB` : '').replace('<!--source-->', HOSTING.source ? `<a href="${HOSTING.source}">Source code</a>\n      ` : ''));
fs.writeFileSync(path.join(ROOT, 'demo/index.html'), page('demo.html'));
cpDir(C, ROOT, (p) => p === path.join(C, 'index.html') || p === path.join(C, 'demo.html') || p === path.join(C, 'dev') || path.basename(p) === '.DS_Store');

// 2. the web engine, the shim and the demo
cpDir(path.join(LENTO, 'web/src'), OUT, (p) => (LIVE ? ['lento-web.js', 'engine'] : ['demo-only.js']).some((f) => p === path.join(LENTO, 'web/src', f)));
if (!LIVE) cp(path.join(LENTO, 'app/separate-core.mjs'), path.join(OUT, 'engine/separate-core.mjs'));

// 3. onnxruntime-web (MIT): only the WebGPU build and its two WebAssembly backends. 4. the models. (Local build only.)
if (!LIVE) {
const ORT = path.join(LENTO, 'app/node_modules/onnxruntime-web/dist');
for (const f of ['ort.webgpu.min.mjs', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm',
  'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) cp(path.join(ORT, f), path.join(OUT, 'vendor/ort', f));

// 4. models
for (const f of ['transkun-forward.onnx', 'transkun-heads.onnx', 'htdemucs_6s.onnx']) cp(path.join(LENTO, 'engine/models', f), path.join(OUT, 'models', f));
if (fs.existsSync(path.join(LENTO, 'engine/models/omr'))) cpDir(path.join(LENTO, 'engine/models/omr'), path.join(OUT, 'omr'));
}

// 5. hosting headers. The full version needs cross-origin isolation (threaded WebAssembly); the live site only needs long caching.
if (LIVE) fs.writeFileSync(path.join(ROOT, '.vercelignore'), '.env*\n.gitignore\n'); // the CLI's token file stays local
if (LIVE) fs.writeFileSync(path.join(ROOT, 'vercel.json'), JSON.stringify({ headers: [
  { source: '/demo/app/(demo|assets)/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
  { source: '/(.*)\\.(mp4|m4a|webp|woff2)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
] }, null, 2) + '\n');
else fs.writeFileSync(path.join(ROOT, '_headers'), `/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Cross-Origin-Resource-Policy: same-origin
/demo/app/models/*
  Cache-Control: public, max-age=31536000, immutable
/demo/app/omr/*
  Cache-Control: public, max-age=31536000, immutable
/demo/app/vendor/*
  Cache-Control: public, max-age=31536000, immutable
`);

// 6. for search engines and AI tools, and the license (Lento's engine ports Neothesia's GPL-3 code, so Lento is GPL-3)
fs.writeFileSync(path.join(ROOT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE}sitemap.xml\n`);
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE}</loc></url><url><loc>${SITE}demo/</loc></url></urlset>
`);
fs.writeFileSync(path.join(ROOT, 'llms.txt'), `# Lento

> A free MIDI visualizer for Mac that also writes sheet music. Paste a YouTube link or drop in a piano recording (mp3, m4a, wav,
> flac, or a video file); Lento writes down the notes, plays them back as falling notes on an 88-key piano and as sheet music,
> and exports PDF, MusicXML or MIDI.
> A demo with one song runs in the browser. Recordings stay on your Mac.

- Site: ${SITE}
- Demo: ${SITE}demo/
- Modes: "Solo piano" for piano recordings and piano covers; "Song with piano" first pulls the piano out of a full
  song (Demucs), then writes it down. It is not meant for songs with no piano in them.
- Player: falling notes, sheet music, or both at once, with speed control, loop, and piano sound or the original recording.
- Sheet music: written from the recording, with key, time signature, both hands and dynamics; every note can be corrected.
  Also opens MIDI and MusicXML files. Exports PDF, MusicXML and MIDI.
- Needs: a Mac with an Apple chip, macOS 13 or later.
- Engine: Transkun (Yujia Yan and Zhiyao Duan). Models: https://huggingface.co/gutowskid777/piano-transcription-onnx
- Free and open source (GPL-3). Made by Dylan Gutowski: https://dylangutowski.com
`);
fs.writeFileSync(path.join(ROOT, 'LICENSE.txt'), `Lento, Copyright (C) 2026 Dylan Gutowski

Lento is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License,
version 3, as published by the Free Software Foundation (full text below). ${HOSTING.source ? `Its source code:
${HOSTING.source}` : 'Its source code comes with it.'}
Lento's transcription engine is a JavaScript port of Neothesia's neothesia-ai
(github.com/PolyMeilex/Neothesia, GPL-3).

Third-party parts, under their own licenses: Transkun by Yujia Yan and Zhiyao Duan (MIT); Demucs by Meta AI (MIT);
onnxruntime-web by Microsoft (MIT); Salamander Grand Piano samples by Alexander Holm (CC-BY 3.0);
Archivo typeface (SIL Open Font License); Verovio by the RISM Digital Center (LGPL-3); homr and homr-web, which read pages
(AGPL-3); pdf.js by Mozilla (Apache-2.0); jsPDF and svg2pdf.js (MIT). Their full licenses: score-lib/LICENSES.txt; the demo's recording, "Claude Debussy's Clair de Lune" by Laurens Goedhart, 2011 (CC BY 3.0,
https://creativecommons.org/licenses/by/3.0/, from https://soundcloud.com/laurensgoedhart/claude-debussys-clair-de-lune; Lento wrote its notes and sheet music from it).

` + fs.readFileSync(path.join(LENTO, 'engine/neothesia/LICENSE'), 'utf8'));

const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`built ${ROOT}: ${(size(ROOT) / 1e6).toFixed(0)} MB`);
