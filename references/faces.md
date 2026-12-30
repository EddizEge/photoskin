# Faces, from start to finish

## First, the rule

Only a person who does not exist, the user, or someone who has given explicit permission. No celebrities, no stock or social
media pictures, no real person under 18. If a generated face resembles someone recognisable, stop. No identification, no
impersonation. Nothing here finds facial points by itself: a person, or you by looking, marks them. Keep it that way.

## What this gives you and what it does not

It measures where your head differs from a set of pictures of the same invented person, in millimetres, and it lays skin
colour onto your mesh. It does **not** make the mesh, the hair, the eyes, the lashes, the skin shader or the light. Expect many
rounds, not one. The numbers become good long before the face does.

## 1. A head of your own first

Any head mesh with a uv layout that does not overlap: sculpted, parametric, bought with a licence that allows it. It may be plain and
wrong. It needs a camera you control. Write the frames of `passes.md` for these views, soft light, dark plain backdrop:

front · 30° to both sides · 60° to both sides · 90° to both sides · 25° from above · 22° from below

Nine views is comfortable, six is the least (front, ±30, ±60, one from above). Long lens, 85 mm or more, 1.5 m away.

## 2. The same invented person, from every side

Do not ask a generator for "a portrait". Give it **your render of that view** and ask for the photo of it:

> The attached picture is a 3D render. Make the real studio photograph of exactly this scene: an invented person who does not
> exist, [age, build, skin, hair in plain words]. Do not make him or her look like any known person. Keep camera, lens, head
> position, pose, expression, outline and light direction identical, so that the photograph lies exactly on top of the render.
> Real skin with its natural unevenness, no make-up, no retouching. Neutral expression, eyes open, mouth closed.

- Get the front view right first. That is the identity picture. Send it along with every other view: "the same person as in the second picture".
- **Clay version** of every accepted photo: "the same photograph, the same person, but as an unpainted matt grey clay sculpture, no
  hair, identical shape, camera and light." Check it with `check.py --photo ... ` and keep it as `<view>_clay.png`. Without skin colour in the way, shading shows shape.
- **Close-ups**: eye corner, nose, mouth, ear. Send your own close render. Measure with the scale of that close camera, not with the scale of the portrait.
- **Expressions** come last, each from your own render of that expression.

`python scripts/check.py shots/` puts every picture on your frame. It must fit there: another head angle cannot be repaired. Ask again.

## 3. Shape before colour

Colour laid on a wrong shape lands in the wrong place.

1. Mark 20 to 40 places in `points.json`, each in the model and in every photo that shows it: inner and outer eye corners, lid edges,
   nose tip, wings and root, mouth corners, lip edges, chin, jaw angle, ear top, lobe and root. `shape.py shots/ --zoom front:512,610` enlarges both
   pictures with a ruler, so you can read coordinates.
2. `python scripts/shape.py shots/ --points points.json --sheet shape.jpg`
3. Move the mesh by the listed millimetres, softly, over a region and not one vertex. Big things first: skull, jaw, ear position. Then nose, lids, lips.
4. Shoot again, measure again. Good: middle error of the points below 1 mm, outline below 1 mm.
5. Then the clay sheet: red = the real surface turns more towards the light, blue = away. Cheek, eye sockets and the fold beside the nose are found here, not in the outline.

**When views contradict each other** the script says so. Generated views do that, mostly at ears, neck and shoulders. Trust front and ±30 for
eyes, nose and mouth, trust ±90 for the profile, and ignore anything that a single view claims.

## 4. Colour, then lines and spots

1. `python scripts/unwrap.py shots/ --out maps` takes the light out and joins the views. Look at `disagree.png` and at the views it warns about.
2. The same for your own render: `python scripts/unwrap.py shots/ --out mine --from beauty`.
3. Paint one mask per region in the uv layout: forehead, cheeks, around the eyes, nose, lips, chin, neck. **Never measure the whole face as one.** A forehead has long lines, a nose has pores, a cheek has blotches; one average fits none of them.
4. Per region: `python scripts/bands.py maps/color.png mine/color.png --mm-per-px <from maps.json> --mask forehead.png`
5. For skin drawn by code: `python scripts/fit.py maps/color.png --mm-per-px ... --mask forehead.png --crop ... --out forehead.json`, one table per region.

Leave out what is not skin: hair, brows, stubble, lashes, wet lip edges, highlights. Mask them, or they end up as paint.

## 5. Pay back the difference

Draw it in your renderer, shoot the same cameras, run `bands.py` against the photos, then `unwrap.py --shot` or `fit.py --render --previous`.
Skin scatters light and softens everything, so the first round always comes out too smooth. Two or three rounds.

## 6. Blind test

`blind.py` with crops of single regions and with whole heads, against someone who knows nothing of the project. Ask *why* and use the reasons as the next list of
work. Then replace one part of your picture at a time by the same part of the photo and test again: the part that helps most is the part to work on.

## What misled us

- **Wrong scale.** 0.32 mm per pixel was used where 0.37 was right, and every band of detail was measured at the wrong size. Work it out from the camera, for every camera.
- **The generator's own wrinkles.** Generated skin has short, winding, worm-like creases. Copied faithfully, they look like a skin disease. Keep only what shows in more than one view, and mix fine lines from the material's rules, not from the picture.
- **A light that did not turn with the head.** A lamp's shade stood still in the room while the head turned; the temple went dark and we blamed the skin. If one side is always wrong, check the light before the surface.
- **Trusting one view.** From the front the nostrils looked fine. From below they were closed. Look from every side, also from those nobody asked for.
- **One light direction.** Relief taken from a photo looks right in that photo's light and turns into crumpled foil in another. Turn the light and look again.
- **Asking someone who had read the notes.** They praise the work. Ask someone fresh.
- **Better numbers, worse face.** A version can be closer in every number and look less real. The numbers find mistakes. They do not decide.
