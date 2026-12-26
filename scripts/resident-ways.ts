/**
 * Can every resident reach everything their day asks for, every child each stop of its round, and everybody whose round names a house their bed and their work? Walks from bed to work, meals, drinks and rest and back over a map, with the way finder the
 * world itself uses, ferry and doors included. Reads a map file, changes nothing.
 *
 *   npx tsx scripts/resident-ways.ts <map.json> [<another map> ...]      ends with 1 when somebody cannot get through
 *   npx tsx scripts/resident-ways.ts --before <live-state.json> <map.json>  only what this map shuts: the check before a map step goes out
 *   npx tsx scripts/resident-ways.ts <map.json> --save                   also cuts the ground for the test out of the map (only when all is well)
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  childrenOf, hearthInteriorCollision, hearthLobbyCollision, mailFields, playerHitboxBounds, PLAYER_HITBOX_FOOT_OFFSET as foot, positionCollides, roomPlanCollisionForSpace, TILE_SIZE_FIXED as tile, villageBoards, type CollisionMap, type CollisionObstacle, type ContentRegistry, type MapDocumentV3,
} from '../packages/sim/src/index.js';
import { mapObjectCollisionObstacles } from '../packages/sim/src/object-bounds.js';
import { crossing, delveWaypoint } from '../packages/world/src/resident-housing.js';
import { houseDoors } from '../packages/world/src/people-rounds.js';
import { advance, present, residentGround, route, site, type Point, type Site } from '../packages/world/src/resident-route.js';
import { residentRoster } from '../packages/world/src/residents.js';
import { islandCollision, type SourcedObstacle } from './object-bounds-walk.js';

export interface ResidentFault { readonly who: string; readonly way: string; readonly from: string; readonly to: string; readonly because: string }
type Resident = ReturnType<typeof residentRoster>[number];

const place = ({ spaceId, x, y }: Site) => `${spaceId === 0 ? '' : `room ${spaceId}: `}${Math.floor(x / tile)},${Math.floor((y - foot) / tile)}`;
/** Whether there is any way at all: tells a wall from a way that is only too long for the way finder. */
function anyWay(map: CollisionMap, from: Point, to: Point): boolean {
  const seen = new Set<string>([`${from.x}/${from.y}`]), open: Point[] = [from];
  for (let at = 0; at < open.length && at < 60_000; at += 1) {
    const here = open[at]!; if (here.x === to.x && here.y === to.y) return true;
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
      const next = { x: here.x + dx * tile, y: here.y + dy * tile }, key = `${next.x}/${next.y}`;
      if (!seen.has(key) && advance(map, here, next, tile / 16)) { seen.add(key); open.push(next); }
    }
  }
  return false;
}

/** Every leg between the bed and one goal, there or back. */
export function* legs(plan: Resident, from: Site, goal: Site): Generator<[Site, Site]> {
  const home = plan.home!, trail: { trail?: number } = {}; let here = from;
  for (let step = 0; step < 24 && !present(here, goal); step += 1) {
    const inHome = here.spaceId === home.position.spaceId, doorOf = (room: number) => room === home.position.spaceId ? home : home.duty;
    const siteOf = (spaceId: number, tileX: number, tileY: number): Site => ({ spaceId, x: (tileX + 0.5) * tile, y: (tileY + 0.5) * tile + foot });
    if (here.spaceId === goal.spaceId && (here.spaceId !== 0 || !home.ferry || crossing(home.ferry, here, goal) === null)) {
      const next = target(goal, false); yield [here, next]; here = next; continue;
    }
    if (here.spaceId !== 0) {
      const { exit } = (inHome ? home : home.duty)!; yield [here, siteOf(here.spaceId, exit.fromTileX, exit.fromTileY)]; here = siteOf(0, exit.toTileX, exit.toTileY); continue;
    }
    const { enter } = goal.spaceId === 0 ? { enter: null } : doorOf(goal.spaceId)!, last = enter ? siteOf(0, enter.fromTileX, enter.fromTileY) : goal;
    const ferry = home.ferry ? crossing(home.ferry, here, last) : null, next = target(ferry?.from ?? last, ferry === home.ferry?.inbound, ferry !== null);
    yield [here, next]; here = next;
    if (ferry && present(here, ferry.from)) here = ferry.to;
    else if (enter && present(here, last)) here = siteOf(goal.spaceId, enter.toTileX, enter.toTileY);
  }
  function target(end: Site, inbound: boolean, ferry = false): Site {
    return plan.role === 'delve_quartermaster' && here.spaceId === 0 && home.ferry && (inbound || !ferry) ? { ...delveWaypoint(trail, here, end, ferry), spaceId: 0 } : end;
  }
}

