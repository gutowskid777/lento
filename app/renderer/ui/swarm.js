'use strict';
/* =====================================================================================================
   The swarm (WebGL2), written for Lento. Every particle is a little piece of sound.
   State lives in float textures: position and velocity, plus heat, hand, colour and brightness.
   One fragment pass steps every particle through a slow flow made of four travelling waves; an instanced
   pass draws each one as a hairline from where it is to where it just was, added into an HDR target,
   then bloomed and tone mapped. Modes: 0 home keyboard, 1 the audio arriving, 2 listening / pulling the
   piano out, 3 writing the notes, 4 the player's keys.
   ===================================================================================================== */
const GLSL_NOISE = `
uint hx(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float h2(vec2 p) { uvec2 u = uvec2(ivec2(p) + ivec2(8192)); return float(hx(u.x ^ hx(u.y))) * (1.0 / 4294967296.0); }
`;
const VS_FULL = `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const FS_SIM = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uState, uAux, uTarget, uSeed, uKeys, uEnv, uXKey;
uniform int uMode;
uniform float uTime, uDt, uHead, uFlowRate, uSwirl, uLift, uSep, uLaunch;
uniform vec2 uRes;
uniform vec4 uPtr, uKb, uRiver, uScore, uMorph;
layout(location = 0) out vec4 oState;
layout(location = 1) out vec4 oAux;
// Four travelling waves, each the curl of a sine potential: a slow, laminar flow that never clumps.
vec2 flowAt(vec2 p) {
  float t = uTime * uFlowRate;
  float ca = cos(p.x * 0.0052 + p.y * 0.0031 + t * 1.1);
  float cb = cos(-p.x * 0.0027 + p.y * 0.0071 + 1.7 - t * 0.7);
  float cc = cos(p.x * 0.0113 - p.y * 0.0089 + 4.1 + t * 0.5);
  float cd = cos(p.x * 0.0019 + p.y * 0.0142 + t * 1.3);
  return vec2(0.512 * ca + 0.748 * cb - 0.371 * cc + 0.496 * cd, -0.859 * ca + 0.284 * cb - 0.471 * cc - 0.066 * cd);
}
vec4 keyUnder(float x) {
  int i = int(clamp(x / uKb.w, 0.0, 0.9999) * 2048.0);
  int k = int(texelFetch(uXKey, ivec2(i, 0), 0).r + 0.5);
  return texelFetch(uKeys, ivec2(k, 0), 0);
}
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy);
  vec4 st = texelFetch(uState, ij, 0), ax = texelFetch(uAux, ij, 0), tg = texelFetch(uTarget, ij, 0), sd = texelFetch(uSeed, ij, 0);
  vec2 p = st.xy, v = st.zw;
  float heat = ax.x, hue = mod(ax.y, 2.0), sat = ax.z, dim = ax.w, dt = uDt;
  bool freed = ax.y > 1.5;                 // burst out of a struck key: rides the flow and fades away
  vec2 flow = flowAt(p) * uSwirl * (0.55 + 0.9 * sd.x);
  vec2 want = vec2(0.0);
  float follow = 3.0, dimT = 1.0, satT = 0.0, cool = 1.2;
  float resp = sd.y * sd.y;                // how readily this particle answers a struck key
  int kind = int(tg.z + 0.5);
  bool home = uMode == 0;

  if (uMode == 0 || uMode == 4) {
    vec4 k = (home && kind < 2) ? texelFetch(uKeys, ivec2(int(tg.w + 0.5), 0), 0) : keyUnder(p.x);
    if (kind == 2) {                       // loose air above the keys
      want = flow * 0.9 + (tg.xy - p) * vec2(0.05, 0.25);
      float near = 1.0 - smoothstep(0.0, 160.0, abs(p.y - uKb.x));
      float kick = k.x * resp * near;
      want.y -= kick * uLift * 0.35;
      follow = 2.2; dimT = home ? 0.5 : 0.16;
      if (kick > 0.04) { hue = k.y; heat = max(heat, kick); satT = kick * 2.0; }
    } else if (kind == 1 && !home) {       // paused: gather over the keys you play next
      vec4 nk = texelFetch(uKeys, ivec2(int(tg.w + 0.5), 0), 0);
      want = (tg.xy - p) * vec2(4.0, 2.0) + flow * vec2(0.15, 0.5);
      follow = 3.2; dimT = 0.24; hue = nk.y; satT = 1.0;
    } else {
      float kick = k.x * resp;
      float len = kind == 1 ? uKb.z : uKb.y - uKb.x;
      float depth = home ? clamp((p.y - uKb.x) / len, 0.0, 1.0) : 0.0;
      // a strong strike lets the light at the front of the key go: it bursts out and is gone
      if (!freed && kick > uLaunch && sd.w < 0.5 && depth < 0.4) {
        freed = true; heat = 1.0; hue = k.y;
        float a = -1.5708 + (sd.z - 0.5) * (home ? 1.9 : 1.3), s0 = (150.0 + 420.0 * sd.x) * (0.45 + 0.55 * k.x) * (home ? 1.0 : 0.55);
        v = vec2(cos(a), sin(a)) * s0;
      }
      if (freed) {
        want = flow * (0.3 + 0.9 * (1.0 - heat)) + vec2(0.0, -30.0 * heat);
        follow = 1.5; satT = 1.0; cool = home ? 1.45 : 2.1;
        dimT = (home ? 1.7 : 1.0) * heat * heat;
        if (heat < 0.03) {                 // faded out: come back in, unseen, where it started
          freed = false; heat = 0.0; dim = 0.0; v = vec2(0.0);
          p = home ? vec2(tg.x, uKb.x + len - sd.w * 6.0) : tg.xy + vec2(0.0, 4.0);
        }
      } else if (home) {
        // light rises slowly up each key and gathers at the front edge, where the notes would land
        heat = max(heat, kick * 0.7);
        float lane = p.y < uKb.x + uKb.z ? tg.y : tg.x;   // white keys narrow where the black keys sit
        if (p.y < uKb.x - 1.0) want = (vec2(tg.x, uKb.x + 8.0) - p) * vec2(2.0, 1.3) + flow * 0.2;
        else {
          float rise = (7.0 + 95.0 * depth * depth) * (0.6 + 0.8 * sd.z);
          want = vec2((lane - p.x) * 12.0, -rise + flow.y * 0.12);
        }
        follow = 5.0;
        dimT = ((kind == 1 ? 0.16 : 1.0) + k.z * 0.5) * (1.0 - 0.82 * smoothstep(0.06, 0.95, depth));
        if (kick > 0.03 || k.z > 0.5) hue = k.y;
        satT = max(kick * 2.2, k.z * 0.6);
      } else {
        // player: a thin line of light along the top of the keys, and a hidden reservoir inside them
        heat = max(heat, kick * 0.7);
        want = (tg.xy - p) * vec2(0.4, 6.0) + flow * vec2(0.6, 0.03);
        follow = 5.0; dimT = 0.22 + 0.9 * k.z;
        if (kick > 0.03 || k.z > 0.5) hue = k.y;
        satT = max(kick * 2.2, k.z * 0.95);
      }
    }
  } else {
    hue = tg.w;                            // the hand of the note this particle will become
    if (uMode == 1) {                      // getting the audio: a river of unsorted sound
      float cy = uRiver.x + sin(p.x * 0.0042 + uTime * 0.33) * uRiver.y * 0.4;
      float o = (sd.z - 0.5) * 2.0; o = sign(o) * pow(abs(o), 1.8);
      want = vec2(uRiver.z * (0.5 + 0.9 * sd.x), (cy + o * uRiver.y - p.y) * 1.6) + flow * vec2(0.6, 0.5);
      follow = 1.8; satT = 0.2; dimT = 0.42;
    } else {
      float span = uScore.y - uScore.x;
      float u = clamp((tg.x - uScore.x) / span, 0.0, 1.0);
      float env = texture(uEnv, vec2(u, 0.5)).r;
      float cy = 0.5 * (uScore.z + uScore.w);
      float halfH = 0.5 * (uScore.w - uScore.z) * (0.06 + 0.94 * env);
      float ph = uTime * (0.8 + 1.5 * sd.x) + sd.w * 40.0;
      float o = (sd.z - 0.5) * 2.0; o = sign(o) * pow(abs(o), 1.7);
      float spread = 1.0, dT = 0.5;
      if (uSep >= 0.0 && u < uSep) {       // pulling the piano out: it tightens and brightens, the rest falls away
        bool piano = sd.y > 0.55;
        spread = piano ? 0.42 : 1.75; dT = piano ? 0.75 : 0.05;
      }
      vec2 band = vec2(tg.x + sin(ph) * 36.0, cy + o * halfH * spread + cos(ph * 0.7) * 2.5);
      band = uMorph.xy + band * uMorph.zw;
      vec2 note = uMorph.xy + tg.xy * uMorph.zw;
      float since = uHead - tg.z;
      if (uMode == 3 && since >= 0.0) {    // written: condense into the note
        want = (note - p) * 7.0 + flow * 0.03;
        follow = 8.0; satT = 1.0; dimT = 0.5;
        heat = max(heat, 0.55 * (1.0 - smoothstep(0.0, 0.03, since)));
      } else {                             // listening: the band breathes with the recording's loudness
        want = (band - p) * vec2(2.4, 1.8) + flow * 0.4 * uMorph.w;
        follow = 3.0; satT = 0.22; dimT = dT;
        if (uMode == 3 && tg.z > 1.5 && tg.x < uScore.x + uHead * span) dimT = 0.04;   // silence: nothing to write
      }
    }
  }

  if (uPtr.z > 0.0) {                      // the cursor parts the swarm
    vec2 d = p - uPtr.xy; float L = length(d);
    want += d / max(L, 1.0) * (1.0 - smoothstep(0.0, uPtr.w, L)) * 320.0 * uPtr.z;
  } else if (uPtr.z < 0.0) {               // a file being dragged in: everything turns toward it
    vec2 d = uPtr.xy - p; float L = length(d); vec2 n = d / max(L, 1.0);
    float w = -uPtr.z * (0.35 + 0.65 * sd.y) * (1.0 - smoothstep(0.0, uPtr.w, L));
    want = mix(want, n * min(L * 2.0, 560.0) + vec2(-n.y, n.x) * 260.0, w);
    heat = max(heat, w * 0.4);
  }

  v += (want - v) * min(1.0, follow * dt);
  float sp = length(v);
  if (sp > 1500.0) v *= 1500.0 / sp;
  p += v * dt;
  if (uMode == 1 && p.x > uRes.x + 60.0) p.x -= uRes.x + 120.0;
  // a key's light that reaches the front edge re-enters from the back, so the keys keep slowly rising
  if (home && kind < 2 && !freed && heat < 0.04 && p.y < uKb.x + 1.0 && p.y > uKb.x - 6.0) p.y = uKb.x + (kind == 1 ? uKb.z : uKb.y - uKb.x) - sd.w * 4.0;
  heat *= exp(-dt * cool);
  sat = mix(sat, satT, 1.0 - exp(-dt * (satT > sat ? 8.0 : 0.7)));
  dim = mix(dim, dimT, 1.0 - exp(-dt * 3.0));
  oState = vec4(p, v);
  oAux = vec4(heat, hue + (freed ? 2.0 : 0.0), sat, dim);
}`;

