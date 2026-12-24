/** The kinds of cliff. One entry = one look; the painter is the same for all. */
import { crag, layers, columns, cavern } from './facade.mjs';
import * as N from './lands.mjs'; import * as Q from './wild.mjs'; import * as R from './ramps.mjs';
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
  /** Snow land: cold blue granite, a thick edge of snow, icicles, old ice in the wall, snow blown against the foot. */
  snow: memo(() => ({ name: 'snow', calm: 14, rock: N.snowRock(), turf: R.SNOW, grassy: false, soft: true, lip: k => k < .5 ? 4 : k < .72 ? 3 : k < .9 ? 1 : 0, side: R.SNOWROCK, grown: .3, hang: 11, leaf: R.SNOW, bush: R.SNOW, loose: [R.SNOWROCK, R.SNOW], stones: { moss: 1.5 }, plant: N.heap, hangs: N.icicles, dress: { foot: 1.2, crest: .9, lip: .8, vine: 1.1, tuft: .5, big: 48 } })),
  /** Swamp: soft black lumps full of roots, moss beards from the edge, reeds at the foot. */
  swamp: memo(() => ({ name: 'swamp', calm: 14, rock: N.bogRock(), turf: R.BOGLEAF, side: R.BOGROCK, earth: { d: 8, ramp: R.BOGWOOD }, grown: .4, hang: 12, leaf: R.BOGLEAF, bush: R.BOGLEAF, loose: [R.BOGROCK, R.BOGLEAF], stones: { moss: 1.2 }, plant: N.reeds, hangs: N.beard, dress: { foot: .9, crest: .8, lip: .7, vine: 2.4, tuft: .8, big: 34 } })),
  /** Jungle: tall ribs of limestone under red earth, curtains of lianas, big leaves. */
  jungle: memo(() => ({ name: 'jungle', calm: 14, rock: N.ribRock(), turf: R.JADE, side: R.LIANA, earth: { d: 5, ramp: R.REDEARTH }, grown: .42, hang: 14, leaf: R.JADE, bush: R.JADE, flower: R.ORCHID, loose: [R.LIANA, R.JADE], stones: { moss: 1.2 }, plant: N.bigLeaves, hangs: N.lianas, dress: { foot: 1, crest: 1, lip: .8, vine: 2, tuft: 1.1, big: 40 } })),
  /** Giant mushrooms: swollen violet lumps with pale threads in the joints, shelves of fungus. */
  mushroom: memo(() => ({ name: 'mushroom', calm: 14, rock: N.swollenRock(), turf: R.SHROOMS, side: R.SWOLLEN, grown: .4, hang: 8, leaf: R.SHROOMS, bush: R.SHROOMS, loose: [R.SWOLLEN, R.SWOLLEN], plant: N.shrooms, hangs: N.webs, grows: { often: .0032, room: 84, draw: N.brackets }, dress: { foot: 1, crest: .9, lip: .6, vine: 1.2, tuft: .9, big: 34 } })),
  /** Ethereal land: pale blue stone in thick beds, moss in the joints, flat cut faces, pale roots over the edge. */
  hither: memo(() => ({ name: 'hither', calm: 14, rock: Q.moonRock(), turf: R.PALETURF, side: R.MOONROCK, leaf: R.SEAM, bush: R.SEAM, loose: [R.MOONROCK, R.SEAM], stones: { flat: 1, moss: 1.2, gable: .12 }, plant: Q.fern, hangs: Q.rootsOf(R.PALEWOOD), grown: .5, hang: 11, dress: { foot: 1, crest: .9, lip: .9, vine: 1.3, tuft: .9, big: 44 } })),
  /** Crystal place: dark glass with clear seams, crystals that grow out of it. */
  clamour: memo(() => ({ name: 'clamour', calm: 14, rock: Q.glassRock(), turf: R.GLASSROCK, grassy: false, side: R.GLASSROCK, leaf: R.RIM, bush: R.RIM, loose: [R.GLASSROCK, R.GLASSROCK], grown: .1, hang: 3, foot: 0, plant: Q.cluster, grows: { often: .0009, room: 170, draw: Q.druse }, dress: { foot: .9, crest: .8, lip: .5, vine: 0, tuft: .45, big: 40 } })),
  /** Dead lands: black stone, wet and worn hollow, dead roots over the edge. */
  yonder: memo(() => ({ name: 'yonder', calm: 14, rock: Q.tarRock(), turf: R.DEADSEDGE, side: R.TARSTONE, leaf: R.DEADMOSS, bush: R.DEADMOSS, loose: [R.TARSTONE, R.TARSTONE], stones: { flat: 1, gable: .16 }, hangs: Q.rootsOf(R.DEADROOT), grown: .5, hang: 14, dress: { foot: 1.2, crest: .8, lip: .9, vine: 1.7, tuft: .4, big: 46 } })),
};
