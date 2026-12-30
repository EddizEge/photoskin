#!/usr/bin/env python3
"""python tests/test_layers.py   layers.py, layers.js and layers.wgsl on procedural looks, under a minute. Without Node + Chrome / Edge the shaders are skipped."""
import base64, json, os, pathlib, shutil, subprocess, sys, tempfile
os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "tests/fixtures")]
import layers as y
from bands import blur, delta_e, lab, rgb, save
from make_target import surface

TMP, N = pathlib.Path(tempfile.mkdtemp(prefix="photoskin_layers_")), 512


def looks():
    """A wooden board (with an empty margin, like an atlas) and what could become of it."""
    r = np.random.default_rng(5)
    noise = lambda s: (lambda z: z / z.std())(blur(r.normal(size=(N, N)).astype(np.float32), s))
    lin, W = y.linear, y.linear(rgb(surface("wood")))
    own = np.zeros((N, N), bool)
    own[16:-16, 16:300], own[40:-60, 330:-16] = True, True
    rank = lambda v: np.where(own, np.argsort(np.argsort(v.ravel())).reshape(v.shape) / v.size, 1).astype(np.float32)
    L = lab(y.encode(W))[..., 0]
    height = np.where(own, np.clip(.5 + (L - blur(L, 4)) / 16, 0, 1), .5)
    g, chips = W @ y.LUM, y.smooth((noise(9) + .5 * noise(3) - 1.6) * 3)[..., None]
    shade = (g / g.mean())[..., None] ** .4
    coat = lambda c: np.float32(c) * shade * (1 - chips) + W * chips
    out = dict(first=(W, None), green=(coat([.10, .22, .12]), rank(chips[..., 0] * -1 + .3 * noise(12))))
    bare = y.smooth((noise(14) + .4 * noise(4) - .4) * 2)[..., None]
    old = W * [.62, .55, .5] * (1 - bare) + bare * (.33 * g / g.mean())[..., None] * np.float32([1, .82, .62])
    d = np.clip(noise(26) - .8, 0, .8)[..., None]
    t = np.exp(-d * y.THROUGH)
    out["old"] = old * t + np.float32([.04, .03, .02]) * (1 - t), rank(-bare[..., 0] - d[..., 0] + .1 * noise(6))
    x = np.arange(N)[None].repeat(N, 0) // 32 % 3
    out["stripes"] = np.float32([[.4, .05, .05], [.05, .3, .08], [.06, .1, .45]])[x] * shade, rank(noise(9))
    out["clean"] = W * 1.5, rank(noise(9))
    for k, (c, o) in out.items():
        (TMP / k).mkdir()
        save(TMP / k / "color.png", y.encode(np.where(own[..., None], np.clip(c, 0, 1), .3)))
        save(TMP / k / "height.png", np.dstack([height] * 3)), save(TMP / k / "rough.png", np.full((N, N, 3), .6))
        if o is not None:
            save(TMP / k / "order.png", np.dstack([np.clip(o, 0, 1)] * 3))
    json.dump(dict(mm_per_texel=.5), open(TMP / "first/maps.json", "w"))


def run(*a, ok=True):
    r = subprocess.run([sys.executable, str(ROOT / "scripts/layers.py"), "first", *a, "--size", str(N)], cwd=TMP, capture_output=True, text=True)
    assert (r.returncode == 0) == ok and (ok or r.returncode == 2 and "STOP" in r.stderr), f"{a}\n{r.stdout}{r.stderr}"
    return r.stdout + r.stderr


def fit():
    run("--paint", "green", "--wear", "old", "--grime", "old", "--out", "lay")
    b = json.load(open(TMP / "lay/layers.json"))
    c = b["check"]
    assert set(b["layers"]) == {"paint", "wear", "grime"} and all(v["broad"] < 2 and v["pixel"] < 2.5 for v in c.values()), c
    want = lab(np.float32(y.encode(np.float32([[[.10, .22, .12]]]))))
    got = lab(np.float32(y.encode(np.float32([[b["layers"]["paint"]["color"]]]))))
    assert np.abs(got - want)[..., 1:].max() < 6, (got, want)
    dirt = b["layers"]["grime"]["dirt"]
    assert dirt[0] > dirt[1] > dirt[2], dirt
    return "layers: " + "; ".join(f"{k} put back within dE00 {v['pixel']} (broad {v['broad']}), lowest match {min(v['match']):.2f}" for k, v in c.items())


