/**
 * Puts the wild trees, stones and herbs of the main island right on a map that was made without knowing them. The second making of the map of 0.108 got no
 * wild trees from the world (its key had run out), so they still stand inside the new woods, on the hill of the tower and in the new walls.
 *   npx tsx scripts/main-island/wild-trees.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it. Offline.
 * `scripts/willowharbour-village/publish.ts --change wild-trees-right` runs this against a world, with a dry run and an undo.
 *
 * `wild-trees.json` is the difference between the full making of 0.108 with all rows of the world, by the rules of its own steps, and the map that went
 * live: wild trees, stones and branches that go off the map, trees that step aside, and the plants people can stand in, chosen with every tree in its place.
 * Whatever still stands on ground that is closed after that goes by the rule of the woods: common trees, stones and branches go; a herb, a fruit tree or
 * another rock keeps its place, and the wood opens round it. Ore moves by itself. What players own or planted is never touched.
 * Refuses when there is nothing to put right.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRows, buildContentRegistry, isPlantedFruitTreeId, legacySurfaceOreSlot, mapDocumentSemanticHash, parseMapDocumentV3, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3, type MapResourcePlacement } from '../../packages/sim/src/index.js';
import { WOOD_REASON } from '../../packages/studio/src/world-chunks/wood-ground.js';
import { countKinds, type WoodThing } from '../../packages/studio/src/world-chunks/wood-room.js';
import { woodPainter, woodSquares } from '@orchard/engine/map-painting/wood-pictures';
import { groundToClose, readEdges, withCells, woodKinds, woodSets, writeEdges } from '../ground-pictures/forest.js';
import { terrainOf } from '../ground-pictures/paint.js';
import { makeMapChange } from '../map-change-make.js';
import { solidTiles, takenTiles } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';
import type { ArtEntry } from './change.js';
import { inMainIsland, key, MAIN_PLACE } from './ground.js';
import { HIDE_MARK, type Hide, type HidePlant, withHides } from './hides.js';

type Tile = readonly [x: number, y: number];
export interface WildTreeRecord {
  /** Things of the world that go off the map. */ readonly gone: readonly string[];
  /** Trees that step aside: where they first stood, and where they go. */ readonly moved: readonly (readonly [id: string, fromX: number, fromY: number, x: number, y: number])[];
  readonly plants: readonly (readonly [plant: HidePlant, x: number, y: number])[];
}
export const RECORD = JSON.parse(readFileSync(new URL('./wild-trees.json', import.meta.url), 'utf8')) as WildTreeRecord;

/** Trees there are plenty of, and what lies about in a wood. Everything else keeps its place. */
const GOES = /^(?:tree_(?:oak|birch|spruce|pine|palm|acacia)|rock_large|loose_stone|fallen_branch)$/u;
/** A fish pool is water, closed as it should be. */
const POOL = 'fish_pool';
/** How far a herb may lie inside a wood. */
const DEEP = 24;

export interface RightTrees {
  readonly document: MapDocumentV3; readonly gone: readonly WoodThing[]; readonly moved: readonly WoodThing[]; readonly plants: number;
  /** Herbs, and rocks that stay: the wood opens round them. */ readonly kept: readonly WoodThing[]; /** Tiles of the wood that open. */ readonly opened: readonly Tile[]; /** Ore the world moves by itself. */ readonly ore: readonly WoodThing[];
}
const isWood = (map: MapDocumentV3, x: number, y: number): boolean => map.cells[key(x, y)]?.parts?.some(({ slot }) => slot === 'forest') === true;
/** Closed by a wood: its own ground, or a quarter that a trunk at the edge fills. */
const woodCloses = (map: MapDocumentV3, x: number, y: number): boolean => { const cell = map.cells[key(x, y)]; return cell?.collisionReason === WOOD_REASON || isWood(map, x, y) || cell?.parts?.some(({ slot }) => slot === 'solid') === true; };
function openWood(map: MapDocumentV3, tiles: readonly Tile[]): MapDocumentV3 {
  const cells = { ...map.cells };
  for (const [x, y] of tiles) { const { parts = [], collision, collisionReason, ...rest } = cells[key(x, y)] ?? {}, left = parts.filter(({ slot }) => slot !== 'forest' && slot !== 'solid'), ours = collisionReason === WOOD_REASON;
    cells[key(x, y)] = { ...rest, ...(collision === undefined || ours ? {} : { collision }), ...(collisionReason === undefined || ours ? {} : { collisionReason }), ...(left.length > 0 ? { parts: left } : {}) }; }
  return { ...map, cells };
}

