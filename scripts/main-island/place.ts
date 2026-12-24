/**
 * Builds one place of the main island into the live map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/place.ts <directory with live-state.json> --rows rows.json --place marlow [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json, moved-trees.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `scripts/willowharbour-village/publish.ts --change marlow` runs this against a world, with a dry run and an undo.
 * Refuses when the content does not know the pieces yet, when the ground rules refuse the map or its undo, when the ground gets a new fault, when
 * anything of a player or of the world would be buried or cut off, and when a place people walk to today can no longer be reached.
 * Shelves without a stair are closed on purpose; the closed wood will stand on them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, bootstrapContentRows, buildContentRegistry, createMapDocumentDelta, lodestoneArrival, lodestoneNetwork, mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow } from '../../packages/sim/src/index.js';
import { boatLine, boatsUnderMapChange, solidTiles } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { inMainIsland, MAIN_ISLAND } from './ground.js';
import { buildPlace, closedTiles, type PlaceFacts } from './places.js';

const words = process.argv.slice(2), directory = resolve(words[0] ?? ''), option = (name: string) => { const at = words.indexOf(name); if (at < 0 || words[at + 1] === undefined) throw new Error(`${name} is missing`); return words[at + 1]!; };
const rowsAt = option('--rows'), place = option('--place'); if (!/^[a-z]+$/u.test(place)) throw new Error(`unknown place ${place}`);
const facts = JSON.parse(readFileSync(new URL(`./places/${place}.json`, import.meta.url), 'utf8')) as PlaceFacts;
const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] | null };
const { tables } = JSON.parse(readFileSync(resolve(rowsAt), 'utf8')) as { tables: RowTables };
const { registry, report } = buildContentRegistry([...state.contentRows ?? bootstrapContentRows()]); if (!report.valid) throw new Error('the live content is not valid');
const drawn = new Set([...registry.objects.values()].map(object => object.components.sprite?.asset)), absent = [...new Set(facts.things.map(({ art }) => art))].filter(name => name.startsWith('prop_isle_') && !drawn.has(name));
if (absent.length > 0) throw new Error(`publish the content of this release first: ${absent.length} pieces of ${facts.label} are unknown to the live world, such as ${absent.slice(0, 3).join(', ')}`);
const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: { assetId: number; name: string; animations?: Record<string, unknown> }[] };
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks);
const stones = (lodestoneNetwork(registry)?.stones ?? []).filter(({ tileX, tileY }) => inMainIsland(tileX, tileY)); if (stones.length === 0) throw new Error('the world has no travel stone on the main island');
const start = lodestoneArrival(stones[0]!), { document, cells, moved, hidden, things, landmarks: changedLandmarks } = buildPlace(base, facts, tables, art.assets, art.revision), target = parseMapDocumentV3(JSON.stringify(document), landmarks);
for (const [from, to, what] of [[base, target, 'map'], [target, base, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 300)}`); }

const [left, top, right, bottom] = facts.window, box = { minX: left - 12, minY: top - 12, maxX: right + 12, maxY: bottom + 12 }, name = (kind: string, [x, y]: readonly [number, number]) => `${kind} at ${x},${y}`;
const survey = (map: typeof base) => new Set(surveyMapDocument(map, box).flatMap(({ kind, detail, tiles }) => tiles.map(tile => name(`${kind} (${detail})`, tile)))), before = survey(base), after = survey(target), worse = [...after].filter(fault => !before.has(fault));
if (worse.length > 0) throw new Error(`the ground of ${facts.label} would have ${worse.length} new faults: ${worse.slice(0, 12).join('; ')}`);

const across = MAIN_ISLAND.maxX - MAIN_ISLAND.minX + 1, every = Array.from({ length: across * (MAIN_ISLAND.maxY - MAIN_ISLAND.minY + 1) }, (_, i) => ({ id: `ground-${i}`, tileX: MAIN_ISLAND.minX + i % across, tileY: MAIN_ISLAND.minY + Math.floor(i / across) }));
// The check has to see the trees where they will stand.
const goals = new Map(moved.map(({ id, to }) => [id, to])), later: RowTables = { ...tables, world_resource: (tables.world_resource ?? []).filter(row => !hidden.includes(`resource-${String(row.id)}`)).map(row => { const to = goals.get(String(row.id)); return to === undefined ? row : { ...row, tileX: to[0], tileY: to[1] }; }) };
const all = rowsUnderMapChange(base, target, { ...later, world_chest: [...tables.world_chest ?? [], ...every] }, MAIN_ISLAND, [start.tileX, start.tileY]).rows, isGround = (row: { key: string }) => row.key.startsWith('ground-'), solid = solidTiles(target), closed = closedTiles(facts);
const cut = all.filter(row => isGround(row) && row.fate === 'cut-off' && !solid(row.tileX, row.tileY) && !closed.has(`${row.tileX},${row.tileY}`)); if (cut.length > 0) throw new Error(`${cut.length} tiles can no longer be reached, such as ${cut.slice(0, 40).map(row => `${row.tileX},${row.tileY}`).join('; ')}`);
const lost = all.filter(row => !isGround(row) && row.fate !== 'stays' && !(words.includes('--walkers-later') && (row.table === 'player_position' || row.table === 'world_npc')));
if (lost.length > 0) throw new Error(`${lost.length} rows of the world need a decision first. The first: ${lost.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['moved-trees.json', moved], ['way-back-map.json', base]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + ${facts.label} -> ${mapDocumentSemanticHash(target)}\n${cells} cells change, ${things} things are placed, ${changedLandmarks} old things of the camp go or move, ${moved.length} wild trees move, ${hidden.length} loose stones and branches are hidden\nfaults of the ground around it before: ${before.size}, after: ${after.size}`);
