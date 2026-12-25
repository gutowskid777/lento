// Written by Codex. Run with app/node_modules/.bin/electron web/dev/colors-test.cjs [app.asar].
// The packaged renderer runs with its usual preload, a blank library and isolated preferences.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname,'../../app');
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'lento-colors-test-')));
ipcMain.handle('lento:caps',() => ({youtube:true,song:true}));
ipcMain.handle('lento:library',() => []);
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false, width:1280, height:800, webPreferences:{
    preload:path.join(root,'preload.js'), backgroundThrottling:false
  }});
  const run = code => win.webContents.executeJavaScript(code);
  win.webContents.setAudioMuted(true);
  const errors = [];
  win.webContents.on('console-message',e => {
    if (/Uncaught|Lento: the swarm is off/.test(e.message)) errors.push(e.message);
  });
  await win.loadFile(path.join(root,'renderer/index.html'));
  for (let i=0;i<100 && !await run('!!window.__lento');i++) await sleep(100);
  assert.ok(await run('!!window.__lento'),'player boot');
  const checks = await run(`(() => {
    const checks = [];
    function check(ok,name) { if (!ok) throw Error(name); checks.push(name); }
    function load(id) {
      const notes = Array.from({length:30},(_,i) => ({s:i,e:i+.72,p:36+(i%5)*12,v:85}));
      P.load(prepSong({id,title:'Colors',notes}));
      showSong(P.song); go('player'); P.seek(2.2); S.playerA = 1;
      if (!Neon.enabled) $('#neon').click();
      $('#settings').click();
    }
    function set(i,hex,kind='color') {
      if (Colors.mode!=='single') $$('.color-slot')[i].click();
      const el = $('.color-custom input[type='+kind+']');
      el.value=hex; el.dispatchEvent(new Event('input',{bubbles:true}));
    }
    const pattern = () => P.song.notes.map(n => n.paint.hex).join(',');
    const mode = name => $('#color-modes [data-mode='+name+']').click();
    // Compare the actual two cached scrubber images with each note.
    function stripMatches() {
      return [STRIP.dim,STRIP.lit].every(cv => {
        const c=cv.getContext('2d',{willReadFrequently:true});
        return P.song.notes.every(n => {
          const x=Math.floor((n.s+.35)*cv.width/P.song.dur);
          const y=Math.floor(view.dpr*(1.9+pitchFrac(n.p)*31));
          const px=c.getImageData(x,y,1,1).data;
          return px[3]>0 && n.paint.rgb.every((v,i) => Math.abs(px[i]-v)<5);
        });
      });
    }
    const library=[], picks=[];
    for (let i=0;i<30;i++) {
      const id='auto-'+i;
      const color=Colors.choosePreset(library);
      if(localStorage.getItem('lento.colors.v1.'+id)!==null) throw Error('premature save');
      Colors.imported(id,color);
      const saved=JSON.parse(localStorage.getItem('lento.colors.v1.'+id));
      if (saved.single[0]!==color||saved.mode!=='single'||saved.single[0]===picks.at(-1)) throw Error('adjacent repeat');
      picks.push(saved.single[0]);
      library.unshift({id});
    }
    check([0,10,20].every(i=>new Set(picks.slice(i,i+10)).size===10),'30 imports without premature repeats');
    Colors.imported('auto-0',picks[1]); load('auto-0');
    check(Colors.palette[0].hex===picks[0] && stripMatches(),'import stays the same after reopening');
    set(0,'#cd1234'); Colors.imported('auto-0',picks[1]); load('auto-0');
    check(Colors.palette[0].hex==='#cd1234','manual override survives');
    check(youtubeId('https://youtu.be/aqz-KE-bpKQ?t=3')==='aqz-KE-bpKQ' && !youtubeId('https://example.com/watch?v=aqz-KE-bpKQ'),'YouTube only');
    link.value='https://youtu.be/aqz-KE-bpKQ'; submitLink();
    check(!$('#rights').hidden && $('#rightsok').disabled,'confirmation required');
    $('#rightscheck').click(); link.value='https://youtu.be/BaW_jenozKc'; link.dispatchEvent(new Event('input'));
    check($('#rights').hidden && $('#rightsok').disabled && !pendingLink,'editing invalidates confirmation');
    link.value='';
    load('first'); mode('single'); set(0,'#ee2461');
    check(P.song.notes.every(n=>n.paint.hex==='#ee2461') && stripMatches(),'custom color and scrubber');
    const pick = (i,name) => {
      if (Colors.mode!=='single') $$('.color-slot')[i].click();
      $('.color-presets [aria-label='+name+']').click();
    };
    check($$('#color-modes button').map(b=>b.dataset.mode).join(',')==='single,hands,gradient' && !$('#color-shuffle'),'three modes only');
    pick(0,'Amber');
    check(P.song.notes[0].paint.hex==='#ff9c43','preset');
    mode('hands'); set(0,'#22ff55'); set(1,'#ff0055','text');
    check(P.song.notes.every(n=>n.paint.hex===(n.p<60?'#22ff55':'#ff0055')) && stripMatches(),'split hands and scrubber');
    const draw = () => { update(0); drawStage(); return stage.toDataURL(); };
    const before = draw(); set(1,'#203aff');
    check(draw() !== before && P.now()===2.2,'repaint while paused');
    pick(0,'Violet'); pick(1,'Gold');
    const hands = pattern();
    check(P.song.notes.every(n=>n.paint.hex===(n.p<60?'#8985ff':'#f2a93b')) && stripMatches(),'independent hand presets');
    check(!$('#hand-split').hidden && prepSong({notes:[{p:59,s:0,e:1},{p:60,s:0,e:1},{p:79,s:0,e:1}]}).notes.map(n=>n.h).join()==='0,1,1','middle C boundary');
    P.seek(19); P.seek(2.2); layoutAll();
    check(pattern()===hands && stripMatches(),'presets after seek and resize');
    load('second'); check(Colors.mode==='single','independent song');
    mode('gradient'); set(0,'#ff0000'); set(1,'#00ff00'); set(2,'#0000ff');
    check(pattern().startsWith('#ff0000,#808000,#00ff00,#008080,#0000ff') && stripMatches(),'low to high gradient and scrubber');
    $('#color-flip').click(); $('#color-count').click();
    check(pattern().startsWith('#0000ff,#4000bf,#800080,#bf0040,#ff0000') && stripMatches(),'reverse and two stops');
    pick(0,'Mint'); pick(1,'Rose');
    check(P.song.notes[0].paint.hex==='#3ccab0' && P.song.notes[4].paint.hex==='#ff7199' && stripMatches(),'two gradient presets');
    $('#color-count').click(); pick(1,'Ivory');
    check(P.song.notes[2].paint.hex==='#fff7df' && P.song.notes[4].paint.hex==='#ff7199' && stripMatches(),'middle gradient preset');
    check($$('.color-presets button').length===10 && $('.color-presets [aria-pressed=true]').title==='Ivory','one palette for the active stop');
    $$('.color-slot')[2].click();
    check($('.color-presets [aria-pressed=true]').title==='Rose' && $('#color-hex').value==='#FF7199','selecting high restores its swatch');
    $('#color-count').click();
    check($$('.color-slot')[1].getAttribute('aria-pressed')==='true' && $('#color-hex').value==='#FF7199','high stays selected with two stops');
    $('#color-count').click();
    check($('#color-hex').value==='#FF7199' && Colors.palette[1].hex==='#fff7df','hidden middle color preserved');
    $('#neon').click(); draw();
    check(!Neon.enabled && stripMatches() && R.palette===Colors.classic,'classic view');
    $('#neon').click(); load('first');
    check(Colors.mode==='hands' && pattern()===hands && stripMatches(),'saved hand presets');
    localStorage.setItem('lento.colors.v1.legacy',JSON.stringify({mode:'random',single:['#ab1234'],hands:['#ff0022','#2200ff']}));
    load('legacy');
    check(Colors.mode==='single' && Colors.palette[0].hex==='#ab1234' && stripMatches(),'retired mode fallback');
    mode('hands');
    check(Colors.palette[1].hex==='#2200ff','preserved previous custom colors');
    $('#color-reset').click();
    check(Colors.mode==='single' && Colors.palette[0].hex==='#00e6e1','reset');
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape'}));
    check(!Colors.open && S.screen==='player','dismiss without leaving');
    check($('#settings').getAttribute('aria-expanded')==='false' && $$('.hand').every(b=>!b.getClientRects().length),'hand switches hidden on toolbar');
    $('#settings').click();
    for (const b of $$('.hand')) {
      const i = +b.dataset.h;
      b.click();
      check(!P.hands[i] && P.hands[1-i] && b.getAttribute('aria-pressed')==='false','mute hand '+i);
      b.click(); check(P.hands[i],'unmute hand '+i);
    }
    $('#settings-close').click();
    check(!Colors.open && document.activeElement===$('#settings'),'close returns focus');
    $('#settings').click();
    $('#loop').dispatchEvent(new Event('pointerdown',{bubbles:true}));
    check(!Colors.open,'outside click closes settings');
    return checks;
  })()`);
  assert.deepEqual(errors,[]);
  console.log('Passed:',checks.join(', ')); app.quit();
}).catch(error => { console.error(error); app.exit(1); });
