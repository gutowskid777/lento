// One grand piano at night. Units: a white key is 1 wide. x along the keys, y up, z toward the player. The backs of the keys are at z = 0.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const LANE = { z: .16, y0: .02, h: 12.6 };                                // where the app's picture stands
const FALL_Z = -.02, KEYLEN = 6.4, BLACKLEN = 4.1;

// ---------- light that really comes from the live picture ----------
export const U = { lane: { value: null }, soft: { value: null }, gain: { value: 1 }, spec: { value: 1 }, mirror: { value: null }, mirrorM: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2(1, 1) }, time: { value: 0 } };
const HEAD = `
uniform sampler2D uLane, uSoft, uMirror; uniform float uGain, uSpec; uniform mat4 uMirrorM; varying vec3 vWP;
vec2 laneUV(vec3 p){ return vec2(p.x / 52. + .5, (p.y - ${LANE.y0.toFixed(3)}) / ${LANE.h.toFixed(3)}); }
vec3 softAt(vec2 uv){ return textureLod(uSoft, clamp(uv, .002, .998), 0.).rgb; }
vec3 laneDiffuse(vec3 P, vec3 N){ vec3 sum = vec3(0.); float d = max(.05, P.z - ${LANE.z.toFixed(3)});
  for (int j = 0; j < 4; j++) { float y = j == 0 ? .35 : j == 1 ? 1.3 : j == 2 ? 3.4 : 8.; float dy = j == 0 ? .7 : j == 1 ? 1.4 : j == 2 ? 3. : 6.; float s = max(dy, d * .55 + .35);
    for (int i = -1; i <= 1; i++) { vec3 q = vec3(P.x + float(i) * s, y, ${LANE.z.toFixed(3)}); vec3 r = q - P; float r2 = dot(r, r); vec3 l = r / sqrt(r2); sum += softAt(laneUV(q)) * max(0., dot(N, l)) * max(0., -l.z) * dy * s / (r2 + .35); } }
  return sum * .32; }
vec3 laneSpec(vec3 P, vec3 N, vec3 V, float rough){ vec3 R = reflect(-V, N); if (R.z > -.02) return vec3(0.); float t = (${LANE.z.toFixed(3)} - P.z) / R.z; if (t < 0.) return vec3(0.); vec3 h = P + R * t; vec2 uv = laneUV(h); if (uv.y > 1.) return vec3(0.);
  float w = rough * rough * t * 1.7 + .02, lod = log2(max(1., w * 40.)); vec3 c = vec3(0.); vec2 e = vec2(w / 52., w * 1.8 / ${LANE.h.toFixed(3)});
  c += textureLod(uLane, uv, lod).rgb * .28; c += (textureLod(uLane, uv + e * vec2(.7, .3), lod).rgb + textureLod(uLane, uv + e * vec2(-.7, -.3), lod).rgb + textureLod(uLane, uv + e * vec2(-.3, .8), lod).rgb + textureLod(uLane, uv + e * vec2(.3, -.8), lod).rgb) * .18; return c * smoothstep(-.02, .01, uv.y) * smoothstep(0., .01, uv.x) * smoothstep(1., .99, uv.x); }
`;
export function lit(mat, o = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uLane: U.lane, uSoft: U.soft, uGain: U.gain, uSpec: U.spec, uMirror: U.mirror, uMirrorM: U.mirrorM }, o.uniforms || {});
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD + (o.head || '')).replace('#include <map_fragment>', '#include <map_fragment>\n' + (o.color || '')).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (o.emit || ''))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 Nw = inverseTransformDirection(normal, viewMatrix), Vw = normalize(cameraPosition - vWP); float fr = ${(o.f0 ?? .045).toFixed(3)} + (1. - ${(o.f0 ?? .045).toFixed(3)}) * pow(1. - clamp(dot(Nw, Vw), 0., 1.), 5.);
        reflectedLight.directDiffuse += laneDiffuse(vWP, Nw) * material.diffuseColor * uGain * ${(o.diff ?? 1).toFixed(2)};
        reflectedLight.directSpecular += laneSpec(vWP, Nw, Vw, ${(o.rough ?? .3).toFixed(3)}) * fr * uSpec * ${(o.sp ?? 1).toFixed(2)};
        ${o.light || ''} }`);
  };
  mat.customProgramCacheKey = () => JSON.stringify([o.color, o.emit, o.light, o.f0, o.diff, o.rough, o.sp]); return mat;
}

export function layout() {                                                       // the app's own keyLayout, at one unit to a white key
  const BLACK = new Set([1, 3, 6, 8, 10]), off = { 1: -.12, 3: .12, 6: -.15, 8: 0, 10: .15 }, bw = .6, keys = []; let wi = 0;
  for (let p = 21; p <= 108; p++) { const pc = p % 12; if (BLACK.has(pc)) keys.push({ p, black: true, x: wi - bw / 2 + off[pc] * bw - 26, w: bw }); else { keys.push({ p, black: false, x: wi - 26, w: 1 }); wi++; } }
  return keys;
}

const noiseTex = (n, f) => { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), d = x.createImageData(n, n); for (let i = 0; i < n * n; i++) { const v = f(i % n, Math.floor(i / n)); d.data.set([v, v, v, 255], i * 4); } x.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
const strip = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };

function whiteGeo(k, keys) {
  const g = .021, near = keys.filter((b) => b.black && b.x < k.x + 1 && b.x + b.w > k.x), notch = BLACKLEN + .1; let l = k.x + g, r = k.x + 1 - g, L2 = l, R2 = r;
  for (const b of near) { if (b.x < k.x) L2 = Math.max(L2, b.x + b.w + .035); else R2 = Math.min(R2, b.x - .035); }
  const c = k.x + .5, B = .035, s = new THREE.Shape(), P = (x, z, f = 'lineTo') => s[f](x - c, -z), rr = .06, a = KEYLEN - B; l += B; r -= B; L2 += B; R2 -= B;
  P(L2, 0, 'moveTo'); P(L2, notch); if (L2 > l + .001) P(l, notch); P(l, a - rr); s.quadraticCurveTo(l - c, -a, l + rr - c, -a); P(r - rr, a); s.quadraticCurveTo(r - c, -a, r - c, -(a - rr)); if (R2 < r - .001) P(r, notch); P(R2, notch); P(R2, 0); P(L2, 0);
  const top = new THREE.ExtrudeGeometry(s, { depth: .2, bevelEnabled: true, bevelThickness: B, bevelSize: B, bevelSegments: 4, curveSegments: 5 }); top.rotateX(-Math.PI / 2); top.translate(0, -.2 - B, 0);
  const body = new THREE.BoxGeometry(1 - g * 2 - .03, .9, 2.1); body.translate(0, -.72, KEYLEN - .12 - 1.05); return mergeGeometries([strip(top), strip(body)]);
}
function blackGeo() {
  const h = .86, len = BLACKLEN, g0 = new RoundedBoxGeometry(.6, h, len, 5, .085); g0.deleteAttribute('normal'); g0.deleteAttribute('uv'); const g = mergeVertices(g0.index ? g0 : g0, 1e-4), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = p.getY(i) / h + .5, f = p.getZ(i) / len + .5; p.setX(i, p.getX(i) * (1 - .27 * Math.max(0, (k - .35) / .65))); p.setZ(i, p.getZ(i) - .42 * k * k * f + .0); p.setY(i, p.getY(i) - .05 * k * f); }
  g.computeVertexNormals(); g.translate(0, .52 - h / 2, len / 2); return g;
}

export function build(scene) {
  const keys = layout(), K = { keys, pick: [], hide: [] }, pivot = -9;
  const grain = noiseTex(256, () => 118 + Math.random() * 20), streak = (() => { const row = new Float32Array(256).map(() => Math.random()); return noiseTex(256, (x, y) => 120 + 14 * row[x] + 6 * Math.random()); })(); streak.repeat.set(1, .15);
  const ivory = [0, 1, 2, 3].map((i) => lit(new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setHSL(.108 + i * .004, .20 + i * .02, .845 - i * .012), roughness: .30, envMapIntensity: .8, clearcoat: .35, clearcoatRoughness: .16 }), { f0: .05, rough: .27, sp: 1.25, diff: 1 }));
  const ebony = lit(new THREE.MeshPhysicalMaterial({ color: '#0a0a0b', roughness: .42, envMapIntensity: 1.1, clearcoat: .25, clearcoatRoughness: .3 }), { f0: .05, rough: .36, sp: 1.2, diff: 1.3 });
  const lacquer = lit(new THREE.MeshPhysicalMaterial({ color: '#050506', roughness: .5, envMapIntensity: 1, clearcoat: 1, clearcoatRoughness: .045 }), { f0: .05, rough: .1, sp: 1.2 });
  const desky = lit(new THREE.MeshPhysicalMaterial({ color: '#060606', roughness: .55, envMapIntensity: 1, clearcoat: .7, clearcoatRoughness: .34 }), { f0: .05, rough: .3, sp: 1 });
  const satin = lit(new THREE.MeshPhysicalMaterial({ color: '#060606', roughness: .55, envMapIntensity: .8, clearcoat: .8, clearcoatRoughness: .26 }), { f0: .05, rough: .24, sp: 1 });
  // the fallboard: the same lacquer, with a true mirror picture of the keys in it
  const fallmat = lit(new THREE.MeshPhysicalMaterial({ color: '#050506', roughness: .5, envMapIntensity: .8, clearcoat: 1, clearcoatRoughness: .06 }), { f0: .05, rough: .1, sp: 1, light: `if (Nw.z > .9) { vec4 mp = uMirrorM * vec4(vWP, 1.); vec2 muv = mp.xy / mp.w * .5 + .5; float ml = clamp((vWP.y - .7) * .35, 0., 2.6); vec3 m = textureLod(uMirror, muv, ml).rgb * .5 + (textureLod(uMirror, muv + vec2(.0012, .001) * ml, ml).rgb + textureLod(uMirror, muv - vec2(.0012, .001) * ml, ml).rgb) * .25; reflectedLight.directSpecular += min(m, vec3(3.)) * (fr * 1.15 + .05); }` });
  const felt = lit(new THREE.MeshPhysicalMaterial({ color: '#8d0f1c', roughness: 1, sheen: 1, sheenRoughness: .6, sheenColor: new THREE.Color('#c0303a'), bumpMap: grain, bumpScale: 1.2, envMapIntensity: .5 }), { diff: .10, sp: 0 }); grain.repeat.set(40, 1);
  const brass = lit(new THREE.MeshStandardMaterial({ color: '#c79a52', metalness: 1, roughness: .26, envMapIntensity: 2.4 }), { sp: 1 });
  const bg = blackGeo();
  keys.forEach((k, i) => { const g = new THREE.Group(), m = new THREE.Mesh(k.black ? bg : whiteGeo(k, keys), k.black ? ebony : ivory[(i * 7) % 4]); g.position.set(k.x + k.w / 2, 0, pivot); m.position.z = -pivot; m.castShadow = m.receiveShadow = true; m.userData.key = k; g.add(m); scene.add(g); k.g = g; k.m = m; k.d = 0; k.i = i; K.pick.push(m); });

  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  const box = (w, h, d, r = .12) => new RoundedBoxGeometry(w, h, d, 4, r);
  K.felt = add(new THREE.BoxGeometry(52.2, 1, .5, 1, 1, 1), felt, 0, .17, -.27);
  K.fall = add(box(52.6, 4.9, 1.2, .1), fallmat, 0, .74 + 2.45, FALL_Z - .6 - .02); K.hide.push(K.fall);
  add(box(61, 3.4, 1.5, .16), lacquer, 0, -2.27, KEYLEN + .95);                       // key slip
  add(new THREE.BoxGeometry(60, 2.4, 8), satin, 0, -2.3, 3.2);
  for (const s of [-1, 1]) { add(box(1.7, 1.7, KEYLEN + .5, .14), lacquer, s * 27, 0, KEYLEN / 2 + .1);   // key blocks, then the arms
    const a = new THREE.Shape(); a.moveTo(-3, -4); a.lineTo(-3, 5.6); a.lineTo(1.2, 5.6); a.bezierCurveTo(4.2, 5.6, 2.8, 1.75, 6.2, 1.55); a.bezierCurveTo(8.2, 1.45, 8.3, .2, 8.1, -1.4); a.bezierCurveTo(8, -3, 7.2, -4, 6, -4); a.lineTo(-3, -4);
    const g = new THREE.ExtrudeGeometry(a, { depth: 2.3, bevelEnabled: true, bevelSize: .12, bevelThickness: .12, bevelSegments: 5, curveSegments: 24 }); g.rotateY(-Math.PI / 2); add(toCreasedNormals(g, .7), satin, s > 0 ? 30.4 : -28.1, 0, 0); }
  // the top: the shelf behind the fallboard, and the desk that holds the music
  add(box(56, .5, 7, .14), lacquer, 0, 5.72, -4.1);
  const desk = new THREE.Group(); desk.position.set(K.deskX = 7.4, 6.0, -3.6); desk.rotation.x = -.24; scene.add(desk); K.desk = desk;
  const put = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; desk.add(m); return m; };
  K.desky = desky; put(box(54, 13.0, .6, .2), desky, -K.deskX, 6.5, -.45); put(box(54, .35, 1.5, .1), lacquer, -K.deskX, .12, .35); put(box(54, .5, .22, .09), lacquer, -K.deskX, .36, 1.05);
  // the lamp: a brass bar over the page
  const lampY = 13.9, shade = new THREE.CylinderGeometry(.62, .62, 8.4, 40, 1, true, -Math.PI * .5 - .35, Math.PI * 1.35); shade.rotateZ(Math.PI / 2); const sh = put(shade, brass, 0, lampY, 1.9); brass.side = THREE.DoubleSide; K.shade = sh; K.brass = brass;
  for (const s of [-1, 1]) { const c = new THREE.CircleGeometry(.62, 32); c.rotateY(s * Math.PI / 2); put(c, brass, s * 4.2, lampY, 1.9); }
  const arm = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 12.0, -.9], [0, 13.9, -.8], [0, 14.85, .1], [0, 14.85, 1.2], [0, 14.4, 1.9]].map((v) => new THREE.Vector3(...v))), 40, .13, 12); put(arm, brass, 0, 0, 0);
  K.bulb = put(new THREE.CylinderGeometry(.26, .26, 7.6, 20).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6.7, 4) }), 0, lampY - .08, 1.95); K.bulb.castShadow = false;
  RectAreaLightUniformsLib.init(); { const l = new THREE.RectAreaLight('#ffe2bd', 1, 8, .9); l.position.set(0, lampY - .15, 3.3); l.rotation.set(-Math.PI / 2 + .42, 0, 0); desk.add(l); K.lamp = l; }

  // ---------- the paper ----------
  K.pageLit = { value: 1 }; const PW = 9.3, PH = PW * 1290 / 980, white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  K.pages = [-1, 1].map((s) => {
    const g = new THREE.PlaneGeometry(PW, PH, 40, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = (p.getX(i) / PW + .5), t = s < 0 ? 1 - u : u; p.setZ(i, .16 * Math.exp(-t * 9) * -1 + .22 * Math.sin(Math.min(1, t * 1.15) * Math.PI) * .7 + .1 * t * t); } g.computeVertexNormals();
    const u = { pA: { value: white }, pB: { value: white }, pMix: { value: 0 }, pMark: { value: white }, pSide: { value: s }, pLit: K.pageLit };
    const mat = lit(new THREE.MeshStandardMaterial({ color: '#fbf8f1', roughness: .92, envMapIntensity: .35, map: white }), { sp: 0, diff: .85, uniforms: u, head: 'uniform sampler2D pA, pB, pMark; uniform float pMix, pSide, pLit;', color: `float ink = 1. - mix(texture2D(pA, vMapUv).r, texture2D(pB, vMapUv).r, pMix); ink = clamp(pow(ink, .8) * 1.15, 0., 1.); vec4 mk = texture2D(pMark, vMapUv); float gut = pSide < 0. ? 1. - vMapUv.x : vMapUv.x;
      vec3 sheetc = diffuseColor.rgb * (.74 + .26 * smoothstep(0., .13, gut)); sheetc *= mix(vec3(1.), vec3(0., .86, .84), clamp(mk.g, 0., 1.)); sheetc *= mix(vec3(1.), vec3(0., .5, .49), mk.b); diffuseColor.rgb = mix(sheetc, mix(vec3(.014, .013, .016), vec3(0., .30, .31), mk.r), ink);`, emit: `totalEmissiveRadiance += (vec3(0., .05, .05) * mk.r * ink + vec3(0., .34, .333) * mk.g * mk.g * (1. - ink)) * pLit;` });
    const m = put(g, mat, s * (PW / 2 + .02), PH / 2 + .38, .12); m.castShadow = false; m.userData.u = u; const back = put(new THREE.BoxGeometry(PW - .05, PH - .04, .12), new THREE.MeshStandardMaterial({ color: '#cfc8b8', roughness: 1 }), s * (PW / 2 + .02), PH / 2 + .35, -.08); back.castShadow = true; return m; });

  // ---------- the rest of the piano: rim, lid, floor ----------
  const o = new THREE.Shape(); o.moveTo(-30.4, 3); o.lineTo(-30.4, 74); o.bezierCurveTo(-30.4, 88, -14, 92, -4, 84); o.bezierCurveTo(8, 74, 4, 58, 16, 46); o.bezierCurveTo(26, 37, 30.4, 32, 30.4, 18); o.lineTo(30.4, 3); o.lineTo(-30.4, 3);
  const rim = new THREE.ExtrudeGeometry(o, { depth: 11, bevelEnabled: true, bevelSize: .25, bevelThickness: .25, bevelSegments: 4, curveSegments: 40 }); rim.rotateX(-Math.PI / 2); K.bodyM = new THREE.MeshPhysicalMaterial({ color: '#050506', roughness: .5, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: 0 }); K.rim = add(toCreasedNormals(rim, .7), K.bodyM, 0, -5.6, -.5);
  const lid = new THREE.ExtrudeGeometry(o, { depth: .7, bevelEnabled: true, bevelSize: .2, bevelThickness: .2, bevelSegments: 4, curveSegments: 40 }); lid.rotateX(-Math.PI / 2); lid.translate(30.4, 0, 0); const lg = new THREE.Group(); lg.position.set(-30.4, 6.2, -14); lg.rotation.z = .62; scene.add(lg); K.lid = new THREE.Mesh(lid, lacquer); lg.add(K.lid); K.lidG = lg;
  // the lane itself
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(620, 358), new THREE.ShaderMaterial({ uniforms: { k: K.wallK = { value: 1 } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform float k; varying vec2 v; void main(){ vec2 p = (v - vec2(.58, .56)) * vec2(1.7, 1.); float d = length(p); gl_FragColor = vec4(vec3(.017, .0115, .008) * exp(-d * d * 9.) * k + vec3(.0035, .003, .0028), 1.); }' })); wall.position.set(0, 24, -230); scene.add(wall); K.hide.push(wall);
  K.lane = new THREE.Mesh(new THREE.PlaneGeometry(52, LANE.h), new THREE.ShaderMaterial({ uniforms: { t: U.lane, k: K.laneK = { value: 1.6 }, top: K.laneTop = { value: 1 }, cut: K.laneCut = { value: 0 } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform sampler2D t; uniform float k, top, cut; varying vec2 v; void main(){ vec3 c = texture2D(t, v).rgb; c *= 1. - smoothstep(top - .38, top, v.y); c *= 1. - cut * smoothstep(.40, .55, v.y) * smoothstep(.43, .465, v.x) * smoothstep(.855, .82, v.x); float a = 1. - exp(-max(c.g, c.b) * 3.2); gl_FragColor = vec4(c * k, a * .92); }', transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); K.lane.position.set(0, LANE.y0 + LANE.h / 2, LANE.z); K.lane.renderOrder = 5; scene.add(K.lane); K.hide.push(K.lane, K.felt);

  // the name, standing far behind the piano for the last shot
  { const c = document.createElement('canvas'); c.width = 2048; c.height = 640; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; K.nameK = { value: 0 };
    K.name = new THREE.Mesh(new THREE.PlaneGeometry(1, 640 / 2048), new THREE.ShaderMaterial({ uniforms: { t: { value: t }, k: K.nameK }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform sampler2D t; uniform float k; varying vec2 v; void main(){ float a = texture2D(t, v).r; gl_FragColor = vec4(vec3(.93, .85, .73) * mix(.35, 1.05, smoothstep(.02, .8, v.y)) * k, a * min(1., k * 4.)); }', transparent: true, depthWrite: false }));
    K.name.visible = false; scene.add(K.name); K.hide.push(K.name); K.write = () => { const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 2048, 640); x.fillStyle = '#fff'; x.font = '760 600px Archivo'; x.fontStretch = 'expanded'; x.letterSpacing = '-27px'; const w = x.measureText('Lento').width, f = 600 * 1960 / w; x.font = `760 ${f}px Archivo`; x.fontStretch = 'expanded'; x.letterSpacing = `${-f * .045}px`; const m = x.measureText('Lento'); x.fillText('Lento', 1024 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2 - 0, 320 + m.actualBoundingBoxAscent / 2); t.needsUpdate = true; }; }

  // ---------- the room's light: one soft key light from the left, a strip far behind for the lacquer's edges ----------
  const key = new THREE.SpotLight('#fff4e6', 5200, 160, .62, 1, 2); key.position.set(-34, 26, 24); key.target.position.set(4, 0, 3); scene.add(key, key.target); key.castShadow = true; key.shadow.mapSize.set(4096, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 2; key.shadow.camera.near = 8; key.shadow.camera.far = 110; K.key = key;
  return K;
}

export function studio(renderer) {                                               // what the closed lid and the curved side reflect in the last shot: a wide soft light far behind, thin ones at the sides
  const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), p = (w, h, x, y, z, c, k, e = 1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(c).multiplyScalar(k) }, e: { value: e } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform vec3 c; uniform float e; varying vec2 v; void main(){ vec2 q = smoothstep(0., .5, .5 - abs(v - .5)); gl_FragColor = vec4(c * pow(q.x * q.y, e), 1.); }' })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.background = new THREE.Color(.004, .004, .005); p(40, 9, -16, 13, -30, '#ffe2c0', 1.5, 2.2); p(3, 22, 30, 9, -6, '#cfe6ff', 5); p(3, 20, -30, 8, -2, '#ffdcb4', 4); p(18, 3, 16, 5, 26, '#9ff', .7);
  return pm.fromScene(s, .02).texture;
}
export function room(renderer) {                                                 // soft boxes that only the lacquer sees
  const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), p = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  s.background = new THREE.Color(.006, .006, .0075); p(26, 1.6, -8, 15, 12, '#ffe3c2', 7); p(3, 16, -24, 6, 4, '#ffdcb4', 5); p(30, 1, 4, 14, -18, '#cfe0ff', 2.2); p(2, 10, 24, 8, -6, '#bcd4ff', 1.6); p(40, 12, 0, -12, 14, '#3a2a1e', .25);
  return pm.fromScene(s, .012).texture;
}
