// Lento website: the same window.lento API the Mac app's preload.js exposes, implemented in the browser.
// Files never leave the visitor's computer: audio is decoded in the page, the engine runs in a Web Worker,
// and songs are kept in IndexedDB. A confirmed video ID goes to the download service.
(function () {
  // Keep an immediate way into the local import flow if YouTube declines a link.
  const fallback = document.createElement('button');
  fallback.id = 'choose-recording';
  fallback.className = 'go';
  fallback.textContent = 'Choose a file';
  fallback.hidden = true;
  fallback.onclick = () => document.getElementById('pick').click();
  document.getElementById('wretry').before(fallback);

  const files = new Map();          // token -> File (picked or dropped)
  const jobFile = new Map();        // song id -> File, between fetch() and transcribe()
  const listeners = [];
  const pending = new Map();        // job -> { resolve, reject }
  let tokenSeq = 0;

  const worker = new Worker('engine/worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { const { type, ...p } = data; listeners.forEach((cb) => cb(p)); return; }
    const job = pending.get(data.job);
    if (data.type === 'done' && job) { pending.delete(data.job); job.resolve(data); }
    if (data.type === 'error') { jobFile.delete(data.job); if (job) { pending.delete(data.job); job.reject(new Error(data.message)); } else console.warn('Lento engine:', data.message); }
  };
  // Fetch the models only once a visitor shows they are about to use Lento (drags a file over the page, opens the
  // picker, or drops), not on page open: most visits only look around or play the demo, and the models are ~58 MB.
  let warmed = false;
  const warm = () => { if (!warmed) { warmed = true; worker.postMessage({ type: 'warm' }); } };
  window.addEventListener('dragenter', warm);

  // ---------- IndexedDB: songs (metadata) and data (notes, pedal, midi, audio) ----------
  const dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('lento', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('data', { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  async function tx(store, mode, fn) {
    const db = await dbp;
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode), s = t.objectStore(store), r = fn(s);
      t.oncomplete = () => resolve(r && r.result); t.onerror = () => reject(t.error);
    });
  }

  // ---------- the demo song (a public-domain recording, served as static files) ----------
  const DEMO = 'demo-clair-de-lune';
  let demoData = null;
  const demoHidden = () => localStorage.getItem('lento-demo-hidden') === '1';
  async function demo() { return demoData || (demoData = await (await fetch('demo/clair-de-lune.json')).json()); }
  // Its sheet music, written by Lento from the recording with the beats set by hand (9/8, checked against the 1905 print).
  let demoSheet = null;
  async function demoScore() { try { return demoSheet || (demoSheet = await (await fetch('demo/clair-de-lune.score.json')).json()); } catch { return {}; } }

  function readWav(buf) {
    const v = new DataView(buf); let o = 12, ch = 2, data = null, len = 0;
    while (o + 8 <= v.byteLength) {
      const id = String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)), sz = v.getUint32(o + 4, true);
      if (id === 'fmt ') ch = v.getUint16(o + 10, true);
      if (id === 'data') { data = o + 8; len = sz; }
      o += 8 + sz + (sz & 1);
    }
    const n = len / 2 / ch, L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = v.getInt16(data + i * ch * 2, true) / 32768; R[i] = v.getInt16(data + (i * ch + (ch > 1 ? 1 : 0)) * 2, true) / 32768; }
    return [L, R];
  }

  // The token ends in the file's name: the working screen shows the last part of it (app.js shortSource), as the Mac app shows a path.
  // Sheet music needs none of the listening models.
  const NOTES = /\.(mid|midi|kar|smf|musicxml|xml|mxl|pdf|png|jpe?g|webp|heic|heif|avif|gif|bmp|tiff?)$/i;
  const readable = '.mid,.midi,.musicxml,.xml,.mxl,.pdf,image/*';
  const save = (name, bytes, type) => {
    const a = document.createElement('a');
    // a name every computer accepts, always ending in the right letters
    const [, stem, ext] = /^(.*?)(\.[a-z0-9]+)$/is.exec(name) || [, name, ''];
    a.download = (stem.normalize('NFC').replace(/[\0-\x1f\x7f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100).trim() || 'Untitled') + ext;
    a.href = URL.createObjectURL(new Blob([bytes], { type })); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);   // Safari asks first, and the file has to still be there when the answer comes
    return a.download;
  };
  function tokenFor(file) { const t = 'file:' + (++tokenSeq) + '/' + file.name; files.set(t, file); return t; }

  window.lento = {
    caps: async () => ({ song: true, youtube: !!window.LENTO_LINKS, web: true, sheet: true, omr: window.LENTO_NO_PAGES ? false : window.LENTO_OMR || 'omr/' }),
    onProgress: (cb) => listeners.push(cb),
    pathForFile: (file) => { if (!NOTES.test(file.name)) warm(); return tokenFor(file); },
    pickFiles: () => new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file'; input.multiple = true; input.accept = 'audio/*,video/*,.m4a,.mp3,.wav,.aif,.aiff,.flac,.ogg,.opus,.aac,.mp4,.mov,.webm,' + readable;
      input.onchange = () => { const list = [...input.files]; if (list.some((f) => !NOTES.test(f.name))) warm(); resolve(list.map(tokenFor)); };
      input.oncancel = () => resolve([]);
      input.click();
    }),
    pickFile: () => new Promise((resolve) => {
      warm();
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'audio/*,video/*,.m4a,.mp3,.wav,.aif,.aiff,.flac,.ogg,.opus,.aac,.mp4,.mov,.webm';
      input.onchange = () => resolve(input.files[0] ? tokenFor(input.files[0]) : null);
      input.oncancel = () => resolve(null);
      input.click();
    }),

    fetch: async (token) => {
      warm();
      let file = files.get(token), artist = '', url = null;
      fallback.hidden = !!file;
      document.getElementById('wretry').className = file ? 'go' : 'btn';
      if (!file) {
        const video = youtubeId(token);
        if (!window.LENTO_LINKS || !video) throw new Error('YouTube: Paste a link to one YouTube video.');
        const response = await fetch('/api/youtube', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:video, confirmed:true}), signal:AbortSignal.timeout(120000)
        });
        if (!response.ok) {
          const {error} = await response.json().catch(() => ({}));
          const reason = {
            duration:'Choose a recording up to 15 minutes long, or use a local file.',
            size:'Audio exceeds 20 MB. Choose a file from your computer instead.',
            busy:'The import service is busy. Try again in a minute.',
            blocked:'YouTube blocked this download. Choose the original recording or a copy exported from YouTube Studio.'
          };
          throw new Error('YouTube: ' + (reason[error] || 'Try a public video or choose a local recording.'));
        }
        const bytes = Number(response.headers.get('X-Lento-Bytes'));
        const audio = await response.blob();
        if (!bytes || audio.size !== bytes || !audio.type.startsWith('audio/'))
          throw new Error('YouTube: The audio transfer was interrupted. Retry or choose a file.');
        const title = decodeURIComponent(response.headers.get('X-Lento-Title') || video);
        artist = decodeURIComponent(response.headers.get('X-Lento-Artist') || '');
        file = new File([audio], title + (audio.type==='audio/mp4'?'.m4a':'.webm'), {type:audio.type});
        url = 'https://www.youtube.com/watch?v=' + video;
        token = 'youtube:' + video;
        files.set(token,file);
      }
      const id = Math.random().toString(16).slice(2, 12);
      jobFile.set(id, file);
      listeners.forEach((cb) => cb({ step: 'audio', job: id, pct: 100 }));
      return { id, audioPath: token, title: file.name.replace(/\.[^.]+$/, '') || 'Untitled', artist, url };
    },
    readFile: async (token) => {
      const file = files.get(token);
      if (token.startsWith('youtube:')) files.delete(token);
      return file.arrayBuffer();
    },

    transcribe: ({ id, wav, title, artist, url, mode, duration }) => new Promise((resolve, reject) => {
      const [left, right] = readWav(wav);
      pending.set(id, { reject, resolve: async (out) => {
        try {
          const file = jobFile.get(id); jobFile.delete(id);
          const song = { id, title, artist: artist || '', url: url || null, mode: mode || 'solo', duration: Math.max(duration || 0, out.notes.reduce((m, n) => Math.max(m, n.e), 0)),
            noteCount: out.notes.length, created: new Date().toISOString(), audio: file ? file.name : null };
          await tx('data', 'readwrite', (s) => s.put({ id, notes: out.notes, pedal: out.pedal, midi: out.midi, audioBlob: file || null }));
          await tx('songs', 'readwrite', (s) => s.put(song));
          listeners.forEach((cb) => cb({ step: 'done', job: id, id }));
          resolve(song);
        } catch (e) { reject(e); }
      } });
      worker.postMessage({ type: 'run', job: id, left, right, mode: mode || 'solo' }, [left.buffer, right.buffer]);
    }),

    library: async () => {
      const mine = (await tx('songs', 'readonly', (s) => s.getAll())) || [];
      mine.sort((a, b) => b.created.localeCompare(a.created));
      if (!demoHidden()) { try { mine.push((await demo()).song); } catch { /* offline */ } }
      return mine;
    },

    // A score from a file, a page or the editor. The files it came from stay beside it, in this browser only.
    newSheet: async (p) => {
      const id = [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const song = { id, title: p.title || 'Untitled', artist: p.artist || '', url: null, mode: 'solo', from: p.from, sheetOnly: !!p.sheetOnly, duration: p.duration,
        noteCount: p.notes.length, created: new Date().toISOString(), audio: null };
      await tx('data', 'readwrite', (s) => s.put({ id, notes: p.notes, pedal: p.pedal || [], midi: p.midi, audioBlob: null, score: p.score || null, sheet: p.sheet || null, sources: p.files || [] }));
      await tx('songs', 'readwrite', (s) => s.put(song));
      return song;
    },
    saveScore: async (p) => {
      const data = (await tx('data', 'readonly', (s) => s.get(p.id))) || { id: p.id }, meta = await tx('songs', 'readonly', (s) => s.get(p.id));
      if (data.score && !data.firstScore) data.firstScore = data.score;
      Object.assign(data, { score: p.score, sheet: p.sheet });
      if (meta && meta.sheetOnly && p.notes) Object.assign(data, { notes: p.notes, pedal: p.pedal || [], midi: p.midi || data.midi });
      await tx('data', 'readwrite', (s) => s.put(data));
      if (meta) {
        if (p.title !== undefined) meta.title = p.title || 'Untitled'; if (p.artist !== undefined) meta.artist = p.artist;
        if (meta.sheetOnly && p.notes) { meta.noteCount = p.notes.length; meta.duration = p.duration; }
        await tx('songs', 'readwrite', (s) => s.put(meta));
      }
      return meta || true;
    },
    sources: async (id) => ((await tx('data', 'readonly', (s) => s.get(id))) || {}).sources || [],
    exportFile: async ({ name, bytes, kind }) => save(name, bytes, { MIDI: 'audio/midi', PDF: 'application/pdf' }[kind] || 'application/vnd.recordare.musicxml+xml'),

    song: async (id) => {
      if (id === DEMO) { const d = await demo(), kept = (await tx('data', 'readonly', (s) => s.get(id))) || {}, own = kept.score ? {} : await demoScore(); return { ...d.song, notes: d.notes, pedal: d.pedal, audioUrl: 'demo/' + d.song.audio, score: kept.score || own.score || null, sheet: kept.sheet || own.sheet || null }; }
      const meta = await tx('songs', 'readonly', (s) => s.get(id)), data = await tx('data', 'readonly', (s) => s.get(id));
      if (!meta || !data) return null;
      return { ...meta, notes: data.notes, pedal: data.pedal, score: data.score || null, sheet: data.sheet || null, audioUrl: data.audioBlob ? URL.createObjectURL(data.audioBlob) : null };
    },

    exportMidi: async (id) => {
      let bytes, name;
      if (id === DEMO) { bytes = await (await fetch('demo/clair-de-lune.mid')).arrayBuffer(); name = 'Clair de lune.mid'; }
      else {
        const meta = await tx('songs', 'readonly', (s) => s.get(id)), data = await tx('data', 'readonly', (s) => s.get(id));
        bytes = data.midi; name = (meta.title || 'Lento') + '.mid';
      }
      return save(name, bytes, 'audio/midi');
    },

    remove: async (id) => {
      if (id === DEMO) { localStorage.setItem('lento-demo-hidden', '1'); return true; }
      await tx('songs', 'readwrite', (s) => s.delete(id)); await tx('data', 'readwrite', (s) => s.delete(id));
      return true;
    },

    selftest: null,
    selfmode: null,
  };
})();
