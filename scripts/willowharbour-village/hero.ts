/**
 * Builds one hero place of Willowharbour into the live map of the day. Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/hero.ts <directory with live-state.json> --rows rows.json --place green | harbour | basin | cart | works [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json (the map as it was, for an undo) beside it.
 * `publish.ts --change willow-green` and `--change willow-harbour` run this against a world, with a dry run and an undo.
 * Refuses when the content does not know the pieces yet, when the ground or a piece is not as it was drawn, when the ground rules refuse the map or
 * its undo, when the ground gets a new fault, when two solid things would share a place, when a door or a stall can no longer be reached, and
 * when anything of a player would be buried or cut off, and when a boat or a mooring would lose its way to the sea (`boat-ways.ts`),
 * when the freight cart would get something new in its way (`cart-road.ts`), and when the way back would shut a door.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { activeSurvivalLandmarks, applyMapDocumentDelta, buildContentRegistry, createMapDocumentDelta, HEARTH_ISLANDS, mapDocumentSemanticHash, mapObjectCollisionObstacles, parseMapDocumentV3, surveyMapDocument, terrainPlacementRefusal, TOPSIDE_SPACE_ID, type ContentDefinitionRow, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { boatFaultLine, boatReport } from '../boat-ways.js';
import { boatLine, boatsUnderMapChange, solidTiles } from '../map-change-room.js';
import { rowsUnderMapChange, type RowTables } from '../map-change-rows.js';
import { createIslandWalker } from '../native-island-validation.js';
import { cartRoadFaults } from './cart-road.js';
import { buildHero, heroNews, type HeroArt, type HeroFacts } from './heroes.js';

const words = process.argv.slice(2), directory = resolve(words[0] ?? ''), option = (name: string) => { const at = words.indexOf(name); if (at < 0 || words[at + 1] === undefined) throw new Error(`${name} is missing`); return words[at + 1]!; };
const rowsAt = option('--rows'), place = option('--place'); if (!/^[a-z]+$/u.test(place)) throw new Error(`unknown place ${place}`);
const facts = JSON.parse(readFileSync(new URL(`./heroes/${place}.json`, import.meta.url), 'utf8')) as HeroFacts;
const state = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { mapRow: { revision: number | string; contentHash: string; documentJson: string }; contentRows: ContentDefinitionRow[] };
const { tables } = JSON.parse(readFileSync(resolve(rowsAt), 'utf8')) as { tables: RowTables };
const { registry, report } = buildContentRegistry([...state.contentRows]); if (!report.valid) throw new Error('the live content is not valid');
const drawn = new Set([...registry.objects.values()].map(object => object.components.sprite?.asset)), absent = heroNews(facts).filter(name => !drawn.has(name));
if (absent.length > 0) throw new Error(`publish the content of this release first: ${absent.length} pieces of ${facts.label} are unknown to the live world, such as ${absent.slice(0, 3).join(', ')}`);
const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: HeroArt[] };
const landmarks = activeSurvivalLandmarks(registry, TOPSIDE_SPACE_ID), base = parseMapDocumentV3(state.mapRow.documentJson, landmarks);
const change = buildHero(base, facts, art.assets, art.revision), target = parseMapDocumentV3(JSON.stringify(change.document), landmarks);
for (const [from, to, what] of [[base, target, 'map'], [target, base, 'undo']] as const) { const refusal = terrainPlacementRefusal(from, to); if (refusal !== null && refusal !== undefined) throw new Error(`the ground rules refuse the ${what}: ${JSON.stringify(refusal).slice(0, 300)}`); }

const [left, top, right, bottom] = facts.window, box = { minX: left - 12, minY: top - 12, maxX: right + 12, maxY: bottom + 12 }, { minX, minY, maxX, maxY, arrival } = HEARTH_ISLANDS.willowharbour;
const survey = (map: MapDocumentV3) => new Set(surveyMapDocument(map, box).flatMap(({ kind, detail, tiles }) => tiles.map(tile => `${kind} (${detail}) at ${tile.join(',')}`))), before = survey(base), after = survey(target), worse = [...after].filter(fault => !before.has(fault));
if (worse.length > 0) throw new Error(`the ground of ${facts.label} would have ${worse.length} new faults: ${worse.slice(0, 12).join('; ')}`);

/** Pairs of solid things that overlap by more than two pixels each way. */
const clashes = (map: MapDocumentV3) => {
  const names = new Map(map.prefabs.map(prefab => [prefab.id, prefab.placements[0]?.assetName ?? prefab.id])), near = map.objects.filter(({ tileX, tileY }) => tileX >= box.minX && tileX <= box.maxX && tileY >= box.minY && tileY <= box.maxY).map(object => ({ name: `${names.get(object.prefabId)} ${object.tileX},${object.tileY}`, boxes: mapObjectCollisionObstacles(map, object) })).filter(({ boxes }) => boxes.length > 0);
  return new Set(near.flatMap((a, i) => near.slice(i + 1).filter(b => a.boxes.some(p => b.boxes.some(q => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 32 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 32))).map(b => `${a.name} + ${b.name}`)));
};
const clashedBefore = clashes(base), clash = [...clashes(target)].filter(pair => !clashedBefore.has(pair)); if (clash.length > 0) throw new Error(`${clash.length} new clashes: ${clash.slice(0, 20).join('; ')}`);

