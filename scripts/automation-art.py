"""python3 scripts/automation-art.py [--review DIRECTORY] (Pillow 13)."""

import argparse
import itertools
import json
import math
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / "packages/assets"
PROPS = ROOT / "props"
COLORS = json.loads((ROOT / "palette.json").read_text())["colors"]
DIRECTIONS = ["east", "south", "west", "north"]
VECTORS = [(1, 0), (0, 1), (-1, 0), (0, -1)]
TRACKS = ["belt_straight", "belt_corner", "splitter", "merger"]
PARTS = [
    "hand_mill",
    "waterwheel",
    "boiler",
    "steam_engine",
    "shaft",
    "gearbox",
    "mill",
    "press",
    *TRACKS,
    "hopper",
    "bin",
    "loader",
]


class Canvas:
    def __init__(self, w=16, h=16):
        self.im = Image.new("L", (w, h), ord("."))
        self.draw = ImageDraw.Draw(self.im)

    def box(self, x, y, r, b, c, edge=None):
        self.draw.rectangle((x, y, r, b), ord(c), ord(edge) if edge else None)

    def oval(self, x, y, r, b, c, edge=None):
        self.draw.ellipse((x, y, r, b), ord(c), ord(edge) if edge else None)

    def line(self, x, y, r, b, c, width=1):
        self.draw.line((x, y, r, b), ord(c), width)

    def stamp(self, x, y, *rows):
        for j, row in enumerate(rows):
            for i, c in enumerate(row):
                if c != ".":
                    self.im.putpixel((x + i, y + j), ord(c))

    def timber(self, x, y, r, b):
        self.box(x, y, r, b, "3", "0")
        self.line(x + 1, y + 1, r - 1, y + 1, "7")
        self.line(x + 1, y + 1, x + 1, b - 1, "5")
        self.line(x + 1, b - 1, r - 1, b - 1, "2")
        for i in [x + 1, r - 1]:
            self.line(i, y + 1, i, y + 2, "C")

    def wheel(self, x, y, r, t, paddles=False):
        # One spoke pitch per loop keeps the blade pattern continuous.
        n = 8 if paddles else 4

        def point(a, d):
            return x + round(d * math.cos(a)), y + round(d * math.sin(a))

        for i in range(n):
            a = math.tau * (i + t / 4) / n
            u, v = point(a, r)
            self.line(x, y, u, v, "1" if paddles else "z", 3)
            self.line(x, y, u, v, "6" if paddles else "B")
            if paddles:
                l, h = point(a - 0.24, r)
                j, k = point(a + 0.24, r)
                self.line(l, h, j, k, "0", 5)
                self.line(l, h, j, k, "4", 3)
                self.line(l, h - 1, j, k - 1, "7")
        for offset, c in [(1, "0"), (0, "5" if paddles else "B"), (-1, "1")]:
            d = r + offset - (2 if paddles else 0)
            self.draw.ellipse((x - d, y - d, x + d, y + d), outline=ord(c))
        self.oval(x - 2, y - 2, x + 2, y + 2, "p", "0")
        self.stamp(x - 1, y - 1, "s7", "72")


def rotate(im, d):
    return im.rotate(-90 * d)


def axle(side, t):
    a = Canvas()
    for i in range(8):
        a.stamp(i + 8, 5, *("yCBzAy" if i > 1 else "y77poy"))
        a.box(i + 8, 6 + t % 4, i + 8, 6 + t % 4, "I")
    return rotate(a.im, side)


def paste(dst, src, xy=(0, 0)):
    dst.paste(src, xy, src.point(lambda p: 255 if p != 46 else 0))