def refused():
    with ThreadPoolExecutor(3) as pool:
        a, b, c = pool.map(lambda v: run(f"--{v[0]}", v[1], "--out", f"no_{v[0]}", ok=False), (("paint", "stripes"), ("wear", "stripes"), ("grime", "clean")))
    assert "does not come down to layers" in a or "no coat of one colour" in a, a
    assert "does not come down to layers" in b and "nowhere darker" in c, (b, c)
    assert not list((TMP / "no_wear").glob("*")), "a refused look left files behind"
    return "refused: a coat in three colours as paint and as wear, a cleaner look as grime"


PAGE = r"""<!doctype html><meta charset="utf-8"><script type="module">
/*JS*/
const DATA = /*DATA*/, WGSL = `/*WGSL*/`, N = DATA.n, { A, B, uniforms } = await readLayers(DATA.book), base = await picture(DATA.base), all = DATA.jobs;
const setup = (j) => { const U = uniforms.map((v) => [...v]); U[0][0] = j.paint; U[0][3] = 0; U[2][0] = j.wear; U[3][0] = j.grime; return new Float32Array(U.flat()); };
window.webgl = () => {
  const c = document.createElement('canvas'), gl = c.getContext('webgl2'), p = gl.createProgram(), files = {}; c.width = c.height = N;
  [[gl.VERTEX_SHADER, 'void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }'], [gl.FRAGMENT_SHADER, `precision highp float; uniform sampler2D A, B, base; out vec4 o; ${LAYERS_GLSL}
    void main() { ivec2 q = ivec2(gl_FragCoord.xy); vec3 a = texelFetch(A, q, 0).rgb, b = texelFetch(B, q, 0).rgb, w = layerWeights(a, b, vec2(0.), .5); vec3 c = clamp(layerColor(texelFetch(base, q, 0).rgb, a, b, w), 0., 1.); o = vec4(mix(12.92 * c, 1.055 * pow(max(c, vec3(1e-6)), vec3(1. / 2.4)) - .055, step(.0031308, c)), 1.); }`]].forEach(([k, s]) => { const h = gl.createShader(k); gl.shaderSource(h, `#version 300 es\n${s}`); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); });
  gl.linkProgram(p); gl.useProgram(p); [[A, gl.RGBA8], [B, gl.RGBA8], [base, gl.SRGB8_ALPHA8]].forEach(([im, f], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, f, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.uniform1i(gl.getUniformLocation(p, ['A', 'B', 'base'][i]), i); });
  gl.viewport(0, 0, N, N); for (const j of all) { gl.uniform4fv(gl.getUniformLocation(p, 'layerU'), setup(j)); gl.drawArrays(gl.TRIANGLES, 0, 3); const o = new Uint8Array(N * N * 4); gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, o); files[j.name] = o; } return { files };
};
window.webgpu = async () => {
  const dev = await (await navigator.gpu?.requestAdapter())?.requestDevice(); if (!dev) return { files: { none: new Uint8Array(1) } }; const X = GPUTextureUsage, files = {};
  const module = dev.createShaderModule({ code: `${WGSL}
@group(0) @binding(0) var A: texture_2d<f32>; @group(0) @binding(1) var B: texture_2d<f32>; @group(0) @binding(2) var base: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4. - 1., f32(i >> 1u) * 4. - 1., 0., 1.); }
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f { let q = vec2i(at.xy); let a = textureLoad(A, q, 0).rgb; let b = textureLoad(B, q, 0).rgb; let w = layers_weights(a, b, vec2f(0.), .5);
  let more = layers_rough(.5, a, w) + layers_height(.5, b, .5, w); return vec4f(layers_color(textureLoad(base, q, 0).rgb, a, b, w), clamp(more, 1., 1.)); }` });
  const pipe = dev.createRenderPipeline({ layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format: 'rgba8unorm-srgb' }] } }), group = (g, r) => dev.createBindGroup({ layout: pipe.getBindGroupLayout(g), entries: r.map((resource, binding) => ({ binding, resource })) });
  const views = []; for (const [im, format] of [[A, 'rgba8unorm'], [B, 'rgba8unorm'], [base, 'rgba8unorm-srgb']]) { const t = dev.createTexture({ size: [N, N], format, usage: X.TEXTURE_BINDING | X.COPY_DST | X.RENDER_ATTACHMENT }); dev.queue.copyExternalImageToTexture({ source: im }, { texture: t }, [N, N]); views.push(t.createView()); }
  for (const j of all) {
    const u = dev.createBuffer({ size: 384, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(u, 0, setup(j)); const out = dev.createTexture({ size: [N, N], format: 'rgba8unorm-srgb', usage: X.RENDER_ATTACHMENT | X.COPY_SRC }), back = dev.createBuffer({ size: N * N * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = dev.createCommandEncoder(), pass = enc.beginRenderPass({ colorAttachments: [{ view: out.createView(), loadOp: 'clear', storeOp: 'store' }] }); pass.setPipeline(pipe); pass.setBindGroup(0, group(0, views)); pass.setBindGroup(1, group(1, [{ buffer: u }])); pass.draw(3); pass.end();
    enc.copyTextureToBuffer({ texture: out }, { buffer: back, bytesPerRow: N * 4 }, [N, N]); dev.queue.submit([enc.finish()]); await back.mapAsync(GPUMapMode.READ); files[j.name] = new Uint8Array(back.getMappedRange().slice(0));
  } return { files };
};
/*THREE*/
</script>"""

