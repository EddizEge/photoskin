// The shield as geometry, in millimetres, built from code: 8 oak planks, a leather edge with stitches, a riveted iron rim and an iron boss.
// shield(THREE) returns a Group of meshes; nothing is loaded.

// seeded noise: every run builds the same shield
const mm = 0.001, TAU = Math.PI * 2;
const hs = (x, y = 0, z = 0) => { let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647 - 5); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const ease = (f) => f * f * (3 - 2 * f), limitTo = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => ease(limitTo((x - a) / (b - a)));
const noise = (x, y, s = 0) => { const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j), a = hs(i, j, s), b = hs(i + 1, j, s), c = hs(i, j + 1, s), d = hs(i + 1, j + 1, s); return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1; };

const hammer = (x, y, h, s = 0) => { x /= h; y /= h; const i = Math.floor(x), j = Math.floor(y); let wide = 9; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const u = i + a, v = j + b, dx = u + 0.15 + 0.7 * hs(u, v, s) - x, dy = v + 0.15 + 0.7 * hs(u, v, s + 9) - y, d = (dx * dx + dy * dy) * (0.75 + 0.6 * hs(u, v, s + 5)); if (d < wide) wide = d; } return Math.min(wide, 0.85); };

export const R = 402, dome = (r) => 17 * (1 - (r / 400) ** 2);

// a grid of points turned into triangles; f(i, j) returns x, y, z, u, v
function quilt(nu, nv, f, ek = {}) {
  const P = [], Q = [], K = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = f(i, j); P.push(a[0], a[1], a[2]); Q.push(a[3], a[4]); K.push(a[5] ?? 0); }
  const I = [], w = nu + 1; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; if ((i + j) & 1) I.push(a, b, d, a, d, c); else I.push(a, b, c, b, d, c); }
  return { P, Q, K, I, closed: ek.closed, nu, nv, ...ek };
}

// joins the patches of one part into a single mesh and works out its normals
function ag(THREE, patches, skin, lookName, flip = false) {
  const pos = [], nor = [], uvm = [], border = [], record = []; let t0 = 0;
  for (const y of patches) {
    const n = y.P.length / 3, N = new Float32Array(3 * n), keep = [];
    let toward = 0; const o = [0, 1, 2].map((k) => { let q = 0; for (let i = k; i < 3 * n; i += 3) q += y.P[i]; return q / n; });
    for (let t = 0; t < y.I.length; t += 3) { const [a, b, c] = [y.I[t], y.I[t + 1], y.I[t + 2]], p = (i, k) => y.P[3 * i + k], e = [0, 1, 2].map((k) => p(b, k) - p(a, k)), f = [0, 1, 2].map((k) => p(c, k) - p(a, k)), m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; toward += y.toward === 'dis' ? m.reduce((q, v, k) => q + v * (p(a, k) - o[k]), 0) : y.toward === 'back' ? -m[2] : y.toward ? m.reduce((q, v, k) => q + v * y.toward[k], 0) : m[2]; }
    const turned = toward < 0;
    for (let t = 0; t < y.I.length; t += 3) {
      let [a, b, c] = [y.I[t], y.I[t + 1], y.I[t + 2]]; if (turned) [b, c] = [c, b];
      const p = (i, k) => y.P[3 * i + k], e = [0, 1, 2].map((k) => p(b, k) - p(a, k)), f = [0, 1, 2].map((k) => p(c, k) - p(a, k)), m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (Math.hypot(...m) < 1e-7) continue; keep.push(a, b, c); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * i + k] += m[k];
    }
    if (y.closed) for (let j = 0; j <= y.nv; j++) { const a = j * (y.nu + 1), b = a + y.nu; for (let k = 0; k < 3; k++) { const s = N[3 * a + k] + N[3 * b + k]; N[3 * a + k] = N[3 * b + k] = s; } }
    if (y.apex) for (const j of [0]) { const s = [0, 0, 0]; for (let i = 0; i <= y.nu; i++) for (let k = 0; k < 3; k++) s[k] += N[3 * i + k]; for (let i = 0; i <= y.nu; i++) for (let k = 0; k < 3; k++) N[3 * i + k] = s[k]; }
    const q = [], tris = []; for (let t = 0; t < keep.length; t += 3) { tris.push(t0 + t / 3); for (let v = 0; v < 3; v++) { const i = keep[t + v], L = Math.hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2]) || 1; pos.push(y.P[3 * i] * mm, y.P[3 * i + 1] * mm, y.P[3 * i + 2] * mm); nor.push(N[3 * i] / L, N[3 * i + 1] / L, N[3 * i + 2] / L); q.push([y.Q[2 * i], y.Q[2 * i + 1]]); border.push(y.K[i]); } }
    const lo = [0, 1].map((k) => q.reduce((s, v) => Math.min(s, v[k]), 1e9)), hi = [0, 1].map((k) => q.reduce((s, v) => Math.max(s, v[k]), -1e9)); for (const v of q) { v[0] -= lo[0]; v[1] -= lo[1]; }
    record.push({ tris, q, w: hi[0] - lo[0], h: hi[1] - lo[1], texel: y.texel ?? 1 }); t0 += tris.length;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('border', new THREE.Float32BufferAttribute(border, 1)); g.userData.quilt = record;
  const m = new THREE.Mesh(g, skin); m.name = lookName; m.castShadow = m.receiveShadow = true; return m;
}

