import type { MapDocumentV3CellOverride } from '@orchard/sim';
import type { NorthPiece } from '@orchard/sim/north-set';

// Shore stamps of #1002, fitted to the surveyed roads, bank and headland.
// The colours of the camp tents replace the round wagons absent from the pack.
export const settlements = {
  drovers: [644, 890, 16],
  mill: [752, 870, 14],
  wreck: [887, 986, 14],
  ferry: [436, 877, 13],
  shepherd: [821, 897, 5],
  digger: [459, 941, 5],
} as const;
export type Settlement = keyof typeof settlements;
type Stamp = readonly [number, number, string, string?];
const lamp = 'prop_village_lamp_yard',
  stores = 'prop_camp_stores',
  table = 'prop_village_picnic_table';
const tent = 'prop_camp_bunk_tent',
  wagon = 'prop_isle_wagon',
  house = 'building_willow_fisher_house';
const bench = 'prop_village_bench_north',
  crate = 'prop_isle_crate',
  board = 'prop_village_notice_board';
const stamps: Record<Settlement, readonly Stamp[]> = {
  drovers: [
    [-10, -4, wagon],
    [-3, -7, tent, 'yellow'],
    [4, -7, tent, 'blue'],
    [-13, 1, tent, 'red'],
    [-11, 8, wagon],
    [2, -3, board],
    [-3, 5, table],
    [0, 5, table],
    [3, 5, table],
    [-7, 1, 'prop_camp_kitchen'],
    [-10, 2, 'prop_village_woodpile'],
    [12, -4, stores],
    [14, 7, 'prop_camp_trough'],
    [6, 7, 'prop_village_hay_cart'],
    [-6, -4, crate],
    [4, 3, lamp],
    [-5, 4, lamp],
    [11, 0, 'prop_camp_picket_line'],
    [13, -1, 'prop_camp_picket_line'],
    [13, 5, 'prop_camp_picket_line'],
    [13, 2, 'prop_camp_trough'],
  ],
  mill: [
    [-1, -2, house],
    [5, -2, 'scenery_village_waterwheel', 'run'],
    [-8, -3, 'building_cf_barn'],
    [3, 2, 'scenery_village_millstone', 'run'],
    [-5, -2, board],
    [-10, 2, 'prop_isle_washing'],
    [-5, 4, 'prop_isle_mug_table'],
    [-2, 3, bench],
    [-13, 4, 'prop_village_handcart'],
    [2, -1, 'prop_cf_barrel', 'closed'],
    [-11, -1, stores],
    [-13, -3, 'prop_isle_hen_house'],
    [1, 2, lamp],
    [-7, 2, lamp],
  ],
  wreck: [
    [0, -3, 'prop_north_wreck'],
    [-3, -2, 'prop_village_flower_box'],
    [4, -1, 'prop_village_flower_tub'],
    [-7, -3, 'prop_isle_washing'],
    [-7, 2, 'prop_camp_kitchen'],
    [-7, 5, table],
    [5, 2, 'prop_village_boat_upturned'],
    [8, -1, 'prop_village_net_rack'],
    [9, 3, 'prop_village_anchor'],
    [-3, 1, board],
    [-11, 0, stores],
    [7, -5, 'prop_cf_barrel', 'closed'],
    [9, -5, crate],
    [12, 1, tent, 'plain'],
    [4, 5, bench],
    [0, 10, 'prop_village_rowboat_red', 'idle'],
    [-5, 3, lamp],
    [2, 2, lamp],
  ],
  ferry: [
    [1, -3, house],
    [-3, 0, 'prop_isle_ferry_bell'],
    [4, 0, bench],
    [7, -2, 'prop_village_net_rack'],
    [-4, 4, 'prop_village_lamp_quay'],
    [6, 3, 'prop_village_boat_upturned'],
    [10, 1, tent, 'plain'],
    [-11, -5, 'prop_isle_ferry'],
    [12, -3, 'prop_village_woodpile'],
    [1, 5, 'prop_isle_mug_table'],
    [10, 5, 'prop_isle_signpost'],
    [5, -1, 'prop_village_flower_tub'],
    [7, -4, stores],
    [2, 0, lamp],
  ],
  shepherd: [
    [-3, -1, tent, 'yellow'],
    [2, 1, lamp],
    [0, -2, 'prop_camp_trough'],
  ],
  digger: [
    [-2, -2, tent, 'plain'],
    [2, 1, lamp],
    [3, -2, crate],
  ],
};

