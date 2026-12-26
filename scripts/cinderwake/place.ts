/**
 * Works out the Founders' gate, the ash shore, the timber dock, the ways and the burnt forest on the map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/cinderwake/place.ts <directory with live-state.json> --rows rows.json --place gate,shore,harbour,path,forest,shores,stacks,ashguard [--map map.json] [--art asset-registry.json] [--draft] [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it.
 * Refuses when the ground rules refuse the map or its undo, when the ground gets a fault, when anything of a player or of the world would be buried or cut
 * off, when a goal of the place cannot be reached, when the map reaches further than publishing allows, when a new pocket appears that nobody can get into, and when a fight
 * stands on ground of another height than the live content says, or its guard is away from home while that ground changes (`--draft` only tells of these). `--draft` works before the pictures are in the game; such a map cannot be published.
 * The ground below the forest is closed as its painter paints the trunks; what the painter said is kept in <directory>/forest-edges.json, so a second run is quick.
 * A map with a forest needs its pictures at once (`scripts/ground-pictures/paint.ts --map candidate-map.json`): without them its trees are walls that nobody sees.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, createMapDocumentDelta, liveMapHeadSource, mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { assertMapRecordsReach } from '../../packages/studio/src/world-chunks/materialize.js';
import { islandDoorTiles, wayBackFrom } from '../map-change-make.js';
import { boatLine, boatsUnderMapChange } from '../map-change-room.js';
import { groundToClose, readEdges, withCells, woodKinds, woodSets, writeEdges } from '../ground-pictures/forest.js';
import { terrainOf } from '../ground-pictures/paint.js';
import { woodPainter, woodSquares } from '@orchard/engine/map-painting/wood-pictures';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { ASHGUARD_GOALS, buildAshguard } from './ashguard.js';
import { inIsland, ISLAND, readCinderGround, type Tile } from './ground.js';
import { buildHarbour } from './harbour.js';
import type { ArtEntry } from './mend.js';
import { guardsAway, misplacedFights, newPockets, onFoot, onFootFromBoatShores } from './on-foot.js';
import { buildPath } from './path.js';
import { ashShore, buildPlace, type CinderPlace, foundersGate } from './places.js';
import { buildShores, SHORE_GOALS } from './shores.js';
import { buildStacks } from './stacks.js';
import { cliffSheet, surveyCinderwake } from './survey.js';
import { growWood, KIND, woodGoals } from './woods.js';

const words = process.argv.slice(2), directory = resolve(words[0] ?? ''), option = (name: string) => { const at = words.indexOf(name); return at < 0 ? undefined : words[at + 1]; }, need = (name: string) => { const value = option(name); if (value === undefined) throw new Error(`${name} is missing`); return value; };
const json = <T>(file: string | URL): T => JSON.parse(readFileSync(file, 'utf8')) as T, draft = words.includes('--draft');
const state = json<{ mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] }>(join(directory, 'live-state.json')), { tables } = json<{ tables: RowTables }>(resolve(need('--rows')));
const { registry, report } = buildContentRegistry(state.contentRows); if (!report.valid) throw new Error('the live content is not valid');
const art = json<{ revision: string; assets: ArtEntry[] }>(option('--art') ?? new URL('../../packages/assets/generated/asset-registry.json', import.meta.url));
const artOf = (piece: string): ArtEntry => { const name = `prop_cinder_${piece}`, known = art.assets.find(one => one.name === name); if (known !== undefined) return known; if (draft) return { assetId: art.assets[0]!.assetId, name }; throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); };
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(option('--map') === undefined ? state.mapRow.documentJson : readFileSync(resolve(option('--map')!), 'utf8'), landmarks);
const landing = [ISLAND.arrival.tileX, ISLAND.arrival.tileY] as const, WALKERS: ReadonlySet<string> = new Set(['player_position', 'world_npc']);
interface Built { readonly label: string; readonly document: MapDocumentV3; readonly cells: number; readonly things: number; readonly dropped: readonly string[]; readonly goals: CinderPlace['goals'] }
const raise = (map: MapDocumentV3, place: CinderPlace): Built => ({ ...buildPlace(map, place, artOf, art.assets, art.revision), label: place.label, goals: place.goals });
/** The cells that are not closed as the painter paints the trunks of the island's forest. */
async function openGround(map: MapDocumentV3): Promise<ReturnType<typeof groundToClose>> {
  const here = ({ squareX, squareY }: { readonly squareX: number; readonly squareY: number }) => squareX * 16 + 16 > ISLAND.minX && squareX * 16 <= ISLAND.maxX && squareY * 16 + 16 > ISLAND.minY - 16 && squareY * 16 <= ISLAND.maxY;
  const terrain = terrainOf(map, state.contentRows), squares = woodSquares(terrain), edges = { ...readEdges(directory) }, missing = squares.filter(square => here(square) && edges[square.key] === undefined);
  if (missing.length > 0) { const { square: paint } = woodPainter(await woodSets(woodKinds(terrain))); for (const square of missing) edges[square.key] = paint(square)?.edges ?? []; writeEdges(directory, edges); }
  return groundToClose(map.cells, terrain, squares, edges, here);
}
/** The forest keeps away from what stands in the world today; who only walks past does not count. */
async function forest(map: MapDocumentV3): Promise<Built> {
  const rows = rowsUnderMapChange(base, base, tables, ISLAND, landing).rows.filter(({ table }) => !WALKERS.has(table)), at = (wild: boolean) => rows.filter(({ table }) => (table === 'world_resource') === wild).map(({ tileX, tileY }): Tile => [tileX, tileY]);
  const grown = await growWood(map, { camps: [...registry.encounters.values()].filter(({ tileX, tileY }) => inIsland(tileX, tileY)), sites: at(true), rows: at(false) }, async planted => withCells(planted, await openGround(planted)));
  return { label: 'the burnt forest', document: grown.document, cells: grown.trees.size + grown.under.size + grown.behind.size, things: 0, dropped: grown.dropped, goals: woodGoals(grown) };
}
/** The charred timber dock. Everybody still gets on board and to the chest, up the road and to every corner of the quay. */
const harbour = (map: MapDocumentV3): Built => ({ ...buildHarbour(map, artOf, art.revision), label: 'the charred timber dock', goals: [{ at: [ISLAND.arrival.tileX, ISLAND.arrival.tileY], what: 'the landing' }, { at: [644, 207], what: 'the ferry' }, { at: [650, 204], what: 'the supply chest' }, { at: [648, 215], what: 'the stair into the water' }, { at: [657, 210], what: 'the timber deck in the cove' }, { at: [660, 204], what: 'the road' }, { at: [652, 199], what: 'the stairs' }] });
/** The trodden track and the old road in place of the bright paving. They lay nothing on the quay, neither the old one nor the new. */
const path = (map: MapDocumentV3): Built => ({ ...buildPath(map), label: 'the ways of basalt and ash', things: 0 });
/** Two flat shores of black sand at the height of the water. */
const shores = (map: MapDocumentV3): Built => ({ ...buildShores(map, artOf, art.assets, art.revision), label: 'the black sand shores', goals: SHORE_GOALS });
/** Grey basalt sea stacks in place of the old brown skerries and their blue surf rings. */
const stacks = (map: MapDocumentV3): Built => { const built = buildStacks(map, artOf, art.revision); return { label: 'the basalt sea stacks', document: built.document, cells: built.cells, things: built.replaced, dropped: built.dropped, goals: [] }; };
/** The hall of the Ashguard with its yard and ring, and the safe ground up to the upper gate. */
const ashguard = (map: MapDocumentV3): Built => ({ ...buildAshguard(map, tables, registry, name => { const known = art.assets.find(one => one.name === name); if (known === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return known; }, art.revision), label: 'the Ashguard hall', goals: ASHGUARD_GOALS });
const PLACES: Readonly<Record<string, (map: MapDocumentV3) => Built | Promise<Built>>> = { gate: map => raise(map, foundersGate()), shore: map => raise(map, ashShore()), harbour, path, forest, shores, stacks, ashguard }, names = need('--place').split(',');
let document = base; const built: Built[] = []; for (const name of names) { const make = PLACES[name]; if (make === undefined) throw new Error(`unknown place ${name}`); const next = await make(document); document = next.document; built.push(next); }
const target = parseMapDocumentV3(JSON.stringify(document), landmarks), back = wayBackFrom(target, base, islandDoorTiles(registry.spaces), tables), wrong: string[] = [];
if (names.includes('forest')) { const open = await openGround(target); if (open.size > 0) wrong.push(`${open.size} tiles are not closed as the ${KIND} forest is painted, such as ${[...open.keys()].slice(0, 8).join('; ')}`); }
for (const [from, to, what] of [[base, target, 'map'], [target, back, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) wrong.push(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 300)}`); }

const across = ISLAND.maxX - ISLAND.minX + 1, every = Array.from({ length: across * (ISLAND.maxY - ISLAND.minY + 1) }, (_, i) => ({ id: `ground-${i}`, tileX: ISLAND.minX + i % across, tileY: ISLAND.minY + Math.floor(i / across) }));
const all = rowsUnderMapChange(base, target, { ...tables, world_chest: [...tables.world_chest ?? [], ...every] }, ISLAND, landing).rows, isGround = (row: { key: string }) => row.key.startsWith('ground-');
const after = onFoot(target), boatReached = onFootFromBoatShores(target).reached;
const cut = all.filter(row => isGround(row) && row.fate === 'cut-off' && after.stand(row.tileX, row.tileY) && !boatReached.has(`${row.tileX},${row.tileY}`)); if (cut.length > 0) wrong.push(`${cut.length} tiles can no longer be reached, such as ${cut.slice(0, 40).map(row => `${row.tileX},${row.tileY}`).join('; ')}`);
const lost = all.filter(row => !isGround(row) && row.fate !== 'stays' && !(words.includes('--walkers-later') && WALKERS.has(row.table))); if (lost.length > 0) wrong.push(`${lost.length} rows of the world need a decision first: ${lost.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
// A fight belongs to one height. The content that is live has to fit the new ground already: content first, then the map.
const ground = readCinderGround(target), fights = misplacedFights(registry.encounters.values(), (x, y) => ground.level(x, y)); if (fights.length > 0) (draft ? console.log : (line: string) => wrong.push(line))(`publish the content first, ${fights.join('; ')}`);
const old = readCinderGround(base), raised = [...registry.encounters.values()].filter(({ tileX, tileY }) => inIsland(tileX, tileY) && old.level(tileX, tileY) !== ground.level(tileX, tileY)), away = guardsAway(raised, tables.world_npc ?? []); if (away.length > 0) (draft ? console.log : (line: string) => wrong.push(line))(`wait until the guards are at home: ${away.join('; ')}`);
// The same check as in publishing: nothing may reach further than the ground a player has loaded. High ground costs reach too.
try { const revision = Number(state.mapRow.revision) + 1; assertMapRecordsReach({ mapId: target.id, revision, ...liveMapHeadSource(target, revision) }, registry); } catch (error) { (draft ? console.log : (line: string) => wrong.push(line))(String(error)); }
const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) wrong.push(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
const pockets = newPockets(onFoot(base), after, boatReached); if (pockets.length > 0) wrong.push(`${pockets.length} tiles are pockets nobody can get into, such as ${pockets.slice(0, 40).join('; ')}`);
for (const { goals } of built) for (const { at, what } of goals) if (!after.reached.has(at.join())) wrong.push(`nobody gets to ${what} (${at.join()})`);
const faults = [...surveyCinderwake(target, cliffSheet()), ...surveyMapDocument(target, ISLAND)]; if (faults.length > 0) wrong.push(`the ground would have ${faults.length} faults: ${faults.slice(0, 12).map(({ kind, detail, tiles }) => `${kind} (${detail}) at ${tiles[0]!.join()}`).join('; ')}`);
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) wrong.push('the change does not lead to the same map');
console.log(`map ${mapDocumentSemanticHash(base)} + ${built.map(({ label }) => label).join(' + ')} -> ${mapDocumentSemanticHash(target)}\n${built.map(({ label, cells, things, dropped, goals }) => `${label}: ${cells} tiles change, ${things} things are placed, ${dropped.length} old things go, ${goals.length} goals`).join('\n')}\n${after.reached.size} tiles can be reached; ${all.length - every.length} rows of the world stand on the island`);
if (wrong.length > 0) { console.error(wrong.join('\n')); process.exitCode = 1; } else for (const [name, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', back]] as const) writeFileSync(join(directory, name), JSON.stringify(value));