export interface WaysWalked { readonly people: number; readonly ways: number; readonly faults: readonly ResidentFault[] }
/** Says why somebody cannot walk from one place to another, or nothing when they can. `sources` names what stands there. */
function wayFinder(registry: ContentRegistry, ground: CollisionMap, sources: readonly SourcedObstacle[], walked?: (at: Point) => void): (from: Site, to: Site) => string {
  const maps = new Map<number, CollisionMap | null>([[0, ground]]), known = new Map<string, string>();
  const mapOf = (space: number) => { if (!maps.has(space)) maps.set(space, hearthLobbyCollision(registry, space) ?? hearthInteriorCollision(registry, space) ?? roomPlanCollisionForSpace(registry, space)); return maps.get(space)!; };
  const standing = (at: Site) => { const { left, right, top, bottom } = playerHitboxBounds(at);
    const names = at.spaceId === 0 ? sources.filter(({ obstacle: o }) => o.left <= right && o.right >= left && o.top <= bottom && o.bottom >= top).map(({ sourceId }) => sourceId) : [];
    return names.length > 0 ? names.join(' and ') : 'something solid'; };
  const found = (map: CollisionMap, from: Site, to: Site): boolean => {
    const way = route(map, from, to); let at: Point = from;
    // A way names its corners only; people go sideways first, then up or down.
    if (walked && from.spaceId === 0) for (const next of way) while (at.x !== next.x || at.y !== next.y) {
      const go = (a: number, b: number) => a + Math.max(-tile, Math.min(tile, b - a)); at = at.x !== next.x ? { x: go(at.x, next.x), y: at.y } : { x: at.x, y: go(at.y, next.y) }; walked(at);
    }
    return way.length > 0;
  };
  return (from, to) => {
    const key = `${place(from)}>${place(to)}`, before = known.get(key); if (before !== undefined) return before;
    const map = mapOf(from.spaceId), why = !map ? 'no such room' : positionCollides(from, map) ? `${standing(from)} stands on the start` : positionCollides(to, map) ? `${standing(to)} stands on the goal`
      : present(from, to) || found(map, from, to) ? '' : anyWay(map, from, to) ? 'there is a way, but the way finder gives up before it finds it' : 'there is no way';
    known.set(key, why); return why;
  };
}

/** Everybody's goals over the open world of one map. */
export function residentFaults(registry: ContentRegistry, ground: CollisionMap, sources: readonly SourcedObstacle[] = [], walked?: (at: Point) => void): WaysWalked {
  const fault = wayFinder(registry, ground, sources, walked), faults: ResidentFault[] = [], roster = residentRoster(registry); let ways = 0;
  for (const plan of roster) {
    if (!plan.home || !plan.sites) { faults.push({ who: plan.role, way: 'home', from: '', to: '', because: 'has no bed or no way out' }); continue; }
    const bed = plan.home.position, goals: [string, Site][] = [['work', plan.post], ...Object.entries(plan.sites).flatMap(([name, sites]) => sites.map((at): [string, Site] => [name, at]))];
    const seen = new Set<string>();
    // A meal or a chair has several places round it. One that can be reached is enough.
    const open = new Map<string, ResidentFault | null>();
    for (const [name, goal] of goals) for (const [way, from, to] of [[`${name}, there`, bed, goal], [`${name}, back`, goal, bed]] as const) {
      ways += 1; let bad: ResidentFault | null = null;
      for (const [a, b] of legs(plan, from, to)) { const because = fault(a, b); if (because) { bad = { who: plan.role, way, from: place(a), to: place(b), because }; break; } }
      if (bad === null) open.set(way, null); else if (!open.has(way)) open.set(way, bad);
    }
    for (const bad of open.values()) if (bad !== null) { const key = `${bad.from}>${bad.to}`; if (!seen.has(key)) { seen.add(key); faults.push(bad); } }
  }
  return { people: roster.length, ways, faults };
}

