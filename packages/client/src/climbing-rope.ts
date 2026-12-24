import { terrainElevationAt, terrainVisualProjectionRowsPerLevel } from '@orchard/engine/terrain-sampling';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import { climbTile, isClimbDirection, type ClimbDirection } from '@orchard/sim/climb';
import { CLIMBING_ROPE_ITEM, findRopePlace, reachesRope, ropeFoot, type RopePlace } from '@orchard/sim/climbing-rope';
import { TILE_SIZE_FIXED, TILE_SIZE_PIXELS as TILE, type CollisionMap, type Vec2Fixed } from '@orchard/sim/state';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';
import type { WorldInteraction } from './world-interactions.js';

/** Climbing ropes on the walls: their pictures, and the keys that hang one and take it back. Where one hangs is said by the world. */
export interface RopeRow { readonly id: bigint; readonly owner: { toHexString(): string }; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly direction: string; readonly steps: number }

type Frame = 'edge' | 'edge_back' | 'edge_right' | 'edge_left' | 'middle' | 'foot';
/** What is drawn in one go. The pieces stand on the map as if their ground were flat, and `level` lifts them all. */
export interface RopePart { readonly footY: number; readonly level: number; readonly pieces: readonly { readonly frame: Frame; readonly x: number; readonly bottom: number }[] }
/** Beside a hill the rope hangs right outside its edge. */
const BESIDE = 9.5, HOOK_BESIDE = 3.5;

/** The pieces of a rope from the ground at `level` up its wall. */
export function ropeParts({ tileX, tileY, direction, steps }: RopePlace, level: number): readonly RopePart[] {
  const x = tileX * TILE + TILE / 2, bottom = (row: number): number => (tileY + row + 1) * TILE;
  // Whoever stands on the edge stands before the hook. Whoever is at the foot of the wall, or on it, hides the rope.
  const behindEverybody = tileY * TILE + 1, run = (from: number, to: number, at: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, row) => ({ frame: 'middle' as const, x: at, bottom: bottom(from + row) }));
  // A wall on the far side of a hill cannot be seen.
  if (direction === 'down') return [{ footY: behindEverybody, level: level + steps, pieces: [{ frame: 'edge_back', x, bottom: bottom(0) }] }];
  if (direction === 'up') return [
    { footY: behindEverybody, level: level + steps, pieces: [{ frame: 'edge', x, bottom: bottom(0) }] },
    { footY: bottom(0) + .5, level, pieces: [...run(1 - steps, 0, x), { frame: 'foot', x, bottom: bottom(1) }] },
  ];
  const side = direction === 'left' ? 1 : -1, at = x + side * BESIDE;
  return [{ footY: behindEverybody, level, pieces: [{ frame: side > 0 ? 'edge_right' : 'edge_left', x: x + side * HOOK_BESIDE, bottom: bottom(-steps) }, ...run(1 - steps, -1, at), { frame: 'foot', x: at, bottom: bottom(0) }] }];
}

/** The place of a rope if its wall still stands there as when it was hung. */
export function ropeOnWall(terrain: TerrainArray, row: RopeRow): { readonly place: RopePlace; readonly level: number } | null {
  if (!isClimbDirection(row.direction)) return null;
  const place = { tileX: row.tileX, tileY: row.tileY, direction: row.direction, steps: row.steps }, foot = ropeFoot(place), level = terrainElevationAt(terrain, foot.tileX, foot.tileY);
  return terrainElevationAt(terrain, row.tileX, row.tileY) - level === row.steps ? { place, level } : null;
}

export interface RopeScene {
  readonly context: CanvasRenderingContext2D; readonly terrain: TerrainArray; readonly spaceId: number;
  readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  readonly visible: (x: number, y: number) => boolean;
  readonly enqueue: (x: number, footY: number, item: WorldDepthItem, sampleY: number, receiver: undefined, shadowY: undefined, shadow: undefined, hanging: { readonly level: number; readonly lift: number }) => void;
}
interface Host { readonly rows: () => Iterable<RopeRow>; readonly hang: () => void; readonly take: (id: bigint) => void }

export class ClimbingRopes {
  private art: LoadedAsset | undefined;
  private asked = false;
  constructor(private readonly host: Host, private readonly load: (name: string) => Promise<LoadedAsset> = loadGeneratedAsset) {}

  private picture(): LoadedAsset | undefined {
    if (!this.asked) {
      this.asked = true;
      this.load('prop_climbing_rope').then(art => { this.art = art; }).catch(() => { this.asked = false; });
    }
    return this.art;
  }
  enqueue(scene: RopeScene): void {
    const lift = terrainVisualProjectionRowsPerLevel(scene.terrain) * TILE;
    for (const row of this.host.rows()) {
      if (row.spaceId !== scene.spaceId || !scene.visible(row.tileX * TILE + TILE / 2, (row.tileY + 1) * TILE)) continue;
      const hung = ropeOnWall(scene.terrain, row), art = hung === null ? undefined : this.picture();
      if (hung === null || art === undefined) continue;
      ropeParts(hung.place, hung.level).forEach((part, index) => scene.enqueue(row.tileX * TILE + TILE / 2, part.footY, {
        footY: part.footY, tie: `rope:${row.id}:${index}`, draw: () => {
          for (const { frame, x, bottom } of part.pieces) drawAuthoredOverworldObject(scene.context, art, frame, 0, x, bottom - 1, scene.cameraX, scene.cameraY, scene.scale);
        },
      }, part.footY, undefined, undefined, undefined, { level: part.level, lift: part.level * lift }));
    }
  }
  /** One takes back what one hung. */
  interactions(own: string | null, spaceId: number, player: Vec2Fixed): WorldInteraction<never>[] {
    const found: WorldInteraction<never>[] = [];
    for (const row of this.host.rows()) {
      if (row.spaceId !== spaceId || row.owner.toHexString() !== own || !isClimbDirection(row.direction)) continue;
      const place = { ...row, direction: row.direction as ClimbDirection };
      if (!reachesRope(player, place)) continue;
      const [tileX, tileY] = climbTile(player), near = [row, ropeFoot(place)].sort((a, b) => Math.hypot(a.tileX - tileX, a.tileY - tileY) - Math.hypot(b.tileX - tileX, b.tileY - tileY))[0]!;
      found.push({ kind: 'climbing_rope', stableId: `climbing_rope:${row.id}`, x: (near.tileX + .5) * TILE_SIZE_FIXED, y: (near.tileY + 1) * TILE_SIZE_FIXED, reachFixed: 3 * TILE_SIZE_FIXED,
        prompt: '[E] Take the rope back', activate: () => this.host.take(row.id) });
    }
    return found;
  }
  /** What the rope in the hand can do here, or null. */
  prompt(selected: string, player: { readonly position: Vec2Fixed; readonly facing: string } | null, map: () => CollisionMap | null): string | null {
    if (selected !== CLIMBING_ROPE_ITEM || player === null) return null;
    const land = map(), place = land === null ? null : findRopePlace(player.position, player.facing, land);
    if (place === null) return null;
    const [tileX, tileY] = climbTile(player.position);
    return place.tileX === tileX && place.tileY === tileY ? '[F] Let the rope down' : '[F] Throw the rope up';
  }
  /** Uses the rope in the hand. False when something else is in it. */
  use(selected: string): boolean {
    if (selected !== CLIMBING_ROPE_ITEM) return false;
    this.host.hang();
    return true;
  }
}
