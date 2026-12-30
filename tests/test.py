#!/usr/bin/env python3
"""python tests/test.py   Runs everything the README promises, on procedural surfaces. A minute or two; node is optional.
python tests/test.py figure colour   only these"""
import json, pathlib, re, shutil, struct, subprocess, sys, tempfile, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "tests/fixtures")]
from align import matrix, warp
from bands import blur, delta_e, lab, load, rgb, save
from fit import decode
from make_target import surface

TMP, MM = pathlib.Path(tempfile.mkdtemp(prefix="photoskin_")), 60 / 512


def run(script, *a, ok=True):
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / script), *map(str, a)], cwd=TMP, capture_output=True, text=True)
    assert (r.returncode == 0) == ok and (ok or r.returncode == 2 and "STOP" in r.stderr), f"{script} {a}\n{r.stdout}{r.stderr}"
    return r.stdout


def ratios(target, render, name):
    run("bands.py", target, render, "--mm-per-px", MM, "--json", name)
    return [(b["ratio"], b["match"]) for b in json.load(open(TMP / name))["bands"]]


def colour():
    p = np.array([[50, 2.6772, -79.7751], [50, 2.5, 0], [60.2574, -34.0099, 36.2677]])
    q = np.array([[50, 0, -82.7485], [73, 25, -18], [60.4626, -34.1751, 39.4387]])
    assert np.allclose(delta_e(p, q), [2.0425, 27.1492, 1.2644], atol=1e-4)
    return "colour: CIEDE2000 agrees with three published pairs"


def aligned(kind, s, deg, tx, ty):
    """Move a picture by a known amount, change its light, add noise; align.py must bring it back."""
    a, n = rgb(surface(kind, 640)), f"a_{kind}"
    A = np.linalg.inv(np.vstack([matrix(s, deg, tx, ty, (640, 640)), [0, 0, 1]]))[:2]
    b = np.stack([warp(a[..., i], A, (640, 640)) for i in range(3)], -1) * np.linspace(.8, 1.15, 640)[None, :, None]
    save(TMP / f"{n}.png", a), save(TMP / f"{n}_photo.png", b + np.random.default_rng(0).normal(size=b.shape) * .01, warp(np.ones((640, 640), np.float32), A, (640, 640)))
    run("align.py", f"{n}.png", f"{n}_photo.png", "--out", f"{n}_out.png")
    (c, m), k = load(TMP / f"{n}_out.png"), lambda x: lab(x)[..., 0]
    fine = lambda x: blur(k(x), 1, m) - blur(k(x), 6, m)
    r = np.corrcoef(fine(a)[m > .5], fine(c)[m > .5])[0, 1]
    assert r > .97, (kind, r)
    return f"align {kind}: scale {s}, {deg} deg undone, fine detail correlates {r:.3f}"


def refused():
    save(TMP / "w1.png", rgb(surface("peel", 512, 3))), save(TMP / "w2.png", rgb(surface("peel", 512, 8)))
    save(TMP / "w3.png", np.roll(load(TMP / "w1.png")[0], (5, 9), (0, 1)))
    y, x = np.mgrid[0:512, 0:512] / 256 - 1
    save(TMP / "ball.png", np.where((x * x + y * y < .5)[..., None], [.9, .5, .1], [.9, .9, .9]))
    run("align.py", "w1.png", "w2.png", "--out", "no.png", ok=False)
    run("align.py", "ball.png", "ball.png", "--out", "no.png", ok=False)
    assert not (TMP / "no.png").exists()
    run("bands.py", "w1.png", "w3.png", "--mm-per-px", MM, ok=False)
    return "refused: other picture, plain ball, 10 px shift"