/**
 * The rounds of the children as `people-rounds.ts` walks them: out of the house to any stop, from each stop to the next, and home from any of them.
 * Nothing may stand on the same tile before their feet either: a child behind a post or the stocks can be reached and is not seen.
 */
export function childFaults(registry: ContentRegistry, ground: CollisionMap, sources: readonly SourcedObstacle[] = [], walked?: (at: Point) => void): WaysWalked {
  const fault = wayFinder(registry, ground, sources, walked), faults: ResidentFault[] = [], children = [...childrenOf(registry).values()], doors = houseDoors(registry); let ways = 0;
  for (const child of children) {
    const door = doors(child.home.spaceId);
    if (door === null) { faults.push({ who: child.id, way: 'home', from: '', to: '', because: 'has no way out of the house' }); continue; }
    for (const { stops } of child.rounds ?? []) for (const [index, { tileX, tileY }] of stops.entries()) {
      const here = site(0, tileX, tileY), next = stops[(index + 1) % stops.length]!, { left, right, bottom } = playerHitboxBounds(here);
      for (const { sourceId, obstacle } of sources) if (obstacle.left <= right && obstacle.right >= left && obstacle.top >= bottom && obstacle.top < (tileY + 1) * tile)
        faults.push({ who: child.id, way: 'stop', from: place(here), to: place(here), because: `${sourceId} stands before them` });
      for (const [way, from, to] of [['out', door.exit.to, here], ['on', here, site(0, next.tileX, next.tileY)], ['home', here, door.enter.from]] as const) {
        ways += 1; const because = fault(from, to); if (because) faults.push({ who: child.id, way, from: place(from), to: place(to), because });
      }
    }
  }
  return { people: children.length, ways, faults };
}

/** Everybody whose round names a house (`spaceId`): out of its door to each stop outdoors and back, and within it from the door to each stop there and back. */
export function lodgerFaults(registry: ContentRegistry, ground: CollisionMap, sources: readonly SourcedObstacle[] = [], walked?: (at: Point) => void): WaysWalked {
  const fault = wayFinder(registry, ground, sources, walked), faults: ResidentFault[] = [], doors = houseDoors(registry); let ways = 0;
  const lodgers = [...registry.npcs.values()].filter(({ rounds = [], retired }) => retired !== true && rounds.some(({ spaceId }) => spaceId !== undefined));
  for (const { id, home, rounds = [] } of lodgers) {
    const placed = rounds.flatMap(({ spaceId = home.spaceId, stops }) => stops.map(({ tileX, tileY }) => site(spaceId, tileX, tileY)));
    for (const house of new Set(placed.map(({ spaceId }) => spaceId).filter(spaceId => spaceId !== 0))) {
      const door = doors(house);
      if (door === null) { faults.push({ who: id, way: 'home', from: '', to: '', because: 'has no way out of the house' }); continue; }
      for (const here of placed) {
        if (here.spaceId !== 0 && here.spaceId !== house) continue;
        const [arrive, leave] = here.spaceId === 0 ? [door.exit.to, door.enter.from] : [door.enter.to, door.exit.from];
        for (const [way, from, to] of [['there', arrive, here], ['back', here, leave]] as const) { ways += 1; const because = fault(from, to); if (because) faults.push({ who: id, way, from: place(from), to: place(to), because }); }
      }
    }
  }
  return { people: lodgers.length, ways, faults };
}

