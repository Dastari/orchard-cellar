/**
 * Where everything stands in the small places of two lands: houses, stores, tables, fences, and who stands where. One gives
 * the middle of a place and gets its pieces. As in north-sights.ts and camp-stamps.ts this file knows no map, no side and no
 * story: whoever lays one down sees to it that the ground is free, and says the colour of the cloth.
 *
 * Numbers are tiles from the middle: east and south are plus. A thing is named at the middle of its front.
 */
import type { CampColour, CampSpot, CampTouch } from './camp-stamps.js';
import { joinMask } from './connected-objects.js';
import { rowPieceAt } from './north-set.js';
import { joinFeet, objectBounds, type FootBox } from './object-bounds.js';

type ObjectId = `object:${string}`;
export interface HubThing {
  readonly object: ObjectId; readonly asset: string;
  /** Rows that join by themselves have the name of their family. */
  readonly family?: string;
  /** Has cloth in the colour of its owner. */
  readonly coloured?: true;
  /** People walk over it. */
  readonly open?: true;
  readonly touch?: { readonly does: CampTouch | 'open'; /** From the worst to the best; the last one is how it stands. */ readonly looks: readonly ObjectId[] };
}
const thing = (object: string, asset: string, more: Omit<HubThing, 'object' | 'asset'> = {}): HubThing => ({ object: `object:${object}`, asset, ...more });
const same = (name: string, more: Omit<HubThing, 'object' | 'asset'> = {}): HubThing => thing(name, `prop_${name}`, more);
const looks = (...names: readonly string[]): readonly ObjectId[] => names.map((name): ObjectId => `object:${name}`);
export const HUB_THINGS = {
  bothy: same('hub_bothy'), crooked_house: same('hub_crooked_house'), stone_hut: same('hub_stone_hut'), weir_hut: same('hub_weir_hut'), pit_head: same('hub_pit_head'), bath: same('hub_bath'), horn: same('hub_horn_post'),
  beams: same('hub_beams', { touch: { does: 'fill', looks: looks('hub_beams_empty', 'hub_beams_half', 'hub_beams') } }),
  gate_of_weir: same('hub_weir_gate', { touch: { does: 'open', looks: looks('hub_weir_gate_open', 'hub_weir_gate') } }),
  scrap: same('hub_scrap', { touch: { does: 'fill', looks: looks('hub_scrap_empty', 'hub_scrap') } }),
  wagon_red: thing('hub_round_wagon_red', 'prop_hub_round_wagon'), wagon_blue: thing('hub_round_wagon_blue', 'prop_hub_round_wagon'), wagon_yellow: thing('hub_round_wagon_yellow', 'prop_hub_round_wagon'),
  tent: same('camp_bunk_tent', { coloured: true }), stores: same('camp_stores', { touch: { does: 'fill', looks: looks('camp_stores_empty', 'camp_stores_half', 'camp_stores') } }),
  kitchen: same('camp_kitchen', { touch: { does: 'light', looks: looks('camp_kitchen') } }), picket_line: same('camp_picket_line', { touch: { does: 'fill', looks: looks('camp_picket_line_empty', 'camp_picket_line') } }),
  trough: same('camp_trough', { touch: { does: 'fill', looks: looks('camp_trough_empty', 'camp_trough') } }), rack: same('camp_rack', { touch: { does: 'fill', looks: looks('camp_rack_empty', 'camp_rack') } }),
  kitchen_table: same('camp_kitchen_table'), map_table: same('camp_map_table'), bedroll: same('camp_bedroll', { open: true }), rails: same('camp_pen', { family: 'camp_pen' }), rails_gate: same('camp_pen_gate_open'),
  log_store: thing('willow_coal_shed', 'building_willow_coal_shed'), smithy: thing('willow_smithy', 'building_willow_smithy'), pole_hut: thing('willow_pole_hut', 'building_willow_pole_hut'),
  pile: same('willow_charcoal_mound', { touch: { does: 'light', looks: looks('willow_charcoal_mound') } }), cold_pile: same('willow_charcoal_mound'), river_lamp: same('north_sight_drowned_lamp'), saw_mill: thing('village_sawmill', 'scenery_village_sawmill'), great_log: thing('village_giant_log_whole', 'scenery_village_giant_log'),
  woodpile: same('village_woodpile'), board: same('village_notice_board'), bell: thing('village_bell', 'scenery_village_bell'), table: same('village_picnic_table'), bench: thing('village_bench_north', 'prop_village_bench_north'), handcart: same('village_handcart'), hay_cart: same('village_hay_cart'),
  small_table: same('isle_mug_table'), washing: same('isle_washing'), pedlar: same('isle_wagon'), hen_house: same('isle_hen_house'), crate: same('isle_crate'), signpost: same('isle_signpost'),
  inn: thing('willow_inn', 'building_willow_inn'), tar_shed: thing('willow_net_shed', 'building_willow_net_shed'), low_house: thing('willow_fisher_house', 'building_willow_fisher_house'), barn: thing('barn', 'building_cf_barn'), ship_ashore: same('north_wreck'),
  jetty: same('cinder_harbour_jetty_along', { open: true }), rowboat_red: same('village_rowboat_red'), rowboat_blue: same('village_rowboat_blue'), boat_upturned: same('village_boat_upturned'), ferry_boat: same('isle_ferry'), ferry_bell: same('isle_ferry_bell'),
  crane: thing('willow_crane', 'prop_willow_crane'), net_rack: same('village_net_rack'), anchor: same('village_anchor'), quay_lamp: same('village_lamp_quay'), barrel: thing('barrel', 'prop_cf_barrel'), flower_box: same('village_flower_box'), flower_tub: same('village_flower_tub'),
  mill_wheel: thing('village_waterwheel', 'scenery_village_waterwheel'), millstone: thing('village_millstone', 'scenery_village_millstone'),
} as const satisfies Record<string, HubThing>;
export type HubThingName = keyof typeof HUB_THINGS;
/** Pieces of the high lands of which one chooses a picture by its number, or by the name of a group that moves. */
type Wild = readonly [x: number, y: number, asset: string, look: number | string, open?: true];
/** The upper left and the lower right corner; `gaps` are tiles left out. */
interface Fence { readonly of: 'rails' | 'wall'; readonly from: readonly [number, number]; readonly to: readonly [number, number]; readonly gaps: readonly (readonly [number, number])[] }
export interface HubPerson { readonly job: string; readonly facing: 'up' | 'down' | 'left' | 'right'; readonly at: readonly [number, number] }
export interface HubLayout {
  readonly title: string; readonly land: 'shore' | 'wood' | 'moor';
  readonly things: readonly (readonly [x: number, y: number, name: HubThingName])[];
  readonly wild: readonly Wild[];
  readonly fences?: readonly Fence[];
  readonly people: readonly HubPerson[];
  readonly beasts?: readonly (readonly [x: number, y: number, kind: 'horse' | 'sheep' | 'pig' | 'cow'])[];
  /** Middle lines of the ways that lead in, two tiles wide. */
  readonly ways: readonly (readonly (readonly [number, number])[])[];
  /** Ground that many feet have worn bare: middle and half width and depth of an oval. */
  readonly worn: readonly (readonly [x: number, y: number, wide: number, deep: number])[];
  /** Water, as rectangles of tiles: from the upper left to the lower right corner. */
  readonly water?: readonly (readonly [number, number, number, number])[];
  /** Rows north of this one lie `steps` storeys higher. */
  readonly edge?: { readonly north: number; readonly steps: number };
  /** Ground that has to stay free for a while longer. */
  readonly keep?: readonly (readonly [number, number])[];
}
const who = (job: string, x: number, y: number, facing: HubPerson['facing'] = 'down'): HubPerson => ({ job, facing, at: [x, y] });
export const HUB_LAYOUTS = {
  /** An inn, a shed and a store along one quay, two piers, a crane, and horses for whoever goes inland. */
  north_quay: { title: 'North Quay', land: 'shore',
    things: [[-9, -3, 'inn'], [2, -3, 'low_house'], [9, -3, 'tar_shed'], [-2, -1, 'board'], [4, 3, 'crane'], [-10, 4, 'net_rack'], [-6, 4, 'quay_lamp'], [9, 4, 'quay_lamp'], [-13, 3, 'crate'], [-14, 2, 'barrel'], [7, 1, 'crate'], [8, 2, 'barrel'], [-6, 1, 'bench'], [14, 0, 'picket_line'], [14, 3, 'trough'], ...[6, 7, 8, 9, 10, 11].flatMap((y) => [[-3, y, 'jetty'], [-2, y, 'jetty'], [7, y, 'jetty'], [8, y, 'jetty']] as const), [-6, 9, 'rowboat_red'], [4, 10, 'rowboat_blue'], [11, 8, 'rowboat_blue']],
    wild: [], people: [who('harbour master', 0, 0), who('innkeeper', -9, -1), who('stable keeper', 11, 1, 'right')], beasts: [[13, 1, 'horse'], [15, 1, 'horse']], water: [[-20, 6, 20, 14]], worn: [[0, 1, 6, 2.6], [12, 1, 4, 2]], ways: [[[0, 1], [5, -1], [5, -12]], [[-16, 0], [14, 1]]] },
  /** Wagons round one long table, and a pen that has been empty for too long. */
  drovers_camp: { title: "Drovers' Camp", land: 'shore',
    things: [[-10, -4, 'wagon_red'], [-3, -7, 'wagon_yellow'], [5, -7, 'wagon_blue'], [-13, 1, 'wagon_blue'], [-11, 7, 'wagon_yellow'], [2, -3, 'board'], [-3, 5, 'table'], [0, 5, 'table'], [3, 5, 'table'], [-6, 2, 'kitchen'], [-9, 3, 'woodpile'], [9, -3, 'stores'], [12, 7, 'trough'], [6, 7, 'hay_cart'], [-6, -3, 'crate']],
    wild: [], fences: [{ of: 'rails', from: [8, 0], to: [15, 5], gaps: [[8, 3]] }], people: [who('head drover', 0, 0), who('camp cook', -4, 3, 'left'), who('young drover', 6, 2, 'right')], beasts: [[12, 3, 'cow'], [5, 0, 'horse']], worn: [[-1, 2, 7, 3.6]], ways: [[[0, 11], [0, 7], [-6, 6], [0, 1]], [[0, 1], [6, 3], [6, -4], [16, -4]]] },
  /** One house, one wheel in the brook, one stone, and a line of washing down the middle of a quarrel. */
  upper_mill: { title: 'Upper Mill', land: 'shore',
    things: [[-1, -2, 'low_house'], [5, -2, 'mill_wheel'], [-8, -3, 'barn'], [3, 2, 'millstone'], [-4, 0, 'board'], [-10, 2, 'washing'], [-5, 5, 'small_table'], [3, 5, 'bench'], [-12, 5, 'handcart'], [2, -1, 'barrel'], [-10, -1, 'stores'], [-6, 8, 'flower_tub'], [-13, -3, 'hen_house']],
    wild: [], people: [who('elder miller', 0, 0), who('younger miller', -6, 2, 'left')], water: [[6, -14, 8, 14]], worn: [[-2, 1, 5, 2.2]], ways: [[[0, 11], [0, 1]], [[0, 1], [-6, 3], [-16, 3]]] },
  /** A ship high on the sand that has been lived in for so long that it has flowers. */
  ship_ashore: { title: 'Ship on the Sand', land: 'shore',
    things: [[0, -3, 'ship_ashore'], [-3, -2, 'flower_box'], [4, -1, 'flower_tub'], [-7, -3, 'washing'], [-7, 2, 'kitchen'], [-7, 5, 'table'], [5, 2, 'boat_upturned'], [8, -1, 'net_rack'], [9, 3, 'anchor'], [-3, 1, 'board'], [-11, 0, 'stores'], [7, -4, 'barrel'], [8, -4, 'crate'], [12, 1, 'tent'], [4, 5, 'bench'], [0, 10, 'rowboat_red']],
    wild: [], people: [who('captain', 0, 0), who('bosun', 6, 3, 'left'), who('ship cook', -5, 3, 'left')], water: [[-20, 8, 20, 14]], worn: [[0, 1, 5, 2], [-7, 3, 3.4, 2]], ways: [[[0, 1], [3, -1], [3, -4], [5, -12]], [[-16, 2], [0, 2], [16, 3]]] },
  /** A bench, a bell, a house, and a ferry that waits for a song. */
  ferry_house: { title: 'Ferry House', land: 'shore',
    things: [[1, -3, 'low_house'], [-3, 0, 'ferry_bell'], [4, 0, 'bench'], [7, -2, 'net_rack'], [-4, 5, 'quay_lamp'], [6, 3, 'boat_upturned'], [10, 1, 'tent'], [-9, 2, 'ferry_boat'], [12, -3, 'woodpile'], [3, 4, 'small_table'], [10, 5, 'signpost'], [5, -1, 'flower_tub']],
    wild: [[-13, -4, 'sight_eel_pole', 0], [-11, 8, 'sight_eel_pole', 0]], people: [who('ferryman', 0, 0, 'left')], water: [[-20, -14, -6, 14]], worn: [[-1, 1, 4, 2]], ways: [[[0, 1], [7, 7], [16, 7]], [[-5, 2], [0, 1]]] },
  /** A saw, three stacks of beams, log stores with beds between the logs, and a horn by which everybody falls silent. */
  timber_yard: { title: 'Timber Yard', land: 'wood',
    things: [[-10, -5, 'log_store'], [-4, -5, 'log_store'], [3, -4, 'saw_mill'], [10, -5, 'great_log'], [9, -1, 'beams'], [13, -1, 'beams'], [12, 3, 'beams'], [12, 7, 'beams'], [2, 7, 'horn'], [-3, -1, 'board'], [-9, 4, 'kitchen'], [-10, 8, 'table'], [-5, 8, 'table'], [-14, -1, 'tent'], [-14, 3, 'tent'], [-14, 7, 'tent'], [-10, 0, 'rack'], [7, 8, 'woodpile'],
      [-11, -4, 'bedroll'], [-9, -4, 'bedroll'], [-5, -4, 'bedroll'], [-3, -4, 'bedroll'], [6, -7, 'picket_line'], [10, -8, 'trough']],
    wild: [[14, -8, 'stump_giant', 0], [-16, -6, 'stump_giant', 1]],
    people: [who('leader', 0, 0), who('cook', -6, 4, 'right'), who('apprentice', 7, 3, 'left'), who('sawyer', 5, -2, 'up'), who('lent hand', -12, 2, 'right'), who('lent hand', -7, 7, 'left')], beasts: [[5, -6, 'horse']], worn: [[4, 0, 7, 3.6], [-8, 6, 4.6, 2.6]], ways: [[[0, 11], [0, 1], [8, 1]], [[0, 2], [-12, 2]]] },
  /** Two piles that smoke and a cold one, where people sit although it warms nobody. */
  charcoal_piles: { title: 'Charcoal Piles', land: 'wood',
    things: [[-4, -4, 'pile'], [2, -6, 'pile'], [9, -2, 'cold_pile'], [-9, 1, 'pole_hut'], [-7, 6, 'pole_hut'], [-1, -3, 'woodpile'], [-3, 3, 'board'], [2, 7, 'handcart'], [6, 6, 'kitchen'], [10, 7, 'table'], [13, 1, 'tent'], [13, 5, 'tent'], [7, 0, 'bedroll'], [11, 0, 'bedroll'], [-3, 7, 'crate'], [-1, 7, 'crate'], [6, -3, 'bench'], [13, -3, 'bench'], [9, 2, 'bench']],
    wild: [[-11, -4, 'sight_pit_ring', 0, true], [6, -8, 'sight_pit_ring', 1, true]], keep: [[-8, -4]],
    people: [who('oldest burner', 0, 0), who('night burner', 5, 3, 'left'), who('guest', 9, 0, 'up'), who('guest', 5, -1, 'right'), who('child', 7, -1, 'right')], worn: [[-3, -3, 4.4, 2.6], [8, 0, 4.6, 2.6], [1, 2, 4, 2]], ways: [[[-13, 4], [1, 2], [14, 3]], [[1, 2], [0, 10]]] },
  /** A house that leans, a pig with a pen of its own, and a hunter's tent at a polite distance. */
  crooked_house: { title: 'Crooked House', land: 'wood',
    things: [[0, -2, 'crooked_house'], [-3, -1, 'board'], [3, 0, 'small_table'], [-8, -3, 'hen_house'], [8, 1, 'tent'], [9, 4, 'rack'], [4, -5, 'washing'], [-2, 3, 'crate'], [-6, 5, 'rails_gate']],
    fences: [{ of: 'rails', from: [-9, 0], to: [-4, 5], gaps: [[-7, 5], [-6, 5], [-5, 5]] }],
    wild: [[-10, -5, 'stump_giant', 0], [2, 5, 'toadstool', 0, true], [-2, 6, 'fern', 1, true], [4, 7, 'fern', 3, true]],
    people: [who('owner', 0, 0), who('hunter', 6, 3, 'left')], beasts: [[-6, 2, 'pig']], worn: [[0, 0, 3.4, 1.8], [7, 3, 2.8, 1.6]], ways: [[[0, 10], [0, 1], [7, 3]]] },
  /** One hut over the water, two gates in the river, and what somebody would need for a bridge. */
  weir: { title: 'Weir', land: 'wood',
    things: [[0, -2, 'weir_hut'], [5, 0, 'gate_of_weir'], [8, 0, 'gate_of_weir'], [-4, 0, 'board'], [-6, 7, 'beams'], [-6, -3, 'woodpile'], [-1, 4, 'bench'], [-9, 1, 'tent'], [13, 5, 'tent'], [6, 4, 'river_lamp'], [8, 7, 'river_lamp'], [6, 9, 'river_lamp']],
    wild: [[-10, 6, 'mason_yard', 0], [12, 0, 'cairn', 0]], keep: [[-10, 4], [8, -4]], water: [[4, -14, 9, 14]],
    people: [who('keeper', 0, 0), who('builder', -8, 4, 'right')], worn: [[0, 1, 3.8, 2], [-7, 4, 3.6, 2]], ways: [[[-13, 3], [2, 2]], [[12, 8], [15, 3]]] },
  /** One house above, one below, a rope between them, and a bell for each. */
  rope_lift: { title: 'Rope Lift', land: 'wood',
    things: [[-7, -7, 'log_store'], [3, -6, 'bell'], [6, -8, 'small_table'], [-3, -7, 'crate'], [-5, 5, 'bell'], [-8, 6, 'small_table'], [6, 4, 'stores'], [-4, 1, 'crate'], [2, 1, 'crate'], [9, 7, 'handcart'], [-10, 2, 'woodpile'], [10, -7, 'tent']],
    wild: [[0, -5, 'lift_head', 'base']], edge: { north: -4, steps: 4 },
    people: [who('upper brother', 2, -5, 'left'), who('lower brother', -2, 4, 'up'), who('traveller', 2, 5, 'up')], worn: [[0, 2, 3.6, 2.4], [2, -6, 4, 1.6]], ways: [[[0, -5], [0, -11]], [[0, 1], [0, 10]], [[0, 5], [12, 5]]] },
  /** A low house tied down against the wind, and a fold of field stones. */
  sheep_house: { title: 'Sheep House', land: 'moor',
    things: [[0, -2, 'bothy'], [4, 0, 'board'], [6, -3, 'washing'], [9, 2, 'table'], [12, -2, 'stores'], [-2, 4, 'trough'], [10, 6, 'tent'], [-3, 7, 'small_table'], [6, 1, 'map_table']],
    fences: [{ of: 'wall', from: [-13, -4], to: [-6, 3], gaps: [[-8, -4], [-7, -4], [-6, 0], [-6, 1]] }],
    wild: [[13, -6, 'cairn', 0], [-13, 7, 'standing_stone', 1]], keep: [[-7, -4]],
    people: [who('shepherd', 0, 0), who('surveyor', 6, 3, 'left'), who('spinner', 8, 4, 'up')], beasts: [[-11, -2, 'sheep'], [-9, 0, 'sheep'], [-11, 1, 'sheep'], [-8, -1, 'sheep'], [-3, 2, 'sheep']], worn: [[0, 1, 3.8, 1.8], [8, 3, 3.6, 1.8]], ways: [[[0, 10], [0, 1], [-6, 1]], [[0, 2], [14, 3]]] },
  /** A wheel over a hole, a smithy with a heap of old iron, four small huts and one bath for everybody. */
  silver_mine: { title: 'Silver Mine', land: 'moor',
    things: [[0, -4, 'pit_head'], [8, -1, 'smithy'], [-9, 0, 'bath'], [-4, -1, 'board'], [-13, 5, 'stone_hut'], [-8, 7, 'stone_hut'], [-13, -6, 'stone_hut'], [-9, -6, 'stone_hut'], [2, 7, 'table'], [6, 8, 'kitchen'], [12, 5, 'picket_line'], [12, 7, 'handcart'], [9, 3, 'crate'], [4, 2, 'scrap']],
    wild: [[3, -5, 'tub_ore', 0], [5, -7, 'tub_ore', 0], [13, 2, 'boulder_moor_low', 0]], keep: [[-4, -6]],
    people: [who('shift boss', 0, 0), who('bath keeper', -6, 3, 'right'), who('smith', 7, 4, 'left'), who('miner', 3, -2, 'up'), who('miner', 4, 6, 'down')], beasts: [[11, 6, 'horse']], worn: [[1, -2, 5, 3], [8, 3, 4.4, 2.4], [-7, 3, 4, 1.8]], ways: [[[0, 11], [0, 1], [-6, 2]], [[0, 2], [14, 4]]] },
  /** Eight wagons round a fire, and a ninth fire apart. The ponies stand behind rails, and one is always outside. */
  wagon_halt: { title: 'Wagon Halt', land: 'moor',
    things: [[-9, -5, 'wagon_red'], [-3, -7, 'wagon_blue'], [9, -5, 'wagon_yellow'], [-12, -1, 'wagon_yellow'], [-13, 3, 'wagon_blue'], [-10, 7, 'wagon_red'], [-4, 8, 'wagon_yellow'], [0, -3, 'kitchen'], [-5, 0, 'table'], [-8, 3, 'kitchen_table'], [3, 8, 'pedlar'], [3, 4, 'small_table'], [10, 0, 'picket_line'], [13, 0, 'trough'], [10, 5, 'rails_gate'], [12, 7, 'hay_cart']],
    fences: [{ of: 'rails', from: [7, -2], to: [15, 5], gaps: [[9, 5], [10, 5], [11, 5]] }], wild: [], keep: [[4, -7]],
    people: [who('eldest', 0, 0), who('wagon cook', -6, 4, 'right'), who('pony breaker', 6, 2, 'right'), who('guest', -3, 1, 'left')], beasts: [[9, 1, 'horse'], [11, 1, 'horse'], [12, 3, 'horse'], [9, 3, 'horse'], [14, 2, 'horse'], [6, 7, 'horse']], worn: [[-3, 1, 8, 4.4]], ways: [[[0, 11], [0, 1]], [[-14, 5], [-1, 2], [6, 3]]] },
  /** One round hut, one bench, a table laid for more people than ever come. */
  stone_counter: { title: "Counter's Hut", land: 'moor',
    things: [[0, -2, 'stone_hut'], [3, 1, 'map_table'], [-4, 1, 'crate'], [-5, -2, 'woodpile'], [9, 6, 'tent']],
    wild: [[7, -3, 'standing_stone', 0], [-9, -4, 'standing_stone', 2], [-10, 4, 'standing_stone', 3], [11, 1, 'standing_stone', 4], [-3, 7, 'sight_laid_table', 0], [6, 2, 'cairn', 1], [-12, 0, 'lying_stone', 0]],
    people: [who('counter', 0, 0), who('guest', 7, 4, 'left')], worn: [[0, 0, 3, 1.6]], ways: [[[0, 1], [4, 5], [3, 11]], [[4, 5], [14, 4]]] },
} as const satisfies Record<string, HubLayout>;
export type Hub = keyof typeof HUB_LAYOUTS;
export const HUB_NAMES = Object.keys(HUB_LAYOUTS) as readonly Hub[];

