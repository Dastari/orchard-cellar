/**
 * Is the way of the freight cart of Willowharbour free on a map? `freight.ts` holds the way as fixed points, and the world stops the cart for good
 * when one tile of it is not paving, not level, or touched by the feet of a thing (BUG-190: a shed whose feet had grown nine pixels into the road).
 * On a deck its floor is the road, whatever lies below.
 */
import { compileMapDocument, mapObjectCollisionObstacles, terrainDocumentForMapV3, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { deckLayer } from '../../packages/sim/src/deck.js';
import { boundsOverlap, tileTargetBounds } from '../../packages/sim/src/tile-targeting.js';
import { dispatchFreight, freightLedger, parked, stepFreight } from '../../packages/sim/src/living/freight.js';
import { deckIsRoad } from '../../packages/sim/src/living/freight-road.js';

/** Every tile the cart asks for on one whole round, as the world drives it: stable, packing yard, quay, and back to the stable. */
export function cartTiles(): (readonly [number, number])[] {
  const tiles = new Map<string, readonly [number, number]>(), ask = (tile: readonly [number, number]) => { tiles.set(tile.join(','), tile); return undefined; };
  let { vehicle, ledger } = dispatchFreight({ townId: 'willowharbour', jobId: 'round', lotId: 'round', fromId: 'stable', toId: 'packing' }, freightLedger('item:apple', 1), 0, 1);
  for (let tick = 1; vehicle !== parked; tick += 1) { if (tick > 20_000) throw new Error('the cart never comes home'); ({ vehicle, ledger } = stepFreight(vehicle, ledger, tick, ask)); }
  return [...tiles.values()];
}

/** What stops the cart on this map, one line for each tile; the same questions `moveFreight` asks in the world. */
export function cartRoadFaults(map: MapDocumentV3): string[] {
  const terrain = compileMapDocument(terrainDocumentForMapV3(map)), decks = deckLayer(map.decks), round = cartTiles(), xs = round.map(([x]) => x), ys = round.map(([, y]) => y);
  const near = map.objects.filter(({ enabled, tileX, tileY }) => enabled && tileX > Math.min(...xs) - 20 && tileX < Math.max(...xs) + 20 && tileY > Math.min(...ys) - 20 && tileY < Math.max(...ys) + 20).map(object => ({ object, feet: mapObjectCollisionObstacles(map, object) }));
  return round.flatMap(([x, y]) => {
    const over = decks && deckIsRoad({ decks }, x, y); if (over !== undefined) return over ? [] : [`${x},${y}: a deck that does not carry the cart`];
    const at = y * map.width + x, tile = tileTargetBounds({ tileX: x, tileY: y }), biome = map.cells[`${x},${y}`]?.biome;
    const things = near.filter(({ feet }) => feet.some(box => boundsOverlap(tile, box))).map(({ object }) => `${object.id} at ${object.tileX},${object.tileY} stands in it`);
    return [...(biome === 'paving' ? [] : [`${biome ?? 'nothing'} instead of paving`]), ...(terrain.elevations[at] === 0 ? [] : ['not level']), ...(terrain.blocked[at] ? ['blocked ground'] : []), ...things].map(why => `${x},${y}: ${why}`);
  });
}
