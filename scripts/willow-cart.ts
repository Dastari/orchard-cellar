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
import { deckLayer } from "../packages/sim/src/deck.js";
import { deckIsRoad } from "../packages/sim/src/living/freight-road.js";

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
  const queue = new Set(occupied.map(key)), decks = deckLayer(map.decks);
  return (tile) => {
    const [x, y] = tile,
      i = y * map.width + x,
      k = key(tile),
      over = decks && deckIsRoad({ decks }, x, y);
    if (over !== undefined)
      return !over ? "deck" : queue.has(k) ? "occupied" : undefined;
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

import { surveyCart, track, rectangle } from "../packages/sim/src/living/survey.js";
export { surveyCart };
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
