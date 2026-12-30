// The looks of the same shield (new, burnt, frozen, rusty, old), each drawn once into two maps when the page opens.
// looks/*.json are the fitted numbers: smooth colour per part plus a list of small strokes. The shaders below add grain, pores, hammer marks and rust.

import { shieldNow } from './model.js';
export const SPAN = 820, LOOKS = ['new', 'burnt', 'frozen', 'rusty', 'old'];
const VS = 'out vec2 d; void main() { d = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
const NOISE = /* glsl */`
float hs(vec2 p) { uvec2 q = uvec2(ivec2(p) + 40000) * uvec2(1597334677u, 3812015801u); uint n = (q.x ^ q.y) * 1597334677u; n ^= n >> 15; n *= 2246822519u; return float(n >> 8) / 16777215.; }
vec4 hs4(ivec2 i) { uint a = uint(i.x + 40000) * 1597334677u, b = uint(i.y + 40000) * 3812015801u; uvec4 n = (uvec4(a, a + 1597334677u, a, a + 1597334677u) ^ uvec4(b, b, b + 3812015801u, b + 3812015801u)) * 1597334677u; n ^= n >> 15; n *= 2246822519u; return vec4(n >> 8) / 16777215.; }
float gu(vec2 p) { vec2 i = floor(p), f = p - i; f *= f * (3. - 2. * f); vec4 h = hs4(ivec2(i)); vec2 q = mix(h.xz, h.yw, f.x); return mix(q.x, q.y, f.y) * 2. - 1.; }
float fb(vec2 p) { return .5 * gu(p) + .27 * gu(p * 2.1 + 7.) + .15 * gu(p * 4.3 + 3.) + .08 * gu(p * 8.7 + 1.); }`;

const WHO = `int who(vec2 d) { vec4 k = textureLod(geo, d, 0.); int p = int(k.r * 5. + .5); if (p == 1) return min(int(k.g * 16. + .5) / 2, 7) + 1; return p == 2 ? 9 : p == 4 ? 10 : p == 3 ? (length(d - .5) * 820. < 140. ? 12 : 11) : 0; }`;
const LAB = `vec3 labToLinear(vec3 c) { float y = (c.x + 16.) / 116.; vec3 f = vec3(y + c.y / 500., y, y - c.z / 200.), v = mix((116. * f - 16.) * 27. / 24389., f * f * f, step(6. / 29., f)) * vec3(.95047, 1., 1.08883); return clamp(vec3(3.2404542 * v.x - 1.5371385 * v.y - .4985314 * v.z, -.969266 * v.x + 1.8760108 * v.y + .041556 * v.z, .0556434 * v.x - .2040259 * v.y + 1.0572252 * v.z), .0008, 1.); }`;

const FINE = `vec2 fineAt(int i, vec2 p, vec4 k, float s) {
  if (i == 0) { float x = p.x + .5 * gu(p * vec2(.1, .02)) + k.g * 300.; float fibre = gu(vec2(x / .55, p.y / 11.)) + .7 * gu(vec2(x / 1.1, p.y / 23.) + 9.), g = 0.; for (int j = 0; j < 2; j++) { vec2 c = j == 0 ? vec2(.8, 5.) : vec2(1.15, 8.), z = vec2(x, p.y) / c + float(j) * 7.3; z.y += 31. * hs(vec2(floor(z.x), 3. + float(j))); vec2 q = floor(z), r = z - q; float a = hs(q); g = max(g, step(a, clamp(.34 - .09 * s, .06, .8)) * (1. - smoothstep(.1, .3, abs(r.x - .5))) * (1. - smoothstep(.25, .5, abs(r.y - .5)))); } return vec2(1.5 * fibre - 5. * g, -3. * g); }
  if (i == 2) { float a = gu(p / .9) + .6 * gu(p / .45 + 5.) , c = abs(gu(vec2(p.x + p.y * .3, p.y - p.x * .3) / vec2(26., .7))); return vec2(1.4 * a + 1.2 * smoothstep(.93, 1., c), .6 * a); }
  if (i == 1) { vec2 z = p / 1.25, q = floor(z); float a = 9., b = 9.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 n = q + vec2(x, y), r = n + vec2(hs(n), hs(n + 57.)) - z; float e = dot(r, r); if (e < a) { b = a; a = e; } else b = min(b, e); } float c = 1. - smoothstep(.02, .32, sqrt(b) - sqrt(a)); return vec2(-3. * c + gu(p / 3.), -5. * c); }
  return vec2(2. * gu(vec2(p.x + p.y, p.x - p.y) / .8), 0.); }`;

