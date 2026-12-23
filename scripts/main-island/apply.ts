/**
 * Mends the old terrain of the main island in the live map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/apply.ts <directory with live-state.json> --rows rows.json [--oases] [--walkers-later]
 * With `--oases` it gives the two oases their shores instead, on the map that is live by then.
 * Writes candidate-map.json, candidate-delta.json, moved-trees.json and way-back-map.json (what an undo publishes) beside it, and prints the terrain survey before and after.
 * `scripts/willowharbour-village/publish.ts --change main-island` (or `oases`) runs this against a world, with a dry run and an undo.
 * Refuses when the ground rules refuse the map, when anything of a player or of the world would be buried or cut off (only wild
 * trees move, by the map itself), and when a place people walk to today can no longer be reached.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, createMapDocumentDelta, lodestoneArrival, lodestoneNetwork, mapDocumentSemanticHash, parseMapDocumentV3, runtimeHearthFerryNetwork, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type TerrainFault } from '../../packages/sim/src/index.js';
import { boatLine, boatsUnderMapChange } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { changeMainIsland, changeOases, FALL_ART, solidTiles, wayBack } from './change.js';
import { inMainIsland, MAIN_ISLAND } from './ground.js';

const words = process.argv.slice(2), directory = resolve(words[0] ?? ''), rowsAt = words.indexOf('--rows'), oases = words.includes('--oases');
if (rowsAt < 0) throw new Error('--rows is missing: this change has to know what stands on the island');
const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] };
const { tables } = JSON.parse(readFileSync(resolve(words[rowsAt + 1] ?? ''), 'utf8')) as { tables: RowTables };
const { registry, report } = buildContentRegistry([...state.contentRows]); if (!report.valid) throw new Error('the live content is not valid');
const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: { assetId: number; name: string }[] };
const fall = art.assets.find(({ name }) => name === FALL_ART); if (fall === undefined) throw new Error('run `npm run assets:build` first: the art of the waterfall is missing');
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks);
// The travel stones and the ferry with the ground around them; the first stone is where everybody arrives.
const stones = (lodestoneNetwork(registry)?.stones ?? []).filter(({ tileX, tileY }) => inMainIsland(tileX, tileY)), ferries = (runtimeHearthFerryNetwork(registry)?.destinations ?? []).flatMap(({ threshold, arrival }) => [threshold, arrival]);
const tiles = [...stones, ...ferries].filter(({ tileX, tileY }) => inMainIsland(tileX, tileY)).flatMap(({ tileX, tileY }) => [-1, 0, 1].flatMap(dx => [-1, 0, 1, 2, 3].map(dy => [tileX + dx, tileY + dy] as const)));
const areas = landmarks.map(({ bounds }) => ({ minX: bounds.minimumTileX, minY: bounds.minimumTileY, maxX: bounds.maximumTileX, maxY: bounds.maximumTileY }));
if (stones.length === 0) throw new Error('the world has no travel stone on the main island');
const start = lodestoneArrival(stones[0]!);
const { document, plan, moved, rocks, faultsBefore, faultsAfter } = oases ? changeOases(base, tables, { tiles, areas }) : changeMainIsland(base, tables, { tiles, areas }, fall, art.revision), target = parseMapDocumentV3(JSON.stringify(document), landmarks);
const refusal = terrainPlacementRefusal(base, target); if (refusal !== null && refusal !== undefined) throw new Error(`the ground rules refuse the map: ${JSON.stringify(refusal).slice(0, 300)}`);
const back = parseMapDocumentV3(JSON.stringify(oases ? base : wayBack(base, tables)), landmarks), noWayBack = terrainPlacementRefusal(target, back); if (noWayBack !== null) throw new Error(`the ground rules would refuse the undo: ${JSON.stringify(noWayBack).slice(0, 300)}`);
const every = Array.from({ length: (MAIN_ISLAND.maxX - MAIN_ISLAND.minX + 1) * (MAIN_ISLAND.maxY - MAIN_ISLAND.minY + 1) }, (_, i) => ({ id: `ground-${i}`, tileX: MAIN_ISLAND.minX + i % (MAIN_ISLAND.maxX - MAIN_ISLAND.minX + 1), tileY: MAIN_ISLAND.minY + Math.floor(i / (MAIN_ISLAND.maxX - MAIN_ISLAND.minX + 1)) }));
const all = rowsUnderMapChange(base, target, { ...tables, world_chest: [...tables.world_chest ?? [], ...every] }, MAIN_ISLAND, [start.tileX, start.tileY]).rows, isGround = (row: { key: string }) => row.key.startsWith('ground-');
// The ledges of a new cliff are for looking at; everything else that people reach today they reach afterwards,
// but for a nook or two of the shore (`cut` never holds a tile with something on it: those rows are judged below).
const solid = solidTiles(target), cut = all.filter(row => isGround(row) && row.fate === 'cut-off' && !solid(row.tileX, row.tileY) && plan.level(row.tileX, row.tileY) <= plan.levelBefore(row.tileX, row.tileY)); if (cut.length > 3) throw new Error(`${cut.length} tiles can no longer be reached, such as ${cut.slice(0, 150).map(row => `${row.tileX},${row.tileY}`).join('; ')}`);
const lost = all.filter(row => !isGround(row)).filter(row => row.fate !== 'stays' && !(words.includes('--walkers-later') && (row.table === 'player_position' || row.table === 'world_npc')));
if (lost.length > 0) throw new Error(`${lost.length} rows of the world need a decision first. The first: ${lost.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
for (const [name, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['moved-trees.json', moved], ['way-back-map.json', back]] as const) writeFileSync(join(directory, name), JSON.stringify(value));
const count = (faults: readonly TerrainFault[]) => { const kinds = new Map<string, number>(); for (const { kind, source } of faults) kinds.set(`${kind} (${source})`, (kinds.get(`${kind} (${source})`) ?? 0) + 1); return [...kinds].map(([kind, n]) => `${n} ${kind}`).join(', ') || 'none'; };
console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + ${oases ? 'shores of the oases' : 'mended main island'} -> ${mapDocumentSemanticHash(target)}\n${plan.changed().length} cells change, ${moved.length} wild trees move, ${rocks} rocks are placed; the trees move at most ${Math.max(0, ...moved.map(({ from, to }) => Math.ceil(Math.hypot(from[0] - to[0], from[1] - to[1]))))} tiles\nfaults before: ${count(faultsBefore)}\nfaults after: ${count(faultsAfter)}`);
