// What has happened to the shield, stored in four float textures and advanced on the graphics card.
// a = heat, char, water, soot   b = rust, frost, writing, ember   c = burn front, burn strength, frost front, running water
// d = age, moss, depth of a cut, how fresh the cut is
// Everything is in millimetres and seconds; the centre of the shield is 0, 0.

import { coal } from './charcoal.js';
import { shieldNow } from './model.js';

// how fast things happen. Try changing these first
export const tuning = {
  sub: 4,
  fire: { across: 48, up: 165, upward: 1.25, hide: 34, reach: 165, ilerle: 0.02, ilerle_en: 0.08, ragged: 1.3, gapCost: 0.3, char_s: 0.75, glow_mm: 3.4, glow_s: 1.5, ignite: 0.3, heating: 2.2 },
  iron: { heating: 1.0, cooling: 0.10, conduct: 0.24 },
  soot: { ahead_s: 0.42, upward: 1.1 },
  frost: { halfWidth: 1.9, most: 400, chill: 1.7, fine: 110, needle: 430, iron: 3.0, fill_s: 0.6, melting: 2.6 },
  rain: { drop_mm: 15, every_s: 0.42, wetting: 0.5, flow: 0.85, drying: 0.015 },
  rust: { speed: 0.34, streak: 120, len: 420 },
  age: { speed: 1.15, moss: 0.50 },
  cut: { wide: 3.3 },
  write: { ember_s: 0.75, dry_mm: 11 },
};
export const SPAN = 820, N = 1024;

const hs = (x, y = 0, z = 0) => { let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647 - 5); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }, TAU = Math.PI * 2;
// where the rivets and the gaps between the planks are; model.js uses the same numbers
export const rivetsAt = [...Array.from({ length: 24 }, (_, k) => { const a = 0.23 + (k / 24) * TAU + 0.02 * (hs(k, 5) - 0.5), r = 383 + 1.6 * (hs(k, 6) - 0.5); return [r * Math.cos(a), r * Math.sin(a)]; }), ...Array.from({ length: 8 }, (_, k) => { const a = 0.28 + (k / 8) * TAU + 0.05 * (hs(k, 8) - 0.5); return [86.5 * Math.cos(a), 86.5 * Math.sin(a)]; })];
export const gapsAt = [-300, -199, -92, 4, 108, 207, 302];

export const GLSL = /* glsl */`
  #define SPAN 820.0
  uint ka(uvec2 q){ q = 1103515245u * ((q >> 1u) ^ q.yx); uint n = 1103515245u * (q.x ^ (q.y >> 3u)); return n ^ (n >> 16u); }
  float r1(ivec2 p, int s){ return float(ka(uvec2(p + 4096 + s * 37)) & 0xffffffu) / 16777215.0; }
  vec2 r2(ivec2 p, int s){ return vec2(r1(p, s), r1(p.yx + 517, s + 11)); }
  vec4 fourAt(ivec4 x, ivec4 y){ uvec4 X = uvec4(x), Y = uvec4(y), n = 1103515245u * ((1103515245u * ((X >> 1u) ^ Y)) ^ ((1103515245u * ((Y >> 1u) ^ X)) >> 3u)); return vec4((n ^ (n >> 16u)) & 0xffffffu) / 16777215.0; }
  float gu(vec2 x, int s){ ivec2 i = ivec2(floor(x)) + 4096 + s * 37; vec2 f = fract(x); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); vec4 r = fourAt(i.x + ivec4(0, 1, 0, 1), i.y + ivec4(0, 0, 1, 1)); return mix(mix(r.x, r.y, f.x), mix(r.z, r.w, f.x), f.y); }
  float fbm(vec2 x, int s){ float a = 0.5, t = 0.0; for (int i = 0; i < 5; i++) { t += a * gu(x, s + i); x = x * 2.03 + 7.7; a *= 0.5; } return t / 0.96875; }
  float plank(float x){ return step(-300.0, x) + step(-199.0, x) + step(-92.0, x) + step(4.0, x) + step(108.0, x) + step(207.0, x) + step(302.0, x); }
  bool wood(float p){ return p > 0.1 && p < 0.3; } bool iron(float p){ return p > 0.5 && p < 0.7; } bool hide(float p){ return (p > 0.3 && p < 0.5) || p > 0.7; }

  float fibreAt(vec2 p, float pr){ if (!wood(pr)) return fbm(p / 11.0, 5); float id = plank(p.x); vec2 o = vec2(id * 31.0, id * 57.0); return 0.55 * fbm(vec2(p.x / 2.6, p.y / 46.0) + o, 1) + 0.45 * fbm(vec2(p.x / 9.0, p.y / 85.0) + o, 9); }
`;
const CORNER = 'out vec2 d; void main(){ d = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export function fullscreen(THREE, renderer) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene(), m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); m.frustumCulled = false; scene.add(m);
  return (mat, goal, level = 0) => { const e = renderer.getRenderTarget(), x = renderer.xr.enabled, g = renderer.shadowMap.autoUpdate, t = renderer.toneMapping, o = renderer.autoClear; renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false; m.material = mat; renderer.setRenderTarget(goal, level); renderer.render(scene, cam); renderer.setRenderTarget(e); renderer.xr.enabled = x; renderer.shadowMap.autoUpdate = g; renderer.toneMapping = t; renderer.autoClear = o; };
}

const keepLoops = (s) => s.replace("uniform sampler2D part", "uniform int one; uniform sampler2D part").replace(/for \(int (\w+) = (-?\d+); \1 < (\d+);/g, "for (int $1 = $2; $1 < $3 * one;");

export const warmUp = (THREE, renderer, materials, geo = new THREE.PlaneGeometry(2, 2)) => { const s = new THREE.Scene(); for (const m of materials) s.add(new THREE.Mesh(geo, m)); return renderer.compileAsync(s, new THREE.Camera()); };

export const gpuDone = (renderer) => new Promise((last) => { const gl = renderer.getContext(), f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); const poll = () => { const d = f && !gl.isContextLost() ? gl.clientWaitSync(f, 0, 0) : gl.WAIT_FAILED; if (d === gl.TIMEOUT_EXPIRED) setTimeout(poll, 8); else { gl.deleteSync(f); last(); } }; setTimeout(poll, 8); });

