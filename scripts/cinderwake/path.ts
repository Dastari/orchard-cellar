/**
 * The ways of Cinderwake: a trodden track between stretches of the old basalt road, in place of the bright paving (owner, 24 December 2026). Pure: reads and
 * writes nothing. It changes only what lies on the ground: every height, stair and closed tile stays as it is. The quay is not part of it; the road begins
 * beside it. Lay it after the gate and the shore, whose ground it runs over, and before the forest, which keeps off it.
 */
import { MADE_WAY_LAND, normalizeMapDocumentV3, upsertCellPart, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { inIsland, key, PAVING, RAIL, readCinderGround, SPAN } from './ground.js';

const KIND: Readonly<Record<string, string>> = { '+': 'ashway', o: 'oldroad', '#': 'court' };
/** Row, first column, and a sign for each tile from there on. */
const ROWS: readonly (readonly [y: number, x: number, signs: string])[] = [
  [114, 719, '#####'], [115, 719, '#####'], [116, 711, '####'], [116, 716, '#'], [116, 718, '###########'], [117, 710, '######################'],
  [118, 710, '#####################'], [119, 710, '######################'], [120, 711, '##'], [120, 714, '##'], [120, 717, '##########'],
  [120, 728, '##'], [121, 719, '#####'], [122, 719, '#####'], [123, 719, '#####'], [124, 719, '#####'], [125, 719, '#####'], [126, 719, '#####'],
  [127, 719, '#####'], [128, 719, '#####'], [129, 719, '#####'], [130, 705, '###'], [130, 709, '###'], [130, 717, '#######'],
  [131, 705, '####################'], [132, 705, '##############'], [132, 720, '###'], [133, 705, '###'], [134, 705, '###'], [135, 705, 'ooo'],
  [136, 705, 'ooo'], [136, 728, '+++++++'], [137, 705, 'ooo'], [137, 725, '++++++++++++++'], [138, 706, 'ooo'], [138, 723, '++++++++++++++++++'],
  [139, 706, 'oooo'], [139, 720, '+++++++'], [139, 738, '++++o'], [140, 707, 'ooo++'], [140, 718, '+++++++'], [140, 740, '+oooo'],
  [141, 708, 'o++++++++++++++'], [141, 741, 'oooooooo########oooo'], [142, 711, '+oooo+++'], [142, 743, 'oooooo########ooooooo'],
  [143, 744, 'ooooo########oooooooo+'], [144, 764, 'o++'], [145, 766, 'oo'], [146, 766, 'oo'], [147, 766, 'ooo'], [148, 766, 'ooo'], [149, 766, 'ooo'],
  [150, 766, 'ooo'], [151, 766, 'ooo'], [152, 766, 'ooo'], [153, 766, 'ooo'], [154, 766, 'ooo'], [155, 766, 'ooo'], [156, 714, '++++++++++'],
  [156, 765, 'ooo'], [157, 712, '+++++++++++++++'], [157, 763, 'oooo'], [158, 710, '+++++++'], [158, 721, '+++++++'], [158, 761, 'ooooo'],
  [159, 709, '+++++'], [159, 725, '+++++'], [159, 742, 'oooooo##########ooooooo'], [160, 708, '++++'], [160, 728, '++++'],
  [160, 739, '+oooooooo##########oooooo'], [161, 708, '+++'], [161, 729, '+++++++++++oooooooo##########ooo'], [162, 707, '+++'],
  [162, 732, '++++++++oo'], [163, 706, '+++'], [163, 735, '++++'], [164, 701, '++++++++'], [165, 699, '+++++++++'], [166, 697, 'o++++'],
  [166, 706, '+++'], [167, 696, 'ooo'], [167, 706, '++++'], [168, 696, 'oo'], [168, 707, '+++++'], [169, 695, 'oo'], [169, 708, '++++++'],
  [170, 695, 'oo'], [170, 709, '++++++++'], [170, 723, '+++++++++++++'], [171, 695, 'oo'], [171, 711, '+++++++++++++++++++++++++++++'], [172, 694, 'oo'],
  [172, 714, '++++++++++++'], [172, 731, '++++++++++++++++'], [173, 692, 'ooo'], [173, 736, '++++++++++ooo'], [174, 691, 'oooo'],
  [174, 739, '+++++++oooo'], [175, 675, 'oooooo########ooooo'], [175, 748, 'oo'], [176, 670, '+++oooooooo########oooo'], [176, 748, 'oo'],
  [177, 668, '+++++oooooooo########ooo'], [177, 748, 'oo'], [178, 666, '++++++'], [178, 748, '++'], [179, 666, '++++'], [179, 748, '++'],
  [180, 665, '++++'], [180, 748, '++'], [181, 664, '++++'], [181, 748, 'o++'], [182, 664, '+++'], [182, 749, 'o+'], [183, 663, '+++'], [183, 749, 'oo'],
  [184, 663, '+++'], [184, 749, 'oo'], [185, 662, '+++'], [185, 749, 'ooo'], [186, 662, '+++'], [186, 749, 'oo'], [187, 661, '++++'], [187, 749, 'oo'],
  [188, 660, '++++'], [188, 748, 'ooo'], [189, 658, '+++++'], [189, 748, 'ooo'], [190, 656, '++++++'], [190, 747, 'ooo'], [191, 654, 'o+++++'],
  [191, 746, 'oooo'], [192, 653, 'ooooo'], [192, 744, 'ooooooo'], [193, 652, 'ooo'], [193, 741, 'oooooo'], [193, 749, 'oo'], [194, 652, 'oo'],
  [194, 737, '+++ooooo'], [194, 749, 'ooo'], [195, 651, 'ooo'], [195, 734, '++++++ooo'], [195, 749, 'oo+'], [196, 651, 'ooo'], [196, 732, '++++++++o'],
  [196, 749, '+++'], [197, 651, 'ooo'], [197, 730, '++++++++'], [197, 749, '+++'], [198, 651, 'ooo'], [198, 729, '++++++'], [199, 651, '###'],
  [199, 685, 'oooooo'], [199, 728, '+++++'], [200, 682, '+++oooooooooooo############oooo'], [200, 727, '++++'], [201, 678, '++++++'],
  [201, 689, 'oooooooo############ooooo'], [201, 726, '++++'], [202, 670, 'o++++++++++'], [202, 692, 'ooooo############ooooooo'], [202, 725, '++++'],
  [203, 659, '#'], [203, 666, 'ooo++++++++'], [203, 711, 'oooooo'], [203, 723, '++++++++'], [204, 659, '###ooooooo++'], [204, 714, 'oooooooooo++++++++'],
  [205, 659, '###ooooo'], [205, 716, 'ooooooooo'], [205, 729, '++'], [206, 718, 'oooo'],
];
export interface WayTile { readonly x: number; readonly y: number; readonly kind: string }
export const WAY_TILES: readonly WayTile[] = ROWS.flatMap(([y, x, signs]) => [...signs].map((sign, i) => ({ x: x + i, y, kind: KIND[sign]! })));
/** Where the road crosses lava: first and last column, and the upper of its three rows. */
export const LAVA_BRIDGES: readonly (readonly [from: number, to: number, y: number])[] = [[749, 756, 141], [748, 757, 159], [681, 688, 175], [697, 708, 200]];
const PILE = 'prop_cf_quay_pile', PLANT = /blossom|shrub|sedge|crown|crystal/u;
const atBridge = (x: number, y: number): boolean => LAVA_BRIDGES.some(([from, to, top]) => x >= from - 1 && x <= to + 1 && y >= top - 1 && y <= top + 3);

export interface BuiltPath {
  readonly document: MapDocumentV3; readonly cells: number;
  /** Things that are gone: the old paving, the old bridges, and what grew where the way runs now. */
  readonly dropped: readonly string[];
  readonly goals: readonly { readonly at: readonly [number, number]; readonly what: string }[];
}
export function buildPath(map: MapDocumentV3): BuiltPath {
  const ground = readCinderGround(map), laid = new Map(WAY_TILES.map(tile => [key(tile.x, tile.y), tile])), cells = { ...map.cells };
  for (const [at, { x, y, kind }] of laid) {
    if (ground.kind(x, y) !== 'ash') throw new Error(`no ash for the way at ${at}`);
    const cell = cells[at]; if (cell === undefined) throw new Error(`no ground for the way at ${at}`);
    cells[at] = { ...cell, parts: upsertCellPart(cell.parts?.filter(({ slot }) => !slot.startsWith('path:')), { slot: `path:${kind}`, family: MADE_WAY_LAND }) };
  }
  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab.placements.map(({ assetName }) => assetName)])), dropped: string[] = [];
  const objects = map.objects.filter(({ id, prefabId, tileX, tileY, layer }) => {
    if (!inIsland(tileX, tileY)) return true;
    const names = prefabs.get(prefabId) ?? [], gone = names.includes(PAVING) || (atBridge(tileX, tileY) && names.some(name => name === SPAN || name === RAIL || name === PILE))
      || (layer !== 'ground' && laid.has(key(tileX, tileY)) && names.length > 0 && names.every(name => PLANT.test(name)));
    if (gone) dropped.push(id); return !gone;
  });
  const goals = LAVA_BRIDGES.map(([from, to, y]) => ({ at: [Math.round((from + to) / 2), y + 1] as const, what: `the bridge over the lava at ${from},${y}` }));
  return { document: normalizeMapDocumentV3({ ...map, cells, objects }), cells: laid.size, dropped, goals: [...goals, { at: [706, 134], what: 'the stairs to the gate' }, { at: [750, 196], what: 'the end of the road above the arch' }] };
}