// plank widths in mm
const WIDTHS = [92, 101, 107, 96, 104, 99, 95, 90];
let hazir;
export function shieldNow(THREE) { hazir ??= build(THREE); return hazir.clone(); }
function build(THREE) {
  const M = (name, color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ name, color, roughness, metalness, side: THREE.FrontSide });
  const oak = M('oak planks', 0xa57a4a, 0.72), iron = M('iron', 0x5a5856, 0.55, 0.0), hide = M('leather', 0x6b4427, 0.78), thread = M('waxed thread', 0xc9b48c, 0.85);
  const G = new THREE.Group(); G.name = 'shieldNow'; const Rt = 389, plank = [], back = [];

  const top = WIDTHS.reduce((a, b) => a + b, 0); let x0 = -top / 2;
  WIDTHS.forEach((g, n) => {
    const xa = x0, xb = x0 + g; x0 = xb; const xc = (xa + xb) / 2, w2 = g / 2, rise = (hs(n, 3) - 0.5) * 1.5, slope = (hs(n, 4) - 0.5) * 0.013, cup = 0.45 + 0.55 * hs(n, 5), thick = 10;
    const section = [];
    for (const d of [1, 0.62, 0.3]) section.push([-1, d]); for (let i = 0; i <= 5; i++) section.push([-1, -i / 5]); const nf = Math.round((g - 8) / 2.1); for (let i = 1; i < nf; i++) section.push([i / nf * 2 - 1, 9]); for (let i = 5; i >= 0; i--) section.push([1, -i / 5]); for (const d of [0.3, 0.62, 1]) section.push([1, d]);
    const nu = 210, nv = section.length - 1;
    const spotNow = (i, j) => {
      const [s, d] = section[j], yy = (i / nu) * 2 - 1; let Y = Math.sqrt(Math.max(0, Rt * Rt - Math.min(Rt, Math.abs(xc + s * w2)) ** 2)); const y = yy * Y;
      const gap = 0.75 + 0.55 * noise(y / 70, n * 5 + (s > 0 ? 1 : 0) * 5, 21) + 0.35 * noise(y / 17, n * 5 + (s > 0 ? 1 : 0) * 5, 22) + 1.1 * Math.max(0, noise(y / 9, n * 9 + s, 23) - 0.62) * 2;
      const bevel = 1.7 + 0.9 * noise(y / 45, n * 7 + s, 31) + 0.5 * noise(y / 12, n * 7 + s, 32), ic = w2 - Math.max(0.15, gap); let x, z = 0;
      if (d === 9) x = s * (ic - bevel); else if (d <= 0) { const a = (-d * Math.PI) / 2; x = Math.sign(s) * (ic - bevel + bevel * Math.cos(a)); z = -bevel + bevel * Math.sin(a); } else { x = Math.sign(s) * ic; z = -bevel - d * (thick - bevel); }
      const X = xc + x, r = Math.hypot(X, y), face = d === 9 ? 1 : d <= 0 ? -d : 0;
      z += rise + slope * x - cup * (x / w2) ** 2 + face * (0.75 * (hammer(X + 300 * n, y * 0.36, 25, 40 + n) - 0.4) + 0.35 * noise(X / 40, y / 130, 50 + n));
      return [X, y, dome(r) + z, y];
    };
    const fromEdge = [0]; for (let j = 1; j <= nv; j++) { const a = spotNow(nu / 2, j - 1), b = spotNow(nu / 2, j); fromEdge.push(fromEdge[j - 1] + Math.hypot(a[0] - b[0], a[2] - b[2])); }
    plank.push(quilt(nu, nv, (i, j) => { const p = spotNow(i, j); return [...p.slice(0, 3), p[1], fromEdge[j]]; }, {}));
    back.push(quilt(12, 2, (i, j) => { const x = xc + (j - 1) * (w2 - 0.8), Y = Math.sqrt(Math.max(0, Rt * Rt - Math.min(Rt, Math.abs(x)) ** 2)), y = (i / 6 - 1) * Y; return [x, y, dome(Math.hypot(x, y)) - 10, y, -x]; }, { toward: 'back', texel: 0.4 }));
    if (n) back.push(quilt(12, 1, (i, j) => { const x = xa + (j * 2 - 1) * 4, Y = Math.sqrt(Rt * Rt - xa * xa), y = (i / 6 - 1) * Y; return [x, y, dome(Math.hypot(x, y)) - 9.4, y, x]; }, { texel: 0.4 }));
  });

  const box = (x, y, z, a, b, c, ol) => [[0, 1, 2, 1], [0, 1, 2, -1], [0, 2, 1, 1], [0, 2, 1, -1], [1, 2, 0, 1], [1, 2, 0, -1]].map(([p, q, k, s]) => { const m = [x, y, z], h = [a, b, c]; return quilt(1, 1, (i, j) => { const v = [...m]; v[p] += (i * 2 - 1) * h[p]; v[q] += (j * 2 - 1) * h[q]; v[k] += s * h[k]; return [...v, i * 2 * h[p], j * 2 * h[q]]; }, { toward: [0, 1, 2].map((q) => (q === k ? s : 0)), texel: ol }); });
  G.add(ag(THREE, plank, oak, 'planks'), ag(THREE, [...back, ...box(0, 0, -14, 16, 330, 9, 0.4)], oak, 'back and grip'));

  // leather edge: four strips that overlap, pressed down at every stitch
  const Rd = 349, advance = Math.round((TAU * Rd) / 14.6), stitchAngle = (k) => ((k + 0.12 * (hs(k, 71) - 0.5)) / advance) * TAU;
  const dimple = (r, a) => { const k = Math.round((a / TAU) * advance); let s = 0; for (const q of [k - 1, k, k + 1]) for (const u of [-1, 1]) { const m = ((q % advance) + advance) % advance, d = ((a - stitchAngle(m) + 9 * Math.PI) % TAU) - Math.PI, x = (d * Rd - u * 4.6), y = r - Rd; s += Math.exp(-(x * x + y * y) / 9); } return s; };
  const ic = (a) => 341.5 + 1.5 * noise(a * 21, 1, 61) + 0.8 * noise(a * 70, 1, 62) + 0.45 * Math.cos(a * advance) * (0.6 + 0.4 * noise(a * 9, 4, 66)), hides = [];
  for (let n = 0; n < 4; n++) {
    const a0 = 0.62 + (n * TAU) / 4, a1 = a0 + TAU / 4 + 0.03, nu = 300, choose = [[0, 0.1], [0, 0.45], [0.3, 0.85], [1, 1], [2.4, 1.06], [4.5, 1.02], [6, 1], [7.5, 1], [9, 1], [11, 1], [13.5, 1], [16, 1], [19, 1], [22, 1], [26, 1], [30, 1], [34, 1], [38, 0.95]];
    const f = (i, j) => { const uc = i === 0, a = uc ? a0 : a0 + ((i - 1) / (nu - 1)) * (a1 - a0), s = (a - a0) * Rd, lift = 2.3 * (1 - ss(3, 24, s)), [d, h] = choose[j], r = ic(a) + d; const rest = 2.5 + 0.35 * noise(a * 26, r / 14, 63) + 0.22 * noise(a * 90, r / 5, 64) + 0.25 * noise(a * 150, 3, 65); const X = r * Math.cos(a), Y = r * Math.sin(a); return [X, Y, dome(r) + 0.25 + (uc ? 0 : lift) * Math.min(1, h * 1.5) * (1 - ss(17, 27, d)) + (uc ? 0.15 : h) * rest - 1.15 * Math.min(1, dimple(r, a)) * h, -a * Rd - (uc ? 2 : 0), d - (j < 3 ? (3 - j) * 0.8 : 0), limitTo(1 - d / 26)]; };
    hides.push(quilt(nu, choose.length - 1, f));
  }
  G.add(ag(THREE, hides, hide, 'leather edge'));
  const stitch = []; for (let k = 0; k < advance; k++) {
    const a = stitchAngle(k), len = 4.9 + 0.5 * hs(k, 72), lateral = 0.16 * (hs(k, 73) - 0.5), rest = 1.15 + 0.2 * hs(k, 74);
    stitch.push(quilt(8, 12, (i, j) => { const t = (j / 12) * 2 - 1, b = (i / 8) * TAU, twist = 1 + 0.13 * Math.cos(2 * b + t * 9), q = rest * twist * Math.sqrt(Math.max(0.02, 1 - Math.max(0, Math.abs(t) - 0.75) ** 2 / 0.0625)), s = t * len, y = Math.cos(b) * q + s * lateral, z = Math.sin(b) * q * 0.85, r = Rd + y, A = a + s / Rd; return [r * Math.cos(A), r * Math.sin(A), dome(r) + 2.55 + 0.75 * (1 - t * t) - 2.2 * Math.abs(t) ** 5 + z, s, (i / 8) * 7]; }, { closed: true, toward: 'dis', texel: 1 }));
  }
  G.add(ag(THREE, stitch, thread, 'stitches'));

  // iron rim: four forged pieces, hammer marks included
  const irons = [], ds = [[0, 0.0], [0, 0.7], [0.5, 1.35], [1.5, 1.7], [4, 1.8], [6.5, 1.8], [9, 1.8], [11.5, 1.8], [14, 1.8], [16.5, 1.8], [19, 1.8], [21.5, 1.7], [24, 1.35], [26.2, 0.6], [28, -0.6], [29.4, -2.4], [30, -4.6], [30, -8], [30, -11], [29, -13.4], [27, -14.6], [22, -15], [14, -15]];
  for (let n = 0; n < 4; n++) {
    const a0 = 0.2 + (n * TAU) / 4, a1 = a0 + TAU / 4 + 0.012, nu = 280, fromEdge = [0]; for (let j = 1; j < ds.length; j++) fromEdge.push(fromEdge[j - 1] + Math.hypot(ds[j][0] - ds[j - 1][0], ds[j][1] - ds[j - 1][1]));
    const f = (i, j) => {
      const uc = i === 0, a = uc ? a0 : a0 + ((i - 1) / (nu - 1)) * (a1 - a0), s = (a - a0) * 388, [d, h] = ds[j], face = j > 1 && j < 18, lift = (uc ? 0 : 1.7) * (1 - ss(20, 46, s)), on = limitTo((h + 15) / 12);
      const r0 = 371.5 + 0.8 * noise(a * 11, 2, 81) + 0.4 * noise(a * 60, 2, 82), dis = 0.55 * noise(a * 9, 5, 83) + 0.35 * noise(a * 38, 5, 84); let r = r0 + d * (1 + (dis - (r0 - 371.5)) / 30 * (d / 30)), z = dome(Math.min(r, 396)) + 3.1 + (uc && h > -2 ? h - 1.5 : h);
      const c = face ? 1.25 * (0.42 - hammer(s + n * 700, fromEdge[j], 15.5, 85)) + 0.35 * (0.42 - hammer(s + n * 700, fromEdge[j], 7, 86)) : 0, e = d > 22 ? ss(22, 30, d) : 0;
      r -= c * e * -1 * -1; z += -c * (1 - e) * 1 + lift * on; if (e > 0) r += lift * e * (h > -12 ? 1 : 0.4);
      return [r * Math.cos(a), r * Math.sin(a), z, -a * 388 - (uc ? 1.5 : 0), fromEdge[j]];
    };
    irons.push(quilt(nu, ds.length - 1, f));
  }
  G.add(ag(THREE, irons, iron, 'iron rim'));

  const profile = []; for (const d of [0, 1]) profile.push([98.5, d * 1.7 - 0.2]); for (const r of [97.8, 96, 93, 90, 87, 84, 81, 78, 76]) profile.push([r, 1.9]); for (const [r, z] of [[74.5, 2.3], [73.2, 3.3], [72.2, 5], [71.4, 7.5]]) profile.push([r, z]); for (let i = 1; i <= 26; i++) { const b = (i / 26) * (Math.PI / 2); profile.push([71 * Math.cos(b) ** 0.86, 8 + 50 * Math.sin(b) ** 1.06]); } profile[profile.length - 1][0] = 0; profile.reverse();
  const along = [0]; for (let j = 1; j < profile.length; j++) along.push(along[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));
  const boss = quilt(150, profile.length - 1, (i, j) => { const a = (i / 150) * TAU, [r, z] = profile[j], last = profile.length - 1 - j, q = along[j]; const U = q * Math.cos(a), V = q * Math.sin(a), collar = r > 75 ? 1 : 0, rr = r + (last < 3 ? 1.1 * noise(3 * Math.cos(a) + 9, 3 * Math.sin(a) + 9, 91) + 0.5 * noise(9 * Math.cos(a) + 19, 9 * Math.sin(a) + 9, 92) : 0), c = (1.3 - 0.5 * collar) * (0.42 - hammer(U + 400, V + 400, 14.5, 93)) + 0.4 * noise(U / 38 + 7, V / 38 + 7, 94) * (1 - collar) + 0.5 * collar * noise(3.5 * Math.cos(a) + 5, 3.5 * Math.sin(a) + 5, 95);
    const e = j === 0 ? [0, 1] : (() => { const p = profile[Math.max(0, j - 1)], s = profile[Math.min(profile.length - 1, j + 1)], dx = s[0] - p[0], dz = s[1] - p[1], L = Math.hypot(dx, dz); return [-dz / L, dx / L]; })(), k = last < 1 ? 0 : 1; return [(rr - c * e[0] * k) * Math.cos(a), (rr - c * e[0] * k) * Math.sin(a), 17.6 + z - c * e[1] * k, U, V]; }, { closed: true, apex: true, texel: 1.15 });

  const bolts = [], rivet = (x, y, z, q, nx, ny, s) => { const b = Math.hypot(nx, ny, 1), n = [nx / b, ny / b, 1 / b], facets = Array.from({ length: 5 }, (_, k) => { const t = hs(s, k, 3) * TAU, e = 0.25 + 0.5 * hs(s, k, 4); return [Math.cos(t) * e, Math.sin(t) * e, 0.8 + 0.12 * hs(s, k, 5)]; });
    bolts.push(quilt(20, 9, (i, j) => { const a = (i / 20) * TAU, t = j / 9, lateral = t * (1 + 0.07 * Math.cos(a * 2 + s) + 0.05 * Math.cos(a * 3 + 2 * s)); let h = Math.sqrt(Math.max(0, 1 - t ** 2.4)); for (const [u, v, w] of facets) h = Math.min(h, w + 0.25 * (1 - (u * Math.cos(a) * t + v * Math.sin(a) * t) * 1.3) * 0.9 - 0.12); const X = Math.cos(a) * lateral * q, Y = Math.sin(a) * lateral * q, Z = h * q * 0.56 - (j === 9 ? 0.6 : 0); return [x + X + n[0] * Z, y + Y + n[1] * Z, z + Z * n[2] - (n[0] * X + n[1] * Y) / n[2], X * 1.15, Y * 1.15]; }, { closed: true, apex: true, texel: 1.6 })); };
  const count = 24; for (let k = 0; k < count; k++) { const a = 0.2 + 0.03 + ((k + 0.0) / count) * TAU + 0.02 * (hs(k, 5) - 0.5), r = 383 + 1.6 * (hs(k, 6) - 0.5), overlap = k % 6 === 0 ? 1.7 : 0; rivet(r * Math.cos(a), r * Math.sin(a), dome(r) + 4.5 + overlap, 6.6 + 0.7 * hs(k, 7), 0, 0, k + 1); }
  for (let k = 0; k < 8; k++) { const a = 0.28 + (k / 8) * TAU + 0.05 * (hs(k, 8) - 0.5), r = 86.5; rivet(r * Math.cos(a), r * Math.sin(a), 19.1, 6.3 + 0.6 * hs(k, 9), 0, 0, k + 60); }
  G.add(ag(THREE, [boss], iron, 'iron boss'), ag(THREE, bolts, iron, 'rivets'));
  return G;
}