/** The ground for the test: every tile within this many of a way somebody walks or of a gift to a village. All else counts as solid. */
const NEAR = 6;
const SAMPLE = fileURLToPath(new URL('./fixtures/resident-ground.json', import.meta.url));
type Box = readonly [string, number, number, number, number];
/** Terrain and boxes as they were in the map; map objects as rows, so their feet come from object-bounds.json of today. */
interface GroundSample {
  readonly width: number; readonly height: number; readonly planes: number; readonly minimum: number | null; readonly transitions: CollisionMap['terrainTransitions'] | null;
  readonly terrain: string; readonly prefabs: MapDocumentV3['prefabs']; readonly objects: MapDocumentV3['objects']; readonly boxes: readonly Box[]; readonly water: readonly Box[];
}
function cutOut({ document, map, water, sources }: ReturnType<typeof islandCollision>, ways: readonly Point[]): GroundSample {
  const { width, height } = map, cells = width * height, near = new Uint8Array(cells), planes = (map.terrainPlaneBlocked?.length ?? 0) / cells;
  for (const at of ways) {
    const x = Math.floor(at.x / tile), y = Math.floor((at.y - foot) / tile);
    for (let b = Math.max(0, y - NEAR); b <= Math.min(height - 1, y + NEAR); b += 1) near.fill(1, b * width + Math.max(0, x - NEAR), b * width + Math.min(width - 1, x + NEAR) + 1);
  }
  const touches = ({ left, top, right, bottom }: CollisionObstacle) => {
    for (let y = Math.max(0, Math.floor(top / tile)); y <= Math.min(height - 1, Math.floor(bottom / tile)); y += 1) for (let x = Math.max(0, Math.floor(left / tile)); x <= Math.min(width - 1, Math.floor(right / tile)); x += 1) if (near[y * width + x] === 1) return true;
    return false;
  };
  const kept = new Set(sources.filter(({ sourceId, obstacle }) => sourceId.startsWith('object:') && touches(obstacle)).map(({ sourceId }) => sourceId.slice(7)));
  const objects = document.objects.filter(({ id }) => kept.has(id)), used = new Set(objects.map(({ prefabId }) => prefabId));
  const box = (name: string, { left, top, right, bottom }: CollisionObstacle): Box => [name, left, top, right, bottom], kind = (id: string) => id.split(':').slice(0, 2).join(':').replace(/^(landmark|island):.*/, '$1');
  const terrain = Buffer.concat([
    Buffer.from(map.blocked.map((value, index) => near[index] === 1 ? value : 1)), Buffer.from(Int16Array.from(map.elevations ?? new Int16Array(cells), (value, index) => near[index] === 1 ? value : 0).buffer),
    Buffer.from((map.terrainPlaneBlocked ?? new Uint8Array()).map((value, index) => near[index % cells] === 1 ? value : 0)),
  ]);
  return {
    width, height, planes, minimum: map.terrainMinimumElevation ?? null, transitions: map.terrainTransitions ?? null, terrain: gzipSync(terrain, { level: 9 }).toString('base64'),
    prefabs: document.prefabs.filter(({ id }) => used.has(id)), objects: objects.map((object, index) => ({ ...object, id: `${index}` })),
    boxes: sources.filter(({ sourceId, obstacle }) => !sourceId.startsWith('object:') && touches(obstacle)).map(({ sourceId, obstacle }) => box(kind(sourceId), obstacle)), water: (water.obstacles ?? []).filter(touches).map(obstacle => box('water', obstacle)),
  };
}
export function sampleGround(file = SAMPLE): { readonly map: CollisionMap; readonly water: CollisionMap; readonly sources: readonly SourcedObstacle[] } {
  const sample = JSON.parse(readFileSync(file, 'utf8')) as GroundSample, { width, height, planes, minimum, transitions, prefabs, objects } = sample, cells = width * height;
  const bytes = Uint8Array.from(gunzipSync(Buffer.from(sample.terrain, 'base64'))), solid = (boxes: readonly Box[]): SourcedObstacle[] => boxes.map(([sourceId, left, top, right, bottom]) => ({ sourceId, obstacle: { left, top, right, bottom } }));
  const names = new Map(prefabs.map(({ id, placements }) => [id, placements[0]?.assetName ?? id]));
  const sources = [...solid(sample.boxes), ...objects.flatMap(object => mapObjectCollisionObstacles({ prefabs, objects }, object).map(obstacle => ({ sourceId: names.get(object.prefabId)!, obstacle })))];
  const map: CollisionMap = {
    width, height, blocked: bytes.slice(0, cells), elevations: new Int16Array(bytes.slice(cells, cells * 3).buffer), obstacles: sources.map(({ obstacle }) => obstacle),
    ...(planes > 0 ? { terrainPlaneBlocked: bytes.slice(cells * 3) } : {}), ...(minimum === null ? {} : { terrainMinimumElevation: minimum }), ...(transitions === null ? {} : { terrainTransitions: transitions }),
  };
  return { map, water: { ...map, obstacles: solid(sample.water).map(({ obstacle }) => obstacle) }, sources };
}

