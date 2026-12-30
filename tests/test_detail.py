#!/usr/bin/env python3
"""python tests/test_detail.py          swatch.py, detail.py, the fine band in unwrap.py and decoder/detail.js on made-up surfaces; about a minute
python tests/test_detail.py flat     only this part: sample, scale, flat, asked, open_sky or shader (skipped without Node + Chrome / Edge)"""
import json, os, pathlib, shutil, struct, subprocess, sys, tempfile, zlib
os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
import numpy as np
from PIL import Image
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "tests/fixtures")]
import detail, swatch
from bands import blur, lab, load, measure, rgb, save
from make_target import surface
TMP = pathlib.Path(tempfile.mkdtemp(prefix="photoskin_detail_"))


def deep(path, a):
    """16 bit RGB PNG"""
    h, w, _ = a.shape
    rows = b"".join(b"\0" + r.tobytes() for r in np.uint16(np.clip(a, 0, 1) * 65535 + .5).astype(">u2"))
    chunk = lambda k, b: struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 16, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b""))


def skin(n=1024, seed=3):
    return np.clip(rgb(surface("peel", n, seed)), 0, 1)


def sample():
    """The small picture repeats without a step, is even all over, and lay() brings nothing coarser than the cut."""
    a = skin()
    a = a * np.linspace(.6, 1.2, 1024)[None, :, None]  # light from one side has to go
    save(TMP / "a.png", a)
    G, t = detail.sample(TMP / "a.png", 60)
    l = G @ detail.GREY
    inside = np.abs(np.diff(l, axis=1)).mean()
    assert np.abs(l[:, 0] - l[:, -1]).mean() < 1.3 * inside and np.abs(l[0] - l[-1]).mean() < 1.3 * np.abs(np.diff(l, axis=0)).mean()
    assert np.abs(l[:, :128].mean() - l[:, -128:].mean()) < .06 and abs(t["mm"] - 60 * 8 / 9) < .01, t
    n, mm = 384, .2
    y, x = np.mgrid[0:n, 0:n] * mm
    p, d = np.stack([x, y, 0 * x], -1).reshape(-1, 3), np.tile([0., 0., 1.], (n * n, 1))
    for cut in (.5, 1.5):
        o = (detail.lay(G, t, p, d, 0 * d, np.full(n * n, cut)) @ detail.GREY).reshape(n, n)
        coarse = blur(np.float32(o), 2 * cut / mm)
        assert o.std() > .5 * (detail.ring(G, 0) @ detail.GREY - (detail.ring(G, cut / t["mm"] * 512) @ detail.GREY)).std(), o.std()
        assert coarse.std() < .15 * o.std(), (cut, coarse.std(), o.std())
    far = (detail.lay(G, t, p + [500, 300, 0], d, 0 * d, np.full(n * n, 1.5)) @ detail.GREY).reshape(n, n)
    assert abs(np.corrcoef(far.ravel(), o.ravel())[0, 1]) < .1  # elsewhere on the object it looks different
    return f"sample: no step where it repeats, nothing coarser than the cut ({coarse.std() / o.std():.0%} left)"


def scale():
    """A close-up that came back larger or smaller than asked for is measured, another surface is refused."""
    a = skin(1024, 3)
    f = lambda x, s: np.stack([blur(x[..., i], s) for i in range(3)], -1)
    save(TMP / "patch.png", f(a, 9))
    q, out = dict(mm=50., finest=1.1), []
    for zoom in (1, 1.3):
        n = int(1024 / zoom)
        o = (1024 - n) // 2
        save(TMP / "back.png", np.asarray(Image.fromarray(np.uint8(a * 255)).crop((o, o, o + n, o + n)).resize((1024, 1024), Image.Resampling.BICUBIC)) / 255)
        r = swatch.fit(q, TMP / "patch.png", TMP / "back.png")
        assert r["ok"] and abs(r["mm"] - 50 / zoom) < .5, (zoom, r)
        out.append(r["mm"])
    save(TMP / "other.png", skin(1024, 9))
    r = swatch.fit(q, TMP / "patch.png", TMP / "other.png")
    assert not r["ok"], r
    return f"scale: 50 mm asked for, measured {out[0]} (as asked) and {out[1]} mm (1.3 times too close); a foreign surface agrees {r['match']:.0%} and is refused"


