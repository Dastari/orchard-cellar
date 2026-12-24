/**
 * Which squares of a map are shown as finished pictures while others keep their tiles (wiki: Roadmap/Studio Redesign, The land brush). A world may show one
 * island painted and the next one as tiles. A change must not carry the new look to an island of tiles: one hill there would be a painted patch in a meadow
 * of tiles. So the painted look only grows from ground that has it. Publishing paints by this rule, and the map editor shows by it.
 */
import type { SquarePlace } from '@orchard/engine/map-painting/ground-pictures';
import type { SquareLayer, SquareSpot } from './square-painter.js';

const LAYER_OF: Readonly<Record<string, SquareLayer>> = { ground: 'ground', land: 'ground', wall: 'wall', sea: 'sea' };
/** The layer a painter's pictures belong to. Null for a forest, which nobody paints on this machine. */
export const layerOfPainter = (painter: string): SquareLayer | null => LAYER_OF[painter] ?? null;
export const placeName = ({ squareX, squareY }: SquarePlace): string => `${squareX},${squareY}`;
/** Squares by the name of their place, for each layer. */
export type SquareNames = Readonly<Record<SquareLayer, ReadonlySet<string>>>;
export function paintedSquares(pictures: Iterable<SquarePlace & { readonly painter: string }>): SquareNames {
  const names = { ground: new Set<string>(), wall: new Set<string>(), sea: new Set<string>() };
  for (const picture of pictures) { const layer = layerOfPainter(picture.painter); if (layer !== null) names[layer].add(placeName(picture)); }
  return names;
}

const AROUND = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => [x, y] as const));
/** The square itself, or one of the eight round it. */
export const touches = (names: ReadonlySet<string>, { squareX, squareY }: SquarePlace): boolean => names.size > 0 && AROUND.some(([x, y]) => names.has(`${squareX + x},${squareY + y}`));
/** The changed squares that touch painted ones, also by way of each other. */
export function reached(painted: ReadonlySet<string>, changed: Iterable<SquarePlace>): ReadonlySet<string> {
  const found = new Set<string>(), left = new Map([...changed].map(place => [placeName(place), place])), next = [...left.values()].filter(place => touches(painted, place));
  for (const place of next) left.delete(placeName(place));
  for (let at = 0; at < next.length; at += 1) {
    const { squareX, squareY } = next[at]!; found.add(placeName(next[at]!));
    for (const [x, y] of AROUND) { const name = `${squareX + x},${squareY + y}`, place = left.get(name); if (place !== undefined) { left.delete(name); next.push(place); } }
  }
  return found;
}

/**
 * What of a changed map is painted. `live`: squares that players see painted. `lands`: ground squares of islands with a painted land, which has no tiles.
 * `changed`: squares that differ from the live map. Ground and cliffs are one look; the sea is one of its own.
 */
export function paintedParts(live: SquareNames, lands: ReadonlySet<string>, changed: Readonly<Record<SquareLayer, Iterable<SquarePlace>>>): (spot: SquareSpot) => boolean {
  const solid = new Set([...live.ground, ...live.wall, ...lands]), land = reached(solid, [...changed.ground, ...changed.wall]), sea = reached(live.sea, changed.sea);
  return spot => { const name = placeName(spot); return live[spot.layer].has(name) || (spot.layer === 'sea' ? sea.has(name) : land.has(name) || (spot.layer === 'ground' ? lands.has(name) : touches(lands, spot))); };
}
