/** Offline only. npx tsx scripts/willow-cart.ts candidate-map.json */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  compileMapDocument,
  mapObjectCollisionCells,
  parseMapDocumentV3,
  terrainDocumentForMapV3,
  type MapDocumentV3,
} from "../packages/sim/src/index.js";

export type Tile = readonly [number, number];
const key = ([x, y]: Tile) => x + "," + y;
export type Clearance = (tile: Tile) => string | undefined;

export function cartRoad(
  map: MapDocumentV3,
  occupied: readonly Tile[] = [],
): Clearance {
  const terrain = compileMapDocument(terrainDocumentForMapV3(map));
  const solids = new Map<string, string>();
  for (const o of map.objects)
    for (const c of mapObjectCollisionCells(map, o)) {
      if (c.collisionMask) solids.set(key([c.tileX, c.tileY]), o.id);
    }
  const queue = new Set(occupied.map(key));
  return (tile) => {
    const [x, y] = tile,
      i = y * map.width + x,
      k = key(tile);
    if (
      x < 0 ||
      y < 0 ||
      x >= map.width ||
      y >= map.height ||
      terrain.blocked[i]
    )
      return "terrain";
    if (terrain.elevations[i] !== 0) return "grade";
    if (solids.has(k))
      return (
        "object:" +
        solids.get(k) +
        (map.cells[k]?.biome === "paving" ? "" : " + unpaved")
      );
    if (queue.has(k)) return "occupied";
    if (map.cells[k]?.biome !== "paving") return "unpaved";
    return undefined;
  };
}

// Tile pairs are NW corners. Two 2x2 envelopes follow the same track
// three steps apart. The two intermediate samples reserve the drawbar.
// Reserve the entire rectangle at each bend, including the inside cut.
// This is a discrete clearance envelope, not continuous steering physics.
function rectangle(points: readonly Tile[]) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const tiles: Tile[] = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys) + 1; y++)
    for (let x = Math.min(...xs); x <= Math.max(...xs) + 1; x++)
      tiles.push([x, y]);
  return tiles;
}
function track(via: readonly Tile[]) {
  if (via.some((p) => !p.every(Number.isSafeInteger)))
    throw Error("Invalid tile");
  const points: Tile[] = [];
  let previous: Tile = [0, 0];
  for (let i = 1; i < via.length; i++) {
    let [x, y] = via[i - 1]!;
    const [u, v] = via[i]!,
      dx = Math.sign(u - x),
      dy = Math.sign(v - y);
    const length = Math.abs(u - x) + Math.abs(v - y);
    if (
      dx * dy ||
      length < 2 ||
      dx * previous[0] + dy * previous[1] < 0 ||
      ((i === 1 || i === via.length - 1) && length < 3)
    )
      throw Error("Invalid cart alignment");
    previous = [dx, dy];
    for (; x !== u || y !== v; x += dx, y += dy) points.push([x, y]);
  }
  if (!points.length) throw Error("Missing cart alignment");
  points.push(via.at(-1)!);
  return points;
}

export function surveyCart(via: readonly Tile[], check: Clearance) {
  const path = track(via);
  const obstructions = new Map<string, { tile: Tile; reason: string }>();
  const poses = [];
  let stopped = false;
  for (let i = 3; i < path.length; i++) {
    const cart = path[i - 3]!,
      hitch = [path[i - 2]!, path[i - 1]!],
      horse = path[i]!;
    const swept = rectangle([cart, ...hitch, horse]);
    for (const tile of swept) {
      const reason = check(tile);
      if (reason) {
        obstructions.set(key(tile), { tile, reason });
        stopped = true;
      }
    }
    // Continue measuring the proposed alignment but never replay past a refusal.
    if (!stopped) poses.push({ cart, hitch, horse, swept });
  }
  const last = poses.at(-1);
  let unload: { worker: Tile; load: Tile } | undefined;
  if (last && !stopped) {
    const [x, y] = last.cart;
    const horizontal = last.horse[1] === y;
    // Reserve adjacent standing and set-down cells alongside the load.
    for (const side of [-1, 2]) {
      const a: Tile = horizontal ? [x, y + side] : [x + side, y];
      const b: Tile = horizontal ? [x + 1, y + side] : [x + side, y + 1];
      if (!check(a) && !check(b)) {
        unload = { worker: a, load: b };
        break;
      }
    }
  }
  return {
    via,
    poses,
    obstructions: [...obstructions.values()],
    unload,
    status: stopped ? "blocked" : unload ? "delivered" : "no-unload",
  };
}

// Breadth first over ordered footprints, not just horse positions. Reaching
// the same tile with a different trailer angle permits different next moves.
export function navigateCart(via: readonly Tile[], check: Clearance) {
  const direct = surveyCart(via, check);
  if (direct.status !== "blocked" || !direct.poses.length) return direct;
  const path = track(via),
    goal = path.slice(-4).join();
  const queue = [{ body: path.slice(0, 4), parent: -1 }];
  const seen = new Set([queue[0]!.body.join()]);
  for (let index = 0; index < queue.length; index++) {
    const { body } = queue[index]!;
    if (body.join() === goal) {
      const route: Tile[] = [];
      for (let j = index; j >= 0; j = queue[j]!.parent)
        route.push(queue[j]!.body[3]!);
      const full = [...path.slice(0, 3), ...route.reverse()];
      return surveyCart(
        full.filter(([x, y], i) => {
          const a = full[i - 1],
            b = full[i + 1];
          return !a || !b || 2 * x !== a[0] + b[0] || 2 * y !== a[1] + b[1];
        }),
        check,
      );
    }
    const [x, y] = body[3]!,
      [u, v] = body[2]!,
      [a, b] = body[1]!;
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      if (dx * (x - u) + dy * (y - v) < 0) continue;
      if (
        (x - u !== u - a || y - v !== v - b) &&
        (dx !== x - u || dy !== y - v)
      )
        continue;
      const next: Tile[] = [...body.slice(1), [x + dx, y + dy]];
      const id = next.join();
      if (seen.has(id) || rectangle(next).some((tile) => check(tile))) continue;
      seen.add(id);
      queue.push({ body: next, parent: index });
    }
  }
  return direct;
}

export function willowCart(map: MapDocumentV3, occupied: readonly Tile[] = []) {
  const road = cartRoad(map, occupied);
  return {
    stableToPacking: navigateCart(
      [
        [110, 444],
        [110, 430],
        [142, 430],
        [142, 440],
        [153, 440],
        [153, 446],
      ],
      road,
    ),
    packingToFreight: navigateCart(
      [
        [153, 443],
        [153, 422],
        [155, 422],
        [155, 415],
        [197, 415],
        [197, 407],
        [201, 407],
      ],
      road,
    ),
    bridge: surveyCart(
      [
        [119, 430],
        [145, 430],
      ],
      road,
    ),
    industry: surveyCart(
      [
        [155, 415],
        [190, 415],
      ],
      road,
    ),
    freight: surveyCart(
      [
        [197, 416],
        [197, 407],
        [201, 407],
      ],
      road,
    ),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const file = process.argv[2];
  if (!file) throw Error("Expected candidate map path");
  console.log(
    JSON.stringify(willowCart(parseMapDocumentV3(readFileSync(file, "utf8")))),
  );
}
