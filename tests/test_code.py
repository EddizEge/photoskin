#!/usr/bin/env python3
"""python tests/test_code.py          strokes.py, as_code.py and decoder/surface.js on a made-up board and a thin ring; one to two minutes
python tests/test_code.py strokes   only this part: strokes, cloth, table, aged, refused or page (aged and page are skipped without Node + Chrome / Edge)"""
import json, os, pathlib, shutil, subprocess, sys, tempfile
os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "tests/fixtures")]
import as_code, layers, strokes
from bands import blur, lab, load, rgb, save
from fit import grid_draw
from make_target import surface

TMP, N = pathlib.Path(tempfile.mkdtemp(prefix="photoskin_code_")), 512
BOARD, RING, MM = (16, 16, 300, 480), (330, 16, 160, 160), 512.  # pieces of the atlas: x, y, w, h; width of the atlas in mm


def maps():
    """A wooden board with a row of rusty nails, and a thin pale ring with a dark mark on it, as unwrap.py would leave them."""
    y, x = np.mgrid[0:N, 0:N] + .5
    own = np.zeros((N, N), np.uint8)
    own[16:496, 16:316] = 1
    r = np.hypot(x - 410, y - 96)
    own[(r > 70) & (r < 78)] = 2
    a = lab(np.clip(rgb(surface("wood", N, 4)), 0, 1).astype(np.float32))
    for i in range(8):  # rust: another hue, hardly another lightness
        a[..., 1:] += np.exp(-((x - 60 - 30 * i) ** 2 + (y - 250) ** 2) / 40)[..., None] * np.float32([22, 26])
    a[own == 2] = [78, 0, 6]
    a[(own == 2) & (np.abs(y - 96) < 6) & (x > 410)] = [40, 0, 6]
    a[own == 0] = 0
    first = np.clip(rgb(a), 0, 1)
    d = TMP / "maps"
    d.mkdir(), (TMP / "shots").mkdir()
    save(d / "color.png", first), save(d / "ao.png", np.dstack([np.where(own > 0, .55 + .45 * np.clip((x - 16) / 60, 0, 1), 1)] * 3))
    green = np.where((own == 1)[..., None], layers.encode(np.float32([.10, .22, .12]) * (layers.linear(first) @ layers.LUM)[..., None] ** .4 * 2), first)
    chips = blur(np.random.default_rng(3).normal(size=(N, N)).astype(np.float32), 9)
    order = np.where(own == 1, np.argsort(np.argsort(-chips.ravel())).reshape(N, N) / N / N, 1)
    (TMP / "green").mkdir()
    save(TMP / "green/color.png", np.where((order < .12)[..., None], first, green)), save(TMP / "green/order.png", np.dstack([order] * 3))
    worn = a + (blur(np.random.default_rng(8).normal(size=(N, N)).astype(np.float32), 12) * 60)[..., None] * np.float32([1, .1, .2]) * (own == 1)[..., None]  # eighty years: paler and darker places
    worn[..., 0] -= 45 * np.exp(-(((x - 160) ** 2 + (y - 256) ** 2) / 900) ** 2) * (own == 1)  # and soot in the middle
    (TMP / "old").mkdir()
    save(TMP / "old/color.png", np.where((own > 0)[..., None], np.clip(rgb(worn), 0, 1), first))
    Image.fromarray(own).save(TMP / "shots/part.png")
    charts = [dict(zip("xywh", (v / N for v in q))) for q in (BOARD, RING)]
    parts = [dict(id=1, name="oak", roughness=.6), dict(id=2, name="mystery", roughness=.4)]
    (TMP / "shots/shots.json").write_text(json.dumps(dict(views=[], parts=parts, atlas=dict(mm=MM, part="part.png", charts=charts))))
    return own, a


def run(*a, ok=True):
    r = subprocess.run([sys.executable, str(ROOT / "scripts/as_code.py"), "shots", "--maps", "maps", "--size", str(N), *a], cwd=TMP, capture_output=True, text=True)
    assert (r.returncode == 0) == ok and (ok or "STOP" in r.stderr), f"{a}\n{r.stdout}{r.stderr}"
    return r.stdout + r.stderr


