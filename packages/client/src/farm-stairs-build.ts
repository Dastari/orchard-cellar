import type { FarmLand } from '@orchard/sim/farm-land';
import type { FarmPlotPlace } from '@orchard/sim/farm-land-plots';
import type { FarmTile } from '@orchard/sim/farm-site';
import { FARM_STAIRS, farmStairAt, farmStairPrice, farmStairSteps, farmStairTiles, isFarmStairClimb, isFarmStairKind, type FarmStair, type FarmStairKind, type FarmStairRefusal } from '@orchard/sim/farm-stairs';
import type { HomesteadBuildPaletteEntry } from '@orchard/ui';

/**
 * Own stairs in build mode (wiki: Roadmap/Farms From the Land). They are no item: one points at a cliff and pays with beams and planks or cut stone. What is
 * shown is asked of the same functions the world asks, so a green stair is a stair one can build.
 */
export interface FarmStairRow extends FarmTile { readonly id: number; readonly spaceId: number; readonly kind: string; readonly climb: string }
export const farmStairsOf = (rows: Iterable<FarmStairRow>): readonly (FarmStair & { readonly id: number })[] => [...rows].flatMap(({ id, kind, climb, tileX, tileY }) => isFarmStairKind(kind) && isFarmStairClimb(climb) ? [{ id, kind, climb, tileX, tileY }] : []);

const PREFIX = 'farm_stair_';
/** Name in the build menu, for lack of an item. */
export const farmStairEntryKind = (kind: FarmStairKind): string => PREFIX + kind;
/** Which stair a choice of the build menu is; null for everything else. */
export const farmStairOfEntry = (entry: string): FarmStairKind | null => { const kind = entry.startsWith(PREFIX) ? entry.slice(PREFIX.length) : ''; return isFarmStairKind(kind) ? kind : null; };
const KINDS = Object.keys(FARM_STAIRS) as readonly FarmStairKind[];
/** Named with what one step of height costs: they are paid in material, so there is no item that says it. */
const WORDS: Readonly<Record<string, string>> = { beam: 'beams', plank: 'planks', cut_stone: 'cut stone' };
export const FARM_STAIR_ENTRIES: readonly HomesteadBuildPaletteEntry[] = KINDS.map(kind => ({ itemKind: farmStairEntryKind(kind), displayName: `${FARM_STAIRS[kind].displayName} (${FARM_STAIRS[kind].price.map(({ itemKind, quantity }) => `${quantity} ${WORDS[itemKind] ?? itemKind}`).join(', ')})`, layer: 'prop', iconAnimation: 'base' }));
/** The material a stair is known by in the menu. */
export const farmStairIcon = (entry: string): string | null => { const kind = farmStairOfEntry(entry); return kind === null ? null : FARM_STAIRS[kind].price[0]!.itemKind; };
/** For how many flights of one step the bags hold material. */
export const farmStairCounts = (carried: Readonly<Record<string, number>>): Readonly<Record<string, number>> => Object.fromEntries(KINDS.map(kind => [farmStairEntryKind(kind),
  Math.min(...farmStairPrice(kind, 1).map(({ itemKind, quantity }) => Math.floor((carried[itemKind] ?? 0) / quantity)))]));

export interface FarmStairGround { readonly land: FarmLand; readonly bare: FarmLand; readonly plot: FarmPlotPlace }
export interface FarmStairPreview { readonly stair: FarmStair; readonly refusal: FarmStairRefusal | null; readonly tiles: readonly FarmTile[]; readonly price: readonly { readonly itemKind: string; readonly quantity: number }[] }
/** The stair that a click on this tile would build. */
export function farmStairPreview(farm: FarmStairGround, kind: FarmStairKind, tile: FarmTile, facing: string, house: FarmTile | null): FarmStairPreview {
  const { stair, refusal } = farmStairAt(farm, kind, tile, facing, house), steps = Math.max(1, refusal === null ? farmStairSteps(farm.land, farm.plot, stair) : 0);
  return { stair, refusal, tiles: refusal === null ? farmStairTiles(stair, steps) : [tile], price: farmStairPrice(kind, steps) };
}
/** The own stair that lies on this tile. */
export const farmStairOver = <S extends FarmStair>(farm: FarmStairGround, stairs: readonly S[], { tileX, tileY }: FarmTile): S | null =>
  stairs.find(stair => farmStairTiles(stair, farmStairSteps(farm.bare, farm.plot, stair)).some(tile => tile.tileX === tileX && tile.tileY === tileY)) ?? null;

const AHEAD = { up: [0, -1], right: [1, 0], left: [-1, 0] } as const;
/** Each tile of the stair at its height, and an arrow the way up. */
export function drawFarmStairPreview(context: CanvasRenderingContext2D, { stair, refusal, tiles }: FarmStairPreview, lift: (tileX: number, tileY: number) => number, cameraX: number, cameraY: number, scale: number): void {
  const size = 16 * scale, [dx, dy] = AHEAD[stair.climb];
  context.save();
  context.lineWidth = Math.max(1, scale);
  for (const { tileX, tileY } of tiles) {
    const x = Math.round((tileX * 16 - cameraX) * scale), y = Math.round((tileY * 16 - lift(tileX, tileY) - cameraY) * scale), middleX = x + size / 2, middleY = y + size / 2, long = size / 5;
    context.fillStyle = refusal === null ? 'rgba(92, 199, 102, 0.38)' : 'rgba(190, 48, 61, 0.44)';
    context.strokeStyle = refusal === null ? '#9df38c' : '#ff6671';
    context.fillRect(x, y, size, size);
    context.strokeRect(x, y, size, size);
    if (refusal !== null) continue;
    context.beginPath();
    context.moveTo(middleX - (dx - dy) * long, middleY - (dy + dx) * long);
    context.lineTo(middleX + dx * long, middleY + dy * long);
    context.lineTo(middleX - (dx + dy) * long, middleY - (dy - dx) * long);
    context.stroke();
  }
  context.restore();
}
