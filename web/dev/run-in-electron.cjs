// Dev only: open a URL in a hidden Electron (Chromium, WebGPU on) window, print console lines, quit on DONE/FAIL.
const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { backgroundThrottling: false } });
  w.webContents.on('console-message', e => { const m = e.message || ''; console.log(m); if (/^(DONE|FAIL)/.test(m)) app.quit(); });
  w.loadURL(process.argv[process.argv.length - 1]);
});
