// Thin layers over a measured surface. The same functions as LAYERS_GLSL in layers.js; they take values you have read, so they fit any material.
//   readLayers('layers/layers.json') in layers.js gives the canvases A and B (copyExternalImageToTexture into rgba8unorm, build mipmaps) and `uniforms`
//   (24 vec4f): 0 paint amount, gloss, thickness, grain | 1 paint colour | 2 wear amount, relief, never, edge | 3 grime amount | 4 how fast grime covers |
//   5 colour of the dirt | 8..15 wear colours | 16..23 their cast. Colours are linear sRGB.
//   A = paint order, paint light and dark, grime. B = wear order, wear light and dark, wear hue. hand = r scraped, g dirt put on by hand (0, 0 without a brush).
// Per pixel:  let w = layers_weights(a, b, hand, h);  colour = layers_color(base, a, b, w);  roughness = layers_rough(r, a, w);
//             height = layers_height(h, b, B read 3 mip levels coarser .g, w)   (for a bump map, at three places)
@group(1) @binding(0) var<uniform> layers_u: array<vec4f, 24>;

fn layers_step(x: f32) -> f32 { let t = clamp(x, 0., 1.); return t * t * (3. - 2. * t); }

fn layers_weights(a: vec3f, b: vec3f, hand: vec2f, h: f32) -> vec3f {
  let e = layers_u[2].w; let never = layers_u[2].z; let p = layers_u[0].x; let v = layers_u[2].x; let g = layers_u[3].x;
  let grain = layers_u[0].w * (h - .5);
  let paint = layers_step((p * (never + e) - a.r - 1.3 * hand.r + grain * min(1., 6. * p * (1. - p) + 7. * hand.r * (1. - hand.r))) / e);
  let wear = layers_step((v * (1. + e) - b.r - grain * min(1., 6. * v * (1. - v))) / e);
  let grime = a.b * layers_step((g * (1. + e) - 1. + a.b) / e) + max(g - 1., 0.) * (.5 * a.b + .1 + .6 * max(.5 - h, 0.));
  return vec3f(paint, wear, max(grime * (1. - .9 * hand.r), hand.g * (.42 - .5 * (h - .5))));
}

fn layers_table(at: i32, v: f32) -> vec3f {
  let x = clamp(v, 0., 1.) * 7.; let i = min(i32(x), 6);
  return mix(layers_u[at + i].rgb, layers_u[at + i + 1].rgb, x - f32(i));
}

fn layers_color(base: vec3f, a: vec3f, b: vec3f, w: vec3f) -> vec3f {
  var c = mix(base, max(layers_table(8, b.g) + (b.b * 2. - 1.) * layers_table(16, b.g), vec3f(0.)), w.y);
  c = mix(c, layers_u[1].rgb * 2. * a.g * a.g, w.x);
  let through = exp(-w.z * layers_u[4].rgb);
  return c * through + layers_u[5].rgb * (1. - through);
}

fn layers_rough(rough: f32, a: vec3f, w: vec3f) -> f32 {
  var r = mix(rough, min(rough + .12, 1.), w.y);
  r = mix(r, clamp(1. - .8 * layers_u[0].y + .25 * (.7 - a.g), .08, 1.), w.x);
  return mix(r, .95, min(1.6 * w.z, 1.));
}

fn layers_height(height: f32, b: vec3f, far: f32, w: vec3f) -> f32 {
  let h = mix(height, .5 + .5 * (height - .5) + layers_u[2].y * (b.g - far), w.y);
  return mix(h, .5 + .5 * (h - .5), w.x) + layers_u[0].z * w.x;
}
