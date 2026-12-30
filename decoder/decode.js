// Table -> pixels. No dependencies. Mirrors decode.wgsl line by line.
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const HEAD = 24, STROKE = 7, CUT = Math.exp(-4.5);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Table (parsed JSON) -> one Float32Array. Upload it as the storage buffer of decode.wgsl, or pass it to sample(). */
export function pack(t) {
  const num = (s) => Array.from(s, (c) => CHARS.indexOf(c)), cols = 16, count = num(t.count), rows = count.length / cols;
  const out = new Array(HEAD).fill(0), d = num(t.strokes);
  out.splice(0, 7, cols, rows, (t.mm[1] / t.mm[0]) * cols, t.link[0], t.link[1], t.grain[0], t.grain[1]);
  'Lab'.split('').forEach((c, i) => {
    const [gx, gy, lo, hi, s] = t[c], v = num(s).map((q) => lo + (q / 63) * (hi - lo));
    out.splice(7 + i * 4, 4, gx, gy, out.length, v.reduce((a, b) => a + b, 0) / v.length);
    out.push(...v);
  });
  out[19] = out.length;
  let at = 0;
  for (const n of count) { out.push(at, n); at += n; }
  out[20] = out.length;
  count.forEach((n, tile) => {
    for (; n > 0; n--) {
      const [x, y, k, q] = d.splice(0, 4), j = k - t.round.length, e = (q - 32) / 31;
      const [a, l] = j < 0 ? [t.round[k], t.round[k]] : t.long[Math.floor(j / 12)], th = j < 0 ? 0 : ((j % 12) * Math.PI) / 12;
      out.push((tile % cols) + (x + 0.5) / 64, Math.floor(tile / cols) + (y + 0.5) / 64, Math.cos(th) / l, Math.sin(th) / l, l / a, Math.sign(e) * e * e * t.amp, 0);
    }
  });
  return new Float32Array(out);
}

function grid(P, h, u, v) { // cubic B-spline
  const gx = P[h], gy = P[h + 1], o = P[h + 2], x = u * gx - 0.5, y = v * gy - 0.5, i = Math.floor(x), j = Math.floor(y);
  const w = (f) => [(1 - f) ** 3, 3 * f ** 3 - 6 * f * f + 4, -3 * f ** 3 + 3 * f * f + 3 * f + 1, f ** 3], wx = w(x - i), wy = w(y - j);
  let s = 0;
  for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) s += wx[a] * wy[b] * P[o + clamp(j + b - 1, 0, gy - 1) * gx + clamp(i + a - 1, 0, gx - 1)];
  return s / 36;
}

function hash(i, j, seed) {
  let q = (Math.imul(i, 0x9e3779b1) + Math.imul(j, 0x85ebca77) + Math.imul(seed, 0x3c6ef372)) >>> 0;
  q = Math.imul(q ^ (q >>> 15), 0x2c1b3c6d) >>> 0;
  q = Math.imul(q ^ (q >>> 12), 0x297a2d39) >>> 0;
  return ((q ^ (q >>> 15)) >>> 0) / 2147483648 - 1;
}

function noise(x, y, seed) {
  const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f *= f * (3 - 2 * f); g *= g * (3 - 2 * g);
  return (hash(i + 1, j + 1, seed) * (1 - f) + hash(i + 2, j + 1, seed) * f) * (1 - g) + (hash(i + 1, j + 2, seed) * (1 - f) + hash(i + 2, j + 2, seed) * f) * g;
}