SCENE = r"""
const mod = (s) => URL.createObjectURL(new Blob([s], { type: 'text/javascript' })), core = mod(DATA.core), THREE = await import(mod(DATA.three.replaceAll('./three.core.min.js', core))), { apply } = await import(mod(DATA.helper));
window.scene = async () => {
  const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }), gl = r.getContext(), cam = new THREE.OrthographicCamera(-1.1, 1.1, 1.1, -1.1, 0, 9), s = new THREE.Scene(), files = {}; r.setSize(300, 300, false); cam.position.z = 3;
  const g = new THREE.Group(), m = Object.assign(new THREE.MeshStandardMaterial(), { name: 'wood' }); for (const x of [-0.5, 0.5]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.98, 2, 0.2), m); b.position.x = x; g.add(b); } s.add(g, new THREE.AmbientLight(0xffffff, Math.PI));
  const skin = await apply(THREE, g, { color: DATA.base, rough: DATA.rough, height: DATA.height }, { layers: await loadLayers(THREE, DATA.book) });
  const shot = (n) => { r.render(s, cam); const o = new Uint8Array(300 * 300 * 4); gl.readPixels(0, 0, 300, 300, gl.RGBA, gl.UNSIGNED_BYTE, o); files[n] = o; };
  shot('bare'); skin.set('paint', { amount: 1, color: '#2040d0' }); shot('blue'); skin.brush(r, new THREE.Vector3(0.3, 0, 0.1), 0.25, { from: new THREE.Vector3(-0.3, 0, 0.1) }); shot('scraped'); skin.brush.clear(r); shot('again');
  let said = ''; try { skin.set('gold', { amount: 1 }); } catch (e) { said = e.message; } files.said = new TextEncoder().encode(said); return { files };
};"""