def track(kind, t, left=False):
    a = Canvas()
    if kind == "shaft":
        paste(a.im, axle(0, t))
        paste(a.im, axle(0, t).transpose(Image.Transpose.FLIP_LEFT_RIGHT))
        a.stamp(
            5,
            3,
            ".yyyy.",
            "yBCCAy",
            "yAzzzy",
            "y7qqoy",
            "y3pp2y",
            "y3pp2y",
            "y3pp2y",
            "yAzzzy",
            "yCBBAy",
            ".yyyy.",
        )
        a.box(6, 6 + t, 9, 6 + t, "8")
        a.stamp(7, 6, "s.", "rs", "rs", "r.")
        return a.im
    ins, outs = {
        "belt_straight": ([2], [0]),
        "belt_corner": ([3 if left else 1], [0]),
        "merger": ([1, 2, 3], [0]),
        "splitter": ([2], [1, 3]),
    }[kind]
    # Build the union of all rail beds before inking the rollers.
    for radius, color in [(6, "0"), (5, "5"), (4, "y"), (3, "z")]:
        for side in ins + outs:
            seg = Canvas()
            seg.box(8 - radius, 8 - radius, 15, 7 + radius, color)
            paste(a.im, rotate(seg.im, side))
    for side in ins + outs:
        seg = Canvas()
        for x in range(8, 16):
            along = x if side in outs else 15 - x
            seg.box(x, 5, x, 10, "zABz"[(along - t) % 4])
        if side in outs:
            seg.stamp(11, 5, "s..", "rs.", ".rs", ".rs", "rs.", "s..")
        elif kind != "belt_straight":
            seg.stamp(11, 5, "..7", ".76", "76.", "76.", ".76", "..7")
        paste(a.im, rotate(seg.im, side))
    if kind == "belt_straight":
        a.stamp(3, 5, "s..", "rs.", ".rs", ".rs", "rs.", "s..")
    else:
        a.oval(5, 5, 10, 10, "p", "y")
        a.stamp(7, 7, "s7", "72")
    return a.im


