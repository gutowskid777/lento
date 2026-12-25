// Dev only: the real Mac app in a hidden window with its own throwaway library, driven by a small script.
//   LENTO_USERDATA=<empty folder> app/node_modules/.bin/electron web/dev/app-drive.cjs <script.cjs> [args]
// The script exports async ({ win, js, shot, sleep, args, errors }) => {}.
if (!process.env.LENTO_USERDATA) { console.error('Set LENTO_USERDATA to a test folder. This never touches the real library.'); process.exit(2); }
process.env.LENTO_HIDDEN = '1'; const path = require('path'), fs = require('fs'), { app, BrowserWindow, session } = require('electron'); const i = process.argv.findIndex((a) => /app-drive\.cjs$/.test(a)), [script, ...args] = process.argv.slice(i + 1);
require('../../app/main.js'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), errors = [], outside = [];
app.whenReady().then(async () => { try {
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => { if (/^(https?|wss?):/.test(d.url)) { outside.push(d.url); cb({ cancel: true }); } else cb({}); });
  let win; for (let k = 0; k < 60 && !(win = BrowserWindow.getAllWindows()[0]); k++) await sleep(50); win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') errors.push(`${e.message} (${(e.sourceId || '').split('/').pop()}:${e.lineNumber})`); });
  const js = (s) => win.webContents.executeJavaScript(s, true); for (let k = 0; k < 80 && !(await js('!!(window.__lento && window.Sheet)').catch(() => false)); k++) await sleep(150);
  const shot = async (f) => { fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log('shot', f); };
  await require(path.resolve(script))({ win, js, shot, sleep, args, errors, fs, path });
} catch (e) { console.log('FAILED', e && e.stack || e); } console.log('problems:', JSON.stringify(errors.slice(0, 12), null, 1)); console.log(outside.length ? 'TRIED TO REACH: ' + outside.join(' ') : 'no request left this machine'); app.exit(0); });
