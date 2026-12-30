#!/usr/bin/env python3
"""A painted figure with a known answer, to try and to test the many-view path. It is nobody: a few round shapes, no real face.

  python make_figure.py figure/ [--size 640] [--shape 1] [--turned-light 12] [--odd left60]

Writes the frames your own renderer would write (beauty, uv, light, normal, mask for 7 views), the "photos" of a figure that
differs in known ways (<view>_photo.png, <view>_clay.png), points.json, regions/*.png and truth.json with the answers.
--shape 0 = same shape, only the paint is unknown; 1 = nose, chin, jaw and ear differ too.
"""
import argparse, json, pathlib, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "scripts"))
from bands import blur, rgb, save
from shape import axes
from unwrap import encode, linear

VIEWS = dict(front=(0, 0), right30=(30, 0), left30=(-30, 0), right60=(60, 0), left60=(-60, 0), high=(0, 28), low=(0, -24))
FAR, FOV, WIDE = 1500., 15., .8
MOVED = {"nose tip": (0, -1.5, 3), "nose wing right": (2, 0, 0), "nose wing left": (-2, 0, 0), "chin": (0, -3, 0), "ear top left": (-2.5, 0, 0), "jaw right": (3, 0, 0), "brow": (0, 0, 0)}


def parts(k):
    """Ellipsoids (centre, radii) in mm: x right, y up, z towards the front camera. k = how far the real figure differs."""
    w, c, j, e, (ny, nz) = 2 * k, 3 * k, 3 * k, 2.5 * k, (-1.5 * k, 3 * k)
    head = [((0, 34, -12), (74, 88, 92)), ((0, -34, 22), (54 + j, 54, 58)), ((0, -78 - c, 52), (24, 20, 22)), ((0, 38, 60), (38, 12, 16)), ((-30, -14, 44), (25, 24, 22)), ((30, -14, 44), (25, 24, 22)),
            ((0, 8, 78), (8, 26, 14)), ((0, -14 + ny, 91 + nz), (10, 10, 13)), ((-11 - w, -18, 82), (7, 7, 10)), ((11 + w, -18, 82), (7, 7, 10)), ((0, -45, 73), (17, 6, 10)), ((0, -54, 71), (14, 7, 10)),
            ((-31, 18, 63), (13, 9, 11)), ((31, 18, 63), (13, 9, 11)), ((0, -110, -10), (46, 60, 46)), ((0, -186, -14), (112, 34, 58))]
    ears = [((-80 - e, 6, -12), (7, 29, 17)), ((80, 6, -12), (7, 29, 17))]
    return head, ears


def field(p, shape, which=False):
    """Signed distance, smoothly joined. which = True: is this spot on an ear?"""
    p = np.float32(p)

    def one(c, r):
        q = (p - np.float32(c)) / np.float32(r)
        a, b = np.sqrt((q * q).sum(-1)), np.sqrt(((q / np.float32(r)) ** 2).sum(-1))
        return a * (a - 1) / np.maximum(b, 1e-6)
    head, ears = shape
    s = -7 * np.log(sum(np.exp(-np.clip(one(c, r) / 7, -30, 40)) for c, r in head) + 1e-30)
    t = np.minimum(*(one(c, r) for c, r in ears))
    if which:
        return t < s
    h = np.clip(.5 + .5 * (t - s) / 5, 0, 1)
    return np.maximum(t * (1 - h) + s * h - 5 * h * (1 - h), -p[..., 1] - 205)


def shoot(view, shape, n):
    """-> mask, position, normal (front axes) per pixel, mm per px"""
    A = axes(dict(yaw=view[0], pitch=view[1]))
    half, eye = np.tan(np.radians(FOV / 2)), np.array([0, -38, 0]) + FAR * A[2]
    y, x = (.5 - (np.mgrid[0:n, 0:n] + .5) / n) * 2 * half
    d = -x[..., None] * A[0] + y[..., None] * A[1] - A[2]
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    d = d.reshape(-1, 3)
    t, live = np.full(n * n, FAR - 260), np.arange(n * n)
    for _ in range(70):
        f = field(eye + d[live] * t[live, None], shape)
        t[live] += .9 * f
        live = live[(np.abs(f) > .03) & (t[live] < FAR + 300)]
        if not len(live):
            break
    p = eye + d * t[:, None]
    m = np.zeros(n * n, bool)
    m[t < FAR + 290] = np.abs(field(p[t < FAR + 290], shape)) < 1
    q = np.zeros((n * n, 3))
    g = [field(p[m] + e, shape) - field(p[m] - e, shape) for e in np.eye(3) * .4]
    q[m] = np.stack(g, -1)
    q[m] /= np.linalg.norm(q[m], axis=1, keepdims=True)
    return m.reshape(n, n), p.reshape(n, n, 3), q.reshape(n, n, 3), 2 * FAR * half / n