def fitted(kind):
    save(TMP / f"{kind}.png", rgb(surface(kind)))
    run("fit.py", f"{kind}.png", "--mm-per-px", MM, "--out", f"{kind}.json", "--decoded", f"{kind}_back.png")
    size, r = (TMP / f"{kind}.json").stat().st_size / 1024, ratios(f"{kind}.png", f"{kind}_back.png", f"{kind}_b.json")
    assert size <= 12 and all(.85 < a < 1.15 for a, _ in r) and min(m for _, m in r[1:]) > .75, (kind, size, r)
    out = f"fit {kind}: {size:.1f} KB, ratio {' '.join(f'{a:.2f}' for a, _ in r)}, match {' '.join(f'{m:.2f}' for _, m in r)}"
    if shutil.which("node"):
        subprocess.run(["node", str(ROOT / "tests/parity.mjs"), f"{kind}.json", "300", f"{kind}.f32"], cwd=TMP, check=True)
        a = decode(json.load(open(TMP / f"{kind}.json")), 300)
        d = np.abs(a - np.fromfile(TMP / f"{kind}.f32", np.float32).reshape(a.shape)).max()
        assert d < 1e-3, d
        out += f"; Python and JS differ by {d:.0e} L*a*b*"
    if kind == "peel":
        out += "\n" + loop() + "\n" + blind()
    return out


def loop():
    """A renderer that softens and flattens what it draws: does the second round win some of it back?"""
    def shoot(table, name):
        L = decode(json.load(open(TMP / table)), 512)
        save(TMP / name, rgb(np.stack([blur(L[..., i], .7) * .8 + .2 * L[..., i].mean() for i in range(3)], -1)))
    shoot("peel.json", "s1.png")
    run("fit.py", "peel.png", "--mm-per-px", MM, "--render", "s1.png", "--previous", "peel.json", "--out", "o2.json")
    shoot("o2.json", "s2.png")
    a, b = ([r for r, _ in ratios("peel.png", f"s{i}.png", "s.json")] for i in (1, 2))
    assert sum(abs(1 - v) for v in b) < .6 * sum(abs(1 - v) for v in a), (a, b)
    return f"loop: ratios {' '.join(f'{v:.2f}' for v in a)} -> {' '.join(f'{v:.2f}' for v in b)} after one more round"


def blind():
    run("blind.py", "make", "--real", "peel.png", "--made", "peel_back.png", "--out", "t", "--count", 8, "--crop", 160)
    key = json.load(open(TMP / "t.key.json"))
    assert not list((TMP / "t").glob("*.json"))
    for f, say in (("all", lambda k: 90 if k == "made" else 10), ("none", lambda k: 50)):
        json.dump({"images": {n: {"drawn": say(v["kind"])} for n, v in key.items()}}, open(TMP / f"{f}.json", "w"))
    assert "apart: 1.00" in run("blind.py", "score", "t.key.json", "all.json") and "apart: 0.50" in run("blind.py", "score", "t.key.json", "none.json")
    return "blind: a perfect viewer scores 1.00, a clueless one 0.50"


def figure():
    """The many-view path on a figure with a known answer: 7 views of a plain model and "photos" of a slightly different, painted one."""
    subprocess.run([sys.executable, str(ROOT / "tests/fixtures/make_figure.py"), str(TMP / "figure"), "--size", "320"], check=True, capture_output=True)
    shutil.copytree(TMP / "figure", TMP / "gen")
    run("check.py", "figure")
    with ThreadPoolExecutor(3) as inner:
        return "\n".join(f.result() for f in [inner.submit(q) for q in (unwrapped, shaped, generated)]) + "\n" + looks()


def unwrapped():
    run("unwrap.py", "figure", "--out", "maps", "--size", 512, "--as", "code", "--kb", 30)
    c, w = lab(load(TMP / "maps/color.png")[0]), load(TMP / "maps/seen.png")[0][..., 0] > .3
    truth = load(TMP / "figure/truth_paint.png")[0].reshape(512, 2, 512, 2, 3).mean((1, 3))
    d = np.median(delta_e(c, lab(np.float32(truth)))[w])
    size = (TMP / "maps/surface.json").stat().st_size / 1024
    assert d < 3 and size < 30, (d, size)
    out = f"unwrap: 7 photos in other light -> one map, median dE00 {d:.1f} from the true paint; as text {size:.0f} KB"
    if shutil.which("node"):
        subprocess.run(["node", str(ROOT / "tests/parity.mjs"), "maps/surface.json", "512", "maps/s.f32"], cwd=TMP, check=True)
        k = np.fromfile(TMP / "maps/s.f32", np.float32).reshape(512, 512, 3)
        d = np.median(delta_e(c, k)[w])
        assert d < 2, d
        out += f", drawn back by decode.js within dE00 {d:.1f}"
    return out


