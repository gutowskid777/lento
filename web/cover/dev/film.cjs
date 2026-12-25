// Films the three views for the cover page: the real app in its neon look, without its toolbar, moved in on the keys this passage uses.
// Frame by frame at 60 fps (or FPS=30), so nothing is ever dropped. Films come out as big .mov files; dev/encode.sh makes the small ones.
//   node web/build.mjs --live --try && node web/dev/serve.mjs web/live 8852 &
//   for v in falls sheet hybrid; do app/node_modules/.bin/electron --force-color-profile=srgb --force-device-scale-factor=2 web/cover/dev/film.cjs http://127.0.0.1:8852/demo/app/ $v raw/$v.mov 95.9 44.6 36 88 720x640; done
// electron film.cjs <url> <view> <out> <start> <length> <lowest key> <highest key> <window>     (an out that ends in / takes stills: start is then a list of seconds)
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'); app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'lento-film-')));
const [url, view, out, start, len, lo, hi, px] = process.argv.slice(-8), [PW, PH] = px.split('x').map(Number), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), stills = out.endsWith('/'), FPS = +(process.env.FPS || 60); app.dock?.hide();
app.whenReady().then(async () => { const win = new BrowserWindow({ show: false, width: PW, height: PH, useContentSize: true, webPreferences: { backgroundThrottling: false, contextIsolation: false, sandbox: false, preload: path.join(__dirname, 'film-preload.js') } }), js = (c) => win.webContents.executeJavaScript(c); win.webContents.setAudioMuted(true);
  await win.loadURL(url); await sleep(2500);
  await js(`(() => { const st = document.createElement('style'); st.textContent = '.pbar,#print,.pmsg,#titlebar,#mark,#sheetmsg{display:none!important}#sheet{top:0!important}*{cursor:none!important}'; document.head.append(st);
    const base = keyLayout, black = [1,3,6,8,10]; keyLayout = (W) => { let a = 0, n = 0; for (let p = 21; p <= 108; p++) if (!black.includes(p % 12)) { if (p < ${lo}) a++; else if (p <= ${hi}) n++; } const L = base(W * 52 / n), dx = a * L.ww; for (const k of L.keys) k.x -= dx; return L; };
    Sheet.laneTop = () => (Sheet.mode === 'hybrid' ? Sheet.height() + 10 : -20); })()`);
  await js(`openSong('demo-clair-de-lune')`); await sleep(1500); await js(`P.pause(); P.clockKind = () => 'p'; Sheet.pick('hybrid'); 0`); for (let i = 0; i < 80 && !(await js('Sheet.systems.length>0 && !Sheet.busy')); i++) await sleep(200); await sleep(400);
  console.log(view, await js(`JSON.stringify({ colour: Colors.palette[0].hex, neon: Neon.enabled, night: Sheet.night })`));
  await js(`Sheet.pick('${view}'); layoutAll(); 0`); await sleep(1200);
  if (stills) { await js('P.play(); 0'); for (const t of start.split(',')) { await js(`P.seek(${t}); 0`); await sleep(700); fs.writeFileSync(`${out}${view}-${t}.png`, (await win.webContents.capturePage()).toPNG()); } return app.quit(); }
  await js(`P.seek(${start}); __film(); P.play(); 0`);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${PW * 2}x${PH * 2}`, '-r', String(FPS), '-i', '-', ...(out.endsWith('.mov') ? ['-c:v', 'h264_videotoolbox', '-q:v', '90'] : ['-vf', 'scale=960:-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20']), '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'inherit', 'inherit'] }), N = Math.round(+len * FPS);
  for (let i = 0; i < N; i++) { await js(`__step(${1000 / FPS}).then(() => 0)`); const b = (await win.webContents.capturePage()).toBitmap(); if (b.length !== PW * PH * 16) throw new Error('frame size: ' + b.length); if (!ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r)); if (i % 600 === 0) console.log(view, i, await js('P.now().toFixed(3)')); }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r)); app.quit(); });
