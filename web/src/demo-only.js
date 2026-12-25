// The public demo: the Mac app's own screens with one song in them and nothing to import. It stands in for the Mac app's preload.js.
// (The full version that listens in the browser is lento-web.js; web/build.mjs without --live still makes it, for the tests.)
(function () {
  const ID = 'demo-clair-de-lune', $ = (s) => document.querySelector(s), json = async (f) => (await fetch('demo/' + f)).json();
  let data, sheet, kept = null;                 // corrections to the notes last until the page is closed
  const song = async () => (data ||= await json('clair-de-lune.json'));

  // A link or a file says what the demo is, and where the real one is.
  function tell() {
    const m = $('#linkmsg'), a = document.createElement('a'); a.href = '../../#download'; a.target = '_top'; a.textContent = 'Download Lento';
    m.replaceChildren('This demo only plays Clair de lune. ', a, ' to use YouTube links and your own files.');
  }
  for (const e of ['dragenter', 'dragover', 'dragleave', 'drop']) window.addEventListener(e, (x) => { x.preventDefault(); x.stopImmediatePropagation(); if (e === 'drop') tell(); }, true);

  const link = (e) => { if (!e.target.closest?.(e.type === 'click' ? '#go' : '#link') || (e.key && e.key !== 'Enter')) return; e.preventDefault(); e.stopImmediatePropagation(); if ($('#link').value.trim()) tell(); };
  for (const e of ['click', 'keydown']) window.addEventListener(e, link, true);

  window.lento = {
    caps: async () => ({ song: true, youtube: true, web: true, sheet: true, omr: true }),
    onProgress() {},
    pathForFile: () => null,
    pickFiles: async () => { tell(); return []; },
    library: async () => { $('#aboutline').textContent = 'Lento writes down every note a piano plays, on your own Mac. Made by Dylan Gutowski.'; return [(await song()).song]; },
    song: async () => { const d = await song(), s = kept || (sheet ||= await json('clair-de-lune.score.json').catch(() => ({}))); return { ...d.song, notes: d.notes, pedal: d.pedal, audioUrl: 'demo/' + d.song.audio, score: s.score || null, sheet: s.sheet || null }; },
    saveScore: async (p) => { kept = { score: p.score, sheet: p.sheet }; return true; },
    exportMidi: async () => save('Clair de lune.mid', await (await fetch('demo/clair-de-lune.mid')).arrayBuffer(), 'audio/midi'),
    exportFile: async ({ name, bytes, kind }) => save(name, bytes, { MIDI: 'audio/midi', PDF: 'application/pdf' }[kind] || 'application/vnd.recordare.musicxml+xml'),
    sources: async () => [], remove: async () => true, selftest: null, selfmode: null,
  };
  function save(name, bytes, type) {
    const a = document.createElement('a'); a.download = name.replace(/[\0-\x1f\x7f/\\:*?"<>|]+/g, ' ').trim() || 'Clair de lune'; a.href = URL.createObjectURL(new Blob([bytes], { type })); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); return a.download;
  }
})();
