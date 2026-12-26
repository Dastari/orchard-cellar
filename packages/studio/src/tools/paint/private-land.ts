import { closedAreasAt, answerTo, landAreaEdges, mapRegionRows, terrainBrush, TILE_SIZE_FIXED, type ContentRegistry, type LandAreaEdge, type MapDocumentV3, type MapPoint, type MapRegion, type PrivateAreaDefinition, type PrivateAreaPlace, type Welcome } from '@orchard/sim';
import { createIslandWalker, mapCollision } from '@orchard/engine';
import { regionFill, regionMiddle } from './regions-edit.js';
import { tilesOfRows } from './private-rows.js';
import { paintBox, paintLine } from './session.js';

/** What the Private tool does to the tiles of a rule. Knows nothing of buttons; every function gives new rows. */
export type LandRows = MapRegion['rows'];
const isLand = (place: PrivateAreaPlace): place is Extract<PrivateAreaPlace, { readonly land: unknown }> => 'land' in place;
/** A rule that has a part of the land. Older ones name a painted region of the map instead of holding the tiles themselves. */
export const onLand = ({ places }: PrivateAreaDefinition): boolean => places.some(place => 'land' in place || 'region' in place);
const regionOf = (document: MapDocumentV3, place: PrivateAreaPlace): MapRegion | undefined => 'region' in place ? document.regions?.find(({ id }) => id === place.region) : undefined;
const joined = new WeakMap<PrivateAreaDefinition, Map<string, LandRows>>();
/** The tiles of a rule on the ground, or up on the decks. */
export function landOf(document: MapDocumentV3, area: PrivateAreaDefinition, up: boolean): LandRows {
  let known = joined.get(area); if (!known) joined.set(area, known = new Map()); const key = `${up} ${area.places.some(place => 'region' in place) ? document.revision : ''}`, before = known.get(key); if (before) return before;
  const parts = area.places.flatMap((place): LandRows[] => { if (isLand(place)) return (place.deck === true) === up ? [place.land] : []; const region = regionOf(document, place); return region && (region.deck === true) === up ? [region.rows] : []; });
  const rows = parts.length < 2 ? parts[0] ?? [] : rowsOfTiles(document, new Set(parts.flatMap(part => tilesOfRows(part).map(({ tileX, tileY }) => tileY * document.width + tileX)))); known.set(key, rows); return rows;
}
export const rowsOfTiles = ({ width, height }: Pick<MapDocumentV3, 'width' | 'height'>, tiles: ReadonlySet<number>): LandRows => mapRegionRows(width, height, (x, y) => tiles.has(y * width + x));
/** The rule with other tiles on one level. Its rooms stay, and a region it named becomes tiles of its own: the region itself stays as it is on the map. */
export function withLand(document: MapDocumentV3, area: PrivateAreaDefinition, up: boolean, rows: LandRows): PrivateAreaDefinition {
  const other = landOf(document, area, !up), ground = up ? other : rows, deck = up ? rows : other;
  // A region that is not on this map stays named: nothing is known about its tiles.
  return { ...area, places: [...area.places.filter(place => !isLand(place) && !('region' in place && regionOf(document, place))), ...(ground.length > 0 ? [{ land: ground }] : []), ...(deck.length > 0 ? [{ land: deck, deck: true as const }] : [])] };
}
export type LandShape = 'brush' | 'line' | 'box' | 'fill' | 'pick' | 'rub';
/** The tiles after a stroke through `path`, or null: a fill that would take too much. */
export function strokeLand(document: MapDocumentV3, rows: LandRows, up: boolean, path: readonly MapPoint[], shape: LandShape, size: number): Set<number> | null {
  const { width, height } = document, held = new Set(tilesOfRows(rows).map(({ tileX, tileY }) => tileY * width + tileX)), from = path[0]!, to = path.at(-1)!;
  if (shape === 'fill') {
    // Its own tiles are the edge of a fill, as they are for a region: draw a line around, then fill.
    const more = regionFill({ ...document, regions: [{ id: 'own', name: 'own', kind: 'private', rows, ...(up ? { deck: true as const } : {}) }] }, from, up ? 'raised' : 'private'); if (more === null) return null; more.forEach(tile => held.add(tile)); return held;
  }
  const points = shape === 'box' ? paintBox(from, to) : (shape === 'line' ? paintLine(from, to) : path.flatMap((point, at) => paintLine(path[Math.max(0, at - 1)]!, point))).flatMap(point => terrainBrush(point, size));
  for (const { tileX, tileY } of points) if (tileX >= 0 && tileY >= 0 && tileX < width && tileY < height) { if (shape === 'rub') held.delete(tileY * width + tileX); else held.add(tileY * width + tileX); }
  return held;
}

