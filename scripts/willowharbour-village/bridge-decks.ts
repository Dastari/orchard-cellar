/**
 * A bridge of Willowharbour becomes a deck (wiki: Roadmap/Over and Under; BUG-218): it looks and carries as before, and the river runs on below it, so that
 * boats pass where they stopped on its back wall. One bridge at a time.
 * Offline: reads and writes files, talks to no server.
 *   npx tsx scripts/willowharbour-village/bridge-decks.ts <directory with live-state.json> --bridge brick --rows rows.json [--walkers-later]
 * Writes candidate-map.json, candidate-delta.json and way-back-map.json beside it; `publish.ts --change willow-brick-deck` (or `willow-setts-deck`,
 * `willow-greenhouse-deck`, `willow-field-deck`) runs this against a world. The freight cart drives over the bridge to the field.
 * The world needs the module that knows decks, and for the field a freight cart that does. Refuses when the bridge is not there or is a deck already, when it leaves the river shut for boats, when the
 * freight cart would stop, and for every reason of map-change-make.ts.
 */
import { pathToFileURL } from 'node:url';
import { deckFaults } from '../../packages/sim/src/deck-brush.js';
import { bridgeAsDeck, HEARTH_ISLANDS, resolvedMapBiomeAt, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import { cartRoadFaults } from './cart-road.js';

type Tile = readonly [x: number, y: number];
export interface RiverBridge { readonly name: string; /** A tile of its way over the water. */ readonly at: Tile; /** The road on both banks. */ readonly banks: readonly [Tile, Tile]; /** The river above and below it. */ readonly river: readonly [Tile, Tile] }
export const RIVER_BRIDGES = {
  brick: { name: 'the brick bridge', at: [140, 379], banks: [[135, 380], [145, 380]], river: [[138, 375], [138, 385]] },
  setts: { name: 'the bridge of the cobbled road', at: [137, 405], banks: [[131, 405], [143, 406]], river: [[137, 401], [137, 411]] },
  greenhouse: { name: 'the oak bridge to the greenhouse', at: [133, 456], banks: [[127, 456], [139, 457]], river: [[133, 452], [133, 461]] },
  field: { name: 'the oak bridge to the field', at: [127, 430], banks: [[122, 430], [133, 430]], river: [[127, 426], [127, 435]] },
} as const satisfies Record<string, RiverBridge>;
export type RiverBridgeName = keyof typeof RIVER_BRIDGES;

/** Whether water leads from one tile to the other without going round further than the bridge is away. */
function flows(map: MapDocumentV3, [from, to]: readonly [Tile, Tile]): boolean {
  const seen = new Set([from.join()]), list: Tile[] = [from], minY = Math.min(from[1], to[1]), maxY = Math.max(from[1], to[1]);
  for (const [x, y] of list) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    const next: Tile = [x + dx, y + dy]; if (seen.has(next.join()) || next[1] < minY || next[1] > maxY || resolvedMapBiomeAt(map, ...next) !== 'freshwater') continue;
    seen.add(next.join()); list.push(next);
  }
  return seen.has(to.join());
}

export function buildBridgeDeck(map: MapDocumentV3, which: string, { name, at: [tileX, tileY], river }: RiverBridge = RIVER_BRIDGES[which as RiverBridgeName]): MapDocumentV3 {
  const document = bridgeAsDeck(map, { tileX, tileY }, `bridge-${which}`);
  if (document === null) throw new Error(`${name} is not at ${tileX},${tileY}, or it is a deck already`);
  const faults = deckFaults(document); if (faults.length > 0) throw new Error(faults.map(({ words }) => words).join(' '));
  if (!flows(document, river)) throw new Error(`the river does not run through below ${name}`);
  const known = new Set(cartRoadFaults(map)), cart = cartRoadFaults(document).filter(fault => !known.has(fault)); if (cart.length > 0) throw new Error(`the freight cart would stop: ${cart.slice(0, 5).join('; ')}`);
  return document;
}

export function main(words: readonly string[]): void {
  const which = words[words.indexOf('--bridge') + 1] as RiverBridgeName; if (!words.includes('--bridge') || !(which in RIVER_BRIDGES)) throw new Error(`--bridge needs one of ${Object.keys(RIVER_BRIDGES).join(', ')}`);
  const { name, at: [x, y], banks } = RIVER_BRIDGES[which];
  makeMapChange(words, { island: HEARTH_ISLANDS.willowharbour, survey: { minX: x - 15, minY: y - 14, maxX: x + 15, maxY: y + 14 }, reaches: [...banks, [x, y + 1]],
    change: map => buildBridgeDeck(map, which), says: () => `${name} of Willowharbour is a deck: the river runs through below it` });
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
