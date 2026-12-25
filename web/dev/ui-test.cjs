// Dev only: drive the Lento website in a hidden Chromium (Electron) window like a visitor would.
//   electron ui-test.cjs <site url> <audio url or local path> <out dir> [solo|song]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const [siteUrl, audioUrl, outDir, mode = 'solo'] = process.argv.slice(-4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { backgroundThrottling: false } });
  const errors = [];
  w.webContents.on('console-message', (e) => { if (e.level === 'error' || /Lento/.test(e.message)) errors.push(e.message); });
  await w.loadURL(siteUrl);
  const js = (s) => w.webContents.executeJavaScript(s);
  const shot = async (name) => fs.writeFileSync(path.join(outDir, name + '.png'), (await w.webContents.capturePage()).toPNG());
  for (let i = 0; i < 40 && !(await js('!!(window.__lento && window.__lento.S)')); i++) await sleep(250);
  await sleep(2500); await shot('web-home');
  console.log('library:', await js('document.querySelectorAll("#songs li").length'), 'rows; dropline shown:', await js('!document.querySelector("#dropline").hidden'), 'link hidden:', await js('document.querySelector("#link").closest(".field").hidden'));
  if (mode === 'song') await js(`(() => { const s = document.querySelector('#kindseg'); const b = s.querySelector('[data-v="song"]'); b.click(); return s.dataset.value; })()`);
  const t0 = Date.now();
  // A local path is handed in as bytes (a public https page cannot fetch from this Mac's dev server).
  const src = /^https?:/.test(audioUrl) ? `await (await fetch(${JSON.stringify(audioUrl)})).blob()`
    : `new Blob([Uint8Array.from(atob(${JSON.stringify(fs.readFileSync(audioUrl).toString('base64'))}), (c) => c.charCodeAt(0))])`;
  await js(`(async () => { const b = ${src}; const f = new File([b], 'Trouble (piano cover).opus', { type: 'audio/ogg' });
    const dt = new DataTransfer(); dt.items.add(f); window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt })); window.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, cancelable: true }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true })); })()`);
  let shotWorking = false, screen = ''; const seen = [];
  await sleep(300); console.log('working title:', await js("(document.querySelector('#wsrct') || {}).textContent"));
  for (let i = 0; i < 1200; i++) {
    screen = await js('window.__lento.S.screen');
    const steps = await js(`[...document.querySelectorAll('#wsteps li')].map((li) => li.querySelector('.wcount').textContent).filter((t) => /ready/.test(t)).join('')`);
    if (steps && seen[seen.length - 1] !== steps) seen.push(steps);
    const secs = (Date.now() - t0) / 1000;
    if (screen === 'working' && !shotWorking && secs > (mode === 'song' ? 60 : 14)) { await shot('web-working-' + mode); shotWorking = true; }
    if (screen === 'player') break;
    await sleep(500);
  }
  console.log(`reached ${screen} after ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (seen.length) console.log('download shown:', seen.length, 'updates:', seen.slice(0, 3).join(', '), '...', seen[seen.length - 1]);
  await sleep(4500); await shot('web-player-' + mode);
  console.log('song:', await js('JSON.stringify({ title: window.__lento.P.song && window.__lento.P.song.title, notes: window.__lento.P.song && window.__lento.P.song.notes.length, playing: window.__lento.P.playing })'));
  console.log('library after:', await js('document.querySelectorAll("#songs li").length'));
  console.log('errors:', JSON.stringify(errors.slice(0, 6)));
  console.log('DONE'); app.quit();
});