def lines():
    """Strokes find a thin line and a soft spot, stay on their piece, and survive being written down as text."""
    n = 256
    y, x = np.mgrid[0:n, 0:n] + .5
    own = np.where(x < 128, 1, 2) * ((np.minimum(x, y) > 12) & (np.maximum(x, y) < n - 12))  # an empty margin, as every layout has
    B = np.float32(9 * np.exp(-(((x - 60) * .8 + (y - 120) * .6) / 1.2) ** 2) * (x < 128) - 6 * np.exp(-((x - 190) ** 2 + (y - 60) ** 2) / 50)) * (own > 0)  # the line stops at the border
    q = strokes.search(B, own, 400)
    text, top = strokes.pack(*q, n)
    back = strokes.draw(*strokes.unpack(text, top, n), own)
    left = float(np.sqrt(((back - B) ** 2).mean() / (B ** 2).mean()))
    assert left < .1 and set(text) <= set(strokes.CHARS.tobytes().decode()) and len(text) <= 2 * (n // strokes.TILE) ** 2 + 4 * 400, (left, len(text))
    card = strokes.card(B, own, 400)
    if card is not None:
        same = float(np.sqrt(((strokes.draw(*card, own) - B) ** 2).mean() / (B ** 2).mean()))
        assert same < .1, same
    how = "graphics card SKIPPED" if card is None else f"on the graphics card {1 - same:.0%}"
    return f"strokes: {len(q[0])} of them put back a line and a spot to {1 - left:.0%} ({how}), nothing beyond the border of the piece"


def cloth():
    """The threads of a weave are found and measured; where there is no weave nothing is found."""
    n, mm = 512, .6
    y, x = (np.mgrid[0:n, 0:n] + .5) * mm
    r = np.random.default_rng(2)
    bend = lambda: 1.5 * blur(r.normal(size=(n, n)).astype(np.float32), 40) * 40
    grain = 3 * blur(r.normal(size=(n, n)).astype(np.float32), 1) * 3
    weave = 60 + 2.5 * np.cos(2 * np.pi * x / 1.9 + bend()) + 2 * np.cos(2 * np.pi * y / 2.4 + bend()) + grain
    mine = np.zeros((n, n), bool)
    mine[40:460, 60:480] = True
    got = as_code.threads(np.float32(weave) * mine, mine, mm)
    assert got and abs(got[0] / 1.9 - 1) < .06 and abs(got[1] / 2.4 - 1) < .06 and .6 < got[2] / np.sqrt(2.5 ** 2 / 2 + 2 ** 2 / 2) < 1.4, got
    lines = np.float32(60 + 4 * np.cos(2 * np.pi * x / 2)) + grain  # wood has lines one way only
    assert as_code.threads((60 + grain) * mine, mine, mm) is None and as_code.threads(lines * mine, mine, mm) is None
    assert as_code.word("speaker_cloth") == "cloth" and as_code.word("dial") is None
    return f"cloth: threads 1.9 and 2.4 mm apart measured as {got[0]:.2f} and {got[1]:.2f}; nothing found in even noise and in lines that run one way"


def python_look(t):
    """The first look, drawn from the text in Python -> Lab."""
    n, ids, out, at = t["size"], np.zeros((N, N), int), np.zeros((N, N, 3), np.float32), 0
    for i, q in enumerate(t["at"]):
        ids[q[1]:q[1] + q[3], q[0]:q[0] + q[2]] = i + 1
    b = t["base"]
    D, H = strokes.draw(*strokes.unpack(b["strokes"], b["amp"], n), ids), strokes.draw(*strokes.unpack(b["hue"]["strokes"], b["hue"]["amp"], n // 2), ids, 2)
    for q, h, axis in zip(t["at"], b["head"], b["hue"]["axis"]):
        z = np.s_[q[1]:q[1] + q[3], q[0]:q[0] + q[2]]
        for c in range(3):
            gx, gy, lo, hi = h[4 * c:4 * c + 4]
            out[z][..., c] = lo if hi == 999 else grid_draw([gx, gy, lo, hi, b["text"][at:at + gx * gy]], q[3], q[2])
            at += gx * gy
        out[z] += D[z][..., None] * np.float32([1, *h[12:14]]) + H[z][..., None] * np.float32([0, *axis])
    assert at == len(b["text"])
    return out


def table():
    said = run("--paint", "green", "--kb", "30", "--out", "code")
    raw = (TMP / "code/surface.json").read_text(encoding="utf-8")
    t = json.loads(raw)
    assert "data:" not in raw and len(raw) < 80 * 1024 and set(t["layers"]) == {"paint"}, (len(raw), t["layers"])
    assert t["parts"]["1"]["kind"] == "wood" and t["parts"]["2"]["kind"] == "general" and "mystery: " in said, t["parts"]
    got = python_look(t)
    d = np.abs(np.stack([blur((got - LOOK)[..., c], 1.5, np.float32(OWN > 0)) for c in range(3)], -1))
    board, ring, nail = d[OWN == 1].mean(0), d[OWN == 2], (slice(247, 254), slice(57, 64))
    rust = (got[nail].mean((0, 1)) - got[270:277, 57:64].mean((0, 1)))[1:]
    assert board[0] < 1.6 and board[1:].max() < 1.6, board
    assert ring[:, 0].max() < 15 and ring[:, 0].mean() < 1.5, (ring.max(0), ring.mean(0))  # a grid that swings outside a thin ring leaves black blots on it
    assert rust.min() > 6, rust
    return f"table: {len(raw) / 1024:.0f} KB of text; board within {board[0]:.1f} L*, {board[1:].max():.1f} in hue; ring at worst {ring[:, 0].max():.0f} L* off; the rust is there"


def aged():
    """The old look keeps its dirt, the places age one after the other, the soot first, and the dirt slider does not lay the soot on twice."""
    said = run("--wear", "old", "--kb", "20", "--out", "code_old")
    t = json.loads((TMP / "code_old/surface.json").read_text(encoding="utf-8"))
    assert set(t["layers"]) == {"paint", "wear", "grime"} and t["wear"]["strokes"], (t["layers"], said)
    if not shutil.which("node"):
        return "aged: page SKIPPED, no Node"
    got = browser("aged", "code_old")
    if got is None:
        return "aged: page SKIPPED, no Chrome or Edge"
    order = np.frombuffer(got["order"], np.uint8).reshape(N, N, 4)[..., 0] / 255
    q, soot = np.quantile(order[blur(np.float32(OWN == 1), 2) > .99], (.25, .5, .75)), order[246:266, 150:170].mean()
    assert np.abs(q - (.25, .5, .75)).max() < .08 and soot < .1, (q, soot)
    mid = {k: np.frombuffer(v, np.uint8).reshape(400, 400, 4)[190:210, 185:215, :3].mean() for k, v in got.items() if k != "order"}
    new, old = mid["new"] - mid["new_dirty"], mid["old"] - mid["old_dirty"]
    assert mid["old"] < .6 * mid["new"] and new > 20 and old < .15 * new, mid
    return f"aged: a quarter, half and three quarters of the board age by {q[0]:.2f}, {q[1]:.2f}, {q[2]:.2f} of the way, the soot at {soot:.2f}; dirt darkens the new board by {new:.0f}, the old one by {old:.0f}"


def refused():
    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(lambda v: run(*v, "--out", "no", ok=False), (("--fine", "oak=cheese"), ("--wear", "nothing")))
    assert "knows the materials oak, mystery" in a and "neither a folder of maps nor a look" in b, (a, b)
    return "refused: a kind that does not exist, a look that does not exist"


PAGE = r"""<!doctype html><meta charset="utf-8"><script type="module">
const DATA = /*DATA*/, mod = (s) => URL.createObjectURL(new Blob([s], { type: 'text/javascript' })), core = mod(DATA.core), THREE = await import(mod(DATA.three.replaceAll('./three.core.min.js', core)));
const { drawTables, loadSurface } = await import(mod(DATA.decoder)), { apply } = await import(mod(DATA.helper)), W = 400;
window.tables = async () => { // the picture the card makes out of the text
  const r = new THREE.WebGLRenderer(), s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2), files = {}; r.setSize(DATA.t.size, DATA.t.size, false); cam.position.z = 1;
  const { out } = drawTables(THREE, r, DATA.t, DATA.t.size), m = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main() { gl_FragColor = vec4(texture2D(t, u).rgb, 1.); }' });
  s.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m)); const to = new THREE.WebGLRenderTarget(DATA.t.size, DATA.t.size, { colorSpace: THREE.SRGBColorSpace });
  for (const [k, i] of [['look', 0], ['mask', 2]]) { to.texture.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace; const own = new THREE.WebGLRenderTarget(DATA.t.size, DATA.t.size, { colorSpace: to.texture.colorSpace }); m.uniforms.t.value = out[i]; r.setRenderTarget(own); r.render(s, cam); const o = new Uint8Array(4 * DATA.t.size ** 2); r.readRenderTargetPixels(own, 0, 0, DATA.t.size, DATA.t.size, o); files[k] = o; }
  return { files };
};
window.aged = async () => {
  const files = {}, r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }), gl = r.getContext(), cam = new THREE.PerspectiveCamera(30, 1, 0.01, 9), s = new THREE.Scene(), code = loadSurface(THREE, r, DATA.t), n = DATA.t.size;
  const m = new THREE.ShaderMaterial({ uniforms: { t: { value: code.uniforms.skinM.value } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main() { gl_FragColor = vec4(vec3(texture2D(t, u).a), 1.); }' }), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), to = new THREE.WebGLRenderTarget(n, n), o = new Uint8Array(4 * n * n);
  q.frustumCulled = false; s.add(q); r.setRenderTarget(to); r.render(s, cam); r.readRenderTargetPixels(to, 0, 0, n, n, o); files.order = o; r.setRenderTarget(null); s.remove(q);
  r.setSize(W, W, false); cam.position.set(0, 0, 1); const board = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.48), Object.assign(new THREE.MeshStandardMaterial(), { name: 'oak' })), g = new THREE.Group(), at = board.geometry.attributes.uv; for (let i = 0; i < 4; i++) at.setXY(i, (16 + 300 * at.getX(i)) / n, (16 + 480 * at.getY(i)) / n); g.add(board); s.add(g, new THREE.AmbientLight(0xffffff, 3)); // its uv is the board in the atlas
  const skin = await apply(THREE, g, null, { code }), shot = (k, wear, grime) => { skin.set('wear', { amount: wear }); skin.set('grime', { amount: grime }); r.render(s, cam); const o = new Uint8Array(W * W * 4); gl.readPixels(0, 0, W, W, gl.RGBA, gl.UNSIGNED_BYTE, o); files[k] = o; };
  shot('new', 0, 0); shot('new_dirty', 0, 1); shot('old', 1, 0); shot('old_dirty', 1, 1); return { files };
};
window.scene = async () => {
  const files = {}, errors = [], once = async (tag) => {
    const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }), gl = r.getContext(), cam = new THREE.PerspectiveCamera(30, 1, 0.01, 9), s = new THREE.Scene(); r.debug.onShaderError = (g, p, v, f) => errors.push(g.getShaderInfoLog(f) + g.getShaderInfoLog(v)); r.setSize(W, W, false); cam.position.set(0.25, 0.2, 1); cam.lookAt(0, 0, 0);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.05), Object.assign(new THREE.MeshStandardMaterial(), { name: 'oak' })), g = new THREE.Group(); g.add(box); s.add(g, new THREE.AmbientLight(0xffffff, 1.5), new THREE.DirectionalLight(0xffffff, 2));
    const skin = await apply(THREE, g, null, { code: loadSurface(THREE, r, DATA.t) }), shot = (n) => { r.render(s, cam); const o = new Uint8Array(W * W * 4); gl.readPixels(0, 0, W, W, gl.RGBA, gl.UNSIGNED_BYTE, o); files[tag + n] = o; };
    shot('bare'); skin.set('paint', { amount: 1, color: '#2040d0' }); shot('blue'); skin.brush(r, new THREE.Vector3(0.05, 0, 0.025), 0.05, { from: new THREE.Vector3(-0.05, 0, 0.025) }); shot('scraped'); skin.brush.clear(r); shot('again');
    try { skin.set('wear', { amount: 1 }); } catch (e) { files.said = new TextEncoder().encode(e.message); }
  };
  await once('a_'); await once('b_'); if (errors.length) throw new Error(errors.join()); return { files };
};
</script>"""


def browser(call, code="code"):
    d = {k: (ROOT / f"examples/shield/three/three.{f}.min.js").read_text(encoding="utf-8") for k, f in (("three", "module"), ("core", "core"))}  # from the example, nothing is downloaded
    read = lambda f: (ROOT / f).read_text(encoding="utf-8")
    data = dict(three=d["three"], core=d["core"], helper=read("helpers/three-capture.js"), decoder=read("decoder/surface.js"), t=json.loads((TMP / code / "surface.json").read_text(encoding="utf-8")))
    f, out = TMP / f"{call}.html", TMP / call
    f.write_text(PAGE.replace("/*DATA*/", json.dumps(data).replace("</", "<\\/")), encoding="utf-8")
    r = subprocess.run(["node", str(ROOT / "helpers/shoot.mjs"), f.as_uri(), "--out", str(out), "--call", f"{call}()"], capture_output=True, text=True)
    if "no Chrome" in r.stderr or "did not start" in r.stderr:
        return None
    assert out.exists() and "error" not in r.stderr.lower(), r.stdout + r.stderr
    return {q.name: q.read_bytes() for q in out.iterdir()}


def page():
    """The card draws the same table as Python; the same frame twice is the same to the last bit; paint, brush and clear do what they say."""
    if not shutil.which("node"):
        return "page: SKIPPED, no Node"
    if not (TMP / "code/surface.json").exists():
        table()
    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(browser, ("tables", "scene"))
    if a is None or b is None:
        return "page: SKIPPED, no Chrome or Edge"
    look = np.frombuffer(a["look"], np.uint8).reshape(N, N, 4)[..., :3] / 255
    want = np.clip(rgb(python_look(json.loads((TMP / "code/surface.json").read_text(encoding="utf-8")))), 0, 1)
    off = float(np.abs(look - want)[OWN > 0].mean() * 255)
    assert off < 2.5, off
    p = {k: np.frombuffer(v, np.uint8).reshape(400, 400, 4)[..., :3].astype(int) for k, v in b.items() if k != "said"}
    assert all((p["a_" + k] == p["b_" + k]).all() for k in ("bare", "blue", "scraped", "again")), "two loads of the same table drew two pictures"
    mid, blue = np.s_[190:210, 185:215], lambda x: float((x[..., 2] - x[..., 0]).mean())
    assert blue(p["a_bare"][mid]) < 0 < 40 < blue(p["a_blue"][mid]) and blue(p["a_scraped"][mid]) < 15, [blue(p["a_" + k][mid]) for k in ("bare", "blue", "scraped")]
    assert (p["a_again"] == p["a_blue"]).all() and b"no layer called wear" in b["said"], b["said"]
    return f"page: WebGL2 and Python draw the same table (off by {off:.1f}/255), the same frame twice is identical, painted, scraped, cleared"


if __name__ == "__main__":
    jobs = dict(strokes=lines, cloth=cloth, table=table, aged=aged, refused=refused, page=page)
    try:
        OWN, LOOK = maps()
        for k in sys.argv[1:] or jobs:
            print(jobs[k](), flush=True)
        print("all passed")
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
