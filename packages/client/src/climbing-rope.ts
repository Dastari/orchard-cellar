import { terrainElevationAt, terrainVisualProjectionRowsPerLevel } from '@orchard/engine/terrain-sampling';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { drawAuthoredOverworldObject } from '@orchard/engine/overworld-art';
import { climbTile, findClimbUpLanding, isClimbDirection, type ClimbDirection } from '@orchard/sim/climb';
import { CLIMBING_ROPE_ITEM, deckRope, deckRopeRefusal, findRopePlace, reachesRope, ROPE_STEPS_FROM_ABOVE, ropeAhead, ropeFoot, type RopePlace } from '@orchard/sim/climbing-rope';
import { climbOutcome } from '@orchard/sim/climbing-strength';
import { deckAt, type Standing } from '@orchard/sim/deck';
import { terrainPlaneAtPosition } from '@orchard/sim/movement';
import { TILE_SIZE_FIXED, TILE_SIZE_PIXELS as TILE, type CollisionMap } from '@orchard/sim/state';
import { loadGeneratedAsset, type LoadedAsset } from '@orchard/ui';
import type { WorldInteraction } from './world-interactions.js';

/** Climbing ropes on the walls: their pictures, and the keys that hang one and take it back. Where one hangs is said by the world. */
export interface RopeRow { readonly id: bigint; readonly owner: { toHexString(): string }; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly direction: string; readonly steps: number }

type Frame = 'edge' | 'edge_back' | 'edge_right' | 'edge_left' | 'middle' | 'foot';
/** What is drawn in one go. The pieces stand on the map as if their ground were flat, and `level` lifts them all. */
export interface RopePart { readonly footY: number; readonly level: number; readonly pieces: readonly { readonly frame: Frame; readonly x: number; readonly bottom: number }[] }
/** Beside a hill the rope hangs right outside its edge. */
const BESIDE = 9.5, HOOK_BESIDE = 3.5;

/** The pieces of a rope from the ground at `level` up its wall. Over the parapet along the north or the south side of a deck
 * (`over`) nobody stands on the tile of the hook, so there the rope comes before the parapet and still behind whoever is at its foot. */
