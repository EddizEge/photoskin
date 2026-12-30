---
name: photoskin
description: Give a plain 3D model a detailed, believable surface. Renders the user's own model (three.js or any renderer) from several sides, gets "the real photo of exactly this render" from an image generator (agy / Gemini, any other tool, or the user's camera), checks that it fits, measures them on the model's uv, removes the light, and writes the surface as code: one text file of numbers and a small shader, no picture files. Colour, paint, age, dirt and scratches change while the page runs. Use for "make this shield look real", "my render looks too smooth", "texture this model", "make it look old", "show it painted", "let people pick the colour", "match this photo", "no textures, only code", for a 3D product page, landing page or browser game in three.js that must stay small, for measuring a face in millimetres from many views, a flat material patch as code, a blind test of render against photo, and a tiled wall, floor or leather texture that visibly repeats.
---

# PhotoSkin

Experimental; three.js pages only, no GLB import or export yet.<br>
**The idea: render first, then get the photo of that render.** Do not start from a random reference picture. The camera is the user's own, so photo and render lie on top of each other, and the difference is a number instead of an opinion.
The photos are only measured. What ships is text: a table of numbers and the shader that draws it.

## The rule for people comes first

Only a person who does not exist, the user, or someone who has given explicit permission. No celebrities, no stock or social media pictures, no real person under 18.
If a generated face resembles someone recognisable, stop. No identification, no impersonation. Prompts for faces say "an invented person who does not exist". Nothing here detects facial points, and you do not add it.

## Which way

| The user has | Go |
|---|---|
| a model that looks plain (a shield, a prop, a product) | **A. The whole object**, below |
| a face, or a shape that must be right in mm | `references/faces.md`, then A |
| a flat patch of material for a shader | **B. Flat patch** |
| a wall, floor, hide or peel that repeats when tiled | **C. Endless surface** |
| a colour, an age or scratches that change while the page runs | A, then **D. Paint, age, dirt** |
| another renderer (game engine, export, WebGPU) | A to step 4, then `references/textures.md`: the same surface as picture files |
| a feeling that something is off | step 6 alone, then the blind test |

The scripts sit in this skill's folder; call them by full path from the user's project: `python "<skill folder>/scripts/check.py" ...`
(`python3` on macOS and Linux). They need Python 3.9+, numpy and Pillow; ask before installing. Each has `--help`, prints `STOP: reason` and
returns 2 when the input cannot give a true answer. Pass the reason on, do not work around it.

## A. The whole object

**1. Capture.** For three.js (r151+, WebGLRenderer) copy `helpers/three-capture.js` into the project and add one line to the page:

```js
import { capture } from './three-capture.js';
window.measureShots = () => capture(THREE, model, { unit: 1000, count: 6 }); // unit = mm per scene unit
```

`node "<skill folder>/helpers/shoot.mjs" http://localhost:5173/ --out shots` runs it in an invisible Chrome or Edge (Node 22+,
installs nothing). Without Node: `download(await capture(...))` in the page saves a zip, which every script accepts. Another renderer: write the
frames described in `references/passes.md`. Then `python scripts/shots.py shots` checks everything and names the materials.

- `unit` must be right, or every millimetre is wrong.
- Give materials names ("wood", "iron"), one material per real material.
- **Small parts that people will look at (buckles, knobs, locks, handles, corner caps) need a camera of their own**, or they stay smeared: add `closeups: 'auto'`, or name them by mesh
  or material: `closeups: [['buckle', 'loop'], ['corner', 'lock'], 'handle']` (an inner list = one picture shows them together). Equal parts share a picture: two buckles or eight corners
  cost one. They come as views `close_1`, `close_2`..., one more picture each. From then on pass the same `closeups` to `apply()` and to every later `capture()`, because these parts get
  more room in the atlas. An object of few large pieces does not need any.
- **Glass and polished metal have no pattern to copy.** The scripts leave such parts alone. Say so, and set thickness, `ior`, `transmission` and `roughness` by hand,
  comparing with step 6. If the whole object is glass or chrome, this skill is the wrong tool. Glazed ceramic, enamel, brushed or tarnished metal are fine.

