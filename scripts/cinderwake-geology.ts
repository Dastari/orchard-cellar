import {
  HEARTH_ISLANDS,
  parseMapDocumentV3,
  serializeMapDocumentV3ForTransport,
  type MapDocumentV3,
  type MapPrefabDocumentV2,
} from "../packages/sim/src/index.js";
import type { IslandArtLookup } from "./apply-native-island-designs.js";
import { shoreFrame } from "./cinderwake-shore.js";
import { masonryFrames, paving } from "./cinderwake-paving.js";
import {
  ashFrame,
  patch,
  rocks,
  tile,
  surf,
} from "./cinderwake-geology-art.js";
const r = HEARTH_ISLANDS.cinderwake;
const key = (x: number, y: number) => x + "," + y;
const inside = (x: number, y: number) =>
  x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
const mask = (x: number, y: number, f: (x: number, y: number) => boolean) =>
  +f(x, y - 1) + 2 * +f(x + 1, y) + 4 * +f(x, y + 1) + 8 * +f(x - 1, y);
const variation = (x: number, y: number) =>
  ((x * 467 + y * 193 + x * y * 17) >>> 3) % 8;
/** Apply once after redesignCinderwake. No terrain edits or changes to collision masks. */
export function applyCinderwakeGeology(
  doc: MapDocumentV3,
  lookup: IslandArtLookup,
): MapDocumentV3 {
  if (
    !doc.objects.some((o) => o.id.startsWith("summit-")) ||
    doc.prefabs.some((p) => p.id.startsWith("summit-geo-"))
  )
    throw Error("Expected untreated summit");
  const prefabs = new Map(doc.prefabs.map((p) => [p.id, p]));
  const art = new Map([tile, patch, rocks, surf].map((n) => [n, lookup(n)]));
  const cell = (x: number, y: number) => doc.cells[key(x, y)];
  const water = (x: number, y: number) => cell(x, y)?.biome === "water";
  const molten = (x: number, y: number) => cell(x, y)?.biome === "lava";
  const apron = new Set<string>(),
    centres: [number, number][] = [],
    impact = new Map<string, number>();
  const curtains = new Map<string, number>();
  const occupied = new Set<string>(),
    faces = new Set<string>(),
    stacks = new Set<string>();
  function prefab(name: string, frame: number, original?: MapPrefabDocumentV2) {
    if (!art.has(name)) art.set(name, lookup(name));
    const a = art.get(name)!;
    if (a.blocksMovement || a.collision.length || frame >= a.frames)
      throw Error("Invalid geology art " + name);
    const id =
      "summit-geo-" +
      a.assetId +
      "-" +
      frame +
      (original ? "-" + doc.prefabs.indexOf(original) : "");
    let p = prefabs.get(id);
    if (!p) {
      const pivot = original?.pivot ?? {
        tileX: Math.floor(a.anchor[0] / 16),
        tileY: Math.floor(a.anchor[1] / 16),
      };
      p = {
        schemaVersion: 2,
        kind: "map_prefab",
        id,
        title: name,
        width: original?.width ?? a.width / 16,
        height: original?.height ?? a.height / 16,
        tileSize: 16,
        pivot,
        revision: 1,
        assetRegistryRevision: a.registryRevision,
        collection: { id: "summit", label: "Summit", color: "#946555" },
        tags: ["authored.scenery"],
        behaviors: [{ kind: "static" }],
        cells: original?.cells ?? [],
        placements: [
          {
            id: "visual",
            assetId: a.assetId,
            assetName: name,
            ...pivot,
            elevation: 0,
            layer: name === rocks ? "object" : "ground",
            quarterTurns: 0,
            flipX: false,
            visual: { kind: a.kind, name: a.group, frameIndex: frame },
          },
        ],
      };
      // Raised ground is depth-sorted one row at a time. Keep a single prefab
      // per 4x4 ash field but let each tile follow its own terrain receiver.
      if (name === patch && frame >= 4 && frame < 8) {
        const floor = art.get(tile)!;
        p = {
          ...p,
          pivot: { tileX: 1, tileY: 1 },
          placements: Array.from({ length: 16 }, (_, i) => ({
            id: "ash-" + i,
            assetId: floor.assetId,
            assetName: tile,
            tileX: i % 4,
            tileY: Math.floor(i / 4),
            elevation: 0,
            layer: "ground" as const,
            quarterTurns: 0 as const,
            flipX: false,
            visual: {
              kind: floor.kind,
              name: floor.group,
              frameIndex: ashFrame(
                (frame % 2) * 4 + (i % 4),
                Math.floor((frame - 4) / 2) * 4 + Math.floor(i / 4),
              ),
            },
          })),
        };
      }
      if (name === rocks) {
        // The two reusable sheets share the same anchor and frame index.
        const foam = art.get(surf)!;
        if (
          foam.blocksMovement ||
          foam.collision.length ||
          frame >= foam.frames
        )
          throw Error("Missing skerry surf");
        p = {
          ...p,
          placements: [
            ...p.placements,
            {
              ...p.placements[0]!,
              id: "surf",
              assetId: foam.assetId,
              assetName: surf,
              layer: "ground",
            },
          ],
        };
      }
      prefabs.set(id, p);
    }
    return p;
  }
  const summit = doc.objects.filter(
    (o) => o.id.startsWith("summit-") && inside(o.tileX, o.tileY),
  );
  const sheet = "tile_cf_volcano_design_sheet";
  for (const o of summit) {
    const v = prefabs.get(o.prefabId)!.placements[0]!,
      x = o.tileX,
      y = o.tileY;
    if (
      o.layer === "ground" &&
      !(v.assetName === sheet && masonryFrames.includes(v.visual.frameIndex))
    )
      occupied.add(key(x, y));
    if (
      v.assetName === sheet &&
      [70, 99, 128].includes(v.visual?.frameIndex ?? -1) &&
      water(x, y)
    )
      faces.add(key(x, y));
    if (v.assetName.startsWith("prop_cf_cinder_lavafall") && water(x, y + 1)) {
      // Sea outlets project three rows beyond the last molten cell. Hide the
      // ocean under the whole curtain, including its ragged transparent sides.
      for (let i = -4; i <= 4; i++)
        if (molten(x + i, y - 3))
          for (let dy = 0; dy < 3; dy++) {
            const k = key(x + i, y - 2 + dy);
            if (water(x + i, y - 2 + dy)) {
              curtains.set(k, 32 + dy);
              faces.add(k);
            }
          }
      for (let j = 0; j < 2; j++)
        for (let i = -2; i <= 2; i++)
          if (water(x + i, y + 1 + j))
            impact.set(key(x + i, y + 1 + j), 131 + 5 * j + i + 2);
    }
    if (
      v.assetName === "prop_cf_cinder_broad_pillar" &&
      cell(x, y)?.elevation === 0
    ) {
      centres.push([x, y]);
      for (let j = -3; j <= 5; j++)
        for (let i = -3; i <= 3; i++) apron.add(key(x + i, y + j));
      stacks.add(key(x, y));
      stacks.add(key(x - 2, y + 1));
      stacks.add(key(x + 1, y + 1));
    }
  }
  for (const k of apron) faces.delete(k);
  const shore = (x: number, y: number) =>
    (inside(x, y) && !water(x, y)) || faces.has(key(x, y));
  // A solid tower base takes precedence over paving from the summit plaza.
  const objects = doc.objects.filter((o) => {
    if (
      !o.id.startsWith("summit-") ||
      !occupied.has(key(o.tileX, o.tileY)) ||
      o.layer !== "ground"
    )
      return true;
    const v = prefabs.get(o.prefabId)!.placements[0]!;
    return (
      v.assetName !== sheet || !masonryFrames.includes(v.visual.frameIndex)
    );
  });
  // A face with no original foam stamp still needs a backing tile.
  for (const [k, frame] of curtains)
    if (!occupied.has(k)) {
      const [x, y] = k.split(",").map(Number);
      stamp(tile, x!, y!, frame);
      occupied.add(k);
    }
  for (const [index, o] of objects.entries()) {
    const x = o.tileX,
      y = o.tileY,
      k = key(x, y);
    if (!inside(x, y) || !o.id.startsWith("summit-")) continue;
    const old = prefabs.get(o.prefabId)!,
      v = old.placements[0]!,
      frame = v.visual?.frameIndex ?? -1;
    let p: MapPrefabDocumentV2 | undefined;
    if (curtains.has(k) && o.layer === "ground")
      p = prefab(tile, curtains.get(k)!);
    else if (impact.has(k) && o.layer === "ground")
      p = prefab(tile, impact.get(k)!);
    else if (water(x, y) && o.layer === "ground" && apron.has(k))
      p = prefab(tile, shoreFrame(x, y, shore));
    else if (v.assetName === sheet) {
      if (masonryFrames.includes(frame)) {
        // At the same foot and layer the engine paints by stable instance ID.
        // These removable overlays sort after the underlying summit-geo field.
        const overlay = prefab(paving, masonryFrames.indexOf(frame));
        objects[index] = {
          ...o,
          id: "summit-road-" + o.id.slice(7),
          prefabId: overlay.id,
          prefabRevision: overlay.revision,
        };
        continue;
      }
      if (molten(x, y) && frame % 29 >= 7 && frame % 29 <= 9 && frame >= 181) {
        const edge = mask(x, y, (a, b) => !molten(a, b));
        p = prefab(
          tile,
          edge
            ? 16 + edge
            : y <= 85 || x < 659
              ? 141 + (x % 16) + 16 * (y % 8)
              : 67 + (x % 8) + 8 * (y % 8),
        );
      } else if ([70, 99, 128].includes(frame))
        p = prefab(tile, 32 + (frame - 70) / 29);
      else if ([7, 8, 9, 36, 37, 38, 65, 66, 67].includes(frame))
        p = prefab(tile, ashFrame(x, y, true));
    } else if (v.assetName === "tile_cf_cinder_coast_foam")
      p = prefab(tile, shoreFrame(x, y, shore));
    else if (
      stacks.has(k) &&
      ["prop_cf_cinder_broad_pillar", "prop_cf_cinder_column_cluster"].includes(
        v.assetName,
      )
    )
      p = prefab(
        rocks,
        v.assetName.endsWith("pillar")
          ? (x * 17 + y * 23) % 12
          : 12 + ((x * 13 + y * 7) % 20),
        old,
      );
    if (p)
      objects[index] = { ...o, prefabId: p.id, prefabRevision: p.revision };
  }
  function stamp(name: string, x: number, y: number, frame: number) {
    const p = prefab(name, frame);
    objects.push({
      id: "summit-geo-" + name + "-" + x + "-" + y,
      prefabId: p.id,
      prefabRevision: p.revision,
      tileX: x,
      tileY: y,
      elevation: cell(x, y)?.elevation ?? 0,
      layer: name === rocks ? "objects" : "ground",
      quarterTurns: 0,
      flipX: false,
      enabled: true,
    });
  }
  // Secondary skerries echo each group along a broken line of submerged rock.
  for (const [i, centre] of centres.entries()) {
    const [x, y] = centre;
    for (const sign of [-1, 1]) {
      const a = x + sign * (4 + (i % 4)),
        b = y + ((i * 7 + sign * 3 + 11) % 11) - 5;
      if (
        inside(a - 2, b - 2) &&
        inside(a + 2, b + 2) &&
        water(a, b) &&
        !mask(a, b, shore) &&
        !impact.has(key(a, b)) &&
        (sign === 1 || i % 3 === 1)
      )
        stamp(rocks, a, b, 12 + ((i * 7 + sign + 20) % 20));
    }
  }
  // Low broken reefs flank the outlets and the long empty reaches of coast.
  for (const [x, y, frame] of [
    [619, 98, 17],
    [621, 100, 20],
    [629, 81, 26],
    [639, 78, 16],
    [645, 69, 19],
    [666, 64, 25],
    [667, 66, 20],
    [731, 58, 24],
    [745, 60, 21],
    [781, 86, 27],
    [788, 103, 13],
    [793, 116, 28],
    [796, 149, 23],
    [790, 178, 31],
    [785, 187, 20],
    [775, 200, 15],
    [770, 201, 24],
    [758, 206, 30],
    [740, 221, 17],
    [726, 229, 28],
    [711, 232, 13],
    [707, 231, 20],
    [699, 231, 19],
    [673, 229, 31],
    [636, 220, 26],
    [624, 209, 23],
    [618, 186, 29],
    [615, 152, 15],
    [617, 144, 22],
    [614, 120, 28],
  ] as const) {
    if (
      water(x, y) &&
      !mask(x, y, shore) &&
      !impact.has(key(x, y)) &&
      !objects.some(
        (o) =>
          o.layer === "objects" &&
          Math.abs(o.tileX - x) < 3 &&
          Math.abs(o.tileY - y) < 3,
      )
    )
      stamp(rocks, x, y, frame);
  }
  // Group homogeneous areas into 4x4 stamps. Keep individual tiles near contours.
  for (let y = r.minY; y <= r.maxY; y += 4)
    for (let x = r.minX; x <= r.maxX; x += 4) {
      const group = Array.from(
        { length: 16 },
        (_, i) => [x + (i % 4), y + Math.floor(i / 4)] as const,
      );
      const base = cell(x, y);
      const edge =
        +(y === r.minY) +
        2 * +(x + 3 === r.maxX) +
        4 * +(y + 3 === r.maxY) +
        8 * +(x === r.minX);
      const shelf = (a: number, b: number) => {
        const distances = [b - r.minY, r.maxX - a, r.maxY - b, a - r.minX];
        const d = Math.min(...distances);
        return d < 4 ? 4 * distances.indexOf(d) + d : shoreFrame(a, b, shore);
      };
      const free = (a: number, b: number) =>
        !occupied.has(key(a, b)) &&
        (water(a, b) || cell(a, b)?.biome === "volcanic_ash");
      if (
        group.every(
          ([a, b]) =>
            !impact.has(key(a, b)) &&
            (!water(a, b) || shoreFrame(a, b, shore) === 35) &&
            !apron.has(key(a, b)) &&
            free(a, b) &&
            cell(a, b)?.biome === base?.biome &&
            cell(a, b)?.elevation === base?.elevation,
        )
      ) {
        stamp(
          patch,
          x + 1,
          y + 1,
          water(x, y) && edge
            ? 8 + [1, 2, 4, 8, 3, 6, 12, 9].indexOf(edge)
            : water(x, y)
              ? variation(x, y) % 4
              : 4 + ((x >> 2) & 1) + 2 * ((y >> 2) & 1),
        );
      } else
        for (const [a, b] of group)
          if (free(a, b))
            stamp(
              tile,
              a,
              b,
              impact.get(key(a, b)) ??
                (water(a, b) ? shelf(a, b) : ashFrame(a, b)),
            );
    }
  return parseMapDocumentV3(
    serializeMapDocumentV3ForTransport({
      ...doc,
      prefabs: [...prefabs.values()],
      objects,
    }),
  );
}

/** Reusable Studio frame selections, including both placements in a skerry. */
export function geologyPlacements(document: MapDocumentV3) {
  const prefabs = new Map(document.prefabs.map((p) => [p.id, p]));
  return document.objects
    .filter(
      (o) =>
        o.prefabId.startsWith("summit-geo-") ||
        o.prefabId.startsWith("summit-flow-"),
    )
    .flatMap((o) =>
      prefabs.get(o.prefabId)!.placements.map((p) => ({
        object: o.id,
        prefab: o.prefabId,
        x: o.tileX + p.tileX - prefabs.get(o.prefabId)!.pivot.tileX,
        y: o.tileY + p.tileY - prefabs.get(o.prefabId)!.pivot.tileY,
        elevation: o.elevation,
        asset: p.assetName,
        layer: p.layer,
        frame: p.visual?.frameIndex,
        ...(p.visual.kind === "animation" ? { clip: p.visual.name } : {}),
      })),
    );
}
