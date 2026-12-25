// Lento: main process. Owns the pipeline (link or file -> audio -> notes -> library) and the window.
// The renderer decodes audio (Chromium reads mp3/m4a/opus/wav/flac/video) and hands back 44.1 kHz WAV bytes,
// so no ffmpeg ships. Transcription is Neothesia's Rust Transkun module (neothesia-ai) on the user's machine.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } = require('electron');
const { pathToFileURL } = require('url');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Readable } = require('stream');
const { spawn } = require('child_process');
const { Midi } = require('@tonejs/midi');

const ENGINE = app.isPackaged
  ? path.join(process.resourcesPath, 'engine')
  : path.join(__dirname, '..', 'engine');
const BIN = {
  ytdlp: path.join(ENGINE, 'bin', 'yt-dlp_macos'),
  transcribe: path.join(ENGINE, 'bin', 'neothesia-ai'),
  model: path.join(ENGINE, 'models', 'transkun.onnx'),
  sepModel: path.join(ENGINE, 'models', 'htdemucs_6s.onnx'),
  separate: path.join(__dirname, 'separate.js').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep),
};
const OMR = path.join(ENGINE, 'models', 'omr');   // the page reader's models, on this Mac
const LIB = () => path.join(app.getPath('userData'), 'library');
const SONG_MODE = true; // piano separation (Demucs htdemucs_6s via separate.js) ships in the app

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 960, minHeight: 640,
    titleBarStyle: 'hiddenInset', backgroundColor: '#161412', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: !process.env.LENTO_HIDDEN },
  });
  win.loadURL(process.env.LENTO_SELFTEST ? 'lento://app/__selftest.html' : 'lento://app/index.html');
  if (!process.env.LENTO_HIDDEN) win.once('ready-to-show', () => win.show());   // tests drive the real app without a window popping up
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// ---------- helpers ----------

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, opts);
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; opts.onOut && opts.onOut(String(d)); });
    p.stderr.on('data', d => { err += d; opts.onErr && opts.onErr(String(d)); });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve(out) : reject(new Error((err || out).trim().split('\n').slice(-3).join('\n'))));
  });
}

function ytEnv() {
  // yt-dlp needs a JavaScript runtime for YouTube's checks. Electron doubles as Node when asked.
  return { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
}
const ytBase = () => ['--no-playlist', '--no-warnings', '--js-runtimes', `node:${process.execPath}`];

let currentJob = null; // the song id being made; stamped on every progress event
const progress = (step, extra = {}) => win && win.webContents.send('lento:progress', { step, job: currentJob, ...extra });

function songDir(id) { return path.join(LIB(), id); }

function readSong(id) {
  try { return JSON.parse(fs.readFileSync(path.join(songDir(id), 'song.json'), 'utf8')); } catch { return null; }
}

function midiToNotes(midiPath) {
  const midi = new Midi(fs.readFileSync(midiPath));
  const notes = [];
  const pedal = [];
  for (const t of midi.tracks) {
    for (const n of t.notes) notes.push({ p: n.midi, s: +n.time.toFixed(3), e: +(n.time + n.duration).toFixed(3), v: Math.round(n.velocity * 127) });
    for (const c of (t.controlChanges[64] || [])) pedal.push({ t: +c.time.toFixed(3), v: Math.round(c.value * 127) });
  }
  notes.sort((a, b) => a.s - b.s || a.p - b.p);
  return { notes, pedal, duration: +midi.duration.toFixed(2) };
}

// ---------- pipeline ----------

// Step 1: get the audio into the song folder. Returns {id, dir, audioPath, title, artist}
async function fetchSource(source) {
  const id = crypto.randomBytes(5).toString('hex');
  currentJob = id;
  const dir = songDir(id);
  fs.mkdirSync(dir, { recursive: true });
  if (/^https?:\/\//i.test(source)) {
    progress('audio');
    // One yt-dlp run: print title and channel, download the best m4a audio (no ffmpeg needed), print the path.
    // YouTube sometimes answers 403 on the first try; retry, and fall back to any audio format on the last try.
    let out, lastErr;
    for (const fmt of ['bestaudio[ext=m4a]/bestaudio', 'bestaudio[ext=m4a]/bestaudio', 'bestaudio/best']) {
      try { out = await ytDownload(fmt); break; } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 1200)); }
    }
    if (!out) throw lastErr;
    const line = k => (out.split('\n').find(l => l.startsWith(k + '\t')) || '').split('\t').slice(1);
    const [title, artist] = line('META');
    const [audioPath] = line('PATH');
    if (!audioPath) throw new Error('The download finished but no audio file came back.');
    return { id, dir, audioPath, title: title || 'Untitled', artist: artist && artist !== 'NA' ? artist : '', url: source };
  }
  function pct(chunk) { // yt-dlp prints progress on stderr once --print has made it quiet
    for (const m of String(chunk).matchAll(/PCT\t\s*([\d.]+)%/g)) progress('audio', { pct: +m[1] });
  }
  async function ytDownload(fmt) {
    const out = await run(BIN.ytdlp, [...ytBase(), '-f', fmt, '-o', path.join(dir, 'audio.%(ext)s'),
      '--print', 'before_dl:META\t%(title)s\t%(channel,uploader)s', '--print', 'after_move:PATH\t%(filepath)s',
      '--progress', '--newline', '--progress-template', 'download:PCT\t%(progress._percent_str)s', source],
      { env: ytEnv(), onOut: pct, onErr: pct });
    return out;
  }
  progress('audio');
  const ext = path.extname(source) || '.audio';
  const audioPath = path.join(dir, 'audio' + ext.toLowerCase());
  fs.copyFileSync(source, audioPath);
  let title = path.basename(source, ext);
  if (/^(original|audio|track|recording|untitled|new recording)( \d+)?$/i.test(title.trim())) title = path.basename(path.dirname(source)) || title;
  return { id, dir, audioPath, title, artist: '', url: null };
}

