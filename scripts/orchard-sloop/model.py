"""blender -b -t 1 --factory-startup --python-exit-code 1 -P scripts/orchard-sloop/model.py

One Blender unit = one native pixel. The editable scene is written to build/review.
Ray cast the meshes at pixel centres to avoid filtering and colour management.
"""

import itertools
import json
from math import cos, pi, radians, sin
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "packages/assets"
OUT = ROOT / "build/review"
OUT.mkdir(parents=True, exist_ok=True)
COLORS = json.loads((ASSETS / "palette.json").read_text())["colors"]
NAME = "vehicle_orchard_sloop"
SIZE, AX, AY = 96, 48, 71
PITCH = radians(36)
UP = Vector((0, sin(PITCH), cos(PITCH)))
EYE = Vector((0, -cos(PITCH), sin(PITCH)))
SUN = Vector((-0.65, 0.32, 0.85)).normalized()
HELM = (-18, 4, 8)
FREIGHT = [(x, y, 8) for x in (-4, 10) for y in (-6, 6)]
# Plank stations, half beam and sheer from transom to stem.
STATIONS = [
    (-31, 7, 4),
    (-26, 11, 2),
    (-17, 14, 0.5),
    (-5, 15, 0),
    (7, 14.5, 0),
    (17, 12, 1),
    (26, 7, 3),
    (33, 0.6, 6),
]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.object.camera_add(location=EYE * 180 + UP * (AY - SIZE / 2))
scene.camera = bpy.context.object
scene.camera.rotation_euler = (pi / 2 - PITCH, 0, 0)
scene.camera.data.type = "ORTHO"
scene.camera.data.ortho_scale = SIZE
scene.render.resolution_x = scene.render.resolution_y = SIZE
bpy.ops.object.light_add(type="SUN", location=SUN * 100)
bpy.context.object.rotation_euler = (-SUN).to_track_quat("-Z", "Y").to_euler()
materials = {}
parts = []


