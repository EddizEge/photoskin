// Thin layers (scripts/layers.py) over a measured surface, changed while the page runs. No imports: pass your own THREE.
//
//   import { loadLayers } from './layers.js';
//   const skin = await apply(THREE, model, maps, { layers: await loadLayers(THREE, 'layers/layers.json') });   // apply() of three-capture.js
//   skin.set('paint', { amount: 0.6, color: '#4f7f9e', gloss: 0.4 });   amount 0..1: the coat comes off place by place
//   skin.set('wear', { amount: 0.5 });  skin.set('grime', { amount: 0.8 });
//   skin.brush(renderer, hit.point, 0.03, { from: lastPoint });  skin.brush(renderer, hit.point, 0.03, { dirt: true });  skin.brush.clear(renderer);
//
// Six grey pictures go into two textures: A = paint order, paint light and dark, grime; B = wear order, wear light and dark, wear hue.

/** GLSL, plain functions of values that were read before. The same in layers.wgsl.
 *  U: 0 paint amount, gloss, thickness, grain | 1 paint colour | 2 wear amount, relief, never, edge | 3 grime amount | 4 how fast grime covers | 5 colour of the dirt | 8.. 15 wear colours | 16.. 23 their cast */
export const LAYERS_GLSL = /* glsl */`
uniform vec4 layerU[24];
float layerStep(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
// a, b: the two layer textures; hand: r scraped, g dirt put on by hand; h: height of the first look. -> how much paint, wear, grime is here
vec3 layerWeights(vec3 a, vec3 b, vec2 hand, float h) {
  float e = layerU[2].w, never = layerU[2].z, p = layerU[0].x, v = layerU[2].x, g = layerU[3].x;
  float grain = layerU[0].w * (h - .5); // half way, borders follow the grain of the material; at 0 and 1 nothing is added
  float paint = layerStep((p * (never + e) - a.r - 1.3 * hand.r + grain * min(1., 6. * p * (1. - p) + 7. * hand.r * (1. - hand.r))) / e);
  float wear = layerStep((v * (1. + e) - b.r - grain * min(1., 6. * v * (1. - v))) / e);
  float grime = a.b * layerStep((g * (1. + e) - 1. + a.b) / e) + max(g - 1., 0.) * (.5 * a.b + .1 + .6 * max(.5 - h, 0.)); // above 1 a thin film joins in, thickest in the grain
  return vec3(paint, wear, max(grime * (1. - .9 * hand.r), hand.g * (.42 - .5 * (h - .5))));
}
vec3 layerTable(int at, float x) { x = clamp(x, 0., 1.) * 7.; int i = min(int(x), 6); return mix(layerU[at + i].rgb, layerU[at + i + 1].rgb, x - float(i)); }
// c: linear colour of the first look
vec3 layerColor(vec3 c, vec3 a, vec3 b, vec3 w) {
  c = mix(c, max(layerTable(8, b.g) + (b.b * 2. - 1.) * layerTable(16, b.g), 0.), w.y);
  c = mix(c, layerU[1].rgb * 2. * a.g * a.g, w.x);
  vec3 through = exp(-w.z * layerU[4].rgb);
  return c * through + layerU[5].rgb * (1. - through); // dirt covers with a colour of its own; darkening alone would look like ink on a coloured coat
}
float layerRough(float r, vec3 a, vec3 w) {
  r = mix(r, min(r + .12, 1.), w.y);
  r = mix(r, clamp(1. - .8 * layerU[0].y + .25 * (.7 - a.g), .08, 1.), w.x);
  return mix(r, .95, min(1.6 * w.z, 1.));
}
// far: wear light and dark, blurred. The coat has a thickness, and what lies bare keeps the relief of the material below.
float layerHeight(float h, vec3 b, float far, vec3 w) {
  h = mix(h, .5 + .5 * (h - .5) + layerU[2].y * (b.g - far), w.y);
  return mix(h, .5 + .5 * (h - .5), w.x) + layerU[0].z * w.x;
}`;

const picture = (src) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error(`layers: cannot load ${src.slice(0, 80)}`)); i.src = src; });

/** Three grey pictures -> one canvas, one per colour channel. A number stands for an even picture. */
function join(channels, size) {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; return [c, x]; }, [out, to] = make(), [one, x] = make();
  to.fillStyle = '#000'; to.fillRect(0, 0, size, size); to.globalCompositeOperation = 'lighter';
  channels.forEach((v, i) => {
    x.globalCompositeOperation = 'source-over'; if (typeof v === 'number') { x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(0, 0, size, size); } else x.drawImage(v, 0, 0, size, size);
    x.globalCompositeOperation = 'multiply'; x.fillStyle = ['#f00', '#0f0', '#00f'][i]; x.fillRect(0, 0, size, size); to.drawImage(one, 0, 0);
  });
  return out;
}

