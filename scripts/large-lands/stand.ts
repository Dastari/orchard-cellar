/**
 * Puts on a draft what stands on it: the pieces of the crossings, the giants in the bends, trees, rocks, plants and large single pieces. The ground stays as it was
 * drafted, but for the boards that a bridge replaces. Hubs, places and everything in `--keep` stay free, and no way may be shut: the program proves it and ends with 3 if one is.
 *   npx tsx scripts/large-lands/stand.ts <zones.json> <directory of a draft> <out directory> [--hubs hubs.json] [--keep tiles.json]
 * `tiles.json` is a plain list of [x, y] of the land. Out come map.json and draft.json, as `make.ts` writes them, for `chunks.ts` and `picture.ts`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { authoredMapObstacles, bootstrapContentRegistry, collisionMapForCompiledMapDocument, compileMapDocument, parseMapDocumentV3, serializeMapDocumentV3, terrainDocumentForMapV3, TILE_SIZE_FIXED, type MapDocumentV3, type MapObjectInstance } from '@orchard/sim';
import { bridgePrefab, bridgePrefabId } from '@orchard/sim/bridge-prefabs';
import { northObjects } from '@orchard/sim/north-prefabs';
import { stableAssetId } from '../../packages/tools/src/assets/asset-id.js';
import { createTileWalker } from '../../packages/sim/src/map-change.js';
import { QUAY, QUAY_PEOPLE, northQuay } from './north-quay.js';
import { shorePlaces, settlements, thresholds } from './shore-places.js';
import { shorePeople } from './shore-rounds.js';
import { sightsAt } from './sights.js';
import { workAtCrossings } from './crossings.js';
import { readPlan, wildOfZones, type Box } from './plan.js';
import { rowsInBends, wildOnLand, type WildKeep } from './wild.js';


/** Tiles one gets to on foot from `start`, with everything that stands on the map in the way. */
export function walkedWithThings(document: MapDocumentV3, registry: ReturnType<typeof bootstrapContentRegistry>, start: readonly [number, number]): { readonly bare: Uint8Array; readonly full: Uint8Array } {
  const { width, height } = document, walker = createTileWalker(collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(document)))), shut = new Uint8Array(width * height), tile = TILE_SIZE_FIXED, room = tile / 4;
  // A tile is shut when something stands in its middle, where a person walks.
  for (const { obstacle: { left, top, right, bottom } } of authoredMapObstacles(document, 'ground', registry)) for (let y = Math.max(0, Math.floor(top / tile)); y <= Math.min(height - 1, Math.floor(bottom / tile)); y += 1) for (let x = Math.max(0, Math.floor(left / tile)); x <= Math.min(width - 1, Math.floor(right / tile)); x += 1) if (left < (x + 1) * tile - room && right > x * tile + room && top < (y + 1) * tile - room && bottom > y * tile + room) shut[y * width + x] = 1;
  const flood = (closed: Uint8Array | null): Uint8Array => {
    const seen = new Uint8Array(width * height), queue = [start[1] * width + start[0]]; seen[queue[0]!] = 1;
    for (const index of queue) { const x = index % width, y = (index - x) / width; for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next = index + dy * width + dx; if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height || seen[next] === 1 || closed?.[next] === 1 || !walker.walk(x, y, dx, dy)) continue; seen[next] = 1; queue.push(next); } }
    return seen;
  };
  return { bare: flood(null), full: flood(shut) };
}

