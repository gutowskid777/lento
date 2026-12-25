// Written by Codex. Run from lento with app/node_modules/.bin/electron web/dev/neon-test.cjs
// Optionally pass a packaged app's Contents/Resources/app.asar to check the release.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '../../app');
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'lento-neon-test-')));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1280, height: 800 });
  win.webContents.on('console-message', e => { if (e.level==='error') console.error(e.message); });
  const run = code => win.webContents.executeJavaScript(code);
  await win.loadURL('about:blank');
  const sources = ['core','player','neon','colors'].map(name => fs.readFileSync(path.join(root,'renderer/ui',name+'.js'),'utf8'));
  // Expose the drawing buffers in this isolated test window only.
  sources[2] = sources[2].replace('return { draw, init,', 'return { jet, plume, impact, lightFor, air, draw, init,');
  const result = await run(sources.join('\n') + `
    const view = { W:1280, H:800, L:keyLayout(1280), laneTop:106, playKbTop:637, dpr:1 };
    const cv = document.createElement('canvas'); cv.width=view.W; cv.height=view.H;
    const ctx = cv.getContext('2d');
    const render = t => { Neon.draw(ctx,t,view.playKbTop,1); return cv.toDataURL(); };
    P.load(prepSong({notes:[{p:60, s:1, e:3, v:86}], pedal:[{t:2,v:127},{t:6,v:0}]}));
    const idle = render(-3), incoming = render(.5), attack = render(1), held = render(2.3);
    const released = render(3.35), lingering = render(16), clear = render(21);
    const holdSeek = render(16) === lingering;
    const repeat = render(2.3);
    P.hands[1] = false;
    const muted = render(3.35), outline = render(.5);
    // Sample the air to either side of the bar. A long note must continue
    // emitting near the keyboard even after the first spray reaches the top.
    P.load(prepSong({notes:[{p:60, s:0, e:5, v:72}]}));
    const air = t => {
      render(t);
      const k = view.L.keys[39], x = Math.round(k.x+k.w/2);
      const data = ctx.getImageData(x-100,200,200,390).data;
      let high = 0, low = 0;
      for (let y=0; y<390; y++) for (let col=0; col<200; col++) {
        // Only sample the narrow stem just above the key and the
        // upper cloud. The old spray crosses the middle after release.
        if (Math.abs(col-100) < (y>330 ? 14 : 23)) continue;
        const light = data[4*(y*200+col)+1];
        if (y<200) high += light;
        if (y>330) low += light;
      }
      return {high,low};
    };
    const early = air(.2), late = air(4.8), coast = air(5.7);
    const still = render(5.7); render(.45);
    const sameAfterSeek = render(5.7) === still;
    // Jump straight into a run, scrub back, then advance through it.
    // Cached contacts must produce the same pixels as a brand new score.
    const burstSong = () => prepSong({notes:Array.from({length:20},(_,i) =>
      ({p:[60,62,60,61,63,61][i%6],s:i*.13,e:i*.13+.084,v:72}))});
    P.load(burstSong());
    const coldFrame = render(2.62);
    render(.36);
    for (let i=0; i<30; i++) Neon.draw(ctx,i*.085,view.playKbTop,1);
    const warmFrame = render(2.62);
    P.load(burstSong());
    const consistentBurst = coldFrame === warmFrame && warmFrame === render(2.62);
    // Look at both brightness bands at the same instant. Exclude sparks
    // and the keyboard. Only the dimmest amber mist should turn redder.
    P.load(burstSong());
    const orange = {hex:'#ff781d',rgb:[255,120,29]};
    for (const note of P.song.notes) note.paint = orange;
    function readMist(t) {
      render(t);
      const pixels = ctx.getImageData(300,170,715,400).data;
      let bright = 0, faint = 0, orangeLight = 0, redLight = 0, dots = 0, energy = 0;
      for (let i=0;i<pixels.length;i+=4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (b>26) dots++;
        if (b>10) continue;
        energy += r;
        if (r>=48 && r<80) { bright++; orangeLight += g/r; }
        if (r>=16 && r<=22) { faint++; redLight += g/r; }
      }
      return {bright, faint, dots, energy, orange:orangeLight/bright, red:redLight/faint};
    }
    const lit = readMist(2.96), cooling = readMist(5.9), embers = readMist(9.8);
    // This last tap releases at 2.554 s. At 16 s it is beyond
    // the old 12.5 s cutoff. Only colored mist should remain.
    const dust = readMist(16), lastDust = readMist(18), faded = readMist(20.1);
    const lateFrame = render(16);
    render(.50);
    const lateSeek = render(16)===lateFrame;
    const coolEmber = Neon.lightFor({hex:'#00e6e1',rgb:[0,230,225]}).ember;
    P.load(prepSong({notes:[{p:60,s:0,e:5,v:72}]}));
    render(.1);
    // Track each spark and puff of mist by its stable random seed. A
    // still image cannot tell us if the same spark later reverses course.
    let id;
    const random = mulberry;
    mulberry = seed => { id = seed; return random(seed); };
    const sparks = new Map(), mist = new Map();
    let settledPhase = false, phase = 0;
    // Count actual changes in direction after an eighth of a white key of
    // travel. A single curve or contact turn is visible in the footage.
    function follow(paths, x) {
      const key = phase + "/" + id;
      const track = paths.get(key);
      if (!track) {
        paths.set(key, {settledPhase, first:x, extreme:x, dir:0, turns:0, reach:0});
        return;
      }
      const dx = x - track.extreme;
      track.reach = Math.max(track.reach, Math.abs(x-track.first));
      if (dx*track.dir > 0) track.extreme = x;
      else if (Math.abs(dx) > .125) {
        if (track.dir) track.turns++;
        track.dir = Math.sign(dx);
        track.extreme = x;
      }
    }
    const ink = Neon.lightFor(Colors.palette[0]);
    // Measure actual samples emitted for one strike in white-key units.
    const n = { k:39, h:1, s:0, e:.164, v:76, seed:91, source:{paint:Colors.palette[0]} };
    const near = { ...n, k:41, seed:21, h:0 };
    const after = { ...near, s:.16, e:.28 };
    const sample = (time,note=n,neighbours=[n]) => {
      const j = Neon.jet(note,time,neighbours,view.L);
      const points = new Map(), fog = new Map();
      for (const bucket of ink.trails) bucket.push = (x,y,x2,y2) =>
        points.set(id, {x, y:-y, length:Math.hypot(x2-x,y2-y)});
      Neon.air.drawImage = (_,x,y,w,h) => fog.set(id,{x:x+w/2,y:-y-h/2});
      Neon.plume({...j,x:0},1);
      return {points,mist:[...fog.values()]};
    };
    const spray = sample(.12).points, settled = sample(1.5).points;
    const streaks = [...spray].filter(([,p]) => p.length > .09);
    const shrunk = streaks.filter(([key]) => settled.get(key)?.length < .04);
    const solo = sample(.5).mist;
    const ends = solo.filter(p => Math.abs(p.x)>1.6);
    const capTop = Math.max(...solo.map(p => p.y));
    const pair = [n,near], a = sample(.5,n,pair).mist, b = sample(.5,near,pair).mist;
    const meanX = points => points.reduce((v,p) => v+p.x,0)/points.length;
    const facing = Math.max(...a.map(p => p.x)) - Math.min(...b.map(p => p.x));
    const spacing = (view.L.keys[near.k].x-view.L.keys[n.k].x)/view.L.ww;
    const pushed = sample(.5,n,[n,after]).mist;
    P.hands[0] = false;
    const ignored = sample(.5,n,pair).mist;
    P.hands[0] = true;
    function blades(age) {
      const tips = [];
      Neon.impact({beginPath(){},moveTo(){},lineTo(x,y){tips.push([x,-y])},fill(){}},
        {...Neon.jet(n,age,[n],view.L),x:0},1);
      return tips;
    }
    const flash = blades(.07);
    const sustain = {...n,e:2.5}, delayed = {...near,s:.97,e:2.3};
    const sustainedPair = [sustain,delayed];
    const stagger = [n,after];
    const out = sample(.5,after,stagger).mist;
    const beforeContact = sample(.969,sustain,sustainedPair).mist;
    const beforeSolo = sample(.969,sustain,[sustain]).mist;
    const onLeft = sample(1.51,sustain,sustainedPair);
    const onRight = sample(1.51,delayed,sustainedPair);
    const stream = cloud => cloud.mist.filter(p => p.y>1 && p.y<4);
    const meanSpark = cloud => meanX([...cloud.points.values()].filter(p => p.y>1 && p.y<4));
    const far = sample(.5,n,[n,{...near,k:63}]).mist;
    const central = sample(.5,n,[{...near,k:38},n,near]).mist;
    // Compare the SAME particles at matched times. A longer hold must
    // change where the old spray goes, even if all later births are hidden.
    const hold = {...n,e:4};
    const tapFirst = sample(.11,n,[n]).points;
    const holdFirst = sample(.11,hold,[hold]).points;
    const live = {...hold,e:Infinity,manual:true};
    const heldAt = t => sample(t,hold,[hold]).points;
    const tapLater = sample(.85,n,[n]).points, fedLater = heldAt(.85);
    const initialMean = (points,measure) => [...tapFirst.keys()]
      .reduce((sum,k) => sum + measure(points.get(k)),0)/tapFirst.size;
    const rise = p => p.y, spread = p => Math.abs(p.x);
    const during = heldAt(3.3), fresh = heldAt(3.5);
    const releasedAt = heldAt(4.01), drifting = heldAt(4.35);
    const flowing = [...drifting].filter(([k,p]) => p.y > releasedAt.get(k)?.y+.2);
    // Four closely timed notes, sampled at the end of the TENET excerpt.
    // Use the measured positions and durations, independently of pitch.
    const chord = [[1115.5,3.753,.566],[1303.5,3.753,.536],
      [1358.5,3.757,.540],[1234,3.762,.511]].map(([x,s,d],i) => {
        const distance = k => Math.abs((k.x+k.w/2)/view.W - x/1800);
        const k = view.L.keys.reduce((a,b) => distance(a)<distance(b) ? a : b);
        return {...n,k:k.p-21,s,e:s+d,seed:500+i*7919};
      });
    function upperSpray(t) {
      const heights = chord.flatMap(note => [...sample(t,note,chord).points.values()])
        .filter(p => p.length > .14 && p.y < 11.5).map(p => p.y).sort((a,b)=>a-b);
      return heights[Math.floor(.9*heights.length)];
    }
    const middle = upperSpray(4.258), finish = upperSpray(4.583);
    // Track only particles from a released 100 ms tap. Compare their
    // motion with and without a second note, in white keys per second.
    const tap = {...n,e:.1,v:72};
    const baseline = t => sample(t,tap,[tap]).points;
    const center = k => (view.L.keys[k].x + view.L.keys[k].w/2)/view.L.ww;
    const median = xs => xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
    function response(delay) {
      const low = [], high = [];
      const before = baseline(delay), free = baseline(delay+.2);
      for (const dk of [-3,-2,-1,1,2,3]) {
        const hit = {...near,k:tap.k+dk,s:delay,e:delay+.09};
        const x = center(hit.k)-center(tap.k);
        const struck = sample(delay+.2,tap,[tap,hit]).points;
        for (const [key,p] of before) {
          const dx = p.x-x;
          if (Math.abs(dx)<.4 || Math.abs(dx)>2.8) continue;
          const change = (struck.get(key).x-free.get(key).x)*Math.sign(dx)/.2;
          if (p.y>1 && p.y<3) low.push(change);
          if (p.y>5) high.push(Math.abs(change));
        }
      }
      return {low:median(low),high:median(high)};
    }
    const responses = [.14,.37,.90,1.30].map(response);
    const repeatHit = {...near,k:tap.k,s:.5,e:.59};
    const retrigger = () => sample(1.05,tap,[tap,repeatHit]).points;
    const raised = retrigger(), unforced = baseline(1.05);
    const avgHeight = points => [...points.values()].reduce((sum,p)=>sum+p.y,0)/points.size;
    const snapshot = points => JSON.stringify([...points]);
    P.hands[0] = false;
    const withoutHand = retrigger();
    P.hands[0] = true;
    const withHand = retrigger();
    const floating = baseline(2.65);
    // Follow the same upper flecks through a quiet interval after
    // three close strikes. They should still spread as the rise slows.
    const across = [], upward = [];
    for (let i=0;i<12;i++) {
      const first = {...tap,seed:23+i*47};
      const group = [first,{...near,s:.30,e:.40},{...near,k:tap.k,s:.63,e:.71}];
      const older = sample(2.32,first,group).points;
      const later = sample(2.52,first,group).points;
      for (const [key,p] of older) {
        if (p.y<6 || !later.has(key)) continue;
        across.push(Math.abs(later.get(key).x-p.x)/.2);
        upward.push((later.get(key).y-p.y)/.2);
      }
    }
    const halfWidth = t => Math.max(...sample(t,tap,[tap]).mist.map(p=>Math.abs(p.x)));
    // Track the same points in still air and when a later note arrives.
    const older = baseline(3.6), rest = baseline(3.9);
    const fall = [...older].map(([id,p])=>(rest.get(id).y-p.y)/.3);
    const descending = fall.filter(v=>v<-.10).length/fall.length;
    const lateStrike = {...near,k:tap.k-3,s:3.60,e:3.72};
    const pushedLate = sample(4.15,tap,[tap,lateStrike]).points, freeLate = baseline(4.15);
    const moved = [...freeLate].filter(([id,p])=>p.y>3 && p.x>.2 && p.x<3)
      .map(([id,p])=>pushedLate.get(id).x-p.x);
    // Follow the very same high flecks with and without three later taps
    // on the opposite side. Free drift alone cannot pass this comparison.
    const highPush = [];
    for (const sign of [-1,1]) {
      const cloud = {...tap,e:.23,seed:921};
      const hits = [1.88,2.16,2.44].map((s,i)=>({...near,k:tap.k-10*sign,s,e:s+.1,seed:11+i}));
      const origin = sample(1.88,cloud,[cloud]).points;
      const free = sample(3.28,cloud,[cloud]).points;
      const pushed = sample(3.28,cloud,[cloud,...hits]).points;
      const shifts = [];
      for (const [id,p] of origin) {
        if (p.y>7.4 && p.y<11.5 && p.x*sign>.7 && p.x*sign<4 && free.has(id) && pushed.has(id))
          shifts.push((pushed.get(id).x-free.get(id).x)*sign);
      }
      highPush.push({count:shifts.length,dx:median(shifts)});
    }
    const features = {
      'later taps spread the upper spray in both directions': highPush.every(s=>s.count>=3 && s.dx>.07 && s.dx<1),
      'bright mist keeps orange': REDUCED || (lit.bright>1000 && Math.abs(lit.orange-120/255)<.045),
      'only dim warm mist reddens': REDUCED || (!coolEmber && lit.faint>1000 && lit.red>.09 && lit.red<.32),
      'white specks fade before the mist': REDUCED || (cooling.dots>0 && cooling.dots<lit.dots &&
        !embers.dots && embers.energy>10000 && embers.energy<cooling.energy),
      'held mist lingers without changing on seek': REDUCED || (lingering!==idle && holdSeek),
      'released taps leave only fading colored mist': REDUCED || (!dust.dots && !lastDust.dots &&
        dust.energy>10000 && dust.energy<embers.energy && lastDust.energy<dust.energy && faded.energy===0),
      'late mist is repeatable after a seek': lateSeek,
      'old sparks settle at different speeds': Math.abs(median(fall))<.1 && descending>.15 && descending<.55,
      'glints thin gradually then end': baseline(5.35).size>10 && baseline(5.35).size<older.size && !baseline(8.3).size,
      'later strike moves the quiet outer spray': moved.length>4 && median(moved)>.055 && median(moved)<.5,
      'rim opens gradually': halfWidth(.14)<.42*halfWidth(.49),
      'upper sparks coast sideways': across.length>50 && median(across)>.14 && median(across)<.95,
      'upper sparks slow down': median(upward)>.05 && median(upward)<.9,
      'fast run is identical after seek and reload': consistentBurst,
      'later notes redirect low sparks from either side': responses.every(r=>r.low>.15),
      'no instant sideways snap high above a hit': responses.slice(2).every(r=>r.high<.12),
      'repeated key lifts old spray': avgHeight(raised)>avgHeight(unforced)+.25,
      'muting and restoring a later hit resets its push': snapshot(withoutHand)===snapshot(unforced) &&
        snapshot(withHand)===snapshot(raised),
      'released tap keeps rising': floating.size===unforced.size && avgHeight(floating)>avgHeight(unforced)+.7,
      'same launch before release': JSON.stringify([...tapFirst]) === JSON.stringify([...holdFirst]),
      'live hold matches recorded hold': JSON.stringify([...fedLater]) === JSON.stringify([...sample(.85,live,[live]).points]),
      'feed lifts earlier sparks': initialMean(fedLater,rise) > initialMean(tapLater,rise)+1,
      'feed fans out earlier sparks': initialMean(fedLater,spread) > initialMean(tapLater,spread)+.3,
      'new fast spray late in the hold': [...fresh].filter(([k,p]) => !during.has(k) && p.y<1 && p.length>.1).length >= 5,
      'release stops new births': [...drifting.keys()].every(k => releasedAt.has(k)),
      'old spray coasts after release': flowing.length > 100,
      'chord keeps climbing after key-up': middle>5.4 && middle<7.6 && finish>7.4 && finish<9.6 && finish>middle+1,
      'chord shoots outward': meanX(a)<-1 && meanX(b)>1,
      'balanced middle note': Math.abs(meanX(central))<.05,
      'both staggered clouds deflect': meanX(pushed)<-.4 && meanX(out)>.5,
      'no pressure before contact': JSON.stringify(beforeContact)===JSON.stringify(beforeSolo),
      'distant notes stay independent': JSON.stringify(far)===JSON.stringify(solo),
      'held streams separate': meanX(stream(onLeft))<-.45 && meanX(stream(onRight))>.45,
      'held sparks follow the clouds': meanSpark(onLeft)<-.4 && meanSpark(onRight)>.4,
      'wide launch': [...spray.values()].some(p => p.x < -1) && [...spray.values()].some(p => p.x > 1),
      'streaks become dots': streaks.length > 8 && shrunk.length === streaks.length,
      'hollow cap': ends.length > 5 && capTop > 3 && capTop < 4.3 && ends.every(p => p.y < capTop-.4),
      'two distinct plumes': meanX(a)<-.25 && meanX(b)>.25 && facing < spacing,
      'staggered lift': Math.max(...pushed.map(p => p.y)) > capTop+.24,
      'muted neighbour exerts no pressure': JSON.stringify(ignored) === JSON.stringify(solo),
      'impact flares outward': flash.filter(([,y]) => y>.35).length>=5 &&
        Math.max(...flash.map(([x]) => Math.abs(x))) > Math.max(...blades(0).map(([x]) => Math.abs(x))),
      'repeatable flash': JSON.stringify(flash) === JSON.stringify(blades(.07))
    };
    for (const bucket of ink.trails) bucket.push = x => follow(sparks,x);
    Neon.air.drawImage = (_,x,y,w) => follow(mist,x+w/2);
    // A new contact can redirect an existing particle. Check each free
    // interval independently, including the tail after the final impulse.
    // No direction reversal is allowed once that impulse has settled.
    for (const [seed,duration,others] of [
      [19,.14,[]], [18,4.5,[]], [21,4.5,[{...near,e:4.5}]], [34,.42,[near]], [54,1.6,[after]],
      [87,4.3,[delayed,{...near,k:38,s:1.38,e:2.9}]]
    ]) {
      const note = {...n, seed, e:duration};
      const neighbours = [note,...others];
      const boundaries = [...others.map(o=>o.s),Math.max(0,...others.map(o=>o.s))+.62];
      for (let frame=0; frame <= (duration+8)*30; frame++) {
        const interval = boundaries.filter(t=>frame/30>=t).length;
        phase = seed*10+interval;
        settledPhase = interval === boundaries.length;
        const jet = Neon.jet(note,frame/30,neighbours,view.L);
        Neon.plume({...jet,x:0},1);
      }
    }
    const steady = paths => {
      const tracks = [...paths.values()];
      const reversed = tracks.filter(p => p.turns > (p.settledPhase ? 0 : 1)).length;
      return [tracks.length,reversed,tracks.some(p => p.reach>1)];
    };
    [incoming !== idle, attack !== idle, held !== attack, REDUCED || released !== idle,
     clear === idle, held === repeat, muted === idle, outline !== incoming && outline !== idle,
     REDUCED || late.high > early.high*2, REDUCED || late.low > coast.low,
     REDUCED || coast.high > early.high, sameAfterSeek, steady(sparks), steady(mist), features];
  `);
  const checks = ['approach','attack','held stream','release trail','settling','repeatable seek','muted trail','practice outline',
    'rising plume','continuous emission','drift after release','repeatable release'];
  checks.forEach((label,i) => assert.ok(result[i], label));
  for (const [index,layer] of ['sparks','mist'].entries()) {
    const [count,reversed,moved] = result[12+index];
    console.log(layer, count, 'path segments,', reversed, 'swayed');
    assert.ok(count > 100 && moved, layer + ' spread');
    assert.equal(reversed,0,layer + ' should not sway');
    checks.push(layer + ' spread without sway');
  }
  for (const [label,passed] of Object.entries(result[14])) {
    assert.ok(passed,label);
    checks.push(label);
  }
  console.log('Passed:', checks.join(', '));
  app.quit();
}).catch(err => { console.error(err); app.exit(1); });
