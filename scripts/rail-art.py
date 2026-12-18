"""Original Orchard railway sprites. Run with Python 3 and Pillow from repo root."""

import json
from pathlib import Path
from math import hypot
from PIL import Image, ImageDraw

ROOT = Path("packages/assets/props")
# Transparent, plum contour, iron, oak, brass, enamel, lamps, steam, contact shadow.
PALETTE = Path("art/custom/rail_industrial.palette.json")
COLORS = json.loads(PALETTE.read_text())
CHARS = ".0123456789abcdefghijklmn"
DIRECTIONS = "nesw"


def canvas(size):
    return Image.new("L", size)


def rail(ports, branch=False):
    # Construct west-east and west-south in one quadrant, then rotate the gauge.
    tile = canvas((16, 16))
    d = ImageDraw.Draw(tile)
    for x in (2, 7, 12):
        if x > 3 and "e" not in ports:
            continue
        d.rectangle((x - 1, 1, x + 1, 14), 7)
        d.line((x, 2, x, 13), 10)
        for y in (2, 13):
            d.point((x, y), 4)
    if "s" in ports:
        for y in (13,):
            d.rectangle((1, y - 1, 14, y + 1), 7)
            d.line((2, y - 1, 13, y - 1), 10)
        d.line((2, 13, 11, 4), 7, 3)
        d.line((2, 12, 10, 4), 10)
    for curve in ([False, True] if branch else [True, False]):
        if curve and "s" in ports:
            for y in range(16):
                for x in range(16):
                    radius = hypot(x + 0.5, 15.5 - y)
                    for r in (4, 12):
                        delta = (radius - r) * (1 if r == 12 else -1)
                        if -2 <= delta < 2:
                            d.point((x, y), [2, 4, 5, 2][int(delta + 2)])
        if not curve and "e" in ports:
            for y in (4, 12):
                for i, c in enumerate([2, 5, 4, 2]):
                    d.line((0, y - 2 + i, 15, y - 2 + i), c)
    if len(ports) == 3:
        d.rectangle((6, 6, 10, 9), 1)
        d.line((7, 7, 9, 8 if branch else 7), 13)
        d.point((7, 7), 14)
    return tile


def carriage(kind, direction, phase, loaded=False, front=False):
    im = canvas((20, 24))
    d = ImageDraw.Draw(im)
    side = direction in "ew"
    mine = kind == "minecart"
    passenger = kind == "passenger_car"
    x = 3 if mine or not side else 2
    y = 9 if side else 6
    bottom = 17 if side else 19
    shade, mid, light = (2, 3, 5) if mine else (7, 9, 10)
    if not front:
        d.ellipse((x, bottom - 3, 20 - x, bottom + 2), 24)
        d.rectangle((x, y, 19 - x, bottom - 1), shade, 1)
        d.rectangle((x + 1, y + 1, 18 - x, y + 3), mid)
        d.line((x + 1, y + 1, 18 - x, y + 1), light)
        d.point((x + 1, y + 2), 11)
        d.rectangle((x + 2, y + 3, 17 - x, bottom - 3), shade, 1)
        if passenger or mine:
            d.rectangle((x + 2, y + 4, 17 - x, y + 5), 8 if mine else 16)
            d.line((x + 2, y + 4, 17 - x, y + 4), 10 if mine else 17)
            post = x + 1 if direction != "w" else 18 - x
            d.rectangle((post, y - 2, post + 1, y + 3), shade, 1)
            d.point((post, y - 2), 13)
        if loaded:
            for a, b in [(6, y + 2), (13, y + 1), (9, y), (11, y + 3), (7, y + 4)]:
                d.polygon(
                    [
                        (a - 2, b - 1),
                        (a, b - 3),
                        (a + 2, b - 2),
                        (a + 3, b + 1),
                        (a - 2, b + 2),
                    ],
                    3,
                    1,
                )
                d.line((a - 1, b - 1, a + 1, b - 2), 5)
                d.point((a + 1, b), 4)
        if not side:
            d.rectangle(
                (
                    8,
                    y - 1 if direction == "n" else bottom,
                    11,
                    y if direction == "n" else bottom + 1,
                ),
                2,
                1,
            )
    for a in (x + 2, 17 - x):
        d.ellipse((a - 2, bottom - 2, a + 2, bottom + 2), 2, 1)
        dx, dy = [(0, -1), (1, 0), (0, 1), (-1, 0)][phase]
        d.point((a + dx, bottom + dy), 5)
    d.rectangle((x, bottom - 5, 19 - x, bottom - 1), mid, 1)
    d.line((x + 1, bottom - 4, 18 - x, bottom - 4), light)
    d.line((x + 1, bottom - 2, 18 - x, bottom - 2), shade)
    for a in (x + 1, 17 - x):
        d.rectangle((a, bottom - 4, a + 1, bottom - 2), 3)
        d.point((a, bottom - 4), 5)
    if side:
        d.point((17 - x if direction == "e" else x + 1, bottom - 3), 14)
    if passenger:
        d.rectangle((8, bottom - 4, 11, bottom - 2), 15)
        d.line((9, bottom - 3, 10, bottom - 3), 13)
    if not side:
        d.point(
            (10, bottom - 2 if direction == "s" else bottom - 4),
            14 if direction == "s" else 19,
        )
    return im


