// A surface that never repeats, from a small sample. The same as ENDLESS_GLSL in endless.js, whose prepareEndless() fills the bindings:
//   gauss -> rgba8unorm with mipmaps, lut -> rgba16float (65 x levels, no mipmaps), uniforms -> 96 bytes. Two samplers: repeat for the sample,
//   clamp for the table. Set endless_u[3].w to the maxAnisotropy of endless_repeat (1 if you do not set one).
@group(0) @binding(0) var endless_map: texture_2d<f32>;
@group(0) @binding(1) var endless_lut: texture_2d<f32>;
@group(0) @binding(2) var endless_repeat: sampler;  // repeat, linear, mipmap linear
@group(0) @binding(3) var endless_clamp: sampler;   // clamp to edge, linear
@group(0) @binding(4) var<uniform> endless_u: array<vec4f, 6>;

fn endless_hash(c: vec2i, seed: u32) -> f32 {
  var q = u32(c.x) * 0x9e3779b1u + u32(c.y) * 0x85ebca77u + seed * 0x3c6ef372u;
  q = (q ^ (q >> 15u)) * 0x2c1b3c6du;
  q = (q ^ (q >> 12u)) * 0x297a2d39u;
  return f32((q ^ (q >> 15u)) >> 8u) / 16777216.;
}

fn endless_piece(c: vec2i, p: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
  let r = endless_hash(c, 1u);
  var q = p + r * endless_u[4].xy; var gx = dx; var gy = dy;
  if (endless_u[4].z < .5) {
    q = p;
    if (endless_u[4].w > .5) {
      let a = endless_hash(c + vec2i(7919, 0), 1u) * 6.2831853; let m = mat2x2f(cos(a), sin(a), -sin(a), cos(a));
      q = m * (p - vec2f(f32(c.x) + f32(c.y) * .5, f32(c.y) * .8660254) / endless_u[0].w); gx = m * dx; gy = m * dy;
    }
    q += vec2f(r, endless_hash(c, 2u));
  }
  return textureSampleGrad(endless_map, endless_repeat, q, gx, gy).rgb;
}

// p counts sample widths, y down; dx, dy = dpdx(p), dpdy(p). -> linear sRGB
fn endless(p: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
  let q = vec2f(p.x - p.y * .57735027, p.y * 1.1547005) * endless_u[0].w; let f = fract(q); let i = vec2i(floor(q));
  let up = f.x + f.y < 1.; let o = select(vec2i(1), vec2i(0), up);
  let w = pow(select(vec3f(f.x + f.y - 1., 1. - f.x, 1. - f.y), vec3f(1. - f.x - f.y, f.x, f.y), up), vec3f(endless_u[1].w));
  var g = w.x * endless_piece(i + o, p, dx, dy) + w.y * endless_piece(i + vec2i(1 - o.x, o.y), p, dx, dy) + w.z * endless_piece(i + vec2i(o.x, 1 - o.y), p, dx, dy);
  g = (g - .5 * (w.x + w.y + w.z)) / length(w) + .5;
  let n = endless_u[2].w; let a = dot(dx, dx) * n * n; let b = dot(dy, dy) * n * n;
  let far = max(max(a, b), 1.); let near = max(min(a, b), far / (endless_u[3].w * endless_u[3].w));
  let k = endless_u[5].x; let row = (clamp(.25 * log2(far * max(near, 1.)), 0., endless_u[5].y - 1.) + .5) / endless_u[5].y;
  g = (clamp(g, vec3f(0.), vec3f(1.)) * (k - 1.) + .5) / k;
  let c = endless_u[0].xyz + textureSampleLevel(endless_lut, endless_clamp, vec2f(g.x, row), 0.).r * endless_u[1].xyz
    + textureSampleLevel(endless_lut, endless_clamp, vec2f(g.y, row), 0.).g * endless_u[2].xyz + textureSampleLevel(endless_lut, endless_clamp, vec2f(g.z, row), 0.).b * endless_u[3].xyz;
  return clamp(c, vec3f(0.), vec3f(1.));
}