ipcMain.handle('lento:fetch', async (_e, source) => {
  const r = await fetchSource(source);
  return { id: r.id, audioPath: r.audioPath, title: r.title, artist: r.artist, url: r.url };
});

// The renderer decoded the audio; write the WAV and transcribe.
ipcMain.handle('lento:transcribe', async (_e, { id, wav, title, artist, url, mode, duration: audioDuration }) => {
  currentJob = id;
  const dir = songDir(id);
  const wavPath = path.join(dir, 'listen.wav');
  fs.writeFileSync(wavPath, Buffer.from(wav));
  // Song with piano: pull the piano out of the full mix first (about 1 s of work per 4 s of song).
  let listenPath = wavPath;
  if (mode === 'song') {
    progress('separating', { sep: 0, of: 0 });
    const pianoPath = path.join(dir, 'piano.wav');
    await run(process.execPath, [BIN.separate, wavPath, pianoPath, BIN.sepModel], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      onOut: chunk => {
        for (const l of String(chunk).split('\n')) if (l.startsWith('{"sep"')) {
          try { const j = JSON.parse(l); progress('separating', { sep: j.sep, of: j.of }); } catch {}
        }
      },
    });
    listenPath = pianoPath;
  }
  progress('writing', { seg: 0, of: 0, notes: [] });
  const midiPath = path.join(dir, 'song.mid');
  // neothesia-ai (Lento's patched build) prints one JSON line per 16 s chunk with that chunk's new notes.
  let buf = '';
  await run(BIN.transcribe, ['-m', BIN.model, '-i', listenPath, '-o', midiPath], {
    onOut: chunk => {
      buf += chunk;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) if (l.startsWith('{"seg"')) {
        try {
          const j = JSON.parse(l);
          progress('writing', { seg: j.seg, of: j.of, notes: j.notes.map(([p, s, e, v]) => ({ p, s, e, v })) });
        } catch {}
      }
    },
  });
  // keep the library lean: working WAVs go to the system temp folder (macOS clears it), never deleted here
  for (const f of ['listen.wav', 'piano.wav']) {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) fs.renameSync(p, path.join(app.getPath('temp'), `lento-${id}-${f}`));
  }
  const { notes, pedal, duration } = midiToNotes(midiPath);
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({ notes, pedal }));
  const audioFile = fs.readdirSync(dir).find(f => f.startsWith('audio.'));
  const song = { id, title, artist, url, mode: mode || 'solo', duration: Math.max(duration, +(audioDuration || 0).toFixed(2)), noteCount: notes.length,
    created: new Date().toISOString(), audio: audioFile, midi: 'song.mid' };
  fs.writeFileSync(path.join(dir, 'song.json'), JSON.stringify(song, null, 1));
  progress('done', { id });
  return song;
});

