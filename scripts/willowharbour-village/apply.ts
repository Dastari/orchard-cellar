/**
 * Puts the new island into the live map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/apply.ts <directory with live-state.json> [--rows rows.json [--make-room] [--walkers-later]]
 * Writes candidate-map.json and candidate-delta.json beside it. `scripts/native-island-publication.ts <directory>` then makes the chunks.
 * Refuses when the island is not the one the design was drawn on, when the content of the release is not live yet, or when
 * players own something there that the new ground would bury (`--rows`, see scripts/map-change-rows.ts). Moves nothing of theirs;
 * `--make-room` leaves out the wild trees, bushes and rocks that would stand on it. `--walkers-later` leaves it to `publish.ts` to wait for
 * players, people and animals that stand where something solid comes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { activeSurvivalLandmarks, buildContentRegistry, createMapDocumentDelta, HEARTH_ISLANDS, mapDocumentSemanticHash, parseMapDocumentV3, applyMapDocumentDelta, mapObjectCollisionCells, terrainPlacementRefusal, TOPSIDE_SPACE_ID,
  type ContentDefinitionRow } from '../../packages/sim/src/index.js';
import { boatLine, boatsUnderMapChange } from '../map-change-boats.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
// @ts-expect-error plain module without types
import { withIsland } from './island.mjs';

interface LiveState { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] }
const directory = resolve(process.argv[2] ?? ''), rowsAt = process.argv.indexOf('--rows');
const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as LiveState;
const island = JSON.parse(gunzipSync(readFileSync(new URL('./island.json.gz', import.meta.url))).toString()) as { prefabs: { placements: { assetName: string }[] }[] };
const { registry, report } = buildContentRegistry([...state.contentRows]);
if (!report.valid) throw new Error('the live content is not valid');
const drawn = new Set([...registry.objects.values()].map(object => object.components.sprite?.asset)), needs = new Set(island.prefabs.flatMap(p => p.placements.map(({ assetName }) => assetName)).filter(name => /^(scenery|prop|structure)_village_/u.test(name)));
const absent = [...needs].filter(name => !drawn.has(name));
if (absent.length > 0) throw new Error(`publish the content of this release first: ${absent.length} village pieces are unknown to the live world, such as ${absent.slice(0, 3).join(', ')}`);
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks);
let target = parseMapDocumentV3(JSON.stringify(withIsland(JSON.parse(state.mapRow.documentJson), island)), landmarks);
const refusal = terrainPlacementRefusal(base, target);
if (refusal !== null && refusal !== undefined) throw new Error(`the ground rules refuse the map: ${JSON.stringify(refusal).slice(0, 300)}`);
if (rowsAt >= 0) {
  const { minX, minY, maxX, maxY, arrival } = HEARTH_ISLANDS.willowharbour, { tables } = JSON.parse(readFileSync(process.argv[rowsAt + 1]!, 'utf8')) as { tables: RowTables };
  const report = () => rowsUnderMapChange(base, target, tables, { minX, minY, maxX, maxY }, [arrival.tileX, arrival.tileY]).rows.filter(row => row.fate !== 'stays');
  let lost = report(); const walkersLater = process.argv.includes('--walkers-later');
  if (process.argv.includes('--make-room') && lost.length > 0) {
    const names = new Map(target.prefabs.map(p => [p.id, p.placements[0]?.assetName ?? ''])), tiles = new Set(lost.map(row => `${row.tileX},${row.tileY}`)), out: string[] = [];
    const objects = target.objects.filter(object => { const name = names.get(object.prefabId)!; if (!/^(tree_|nature_|scenery_village_(pine|old_hardwood|giant|rock))/u.test(name)) return true;
      const stands = mapObjectCollisionCells(target, object).some(cell => cell.collisionMask !== 0 && tiles.has(`${cell.tileX},${cell.tileY}`)); if (stands) out.push(`${name} at ${object.tileX},${object.tileY}`); return !stands; });
    target = { ...target, objects }; lost = report(); console.log(`left out for players' things: ${out.join('; ') || 'nothing'}`);
  }
  const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
  if (walkersLater) lost = lost.filter(row => row.table !== 'player_position' && row.table !== 'world_npc');
  if (lost.length > 0) throw new Error(`${lost.length} rows of players need a decision first; list them with scripts/map-change-rows.ts. The first: ${lost.slice(0, 5).map(row => `${row.label} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
}
const delta = createMapDocumentDelta(base, target), again = parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks);
if (mapDocumentSemanticHash(again) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
writeFileSync(join(directory, 'candidate-map.json'), JSON.stringify(target)); writeFileSync(join(directory, 'candidate-delta.json'), JSON.stringify(delta));
console.log(`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + island -> ${mapDocumentSemanticHash(target)}; players' rows ${rowsAt >= 0 ? 'checked' : 'NOT CHECKED, pass --rows'}`);