export function rightWildTrees(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, art: readonly ArtEntry[], assetRegistryRevision: string, record: WildTreeRecord = RECORD): RightTrees {
  const hidden = new Set(map.generatedSuppressions), placed = new Map((map.resourcePlacements ?? []).map(entry => [entry.id, entry])), solid = solidTiles(map), going = new Set(record.gone), aside = new Map(record.moved.map(entry => [entry[0], entry]));
  const things = (tables.world_resource ?? []).filter(({ id, spaceId = 0 }) => Number(spaceId) === TOPSIDE_SPACE_ID && !isPlantedFruitTreeId(BigInt(String(id)))).map((row): WoodThing => { const id = String(row.id), to = placed.get(id); return { of: 'world', id, kind: String(to?.kind ?? row.kind), tileX: to?.tileX ?? Number(row.tileX), tileY: to?.tileY ?? Number(row.tileY) }; })
    .filter(({ id, tileX, tileY }) => inMainIsland(tileX, tileY) && !hidden.has(`resource-${id}`));
  const ore = things.filter(({ id, kind, tileX, tileY }) => legacySurfaceOreSlot({ id: BigInt(id), kind, spaceId: TOPSIDE_SPACE_ID }, registry) !== null && solid(tileX, tileY)), ores = new Set(ore.map(({ id }) => id));
  // What is not a wild tree keeps its tile, whoever wants to step aside to it.
  const taken = takenTiles({ ...tables, world_resource: [] }), gone: WoodThing[] = [], moved: WoodThing[] = [], kept: WoodThing[] = [];
  const goes = (thing: WoodThing) => { hidden.add(`resource-${thing.id}`); placed.delete(thing.id); gone.push(thing); };
  for (const thing of things) {
    const { id, kind, tileX, tileY } = thing, to = aside.get(id); if (ores.has(id) || kind === POOL) continue;
    if (going.has(id) && GOES.test(kind)) { goes(thing); continue; }
    if (to !== undefined && (to[3] !== tileX || to[4] !== tileY) && GOES.test(kind)) {
      const [, , , x, y] = to, first: MapResourcePlacement | undefined = placed.get(id);
      if (solid(x, y) || woodCloses(map, x, y) || taken.has(key(x, y))) { goes(thing); continue; }
      placed.set(id, { ...first, id, originTileX: first?.originTileX ?? tileX, originTileY: first?.originTileY ?? tileY, tileX: x, tileY: y }); moved.push({ ...thing, tileX: x, tileY: y }); continue;
    }
    if (woodCloses(map, tileX, tileY)) { if (GOES.test(kind)) goes(thing); else kept.push(thing); }
  }

  // Round a herb the wood opens as it would have been planted: a tile on every side, and a way out to where people walk.
  const opened = new Map<string, Tile>(), open = (x: number, y: number) => { if (woodCloses(map, x, y)) opened.set(key(x, y), [x, y]); };
  for (const { kind, tileX, tileY } of kept) {
    const from = new Map<string, Tile | null>([[key(tileX, tileY), null]]), queue: Tile[] = [[tileX, tileY]]; let out: Tile | null = null;
    for (const [x, y] of queue) {
      if (!solid(x, y) && !woodCloses(map, x, y)) { out = [x, y]; break; }
      for (const [a, b] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) { const next: Tile = [x + a, y + b]; if (from.has(key(...next)) || Math.max(Math.abs(next[0] - tileX), Math.abs(next[1] - tileY)) > DEEP || solid(...next) && !woodCloses(map, ...next)) continue; from.set(key(...next), [x, y]); queue.push(next); }
    }
    if (out === null) throw new Error(`no way out of the wood for ${kind} at ${tileX},${tileY}`);
    for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) open(tileX + a, tileY + b);
    for (let at: Tile | null = out; at !== null; at = from.get(key(...at)) ?? null) open(...at);
  }

  const bare = openWood({ ...map, objects: map.objects.filter(({ id }) => !id.startsWith(HIDE_MARK)) }, [...opened.values()]), stands = new Set([...takenTiles({ ...tables, world_resource: [] }), ...moved.map(({ tileX, tileY }) => key(tileX, tileY))]);
  const plants = record.plants.map(([plant, tileX, tileY]): Hide => ({ plant, tileX, tileY })).filter(({ tileX, tileY }) => [0, -1].every(b => !solid(tileX, tileY + b) && !woodCloses(map, tileX, tileY + b) && !stands.has(key(tileX, tileY + b))));
  const document = withHides({ ...bare, generatedSuppressions: [...hidden].sort(), resourcePlacements: [...placed.values()].sort((a, b) => a.id < b.id ? -1 : 1) }, plants, art, assetRegistryRevision);
  return { document, gone, moved, plants: plants.length, kept, opened: [...opened.values()], ore };
}