ipcMain.handle('lento:library', async () => {
  if (!fs.existsSync(LIB())) return [];
  return fs.readdirSync(LIB()).map(readSong).filter(Boolean).sort((a, b) => b.created.localeCompare(a.created));
});

ipcMain.handle('lento:song', async (_e, id) => {
  const song = readSong(id);
  if (!song) return null;
  const { notes, pedal } = JSON.parse(fs.readFileSync(path.join(songDir(id), 'notes.json'), 'utf8'));
  return { ...song, notes, pedal, audioPath: song.audio ? path.join(songDir(id), song.audio) : null, ...readSheet(id) };
});

// ---------- sheet music ----------
// Beside a song: score.musicxml (the notation, as it stands now), score.first.musicxml (as it was first read) and score.json
// (which played note became which printed note, and how it was made). notes.json is the performance: for a song somebody
// played it is written once and never touched again. Only a song that began as a page has its notes made from the page.
const goodId = id => { if (!/^[\w-]{4,64}$/.test(String(id))) throw new Error('Unknown song.'); return id; };
const goodName = n => path.basename(String(n)).replace(/[\0/:\\]/g, '_').replace(/^\.+/, '').slice(-120) || 'file';
function writeSafely(file, data) { fs.writeFileSync(file + '.new', data); fs.renameSync(file + '.new', file); }   // never a half-written file
function readSheet(id) {
  const dir = songDir(id), xml = path.join(dir, 'score.musicxml'); if (!fs.existsSync(xml)) return {};
  let sheet = {}; try { sheet = JSON.parse(fs.readFileSync(path.join(dir, 'score.json'), 'utf8')); } catch {}
  const src = path.join(dir, 'sources'); return { score: fs.readFileSync(xml, 'utf8'), sheet, sources: fs.existsSync(src) ? fs.readdirSync(src) : [] };
}
function writeSheet(id, { score, sheet, title, artist, notes, pedal, midi, duration }) {
  const dir = songDir(goodId(id)), song = readSong(id); if (!song) throw new Error('That song is not in your library.');
  const xml = path.join(dir, 'score.musicxml'), first = path.join(dir, 'score.first.musicxml');
  if (score) { writeSafely(xml, score); if (!fs.existsSync(first)) writeSafely(first, score); song.hasSheet = true; }
  if (sheet) writeSafely(path.join(dir, 'score.json'), JSON.stringify(sheet));
  if (song.sheetOnly && notes) { writeSafely(path.join(dir, 'notes.json'), JSON.stringify({ notes, pedal: pedal || [] })); if (midi) writeSafely(path.join(dir, 'song.mid'), Buffer.from(midi)); song.duration = duration || song.duration; song.noteCount = notes.length; }
  if (title) song.title = String(title).slice(0, 200); if (artist !== undefined) song.artist = String(artist || '').slice(0, 200);
  writeSafely(path.join(dir, 'song.json'), JSON.stringify(song, null, 1)); return song;
}
ipcMain.handle('lento:save-score', async (_e, p) => writeSheet(p.id, p));
// A new song from a file of notes: MIDI (a performance), or a page (MusicXML, PDF, photos).
ipcMain.handle('lento:new-sheet', async (_e, p) => {
  const id = crypto.randomBytes(5).toString('hex'), dir = songDir(id); fs.mkdirSync(path.join(dir, 'sources'), { recursive: true });
  for (const [i, f] of (p.files || []).entries()) fs.writeFileSync(path.join(dir, 'sources', `${i + 1}-${goodName(f.name)}`), Buffer.from(f.bytes));
  fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({ notes: p.notes, pedal: p.pedal || [] })); fs.writeFileSync(path.join(dir, 'song.mid'), Buffer.from(p.midi));
  const song = { id, title: p.title || 'Untitled', artist: p.artist || '', url: null, mode: 'solo', from: p.from, sheetOnly: !!p.sheetOnly, duration: p.duration, noteCount: p.notes.length, created: new Date().toISOString(), audio: null, midi: 'song.mid' };
  fs.writeFileSync(path.join(dir, 'song.json'), JSON.stringify(song, null, 1)); return p.score ? writeSheet(id, { score: p.score, sheet: p.sheet }) : song;
});
ipcMain.handle('lento:pick-files', async () => {
  const audio = ['mp3', 'm4a', 'wav', 'aiff', 'aif', 'flac', 'ogg', 'opus', 'mp4', 'mov', 'webm', 'aac'], notes = ['mid', 'midi', 'musicxml', 'xml', 'mxl'], paper = ['pdf', 'png', 'jpg', 'jpeg', 'heic', 'heif', 'webp', 'tif', 'tiff'];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Music', extensions: [...audio, ...notes, ...paper] }, { name: 'Recordings', extensions: audio }, { name: 'MIDI and MusicXML', extensions: notes }, { name: 'Sheet music, PDF or photos', extensions: paper }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('lento:sources', async (_e, id) => { const d = path.join(songDir(goodId(id)), 'sources'); return !fs.existsSync(d) ? [] : fs.readdirSync(d).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).map(name => ({ name, bytes: new Uint8Array(fs.readFileSync(path.join(d, name))) })); });
// iPhone photos are HEIC, which Chromium cannot open. macOS can, with its own tool, on this machine.
ipcMain.handle('lento:to-jpeg', async (_e, { name, bytes }) => {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'lento-photo-')), a = path.join(dir, 'in' + path.extname(goodName(name))), b = path.join(dir, 'out.jpg');
  fs.writeFileSync(a, Buffer.from(bytes)); await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', a, '--out', b]); return new Uint8Array(fs.readFileSync(b));
});
// Every file that leaves Lento goes through here, so it always gets a name any computer accepts and always ends in the right letters.
// Without the ending a Mac cannot tell what a file is and offers nothing to open it with.
const saved = new Set();
async function saveAs(title, ext, kind, bytes) {
  const clean = String(title || '').normalize('NFC').replace(/[\0-\x1f\x7f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100).trim() || 'Untitled', end = '.' + ext;
  const r = await dialog.showSaveDialog(win, { defaultPath: clean + end, filters: [{ name: kind, extensions: [ext] }], properties: ['createDirectory', 'showOverwriteConfirmation'] });
  if (r.canceled || !r.filePath) return null;
  let file = r.filePath; if (!file.toLowerCase().endsWith(end)) { file += end; for (let n = 2; fs.existsSync(file); n++) file = `${r.filePath} ${n}${end}`; }   // the dialog did not ask about this name, so nothing is written over
  fs.writeFileSync(file, Buffer.from(bytes)); saved.add(file); return file;
}
ipcMain.handle('lento:export-file', (_e, { name, bytes, kind }) => { const ext = path.extname(name).slice(1).toLowerCase(); if (!/^(mid|musicxml|pdf)$/.test(ext)) throw new Error('Unknown kind of file.'); return saveAs(path.basename(name, path.extname(name)), ext, kind || 'File', bytes); });
ipcMain.handle('lento:reveal', (_e, file) => { if (saved.has(file) && fs.existsSync(file)) shell.showItemInFolder(file); });   // only what was just saved

ipcMain.handle('lento:read-file', async (_e, p) => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });   // small files share one buffer in Node

