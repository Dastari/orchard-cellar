"""Run with python3 scripts/orchard-sloop/test_sloop.py. No Blender required."""

import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "packages/assets"
PROPS = ROOT / "props"
SHIP = json.loads((PROPS / "vehicle_orchard_sloop.ship.json").read_text())
BODY, RIG = [
    json.loads((PROPS / (SHIP[key] + ".sprite.json")).read_text())
    for key in ("asset", "rigAsset")
]


class SloopTest(unittest.TestCase):
    def test_native_frames(self):
        colors = set(json.loads((ROOT / "palette.json").read_text())["colors"]) | {"."}
        referenced = set()
        for heading in SHIP["headings"].values():
            referenced.update(heading["layers"].values())
        self.assertEqual(referenced, set(BODY["frames"]) | set(RIG["frames"]))
        for asset in (BODY, RIG):
            self.assertEqual(asset["size"], [96, 96])
            self.assertEqual(asset["anchor"], SHIP["pivot"])
            for name, frames in asset["frames"].items():
                self.assertEqual(len(frames), 4 if "sailing" in name else 1, name)
                for grid in frames:
                    self.assertEqual(len(grid), 96)
                    self.assertTrue(all(len(row) == 96 for row in grid))
                    self.assertLessEqual(set("".join(grid)), colors)
                    self.assertTrue(all(row[0] == row[-1] == "." for row in grid), name)
                    self.assertEqual(set(grid[0] + grid[-1]), {"."}, name)

    def test_rotation(self):
        self.assertEqual(
            list(SHIP["headings"]), ["n", "ne", "e", "se", "s", "sw", "w", "nw"]
        )
        self.assertEqual(SHIP["pixelsPerTile"], 16)
        east = SHIP["headings"]["e"]
        self.assertTrue(
            56
            < max(x for x, y in east["footprint"])
            - min(x for x, y in east["footprint"])
            < 65
        )
        for i, h in enumerate(SHIP["headings"].values()):
            angle = (i - 2) * math.pi / 4
            self.assertEqual(len(h["footprint"]), 16)
            self.assertEqual(len(h["waterline"]), 16)
            for (x, y), (u, v), (a, b) in zip(
                east["footprint"], h["footprint"], h["waterline"]
            ):
                self.assertAlmostEqual(
                    u, x * math.cos(angle) - y * math.sin(angle), delta=0.02
                )
                self.assertAlmostEqual(
                    v, x * math.sin(angle) + y * math.cos(angle), delta=0.02
                )
                self.assertAlmostEqual(a, 48 + u, delta=0.51)
                self.assertAlmostEqual(
                    b, 71 + v * math.sin(math.radians(36)), delta=0.51
                )
            port, starboard = h["berth"]["port"], h["berth"]["starboard"]
            self.assertAlmostEqual(math.dist(port, starboard), 32, delta=0.02)
            self.assertEqual(len(set(map(tuple, h["cargo"] + [h["helm"]]))), 5)

    def test_composition(self):
        order = SHIP["drawOrder"]
        self.assertLess(order.index("deck"), order.index("helm"))
        self.assertLess(order.index("helm"), order.index("rail"))
        self.assertEqual(RIG["fps"], 4)
        for h in SHIP["headings"].values():
            layers = h["layers"]
            for key in ("foam", "hull", "deck", "rail"):
                self.assertIn(layers[key], BODY["frames"])
            self.assertTrue({"cargo_far", "cargo_near"} & layers.keys())
            poses = set()
            for pose in ("docked", "furled", "sailing"):
                sides = [
                    RIG["frames"][name]
                    for key, name in layers.items()
                    if key.startswith(pose + "_rig_")
                ]
                self.assertTrue(sides)
                for tick in range(len(sides[0])):
                    poses.add(tuple(tuple(side[tick]) for side in sides))
            self.assertEqual(len(poses), 6)


if __name__ == "__main__":
    unittest.main()