export async function warmEarly(THREE, renderer, mat, targetCount) { for (const m of mat.fragmentShader.matchAll(/uniform (?:highp )?sampler2D(?:Array)? ([^;]+);/g)) for (const lookName of m[1].split(',')) mat.uniforms[lookName.trim()] ??= { value: null }; await warmUp(THREE, renderer, [mat]); const h = new THREE.WebGLRenderTarget(1, 1, { count: targetCount, type: THREE.HalfFloatType, depthBuffer: false }); fullscreen(THREE, renderer)(mat, h); h.dispose(); }
export const shade = (THREE, fragmentShader, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: CORNER, fragmentShader: 'precision highp float; precision highp int; precision highp sampler2D;\n' + fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

// which part (wood, leather, iron, thread) lies under each texel
function partMap(THREE, renderer, n = 2048) {
  const g = shieldNow(THREE), P = { planks: 0.2, 'back and grip': 0.2, 'leather edge': 0.4, stitches: 0.8, 'iron rim': 0.6, 'iron boss': 0.6, rivets: 0.6 }, scene = new THREE.Scene();
  g.traverse((m) => { if (!m.isMesh) return; m.material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { part: { value: P[m.name] ?? 0.2 } }, vertexShader: 'out float z; out vec3 nn; void main(){ z = position.z * 1000.0; nn = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'precision highp float; in float z; in vec3 nn; uniform float part; out vec4 c; void main(){ vec3 q = normalize(nn); c = vec4(part, z, q.xy); }' }); });
  scene.add(g); const h = SPAN / 2000, cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.01, 2); cam.position.z = 1;
  const t = new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), e = renderer.getRenderTarget(), r = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha();
  renderer.setRenderTarget(t); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(e); renderer.setClearColor(r, al);
  g.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
  const last = new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), k = shade(THREE, 'in vec2 d; uniform sampler2D x; out vec4 o; void main(){ o = texelFetch(x, ivec2(gl_FragCoord.xy), 0); }', { x: { value: t.texture } });
  fullscreen(THREE, renderer)(k, last); k.dispose(); t.dispose(); return last.texture;
}

// fixed patterns made once: wood fibre, stains, rust runs, frost needles, char cracks
const PATTERN = /* glsl */`
  in vec2 d; out vec4 A; uniform sampler2D part; uniform vec2 rivet[32]; ${GLSL}
#if WHO == 1
  ${coal.agGlsl}
#endif
#if WHO == 0

  float fern(vec2 p, float h, int s){ p += 3.4 * (vec2(gu(p / 5.0, s + 50), gu(p / 5.0, s + 51)) - 0.5) + 0.9 * (vec2(gu(p / 1.6, s + 52), gu(p / 1.6, s + 53)) - 0.5); ivec2 i = ivec2(floor(p / h)); float wide = 0.0;
    for (int b = -1; b < 2; b++) for (int a = -1; a < 2; a++) { ivec2 c = i + ivec2(a, b); vec2 q = p - (vec2(c) + 0.15 + 0.7 * r2(c, s)) * h; float r = length(q) + 1e-4, t = atan(q.y, q.x) + 6.2832 * r1(c, s + 5), k = 1.04720, m = mod(t, k) - 0.5 * k, len = h * (0.55 + 0.5 * r1(c + ivec2(int(floor(t / k)) * 7, 3), s + 6));
      float u = r * cos(m), v = abs(r * sin(m)), arm = exp(-v * v / 0.9), gap = h * 0.085, f = abs(fract((u - v * 0.577) / gap + 0.5) - 0.5) * gap, twig = exp(-f * f / 0.30) * smoothstep(0.62 * (len - u) + 0.6, 0.0, v) * step(u, len);
      wide = max(wide, max(arm, 0.8 * twig) * smoothstep(len, len * 0.55, u)); }
    return wide; }
#else

  vec2 crack(vec2 p, vec2 h, int s){ p += 0.17 * h.x * (vec2(gu(p / (0.42 * h.x), s + 40), gu(p / (0.42 * h.x), s + 41)) - 0.5) * 2.0 + 0.055 * h.x * (vec2(gu(p / (0.11 * h.x), s + 42), gu(p / (0.11 * h.x), s + 43)) - 0.5) * 2.0; vec2 x = p / h; ivec2 i = ivec2(floor(x)); float e1 = 9.0; vec2 q1 = vec2(0.0); float no = 0.0; ivec2 bi = i;
    for (int b = -1; b < 2; b++) for (int a = -1; a < 2; a++) { ivec2 c = i + ivec2(a, b); vec2 q = vec2(c) + 0.5 + 0.72 * (r2(c, s) - 0.5) + vec2(0.0, (c.x & 1) == 0 ? 0.5 : 0.0) - x; float e = dot(q, q); if (e < e1) { e1 = e; q1 = q; bi = c; no = r1(c, s + 3); } }
    float wide = 9.0; for (int b = -2; b < 3; b++) for (int a = -2; a < 3; a++) { ivec2 c = bi + ivec2(a, b); vec2 q = vec2(c) + 0.5 + 0.72 * (r2(c, s) - 0.5) + vec2(0.0, (c.x & 1) == 0 ? 0.5 : 0.0) - x; vec2 f = q - q1; if (dot(f, f) > 1e-5) wide = min(wide, dot(0.5 * (q + q1), normalize(f)) * mix(h.x, h.y, abs(normalize(f).y))); }
    return vec2(wide, no); }
#endif
  void main(){
    vec2 p = (d - 0.5) * SPAN; float pr = texture(part, d).x, id = plank(p.x); vec2 o = vec2(id * 31.0, id * 57.0);
#if WHO == 0
    float fibre = fibreAt(p, pr);
    float blotch = fbm(p / 38.0, 21), path = 0.0;
    for (int i = 0; i < 32; i++) { vec2 q = p - rivet[i];
      float y = -q.y; if (y > -4.0) { float g = float(i), emit = 9.0 * (gu(vec2(y / 34.0, g * 3.1), 60) - 0.5) * smoothstep(0.0, 40.0, y) + 2.2 * (gu(vec2(y / 7.0, g * 5.3), 61) - 0.5), wide = 2.0 + 3.2 * gu(vec2(y / 26.0, g), 62), len = 150.0 + 260.0 * r1(ivec2(i, 5), 63);
        float a = exp(-pow((q.x - emit) / wide, 2.0)), k2 = q.x - emit - 6.5 * (r1(ivec2(i, 9), 64) > 0.5 ? 1.0 : -1.0) * smoothstep(8.0, 40.0, y); a = max(a, 0.7 * exp(-pow(k2 / (wide * 0.55), 2.0)) * smoothstep(8.0, 22.0, y)); path = max(path, a * smoothstep(len, len * 0.35, y)); } }
    float spread = fbm(vec2(p.x / 8.0, p.y / 120.0), 66); path = max(path, 0.45 * smoothstep(0.62, 0.78, spread));
    A = vec4(fibre, blotch, path, max(max(0.95 * fern(p, 25.0, 70), fern(p + 19.0, 15.0, 80)), 0.9 * fern(p + 7.0, 9.0, 85)));
#else
    float closeUp = 99.0; for (int i = 0; i < 32; i++) closeUp = min(closeUp, length(p - rivet[i]));
    vec2 c = wood(pr) ? crack(p + o, vec2(11.0, 13.5), 90) : crack(p, vec2(10.0), 95), fine = crack(p + o + 3.0, vec2(4.6, 6.2), 97);
    A = vec4((wood(pr) ? clamp(kmAg(p).x + 0.5, 0.0, 6.0) : min(c.x, 6.0)) / 6.0, wood(pr) ? kmAg(p).y : c.y, min(fine.x, 3.0) / 3.0, min(closeUp, 60.0) / 60.0);
#endif
  }`;

