/** Which squares of the map in the editor are shown painted (wiki: Roadmap/Studio Redesign): those that players see painted, and what a change adds to them. */
import { masonryStampTiles } from '@orchard/engine/cinderwake-terrain';
import { cliffStampTiles } from '@orchard/engine/cinderwake-sea';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import type { MapDocumentV3 } from '@orchard/sim';
import { TERRAIN_PICTURE_SQUARE as SQUARE } from '@orchard/sim/terrain-pictures';
import type { SquarePlace } from '@orchard/engine/map-painting/ground-pictures';
import { landSquares } from '@orchard/engine/map-painting/land-tiles';
import { paintedParts, paintedSquares, type SquareNames } from '../../world-chunks/painted-parts.js';
import type { SquareLayer, SquareSpot } from '../../world-chunks/square-painter.js';

export const NOTHING_PAINTED: SquareNames = paintedSquares([]);
type Rule = (spot: SquareSpot) => boolean;
const NOTHING: Rule = () => false;
/** A picture looks a few tiles past its square, and a cliff is drawn further north than it lies. */
const NEAR = 3, HIGHEST = 15;

/** Cells that say the same though they are two objects: a map read from the world has none in common with the one that is worked on. */
const same = new WeakMap<object, object>();
function alike<Value extends object>(one: Value | undefined, two: Value | undefined): boolean {
  if (one === two) return true; if (one === undefined || two === undefined) return false; if (same.get(one) === two) return true;
  if (JSON.stringify(one) !== JSON.stringify(two)) return false; same.set(one, two); return true;
}
/** Squares whose picture may be another one after a change: tiles, stamps on them and stairs. A thing that only stands on the ground changes none.
 * `levelAt` tells the height of a tile that no line of the map speaks of. */
export function changedSquares(before: MapDocumentV3, after: MapDocumentV3, levelAt: (tileX: number, tileY: number) => number = () => 0): Readonly<Record<SquareLayer, readonly SquarePlace[]>> {
  const flat = new Map<string, SquarePlace>(), high = new Map<string, SquarePlace>(), seen = new Set<string>();
  const put = (into: Map<string, SquarePlace>, left: number, top: number, right: number, bottom: number): void => {
    for (let squareY = Math.floor(top / SQUARE); squareY <= Math.floor(bottom / SQUARE); squareY += 1) for (let squareX = Math.floor(left / SQUARE); squareX <= Math.floor(right / SQUARE); squareX += 1) into.set(`${squareX},${squareY}`, { squareX, squareY });
  };
  const touch = (x: number, y: number): void => {
    const name = `${x},${y}`; if (seen.has(name)) return; seen.add(name);
    const level = Math.max(0, Math.min(HIGHEST, Math.max(before.cells[name]?.elevation ?? 0, after.cells[name]?.elevation ?? 0, levelAt(x, y))));
    put(flat, x - NEAR, y - NEAR, x + NEAR, y + NEAR); put(high, x - NEAR, y - level - NEAR, x + NEAR, y + NEAR);
  };
  if (before.cells !== after.cells) for (const [one, two] of [[after.cells, before.cells], [before.cells, after.cells]] as const) for (const key in one) {
    if (one === before.cells ? key in two : alike(one[key], two[key])) continue; const at = key.indexOf(','); touch(Number(key.slice(0, at)), Number(key.slice(at + 1)));
  }
  if (before.objects !== after.objects) for (const stamps of [masonryStampTiles, cliffStampTiles]) {
    const was = stamps(before, before.width, before.height), is = stamps(after, after.width, after.height);
    for (let i = 0; i < after.width * after.height; i += 1) if ((was?.[i] ?? 0) !== (is?.[i] ?? 0)) touch(i % after.width, Math.floor(i / after.width));
  }
  const stairs = ({ transitions = [] }: MapDocumentV3) => new Map(transitions.map(value => [JSON.stringify(value), value])), was = stairs(before), is = stairs(after);
  for (const [one, two] of [[was, is], [is, was]] as const) for (const [name, { lowerTileX, lowerTileY }] of one) if (!two.has(name)) touch(lowerTileX, lowerTileY);
  return { ground: [...flat.values()], wall: [...high.values()], sea: [...flat.values()] };
}

export class LiveLook {
  #live = NOTHING_PAINTED;
  #rule = NOTHING;
  #of: readonly unknown[] = [];
  /** True when players see other squares painted than before. */
  set(live: SquareNames): boolean { if (live === this.#live) return false; const some = [live, this.#live].some(({ ground, wall, sea }) => ground.size + wall.size + sea.size > 0); this.#live = live; return some; }
  /** The same function as long as nothing changed. `terrain` is that of `document`. */
  rule(document: MapDocumentV3, published: MapDocumentV3 | null, terrain: TerrainArray): Rule {
    const live = this.#live, of = [live, document.cells, document.objects, document.transitions, published];
    if (of.every((value, at) => value === this.#of[at])) return this.#rule;
    this.#of = of;
    // Lands have no tiles: an island with one can only be seen painted, and only goes live painted.
    const lands = landSquares(terrain), plain = lands.size + live.ground.size + live.wall.size + live.sea.size === 0;
    return this.#rule = plain ? NOTHING : paintedParts(live, lands, published === null ? { ground: [], wall: [], sea: [] } : changedSquares(published, document, (x, y) => terrain.elevations[y * terrain.width + x] ?? 0));
  }
}
