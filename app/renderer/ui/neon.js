'use strict';
// Written by Codex. Neon is sampled at a song time, including the air left by
// released notes. A seek, a loop and a slow frame all give the same picture.
const Neon = (() => {
  const FALL = 6.79; // 235 px/s at 1800 px across 52 white keys
  // Upper bounds for reconstructing a seek. Individual points fade sooner.
  const MIST_LIFE = 17.5;
  const SPARK_LIFE = 8.1;
  const manual = [], tiles = new Map();
  let score, spans, longest, keyboard, layout, height, enabled = !REDUCED;
  try { enabled = (localStorage.getItem('lento.look') || (enabled ? 'neon' : 'classic')) === 'neon'; } catch {}
  const surface = (w, h, options) => {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w); cv.height = Math.ceil(h);
    return cv.getContext('2d',options);
  };
  function lamp(rgb, alpha = 1) {
    const c = surface(128, 128), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 16; i++) g.addColorStop(i / 16, 'rgba(' + rgb + ',' + alpha*Math.max(0, Math.exp(-i*i/48) - .005) + ')');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    return c.canvas;
  }
  // Create lamps only for colors actually on screen. Weak keys release old
  // palettes after editing, including the intermediate colors of a gradient.
  const lights = new WeakMap();
  function lightFor(paint) {
    if (!lights.has(paint)) {
      const tint = (white, amount) => paint.rgb.map(v => Math.min(255, Math.round(white+v*amount)));
      const [r,g,b] = paint.rgb;
      // Only amber/orange haze warms at low light. Leave the selected
      // bar, keyboard, white sparks and other palette hues alone.
      const warm = ease((r-g)/65)*ease((g-b)/58);
      const ember = warm > 0 ? 'rgb('+[r,Math.round(g*(1-.86*warm)),Math.round(b*(1-.8*warm))]+')' : null;
      const css = (w,a) => 'rgb('+tint(w,a)+')';
      lights.set(paint, {
        hex:paint.hex, ember, haze: lamp(paint.rgb,1/8), glow: lamp(paint.rgb),
        frost: lamp(tint(184,.31)), spark: css(204,.22),
        top: css(75,.77), mid: css(0,.6), dark: css(0,.16), crown: css(205,.24),
        trails: Array.from({length:9}, () => [])
      });
    }
    return lights.get(paint);
  }
  function glow(c, img, x, y, w, h, a) {
    if (a <= .0015) return;
    c.globalAlpha = Math.min(1, a);
    c.drawImage(img, x - w, y - h, 2*w, 2*h);
  }
  function prepare(notes) {
    score = notes; spans = []; longest = 0;
    const next = new Float64Array(88).fill(Infinity);
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i], e = Math.min(next[n.k], n.e);
      next[n.k] = n.s;
      longest = Math.max(longest, e - n.s);
      spans[i] = { ...n, source:n, e, seed: (i + 1) * 7919 + n.k * 107 };
    }
  }
  function down(k) {
    if (!enabled) return;
    const s = nowS();
    manual.push({ k, s, manual: true, e: Infinity, v: 76, seed: Math.floor(s * 1000) });
  }
  function up(k) {
    for (const n of manual) if (n.k === k && !isFinite(n.e)) n.e = nowS();
  }

  // Distances in white keys, times in song seconds. The jet keeps feeding
  // the same parcels until release, including on live (open-ended) notes.
  const NEAR = .85; // How long earlier notes influence the nozzle at birth.
  const trajectories = new Map();
  let frame = 0;
  function jet(n, t, neighbours, L) {
    const key = L.keys[n.k], x = key.x + key.w/2;
    const v = clamp(n.v / 74, .3, 1.25), age = t - n.s, duration = n.e - n.s;
    const from = Math.max(t-MIST_LIFE, n.s) - NEAR;
    const contacts = [];
    let wake = 0;
    for (let i = n.manual ? 0 : lowerBound(neighbours,from-longest); i < neighbours.length; i++) {
      const other = neighbours[i];
      if (other.s > t) break;
      if (other === n || other.e < from || other.e <= other.s || (!n.manual && !P.hands[other.h])) continue;
      const k = L.keys[other.k], dx = (x - (k.x + k.w/2)) / L.ww;
      const gap = Math.abs(dx);
      if (gap >= 14 || (gap >= 9 && other.s <= n.s)) continue;
      const power = .62+.38*clamp(other.v/74,.3,1.25);
      const strength = power*Math.exp(-.078*gap*gap);
      const tight = clamp((1.65-gap)*1.55, 0, 1);
      // A fast repeat feeds the existing channel. Leave the upper
      // flecks less free to fan out than they are above an isolated tap.
      if (gap < .1 && other.s < n.s)
        wake = Math.max(wake,1-ease((n.s-other.e-.14)/.63));
      const dt = t-other.s;
      contacts.push({other, dx, gap, tight, power, strength: gap >= 6.5 ? 0 : strength,
        at:other.s-n.s, end:other.e-n.s, side:pushX(dt), lift:pushY(dt), air:pushAir(dt)});
    }
    // The cached pushes are indexed by contact order. A seek, resize or
    // hand mute can change that prefix. Rebuild only the affected jets.
    let history = trajectories.get(n);
    if (!history || history.contacts.length > contacts.length ||
        history.contacts.some((c,i) => c.other !== contacts[i].other || c.dx !== contacts[i].dx)) {
      history = {paths:new Map()};
      trajectories.set(n,history);
    }
    history.contacts = contacts;
    // The latest release among the first i contacts: lets flight() start at the first one that can still matter.
    let last = -Infinity;
    for (const c of contacts) { last = Math.max(last,c.end); c.until = last; }
    history.frame = frame;
    // A long manual hold has no fixed end. Prune expired births in batches.
    if (history.paths.size > 2600) {
      for (const [key,path] of history.paths) {
        if (path.born < age-MIST_LIFE) history.paths.delete(key);
      }
    }
    return { age, duration, x, key, ink:lightFor(n.manual ? Colors.key(n.k) : n.source.paint),
      seed:n.seed, v, contacts, wake, paths:history.paths, power:.59+.41*Math.sqrt(v),
      light:(age < duration ? 1 : Math.exp((duration-age)*68)) * (.65+.35*v) };
  }

  const activeInks = new Map();
  // Faint puffs can contribute less than one green or blue level at a
  // time. Sum them before the final conversion to the screen's colors.
  const air = surface(936,540,{colorType:'float16'}) || surface(936,540);
  const tintAfter = air.getContextAttributes?.().colorType !== 'float16';
  // On 8-bit canvases a single old wisp can round down to zero.
  // Accumulate the dimmest light at 8x and scale it back once per color.
  const faintAir = tintAfter ? surface(936,540) : null;
  let hasFaint = false;
  if (faintAir) {
    faintAir.setTransform(18,0,0,18,0,540);
    faintAir.globalCompositeOperation = 'lighter';
  }
  // Scale the texture down and its draw opacity up together, so the
  // last wisps survive rounding of the canvas globalAlpha property.
  function puff(ink, x, y, w, h, opacity) {
    if (faintAir && opacity < 3/255) {
      if (opacity*8 <= .0015) return;
      hasFaint = true;
      glow(faintAir,ink.glow,x,y,w,h,opacity*8);
    } else if (!tintAfter && opacity < .10) glow(air,ink.haze,x,y,w,h,opacity*8);
    else glow(air,ink.glow,x,y,w,h,opacity);
  }
  const density = surface(468,270);
  function colorMist(ink) {
    // The reference is redder in the faint outer parts even in the first
    // frame. Use the combined light from overlapping puffs, so a fresh
    // strike can light an old patch orange again. No screen readback.
    if (ink.ember) {
      // The mask is (8 * opacity)^2, clipped to one. Above roughly
      // 32/255 opacity the mist retains the full selected orange.
      density.globalCompositeOperation = 'copy';
      density.drawImage(air.canvas,0,0,468,270);
      density.globalCompositeOperation = 'lighter';
      for (let i=1;i<8;i++) density.drawImage(air.canvas,0,0,468,270);
      density.globalCompositeOperation = 'destination-in';
      density.drawImage(density.canvas,0,0);
      density.globalCompositeOperation = 'source-in';
      density.fillStyle = ink.hex;
      density.fillRect(0,0,468,270);
    }
    air.globalAlpha = 1;
    air.globalCompositeOperation = 'source-in';
    air.fillStyle = ink.ember || ink.hex;
    air.fillRect(0,-30,52,30);
    if (ink.ember) {
      air.globalCompositeOperation = 'source-atop';
      air.drawImage(density.canvas,0,-30,52,30);
    }
  }

  // Integral of the response to a short pressure pulse with linear drag.
  // Asked for millions of times a second in fast music, so it is read from a table, exact to under a millionth.
  const PULSE = new Float64Array(26*512+2);
  for (let i=0;i<PULSE.length;i++) PULSE[i] = 1-(1+i/512)*Math.exp(-i/512);
  const pulse = t => {
    if (!(t > 0)) return 0;
    if (t >= 26) return 1;
    const x = t*512, i = x|0, a = PULSE[i];
    return a+(PULSE[i+1]-a)*(x-i);
  };
  // After a jump into dense music the history of every spark has to be worked out at once. If that takes longer than a frame can
  // spare, the song runs ahead and the work never ends. So a frame has a limit, and past it the oldest pushes are left out.
  let spare = 0;

  const pushX = t => pulse(8*t);
  const pushY = t => pulse(6.6*t);
  const pushAir = t => pulse(2.3*t);

  // Vertical travel under continuous drive, then exponential braking. Use
  // the same trajectory to find where a later strike meets an older spark.
  function heightAt(p, a, fed, coast) {
    const driven = Math.exp(-.85*fed);
    const column = 10.55*(1-driven) + 8.97*driven*coast;
    const launch = p.kick*(1-Math.exp(-10*a));
    return p.speed*(launch+column);
  }

  // Sample a material point twice to draw its actual travel during exposure.
  // The analytic integral avoids a frame-rate dependent simulation or warmup.
  function flight(j, p, a, out) {
    const fed = Math.min(a, j.duration-p.born);
    const tail = a-fed;
    const drag = 1.17+3.36*Math.exp(-4*fed);
    const coast = tail > 0 ? (1-Math.exp(-drag*tail))/drag : 0;
    // Fresh material catches up with the slower front. Outward displacement
    // grows as long as there is a supply of new material underneath it.
    const feed = 1-Math.exp(-3.75*(fed+.36*coast));
    const open = pulse(4.1*(fed+coast));
    // Keep the detached spray buoyant as the initial impulse dies away.
    // Only use elapsed time, so the release cannot alter previous frames.
    const loose = tail > 0 ? 1-ease((j.duration-.24)/.17) : 0;
    // After release the moving air opens out. Transfer some of the
    // upper spray's travel to the sides as the fast rise dies away.
    let carry = 0, fan = 0;
    if (loose > 0) {
      const coastOut = (1-Math.exp(-.36*tail))/.36 - (1-Math.exp(-3.2*tail))/3.2;
      const climb = pulse(2.11*tail);
      const lift = p.fog ? (p.rim ? 1.22 : .84)*coastOut :
        (p.rim ? .63 : 1.48)*p.speed*p.speed*climb+.47*coastOut+.49*j.wake*pulse(4*tail);
      // The leading spray of a stronger tap carries more air over
      // the outside of the arc. Short grace notes leave a lower wisp.
      const impulse = ease((j.duration-.065)/.095)*(1-.68*j.wake);
      const loft = pulse(4.55*Math.max(0,tail-.66))*impulse;
      carry = p.speed*loose*(lift + loft*(p.fog ? .78 : 1.58)*(1-.52*Math.abs(p.side)));
      const driftTime = Math.min(tail,.86) + (1-Math.exp(-1.05*Math.max(0,tail-.86)))/1.05;
      const sideCoast = (1-Math.exp(-.36*driftTime))/.36 - (1-Math.exp(-3.2*driftTime))/3.2;
      const opened = pulse(5.3*Math.max(0,tail-.63));
      const side = p.fog ? (.57+opened*(1.12+.59*impulse))*p.side :
        (.78+.88*climb+opened*(.36+impulse))*Math.tanh(3.1*p.side)*Math.min(p.speed,1);
      fan = loose*(1+.19*opened)*(1-(p.fog ? .15 : .08)*j.wake)*sideCoast*pulse((1.75+opened)*driftTime)*side;
    }
    // The late, unforced edge drifts almost to rest. The shoulders
    // settle faster than the center. New impacts still add momentum.
    const old = Math.max(0,tail-.95);
    const sink = old-(1-Math.exp(-1.55*old))/1.55;
    const free = heightAt(p, a, fed, coast);
    let left = 0, right = 0, draw = 0, pressure = 0;
    const near = j.contacts;
    let lo = 0, hi = near.length;
    while (lo < hi) { const mid = (lo+hi) >> 1; if (near[mid].until > p.born-NEAR) hi = mid; else lo = mid+1; }
    for (let i=lo;i<near.length;i++) {
      const c = near[i];
      const delay = c.at-p.born;
      if (delay >= .032 || delay >= a) break;
      if (c.end <= p.born-NEAR) continue;
      // Long-running streams entrain air along their inner walls. The
      // narrow stems lean towards one another before the tops roll apart.
      if (c.gap > 3 && c.gap < 9 && delay <= 0) {
        const overlap = Math.min(c.end,p.born)-Math.max(0,c.at);
        if (overlap > 0) draw -= Math.sign(c.dx)*pulse(overlap*2.7)*Math.exp(5*Math.min(0,c.end-p.born))
          *Math.min(1,(c.gap-3)*.5,(9-c.gap)*.5);
      }
      if (!c.strength) continue;
      // Blend across the first 32 ms so a slightly staggered strike
      // cannot abruptly flip the direction of an already moving stem.
      const shared = 1-ease((delay-.007)/.025);
      if (shared > 0) {
        const stale = Math.max(0,p.born-c.end);
        const overlap = c.at > -.04 ? 1 : .08+.92*pulse(8.2*a);
        const force = overlap*shared*c.strength*Math.exp(-11*stale)*pulse((a-delay)*32);
        // At small gaps the neighbouring jet fills the space between the
        // keys even at the base, well before the cap has formed.
        pressure += Math.sign(c.dx)*force*c.tight;
        if (c.dx > 0) left += force;
        else if (c.dx < 0) right += force;
      }
    }
    const bend = Math.tanh(2.5*(left-right))/(1+1.15*Math.min(left,right));
    const crowd = Math.min(1,1.8*(left+right));
    // Fresh spray moves faster in the wake of the earlier stream. Build
    // that extra lift gradually from elapsed time at birth.
    const draft = p.wake*(1-crowd)*(1-Math.exp(-1.35*(fed+coast)));
    const travel = free + p.speed*(draft + (p.fog ? 3.24 : 2.18)*open*crowd + .72*pulse(fed*1.8));
    const flare = 4.45*(1-Math.exp(-travel*.217))*(1-(p.fog ? .85 : .08)*Math.exp(-a*4.6));
    const turn = travel*travel/(travel+5.5);
    const shoulder = travel*travel/(travel*travel+36);
    const spread = p.rim ? flare : ((p.fog ? .17+.13*shoulder : .15)-.04*feed)*travel + (.16+.65*feed)*turn*shoulder;
    const yaw = p.rim ? (1.32+1.02*open)*p.side : p.side;
    // The rim unfurls from the stem. A full-width arc at birth leaves
    // a sharp corner on both sides of the jet.
    const unfurl = p.rim && p.fog ? .43+.57*pulse(a*6.9) : 1;
    const radial = p.rim ? unfurl*Math.sin(yaw) : yaw;
    const inward = Math.min(1,radial<0 ? left : right);
    const core = p.stream*(1-crowd);
    const reach = spread*radial*(1-.28*core)*(1-(p.rim ? .81 : .51)*inward);
    // Delay the large sideways bend until after the narrow rising stem.
    const cube = travel*travel*travel;
    const roll = cube/(cube + (p.fog ? 365 : 245));
    // Mist loses lateral speed to the surrounding air faster than sparks.
    const falloff = p.fog ? 1/(1+.70*roll*roll*Math.abs(bend)) : 1;
    const drift = bend*((.44+.53*feed)*turn*roll*falloff*(p.rim ? 1-.89*Math.abs(radial) : 1)
      - (p.fog ? .22 : .53)*(1-Math.exp(-travel)));
    out.inward = inward;
    out.crowd = crowd;
    const drop = p.rim ? .86*unfurl*flare*(1-Math.cos(yaw))*(1-.91*inward) :
      .67*turn*p.side*p.side*(1-.72*inward);
    const pull = Math.tanh(draw*1.6)*(p.fog ? -.008*travel*travel :
      .33*travel-.034*travel*travel);
    const separate = Math.tanh(pressure*1.9)*pulse(travel*1.22);
    out.x = p.side*.093 + fan*(1-.8*inward) + reach + drift + pull
      + separate*(p.fog ? 1.06 : 1.21);
    // An exposed shoulder rolls over as it travels outward. A
    // sheltered inner edge continues up the channel between the jets.
    const wing = Math.max(0,bend*radial);
    const curl = wing*roll*feed*(p.rim ? 3.25 : 1.28)
      + (p.rim && p.fog ? loose*pulse(2.3*tail)*.74*radial*radial : 0);
    const settling = sink*(p.fog ? .105+.31*Math.abs(radial) : .054+.12*Math.abs(radial)+.52*p.variance);
    out.y = carry + travel - drop - curl - (p.fog ? .83 : .36)*Math.abs(drift) - settling;
  }

  // Every later strike acts where the old particle was when the key landed.
  // Cache its displacement at contact. Seeks sample the same
  // impulse curves and a key-up never cancels an impulse already delivered.
  function deflect(j, p, index, now, prev, shutter) {
    const hits = j.contacts;
    if (!hits.length || hits[hits.length-1].at <= p.born+.007) return;
    const slot = index*4 + p.pass;
    let path = j.paths.get(slot);
    if (!path) {
      path = {born:p.born, next:0, load:0, pending:0, at:-Infinity, pushes:[], wide:0, tall:0, done:0, x:0, y:0, airs:[], airDone:0};
      j.paths.set(slot,path);
    }
    const pushes = path.pushes;
    if (path.next < hits.length && performance.now() > spare) {
      while (path.next < hits.length && j.age-hits[path.next].at > .2) path.next++;
    }
    for (let i = path.next; i < hits.length; i++) {
      const c = hits[i], delay = c.at-p.born;
      path.next = i+1;
      if (delay <= .007) continue;
      const pos = {};
      flight(j,p,delay,pos);
      let x = c.dx+pos.x, y = pos.y;
      // Pushes only ever lift, and can move it sideways by at most `wide`. Too far away already means too far away after them.
      const least = Math.abs(x)-path.wide;
      if (y > 16 || least >= 13 || (least >= 6.3 && y+path.tall < 4.8)) continue;
      for (const prevHit of pushes) {
        const elapsed = c.at-prevHit.at;
        const air = (prevHit.airX || prevHit.airY) ? pushAir(elapsed) : 0;
        x += prevHit.x*pushX(elapsed) + prevHit.airX*air;
        y += prevHit.y*pushY(elapsed) + prevHit.airY*air;
      }
      const distance = Math.abs(x);
      if (distance>=13 || y>16 || (distance>=6.3 && y<4.8)) continue;
      const d2 = x*x, h2 = y*y;
      const overlap = ease((delay-.007)/.025);
      const power = c.power*overlap*(1-ease((distance-4.5)/1.8));
      // The direct kick is strongest near the keys. The broader push
      // higher up takes longer to develop.
      const radial = p.fog ? 2.95 : 1.28 + 1.23/(1+5*d2);
      const lateral = power*radial*x/((.90+d2)*(1+.14*d2)*(1+(p.fog ? .013 : .045)*h2*h2));
      const axial = (p.fog ? 1.43 : 1.18)/(1+.75*d2);
      // A repeated strike runs up its own channel. Air that is already
      // high above the key keeps some upward momentum but barely turns.
      const repeat = 1/(1+15*c.gap*c.gap);
      const follow = (p.fog ? 2.29 : 3.58)*repeat/(1+.29*d2);
      const rising = p.fog ? 1-.46*pulse(5.2*delay) : 1;
      // Overlapping impulses share the available space in a crowded run.
      // An isolated follow-up can lift the existing plume more strongly.
      // Notes landing at one instant share the same pre-impact state.
      if (c.at !== path.at) {
        path.load += path.pending;
        path.pending = 0;
        path.at = c.at;
      }
      const room = 1/(1+.26*path.load);
      const lift = power*(axial*rising+.10+follow)*room/(1+(.00227-.00157*repeat)*h2*h2)
        *(1-(p.fog ? .04 : .48)*ease((y-5)/4.2));
      path.pending += power/(1+.33*d2);
      // A new strike also moves the air around an older, nearly
      // stationary cloud. It takes longer to reach the outer rim than
      // the direct kick at the key. No oscillation after the push.
      const old = ease((c.at-j.duration-.68)/1.4);
      const air = old*room*power*ease((y-1.2)/2.8)*(1-ease((y-8)/5))/(1+.042*d2);
      // The upper spray feels a wider, slower current from subsequent
      // notes. Its direction follows the position at impact, even for
      // a spark that has crossed into another key's column.
      const upper = ease((y-5.3)/2.8)*(1-ease((y-12.5)/3.5));
      const stream = c.power*upper*ease((delay-.39)/.76)*(1-ease((distance-8.5)/4.5));
      const drift = stream/(1+.010*d2+.024*Math.max(0,h2-64));
      const airX = .52*air*(1-upper)*Math.tanh(x*.82) + .246*drift*x/(2.7+.20*d2);
      const airY = .085*air*(1-upper)/(1+.08*d2) + .074*drift/(1+.032*d2);
      if (Math.abs(lateral)+lift+Math.abs(airX)+airY > .016) {
        pushes.push({i,at:c.at,x:lateral,y:lift,airX,airY});
        path.wide += Math.abs(lateral)+Math.abs(airX); path.tall += lift+airY;
      }
    }
    // A push has fully landed after four seconds, and its slower wind after twelve. Those are kept as one sum.
    while (path.done < pushes.length && j.age-pushes[path.done].at > 4.1) {
      const hit = pushes[path.done++];
      path.x += hit.x; path.y += hit.y;
      if (hit.airX || hit.airY) path.airs.push(hit);
    }
    while (path.airDone < path.airs.length && j.age-path.airs[path.airDone].at > 11.5) {
      const hit = path.airs[path.airDone++];
      path.x += hit.airX; path.y += hit.airY;
    }
    now.x += path.x; now.y += path.y;
    if (!p.fog) { prev.x += path.x; prev.y += path.y; }
    for (let i = path.airDone; i < path.airs.length; i++) {
      const hit = path.airs[i], air = hits[hit.i].air;
      now.x += hit.airX*air; now.y += hit.airY*air;
      if (!p.fog) { const was = pushAir(j.age-hit.at-shutter); prev.x += hit.airX*was; prev.y += hit.airY*was; }
    }
    for (let i = path.done; i < pushes.length; i++) {
      const hit = pushes[i];
      const c = hits[hit.i];
      now.x += hit.x*c.side + hit.airX*c.air;
      now.y += hit.y*c.lift + hit.airY*c.air;
      if (!p.fog) {
        const t = j.age-c.at-shutter;
        const air = (hit.airX || hit.airY) ? pushAir(t) : 0;
        prev.x += hit.x*pushX(t) + hit.airX*air;
        prev.y += hit.y*pushY(t) + hit.airY*air;
      }
    }
  }

  // Old mist is wide, faint and overlapping, so it needs far fewer puffs than a fresh burst: the ones that stay carry the light
  // of the ones that leave, and they leave gradually. In very fast music the oldest flecks thin out too. `crush` depends only on
  // how many clouds are alive at this moment of the song, so the same moment always looks the same.
  let crush = 1;
  const SOFT = .12;
  function kept(i, a, fog) {
    const old = ease((a-(fog ? 1.1 : 1.3)*crush)/((fog ? 1.5 : 2.2)*(.4+.6*crush)));
    if (!old) return 1;
    const keep = 1+((fog ? .5 : 1)*crush-1)*old;
    if (keep >= 1) return 1;
    const rank = i*.6180339887498949%1, w = 1+(keep-rank)/SOFT;
    if (w <= 0) return 0;
    if (!fog) return Math.min(1,w);
    const top = Math.min(1,keep), over = Math.min(1,keep+SOFT);
    return Math.min(1,w)/(top+(over-top)-(over-top)*(over-top)/(2*SOFT));
  }

  function plume(j, u) {
    const { age, duration, x, seed, v, power, ink } = j;
    const { trails } = ink;
    const end = Math.min(duration, age);
    const cx = x/u, energy = .55 + .45*v;
    const strength = Math.min(1, end/.21);
    const released = age - end;
    const detached = (1-ease((end-.22)/.25))*ease(released/.23);
    const cool = (1-ease((end-.17)/.25))*ease(released/.31);
    const short = cool*(1-ease((end-.065)/.06));
    const rimStrength = ease((end-.05)/.079);
    const sparkStrength = ease((end-.08)/.073);
    const p = {}, now = {}, prev = {};
    // The initial rim rolls over once. Both mist and sparks also have a
    // continuous source. Index those births by song time, never by frame.
    for (let pass = 0; pass < 4; pass++) {
      const fog = pass < 2, rim = pass%2 === 0;
      const start = Math.max(0, age - (fog ? MIST_LIFE : SPARK_LIFE));
      if (start > end || (rim && start > .046)) continue;
      const rate = fog ? 67 : Math.round(277*energy);
      const count = fog ? 52 : Math.round(31*energy);
      const first = rim ? 0 : Math.ceil(start*rate);
      const last = rim ? count-1 : Math.floor(end*rate);
      p.pass = pass;
      p.rim = rim;
      p.fog = fog;
      for (let i = first; i <= last; i++) {
        const rand = mulberry(seed + pass*1013 + i*3571);
        const born = rim ? (fog ? .013 : .046)*rand() : i/rate;
        const a = age - born;
        const stream = pulse(2.1*born);
        const life = fog ? MIST_LIFE : SPARK_LIFE-2.12*rand()-1.67*stream-2.39*short*(1-.76*j.wake);
        if (a < 0 || a >= life || born >= duration) continue;
        const share = kept(i+(seed%89),a,fog);
        if (!share) continue;
        const side = rim ? (fog ? 2*(i+rand())/count-1 : 2*rand()-1)
          : (fog ? .65 : 1.33)*(rand()+rand()-1);
        const q = rand()+rand()-1;
        p.side = side;
        p.variance = q;
        p.born = born;
        p.stream = stream;
        p.wake = (fog ? 1.16 : 1.8)*p.stream;
        // A few slower specks stay close to the key as the fast front rises.
        const slow = !fog && !rim && rand() < .20+.28*Math.exp(-born*12);
        if (slow) p.side *= .45;
        p.kick = fog ? (rim ? .37 : .42) : slow ? .11 : rim ? 1.10 : 1.69;
        p.speed = power*(fog ? 1+.155*q : slow ? .10+.56*rand() : 1+.46*q);
        flight(j, p, a, now);

        // Stagger the last glints. The much softer air stays visible
        // after the last white point has cooled.
        const fade = ease((life-a)/(fog ? 4.2 : 1.45));
        if (fog) {
          deflect(j,p,i,now,prev,0);
          const px = cx+now.x, py = now.y;
          const size = 1.21+.73*Math.min(a,1.74);
          const lift = .10+.90*ease((a+.014)/.23);
          // Keep the initial bloom identical. After 850 ms the colored
          // mist loses light more slowly, even before the final fade.
          // Motion and spark exposure still use the original song clock.
          const late = Math.max(0,a-.85);
          const decay = (.43+.57*strength)*Math.exp(-(.60+.045*detached)*a
            + .54*(late-(1-Math.exp(-1.8*late))/1.8))*fade;
          const body = rim ? (.047-.010*Math.abs(side))*(1-.95*now.inward) :
            (.062+.069*Math.exp(-born*7))*Math.exp(-Math.min(2.0,released)*(.57-.28*detached));
          // Old puffs on the exposed edge remain visible after the
          // glowing center disperses. Overlapping streams mix sooner.
          const mixing = ease((a-.61)/1.5);
          const thin = (1-.78*mixing*(rim ? 1-.88*Math.abs(side) : .97))
            /(1+mixing*(.84*now.crowd+1.32*j.wake));
          const exposed = rim ? Math.abs(side)*(1-now.inward) : 0;
          const shellLight = 1+2.02*mixing*detached*exposed*rimStrength;
          const opacity = energy*lift*decay*body*thin*shellLight*(rim ? 1-.25*detached : 1+.48*detached)
            *(1-.37*ease((py-5.5)/3)*mixing)*(1+.21*p.stream*(1-now.crowd))*(1+.13*now.crowd*Math.min(1,a))*share;
          // Repeated jets diffuse the old rim across a wider patch.
          // Spread the same light over that patch instead of stacking it.
          const diffusion = 1+.42*mixing*j.wake;
          const width = diffusion*size*(rim ? 1.05-.20*detached : (.31+.44*ease(py*.30))*(1-.33*detached));
          // The rim thins into a curved, detached front, leaving a short
          // luminous stem that follows the last material out of the key.
          const front = Math.exp(-3.1*a);
          const edge = rim ? (1.16-.84*Math.abs(side))*front : 0;
          const shell = edge*pulse(a*11);
          puff(ink, px, -py, width*(1-.26*edge), size*(1-.68*edge)*(1-.20*detached), opacity*(1+.85*shell)/diffusion);
          if (rim) {
            const curl = 2.2*shell*ease(released/.12);
            puff(ink,px,-py,.78*width,.46*size,opacity*curl);
          }
          puff(ink, px, -py, width*2.15, size*2.15, opacity*.05/diffusion);
          if (!rim) {
            const residual = Math.exp(-5.5*released-4.5*a);
            puff(ink,px,-py,.29+.19*detached,.90,.43*residual);
          }
        } else {
          // Sample a short exposure in song time, independent of refresh rate.
          // As a spark slows, its two endpoints naturally converge to a dot.
          const exposure = 1-.32*(1-now.crowd)/(1+Math.pow(now.y/5.3,4));
          const shutter = .023*(1-.14*(1-strength))*(1-.66*cool)*exposure
            *(1-.13*p.stream*(1-now.crowd))*(.75+.48*rand())*(1+.13*now.crowd*Math.min(1,released*5));
          flight(j, p, Math.max(0,a-shutter), prev);
          deflect(j,p,i,now,prev,shutter);
          const px = cx+now.x, py = now.y;
          const contrast = .53*Math.abs(side)-.34+.52*sparkStrength-.34*now.crowd+.35*j.wake;
          // High flecks lose their white cores before the much broader
          // trail of suspended, colored light breaks up.
          const high = ease((py-6.1)/3.5)*ease((a-.8)/1.35);
          // Bright flecks outlast the weaker ones in a suspended cloud.
          const glint = rand();
          const thinning = 1-high*(.16+.63*ease((py-9.5)/3.1));
          const exposed = ease((Math.abs(now.x)-3.2)/3.2);
          const scatter = 1+high*((1.83+.42*exposed)*ease((glint-.48+.12*exposed)/.14)-.87);
          if (i%4 === 0 && high>0)
            puff(ink,px,-py,2.9,2.16,.0035*high*fade*energy);
          const brightness = thinning*scatter*(.43+.51*rand())*(1-cool*(.01+.36*ease((py-2.5)/5)))
            *(1-.09*p.stream)*fade*(.83-.13*Math.min(1,a))*(1-.22*ease((a-2.35)/3.5))
            *(rim ? .40+.60*ease(a/.24) : 1)
            *(1+cool*ease((a-.46)/1.1)*contrast)*share;
          trails[Math.min(8,Math.round(8*brightness))].push(px*u, -py*u, (cx+prev.x)*u, -prev.y*u);
        }
      }
    }
  }

  function atmosphere(c, jets, top, u) {
    if (REDUCED) return;
    activeInks.clear();
    for (const j of jets) {
      if (!activeInks.has(j.ink)) activeInks.set(j.ink,[]);
      activeInks.get(j.ink).push(j);
    }
    c.save(); c.translate(0,top); c.globalCompositeOperation = 'lighter';
    air.setTransform(18,0,0,18,0,540);
    air.clearRect(0,-30,52,30);
    // Keep the single-pass path for cool palettes on high-precision canvases.
    const separate = tintAfter || [...activeInks.keys()].some(ink=>ink.ember);
    for (const [ink,group] of activeInks) {
      for (const a of ink.trails) a.length = 0;
      air.globalCompositeOperation = 'lighter';
      for (const j of group) plume(j,u);
      if (hasFaint) {
        air.globalAlpha = 1/8;
        air.drawImage(faintAir.canvas,0,-30,52,30);
        faintAir.clearRect(0,-30,52,30);
        hasFaint = false;
      }
      // On an 8-bit canvas only combined opacity is reliable. Reapply
      // the color after accumulation, independently for each ink.
      if (separate) {
        colorMist(ink);
        c.drawImage(air.canvas,0,-30*u,52*u,30*u);
        air.clearRect(0,-30,52,30);
      }
    }
    if (!separate) c.drawImage(air.canvas,0,-30*u,52*u,30*u);
    c.lineCap = 'round';
    for (const {spark,trails} of activeInks.keys()) {
      c.strokeStyle = spark;
      for (let i = 1; i < trails.length; i++) {
        const a = trails[i]; if (!a.length) continue;
        c.lineWidth = Math.max(.67/view.dpr,u*(.043+.0013*i));
        c.globalAlpha = .078*i; c.beginPath();
        for (let p = 0; p < a.length; p += 4) { c.moveTo(a[p],a[p+1]); c.lineTo(a[p+2],a[p+3]); }
        c.stroke();
        c.lineWidth *= 2; c.globalAlpha = .013*i; c.stroke();
      }
    }
    c.restore();
  }

  // A refractive inner edge with a bright lip, a darker centre and small
  // variations fixed to the glass. Cache the material, including its halo.
  function glass(w,h,seed,paint) {
    const id = paint.hex + '/' + w + '/' + h + '/' + (seed%7);
    if (tiles.has(id)) return tiles.get(id);
    const pad = 3, c = surface(w+2*pad,h+2*pad), im = c.createImageData(c.canvas.width,c.canvas.height);
    const r = Math.min(16,w*.46,h*.476), phase = seed%7;
    for (let y = 0, i = 0; y < h+6; y++) for (let x = 0; x < w+6; x++,i+=4) {
      const dx = Math.abs(x-pad+.5-w/2) - w/2+r, dy = Math.abs(y-pad+.5-h/2) - h/2+r;
      const d = r - Math.hypot(Math.max(0,dx),Math.max(0,dy)) - Math.min(0,Math.max(dx,dy));
      const grain = Math.sin(x*.16+y*.059+phase+Math.sin(y*.11)) *
        Math.sin(y*.136-x*.093+phase*3+Math.sin(x*.21-y*.042)) + .21*Math.sin(x*.21+y*.61+phase);
      const lip = clamp((3.35 - Math.abs(d-1.1) + grain*.77)/1.9,0,1);
      const inner = Math.exp(-Math.max(0,d-1.7)/8.8);
      const caustic = Math.max(0, grain+.04) * inner;
      const core = Math.exp(-h/29);
      const a = im.data;
      const highlight = 3 + 172*lip + 74*caustic + 181*core;
      const color = .30 + .63*inner - .47*lip + .07*caustic - .04*core;
      a[i] = highlight + color*paint.rgb[0];
      a[i+1] = highlight + color*paint.rgb[1];
      a[i+2] = highlight + color*paint.rgb[2];
      a[i+3] = d < -.45 ? Math.max(0,(d+3)*33) : 176 + 79*inner;
      if (d < -.45) a[i] = a[i+1] = a[i+2] = 0;
    }
    c.putImageData(im,0,0);
    if (tiles.size >= 160) tiles.delete(tiles.keys().next().value);
    tiles.set(id,c.canvas); return c.canvas;
  }
  function note(c,n,t,top,u) {
    const paint = n.source.paint, ink = lightFor(paint);
    const key = view.L.keys[n.k], x = key.x+key.w/2, y = top-(n.s-t)*FALL*u;
    const w = key.w*.946, h = Math.max(.24*u,(n.e-n.s)*FALL*u);
    const r = Math.min(w/2,h/2,u*.24);
    if (!P.hands[n.h]) {
      c.globalAlpha = .7; c.lineWidth = 1.2; c.strokeStyle = paint.hex;
      roundRect(c,x-w/2,y-h,w,h,r); c.stroke(); return;
    }
    c.globalCompositeOperation = 'lighter';
    // Even illumination along the sides of long notes.
    const count = Math.ceil(h/u);
    const start = Math.max(0, Math.floor((y-top-2*u)*count/h));
    for (let i = start; i < count; i++) {
      const cy = y-(i+.5)*h/count;
      if (cy < view.laneTop-2*u) break;
      glow(c,ink.glow,x,cy,1.78*u,1.6*u,.227);
      glow(c,ink.glow,x,cy,3.5*u,3.3*u,.037);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    const tw = Math.round(w/u*70), th = Math.min(720,Math.round(h/u*70));
    const tile = glass(tw,th,n.seed,paint), px = 3*w/tw, py = 3*h/th;
    if (h/u <= 10) c.drawImage(tile,x-w/2-px,y-h-py,w+2*px,h+2*py);
    else {
      // Tile the middle of very long holds so their caps stay round.
      const unit = u/70, dx = x-w/2-px, dw = w+2*px;
      c.drawImage(tile,0,0,tw+6,36,dx,y-h-3*unit,dw,36*unit);
      c.drawImage(tile,0,36,tw+6,th-66,dx,y-h+33*unit,dw,h-66*unit);
      c.drawImage(tile,0,th-30,tw+6,36,dx,y-33*unit,dw,36*unit);
    }
  }
  function paintKeys(L,h,d) {
    layout = L; height = h;
    const layers = [];
    for (const black of [false,true]) {
      const c = surface(view.W*d,h*d); c.scale(d,d);
      const len = black ? h*.655 : h, u = L.ww;
      for (const key of L.keys) {
        if (key.black !== black) continue;
        const {x,w} = key, g = c.createLinearGradient(0,0,0,len);
        const light = .53 + .47*ease(x/view.W);
        const gray = (v) => 'rgb('+[v*light,v*light*1.02,v*light*1.07].join(',')+')';
        g.addColorStop(0,black?'#081113':gray(160));
        g.addColorStop(.53,black?'#020406':gray(142));
        g.addColorStop(.95,black?'#000103':gray(111));
        g.addColorStop(1,black?'#010102':gray(96));
        c.fillStyle = g; c.shadowColor = '#000a'; c.shadowBlur = .14*u*d; c.shadowOffsetX = -.055*u*d;
        roundRect(c,x+.012*u,-3,w-.024*u,len+3,.075*u); c.fill();
        c.shadowColor = 'transparent';
        const edge = c.createLinearGradient(x,0,x+w,0);
        edge.addColorStop(0,'#0006'); edge.addColorStop(.08,'#0000'); edge.addColorStop(.89,'#0000'); edge.addColorStop(.98,'#ffffff0d'); edge.addColorStop(1,'#0007');
        c.fillStyle = edge; c.fill();
      }
      layers.push(c.canvas);
    }
    keyboard = layers;
  }
  // Cache the luminous rim of the keyboard separately from note movement.
  let rim, rimPalette, rimLayout;
  function strikeLine(L) {
    const palette = Colors.palette;
    if (rimPalette === palette && rimLayout === L) return rim;
    const c = surface(view.W,96), w = c.canvas.width;
    const gradient = c.createLinearGradient(0,0,w,0);
    if (Colors.mode === 'hands') {
      // one colour turns into the other over the keys both hands use in this song
      L.keys.forEach((k,i) => gradient.addColorStop(clamp((k.x+k.w/2)/w,0,1),Colors.key(i).hex));
    } else {
      const [lo,hi] = Colors.range;
      const x = k => (L.keys[k].x+L.keys[k].w/2)/w;
      const a = Colors.mode === 'gradient' ? x(lo) : 0, b = Colors.mode === 'gradient' ? x(hi) : 1;
      palette.forEach((p,i) => gradient.addColorStop(a+(b-a)*i/Math.max(1,palette.length-1),p.hex));
    }
    c.fillStyle = gradient; c.fillRect(0,0,w,96);
    c.globalCompositeOperation = 'destination-in';
    const opacity = c.createLinearGradient(0,0,0,96);
    for (const [p,v] of [[0,0],[.33,.16],[.505,.55],[.532,.85],[.565,.29],[1,0]]) opacity.addColorStop(p,'rgba(0,0,0,'+v+')');
    c.fillStyle = opacity; c.fillRect(0,0,w,96);
    rimPalette = palette; rimLayout = L; rim = c.canvas;
    return rim;
  }
  function impact(c,j,u) {
    const { x, age, seed, light } = j;
    // Short, uneven blades flare out from the actual point of contact.
    const r = mulberry(seed + Math.floor(age*25));
    const kick = .78+.39*(1-Math.exp(-age*80))*Math.exp(-age*4.2);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = Math.min(.97,light); c.fillStyle = j.ink.crown;
    c.beginPath(); c.moveTo(x-.61*u,0);
    for (let i = 0; i < 9; i++) {
      const side = (i-4)/4, edge = Math.abs(side);
      const dx = side*(.86+.17*r()) + (r()-.5)*.14;
      const dy = (.34+.38*r())*(1-.34*edge) + (Math.abs(i-4)===3 ? .32 : 0);
      c.lineTo(x+dx*u*kick,-dy*u*kick);
      c.lineTo(x+(side+.125)*.54*u,-(.15+.17*r())*u*kick);
    }
    c.lineTo(x+.61*u,0); c.fill();
    c.globalCompositeOperation = 'lighter';
  }
  function keys(c,jets,top,u) {
    const {W,H,L,dpr} = view, h = H-view.playKbTop;
    if (layout !== L || height !== h) paintKeys(L,h,dpr);
    c.save(); c.translate(0,top);
    c.save(); c.beginPath(); c.rect(0,0,W,h); c.clip();
    c.globalAlpha = 1; c.drawImage(keyboard[0],0,0,W,h);
    c.globalCompositeOperation = 'lighter';
    for (const j of jets) {
      if (j.light < .005) continue;
      const {x,key,light} = j;
      glow(c,j.ink.glow,x,h*.08,2.05*u,h*1.06,.58*light);
      glow(c,j.ink.glow,x,0,4*u,h*1.55,.23*light);
      const g = c.createLinearGradient(0,0,0,h);
      g.addColorStop(0,j.ink.top); g.addColorStop(.37,j.ink.mid); g.addColorStop(1,'transparent');
      c.fillStyle = g; c.globalAlpha = light;
      const half = u * (key.black ? .69 : .52);
      c.fillRect(x-half,0,2*half,h);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.drawImage(keyboard[1],0,0,W,h);
    c.globalCompositeOperation = 'lighter';
    for (const j of jets) if (j.light > .005 && j.key.black) {
      const g = c.createLinearGradient(0,0,0,h*.655);
      g.addColorStop(0,j.ink.top); g.addColorStop(.3,j.ink.mid); g.addColorStop(1,j.ink.dark);
      c.globalAlpha = j.light; c.fillStyle = g; c.fillRect(j.key.x,0,j.key.w,h*.655);
    }
    if (!P.playing) for (const k of L.keys) if (K.next[k.i]) {
      c.globalAlpha = .85; c.fillStyle = (Colors.next[k.i]?.paint || Colors.key(k.i)).hex;
      c.fillRect(k.x+k.w*.26,u*.23,k.w*.48,2);
    }
    c.restore(); c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 1; c.drawImage(strikeLine(L),0,-1.55*u,W,2.9*u);
    for (const j of jets) {
      const { x, light, age } = j;
      if (light < .005) continue;
      glow(c,j.ink.frost,x,-.22*u,u*3.9,u*4.6,.43*light);
      glow(c,j.ink.glow,x,0,u*2.18,u*1.75,.12*light);
      glow(c,j.ink.frost,x,0,u*1.84,u*1.32,.10*light);
      if (REDUCED || age >= j.duration) continue;
      impact(c,j,u);
    }
    c.restore();
  }
  function draw(c,t,top,alpha) {
    const {W,H,L,laneTop} = view, u = L.ww;
    if (score !== P.song.notes) prepare(P.song.notes);
    const past = [], visible = [], wall = nowS();
    for (let i = lowerBound(spans,t-longest-MIST_LIFE); i < spans.length; i++) {
      const n = spans[i];
      if (n.s > t + (top-laneTop)/(FALL*u)+.12) break;
      if (n.e <= n.s) continue;
      if (n.s <= t && n.e+MIST_LIFE > t && P.hands[n.h]) past.push(n);
      if (n.e > t) visible.push(n);
    }
    frame++;
    spare = performance.now()+(P.playing ? 7 : 60);
    const jets = past.map(n => jet(n,t,spans,L));
    while (manual.length && manual[0].e+MIST_LIFE+NEAR < wall) {
      manual.shift();
    }
    for (const n of manual) if (n.e+MIST_LIFE > wall) jets.push(jet(n,wall,manual,L));
    let alive = 0;
    for (const j of jets) alive += Math.min(1,j.age/.4)*ease((j.duration+MIST_LIFE-j.age)/4);
    crush = Math.min(1,70/Math.max(1,alive));
    for (const [note,h] of trajectories) if (h.frame!==frame) trajectories.delete(note);
    c.save();
    c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0,0,W,H);
    c.save(); c.beginPath(); c.rect(0,laneTop,W,top-laneTop); c.clip();
    atmosphere(c,jets,top,u);
    for (const black of [false,true]) for (const n of visible) if (L.keys[n.k].black === black) note(c,n,t,top,u);
    c.restore();
    keys(c,jets,top,u);
    if (alpha < .999) {
      c.globalCompositeOperation = 'destination-in'; c.globalAlpha = alpha;
      c.fillRect(0,0,W,H);
    }
    c.restore();
  }
  function init() {
    const button = $('#neon');
    const sync = () => {
      button.setAttribute('aria-pressed',String(enabled));
      document.body.classList.toggle('neon',enabled);
    };
    sync();
    button.addEventListener('click', () => {
      enabled = !enabled; sync(); manual.length = 0;
      try { localStorage.setItem('lento.look',enabled ? 'neon' : 'classic'); } catch {}
      layoutAll();
    });
  }
  return { draw, init, down, up, get enabled() { return enabled; } };
})();
