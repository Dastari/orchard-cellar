"""Bake the Wooden Boat's hand-pixelled hulls and four-beat strokes.

Run python3 scripts/rowboat/generate.py from the checkout. The historic asset
key is shared by the boat mount, village scenery and inventory previews.
"""

import json
from math import dist
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[2] / "packages/assets"
SPRITE = ASSETS / "props/vehicle_cf_boat.sprite.json"
SIZE = 48
BOB = (0, 1, 2, 1)  # boatTravelBob in overworld-art.ts

# Each drawing starts at its first occupied scanline. The side thwart sits
# under the rider's boots. The end views meet the cropped rider at the waist.
EAST = """
..........................................00
................0000000000000............0rr0
...........00000888877777777700000.....00pp30
......00000777764332222222223567770000078540
.....0rr765432214432188875213442345777754320
....08pp32154321543217665421543211233455620
....07421165432144321755542144322133456850
....07521454333333321765542333332124578530
....0752188744555442176554455445215787430
....0752176523334432176554234432158765310
.....075176524555542176554255542575321g10
.....0751765243344321755542433567521ghh10
.....07517652455554217655445677521ghhg10
.....0rr687654556665677788877652ghhg1230
.....0pp4777888888888777665432ghhg12340
......032234555555555554332fghgg123430
......01ghhggghhhhhhhhhgggggf11234430
.......012ffffgggggggggff11233444320
........033442344444433455443332210
.........011122233333333322111120
..........012333444433333333210
............0112222222222110
...............SSSSSSSSSSS
"""
NORTH = """
.......................00
......................0rr0
.....................00pp00
....................00834500
...................0088225500
..................008821125500
.................00882355325500
................0088236664325500
...............086214788876412550
...............075137655555631450
..............08512333333333321450
..............07514777788887651450
.............0851234444444444321450
.............0751214532552354311450
.............0751214432552353311450
.............0751346532552356432450
.............0751244432442344321450
.............0751214532552354311450
.............0751214532552354311450
.............0751477888887778651450
.............0751464666665554541450
.............0751223333333333321450
.............0751214432552353311450
.............0751346532552356432450
.............0751244432442344321450
.............0751214532552354311450
.............0851477777888777651550
..............07524444444444432450
..............0rr78888887777776rr0
..............0pp44555555555444pp0
...............02ghhhhhhhhhhhgg10
...............013222222222222310
................0344445555444430
.................01222222222210
..................SSSSSSSSSSS
"""
SOUTH = """
...............000000000000000000
..............0rr78888877777776rr0
..............0pp44444444444444pp0
.............0851212222222222112450
.............0751214432552353311450
.............0751346532552356432450
.............0751244432442344321450
.............0751214532552354311450
.............0751477888887778651450
.............0751464666665554541450
.............0751223333333333321450
.............0751214532552354311450
.............0751214432552353311450
.............0751346532552356432450
.............0751244432442344321450
.............0751214532552354311450
.............0751477777888777651450
.............0851555555555555541550
.............0575233333333333325640
..............07852453255235425640
..............04782353255235357430
..............02786543244234576410
...............0g57876555568764g0
...............01gg5788888754gg10
................03ghg544445ghg30
................0123ghhrrhhg3210
.................034432pp234430
..................012342243210
...................0334224330
....................01211210
......................0SS0
"""


def stamp(pixels, x, y, drawing):
    for j, row in enumerate(drawing.strip().splitlines(), y):
        for i, ink in enumerate(row, x):
            if ink != ".":
                pixels[i, j] = ink


def oar(pixels, lock, tip, grip, mirror=False):
    """Sweep a tapered blade and shaft about the fixed brass rowlock."""
    x, y = lock
    tx, ty = tip
    blade = ("000", "08630", "08630", "07630", "07630", "0pp0")
    for i in range(tx, grip + 1):
        j = y + round((ty - y) * (x - i) / (x - tx))
        section = blade[i - tx] if i - tx < len(blade) else "0660"
        if i == grip:
            section = "0330"
        for k, ink in enumerate(section, j - len(section) // 2):
            pixels[SIZE - 1 - i if mirror else i, k] = ink
    stamp(pixels, SIZE - 1 - x if mirror else x - 1, y - 2, "rr\npp\npp\n11")


RGB = {
    key: bytes.fromhex(value[1:])
    for key, value in json.loads((ASSETS / "palette.json").read_text())["colors"].items()
}


def cluster(pixels):
    """Merge single-pixel facets into neighbouring colours, as on the sloop."""
    for x, y in sorted(pixels):
        ink = pixels[x, y]
        around = [
            pixels[q]
            for q in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))
            if q in pixels
        ]
        if not around:
            del pixels[x, y]
        elif ink not in around:
            pixels[x, y] = min(around, key=lambda other: dist(RGB[ink], RGB[other]))


def frame(direction, tick):
    pixels = {}
    bob = BOB[tick]
    if direction in ("base", "left"):
        # The far blade passes behind the opposite rail.
        tip = (5, 8, 10, 7)[tick]
        oar(pixels, (20, 24), (tip - 3, (19, 17, 16, 18)[tick]), 27)
        stamp(pixels, 0, 20, EAST)
        oar(pixels, (20, 34), (tip, (43, 43, 41, 41)[tick]), 27)
        stamp(pixels, 26, 39, ".......wxx\n.....www\n..wwxw\nwww")
        if tick < 2:
            stamp(pixels, tip - 2, 44, "wx...ww\n..wwx")
        else:
            stamp(pixels, tip - 4, 44, "ww..xw")
    else:
        north = direction == "up"
        stamp(pixels, 0, 4 if north else 7, NORTH if north else SOUTH)
        y = 20 if north else 14
        sweep = (7, 4, 1, 5)[tick] if north else (2, 5, 7, 4)[tick]
        for mirror in (False, True):
            oar(pixels, (14, y), (2, y + sweep), 20, mirror)
            if tick in (1, 2):
                stamp(pixels, 41 if mirror else 1, y + sweep + 2, "wwx.ww")
        if north:
            stamp(pixels, 15, 37, "ww..............ww\n..ww..........ww")
        else:
            stamp(pixels, 16, 34, "ww............ww\n.ww..........ww\n...xx......xx\n.....ww..ww")
    cluster(pixels)
    if direction == "left":
        pixels = {(SIZE - 1 - x, y): ink for (x, y), ink in pixels.items()}
    pixels = {(x, y + bob): ink for (x, y), ink in pixels.items()}
    assert all(0 < x < SIZE - 1 and 0 < y < SIZE - 1 for x, y in pixels)
    return [
        "".join(pixels.get((x, y), ".") for x in range(SIZE))
        for y in range(SIZE)
    ]


def sprite():
    return {
        "name": "vehicle_cf_boat",
        "category": "props",
        "size": [SIZE, SIZE],
        "anchor": [24, 24],
        "fps": 8,
        "frames": {
            direction: [frame(direction, tick) for tick in range(4)]
            for direction in ("base", "left", "up", "down")
        },
    }


if __name__ == "__main__":
    SPRITE.write_text(json.dumps(sprite(), indent=2) + "\n")
