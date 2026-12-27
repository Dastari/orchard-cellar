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
// The rope walk already has its working wheel. Keep its authored number and contents.
const ROPE_WHEEL = 3_500_000_000n;
export const isPublicTool = (id: bigint): boolean => id === ROPE_WHEEL || (id >= PUBLIC_BASE && id < PUBLIC_BASE + 1_000n);
export const publicToolId = (slot: number): bigint => slot === 19 ? ROPE_WHEEL : PUBLIC_BASE + BigInt(slot);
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

const WORKING = CAMP_PIECES.filter(([kind]) => ['campfire', 'chest', 'workbench', 'furnace'].includes(kind));
/** The tiles something of the camp stands on. The tent is three tiles wide. */
const USED = [...CAMP_PIECES.map(([, dx, dy]) => [dx, dy] as const), ...CAMP_BEDS.map(dx => [dx, 2] as const), [-1, -1] as const, [1, -1] as const];

/** Whether a tree, or anything else of its height, is in the way: inside the pitch in front of the tent's back row, or with its trunk right in front of a
 * piece or a bed, two tiles for the fire, the chest and the benches. A crown may lean over the camp from further away, for it
 * opens to whoever stands under it. A free sky above every piece left hardly a place in the meadows (BUG-297). Low scenery,
 * a bush or a rock, is in the way only where a piece would stand on it. */
export function treeOverPitch(centre: IslandTile, x: number, y: number, low = false): boolean {
  const tx = x - centre.tileX, ty = y - centre.tileY;
  if (low) return USED.some(([dx, dy]) => tx === dx && ty === dy);
  // Behind the tent and beside its back corners it hides nothing.
  if (ty === -2 || (ty === -1 && Math.abs(tx) === 2)) return false;
  return inPitch(centre, x, y) || USED.some(([dx, dy]) => ty - dy === 1 && Math.abs(tx - dx) <= 1)
    || WORKING.some(([, dx, dy]) => ty - dy === 2 && Math.abs(tx - dx) <= 1);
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
  if (ground.cover?.some(p => treeOverPitch(centre, p.tileX, p.tileY, p.low))) return 'camp_cover';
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

/**
 * Stable number, host, tool, tile and placement. Outside tiles are island coordinates.
 * Inside, a named fitting already supplies both the picture and the feet in the room plan.
 * The rope walk supplies the working station itself.
 */
export const PUBLIC_TOOLS = [
  [1, 'willow_carpenter', 'workbench', 145, 399, 'outside'],
  [2, 'willow_carpenter', 'sawbench', 12, 21, 'inside'],
  [3, 'willow_carpenter', 'joiners_bench', 4, 20, 'object:furniture_joiner_bench'],
  [4, 'willow_carpenter', 'treadle_lathe', 3, 22, 'inside'],
  [5, 'willow_carpenter', 'steam_box', 22, 23, 'inside'],
  [6, 'willow_bakery', 'bread_oven', 146, 388, 'outside'],
  [7, 'willow_bakery', 'quern', 22, 24, 'inside'],
  [8, 'willow_bakery', 'mixing_tub', 19, 23, 'inside'],
  [9, 'willow_smith', 'anvil', 185, 426, 'outside'],
  [10, 'willow_smith', 'furnace', 184, 426, 'outside'],
  [11, 'willow_smith', 'forge_hearth', 15, 19, 'object:furniture_smithy_forge'],
  [12, 'willow_smith', 'quench_trough', 19, 20, 'object:furniture_smithy_tub'],
  [13, 'willow_smith', 'crucible', 14, 20, 'inside'],
  [14, 'willow_smith', 'ore_mortar', 24, 23, 'inside'],
  [15, 'willow_smith', 'sieve', 18, 22, 'inside'],
  [16, 'willow_furnisher', 'tailors_table', 21, 26, 'object:furniture_loom_upholstery'],
  [17, 'willow_furnisher', 'spinning_wheel', 15, 21, 'inside'],
  [18, 'willow_furnisher', 'hand_loom', 20, 19, 'object:furniture_loom_great'],
  [19, 'willow_rope_walk', 'furniture_ropewalk_wheel', 23, 22, 'existing'],
  [20, 'willow_barn', 'fleshing_beam', 15, 17, 'inside'],
  [21, 'willow_barn', 'tanning_vat', 13, 26, 'object:furniture_old_house_wash_tub'],
  [22, 'willow_barn', 'saddlers_bench', 18, 17, 'inside'],
  [23, 'willow_guild', 'bookbinders_bench', 4, 25, 'object:furniture_old_house_writing_desk'],
  [24, 'willow_guild', 'jewellers_bench', 21, 25, 'object:furniture_old_house_map_table'],
  [25, 'willow_inn', 'cauldron', 17, 19, 'inside'],
  [26, 'willow_barn', 'fruit_press', 19, 23, 'inside'],
  [27, 'marlow_tent', 'fermentation_cask', 3, 11, 'object:furniture_camp_barrel'],
  [28, 'farmers_union', 'cooking_fire', 21, 12, 'object:farmers_union_hearth'],
  [29, 'willow_inn', 'cooking_fire', 19, 19, 'object:furniture_inn_hearth'],
  [30, 'bob_farmhouse', 'cooking_fire', 9, 5, 'object:furniture_farm_hearth'],
] as const;

/** The room a tool stands in. It is named after its door, and the hall of the union is the one room that is called something else. */
export const publicToolSpace = (name: string): string => `space:${name === 'farmers_union' ? 'farmers_union_hall' : name}`;
const fittings = new Map(PUBLIC_TOOLS.filter(tool => tool[5].startsWith('object:')).map(tool => [publicToolId(tool[0]), tool]));
export const publicToolFitting = (id: bigint) => fittings.get(id);