// per look and material: roughness, metalness, relief, brightness, mid lightness, how roughness follows lightness, fine detail, saturation
const TUNE = {
  new: [[.56, 0, .5, .80, 57, .06, 1.1, 1.06], [.6, 0, .8, .95, 32, .04, 1, 1], [.5, .85, .55, 2.0, 36, -.10, 1, .35], [.82, 0, 1, 1, 77, 0, 1, 1]],
  burnt: [[.56, 0, 1.25, .54, 24, -.10, .9, .4], [.70, 0, 1.1, .46, 24, -.08, .8, .6], [.80, .45, .8, .60, 34, -.05, 1, .5], [.95, 0, 1, .22, 39, 0, 1, .6]],
  frozen: [[.55, 0, 1.2, 1, 60, .12, .5, 1], [.6, 0, 1.2, 1, 60, .1, .5, 1], [.6, .05, 1.4, 1.02, 75, .1, 1, 1], [.7, 0, 1, 1, 80, 0, 1, 1]],
  old: [[.88, 0, .5, .92, 55, .02, 1.1, .8], [.9, 0, 1.2, .9, 38, .02, 1, .8], [.9, .12, 1.3, .8, 28, .03, 1.4, 1], [.92, 0, 1, .9, 60, 0, 1, .7]],
  rusty: [[.38, 0, .6, .95, 35, .08, .9, 1], [.4, 0, .9, .95, 22, .06, 1, 1], [.62, .55, 1.2, 1.5, 34, .06, 1.4, 1], [.6, 0, 1, 1, 45, 0, 1, 1]],
};
// the tables are packed as text, 6 bits per character
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', LOOKUP = new Uint8Array(128); [...LETTERS].forEach((c, i) => { LOOKUP[c.charCodeAt(0)] = i; });

// text to numbers: smooth colour grids (knots) and strokes (marks)
function unpack(s, len) {
  const f = len / s.size, begin = new Float32Array(13 * 24), knots = [], marks = [], frost = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)]), { text, hue, head } = s.base; let i = 0;
  head.forEach((h, n) => { const id = s.at[n][4], b = id * 24; for (let c = 0; c < 3; c++) { const [gx, gy, lo, hi] = h.slice(4 * c, 4 * c + 4); begin.set([gx, gy, knots.length, 0], b + 4 * c); for (let q = gx * gy; q > 0; q--) knots.push(lo + LOOKUP[text.charCodeAt(i++)] / 63 * (hi - lo)); } begin.set([h[12], h[13], ...(hue ? hue.axis[n] : [0, 0])], b + 12); begin.set(s.at[n].slice(0, 4).map((v) => v * f), b + 16); begin.set([s.at[n][5] ?? 1, s.at[n][6] ?? 0, 0, 0], b + 20); });
  [s.base, hue].forEach((L, t) => { if (!L?.strokes) return; const z = L.step ?? 1, d = L.strokes, T = s.tile * z, lateral = s.size / T, k = f * z, code = (j) => LOOKUP[d.charCodeAt(j)]; let q = 2 * lateral * lateral;
    for (let y = 0; y < lateral * lateral; y++) for (let c = code(2 * y) * 64 + code(2 * y + 1); c > 0; c--, q += 4) { const X = (y % lateral) * T + (code(q) + .5) * T / 64, Y = Math.floor(y / lateral) * T + (code(q + 1) + .5) * T / 64, kind = code(q + 2), j = kind - s.round.length, e = (code(q + 3) - 32) / 31, u = j < 0 ? null : s.long[(j / 12) | 0], a = (u ? u[0] : s.round[kind]) * k, l = (u ? u[1] : s.round[kind]) * k, [m, v] = frost[j < 0 ? 0 : j % 12], A = Math.max(a, .6), S = Math.max(l, A); marks.push(X * f, Y * f, m * S, v * S, A / S, Math.sign(e) * e * e * L.amp * Math.min(1, a * l / (A * S)), t, 0); } });
  return { begin, knots: new Float32Array(knots), marks: new Float32Array(marks) };
}
const OWN = `vec4 k = textureLod(geo, d, 0.); vec2 p = (d - .5) * ${SPAN}.; int id = who(d), i = id == 0 ? -1 : id < 9 ? 0 : id == 9 ? 1 : id == 10 ? 3 : 2;`;