/** Lab colour at u, v (0..1, top left origin). mix = weight of [grid variation, strokes, grain]. */
export function sample(P, u, v, mix = [1, 1, 1]) {
  const x = u * P[0], y = v * P[2], tx = clamp(Math.floor(x), 0, P[0] - 1), ty = clamp(Math.floor(y), 0, P[1] - 1);
  let d = 0;
  for (let j = Math.max(0, ty - 1); j <= Math.min(P[1] - 1, ty + 1); j++) for (let i = Math.max(0, tx - 1); i <= Math.min(P[0] - 1, tx + 1); i++) {
    const h = P[19] + 2 * (j * P[0] + i);
    for (let n = 0, o = P[20] + P[h] * STROKE; n < P[h + 1]; n++, o += STROKE) {
      const dx = x - P[o], dy = y - P[o + 1], a = dx * P[o + 2] + dy * P[o + 3], b = (dy * P[o + 2] - dx * P[o + 3]) * P[o + 4], q = a * a + b * b;
      if (q < 9) d += P[o + 5] * (Math.exp(-0.5 * q) - CUT);
    }
  }
  const n = P[0] * 32;
  d = d * mix[1] + mix[2] * (P[5] * noise(u * n - 0.5, (y / P[0]) * n - 0.5, 1) + P[6] * noise((u * n) / 2 - 0.5, ((y / P[0]) * n) / 2 - 0.5, 2));
  const c = [0, 1, 2].map((i) => P[10 + i * 4] + mix[0] * (grid(P, 7 + i * 4, u, v) - P[10 + i * 4]));
  return [c[0] + d, c[1] + P[3] * d, c[2] + P[4] * d];
}

/** CIE Lab (D65) -> linear sRGB, 0..1 */
export function labToLinear([L, a, b]) {
  const y = (L + 16) / 116, g = (f, w) => w * (f > 6 / 29 ? f ** 3 : ((116 * f - 16) * 27) / 24389);
  const X = g(y + a / 500, 0.95047), Y = g(y, 1), Z = g(y - b / 200, 1.08883);
  return [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z].map((v) => clamp(v, 0, 1));
}

export const encode = (v) => (v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v);

/** Table -> { width, height, data } ready for new ImageData(data, width). */
export function decode(table, width = 512, mix) {
  const P = pack(table), height = Math.max(1, Math.round((width * table.mm[1]) / table.mm[0])), data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) {
    const c = labToLinear(sample(P, (x + 0.5) / width, (y + 0.5) / height, mix));
    for (let i = 0; i < 3; i++) data[o + i] = encode(c[i]) * 255 + 0.5;
    data[o + 3] = 255;
  }
  return { width, height, data };
}

