// Table -> colour. Bind the Float32Array from pack() (decode.js) as read-only storage.
// Bake it into a texture once; 9 tiles of strokes per pixel is cheap for one pass and wasteful for every frame.
@group(0) @binding(0) var<storage, read> P: array<f32>;

fn ps_i(k: u32) -> i32 { return i32(P[k]); }

fn ps_w(f: f32) -> vec4f {
  let g = 1. - f;
  return vec4f(g * g * g, 3. * f * f * f - 6. * f * f + 4., -3. * f * f * f + 3. * f * f + 3. * f + 1., f * f * f) / 6.;
}

fn ps_grid(h: u32, uv: vec2f) -> f32 {
  let g = vec2i(ps_i(h), ps_i(h + 1u)); let p = uv * vec2f(g) - .5; let c = vec2i(floor(p));
  let wx = ps_w(p.x - floor(p.x)); let wy = ps_w(p.y - floor(p.y));
  var s = 0.;
  for (var b = 0; b < 4; b++) { for (var a = 0; a < 4; a++) {
    let q = clamp(c + vec2i(a, b) - 1, vec2i(0), g - 1);
    s += wx[a] * wy[b] * P[ps_i(h + 2u) + q.y * g.x + q.x];
  } }
  return s;
}

fn ps_hash(i: vec2i, seed: u32) -> f32 {
  var q = u32(i.x) * 0x9e3779b1u + u32(i.y) * 0x85ebca77u + seed * 0x3c6ef372u;
  q = (q ^ (q >> 15u)) * 0x2c1b3c6du;
  q = (q ^ (q >> 12u)) * 0x297a2d39u;
  return f32(q ^ (q >> 15u)) / 2147483648. - 1.;
}

fn ps_noise(p: vec2f, seed: u32) -> f32 {
  let i = vec2i(floor(p)) + 1; let z = p - floor(p); let f = z * z * (3. - 2. * z);
  return mix(mix(ps_hash(i, seed), ps_hash(i + vec2i(1, 0), seed), f.x), mix(ps_hash(i + vec2i(0, 1), seed), ps_hash(i + 1, seed), f.x), f.y);
}

// Lab at uv (0..1, top left origin). w = weight of (grid variation, strokes, grain).
fn ps_lab(uv: vec2f, w: vec3f) -> vec3f {
  let size = vec2i(ps_i(0u), ps_i(1u)); let p = uv * vec2f(P[0], P[2]);
  let t = clamp(vec2i(floor(p)), vec2i(0), size - 1);
  let lo = max(t - 1, vec2i(0)); let hi = min(t + 1, size - 1);
  var d = 0.;
  for (var j = lo.y; j <= hi.y; j++) { for (var i = lo.x; i <= hi.x; i++) {
    let h = ps_i(19u) + 2 * (j * size.x + i); let n = i32(P[h + 1]);
    var o = ps_i(20u) + i32(P[h]) * 7;
    for (var k = 0; k < n; k++) {
      let v = p - vec2f(P[o], P[o + 1]); let c = P[o + 2]; let s = P[o + 3];
      let a = v.x * c + v.y * s; let b = (v.y * c - v.x * s) * P[o + 4]; let q = a * a + b * b;
      if (q < 9.) { d += P[o + 5] * (exp(-.5 * q) - .011108997); }
      o += 7;
    }
  } }
  let g = p * 32.;
  d = d * w.y + w.z * (P[5] * ps_noise(g - .5, 1u) + P[6] * ps_noise(g * .5 - .5, 2u));
  let m = vec3f(P[10], P[14], P[18]);
  return m + w.x * (vec3f(ps_grid(7u, uv), ps_grid(11u, uv), ps_grid(15u, uv)) - m) + d * vec3f(1., P[3], P[4]);
}

fn ps_linear(c: vec3f) -> vec3f { // Lab (D65) -> linear sRGB
  let y = (c.x + 16.) / 116.; let f = vec3f(y + c.y / 500., y, y - c.z / 200.);
  let t = vec3f(.95047, 1., 1.08883) * select((116. * f - 16.) * 27. / 24389., f * f * f, f > vec3f(6. / 29.));
  return clamp(vec3f(dot(t, vec3f(3.2404542, -1.5371385, -.4985314)), dot(t, vec3f(-.969266, 1.8760108, .041556)), dot(t, vec3f(.0556434, -.2040259, 1.0572252))), vec3f(0.), vec3f(1.));
}