const PATTERN2 = /* glsl */`
  in vec2 d; out vec4 A; uniform sampler2D part, patternA; ${GLSL}
  float fissure(vec2 p, float id, vec2 h, float wide, int s){ vec2 x = p / h; ivec2 i = ivec2(floor(x)); float q = 2.0; for (int b = -1; b < 2; b++) for (int a = -1; a < 2; a++) { ivec2 c = i + ivec2(a, b); if (r1(c, s) > 0.62) continue; vec2 m = (vec2(c) + 0.1 + 0.8 * r2(c, s + 1)) * h; if (plank(m.x) != id) continue;
      float L = h.y * (0.22 + 0.55 * r1(c, s + 2)), y = (p.y - m.y) / L; if (abs(y) >= 1.0) continue; float k = r1(c, s + 3), xx = m.x + 4.5 * (gu(vec2(p.y / 31.0, float(c.x)), s + 4) - 0.5) + 1.3 * (gu(vec2(p.y / 6.0, float(c.x)), s + 5) - 0.5), w = max(0.36, wide * (0.25 + 0.75 * k * k) * (0.7 + 0.6 * gu(vec2(p.y / 9.0, float(c.x)), s + 6))); q = min(q, abs(p.x - xx) / w + 1.1 * y * y * y * y); } return q; }
  float cubic = 0.0, ob = 0.0; void addTo(vec2 p, vec2 c, float R, float e, float no){ vec2 m = (p - c) * vec2(1.0, 0.78); float v = (1.0 - length(m) / R) * e; if (v > cubic) { cubic = v; ob = no; } }
  void main(){ vec2 p = (d - 0.5) * SPAN; vec4 K = texture(part, d); float pr = K.x, id = plank(p.x), q = 2.0; if (wood(pr)) { q = min(fissure(p, id, vec2(17.0, 210.0), 1.55, 400), fissure(p + 7.0, id, vec2(7.5, 90.0), 0.62, 410)); }
    vec2 w = p + 2.6 * (vec2(gu(p / 3.7, 420), gu(p / 3.7, 421)) - 0.5) + 1.2 * (vec2(gu(p / 1.4, 422), gu(p / 1.4, 423)) - 0.5); float G[7] = float[7](-300.0, -199.0, -92.0, 4.0, 108.0, 207.0, 302.0), rightOf = 0.30 * smoothstep(-160.0, 330.0, p.x - 0.9 * p.y), rr = length(p);
    if (rr > 97.5 && rr < 350.0) { for (int g = 0; g < 7; g++) if (abs(p.x - G[g]) < 24.0) { for (int k = 0; k < 2; k++) { float h = k == 0 ? 15.0 : 6.5; int y = int(floor(p.y / h)); for (int b = -2; b < 3; b++) { ivec2 c = ivec2(g * 3 + k, y + b); float yy = (float(y + b) + 0.5) * h, cluster = gu(vec2(yy / 46.0, float(g) * 5.0), 430); if (r1(c, 431) > -0.52 + 1.25 * cluster + 0.7 * rightOf) continue; float a = r1(c, 433); addTo(w, vec2(G[g] + 5.0 * (r1(c, 432) - 0.5), yy + (r1(c, 434) - 0.5) * h), k == 0 ? 5.0 + 9.0 * a * a : 2.5 + 3.5 * a, 0.62 + 0.38 * r1(c, 435), r1(c, 436)); } } }
      float a = atan(p.y, p.x); for (int k = 0; k < 2; k++) { float R0 = k == 0 ? 101.0 : 338.0, n = k == 0 ? 48.0 : 150.0; if (abs(rr - R0) > 26.0) continue; int j = int(floor(a / 6.28319 * n)); for (int b = -2; b < 3; b++) { int jj = int(mod(float(j + b), n)); ivec2 c = ivec2(50 + k, jj); float t = (float(j + b) + r1(c, 441)) / n * 6.28319, sub = smoothstep(0.35, -0.75, sin(t)), cluster = gu(vec2(float(jj) / 3.5, float(k) * 9.0), 440); if (r1(c, 442) > -0.72 + 1.2 * cluster + 0.55 * sub + 0.5 * rightOf) continue; float e = r1(c, 443); addTo(w, (R0 + 3.0 * (r1(c, 444) - 0.5)) * vec2(cos(t), sin(t)), 4.0 + 10.0 * e * e, 0.62 + 0.38 * r1(c, 445), r1(c, 446)); } }
      float yk = 1.0 - smoothstep(0.6, 3.2, q); cubic = max(cubic, 0.62 * yk * smoothstep(0.62, 0.8, gu(p / vec2(24.0, 44.0), 450) + 0.5 * rightOf)); }
    A = vec4(min(q, 2.0) / 2.0, cubic, fbm(p / 8.0, 455), ob); }`;