const VS_DRAW = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uState, uAux, uSeed;
uniform int uTexW;
uniform vec2 uDev;
uniform float uScale, uStreak, uWidth, uGain, uTime;
uniform vec3 uL, uR, uIv;
uniform bool uSongColors;
uniform vec3 uPaint[88];
out vec2 vPix;
flat out vec2 vA; flat out vec2 vB; flat out float vR; flat out vec3 vCol;
void main() {
  ivec2 ij = ivec2(gl_InstanceID % uTexW, gl_InstanceID / uTexW);
  vec4 st = texelFetch(uState, ij, 0), ax = texelFetch(uAux, ij, 0), sd = texelFetch(uSeed, ij, 0);
  vec2 a = st.xy * uScale;
  vec2 b = (st.xy - st.zw * uStreak) * uScale;
  float r = uWidth * uScale;
  vec2 d = b - a; float len = length(d);
  vec2 dir = len > 0.001 ? d / len : vec2(0.0, 1.0);
  vec2 n = vec2(-dir.y, dir.x);
  vec2 c = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, gl_VertexID < 2 ? 0.0 : 1.0);
  float pad = r * 2.6 + 1.0;
  vec2 pix = (c.y < 0.5 ? a - dir * pad : b + dir * pad) + n * c.x * pad;
  vec2 clip = pix / uDev * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vPix = pix; vA = a; vB = b; vR = r;
  vec3 hand = mix(uL, uR, step(0.5, mod(ax.y, 2.0)));
  if (uSongColors) hand = uPaint[int(clamp(round(mod(ax.y, 2.0) * 87.0), 0.0, 87.0))];
  vec3 col = mix(uIv, hand, clamp(ax.z, 0.0, 1.0));
  float twinkle = 0.9 + 0.1 * sin(uTime * (1.3 + 2.2 * sd.z) + sd.w * 61.0);
  float en = uGain * ax.w * (0.72 + 0.56 * sd.x) * (1.0 + 2.4 * ax.x) * twinkle;
  en *= inversesqrt(1.0 + len / (r * 2.5));
  if (sd.w > 0.9965) en *= 2.4;
  vCol = col * en;
}`;
const FS_DRAW = `#version 300 es
precision highp float;
in vec2 vPix; flat in vec2 vA; flat in vec2 vB; flat in float vR; flat in vec3 vCol;
out vec4 o;
void main() {
  vec2 pa = vPix - vA, ba = vB - vA;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  float d = length(pa - ba * h) / vR;
  o = vec4(vCol * exp(-d * d), 1.0);
}`;
const FS_DOWN = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uTexel; uniform int uFirst; uniform float uThresh;
in vec2 vUv; out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c /= 8.0;
  if (uFirst == 1) { float l = max(c.r, max(c.g, c.b)); c *= max(l - uThresh, 0.0) / max(l, 1e-4); }
  o = vec4(c, 1.0);
}`;
const FS_UP = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uTexel;
in vec2 vUv; out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += (texture(uSrc, vUv + vec2(uTexel.x, 0.0)).rgb + texture(uSrc, vUv - vec2(uTexel.x, 0.0)).rgb
      + texture(uSrc, vUv + vec2(0.0, uTexel.y)).rgb + texture(uSrc, vUv - vec2(0.0, uTexel.y)).rgb) * 2.0;
  c += texture(uSrc, vUv + uTexel).rgb + texture(uSrc, vUv - uTexel).rgb
     + texture(uSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture(uSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb;
  o = vec4(c / 16.0, 1.0);
}`;
const FS_COMP = `#version 300 es
precision highp float;
uniform sampler2D uHdr, uBloom; uniform float uExposure, uBloomK, uTime; uniform vec3 uGround;
in vec2 vUv; out vec4 o;
${GLSL_NOISE}
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 light = (texture(uHdr, vUv).rgb + texture(uBloom, vUv).rgb * uBloomK) * uExposure;
  light = 1.0 - exp(-light);                          // soft shoulder: dense light goes warm-white, never clips
  vec2 q = (vUv - 0.5) * vec2(1.25, 1.0);
  float vig = 1.0 - 0.32 * smoothstep(0.3, 0.95, length(q));
  vec3 c = toSrgb(uGround * mix(0.82, 1.0, vig) + light * mix(0.7, 1.0, vig));
  float g = h2(gl_FragCoord.xy + vec2(fract(uTime * 7.31) * 911.0, fract(uTime * 3.17) * 577.0)) - 0.5;
  c += g * (0.016 + 0.04 * dot(light, vec3(0.33)));
  c += (h2(gl_FragCoord.xy * 1.7 + 31.0) - 0.5) / 255.0;
  o = vec4(c, 1.0);
}`;

class Swarm {
  constructor(canvas, count) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Float render targets are not available');
    this.gl = gl; this.canvas = canvas;
    this.tw = 512; this.th = Math.max(1, Math.ceil(count / 512)); this.N = this.tw * this.th; this.drawN = this.N;
    this.vao = gl.createVertexArray();
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); p.u = {}; return p; };
    this.P = { sim: prog(VS_FULL, FS_SIM), draw: prog(VS_DRAW, FS_DRAW), down: prog(VS_FULL, FS_DOWN), up: prog(VS_FULL, FS_UP), comp: prog(VS_FULL, FS_COMP) };
    const rnd = mulberry(1729);
    this.seeds = new Float32Array(this.N * 4); for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = rnd();
    this.seedTex = this.tex(this.tw, this.th, gl.RGBA32F, gl.RGBA, gl.FLOAT, this.seeds);
    this.tgtTex = this.tex(this.tw, this.th, gl.RGBA32F, gl.RGBA, gl.FLOAT, null);
    this.keysTex = this.tex(88, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array(352));
    this.envTex = this.tex(512, 1, gl.R16F, gl.RED, gl.FLOAT, new Float32Array(512).fill(0.3), gl.LINEAR);
    this.xkeyTex = this.tex(2048, 1, gl.R32F, gl.RED, gl.FLOAT, new Float32Array(2048));
    this.st = [0, 1].map(() => this.tex(this.tw, this.th, gl.RGBA32F, gl.RGBA, gl.FLOAT, null));
    this.ax = [0, 1].map(() => this.tex(this.tw, this.th, gl.RGBA32F, gl.RGBA, gl.FLOAT, null));
    this.fb = [0, 1].map((i) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.st[i], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.ax[i], 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Simulation target is incomplete');
      return f; });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.cur = 0; this.time = 0; this.acc = 0; this.cw = 0; this.ch = 0; this.levels = [];
    this.cL = hexLin(Neon.enabled ? '#00e6e1' : COL.L); this.cR = hexLin(Neon.enabled ? '#00e6e1' : COL.R); this.cIv = hexLin('#F1E6DA'); this.ground = hexLin(COL.ground);
  }
  tex(w, h, internal, format, type, data, filter) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    const f = filter || gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  sub(t, w, h, format, data) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, gl.FLOAT, data); }
  setTargets(a) { this.sub(this.tgtTex, this.tw, this.th, this.gl.RGBA, a); }
  setKeys(a) { this.sub(this.keysTex, 88, 1, this.gl.RGBA, a); }
  setEnv(a) { this.sub(this.envTex, 512, 1, this.gl.RED, a); }
  setXKey(a) { this.sub(this.xkeyTex, 2048, 1, this.gl.RED, a); }
  place(tg, jitter, dim = 0.6) {   // put every particle at (or near) its target; velocities zero
    const gl = this.gl, N = this.N, s = new Float32Array(N * 4), x = new Float32Array(N * 4), r = mulberry(99);
    for (let i = 0; i < N; i++) { s[i * 4] = tg[i * 4] + (r() - 0.5) * jitter; s[i * 4 + 1] = tg[i * 4 + 1] + (r() - 0.5) * jitter; x[i * 4 + 1] = tg[i * 4 + 3] > 0.5 ? 1 : 0; x[i * 4 + 3] = dim; }
    for (const i of [0, 1]) { this.sub(this.st[i], this.tw, this.th, gl.RGBA, s); this.sub(this.ax[i], this.tw, this.th, gl.RGBA, x); }
  }
  resize(cssW, cssH, dpr) {
    const gl = this.gl, w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
    if (w === this.cw && h === this.ch) return;
    this.canvas.width = w; this.canvas.height = h; this.cw = w; this.ch = h; this.scale = w / cssW;
    const target = (tw, th) => { const t = this.tex(tw, th, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR); const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w: tw, h: th }; };
    if (this.hdr) { gl.deleteTexture(this.hdr.t); gl.deleteFramebuffer(this.hdr.f); this.levels.forEach((l) => { gl.deleteTexture(l.t); gl.deleteFramebuffer(l.f); }); }
    this.hdr = target(w, h); this.levels = [];
    let lw = w, lh = h; for (let i = 0; i < 6; i++) { lw = Math.max(1, lw >> 1); lh = Math.max(1, lh >> 1); this.levels.push(target(lw, lh)); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  loc(p, n) { return p.u[n] !== undefined ? p.u[n] : (p.u[n] = this.gl.getUniformLocation(p, n)); }
  bindTex(p, name, unit, t) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(this.loc(p, name), unit); }
  step(dt, U) {
    const gl = this.gl, p = this.P.sim, h = 1 / 60;
    this.acc = Math.min(this.acc + dt, h * 4);
    gl.bindVertexArray(this.vao); gl.disable(gl.BLEND);
    while (this.acc >= h) {
      this.acc -= h; this.time += h;
      const nx = 1 - this.cur;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb[nx]); gl.viewport(0, 0, this.tw, this.th); gl.useProgram(p);
      this.bindTex(p, 'uState', 0, this.st[this.cur]); this.bindTex(p, 'uAux', 1, this.ax[this.cur]); this.bindTex(p, 'uTarget', 2, this.tgtTex);
      this.bindTex(p, 'uSeed', 3, this.seedTex); this.bindTex(p, 'uKeys', 4, this.keysTex); this.bindTex(p, 'uEnv', 5, this.envTex); this.bindTex(p, 'uXKey', 6, this.xkeyTex);
      gl.uniform1i(this.loc(p, 'uMode'), U.mode);
      gl.uniform1f(this.loc(p, 'uTime'), this.time); gl.uniform1f(this.loc(p, 'uDt'), h); gl.uniform1f(this.loc(p, 'uHead'), U.head);
      gl.uniform1f(this.loc(p, 'uFlowRate'), U.flowRate); gl.uniform1f(this.loc(p, 'uSwirl'), U.swirl); gl.uniform1f(this.loc(p, 'uLift'), U.lift);
      gl.uniform1f(this.loc(p, 'uSep'), U.sep); gl.uniform1f(this.loc(p, 'uLaunch'), U.launch);
      gl.uniform2f(this.loc(p, 'uRes'), U.W, U.H);
      gl.uniform4fv(this.loc(p, 'uPtr'), U.ptr); gl.uniform4fv(this.loc(p, 'uKb'), U.kb); gl.uniform4fv(this.loc(p, 'uRiver'), U.river);
      gl.uniform4fv(this.loc(p, 'uScore'), U.score); gl.uniform4fv(this.loc(p, 'uMorph'), U.morph);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.cur = nx;
    }
  }
  render(R) {
    const gl = this.gl; gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.f); gl.viewport(0, 0, this.cw, this.ch);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    let p = this.P.draw; gl.useProgram(p);
    this.bindTex(p, 'uState', 0, this.st[this.cur]); this.bindTex(p, 'uAux', 1, this.ax[this.cur]); this.bindTex(p, 'uSeed', 2, this.seedTex);
    gl.uniform1i(this.loc(p, 'uTexW'), this.tw); gl.uniform2f(this.loc(p, 'uDev'), this.cw, this.ch);
    gl.uniform1f(this.loc(p, 'uScale'), this.scale); gl.uniform1f(this.loc(p, 'uStreak'), R.streak); gl.uniform1f(this.loc(p, 'uWidth'), R.width);
    gl.uniform1f(this.loc(p, 'uGain'), R.gain * (131072 / this.drawN)); gl.uniform1f(this.loc(p, 'uTime'), this.time);
    gl.uniform3fv(this.loc(p, 'uL'), R.scoreColor || this.cL); gl.uniform3fv(this.loc(p, 'uR'), R.scoreColor || this.cR); gl.uniform3fv(this.loc(p, 'uIv'), this.cIv);
    gl.uniform1i(this.loc(p, 'uSongColors'), R.palette ? 1 : 0);
    if (R.palette) gl.uniform3fv(this.loc(p, 'uPaint[0]'), R.palette);
    if (R.gain > 0.0005) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.drawN);
    gl.disable(gl.BLEND);
    p = this.P.down; gl.useProgram(p);
    let src = this.hdr;
    this.levels.forEach((lv, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, lv.f); gl.viewport(0, 0, lv.w, lv.h);
      this.bindTex(p, 'uSrc', 0, src.t); gl.uniform2f(this.loc(p, 'uTexel'), 1 / src.w, 1 / src.h);
      gl.uniform1i(this.loc(p, 'uFirst'), i === 0 ? 1 : 0); gl.uniform1f(this.loc(p, 'uThresh'), R.thresh);
      gl.drawArrays(gl.TRIANGLES, 0, 3); src = lv; });
    p = this.P.up; gl.useProgram(p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.levels.length - 1; i > 0; i--) { const s = this.levels[i], d = this.levels[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.f); gl.viewport(0, 0, d.w, d.h);
      this.bindTex(p, 'uSrc', 0, s.t); gl.uniform2f(this.loc(p, 'uTexel'), 1 / s.w, 1 / s.h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.cw, this.ch);
    p = this.P.comp; gl.useProgram(p);
    this.bindTex(p, 'uHdr', 0, this.hdr.t); this.bindTex(p, 'uBloom', 1, this.levels[0].t);
    gl.uniform1f(this.loc(p, 'uExposure'), R.exposure); gl.uniform1f(this.loc(p, 'uBloomK'), R.bloom); gl.uniform1f(this.loc(p, 'uTime'), this.time);
    gl.uniform3fv(this.loc(p, 'uGround'), this.ground);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
