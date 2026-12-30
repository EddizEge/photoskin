// node parity.mjs table.json width out.f32  -> Lab floats from decode.js, for test.py (surface.json: the whole square map)
import { readFileSync, writeFileSync } from 'node:fs';
import { pack, sample, surfaceArrays } from '../decoder/decode.js';
const [table, width, out] = process.argv.slice(2), t = JSON.parse(readFileSync(table, 'utf8')), w = +width;
if (t.pieces) writeFileSync(out, surfaceArrays(t, w).L);
else {
  const P = pack(t), h = Math.round((w * t.mm[1]) / t.mm[0]), f = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f.set(sample(P, (x + 0.5) / w, (y + 0.5) / h), (y * w + x) * 3);
  writeFileSync(out, f);
}
