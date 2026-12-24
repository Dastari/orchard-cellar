/**
 * Works out the Founders' gate and the ash shore on the map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/cinderwake/place.ts <directory with live-state.json> --rows rows.json --place gate,shore [--map map.json] [--art asset-registry.json] [--draft] [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it.
 * Refuses when the ground rules refuse the map or its undo, when the ground gets a fault, when anything of a player or of the world would be buried or cut
 * off, when a goal of the place cannot be reached, when the map reaches further than publishing allows, when a new pocket appears that nobody can get into, and when a fight
 * stands on ground of another height than the live content says (`--draft` only tells of that). `--draft` works before the pictures are in the game; such a map cannot be published.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, createMapDocumentDelta, liveMapHeadSource, mapDocumentSemanticHash, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow } from '../../packages/sim/src/index.js';
import { assertMapRecordsReach } from '../../packages/studio/src/world-chunks/materialize.js';
import { boatLine, boatsUnderMapChange } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { ISLAND, readCinderGround } from './ground.js';
import type { ArtEntry } from './mend.js';
import { misplacedFights, newPockets, onFoot } from './on-foot.js';
import { ashShore, buildPlace, type CinderPlace, foundersGate } from './places.js';
import { cliffSheet, surveyCinderwake } from './survey.js';

const words = process.argv.slice(2), directory = resolve(words[0] ?? ''), option = (name: string) => { const at = words.indexOf(name); return at < 0 ? undefined : words[at + 1]; }, need = (name: string) => { const value = option(name); if (value === undefined) throw new Error(`${name} is missing`); return value; };
const json = <T>(file: string | URL): T => JSON.parse(readFileSync(file, 'utf8')) as T, draft = words.includes('--draft');
const places = need('--place').split(',').map((name): CinderPlace => { if (name === 'gate') return foundersGate(); if (name === 'shore') return ashShore(); throw new Error(`unknown place ${name}`); });
const state = json<{ mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] }>(join(directory, 'live-state.json')), { tables } = json<{ tables: RowTables }>(resolve(need('--rows')));
const { registry, report } = buildContentRegistry(state.contentRows); if (!report.valid) throw new Error('the live content is not valid');
const art = json<{ revision: string; assets: ArtEntry[] }>(option('--art') ?? new URL('../../packages/assets/generated/asset-registry.json', import.meta.url));
const artOf = (piece: string): ArtEntry => { const name = `prop_cinder_${piece}`, known = art.assets.find(one => one.name === name); if (known !== undefined) return known; if (draft) return { assetId: art.assets[0]!.assetId, name }; throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); };
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(option('--map') === undefined ? state.mapRow.documentJson : readFileSync(resolve(option('--map')!), 'utf8'), landmarks);
let document = base; const built = places.map(place => { const next = buildPlace(document, place, artOf, art.assets, art.revision); document = next.document; return { place, ...next }; }), target = parseMapDocumentV3(JSON.stringify(document), landmarks), wrong: string[] = [];
for (const [from, to, what] of [[base, target, 'map'], [target, base, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null) wrong.push(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 300)}`); }

const across = ISLAND.maxX - ISLAND.minX + 1, every = Array.from({ length: across * (ISLAND.maxY - ISLAND.minY + 1) }, (_, i) => ({ id: `ground-${i}`, tileX: ISLAND.minX + i % across, tileY: ISLAND.minY + Math.floor(i / across) })), landing = [ISLAND.arrival.tileX, ISLAND.arrival.tileY] as const;
const all = rowsUnderMapChange(base, target, { ...tables, world_chest: [...tables.world_chest ?? [], ...every] }, ISLAND, landing).rows, isGround = (row: { key: string }) => row.key.startsWith('ground-');
const after = onFoot(target), cut = all.filter(row => isGround(row) && row.fate === 'cut-off' && after.stand(row.tileX, row.tileY)); if (cut.length > 0) wrong.push(`${cut.length} tiles can no longer be reached, such as ${cut.slice(0, 40).map(row => `${row.tileX},${row.tileY}`).join('; ')}`);
const lost = all.filter(row => !isGround(row) && row.fate !== 'stays' && !(words.includes('--walkers-later') && (row.table === 'player_position' || row.table === 'world_npc'))); if (lost.length > 0) wrong.push(`${lost.length} rows of the world need a decision first: ${lost.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
// A fight belongs to one height. The content that is live has to fit the new ground already: content first, then the map.
const ground = readCinderGround(target), fights = misplacedFights(registry.encounters.values(), (x, y) => ground.level(x, y)); if (fights.length > 0) (draft ? console.log : (line: string) => wrong.push(line))(`publish the content first, ${fights.join('; ')}`);
// The same check as in publishing: nothing may reach further than the ground a player has loaded. High ground costs reach too.
try { const revision = Number(state.mapRow.revision) + 1; assertMapRecordsReach({ mapId: target.id, revision, ...liveMapHeadSource(target, revision) }, registry); } catch (error) { (draft ? console.log : (line: string) => wrong.push(line))(String(error)); }
const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) wrong.push(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
const pockets = newPockets(onFoot(base), after); if (pockets.length > 0) wrong.push(`${pockets.length} tiles are pockets nobody can get into, such as ${pockets.slice(0, 40).join('; ')}`);
for (const { place } of built) for (const { at, what } of place.goals) if (!after.reached.has(at.join())) wrong.push(`nobody gets to ${what} (${at.join()})`);
const faults = [...surveyCinderwake(target, cliffSheet()), ...surveyMapDocument(target, ISLAND)]; if (faults.length > 0) wrong.push(`the ground would have ${faults.length} faults: ${faults.slice(0, 12).map(({ kind, detail, tiles }) => `${kind} (${detail}) at ${tiles[0]!.join()}`).join('; ')}`);
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) wrong.push('the change does not lead to the same map');
console.log(`map ${mapDocumentSemanticHash(base)} + ${built.map(({ place }) => place.label).join(' + ')} -> ${mapDocumentSemanticHash(target)}\n${built.map(({ place, cells, things, dropped }) => `${place.label}: ${cells} tiles change, ${things} things are placed, ${dropped.length} old things go, ${place.goals.length} goals`).join('\n')}\n${after.reached.size} tiles can be reached; ${all.length - every.length} rows of the world stand on the island`);
if (wrong.length > 0) { console.error(wrong.join('\n')); process.exitCode = 1; } else for (const [name, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', base]] as const) writeFileSync(join(directory, name), JSON.stringify(value));
