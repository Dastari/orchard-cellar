"""Run after npm run atlas -w @orchard/tools. Requires Pillow 13."""

import json
import runpy
import unittest
from pathlib import Path

from PIL import Image

art = runpy.run_path(str(Path(__file__).with_name("automation-art.py")))
assets, mapping = art["generate"]()
directions = art["DIRECTIONS"]


class TestAutomation(unittest.TestCase):
    def test_repeatable(self):
        self.assertEqual(len(mapping), 15)
        for path, data in art["files"]():
            self.assertEqual(path.read_text(), data, path.name)

    def test_placement(self):
        for kind, entries in mapping.items():
            self.assertTrue(set(directions) <= entries.keys())
            for name, m in entries.items():
                d = directions.index(name.split("_")[0])
                dx, dy = art["VECTORS"][d]
                wheel = kind == "waterwheel"
                self.assertEqual(
                    m["footprint"], [[0, 0], [-dx, -dy]] if wheel else [[0, 0]]
                )
                obj = assets[m["asset"]]
                w, h = obj["size"]
                self.assertEqual(obj["anchor"], [w // 2, h - 1])
                self.assertEqual(
                    obj["placement"]["footprint"],
                    [1 + abs(dx), 1 + abs(dy)] if wheel else [1, 1],
                )
                u, v = m["rootCenter"]
                self.assertEqual(
                    [u, v],
                    [
                        8 - 16 * min(x for x, y in m["footprint"]),
                        h - 8 - 16 * max(y for x, y in m["footprint"]),
                    ],
                )
                self.assertEqual(assets[m["icon"]]["size"], [16, 16])
                self.assertEqual(len(obj["frames"][m["idle"]]), 1)
                frames = obj["frames"][m["run"]]
                self.assertEqual(len(frames), 4)
                self.assertGreater(len(set(map(tuple, frames))), 1, (kind, name))
                # Every belt edge has a 12px bed symmetrically around the port.
                if kind in art["TRACKS"]:
                    ports = {
                        "belt_straight": [0, 2],
                        "belt_corner": [0, 3 if name.endswith("_left") else 1],
                        "splitter": [1, 2, 3],
                        "merger": [0, 1, 2, 3],
                    }[kind]
                    for frame in frames:
                        for side in range(4):
                            edge = [r[-1] for r in frame]
                            self.assertEqual(
                                [i for i, c in enumerate(edge) if c != "."],
                                list(range(2, 14)) if (side - d) % 4 in ports else [],
                            )
                            frame = list(zip(*frame))[::-1]

    def test_packed_pixels(self):
        root = art["ROOT"] / "generated"
        props = json.loads((root / "atlas_props.meta.json").read_text())["assets"]
        pages = json.loads((root / "atlas.meta.json").read_text())["atlases"]
        images = {}
        for key, obj in assets.items():
            meta = props[key]
            self.assertEqual(meta["anchor"], obj["anchor"])
            path = root / pages[meta["pageId"] + ":summer"]
            if path not in images:
                images[path] = Image.open(path).convert("RGBA")
            for group, frames in obj["frames"].items():
                packed = (
                    meta["animations"][group]
                    if len(frames) > 1
                    else [meta["states"][group]]
                )
                self.assertEqual(len(packed), len(frames))
                for i, f in enumerate(packed):
                    x, y = f["x"], f["y"]
                    crop = images[path].crop((x, y, x + f["width"], y + f["height"]))
                    self.assertEqual(crop.getchannel("A").getextrema(), (0, 255))
                    self.assertEqual(
                        crop.tobytes(),
                        art["render"](obj, group, i).tobytes(),
                        (key, group, i),
                    )


if __name__ == "__main__":
    unittest.main()