def looks():
    """Another look on the same uv: an answer that changed nothing is refused, and the most changed place leads in order.png."""
    shutil.copytree(TMP / "figure", TMP / "looks")
    (TMP / "older.py").write_text("""import pathlib, sys
import numpy as np
from PIL import Image
image, out = map(pathlib.Path, sys.argv[1:3])
a = np.asarray(Image.open(image).convert("RGB")).astype(float)
if not out.stem.endswith("try1"):
    obj = np.asarray(Image.open(image.with_name("front_mask.png")).convert("L")) > 127
    a[obj] *= .85
    a[int(.4 * len(a)):int(.6 * len(a))][obj[int(.4 * len(a)):int(.6 * len(a))]] *= .4
Image.fromarray(np.uint8(a)).save(out)
""")
    cmd = ["looks", "--what", "a figure", "--cmd", f'"{sys.executable}" older.py {{image}} {{out}} {{prompt}}', "--views", "front", "--yes"]
    run("generate.py", *cmd, "--variant", "old", ok=False)  # what is different?
    run("generate.py", *cmd, "--variant", "old", "--change", "after eighty years outside")
    s = json.load(open(TMP / "looks/shots.json"))
    asked = [(g["variant"], g["tries"], g["ok"]) for g in s["generated"]]
    assert asked == [("old", 1, False), ("old", 2, True)], asked
    run("unwrap.py", "looks", "--out", "maps_old", "--size", 512, "--variant", "old", "--first", "maps")
    a, b, first, w = (load(TMP / f)[0] for f in ("maps/color.png", "maps_old/color.png", "maps_old/order.png", "maps_old/seen.png"))
    w, d = w[..., 0] > .5, delta_e(lab(a), lab(b))
    band, rest = first[..., 0][w & (d > 25)].mean(), first[..., 0][w & (d < 12)].mean()
    assert band < .35 and rest > band + .2, (band, rest)
    return f"looks: unchanged picture refused; the darkest band comes at {band:.2f} of the way, the rest at {rest:.2f}"


def pulled():
    """A disc drawn 4 px too small is pulled out to the model's edge; a dark shadow under it is not taken for the disc."""
    from check import outline, snap
    n = 320
    y, x = np.mgrid[0:n, 0:n]
    r = np.hypot(x - 160, y - 160)
    m = np.float32(r < 110)
    img = np.where((r < 106)[..., None], (.62, .36, .18), np.where(((r < 113) & (y > 230))[..., None], .12, .78)).astype(np.float32)
    img = np.stack([blur(img[..., i], .7) for i in range(3)], -1)
    on = np.ones((n, n), np.float32)
    off = lambda a: outline(m, lab(a), on, 12)
    p, d, e = off(img)
    out = snap(img, on, p, d, e, 8)[0]
    top, low = p[:, 1] < 150, p[:, 1] > 255
    left = np.nanmedian(np.abs(off(out)[2][top]))
    under = np.linalg.norm(lab(out)[(r > 107) & (r < 109) & (y > 255)] - lab(img)[(r > 107) & (r < 109) & (y > 255)], axis=-1).mean()
    assert np.nanmedian(np.abs(e[top])) > 3 and left < 1 and under < 25, (np.nanmedian(np.abs(e[top])), left, under)
    return f"snap: {np.nanmedian(np.abs(e[top])):.1f} px too small -> {left:.1f} px"


def thinned():
    """Close views have many pixels per texel: grain is averaged, a broad pattern and the border between two parts stay."""
    from unwrap import thin_out
    y, x = np.mgrid[0:200, 0:200]
    part, wave = np.where(x < 100, 1, 2), .3 * np.sin(y / 25)
    a = np.repeat((part * 1. + wave + np.random.default_rng(0).normal(0, .3, (200, 200)))[..., None], 3, -1).astype(np.float32)
    b = thin_out(a, part, part > 0, np.full((200, 200), 2.5, np.float32))[..., 0]
    rest = b - part - wave
    assert rest.std() < .05 and abs(b[:, 99].mean() - 1 - wave[:, 0].mean()) < .05, (rest.std(), b[:, 99].mean())
    return f"thin_out: grain {.3:.2f} -> {rest.std():.2f}, parts do not mix"


