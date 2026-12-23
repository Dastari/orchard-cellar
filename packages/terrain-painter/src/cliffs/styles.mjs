/** The kinds of cliff. One entry = one look; the painter is the same for all. */
import { crag, layers, columns, cavern } from './facade.mjs';
import * as R from './ramps.mjs';
export * from './ramps.mjs';
const { GREY, HONEY, UMBER, LOAM, SLATE, MOSS, GRANITE, HEATH, SANDSTONE, TERRA, PALE, DUNES, DRY, BASALT, ASHES, EMBER, CHALK, CAVE, DAMP, TURF: G } = R, M = { foliage: R.FOLIAGE, pink: R.PINK, yellow: R.YELLOW }, memo = f => { let v; return () => (v ??= f()); };
export const STYLES = {
  /** Green hills, direction 1: broken grey crag. */
  crag: memo(() => ({ name: 'crag', rock: crag([GREY, G], { seed: 3, moss: .6 }), turf: G, side: GREY, bush: M.foliage, flower: M.pink, dress: { foot: 1, crest: 1, lip: 1, vine: .7, tuft: 1 } })),
  /** The tower hill and other dark pine land: wet slate, deep moss, ferns. */
  forest: memo(() => ({ name: 'forest', rock: crag([SLATE, MOSS], { seed: 8, moss: 1.1, mossy: .75, wide: [30, 90], dull: .3 }), turf: G, side: SLATE, leaf: MOSS, bush: MOSS, loose: [SLATE, MOSS], stones: { moss: 1 }, grown: .5, hang: 13, dress: { foot: 1.4, crest: 1.2, lip: 1.2, vine: 1.1, tuft: .9, big: 46 } })),
  /** Green hills, direction 2: warm beds of stone under brown earth. */
  layers: memo(() => ({ name: 'layers', rock: layers([HONEY, G, UMBER], { seed: 4, mix: [0, 0, 2] }), turf: G, side: HONEY, earth: { d: 7, ramp: LOAM }, bush: M.foliage, flower: M.yellow, loose: [HONEY, G], stones: { flat: 1, gable: 0, cuts: 0 }, dress: { foot: .8, crest: .7, lip: .5, vine: 1, tuft: 1.3 } })),
  /** High mountain: pale cold granite in big slabs, scree at the foot, hardly a plant. */
  mountain: memo(() => ({ name: 'mountain', rock: crag([GRANITE, HEATH], { seed: 21, moss: .35, mossy: .12, wide: [44, 118], tall: [56, 128], small: .4, top: 8, gable: .42, lean: .14, dull: .3 }), turf: HEATH, side: GRANITE, grown: .3, hang: 5, leaf: HEATH, bush: HEATH, dress: { foot: 2, crest: 1.6, lip: 1.4, vine: 0, tuft: .35, big: 52 } })),
  /** Desert: sandstone in thick coloured beds, worn hollow by the wind, sand blown against the foot. */
  desert: memo(() => ({ name: 'desert', rock: layers([SANDSTONE, DUNES, TERRA, PALE], { seed: 9, mix: [0, 0, 2, 0, 3, 0, 2], thick: [8, 24], len: [60, 190], wave: 7, moss: 0, jut: .34, hollow: .3, start: 3 }), turf: DUNES, grassy: false, side: SANDSTONE, grown: .34, hang: 4, leaf: DRY, bush: DRY, loose: [SANDSTONE, DUNES], stones: { flat: 1, gable: 0, cuts: 0 }, dress: { foot: .8, crest: .8, lip: .7, vine: 0, tuft: .5, big: 40 } })),
  /** Cinderwake: basalt columns, broken plates, fire deep in the cracks. */
  basalt: memo(() => ({ name: 'basalt', rock: columns([BASALT, ASHES, EMBER], { seed: 5, glow: 2, wide: [10, 24], plates: 8 }), turf: ASHES, grassy: false, side: BASALT, grown: .3, hang: 3, foot: 0, loose: [BASALT, ASHES], stones: { flat: 1, facet: .5 }, dress: { foot: 1.3, crest: 1.3, lip: .8, vine: 0, tuft: 0, big: 38 } })),
  /** Sea cliffs: pale rock, dark and wet at the foot, weed and shells up to the tide line. */
  sea: memo(() => ({ name: 'sea', rock: crag([CHALK, G], { seed: 33, moss: .4, mossy: .16, wide: [40, 110], tall: [40, 96], small: .5, top: 6, gable: .22, dull: .25 }), turf: G, side: CHALK, wet: 17, weed: MOSS, foot: false, leaf: G, bush: M.foliage, flower: M.pink, dress: { foot: 1.5, crest: 1, lip: .9, vine: .5, tuft: .5, big: 44 } })),
  /** Cave rock: swollen dark stone, wet streaks. */
  cave: memo(() => ({ name: 'cave', rock: cavern([CAVE, CAVE, DAMP], { seed: 6, damp: 2, wide: [38, 112] }), turf: { rgb: CAVE.rgb.slice(1) }, grassy: false, hang: 3, grown: .1, side: CAVE, foot: false, loose: [CAVE, CAVE], dress: { foot: 1.4, crest: 1.6, lip: .6, vine: 0, tuft: 0, big: 34 } })),
};
