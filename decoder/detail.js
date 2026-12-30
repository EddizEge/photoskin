// Fine detail that never ends, for three.js (r151 or newer, WebGLRenderer): one small picture per material, laid on the object by position in
// mm, three shifted pieces at a time, so it neither repeats nor stretches. unwrap.py writes it next to the maps (maps.json, detail_*.webp).
//
//   import { loadDetail } from './detail.js';
//   apply(THREE, model, maps, { detail: await loadDetail(THREE, 'maps/maps.json') });
//
// The maps carry everything down to a certain size; red in the roughness map says to which, blue how strong the finer band is there.
// Costs one texture per material and 6 reads per pixel on a flat face (up to 18 where three sides meet), nothing where it is too far to see.

export const DETAIL_GLSL = /* glsl */`
uniform sampler2D detailMap; uniform vec4 detailU; uniform vec2 detailV; uniform float detailOn;
varying highp vec3 vDetailP; varying vec3 vDetailN; varying vec3 vDetailG;
highp vec2 detailHash(ivec2 c) {
  highp uvec2 q = uint(c.x) * 0x9e3779b1u + uint(c.y) * 0x85ebca77u + uvec2(1u, 2u) * 0x3c6ef372u;
  q = (q ^ (q >> 15u)) * 0x2c1b3c6du; q = (q ^ (q >> 12u)) * 0x297a2d39u;
  return vec2((q ^ (q >> 15u)) >> 8u) / 16777216.;
}
vec3 detailPiece(ivec2 c, highp vec2 p, highp vec2 dx, highp vec2 dy, float lod) {
  highp vec2 q = p + detailHash(c); return textureGrad(detailMap, q, dx, dy).rgb - textureLod(detailMap, q, lod).rgb;
}
vec3 detailSide(highp vec2 p, highp vec2 dx, highp vec2 dy, float lod) {
  highp vec2 q = vec2(p.x - p.y * .57735027, p.y * 1.1547005) / .42, f = fract(q); ivec2 i = ivec2(floor(q)); bool up = f.x + f.y < 1.; ivec2 o = up ? ivec2(0) : ivec2(1);
  vec3 w = up ? vec3(1. - f.x - f.y, f.x, f.y) : vec3(f.x + f.y - 1., 1. - f.x, 1. - f.y); w *= w; w *= w; w *= w; w /= length(w);
  return w.x * detailPiece(i + o, p, dx, dy, lod) + w.y * detailPiece(i + ivec2(1 - o.x, o.y), p, dx, dy, lod) + w.z * detailPiece(i + ivec2(o.x, 1 - o.y), p, dx, dy, lod);
}
// log colour finer than the cut; own = red and blue of the roughness map
vec3 detail(vec2 own) {
  highp vec3 P = vDetailP / detailU.x, Px = dFdx(P), Py = dFdy(P); highp float n = float(textureSize(detailMap, 0).x), cut = own.x * own.x * detailU.z;
  float lod = log2(max(2. * cut / detailU.x * n, 1.)), far = .5 * log2(max(max(dot(Px, Px), dot(Py, Py)) * n * n, 1e-9)), near = 1. - smoothstep(-1.5, 0., far - lod);
  if (near <= 0. || own.y <= 0.) return vec3(0.);
  vec3 w = pow(abs(normalize(vDetailN)), vec3(6.)), sum = vec3(0.); w /= w.x + w.y + w.z; w *= step(.06, w); w /= length(w);
  for (int k = 0; k < 3; k++) if (w[k] > 0.) {
    int i = (k + 1) % 3, j = (k + 2) % 3; vec2 g = vec2(vDetailG[i], vDetailG[j]); float r = length(g); g = r > .3 ? g / r : vec2(1., 0.);
    mat2 m = mat2(detailV.x, detailV.y, -detailV.y, detailV.x) * mat2(g.x, -g.y, g.y, g.x);
    sum += w[k] * detailSide(m * vec2(P[i], P[j]) + vec2(.37, .61) * float(k), m * vec2(Px[i], Px[j]), m * vec2(Py[i], Py[j]), lod);
  }
  return sum * 2. * detailU.y * own.y * 2. * near * detailOn;
}`;