const GROUND = `uniform sampler2D geo, iz, begin, knots; uniform float N; out vec4 o; ${WHO}
      vec4 w(float f) { float g = 1. - f; return vec4(g * g * g, 3. * f * f * f - 6. * f * f + 4., -3. * f * f * f + 3. * f * f + 3. * f + 1., f * f * f) / 6.; }
      float dg(ivec2 g, int b, int x, int y) { int j = b + clamp(y, 0, g.y - 1) * g.x + clamp(x, 0, g.x - 1); return texelFetch(knots, ivec2(j & 1023, j >> 10), 0).x; }
      float grid(vec4 h, vec2 u) { vec2 z = u * h.xy - .5, f = fract(z); ivec2 g = ivec2(h.xy), c = ivec2(floor(z)); int b = int(h.z); vec4 X = w(f.x), Y = w(f.y); float s = 0.; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) s += X[x] * Y[y] * dg(g, b, c.x + x - 1, c.y + y - 1); return s; }
      void main() { int id = who(d); if (id == 0) { o = vec4(0.); return; } vec4 kn = texelFetch(begin, ivec2(4, id), 0); vec2 u = clamp((d * N - kn.xy) / kn.zw, 0., 1.), z = texelFetch(iz, ivec2(gl_FragCoord.xy), 0).rg; vec4 h0 = texelFetch(begin, ivec2(0, id), 0), h1 = texelFetch(begin, ivec2(1, id), 0), h2 = texelFetch(begin, ivec2(2, id), 0), h3 = texelFetch(begin, ivec2(3, id), 0), kt = texelFetch(begin, ivec2(5, id), 0);
        vec3 L = vec3(grid(h0, u), grid(h1, u), grid(h2, u)) + z.x * vec3(1., h3.xy) + z.y * vec3(0., h3.zw); L.x = kt.y + (L.x - kt.y) / kt.x; o = vec4(L, z.x / kt.x); }`;

const SOFTEN = `uniform sampler2D geo, iz, begin; uniform float N, fine; uniform int K; out vec4 o; ${WHO}
      float soft(int id, float r) { float t = 0., w = 0.; for (int y = -K; y <= K; y++) for (int x = -K; x <= K; x++) { vec2 e = vec2(x, y) * r / 1.5, q = d + e / N; if (who(q) != id) continue; float g = exp(-.5 * dot(e, e) / (r * r)); t += g * texelFetch(iz, ivec2(q * N), 0).r; w += g; } return t / max(w, 1e-4); }
      void main() { int id = who(d); if (id == 0) { o = vec4(0.); return; } o = vec4(vec2(soft(id, fine), soft(id, 14.)) / texelFetch(begin, ivec2(5, id), 0).x, 0., 1.); }`;