export function ropeParts({ tileX, tileY, direction, steps }: RopePlace, level: number, over = false): readonly RopePart[] {
  const x = tileX * TILE + TILE / 2, bottom = (row: number): number => (tileY + row + 1) * TILE;
  // Whoever stands on the edge stands before the hook. Whoever is at the foot of the wall, or on it, hides the rope.
  const behindEverybody = over && (direction === 'up' || direction === 'down') ? bottom(0) + 2 : tileY * TILE + 1, run = (from: number, to: number, at: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, row) => ({ frame: 'middle' as const, x: at, bottom: bottom(from + row) }));
  // A wall on the far side of a hill cannot be seen.
  if (direction === 'down') return [{ footY: behindEverybody, level: level + steps, pieces: [{ frame: 'edge_back', x, bottom: bottom(0) }] }];
  if (direction === 'up') return [
    { footY: behindEverybody, level: level + steps, pieces: [{ frame: 'edge', x, bottom: bottom(0) }] },
    { footY: bottom(0) + (over ? 2.5 : .5), level, pieces: [...run(1 - steps, 0, x), { frame: 'foot', x, bottom: bottom(1) }] },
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
  /** Whether a parapet of a deck stands on this tile. */
  readonly parapet?: (tileX: number, tileY: number) => boolean;
  readonly enqueue: (x: number, footY: number, item: WorldDepthItem, sampleY: number, receiver: undefined, shadowY: undefined, shadow: undefined, hanging: { readonly level: number; readonly lift: number }) => void;
}
/** What somebody can do at a wall now. */
export interface ClimbStrength { readonly throwSteps: number; readonly stepCostCenti: number; readonly vigourCenti: number; /** Steps they climb without a rope. */ readonly skill: number }
interface Climber { readonly position: Standing; readonly facing: string }
const high = (steps: number): string => `${steps} ${steps === 1 ? 'step' : 'steps'} high`;
/** Says beforehand whether the strength does for a wall. */
function chance(steps: number, { vigourCenti, stepCostCenti }: ClimbStrength): string {
  const { climbed, reaches } = climbOutcome(steps, vigourCenti, stepCostCenti);
  return reaches ? '' : climbed === 0 ? '. You are too tired to climb it now' : `. You would tire after ${climbed}`;
}
interface Host { readonly rows: () => Iterable<RopeRow>; readonly hang: () => void; readonly take: (id: bigint) => void; /** Up the rope at the edge of a deck. */ readonly climb: (id: bigint) => void }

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
      ropeParts(hung.place, hung.level, scene.parapet?.(row.tileX, row.tileY)).forEach((part, index) => scene.enqueue(row.tileX * TILE + TILE / 2, part.footY, {
        footY: part.footY, tie: `rope:${row.id}:${index}`, draw: () => {
          for (const { frame, x, bottom } of part.pieces) drawAuthoredOverworldObject(scene.context, art, frame, 0, x, bottom - 1, scene.cameraX, scene.cameraY, scene.scale);
        },
      }, part.footY, undefined, undefined, undefined, { level: part.level, lift: part.level * lift }));
    }
  }
  /** One takes back what one hung. Below the edge of a deck everybody may climb the rope; there the way ahead is open, so it takes the key. */
  interactions(own: string | null, spaceId: number, player: Standing, map: () => CollisionMap | null = () => null, strength: () => ClimbStrength | null = () => null): WorldInteraction<never>[] {
    const found: WorldInteraction<never>[] = [];
    let land: CollisionMap | null | undefined;
    for (const row of this.host.rows()) {
      if (row.spaceId !== spaceId) continue;
      const [ownX, ownY] = climbTile(player), foot = isClimbDirection(row.direction) ? ropeFoot({ ...row, direction: row.direction }) : null;
      if (foot?.tileX === ownX && foot.tileY === ownY && (land ??= map())?.decks !== undefined) {
        const edge = deckRope(player, row.direction, land!), able = edge === null || typeof edge === 'string' || edge.to.deck !== true || edge.place.steps > row.steps ? null : strength();
        if (able !== null && typeof edge === 'object') {
          found.push({ kind: 'climbing_rope', stableId: `climbing_rope:${row.id}:up`, x: player.x, y: player.y, prompt: `[E] Climb the rope, ${high(edge!.place.steps)}${chance(edge!.place.steps, able)}`, activate: () => this.host.climb(row.id) });
          continue;
        }
      }
      if (row.owner.toHexString() !== own || !isClimbDirection(row.direction)) continue;
      const place = { ...row, direction: row.direction as ClimbDirection };
      if (!reachesRope(player, place)) continue;
      const [tileX, tileY] = climbTile(player), near = [row, ropeFoot(place)].sort((a, b) => Math.hypot(a.tileX - tileX, a.tileY - tileY) - Math.hypot(b.tileX - tileX, b.tileY - tileY))[0]!;
      const over = (land ??= map())?.decks !== undefined && near.tileX === row.tileX && near.tileY === row.tileY && deckAt(land!, row.tileX, row.tileY) !== undefined;
      found.push({ kind: 'climbing_rope', stableId: `climbing_rope:${row.id}`, ...(over && { deck: true }), x: (near.tileX + .5) * TILE_SIZE_FIXED, y: (near.tileY + 1) * TILE_SIZE_FIXED, reachFixed: 3 * TILE_SIZE_FIXED,
        prompt: '[E] Take the rope back', activate: () => this.host.take(row.id) });
    }
    return found;
  }
  /** How many steps the rope reaches that hangs at this place, 0 without one. */
  private hangs(spaceId: number, { tileX, tileY, direction }: Omit<RopePlace, 'steps'>): number {
    let steps = 0;
    for (const row of this.host.rows()) if (row.spaceId === spaceId && row.tileX === tileX && row.tileY === tileY && row.direction === direction) steps = Math.max(steps, row.steps);
    return steps;
  }
  /** What the rope in the hand can do here, or null. */
  prompt(selected: string, spaceId: number, player: Climber | null, map: () => CollisionMap | null, strength: () => ClimbStrength | null): string | null {
    if (selected !== CLIMBING_ROPE_ITEM || player === null) return null;
    const land = map(), able = land === null ? null : strength();
    if (land === null || able === null) return null;
    const place = findRopePlace(player.position, player.facing, land, ROPE_STEPS_FROM_ABOVE);
    if (place === null && player.position.deck === true) {
      const no = deckRopeRefusal(player.position, player.facing, land);
      if (no !== null) return no === 'high' ? `Too high: a rope reaches ${ROPE_STEPS_FROM_ABOVE} steps` : 'No dry, open ground below: no place for a rope';
    }
    // Where one hangs already there is no second one to hang: the hint of the wall says how to go on.
    if (place === null || this.hangs(spaceId, place) > 0) return null;
    const [tileX, tileY] = climbTile(player.position), foot = ropeFoot(place);
    if (foot.tileX !== tileX || foot.tileY !== tileY) return `[F] Let the rope down, ${high(place.steps)}`;
    return place.steps > able.throwSteps ? `This wall is ${high(place.steps)}. You can throw a rope ${able.throwSteps}` : `[F] Throw the rope up, ${high(place.steps)}${chance(place.steps, able)}`;
  }
  /** Before a wall one may climb, by a rope that hangs there or by skill: how high it is and whether the strength will do. */
  wallHint(spaceId: number, player: Climber | null, map: () => CollisionMap | null, strength: () => ClimbStrength | null): string | null {
    if (player === null || !isClimbDirection(player.facing)) return null;
    const land = map(), able = land === null ? null : strength();
    if (land === null || able === null) return null;
    const edge = land.decks === undefined ? null : deckRope(player.position, player.facing, land);
    if (edge !== null && typeof edge !== 'string' && edge.to.deck !== true) return this.hangs(spaceId, edge.place) >= edge.place.steps ? `Push on to climb down the rope, ${high(edge.place.steps)}` : null;
    const { tileX, tileY, direction } = ropeAhead(player.position, player.facing);
    const most = Math.max(able.skill, this.hangs(spaceId, { tileX, tileY, direction }));
    const top = most === 0 ? null : findClimbUpLanding(player.position, player.facing, land, () => most);
    if (top === null) return null;
    const steps = terrainPlaneAtPosition(top, land) - terrainPlaneAtPosition(player.position, land);
    return `Push on to climb, ${high(steps)}${chance(steps, able)}`;
  }
  /** Uses the rope in the hand. False when something else is in it. */
  use(selected: string): boolean {
    if (selected !== CLIMBING_ROPE_ITEM) return false;
    this.host.hang();
    return true;
  }
}