def to_uv(p, shape):
    """The head is rolled off like a label in the middle 80%. Each ear has its own places at the side, outer and inner face apart:
    two spots of the surface must never share one place in the map."""
    uv = np.stack([.5 + np.arctan2(p[..., 0], p[..., 2]) / (2 * np.pi) * .98 * WIDE, .03 + (p[..., 1] + 206) / 335 * .94], -1)
    for (x, y, z), (_, ry, rz) in shape[1]:
        side = np.sign(x)
        on = field(p.reshape(-1, 3), shape, True).reshape(p.shape[:-1]) & (p[..., 0] * side > 0)
        outer = (p[..., 0] - x) * side > 0
        uv[on] = np.stack([.5 + side * (.45 + .035 * (p[..., 2] - z) / rz), np.where(outer, .66, .44) + .075 * (p[..., 1] - y) / ry], -1)[on]
    return uv


def paint(N=1024, seed=4):
    """The unknown: broad zones, freckles, brush marks. In uv space, linear colour."""
    r = np.random.default_rng(seed)
    v, u = (np.mgrid[0:N, 0:N] + .5) / N
    u = .5 + (u - .5) / WIDE
    spot = lambda a, b, s, t: np.exp(-((u - a) / s) ** 2 - ((v - b) / t) ** 2)
    L = 68 + 4 * spot(.5, .82, .12, .08) - 6 * (v < .32) - 5 * spot(.5, .5, .05, .02)
    a = 14 + 9 * (spot(.41, .55, .05, .05) + spot(.59, .55, .05, .05)) + 14 * spot(.5, .47, .045, .018) + 5 * spot(.5, .56, .03, .04)
    b = 20 + 5 * spot(.5, .82, .12, .08) - 6 * spot(.5, .4, .1, .05)
    noise = lambda s, t=None: (lambda z: z / z.std())(blur(r.normal(size=(N, N)).astype(np.float32), s))
    L, a = L + 1.2 * noise(9) + .9 * noise(1.6), a + .8 * noise(12)
    for x, y, s, d in zip(r.uniform(.25, .75, 420), r.uniform(.33, .95, 420), r.uniform(1.6, 4, 420) * N / 1024, r.uniform(4, 13, 420)):
        i, j, k = int((.5 + (x - .5) * WIDE) * N), int(y * N), int(4 * s) + 1
        g = np.exp(-(np.arange(-k, k + 1) ** 2) / 2 / s / s)
        z = np.s_[max(0, j - k):j + k + 1, max(0, i - k):i + k + 1]
        g = d * np.outer(g, g)[:L[z].shape[0], :L[z].shape[1]]
        L[z] -= g
        b[z] += .5 * g
    return linear(rgb(np.stack([L, a, b], -1).astype(np.float32)))


def shade(normal, view, turn=0.):
    """Soft key from the upper left of the camera and a weak fill. turn = degrees the key moves away."""
    A = axes(dict(yaw=view[0], pitch=view[1]))
    k, t = np.array([-.45, .6, .66]), np.radians(turn)
    k = np.array([k[0] * np.cos(t) + k[2] * np.sin(t), k[1], k[2] * np.cos(t) - k[0] * np.sin(t)])
    q = normal @ A.T
    return .72 * np.clip(.25 + .75 * (q @ (k / np.linalg.norm(k))), 0, 1) ** 1.2 + .16 + .08 * q[..., 1]


def look(tex, uv):
    from check import sample
    N = len(tex)
    return sample(tex, uv[..., 0] * N - .5, uv[..., 1] * N - .5)


def pixel(p, view, n):
    A = axes(dict(yaw=view[0], pitch=view[1]))
    q = np.asarray(p, float) - np.array([0, -38, 0])
    z = (FAR - q @ A[2]) * np.tan(np.radians(FOV / 2))
    return [round(float(n / 2 * (1 - (q @ A[0]) / z * -1) - .5), 1), round(float(n / 2 * (1 - (q @ A[1]) / z) - .5), 1)]