// moss: cushions first, then small stalks laid over them
const MOSS = `uniform sampler2D geo, dome; uniform int LAYERS, NEAR9; out vec4 o; ${WHO}
      float fromEdge(vec2 p, int i) { float r = length(p), u = 60., x = -392., G[8] = float[8](92., 101., 107., 96., 104., 99., 95., 90.); for (int j = 0; j < 7; j++) { x += G[j]; u = min(u, abs(p.x - x)); }
        return i == 0 ? min(u, min(max(341. - r, 0.) * .8, max(r - 99., 0.) * (p.y < 25. ? 1. : 2.4))) : i == 1 ? max(0., r - 341.) * 1.3 + 2. : i == 2 ? (r < 140. ? max(0., 99. - r) * 1.8 + 3. : max(0., r - 371.) * 1.8 + 3.) : 5.; }
      vec4 moss(vec2 p, int i, float green) {
        float sub = clamp(.5 - p.y / 640., 0., 1.), spotNow = fb(p / vec2(38., 62.) + 21.) + .55 * fb(p / 13. + 4.), kirik = fb(p / vec2(24., 19.) + 50.) + .5 * gu(p / 6.5 + 31.), F = mix(-13., 7., sub) + 25. * spotNow + 26. * kirik * smoothstep(-16., 2., mix(-13., 7., sub) + 25. * spotNow) - (i == 0 ? 0. : 6.) - fromEdge(p, i);
        vec2 q = (p + 2.2 * vec2(gu(p / 6.), gu(p / 6. + 9.))) / 7., n = floor(q); float m = 9., tone = 0.; for (int j = 0; j < NEAR9; j++) { vec2 g = n + vec2(j % 3 - 1, j / 3 - 1), e = g + vec2(hs(g), hs(g + 57.)) - q; float f = dot(e, e); if (f < m) { m = f; tone = hs(g + 113.); } }
        float cushion = 1. - min(m, 1.), fibre = gu(p / .5), stone = 4. * (cushion - .6) + 1.2 * fibre - 1.5, taken = clamp(max(F / 9., 1.1 * green), 0., 1.);
        return vec4(max(smoothstep(-.7, 1.1, F + stone), smoothstep(.45, .7, green + .05 * stone)), .3 * taken + .7 * cushion * (.4 + .6 * taken), clamp(.45 * cushion + .12 * fibre + .3 * (tone - .5) + .25 * gu(p / 19.), 0., 1.), F); }
      vec3 stalks(vec2 p, int i, float F, float green) {
        float u0 = fromEdge(p, i); vec2 e = clamp(-vec2(fromEdge(p + vec2(1., 0.), i) - u0, fromEdge(p + vec2(0., 1.), i) - u0), -1.3, 1.3); vec3 o = vec3(0.);
        for (int l = 0; l < LAYERS; l++) { float fl = float(l), c = 8.5 * pow(.72, fl); vec2 q = p / c + fl * 7.7, n = floor(q);
          for (int j = 0; j < NEAR9; j++) { vec2 g = n + vec2(j % 3 - 1, j / 3 - 1); float a = hs(g + fl * 31.), b = hs(g + 57. + fl), t = 6.2832 * hs(g + 113. + fl); vec2 R = (g + .2 + .6 * vec2(a, b) - q) * c;
            float Fr = F + dot(e, R); vec2 toward = normalize(vec2(cos(t), sin(t)) - 1.1 * e * smoothstep(7., 0., Fr) + vec2(0., .25)), lateral = vec2(-toward.y, toward.x); float len = c * (.8 + .4 * a), v = -dot(R, toward) / len;
            if (v > 0. && v < 1. && max(Fr - 5. * b + 2.5, 9. * (green - .22 - .4 * b - .12 * v)) > 0.) {
              float x = dot(-R, lateral) + len * .5 * (b - .5) * v * v, d_ = .75 + .05 * c, ribs = abs(fract((v * len - abs(x) * 1.1) / d_ + .5 * step(0., x)) * 2. - 1.), w = .25 * c * pow(1. - v, .55) * smoothstep(-.1, .2, v) * (.5 + .5 * ribs), r = abs(x) / max(w, .02), m = 1. - smoothstep(.7, 1.05, r);
              float layer = hs(g + 9. + fl), h = .22 + .5 * layer + .28 * (1. - r * r) - .12 * v;
              if (m > .3 && h > o.y) o = vec3(m, h, clamp((.10 + .50 * v + .34 * (a - .4) + .34 * layer) * mix(.45, 1.1, ribs) + .16 * dot(lateral, vec2(-.6, .8)) * sign(x) * r - .10 * r * r + .10 * (1. - smoothstep(.0, .28, r)), 0., 1.)); } } }
        return o; }
      void main() { ${OWN} if (i < 0) { o = vec4(0.); return; } vec3 L = texelFetch(dome, ivec2(gl_FragCoord.xy), 0).xyz; L.yz *= i == 2 ? .75 : i == 0 ? .8 : .8; float green = smoothstep(2., -5., L.y) * smoothstep(12., 19., L.z);
        vec4 y = moss(p, i, green); if (y.w < -14. && green < .08) { o = vec4(0., 0., 0., 1.); return; } vec3 sp = stalks(p, i, y.w, green); o = vec4(mix(vec3(y.x, y.y * .7, .10 + .16 * y.z), vec3(max(y.x, sp.x), .5 * y.y + .55 * sp.y, .82 * sp.z + .30 * (y.z - .4)), sp.x), 1.); }`;
const FEATHER = `      float feather(vec2 p, float z, float k) {
        vec2 c = vec2(17., 44.) * z, g = p / c + k * 17.3; g.y += .5 * mod(floor(g.x), 2.); vec2 i = floor(g); float m = 0.;
        for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 n = i + vec2(x, y); float a = hs(n + k * 31.), e = hs(n + 77. + k); if (a > .74) continue; vec2 r = (g - n - vec2(.2 + .6 * e, .15)) * c; float t = (a - .37) * 2.6 + (hs(n + 5.) > .5 ? 3.1416 : 0.); r = mat2(cos(t), -sin(t), sin(t), cos(t)) * r; r.x += 1.2 * z * gu(vec2(r.y / (7. * z), a * 50.));
          float b = c.y * (.55 + .5 * e), u = r.y / b; if (u < 0. || u > 1.) continue; float w = .42 * b * pow(1. - u, .7) * smoothstep(0., .12, u) * (.75 + .35 * gu(vec2(r.y / (2.2 * z), sign(r.x) * 9. + a * 90.))), v = abs(r.x); if (v > w) continue;
          float f = (r.y - v * .85) / (2.4 * pow(z, .6)) + a * 9. + sign(r.x) * .25, twig = 1. - smoothstep(.10, .34, abs(fract(f) - .5)), ig = 1. - smoothstep(.15, .4, abs(fract((r.y + v * 1.3) / (.75 * z)) - .5)); m = max(m, max((1. - smoothstep(.25, .8, v / pow(z, .4))) * 1., twig * (.55 + .45 * ig)) * (1. - .55 * v / w) * (.6 + .4 * e)); } return m; }
`;