export interface HubPiece extends CampSpot {
  /** What it is, or null for a piece of the high lands that has no row. */
  readonly object: ObjectId | null; readonly asset: string; readonly look: number | string | null;
  readonly family?: string; readonly mask?: number; readonly open: boolean; readonly name: string;
}
export interface HubTouchPoint extends CampSpot { readonly id: string; readonly does: CampTouch | 'open'; readonly looks: readonly ObjectId[]; readonly stand: CampSpot }
export interface PlacedHub {
  readonly pieces: readonly HubPiece[]; readonly touches: readonly HubTouchPoint[];
  readonly people: readonly (Omit<HubPerson, 'at'> & CampSpot)[]; readonly beasts: readonly (CampSpot & { readonly kind: string })[];
}
/** Ground a piece shuts, in pixels of the map. */
export function hubFeet({ asset, family, mask, open, tileX, tileY }: HubPiece): readonly FootBox[] {
  if (open) return [];
  const feet = family === undefined ? objectBounds(asset)?.feet ?? [[-8, -16, 8, 0]] : joinFeet(family, mask ?? 0) ?? [];
  return feet.map(([left, top, right, bottom]): FootBox => [tileX * 16 + 8 + left!, (tileY + 1) * 16 + top!, tileX * 16 + 8 + right!, (tileY + 1) * 16 + bottom!]);
}
/** Whether somebody can stand in the middle of a tile: feet are 8 wide and reach from 12 to 6 above the edge of their tile. */
export const hubTileFree = (feet: readonly FootBox[], { tileX, tileY }: CampSpot): boolean => feet.every(([l, t, r, b]) => r <= tileX * 16 + 4 || l >= tileX * 16 + 12 || b <= tileY * 16 + 4 || t >= tileY * 16 + 10);
const wet = ({ water = [] }: HubLayout, x: number, y: number): boolean => water.some(([left, top, right, bottom]) => x >= left && x <= right && y >= top && y <= bottom);