def machine(kind, t, d):
    run = t >= 0
    t = max(0, t)
    lift = [0, 1, 2, 1][t]
    a = Canvas(16, 32)
    a.timber(1, 26, 14, 30)
    for x in [2, 11]:
        a.box(x, 29, x + 2, 31, "A", "y")
    if kind == "hand_mill":
        a.timber(2, 21, 13, 27)
        a.oval(1, 16, 14, 23, "A", "y")
        a.oval(1, 14, 14, 20, "B", "y")
        a.line(4, 16, 10, 16, "J")
        x = [12, 8, 3, 8][t]
        y = [14, 16, 14, 12][t]
        a.line(7, 17, x, y, "y", 3)
        a.line(7, 16, x, y - 1, "7")
        a.box(x - 1, y - 4, x + 1, y, "6", "1")
        a.stamp(5, 23, "000000", "0KJJJ0", "022220")
    elif kind in ["steam_engine", "boiler"]:
        a.box(2, 9, 6, 21, "A", "y")
        a.line(3, 10, 3, 16, "C")
        a.stamp(1, 8, "yyyyyyy", "yCBBBAy", "yzzzzzy")
        if run:
            a.stamp(3 + (t % 2), 5 - t, ".xx.", "xIIx", "..C.")
            a.stamp(1, 2 - t // 2, "CC", "xx")
        if kind == "boiler":
            a.oval(1, 12, 14, 21, "p", "0")
            a.box(1, 17, 14, 28, "M", "0")
            a.box(2, 16, 10, 24, "5")
            a.box(3, 15, 4, 23, "7")
            for y in [17, 23]:
                a.stamp(1, y, "yBBBBBBBBBBBAy", "yzCzzCzzCzzCzy")
            a.oval(6, 12, 12, 18, "J", "y")
            a.line(9, 16, 8 + lift, 14, "k")
            a.stamp(4, 25, "yyyyyyyy", "y000000y", "y000000y", "yyyyyyyy")
            if run:
                a.stamp(5, 26, [".mm.m.", "mmrm.m", "m.rmm.", "mm.mr."][t], "mrrsrm")
        else:
            a.box(1, 16, 8, 26, "g", "y")
            a.stamp(1, 16, "yCCBBBBy", "yhiihhgy", "yghhhhgy", "yCggggCy")
            a.box(9, 12 + lift, 12, 23, "B", "y")
            a.box(8, 11 + lift, 13, 14 + lift, "6", "0")
            a.wheel(8, 23, 5, t)
            a.line(8, 23, 10 + lift, 20 + lift, "8")
    elif kind == "press":
        for x in [1, 11]:
            a.timber(x, 11, x + 3, 27)
        a.box(6, 8, 9, 21, "B", "y")
        for y in range(9, 20, 3):
            a.line(7, y, 8, y - 1, "z")
        a.timber(0, 11, 15, 15)
        a.box(3 + lift, 7, 12 - lift, 9, "6", "0")
        a.box(3, 18 + lift, 12, 21 + lift, "A", "y")
        a.box(3, 22, 12, 27, "3", "0")
        for x in range(4, 12, 2):
            a.line(x, 23, x, 26, "6")
        a.line(3, 24, 12, 24, "z")
        if run:
            a.line(8, 25, 8, 26 + lift, "G")
    elif kind == "gearbox":
        a.box(1, 17, 14, 29, "g", "y")
        a.box(2, 18, 13, 19, "i")
        a.wheel(6, 22, 4, t)
        a.wheel(11, 25, 3, -t)
    elif kind == "loader":
        a.timber(2, 13, 5, 28)
        a.timber(1, 11, 14, 15)
        a.line(11, 16, 11, 21 + lift, "y", 2)
        a.stamp(8, 19 + lift, "yBBBBBy", "yAzzzAy", "yA...Ay", ".yy.yy.")
        a.wheel(4, 21, 3, t)
    else:
        if kind in ["mill", "hopper"]:
            y = 9 if kind == "mill" else 15
            for i in range(6):
                a.line(1 + i, y + 3 + i, 14 - i, y + 3 + i, "1")
                a.line(2 + i, y + 3 + i, 13 - i, y + 3 + i, "653432"[i])
            a.oval(0, y, 15, y + 5, "6", "0")
            a.oval(2, y + 1, 13, y + 4, "1")
            if run:
                a.stamp(5 + lift, y + 2, "q7s", "56.")
        if kind == "mill":
            a.timber(2, 18, 13, 28)
            a.wheel(7, 22, 4, t)
            a.stamp(10, 25, "yyy", "yJy", "yKy")
        elif kind == "hopper":
            a.box(5, 23, 10, 27, "A", "y")
            a.box(6, 24 + lift, 9, 24 + lift, "C")
        else:
            a.timber(1, 18, 14, 28)
            a.oval(1, 15, 14, 21, "6", "0")
            a.oval(3, 16, 12, 19, "1")
            for i in range(3):
                a.oval(
                    4 + i * 2, 16 + (i + t) % 2, 7 + i * 2, 18 + (i + t) % 2, "5", "2"
                )
            a.line(3, 26, 11, 21, "1", 3)
            a.line(3, 25, 11, 20, "7")
            a.stamp(6, 22, "yBBy", "yppy", "yyyy")
    # Front-facing cabinets, with the outlet bolted to the ground tile.
    inlet = Canvas()
    inlet.stamp(0, 5, "yy", "By", "Az", "Az", "zy", "yy")
    paste(a.im, rotate(inlet.im, d), (0, 16))
    port = Canvas()
    port.stamp(12, 5, "yyyy", "ysAy", "y7ss", "y7ss", "ysAy", "yyyy")
    paste(a.im, rotate(port.im, d), (0, 16))
    if kind == "gearbox":
        for side in [(d + 1) % 4, (d - 1) % 4]:
            paste(a.im, rotate(port.im, side), (0, 16))
    return a.im


def waterwheel(t, d):
    dx, dy = VECTORS[d]
    a = Canvas(32 if dx else 16, 32 if dx else 48)
    x, y = 8 + max(0, dx) * 16, 24 + max(0, dy) * 16
    u, v = x - 16 * dx, y - 16 * dy
    a.timber(x - 6, y - 10, x + 5, y + 5)
    a.line(u, v, x, y, "y", 5)
    a.line(u, v - 1, x, y - 1, "B", 2)
    a.wheel(7 if dy else u + 4 * dx, max(8, v - 5), 5 if dy else 9, t, True)
    a.wheel(x - 1, y - 2, 4, t)
    paste(a.im, axle(d, t), (x - 8, y - 8))
    return a.im


def rows(im):
    return [
        im.crop((0, y, im.width, y + 1)).tobytes().decode("ascii")
        for y in range(im.height)
    ]


def asset(name, groups, footprint=(1, 1)):
    w, h = next(iter(groups.values()))[0].size
    return {
        "name": "automation_" + name,
        "category": "props",
        "size": [w, h],
        "anchor": [w // 2, h - 1],
        "frames": {k: [rows(im) for im in frames] for k, frames in groups.items()},
        "frameKinds": {
            k: "animation" if len(v) > 1 else "state" for k, v in groups.items()
        },
        "fps": 8,
        "lintAllow": ["sparkle"],
        "tags": ["automation"],
        "placement": {
            "layer": "object",
            "footprint": list(footprint),
            "blocksMovement": True,
            "builderAvailable": False,
        },
    }


def generate():
    assets = {}
    mapping = {}
    for kind in PARTS:
        groups = {}
        mapping[kind] = {}
        for d, direction in enumerate(DIRECTIONS):
            wheel = kind == "waterwheel"
            key = kind + "_" + direction if wheel else kind
            dx, dy = VECTORS[d]
            if wheel:
                groups = {}
            for left in [False, True] if kind == "belt_corner" else [False]:
                suffix = direction + ("_left" if left else "")

                def draw(t, wheel=wheel, kind=kind, d=d, left=left):
                    if wheel:
                        return waterwheel(max(t, 0), d)
                    if kind in TRACKS + ["shaft"]:
                        return rotate(track(kind, max(t, 0), left), d)
                    return machine(kind, t, d)

                idle, run = "idle_" + suffix, "run_" + suffix
                groups[idle] = [draw(-1)]
                groups[run] = [draw(t) for t in range(4)]
                if d == 0 and not left:
                    im = groups[idle][0]
                    crop = im.crop(im.point(lambda p: 255 if p != 46 else 0).getbbox())
                    crop.thumbnail((16, 16), Image.Resampling.NEAREST)
                    icon = Canvas().im
                    icon.paste(crop, ((16 - crop.width) // 2, (16 - crop.height) // 2))
                    item = asset(kind + "_icon", {"base": [icon]})
                    item["placement"]["blocksMovement"] = False
                    assets[item["name"]] = item
                mapping[kind][suffix] = {
                    "asset": "automation_" + key,
                    "icon": "automation_" + kind + "_icon",
                    "idle": idle,
                    "run": run,
                    "rootCenter": [8 + 16 * max(dx, 0), 24 + 16 * max(dy, 0)]
                    if wheel
                    else [8, groups[idle][0].height - 8],
                    "footprint": [[0, 0], [-dx, -dy]] if wheel else [[0, 0]],
                }
            if wheel or d == 3:
                obj = asset(
                    key, groups, (1 + abs(dx), 1 + abs(dy)) if wheel else (1, 1)
                )
                assets[obj["name"]] = obj
    return assets, mapping


def files():
    assets, mapping = generate()
    for key, obj in assets.items():
        yield PROPS / (key + ".sprite.json"), json.dumps(obj, indent=2) + "\n"
    yield PROPS / "automation_mapping.json", json.dumps(mapping, indent=2) + "\n"


def render(obj, group, t):
    palette = obj.get("sourcePalette", COLORS)
    frames = obj["frames"][group]
    im = Image.new("RGBA", obj["size"])
    im.putdata(
        [
            ImageColor.getcolor(palette[p], "RGBA") if p != "." else (0, 0, 0, 0)
            for row in frames[t % len(frames)]
            for p in row
        ]
    )
    return im


def review(directory):
    directory.mkdir(exist_ok=True, parents=True)
    assets, mapping = generate()

    def native(path):
        return json.loads((ROOT / path).read_text())

    ore = render(native("props/item_cf_copper_ore.sprite.json"), "base", 0)
    ore.thumbnail((10, 10), Image.Resampling.NEAREST)

    def put(im, key, x, y, t, d="east"):
        m = mapping[key][d]
        u, v = m["rootCenter"]
        im.alpha_composite(
            render(assets[m["asset"]], m["idle" if t < 0 else "run"], t), (x - u, y - v)
        )

    def scale(im, n=4):
        return im.resize((im.width * n, im.height * n), Image.Resampling.NEAREST)

    sheet = Image.new("RGBA", (240, 184), "#383039")
    for i, key in enumerate(PARTS):
        x, y = i % 5 * 48, i // 5 * 48
        put(sheet, key, x + 24, y + 28, -1)
        sheet.alpha_composite(
            render(assets["automation_" + key + "_icon"], "base", 0), (x + 32, y + 32)
        )
    for i, key in enumerate(["prop_basket_press", "prop_cf_furnace", "prop_cf_barrel"]):
        obj = native("props/" + key + ".sprite.json")
        sheet.alpha_composite(render(obj, next(iter(obj["frames"])), 0), (i * 48, 148))
    scale(sheet).save(directory / "native-comparison.png")
    turns = Image.new("RGBA", (192, 184), "#383039")
    for i, key in enumerate(
        ["waterwheel", "belt_straight", "belt_corner", "splitter", "merger"]
    ):
        for d, direction in enumerate(DIRECTIONS):
            put(turns, key, 24 + d * 48, 32 + i * 28 + (18 if i else 0), 1, direction)
    scale(turns).save(directory / "directions.png")
    for ground, tile in [("plot", "grass"), ("mine", "cave_floor")]:
        floor = native("tiles/tile_cf_" + tile + ".tile.json")
        water = native("tiles/tile_cf_freshwater.tile.json")
        base = Image.new("RGBA", (256, 176))
        for y in range(11):
            for x in range(16):
                base.alpha_composite(render(floor, "base", 0), (x * 16, y * 16))
                obj = water if (x, y) == (3, 2) else floor
                base.alpha_composite(render(obj, "base", x + 3 * y), (x * 16, y * 16))
        frames = []
        # Route through both corner inlets. Cargo moves one pixel per tread step.
        route = [(32, 152), (88, 152), (88, 136), (152, 136), (152, 152), (224, 152)]
        points = []
        for (x, y), (u, v) in itertools.pairwise(route):
            length = abs(u - x) + abs(v - y)
            points.extend(
                (x + i * (u - x) // length, y + i * (v - y) // length)
                for i in range(length)
            )
        for t in range(56):
            im = base.copy()
            for i, key in enumerate(PARTS):
                put(im, key, 24 + i % 5 * 48, 40 + i // 5 * 40, t)
            put(im, "hopper", 24, 152, t)
            put(im, "bin", 232, 152, t)
            for x in range(40, 224, 16):
                if x not in (88, 152):
                    put(im, "belt_straight", x, 136 if 88 < x < 152 else 152, t)
            put(im, "belt_corner", 88, 152, t, "north_left")
            put(im, "belt_corner", 88, 136, t, "east")
            put(im, "belt_corner", 152, 136, t, "south")
            put(im, "belt_corner", 152, 152, t, "east_left")
            for x, y in points[t::56]:
                im.alpha_composite(ore, (x - 5, y - 5))
            frames.append(scale(im).convert("RGB"))
        frames[0].save(directory / (ground + ".png"))
        frames[0].save(
            directory / (ground + ".gif"),
            save_all=True,
            append_images=frames[1:],
            duration=120,
            loop=0,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review", type=Path)
    args = parser.parse_args()
    for path, data in files():
        path.write_text(data)
    if args.review:
        review(args.review)
