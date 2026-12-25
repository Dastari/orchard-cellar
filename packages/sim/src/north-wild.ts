/** What stands about in the wide lands of the north (wiki: Art/Art Bible/High Lands): trees, rocks and plants in many drawings, which of them belong to which land, and a rule that keeps two of the
 * same drawing apart. It knows no map; the pieces are placed like all others of `north-set.ts`. Trees here are scenery: nobody fells them. */
import type { NorthPiece, NorthPlace } from './north-set.js';

/** How many drawings a piece has, and whether its foot stops people. None of them moves: a wide land is full of them, and one moving flag is worth more than a moving meadow (Art/Art Bible/What Moves). */
interface WildPiece { readonly count: number; readonly solid: boolean; /** It lies on the ground and is walked over. */ readonly flat?: true }
const LANDS = ['shore', 'wood', 'moor', 'swamp', 'desert', 'jungle', 'mushroom', 'fire', 'snow', 'pale', 'dead'] as const;
export type WildLand = (typeof LANDS)[number];
export const WILD_LANDS: readonly WildLand[] = LANDS;
const TREES = { redwood: 8, spruce: 6, snowpine: 6, cedar: 6, ash: 6, ethereal: 5, cypress: 5, willow: 4, acacia: 5, kapok: 4, dead: 5, frostbirch: 5, charred: 5, capflat: 5, capbell: 5, treefern: 4,
  rowan: 5, shorepine: 5, palm: 5, baobab: 5, fig: 4, ironwood: 5, snowoak: 5, poplar: 5, bonewood: 5, copper: 5, alder: 4, capstack: 5, pollard: 5 } as const;
export const WILD_PIECES: Readonly<Record<string, WildPiece>> = {
  ...Object.fromEntries(Object.entries(TREES).map(([kind, count]) => [`prop_north_tree_${kind}`, { count, solid: true }])),
  ...Object.fromEntries(LANDS.flatMap(land => (['low', 'mid', 'tall'] as const).map(size => [`prop_north_boulder_${land}_${size}`, { count: 4, solid: true }]))),
  prop_north_thorn: { count: 4, solid: true }, prop_north_gorse: { count: 5, solid: true }, prop_north_trunk: { count: 3, solid: true }, prop_north_stump_giant: { count: 3, solid: true },
  prop_north_heather: { count: 6, solid: false }, prop_north_fern: { count: 6, solid: false }, prop_north_bracken: { count: 4, solid: false }, prop_north_thrift: { count: 4, solid: false }, prop_north_drift: { count: 4, solid: false },
  ...Object.fromEntries(['kale', 'toadstool', 'bramble', 'marshleaf', 'agave', 'saltbush', 'bigleaf', 'orchid', 'capling', 'coral', 'emberbush', 'snowbush', 'dryrose', 'poppy', 'foxglove', 'rush', 'sedge', 'bamboo', 'curlgrass', 'ashgrass', 'rime', 'moonflower', 'glassgrass', 'bonegrass'].map(name => [`prop_north_${name}`, { count: 6, solid: false }])), prop_north_cactus: { count: 6, solid: true },
  ...Object.fromEntries(LANDS.filter(land => land !== 'shore').map(land => [`prop_north_litter_${land}`, { count: 4, solid: false, flat: true as const }])),
  prop_north_bloom: { count: 6, solid: false, flat: true }, prop_north_wrack: { count: 4, solid: false, flat: true }, prop_north_shell: { count: 6, solid: false, flat: true }, prop_north_puddle: { count: 3, solid: false, flat: true },
  prop_north_cotton: { count: 4, solid: false }, prop_north_dune: { count: 5, solid: false },
};