def walled():
    """Beside a strap the wall loses the shadow and most of a crumb of the strap, not its grain; the strap itself is left alone."""
    from unwrap import unshade
    y, x = np.mgrid[0:560, 0:560]
    part, grain = np.where(abs(x - 200) < 40, 2, 1), np.random.default_rng(0).normal(0, .1, (560, 560))
    wall = -1 + grain - .5 * np.exp(-((x - 246) / 8.) ** 2)  # a shadow on the right
    wall[300:304, 240:243] = -3
    strap = -3 + .4 * np.sin(y / 20)
    a = np.repeat(np.where(part == 2, strap, wall)[..., None], 3, -1).astype(np.float32)
    focus = (part == 2) & (abs(y - 280) < 40)
    b = unshade(a, part, part > 0, focus)[..., 0]
    side = b[:, 240:262]
    assert abs(side.mean() + 1) < .06 and side[300:304, :3].min() > -2, (side.mean(), side[300:304, :3].min())
    assert .07 < side[:, 4:].std() < .14 and np.array_equal(b[part == 2], a[..., 0][part == 2]), side[:, 4:].std()
    return f"unshade: shadow beside a strap {(-1 - wall[:, 240:262].mean()):.2f} -> {abs(side.mean() + 1):.2f}, grain {.1:.2f} -> {side[:, 4:].std():.2f}, strap untouched"


def named():
    """The skill's name stands in SKILL.md; README repeats it twice, nothing else may."""
    name = re.search(r"^name: (.+)$", (ROOT / "SKILL.md").read_text(encoding="utf-8"), re.M)[1]
    text = (ROOT / "README.md").read_text(encoding="utf-8")
    assert text.lower().startswith(f"# {name}\n") and f"skills/{name}`" in text
    for f in [q for d in ("scripts", "helpers", "decoder", "references") for q in (ROOT / d).rglob("*") if q.suffix in (".py", ".js", ".mjs", ".wgsl", ".md")]:
        assert name not in f.read_text(encoding="utf-8"), f
    return f"name: {name}, from SKILL.md"


def shaped():
    run("shape.py", "figure", "--points", "figure/points.json", "--json", "shape.json")
    truth, got = json.load(open(TMP / "figure/truth.json")), json.load(open(TMP / "shape.json"))
    miss = {k: float(np.linalg.norm(np.subtract(got[k], v))) for k, v in truth.items() if k in got}
    assert len(miss) > 4 and np.median(list(miss.values())) < 1.5, miss
    return "shape: moves found, error in mm: " + ", ".join(f"{k} {v:.1f}" for k, v in miss.items())


def generated():
    """A stand-in generator: the first answer for one view is stretched, another view never fits."""
    (TMP / "fake.py").write_text("""import pathlib, sys
from PIL import Image
image, out, text = map(pathlib.Path, sys.argv[1:4])
view = image.stem.rsplit("_", 1)[0]
im = Image.open(image.with_name(view + "_photo.png")).convert("RGB")
if view == "left30" and out.stem.endswith("try1") or view == "low":
    im = im.resize((im.width, im.height * 13 // 20)).resize(im.size).rotate(25)
im.save(out)
""")
    cmd = ["gen", "--what", "a painted clay figure of an invented person who does not exist", "--cmd", f'"{sys.executable}" fake.py {{image}} {{out}} {{prompt}}']
    run("generate.py", *cmd, "--count", 1, ok=False)  # nobody said yes
    assert not list((TMP / "gen").glob("*_try*")), "a picture left before the user agreed"
    run("generate.py", *cmd, "--views", "front,right30", "--limit", 1, "--yes", ok=False)
    text = run("generate.py", *cmd, "--views", "front,left30,low", "--limit", 9, "--yes")
    s = json.load(open(TMP / "gen/shots.json"))
    asked = [(g["view"], g["tries"], g["ok"]) for g in s["generated"]]
    assert asked == [("front", 1, True), ("left30", 1, False), ("left30", 2, True), ("low", 1, False), ("low", 2, False), ("low", 3, False)], (asked, text)
    assert "target" not in next(v for v in s["views"] if v["name"] == "low")
    s["parts"][0]["kind"] = "clear"
    json.dump(s, open(TMP / "gen/shots.json", "w"))
    run("generate.py", *cmd, "--views", "high", "--yes", ok=False)  # glass has no pattern to copy
    return "generate: no yes, no picture; limit kept; misfit asked again, hopeless view left out; glass refused"


