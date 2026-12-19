// npx tsx scripts/retained-preflight.ts REVIEWED_MAP BEFORE.json AFTER.json
// Owner-only regular files. Supply complete offline projections at a frozen tick,
// immediately before and after the Yarrow changes (before restarting schedules).
// No connection, credentials, SQL dump, identity or player text is required.
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import {
  bootstrapContentRegistry,
  collisionMapForCompiledMapDocument,
  compileMapDocument,
  liveMapHeadSource,
  parseMapDocumentV3,
  positionCollides,
  runtimeResourceDefinition,
  runtimeResourceObstacle,
  terrainDocumentForMapV3,
  TILE_SIZE_FIXED as tile,
  type CollisionObstacle,
  type CollisionMap,
} from '@orchard/sim';
import { mapObjectOccupiedCells } from '../packages/sim/src/map-object-occupancy.js';
import { liveMapObjectCollisionObstacles } from '../packages/engine/src/live-map-runtime.js';
import { secondTownCandidate } from '../packages/sim/src/living/second-town.js';
import { compileTownRoster } from '../packages/world/src/town-authority.js';
import { route, site } from '../packages/world/src/resident-route.js';
import { candidateMap, candidateRegistry } from './second-town.js';

type Cell = { tileX: number; tileY: number };
type Resource = Cell & { id: string; kind: string; definitionId?: string; depleted: boolean };
// Stable opaque row keys and digests of canonical retained fields only. Include
// ownership/slot in equipment, destination/status in deliveries, balances and
// membership in households, and actor definition/space/position in NPCs.
// Encode all 64-bit counters as decimal strings before digesting.
type Rows = { key: string; digest: string }[];
export type Snapshot = {
  mapRevision: number;
  mapHash: string;
  contentRevision: number;
  contentHash: string;
  authorityTick: string;
  dayOffset: string;
  npcs: Rows;
  deliveries: Rows;
  households: Rows;
  equipment: Rows;
  // All persisted topside resources, including depleted and suppressed rows.
  resources: Resource[];
  // Expand each placed topside footprint into occupied cells, including
  // non-public chests, placeables and construction. Exclude carried items.
  privateCells: Cell[];
  builtCells: Cell[];
};
const registry = candidateRegistry();
const [town] = compileTownRoster(registry, secondTownCandidate(registry));
const homes = town!.roster(0, () => true).map(({ plan }) => plan.home!);
const trees = [
  ['297486', 'tree_spruce', 461, 357],
  ['298316', 'tree_oak', 459, 358],
  ['300827', 'tree_birch', 474, 361],
] as const;
const decimal = (v: string) => typeof v === 'string' && /^(0|[1-9]\d*)$/.test(v);
const positive = (v: number) => Number.isSafeInteger(v) && v > 0;

function ordered(rows: Rows) {
  if (
    !Array.isArray(rows) ||
    new Set(rows.map((r) => r.key)).size !== rows.length ||
    rows.some(
      (r) =>
        typeof r.key !== 'string' ||
        !r.key ||
        typeof r.digest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(r.digest),
    )
  )
    throw Error();
  return [...rows].sort((a, b) => (a.key < b.key ? -1 : 1));
}

export function parity(before: Snapshot, after: Snapshot) {
  const failures: string[] = [];
  if (
    !decimal(before.authorityTick) ||
    typeof before.dayOffset !== 'string' ||
    !/^(0|-?[1-9]\d*)$/.test(before.dayOffset) ||
    before.authorityTick !== after.authorityTick ||
    before.dayOffset !== after.dayOffset
  )
    failures.push('clock');
  for (const name of ['npcs', 'deliveries', 'households', 'equipment'] as const) {
    try {
      if (
        !isDeepStrictEqual(ordered(before[name]), ordered(after[name])) ||
        (name === 'npcs' && !before[name].length)
      )
        failures.push(name);
    } catch {
      failures.push(name);
    }
  }
  for (const name of ['resources', 'privateCells', 'builtCells'] as const) {
    const sorted = (s: Snapshot) =>
      [...s[name]].sort(
        (a, b) =>
          a.tileY - b.tileY ||
          a.tileX - b.tileX ||
          ('id' in a && 'id' in b ? String(a.id).localeCompare(String(b.id)) : 0),
      );
    if (
      !Array.isArray(before[name]) ||
      !Array.isArray(after[name]) ||
      !isDeepStrictEqual(sorted(before), sorted(after))
    )
      failures.push(name);
  }
  return failures;
}

function bounds({ tileX: x, tileY: y }: Cell) {
  return { left: x * tile, top: y * tile, right: (x + 1) * tile - 1, bottom: (y + 1) * tile - 1 };
}
function overlaps(a: CollisionObstacle, b: CollisionObstacle) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

