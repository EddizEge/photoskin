// The page: tools, camera, light, flame and smoke. The surface itself lives in looks.js, state.js and material.js.
// Address bar options: ?light=1 or 0 (the phone version), ?small=1 (half-size textures), ?closest=90 (closest zoom, mm across the screen), ?demo=0 (no self-running demo), ?stats=1 (frame time)

import * as THREE from 'three';
import { shieldNow, dome } from './model.js';
import { drawLooks, LOOKS as HALLER } from './looks.js';
import { State, warmEarly, warmUp, gpuDone, rivetsAt } from './state.js';
import { shieldMaterial, firstPrograms } from './material.js';

const Q = new URLSearchParams(location.search), $ = (s) => document.querySelector(s), limitTo = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, ss = (a, b, x) => { x = limitTo((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const RADIUS = 402, FOV = 27;
// closer than this the hint tells how to move around
const PAN_FROM = 1.5;
// the closest zoom: how many mm of shield fit across the screen
const CLOSE_MM = +new URLSearchParams(location.search).get('closest') || 140;

// radius in mm, strength, hint, and the look each tool brings in
const TOOLS = {
  fire: { r: 25, wide: [6, 46], power: 1, tip: 'Hold on the edge and let it spread', look: 'burnt' },
  frost: { r: 66, wide: [6, 120], power: 1, tip: 'Iron freezes first, then the wood', look: 'frozen' },
  rain: { r: 82, wide: [6, 150], power: 1, tip: 'Rain puts the fire out, and the rivets rust', look: 'rusty' },
  age: { r: 82, wide: [6, 150], power: 1, tip: 'A hundred years: grey oak, moss, dry leather', look: 'old' },
  cut: { r: 9, power: 1, tip: 'Swipe across it like a sword' },
  write: { r: 4.4, wide: [2, 9], power: 1, tip: 'Write something into the wood' },
  wipe: { r: 63, wide: [6, 115], power: 1, tip: 'Under it all the shield is still new' },
}, LETTER_KEYS = { f: 'fire', r: 'rain', a: 'age', s: 'cut', t: 'write', w: 'wipe' };

const VS = 'out vec2 q; void main() { q = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
const NOISE = /* glsl */`
float hs(vec2 p) { uvec2 q = uvec2(ivec2(floor(p)) + 40000) * uvec2(1597334677u, 3812015801u); uint n = (q.x ^ q.y) * 1597334677u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return float(n >> 8) / 16777215.; }
float gu(vec2 p) { vec2 i = floor(p), f = p - i; f *= f * (3. - 2. * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + 1.), f.x), f.y) * 2. - 1.; }
float gu3(vec3 p) { float k = floor(p.z), f = p.z - k; f *= f * (3. - 2. * f); return mix(gu(p.xy + k * vec2(37.2, 17.8)), gu(p.xy + (k + 1.) * vec2(37.2, 17.8)), f); }`;

const FLAME = /* glsl */`
vec3 flame(float y, float rest, float foot) { float w = clamp(rest * rest * smoothstep(.0, .5, y), 0., 1.);
  vec3 c = mix(vec3(1., .12, .008), vec3(1., .27, .022), smoothstep(.02, .42, w)); c = mix(c, vec3(1., .43, .055), smoothstep(.36, 1.05, w));
  return 1.7 * (c * (.32 * smoothstep(0., .14, w) + 1.45 * smoothstep(.06, .95, w)) * mix(1., .04, foot) + vec3(.02, .05, .20) * .05 * foot * smoothstep(0., .4, rest)); }`;
const X0 = -540, Y0 = -480, GX = 1080, GY = 1160, AREA = `const vec2 A0 = vec2(${X0}., ${Y0}.), AB = vec2(${GX}., ${GY}.); vec2 dd(vec2 mm) { return mm / 820. + .5; }`;

// flame, smoke and steam: a small 2D fluid in front of the shield, fed by the state textures and by the pointer
function air(R, state, stage, lite) {
  const w = lite ? 540 : 720, h = Math.round(w * GY / GX), Tx = (a, b, o = {}) => new THREE.WebGLRenderTarget(a, b, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o }), wide = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  const hz = [Tx(w / 2, h >> 1), Tx(w / 2, h >> 1)], begin = [Tx(w / 2, h >> 1, wide), Tx(w / 2, h >> 1, wide)], div = Tx(w / 2, h >> 1, wide), matter = [Tx(w, h), Tx(w, h)], emit = Tx(w, h);
  const passScene = new THREE.Scene(), passCam = new THREE.Camera(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); const passMesh = new THREE.Mesh(g); passMesh.frustumCulled = false; passScene.add(passMesh);
  const pass = (m, t) => { passMesh.material = m; R.setRenderTarget(t); R.render(passScene, passCam); };
  const total = [], group = new THREE.Group(), matNow = (fs, u, ek = {}) => { const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: u, vertexShader: VS, fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; in vec2 q; out vec4 o; ${NOISE}\n${fs}`, ...ek }); total.push(m); return m; };
  const compile = async (list, eye) => { const s = new THREE.Scene(); for (const m of list.splice(0)) s.add(new THREE.Mesh(g, m)); await R.compileAsync(s, eye ?? passCam); };
  for (const t of [...hz, ...begin, div, ...matter, emit]) { R.setRenderTarget(t); R.setClearColor(0, 0); R.clear(); }
  let frame = 0; const NF = 8, NS = lite ? 5 : 8, NB = lite ? 8 : 14, NG = 41, vectors = (n) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 0)), h1 = (i, j = 0) => { let n = Math.imul(i + 1, 374761393) ^ Math.imul(j + 1, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); n = Math.imul(n ^ (n >>> 15), 2246822519); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const U = { t: { value: 0 }, dt: { value: 1 / 60 }, a: state.u.ta, b: state.u.tb, speed: { value: null }, m: { value: null }, p: { value: null }, dv: { value: null }, kk: { value: null }, setHand: { value: new THREE.Vector4(0, 0, 0, 0) }, kind: { value: 0 }, wet: { value: new THREE.Vector4(0, 0, 0, 0) }, fa: { value: vectors(NF) }, fb: { value: vectors(NF) }, du: { value: vectors(NS) }, bu: { value: vectors(NB) } };

  const F_emit = matNow(`uniform float t; uniform int kind; uniform vec4 setHand, fa[${NF}], fb[${NF}], du[${NS}], bu[${NB}]; ${AREA}
    void main() { vec2 p = A0 + q * AB; vec4 s = vec4(0.);
      for (int i = 0; i < ${NF}; i++) { vec4 A = fa[i], B = fb[i]; if (A.w < .02) continue; vec2 e = p - A.xy; if (dot(e, e) > 8000.) continue; e = vec2(dot(e, B.xy), dot(e, vec2(-B.y, B.x)));
        float tongue = .5 + .5 * gu(vec2(e.x / 9. + B.z * 31., t * 6.)), middle = 1. - .55 * pow(clamp(abs(e.x) / (A.z + 1.), 0., 1.), 2.), x = e.x - clamp(e.x, -A.z, A.z), r = B.w * (.55 + .75 * tongue);
        s.r = max(s.r, A.w * middle * (.32 + .78 * tongue) * smoothstep(r, r * .3, length(vec2(x, e.y)))); }
      s.g = min(s.r, 1.1); s.b = .05 * s.r;
      for (int i = 0; i < ${NS}; i++) { vec4 A = du[i]; if (A.w < .01) continue; vec2 e = p - A.xy; float k = exp(-dot(e, e) / (A.z * A.z)); s.b += A.w * k; s.g = max(s.g, .10 * min(A.w * 2., 1.) * k); }
      for (int i = 0; i < ${NB}; i++) { vec4 A = bu[i]; if (A.w < .01) continue; vec2 e = p - A.xy; e.x /= 2.4; float k = exp(-dot(e, e) / (A.z * A.z)) * smoothstep(-.05, .55, gu(vec2(p.x / 4.5, p.y / 9.) + float(i) * 9. + t * 14.)); s.a += A.w * k; s.g = max(s.g, .85 * min(A.w, 1.) * k); }
      if (kind == 2) s.a += .014 * setHand.w * smoothstep(setHand.z, 0., length(p - setHand.xy)) * smoothstep(-.2, .6, gu(p / 30. + vec2(t * .4, t * .8)));
      o = s; }`, U);
  const F_matter = matNow(`uniform float dt; uniform sampler2D speed, m, kk; ${AREA}
    vec4 cubic(vec2 x) { vec2 N = vec2(textureSize(m, 0)); x = x * N - .5; vec2 i = floor(x), f = x - i, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2, r = w2 / w; vec2 a = (i - .5) / N, b = (i + .5 + r) / N, c = (i + 2.5) / N;
      vec4 z = texture(m, vec2(b.x, a.y)) * w.x * w0.y + texture(m, vec2(a.x, b.y)) * w0.x * w.y + texture(m, b) * w.x * w.y + texture(m, vec2(c.x, b.y)) * w3.x * w.y + texture(m, vec2(b.x, c.y)) * w.x * w3.y; z /= w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y;
      ivec2 I = ivec2(clamp(i, vec2(0.), N - 2.)); vec4 e = texelFetch(m, I, 0), g = texelFetch(m, I + ivec2(1, 0), 0), h = texelFetch(m, I + ivec2(0, 1), 0), k = texelFetch(m, I + 1, 0); return clamp(z, min(min(e, g), min(h, k)), max(max(e, g), max(h, k))); }
    void main() { vec2 v = texture(speed, q).rg, c = q - .5 * dt * v / AB; v = texture(speed, c).rg; c = q - dt * v / AB; vec4 s = any(lessThan(c, vec2(0.))) || any(greaterThan(c, vec2(1.))) ? vec4(0.) : cubic(c), k = texture(kk, q);
      vec2 h = 1.6 / AB, z = .25 * (texture(m, c + vec2(h.x, 0.)).ba + texture(m, c - vec2(h.x, 0.)).ba + texture(m, c + vec2(0., h.y)).ba + texture(m, c - vec2(0., h.y)).ba); s.ba = mix(s.ba, z, vec2(.19, .39));
      s.r = max(0., s.r - dt / .185); s.g = s.g / (1. + dt * (3. + 9. * s.g * step(s.r, .02))); s.b *= exp(-dt * .62); s.a *= exp(-dt * 2.9);
      s.r = max(s.r, k.r); s.g = max(s.g, k.g); s.ba = min(s.ba + dt * k.ba * vec2(7., 16.), 2.5); o = s; }`, U);
  const F_speed = matNow(`uniform float dt, t; uniform sampler2D speed, m; ${AREA} void main() { vec2 v = texture(speed, q).rg, c = q - .5 * dt * v / AB; v = texture(speed, c).rg; c = q - dt * v / AB; v = texture(speed, c).rg; if (any(lessThan(c, vec2(0.))) || any(greaterThan(c, vec2(1.)))) v = vec2(0.);
      vec4 s = texture(m, q); vec2 p = A0 + q * AB; v.y += dt * (14500. * s.g + 220. * s.b + 500. * s.a);
      float e = 7., n1 = gu3(vec3((p + vec2(0., e)) / 24., t * 7.)), n2 = gu3(vec3((p - vec2(0., e)) / 24., t * 7.)), n3 = gu3(vec3((p + vec2(e, 0.)) / 24., t * 7.)), n4 = gu3(vec3((p - vec2(e, 0.)) / 24., t * 7.)); v += dt * 9000. * clamp(s.g * 1.5 + .05 * s.b + .22 * s.a, 0., 1.) * vec2(n1 - n2, n4 - n3);
      v += dt * 150. * vec2(gu3(vec3(p / 180., t * .5)), gu3(vec3(p / 180. + 50., t * .5))) - dt * vec2(40. + 90. * smoothstep(-.2, .6, gu(vec2(t * 1.7, 3.))), 0.) * clamp(4. * (s.g + s.b), 0., 1.); v *= exp(-dt * 1.7); vec2 k = min(q, 1. - q); o = vec4(v * smoothstep(0., .02, min(k.x, k.y)), 0., 0.); }`, U);
  const F_div = matNow(`uniform sampler2D speed, kk; void main() { ivec2 i = ivec2(gl_FragCoord.xy), e = textureSize(speed, 0) - 1;
    #define H(x, y) texelFetch(speed, clamp(i + ivec2(x, y), ivec2(0), e), 0).rg
    o = vec4((H(1, 0).x - H(-1, 0).x + H(0, 1).y - H(0, -1).y) / 4. - min(texture(kk, q).r, 1.) * ${(10 * GX / (w / 2)).toFixed(1)}, 0., 0., 0.); }`, U);
  const F_press = matNow(`uniform sampler2D p, dv; void main() { ivec2 i = ivec2(gl_FragCoord.xy), e = textureSize(p, 0) - 1;
    #define P(x, y) texelFetch(p, clamp(i + ivec2(x, y), ivec2(0), e), 0).r
    o = vec4((P(1, 0) + P(-1, 0) + P(0, 1) + P(0, -1) - texelFetch(dv, i, 0).r) * .25, 0., 0., 0.); if (any(equal(i, ivec2(0))) || any(equal(i, e))) o.r = 0.; }`, U);
  const F_project = matNow(`uniform sampler2D speed, p; void main() { ivec2 i = ivec2(gl_FragCoord.xy), e = textureSize(p, 0) - 1;
    #define P(x, y) texelFetch(p, clamp(i + ivec2(x, y), ivec2(0), e), 0).r
    o = vec4(texelFetch(speed, i, 0).rg - vec2(P(1, 0) - P(-1, 0), P(0, 1) - P(0, -1)), 0., 0.); }`, U);

  const surveyT = Tx(NG, NG, { type: THREE.FloatType, ...wide }), survey = new Float32Array(NG * NG * 4), heat = new Float32Array(NG * NG), heatAt = new Float32Array(NG * NG * 2), nest = Array.from({ length: lite ? 4 : 5 }, () => ({ last: -1, begin: -9, n: 0, g: 0 })), smokeNow = Array.from({ length: NS }, () => ({ last: -1, begin: -9, n: 0 })), puffs = []; let busy = false, puffNo = 0, fireLevel = 0, hot = 0;
  const F_survey = matNow(`uniform sampler2D a, b; void main() { vec4 e = vec4(0.); float su = 0.; for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++) { vec2 d = q + ((vec2(i, j) + .5) / 8. - .5) / ${NG}.; vec4 A = texture(a, d), B = texture(b, d); float w = max(smoothstep(.45, .95, A.r) * step(.02, A.g), B.a) * (1. - smoothstep(.15, .5, A.b)); su += A.g / 64.; if (w > e.x) e = vec4(w, (d - .5) * 820., 0.); } e.w = su; o = e; }`, U);
  const cellOf = (x, y) => NG * limitTo(Math.floor((y / 820 + .5) * NG), 0, NG - 1) + limitTo(Math.floor((x / 820 + .5) * NG), 0, NG - 1);
  const pickSpot = (seed, distance, taken, edge, biasNow, coal) => { let best = -9, c = null; for (let k = 0; k < NG * NG; k++) { const w = heat[k]; if (w < edge || survey[4 * k + 3] < coal) continue; const x = heatAt[2 * k], y = heatAt[2 * k + 1], r = Math.hypot(x, y); if (r > 368 || taken.some((d) => Math.hypot(d.x - x, (d.y - y) * .7) < distance)) continue; const s = .4 * w + .3 * survey[4 * k] + .55 * h1(seed, k) + biasNow * (.25 * ss(230, 340, r) - y / 1400); if (s > best) { best = s; c = { x, y, r }; } } return c; };
  const direct = (t, dt) => {
    if (!busy && frame % 3 === 0) { busy = true; pass(F_survey, surveyT); R.readRenderTargetPixelsAsync(surveyT, 0, 0, NG, NG, survey).catch(() => {}).finally(() => { busy = false; }); }
    const setHand = U.setHand.value, kind = setHand.w > 0 ? U.kind.value : 0, rainsOn = (x, y) => kind === 3 && Math.hypot(x - setHand.x, y - setHand.y) < setHand.z * 1.05, son_ = Math.exp(-dt * .2), { fa, fb, du, bu } = U; let warm0 = 0; hot = 0;
    for (let k = 0; k < heat.length; k++) { if (survey[4 * k + 3] < .03) heat[k] = 0; if (survey[4 * k] > heat[k]) { heat[k] = survey[4 * k]; heatAt[2 * k] = survey[4 * k + 1]; heatAt[2 * k + 1] = survey[4 * k + 2]; } else if (heat[k] > 0) heat[k] *= kind === 3 && rainsOn(heatAt[2 * k], heatAt[2 * k + 1]) ? Math.exp(-dt * 2.2) : son_; if (heat[k] > .22) { hot = 1; if (survey[4 * k + 3] > .3) warm0++; } }
    const taken = nest.filter((f) => t < f.last), wanted = Math.min(nest.length, Math.ceil(warm0 / 5));
    nest.forEach((f, i) => {
      if (t >= f.last && taken.length < wanted && t > f.begin + .1) { const no = f.n++ * 16 + i, c = pickSpot(no, 95, taken, .22, 1, .3); if (c && !rainsOn(c.x, c.y)) { const h = (j) => h1(no, 100 + j); f.x = c.x; f.y = c.y; f.begin = t; f.span = 1.1 + 1.5 * h(1); f.last = t + f.span; f.len = .85 + .95 * h(2) ** 1.4; f.wide = 9 + 15 * h(3) * (.4 + f.len); f.seedOf = h(4) * 20; f.puff = 0; const a = c.r > 290 ? Math.atan2(c.y, c.x) + Math.PI / 2 : (h(5) - .5) * 1.2; f.c = Math.cos(a); f.s = Math.sin(a); taken.push(f); } }
      let g = 0; if (t < f.last) { const u = t - f.begin; g = ss(0, .28, u) * (1 - ss(f.span - .4, f.span, u)) * limitTo((f.last - t) / .1) * (.86 + .14 * Math.sin(t * 23 + f.seedOf * 9) * Math.sin(t * 14.3 + f.seedOf)); if (survey[4 * cellOf(f.x, f.y) + 3] < .12) f.last = Math.min(f.last, t + .06); if (!f.puff && rainsOn(f.x, f.y)) { f.puff = 1; f.last = Math.min(f.last, t + .05 + .5 * h1(i, 61)); for (let j = 0; j < 3; j++) puffs.push({ x: f.x + 14 * (j - 1), y: f.y + 5, begin: t + .1 * j, span: .3, r: 6, g: .9 }); } }
      f.g = g; fa.value[i].set(f.x ?? 0, f.y ?? 0, (f.wide ?? 0) * (.5 + .5 * g), (f.len ?? 0) * g); fb.value[i].set(f.c ?? 1, f.s ?? 0, f.seedOf ?? 0, 4.2 + 4 * (f.len ?? 0)); });
    fireLevel += ((kind === 1 ? 1 : 0) - fireLevel) * Math.min(1, dt * (kind === 1 ? 12 : 20)); if (kind === 1) U.fa.value[6].set(setHand.x, setHand.y - 8, 15, 0); U.fa.value[6].w = fireLevel > .03 ? 1.45 * fireLevel * (.9 + .1 * Math.sin(t * 19)) : 0; fb.value[6].set(1, 0, 3, 11);
    fa.value[7].set(setHand.x, setHand.y, .5, kind === 4 ? .5 : 0); fb.value[7].set(1, 0, 7, 4.2);
    const dd_ = smokeNow.filter((f) => t < f.last); smokeNow.forEach((f, i) => { if (t >= f.last && hot && h1(frame, 300 + i) < .06) { const no = 5000 + f.n++ * 16 + i, c = pickSpot(no, 60, dd_, .12, .35, 0); if (c) { f.x = c.x; f.y = c.y; f.begin = t; f.span = 1 + 1.8 * h1(no, 1); f.last = t + f.span; f.g0 = .25 + .5 * h1(no, 2); dd_.push(f); } } const g = t < f.last ? f.g0 * ss(0, .3, t - f.begin) * (1 - ss(f.span - .4, f.span, t - f.begin)) : 0; du.value[i].set((f.x ?? 0) + 5 * Math.sin(t * 3 + i), f.y ?? 0, 5.5, g); });
    if (kind === 4) du.value[0].set(setHand.x, setHand.y + 4, 5, .45);
    if (kind === 3 && hot) for (let d = 0; d < 6; d++) { const no = 20000 + puffNo++; let best = -1; for (let j = 0; j < 40; j++) { const z = Math.floor(h1(no, 2 + j) * heat.length); if (heat[z] > (best < 0 ? .12 : heat[best]) && rainsOn(heatAt[2 * z], heatAt[2 * z + 1])) best = z; } if (best < 0 || h1(no, 60) > .42 || puffs.length > 22) continue; puffs.push({ x: heatAt[2 * best] + 14 * (h1(no, 61) - .5), y: heatAt[2 * best + 1] + 14 * (h1(no, 62) - .5), begin: t, span: .16 + .3 * h1(no, 63), r: 3 + 4.5 * h1(no, 64), g: .5 + .6 * heat[best] }); heat[best] *= .6; }
    for (let i = puffs.length - 1; i >= 0; i--) if (t > puffs[i].begin + puffs[i].span) puffs.splice(i, 1); const ac = puffs.filter((f) => t >= f.begin); bu.value.forEach((v, i) => { const f = ac[i]; if (f) v.set(f.x, f.y, f.r, f.g * Math.sin(Math.PI * limitTo((t - f.begin) / f.span, .08, .92))); else v.set(0, 0, 1, 0); });
  };

  const M = rivetsAt.length, grow = [0, 1].map(() => Tx(M, 1, { type: THREE.FloatType, ...wide })); for (const t of grow) { R.setRenderTarget(t); R.clear(); } const Ub = { ...U, prev: { value: null }, spotNow: { value: rivetsAt.map((k) => new THREE.Vector2(...k)) } }, growU = { value: grow[0].texture };
  const F_grow = matNow(`uniform float dt; uniform sampler2D a, b, prev; uniform vec2 spotNow[${M}]; void main() { int i = int(gl_FragCoord.x); vec2 d = spotNow[i] / 820. + .5; float f = texture(b, d).g, T = texture(a, d).r, g = texelFetch(prev, ivec2(i, 0), 0).r; g += dt * (f > .5 ? .5 * (1. - g) : -.8 - 3. * max(T, 0.)); o = vec4(clamp(g, 0., 1.), 0., 0., 0.); }`, Ub);
  { const P = [], Y = [], I = []; rivetsAt.forEach(([x, y], n) => { for (let e = 0; e < (n < 24 ? 3 : 1); e++) { if (e && h1(n, e) < .4) continue; const len = (n < 24 ? 20 : 14) + (n < 24 ? 36 : 14) * h1(n, e + 5) ** 1.4 * (e ? .7 : 1), dx = e ? (e === 1 ? -1 : 1) * (6 + 4 * h1(n, e + 9)) : 0, no = n * 3 + e, nu = 14, nv = 40, b0 = P.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const v = j / nv, a = i / nu * 2 * Math.PI, r = (len * .060 + 2.3) * ((1 - v) ** .75 * (1 + .45 * Math.exp(-v * 7)) + .17 * (1 - v ** 10)) * (1 + .055 * Math.sin(v * len * .31 + no * 2.1) + .035 * Math.sin(v * len * .73 + 5 * no) * (1 - v)) * Math.sqrt(Math.min(1, v / .07 + .02)) * (1 + .16 * Math.cos(a * 2 + no) + .08 * Math.sin(a * 3 + v * 9 + no)); P.push((r * Math.cos(a) + 1.8 * Math.sin(v * 3 + no) * v) / 1000, -v * len / 1000, (r * Math.sin(a) * .8 + 1.8) / 1000); Y.push((x + dx) / 1000, (y - 3 + .1 * Math.abs(dx)) / 1000, (n < 24 ? 8 : 22) / 1000, n + .5 * h1(n, e + 3)); }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = b0 + j * (nu + 1) + i, c = a + nu + 1; I.push(a, c, a + 1, a + 1, c, c + 1); } } });
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sg.setAttribute('spotNow', new THREE.Float32BufferAttribute(Y, 4)); sg.setIndex(I); sg.computeVertexNormals();
    const m = new THREE.Mesh(sg, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { growth: growU },
      vertexShader: 'in vec4 spotNow; uniform highp sampler2D growth; out vec3 n, w, y; void main() { float g = texelFetch(growth, ivec2(int(spotNow.w), 0), 0).r; g = smoothstep(.3 * fract(spotNow.w), 1., g); y = position * 1000.; vec4 p = modelMatrix * vec4(spotNow.xyz + position * vec3(.4 + .6 * g, g, .4 + .6 * g) * step(.03, g), 1.); w = p.xyz; n = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `precision highp float; precision highp int; in vec3 n, w, y; out vec4 o; ${NOISE} void main() { vec3 N = normalize(n + .10 * vec3(gu(y.xy * vec2(.5, .9)), gu(y.xy * vec2(.5, .9) + 40.), 0.)), v = normalize(cameraPosition - w); float nz = clamp(dot(N, v), 0., 1.), ke = smoothstep(.62, .22, nz);
        float s1 = pow(max(dot(N, normalize(normalize(vec3(-.5, .45, .62)) + v)), 0.), 40.), s2 = pow(max(dot(N, normalize(normalize(vec3(.85, .35, .15)) + v)), 0.), 22.), milk = smoothstep(-7., 0., y.y) * .45 + .20 * smoothstep(.1, .6, gu(y.xy * vec2(.8, .22) + 9.));
        vec3 c = vec3(.26, .35, .45) * .26 * (.4 + .6 * N.y * N.y + .5 * max(N.x, 0.)) + vec3(.55, .64, .74) * .55 * milk; float al = .42 + .38 * ke + .45 * milk; c = c * (1. - .70 * ke) + vec3(1., .97, .92) * 1.5 * s1 + vec3(.66, .82, 1.) * .8 * s2; o = vec4(c, clamp(al, 0., .95)); }` })); m.frustumCulled = false; m.renderOrder = 4; group.add(m); }

  const NL = lite ? 2 : 3, IX = 12, IY = 8, lightT = Tx(IX, IY, { type: THREE.FloatType, ...wide }), lightB = new Float32Array(IX * IY * 4), lights = Array.from({ length: NL }, () => { const l = new THREE.PointLight(0xffffff, 0, 0, 2); l.position.set(0, 0, .115); l.userData.power = 0; stage.add(l); return l; }); let reading = false, bright = 0;
  const F_light = matNow(`uniform sampler2D m, b; ${AREA} ${FLAME} void main() { vec3 s = vec3(0.); vec2 h = 1. / vec2(${IX}., ${IY}.), k = q - .5 * h; for (int j = 0; j < 14; j++) for (int i = 0; i < 14; i++) { vec2 u = k + (vec2(i, j) + .5) / 14. * h, d = dd(A0 + u * AB); float y = texture(m, u).r; s += 1.6 * flame(y, smoothstep(0., .3, y), 0.); if (all(greaterThan(d, vec2(0.))) && all(lessThan(d, vec2(1.)))) s += vec3(1., .20, .025) * .7 * texture(b, d).a; } o = vec4(s / 196., 1.); }`, U);
  const spreadLight = () => { bright = 0; for (let n = 0; n < NL; n++) { const a = Math.floor(n * IX / NL), b = Math.floor((n + 1) * IX / NL), c = [0, 0, 0]; let x = 0, y = 0, W = 0; for (let j = 0; j < IY; j++) for (let i = a; i < b; i++) { const k = 4 * (j * IX + i), p = lightB[k] + lightB[k + 1] + lightB[k + 2]; W += p; x += p * (X0 + (i + .5) / IX * GX); y += p * (Y0 + (j + .5) / IY * GY); for (let e = 0; e < 3; e++) c[e] += lightB[k + e]; }
    const l = lights[n], u = l.userData; u.power = 0; if (W > 1e-5) { const e = Math.max(...c); u.x = x / W / 1000; u.y = y / W / 1000; u.power = e * .10 / (1 + e * .16); l.color.setRGB(c[0] / e, c[1] / e * .80, c[2] / e * .6); } bright += W; } };

  const sheet = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { t: U.t, m: U.m, kk: U.kk, il: { value: lights.map((l) => l.position) }, ig: { value: new Float32Array(NL) }, ic: { value: lights.map((l) => l.color) } }, vertexShader: 'out vec2 q; out vec3 w; void main() { q = uv; w = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `precision highp float; precision highp int; in vec2 q; in vec3 w; out vec4 o; uniform float t; uniform sampler2D m, kk; uniform vec3 il[${NL}], ic[${NL}]; uniform float ig[${NL}]; ${NOISE} ${AREA} ${FLAME}
      void main() { vec4 s = texture(m, q); vec2 k = min(q, 1. - q), p = A0 + q * AB; float kn = smoothstep(0., .05, min(k.x, k.y)), rest = 0., foot = 0.; vec3 c = vec3(0.); float unveil = 0.;
        for (int i = 0; i < ${lite ? 8 : 12}; i++) { float a = float(i) * 2.39996, r = 1.4 + ${lite ? '1.25' : '.85'} * float(i); vec2 u = q + r * vec2(cos(a), sin(a)) / AB; rest += smoothstep(0., .22, texture(m, u).r) / ${lite ? '8.' : '12.'}; foot += smoothstep(0., .5, texture(kk, q + 1.7 * (u - q)).r) / ${lite ? '8.' : '12.'}; }
        if (rest > 0.) { foot = smoothstep(0., .75, foot); float tear = gu(vec2(p.x / 6., p.y / 13. - t * 26.)) * .5 + gu(vec2(p.x / 2.7, p.y / 6. - t * 40.)) * .3, y = max(0., s.r - .20 * (tear + .35) * smoothstep(.75, .1, s.r)); rest = clamp(rest * (.88 + .40 * gu(vec2(p.x / 8., p.y / 28. - t * 14.)) + .22 * gu(vec2(p.x / 3.5, p.y / 17. - t * 24.)) + .2 * tear * smoothstep(.95, .4, s.r)), 0., 1.); c = flame(y, rest, foot) * kn; unveil = .75 * smoothstep(.1, .8, rest * smoothstep(0., .4, y)) * (1. - foot) * kn; }
        vec3 L = vec3(.060, .067, .078) + vec3(.13, .122, .11) * smoothstep(.6, -.5, w.x), At = vec3(0.); for (int i = 0; i < ${NL}; i++) { vec3 e = il[i] - w; At += ic[i] * ig[i] * .05 / (dot(e, e) + .02); }
        float above = smoothstep(.36, .43, length(w.xy)), smoke = 1. - exp(-.42 * s.b * mix(.55, 1., above) * kn), steam = 1. - exp(-.62 * s.a * kn); o = vec4(c + (L + At) * smoke + (L * 10.5 + At * .5) * steam, 1. - (1. - smoke) * (1. - steam) * (1. - unveil)); }` });
  { const g = new THREE.PlaneGeometry(GX / 1000, GY / 1000, 54, 58), m = new THREE.Mesh(g, sheet), k = g.attributes.position; g.translate((X0 + GX / 2) / 1000, (Y0 + GY / 2) / 1000, 0); for (let i = 0; i < k.count; i++) k.setZ(i, Math.max(dome(Math.min(420, 1000 * Math.hypot(k.getX(i), k.getY(i)))) + 8, 14) / 1000);  m.renderOrder = 5; m.frustumCulled = false; group.add(m); }

  const screen = { value: new THREE.Vector2(1, 1) }, PRJ = `uniform float t; uniform vec2 screen; uniform vec4 wet; out vec2 k; out vec4 colour; void draw(vec3 A, vec3 B, float rest) { vec4 a = projectionMatrix * viewMatrix * vec4(A, 1.), b = projectionMatrix * viewMatrix * vec4(B, 1.); vec2 sa = a.xy / a.w * screen, sb = b.xy / b.w * screen, d = sb - sa; float L = length(d); d = L > .001 ? d / L : vec2(0., 1.); float w = rest * projectionMatrix[1][1] * screen.y / a.w, px = max(w, .6); colour.rgb *= min(1., w / px); vec4 c = position.y > 0. ? b : a; vec2 s = (position.y > 0. ? sb : sa) + (d * position.y + vec2(-d.y, d.x) * position.x) * px; k = position.xy; gl_Position = vec4(s / screen * c.w, c.z, c.w); }`;
  const thinned = [], streaks = (n, f, vs) => { const g = new THREE.InstancedBufferGeometry(), d = new Float32Array(n * 4); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n; thinned.push(g); for (let i = 0; i < n; i++) d.set(f(i), 4 * i); const s = new THREE.InstancedBufferAttribute(d, 4); g.setAttribute('s', s);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...U, screen }, vertexShader: `precision highp float; in vec4 s; uniform highp sampler2D a; ${NOISE} ${PRJ} void main() { colour = vec4(0.); k = vec2(0.); gl_Position = vec4(2., 2., 2., 1.); ${vs} }`, fragmentShader: 'precision highp float; in vec2 k; in vec4 colour; out vec4 o; void main() { o = vec4(colour.rgb * smoothstep(1., .35, length(k)), 1.); }' })); m.frustumCulled = false; m.renderOrder = 6; group.add(m); return s; };
  const rs = (i, j) => { const n = Math.sin(i * 91.7 + j * 47.3) * 9631.17; return n - Math.floor(n); };
  streaks(lite ? 90 : 220, (i) => [-400 + 800 * rs(i, 1), -400 + 780 * rs(i, 2), rs(i, 3), rs(i, 4)], `
    float om = .55 + s.w, dn = t / (om * 1.5) + s.z * 7., f = fract(dn) * 1.5, h = floor(dn); if (f < 1.) { vec2 p0 = s.xy + 60. * vec2(hs(vec2(h, s.z * 999.)) - .5, hs(vec2(h, s.w * 999.)) - .5); vec4 A = texture(a, p0 / 820. + .5); if (A.r > .5 && A.b < .3 && hs(vec2(h, s.w * 777.)) < .45) { float yk = 260. + 620. * hs(vec2(h + 3., s.z * 500.)), w = 5. + 7. * s.z;
      #define WAY(F) vec3((p0.x + F * om * (40. * (s.z - .35)) + 26. * F * sin(F * om * w + s.w * 40.)) / 1000., (p0.y + yk * om * (F - .22 * F * F)) / 1000., .03 + .10 * F * (s.w + .2))
      colour = vec4(mix(vec3(1., .55, .16), vec3(1., .16, .02), smoothstep(.1, .9, f)) * 9. * (1. - f), 1.); draw(WAY(f), WAY((f + .012 / om)), .00085); } }`);
  const UC = 120, uc = streaks(UC, () => [0, 0, -99, 0], `float om = .18 + .4 * s.w, f = (t - s.z) / om; if (f > 0. && f < 1.) { float ac = 6.283 * hs(vec2(s.w * 999., 3.)), v = 60. + 260. * hs(vec2(s.w * 777., 5.));
      #define WAY(F) vec3((s.x + cos(ac) * v * F * om * (1. - .4 * F)) / 1000., (s.y + (sin(ac) * v + 60.) * F * om - 480. * F * F * om * om) / 1000., .024 + .05 * F)
      colour = vec4(mix(vec3(1., .6, .2), vec3(1., .2, .03), f) * 10. * (1. - f), 1.); draw(WAY(f), WAY((f + .01 / om)), .0006); }`); uc.setUsage(THREE.DynamicDrawUsage); let ucN = 0;

  streaks(lite ? 150 : 340, (i) => [rs(i, 21), rs(i, 22), rs(i, 23), rs(i, 24)], `float bolts = .22 + .2 * s.z, dn = t / bolts + s.w * 31., n = floor(dn), f = fract(dn) * bolts; if (wet.w > .01 && hs(vec2(n, s.w * 999.)) < wet.w) { float an = 6.2832 * hs(vec2(n, s.x * 999.)), r = wet.z * sqrt(hs(vec2(n, s.y * 999.))); vec2 h = wet.xy + r * vec2(cos(an), sin(an)); bool face = length(h) < 402.; float du = .09, g = f / du;
      if (g < 1.) { float y = h.y + (1. - g) * 6800. * du; vec3 A = vec3(h.x + (1. - g) * -14., y, 14.) / 1000.; colour = vec4(vec3(.66, .77, .95) * (.24 + .42 * s.z) * smoothstep(0., .25, g), 1.); draw(A, A + vec3(-.0016, .105, 0.), .00072); }
      else if (face && f - du < .12) { float F = f - du, ac = .4 + 2.35 * s.x, v = 260. + 420. * s.y; vec3 A = vec3(h.x + cos(ac) * v * F, h.y + sin(ac) * v * F - 4900. * F * F, 12. + 160. * F) / 1000.; F += .008; vec3 B = vec3(h.x + cos(ac) * v * F, h.y + sin(ac) * v * F - 4900. * F * F, 12. + 160. * F) / 1000.; colour = vec4(vec3(.75, .86, 1.) * .5 * (1. - (f - du) / .12), 1.); draw(A, B, .0006 + .0004 * s.z); } }`);

  const ITER = lite ? 12 : 24;
  return { pass, matNow, total, compile, group, U, screen, lights, get bright() { return Math.max(bright, hot); },

    limitTo() { for (const g of thinned) g.instanceCount = Math.ceil(g.instanceCount / 2); },
    spark(x, y) { uc.setXYZW(ucN, x, y, U.t.value, rs(frame, ucN)); uc.needsUpdate = true; ucN = (ucN + 1) % UC; },
    advance(t, dt) {
      frame++; direct(t, dt); U.t.value = t; const sub = Math.max(1, Math.round(dt * 60)); U.dt.value = dt / sub; pass(F_emit, emit); U.kk.value = emit.texture;
      for (let n = 0; n < sub; n++) { U.t.value = t + n * dt / sub; U.speed.value = hz[0].texture; U.m.value = matter[0].texture; pass(F_matter, matter[1]); matter.reverse(); U.m.value = matter[0].texture; pass(F_speed, hz[1]); hz.reverse(); U.speed.value = hz[0].texture; pass(F_div, div); U.dv.value = div.texture;
        for (let k = 0; k < ITER; k++) { U.p.value = begin[0].texture; pass(F_press, begin[1]); begin.reverse(); } U.p.value = begin[0].texture; pass(F_project, hz[1]); hz.reverse(); } U.speed.value = hz[0].texture; U.dt.value = dt;
      Ub.prev.value = grow[0].texture; pass(F_grow, grow[1]); grow.reverse(); growU.value = grow[0].texture;
      if (!reading && frame % 2 === 0) { reading = true; pass(F_light, lightT); R.readRenderTargetPixelsAsync(lightT, 0, 0, IX, IY, lightB).then(spreadLight, () => {}).finally(() => { reading = false; }); }
      const k = 1 - Math.exp(-dt * 14); lights.forEach((l, i) => { const u = l.userData; if (u.power > 0) { const h = l.intensity < .001 ? 1 : k; l.position.x += (u.x - l.position.x) * h; l.position.y += (u.y - l.position.y) * h; } l.intensity += (u.power - l.intensity) * k; sheet.uniforms.ig.value[i] = l.intensity; });
    } };
}

function picture(R, h, lite) {
  const { pass, matNow } = h, Tx = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const raw = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: lite ? 2 : 4, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), level = Array.from({ length: 6 }, Tx), U = { t: { value: null }, px: { value: new THREE.Vector2() }, h: { value: raw.texture }, p: { value: level[0].texture }, ratio: { value: 1 }, mid: { value: new THREE.Vector3(.5, .5, 1) } };
  const K9 = 'for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) s += min(texture(t, q + vec2(i, j) * px), vec4(60.)) * (i == 0 ? 2. : 1.) * (j == 0 ? 2. : 1.) / 16.;';
  const F_down = matNow(`uniform sampler2D t; uniform vec2 px; void main() { vec4 s = vec4(0.); ${K9} o = s; }`, U), F_up = matNow(`uniform sampler2D t; uniform vec2 px; void main() { vec4 s = vec4(0.); ${K9} o = s; }`, U, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const F_out = matNow(`uniform sampler2D h, p; uniform vec3 mid; uniform float ratio; vec3 aces(vec3 v) { v = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * v; v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081); return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * v, 0., 1.); }
    void main() { vec3 c = texture(h, q).rgb * .93 + texture(p, q).rgb * .014; vec2 e = (q - mid.xy) * vec2(ratio, 1.) / mid.z; c *= 1. - .55 * smoothstep(1., 2.6, length(e)); c = aces(c * 1.12); c = mix(12.92 * c, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); o = vec4(c + (hs(gl_FragCoord.xy) - .5) * .008, 1.); }`, U);
  let W = 0, H = 0; return { raw, U,

    len(w, hh, pw, ph, samplesNow) { if (w !== W || hh !== H) { W = w; H = hh; raw.samples = samplesNow; raw.setSize(w, hh); U.ratio.value = W / H; } for (const k of level) { k.setSize(Math.max(2, pw), Math.max(2, ph)); pw >>= 1; ph >>= 1; } },
    draw(stage, eye) {
      R.setRenderTarget(raw); R.setClearColor(0, 1); R.render(stage, eye); let o = raw.texture; for (const k of level) { U.t.value = o; U.px.value.set(.5 / k.width, .5 / k.height); pass(F_down, k); o = k.texture; }
      R.autoClear = false; for (let i = level.length - 1; i > 0; i--) { U.t.value = level[i].texture; U.px.value.set(1 / level[i].width, 1 / level[i].height); pass(F_up, level[i - 1]); } R.autoClear = true; pass(F_out, null);
    } };
}

const curve = (n) => (u) => { u = limitTo(u) * (n.length - 1); const i = Math.min(n.length - 2, Math.floor(u)), f = u - i, p = (k) => n[limitTo(k, 0, n.length - 1)]; return [0, 1].map((k) => { const [q, b, c, d] = [p(i - 1)[k], p(i)[k], p(i + 1)[k], p(i + 2)[k]]; return .5 * (2 * b + (c - q) * f + (2 * q - 5 * b + 4 * c - d) * f * f + (3 * b - q - 3 * c + d) * f * f * f); }); };
// the self-running demo: which tool, when, and along which path
const DEMO = [
  { a: .3, b: 3.2, kind: 'fire', path: curve([[-375, -70], [-330, -160], [-265, -225], [-180, -270]]) },
  { a: 4.2, b: 7.2, kind: 'frost', path: curve([[330, 200], [270, 280], [170, 330], [250, 220], [300, 90]]) },
  { a: 8.4, b: 11.2, kind: 'rain', path: curve([[-330, 60], [-180, -60], [40, -40], [250, 60], [300, 160]]) },
  { a: 11.8, b: 14.6, kind: 'age', r: 190, path: curve([[330, -230], [180, -300], [260, -80], [120, 120], [200, 260]]) },
  { a: 15.2, b: 15.3, kind: 'cut', profile: [-60, 330, 250, 60] }, { a: 15.8, b: 15.9, kind: 'cut', profile: [40, 200, 300, -190] }, { a: 16.3, b: 16.4, kind: 'cut', profile: [-210, 230, 90, -40] },
  { a: 17.2, b: 19.6, kind: 'write', path: curve([[-150, 165], [-120, 235], [-95, 160], [-60, 235], [-35, 165], [5, 205], [45, 235], [70, 195], [45, 162], [10, 200], [60, 215], [110, 232], [140, 165], [165, 235]]) },
  { a: 20.4, b: 23.4, kind: 'wipe', r: 165, path: curve([[-430, 300], [-60, 300], [420, 215], [40, 60], [-430, 0], [30, -80], [430, -170], [60, -270], [-420, -340]]) },
], DEMO_END = 26;

export async function start() {
  const canvas = $('canvas'), ring = $('.ring'), cutLine = $('.cut'), tip = $('.hint'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const lite = Q.has('light') ? Q.get('light') === '1' : matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 600, breathe = () => new Promise((r) => setTimeout(r, 30));

  const note = { al: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, writeNow: (k, v) => { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); return true; } catch { return false; } } };
  if (note.al('opening')) note.writeNow('small', '1'); note.writeNow('opening', '1'); addEventListener('pagehide', () => note.writeNow('opening', null));
  const az = Q.has('small') || !!note.al('small') || (lite && navigator.deviceMemory < 4), smallMaps = lite || az;
  const eye = new THREE.PerspectiveCamera(FOV, 1, .1, 8); let G = 1, Y = 1, CENTRE = [0, 0, 1], distance = 2, closest = 1, margins = null;

  const layout = () => { G = innerWidth; Y = innerHeight; CENTRE = window.place(); if (margins) CENTRE = [G / 2, margins[0] + (Y - margins[0] - margins[1]) / 2, .45 * Math.min(G, Y - margins[0] - margins[1])]; closest = Math.max(1, G / CLOSE_MM * .804 * 500 / CENTRE[2]);
    distance = .409 * (Y / 2) / (CENTRE[2] * Math.tan(FOV * Math.PI / 360)); eye.aspect = G / Y; eye.setViewOffset(G, Y, G / 2 - CENTRE[0], Y / 2 - CENTRE[1], G, Y); };
  layout(); await breathe();

  const LARGE_ONES = ['new', 'burnt', 'frozen', 'rusty', 'old'], MB = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1000)} KB`);
  let sizes = null; const showSizes = (o) => { if (!o) return; const large = o.perLook.every((h) => h.webp_4096_bytes), var_ = o.perLook.filter((h) => Object.values(TOOLS).some((a) => a.look === h.lookName) || h.lookName === 'new'), bytes = Object.fromEntries(var_.map((h) => [h.lookName, large && LARGE_ONES.includes(h.lookName) ? h.webp_4096_bytes : h.webp_bytes])), total = Object.values(bytes).reduce((a, b) => a + b, 0); sizes = { bytes, total, code: o.photoskin_gzip }; $('#skin').textContent = MB(sizes.code); $('#short').style.transform = `scaleX(${sizes.code / total})`; $('#how').textContent = `Image files: the same looks as ${large ? 4096 : 2048} px WebP`; countNow('new'); };
  const sizesCame = fetch(new URL('./sizes.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const seen = new Set(); let counted = 0, countNo = 0; const countNow = (look) => { seen.add('new'); if (look) seen.add(look); if (!sizes) return; const last = [...seen].reduce((s, h) => s + (sizes.bytes[h] ?? 0), 0), first = counted, no = ++countNo, t0 = performance.now(); if (last === counted) return; const advance = (t) => { if (no !== countNo) return; const e = calm || !first ? 1 : 1 - (1 - limitTo((t - t0) / 700)) ** 4; counted = lerp(first, last, e); $('#files').textContent = MB(counted); $('#long').style.transform = `scaleX(${counted / sizes.total})`; if (e < 1) requestAnimationFrame(advance); else counted = last; }; advance(t0); if (last === sizes.total) $('#less').textContent = `download, ${Math.floor(sizes.total / sizes.code)}x smaller`; };

  const R = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' }); R.debug.onShaderError = (gl, p, a, f) => console.error('shader', gl.getShaderInfoLog(f), gl.getShaderInfoLog(a), gl.getProgramInfoLog(p));
  R.setPixelRatio(1); R.toneMapping = THREE.NoToneMapping; R.outputColorSpace = THREE.LinearSRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!az && note.writeNow('small', '1')) { location.reload(); return; } $('#why').textContent = 'The graphics card stopped the page. Reload to start again.'; document.body.classList.add('stopped'); });

  const looksPromise = drawLooks(THREE, R, { len: az ? 1024 : smallMaps ? 1536 : 2048, smallMaps: smallMaps && !az ? { frozen: 1024, rusty: 1024, old: 1024 } : {}, keepGeo: false }), state = new State(THREE, R, null, { len: smallMaps ? 512 : 1024, pattern: smallMaps ? 1024 : 2048, thenNow: true });
  if (!R.extensions.has('OES_texture_float_linear')) { state.goal.forEach((h, n) => { const { width: w, textures: T } = h, y = new THREE.WebGLRenderTarget(w, w, { count: T.length, type: THREE.HalfFloatType, depthBuffer: false }); y.textures.forEach((d, i) => { d.minFilter = T[i].minFilter; d.magFilter = T[i].magFilter; }); h.dispose(); state.goal[n] = y; }); state.reset(); }
  if (az) await import('./closeup.js').then((m) => { m.tuning.len = 512; }).catch(() => {});
  { const var_ = {}; for (const k of Object.keys(TOOLS)) { const n = state.events.length; try { if (k === 'cut') state.event(k, 9e3, 9e3, 9e3, 9e3, 0); else state.event(k, 9e3, 9e3, 1, 0); var_[k] = state.events.length > n && (!TOOLS[k].look || HALLER.includes(TOOLS[k].look)); } catch { var_[k] = false; } } state.reset(); for (const k in var_) if (!var_[k]) delete TOOLS[k]; }
  document.querySelectorAll('.tools button').forEach((b) => { b.hidden = !TOOLS[b.dataset.tool]; }); sizesCame.then(showSizes); const ORDER = Object.keys(TOOLS), KEYS = Object.fromEntries([...ORDER.map((k, i) => [i + 1, k]), ...Object.entries(LETTER_KEYS).filter(([, k]) => TOOLS[k])]);
  const first = firstPrograms(THREE), stage = new THREE.Scene(), K = shieldNow(THREE); K.traverse((m) => { if (m.isMesh) { m.material = first.surface; m.castShadow = m.receiveShadow = true; } }); stage.add(K);
  { const s = new THREE.Scene(), P = (w, h, x, y, z, c, g) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c).multiplyScalar(g), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(9, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 p; void main(){ gl_FragColor = vec4(mix(vec3(.010, .012, .017), vec3(.05, .062, .085), smoothstep(-.4, 1., p.y)), 1.); }' }))); P(2.6, 1.9, -2.6, 2.7, 2.6, [1, .95, .88], 7); P(.5, 3, 3.4, .8, 1, [.72, .84, 1], 2.6); P(3, .35, 0, -2.6, 2.2, [.8, .88, 1], .5);
    const g = new THREE.PMREMGenerator(R); stage.environment = g.fromScene(s, .02).texture; stage.environmentIntensity = .85; g.dispose(); }
  // lights
  const spot = (c, g, x, y, z, a, k) => { const l = new THREE.SpotLight(new THREE.Color(...c), g, 0, a, k, 2); l.position.set(x, y, z); stage.add(l, l.target); return l; }, mainKey = spot([1, .93, .83], 26, -1.25, 1.55, 1.75, .32, .7); mainKey.castShadow = true; mainKey.shadow.mapSize.setScalar(smallMaps ? 1536 : 2048); Object.assign(mainKey.shadow.camera, { near: 1, far: 5 }); mainKey.shadow.bias = -.0004; mainKey.shadow.normalBias = .0012; mainKey.shadow.radius = 3; spot([.62, .78, 1], 14, 1.05, 1.05, -.62, .5, .8).target.position.set(.15, .15, 0); if (!lite) spot([.8, .88, 1], 5, -1.2, -.3, -.6, .5, .8);
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), new THREE.MeshStandardMaterial({ color: 0x1a2433, roughness: 1, envMapIntensity: .5 })); backdrop.position.z = -.95; stage.add(backdrop);
  const H = air(R, state, stage, lite), airMaterials = H.total.splice(0), E = picture(R, H, lite), pictureMaterials = H.total.splice(0); let airReady = false; R.shadowMap.needsUpdate = true;

  let MAX_SCALE = 0, MIN_SCALE = 0, texel = 1, above = 1, dpr = 0, trimmed = false, sharp = false, sw = 0;
  const readDensity = () => { dpr = devicePixelRatio; MAX_SCALE = Math.min(dpr, az ? 2 : lite ? 3 : 2); MIN_SCALE = Math.min(lite ? 1.5 : 1, MAX_SCALE); above = MAX_SCALE; texel = Math.min(MAX_SCALE, 2); };
  const applyScale = (n) => { sharp = n; const k = n ? MAX_SCALE : texel, w = Math.round(G * k), h = Math.round(Y * k), p = Math.min(1, MAX_SCALE / 2); E.len(w, h, Math.round(G * p), Math.round(Y * p), !lite ? 4 : k > 2.5 ? 0 : 2);  H.screen.value.set(w / 2, h / 2); };
  const resize = () => { if (dpr !== devicePixelRatio) readDensity(); ring.style.transform = cutLine.style.transform = '';  layout(); const w = Math.round(G * MAX_SCALE), h = Math.round(Y * MAX_SCALE); if (canvas.width !== w || canvas.height !== h) R.setSize(w, h, false); applyScale(sharp); E.U.mid.value.set(CENTRE[0] / G, 1 - CENTRE[1] / Y, CENTRE[2] / Y); sw = innerWidth; };

  const fitBetween = (above = null, sub = 0) => { margins = above === null ? null : [above, sub]; sw = 0; };

  const caster = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -.012), V = new THREE.Vector3(), mm = (x, y) => { caster.setFromCamera(new THREE.Vector2((x / G) * 2 - 1, 1 - (y / Y) * 2), eye); const p = caster.ray.intersectPlane(plane, V); return p ? [p.x * 1000, p.y * 1000] : null; }, toScreen = (x, y) => { V.set(x / 1000, y / 1000, .012).project(eye); return [(V.x + 1) / 2 * G, (1 - V.y) / 2 * Y]; };
  let brushTool = 'fire', stroke = null, held = null, iz = [], last = null, fresh = true, touched = false, lastEvent = -99, lastMove = performance.now(), aim = [0, -180], keyboard = false, gaze = [0, 0], gazeGoal = [0, 0], rounds = 0, closeUp = [0, 0, 1], closeGoal = [0, 0, 1];
  const demoOn = Q.get('demo') !== '0'; let demo = -1;
  const tell = (s) => { if (tip.textContent === s) return; tip.classList.add('off'); setTimeout(() => { tip.textContent = s; tip.classList.toggle('off', !s); }, 160); };

  const sizeNow = (a) => Math.max(TOOLS[a].r / closeGoal[2], a === 'write' ? 1.2 : 2.5), announce = (lookName, detail) => dispatchEvent(new CustomEvent(`shield:${lookName}`, { detail }));
  const setBrush = (k) => { const A = TOOLS[brushTool]; if (!A.wide) return { brushTool, k: null, mm: null }; const [a, b] = A.wide; if (k !== undefined) { A.r = a * (b / a) ** limitTo(k); if (held === null && !keyboard) showRing(); announce('brush', setBrush()); } return { brushTool, k: Math.log(A.r / a) / Math.log(b / a), mm: 2 * A.r }; };
  let ringTimer = 0; const showRing = () => { const [x, y] = mouseAt ?? CENTRE; putRing(x, y, sizeNow(brushTool), false); clearTimeout(ringTimer); if (!mouseAt) ringTimer = setTimeout(() => { if (held === null && demo < 0) ring.classList.remove('on'); }, 700); };
  const PAN_HINT = mouse ? 'Right-drag or hold space to move around' : 'Move around with two fingers', ZOOM_HINT = mouse ? 'Drag to burn. Scroll to get closer' : 'Drag to burn. Pinch to get closer';
  let isClose = false; const closeness = () => { const y = closeGoal[2] > PAN_FROM; if (closeGoal[2] > 1.08) document.body.classList.add('zoomed'); if (y === isClose) return; isClose = y; tell(y ? PAN_HINT : TOOLS[brushTool].tip); };
  const choose = (a, quiet) => { if (a !== brushTool) { if (iz.length && toolsReady) apply(iz, brushTool, sizeNow(brushTool)); iz = []; last = null; fresh = true; } brushTool = a; document.querySelectorAll('.tools button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === a)); if (!quiet) tell(TOOLS[a].tip); announce('brush', setBrush()); };
  const putRing = (x, y, r, dim) => { const c = toScreen(0, 0), d = toScreen(r, 0)[0] - c[0], R2 = Math.max(4, d); ring.style.width = ring.style.height = `${2 * R2}px`; ring.style.transform = `translate(${x - R2}px,${y - R2}px)`; ring.classList.add('on'); ring.classList.toggle('held', !!dim); };
  const drawCut = (a, b) => { const p = toScreen(...a), q = toScreen(...b), L = Math.hypot(q[0] - p[0], q[1] - p[1]); cutLine.style.width = `${L}px`; cutLine.style.transform = `translate(${p[0]}px,${p[1]}px) rotate(${Math.atan2(q[1] - p[1], q[0] - p[0])}rad)`; cutLine.classList.toggle('on', L > 6); };
  const profile = (x0, y0, x1, y1) => { cutLine.classList.remove('on'); const L = Math.hypot(x1 - x0, y1 - y0); if (L < 30) return; state.event('cut', x0, y0, x1, y1, 1); for (let i = 0; i < 24; i++) { const u = i / 23, x = lerp(x0, x1, u), y = lerp(y0, y1, u), r = Math.hypot(x, y); if (r < 96 || (r > 372 && r < RADIUS)) { H.spark(x, y); H.spark(x, y); } } lastEvent = time; };
  let panning = null, handOn = false, spaceDown = false, mouseAt = null; const endPan = () => { if (panning) { panning = null; canvas.classList.remove('pan'); settle(); } }, handCursor = () => canvas.classList.toggle('near', handOn || spaceDown);
  const setHand = (v = !handOn) => { handOn = !!v; handCursor(); if (handOn) ring.classList.remove('on'); announce('hand', handOn); return handOn; };
  const release = () => { if (stroke) { stroke = null; cutLine.classList.remove('on'); } held = null; iz = []; last = null; fresh = true; };
  const wake = () => { lastMove = performance.now(); if (!touched) { touched = true; if (demo >= 0) { demo = -1; release(); ring.classList.remove('on'); } } };
  document.querySelectorAll('.tools button').forEach((b) => b.addEventListener('click', () => { wake(); document.body.classList.remove('keys'); choose(b.dataset.tool); }));

  let loose = null; const clampAll = (v, s) => v.map((k) => limitTo(k, -s, s)), stretch = (v, s, p) => v.map((k) => { const a = Math.abs(k); return a <= s ? k : Math.sign(k) * (s + p * (1 - Math.exp((s - a) / p))); }), limit = (n) => RADIUS * (1 - 1 / n), settle = () => { loose = null; const n = closeGoal[2]; closeGoal = [...clampAll(closeGoal.slice(0, 2), limit(n)), n]; };
  const zoom = (level, x, y, kx = 0, ky = 0, byHand = false) => { const z = closeGoal[2], [a, b] = (byHand && loose) || closeGoal, n = limitTo(z * level, 1, closest), o = .402 * 1000 / CENTRE[2], px = (x - CENTRE[0]) * o, py = (CENTRE[1] - y) * o, s = limit(n), v = [a + px / z - px / n - kx * o / n, b + py / z - py / n + ky * o / n]; if (byHand) loose = v; closeGoal = [...(byHand ? stretch(v, s, 110 / n) : clampAll(v, s)), n]; lastMove = performance.now(); closeness(); };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (e.shiftKey) { wake(); const f = setBrush(); if (f.k !== null) setBrush(f.k - Math.sign(e.deltaY || e.deltaX) * .06); return; } zoom(Math.exp(-limitTo(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * .0022), e.clientX, e.clientY); }, { passive: false });
  const fingers = new Map(); let pair = null; const middle2 = () => { const [a, b] = [...fingers.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]))]; };
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 2) { endPan(); release(); pair = middle2(); } });
  canvas.addEventListener('pointermove', (e) => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, [e.clientX, e.clientY]); if (pair && fingers.size === 2) { const o = middle2(); zoom(o[2] / pair[2], o[0], o[1], o[0] - pair[0], o[1] - pair[1], true); pair = o; } });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, (e) => { fingers.delete(e.pointerId); if (pair && fingers.size < 2) settle(); if (!fingers.size) pair = null; });

  let freeAt = 0;
  const keep = (x, y) => { if (iz.length && toolsReady) apply(iz, brushTool, sizeNow(brushTool)); iz = []; last = null; fresh = true; const p = mm(x, y); if (p && brushTool === 'cut') stroke = [p, p]; else if (p) iz.push(p); };
  let lastTap = null;
  canvas.addEventListener('pointerdown', (e) => { if (pair || held !== null || panning) return; const rightOf = e.button === 1 || e.button === 2; if (e.button && !rightOf) return; wake(); keyboard = false; try { canvas.setPointerCapture(e.pointerId); } catch {  }
    if (e.pointerType === 'touch') { const t = performance.now(), d = lastTap; lastTap = { t, x: e.clientX, y: e.clientY }; freeAt = t + 90; if (d && t - d.t < 320 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 28) { lastTap = null; release(); if (isClose) { closeGoal = [0, 0, 1]; closeness(); } else zoom(Math.min(4, closest), e.clientX, e.clientY); return; } }
    if (rightOf || handOn || spaceDown) { panning = { no: e.pointerId, x: e.clientX, y: e.clientY }; canvas.classList.add('pan'); ring.classList.remove('on'); return; }
    held = e.pointerId; keep(e.clientX, e.clientY); });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerId !== panning?.no) return; const dx = e.clientX - panning.x, dy = e.clientY - panning.y; panning.x = e.clientX; panning.y = e.clientY; zoom(1, e.clientX, e.clientY, dx, dy, true); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, (e) => { if (e.pointerId === panning?.no) endPan(); });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { lastMove = performance.now(); if (held === null && !panning) gazeGoal = [(e.clientX - CENTRE[0]) / G, (e.clientY - CENTRE[1]) / Y]; const p = mm(e.clientX, e.clientY), face = p && Math.hypot(...p) < 440; const aiming = face && !handOn && !spaceDown && !panning; mouseAt = [e.clientX, e.clientY]; canvas.classList.toggle('aim', !!aiming); if (aiming && demo < 0) putRing(e.clientX, e.clientY, sizeNow(brushTool), held !== null); else if (demo < 0) ring.classList.remove('on'); }
    if (e.pointerId !== held) return; if (stroke) { const p = mm(e.clientX, e.clientY); if (p) { stroke[1] = p; drawCut(...stroke); } return; } const q = e.getCoalescedEvents?.() ?? []; for (const k of q.length ? q : [e]) { const p = mm(k.clientX, k.clientY); if (p) iz.push(p); } });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, (e) => { if (e.pointerId === held) { if (stroke && n === 'pointerup') profile(...stroke[0], ...stroke[1]); held = null; if (e.pointerType === 'touch' && lastTap && performance.now() < freeAt) freeAt = lastTap.t + 330;  if (!iz.length) release(); } });
  canvas.addEventListener('pointerleave', () => { mouseAt = null; if (demo < 0) ring.classList.remove('on'); gazeGoal = [0, 0]; }); canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }, down = new Set();
  addEventListener('keydown', (e) => { if (e.key === '[' || e.key === ']') { wake(); const f = setBrush(); if (f.k !== null) setBrush(f.k + (e.key === ']' ? .08 : -.08)); return; }  if (e.ctrlKey || e.metaKey || e.altKey) return; if ('+=-0'.includes(e.key)) { wake(); if (e.key === '0') { closeGoal = [0, 0, 1]; closeness(); } else zoom(e.key === '-' ? .8 : 1.25, CENTRE[0], CENTRE[1]); return; } if (e.key === ' ' && mouseAt && !keyboard) { e.preventDefault(); spaceDown = true; handCursor(); canvas.classList.remove('aim'); ring.classList.remove('on'); return; }
    const a = KEYS[e.key.toLowerCase()]; if (a) { wake(); document.body.classList.add('keys'); choose(a); return; }
    if ((e.key in arrows && document.activeElement?.tagName !== 'INPUT') || (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON')) { e.preventDefault(); wake(); keyboard = true; if (e.key === ' ' && !down.has(' ')) { last = null; fresh = true; if (brushTool === 'cut') { const a = -.9 + .8 * rnd(), c = 170 * Math.cos(a), s = 170 * Math.sin(a); profile(aim[0] - c, aim[1] - s, aim[0] + c, aim[1] + s); } } down.add(e.key); } });
  addEventListener('keyup', (e) => { if (e.key === ' ' && spaceDown) { spaceDown = false; handCursor(); } down.delete(e.key); if (e.key === ' ' && keyboard) release(); }); addEventListener('blur', () => { spaceDown = false; handCursor(); down.clear(); release(); });

  const apply = (points, kind, r, reach = r * 1.2) => { const A = TOOLS[kind], gap = kind === 'write' ? 3 : r * .5, path = []; for (const p of points) { const s = path.at(-1) ?? last; if (s && kind !== 'write' && kind !== 'wipe') { const d = Math.hypot(p[0] - s[0], p[1] - s[1]), n = Math.min(6, Math.ceil(d / gap)); for (let i = 1; i < n; i++) path.push([lerp(s[0], p[0], i / n), lerp(s[1], p[1], i / n)]); } path.push(p); } const left = path.length > 20 ? Array.from({ length: 20 }, (_, i) => path[Math.round((i + 1) / 20 * path.length) - 1]) : path; const s2 = left.at(-1); if (r > 24 && (kind === 'frost' || kind === 'rain' || kind === 'age')) { for (const [i, p] of left.slice(-4).entries()) for (let j = 0; j < 4; j++) { const a = 6.2832 * rnd(), u = r * .62 * Math.sqrt(rnd()); state.event(kind, p[0] + u * Math.cos(a), p[1] + u * Math.sin(a), r * (.4 + .35 * rnd()), A.power * (kind !== 'rain' ? 1 : .55 / Math.sqrt(i + 1)), { fresh: false }); } }
    else for (const p of left) { state.event(kind, p[0], p[1], r, kind === 'write' || kind === 'wipe' ? A.power : A.power * Math.min(6, Math.max(1, 12 / r)) / (kind === 'fire' ? Math.sqrt(left.length) : 1), kind === 'fire' && reach ? { fresh, reach } : { fresh }); fresh = false; }
    state.rainTarget = Math.min(1, state.rainTarget); last = s2; const setHand = H.U.setHand.value, no = { fire: 1, frost: 2, rain: 3, write: 4, wipe: 5 }[kind] ?? 0; H.U.kind.value = no; setHand.set(last[0], last[1], kind === 'fire' ? 26 : r, 1); if (no === 3) H.U.wet.value.set(last[0], last[1], r, 1); if (no === 4 || no === 1) for (let i = no === 4 ? 2 : 1; i > 0; i--) H.spark(last[0], last[1]); if (A.look && Math.hypot(...last) < RADIUS + r * .5) countNow(A.look); lastEvent = time; };

  let seed = 7; const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 374761393 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  let time = 0, owed = 0, before = 0, lastMotion = 0, asleep = false, frames = [], drawn = 0; const STEP = lite ? 1 / 30 : 1 / 60;
  const advance = () => {
    H.U.kind.value = 0; H.U.setHand.value.w = 0; H.U.wet.value.w *= .8; if (H.U.wet.value.w < .02) H.U.wet.value.w = 0;
    if (demo >= 0) { demo += STEP; const d = DEMO.find((k) => demo >= k.a && demo < k.b && TOOLS[k.kind]); if (d?.profile) { if (brushTool !== d.kind) choose(d.kind, true); if (demo - STEP < d.a) profile(...d.profile); } else if (d) { if (brushTool !== d.kind || fresh) choose(d.kind, true); const u = (demo - d.a) / (d.b - d.a), p = d.path(u), r = d.r ?? TOOLS[d.kind].wide?.[1] ?? TOOLS[d.kind].r; apply([p], d.kind, r, 0); putRing(...toScreen(...p), r, true); } else { if (last) { last = null; fresh = true; ring.classList.remove('on'); } } if (demo > DEMO_END) { demo = ++rounds < 3 ? 0 : -1; if (demo < 0) { choose('fire', true); tell(ZOOM_HINT); } } }
    else if (keyboard) { const d = [0, 0]; for (const k of down) if (arrows[k]) { d[0] += arrows[k][0]; d[1] += arrows[k][1]; } aim = [limitTo(aim[0] + d[0] * 260 * STEP, -400, 400), limitTo(aim[1] + d[1] * 260 * STEP, -400, 400)]; putRing(...toScreen(...aim), sizeNow(brushTool), down.has(' ')); if (down.has(' ') && brushTool !== 'cut') apply([aim], brushTool, sizeNow(brushTool)); }
    else if ((held !== null || iz.length) && performance.now() >= freeAt) { const n = iz.length ? iz : last ? [last] : []; if (n.length) apply(n, brushTool, sizeNow(brushTool)); iz = []; if (held === null) release(); }
    state.advance(STEP); if (airReady) H.advance(time, STEP); time += STEP;
  };
  const moveEye = (dt) => { const h = calm || !mouse || held !== null || keyboard ? gaze : gazeGoal, k = 1 - Math.exp(-dt * 5); gaze = [lerp(gaze[0], h[0], k), lerp(gaze[1], h[1], k)]; const k2 = calm || keyboard ? 1 : 1 - Math.exp(-dt * 16); closeUp = closeUp.map((v, i) => lerp(v, closeGoal[i], k2)); const fromEdge = distance / closeUp[2], mx = closeUp[0] / 1000, my = closeUp[1] / 1000; E.U.mid.value.z = CENTRE[2] / Y * closeUp[2]; const yaw = gaze[0] * .22, pitch = .02 + gaze[1] * .16; eye.position.set(mx + Math.sin(yaw) * Math.cos(pitch) * fromEdge, my + Math.sin(pitch) * fromEdge, Math.cos(yaw) * Math.cos(pitch) * fromEdge); eye.lookAt(mx, my, 0); eye.updateMatrixWorld(); };
  resize(); moveEye(1); const firstPromise = Promise.all([R.compileAsync(stage, eye), H.compile(pictureMaterials), warmUp(THREE, R, first.passes)]), warming = Promise.all([warmEarly(THREE, R, state.mat, 4), warmEarly(THREE, R, first.event, first.goal)]);
  const looksNow = await looksPromise; state.looksNow = looksNow;
  await firstPromise; const skinMat = shieldMaterial(THREE, looksNow, state, { len: az ? 1024 : smallMaps ? 1536 : 2048, thenNow: true }); skinMat.userData.light0.copy(mainKey.position).normalize(); K.traverse((m) => { if (m.isMesh) m.material = skinMat; }); await warming; E.draw(stage, eye); await gpuDone(R);
  let toolsReady = false, closeReady = false, refreshUntil = 0;
  const back = async () => { await breathe(); await Promise.all([state.ready(), skinMat.userData.ready(), H.compile(airMaterials).then(() => R.compileAsync(H.group, eye, stage))]);
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))); await frame(); state.advance(STEP); await frame(); await frame(); skinMat.userData.finish(); stage.add(H.group); toolsReady = airReady = true; lastMove = performance.now(); tell(ZOOM_HINT);
    const setHand = async () => { for (let i = 0; i < 80 && (held !== null || down.size); i++) await new Promise((r) => setTimeout(r, 100)); };
    await skinMat.userData.addClose(K, eye, stage, setHand); refreshUntil = performance.now() + 700; setTimeout(() => { closeReady = true; note.writeNow('opening', null); }, 700); };

  // the loop stops while the tab is hidden, and when nothing moves any more
  let request = 0; const ask = () => { cancelAnimationFrame(request); request = requestAnimationFrame(loop); };
  const loop = (t) => {
    if (document.hidden) { before = 0; return; } ask(); const dt = before ? Math.min(.1, (t - before) / 1000) : STEP; const raw = before ? t - before : 0; before = t;
    if (toolsReady && (closeReady || t - lastMove > 9000) && demoOn && !touched && !isClose && demo < 0 && !rounds && t - lastMove > 3000) { demo = 0; tell('Touch the shield to take over'); }
    if (innerWidth !== sw || eye.aspect !== innerWidth / innerHeight || dpr !== devicePixelRatio) { resize(); asleep = false; }
    const working = held !== null || iz.length || demo >= 0 || down.size, live = toolsReady && (working || time - lastEvent < 9 || H.bright > .02), moved = t < refreshUntil || (Math.abs(gazeGoal[0] - gaze[0]) + Math.abs(gazeGoal[1] - gaze[1]) > .002 && !calm && mouse) || closeUp.some((v, i) => Math.abs(v - closeGoal[i]) > (i < 2 ? .2 : .001));
    if (working || moved || H.bright > .02) lastMotion = t; const still = t - lastMotion > 250;
    if (!live && !moved) { if (!asleep && still) { asleep = true; if (!sharp) applyScale(true); moveEye(0); E.draw(stage, eye); } owed = 0; frames = []; return; } asleep = false; if (sharp !== still) applyScale(still);
    let freshNow = !live || moved; if (live) { owed = Math.min(owed + dt, 2.5 * STEP); if (Math.abs(owed - STEP) < .002) owed = STEP; while (owed >= STEP - 1e-6) { advance(); owed -= STEP; freshNow = true; } }
    moveEye(dt); if (!freshNow) { if (live && !still) frames.push(raw); return; } E.draw(stage, eye); drawn++;
    if (live && !still && raw > 0) { frames.push(raw); if (frames.length >= 50) { const s = frames.sort((a, b) => a - b).slice(10, 40), o = s.reduce((a, b) => a + b, 0) / 30; if (Q.has('stats')) tell(`${o.toFixed(1)} ms, scale ${texel.toFixed(2)}`); frames = [];
      if (o < 18 && texel < above) { texel = Math.min(above, texel + .5); applyScale(false); }
      else if (o > 24) { if (!trimmed) { trimmed = true; H.limitTo(); } else if (texel > MIN_SCALE) { above = texel = Math.max(MIN_SCALE, texel * .8); applyScale(false); } } } }
  };
  document.addEventListener('visibilitychange', () => { down.clear(); release(); if (!document.hidden) { before = 0; lastMove = performance.now(); ask(); } });
  document.body.classList.add('ready'); back(); lastMove = performance.now(); countNow(null); ask();
  window.shield = { brush: setBrush, hand: setHand, fit: fitBetween }; // what the page around it may call
}
