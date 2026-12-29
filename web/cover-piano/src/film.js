// The camera's film: depth of field, a little light spilling, exposure, grain.
import * as THREE from 'three';
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; qs.add(quad);
export const VS = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
export const pass = (u, f) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: 'varying vec2 v;\n' + f, depthTest: false, depthWrite: false, toneMapped: false });
export const run = (r, m, to) => { quad.material = m; r.setRenderTarget(to || null); r.render(qs, qc); };
export const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
export function film(renderer) {
  let main, half, blur, down = [], up = [], W = 0, H = 0; const T = (v = null) => ({ value: v });
  const coc = `uniform sampler2D tDepth; uniform vec2 nf; uniform float focus, aper, maxR; float dist(vec2 uv){ float z = texture2D(tDepth, uv).x; float n = nf.x, f = nf.y; return 2. * n * f / (f + n - (z * 2. - 1.) * (f - n)); } float cocAt(vec2 uv){ float d = dist(uv); return clamp(aper * (d - focus) / d, -maxR, maxR); }`;
  const shared = { tDepth: T(), nf: T(new THREE.Vector2()), focus: T(40), aper: T(0), maxR: T(20) };
  const pre = pass({ t: T(), ...shared }, coc + 'uniform sampler2D t; void main(){ gl_FragColor = vec4(min(texture2D(t, v).rgb, vec3(14.)), cocAt(v)); }');
  const gather = pass({ t: T(), px: T(new THREE.Vector2()) }, `uniform sampler2D t; uniform vec2 px; void main(){ vec4 c = texture2D(t, v); float my = abs(c.a); vec3 sum = c.rgb; float w = 1., big = my; float r0 = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
    for (int i = 1; i < 56; i++) { float f = sqrt(float(i) / 56.), a = float(i) * 2.399963 + r0 * .12; float R = f * 22.; vec4 s = texture2D(t, v + vec2(cos(a), sin(a)) * R * px); float sc = abs(s.a); if (s.a > c.a + .5) sc = min(sc, my * 1.6); float k = smoothstep(R - 1.5, R + .5, sc); sum += s.rgb * k; w += k; big = max(big, sc * k); } gl_FragColor = vec4(sum / w, big); }`);
  const dn = pass({ t: T(), px: T(new THREE.Vector2()), thr: T(0) }, 'uniform sampler2D t; uniform vec2 px; uniform float thr; void main(){ vec3 c = texture2D(t, v).rgb * .25; for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1. : 1., i % 2 == 0 ? -1. : 1.); c += texture2D(t, v + o * px).rgb * .1875; } c = min(c, vec3(8.)); float l = max(c.r, max(c.g, c.b)); c *= thr > 0. ? smoothstep(thr * .5, thr * 2., l) : 1.; gl_FragColor = vec4(c, 1.); }');
  const upm = pass({ t: T(), b: T(), px: T(new THREE.Vector2()), k: T(1) }, 'uniform sampler2D t, b; uniform vec2 px; uniform float k; void main(){ vec3 c = vec3(0.); for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) c += texture2D(t, v + vec2(x, y) * px).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.) / 16.; gl_FragColor = vec4(c * k + texture2D(b, v).rgb, 1.); }');
  const last = pass({ t: T(), bl: T(), gl: T(), ...shared, expo: T(1), glow: T(.042), time: T(0), dim: T(1), res: T(new THREE.Vector2()) }, coc + `uniform sampler2D t, bl, gl; uniform float expo, glow, time, dim; uniform vec2 res;
    vec3 curve(vec3 x){ x *= .62; return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main(){ vec2 e = 1.2 / res; vec4 b = texture2D(bl, v) * .2; for (int i = 0; i < 8; i++) { float a = float(i) * .7854; b += texture2D(bl, v + vec2(cos(a), sin(a)) * e * (i % 2 == 0 ? 1.6 : 3.)) * .1; } float k = smoothstep(.6, 2.2, max(b.a, abs(cocAt(v)))); vec3 c = mix(texture2D(t, v).rgb, b.rgb, k); c += texture2D(gl, v).rgb * glow; vec2 q = (v - .5) * vec2(1., .9); c *= mix(1., .55, smoothstep(.22, .85, length(q) * 1.25)); c *= expo * dim; c = curve(c); c = mix(c, c * c * (3. - 2. * c), .25);
      c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); c += (h(gl_FragCoord.xy + fract(time) * 517.) - .5) * mix(.030, .016, c.g); gl_FragColor = vec4(c, 1.); }`);
  return { last, passes: [pre, gather, dn, upm], shared, get main() { return main; },
    size(w, h) { W = w; H = h; for (const x of [main, half, blur, ...down, ...up]) x?.dispose(); main = rt(w, h, { depthBuffer: true, samples: 4 }); main.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); half = rt(w / 2, h / 2); blur = rt(w / 2, h / 2); down = []; up = []; for (let i = 0, a = w / 4, b = h / 4; i < 6; i++, a /= 2, b /= 2) { down.push(rt(a, b)); up.push(rt(a, b)); } },
    draw(scene, cam, time) {
      renderer.setRenderTarget(main); renderer.clear(); renderer.render(scene, cam); shared.tDepth.value = main.depthTexture; shared.nf.value.set(cam.near, cam.far);
      pre.uniforms.t.value = main.texture; run(renderer, pre, half); gather.uniforms.t.value = half.texture; gather.uniforms.px.value.set(2 / W, 2 / H); run(renderer, gather, blur);
      let src = half; down.forEach((d, i) => { dn.uniforms.t.value = src.texture; dn.uniforms.px.value.set(1 / src.width, 1 / src.height); dn.uniforms.thr.value = i ? 0 : .5; run(renderer, dn, d); src = d; });
      let u = down[5]; for (let i = 4; i >= 0; i--) { upm.uniforms.t.value = u.texture; upm.uniforms.b.value = down[i].texture; upm.uniforms.px.value.set(1 / u.width, 1 / u.height); upm.uniforms.k.value = .9; run(renderer, upm, up[i]); u = up[i]; }
      const l = last.uniforms; l.t.value = main.texture; l.bl.value = blur.texture; l.gl.value = up[0].texture; l.time.value = time; l.res.value.set(W, H); run(renderer, last, null);
    } };
}