// one time step for every texel
const STEP = /* glsl */`
  in vec2 d; layout(location = 0) out vec4 A; layout(location = 1) out vec4 B; layout(location = 2) out vec4 C; layout(location = 3) out vec4 G4;
  uniform sampler2D ta, tb, tc, td, part, patternA, patternB; uniform float dt, time; uniform int advance, countNow; uniform vec4 oa[24], ob[24];
  uniform vec4 uFire, uFire2, uFire3, uIron, uFrost, uFrost2, uRain, uRust, uWrite, uAge; ${GLSL}
  const float G = SPAN / float(NN);
  float capsule(vec2 p, vec2 a, vec2 b){ vec2 q = p - a, w = b - a; float t = clamp(dot(q, w) / max(dot(w, w), 1e-6), 0.0, 1.0); return length(q - w * t); }
  void main(){
    ivec2 i = ivec2(gl_FragCoord.xy), last = ivec2(NN - 1); vec2 p = (d - 0.5) * SPAN; vec4 a = texelFetch(ta, i, 0), b = texelFetch(tb, i, 0), c = texelFetch(tc, i, 0); vec4 K = texelFetch(part, i * (2048 / NN), 0), D = texture(patternA, d), D2 = texture(patternB, d);
    float pr = K.x; if (pr < 0.05) { A = vec4(0.0); B = vec4(0.0); C = vec4(-9.0, 0.0, -9.0, 0.0); G4 = vec4(0.0); return; }
    bool ah = wood(pr), de = iron(pr), dr = hide(pr); float T = a.x, KM = a.y, W = a.z, S = a.w, P = b.x, F = b.y, Y = b.z, E = b.w, u = c.x, R = c.y, v = c.z, Q = c.w, id = plank(p.x); vec4 g4 = texelFetch(td, i, 0); float mossAt = 0.0, cz = 0.0;
    // ---- NEIGHBOURS: WHEN FIRE AND FROST ARRIVE
    float dis = ah ? 0.05 * D.x + 0.15 * D2.y + 0.36 * smoothstep(0.2, 0.8, fbm(p / 85.0 + 5.0, 49)) - uWrite.z * smoothstep(175.0, 110.0, p.y) : 0.30, cu = -9.0, cr = 0.0, cv = -9.0, hard = exp(uFire2.x * (D.x - 0.5)) * (1.0 + 7.0 * W + 18.0 * smoothstep(0.1, 0.4, F)) * (ah ? (0.85 + 0.35 * r1(ivec2(int(id), 7), 47)) * (0.55 + 0.95 * gu(vec2(p.x / 26.0 + id * 3.0, p.y / 48.0), 48)) : 1.0), dv = mix(uFrost.y, uFrost.z, D.w * D.w) * (de ? uFrost.w : dr ? 1.2 : 1.0) * (0.55 + 0.9 * D.y), top = 0.0, weight = 0.0;
    float ls = ah ? 0.15 * (D2.y - 0.5) + 0.05 * (gu(vec2(p.x / 4.0, p.y / 30.0), 77) - 0.5) : 0.0;
    for (int y = -3; y < 4; y++) for (int x = -1; x < 2; x++) { if ((x == 0 && y == 0) || (x == 0 && (y > 1 || y < -1))) continue;
      ivec2 j = clamp(i + ivec2(x, y) * advance, ivec2(0), last); vec4 n = texelFetch(tc, j, 0); vec2 f = -vec2(x, y) * float(advance) * G;
      bool kc = n.y > 5.0;  if (!de && n.x > -8.0 && (kc ? n.y - 10.0 > length(f) : n.y > dis - 0.17) && u > -15.0) { vec2 h = ah ? uFire.xy : uFire.ww; if (f.y > 0.0) h.y *= uFire.z; float m = length(f), g = length(f / h) * hard / (smoothstep(-0.19, 0.20, n.y - dis) + 0.02), nx = p.x - f.x; if (ah && plank(nx) != id) g += uFire2.y * (0.05 + 1.5 * smoothstep(0.40, 0.85, gu(vec2(p.y / 26.0, id), 33))); if (n.x - g > cu) { cu = n.x - g; cr = kc ? n.y - m * (0.8 + 0.4 * D.y) : n.y - m / uFire2.w * (0.7 + 0.6 * D.y); } }
      if (n.z > -8.0) cv = max(cv, n.z - length(f) / dv);
      if (y > -2 && y < 2 && x * y == 0) { float np = texelFetch(part, j * (2048 / NN), 0).x; if (np > 0.05) { float w = iron(np) == de ? (de || y != 0 ? 1.0 : 0.25) : 0.22; top += w * texelFetch(ta, j, 0).x; weight += w; } } }
    // what the tools do in this step
    float warm0 = smoothstep(0.02, 0.2, T), soaked = smoothstep(0.12, 0.45, W);
    // ---- SOURCES
    float al = 0.0, so = 0.0, ya = 0.0, yz = 0.0, yk = 0.0, si = 0.0, rest = 0.0;
    for (int k = 0; k < countNow; k++) { vec4 o = oa[k], o2 = ob[k]; int t = int(o2.x + 0.5); float m = t > 3 ? capsule(p, o.xy, o2.yz) : length(p - o.xy);
      if (t != 5 && o.w > 0.0 && m < (t == 4 || t == 7 ? o.z * 1.6 + 6.0 : o.z * 1.5 + min(60.0, o.z * 2.0))) rest = 1.0;
      if (t == 1) al += o.w * exp(-m * m / (o.z * o.z)); else if (t == 2) so = max(so, o.w * smoothstep(o.z, o.z * 0.30, m + min(o.z * 0.55, 150.0) * (0.6 * gu(p / vec2(46.0, 78.0), 83) + 0.4 * gu(p / vec2(13.0, 34.0), 84) - 0.42) + (ah ? min(o.z * 0.22, 46.0) * (r1(ivec2(int(id), 6), 85) - 0.5) : 0.0)));  else if (t == 3) ya += o.w * smoothstep(o.z, o.z * 0.8, m);
      else if (t == 4) { float g = o.z * (0.85 + 0.35 * D.x); yz = max(yz, o.w * smoothstep(g + 0.9, g * 0.25, m)); yk = max(yk, o.w * smoothstep(uWrite.y + g, g, m)); }
      else if (t == 6) mossAt = max(mossAt, o.w * smoothstep(o.z, o.z * 0.35, m + (o2.w > 0.5 ? 0.0 : min(o.z, 60.0) * (ah ? 0.62 * (gu(vec2(p.x / 1.7, p.y / 45.0), 86) - 0.68) + 0.38 * (gu(vec2(p.x / 6.5, p.y / 60.0), 87) - 0.68) : 0.5 * (D.y - 0.5))) + (o2.w > 0.5 ? 1.0 : mix(0.35, 1.0, smoothstep(22.0, 70.0, o.z)) * min(1.0, o.z / 150.0)) * (110.0 * (gu(p / vec2(70.0, 95.0), 74) - 0.5) + 60.0 * (D.y - 0.5) + (ah ? 90.0 * (r1(ivec2(int(id), 5), 75) - 0.5) : 0.0))));
      else if (t == 7) { vec2 a0 = o2.yz, w = o.xy - a0; float L = length(w), t1 = dot(p - a0, w) / (L * L); vec2 n = vec2(-w.y, w.x) / L; if (dot(n, vec2(-0.55, 0.62)) < 0.0) n = -n;
        float dd = dot(p - a0, n), s = t1 * L; float uc = o2.w > 0.999 ? 1.0 : smoothstep(o2.w, o2.w - 0.10, t1);  if (abs(dd) < 24.0 && t1 > -0.1 && t1 < 1.1 && uc > 0.0) {
          if (de) { float sv = pow(max(0.0, 1.0 - pow(abs(2.0 * t1 - 1.0), 2.2)), 0.75), e = 1.45 * sv * (0.72 + 0.56 * gu(vec2(s / 11.0, L), 72)), x = abs(dd + 0.3 * (gu(vec2(s / 26.0, L), 73) - 0.5)) / max(e, 0.01); if (e > 0.12) cz = max(cz, x < 1.0 ? step(1.0 - uc, 1.0 - x) * (0.25 + 0.75 * max(uc - x, 0.0) * (0.45 + 0.55 * sv)) : step(1.0, uc) * 0.12 * smoothstep(2.0, 1.0, x)); }
          else { float tt = clamp(t1, 0.0, 1.0), sv = pow(sin(3.14159 * pow(tt, 0.82)), 0.85), e = o.z * sv * (0.86 + 0.28 * gu(vec2(s / 13.0, L), 72)) * (dr ? 0.7 : 1.0);
            dd += 1.6 * (gu(vec2(s / 34.0, L), 73) - 0.5) ; float e0 = e; if (ah) {
              float yn = dd < 0.0 ? 40.0 : 0.0, qx = p.x + 5.0 * gu(vec2(p.x / 13.0, L + yn), 76), k1 = gu(vec2(qx / 6.3, L + yn), 79), k2 = gu(vec2(qx / 1.9 + 7.0, L + yn), 80), kop = 0.5 * k2 + 2.4 * smoothstep(0.45, 0.62, k1) * (0.5 + 0.5 * k2) + 6.5 * smoothstep(0.76, 0.84, k1) * k2;
              dd += n.y * 1.1 * (gu(vec2(qx / 8.0, L), 81) - 0.5) * smoothstep(0.4, 1.6, e); e = e * (0.80 + 0.1 * k1) + abs(n.y) * kop * smoothstep(0.3, 1.8, e) * (yn > 0.0 ? 0.6 : 1.0); }
            float x = dd / max(e, 0.01), x0 = dd / max(e0, 0.01), di = (1.0 - abs(x)) * e;
            if (e > 0.25 && di > 0.0) { float cutDepth = (x0 > 0.42 ? (1.0 - x0) / 0.58 : (1.0 + x0) / 1.42) - 1.0 + uc, ledge = 0.16 * min(1.0, di / 1.6) * (0.4 + 1.2 * gu(vec2(p.x / 1.7, p.y / 14.0), 82)) - 1.0 + uc; cutDepth = max(cutDepth, ledge); if (cutDepth > 0.0) cz = max(cz, 0.21 + min(0.04, 0.16 * di) + 0.75 * sv * cutDepth); } else if (e > 0.25 && uc > 0.999) cz = max(cz, max(0.21 + 0.16 * di, 0.05 * smoothstep(1.7, 1.0, abs(x))));
            if (ah && sv > 0.0) for (int q = 0; q < 4; q++) { float h1 = r1(ivec2(q, int(L)), 77), h2 = r1(ivec2(q + 9, int(L)), 78), yy = h2 < 0.5 ? 1.0 : -1.0, tk = 0.20 + 0.19 * float(q) + 0.12 * h1; vec2 bs = a0 + w * tk + n * yy * sign(n.y) * o.z * 0.55, k = p - bs; float bo = 8.0 + 9.0 * h2, al2 = k.y * yy / bo;
              if (al2 > 0.0 && al2 < 1.0 && tk < o2.w) { float ge = 1.25 * (1.0 - al2 * al2) * (0.7 + 0.5 * h1), kx = abs(k.x - (h1 - 0.5) * 3.0 * al2 * al2); cz = max(cz, 0.15 * smoothstep(ge, ge * 0.35, kx) * (1.0 - 0.35 * al2)); } } } } }
      else if (t == 5) si = max(si, o.w * pow(smoothstep(o.z, o.z * 0.70, m + min(ah ? 62.0 : 26.0, o.z * 0.42) * (D.x - 0.5) + min(16.0, o.z * 0.12) * (D.y - 0.5)), 2.0)); }
    // ---- FIRE
    if (u > -8.0) u += dt * (u > 0.0 ? 1.0 : 1.0 - soaked); bool sz = u < -15.0;  if (ya < 0.05 && !sz) u = max(u, cu); u = min(u, 12.0); if (!sz && cu >= u - 1e-5 && cr > R && !(cr > 5.0 && R > 0.0 && R < 5.0 && u > 0.1)) R = cr; if (u < -3.0 && u > -15.0) u = -9.0; if (u > 0.0 && max(soaked, 2.0 * ya) > 0.5) R = -1.0; if (R < 0.0) E *= exp(-dt * 4.5); if (u < 0.0 && u > -8.0 && soaked > 0.9) u = -9.0;
    if (!de && al > (uWrite.w < 0.0 ? 0.30 : 0.02) && T > uFire3.w + 0.35 * (D.x - 0.3) && soaked < 0.5 && F < 0.3 && !sz) { if (uWrite.w >= 0.0) R = max(R < 5.0 ? R : 0.0, max(uWrite.w, dis + 0.12)); else if (R <= 0.0 || R > 5.0 || u < 0.1) R = max(R, 10.0 - uWrite.w); u = max(u, 0.0); }
    float Rk = R > 5.0 ? dis - 0.12 + 0.32 * smoothstep(-0.5, 3.5, R - 10.0 + 3.0 * (D.x - 0.5)) : R;
    float lateral = u > 0.0 ? 1.0 : 0.0, ic = ah ? smoothstep(-0.02, 0.10, Rk - dis) : 1.0;
    float od = smoothstep(0.38, 0.66, fbm(p / 52.0 + vec2(0.0, -time * 0.05), 46)), limit = ah ? smoothstep(0.38, 0.12, Rk - dis) : 0.0, on = exp(-u / 0.8);
    float ko = lateral * ic * max(max(0.95 * on, exp(-u / uFire3.z) * (0.12 + 0.70 * od)), limit * od * exp(-u / 14.0)) * (1.0 - soaked) * (R < 0.0 ? 0.0 : 1.0) * (dr ? 0.22 : 1.0); E += (ko - E) * min(1.0, dt * (ko > E ? 12.0 : 6.0 + 20.0 * soaked)); if (!de) KM = max(KM, lateral * ic * smoothstep(0.0, uFire3.x, u));
    // ---- HEAT
    if (de) { top = 0.0; weight = 0.0; for (int k = 0; k < 4; k++) { ivec2 j = clamp(i + (k < 2 ? ivec2(k * 2 - 1, 0) : ivec2(0, k * 2 - 5)) * advance * 5, ivec2(0), last); if (iron(texelFetch(part, j * (2048 / NN), 0).x)) { top += texelFetch(ta, j, 0).x; weight += 1.0; } else if (texelFetch(part, j * (2048 / NN), 0).x > 0.05) { top += 0.10 * max(texelFetch(ta, j, 0).x, T); weight += 0.10; } } }
    T += (weight > 0.0 ? (top / weight - T) : 0.0) * (de ? uIron.z : 0.1);
    T += al * dt * (de ? uIron.x * max(0.0, 1.0 - T / 0.70) : uFire2.z) * (1.0 - 0.8 * soaked); if (!de) T += (0.95 * E - T) * dt * (E > T ? 9.0 : 0.0);
    T -= max(T, 0.0) * dt * ((de ? uIron.y : 0.8) + 3.2 * W); { float hd = -0.42 * so * (de ? 1.15 : 0.7 + 0.45 * D.y); if (T > hd && so > 0.01) T += (hd - T) * min(1.0, dt * uFrost.x * 2.5); } if (so < 0.01) T -= min(T, 0.0) * dt * (0.04 + 1.2 * ya); T = clamp(T, -0.4, 1.15);
    // ---- SMOKE BLACK: RUNS AHEAD AND LICKS UPWARDS
    if (u > -8.0 && u < 0.0) S = max(S, 0.62 * exp(u / uIron.w) * (cr > 5.0 ? smoothstep(0.0, 4.0, cr - 10.0) : ah ? smoothstep(-0.19, 0.02, cr - dis + ls) : 1.0)); if (lateral > 0.0) S = max(S, ah ? 0.95 * smoothstep(-0.17, 0.03, Rk - dis + ls) * smoothstep(-0.2, 0.35, u) : 0.9 * smoothstep(0.0, 0.3, u));
    for (int k = 0; k < 3; k++) { float m = 12.0 + 22.0 * float(k); vec2 q = d + vec2(5.0 * (gu(vec2(p.y / 21.0 - time * 1.4, p.x / 30.0), 35) - 0.5), -m) / SPAN; S += dt * uRain.w * (0.55 - 0.15 * float(k)) * texture(tb, q).w * (texture(tc, q).y > 5.0 ? (k == 0 ? 0.10 : 0.0) : 1.0) * (0.25 + 1.2 * D.y) * (1.0 - S); } S += dt * 0.5 * al * (1.0 - S) * D.y;
    // ---- FROST
    float pull = de ? smoothstep(26.0, 6.0, D2.w * 60.0) * 0.12 + 0.1 * D.y : -0.12 * (1.0 - D.w);
    if (v > -8.0) v += dt * (T < 0.02 ? 1.0 : 0.0); if ((T < -0.02 || v > 0.0) && (uFrost2.z < 0.5 || so > 0.03)) v = max(v, min(cv, 4.0)); if (T < (de ? -0.20 + pull : -0.20 - 0.17 * (1.0 - D.w)) && (uFrost2.z < 0.5 || so > 0.03) || (uFrost2.w > 0.5 && so > 0.22 + 0.40 * (1.0 - D.w) && T < -0.02)) v = max(v, 0.0);  v = min(v, 4.0); if (v < -3.0) v = -9.0; if (T > -0.06 && v < 0.0) v = -9.0;
    float goalNow = v > 0.0 ? smoothstep(0.0, uFrost2.x, v) * (de ? smoothstep(0.01, 0.30, -T) : 0.5 * smoothstep(0.02, 0.14, -T) + 0.5 * smoothstep(0.12, 0.40, -T)) : 0.0; if (T < 0.02) F += (max(goalNow, F) - F) * min(1.0, dt * 12.0);
    float er = min(F, dt * uFrost2.y * (max(T - 0.015, 0.0) * 4.0 + 0.046 * ya * (0.35 + 1.4 * D.y) * (1.0 + 5.0 * (1.0 - F)) * (de ? 2.7 : 1.0))); F -= er; W += er * 0.9; Q += er * 1.5; if (er > 0.0) v = F < 0.05 ? -9.0 : min(v, uFrost2.x * F);
    // ---- RAIN
    if (ya > 0.001) { float h = uRain.x; for (int k = 0; k < 2; k++) { float hh = h * (k == 0 ? 1.0 : 0.55); ivec2 g = ivec2(floor(p / hh)); for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { ivec2 q = g + ivec2(x, y); float t = time / uRain.y + 9.0 * r1(q, 120 + k), n = floor(t), dl = dt / uRain.y; if (t - n >= dl) continue; ivec2 z = q + ivec2(int(n) * 13, int(n) * 7); if (r1(z, 122) > ya) continue;
        float r = (k == 0 ? 1.7 + 2.6 * pow(r1(z, 123), 3.0) : 0.9 + r1(z, 123)); vec2 m = (vec2(q) + r2(z, 124)) * hh; float e = length((p - m) * vec2(1.0, 0.88)); Q += 0.75 * smoothstep(r, r * 0.5, e); W += 0.3 * smoothstep(r * 2.1, r, e); } } W += dt * uRain.z * ya * (0.35 + 1.1 * D.y); }
    { int e = gu(vec2(p.x / 5.0, p.y / 9.0), 130) > 0.62 ? 1 : gu(vec2(p.x / 5.0, p.y / 9.0), 130) < 0.38 ? -1 : 0; ivec2 y = clamp(i + ivec2(e, 1), ivec2(0), last); float qy = texelFetch(tc, y, 0).w, keep = 0.5 + 0.55 * D.x, m0 = 0.9 * smoothstep(keep, keep + 0.6, Q), m1 = 0.9 * smoothstep(keep, keep + 0.6, qy); Q += (qy * m1 - Q * m0) * uRust.w; }
    W += min(Q, 1.0) * dt * (de ? 0.5 : 1.3); Q -= Q * dt * ((ah ? 0.35 : 0.15) + 14.0 * max(T, 0.0)); W -= W * dt * (0.015 + 9.0 * max(T, 0.0)); if (F > 0.3) Q *= 1.0 - dt * 3.0; W = clamp(W, 0.0, 1.0); Q = clamp(Q, 0.0, 1.6);
    // ---- CORROSION: STARTS AT THE RIVETS, RUNS DOWN
    if (de) P += dt * uRust.x * W * (smoothstep(0.38, 0.72, D.y) + 4.0 * smoothstep(13.0, 5.0, D2.w * 60.0) * (0.4 + 0.8 * D.y)) * (1.0 - P) * (F > 0.2 ? 0.0 : 1.0);
    { float s = uRust.y * dt, px = texture(tb, d + vec2(0.0, s / SPAN)).x; if (!de) P = max(P, (px - s / uRust.z * (1.6 - D.z)) * step(0.06, W) * step(0.05, D.z)); }
    // ---- WRITING
    if (yz > 0.0) { W *= 1.0 - yz; Q *= 1.0 - yz; F *= 1.0 - yz; if (!de) { Y = max(Y, yz); E = max(E, yz); } T = max(T, 0.85 * yz * (de ? 0.6 : 1.0)); } if (yk > 0.0) { float g = min(1.0, dt * 9.0 * yk); W -= W * g; Q -= Q * g; F -= F * g; if (!de) S = max(S, 0.55 * yk * yk * (0.4 + D.x)); }
    if (Y > 0.02 && E < Y) E = max(E, Y * (texelFetch(tb, i, 0).w) * exp(-dt / uWrite.x));
    // ---- YEARS: THE WOOD TURNS GREY AND SPLITS, THE LEATHER DRIES, MOSS FOLLOWS
    if (mossAt > 0.0) { g4.x = min(1.0, g4.x + dt * uAge.x * mossAt); W -= W * dt * 2.4 * mossAt; Q -= Q * dt * 3.0 * mossAt; F -= F * dt * 2.0 * mossAt; if (de) P += dt * 0.35 * mossAt * D.y * (1.0 - P); else P -= P * dt * 0.35 * mossAt; } g4.y = min(1.0, g4.y + dt * uAge.y * smoothstep(0.35, 0.8, g4.x) * step(0.001, g4.x) * (mossAt > 0.0 ? 1.0 : 0.05) * max(step(g4.z, 0.02), step(g4.w, 0.25)));
    g4.y -= g4.y * min(1.0, dt * 7.0 * smoothstep(0.10, 0.30, max(T, E))); g4.y *= 1.0 - yz; g4.w -= g4.w * dt * (1.1 * mossAt + 5.0 * smoothstep(0.2, 0.5, E) + 0.02 * W); if (cz > g4.z) { g4.z = cz; g4.w = 1.0; g4.y = 0.0; W *= 0.9; F *= cz > 0.15 ? 0.0 : 0.6; if (de && cz > 0.15) P *= 0.25; }
    // ---- WIPING

    if (u < -15.0) { if (rest > 0.5 && u > -19.0) u = -9.0; else { float k = exp(-dt * 11.0); T *= k; KM *= k; W *= k; S *= k; P *= k; F *= k; Y *= k; E *= k; Q *= k; g4 *= k; v = -9.0; R = 0.0; u = min(u + dt, -18.0); } }
    if (si > 0.0) { float k = 1.0 - si; T *= k; KM *= k; W *= k; S *= k; P *= k; F *= k; Y *= k; E *= k; Q *= k; g4 *= k; if (si > 0.004) { u = -20.0; v = -9.0; R = 0.0; } }
    A = vec4(T, clamp(KM, 0.0, 1.0), W, clamp(S, 0.0, 1.0)); B = vec4(clamp(P, 0.0, 1.0), clamp(F, 0.0, 1.0), clamp(Y, 0.0, 1.0), clamp(E, 0.0, 1.0)); C = vec4(u, R, v, Q); G4 = clamp(g4, 0.0, 1.0);
  }`;