// What this build can do. 'song' (pull the piano out of a full song) turns on once separation ships.
ipcMain.handle('lento:caps', async () => ({ song: SONG_MODE || process.env.LENTO_SONG === '1', youtube: true, sheet: true, omr: fs.existsSync(OMR) }));

// Dev/import: LENTO_IMPORT=<json file> copies existing transcriptions into the library, then quits.
// JSON: [{ "midi": "/path/song.mid", "audio": "/path/original.opus", "title": "...", "artist": "...", "mode": "solo" }]
async function importSongs(listPath) {
  const list = JSON.parse(fs.readFileSync(listPath, 'utf8'));
  for (const it of list) {
    const id = crypto.randomBytes(5).toString('hex'), dir = songDir(id);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(it.midi, path.join(dir, 'song.mid'));
    const audio = 'audio' + path.extname(it.audio).toLowerCase();
    fs.copyFileSync(it.audio, path.join(dir, audio));
    const { notes, pedal, duration } = midiToNotes(path.join(dir, 'song.mid'));
    fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({ notes, pedal }));
    const song = { id, title: it.title, artist: it.artist || '', url: it.url || null, mode: it.mode || 'solo', duration,
      noteCount: notes.length, created: new Date(Date.now() - list.indexOf(it) * 60000).toISOString(), audio, midi: 'song.mid' };
    fs.writeFileSync(path.join(dir, 'song.json'), JSON.stringify(song, null, 1));
    console.log('imported', it.title, notes.length, 'notes ->', dir);
  }
}

