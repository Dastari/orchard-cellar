"""python3 scripts/orchard-sloop/proof.py (Pillow). Review licensed neighbours locally."""

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
A = ROOT / "packages/assets"
OUT = ROOT / "build/review"
OUT.mkdir(parents=True, exist_ok=True)
palette = json.loads((A / "palette.json").read_text())["colors"]
ship = json.loads((A / "props/vehicle_orchard_sloop.ship.json").read_text())
asset = json.loads((A / "props/vehicle_orchard_sloop.sprite.json").read_text())
asset["frames"].update(
    json.loads((A / "props/vehicle_orchard_sloop_rig.sprite.json").read_text())[
        "frames"
    ]
)


def sprite(data, key="base", tick=0):
    colors = data.get("sourcePalette", palette)
    image = Image.new("RGBA", data["size"])
    for y, row in enumerate(data["frames"][key][tick]):
        for x, c in enumerate(row):
            if c != "." and colors[c] != data.get("bakedShadowColor"):
                image.putpixel((x, y), tuple(bytes.fromhex(colors[c][1:])))
    return image


def neighbour(name, key="base"):
    return sprite(json.loads(next(A.glob(name + ".*.json")).read_text()), key)


actor = Image.new("RGBA", (32, 40))
for part in ("base", "shoes", "farmer_pants", "farmer_shirt", "hands", "hair"):
    actor.alpha_composite(neighbour("characters/player_cf_" + part, "idle_down"))
actor = actor.crop(actor.getbbox())
dock = neighbour("props/prop_cf_fishing_dock")
boat = neighbour("props/vehicle_cf_boat")
water = neighbour("tiles/tile_cf_water")
ripple = neighbour("tiles/tile_cf_water_ripples")


def background(w, h):
    img = Image.new("RGBA", (w, h))
    for y in range(0, h, 16):
        for x in range(0, w, 16):
            img.alpha_composite(ripple if (x * 3 + y * 5) % 208 == 0 else water, (x, y))
    return img


def compose(heading, pose, tick=0, loaded=True, crew=True):
    entry = ship["headings"][heading]
    img = Image.new("RGBA", asset["size"])
    for layer in ship["drawOrder"]:
        if layer == "helm":
            x, y = entry["helm"]
            if crew:
                img.alpha_composite(actor, (x - actor.width // 2, y - actor.height))
            continue
        if layer.startswith("cargo") and not loaded:
            continue
        key = entry["layers"].get(
            pose + "_" + layer if layer.startswith("rig") else layer
        )
        if key:
            img.alpha_composite(
                sprite(asset, key, tick if len(asset["frames"][key]) > 1 else 0)
            )
    return img


sheet = background(768, 288)
for x, h in enumerate(ship["headings"]):
    for y, p in enumerate(("docked", "furled", "sailing")):
        sheet.alpha_composite(compose(h, p, loaded=y != 1), (96 * x, 96 * y))
sheet.save(OUT / "sloop-1x.png")
sheet.resize((2304, 864), 0).save(OUT / "sloop-3x.png")
cycle = []
for tick in range(4):
    img = background(384, 112)
    img.alpha_composite(dock, (2, 40))
    img.alpha_composite(boat, (36, 54))
    for x, h in enumerate(("e", "se", "nw")):
        img.alpha_composite(compose(h, "sailing", tick), (86 + 96 * x, 8))
    cycle.append(img.resize((1152, 336), 0))
cycle[0].save(
    OUT / "sloop.gif", save_all=True, append_images=cycle[1:], duration=250, loop=0
)

# Willowharbour x=212..219, y=399..402 from hearth-village.ts.
# Rebuild just the pier at native scale. Surrounding scenery is for calibration.
quay = background(480, 192)
grass = neighbour("tiles/tile_cf_grass")
for x in range(0, 112, 16):
    for y in range(0, 192, 16):
        quay.alpha_composite(grass, (x, y))
quay.alpha_composite(neighbour("buildings/building_cf_farmhouse"), (5, -4))
for column in range(8):
    end = "left" if column == 0 else "right" if column == 7 else "middle"
    for part, y in [("north", 65), ("deck", 80), ("south", 112)]:
        quay.alpha_composite(
            neighbour(f"props/prop_cf_hearth_bridge_{end}_{part}"),
            (112 + 16 * column, y),
        )
quay.alpha_composite(actor, (157, 109 - actor.height))
quay.alpha_composite(compose("n", "docked"), (212, 30))
quay.alpha_composite(boat, (292, 75))
quay.alpha_composite(compose("w", "sailing"), (355, 28))
quay.save(OUT / "sloop-quay.png")

# Only original art in the portable PR proof. Licensed references stay in build/.
review = []
for tick in range(4):
    img = Image.new("RGBA", (768, 192), "#7cc0e8")
    for x, h in enumerate(ship["headings"]):
        img.alpha_composite(compose(h, "docked", loaded=False, crew=False), (x * 96, 0))
        img.alpha_composite(compose(h, "sailing", tick, crew=False), (x * 96, 96))
    review.append(img.resize((1536, 384), 0))
review[0].save(
    OUT / "orchard-sloop.gif",
    save_all=True,
    append_images=review[1:],
    duration=250,
    loop=0,
)
