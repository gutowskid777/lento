'use strict';
// Written by Codex. A song gets one palette. Each note keeps its paint through
// seeks, repeats, resizing and hand muting, including both scrubber layers.
const Colors = (() => {
  const modes = ['single','hands','gradient'];
  const defaults = () => ({
    mode: Neon.enabled ? 'single' : 'hands',
    single: ['#00e6e1'], hands: [COL.L,COL.R],
    gradient: [COL.L,'#8985ff','#ff7199'],
    gradientCount: 3
  });
  const valid = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
  const rgb = hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  const hexOf = values => '#' + values.map(n => Math.round(n).toString(16).padStart(2,'0')).join('');
  const mix = (a,b,t) => hexOf(a.map((v,i) => v+(b[i]-v)*t));
  const white = [255,255,255], black = [0,0,0];
  let song, config, storageKey, low, high, palette, panel, trigger;
  const paints = new Map(), pitches = [];
  const held = [], next = [], classic = new Float32Array(88*3);
  function paint(hex) {
    if (!paints.has(hex)) {
      const color = rgb(hex);
      paints.set(hex,{hex, rgb:color, light:mix(color,white,.34), dark:mix(color,black,.2), ink:onPaper(hex)});
    }
    return paints.get(hex);
  }
  // The same colour as an ink: dark enough to read on white paper (3.6 to 1), never darker than that needs.
  function onPaper(hex) {
    const c = hexLin(hex), y = .2126*c[0]+.7152*c[1]+.0722*c[2], k = Math.min(1,(1.05/3.6-.05)/Math.max(y,1e-4));
    return hexOf(c.map(v => 255*unlin(v*k)));
  }
  const unlin = v => v <= .0031308 ? 12.92*v : 1.055*Math.pow(v,1/2.4)-.055;
  // Two colours mixed the way the eye does it (OKLab), so the middle stays as bright as the ends.
  function blend(a,b,t) {
    const lab = hex => { const [r,g,b] = hexLin(hex);
      const l = Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b), m = Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b), s = Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
      return [.2104542553*l+.793617785*m-.0040720468*s, 1.9779984951*l-2.428592205*m+.4505937099*s, .0259040371*l+.7827717662*m-.808675766*s]; };
    const p = lab(a), q = lab(b), [L,A,B] = p.map((v,i) => v+(q[i]-v)*t);
    const l = (L+.3963377774*A+.2158037573*B)**3, m = (L-.1055613458*A-.0638541728*B)**3, s = (L-.0894841775*A-1.291485548*B)**3;
    return hexOf([4.0767416621*l-3.3077115913*m+.2309699292*s, -1.2684380046*l+2.6097574011*m-.3413193965*s, -.0041960863*l-.7034186147*m+1.707614701*s].map(v => 255*clamp(unlin(Math.max(0,v)),0,1)));
  }
  // How much of each key belongs to the right hand in this song: 0 where only the left plays, 1 where only the right does,
  // and a slow fade over the keys they share.
  function handsAcross() {
    const own = [new Float32Array(88),new Float32Array(88)], soft = [new Float32Array(88),new Float32Array(88)], share = [];
    for (const n of song.notes) own[n.h][n.k]++;
    for (const h of [0,1]) for (let k=0;k<88;k++) for (let d=-9;d<=9;d++) if (own[h][k+d]) soft[h][k] += Math.min(own[h][k+d],24)*Math.exp(-d*d/18);
    for (let k=0;k<88;k++) { const guess = 1/(1+Math.exp(-(k-39)/2)); share[k] = (soft[1][k]+.05*guess)/(soft[0][k]+soft[1][k]+.05); }
    // left to right it only ever turns towards the right hand, even where the hands cross
    const up = [], down = []; for (let k=0;k<88;k++) up[k] = Math.max(share[k],up[k-1] ?? 0); for (let k=87;k>=0;k--) down[k] = Math.min(share[k],down[k+1] ?? 1);
    return share.map((_,k) => clamp(((up[k]+down[k])/2-.03)/.94,0,1));
  }
  function ramp(t) {
    const u = clamp(t,0,1)*(palette.length-1);
    const i = Math.min(Math.floor(u),palette.length-2);
    return mix(palette[i].rgb,palette[i+1].rgb,u-i);
  }
  function key(k) {
    if (!config) return paint(Neon.enabled ? '#00e6e1' : k < 39 ? COL.L : COL.R);   // the home screen, before any song
    if (config.mode !== 'single') return pitches[k];
    return palette[0];
  }
  function assign() {
    paints.clear();
    const mode = config.mode, colors = config[mode];
    const active = mode === 'gradient' && config.gradientCount === 2 ? [colors[0],colors[2]] : colors;
    palette = active.map(paint);
    if (mode === 'gradient') for (let k=0;k<88;k++) pitches[k] = paint(ramp((k-low)/(high-low)));
    // The Classic particle shader carries a palette index with each spark.
    if (mode === 'hands') handsAcross().forEach((t,k) => { pitches[k] = t === 0 ? palette[0] : t === 1 ? palette[1] : paint(blend(palette[0].hex,palette[1].hex,t)); });
    const table = mode === 'single' ? palette : pitches;
    for (let i=0;i<88;i++) {
      const p = table[Math.min(i,table.length-1)];
      classic.set(hexLin(p.hex),3*i);
      if (p.index === undefined) p.index = i/87;
    }
    if (mode === 'hands') for (const [i,p] of [[0,palette[0]],[87,palette[1]]]) if (p.index === undefined) { classic.set(hexLin(p.hex),3*i); p.index = i/87; }
    for (const n of song.notes) n.paint = mode === 'hands' ? palette[n.h] : key(n.k);
  }
  function load(value) {
    selected = 0; song = value; held.length = next.length = 0;
    low = 87; high = 0;
    for (const n of song.notes) { low = Math.min(low,n.k); high = Math.max(high,n.k); }
    if (low >= high) { low = 0; high = 87; }
    config = defaults();
    storageKey = song.id ? 'lento.colors.v1.'+song.id : null;
    try {
      const saved = storageKey && JSON.parse(localStorage.getItem(storageKey));
      if (saved) {
        // Older songs in a retired mode keep their other saved palettes.
        config.mode = modes.includes(saved.mode) ? saved.mode : 'single';
        for (const m of modes) {
          if (Array.isArray(saved[m]) && saved[m].length === config[m].length && saved[m].every(valid)) config[m] = saved[m];
        }
        if (saved.gradientCount === 2) config.gradientCount = 2;
      }
    } catch { /* Local storage can be disabled. */ }
    assign();
    if (panel) { close(); sync(); }
  }
  function change() {
    assign(); sync(); buildPrint();
    try { if (storageKey) localStorage.setItem(storageKey,JSON.stringify(config)); } catch {}
  }
  let selected = 0;
  const presets = {
    Aqua:'#00e6e1', Mint:'#3ccab0', Sky:'#4ca7ff', Violet:'#8985ff', Rose:'#ff7199',
    Red:'#ff4059', Coral:'#ff795d', Amber:'#ff9c43', Gold:'#f2a93b', Ivory:'#fff7df'
  };
  // Only completed imports enter the draw. LIB is newest first and excludes
  // deleted songs. Count visible stops, including older unsaved defaults.
  function choosePreset(library) {
    try {
      const counts = new Map(Object.values(presets).map(hex => [hex,0]));
      let previous;
      for (const item of library) {
        let saved;
        try { saved = JSON.parse(localStorage.getItem('lento.colors.v1.' + item.id)); } catch {}
        const mode = modes.includes(saved?.mode) ? saved.mode : saved ? 'single' : defaults().mode;
        const stops = Array.isArray(saved?.[mode]) ? saved[mode] : defaults()[mode];
        const active = mode === 'gradient' && saved.gradientCount === 2 ? [stops[0], stops[2]] : stops;
        const used = new Set(active.filter(valid).map(hex => hex.toLowerCase()));
        previous ??= used;
        for (const hex of used) if (counts.has(hex)) counts.set(hex,counts.get(hex)+1);
      }
      const available = [...counts.keys()].filter(hex => !previous?.has(hex));
      const min = Math.min(...available.map(hex => counts.get(hex)));
      const pool = available.filter(hex => counts.get(hex) === min);
      return pool[Math.floor(Math.random()*pool.length)] || defaults().single[0];
    } catch { return defaults().single[0]; }
  }
  function imported(id, color) {
    const key = 'lento.colors.v1.' + id;
    try {
      if (!id || localStorage.getItem(key) !== null) return;
      localStorage.setItem(key,JSON.stringify({ ...defaults(), mode:'single', single:[color] }));
    } catch { /* A storage failure must never turn a completed import into an error. */ }
  }
  function sync() {
    const mode = config.mode, count = palette.length, gradient = mode === 'gradient';
    const names = mode === 'hands' ? ['Left hand','Right hand'] : gradient
      ? (count === 3 ? ['Low','Middle','High'] : ['Low','High']) : ['Note'];
    const colors = palette.map(p => p.hex);
    $('#hand-split').hidden = mode !== 'hands';
    $('#color-slots').hidden = count === 1;
    $('#color-band').hidden = $('#color-options').hidden = !gradient;
    if (gradient) $('#color-band').style.background = 'linear-gradient(90deg,'+colors.join(',')+')';
    $('#color-count').textContent = count === 2 ? '+ Add middle color' : 'Use two colors';
    for (const b of $$('#color-modes button')) b.setAttribute('aria-pressed',String(b.dataset.mode === mode));
    $$('.color-slot').forEach((slot,i) => {
      slot.hidden = i >= count;
      slot.setAttribute('aria-pressed',String(i === selected));
      if (slot.hidden) return;
      slot.textContent = names[i];
      slot.style.setProperty('--swatch',colors[i]);
    });
    const color = colors[selected].toLowerCase();
    const picker = $('#color-picker'), text = $('#color-hex');
    picker.setAttribute('aria-label',names[selected]+' custom color');
    text.setAttribute('aria-label',names[selected]+' hex value');
    picker.value = color;
    if (document.activeElement !== text) text.value = color.toUpperCase();
    for (const b of $$('.color-presets button')) b.setAttribute('aria-pressed',String(b.dataset.hex === color));
    $('.color-presets').setAttribute('aria-label',names[selected]+' presets');
  }
  function set(hex) {
    // In two-stop mode the stored middle color is dormant. Editing the
    // high end must keep that middle stop intact for the next switch.
    const last = selected === 1 && config.mode === 'gradient' && config.gradientCount === 2;
    config[config.mode][last ? 2 : selected] = hex;
    change();
  }
  function close(focus=false) {
    panel.hidden = true; trigger.setAttribute('aria-expanded','false');
    if (focus) trigger.focus();
  }
  function init() {
    panel = $('#settings-panel'); trigger = $('#settings');
    trigger.addEventListener('click',() => {
      if (!panel.hidden) return close();
      panel.hidden = false;
      trigger.setAttribute('aria-expanded','true');
      panel.scrollTop = 0;
      $('#settings-close').focus({preventScroll:true});
    });
    $('#settings-close').onclick = () => close(true);
    const outside = e => {
      if (!panel.hidden && !e.target.closest('.player-settings')) close();
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside);
    for (const b of $$('#color-modes button')) b.onclick = () => {
      if (config.mode === b.dataset.mode) return;
      selected = 0; config.mode = b.dataset.mode; change();
    };
    for (let i=0;i<3;i++) {
      const b = document.createElement('button');
      b.className = 'color-slot';
      b.onclick = () => { selected = i; sync(); };
      $('#color-slots').appendChild(b);
    }
    for (const [name,hex] of Object.entries(presets)) {
      const b = document.createElement('button');
      b.title = name; b.setAttribute('aria-label',name); b.dataset.hex = hex;
      b.style.setProperty('--swatch',hex);
      b.onclick = () => set(hex);
      $('.color-presets').appendChild(b);
    }
    const picker = $('#color-picker'), text = $('#color-hex');
    picker.addEventListener('input',() => set(picker.value));
    text.addEventListener('focus',() => text.select());
    text.addEventListener('input',() => {
      const hex = '#'+text.value.replace(/^#/,'');
      if (valid(hex)) set(hex);
    });
    text.addEventListener('blur',() => { text.value = picker.value.toUpperCase(); });
    text.addEventListener('keydown',e => { if (e.key === 'Enter') text.blur(); });
    $('#color-count').onclick = () => {
      config.gradientCount = palette.length === 3 ? 2 : 3;
      if (selected > 0) selected = config.gradientCount-1;
      change();
    };
    $('#color-flip').onclick = () => { config.gradient.reverse(); change(); };
    $('#color-reset').onclick = () => { selected = 0; config = defaults(); change(); };
  }
  return { init, load, blend, choosePreset, imported, key, held, next, classic, close, get open(){return panel && !panel.hidden;},
    get palette(){return palette;}, get mode(){return config.mode;}, get range(){return [low,high];} };
})();