const walkers = new WeakMap<MapDocumentV3, ReturnType<typeof createIslandWalker>>();
/** Whoever walks on this map. To read a whole island takes a while, so it is done once for each map. */
export function landWalker(document: MapDocumentV3): ReturnType<typeof createIslandWalker> { let known = walkers.get(document); if (!known) walkers.set(document, known = createIslandWalker(document)); return known; }
const STEPS = [[0, 1], [1, 0], [-1, 0], [0, -1]] as const, FAR = 8, LOOKED = 6_000;
/** Where people end up when nobody has said it: the first tile outside, as near to its middle as there is one, from which one can walk away. A yard inside of a ring is no such tile. */
export function landWayOut(document: MapDocumentV3, rows: LandRows, up: boolean): MapPoint | null {
  const middle = regionMiddle({ rows }); if (middle === null) return null;
  const { width, height } = document, { cross } = landWalker(document), tiles = tilesOfRows(rows), inside = new Set(tiles.map(({ tileX, tileY }) => tileY * width + tileX)), key = (x: number, y: number) => y * width + x, on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const left = Math.min(...rows.map(row => row[1]!)) - FAR, right = Math.max(...rows.map(row => row.at(-1)!)) + FAR, top = rows[0]![0]! - FAR, bottom = rows.at(-1)![0]! + FAR, seen = new Set<number>();
  const free = (start: MapPoint): boolean => {
    const next = [start]; seen.add(key(start.tileX, start.tileY));
    while (next.length > 0 && seen.size < LOOKED) { const { tileX, tileY } = next.shift()!; if (tileX <= left || tileX >= right || tileY <= top || tileY >= bottom) return true;
      for (const [dx, dy] of STEPS) { const x = tileX + dx, y = tileY + dy; if (!on(x, y) || seen.has(key(x, y)) || (!up && inside.has(key(x, y))) || cross(tileX, tileY, dx, dy, false) !== false) continue; seen.add(key(x, y)); next.push({ tileX: x, tileY: y }); } }
    return false;
  };
  const edge = tiles.flatMap(({ tileX, tileY }) => STEPS.flatMap(([dx, dy]) => { const x = tileX + dx, y = tileY + dy; return !on(x, y) || inside.has(key(x, y)) ? [] : [{ tileX: x, tileY: y, dx, dy, far: Math.hypot(x - middle.tileX, y - middle.tileY) }]; })).sort((a, b) => a.far - b.far);
  for (const { tileX, tileY, dx, dy } of edge) if (!seen.has(key(tileX, tileY)) && cross(tileX - dx, tileY - dy, dx, dy, up) === false && free({ tileX, tileY })) return { tileX, tileY };
  return null;
}
/** The rule with a place where people end up that is outside of it. One that was chosen and is still good stays. */
export function withWayOut(document: MapDocumentV3, area: PrivateAreaDefinition): PrivateAreaDefinition {
  const { out, ...rest } = area, ground = landOf(document, area, false), deck = landOf(document, area, true), island = out !== undefined && (out.space === undefined || out.space === 'space:island');
  const good = out !== undefined && !(island && [ground, deck].some(rows => tilesOfRows(rows).some(({ tileX, tileY }) => tileX === out.tileX && tileY === out.tileY))); if (good || ground.length + deck.length === 0) return area;
  const found = (ground.length > 0 ? landWayOut(document, ground, false) : null) ?? (deck.length > 0 ? landWayOut(document, deck, true) : null); return found ? { ...rest, out: found } : rest;
}

/** The lines around an area as somebody else sees them, by the game's own functions. */
export function landLook(registry: ContentRegistry, document: MapDocumentV3, area: PrivateAreaDefinition, up: boolean, hour: number, welcome: Welcome): readonly LandAreaEdge<PrivateAreaDefinition>[] {
  const rows = landOf(document, area, up), middle = regionMiddle({ rows }); if (middle === null) return [];
  const around = Math.min(120, Math.max(...rows.flatMap(([tileY, ...spans]) => [Math.abs(tileY! - middle.tileY), Math.abs(spans[0]! - middle.tileX), Math.abs(spans.at(-1)! - middle.tileX)])) + 3);
  return landAreaEdges(mapCollision(document), middle, up, around, (x, y, deck) => closedAreasAt(registry, document.regions ?? [], { spaceId: 0, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .5) * TILE_SIZE_FIXED, deck }, hour, welcome, 0)[0], other => answerTo(other, welcome) === 'strike');
}