const EXTRA = { new: '', burnt: `
        if (i < 2) { L.x += .5 * min(s + 3., 0.) - .4 * max(s - 1.5, 0.) * live + 1.6 * fb(p / vec2(5., 22.)); rough += .22 * smoothstep(1., -5., s1); }
        if (i == 2) { float a = fb(p / 34. + 3.) + .5 * fb(p / 9.), c = smoothstep(.08, .32, a), e = smoothstep(-.05, -.3, a); tint = mix(vec3(1.), vec3(.62, .74, 1.12), c * .8) * mix(vec3(1.), vec3(1.10, .84, .66), e * .7); bright *= .85 + .5 * fb(p / 5.); rough += .12 * fb(p / 7.); }
`, frozen: `

          float grit = gu(p / .55) * .6 + gu(p / 1.2 + 4.) * .5, spotNow = fb(p / 46. + 11.) + .35 * fb(p / 11.);
          if (i == 2) { float c = smoothstep(-.42, -.02, spotNow + .20 * grit) * .97; float pits = smoothstep(-7., 4., s1 - s2); c *= mix(.62, 1., pits) ; L = mix(L * vec3(.62, 1., 1.), vec3(86. + 10. * grit + 9. * (pits - .5) + 5. * gu(p / 3.4), -2., -7.), c); s1 = mix(s1, .4 * s1 + 5. * fb(p / 2.4) + 2.5 * grit, c); }
          else if (i == 0) { float r0 = length(p), kn = smoothstep(150., 335., r0) + smoothstep(170., 100., r0), t = max(feather(p + vec2(gu(p / 2.6), gu(p / 2.6 + 40.)) * .5, 2.3, 0.), .85 * feather(p + 60. + vec2(gu(p / 1.9), gu(p / 1.9 + 20.)) * .35, 1.45, 1.)) * (.62 + .5 * grit + .35 * gu(p / 6.)), v = smoothstep(-.55, .0, spotNow + .35 * kn - .15), g = smoothstep(.05, .7, .55 * grit + .7 * fb(p / vec2(1.6, 9.)) + .5 * spotNow + .035 * s + .30 * kn);
            float c = clamp(.10 + .92 * t * v + .60 * g * (1. - .5 * t), 0., .97); L = mix(vec3(L.x * .62, L.y * .4, L.z * .25 - 3.), vec3(94. + 5. * grit, -2., -7.), c); s1 = .6 * s1 + 9. * t * v + 1.6 * g * grit; rough += .12 * c; }
          else { float c = clamp(.45 + .5 * grit + .7 * spotNow, .1, .95); L = mix(L * vec3(.72, .5, .4), vec3(90. + 5. * grit, -1.5, -6.), c); s1 += 2. * grit * c; } `, rusty: `

          if (i == 2) { float a = fb(p / 11.) + .6 * fb(p / 2.6) + .25 * gu(p / 1.1), c = smoothstep(.02, .3, a) * .85; L = mix(L, vec3(33. + 9. * gu(p / 1.7) + 6. * gu(p / 5.), 24. + 5. * gu(p / 3.), 31. + 7. * gu(p / 3.)), c); kr = max(kr, c); s1 += 5. * c * gu(p / 1.3); } kr = max(kr, rust * clamp((L.z - 9.) / 14., 0., 1.)); if (i == 2) { metal *= 1. - kr; rough = mix(rough, .92, kr); bright = mix(bright, 1.15, kr); }`, old: `

          if (i == 0) { float x = p.x + 1.6 * gu(vec2(p.x / 9., p.y / 38.)) + .5 * gu(vec2(p.x / 3., p.y / 9.)) + k.g * 700.; vec2 c = vec2(8.5, 120.), g = vec2(x, p.y) / c; g.y += 13. * hs(vec2(floor(g.x), 5.)); vec2 n = floor(g), r = g - n; float a = hs(n + 3.), b = abs(r.x - .25 - .5 * fract(a * 31.)) * c.x, fromEdge = .5 - abs(r.y - .5), wide = mix(.35, 1.25, fract(a * 17.)) * smoothstep(0., .3, fromEdge) * step(a, .26), y = 1. - smoothstep(wide * .5, wide + .35, b); y *= step(.01, wide); L.x = mix(L.x, 13., .88 * y); s1 -= 9. * y;
            s1 += 3. * smoothstep(3., -3., L.y) * smoothstep(58., 68., L.x); }
          if (i == 2) { float a = fb(p / 12.) + .5 * fb(p / 3.) + .25 * gu(p / 1.1), c = smoothstep(-.35, .05, a), e = smoothstep(.22, .42, a); L = mix(L, vec3(25. + 6. * gu(p / 1.9) + 5. * gu(p / .8), 11., 14.), .35 * c); L = mix(L, vec3(38. + 6. * gu(p / 1.2), 22., 32.), .35 * e); s1 += 2. * smoothstep(-.1, .1, a) + 3. * e + 1.5 * gu(p / 1.4); }
          green = smoothstep(2., -5., L.y) * smoothstep(12., 19., L.z); vec4 y = mossAt(p), g1 = mossAt(p + vec2(-1., 1.2)), g2 = mossAt(p + vec2(-2.6, 3.1)); g2.xy *= .85; covered = y.x;
          if (i == 0) { float li = smoothstep(60., 69., L.x) * smoothstep(1.5, -2., L.y) * (1. - green), at = smoothstep(-.05, .08, gu(p / 70. + 5.)); L = mix(L, vec3(56. + .25 * (L.x - 60.), 2., 10.), li * at); L.x -= 9. * li * (1. - at); }
          L.x *= 1. - .55 * max(g1.x, .7 * g2.x) * (1. - y.x); float gl = clamp(y.y - max(g1.y * g1.x, .9 * g2.y * g2.x), -.6, 1.), uc = fb(p / 11. + 8.), tz = clamp(y.z + .22 * uc, 0., 1.);
          vec3 ym = mix(mix(vec3(9., -5., 8.), vec3(33., -12., 27.), smoothstep(0., .42, tz)), vec3(66., -7., 47.), smoothstep(.36, 1., tz)); ym.x = max(ym.x + 20. * gl, 4.); L = mix(L, ym, y.x * mix(.95, .8, green)); s1 = mix(s1, 2. + 26. * y.y, y.x); s2 *= 1. - y.x; rough = mix(rough, .95, y.x); metal *= 1. - y.x; tint = mix(tint, vec3(1.), y.x); bright = mix(bright, 1.12, y.x); ` };
