import { findBoatDismountPosition, positionCollides, shipClearOf, tileAnchor, TILE_SIZE_FIXED, type CollisionMap, type MapDocumentV3CellOverride } from '@orchard/sim';
import type { NorthPiece } from '@orchard/sim/north-set';

// The harbour lies west of the river mouth. The two lanes lead to open water.
export const QUAY = { tileX: 660, tileY: 975, radius: 20 };
export const QUAY_PEOPLE = {
  'npc:shore_harbour_master': [660, 975],
  'npc:shore_innkeeper': [651, 974],
  'npc:shore_stable_keeper': [671, 976],
} as const;

// The two ends of the street curl round the buildings to meet the planned
// road behind the inn (651,966) and east of the stable (677,970).
const streetBends = [
  [-16, 0], [-16, -1], [-17, -1], [-17, -2], [-17, -3], [-17, -4], [-17, -5],
  [-16, -5], [-16, -6], [-15, -6], [-15, -7], [-14, -7], [-13, -7], [-13, -8],
  [-12, -8], [-11, -8], [-10, -8], [-9, -8],
  [13, 0], [13, -1], [14, -1], [14, -2], [15, -2], [15, -3], [16, -3],
  [16, -4], [17, -4],
] as const;
const doorstepX = [-9, 0, 10];
const dirt = (): MapDocumentV3CellOverride => ({ surface: 'grass', biome: 'meadow',
  parts: [{ slot: 'land', family: 'green' }, { slot: 'path:dirt', family: 'green' }] });

const quayArt: readonly (readonly [number, number, string, string?])[] = [
  [-9, -3, 'building_willow_inn'], [1, -3, 'building_willow_fisher_house'], [10, -3, 'building_willow_net_shed'],
  [-3, -1, 'prop_village_notice_board'], [4, 3, 'prop_willow_crane'], [-10, 4, 'prop_village_net_rack'],
  [-6, 4, 'prop_village_lamp_quay'], [10, 4, 'prop_village_lamp_quay'], [-13, 3, 'prop_isle_crate'],
  [-14, 2, 'prop_cf_barrel', 'closed'], [7, -1, 'prop_isle_crate'], [8, -1, 'prop_cf_barrel', 'closed'],
  [-6, 1, 'prop_village_bench_north'], [14, 1, 'prop_camp_picket_line'], [14, 3, 'prop_camp_trough'],
  [-6, 9, 'prop_village_rowboat_red', 'idle'], [4, 10, 'prop_village_rowboat_blue', 'idle'],
];

export function northQuay(cells: Record<string, MapDocumentV3CellOverride>): NorthPiece[] {
  const { tileX, tileY } = QUAY;
  for (let y = -6; y <= 12; y++) for (let x = -16; x <= 16; x++) {
    const key = `${tileX + x},${tileY + y}`;
    if (y >= 6) {
      if (y <= 11 && (x === -3 || x === -2 || x === 7 || x === 8)) {
        cells[key] = { surface: 'stone', biome: 'paving', parts: [{ slot: 'land', family: 'green' }, { slot: 'path:boards', family: 'green' }] };
      } else if (x >= -10 && x <= 12) delete cells[key];
      continue;
    }
    if (y <= -5 && cells[key]?.parts?.some(part => part.slot.startsWith('path:'))) continue;
    const path = (y < 1 && (x === 5 || x === 6)) || (y === 0 && x <= 12) || (y >= 0 && (x === -2 || x === 7))
      || (y >= -2 && y < 0 && doorstepX.includes(x));
    cells[key] = path ? dirt()
      : y >= 4 ? { surface: 'sand', biome: 'beach', parts: [{ slot: 'land', family: 'green' }] }
      : { surface: 'grass', biome: 'meadow', parts: [{ slot: 'land', family: 'green' }] };
  }
  for (const [x, y] of streetBends) cells[`${tileX + x},${tileY + y}`] = dirt();
  return quayArt.map(([x, y, asset, name = 'base']) => ({
    asset, visual: name === 'idle' ? { kind: 'animation', name } : { kind: 'state', name, frameIndex: 0 },
    tileX: tileX + x, tileY: tileY + y, layer: 'objects', solid: true,
  }));
}

/** Test the published collision maps, including houses, moored boats and the tips of
 * the jetties. A sloop needs an unobstructed approach as well as a dismount tile. */
export function checkQuay(ground: CollisionMap, water: CollisionMap): void {
  const tile = TILE_SIZE_FIXED;
  const centre = (x: number, y: number) => ({ x: (x + .5) * tile, y: (y + .5) * tile });
  for (const [dx, dy] of [...streetBends, ...doorstepX.map(x => [x, -2] as const)]) {
    const x = QUAY.tileX + dx, y = QUAY.tileY + dy;
    if (positionCollides(tileAnchor(x, y), ground)) throw new Error(`Blocked quay path at ${x},${y}`);
  }
  for (const [x, y] of Object.values(QUAY_PEOPLE)) {
    if (positionCollides(centre(x, y), ground)) throw new Error(`Blocked resident at ${x},${y}`);
  }
  const kind = 'orchard_sloop';
  for (const offset of [-3, 7]) {
    const x = QUAY.tileX + offset, tip = QUAY.tileY + 11;
    let landed = false;
    for (let y = tip + 12; y > tip; y--) {
      const at = centre(x, y);
      if (!shipClearOf(kind, at, water)) break;
      const to = findBoatDismountPosition({ ...at, kind }, 'up', ground);
      if (to && Math.floor(to.y / tile) === tip) { landed = true; break; }
    }
    if (!landed) throw new Error(`No sloop landing at ${x},${tip}`);
  }
}