/** A place with its middle at `at`. */
export function placeHub(hub: Hub, at: CampSpot = { tileX: 0, tileY: 0 }, colour: CampColour = 'plain'): PlacedHub {
  const layout: HubLayout = HUB_LAYOUTS[hub], spot = (x: number, y: number): CampSpot => ({ tileX: at.tileX + x, tileY: at.tileY + y }), pieces: HubPiece[] = [];
  for (const [x, y, name] of layout.things) { const { object, asset, coloured, open }: HubThing = HUB_THINGS[name]; pieces.push({ ...spot(x, y), object: coloured && colour !== 'plain' ? `${object}_${colour}` : object, asset, look: null, open: open === true, name }); }
  for (const [x, y, asset, look, open] of layout.wild) pieces.push({ ...spot(x, y), object: null, asset: `prop_north_${asset}`, look, open: open === true, name: asset });
  for (const { of, from: [left, top], to: [right, bottom], gaps } of layout.fences ?? []) {
    const has = (x: number, y: number): boolean => x >= left && x <= right && y >= top && y <= bottom && (x === left || x === right || y === top || y === bottom) && !gaps.some(([gapX, gapY]) => gapX === x && gapY === y);
    for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) {
      if (!has(x, y)) continue;
      if (of === 'rails') pieces.push({ ...spot(x, y), object: 'object:camp_pen', asset: 'prop_camp_pen', family: 'camp_pen', mask: joinMask(true, x, y, has), look: null, open: false, name: of });
      else { const { asset, visual } = rowPieceAt('wall', has, x, y)!; pieces.push({ ...spot(x, y), object: null, asset, look: visual.kind === 'variant' ? visual.frameIndex : visual.name, open: false, name: of }); }
    }
  }
  const feet = pieces.flatMap(hubFeet), named = new Map<string, number>();
  const touches = pieces.flatMap((piece): HubTouchPoint[] => {
    const touch = (HUB_THINGS as Readonly<Record<string, HubThing | undefined>>)[piece.name]?.touch; if (touch === undefined) return [];
    const number = (named.get(piece.name) ?? 0) + 1; named.set(piece.name, number);
    const near = [[0, 1], [-1, 1], [1, 1], [-2, 1], [2, 1], [-2, 0], [2, 0], [-3, 0], [3, 0], [0, -1], [0, -2], [-3, 1], [3, 1]].map(([dx, dy]) => spot(piece.tileX - at.tileX + dx!, piece.tileY - at.tileY + dy!));
    const stand = near.find((place) => hubTileFree(feet, place) && !wet(layout, place.tileX - at.tileX, place.tileY - at.tileY));
    if (stand === undefined) throw new Error(`${hub}: nobody can reach the ${piece.name}`);
    return [{ id: `${piece.name}_${number}`, ...touch, tileX: piece.tileX, tileY: piece.tileY, stand }];
  });
  return { pieces, touches, people: layout.people.map(({ at: [x, y], ...person }) => ({ ...person, ...spot(x, y) })), beasts: (layout.beasts ?? []).map(([x, y, kind]) => ({ ...spot(x, y), kind })) };
}
