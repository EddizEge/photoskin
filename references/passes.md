# The frames, for any renderer

`helpers/three-capture.js` writes these for three.js. Any other renderer can take part by writing the same files into one
folder. `python scripts/shots.py <folder>` checks them.

For every camera, all frames in the same size, square is easiest, 1024 px or more, the object filling about 85% and some
plain backdrop around it:

| Frame | What to draw | Watch out |
|---|---|---|
| `<view>_beauty.png` | the model as it is, soft light, plain backdrop in a colour the object does not have | no tone mapping, no bloom, no depth of field |
| `<view>_light.png` | the same light on the same shape, every material replaced by matt white | keep the brightest spot below 255; include shadows and corner darkening if you can |
| `<view>_uv.png` | red = u, green = v, blue = 1 on the object, 0 elsewhere | **16 bits per channel, no antialiasing, no sRGB curve** |
| `<view>_mask.png` | white object on black | |
| `<view>_part.png` | number of the material as a grey value, 1, 2, 3 ... | optional, one material without it |
| `<view>_normal.png` | surface direction as the camera sees it: x right, y up, z to the camera, `n * 0.5 + 0.5` | optional, but the photo's light is matched much better with it |

A browser canvas and many engines only save 8 bits. Then write uv as two pictures, `"uv": ["front_u.png", "front_v.png"]`, each
with the high byte in red, the low byte in green and 255 in blue on the object: `x = round(u * 65535); red = x >> 8; green = x & 255`.
A numpy file `(height, width, 3)` with u, v, 1 works too. Blender: a Shader AOV or an Emission of the UV node, view transform *Raw*, PNG 16 bit.

**uv must not overlap.** Two places on the same uv spot would share one colour. Row 0 of the finished map is v = 0; textures that
start at the bottom need the map turned upside down (three.js: `flipY = false`).

**A camera for a small part** (optional): one more view with `"close": true`, `"shows": ["rivet"]`, the part at about half of the frame, and `<view>_focus.png`, white
where the small part itself is seen. `"twins": ["close_1_uv2.png", ...]`: the same frame once more for every equal part, with the uv of that one. Give such parts more room in the uv layout.

`shots.json`:

```json
{ "version": 1,
  "what": "a round oak shield",
  "atlas": { "mm": 2296.7, "part": "atlas_part.png" },
  "parts": [ { "id": 1, "name": "wood", "kind": "solid", "color": "#a9743f", "roughness": 0.7 } ],
  "views": [ { "name": "front", "yaw": 0, "pitch": 14, "mm_per_px": 1.19, "beauty": "front_beauty.png", "light": "front_light.png",
               "uv": "front_uv.png", "mask": "front_mask.png", "part": "front_part.png", "normal": "front_normal.png" } ] }
```

- `mm_per_px`: `2 * distance * tan(fov / 2) / image height`, in mm, at the middle of the object. Everything in millimetres depends on it.
- `yaw`: how far the camera walked to its right around the object, in degrees. `pitch`: how far above. Only `shape.py` needs them.
- `kind`: `solid`, `clear` (glass) or `mirror` (polished metal). Only solid parts get a pattern.
- `atlas` is optional. `mm` is what the whole width of the map covers on the object. `part` is the uv layout with part numbers as grey
  values, row 0 = v 0; without it only seen places are filled. `charts` (x, y, w, h of the flat pieces, 0..1) makes `--as code` smaller.