def slanted(W=512):
    """A 200 mm board, seen once, 68 degrees from the side, by a photo of 512 px. The truth is known."""
    d = TMP / "shots"
    d.mkdir(exist_ok=True)
    N, side = 1024, 200.
    truth = skin(N, 5)
    lin = np.where(truth > .04045, ((truth + .055) / 1.055) ** 2.4, truth / 12.92)
    c = np.cos(np.radians(68))
    X, Y = (np.mgrid[0:W, 0:W][::-1] + .5) / W
    u, v = (X - .5) / c / .94 + .5, (Y - .5) / .94 + .5
    m = (u > 0) & (u < 1) & (v > 0) & (v < 1)
    deep(d / "side_uv.png", np.dstack([u * m, v * m, m]))
    # the camera's own blur: the same number of its pixels in both directions, so far more of the board across than along
    fft = np.exp(-2 * np.pi ** 2 * (np.fft.fftfreq(N)[:, None] ** 2 * 2. ** 2 + np.fft.rfftfreq(N)[None] ** 2 * (2. / c) ** 2))
    low = np.stack([np.fft.irfft2(np.fft.rfft2(lin[..., i]) * fft, (N, N)) for i in range(3)], -1)
    i, j = np.clip((v * N).astype(int), 0, N - 1), np.clip((u * N).astype(int), 0, N - 1)
    k = .8
    enc = lambda x: np.where(x > .0031308, 1.055 * np.maximum(x, 0) ** (1 / 2.4) - .055, 12.92 * x)
    flat = lambda col: np.where(m[..., None], col, .5)
    save(d / "side_light.png", flat(np.full(3, enc(np.float64(k))))), save(d / "side_beauty.png", flat(np.full(3, .5)))
    save(d / "side_target.png", flat(enc(low[i, j] * k)), np.ones((W, W))), save(d / "side_mask.png", np.repeat(m[..., None] * 1., 3, 2))
    save(d / "side_part.png", np.repeat(m[..., None] / 255, 3, 2)), save(d / "side_normal.png", np.where(m[..., None], [np.sin(np.radians(68)) / 2 + .5, .5, c / 2 + .5], 0))
    y, x = (np.mgrid[0:N, 0:N] + .5) / N
    deep(d / "atlas_pos.png", np.dstack([x, y, 0 * x + 1e-3])), save(d / "atlas_normal.png", np.full((N, N, 3), [.5, .5, 1.])), save(d / "atlas_part.png", np.full((N, N, 3), 1 / 255))
    a = 320  # the close-up: 62.5 mm of the same surface
    save(d / "swatch_1_photo.png", np.asarray(Image.fromarray(np.uint8(truth[300:300 + a, 340:340 + a] * 255)).resize((1024, 1024), Image.Resampling.BICUBIC)) / 255)
    data = dict(version=1, unit_mm=1000, size=W, atlas=dict(size=N, mm=side, own_uv=False, part="atlas_part.png", pos="atlas_pos.png", normal="atlas_normal.png", box=[[0, 0, 0], [side, side, 5]], charts=[dict(x=0, y=0, w=1, h=1, turn=False, scale=1)]),
                parts=[dict(id=1, name="skin", meshes=["board"], color="#c08040", roughness=.8, kind="solid")], swatches={"1": dict(photo="swatch_1_photo.png", mm=a * side / N)},
                views=[dict(name="side", mm_per_px=side / .94 / W, target="side_target.png", **{q: f"side_{q}.png" for q in ("beauty", "light", "uv", "part", "mask", "normal")})])
    (d / "shots.json").write_text(json.dumps(data))
    return d, truth, side / N


def flat():
    """Where the photo is stretched, the stretched band goes and the close-up's comes, about as strong as the truth; the coarse part stays."""
    d, truth, mm = slanted()
    A, out, m = lab(np.float32(truth)), {}, np.zeros(truth.shape[:2], np.float32)
    m[60:-60, 90:-90] = 1
    for how in ("off", "baked", "live"):
        r = subprocess.run([sys.executable, str(ROOT / "scripts/unwrap.py"), str(d), "--out", str(TMP / how), "--size", "1024", "--detail", how], capture_output=True, text=True)
        assert r.returncode == 0, (how, r.returncode, r.stdout + r.stderr)
        out[how] = measure(A, lab(load(TMP / how / "color.png")[0]), m, mm)["bands"]
    fine = {k: [b["ratio"] for b in v[:3]] for k, v in out.items()}
    assert max(fine["live"][1:]) < .35 and min(fine["baked"][:3]) > .55 and max(fine["baked"][:3]) < 1.7, fine  # live: taken out of the map, the shader brings it
    assert out["baked"][-1]["match"] > .8, out
    lines = lambda k: out[k][2]["dir_render"]
    assert lines("off") is not None and lines("baked") is None, (lines("off"), lines("baked"))  # stretched across before, even in all directions after
    t = json.load(open(TMP / "live/maps.json"))["detail"]
    R = load(TMP / "live/rough.png")[0]
    assert (TMP / "live" / t["tiles"][0]["file"]).is_file() and np.ptp(R[..., 2]) < .6 and (R[..., 0] > .1).all() and "detail" not in json.load(open(TMP / "baked/maps.json"))
    show = lambda k: ", ".join(f"{v:.2f}" for v in fine[k])
    return f"flat: seen at 68 degrees the three finest bands had {show('off')} of the true strength and one direction; {show('live')} are left in the map, with the close-up it is {show('baked')} and no direction"


