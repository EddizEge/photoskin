// A small sample (from scripts/endless.py) -> a surface that never repeats, drawn in the pixel shader. No dependencies.
// Heitz and Neyret 2018, Deliot and Heitz 2019. GLSL below, the same in endless.wgsl. 3 reads of the sample + 3 of a small table per pixel.
//
//   import { loadEndless, applyEndless } from './endless.js';
//   applyEndless(THREE, material, await loadEndless('peel.json'), { repeat: [6, 6] });   // 6 sample widths over the uv square

const lin = Float64Array.from({ length: 256 }, (_, i) => (i > 0.04045 * 255 ? ((i / 255 + 0.055) / 1.055) ** 2.4 : i / 255 / 12.92));

/** Read peel.json and its picture. `picture` replaces the file named in the json (any url, also a data url). */
export async function loadEndless(table, picture) {
  const t = typeof table === 'string' ? await (await fetch(table)).json() : table;
  const from = picture ?? (typeof table === 'string' ? new URL(t.image, new URL(table, location.href)).href : t.image);
  const im = await new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error(`cannot load ${from.slice(0, 80)}`)); i.src = from; });
  const c = document.createElement('canvas'); c.width = c.height = t.size;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0, t.size, t.size);
  return prepareEndless(t, cx.getImageData(0, 0, t.size, t.size).data);
}

/** Table and RGBA bytes -> { size, gauss (RGBA8, repeat, mipmaps), lut (RGBA float, 65 x levels, clamp, linear), uniforms (24 floats) } */
export function prepareEndless(t, rgba) {
  const n = t.size, R = t.reach, K = t.lut[0].length, V = t.basis, gauss = new Uint8Array(n * n * 4).fill(255), levels = Math.floor(Math.log2(n)) + 1;
  let field = [0, 1, 2].map(() => new Float32Array(n * n));
  for (let i = 0; i < n * n; i++) {
    const p = [0, 1, 2].map((k) => lin[rgba[4 * i + k]] - t.mean[k]);
    for (let c = 0; c < 3; c++) {
      const v = p[0] * V[0][c] + p[1] * V[1][c] + p[2] * V[2][c], L = t.lut[c];
      let a = 0, b = K - 1; while (b - a > 1) { const m = (a + b) >> 1; if (L[m] <= v) a = m; else b = m; }
      const g = ((a + Math.min(1, Math.max(0, (v - L[a]) / Math.max(L[b] - L[a], 1e-9)))) / (K - 1)) * 2 * R - R;
      field[c][i] = g; gauss[4 * i + c] = Math.round((g / (2 * R) + 0.5) * 255);
    }
  }
  // Seen from far away the sample's mip levels lose spread. Each row of the table therefore holds the mean colour over what was lost:
  // the distance looks like the averaged surface instead of drifting in colour.
  const lut = new Float32Array(K * levels * 4).fill(1), z = Array.from({ length: 41 }, (_, i) => (i - 20) / 5), w = z.map((v) => Math.exp((-v * v) / 2)), sum = w.reduce((a, b) => a + b);
  for (let l = 0, m = n; l < levels; l++) {
    for (let c = 0; c < 3; c++) {
      let a = 0, b = 0; for (const v of field[c]) { a += v; b += v * v; }
      const lost = l ? Math.sqrt(Math.max(0, 1 - b / field[c].length + (a / field[c].length) ** 2)) : 0;
      for (let i = 0; i < K; i++) lut[4 * (l * K + i) + c] = lost ? z.reduce((s, v, j) => { const x = Math.min(K - 1.001, Math.max(0, i + (v * lost * (K - 1)) / (2 * R))), f = Math.floor(x); return s + w[j] * (t.lut[c][f] * (1 - x + f) + t.lut[c][f + 1] * (x - f)); }, 0) / sum : t.lut[c][i];
    }
    const h = Math.max(1, m >> 1);
    field = field.map((F) => { const o = new Float32Array(h * h); for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) o[y * h + x] = (F[2 * y * m + 2 * x] + F[2 * y * m + Math.min(m - 1, 2 * x + 1)] + F[Math.min(m - 1, 2 * y + 1) * m + 2 * x] + F[Math.min(m - 1, 2 * y + 1) * m + Math.min(m - 1, 2 * x + 1)]) / 4; return o; });
    m = h;
  }
  const a = (t.axis * Math.PI) / 180, col = (i) => [V[0][i], V[1][i], V[2][i]];
  const uniforms = Float32Array.from([...t.mean, 1 / t.hex, ...col(0), t.sharp, ...col(1), n, ...col(2), 1, Math.cos(a), Math.sin(a), +(t.shift === 'along'), +t.rotate, K, levels, R, 0]);
  return { size: n, gauss, lut, lutSize: [K, levels], uniforms, table: t };
}