export function clearance(map: CollisionMap, foundation: Cell[], suppressed: Set<string>, state: Snapshot) {
  const failures = new Set<string>();
  const obstacles = [...(map.obstacles ?? [])];
  const protectedCells = foundation.map(bounds);
  const trail = site(0, 464, 365);
  const trips = [
    [site(0, 429, 351), trail],
    [trail, site(0, 429, 351)],
    [site(0, 485, 365), trail],
    [trail, site(0, 485, 365)],
  ] as const;
  const approaches = homes.flatMap(({ enter, exit }) => {
    const door = { tileX: enter.fromTileX, tileY: enter.fromTileY };
    const landing = { tileX: exit.toTileX, tileY: exit.toTileY };
    protectedCells.push(bounds(door), bounds(landing));
    return [
      [trail, site(0, door.tileX, door.tileY)],
      [site(0, landing.tileX, landing.tileY), trail],
    ] as const;
  });
  function checkCell(c: Cell) {
    if (
      !Number.isSafeInteger(c.tileX) ||
      !Number.isSafeInteger(c.tileY) ||
      c.tileX < 0 ||
      c.tileY < 0 ||
      c.tileX >= map.width ||
      c.tileY >= map.height
    )
      throw Error();
  }
  function add(box: CollisionObstacle, category: string) {
    if (protectedCells.some((cell) => overlaps(cell, box))) failures.add(category);
    obstacles.push(box);
  }
  for (const name of ['privateCells', 'builtCells'] as const)
    for (const cell of state[name]) {
      checkCell(cell);
      add(bounds(cell), name);
    }
  const rows = new Map(state.resources.map((r) => [r.id, r]));
  if (rows.size !== state.resources.length) failures.add('resources');
  for (const [id, kind, x, y] of trees) {
    const r = rows.get(id);
    if (!suppressed.has('resource-' + id) || r?.kind !== kind || r.tileX !== x || r.tileY !== y)
      failures.add('suppression');
  }
  for (const r of state.resources) {
    checkCell(r);
    const def = runtimeResourceDefinition(registry, r);
    if (
      !decimal(r.id) ||
      typeof r.depleted !== 'boolean' ||
      !def ||
      def.id !== runtimeResourceDefinition(registry, r.kind)?.id ||
      (r.definitionId && def.id !== r.definitionId)
    ) {
      failures.add('resources');
      continue;
    }
    // A depleted resource can regrow. Check the mature obstacle too.
    if (suppressed.has('resource-' + r.id)) continue;
    if (protectedCells.some((cell) => overlaps(cell, bounds(r)))) failures.add('resources');
    if (def.collision.blocksMovement) {
      const box = runtimeResourceObstacle(registry, r, r.tileX, r.tileY);
      if (box) add(box, 'resources');
      else failures.add('resources');
    }
  }
  const world = { ...map, obstacles };
  for (const [from, to] of [...trips, ...approaches]) {
    if (positionCollides(from, world) || positionCollides(to, world) || !route(world, from, to).length) {
      failures.add('routes');
      break;
    }
  }
  return [...failures];
}

export function preflight(raw: string, before: Snapshot, after: Snapshot) {
  const patched = candidateMap(raw);
  const original = parseMapDocumentV3(raw);
  const failures = [...parity(before, after), ...heads(original, patched, before, after)];
  const buildings = patched.objects.filter((o) => o.id.startsWith('yarrow-'));
  if (buildings.length !== 2 || homes.length !== 2) throw Error();
  const map = {
    ...collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(patched))),
    obstacles: liveMapObjectCollisionObstacles(patched, 'ground', registry),
  };
  return [
    ...new Set([
      ...failures,
      ...clearance(
        map,
        buildings.flatMap((o) => mapObjectOccupiedCells(patched, o)),
        new Set(patched.generatedSuppressions),
        after,
      ),
    ]),
  ];
}

function read(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) throw Error();
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 3) throw Error();
    const failures = preflight(read(args[0]!), JSON.parse(read(args[1]!)), JSON.parse(read(args[2]!)));
    console.log(failures.length ? 'FAIL ' + failures.join(', ') : 'PASS offline projections only');
    if (failures.length) process.exitCode = 1;
  } catch {
    console.error('FAIL invalid offline input or unreviewed map');
    process.exitCode = 2;
  }
}

export function heads(
  original: ReturnType<typeof parseMapDocumentV3>,
  patched: ReturnType<typeof candidateMap>,
  before: Snapshot,
  after: Snapshot,
) {
  const failures: string[] = [];
  if (
    !positive(before.mapRevision) ||
    before.mapRevision !== original.revision ||
    after.mapRevision !== before.mapRevision + 1 ||
    before.mapHash !== liveMapHeadSource(original, before.mapRevision).contentHash ||
    after.mapHash !== liveMapHeadSource(patched, before.mapRevision + 1).contentHash
  )
    failures.push('map');
  if (
    !positive(before.contentRevision) ||
    after.contentRevision !== before.contentRevision + 1 ||
    before.contentHash !== bootstrapContentRegistry().contentHash ||
    after.contentHash !== registry.contentHash
  )
    failures.push('content');
  return failures;
}