/** Every tile of the island a player walks to from the landing, step by step with the real hitbox, there and back. */
const reach = (map: MapDocumentV3) => {
  const { walk } = createIslandWalker(map), seen = new Set([`${arrival.tileX},${arrival.tileY}`]), queue: [number, number][] = [[arrival.tileX, arrival.tileY]];
  for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const next = `${x + a},${y + b}`; if (seen.has(next) || x + a < minX || x + a > maxX || y + b < minY || y + b > maxY || !walk(x, y, a, b) || !walk(x + a, y + b, -a, -b)) continue; seen.add(next); queue.push([x + a, y + b]); }
  return seen;
};
const walkedBefore = reach(base), walked = reach(target), far = Object.entries(facts.goals).filter(([, tile]) => !walked.has(tile.join(','))).map(([name, tile]) => `${name} (${tile.join(',')})`);
if (far.length > 0) throw new Error(`nobody can walk to ${far.join('; ')}`);
// The rim of a cliff is nobody's to stand on.
const high = (x: number, y: number) => target.cells[`${x},${y}`]?.elevation ?? 0, rim = (x: number, y: number) => [-1, 0, 1].some(dy => [-1, 0, 1].some(dx => high(x + dx, y + dy) !== high(x, y)));
const solid = solidTiles(target), cut = [...walkedBefore].filter(tile => { const [x, y] = tile.split(',').map(Number) as [number, number]; return !walked.has(tile) && !solid(x, y) && !rim(x, y); });
if (cut.length > 0) throw new Error(`${cut.length} open tiles can no longer be reached, such as ${cut.slice(0, 40).join('; ')}`);

const lost = rowsUnderMapChange(base, target, tables, { minX, minY, maxX, maxY }, [arrival.tileX, arrival.tileY]).rows.filter(row => row.fate !== 'stays' && !(words.includes('--walkers-later') && (row.table === 'player_position' || row.table === 'world_npc')));
if (lost.length > 0) throw new Error(`${lost.length} rows of the world need a decision first. The first: ${lost.slice(0, 8).map(row => `${row.label} ${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
// The world lets nobody shut a door, the undo neither: an old wall that reaches into its own door tile would keep the old map out.
const shutDoors = rowsUnderMapChange(target, base, tables, { minX, minY, maxX, maxY }, [arrival.tileX, arrival.tileY]).rows.filter(row => row.table === 'space_portal' && row.fate !== 'stays'); if (shutDoors.length > 0) throw new Error(`the undo would shut ${shutDoors.map(row => `${row.what} at ${row.tileX},${row.tileY} (${row.because})`).join('; ')}`);
const boats = boatsUnderMapChange(base, target)(tables); if (boats.length > 0) throw new Error(`${boats.length} boats need a decision first: ${boats.map(boatLine).join('; ')}`);
const shutIn = (map: MapDocumentV3) => new Set(boatReport(map).faults.map(boatFaultLine)), shutBefore = shutIn(base), shutAfter = shutIn(target), shutNow = [...shutAfter].filter(line => !shutBefore.has(line)); if (shutNow.length > 0) throw new Error(`the way to the sea is closed: ${shutNow.join('; ')}`);
const cartBefore = cartRoadFaults(base), cartAfter = cartRoadFaults(target), cartNow = cartAfter.filter(line => !cartBefore.includes(line)); if (cartNow.length > 0) throw new Error(`the freight cart would stop for good: ${cartNow.join('; ')}`);
const delta = createMapDocumentDelta(base, target); if (mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(base, delta), landmarks)) !== mapDocumentSemanticHash(target)) throw new Error('the change does not lead to the same map');
for (const [file, value] of [['candidate-map.json', target], ['candidate-delta.json', delta], ['way-back-map.json', base]] as const) writeFileSync(join(directory, file), JSON.stringify(value));
console.log([`revision ${state.mapRow.revision} (${state.mapRow.contentHash}) + ${facts.label} -> ${mapDocumentSemanticHash(target)}`,
  `${change.cells} tiles of ground change, ${change.swapped} pieces are swapped, ${change.added} added, ${change.gone} taken away, ${change.moved} moved, ${change.lifted} go up with the ground`,
  `faults of the ground around it before: ${before.size}, after: ${after.size}; tiles people can walk on before: ${walkedBefore.size}, after: ${walked.size}; ${Object.keys(facts.goals).length} places all reachable`,
  `boats and moorings without a way to the sea before: ${shutBefore.size}, after: ${shutAfter.size}; places where the freight cart stops before: ${cartBefore.length}, after: ${cartAfter.length}`].join('\n'));
