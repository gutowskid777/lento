// Lento: the only bridge between the page and the Mac. The page never touches files or processes directly.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('lento', {
  fetch: source => ipcRenderer.invoke('lento:fetch', source),
  transcribe: payload => ipcRenderer.invoke('lento:transcribe', payload),
  library: () => ipcRenderer.invoke('lento:library'),
  song: id => ipcRenderer.invoke('lento:song', id),
  readFile: p => ipcRenderer.invoke('lento:read-file', p),
  pickFile: () => ipcRenderer.invoke('lento:pick-file'),
  pickFiles: () => ipcRenderer.invoke('lento:pick-files'),
  sources: id => ipcRenderer.invoke('lento:sources', id),
  toJpeg: f => ipcRenderer.invoke('lento:to-jpeg', f),
  exportMidi: id => ipcRenderer.invoke('lento:export-midi', id),
  saveScore: p => ipcRenderer.invoke('lento:save-score', p),
  newSheet: p => ipcRenderer.invoke('lento:new-sheet', p),
  exportFile: p => ipcRenderer.invoke('lento:export-file', p),
  reveal: p => ipcRenderer.invoke('lento:reveal', p),
  remove: id => ipcRenderer.invoke('lento:remove', id),
  caps: () => ipcRenderer.invoke('lento:caps'),
  pathForFile: file => webUtils.getPathForFile(file),   // for drag and drop
  onProgress: cb => ipcRenderer.on('lento:progress', (_e, p) => cb(p)),
  selftest: process.env.LENTO_SELFTEST || null,
  selfmode: process.env.LENTO_MODE || null,
});