/** The numbers for the shader (24 x 4 floats) from layers.json; amounts start at 0. Colours are linear. */
export function layerUniforms(book) {
  const U = Array.from({ length: 24 }, () => [0, 0, 0, 0]), { paint, wear, grime } = book.layers, k = (v) => [...v, 0];
  U[0] = [0, 0.35, 0.3, 0.55]; U[1] = k(paint?.color ?? [0.5, 0.5, 0.5]); U[2] = [0, 1.6, book.never, book.edge]; U[4] = k(grime?.through ?? [2.3, 2.5, 2.85]); U[5] = k(grime?.dirt ?? [0.045, 0.034, 0.024]);
  for (let i = 0; i < 8; i++) { U[8 + i] = k(wear?.table[i] ?? [0, 0, 0]); U[16 + i] = k(wear?.cast[i] ?? [0, 0, 0]); }
  return U;
}

/** layers.json (address or object) -> { A, B: canvases, uniforms } */
export async function readLayers(book) {
  const from = typeof book === 'string' ? new URL(book, location.href).href : location.href; if (typeof book === 'string') book = await (await fetch(book)).json();
  const get = (name, k, even) => { const f = book.layers[name]?.files[k]; return f ? picture(f.startsWith('data:') || f.startsWith('blob:') ? f : new URL(f, from).href) : even; };
  const all = await Promise.all([get('paint', 'order', 255), get('paint', 'shade', 180), get('grime', 'amount', 0), get('wear', 'order', 255), get('wear', 'shade', 128), get('wear', 'hue', 128)]);
  const size = Math.max(...all.map((i) => i.width ?? 0)); return { book, A: join(all.slice(0, 3), size), B: join(all.slice(3), size), uniforms: layerUniforms(book) };
}