const steps = () => { const profile = (s, a, b, y) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error('state.js STEP: ' + a); return [s.slice(0, i) + y + s.slice(j), s.slice(i, j)]; };
  const begin = STEP.indexOf('    // ---- NEIGHBOURS'), FOUR = 'layout(location = 0) out vec4 A; layout(location = 1) out vec4 B; layout(location = 2) out vec4 C; layout(location = 3) out vec4 G4;', on = STEP.slice(0, begin).replace(FOUR, 'out vec4 o; vec4 A, B, C, G4;'), border0 = STEP.slice(begin, STEP.indexOf('    for (int y = -3', begin));
  let [t, neighbour] = profile(STEP, '    for (int y = -3', '    float warm0 = ', '    { vec4 k = texelFetch(neighbourMap, i, 0); cu = k.x; cr = k.y; cv = k.z; top = k.w; weight = k.w > -50.0 ? 1.0 : 0.0; }\n'), source, smokeNow, od;
  [t, source] = profile(t, '    float al = 0.0', '    // ---- FIRE', '    vec4 e0 = texelFetch(event0, i, 0), e1 = texelFetch(event1, i, 0); float al = e0.x, so = e0.y, ya = e0.z, yz = e0.w, rest = step(1.5, e1.x), yk = e1.x - 2.0 * rest, si = e1.y; mossAt = e1.z; cz = e1.w;\n');
  [t, od] = profile(t, 'smoothstep(0.38, 0.66, fbm(', ', limit =', 'dm.w');
  [t, smokeNow] = profile(t, 'for (int k = 0; k < 3; k++) { float m = 12.0', ' S += dt * 0.5 * al', 'S += dm.x * (1.0 - S); S += dm.y * (1.0 - S); S += dm.z * (1.0 - S);');
  const cd = smokeNow.replace('S += dt *', 'cd[k] = dt *').replace(' * (1.0 - S); }', '; }'); if (!/cd\[k\]/.test(cd) || /1\.0 - S/.test(cd)) throw new Error('state.js STEP: smokeNow');
  return { mainKey: t.replace('uniform sampler2D ta, tb, tc, td, part,', 'uniform sampler2D neighbourMap, sootMap, event0, event1, ta, tb, tc, td, part,').replace('    // ---- NEIGHBOURS', '    vec4 dm = texelFetch(sootMap, i, 0);\n    // ---- NEIGHBOURS'), neighbour: on + border0 + neighbour + '    o = vec4(cu, cr, cv, weight > 0.0 ? top / weight : -99.0); }', smokeNow: `${on}    vec3 cd = vec3(0.0); ${cd}\n    o = vec4(cd, ${od}); }`,
    event: [0, 1].map((k) => `${on}${source}    o = ${k ? 'vec4(yk + 2.0 * rest, si, mossAt, cz)' : 'vec4(al, so, ya, yz)'}; }`) }; };