async function main(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args: [...argv], options: { before: { type: 'string' }, save: { type: 'boolean', default: false } }, allowPositionals: true });
  const look = (file: string) => {
    const island = islandCollision(file), { registry, map, water, sources } = island, walked: Point[] = [];
    // What a village wishes for, and every post box, stands beside the ways, so the ground there belongs to the sample too (village-gifts.test.ts).
    for (const { tileX, tileY } of [...villageBoards(registry).flatMap(({ fields }) => fields.gifts.flatMap(({ things }) => things)), ...mailFields(registry)?.boxes ?? []]) walked.push({ x: (tileX + 0.5) * tile, y: (tileY + 0.5) * tile + foot });
    const ground = residentGround(registry, map, () => water), residents = residentFaults(registry, ground, sources, at => walked.push(at)), children = childFaults(registry, ground, sources, at => walked.push(at)), lodgers = lodgerFaults(registry, ground, sources, at => walked.push(at));
    return { island, walked, people: residents.people, children: children.people, lodgers: lodgers.people, ways: residents.ways + children.ways + lodgers.ways, faults: [...residents.faults, ...children.faults, ...lodgers.faults] };
  };
  const key = ({ who, way, from, to }: ResidentFault) => [who, way, from, to].join('|'), known = new Set<string>();
  if (values.before !== undefined) {
    const file = `${values.before}.ways-map.json`, { mapRow } = JSON.parse(readFileSync(values.before, 'utf8')) as { mapRow: { documentJson: string } };
    writeFileSync(file, mapRow.documentJson, { mode: 0o600 });
    try { for (const fault of look(file).faults) known.add(key(fault)); } finally { rmSync(file); }
  }
  const shut: string[] = [];
  for (const file of positionals) {
    const { island, walked, people, children, lodgers, ways, faults } = look(file), fresh = faults.filter(fault => !known.has(key(fault)));
    console.log(`${file}: ${people} residents, ${children} children and ${lodgers} with a bed in a house, ${ways} ways, ${fresh.length} shut${known.size > 0 ? ` (and ${known.size} before)` : ''}`);
    shut.push(...fresh.map(({ who, way, from, to, because }) => `${who}, ${way}: from ${from} to ${to}: ${because}`));
    if (values.save && faults.length === 0) { writeFileSync(SAMPLE, `${JSON.stringify(cutOut(island, walked))}\n`); console.log(`wrote ${SAMPLE}`); }
  }
  if (shut.length > 0) { console.error(`Error: residents cannot get through: ${shut.join('; ')}`); process.exitCode = 1; }
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