def mesh(name, ramp, verts, faces):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    if ramp not in materials:
        mat = bpy.data.materials.new(ramp)
        rgb = bytes.fromhex(COLORS[ramp[len(ramp) // 2]][1:])
        mat.diffuse_color = [pow(c / 255, 2.2) for c in rgb] + [1]
        materials[ramp] = mat
    data.materials.append(materials[ramp])
    parts.append((layer, ramp, obj))


def rod(name, ramp, a, b, radius):
    axis = (Vector(b) - Vector(a)).normalized()
    u = axis.orthogonal().normalized() * radius
    v = axis.cross(u)
    ring = [u * cos(i * pi / 4) + v * sin(i * pi / 4) for i in range(8)]
    mesh(
        name,
        ramp,
        [Vector(p) + r for p in (a, b) for r in ring],
        [(i, (i + 1) % 8, (i + 1) % 8 + 8, i + 8) for i in range(8)]
        + [list(range(8)), list(range(8, 16))],
    )


def strip(name, ramp, edges):
    mesh(
        name,
        ramp,
        [p for edge in edges for p in edge],
        [(i, i + 1, i + 3, i + 2) for i in range(0, len(edges) * 2 - 2, 2)],
    )


def box(name, ramp, x, y, z, w, d, h):
    mesh(
        name,
        ramp,
        [
            (x + i * w / 2, y + j * d / 2, z + k * h)
            for k in (0, 1)
            for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        ],
        [(0, 1, 2, 3), (4, 5, 6, 7)]
        + [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)],
    )


def station(s, side, z):
    x, beam, sheer = s
    return (
        x * (0.9 + 0.01 * min(z, 10)),
        side * beam * (0.75 + 0.025 * min(z, 10)),
        z + sheer * z / 12,
    )


layer = "hull"
rod("Keel", "01", (-29, 0, 0), (30, 0, 0), 1)
box("Rudder", "123", -32, 0, 0, 5, 2, 10)
rod("Tiller", "345", (-33, 0, 11), (-22, 0, 13), 1)
for low, high, wood in [
    (0, 2, "01"),
    (2, 5, "234"),
    (5, 6, "12"),
    (6, 9, "345"),
    (9, 11, "fgh"),
    (11, 12, "234"),
]:
    edges = [
        (station(s, side, low), station(s, side, high))
        for side in (1, -1)
        for s in (STATIONS if side == 1 else reversed(STATIONS))
    ]
    strip("Clinker strake", wood, edges + edges[:1])
layer = "deck"
for i in range(-4, 4):
    strip(
        "Deck boards",
        "56" if i % 2 else "45",
        [
            ((x * 0.98, b * i * 0.23, 8), (x * 0.98, b * (i + 1) * 0.23, 8))
            for x, b, _ in STATIONS
        ],
    )
for i, p in enumerate([HELM] + FREIGHT):
    obj = bpy.data.objects.new("Helm" if not i else f"Cargo {i}", None)
    obj.location = p
    scene.collection.objects.link(obj)
layer = "rail"
for side in (-1, 1):
    rim = [station(s, side, 12) for s in STATIONS]
    for a, b in itertools.pairwise(rim):
        rod("Gunwale", "4578", a, b, 1.25)
    for i in (0, 2, 5, 7):
        x, y, z = rim[i]
        rod("Bitt", "234", (x, y, z - 4), (x, y, z + 2), 1.3)
        rod("Brass cap", "pqs", (x, y, z + 1), (x, y, z + 2.5), 1.45)
rod("Transom", "357", station(STATIONS[0], 1, 12), station(STATIONS[0], -1, 12), 1.4)
rod("Bowsprit", "3457", (23, 0, 14), (39, 0, 21), 1.25)
layer = "cargo"
for x, y, z in FREIGHT:
    box("Apple case", "2346", x, y, z, 11, 10, 9)
    for dx in (-4, 4):
        box("Battens", "4578", x + dx, y, z, 1.5, 11, 10)
    for dy in (-5, 5):
        box("Case lip", "467", x, y + dy, z + 8, 11, 1, 2)
    for dx, dy in [(-2, -2), (1, 1), (2, -2), (-2, 2)]:
        rod("Fruit", "klmn", (x + dx, y + dy, 17), (x + dx, y + dy, 19), 1.9)
layer = "rig"
rod("Mast", "2357", (3, 0, 8), (3, 0, 72), 1.65)
for z in (12, 14, 34, 65, 71):
    rod("Collar", "pqs", (3, 0, z), (3, 0, z + 2), 2)
for side in (-1, 1):
    rod("Shroud", "12", (3, 0, 62), (0, 14 * side, 13), 0.59)
rod("Forestay", "12", (3, 0, 66), (38, 0, 21), 0.65)
rod("Boom", "2457", (3, 0, 39), (-30, -11, 39), 1.1)
for i in range(5):
    strip(
        "Pennant",
        "klm" if i < 3 else "lm",
        [
            (
                (3 - j * 3.4, -j * 1.7, 72 + sin(j * 1.6)),
                (3 - j * 3.4, -j * 1.7, 64 + j * 1.35 + sin(j * 1.6)),
            )
            for j in (i, i + 1)
        ],
    )


def discard(obj):
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(data)


def canvas(pose, phase):
    if pose != "sailing":
        for i in range(5):
            a = Vector((3, 0, 41))
            v = Vector((-33, -11, 0)) / 5
            rod("Reefed linen", "KJI", a + i * v, a + (i + 1) * v, 2.6)
            rod("Tie", "23", a + i * v, a + (i + 0.32) * v, 2.8)
        if pose == "docked":
            for x in (-18, 17):
                for side in (-1, 1):
                    rod("Fender rope", "1", (x, 13 * side, 14), (x, 15 * side, 7), 0.8)
                    rod("Cork fender", "KJI", (x, 15 * side, 4), (x, 15 * side, 11), 2)
        return

    # Curved gaff sail. UV patches follow the cloth, including the apple applique.
    def point(u, v):
        fullness = (
            (5 + 1.55 * sin(phase - v * 2)) * sin(pi * u) * sin(pi * (0.2 + 0.7 * v))
        )
        return (
            3 - u * (32 - 10 * v),
            -u * (11 - 4 * v) - fullness,
            40
            + 25 * v
            - 2 * u * v
            - 2 * sin(pi * u) * (1 - v) * (1 + 0.45 * cos(phase)),
        )

    rod("Gaff", "245", point(0, 1), point(1, 1), 1)
    panels = len(parts)
    for i in range(24):
        for j in range(24):
            u, v = (i + 0.5) / 24, (j + 0.5) / 24
            ramp = "JJII" if i % 8 else "KJJ"
            if i in (1, 2) or j in (20, 21, 22):
                ramp = "JI"
            if i in (0, 23) or j in (0, 23):
                ramp = "K"
            if j in (2, 3):
                ramp = "gh"
            if ((abs(u - 0.51) - 0.07) / 0.137) ** 2 + ((v - 0.49) / 0.162) ** 2 < 1:
                ramp = "llm" if i > 12 else "lm"
            if (i, j) in [(12, 15), (12, 16), (11, 17)]:
                ramp = "2"
            if (i, j) in [(13, 16), (14, 16), (14, 17), (15, 17), (16, 17), (16, 18)]:
                ramp = "a"
            strip(
                "Orchard linen",
                ramp,
                [
                    (point(k / 24, j / 24), point(k / 24, (j + 1) / 24))
                    for k in (i, i + 1)
                ],
            )
    # Weld the appliqued panels into one editable fabric with per-face materials.
    # Keep the ramp on each polygon for the indexed renderer.
    fabric = bmesh.new()
    slots = []
    for _, ramp, obj in parts[panels:]:
        if ramp not in slots:
            slots.append(ramp)
        face = fabric.faces.new(
            [
                fabric.verts.new(obj.data.vertices[i].co)
                for i in obj.data.polygons[0].vertices
            ]
        )
        face.material_index = slots.index(ramp)
        discard(obj)
    del parts[panels:]
    bmesh.ops.remove_doubles(fabric, verts=list(fabric.verts), dist=0.001)
    mesh("Mainsail", slots[0], [], [])
    data = parts[-1][2].data
    for ramp in slots[1:]:
        data.materials.append(materials[ramp])
    fabric.to_mesh(data)
    fabric.free()
    for i in range(10):

        def jib(t):
            return (
                (7 + 26 * t, -6 * sin(t * pi), 30 - 7 * t),
                (7 + 26 * t, -1, 59 - 33 * t),
            )

        strip("Jib", "JJII" if i < 8 else "KJ", [jib(i / 10), jib((i + 1) / 10)])


def project(p):
    return [round(AX + p.x), round(AY - UP.dot(p))]


def bake(objects, rotation, helm):
    vertices, faces, tags = [], [], []
    for group, ramp, obj in objects:
        base = len(vertices)
        vertices.extend(rotation @ v.co for v in obj.data.vertices)
        for face in obj.data.polygons:
            faces.append([base + i for i in face.vertices])
            tags.append((group, obj.data.materials[face.material_index].name))
    tree = BVHTree.FromPolygons(vertices, faces)
    pixels = {}
    for y in range(SIZE):
        origin = EYE * 160 + UP * (AY - y - 0.5)
        for x in range(SIZE):
            p, n, index, _ = tree.ray_cast(origin + Vector((x + 0.5 - AX, 0, 0)), -EYE)
            if p is None:
                continue
            group, ramp = tags[index]
            if n.dot(EYE) < 0:
                n.negate()
            light = max(0, min(0.999, 0.38 + 0.62 * n.dot(SUN)))
            if ramp == "JJII":
                light = min(0.99, 0.61 + 0.31 * n.dot(SUN))
            if group in ("rail", "rig", "cargo", "hull"):
                group += "_near" if p.y < helm.y else "_far"
            pixels[x, y] = (group, ramp[int(light * len(ramp))])
    # Keep the outline attached to its own layer; never stroke a layer split.
    result = {}
    for (x, y), (group, ink) in pixels.items():
        grid = result.setdefault(group, {})
        grid[x, y] = ink
        if ink in "012S":
            continue
        for dx, dy in ((0, -1), (-1, 0), (0, 1), (1, 0)):
            q = x + dx, y + dy
            if q not in pixels:
                grid[q] = "S" if dy == 1 else "0"
    return result


def rows(grid):
    assert all(0 <= x < SIZE and 0 <= y < SIZE for x, y in grid)

    # Merge isolated facets into adjoining clusters. Preserve the silhouette,
    # especially on diagonal stays and the brass fittings.
    def adjacent(x, y):
        return [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)]

    for p, ink in sorted(grid.items()):
        around = [q for q in adjacent(*p) if q in grid]
        if not around:
            # Join single-pixel diagonals on the stays. Drop isolated flecks.
            diagonal = next(
                (
                    (a, b)
                    for a in (p[0] - 1, p[0] + 1)
                    for b in (p[1] - 1, p[1] + 1)
                    if (a, b) in grid
                ),
                None,
            )
            if diagonal:
                grid[diagonal[0], p[1]] = ink
            else:
                del grid[p]
        elif all(grid[q] != ink for q in around):
            q = min(
                around,
                key=lambda q: sum(
                    (a - b) ** 2
                    for a, b in zip(
                        bytes.fromhex(COLORS[ink][1:]),
                        bytes.fromhex(COLORS[grid[q]][1:]),
                    )
                ),
            )
            grid[p] = grid[q]
    return ["".join(grid.get((x, y), ".") for x in range(SIZE)) for y in range(SIZE)]


frames = {}
# All sprite coordinates are absolute from frame top-left. Navigation polygons
# and berth offsets are unprojected world pixels relative to pivot, east/south +.
manifest = {
    "asset": NAME,
    "pivot": [AX, AY],
    "pixelsPerTile": 16,
    "drawOrder": [
        "foam",
        "hull",
        "deck",
        "cargo_far",
        "rig_far",
        "helm",
        "cargo_near",
        "rail",
        "rig_near",
    ],
    "headings": {},
}
static = len(parts)
for i, heading in enumerate(("n", "ne", "e", "se", "s", "sw", "w", "nw")):
    rot = Matrix.Rotation((2 - i) * pi / 4, 3, "Z")
    helm = rot @ Vector(HELM)

    def socket(p, rot=rot):
        return project(rot @ Vector(p))

    def ground(p, rot=rot):
        v = rot @ Vector(p)
        return [round(v.x, 2), round(-v.y, 2)]

    perimeter = [
        station(s, side, 0)
        for side in (1, -1)
        for s in (STATIONS if side == 1 else reversed(STATIONS))
    ]
    entry = {
        "helm": project(helm),
        "cargo": list(map(socket, FREIGHT)),
        "berth": {"port": ground((0, 16, 0)), "starboard": ground((0, -16, 0))},
        "footprint": list(map(ground, perimeter)),
        "waterline": list(map(socket, perimeter)),
        "layers": {},
    }
    manifest["headings"][heading] = entry
    base = [p for p in parts[:static] if p[0] not in ("rig", "cargo")]
    bare = bake(base, rot, helm)
    loaded = bake([p for p in parts[:static] if p[0] != "rig"], rot, helm)
    layers = {
        "hull": bare["hull_far"] | bare.get("rail_far", {}),
        "deck": bare["deck"],
        "rail": bare["hull_near"] | bare.get("rail_near", {}),
    }
    for key in ("cargo_far", "cargo_near"):
        if key in loaded:
            layers[key] = loaded[key]
    # A broken contact line outside the submerged strake, independent of wakes.
    foam = {}
    for a, b in zip(perimeter, perimeter[1:] + perimeter[:1]):
        for j in range(12):
            p = rot @ Vector(a).lerp(Vector(b), j / 12)
            x, y = project(p * 1.13)
            if (x + 2 * y) % 13 < 9:
                foam[x, y] = "x" if x % 11 < 5 else "w"
                foam[x + 1, y] = foam[x, y]
    layers["foam"] = foam
    for key, grid in layers.items():
        name = f"{heading}_{key}"
        entry["layers"][key] = name
        frames[name] = [rows(grid)]
    for pose in ("docked", "furled", "sailing"):
        for tick in range(4 if pose == "sailing" else 1):
            for _, _, obj in parts[static:]:
                discard(obj)
            del parts[static:]
            canvas(pose, tick * pi / 2)
            view = bake([p for p in parts if p[0] != "cargo"], rot, helm)
            for key in ("rig_far", "rig_near"):
                name = f"{heading}_{pose}_{key}"
                if key in view or name in frames:
                    entry["layers"][pose + "_" + key] = name
                    frames.setdefault(name, []).append(rows(view.get(key, {})))


def write(name, data):
    (ASSETS / "props" / name).write_text(json.dumps(data, indent=2) + "\n")


manifest["rigAsset"] = NAME + "_rig"
for name in (NAME, manifest["rigAsset"]):
    groups = {k: v for k, v in frames.items() if ("_rig_" in k) == (name != NAME)}
    write(
        name + ".sprite.json",
        {
            "name": name,
            "category": "props",
            "size": [SIZE, SIZE],
            "anchor": [AX, AY],
            "fps": 4,
            "frames": groups,
        },
    )
write(NAME + ".ship.json", manifest)
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "orchard-sloop.blend"), compress=True)
