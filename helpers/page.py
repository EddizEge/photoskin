#!/usr/bin/env python3
"""Build a page that turns, paints and scrapes an object whose surface is only numbers: one file, no picture in it, opens with a double click.

  python scripts/as_code.py shots --wear old --paint green --out code
  python helpers/page.py code/surface.json --scene model.js --make shield --title "Oak shield" --three node_modules/three/build --out index.html

model.js is your own module; --make names the function in it that builds the plain model.
"""
import argparse, json, pathlib

HERE = pathlib.Path(__file__).resolve().parent
p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("surface"), p.add_argument("--scene", required=True, help="module with a function that builds the plain model"), p.add_argument("--make", required=True, help="name of that function")
p.add_argument("--three", required=True), p.add_argument("--title", default="A surface of numbers"), p.add_argument("--first", default="Blue", help="name of the first colour"), p.add_argument("--yaw", type=float, default=-.5)
p.add_argument("--closeups", type=json.loads, help="the same as in capture()"), p.add_argument("--open", type=json.loads, default={}, help='where the sliders go once, for example {"paint": 0.7, "wear": 0.6}')
p.add_argument("--out", default="index.html")
o = p.parse_args()
read = lambda f: pathlib.Path(f).read_text(encoding="utf-8")
table = read(o.surface)
data = dict(three=read(pathlib.Path(o.three) / "three.module.min.js"), core=read(pathlib.Path(o.three) / "three.core.min.js"), helper=read(HERE / "three-capture.js"), decoder=read(HERE / "../decoder/surface.js"),
            scene=read(o.scene), make=o.make, closeups=o.closeups, surface=json.loads(table), kb=round(len(table) / 1024), first=o.first, open=o.open, yaw=o.yaw)
page = read(HERE / "page.html").replace("/*TITLE*/", o.title.replace("<", "&lt;")).replace("/*DATA*/", json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/"))
if "data:image" in page:
    raise SystemExit("STOP: there is a picture in this page")
pathlib.Path(o.out).parent.mkdir(parents=True, exist_ok=True)
pathlib.Path(o.out).write_text(page, encoding="utf-8", newline="\n")
print(f"wrote {o.out}: {len(page) / 1024:.0f} KB, {data['kb']} KB of it the surface, the rest three.js and the shader")