if (process.argv[1]?.endsWith('stand.ts') === true) {
  const option = (name: string): string | undefined => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
  const [planFile, from, outArg] = process.argv.slice(2), plan = readPlan(planFile!), out = resolve(outArg!), registry = bootstrapContentRegistry(); mkdirSync(out, { recursive: true });
  const draft = JSON.parse(readFileSync(join(from!, 'draft.json'), 'utf8')) as { zones: string[]; box: Box; crossings: Record<string, number[]> }, { box } = draft, bare = parseMapDocumentV3(readFileSync(join(from!, 'map.json'), 'utf8')), { width, height } = bare;
  const { revision } = JSON.parse(readFileSync('packages/assets/generated/asset-registry.json', 'utf8')) as { revision: string }, picture = (asset: string) => ({ assetId: stableAssetId(asset), revision });

  const work = workAtCrossings(bare, box, draft.crossings), cells = { ...bare.cells, ...work.cells };
  const steinseng = process.argv.includes('--steinseng');
  if (steinseng && (box.left !== 0 || box.top !== 0 || !draft.zones.includes('zone:south_shore'))) throw new Error('The shore needs the whole land');
  const yards = steinseng ? [...northQuay(cells), ...shorePlaces(cells)] : [];
  const ground: MapDocumentV3 = { ...bare, cells };
  const land = wildOfZones(plan, draft.zones, box);
  const local = (x: number, y: number, radius: number): WildKeep => ({ tileX: Math.round(x) - box.left, tileY: Math.round(y) - box.top, radius });
  interface HubZone { readonly zone: string; readonly hubs: readonly { readonly at: readonly [number, number]; readonly radius: number }[]; readonly areas: readonly { readonly id: string; readonly at: readonly [number, number] }[] }
  const hubZones = option('hubs') === undefined ? [] : (JSON.parse(readFileSync(option('hubs')!, 'utf8')) as { zones: readonly HubZone[] }).zones, tiles = option('keep') === undefined ? [] : JSON.parse(readFileSync(option('keep')!, 'utf8')) as readonly (readonly [number, number])[];
  const feetFile = JSON.parse(readFileSync('packages/assets/content/object-bounds.json', 'utf8')) as { objects: Record<string, { feet?: [number, number, number, number][] }> }, feet = (asset: string) => feetFile.objects[asset]?.feet ?? [];
  const inside = ({ tileX, tileY }: WildKeep): boolean => tileX > -20 && tileY > -20 && tileX < width + 20 && tileY < height + 20;
  const areas = hubZones.filter(({ zone }) => draft.zones.includes(zone)).flatMap((zone) => zone.areas.map(({ id, at: [x, y] }) => { const { tileX, tileY } = local(x, y, 0); return { id, tileX, tileY }; }));
  // The Tall Wood's great tree reaches 25 tiles from its feet. With ten
  // more tiles of projection the client cannot frame it in a 32-tile margin.
  const sites = steinseng ? areas.filter(area => area.id !== 'area:tw_span') : areas;
  const sights = sightsAt(ground, sites, tiles.map(([x, y]) => local(x, y, 0)), feet);
  /** Tiles a piece takes each way, from its feet. */
  const reachOf = (asset: string): number => Math.max(2.4, ...feet(asset).map(([l, , r]) => Math.max(-l, r) / 16 + 1.6));
  const keep = [...(steinseng ? [QUAY, ...Object.values(settlements).map(([tileX, tileY, radius]) => ({ tileX, tileY, radius: radius + 3 }))] : []), ...hubZones.flatMap(({ hubs, areas }) => [...hubs.map(({ at: [x, y], radius }) => local(x, y, radius + 4)), ...areas.map(({ at: [x, y] }) => local(x, y, 6.5))]), ...plan.places.map(({ at: [x, y] }) => local(x, y, 5)), ...tiles.map(([x, y]) => local(x, y, 2.6)),
    ...work.pieces.filter(({ layer }) => layer === 'objects').map(({ tileX, tileY, asset }) => local(tileX, tileY, asset.endsWith('root_cave') || asset.endsWith('toll_arch') ? 6 : 3)),
    ...sights.pieces.map(({ piece: { tileX, tileY, asset } }): WildKeep => ({ tileX, tileY, radius: reachOf(asset) }))].filter(inside);
  const rows = rowsInBends(ground), wild = wildOnLand(ground, (x, y) => land[y * width + x] ?? null, keep, [...work.pieces.filter(({ layer }) => layer === 'objects').map(({ tileX, tileY }) => ({ tileX: tileX - box.left, tileY: tileY - box.top })), ...sights.pieces.map(({ piece }) => piece)]);

  // Everything becomes an object; a piece takes the height of its tile.
  const known = new Map(ground.prefabs.map((prefab) => [prefab.id, prefab.revision])), prefabs = [...ground.prefabs], objects: MapObjectInstance[] = [...ground.objects], levels = new Map<number, { piece: (typeof wild)[number]['piece'] }[]>();
  const height_ = (x: number, y: number): number => ground.cells[`${x},${y}`]?.elevation ?? 0;
  for (const piece of [...yards, ...work.pieces].map((one) => ({ ...one, tileX: one.tileX - box.left, tileY: one.tileY - box.top }))) { const at = height_(piece.tileX, piece.tileY); levels.set(at, [...levels.get(at) ?? [], { piece }]); }
  for (const { piece, elevation } of [...sights.pieces, ...rows, ...wild]) { const own = levels.get(elevation); if (own === undefined) levels.set(elevation, [{ piece }]); else own.push({ piece }); }
  for (const [elevation, own] of [...levels].sort(([a], [b]) => a - b)) { const made = northObjects(own.map(({ piece }) => piece), elevation, known, picture, `l${elevation}`); for (const prefab of made.prefabs) { prefabs.push(prefab); known.set(prefab.id, prefab.revision); } objects.push(...made.objects); }
  work.bridges.forEach((piece, index) => {
    const id = bridgePrefabId(piece); if (!known.has(id)) { const prefab = bridgePrefab(piece, picture); prefabs.push(prefab); known.set(id, prefab.revision); }
    const tileX = piece.tileX - box.left, tileY = piece.tileY - box.top; objects.push({ id: `bridge-land-${String(index).padStart(3, '0')}`, prefabId: id, prefabRevision: known.get(id)!, tileX, tileY, elevation: Math.min(height_(tileX, tileY), ...work.bridges.filter((one) => Math.hypot(one.tileX - piece.tileX, one.tileY - piece.tileY) < 40).map((one) => height_(one.tileX - box.left, one.tileY - box.top))), layer: piece.layer, quarterTurns: 0, flipX: false, enabled: true });
  });
  const document: MapDocumentV3 = { ...ground, prefabs, objects }; const text = serializeMapDocumentV3(document); parseMapDocumentV3(text); writeFileSync(join(out, 'map.json'), text); writeFileSync(join(out, 'draft.json'), readFileSync(join(from!, 'draft.json')));

  // Nothing that was reached may be lost, but for the ground the things themselves stand on and small pockets behind them.
  const first = plan.places.find(({ zone }) => draft.zones.includes(zone))!, begin = local(first.at[0], first.at[1], 0), { bare: before, full: after } = walkedWithThings(document, registry, [begin.tileX, begin.tileY]), faults: string[] = [];
  const near = (x: number, y: number, far: number): boolean => { for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) if (after[(y + dy) * width + x + dx] === 1) return true; return false; };
  if (steinseng) {
    for (const person of shorePeople) for (const { stops, spaceId } of person.rounds) for (const { tileX, tileY } of spaceId ? [person.home] : stops) {
      if (!near(tileX, tileY, 0)) faults.push(`${person.id} cannot reach ${tileX},${tileY}`);
    }
    for (const [x, y] of thresholds) if (!near(x, y, 0)) faults.push(`Shore door ${x},${y} is unreachable`);
    for (const [id, [x, y]] of Object.entries(QUAY_PEOPLE)) if (!near(x, y, 0)) faults.push(`${id} cannot reach the road`);
    for (const dx of [-3, 7]) if (!near(QUAY.tileX + dx, QUAY.tileY + 11, 0)) faults.push(`Pier at ${QUAY.tileX + dx} is cut off`);
  }
  for (const { id, zone, at: [x, y] } of plan.places) if (draft.zones.includes(zone) && !near(Math.round(x) - box.left, Math.round(y) - box.top, 2)) faults.push(`${id} is not reached any more`);
  for (const { tileX, tileY } of tiles.map(([x, y]) => local(x, y, 0))) if (tileX >= 0 && tileY >= 0 && tileX < width && tileY < height && before[tileY * width + tileX] === 1 && !near(tileX, tileY, 1)) faults.push(`nobody gets to ${tileX + box.left},${tileY + box.top} any more`);
  for (const [id, own] of Object.entries(draft.crossings)) if (!own.some((index) => after[index] === 1)) faults.push(`${id} is shut`);
  let lost = 0, open = 0; for (let index = 0; index < before.length; index += 1) if (before[index] === 1) { open += 1; if (after[index] !== 1) lost += 1; const cell = ground.cells[`${index % width},${Math.floor(index / width)}`]; if (after[index] !== 1 && cell?.parts?.some(({ slot }) => slot.startsWith('path:')) === true && !work.pieces.some(({ tileX, tileY, solid }) => solid && Math.hypot(tileX - box.left - index % width, tileY - box.top - Math.floor(index / width)) < 3)) faults.push(`the way at ${index % width + box.left},${Math.floor(index / width) + box.top} is shut${objects.filter((one) => one.layer !== 'ground' && Math.hypot(one.tileX - index % width, one.tileY - Math.floor(index / width)) < 3.2).map((one) => ` ${one.prefabId}`).join()}`); }
  const count = new Map<string, number>(); for (const { piece: { asset } } of wild) { const name = asset.replace('prop_north_', ''); count.set(name, (count.get(name) ?? 0) + 1); }
  console.log(JSON.stringify({ objects: objects.length, prefabs: prefabs.length, rows: rows.length, wild: wild.length, crossings: work.pieces.length, bridge: work.bridges.length, open, taken: lost, sights: sights.pieces.length, left: [...work.left, ...sights.left], things: Object.fromEntries([...count].sort((a, b) => b[1] - a[1])) }));
  for (const fault of faults.slice(0, 20)) console.log(`FAULT ${fault}`); if (faults.length > 20) console.log(`… and ${faults.length - 20} more`); process.exitCode = faults.length > 0 ? 3 : 0;
}