// one small program per look, so the browser has less to compile
const FINAL = (lookName, look) => `uniform sampler2D geo, dome, softened, mossMap; uniform float setup[32]; uniform float tone, live; uniform int mode; out vec4 o; const int look = ${look}; const float rust = ${lookName === 'rusty' ? '1.' : '0.'}; ${WHO}${LAB}${FINE}
${lookName === 'frozen' ? FEATHER : ''}      vec4 mossAt(vec2 p) { return textureLod(mossMap, p / ${SPAN}. + .5, 0.); }
      void main() { ${OWN} if (i < 0) { o = vec4(0.); return; } ivec2 q0 = ivec2(gl_FragCoord.xy); vec4 T = texelFetch(dome, q0, 0); vec3 L = T.xyz; float s = T.w, s1, s2; { vec2 z = texelFetch(softened, q0, 0).xy; s1 = z.x; s2 = z.y; }
        float rough = setup[i * 8], metal = setup[i * 8 + 1], relief = setup[i * 8 + 2], bright = setup[i * 8 + 3], middle = setup[i * 8 + 4], pk = setup[i * 8 + 5], fine = setup[i * 8 + 6], satur = setup[i * 8 + 7]; vec2 f = fineAt(i, p, k, s); L.x += fine * f.x; L.yz *= satur; float kr = 0., green = 0., covered = 0.; vec3 tint = vec3(1.); if (i == 0) { L.x = middle + (L.x - middle) * live; float tn[8] = float[8](.82, 1.12, .66, 1.02, .78, 1.18, .72, .92), warm[8] = float[8](0., 3., -2., 1.5, -1., 3.5, 1., -2.); bright *= mix(1., tn[id - 1], tone); L.yz += tone * warm[id - 1] * vec2(.5, 1.);
          ${look === 0 ? 'L.x -= .55 * s2;' : ''} }
        ${EXTRA[lookName]}
        float groove = (1. - .9 * k.a * (1. - covered)) * mix(1., smoothstep(look == 1 ? -11. : -9., look == 1 ? -.5 : .5, s1 - .3 * s2), i == 2 ? .35 : look == 1 ? .97 : .6);
        if (mode == 0) o = vec4(min(labToLinear(L) * bright * tint * mix(1., groove, look == 1 ? .5 : .3), 1.), groove); else o = vec4(clamp(rough + pk * (L.x - middle) / 20., .06, 1.), metal, clamp(.5 + relief * (s1 - s2 + fine * (.35 * f.x + f.y)) / 40., 0., 1.), k.r); }`;

