import type { FarmGround } from './farm-land-chunks.js';
import type { IslandTile } from './farm-land-plots.js';
import { farmLandRule } from './farm-land-rules.js';

/** Fixed loans, not inventory items. Never reuse a pitch's numbers, even at the same spot:
 * a late interaction or a timer from the previous visit cannot reach the new station. */
const CAMP_BASE = 10_000_000_000n;
const PUBLIC_BASE = 9_000_000_000n;
export const CAMP_OFFLINE_MICROS = 24n * 60n * 60n * 1_000_000n;
export const CAMP_PIECES = [
  ['camp_bedroll', 0, 0], ['campfire', 0, 1], ['chest', 1, 0],
  ['workbench', -2, 0], ['furnace', 2, 0],
  ['camp_tent', 0, -1], ['camp_stump_seat', 1, 1],
] as const;
export const CAMP_BEDS = [-1, 0, 1] as const;
export const campPieceId = (pitch: bigint, index: number): bigint => CAMP_BASE + pitch * 8n + BigInt(index);
export const isCampPiece = (id: bigint): boolean => id >= CAMP_BASE && id < 1_000_000_000_000n;
export const isPublicTool = (id: bigint): boolean => id >= PUBLIC_BASE && id < PUBLIC_BASE + 1_000n;
export const publicToolId = (slot: number): bigint => PUBLIC_BASE + BigInt(slot);
export const isLoan = (id: bigint): boolean => isCampPiece(id) || isPublicTool(id);

export const inPitch = (centre: IslandTile, x: number, y: number): boolean =>
  Math.abs(x - centre.tileX) <= 2 && Math.abs(y - centre.tileY) <= 2;
export const campBed = (centre: IslandTile, x: number, y: number): boolean =>
  Math.abs(x - centre.tileX) <= 1 && y === centre.tileY + 2;

/** The whole square, including the empty tiles between the pieces, must be clear. */
export const PITCH_WORDS = {
  camp_ground: 'Choose level, dry ground',
  camp_road: 'Keep the road clear',
  camp_stairs: 'Keep the stairs clear',
  camp_door: 'Keep the doorway clear',
  camp_person: 'Leave room for the people here',
  camp_board: 'Keep the notice board clear',
  camp_village: 'Pitch outside the village',
  camp_private_place: 'Keep clear of private land, doors and paths',
  camp_occupied: 'Find five by five clear tiles away from farms and other camps',
  camp_player: 'Someone is standing where a camp piece would go',
  camp_step_back: 'Step clear of the camp pieces',
  camp_exit: 'Leave a clear way out of camp',
  camp_item: 'Pick up loose items before pitching here',
  camp_cover: 'Find a clearing where nothing hides your camp',
  camp_tree: 'A tree would hide your camp. Move into a clearing',
  camp_out_of_reach: 'Move closer to pitch camp',
  camp_needs_ground: 'Choose a clearing on the island',
} as const;
export type PitchRefusal = keyof typeof PITCH_WORDS;

/** Mature trees have crowns several tiles above the trunk. Include the strip south of
 * the pitch and the shoulders of the trees immediately to either side. */
export function treeOverPitch(centre: IslandTile, x: number, y: number): boolean {
  if (inPitch(centre, x, y)) return true;
  const above = (dx: number, dy: number) => {
    const rise = y - centre.tileY - dy;
    return rise > 0 && rise <= 5 && Math.abs(x - centre.tileX - dx) <= (rise >= 4 ? 1 : 2);
  };
  return CAMP_PIECES.some(([, dx, dy]) => above(dx, dy)) || CAMP_BEDS.some(dx => above(dx, 2));
}

export function pitchRefusal(centre: IslandTile, ground: FarmGround, reserved: (x: number, y: number) => PitchRefusal | null): PitchRefusal | null {
  const { tileX, tileY } = centre;
  const level = ground.level(tileX, tileY);
  if (ground.stairs.some(s => inPitch(centre, s.lowerTileX, s.lowerTileY) || inPitch(centre, s.upperTileX, s.upperTileY))
  ) return 'camp_stairs';
  // The first island also has old brown tracks painted straight into the biome.
  for (let x = tileX - 2; x <= tileX + 2; x++) for (let y = tileY - 2; y <= tileY + 2; y++) {
    const kind = ground.kind(x, y);
    if (kind === 'dirt_terrace' || farmLandRule(kind)?.over === 'road') return 'camp_road';
  }
  if (ground.cover?.some(p => treeOverPitch(centre, p.tileX, p.tileY))) return 'camp_cover';
  if (ground.places.some(p => inPitch(centre, p.tileX, p.tileY))) return 'camp_private_place';
  for (let x = tileX - 4; x <= tileX + 4; x++) for (let y = tileY - 2; y <= tileY + 7; y++) {
    if (ground.tree(x, y) !== null && treeOverPitch(centre, x, y)) return 'camp_tree';
  }
  for (let x = tileX - 2; x <= tileX + 2; x++) for (let y = tileY - 2; y <= tileY + 2; y++) {
    const rule = farmLandRule(ground.kind(x, y));
    if (!rule?.build || !rule.inPlot || !rule.walk || ground.level(x, y) !== level) return 'camp_ground';
    if (ground.fixed?.(x, y) || ground.things?.(x, y).length) return 'camp_occupied';
    const reason = reserved(x, y);
    if (reason) return reason;
  }
  return null;
}

/** Stable numbers, independent of the order of the list. Stands are outside the named
 * doors so opening hours and permission to enter a house do not gate the first tools.
 * Last two numbers are the east and south offsets from the door (or the farm gate). */
export const PUBLIC_TOOLS = [
  [1, 'willow_carpenter', 'workbench', 1, 2], [2, 'willow_carpenter', 'sawbench', 1, 4],
  [3, 'willow_carpenter', 'joiners_bench', 6, 1], [4, 'willow_carpenter', 'treadle_lathe', -4, 3],
  [5, 'willow_carpenter', 'steam_box', -6, 2], [6, 'willow_bakery', 'bread_oven', 0, 4],
  [7, 'willow_bakery', 'quern', -2, 1], [8, 'willow_bakery', 'mixing_tub', -4, 1],
  [9, 'willow_smith', 'anvil', -3, 1], [10, 'willow_smith', 'furnace', -2, 1],
  [11, 'willow_smith', 'forge_hearth', -1, 6], [12, 'willow_smith', 'quench_trough', 2, 6],
  [13, 'willow_smith', 'crucible', -9, 1], [14, 'willow_smith', 'ore_mortar', -8, 6],
  [15, 'willow_smith', 'sieve', 8, 7], [16, 'willow_furnisher', 'tailors_table', 0, 6],
  [17, 'willow_furnisher', 'spinning_wheel', 4, 4], [18, 'willow_furnisher', 'hand_loom', 2, 6],
  [19, 'willow_rope_walk', 'furniture_ropewalk_wheel', 0, 2], [20, 'willow_barn', 'fleshing_beam', 5, 1],
  [21, 'willow_barn', 'tanning_vat', 0, 5], [22, 'willow_barn', 'saddlers_bench', 7, 1],
  [23, 'willow_guild', 'bookbinders_bench', 0, 2], [24, 'willow_guild', 'jewellers_bench', 2, 1],
  [25, 'willow_inn', 'cauldron', 4, 1], [26, 'bob_farmhouse', 'fruit_press', -2, 1],
  [27, 'marlow_tent', 'fermentation_cask', 0, 2],
] as const;
