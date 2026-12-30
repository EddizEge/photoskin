# Taking the surface to another renderer: picture maps

The normal way of this skill ends in one text file (`as_code.py`) that only three.js with WebGLRenderer draws. For a game engine, an export or WebGPU use the maps that file is made from.

```
python scripts/unwrap.py shots --out maps              # color.webp, rough.png, height.png, ao.png
python scripts/shrink.py maps --out maps_small         # the smallest WebP / AVIF that keeps the measured detail
```

```js
import { apply } from './three-capture.js';
import { loadDetail } from './detail.js'; // decoder/detail.js; leave this and `detail` out without close-ups of materials
await apply(THREE, model, { color: 'maps/color.webp', rough: 'maps/rough.png', height: 'maps/height.png', ao: 'maps/ao.png' }, { detail: await loadDetail(THREE, 'maps/maps.json') });
```

- Always pass `ao`: the light taken out of the photos took the dark corners along, this map brings them back. It works on environment and ambient light, so the scene needs some.
- `detail` keeps the surface sharp however close the camera comes, with one 512 px picture per material; the maps can then be 1024 (`--size 1024`). Without a shader of your own (another engine, an export):
  `unwrap.py --detail baked` draws it into the maps. With `detail`, `rough.png` also carries two helper channels (red, blue); do not turn it grey.
- Where a photo saw a face well it stays as it is and only gains what is finer than a pixel. Faces seen at more than about 60 degrees, or not at all, get their fine band from the close-up.
- Do not flatten, repaint or "clean" the maps by hand: it costs more detail than it repairs. If a place is wrong, ask for a photo of that side again.
- `shrink.py` tries WebP and AVIF at full, half and quarter size and keeps the smallest file whose detail still holds (band match >= 0.95, strength 0.9-1.1), or the original. Show the user the table it prints.
  Download size is not memory on the card; only a smaller picture size saves memory.
- `unwrap.py --as code` is the older text form: colour, roughness and height as tables for `decodeSurface()` in `decoder/decode.js`. No layers, about 5 seconds to draw at 2048 px, softer near by.

## A second round

`node helpers/shoot.mjs <url> --out shots2 --call "measureAgain()"` with the maps on the model, then `python scripts/unwrap.py shots --out maps2 --shot shots2` puts back what the renderer lost. Two rounds are enough.
The better maps can be turned into text as well: `python scripts/as_code.py shots --maps maps2 --out code2`.

## Two finished looks with a slider

```
python scripts/unwrap.py shots --out maps_old --variant old --first maps      # also writes order.png: which place changes first
```

```js
const old = { color: 'maps_old/color.webp', rough: 'maps_old/rough.png', height: 'maps_old/height.png', order: 'maps_old/order.png' };
const skin = await apply(THREE, model, maps, { looks: { old } });
skin.mix('old', 0.4); // 0 = first look, 1 = old; the most changed places arrive first. Render again after each call.
```

Later looks lie on top of earlier ones (`{ old, green }`: paint over old wood). Two looks fit into one material.

## Paint, wear and dirt as layers over the maps

1. `python scripts/layers.py maps --paint maps_green --wear maps_old --grime maps_old --out layers --sheet check.png`
   takes the coat, the wear and the dirt out of the variants and compares the result with them. On STOP keep the full maps and use `looks`.
2. `const skin = await apply(THREE, object, maps, { layers: await loadLayers(THREE, 'layers/layers.json') })`, `loadLayers` from `decoder/layers.js` (WebGPU: `decoder/layers.wgsl`).
3. `skin.set(...)` and `skin.brush(...)` as with the text file.

Layers pay off from the second look on. Up close they are softer than the full maps: show the user both.

Where layers lose:
- **Close up they are softer,** and small differences of hue inside the old surface and the paint get lost.
- **One coat, one colour.** A pattern, two paints or a sticker do not fit; the script compares and refuses.
- **Relief is worked out from light and dark,** not taken from the look's own height map.
- **What lies under thick dirt is a guess:** the usual old surface is put there.
- **For one look they save nothing.** They pay off when many colours and ages of the same object are needed.