// draws everything and returns one entry per look, each with a colour map and an info map (roughness, metalness, height, part)
export async function drawLooks(THREE, renderer, { len = 2048, smallMaps = {}, keepGeo = true } = {}) {
  const goal = (o = {}) => new THREE.WebGLRenderTarget(len, len, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, ...o }), pointwise = { generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  const triangle = new THREE.BufferGeometry(), frame = new THREE.InstancedBufferGeometry(), cam = new THREE.Camera(); triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); frame.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
  const geo = goal({ ...pointwise, depthBuffer: true }), iz = goal({ ...pointwise, type: THREE.HalfFloatType }), ground = goal({ ...pointwise, type: THREE.HalfFloatType }), softened = goal({ ...pointwise, type: THREE.HalfFloatType }), mossMap = goal({ type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });

  const U = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }])), stage = (m, g = triangle) => { const q = new THREE.Mesh(g, m), c = new THREE.Scene(); q.frustumCulled = false; c.add(q); return c; };
  const pass = (code, u) => stage(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: VS, fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; in vec2 d; ${NOISE}\n${code}`, uniforms: U(u) }));
  const P = { dome: pass(GROUND, { geo: geo.texture, iz: iz.texture, begin: null, knots: null, N: len }), softened: pass(SOFTEN, { geo: geo.texture, iz: iz.texture, begin: null, N: len, fine: 1.4, K: 3 }), moss: pass(MOSS, { geo: geo.texture, dome: ground.texture, LAYERS: 5, NEAR9: 9 }) };
  LOOKS.forEach((lookName, n) => { P[lookName] = pass(FINAL(lookName, n), { geo: geo.texture, dome: ground.texture, softened: softened.texture, mossMap: mossMap.texture, setup: TUNE[lookName].flat(), tone: { new: 1, burnt: .25, frozen: .3, rusty: .8, old: .35 }[lookName], mode: 0, live: { new: 1.18, burnt: 1.45, old: 1.15 }[lookName] ?? 1 }); });
  P.iz = stage(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: U({ geo: geo.texture, N: len }),
        vertexShader: `precision highp sampler2D; in vec4 a, b; uniform sampler2D geo; uniform float N; out vec2 q; flat out vec3 k; ${WHO} void main() { q = position.xy * 6. - 3.; vec2 u = a.zw, v = vec2(-a.w, a.z) * b.x, p = a.xy + q.x * u + q.y * v; k = vec3(b.yz, float(who(a.xy / N))); gl_Position = vec4(p / N * 2. - 1., 0., 1.); }`,
        fragmentShader: `precision highp sampler2D; in vec2 q; flat in vec3 k; out vec4 o; uniform sampler2D geo; uniform float N; ${WHO} void main() { float r = dot(q, q); if (r > 9. || who(gl_FragCoord.xy / N) != int(k.z + .5)) discard; float v = k.x * (exp(-.5 * r) - .011109); o = vec4(k.y < .5 ? v : 0., k.y > .5 ? v : 0., 0., 0.); }` }), frame);
  const NO = { 'oak planks': .2, leather: .4, iron: .6, 'waxed thread': .8 }, above = new THREE.OrthographicCamera(-SPAN / 2000, SPAN / 2000, SPAN / 2000, -SPAN / 2000, .01, 2), format = (lookName) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { no: { value: NO[lookName] } }, vertexShader: 'out vec3 p; void main() { p = position * 1000.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `in vec3 p; out vec4 o; uniform float no; void main() { float t = 17. * (1. - dot(p.xy, p.xy) / 160000.), u = p.x + 392., n = 0.; float G[8] = float[8](92., 101., 107., 96., 104., 99., 95., 90.); for (int i = 0; i < 8; i++) if (u > G[i]) { u -= G[i]; n += 1.; } else break; o = vec4(no, (min(n, 7.) + .5) / 8., (p.z + 20.) / 110., no < .3 ? smoothstep(-1.6, -3.6, p.z - t) : 0.); }` }); above.position.z = 1; P.geo = stage(format('iron'));
  const readTable = async (lookName) => { const y = await fetch(new URL(`./looks/${lookName}.json`, import.meta.url)); if (!y.ok) throw new Error(`table ${lookName}.json: ${y.status}`); const t = await y.text(); return Object.assign(JSON.parse(t), { bytes: t.length }); };
  const before = renderer.getRenderTarget(); renderer.setRenderTarget(geo); const z0 = performance.now(), span = {}, compile = Object.entries(P).map(([k, c]) => renderer.compileAsync(c, cam).then(() => { span[k] = Math.round(performance.now() - z0); })); span.request = Math.round(performance.now() - z0); renderer.setRenderTarget(before);
  const tabloSoz = Promise.all(LOOKS.map(readTable)); await new Promise((r) => setTimeout(r));
  const rest = shieldNow(THREE), shieldScene = new THREE.Scene(); rest.traverse((m) => { if (m.isMesh) m.material = format(m.material.name); }); shieldScene.add(rest); span.geometri = Math.round(performance.now() - z0);
  const [tables] = await Promise.all([tabloSoz, ...compile]); span.derlendi = Math.round(performance.now() - z0);

  const was = [renderer.getRenderTarget(), renderer.autoClear, renderer.toneMapping, renderer.getClearAlpha(), renderer.getClearColor(new THREE.Color())]; renderer.autoClear = true; renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor(0, 0);
  const draw = (c, h, k = cam) => { renderer.setRenderTarget(h); renderer.render(c, k); }, u = (lookName) => P[lookName].children[0].material.uniforms, result = { ...(keepGeo && { geo: geo.texture }), span }, shrink = (h, b, o) => { if (!b || b >= len) return h.texture; const t = new THREE.WebGLRenderTarget(b, b, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, ...o }); copyPass.children[0].material.uniforms.x.value = h.texture; draw(copyPass, t); renderer.setRenderTarget(null); h.dispose(); return t.texture; }, copyPass = pass('uniform sampler2D x; uniform float lod; out vec4 o; void main() { o = textureLod(x, d, lod); }', { x: null, lod: 0 }); P.copyPass = copyPass; P.shieldNow = shieldScene; draw(shieldScene, geo, above);
  LOOKS.forEach((lookName, n) => {
    const t0 = performance.now(), colour = goal({ colorSpace: THREE.SRGBColorSpace }), info = goal(), T = tables[n], c = unpack(T, len), trash = [];
    const data = (v, w, format, k) => { const h = Math.ceil(v.length / k / w), q = new Float32Array(w * h * k); q.set(v); const t = new THREE.DataTexture(q, w, h, format, THREE.FloatType); t.needsUpdate = true; trash.push(t); return t; };
    const g1 = new THREE.InstancedBufferGeometry(), every = new THREE.InstancedInterleavedBuffer(c.marks, 8); g1.setAttribute('position', frame.attributes.position.clone()); g1.instanceCount = c.marks.length / 8; g1.setAttribute('a', new THREE.InterleavedBufferAttribute(every, 4, 0)); g1.setAttribute('b', new THREE.InterleavedBufferAttribute(every, 4, 4));
    P.iz.children[0].geometry = g1; draw(P.iz, iz); u('dome').begin.value = u('softened').begin.value = data(c.begin, 6, THREE.RGBAFormat, 4); u('dome').knots.value = data(c.knots, 1024, THREE.RedFormat, 1); u('softened').fine.value = lookName === 'burnt' ? 1.8 : 1.4;
    draw(P.dome, ground); draw(P.softened, softened); if (lookName === 'old') draw(P.moss, mossMap); u(lookName).mode.value = 0; draw(P[lookName], colour); u(lookName).mode.value = 1; draw(P[lookName], info); span['ciz_' + lookName] = Math.round(performance.now() - t0); g1.dispose(); trash.forEach((t) => t.dispose());
    copyPass.children[0].material.uniforms.lod.value = Math.log2(len / (smallMaps[lookName] ?? len)); result[lookName] = { colour: shrink(colour, smallMaps[lookName], { colorSpace: THREE.SRGBColorSpace }), info: shrink(info, smallMaps[lookName]), kb: T.bytes / 1024, iz: c.marks.length / 8, missing: false };
  });
  renderer.setRenderTarget(was[0]); renderer.autoClear = was[1]; renderer.toneMapping = was[2]; renderer.setClearColor(was[4], was[3]);
  for (const c of Object.values(P)) c.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } }); triangle.dispose(); frame.dispose(); for (const h of [iz, ground, softened, mossMap, ...(keepGeo ? [] : [geo])]) h.dispose();
  return result;
}