/** Reads maps.json (or takes its content) and the pictures. -> give it to apply() as { detail } */
export async function loadDetail(THREE, maps, { base = typeof maps === 'string' ? maps.replace(/[^/]*$/, '') : '', files = {}, strength = 1, relief = 1 } = {}) {
  const all = typeof maps === 'string' ? await (await fetch(maps)).json() : maps, T = all.detail; if (!T) throw new Error('detail: maps.json has no "detail"; run unwrap.py with close-ups (generate.py --swatches)');
  const on = { value: strength }, tex = new Map(await Promise.all(T.tiles.map(async (t) => {
    const x = await new THREE.TextureLoader().loadAsync(files[t.file] ?? base + t.file); x.flipY = false; x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = THREE.NoColorSpace; x.anisotropy = 8; x.generateMipmaps = true; x.minFilter = THREE.LinearMipmapLinearFilter; return [t.part, x];
  })));
  return {
    table: T, strength: on,
    /** Attributes for the shader: place, direction and grain of every vertex. faces: number of the atlas piece of every triangle. */
    lay(mesh, faces) {
      const g = mesh.geometry, P = g.attributes.rest_p, U = g.attributes.uv1, G = new Float32Array(3 * P.count);
      for (let t = 0; t < P.count; t += 3) {
        const a = ((T.grain[faces ? faces[t / 3] : 0] ?? 0) * Math.PI) / 180, u = [1, 2].map((k) => [U.getX(t + k) - U.getX(t), U.getY(t + k) - U.getY(t)]), e = [1, 2].map((k) => [P.getX(t + k) - P.getX(t), P.getY(t + k) - P.getY(t), P.getZ(t + k) - P.getZ(t)]);
        const det = u[0][0] * u[1][1] - u[0][1] * u[1][0]; if (Math.abs(det) < 1e-14) continue;
        const p = (Math.cos(a) * u[1][1] - Math.sin(a) * u[1][0]) / det, q = (-Math.cos(a) * u[0][1] + Math.sin(a) * u[0][0]) / det, d = [0, 1, 2].map((k) => p * e[0][k] + q * e[1][k]), l = Math.hypot(...d) || 1;
        for (let k = 0; k < 9; k++) G[3 * t + k] = d[k % 3] / l;
      }
      g.setAttribute('rest_g', new g.attributes.rest_p.constructor(G, 3));
    },
    dress(m, part, unit = 1000) {
      const t = T.tiles.find((q) => q.part === part); if (!t) return;
      const before = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m), a = ((t.axis ?? 0) * Math.PI) / 180;
      m.userData.detail = { tile: t, texture: tex.get(part) };
      m.customProgramCacheKey = () => `detail ${t.axis === null} ${!!m.roughnessMap} ${key?.() ?? ''}`;
      m.onBeforeCompile = (s, r) => {
        before?.call(m, s, r);
        Object.assign(s.uniforms, { detailMap: { value: tex.get(part) }, detailU: { value: new THREE.Vector4(t.mm, t.span, T.cut_mm, (relief * t.deep_mm) / unit) }, detailV: { value: new THREE.Vector2(Math.cos(a), Math.sin(a)) }, detailOn: on });
        s.vertexShader = s.vertexShader.replace('void main() {', 'attribute vec3 rest_p, rest_n, rest_g; varying highp vec3 vDetailP; varying vec3 vDetailN; varying vec3 vDetailG;\nvoid main() {\n  vDetailP = rest_p; vDetailN = rest_n; vDetailG = ' + (t.axis === null ? 'vec3(0.)' : 'rest_g') + ';');
        s.fragmentShader = s.fragmentShader.replace('void main() {', `${DETAIL_GLSL}\nvoid main() {`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  vec3 fineLog = detail(${m.roughnessMap ? 'texelRoughness.rb' : 'vec2(.5)'}); float fine = dot(fineLog, vec3(.2126, .7152, .0722)); diffuseColor.rgb = min(diffuseColor.rgb * exp(fineLog), max(diffuseColor.rgb, .9)); roughnessFactor = clamp(roughnessFactor * (1. - .12 * fine), .05, 1.);`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, normal), b = cross(normal, sx); float d = dot(sx, a) * faceDirection, h = fine * detailU.w; normal = normalize(abs(d) * normal - sign(d) * (dFdx(h) * a + dFdy(h) * b)); }`);
      };
    },
  };
}