export const thresholds = [
  [634, 887],
  [641, 884],
  [648, 884],
  [631, 892],
  [633, 899],
  [751, 869],
  [744, 868],
  [887, 985],
  [899, 988],
  [437, 875],
  [446, 879],
  [818, 897],
  [457, 940],
] as const;

export function shorePlaces(cells: Record<string, MapDocumentV3CellOverride>): NorthPiece[] {
  const result: NorthPiece[] = [];
  const land = { slot: 'land', family: 'green' } as const;
  for (const key of Object.keys(stamps) as Settlement[]) {
    const [cx, cy] = settlements[key];
    const at = (x: number, y: number) => `${cx + x},${cy + y}`;
    const path = (x: number, y: number) => {
      const point = at(x, y),
        cell = cells[point];
      if (!cell || cell.surface === 'water') throw Error('Shore path leaves dry ground at ' + point);
      cells[point] = { ...cell, parts: [land, { slot: 'path:dirt', family: 'green' }] };
    };
    const line = (x: number, y: number, endX: number, endY: number) => {
      const length = Math.max(Math.abs(x - endX), Math.abs(y - endY));
      for (let i = 0; i <= length; ++i) path(Math.round(x + ((endX - x) * i) / length), Math.round(y + ((endY - y) * i) / length));
    };
    if (key === 'drovers') {
      // Bring the two cart tracks through a single opening beside the trough.
      for (let y = -5; y <= 8; y++) for (let x = -11; x <= 15; x++) cells[at(x, y)] = { surface: 'grass', biome: 'meadow', parts: [land] };
      line(-12, 5, 0, 1);
      line(0, 1, 15, 1);
      line(7, -6, 7, 1);
      line(7, 1, 10, 9);
      line(-3, -6, -3, 2);
      line(4, -6, 4, 1);
      line(-10, -3, -4, -3);
      line(-4, -3, -3, -3);
      line(-8, 4, -8, 6);
      line(-8, 6, 6, 6);
      line(6, 6, 7, 1);
    } else if (key === 'mill') {
      // A spring pool behind the wheel, clear of the cart road and the ford.
      for (let y = -10; y <= -1; ++y)
        for (let x = 5; x <= 11; ++x) {
          if (((x - 8) / 3.6) ** 2 + ((y + 5) / 5.4) ** 2 < 1) cells[at(x, y)] = { surface: 'water', biome: 'freshwater', parts: [land] };
        }
      line(-1, -1, -1, 5);
      line(-8, -2, -8, 0);
      line(-8, 0, -1, 1);
      line(0, 1, 1, 1);
    } else if (key === 'wreck') {
      for (let y = -6; y <= 6; ++y)
        for (let x = -13; x <= 13; ++x) {
          if (Math.abs(x) + y * -2 < 20) cells[at(x, y)] = { surface: 'sand', biome: 'beach', parts: [land] };
        }
      line(0, -7, 3, -6);
      line(3, -6, 3, 0);
      line(3, 0, 0, 0);
      line(0, 0, -8, 0);
      line(3, 0, 10, 0);
    } else if (key === 'ferry') {
      line(1, -2, 1, 1);
      line(-8, -2, -4, 1);
      line(-4, 1, 1, 1);
      line(1, 1, 7, 7);
      line(7, 7, 14, 7);
    }
    for (const [x, y, asset, name = 'base'] of stamps[key])
      result.push({
        tileX: cx + x,
        tileY: cy + y,
        asset,
        layer: 'objects',
        solid: true,
        visual: name === 'run' || name === 'idle' ? { kind: 'animation', name } : { kind: 'state', name, frameIndex: 0 },
      });
  }
  return result;
}