/** grid() for a whole block of pixels: the same curve, rows first. */
function gridMap(P, h, us, vs) {
  const gx = P[h], gy = P[h + 1], o = P[h + 2], W = us.length, out = new Float32Array(W * vs.length), row = new Float32Array(gx);
  const w = (z) => { const i = Math.floor(z), f = z - i; return [i, (1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (-3 * f ** 3 + 3 * f * f + 3 * f + 1) / 6, f ** 3 / 6]; }, X = us.map((u) => w(u * gx - 0.5));
  vs.forEach((v, y) => {
    const q = w(v * gy - 0.5); row.fill(0); for (let b = 0; b < 4; b++) { const j = o + clamp(q[0] + b - 1, 0, gy - 1) * gx; for (let i = 0; i < gx; i++) row[i] += q[b + 1] * P[j + i]; }
    for (let x = 0; x < W; x++) { const c = X[x], i = c[0]; out[y * W + x] = c[1] * row[clamp(i - 1, 0, gx - 1)] + c[2] * row[clamp(i, 0, gx - 1)] + c[3] * row[clamp(i + 1, 0, gx - 1)] + c[4] * row[clamp(i + 2, 0, gx - 1)]; }
  });
  return out;
}

/** surface.json from "unwrap.py --as code" -> plain arrays, size x size: L*a*b*, detail (-1..1, a stand-in for height), roughness. */
export function surfaceArrays(s, size = 1024) {
  const N = size, L = new Float32Array(N * N * 3), D = new Float32Array(N * N), R = new Float32Array(N * N).fill(0.8), any = Object.values(s.parts)[0].lab;
  for (let i = 0; i < N * N; i++) L.set(any, 3 * i);
  for (const p of s.pieces) {
    const P = pack({ ...p, round: s.round, long: s.long }), [x0, y0, w, h] = p.at.map((v) => v * N), pad = 3, px = w / P[0], X0 = Math.max(0, Math.floor(x0) - pad), X1 = Math.min(N, Math.ceil(x0 + w) + pad), Y0 = Math.max(0, Math.floor(y0) - pad), Y1 = Math.min(N, Math.ceil(y0 + h) + pad), W = X1 - X0, d = new Float32Array(W * (Y1 - Y0));
    const n = (P.length - P[20]) / STROKE, near = 0.7 / px; // strokes thinner than a pixel of this map would flicker
    for (let i = 0, o = P[20]; i < n; i++, o += STROKE) {
      const [a, b, c, e, f, g] = P.subarray(o, o + 6), l = 1 / Math.hypot(c, e), t = Math.max(l / f, near), k = g * Math.min(1, l / f / t), r = 3 * Math.max(l, t), cx = a * px + x0, cy = b * px + y0;
      for (let y = Math.max(Y0, Math.floor(cy - r * px)); y < Math.min(Y1, cy + r * px); y++) for (let x = Math.max(X0, Math.floor(cx - r * px)); x < Math.min(X1, cx + r * px); x++) {
        const u = (x + 0.5 - cx) / px, v = (y + 0.5 - cy) / px, q = (u * c + v * e) ** 2 + ((v * c - u * e) * (l / t)) ** 2; if (q < 9) d[(y - Y0) * W + x - X0] += k * (Math.exp(-0.5 * q) - CUT);
      }
    }
    const m = P[0] * 32, us = Array.from({ length: W }, (_, i) => clamp((X0 + i + 0.5 - x0) / w, 0, 1)), vs = Array.from({ length: Y1 - Y0 }, (_, i) => clamp((Y0 + i + 0.5 - y0) / h, 0, 1)), G = [7, 11, 15].map((k) => gridMap(P, k, us, vs)); let e2 = 0;
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      const u = us[x - X0], v = vs[y - Y0], o = y * N + x, z = (y - Y0) * W + x - X0, q = d[(y - Y0) * W + x - X0] + P[5] * noise(u * m - 0.5, ((v * P[2]) / P[0]) * m - 0.5, 1) + P[6] * noise((u * m) / 2 - 0.5, ((v * P[2]) / P[0] / 2) * m - 0.5, 2);
      L[3 * o] = G[0][z] + q; L[3 * o + 1] = G[1][z] + P[3] * q; L[3 * o + 2] = G[2][z] + P[4] * q; D[o] = q; R[o] = s.parts[p.part].rough; e2 += q * q;
    }
    const sd = 3 * Math.sqrt(e2 / (W * (Y1 - Y0))) + 1e-3; for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const o = y * N + x; D[o] = clamp(D[o] / sd, -1, 1); R[o] = clamp(R[o] * (1 - 0.16 * D[o]), 0.05, 1); }
  }
  return { L, D, R };
}

/** The same as canvases { color, rough, height }, ready for apply() in helpers/three-capture.js. */
export function decodeSurface(s, size = 1024) {
  const N = size, { L, D, R } = surfaceArrays(s, N);
  const paint = (f) => { const c = document.createElement('canvas'); c.width = c.height = N; const cx = c.getContext('2d'), im = cx.createImageData(N, N); for (let i = 0; i < N * N; i++) { const v = f(i); for (let k = 0; k < 3; k++) im.data[4 * i + k] = v[k] * 255 + 0.5; im.data[4 * i + 3] = 255; } cx.putImageData(im, 0, 0); return c; };
  return { color: paint((i) => labToLinear(L.subarray(3 * i, 3 * i + 3)).map(encode)), rough: paint((i) => [R[i], R[i], R[i]]), height: paint((i) => { const v = 0.5 + 0.5 * D[i]; return [v, v, v]; }) };
}