/** The ground beside the tiles that opened, closed as the painter paints the trunks now. `directory` keeps what the painter said. */
async function closeAround(map: MapDocumentV3, contentRows: readonly ContentDefinitionRow[] | null, directory: string, opened: readonly Tile[]): Promise<MapDocumentV3> {
  if (opened.length === 0) return map;
  const near = new Set(opened.flatMap(([x, y]) => [-1, 0, 1].flatMap(b => [-1, 0, 1].map(a => `${Math.floor(x / 16) + a},${Math.floor(y / 16) + b}`)))), here = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }) => near.has(`${squareX},${squareY}`);
  const terrain = terrainOf(map, contentRows === null ? null : [...contentRows]), squares = woodSquares(terrain), edges = { ...readEdges(directory) }, missing = squares.filter(square => here(square) && edges[square.key] === undefined);
  if (missing.length > 0) { const { square: paint } = woodPainter(await woodSets(woodKinds(terrain))); for (const square of missing) edges[square.key] = paint(square)?.edges ?? []; writeEdges(directory, edges); }
  return withCells(map, groundToClose(map.cells, terrain, squares, edges, here));
}

export async function main(words: readonly string[]): Promise<void> {
  const directory = resolve(words[0] ?? ''), at = words.indexOf('--rows'); if (at < 0 || words[at + 1] === undefined) throw new Error('--rows is missing');
  const { contentRows, mapRow } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null; mapRow: { documentJson: string } }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const { tables } = JSON.parse(readFileSync(resolve(words[at + 1]!), 'utf8')) as { tables: RowTables }, landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID);
  if ((tables.world_resource ?? []).length === 0) throw new Error('the rows of the day know no wild tree: read them again with a fresh key');
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] };
  const base = parseMapDocumentV3(mapRow.documentJson, landmarks), right = rightWildTrees(base, tables, registry, art.assets, art.revision), target = await closeAround(parseMapDocumentV3(JSON.stringify(right.document), landmarks), contentRows, directory, right.opened);
  if (mapDocumentSemanticHash(parseMapDocumentV3(JSON.stringify(target), landmarks)) === mapDocumentSemanticHash(base)) throw new Error('every wild tree stands right already: there is nothing to do');
  const xs = right.opened.map(([x]) => x), ys = right.opened.map(([, y]) => y), { minX, minY, maxX, maxY } = MAIN_PLACE;
  makeMapChange(words, { island: MAIN_PLACE, survey: right.opened.length === 0 ? { minX, minY, maxX, maxY } : { minX: Math.min(...xs) - 8, minY: Math.min(...ys) - 8, maxX: Math.max(...xs) + 8, maxY: Math.max(...ys) + 8 }, change: () => target,
    reaches: right.kept.map(({ tileX, tileY }) => [tileX, tileY]),
    says: () => [`the wild trees put right: ${countKinds(right.gone) || 'nothing'} go off the map, ${right.moved.length} trees step aside, ${right.plants} plants to stand in`,
      `the wood opens ${right.opened.length} tiles round ${countKinds(right.kept) || 'nothing'}; ore that the world moves by itself: ${countKinds(right.ore) || 'none'}`].join('\n') });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
