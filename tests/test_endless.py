#!/usr/bin/env python3
"""python tests/test_endless.py          endless.py, shrink.py and both shaders on procedural surfaces; about a minute. Without Node + Chrome / Edge the shaders are skipped.
python tests/test_endless.py shrink   only this part: advice, colours, shader or shrink
python tests/test_endless.py speed    how much longer a 1920 x 1080 picture takes on this graphics card, compared with one ordinary texture"""
import base64, io, json, os, pathlib, shutil, subprocess, sys, tempfile
os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "tests/fixtures")]
import endless as e
from bands import blur, delta_e, lab, load, rgb, save
from make_target import surface
from shrink import encode, small

TMP = pathlib.Path(tempfile.mkdtemp(prefix="photoskin_endless_"))

PAGE = r"""<!doctype html><meta charset="utf-8"><script type="module">
/*JS*/
const WGSL = `/*WGSL*/`, DATA = /*DATA*/, HEAD = `#version 300 es
precision highp float; precision highp int; uniform vec4 view, tilt; out vec4 o;
vec2 place(vec2 at) { return tilt.x > 0. ? vec2(at.x - .5, 1.) * view.x * tilt.y / (at.y + tilt.x) + view.zw : at * view.xy + view.zw; }
vec3 enc(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, vec3(1e-6)), vec3(1. / 2.4)) - .055, step(.0031308, c)); }`;
const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false }), E = await loadEndless(DATA.table, DATA.picture);
const program = (body) => { const p = gl.createProgram(); [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0., 1.); }'], [gl.FRAGMENT_SHADER, HEAD + body]].forEach(([k, s]) => { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }); gl.linkProgram(p); return p; };
const P = { endless: program(`${ENDLESS_GLSL}\nuniform vec2 full; void main() { o = vec4(enc(endless(place(gl_FragCoord.xy / full))), 1.); }`), plain: program('uniform sampler2D plain; uniform vec2 full; void main() { o = vec4(enc(texture(plain, place(gl_FragCoord.xy / full)).rgb), 1.); }') };
const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
const tex = (unit, inner, w, h, format, type, data, mip) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, data); const s = (k, v) => gl.texParameteri(gl.TEXTURE_2D, k, v); s(gl.TEXTURE_MAG_FILTER, gl.LINEAR); s(gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); if (mip) gl.generateMipmap(gl.TEXTURE_2D); else { s(gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); s(gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); } };
tex(0, gl.RGBA8, E.size, E.size, gl.RGBA, gl.UNSIGNED_BYTE, E.gauss, true); tex(1, gl.RGBA16F, ...E.lutSize, gl.RGBA, gl.FLOAT, E.lut, false);
const im = new Image(); im.src = DATA.picture; await im.decode(); const c = document.createElement('canvas'); c.width = c.height = E.size; const cx = c.getContext('2d'); cx.drawImage(im, 0, 0);
tex(2, gl.SRGB8_ALPHA8, E.size, E.size, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(cx.getImageData(0, 0, E.size, E.size).data.buffer), true);
const set = (which, w, h, view, tilt, a) => { const p = P[which], u = (n) => gl.getUniformLocation(p, n), U = E.uniforms.slice(); U[15] = a; for (const k of [0, 2]) { gl.activeTexture(gl.TEXTURE0 + k); gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, a); } gl.useProgram(p); gl.uniform1i(u('endlessMap'), 0); gl.uniform1i(u('endlessLut'), 1); gl.uniform1i(u('plain'), 2); gl.uniform4fv(u('endlessU'), U); gl.uniform4fv(u('view'), view); gl.uniform4fv(u('tilt'), tilt); gl.uniform2f(u('full'), w, h); gl.viewport(0, 0, w, h); };
window.pictures = () => { const files = {}; for (const [name, which, w, h, view, tilt, a] of DATA.jobs) { canvas.width = w; canvas.height = h; set(which, w, h, view, tilt, a); gl.drawArrays(gl.TRIANGLES, 0, 3); const o = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, o); files[name] = o; } return { files }; };
window.webgpu = async () => {
  const dev = await (await navigator.gpu?.requestAdapter())?.requestDevice(); if (!dev) return { files: { none: new Uint8Array(1) } };
  const N = 256, n = E.size, B = GPUTextureUsage, module = dev.createShaderModule({ code: WGSL + `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i & 1u) * 4. - 1., f32(i >> 1u) * 4. - 1., 0., 1.); }
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f { let p = at.xy / ${N}. * ${DATA.gpu[0]} + ${DATA.gpu[1]}; return vec4f(endless(p, dpdx(p), dpdy(p)), 1.); }` });
  const pipe = dev.createRenderPipeline({ layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format: 'rgba8unorm-srgb' }] } });
  const map = dev.createTexture({ size: [n, n], format: 'rgba8unorm', usage: B.TEXTURE_BINDING | B.COPY_DST }), half = Uint16Array.from(E.lut, (v) => { const f = new Float32Array([v]), x = new Uint32Array(f.buffer)[0], s = (x >> 16) & 0x8000, q = ((x >> 23) & 255) - 112; return q <= 0 ? s : s | ((q << 10) + ((x >> 13) & 1023)); });
  dev.queue.writeTexture({ texture: map }, E.gauss, { bytesPerRow: 4 * n }, [n, n]);
  const lut = dev.createTexture({ size: E.lutSize, format: 'rgba16float', usage: B.TEXTURE_BINDING | B.COPY_DST }); dev.queue.writeTexture({ texture: lut }, half, { bytesPerRow: 8 * E.lutSize[0] }, E.lutSize);
  const u = dev.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(u, 0, E.uniforms);
  const out = dev.createTexture({ size: [N, N], format: 'rgba8unorm-srgb', usage: B.RENDER_ATTACHMENT | B.COPY_SRC }), back = dev.createBuffer({ size: N * N * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const linear = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }, wrap = { addressModeU: 'repeat', addressModeV: 'repeat' };
  const enc = dev.createCommandEncoder(), pass = enc.beginRenderPass({ colorAttachments: [{ view: out.createView(), loadOp: 'clear', storeOp: 'store' }] });
  pass.setPipeline(pipe); pass.setBindGroup(0, dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [map.createView(), lut.createView(), dev.createSampler({ ...linear, ...wrap }), dev.createSampler(linear), { buffer: u }].map((resource, binding) => ({ binding, resource })) })); pass.draw(3); pass.end();
  enc.copyTextureToBuffer({ texture: out }, { buffer: back, bytesPerRow: N * 4 }, [N, N]); dev.queue.submit([enc.finish()]); await back.mapAsync(GPUMapMode.READ); return { files: { webgpu: new Uint8Array(back.getMappedRange().slice(0)) } };
};
window.speed = async () => {
  const T = gl.getExtension('EXT_disjoint_timer_query_webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info'), W = 1920, H = 1080, n = 40, out = { card: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), timer: !!T, ms: {} };
  canvas.width = W; canvas.height = H; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ZERO); const px = new Uint8Array(4);
  const once = async () => { let q; const t = performance.now(); if (T) { q = gl.createQuery(); gl.beginQuery(T.TIME_ELAPSED_EXT, q); } for (let i = 0; i < n; i++) gl.drawArrays(gl.TRIANGLES, 0, 3); if (T) gl.endQuery(T.TIME_ELAPSED_EXT); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (!T) return (performance.now() - t) / n; while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) await new Promise((r) => setTimeout(r, 2)); return gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 / n; };
  for (const [view, v, tilt] of [['straight on', [6, 3.375, 0, 0], [0, 0, 0, 0]], ['floor to the horizon', [6, 0, 0, 0], [0.02, 1, 0, 0]]]) for (const a of [1, 4]) { const r = { plain: [], endless: [] }; for (let k = 0; k < 14; k++) for (const w of ['plain', 'endless']) { set(w, W, H, v, tilt, a); const ms = await once(); if (k > 3) r[w].push(ms); } out.ms[`${view}, anisotropy ${a}`] = Object.fromEntries(Object.entries(r).map(([k, q]) => [k, q.sort((x, y) => x - y)[q.length >> 1]])); }
  return { files: { speed: new TextEncoder().encode(JSON.stringify(out)) } };
};
</script>"""