/** GLSL ES 3.0: vec3 endless(vec2 p) -> linear sRGB. p counts sample widths, y down. endlessU[3].w = anisotropy of the sampler. */
export const ENDLESS_GLSL = /* glsl */`
uniform highp sampler2D endlessMap; uniform highp sampler2D endlessLut; uniform highp vec4 endlessU[6];
highp float endlessHash(ivec2 c, uint seed) {
  highp uint q = uint(c.x) * 0x9e3779b1u + uint(c.y) * 0x85ebca77u + seed * 0x3c6ef372u;
  q = (q ^ (q >> 15u)) * 0x2c1b3c6du; q = (q ^ (q >> 12u)) * 0x297a2d39u;
  return float((q ^ (q >> 15u)) >> 8u) / 16777216.;
}
highp vec3 endlessPiece(ivec2 c, highp vec2 p, highp vec2 dx, highp vec2 dy) {
  highp float r = endlessHash(c, 1u);
  if (endlessU[4].z > .5) return textureGrad(endlessMap, p + r * endlessU[4].xy, dx, dy).rgb;
  highp vec2 s = vec2(r, endlessHash(c, 2u));
  if (endlessU[4].w > .5) {
    highp float a = endlessHash(c + ivec2(7919, 0), 1u) * 6.2831853; highp mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
    p = m * (p - vec2(float(c.x) + float(c.y) * .5, float(c.y) * .8660254) / endlessU[0].w); dx = m * dx; dy = m * dy;
  }
  return textureGrad(endlessMap, p + s, dx, dy).rgb;
}
highp vec3 endless(highp vec2 p) {
  highp vec2 dx = dFdx(p), dy = dFdy(p), q = vec2(p.x - p.y * .57735027, p.y * 1.1547005) * endlessU[0].w, f = fract(q);
  ivec2 i = ivec2(floor(q)); bool up = f.x + f.y < 1.; ivec2 o = up ? ivec2(0) : ivec2(1);
  highp vec3 w = pow(up ? vec3(1. - f.x - f.y, f.x, f.y) : vec3(f.x + f.y - 1., 1. - f.x, 1. - f.y), vec3(endlessU[1].w));
  highp vec3 g = w.x * endlessPiece(i + o, p, dx, dy) + w.y * endlessPiece(i + ivec2(1 - o.x, o.y), p, dx, dy) + w.z * endlessPiece(i + ivec2(o.x, 1 - o.y), p, dx, dy);
  g = (g - .5 * (w.x + w.y + w.z)) / length(w) + .5;
  highp float n = endlessU[2].w, a = dot(dx, dx) * n * n, b = dot(dy, dy) * n * n, far = max(max(a, b), 1.), near = max(min(a, b), far / (endlessU[3].w * endlessU[3].w));
  highp float K = endlessU[5].x, row = (clamp(.25 * log2(far * max(near, 1.)), 0., endlessU[5].y - 1.) + .5) / endlessU[5].y;
  g = (clamp(g, 0., 1.) * (K - 1.) + .5) / K;
  highp vec3 c = endlessU[0].xyz + textureLod(endlessLut, vec2(g.x, row), 0.).r * endlessU[1].xyz + textureLod(endlessLut, vec2(g.y, row), 0.).g * endlessU[2].xyz + textureLod(endlessLut, vec2(g.z, row), 0.).b * endlessU[3].xyz;
  return clamp(c, 0., 1.);
}`;

/** three.js, WebGLRenderer: colours a built-in material (Standard, Physical, Lambert, Phong, Basic). Replaces its `map`; needs a uv attribute.
 *  repeat = sample widths across the uv square, offset = where to start, e.g. another one for every board. Returns the material. */
export function applyEndless(THREE, material, e, { repeat = [4, 4], offset = [0, 0], anisotropy = 4 } = {}) {
  if (!e.map) {
    e.map = new THREE.DataTexture(e.gauss, e.size, e.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    Object.assign(e.map, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy, needsUpdate: true });
    e.lutMap = new THREE.DataTexture(Uint16Array.from(e.lut, THREE.DataUtils.toHalfFloat), ...e.lutSize, THREE.RGBAFormat, THREE.HalfFloatType);
    Object.assign(e.lutMap, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, needsUpdate: true });
    e.aniso = anisotropy;
  }
  const u = Array.from({ length: 6 }, (_, i) => new THREE.Vector4().fromArray(e.uniforms, 4 * i));
  material.map = null;
  material.onBeforeCompile = (s, renderer) => {
    u[3].w = Math.min(e.aniso, renderer.capabilities.getMaxAnisotropy());
    Object.assign(s.uniforms, { endlessMap: { value: e.map }, endlessLut: { value: e.lutMap }, endlessU: { value: u }, endlessAt: { value: new THREE.Vector4(...repeat, ...offset) } });
    s.vertexShader = `uniform vec4 endlessAt; varying highp vec2 vEndless;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEndless = vec2(uv.x, 1. - uv.y) * endlessAt.xy + endlessAt.zw;')}`;
    s.fragmentShader = `varying highp vec2 vEndless;\n${s.fragmentShader.replace('void main() {', `${ENDLESS_GLSL}\nvoid main() {`).replace('#include <map_fragment>', 'diffuseColor.rgb *= endless(vEndless);')}`;
  };
  material.customProgramCacheKey = () => 'endless';
  material.needsUpdate = true;
  return material;
}