def engine(direction, phase, front=False):
    im = canvas((24, 32))
    d = ImageDraw.Draw(im)
    side = direction in "ew"
    d.ellipse((1 if side else 4, 21, 22 if side else 19, 29), 24)
    d.rectangle((1 if side else 5, 21, 22 if side else 18, 25), 18, 1)
    for x in ([5, 12, 18] if side else [7, 16]):
        d.ellipse((x - 3, 22, x + 3, 28), 3, 1)
        d.ellipse((x - 2, 23, x + 2, 27), 2, 4)
        d.point((x, 25), 13)
    dx, dy = [(0, -1), (1, 0), (0, 1), (-1, 0)][phase]
    if side:
        d.line((5 + dx, 25 + dy, 18 + dx, 25 + dy), 5)
    else:
        d.line((8, 25 + dy, 15, 25 + dy), 4)
        d.point((11 + dx, 25 + dy), 13)

    def cab(x, y):
        d.rectangle((x, y, x + 9, y + 11), 8, 1)
        d.rectangle((x + 1, y + 1, x + 8, y + 6), 10)
        for a in (x + 2, x + 5):
            d.rectangle((a, y + 2, a + 2, y + 5), 15, 1)
            d.point((a + 1, y + 3), 11)
        d.rectangle((x - 1, y - 2, x + 10, y + 1), 18, 1)
        d.line((x, y - 1, x + 9, y - 1), 20)
        d.line((x + 1, y + 9, x + 8, y + 9), 10)

    if direction != "n":
        cab(1 if side else 7, 11 if side else 9)
    x = 10 if side else 6
    d.rounded_rectangle((x, 14, x + 12, 22), 3, 16, 1)
    d.line((x + 2, 15, x + 10, 15), 17)
    d.line((x + 1, 20, x + 11, 20), 15)
    for a in (x + 2, x + 9):
        d.line((a, 15, a, 21), 12)
        d.line((a, 15, a, 17), 13)
    if direction == "s":
        d.ellipse((8, 14, 15, 22), 2, 1)
        d.arc((9, 15, 14, 21), 160, 300, 5)
    chimney = 18 if side else 12
    top = 9 if direction != "n" else 6
    d.rectangle((chimney - 2, top, chimney + 1, 15), 3, 1)
    d.rectangle((chimney - 3, top, chimney + 2, top + 2), 2, 1)
    d.line((chimney - 2, top + 1, chimney + 1, top + 1), 5)
    d.line((chimney - 1, top + 4, chimney, top + 4), 13)
    if direction == "n":
        cab(7, 13)
    else:
        a = 21 if side else 12
        d.ellipse((a - 2, 17, a + 2, 21), 12, 1)
        d.rectangle((a - 1, 18, a, 19), 14)
    for i in range(2):
        age = (phase + 2 * i) % 4
        a = chimney - age if side else chimney + age - 2
        b = top - 2 - age * 2
        d.ellipse((a - age // 2 - 1, b - 1, a + 1, b + 1), 22 if age < 2 else 23)
    if side:
        # Keep both cab pillars, the boiler bands and lamp inside a single tile.
        compact = canvas(im.size)
        for col, source in enumerate(
            [1, 2, 3, 5, 6, 8, 10, 12, 13, 15, 16, 17, 18, 19, 21, 22]
        ):
            compact.paste(im.crop((source, 0, source + 1, 32)), (col + 4, 0))
        im = compact
    if front:
        # Redraw the boiler and cab sill over the seated driver.
        im.paste(0, (0, 0, 24, 17))
        if side:
            im.paste(0, (0, 17, 10, 19))
    return im.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if direction == "w" else im


def fixture(kind, direction, go=False):
    im = canvas((16, 24))
    d = ImageDraw.Draw(im)
    d.ellipse((2, 14, 14, 20), 24)
    if kind == "buffer_stop":
        for x in (3, 11):
            d.rectangle((x, 10, x + 2, 18), 8, 1)
            d.line((x + 1, 11, x + 1, 16), 10)
        d.rectangle((1, 9, 14, 13), 18, 1)
        for x in (3, 8):
            d.line((x, 12, x + 2, 10), 11, 2)
        if direction in "ew":
            im = canvas((16, 24))
            d = ImageDraw.Draw(im)
            d.ellipse((4, 9, 12, 22), 24)
            d.rectangle((6, 8, 10, 21), 18, 1)
            for y in (10, 16):
                d.line((7, y + 2, 9, y), 11, 2)
        a, b = {"n": (8, 9), "s": (8, 13), "e": (10, 14), "w": (6, 14)}[direction]
        d.point((a, b), 14)
    elif kind == "signal":
        d.rectangle((6, 7, 9, 18), 3, 1)
        d.line((7, 8, 7, 17), 5)
        d.rectangle((4, 16, 11, 18), 2, 1)
        d.rounded_rectangle((4, 2, 11, 12), 2, 2, 1)
        for y, col in [(3, 3 if go else 19), (7, 21 if go else 3)]:
            d.ellipse((6, y, 9, y + 3), col)
            if col != 3:
                d.point((7, y), 14)
    else:
        d.rectangle((1, 13, 14, 19), 8, 1)
        for y in (14, 16, 18):
            d.line((2, y, 13, y), 10)
        for x in (2, 12):
            d.rectangle((x, 6, x + 1, 15), 7)
            d.line((x, 7, x, 14), 10)
        d.rectangle((1, 4, 14, 10), 8, 1)
        d.rectangle((2, 5, 13, 9), 11)
        d.polygon([(0, 5), (3, 1), (12, 1), (15, 5)], 18, 1)
        d.line((3, 2, 12, 2), 20)
        d.line((3, 3, 12, 3), 19)
    if kind != "buffer_stop":
        arrow = canvas((5, 5))
        ImageDraw.Draw(arrow).polygon(
            [(2, 0), (4, 2), (3, 2), (3, 4), (1, 4), (1, 2), (0, 2)], 1
        )
        arrow = arrow.rotate(-90 * DIRECTIONS.index(direction))
        im.paste(
            15 if kind == "station" else 13,
            (6, 5 if kind == "station" else 13),
            arrow.point(lambda v: 255 * v),
        )
    return im


def track(ports, turns, branch=False, mirror=False):
    tile = rail(ports, branch)
    if mirror:
        tile = tile.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        ports = ports.replace("s", "n")
    tile = tile.rotate(-90 * turns)
    ports = "".join(DIRECTIONS[(DIRECTIONS.index(p) + turns) % 4] for p in ports)
    # Common extrusion at the boundary keeps highlights continuous in all rotations.
    for i, side in enumerate(DIRECTIONS):
        for t, value in enumerate([0, 0, 2, 5, 4, 2, 0, 0, 0, 0, 2, 5, 4, 2, 0, 0]):
            tile.putpixel(
                [(t, 0), (15, t), (t, 15), (0, t)][i], value if side in ports else 0
            )
    return ports, tile


def sprite(name, groups, anchor, icon=False):
    w, h = next(iter(groups.values()))[0].size
    frames = {
        key: [
            [
                "".join(CHARS[p] for p in im.crop((0, y, w, y + 1)).tobytes())
                for y in range(h)
            ]
            for im in images
        ]
        for key, images in groups.items()
    }
    used = set(
        "".join(row for group in frames.values() for frame in group for row in frame)
    )
    data = dict(
        name=name,
        category="props",
        size=[w, h],
        anchor=anchor,
        frames=frames,
        frameKinds={
            k: "animation" if len(v) > 1 else "state" for k, v in frames.items()
        },
        sourcePalette={k: c for k, c in COLORS.items() if k in used and k != "."},
        sourcePaletteMode="exact",
        sourcePath=str(PALETTE),
        importedFrom=PALETTE.name,
        approved=True,
        tags=["rail.icon" if icon else "rail.world"],
        placement=dict(
            layer="ui" if icon else "object",
            footprint=[1, 1],
            blocksMovement=False,
            builderAvailable=False,
        ),
    )
    if "n" in used:
        data["bakedShadowColor"] = "#00000064"
    if any(len(v) > 1 for v in frames.values()):
        data["fps"] = 6
    return data


def assets():
    result = {}
    mapping = {}

    def add(key, groups, anchor, seat=None):
        name = key if key.startswith("rail_") else "rail_" + key
        icon = "rail_icon_" + key.removeprefix("rail_")
        result[name] = sprite(name, groups, anchor)
        sample = groups.get("e", next(iter(groups.values())))[0]
        thumb = canvas((16, 16))
        cropped = sample.crop(sample.getbbox())
        cropped.thumbnail((14, 14), Image.Resampling.NEAREST)
        thumb.paste(cropped, ((16 - cropped.width) // 2, (16 - cropped.height) // 2))
        result[icon] = sprite(icon, {"base": [thumb]}, [8, 15], True)
        mapping[key] = dict(
            asset=name,
            icon=icon,
            contact=anchor,
            groups={k: len(v) for k, v in groups.items()},
        )
        if seat:
            mapping[key].update(
                seat=seat, foreground="front_{direction}", riderAnchorOffset=[0, 6]
            )

    for key, ports, count in [
        ("straight", "we", 2),
        ("corner", "ws", 4),
        ("switch", "wes", 4),
    ]:
        groups = {}
        for turn in range(count):
            for mirror in range(2 if key == "switch" else 1):
                for branch in range(2 if key == "switch" else 1):
                    edges, im = track(ports, turn, branch, mirror)
                    groups[
                        (
                            edges + ("_branch" if branch else "_through")
                            if key == "switch"
                            else edges
                        )
                    ] = [im]
        add("rail_" + key, groups, [8, 8])
    for key in ("buffer_stop", "station", "signal"):
        add(
            key,
            {
                d + state: [fixture(key, d, state == "_go")]
                for d in DIRECTIONS
                for state in (["_stop", "_go"] if key == "signal" else [""])
            },
            [8, 16],
        )
    add(
        "locomotive",
        {
            prefix + d: [engine(d, i, bool(prefix)) for i in range(4)]
            for d in DIRECTIONS
            for prefix in ("", "front_")
        },
        [12, 24],
        {"e": [-4, -2], "w": [4, -2], "n": [0, -3], "s": [0, -3]},
    )
    for key in ("minecart", "passenger_car", "freight_car"):
        groups = {}
        for d in DIRECTIONS:
            for state in ["", "front_", "loaded_"]:
                if (
                    state == "front_"
                    and key == "freight_car"
                    or state == "loaded_"
                    and key == "passenger_car"
                ):
                    continue
                groups[state + d] = [
                    carriage(key, d, i, state == "loaded_", state == "front_")
                    for i in range(4)
                ]
        add(
            key,
            groups,
            [10, 15],
            (
                {d: [0, 0 if d in "ew" else 2] for d in DIRECTIONS}
                if key != "freight_car"
                else None
            ),
        )
    mapping["passenger_car"]["pairedSeats"] = {
        d: ([[-4, 0], [4, 0]] if d in "ew" else [[-3, -3], [3, 2]]) for d in DIRECTIONS
    }
    return result, mapping


if __name__ == "__main__":
    sprites, metadata = assets()
    for key, data in {
        **{n + ".sprite": v for n, v in sprites.items()},
        "rail_mapping": metadata,
    }.items():
        (ROOT / (key + ".json")).write_text(json.dumps(data, indent=2) + "\n")
