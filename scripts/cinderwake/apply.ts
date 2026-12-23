/**
 * Mends the cliffs, coasts and rivers of Cinderwake in the live map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/cinderwake/apply.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (what an undo publishes) beside it, and prints both surveys before and after.
 * `scripts/willowharbour-village/publish.ts --change cinderwake` runs this against a world, with a dry run and an undo.
 * Lava stays off every tile that somebody or something stands on. It refuses when the ground rules refuse the map or its undo, when anything of a player
 * or of the world would be buried or cut off, when a boat would lose its water or its shore, and when people can no longer reach a place they reach today.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, collisionMapForCompiledMapDocument, compileMapDocument, createMapDocumentDelta, createTileWalker, mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainDocumentForMapV3, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { liveMapObjectCollisionObstacles } from '../../packages/engine/src/live-map-runtime.js';
import { boatLine, boatsUnderMapChange, rowPlaces } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { inIsland, ISLAND, key } from './ground.js';
import { mendCinderwake } from './mend.js';
import { cliffSheet, surveyCinderwake } from './survey.js';

const words = process.argv.slice(2), directory = resolve(words[0] ?? ''), rowsAt = words.indexOf('--rows');
if (rowsAt < 0) throw new Error('--rows is missing: this change has to know what stands on the island');
const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] | null };
const { tables } = JSON.parse(readFileSync(resolve(words[rowsAt + 1] ?? ''), 'utf8')) as { tables: RowTables };
const { registry, report } = buildContentRegistry([...state.contentRows ?? []]); if (!report.valid) throw new Error('the live content is not valid');
const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: { assetId: number; name: string }[] };
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks);
const taken = new Set(rowPlaces(tables).filter(({ tileX, tileY }) => inIsland(tileX, tileY)).map(({ tileX, tileY }) => key(tileX, tileY)));
const { document, cooled, molten, gone, removed, laid } = mendCinderwake(base, art.assets, art.revision, taken), target = parseMapDocumentV3(JSON.stringify(document), landmarks);
for (const [from, to, what] of [[base, target, 'map'], [target, base, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 300)}`); }

const across = ISLAND.maxX - ISLAND.minX + 1, every = Array.from({ length: across * (ISLAND.maxY - ISLAND.minY + 1) }, (_, i) => ({ id: `ground-${i}`, tileX: ISLAND.minX + i % across, tileY: ISLAND.minY + Math.floor(i / across) }));
const all = rowsUnderMapChange(base, target, { ...tables, world_chest: [...tables.world_chest ?? [], ...every] }, ISLAND, [ISLAND.arrival.tileX, ISLAND.arrival.tileY]).rows, isGround = (row: { key: string }) => row.key.startsWith('ground-');
// The rim of a cliff is open to nobody, so it does not count.
const walker = createTileWalker(collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(target))), liveMapObjectCollisionObstacles(target)), cut = all.filter(row => isGround(row) && row.fate === 'cut-off' && walker.stand(row.tileX, row.tileY));
if (cut.length > 0) throw new Error(`${cut.length} tiles can no longer be reached, such as ${cut.slice(0, 40).map(row => `${row.tileX},${row.tileY}`).join('; ')}`);
const lost = all.filter(row => !isGround(row) && row.fate !== 'stays' && !(words.includes('--walkers-later') && (row.table === 'player_position' || row.table === 'world_npc')));
if (lost.length > 0) throw new Error(`${lost.length} rows of the world need a decision first. The first: ${lost.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
for (const [name, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', base]] as const) writeFileSync(join(directory, name), JSON.stringify(value));

const count = (map: MapDocumentV3) => { const kinds = new Map<string, number>(); for (const { kind } of [...surveyCinderwake(map, cliffSheet()), ...surveyMapDocument(map, ISLAND)]) kinds.set(kind, (kinds.get(kind) ?? 0) + 1); return [...kinds].map(([kind, n]) => `${n} ${kind}`).join(', ') || 'none'; };
console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + mended Cinderwake -> ${mapDocumentSemanticHash(target)}\n${molten.length} tiles turn to lava, ${cooled.length} cool down, ${removed} pictures go, ${laid} are laid; plants and rocks that go: ${gone.join(', ') || 'none'}\nfaults before: ${count(base)}\nfaults after: ${count(target)}`);