/** What a land is made of, with a weight each, and its large single pieces: one or two in a stretch of map, never a row. Weed along the water line (`wrack`), shells and puddles are in no list: their place is no matter of chance. */
export interface WildMix { readonly trees: readonly (readonly [asset: string, weight: number])[]; readonly rocks: readonly (readonly [asset: string, weight: number])[]; readonly plants: readonly (readonly [asset: string, weight: number])[]; readonly large: readonly string[] }
const tree = (kind: keyof typeof TREES, weight: number) => [`prop_north_tree_${kind}`, weight] as const;
const plant = (name: string, weight: number) => [`prop_north_${name}`, weight] as const;
const rocks = (land: WildLand, low: number, mid: number, tall: number) => [[`prop_north_boulder_${land}_low`, low], [`prop_north_boulder_${land}_mid`, mid], [`prop_north_boulder_${land}_tall`, tall]] as const;
const stand = (land: WildLand) => [`prop_north_tor_${land}`, `prop_north_tor_pair_${land}`, `prop_north_arch_${land}`];
export const WILD_MIX: Readonly<Record<WildLand, WildMix>> = {
  shore: { trees: [tree('ash', 5), tree('shorepine', 3), ['prop_north_thorn', 1], tree('pollard', 1)], rocks: rocks('shore', 4, 3, 2), plants: [plant('dune', 5), plant('thrift', 3), plant('gorse', 3), plant('fern', 2), plant('drift', 2), plant('kale', 3), plant('poppy', 2), plant('bloom', 3)], large: [...stand('shore'), 'prop_north_wreck'] },
  wood: { trees: [tree('redwood', 6), tree('cedar', 2), tree('spruce', 1), tree('copper', 1)], rocks: rocks('wood', 3, 3, 2), plants: [plant('fern', 6), plant('bracken', 1), plant('trunk', 1), plant('stump_giant', 1), plant('toadstool', 2), plant('foxglove', 2), plant('bramble', 2), plant('litter_wood', 5)], large: ['prop_north_hollow_tree', ...stand('wood')] },
  moor: { trees: [['prop_north_thorn', 5], tree('rowan', 3), tree('ash', 1)], rocks: rocks('moor', 4, 3, 3), plants: [plant('heather', 7), plant('bracken', 3), plant('cotton', 3), plant('gorse', 2), plant('rush', 3), plant('litter_moor', 3)], large: [...stand('moor'), 'prop_north_dolmen'] },
  swamp: { trees: [tree('cypress', 5), tree('willow', 3), tree('alder', 3), tree('dead', 1)], rocks: rocks('swamp', 4, 2, 1), plants: [plant('cotton', 4), plant('fern', 2), plant('sedge', 5), plant('marshleaf', 3), plant('rush', 2), plant('litter_swamp', 3)], large: stand('swamp') },
  desert: { trees: [tree('acacia', 5), tree('palm', 3), tree('baobab', 1), tree('dead', 1)], rocks: rocks('desert', 4, 3, 2), plants: [plant('dune', 4), plant('cactus', 2), plant('agave', 2), plant('saltbush', 4), plant('litter_desert', 4)], large: stand('desert') },
  jungle: { trees: [tree('kapok', 3), tree('treefern', 4), tree('fig', 2)], rocks: rocks('jungle', 3, 3, 2), plants: [plant('fern', 3), plant('bigleaf', 4), plant('orchid', 3), plant('bamboo', 2), plant('litter_jungle', 3)], large: stand('jungle') },
  mushroom: { trees: [tree('capflat', 4), tree('capbell', 4), tree('capstack', 3)], rocks: rocks('mushroom', 3, 2, 1), plants: [plant('capling', 5), plant('coral', 2), plant('curlgrass', 4), plant('litter_mushroom', 1)], large: stand('mushroom') },
  fire: { trees: [tree('charred', 5), tree('ironwood', 3)], rocks: rocks('fire', 4, 3, 3), plants: [plant('ashgrass', 5), plant('emberbush', 2), plant('litter_fire', 4)], large: [...stand('fire'), 'prop_north_organ_fire'] },
  snow: { trees: [tree('snowpine', 6), tree('frostbirch', 2), tree('snowoak', 2)], rocks: rocks('snow', 4, 3, 2), plants: [plant('rime', 5), plant('snowbush', 3), plant('litter_snow', 4)], large: [...stand('snow'), 'prop_north_organ_ice', 'prop_north_dolmen_snow'] },
  pale: { trees: [tree('ethereal', 5), tree('poplar', 3)], rocks: rocks('pale', 3, 2, 2), plants: [plant('glassgrass', 5), plant('moonflower', 2), plant('cotton', 1), plant('litter_pale', 3)], large: stand('pale') },
  dead: { trees: [tree('dead', 5), tree('bonewood', 3), tree('charred', 1)], rocks: rocks('dead', 4, 3, 3), plants: [plant('bonegrass', 5), plant('dryrose', 2), plant('bracken', 1), plant('litter_dead', 4)], large: stand('dead') },
};

const chance = (tileX: number, tileY: number, salt: number): number => { let h = Math.imul(tileX, 374761393) ^ Math.imul(tileY, 668265263) ^ Math.imul(salt, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** One of a weighted list for a tile: always the same for the same tile. */
export function wildChoice(list: readonly (readonly [asset: string, weight: number])[], { tileX, tileY }: NorthPlace, salt = 1): string | null {
  let left = chance(tileX, tileY, salt) * list.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [asset, weight] of list) { left -= weight; if (left < 0) return asset; }
  return list.at(-1)?.[0] ?? null;
}

/** How far one looks around for the same drawing: about one screen. */
export const WILD_VIEW = 24;
/** Gives every place its drawing: of all drawings the one whose nearest twin among the places before it is farthest away. The same list always gives the same pieces. */
export function wildPieces(places: readonly (NorthPlace & { readonly asset: string })[]): readonly NorthPiece[] {
  const used = new Map<string, { readonly tileX: number; readonly tileY: number; readonly drawing: number }[]>();
  const cell = (asset: string, x: number, y: number): string => `${asset}|${x}|${y}`;
  return places.map(({ asset, tileX, tileY }): NorthPiece => {
    const piece = WILD_PIECES[asset]; if (piece === undefined) throw new RangeError(`${asset} has no drawings to choose from`);
    const nearest = new Array<number>(piece.count).fill(WILD_VIEW), cellX = Math.floor(tileX / WILD_VIEW), cellY = Math.floor(tileY / WILD_VIEW);
    for (let y = cellY - 1; y <= cellY + 1; y += 1) for (let x = cellX - 1; x <= cellX + 1; x += 1) for (const twin of used.get(cell(asset, x, y)) ?? []) {
      nearest[twin.drawing] = Math.min(nearest[twin.drawing]!, Math.hypot(twin.tileX - tileX, twin.tileY - tileY));
    }
    const far = Math.max(...nearest), free = nearest.flatMap((distance, drawing) => distance === far ? [drawing] : []), drawing = free[Math.floor(chance(tileX, tileY, 7) * free.length)]!;
    const key = cell(asset, cellX, cellY), here = used.get(key); if (here === undefined) used.set(key, [{ tileX, tileY, drawing }]); else here.push({ tileX, tileY, drawing });
    return { asset, visual: { kind: 'variant', name: 'base', frameIndex: drawing }, tileX, tileY, layer: piece.flat ? 'ground' : 'objects', solid: piece.solid };
  });
}
