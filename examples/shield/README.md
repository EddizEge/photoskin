# Shield

A battle shield you can burn, freeze, let rust, age by a hundred years, cut with a sword, write on and wipe clean, in the browser. There is no image file in this folder: the five looks are text files of numbers, everything else is code.

```
npx serve
```

in this folder, then open the address it prints. (Opening `index.html` with a double click does not work: browsers do not let a page read its neighbour files from disk.)

**Tools:** drag, at any distance. Fire, Frost, Rain, Age, Torch, Wipe; for the Sword press, pull and let go. The number keys choose a tool in that order. Arrow keys aim, space uses the tool. The slider, `[` `]` or Shift and the wheel change the brush size; close to the shield the brush covers less of it, so it stays the same size on the screen. Wheel, two fingers, double tap, `+` and `-` zoom, `0` goes back. To move around, drag with the right button, or hold space and drag, or press the hand; on a phone, use two fingers.

## What is measured and what is written by hand

- **Measured:** the colour and wear of the five looks (new, burnt, frozen, rusty, old). We rendered the front of the plain model, Google Gemini drew one photo-like picture per look over that render, and the stroke search of this skill (`scripts/as_code.py`, `strokes.py`, called from a small script for this flat, round object) turned them into `looks/*.json`. The material is invented by the generator, it is not a scan of a real shield.
- **Measured from close-ups:** the fine grain of oak, iron and charcoal, from macro pictures that Gemini drew of a patch of 140 mm.
- **Written by hand for this example, with Claude Code:** the model, how fire, frost, water, rust and age spread, flame, smoke and rain, the light, the grain of frost, rust and moss, and the shaders that mix the looks. The skill does not make those for you.

## Files

| | |
|---|---|
| `looks/*.json` | the five looks as numbers |
| `looks.js` | draws them into maps when the page opens |
| `model.js` | the shield itself, built from code |
| `state.js` | heat, char, frost, water, rust, age, cuts and writing for every point, stepped on the graphics card |
| `material.js` | mixes the five looks by that state, as a standard three.js material |
| `closeup.js` | finer grain, only when you zoom in |
| `charcoal.js` | cracks, ash and glow of the burnt wood from close by |
| `play.js` `index.html` | tools, camera, light, flame and rain |
| `sizes.json` | the numbers behind the counter in the corners |
| `three/` | three.js r174, MIT |

To change how fast things burn or freeze, start with `tuning` at the top of `state.js`.

## The counter

Download sizes. White: what the looks you have uncovered so far weigh as image files (WebP: colour, normal and roughness for each look; 4096 px, which is what a close look at this page needs). Orange: all five looks as text plus the code that draws them, as gzip. The rest of the page (model, state, flame, three.js) is needed either way and is not counted.

**How large the difference is depends on how the pictures would be stored.** The counter shows the largest one. A third of it is the frozen look, whose fine frost compresses badly:

| All five looks | Download | Times the text |
|---|---|---|
| Text and code | 1.2 MB (2.0 MB unpacked) | 1 |
| WebP, 4096 px for every look (the counter) | 33.2 MB | 27.8 |
| WebP, 4096 px for new and burnt, 2048 px for the rest | 18.5 MB | 15.4 |
| WebP, 2048 px for every look | 8.8 MB | 7.4 |
| ... with normals computed from the height | 4.5 MB | 3.7 |
| 2048 px for one look, half-size maps for the others, masks, and small tiles for the fine grain | 7.0 MB | 5.8 |
| The same without the fine grain | 3.6 MB | 3.0 |

The last two are what a game would do. 2048 px is 2.5 pixels per mm, so pictures of that size turn soft when you zoom in; the text gets its fine grain from code.

## Needs

WebGL 2 with float render targets: a current Chrome, Edge, Firefox or Safari. Phones get smaller textures and fewer sparks by themselves, drawn at the full sharpness of the screen (`?light=1` shows it on a desktop).
