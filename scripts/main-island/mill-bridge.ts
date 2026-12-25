/**
 * The first bridge of the main island: stone, from bank to bank where the path from the arrival stone comes to the river (wiki: Roadmap/Over and Under).
 * Its way is a deck, so the river stays a river: carts go over it, and boats and swimmers go through below.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/main-island/mill-bridge.ts <directory with live-state.json> --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change mill-bridge` runs this against a world.
 * The world needs the module that knows decks. Wild trees and small growth on the banks right beside the bridge go.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deckFaults } from '../../packages/sim/src/deck-brush.js';
import { bootstrapContentRows, bridgePlanFor, buildContentRegistry, layBridge, withBridge, type ContentDefinitionRow, type ContentRegistry, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import type { RowTables } from '../map-change-rows.js';
import { buildSmallPlace, type ArtEntry, type BuiltPlace, type SmallPlace, type Tile } from '../small-place.js';
import { MAIN_PLACE } from './ground.js';

/** Where the way begins in the west and ends in the east, on the banks, and how many tiles it is wide between its walls. */
export const MILL_BRIDGE = { from: { tileX: 396, tileY: 401 }, to: { tileX: 402, tileY: 401 }, width: 2, stamp: 'mill' } as const;
/** Grass worn by feet where the way comes down in the east. The road goes on from here with the other roads of the island. */
const WORN: readonly Tile[] = [[402, 401], [402, 402], [403, 401], [403, 402], [404, 402], [405, 402], [405, 403], [406, 403]];
/** The bridge with its walls, and the banks round it: a crown reaches over the way from two tiles beside it and from three below. What grows in the river stays. */
const covers = (x: number, y: number): boolean => x >= 396 && x <= 401 && y >= 400 && y <= 403, bank = (x: number, y: number): boolean => x >= 394 && x <= 403 && y >= 399 && y <= 406 && (x < 397 || x > 400);
const worn = (x: number, y: number): boolean => WORN.some(([a, b]) => a === x && b === y);
const PLACE: SmallPlace = { mark: 'mill-bridge-', name: 'the bridge', collection: undefined, things: [], site: covers, clear: (x, y) => bank(x, y) || worn(x, y) };

export function buildMillBridge(map: MapDocumentV3, tables: RowTables, registry: ContentRegistry, artOf: (name: string) => ArtEntry, revision: string): BuiltPlace {
  const { from, to, width, stamp } = MILL_BRIDGE, cells = { ...map.cells };
  for (const [x, y] of WORN) { const cell = cells[`${x},${y}`]; if (cell !== undefined && (cell.surface !== 'grass' || cell.parts !== undefined)) throw new Error(`the bank at ${x},${y} is not as it was`); cells[`${x},${y}`] = { elevation: 0, biome: 'plains', surface: 'grass', ...cell, parts: [{ slot: 'path:trodden', family: 'any' }] }; }
  const built = buildSmallPlace(map, cells, tables, registry, artOf, revision, PLACE), free = built.document;
  const plan = bridgePlanFor(free, from, to, { kind: 'stone', place: 'village', lanterns: true, width }); if (typeof plan === 'string') throw new Error(plan);
  const laid = layBridge(free, { ...plan, deck: 'setts' }, name => ({ assetId: artOf(name).assetId, revision }), stamp); if (!laid.ok) throw new Error(laid.why);
  const document = withBridge(free, laid.change), faults = deckFaults(document); if (faults.length > 0) throw new Error(faults.map(({ words }) => words).join(' '));
  return { ...built, document };
}

export function main(words: readonly string[]): void {
  const directory = resolve(words[0] ?? ''), { contentRows } = JSON.parse(readFileSync(join(directory, 'live-state.json'), 'utf8')) as { contentRows: ContentDefinitionRow[] | null }, { registry } = buildContentRegistry([...contentRows ?? bootstrapContentRows()]);
  const art = JSON.parse(readFileSync(new URL('../../packages/assets/generated/asset-registry.json', import.meta.url), 'utf8')) as { revision: string; assets: ArtEntry[] }; let gone: readonly string[] = [];
  const artOf = (name: string) => { const entry = art.assets.find(item => item.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`); return entry; };
  makeMapChange(words, { island: MAIN_PLACE, survey: { minX: 385, minY: 390, maxX: 415, maxY: 414 }, reaches: [[395, 401], [399, 401], [399, 402], [404, 402]],
    change: (map, tables) => { const built = buildMillBridge(map, tables, registry, artOf, art.revision); gone = built.gone; return built.document; },
    says: () => `a stone bridge over the river of the main island${gone.length > 0 ? `; gone from its banks: ${gone.join(', ')}` : ''}` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
