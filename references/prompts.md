# Asking for the photo of your render

`scripts/generate.py` writes and sends the request by itself (`--manual` only writes it). This page is for doing it by hand and
for understanding why the text says what it says.

Attach your render. The point is that the camera stays yours. These texts work with any image model that accepts a picture;
your own camera is better.

## The main request

> The attached picture is a computer drawing of [a round oak shield, 800 mm across]. Make the real photograph of exactly this scene.
> Keep the camera, framing, size, position and outline identical, so that the two pictures overlap when laid on top of each
> other. Same light direction. Soft, even light, no hard shadows, no strong highlights. Sharp everywhere, no depth of field,
> no vignette, no colour filter. Change only the surface: show what [oak planks and hammered iron] really looks like at this size, with its
> natural unevenness. Do not add objects, text or a new background.

Then run `align.py`. If it stops, the model moved the camera. Ask again with:

> The outline has moved. Use the attached picture as the exact template: same outline, same size, same position. Only the
> surface may change.

## A closer patch

> Same object, same light, camera straight above the surface. The frame shows a patch exactly [60 mm] wide. Even light over
> the whole patch, sharp from corner to corner.

This gives a cleaner table than a curved piece, where the detail shrinks towards the edge.

## More than one picture

Ask for every view from its own render. Keep only what shows up in more than one: a spot that appears in a single picture is
probably invented. Pick one picture as the target; averaging several makes the detail soft.

## What to name, by material

| Surface | Name in the request | Watch for |
|---|---|---|
| Peel | pore spacing in mm, a few pale scars | highlights on pores: they are copied as white paint |
| Wood | species, cut, direction of the grain | fine fibres narrower than two pixels are lost |
| Leather | grain size in mm, matt finish | shadows in the creases look like dark lines, which they are not |
| Stone, plaster | fresh or worn, dry | wet stone changes colour |
| Fabric | weave, threads per cm | regular weaves can lock one thread off when aligning |

## If you use your own camera

Stand far back and zoom in, keep the sensor parallel to the surface, use an overcast window or two lamps from both sides,
fix the exposure and put a ruler at the edge of the frame. mm per pixel = ruler length in mm / its length in pixels.

## Why the second view is not sent plain

Two independent pictures of one shield show two different trees. So the first photo is laid on the model, the model is drawn
from the next side with that surface on it, and the generator gets a picture that is half finished: "keep what is there, continue
it". The views then share one grain. The order matters: start with the view that shows most.

## The blind test

`blind.py make` writes the text for whoever looks. Do not add hints ("look at the pores") and do not say how many are drawn.
