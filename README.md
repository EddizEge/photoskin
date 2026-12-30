# PhotoSkin

**Status: experimental.** three.js with WebGL only, no GLB import or export yet, tried on Windows 11 only. Needs Claude Code and Google's `agy` (paid Google AI plan recommended).

A Claude Code skill that makes a plain 3D model look like the real thing, and hands you the surface **as code: text files of numbers and shaders. No image files.**

**For web developers:** 3D product pages, landing pages, browser games (three.js, WebGL), animated hero sections instead of a video.

<a href="https://lab.edizegemercan.com/posts/photoskin/"><picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/shield.jpg">
  <img alt="The camera glides over a round oak shield from close by: glowing charcoal, a sword cut, rust, frost, moss; then it pulls back to the whole shield" src="docs/shield.webp" width="640">
</picture></a>

**[Burn it yourself in the browser](https://lab.edizegemercan.com/posts/photoskin/)**: fire, frost, rain, a hundred years, a sword. Scroll or pinch to get close, then keep drawing: the brush works at every distance.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/size_dark.png">
  <img alt="Download size of the same five looks: 4096 px images 33.2 MB, PhotoSkin 1.2 MB" src="docs/size.png" width="880">
</picture>

**33.2 MB -> 1.2 MB. 3.3 TB -> 119 GB for 100,000 first visits.** That is against the same five looks saved as 4096 px WebP textures, the size a close look needs. Against the leanest way we know, it is still 3 times smaller.

| The same five looks | Download | 100,000 first visits | Download at 20 Mbit/s | Times PhotoSkin |
|---|---|---|---|---|
| 4096 px images, close-up quality | 33.2 MB | 3.3 TB | 13.3 s | 27 |
| 2048 px images, fine from a distance, soft up close | 8.8 MB | 884 GB | 3.5 s | 7 |
| Game-style masks + detail tiles, how a game would do it | 7.0 MB | 696 GB | 2.8 s | 5 |
| Game-style masks, without the close-up detail | 3.6 MB | 363 GB | 1.5 s | 3 |
| **PhotoSkin**, text and code, sharp up close | **1.2 MB** | **119 GB** | **0.5 s** | **1** |

**It also opens sooner.** Time until the first full picture of the shield, the same page with only the source of the looks swapped, empty cache, middle of three runs on our PC (RTX 4060 Ti, Chrome on Windows):

| The same five looks | at 20 Mbit/s | at 1 Gbit/s |
|---|---|---|
| 4096 px images | 15.3 s | 6.1 s |
| 2048 px images | 6.9 s | 4.5 s |
| Game-style masks + detail tiles | 6.5 s | 4.1 s |
| **PhotoSkin** | **4.3 s** | **4.1 s** |

## Install

> [!IMPORTANT]
> **Before you install: you need Google's `agy`.** The pictures are drawn by Google Gemini through [`agy`, the Antigravity CLI](https://antigravity.google/), on your own Google account. Plan on a **paid Google AI plan (Pro or Ultra)**: this was made and tested on a paid plan. Google also has a free plan with a weekly limit; whether it is enough for the pictures was not tried.
>
> The first look takes up to 10 pictures (6 views and one for each material, up to 4), a few more if some do not fit. Each further look takes up to 6.
>
> **No Google plan?** Bring your own pictures (`--manual`) or use another generator (`--cmd`). Visitors of your finished page need none of this.

Paste into Claude Code:

```
Install this skill and make my shield model look real: https://github.com/EddizEge/photoskin
```

By hand: put the folder at `~/.claude/skills/photoskin`, then ask Claude Code *"make my shield model look real"*.

```
git clone https://github.com/EddizEge/photoskin ~/.claude/skills/photoskin
```

**You also need:** Python 3.9+ with numpy and Pillow, a page that shows your model with three.js, and Node 22+ with Chrome or Edge for the automatic capture.

**Before the first picture it asks you:** the views of your model go to Google, on your own quota, or to the tool you name, and it says how many pictures it wants.

## How it works

![Left: the plain model. Middle: the picture Gemini drew over it. Right: the shield drawn from numbers](docs/steps.jpg)

*Left: the plain three.js model. Middle: the picture Google Gemini drew over that render. Right: the same shield drawn from text and code.*

1. **Picture.** The skill renders **your** model and asks an image generator (or your camera) for *the real photo of exactly this render*.
2. **Measure.** The camera is yours, so the two pictures lie on top of each other. What does not fit is asked for again. The light is taken out.
3. **Table.** Colour, scratches and wear become numbers: coarse grids of colour plus soft strokes, and the strength and direction of the grain of every material.
4. **Code.** A shader draws the table once when the page opens and adds pores, grain and creases for every pixel, so it stays sharp from close by.

The pictures are only measured, they are not part of the result. Nothing was photographed here: the material is **invented by the generator**, it is not a scan.

## One shield, five looks

![The same shield five times: new, burnt, frozen, rusty, old](docs/states.jpg)

Because nothing is baked into a picture, the page can mix the looks place by place while it runs. The whole example is in [`examples/shield`](examples/shield): `npx serve` in that folder, then open the address it prints.

**What the skill made and what it did not.** The skill's stroke search turned the pictures into the five looks. How fire, frost, water, rust and age spread, the flames, the rain, the light and the finest grain were written for this one shield, with Claude Code. Installing the skill gives you surfaces, not those rules.

## How we counted

- **PhotoSkin:** the text files of all five looks plus the code that draws them, as gzip. Unpacked 2.0 MB.
- **4096 and 2048 px images:** colour, normal and roughness for every look, WebP at quality 85 to 90.
- **Game-style masks:** one look in full, the others at half size and mixed by masks. With detail tiles: small repeating pictures for the grain from close by.
- Model, rules, flames and three.js are needed either way and are not counted.
- The fine grain makes the image files larger too. It is counted because both sides save the same picture.
- A third of the largest number is the frozen look, whose fine frost compresses badly. With 4096 px only for the two looks you see from close by it is 18.5 MB, 15.4 times the text.
- The seconds are the download alone, at 20 Mbit/s.

## Limits

- **Best on wood, leather and iron.** Glass, mirrors and chrome have no surface to copy, they do not work.
- **The first opening needs the graphics card to get ready,** about 4 seconds on our PC on any line, while the browser compiles the shaders. On a phone or a weak card it can take longer, neither was measured. On a very fast line the lead over 2048 px images and game-style masks disappears. The tools answer about 1.6 seconds after the first picture, the finest close-up detail comes last, about 11 seconds after the click.
- **It does not save memory on the graphics card.** The page draws the numbers into maps as large as textures would be. What gets smaller is the download. The shield page with all five looks holds about 600 MB there on a phone (calculated from its maps, not measured on a phone).
- **Fine detail is drawn, not copied:** right strength, direction and colour, but not the same pores as in the picture.
- **The shape stays.** A smooth board stays smooth. Relief and roughness are guesses from light and dark.
- **Places no picture saw** are filled with a repeated piece of the same material.
- **It is not a better way to compress a picture.** Use it when the surface has to change while the page runs, stay sharp from close by, or arrive in one small download.
- three.js r163 or newer with `WebGLRenderer`; no WebGPU version of the object surface, no Blender, no game engines yet. Tried on Windows 11 with Python 3.12, Node 24, Chrome and three.js r174. Not tried on macOS, Linux or a real phone.

## By hand

The same steps without Claude Code. The script stops after 6 views and asks; up to 4 close-ups of the materials come on top.

```
node helpers/shoot.mjs http://localhost:5173/ --out shots                       # your page, see SKILL.md for the one line it needs
python scripts/generate.py shots --what "a round oak shield with an iron rim" --tool agy
python scripts/as_code.py shots --out code                                      # code/surface.json: the whole surface as text
python scripts/generate.py shots --what "..." --variant old --change "after a hundred years outdoors: ..." --tool agy
python scripts/as_code.py shots --out code --wear old                           # now its age and its dirt can be changed as well
python helpers/page.py code/surface.json --scene model.js --make shield --three node_modules/three/build --out index.html   # one page to turn, paint and scrape it
```

## What is in it

| | |
|---|---|
| `examples/shield` | the shield of this page, ready to run |
| `helpers/` | renders your model in an invisible Chrome or Edge, puts the finished surface on it, builds one page to turn and scrape it |
| `scripts/` | writes the prompt, calls the generator, checks that the picture fits, turns it into text |
| `decoder/surface.js` | draws that text on the graphics card; paint, age, dirt and scratches while the page runs |
| `references/` | other renderers, [the same surface as picture maps](references/textures.md), prompts |
| `tests/` | `python tests/test.py` checks the scripts in a minute or two |

MIT license. three.js in `examples/shield/three` is MIT too, its notice is kept inside.
