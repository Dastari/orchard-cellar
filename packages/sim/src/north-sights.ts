/** Places made of several pieces that belong together: a ring of stones, an avenue of baskets, a village under the snow. One gives the middle and gets the pieces, as in north-set.ts. This
 * file knows no map: whoever places a sight sees to it that the ground is free. Every sight can be walked into; no two of its pieces stand on one tile. */
import type { NorthPiece, NorthPlace } from './north-set.js';

type Row = readonly [dx: number, dy: number, asset: string, look: number | string, open?: true];
/** `look`: the number of a picture, or the name of a group that moves. `open`: people walk over it. */
const sight = (rows: readonly Row[]) => rows;
/** Stones of a ring in order from its way in, which lies in the south and is three tiles wide. */
const ring = (count: number, wide: number, deep: number, piece: (at: number) => readonly [string, number | string]): readonly Row[] => Array.from({ length: count }, (_, at) => {
  const turn = Math.PI * (.5 + .16 + at / (count - 1) * (2 - .32)); return [Math.round(Math.cos(turn) * wide), Math.round(Math.sin(turn) * deep), ...piece(at)] as const;
});
const S = 'prop_north_sight_';
export const SIGHTS = {
  /** What a storm left of a pier: posts that walk out to sea, to the south. */
  lost_pier: sight([0, 2, 4, 7, 9, 12].flatMap((dy, at): Row[] => [[-1, dy, `${S}sea_post`, `k${at % 4}`], ...(at === 1 || at === 4 ? [] : [[1, dy + at % 2, `${S}sea_post`, `k${(at + 2) % 4}`] as const])])),
  bee_field: sight([[-4, -1, `${S}hives`, 'base'], [4, -2, `${S}hives`, 'base'], [0, 2, `${S}hives`, 'base']]),
  ploughed_hill: sight([[-4, -1, `${S}furrows`, 0, true], [3, -3, `${S}furrows`, 1, true], [2, 3, `${S}furrows`, 2, true]]),
  tin_scars: sight([[-5, 0, `${S}scar`, 0, true], [3, -4, `${S}scar`, 1, true], [4, 3, `${S}scar`, 0, true]]),
  charcoal_pits: sight([[-6, -3, `${S}pit_ring`, 0, true], [0, -4, `${S}pit_ring`, 1, true], [5, -1, `${S}pit_ring`, 2, true], [-3, 1, `${S}pit_ring`, 2, true], [3, 4, `${S}pit_ring`, 0, true], [-7, 4, `${S}pit_ring`, 1, true]]),
  /** Eleven stones and the table in their middle. */
  stone_ring: sight([...ring(11, 7, 5, at => ['prop_north_standing_stone', at * 3 % 5]), [0, 0, 'prop_north_dolmen', 0]]),
  stone_ring_snow: sight(ring(5, 5, 4, at => ['prop_north_standing_stone_snow', at])),
  barrow_field: sight([[-7, -4, `${S}barrow_shut`, 0], [2, -5, `${S}barrow_blind`, 0], [8, 0, `${S}barrow_shut`, 0], [-3, 1, `${S}barrow_open`, 0], [4, 5, `${S}barrow_blind`, 0], [-8, 5, `${S}barrow_shut`, 0]]),
  drowned_lamps: sight([-9, -4, 1, 6, 11].map(dx => [dx, 0, `${S}drowned_lamp`, 'on'] as const)),
  /** Baskets on both sides of a way to the north, three tiles wide. */
  eel_avenue: sight([0, 3, 6, 9].flatMap((dy, at): Row[] => [[-2, dy, `${S}eel_pole`, `k${at % 3}`], [2, dy + 1, `${S}eel_pole`, `k${(at + 1) % 3}`]])),
  lily_pond: sight([[-3, -1, `${S}lily`, 'k0', true], [2, -2, `${S}lily`, 'k2', true], [1, 1, `${S}lily`, 'k1', true], [-2, 2, `${S}lily`, 'k1', true]]),
  noon_ring: sight(ring(9, 6, 5, at => [`${S}noon_pillar${at === 2 || at === 6 ? '_broken' : at === 4 ? '_sun' : ''}`, 0])),
  salt_pans: sight([[-5, -2, `${S}salt_heaps`, 0], [1, -3, `${S}salt_cone`, 0], [6, 0, `${S}salt_heaps`, 0], [-2, 2, `${S}salt_heaps`, 0]]),
  buried_caravan: sight([[-7, 0, `${S}saddles`, 0], [0, 0, `${S}saddles`, 0], [7, 0, `${S}saddles`, 0]]),
  dry_harbour: sight([[-6, -1, `${S}dry_boat`, 0], [4, 1, `${S}dry_boat`, 0]]),
  bell_wood: sight([[-9, -2, `${S}cap_bell`, 'base'], [0, -5, `${S}cap_bell`, 'base'], [9, -1, `${S}cap_bell`, 'base'], [-4, 4, `${S}cap_bell`, 'base'], [5, 4, `${S}cap_bell`, 'base']]),
  seat_ring: sight([...ring(7, 4, 3, at => [`${S}stump_seat`, at % 2]).filter(([dx, dy]) => dx !== 0 || dy > 0), [0, -3, `${S}stump_seat_high`, 0]]),
  yellow_steps: sight([[-2, -2, `${S}sulphur_steps`, 'base', true], [3, 2, `${S}sulphur_steps`, 'base', true]]),
  ember_lake: sight([[-4, -1, `${S}stone_swan`, 'base'], [3, -2, `${S}stone_swan_asleep`, 'base'], [1, 2, `${S}stone_swan`, 'base']]),
  slag_camp: sight([[-5, -1, `${S}slag_tent`, 0], [1, -3, `${S}slag_tent`, 0], [6, 0, `${S}slag_tent`, 0]]),
  ice_holes: sight(ring(7, 7, 5, () => [`${S}ice_hole`, 'on'])),
  snowed_village: sight([[-6, -2, `${S}snow_chimney`, 0], [-1, -4, `${S}snow_chimney_tall`, 0], [5, -2, `${S}snow_chimney_low`, 0], [-3, 2, `${S}snow_chimney_low`, 0], [3, 3, `${S}snow_chimney`, 0], [8, 2, `${S}snow_chimney_tall`, 0]]),
  ice_town: sight([[-7, -2, `${S}ice_block`, 0], [-3, -4, `${S}ice_block_wide`, 0], [3, -3, `${S}ice_block_tall`, 0], [7, -1, `${S}ice_block_low`, 0], [-5, 2, `${S}ice_block_low`, 0], [1, 2, `${S}ice_block_tall`, 0], [6, 4, `${S}ice_block_wide`, 0]]),
  crystal_crater: sight([[-5, -1, `${S}crystal`, 'on'], [0, -4, `${S}crystal_twin`, 'on'], [5, -2, `${S}crystal_low`, 'on'], [-3, 3, `${S}crystal_low`, 'on'], [4, 3, `${S}crystal_twin`, 'on']]),
  silver_curtain: sight([-4, -2, 0, 2, 4].map((dx, at) => [dx, at % 2, `${S}silver_threads`, `k${at % 2}`, true] as const)),
  bell_mud: sight([[-6, -2, `${S}sunk_bell`, 0], [1, -4, `${S}sunk_bell_small`, 0], [6, -1, `${S}sunk_bell_deep`, 0], [-2, 2, `${S}sunk_bell_small`, 0], [4, 4, `${S}sunk_bell`, 0], [-7, 4, `${S}sunk_bell_deep`, 0]]),
  /** A road from west to east with posts on both sides. */
  white_road: sight([-8, -4, 0, 4, 8].flatMap((dx, at): Row[] => [[dx, -2, `${S}white_post`, at % 3], [dx + 1, 2, `${S}white_post`, (at + 1) % 3]])),
} as const satisfies Record<string, readonly Row[]>;
export type Sight = keyof typeof SIGHTS;
export const SIGHT_NAMES = Object.keys(SIGHTS) as readonly Sight[];
export function sightPieces(sight: Sight, { tileX, tileY }: NorthPlace): readonly NorthPiece[] {
  return SIGHTS[sight].map(([dx, dy, asset, look, open]: Row) => ({
    asset, visual: typeof look === 'number' ? { kind: 'variant', name: 'base', frameIndex: look } : { kind: 'animation', name: look }, tileX: tileX + dx, tileY: tileY + dy, layer: open && !asset.endsWith('threads') ? 'ground' : 'objects', solid: !open,
  }));
}