const KIND = { fire: 1, frost: 2, rain: 3, write: 4, wipe: 5, age: 6, cut: 7 }, STRIDES = [1, 2, 5, 1, 3, 1, 2, 5];
// event(kind, x, y, radius, power), then advance(dt). Kinds: fire, frost, rain, age, write, wipe. A sword cut is one call: event('cut', x0, y0, x1, y1, power)
export class State {
  constructor(THREE, renderer, looksNow, ek = {}) {
    Object.assign(this, { THREE, renderer, looksNow, tuning, time: 0, events: [], before: {}, thenNow: [] }); const len = ek.len ?? N, V4 = () => new THREE.Vector4();
    this.run = fullscreen(THREE, renderer); this.part = partMap(THREE, renderer);
    const db = ek.pattern ?? 2048, hd = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(db, db, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })); [this.patternA, this.patternB, this.patternC] = hd.map((h) => h.texture); this.patterns = { hd, matNow: [0, 1].map((k) => shade(THREE, `#define WHO ${k}\n${keepLoops(PATTERN)}`, { one: { value: 1 }, part: { value: this.part }, rivet: { value: rivetsAt.map((q) => new THREE.Vector2(...q)) } })).concat(shade(THREE, keepLoops(PATTERN2), { one: { value: 1 }, part: { value: this.part }, patternA: { value: this.patternA } })) };
    this.goal = [0, 1].map(() => { const t = new THREE.WebGLRenderTarget(len, len, { count: 4, type: THREE.FloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); t.textures[2].minFilter = t.textures[2].magFilter = THREE.NearestFilter; return t; }); this.k = 0;
    this.u = { ta: { value: null }, tb: { value: null }, tc: { value: null }, td: { value: null } };
    const U = this.uniformSet = { ta: { value: null }, tb: { value: null }, tc: { value: null }, td: { value: null }, part: { value: this.part }, patternA: { value: this.patternA }, patternB: { value: this.patternB }, dt: { value: 0 }, time: { value: 0 }, advance: { value: 1 }, countNow: { value: 0 }, oa: { value: Array.from({ length: 24 }, V4) }, ob: { value: Array.from({ length: 24 }, V4) } }; for (const k of ['uFire', 'uFire2', 'uFire3', 'uIron', 'uFrost', 'uFrost2', 'uRain', 'uRust', 'uWrite', 'uAge']) U[k] = { value: V4() };
    { const A = steps(), g = (k) => shade(THREE, k.replaceAll('NN', len), U), h = () => new THREE.WebGLRenderTarget(len, len, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.mat = g(A.mainKey); this.on = { neighbourMap: [g(A.neighbour), h()], sootMap: [g(A.smokeNow), h()], event0: [g(A.event[0]), h()], event1: [g(A.event[1]), h()] }; for (const k in this.on) U[k] = { value: this.on[k][1].texture }; } this.reset(); if (!ek.thenNow) this.desenCiz(coal.build(THREE, renderer, this));
  }
  desenCiz(km) { const { hd, matNow } = this.patterns; Object.assign(matNow[1].uniforms, km); matNow.forEach((m, i) => { this.run(m, hd[i]); m.dispose(); }); this.patterns = null; }

  async ready() { const km = coal.buildAsync(this.THREE, this.renderer, this); await warmUp(this.THREE, this.renderer, [...this.patterns.matNow, this.mat, ...Object.values(this.on).map((k) => k[0])]); this.desenCiz(await km); }
  get a() { return this.goal[this.k].textures[0]; } get b() { return this.goal[this.k].textures[1]; } get ic() { return this.goal[this.k].textures[2]; } get c() { return this.goal[this.k].textures[3]; }
  reset() { const T = this.THREE, m = shade(T, 'layout(location = 0) out vec4 A; layout(location = 1) out vec4 B; layout(location = 2) out vec4 C; layout(location = 3) out vec4 G; void main(){ A = vec4(0.0); B = vec4(0.0); C = vec4(-9.0, 0.0, -9.0, 0.0); G = vec4(0.0); }', {}); for (const h of this.goal) this.run(m, h); m.dispose(); this.time = 0; this.frame = 0; this.rainfall = 0; this.rainTarget = 0; this.ilerle = 0; this.events = []; this.before = {}; this.bind(); }
  bind() { this.u.ta.value = this.a; this.u.tb.value = this.b; this.u.tc.value = this.ic; this.u.td.value = this.c; for (const f of this.thenNow) f(this); }

  event(kind, x, y, radius_mm, power = 1, ek = {}) { if (kind === 'cut') { ek = { x0: x, y0: y }; x = radius_mm; y = power; power = typeof arguments[5] === 'number' ? arguments[5] : 1; ek.k = arguments[6] ?? 1; radius_mm = this.tuning.cut.wide; }
    if (kind === 'rain') this.rainTarget = Math.max(this.rainTarget, power);
    if (!KIND[kind] && (kind === 'age' || kind === 'cut')) return; if (!KIND[kind]) throw new Error('unknown event: ' + kind); let x0 = x, y0 = y; const o = this.before[kind];
    if (ek.x0 != null) { x0 = ek.x0; y0 = ek.y0; } else if (!ek.fresh && o && this.frame - o.frame <= 1 && KIND[kind] > 3) { x0 = o.x; y0 = o.y; }
    this.before[kind] = { x, y, frame: this.frame }; if (this.events.length < 24) this.events.push([x, y, kind === 'frost' ? Math.min(radius_mm * this.tuning.frost.halfWidth, Math.max(radius_mm, this.tuning.frost.most)) : radius_mm, power * (1 + (kind === 'frost' ? 0.8 * Math.max(0, 1 - radius_mm / 60) : 'fresh' in ek && kind === 'age' ? 2.6 * Math.max(0, 1 - radius_mm / 70) : 'fresh' in ek && kind === 'rain' ? 2.5 * Math.max(0, 1 - radius_mm / 40) : 'fresh' in ek && kind === 'fire' && ek.reach < 90 ? 1.5 * Math.max(0, 1 - radius_mm / 40) : 0)) , KIND[kind], x0, y0, kind === 'fire' && ek.reach != null ? ('fresh' in ek && ek.reach < 90 ? -Math.max(1.5, ek.reach) : Math.min(1, 0.28 + ek.reach / this.tuning.fire.reach)) : kind === 'cut' ? ek.k : 'fresh' in ek && (kind === 'frost' || kind === 'age') ? 0 : 1]);
  }
  advance(dt) {
    const y = this.tuning, U = this.uniformSet, n = y.sub, t = dt / n;
    U.uFire.value.set(y.fire.across, y.fire.up, y.fire.upward, y.fire.hide); U.uFire2.value.set(y.fire.ragged, y.fire.gapCost, y.fire.heating, y.fire.reach); U.uFire3.value.set(y.fire.char_s, y.fire.glow_mm, y.fire.glow_s, y.fire.ignite); U.uIron.value.set(y.iron.heating, y.iron.cooling, y.iron.conduct, y.soot.ahead_s);
    U.uFrost.value.set(y.frost.chill, y.frost.fine, y.frost.needle, y.frost.iron); { const b = this.events.filter((o) => o[4] === KIND.frost && o[3] > 0); if (b.length) { this.handFrost = b.every((o) => o[7] < 0.5) ? 1 : 0; this.smallFrost = this.handFrost && b.every((o) => o[2] < 60 * y.frost.halfWidth) ? 1 : 0; } } U.uFrost2.value.set(y.frost.fill_s * (this.smallFrost ? 0.5 : 1), y.frost.melting, this.smallFrost ?? 0, this.handFrost ?? 0);  U.uRain.value.set(y.rain.drop_mm, y.rain.every_s, y.rain.wetting, y.soot.upward); U.uRust.value.set(y.rust.speed, y.rust.streak, y.rust.len, y.rain.flow); U.uWrite.value.set(y.write.ember_s, y.write.dry_mm, this.ilerle, ((m) => (m.some((x) => x > 0) ? Math.max(...m) : m.length ? Math.min(...m) : 0))(this.events.filter((o) => o[4] === KIND.fire && o[3] > 0).map((o) => o[7]))); U.uAge.value.set(y.age.speed, y.age.moss, 0, 0);
    if (this.events.some((o) => o[4] === KIND.fire)) this.ilerle = 0; else this.ilerle = Math.min(y.fire.ilerle_en, this.ilerle + y.fire.ilerle * dt);
    this.events.forEach((o, i) => { U.oa.value[i].set(o[0], o[1], o[2], o[3]); U.ob.value[i].set(o[4], o[5], o[6], o[7]); }); U.countNow.value = this.events.length; U.dt.value = t;
    for (let i = 0; i < n; i++) { U.ta.value = this.a; U.tb.value = this.b; U.tc.value = this.ic; U.td.value = this.c; U.advance.value = STRIDES[i % 8]; U.time.value = this.time + i * t; if (!i) { this.run(...this.on.event0); this.run(...this.on.event1); } this.run(...this.on.neighbourMap); this.run(...this.on.sootMap); this.run(this.mat, this.goal[1 - this.k]); this.k = 1 - this.k; }
    this.time += dt; this.frame++; this.events = []; this.rainfall += (this.rainTarget - this.rainfall) * Math.min(1, dt * (this.rainTarget > this.rainfall ? 1.4 : 0.16)); this.rainTarget = 0; this.bind();
  }
}