def browser(call, jobs, three=False):
    if not shutil.which("node"):
        return None
    url = lambda f: f"data:image/{f.suffix[1:]};base64," + base64.b64encode(f.read_bytes()).decode()
    read = lambda f: (ROOT / f).read_text(encoding="utf-8")
    book = json.load(open(TMP / "lay/layers.json"))
    for v in book["layers"].values():
        v["files"] = {k: url(TMP / "lay" / f) for k, f in v["files"].items()}
    data = dict(n=N, book=book, base=url(TMP / "first/color.png"), rough=url(TMP / "first/rough.png"), height=url(TMP / "first/height.png"), jobs=jobs)
    if three:
        d = {k: (ROOT / f"examples/shield/three/three.{f}.min.js").read_text(encoding="utf-8") for k, f in (("three", "module"), ("core", "core"))}
        data.update(three=d["three"], core=d["core"], helper=read("helpers/three-capture.js"))
    page = PAGE.replace("/*THREE*/", SCENE if three else "").replace("/*JS*/", read("decoder/layers.js").replace("export ", "")).replace("/*WGSL*/", read("decoder/layers.wgsl").replace("`", "")).replace("/*DATA*/", json.dumps(data).replace("</", "<\\/"))
    f, out = TMP / f"{call.strip('()')}.html", TMP / call.strip("()")
    f.write_text(page, encoding="utf-8")
    r = subprocess.run(["node", str(ROOT / "helpers/shoot.mjs"), f.as_uri(), "--out", str(out), "--call", call], capture_output=True, text=True)
    if "no Chrome" in r.stderr:
        return None
    assert out.exists() and "error" not in r.stderr.lower(), r.stdout + r.stderr
    return {q.name: q.read_bytes() for q in out.iterdir()}


def shaders():
    """Half-way amounts of all three layers: Python, WebGL2 and WebGPU must draw the same colours."""
    jobs = [dict(name="full", paint=0, wear=1, grime=1), dict(name="half", paint=.55, wear=.5, grime=.7), dict(name="coat", paint=1, wear=0, grime=0)]
    with ThreadPoolExecutor(2) as pool:
        a, b = pool.map(lambda c: browser(c, jobs), ("webgl()", "webgpu()"))
    if not a:
        return "shaders: SKIPPED, no Node with Chrome or Edge"
    book, worst = json.load(open(TMP / "lay/layers.json")), [0, 0]
    grey = lambda f: np.asarray(Image.open(TMP / "lay" / f).convert("L").resize((N, N), Image.Resampling.BILINEAR), np.float32) / 255
    base = y.linear(np.asarray(Image.open(TMP / "first/color.png").convert("RGB"), np.float32) / 255)
    pic = lambda v: np.frombuffer(v, np.uint8).reshape(N, N, 4)[..., :3] / 255
    for j in jobs:
        c = base
        for k in ("wear", "paint", "grime"):
            c = y.put(k, c, {q: grey(f) for q, f in book["layers"][k]["files"].items()}, book["layers"][k], j[k])
        d = np.abs(y.encode(np.clip(c, 0, 1)) - pic(a[j["name"]]))
        worst[0] = max(worst[0], float(d.mean()))
        if "none" not in b:
            worst[1] = max(worst[1], float(np.abs(pic(a[j["name"]]) - pic(b[j["name"]])).mean()))
    assert worst[0] < .008 and worst[1] < .004, worst
    return f"shaders: WebGL2 and Python differ by {worst[0] * 255:.1f}/255, " + ("WebGPU SKIPPED, no adapter" if "none" in b else f"WebGPU and WebGL2 by {worst[1] * 255:.1f}/255")


def three():
    got = browser("scene()", [], True)
    if not got:
        return "three.js: SKIPPED"
    p = {k: np.frombuffer(v, np.uint8).reshape(300, 300, 4)[..., :3].astype(int) for k, v in got.items() if k != "said"}
    mid, blue = np.s_[140:160, 110:190], lambda x: float((x[..., 2] - x[..., 0]).mean())
    assert blue(p["bare"][mid]) < 0 < 40 < blue(p["blue"][mid]), "the coat did not take the colour"
    assert blue(p["scraped"][mid]) < 10 and np.abs(p["scraped"][250:280, 60:240] - p["blue"][250:280, 60:240]).max() <= 1, "the brush missed or went too far"
    assert np.abs(p["again"] - p["blue"]).max() <= 1 and b"no layer called gold" in got["said"], got["said"]
    return "three.js: colour set, scraped across two parts, nothing else touched, brush cleared"


if __name__ == "__main__":
    try:
        looks()
        print(fit(), flush=True)
        with ThreadPoolExecutor(3) as pool:
            for f in [pool.submit(q) for q in (refused, shaders, three)]:
                print(f.result(), flush=True)
        print("all passed")
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