def rims():
    """A strap on leather, drawn 4 px too far right on a grey ground: the wrong stripes go, the leather's own spots stay."""
    from unwrap import linear, strangers
    n, rng = 340, np.random.default_rng(1)
    y, x = np.mgrid[0:n, 0:n]
    shape = lambda dx: (np.hypot(x - 170, y - 170) < 140, abs(x - 170 - dx) < 25)
    m, strap = shape(0)
    _, drawn = shape(4)
    disc = np.hypot(x - 174, y - 170) < 140
    img = np.where(drawn[..., None], (.32, .19, .11), np.where((rng.random((n, n)) < .02)[..., None], (.45, .25, .12), (.62, .36, .18)))
    img = np.float32(np.where(disc[..., None], img, .78) + rng.normal(0, .01, (n, n, 1)))
    keep = strangers([dict(img=img, log=np.log(np.maximum(linear(np.clip(img, 0, 1)), 1e-4)), m=m, use=m, part=np.where(strap, 1, 0) - ~m)], [0, 1])[0]
    wrong = m & ((strap != drawn) | ~disc)
    far = m & ~wrong & (abs(abs(x - 170) - 25) > 10) & (np.hypot(x - 170, y - 170) < 128)
    assert (keep[wrong] < .3).mean() > .85 and (keep[far] > .9).mean() > .99, ((keep[wrong] < .3).mean(), (keep[far] > .9).mean())
    return f"rims: {(keep[wrong] < .3).mean():.0%} of the wrong stripes dropped, {(keep[far] > .9).mean():.1%} of the rest kept"


def deep_png():
    from shots import png16
    a = np.random.default_rng(0).integers(0, 65536, (40, 50, 3), np.uint16)
    b = a.astype(">u2").view(np.uint8).reshape(40, -1).astype(int)
    left = np.pad(b, ((0, 0), (6, 0)))[:, :-6]
    up, corner = np.pad(b, ((1, 0), (0, 0)))[:-1], np.pad(left, ((1, 0), (0, 0)))[:-1]
    p = left + up - corner
    e = np.stack([abs(p - left), abs(p - up), abs(p - corner)])
    guess = [0 * b, left, up, (left + up) // 2, np.choose(e.argmin(0), [left, up, corner])]
    rows = b"".join(bytes([y % 5]) + ((b[y] - guess[y % 5][y]) % 256).astype(np.uint8).tobytes() for y in range(40))
    chunk = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
    (TMP / "deep.png").write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 50, 40, 16, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
    v, bits = png16(TMP / "deep.png")
    assert bits == 16 and np.array_equal(np.round(v * 65535), a)
    return "16 bit PNG: all five row filters read back exactly"


if __name__ == "__main__":
    jobs = [(figure,), (deep_png,), (rims,), (pulled,), (thinned,), (walled,), (named,)] + [(colour,), (refused,), (aligned, "peel", 1.05, 3, 12, -9), (aligned, "wood", .9, -8, 20, 14), (aligned, "leather", 1.12, 11, -15, 6)]
    jobs += [(fitted, k) for k in ("peel", "wood", "leather")]
    with ThreadPoolExecutor(4) as pool:
        for f in [pool.submit(*j) for j in jobs if len(sys.argv) < 2 or j[0].__name__ in sys.argv]:
            print(f.result(), flush=True)
    shutil.rmtree(TMP)
    print("all passed")