def asked():
    """generate.py --swatches only: the patch is cut out, sent, the answer measured and written down; a second run has nothing left to ask, a wrong answer is refused twice."""
    d = slanted(1024)[0]
    data = json.loads((d / "shots.json").read_text())
    data["swatches"] = {}
    (d / "shots.json").write_text(json.dumps(data))
    (TMP / "tool.py").write_text("import shutil, sys\nshutil.copy(sys.argv[2] if 'wrong' not in sys.argv[4:] else sys.argv[5], sys.argv[3])\n")
    save(TMP / "other.png", skin(1024, 9))  # as large as the generators' pictures
    tool = f'"{sys.executable}" "{TMP / "tool.py"}" {{prompt}} {{image}} {{out}}'
    run = lambda *a, cmd=tool: subprocess.run([sys.executable, str(ROOT / "scripts/generate.py"), str(d), "--what", "a flat test board", "--cmd", cmd, "--swatches", "only", "--yes", *a], capture_output=True, text=True)
    r = run(cmd=tool + f' wrong "{TMP / "other.png"}"')
    assert r.returncode == 0 and "no close-up that fits" in r.stdout and r.stdout.count("does not fit") == 2, r.stdout + r.stderr
    r = run()
    q = json.loads((d / "shots.json").read_text())["swatches"]["1"]
    text = (d / "swatch_1_ask.txt").read_text(encoding="utf-8")
    assert r.returncode == 0 and "1 flat close-up" in r.stdout and abs(q["mm"] / q["asked_mm"] - 1) < .02 and f"{q['asked_mm']:.0f} mm wide" in text, r.stdout + r.stderr
    again = run()
    assert "--again asks anew" in again.stdout, again.stdout
    return f"asked: a patch of {q['asked_mm']:.0f} mm went out once and came back as {q['mm']:.1f} mm; a wrong answer was refused twice"


def open_sky():
    """A block on a table: the table is dark beside the block and bright far away."""
    from shots import Shots
    import unwrap
    d, n = TMP / "sky", 512
    d.mkdir()
    y, x = (np.mgrid[0:n, 0:n] + .5) / n
    P, D, on = np.zeros((n, n, 3)), np.zeros((n, n, 3)), np.zeros((n, n), bool)
    P[:, :256], D[:, :256], on[:, :256] = np.dstack([x * 2, y, 0 * x + .001])[:, :256], [0, 0, 1], True  # table 100 x 100
    for r, nrm, f in ((0, [-1, 0, 0], lambda a, b: (.4 + 0 * a, .3 + .4 * a, .4 * b)), (1, [1, 0, 0], lambda a, b: (.6 + 0 * a, .3 + .4 * a, .4 * b)), (2, [0, 1, 0], lambda a, b: (.4 + .2 * a, .7 + 0 * a, .4 * b)), (3, [0, -1, 0], lambda a, b: (.4 + .2 * a, .3 + 0 * a, .4 * b))):
        z = np.s_[r * 128:r * 128 + 120, 260:500]
        b, a = np.mgrid[0:120, 0:240] / [[[120]], [[240]]]
        P[z], D[z], on[z] = np.dstack(f(a, b)), nrm, True
    deep(d / "p.png", P * on[..., None]), save(d / "n.png", np.where(on[..., None], D * .5 + .5, 0))
    (d / "shots.json").write_text(json.dumps(dict(views=[], parts=[], atlas=dict(mm=200, pos="p.png", normal="n.png", box=[[0, 0, 0], [100, 100, 100]]))))
    a = unwrap.sky(Shots(d), n)
    near, far, under = a[256, int(.37 * 256)], a[20, 10], a[256, 128]
    assert far > .9 and .3 < near < .75 and under < .2, (near, far, under)
    return f"open_sky: beside the block {near:.2f}, far from it {far:.2f}, under it {under:.2f}"