/** For apply(..., { layers }). hand: width of the texture that remembers the brush. */
export async function loadLayers(THREE, book, { hand = 1024 } = {}) {
  const read = await readLayers(book), { layers } = read.book, U = { value: read.uniforms.map((v) => new THREE.Vector4(...v)) }, state = {};
  const texture = (c) => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace; return t; };
  const target = new THREE.WebGLRenderTarget(hand, hand, { depthBuffer: false, generateMipmaps: false }), uniforms = { layerU: U, layerA: { value: texture(read.A) }, layerB: { value: texture(read.B) }, layerHand: { value: target.texture } };

  /** Adds the layers to a MeshStandardMaterial that carries the first look. */
  const dress = (m) => {
    const C = THREE.ShaderChunk, height = m.bumpMap ? 'texture2D(bumpMap, q).x' : '.5';
    const code = `${LAYERS_GLSL}\nuniform sampler2D layerA, layerB, layerHand; vec3 layerW, layerPaint;
      vec4 layerBump(vec2 q) { float h = ${height}; vec3 b = texture2D(layerB, q).rgb; return vec4(layerHeight(h, b, texture2D(layerB, q, 3.).g, layerWeights(texture2D(layerA, q).rgb, b, texture2D(layerHand, q).rg, h))); }
      vec4 layerMap(vec4 c, vec2 q) { layerPaint = texture2D(layerA, q).rgb; vec3 b = texture2D(layerB, q).rgb; layerW = layerWeights(layerPaint, b, texture2D(layerHand, q).rg, ${height}); return vec4(layerColor(c.rgb, layerPaint, b, layerW), c.a); }`;
    m.customProgramCacheKey = () => `layers ${!!m.bumpMap} ${!!m.roughnessMap}`;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms); const put = (chunk, f) => { s.fragmentShader = s.fragmentShader.replace(`#include <${chunk}>`, f(C[chunk])); };
      if (m.bumpMap) put('bumpmap_pars_fragment', (c) => c.replaceAll('texture2D( bumpMap,', 'layerBump(').replace('uniform float bumpScale;', `uniform float bumpScale;\n${code}`)); else put('map_pars_fragment', (c) => `${c}\n${code}`);
      put('map_fragment', (c) => c.replace('texture2D( map, vMapUv )', 'layerMap(texture2D( map, vMapUv ), vMapUv)'));
      put('roughnessmap_fragment', (c) => `${c}\nroughnessFactor = layerRough(roughnessFactor, layerPaint, layerW);`);
    };
  };

  const set = (name, { amount, color, gloss, thickness } = {}) => {
    const u = U.value, at = { paint: [0, 'x', 1], wear: [2, 'x', 1], grime: [3, 'x', 2] }[name];
    if (!at || !layers[name]) throw new Error(`layers: no layer called ${name}`);
    if (amount !== undefined) u[at[0]][at[1]] = Math.min(at[2], Math.max(0, amount));
    if (name === 'paint') { if (color !== undefined) { const c = new THREE.Color(color); u[1].set(c.r, c.g, c.b, 0); } if (gloss !== undefined) u[0].y = gloss; if (thickness !== undefined) u[0].z = thickness; }
    return (state[name] = { ...state[name], amount: u[at[0]][at[1]], ...(color !== undefined && { color }), ...(gloss !== undefined && { gloss }) });
  };

  // The brush draws the parts flat, in atlas position, and marks what lies near the point in space: it runs across part borders and never spills into a neighbour of the atlas.
  let kit; const V = new THREE.Vector3();
  const brush = (renderer, point, radius, { from = point, dirt = false } = {}) => {
    if (!kit) {
      const mat = (wireframe) => new THREE.ShaderMaterial({ wireframe, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: kit.uniforms,
        vertexShader: 'attribute vec2 uv1; varying vec3 p; void main() { p = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = vec4(uv1 * 2. - 1., 0., 1.); }',
        fragmentShader: 'uniform vec3 one, two; uniform float r; uniform vec4 ink; varying vec3 p; float h(vec3 i) { return fract(sin(dot(mod(i, 97.), vec3(12.71, 31.17, 7.47))) * 4375.85453); } float n(vec3 q) { vec3 i = floor(q), f = fract(q); f *= f * (3. - 2. * f); vec4 v = mix(vec4(h(i), h(i + vec3(0, 1, 0)), h(i + vec3(0, 0, 1)), h(i + vec3(0, 1, 1))), vec4(h(i + vec3(1, 0, 0)), h(i + vec3(1, 1, 0)), h(i + vec3(1, 0, 1)), h(i + 1.)), f.x); vec2 w = mix(v.xz, v.yw, f.y); return mix(w.x, w.y, f.z); } void main() { vec3 d = two - one, q = p / r * 6.; float t = clamp(dot(p - one, d) / max(dot(d, d), 1e-12), 0., 1.), s = distance(p, one + t * d) / r + .55 * (n(q) - .5) + .3 * (n(q * 2.7) - .5); gl_FragColor = ink * (1. - smoothstep(.1, 1., s)); }' });
      kit = { scene: new THREE.Scene(), cam: new THREE.Camera(), uniforms: { one: { value: new THREE.Vector3() }, two: { value: new THREE.Vector3() }, r: { value: 1 }, ink: { value: new THREE.Vector4() } }, copies: [] };
      const both = [mat(false), mat(true)]; // the wire covers the half pixels along the border of a part
      for (const m of api.meshes) for (const w of both) { const c = new THREE.Mesh(m.geometry, w); c.frustumCulled = c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false; kit.scene.add(c); kit.copies.push([c, m]); }
    }
    kit.uniforms.one.value.copy(from); kit.uniforms.two.value.copy(point); kit.uniforms.r.value = radius; kit.uniforms.ink.value.set(dirt ? 0 : 1, dirt ? 1 : 0, 0, 0); let any = false;
    const reach = radius + V.copy(point).distanceTo(from);
    for (const [c, m] of kit.copies) { m.updateWorldMatrix(true, false); c.matrixWorld.copy(m.matrixWorld); if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const s = m.geometry.boundingSphere; c.visible = V.copy(s.center).applyMatrix4(m.matrixWorld).distanceTo(point) < reach + s.radius * m.matrixWorld.getMaxScaleOnAxis(); any ||= c.visible; }
    if (any) into(renderer, () => renderer.render(kit.scene, kit.cam));
  };
  const into = (renderer, f) => { const was = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.setRenderTarget(target); renderer.autoClear = false; f(); renderer.setRenderTarget(was); renderer.autoClear = auto; };
  brush.clear = (renderer) => into(renderer, () => { const c = new THREE.Color(), a = renderer.getClearAlpha(); renderer.getClearColor(c); renderer.setClearColor(0, 0); renderer.clear(); renderer.setClearColor(c, a); });

  const api = { dress, set, brush, state, names: Object.keys(layers), color: layers.paint && `#${new THREE.Color(...layers.paint.color).getHexString()}`, meshes: [] };
  return api;
}