**2. Is there something that draws the pictures?** Check `agy --version` before the first render. If agy is missing or not signed in, stop and tell the user: the pictures are drawn by Google Gemini through `agy`, the Antigravity CLI
(https://antigravity.google/), on their own Google account; a paid Google AI plan (Pro or Ultra) is recommended, this skill was made and tested on a paid plan; the free plan has a weekly limit and was not tried.
Installing and signing in is theirs to do. Offer the two ways without it: `--manual` (their own pictures) and `--cmd` (another generator). The first look takes up to 10 pictures, a few more with retries; each further look up to 6.

**Then ask before anything leaves the computer.** Tell the user, in these words or better: the pictures of the model go to Google (through agy, on *their* quota) or to the tool they name;
how many pictures (one per view, 6 by default, plus close-ups and retries, and one more per material, up to 4, for its fine detail); that the result is an invented material, not a scan. Wait for a yes. After 6 pictures the script stops; ask again
before raising `--limit`.

**3. Generate.**

```
python scripts/generate.py shots --what "a round oak shield with a leather band and an iron rim" \
  --part "wood=solid oak, oiled, straight grain along every board" --part "iron=hammered iron, slightly tarnished" --tool agy --yes
```

`--cmd "mytool {prompt} {image} {out}"` for any other generator, `--manual` when the user uploads by hand. The more exact `--what` and `--part`, the better; take the words from the
user. Try `--count 1` first and show it: one picture already dresses the whole object. From the second view on, the picture sent already carries the first photo's surface, so the views agree;
sides that the photos already show well are skipped.
Never log in or out, change settings or update agy for the user. "No capacity" (503) is common; the script waits and asks again. Finished views are kept, so run the same line later.
- **Slow is normal.** One picture takes one to eight minutes. Start the line in the background, put no shorter time limit of your own around it, and do other work meanwhile. An answer of "no capacity"
  made no picture and does not count against a number the user allowed.
- **Only a few pictures allowed?** Spend them on views of the model through this script, not on scans of a flat material. `--views right,back,left,back_left` is the least that covers an object seen from all
  around. Two pictures see less than half of a hollow object and the rest is a visible blur; say that before you start.
- **No picture came at all? Stop there**, say so, and offer to run the same line later. Without photos this skill adds nothing; a material painted by hand is then the honest offer.
- **One flat close-up per material comes last** (`--swatches on`, the default; up to 4, one or two tries each, on top of `--limit`). In a picture of the whole object the material is a few hundred pixels
  wide, so its pores and fibres are missing. The script cuts the sharpest flat patch out of the accepted photos, asks for the macro photo of exactly that patch, and measures its real size by laying it
  back on the patch; one that does not match is refused. Tell the user the number: views + materials.
  Switch it off (`--swatches off`) when nobody comes close, when the user allows fewer than about six pictures (views first: a side no photo sees stays the weakest spot), or for painted, printed and
  glazed surfaces without a grain. `--swatches only` adds them later.

**4. Check** happens inside `generate.py`; for own photos: `python scripts/check.py shots front --photo mine.jpg` (`--turn` if hand-held). A picture that moved or
reshaped the object, or left part of it as plain as the drawing, is asked for again, at most twice, with a stricter text, then that side is left out. Report left-out sides. Look at the pictures yourself too:
a fitting outline does not tell you that a drawer became a door. Small parts may sit a few pixels off (a rounder corner, a shorter strap): such a picture passes,
and `unwrap.py` drops the pixels along borders that belong to the part next door or to the backdrop.

**5. Turn the photos into text and put it on.**

```
python scripts/as_code.py shots --out code                            # writes code/surface.json, 470 KB of text (280 KB as gzip), 780 KB for wood and crust; no picture in it
python scripts/as_code.py shots --out code --wear old --paint green   # with the variants of step 7: the age, the dirt and the coat as well; about 2.3 times the text
```

```js
import { apply } from './three-capture.js';
import { loadSurface } from './surface.js'; // decoder/surface.js; three.js r163+, WebGLRenderer
const table = await (await fetch('code/surface.json')).json();
const skin = await apply(THREE, model, null, { code: loadSurface(THREE, renderer, table, { unit: 1000 }) });
```

- The strokes are searched on the graphics card, in the same invisible browser as the capture: a minute or two on an idle machine. Without one, or with `--cpu`, the processor does it, and that takes many minutes:
  start it in the background. The search is kept in `code/work`, so another `--fine` takes seconds. `--kb` sets the strokes: 400 by itself, 700 when a third of the surface is wood or crust, whose fine lines look waxy with fewer.
- **What is measured and what is made up.** The table holds what the photos show, down to about two texels of a 2048 atlas: a stitch, a scratch, a growth ring, a stain. Finer than that nothing is stored: the shader
  makes pores, grain, brush lines or blisters, with the strength, direction and colour measured on the close-up of the material. The right character, not the same lines.
- The script prints which generator each material got (`wood hide metal glaze crust crumb cloth`, by the words in its name; for cloth it measures the threads in the photo). **A material without one gets even noise** with the measured strength; tell the user, or choose
  by hand: `--fine lid=metal`.
- **Where the text is weaker than picture files, say so before you deliver.** It is at its best on wood, leather, iron and glaze seen from close by; from afar picture files keep thin scratches and creases better, and glossy walnut, woven cloth and crusts come out softer. Compare the page with the photos: if a large face looks washed out or waxy, give it more strokes (`--kb 700`, `--kb 1000`). If the closest copy matters more than one file of code, offer the maps of `references/textures.md`.
- The dark corners are in the table, but they work on environment and ambient light: the scene needs some.
- The card holds the drawn table: about 75 MB at 2048, 22 MB with `loadSurface(..., { size: 1024 })`.

**Put it on the model and look before you change anything.** Do not repaint by hand. If a place is wrong, ask for a photo of that side again.
Pass the same `unit`, `uv` and `closeups` options as in capture, and do not change the geometry in between: the atlas is worked out from it. **Roughness and relief are guesses from light and dark.**
On round things the edge of a filled, unseen piece shows: walk around the object and ask for that side too if it does.

**6. Same camera, side by side.**

```js
window.measureAgain = async () => { await apply(THREE, model, null, { code }); return capture(THREE, model, { unit: 1000, count: 6, beautyOnly: true }); };
```

```
node helpers/shoot.mjs <url> --out shots2 --call "measureAgain()"
python scripts/bands.py shots/right_target.png shots2/right_beauty.png --mm-per-px <from shots.json> --mask shots/right_mask.png --sheet side.png
```

`bands.py` prints one line per detail size. *ratio* below 1: too smooth at that size, above 1: too busy. *match*: same pattern in the same place. *dE00*: broad colour,
below 2 is hard to see. Look at `side.png`, tell the user the worst band in millimetres.

**7. Another look of the same object** (older, painted, wet), after the first one is accepted. Same cameras, same uv, so any two looks can be mixed. It costs one picture per
side again: ask first. Say what is different on which parts, and how strongly; "old" alone comes back timid.

```
python scripts/generate.py shots --what "..." --variant old --change "after a hundred years outdoors: grey cracked boards, rust running down from the rim, moss in the joints, ..." --views right,left,back,top --tool agy --yes
python scripts/as_code.py shots --out code --wear old
```

Then **D**. Two variants fit into one table: an older one (`--wear`) and a painted one (`--paint`).

**8. Is the shape itself wrong?** `python scripts/shape.py shots --sheet shape.jpg` compares outlines in mm. With `--points points.json` (places you
or the user read off by eye, `--zoom view:x,y` helps) it says how far and where to move, for example "nose wing: 2.1 mm (2.0 right)", and whether the views contradict each
other, which generated ones do. Fix the shape before the colour.

**9. Blind test.** Numbers can agree while the picture looks wrong.
`python scripts/blind.py make --real shots/right_target.png --made shots2/right_beauty.png --out test`, give folder and `test.prompt.txt` to a fresh subagent whose prompt holds that text and nothing else, then `python scripts/blind.py score test.key.json answers.json`.

## B. Flat patch

For a shader that needs one material and no model: about 11.5 KB of text for a patch.

1. Render the plain patch, get its photo (`references/prompts.md`), or photograph the real thing straight on, in soft light, with a ruler in the frame.
2. `python scripts/align.py render.png photo.jpg --out target.png` finds shift, rotation and scale and stops when the pictures do not match.
3. `python scripts/bands.py target.png render.png --mm-per-px 0.12 --sheet side.png`. If one shader parameter fixes the worst band, change that; it beats a table.
4. `python scripts/fit.py target.png --mm-per-px 0.12 --crop x,y,w,h --out table.json --decoded back.png --demo page.html`
5. Draw it with `decoder/decode.js` (`decode(table, 512)`) or `decoder/decode.wgsl`; bake it once into a texture. It does not tile: crossfade or mirror.
6. Next round: `fit.py ... --render shot.png --previous table.json --out table2.json` adds back what the renderer lost.

The same works per region on the maps of an object (`code/work/maps`): `--mask forehead.png` with `color.png` and the scale from `maps.json`.

## C. Endless surface

One small sample (300 px or more, 512 is good; it need not tile) becomes a surface of any size whose layout does not repeat.
1. `python scripts/endless.py sample.jpg --out peel --preview peel_preview.jpg` measures first. It answers "anywhere", "along the grain only", or STOP with
   a reason: regular pattern (brick, weave), curved grain, large motifs. Pass the reason on; do not use --force without showing the preview.
2. Look at the preview, left tiled, right endless. A single dark mark turns up again and again: crop without it.
3. three.js with WebGLRenderer: `applyEndless(THREE, material, await loadEndless('peel.json'), { repeat: [6, 6] })` from `decoder/endless.js`.
   WebGPU: `decoder/endless.wgsl`, filled by `prepareEndless()`. For boards give each one its own `offset`.

Colour only: no roughness or height. Light baked into the sample stays, which is why pieces are turned only when the pattern has no direction.

## D. Paint, age, dirt: change the surface while it runs

`skin` is what `apply(..., { code })` returned. Render again after each call.

```js
skin.set('paint', { amount: 0.6, color: '#4f7f9e', gloss: 0.4 });  // less paint: the coat comes off place by place, along the grain
skin.set('wear', { amount: 0.5 });                                 // 0 = as new, 1 = the older look
skin.set('grime', { amount: 0.8 });                                // from 1 to 2: a thin film that was in no picture
skin.brush(renderer, point, 0.03, { from: lastPoint });            // scrape; { dirt: true } smudges; skin.brush.clear(renderer) takes it back. Radius in scene units.
```

- `skin.names` says which layers there are. **Paint always works.** With `--paint` its colour and the order in which it chips come from the photo; without, it goes first along the borders of the pieces: say that it is a rule and not a measurement.
- `wear` needs an older look (`--wear`) and brings the dirt of that look along. Which places age first is worked out when the page opens: where the two looks differ most. `grime` lays the same dirt on the new surface or on the coat; where the old look already shows, it is not laid on a second time.
- A page that turns, paints and scrapes the finished object in one html file: `python "<skill folder>/helpers/page.py" code/surface.json --scene model.js --make shield --three node_modules/three/build --out index.html`.

- Fire, frost, rust or rain that spread by rules are not part of this skill. `examples/shield` shows how such rules can sit on top of the looks: they were written for that object. Offer to write them, and say that it is separate work.

## Say this to the user

- The surface is measured from a picture. If a generator made the picture, the material is invented, and small errors of the generator come along.
- Near by you see a drawing of the photo, not the photo: what is larger than two texels is where it was, everything finer is made up to match.
- Without `closeups` small parts look smeared near by. With them a shape that is only painted (a strap end, a rivet) still has no thickness against the light.
- Shape stays as it was: a smooth door stays smooth, dents and rounded edges in the photo become paint. Relief and roughness are guesses.
- **Do not use it for a natural random surface** (plain stone, bark, bread crust): there Claude Code does better by writing the material itself.
- **Hollow objects** (a lamp, a shelf): without some ambient light the inside comes back as bright as the outside.
- Faces no picture sees are a repeated, softer piece. Close-ups sharpen a material, they do not repair such a side.
- Stitching or print on a face seen only at a slant gets softer. Ask for a view of that side.
- Soft light is removed well, hard shadows and highlights are not: they stay in the colour.
- The first opening compiles the shaders; measure it on the finished page, on the slowest machine that matters. Memory on the graphics card is not saved, only the download.
- Report views left out, share of the surface seen, and the band table as it is, before and after. A ratio of 1.00 is not "photoreal".