def shader():
    """The graphics card draws the same pattern in the same places as detail.lay()."""
    if not shutil.which("node"):
        return "shader: SKIPPED, no Node"
    save(TMP / "a.png", skin())
    G, t = detail.sample(TMP / "a.png", 60)
    Image.fromarray(np.uint8(detail.picture(G, t) * 255 + .5)).save(TMP / "tile.png")
    import base64, re
    n, mm, cut, top = 256, .12, 1.2, 5.
    js = (ROOT / "decoder/detail.js").read_text(encoding="utf-8")
    glsl = re.search(r"DETAIL_GLSL = /\* glsl \*/`(.*?)`;", js, re.S).group(1).replace("varying", "in")
    (TMP / "page.html").write_text("""<!doctype html><script type="module">
const im = new Image(); im.src = 'data:image/png;base64,PIC'; await im.decode();
window.draw = () => { const c = document.createElement('canvas'); c.width = c.height = NN; const gl = c.getContext('webgl2', { antialias: false }), p = gl.createProgram();
  for (const [k, s] of [[gl.VERTEX_SHADER, `#version 300 es
    out highp vec3 vDetailP; out vec3 vDetailN; out vec3 vDetailG; void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; vDetailP = vec3(q * SIDE, 0.); vDetailN = vec3(0., 0., 1.); vDetailG = vec3(0.); gl_Position = vec4(q * 2. - 1., 0., 1.); }`], [gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; precision highp int; precision highp sampler2D; GLSL
    out vec4 o; void main() { o = vec4(detail(vec2(CUT, .5)) / 4. + .5, 1.); }`]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
  gl.linkProgram(p); gl.useProgram(p); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const u = (k) => gl.getUniformLocation(p, k); gl.uniform4f(u('detailU'), TILE, SPAN, TOP, 0); gl.uniform2f(u('detailV'), 1, 0); gl.uniform1f(u('detailOn'), 1); gl.drawArrays(gl.TRIANGLES, 0, 3);
  const o = new Uint8Array(4 * NN * NN); gl.readPixels(0, 0, NN, NN, gl.RGBA, gl.UNSIGNED_BYTE, o); return { files: { out: o } }; };
</script>""".replace("GLSL", glsl).replace("NN", str(n)).replace("SIDE", f"{n * mm:.6f}").replace("CUT", f"{(cut / top) ** .5:.6f}").replace("TILE", str(t["mm"])).replace("SPAN", str(t["span"])).replace("TOP", str(top)).replace("PIC", base64.b64encode((TMP / "tile.png").read_bytes()).decode()), encoding="utf-8")
    r = subprocess.run(["node", str(ROOT / "helpers/shoot.mjs"), (TMP / "page.html").as_uri(), "--out", str(TMP / "px"), "--call", "draw()"], capture_output=True, text=True)
    if "no Chrome" in r.stderr or "did not start" in r.stderr:
        return "shader: SKIPPED, no browser"
    assert r.returncode == 0, r.stdout + r.stderr
    a = (np.frombuffer((TMP / "px/out").read_bytes(), np.uint8).reshape(n, n, 4)[..., :3] / 255. - .5) * 4
    y, x = (np.mgrid[0:n, 0:n] + .5) * mm
    b = detail.lay(G, t, np.stack([x, y, 0 * x], -1).reshape(-1, 3), np.tile([0., 0., 1.], (n * n, 1)), np.zeros((n * n, 3)), np.full(n * n, cut)).reshape(n, n, 3)
    a, b = (np.clip(q, -2, 2) @ detail.GREY for q in (a, b))
    same, strong = np.corrcoef(a.ravel(), b.ravel())[0, 1], a.std() / b.std()
    assert same > .93 and .85 < strong < 1.15, (same, strong)
    return f"shader: WebGL2 and Python agree {same:.1%}, strength {strong:.2f} (the card blurs with mip levels, Python with a bell curve)"


if __name__ == "__main__":
    jobs = dict(sample=sample, scale=scale, flat=flat, asked=asked, open_sky=open_sky, shader=shader)
    try:
        for k in sys.argv[1:] or jobs:
            print(jobs[k](), flush=True)
        print("all good")
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