def surface(name, shape):
    """A named place on the figure: from outside along a fixed line onto the surface."""
    start, way = {"nose tip": ((0, -14, 200), (0, 0, -1)), "nose wing right": ((90, -18, 84), (-1, 0, 0)), "nose wing left": ((-90, -18, 84), (1, 0, 0)), "chin": ((0, -200, 60), (0, 1, 0)),
                  "ear top left": ((-200, 14, -12), (1, 0, 0)), "jaw right": ((200, -40, 22), (-1, 0, 0)), "brow": ((0, 38, 200), (0, 0, -1))}[name]
    p, way = np.array(start, float) + (np.array(MOVED[name]) * [1, 1, 0] if shape and name == "nose tip" else 0), np.array(way, float)
    for _ in range(200):
        p = p + .9 * way * field(p[None], parts(shape))[0]
    return p


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("out"), p.add_argument("--size", type=int, default=640), p.add_argument("--shape", type=float, default=1)
    p.add_argument("--turned-light", type=float, default=12, help="the photos' key light sits this many degrees elsewhere (default 12)")
    p.add_argument("--odd", help="this view's photo shows a wider jaw than the others, as generated pictures do")
    o = p.parse_args()
    out, n, tex = pathlib.Path(o.out), o.size, paint()
    (out / "regions").mkdir(parents=True, exist_ok=True)

    def one(item):
        name, view = item
        r = np.random.default_rng(len(name) * 7 + view[0] + 90)
        m, pos, normal, mm = shoot(view, parts(0), n)
        light, uv, k = shade(normal, view), to_uv(pos, parts(0)), np.float32(m)[..., None]
        A = axes(dict(yaw=view[0], pitch=view[1]))
        edge = lambda x, back: np.float32(encode(np.clip(x * k + back * (1 - k), 0, 1)))
        save(out / f"{name}_light.png", edge(np.repeat(light[..., None], 3, -1), 1)), save(out / f"{name}_beauty.png", edge(light[..., None] * .42 * np.array([1, .86, .74]), .07))
        save(out / f"{name}_normal.png", (normal @ A.T) * .5 * k + .5 * k), save(out / f"{name}_mask.png", np.repeat(k, 3, -1))
        np.save(out / f"{name}_uv.npy", np.float32(np.dstack([uv * k, k])))
        far = parts(o.shape * (2.2 if name == o.odd else 1))
        if o.shape:
            m, pos, normal, _ = shoot(view, far, n)
            uv, k = to_uv(pos, far), np.float32(m)[..., None]
        lit = shade(normal, view, o.turned_light)[..., None] * r.uniform(.92, 1.08)
        y, x = np.mgrid[0:n, 0:n] / n
        back = (.07 + .05 * (1 - y) + .03 * x)[..., None]
        photo = encode(np.clip(look(tex, np.clip(uv, 0, 1)) * lit * k + back * (1 - k), 0, 1))
        photo = np.stack([blur(np.float32(photo[..., i]), .5) for i in range(3)], -1) + r.normal(size=photo.shape) * .006
        save(out / f"{name}_photo.png", photo), save(out / f"{name}_clay.png", encode(np.clip(.62 * lit * k + back * (1 - k), 0, 1)).repeat(3, -1))
        return name, dict(name=name, yaw=view[0], pitch=view[1], mm_per_px=mm, **{q: f"{name}_{q}.png" for q in ("beauty", "light", "normal", "mask")}, uv=f"{name}_uv.npy")
    with ThreadPoolExecutor(4) as pool:
        views = dict(pool.map(one, VIEWS.items()))
    (out / "shots.json").write_text(json.dumps(dict(version=1, what="a painted clay figure", parts=[dict(id=1, name="paint", kind="solid", roughness=.8, color="#ae9a87")], views=list(views.values())), indent=1))
    P, truth, r = {}, {}, np.random.default_rng(1)
    for q in MOVED:
        a, b = surface(q, 0), surface(q, o.shape)
        truth[q], P[q] = [round(float(v), 2) for v in b - a], dict(model={}, photo={})
        side = {"right": 1, "left": -1}.get(q.split()[-1], 0)
        for v, view in VIEWS.items():  # marked by hand: whole pixels, off by up to half a pixel; only where the place can be seen
            if side * view[0] < -20 or (abs(view[0]) > 45 and not side) or (q == "chin" and view[1] > 10) or (q.startswith("ear") and view[0] > -25):
                continue
            P[q]["model"][v], P[q]["photo"][v] = ([round(c + r.uniform(-.5, .5)) for c in pixel(z, view, n)] for z in (a, surface(q, 2.2 * o.shape) if v == o.odd else b))
    (out / "points.json").write_text(json.dumps(P, indent=1)), (out / "truth.json").write_text(json.dumps(truth, indent=1))
    N = 1024
    v, u = (np.mgrid[0:N, 0:N] + .5) / N
    u = .5 + (u - .5) / WIDE
    for name, (a, b, c, d) in dict(forehead=(.41, .74, .59, .88), cheek_left=(.355, .5, .435, .62), cheek_right=(.565, .5, .645, .62), neck=(.4, .15, .6, .25)).items():
        save(out / "regions" / f"{name}.png", np.float32((u > a) & (u < c) & (v > b) & (v < d))[..., None].repeat(3, -1))
    save(out / "truth_paint.png", encode(tex))
    print(f"wrote {len(VIEWS)} views of {n}x{n} px, {views['front']['mm_per_px']:.3f} mm per px, to {out}")


if __name__ == "__main__":
    main()
