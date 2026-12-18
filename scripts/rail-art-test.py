"""From repo root after npm run assets:build, run python3 scripts/rail-art-test.py."""

import json
import runpy
from pathlib import Path
from PIL import Image, ImageColor

sprites, mapping = runpy.run_path("scripts/rail-art.py")["assets"]()
root = Path("packages/assets")
assert mapping == json.loads((root / "props/rail_mapping.json").read_text())
assert len(sprites) == 20 and len(mapping) == 10


def render(data, group="base", phase=0):
    im = Image.new("RGBA", data["size"])
    palette = {
        k: ImageColor.getcolor(v, "RGBA") for k, v in data["sourcePalette"].items()
    }
    pixels = data["frames"][group][phase]
    im.putdata(
        [palette[c] if c != "." else (0, 0, 0, 0) for row in pixels for c in row]
    )
    return im


registry = {
    a["name"]: a
    for a in json.loads((root / "generated/asset-registry.json").read_text())["assets"]
}
for name, data in sprites.items():
    record = registry[name]
    assert record["assetId"] and set(record["animations"]) | set(
        record["states"]
    ) == set(data["frames"])
    for group, anim in record["animations"].items():
        assert anim["fps"] == 6 and anim["frameCount"] == 4 and anim["loop"]
    assert data == json.loads((root / "props" / f"{name}.sprite.json").read_text())
    for group, frames in data["frames"].items():
        for phase in range(len(frames)):
            im = render(data, group, phase)
            w, h = im.size
            assert im.getbbox() and all(
                im.getpixel((x, y))[3] == 0 for x in (0, w - 1) for y in (0, h - 1)
            )
            if name in ("rail_corner", "rail_straight", "rail_switch"):
                for edge, box in zip(
                    "nesw",
                    [(0, 0, 16, 1), (15, 0, 16, 16), (0, 15, 16, 16), (0, 0, 1, 16)],
                ):
                    strip = im.crop(box).tobytes()
                    reference = (
                        render(sprites["rail_straight"], "we")
                        .crop((0, 0, 1, 16))
                        .tobytes()
                    )
                    assert strip == (
                        reference if edge in group.split("_")[0] else bytes(64)
                    ), group
        if len(frames) > 1:
            assert len({tuple(frame) for frame in frames}) == 4, (name, group)


def native(path, group="base", phase=0):
    return render(json.loads((root / path).read_text()), group, phase)


def scene(phase):
    out = Image.new("RGBA", (288, 224), "#312835")

    def place(key, group, x, y, rider=False):
        record = mapping[key]
        data = sprites[record["asset"]]
        ax, ay = data["anchor"]
        pos = (x - ax, y - ay)
        index = phase % record["groups"][group]
        out.alpha_composite(render(data, group, index), pos)
        if rider:
            seats = (
                record["pairedSeats"][group] if rider == 2 else [record["seat"][group]]
            )
            sx, sy = seats[-1]
            ox, oy = record["riderAnchorOffset"]
            avatar = Image.new("RGBA", (32, 40))
            for layer in ("base", "farmer_pants", "farmer_shirt", "hair", "hands"):
                layer_im = native(
                    f"characters/player_cf_{layer}.sprite.json",
                    "idle_down" if group == "s" else "idle_right",
                )
                avatar.alpha_composite(layer_im)
            # Suppress the on-foot shadow while riding.
            avatar.paste((0, 0, 0, 0), (0, 30, 32, 40))
            for cx, cy in seats:
                out.alpha_composite(avatar, (x + cx + ox - 16, y + cy + oy - 39))
            front = render(data, "front_" + group, index)
            assert front.getpixel((ax, ay + sy - 2))[3] == 255
            out.alpha_composite(front, pos)

    for offset, tile in [(0, "farmland"), (96, "cave_floor_middle")]:
        ground = native(
            f"tiles/tile_cf_{tile}.tile.json", "base", 46 if not offset else 0
        )
        for y in range(0, 96, 16):
            for x in range(0, 288, 16):
                patch = ground
                if offset:
                    patch = native(
                        "tiles/tile_cf_cave_floor_decoration.tile.json",
                        "base",
                        (x + y) // 16 % 3,
                    )
                    if y == 0:
                        patch = native("tiles/tile_cf_cave_floor.tile.json", "base", 13)
                elif y in (0, 80):
                    patch = native("tiles/tile_cf_grass_1_middle.tile.json")
                out.alpha_composite(patch, (x, y + offset))
        for x in range(40, 264, 16):
            for y in (40, 72):
                if x == 200 and y == 40:
                    place(
                        "rail_switch",
                        "wes_branch" if phase < 2 else "wes_through",
                        x,
                        offset + y,
                    )
                else:
                    place("rail_straight", "we", x, offset + y)
        for x, top, bottom in [(24, "se", "en"), (264, "ws", "nw")]:
            place("rail_corner", top, x, offset + 40)
            place("rail_straight", "ns", x, offset + 56)
            place("rail_corner", bottom, x, offset + 72)
        place("rail_straight", "ns", 200, offset + 56)
        place("buffer_stop", "s", 200, offset + 56)
        place("station", "s", 56, offset + 24)
        place("signal", "e_go", 168, offset + 24)
        place("signal", "w_stop", 232, offset + 24)
        place("locomotive", "e", 136, offset + 40, bool(offset))
        place("passenger_car", "e", 120, offset + 40, 2 if offset else 1)
        place("freight_car", "loaded_e", 104, offset + 40)
        place("freight_car", "e", 88, offset + 40)
        place("minecart", "e", 56, offset + 72, True)
        place("minecart", "loaded_e", 88, offset + 72)
        place("passenger_car", "w", 120, offset + 72)
        place("locomotive", "n", 264, offset + 56)
        place("minecart", "s", 24, offset + 56, True)
    for i, record in enumerate(mapping.values()):
        out.alpha_composite(render(sprites[record["icon"]]), (10 + i * 28, 200))
    return out


frames = [scene(i) for i in range(4)]
frames[0].save("/tmp/rail-native.png")
frames[0].resize((1152, 896), 0).save("/tmp/rail-detail.png")
frames[0].save(
    "/tmp/rail-motion.png",
    save_all=True,
    append_images=frames[1:],
    duration=167,
    loop=0,
)
print(
    "Rail sources, frame motion, seams, foreground and native scale composites passed"
)