def run(script, *a, ok=True):
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / script), *map(str, a)], cwd=TMP, capture_output=True, text=True)
    assert (r.returncode == 0) == ok and (ok or r.returncode == 2 and "STOP" in r.stderr), f"{script} {a}\n{r.stdout}{r.stderr}"
    return r.stdout + r.stderr


def bricks():
    y, x = np.mgrid[0:512, 0:512]
    row = y // 32
    x = x + 32 * (row % 2)
    tone = np.random.default_rng(1).uniform(.8, 1.1, (16, 10))[row, x // 64]
    return np.where(((x % 64 < 4) | (y % 32 < 4))[..., None], .75, np.array([.6, .25, .18]) * tone[..., None]).astype(np.float32)


def fibres():
    """Straight long grain, across y."""
    r = np.random.default_rng(4)
    f = np.fft.rfft2(r.normal(size=(512, 512))) * np.exp(-2 * np.pi ** 2 * ((60 * np.fft.rfftfreq(512)[None]) ** 2 + (1.5 * np.fft.fftfreq(512)[:, None]) ** 2))
    d = np.fft.irfft2(f, (512, 512))
    L = 55 + 6 * d / d.std() + .4 * r.normal(size=(512, 512))
    return rgb(np.stack([L, 15 - .2 * (L - 55), 30 + .2 * (L - 55)], -1).astype(np.float32))


def samples():
    for k in ("peel", "leather", "wood"):
        save(TMP / f"{k}.png", rgb(surface(k)))
    save(TMP / "brick.png", bricks()), save(TMP / "fibre.png", fibres())


def advice():
    with ThreadPoolExecutor(3) as pool:
        said = dict(zip(("peel", "fibre", "brick", "wood"), pool.map(lambda j: run("endless.py", f"{j[0]}.png", "--out", j[0], ok=j[1]), (("peel", True), ("fibre", True), ("brick", False), ("wood", False)))))
    assert "anywhere, turned" in said["peel"] and "along" in said["fibre"] and "regular" in said["brick"] and "curved" in said["wood"], said
    assert not (TMP / "brick.json").exists()
    run("endless.py", "brick.png", "--out", "brick_plain", "--plain")
    assert list(TMP.glob("brick_plain.*")) and not (TMP / "brick_plain.json").exists()
    t = json.load(open(TMP / "fibre.json"))
    assert t["shift"] == "along" and min(t["axis"], 180 - t["axis"]) < 3, t["axis"]
    return "advice: peel any way, straight fibres along the grain only, bricks and curved wood refused with a reason"


def sample(k):
    t = json.load(open(TMP / f"{k}.json"))
    t.update({n: np.array(t[n]) for n in ("mean", "basis", "lut")})
    return e.read_back(load(TMP / t["image"])[0], t), t


def same_colours():
    G, t = sample("peel")
    a, b = (lab(np.float32(x)).reshape(-1, 3) for x in (e.colour(G, t), e.draw(G, t, 1024)))
    q = np.linspace(.01, .99, 50)
    d = max(np.abs(np.quantile(a[:, i], q) - np.quantile(b[:, i], q)).max() for i in range(3))
    k = [x.std() for x in (blur(a[:, 0].reshape(448, 448), 1), blur(b[:, 0].reshape(1024, 1024), 1))]
    plain, own = (e.repeat(e.light(x), 224)[0] for x in (np.tile(e.colour(G, t), (3, 3, 1)), e.draw(G, t, 1344)))
    assert d < 2 and abs(k[1] / k[0] - 1) < .06 and plain > .95 and own < .15, (d, k, plain, own)
    return f"endless: every quantile of L*, a*, b* within {d:.1f} of the sample, detail strength {k[1] / k[0]:.2f}, repeat {plain:.2f} (tiled) -> {own:.2f}"


def smaller():
    folder = TMP / "maps"
    folder.mkdir()
    a = surface("peel")
    save(folder / "color.png", rgb(a))
    d = np.clip(.5 + (a[..., 0] - a[..., 0].mean()) / 60, 0, 1)
    save(folder / "height.png", np.dstack([d] * 3)), save(folder / "rough.png", np.dstack([blur(d, 6)] * 3))
    text = run("shrink.py", "maps", "--out", "small")
    log = json.load(open(TMP / "small/shrink.json"))
    assert not any(r.get("kept") for r in log.values()), text
    for name, r in log.items():
        A, B = (Image.open(p).convert("RGB") for p in (folder / r["source"], TMP / "small" / name))
        B = B.resize(A.size, Image.Resampling.BILINEAR)
        A, B = (lab(np.asarray(x, np.float32) / 255)[..., 0] for x in (A, B))  # judged again with the blurs of bands.py
        for s, row in zip((1, 2, 4, 8), r["bands"]):
            p, q = (blur(x, s / 2) - blur(x, s) if s > 1 else x - blur(x, 1) for x in (A, B))
            assert row["unseen"] or (np.corrcoef(p.ravel(), q.ravel())[0, 1] > .93 and .88 < q.std() / p.std() < 1.12), (name, s, row)
        assert r["after"] < r["before"] / 2, (name, r)
        again = encode(small(Image.open(folder / r["source"]).convert("RGB" if name.startswith("color") else "L"), 512 // r["size"][0]), name.rsplit(".", 1)[1], r["quality"])
        assert abs(len(again) - r["after"]) < 64, (name, "the quality in the log is not the one in the file")
    assert log[next(n for n in log if n.startswith("rough"))]["size"][0] < 512, "a blurred map should have been stored smaller"
    shutil.copytree(TMP / "small", TMP / "again_in", ignore=shutil.ignore_patterns("*.json"))
    run("shrink.py", "again_in", "--out", "again")
    noise = Image.fromarray(np.random.default_rng(0).integers(0, 255, (256, 256, 3), np.uint8))
    b = io.BytesIO()
    noise.save(b, "WEBP", quality=30)
    (TMP / "noise.webp").write_bytes(b.getvalue())
    assert "original kept" in run("shrink.py", "noise.webp", "--out", "kept") and (TMP / "kept/noise.webp").read_bytes() == b.getvalue()
    run("shrink.py", "maps", "--out", "maps", ok=False)
    return "shrink: " + ", ".join(f"{n} {r['before'] // 1024} -> {r['after'] // 1024} KB" for n, r in log.items()) + "; a file that cannot shrink is kept"


def browser(k, call, jobs=(), gpu=(1, 0)):
    """Run the shaders in an invisible browser. -> {name: bytes} or None without Node and Chrome"""
    t = json.load(open(TMP / f"{k}.json"))
    data = dict(table=t, picture=f"data:image/{t['image'].rsplit('.', 1)[1]};base64," + base64.b64encode((TMP / t["image"]).read_bytes()).decode(), jobs=jobs, gpu=gpu)
    js = (ROOT / "decoder/endless.js").read_text(encoding="utf-8").replace("export ", "")
    name = call.strip("()")
    page = PAGE.replace("/*JS*/", js).replace("/*WGSL*/", (ROOT / "decoder/endless.wgsl").read_text(encoding="utf-8").replace("`", "")).replace("/*DATA*/", json.dumps(data))
    (TMP / f"{k}_{name}.html").write_text(page, encoding="utf-8")
    if not shutil.which("node"):
        return None
    out = TMP / f"{k}_{name}"
    r = subprocess.run(["node", str(ROOT / "helpers/shoot.mjs"), (TMP / f"{k}_{name}.html").as_uri(), "--out", str(out), "--call", call], capture_output=True, text=True)
    if "no Chrome" in r.stderr:
        return None
    assert out.exists(), r.stdout + r.stderr
    return {f.name: f.read_bytes() for f in out.iterdir()}


def shader(k):
    """The graphics card against Python, near by; then far away against the average of 64 finer pixels."""
    n, G, t = 256, *sample(k)
    size, wide, at = len(G), 256 / len(G), 3.25
    jobs = [["near", "endless", n, n, [wide, wide, at, at], [0, 0, 0, 0], 1]]
    for s in (1, 2, 4, 8, 16):
        for w in ("endless", "plain"):
            jobs += [[f"{w}_{s}_{i}", w, 128, 128, [s * 128 / size] * 2 + [at + i * s / size / 4, at], [0] * 4, 1] for i in range(4)]
            jobs += [[f"{w}_{s}_{i}_true", w, 1024, 1024, [s * 128 / size] * 2 + [at + i * s / size / 4, at], [0] * 4, 1] for i in range(4)]
    for w in ("endless", "plain"):
        jobs += [[f"{w}_floor", w, 256, 128, [3, 0, at, at], [.05, 1, 0, 0], 4], [f"{w}_floor_true", w, 2048, 1024, [3, 0, at, at], [.05, 1, 0, 0], 4]]
    got = browser(k, "pictures()", jobs)
    if not got:
        return f"shader {k}: SKIPPED, no Node with Chrome or Edge"
    pic = lambda name, w, h: np.frombuffer(got[name], np.uint8).reshape(h, w, 4)[..., :3] / 255
    near = np.abs(pic("near", n, n) - e.draw(G, t, n, at=(at, at)))
    assert np.quantile(near, .99) < .03 and near.mean() < .008, (near.mean(), np.quantile(near, .99))
    fine = lambda name, w, h: e.encode(e.linear(pic(name, 8 * w, 8 * h)).reshape(h, 8, w, 8, 3).mean((1, 3)))
    L = lambda x: lab(np.float32(x))
    out, table = [], {}
    for s in (1, 2, 4, 8, 16):
        for w in ("endless", "plain"):
            d = np.stack([L(pic(f"{w}_{s}_{i}", 128, 128)) - L(fine(f"{w}_{s}_{i}_true", 128, 128)) for i in range(4)])
            table[w, s] = float(np.abs(d.mean((0, 1, 2))).max()), float(d[..., 0].std(0).mean())  # colour drift, flicker while moving by quarter pixels
        out.append(f"{s}: {table['endless', s][0]:.1f}/{table['endless', s][1]:.2f} ({table['plain', s][0]:.1f}/{table['plain', s][1]:.2f})")
        assert table["endless", s][0] < 1.5 and table["endless", s][1] < table["plain", s][1] * 1.5 + .15, (s, table)
    f = {w: L(pic(f"{w}_floor", 256, 128)) - L(fine(f"{w}_floor_true", 256, 128)) for w in ("endless", "plain")}
    f = {w: (float(np.abs(v.mean((0, 1))).max()), float(np.abs(v[..., 0]).mean())) for w, v in f.items()}
    assert f["endless"][0] < 1.5, f
    text = f"shader {k}: WebGL2 and Python differ by {near.mean() * 255:.1f}/255; texels per pixel: colour drift/flicker in L* (plain texture): " + ", ".join(out)
    text += f"; floor to the horizon drift {f['endless'][0]:.1f} ({f['plain'][0]:.1f}), error {f['endless'][1]:.2f} ({f['plain'][1]:.2f}) L*"
    g = browser(k, "webgpu()", gpu=(wide, at))
    if "webgpu" not in g:
        return text + "; WebGPU SKIPPED, no adapter"
    d = np.abs(np.frombuffer(g["webgpu"], np.uint8).reshape(n, n, 4)[..., :3] / 255 - pic("near", n, n))
    assert np.quantile(d, .99) < .02, (d.mean(), np.quantile(d, .99))
    return text + f"; WebGPU and WebGL2 differ by {d.mean() * 255:.1f}/255"


def three():
    """applyEndless() in a real three.js scene; three.js is taken from the example."""
    if not (ROOT / "examples/shield/three").exists() or not shutil.which("node"):
        return "three.js: SKIPPED"
    d = {k: (ROOT / f"examples/shield/three/three.{f}.min.js").read_text(encoding="utf-8") for k, f in (("three", "module"), ("core", "core"))}
    t = json.load(open(TMP / "peel.json"))
    data = dict(three=d["three"], core=d["core"], table=t, picture="data:image/webp;base64," + base64.b64encode((TMP / t["image"]).read_bytes()).decode())
    js = (ROOT / "decoder/endless.js").read_text(encoding="utf-8").replace("export ", "")
    (TMP / "three.html").write_text("""<!doctype html><meta charset="utf-8"><script type="module">
const DATA = """ + json.dumps(data).replace("</", "<\\/") + ";\n" + js + """
const url = (s) => URL.createObjectURL(new Blob([s], { type: 'text/javascript' })), core = url(DATA.core), THREE = await import(url(DATA.three.replaceAll('./three.core.min.js', core)));
const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2), gl = r.getContext(), e = await loadEndless(DATA.table, DATA.picture); r.setSize(256, 256, false); cam.position.z = 1;
const shot = (material) => { const s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material), new THREE.AmbientLight(0xffffff, Math.PI)); r.render(s, cam); const o = new Uint8Array(256 * 256 * 4); gl.readPixels(0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, o); return o; };
const opt = { repeat: [256 / e.size, 256 / e.size], offset: [3, 3], anisotropy: 1 };
window.scene = () => ({ files: { basic: shot(applyEndless(THREE, new THREE.MeshBasicMaterial(), e, opt)), standard: shot(applyEndless(THREE, new THREE.MeshStandardMaterial({ roughness: 1 }), e, opt)), plain: shot(new THREE.MeshStandardMaterial({ color: 0x808080 })) } });
</script>""", encoding="utf-8")
    out = TMP / "three_out"
    r = subprocess.run(["node", str(ROOT / "helpers/shoot.mjs"), (TMP / "three.html").as_uri(), "--out", str(out), "--call", "scene()"], capture_output=True, text=True)
    if "no Chrome" in r.stderr:
        return "three.js: SKIPPED, no Chrome or Edge"
    assert out.exists() and "error" not in r.stderr, r.stdout + r.stderr
    G, u = sample("peel")
    want, got = e.draw(G, u, 256, at=(3, 3)), {n: np.frombuffer((out / n).read_bytes(), np.uint8).reshape(256, 256, 4)[::-1, :, :3] / 255 for n in ("basic", "standard", "plain")}
    d = np.abs(got["basic"] - want).mean() * 255
    like = np.corrcoef(got["standard"][..., 1].ravel(), want[..., 1].ravel())[0, 1]
    assert d < 1.5 and like > .98 and got["plain"].std() < .02, (d, like, got["plain"].std())
    return f"three.js: basic material and Python differ by {d:.1f}/255, lit standard material carries the same pattern ({like:.3f}), other materials untouched"


def speed():
    run("endless.py", "peel.png", "--out", "peel"), run("endless.py", "fibre.png", "--out", "fibre")
    for k in ("peel", "fibre"):
        r = browser(k, "speed()")
        if not r:
            return "speed: SKIPPED, no Node with Chrome or Edge"
        r = json.loads(r["speed"])
        print(f"{k}, 1920 x 1080, {r['card']}, {'timed on the card' if r['timer'] else 'TIMED FROM OUTSIDE, less exact'}")
        for name, v in r["ms"].items():
            print(f"  {name:<36} one texture {v['plain']:.3f} ms, endless {v['endless']:.3f} ms, + {v['endless'] - v['plain']:.3f} ms")
    return ""


if __name__ == "__main__":
    try:
        samples()
        if "speed" in sys.argv:
            print(speed())
        else:
            pick = [v for v in sys.argv[1:] if v in ("advice", "colours", "shrink", "shader")] or ["advice", "colours", "shrink", "shader"]
            with ThreadPoolExecutor(4) as pool:
                jobs = [pool.submit(smaller)] if "shrink" in pick else []
                if pick != ["shrink"]:
                    print(advice(), flush=True)
                    jobs += [pool.submit(*j) for j in ((same_colours,), (three,), (shader, "peel"), (shader, "fibre")) if ("colours" if j[0] is same_colours else "shader") in pick]
                for f in jobs:
                    print(f.result(), flush=True)
            print("all passed")
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
