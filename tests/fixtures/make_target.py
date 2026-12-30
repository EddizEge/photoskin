#!/usr/bin/env python3
"""Make a stand-in target: procedural peel, wood or leather. These are NOT photographs.

  python make_target.py peel target.png [--size 512] [--seed 3]
"""
import argparse, pathlib, sys
import numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "scripts"))
from bands import blur, rgb, save


def stamp(L, x, y, r, f):
    """Add f(dx, dy) around one point."""
    x0, x1, y0, y1 = max(0, int(x - r)), int(x + r) + 1, max(0, int(y - r)), int(y + r) + 1
    p = L[y0:y1, x0:x1]
    v, u = np.mgrid[y0:y0 + p.shape[0], x0:x0 + p.shape[1]]
    p += f(u - x, v - y)


def cells(n, gap, r):
    """Points at least `gap` pixels apart."""
    pts = np.empty((0, 2))
    for q in r.uniform(0, n, (int(6 * n * n / gap ** 2), 2)):
        if not len(pts) or ((pts - q) ** 2).sum(1).min() > gap * gap:
            pts = np.vstack([pts, q])
    return pts


def surface(kind, n=512, seed=3):
    r, k = np.random.default_rng(seed), n / 512
    noise = lambda s: (lambda z: z / z.std())(blur(r.normal(size=(n, n)).astype(np.float32), s * k))
    y, x = np.mgrid[0:n, 0:n] / n
    if kind == "peel":
        L = 64 + 7 * np.exp(-((x - .35) ** 2 + (y - .3) ** 2) / .2) + 1.2 * noise(18) + .5 * noise(2)
        for px, py in cells(n, 12 * k, r):
            s, d, t, e = r.uniform(1.9, 3.8) * k, r.uniform(3, 9), r.uniform(0, np.pi), r.uniform(1, 1.35)
            stamp(L, px, py, 5 * s, lambda u, v: -d * np.exp(-(((u * np.cos(t) + v * np.sin(t)) / e) ** 2 + (v * np.cos(t) - u * np.sin(t)) ** 2) / 2 / s ** 2))
        for _ in range(14):
            px, py, t, l = *r.uniform(0, n, 2), r.uniform(0, np.pi), r.uniform(8, 20) * k
            stamp(L, px, py, 3 * l, lambda u, v: 4 * np.exp(-((u * np.cos(t) + v * np.sin(t)) / l) ** 2 - ((v * np.cos(t) - u * np.sin(t)) / 1.5 / k) ** 2))
        a, b = 34 - .5 * (L - 66) + .8 * noise(30), 66 + .45 * (L - 66) + noise(30)
    elif kind == "wood":
        q = 26 * noise(40)
        w = y * 512 + q
        L = 55 + 4.5 * np.sin(w / 11) + 3 * np.sin(w / 4.3 + q / 7)
        fibre = r.normal(size=(n, n)).astype(np.float32)
        f = np.fft.rfft2(fibre) * np.exp(-2 * np.pi ** 2 * ((22 * k * np.fft.rfftfreq(n)[None]) ** 2 + (.9 * k * np.fft.fftfreq(n)[:, None]) ** 2))
        fibre = np.fft.irfft2(f, (n, n))
        L = L + 2 * fibre / fibre.std() + .4 * noise(.6)
        a, b = 15 - .25 * (L - 55), 32 + .2 * (L - 55)
    else:
        pts, d1, d2 = cells(n, 15 * k, r), np.full((n, n), 9e9), np.full((n, n), 9e9)
        for px, py in pts:
            d = np.hypot(x * n - px, y * n - py)
            d1, d2 = np.minimum(d1, d), np.minimum(d2, np.maximum(d, d1))
        L = 38 - 11 * np.exp(-(((d2 - d1) / 2.6 / k) ** 2)) + 1.5 * noise(24) + .8 * noise(1.5) + .4 * noise(.6)
        a, b = 17 + .2 * (L - 38), 20 + .35 * (L - 38)
    return np.stack([L, a, b], -1).astype(np.float32)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("kind", choices=("peel", "wood", "leather")), p.add_argument("out")
    p.add_argument("--size", type=int, default=512), p.add_argument("--seed", type=int, default=3)
    o = p.parse_args()
    save(o.out, rgb(surface(o.kind, o.size, o.seed)))
    print("wrote", o.out)