ipcMain.handle('lento:pick-file', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'],
    filters: [{ name: 'Audio or video', extensions: ['mp3', 'm4a', 'wav', 'aiff', 'aif', 'flac', 'ogg', 'opus', 'mp4', 'mov', 'webm', 'aac'] }] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('lento:export-midi', async (_e, id) => {
  const song = readSong(id);
  return saveAs(song.title, 'mid', 'MIDI', fs.readFileSync(path.join(songDir(id), 'song.mid')));
});

ipcMain.handle('lento:remove', async (_e, id) => {
  // Never hard-delete: move to the OS Trash so it can be restored.
  await shell.trashItem(songDir(id));
  return true;
});

// lento://app/<file> serves the renderer folder; lento://app/library/<id>/<file> serves a song's files (same origin).
// A real scheme (not file://) so fetch() and <audio> seeking work, and nothing outside these two folders is reachable.
protocol.registerSchemesAsPrivileged([{ scheme: 'lento', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
function serveLento() {
  protocol.handle('lento', req => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname);
    if (rel === '/__selftest.html' && process.env.LENTO_SELFTEST) return net.fetch(pathToFileURL(path.join(__dirname, 'selftest.html')).toString());
    const isLib = rel.startsWith('/library/'), isOmr = rel.startsWith('/omr/');
    const root = isLib ? LIB() : isOmr ? OMR : path.join(__dirname, 'renderer');
    const file = path.normalize(path.join(root, isLib ? rel.slice('/library'.length) : isOmr ? rel.slice('/omr'.length) : rel));
    if (file !== root && !file.startsWith(root + path.sep)) return new Response('no', { status: 403 });
    if (isLib) return serveRange(file, req);
    return net.fetch(pathToFileURL(file).toString(), { headers: req.headers });
  });
}
// <audio> can only jump to a point in a file when the server answers byte ranges (206 + Content-Range). net.fetch(file://)
// ignores Range and answers 200, so in Recording mode a click on the song strip could not move the recording (his 11-23
// bug report). Library files (the songs' recordings) are served here with real ranges.
const MIME = { '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.oga': 'audio/ogg', '.webm': 'audio/webm',
  '.aac': 'audio/aac', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.mid': 'audio/midi', '.json': 'application/json' };
function serveRange(file, req) {
  let size;
  try { const st = fs.statSync(file); if (!st.isFile()) throw new Error('not a file'); size = st.size; } catch { return new Response('not found', { status: 404 }); }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const body = (start, end) => Readable.toWeb(fs.createReadStream(file, { start, end }));
  const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('range') || '').trim());
  if (!m || (m[1] === '' && m[2] === '') || size === 0) {
    return new Response(size ? body(0, size - 1) : null, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  }
  let start, end;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; } // the last N bytes
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(body(start, end), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1),
    'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' } });
}

// Dev self-test: LENTO_SELFTEST=<link or file> runs one song through the pipeline, prints the result, quits.
if (process.env.LENTO_USERDATA) app.setPath('userData', process.env.LENTO_USERDATA);
app.whenReady().then(async () => {
  if (process.env.LENTO_IMPORT) { await importSongs(process.env.LENTO_IMPORT); console.log('userData', app.getPath('userData')); app.quit(); return; }
  serveLento();
  createWindow();
  if (process.env.LENTO_SELFTEST) {
    win.webContents.on('console-message', (e) => {
      const msg = e.message || '';
      console.log('[page] ' + msg);
      if (/^(RESULT|ERROR)/.test(msg)) { console.log(msg); app.quit(); }
    });
  }
});
app.on('window-all-closed', () => app.quit());
