import { deckTiles, tilesWithoutWayOut, type MapDocumentV3, type MapPoint, type MapRegion } from '@orchard/sim';
import { createIslandWalker, mapCollision } from './island-walker.js';

/**
 * The tiles of a private area of the land that somebody can stand on and never leave, neither on foot nor by climbing down. Nobody may be caught where they should not be, so an area
 * with one of them is no good. It walks by the rules of the game, in a window around the area; what is one tile outside of it counts as out. The ground and the decks over it are
 * two levels, and each belongs to its own areas: whoever comes down from a private deck is out, and so is whoever comes up from a private yard.
 * The tiles may be those of a region of the map or those of a row (`{ land, deck }`).
 */
export function privateLandWithoutWayOut(document: MapDocumentV3, region: Pick<MapRegion, 'rows' | 'deck'>): readonly MapPoint[] {
  if (region.rows.length === 0) return [];
  const { rows } = region;
  let left = Math.min(...rows.map(row => row[1]!)), right = Math.max(...rows.map(row => row.at(-1)!)), top = Math.min(...rows.map(row => row[0]!)), bottom = Math.max(...rows.map(row => row[0]!));
  // The way out over a deck may be longer than the area is wide: along the whole deck to its end. From one deck nobody steps onto another.
  const decks = (document.decks ?? []).filter(deck => deck.tileX <= right && deck.tileX + deck.rows[0]!.length > left && deck.tileY <= bottom && deck.tileY + deck.rows.length > top);
  for (const deck of decks) { left = Math.min(left, deck.tileX); right = Math.max(right, deck.tileX + deck.rows[0]!.length - 1); top = Math.min(top, deck.tileY); bottom = Math.max(bottom, deck.tileY + deck.rows.length - 1); }
  left = Math.max(0, left - 1); right = Math.min(document.width - 1, right + 1); top = Math.max(0, top - 1); bottom = Math.min(document.height - 1, bottom + 1);
  const width = right - left + 1, height = bottom - top + 1, size = width * height, { cross, climb } = createIslandWalker(document), { blocked } = mapCollision(document), inside = new Set(rows.flatMap(([y, ...runs]) => runs.flatMap((from, at) => at % 2 === 0 ? Array.from({ length: runs[at + 1]! - from + 1 }, (_, step) => y! * document.width + from + step) : [])));
  const floors = new Set(decks.flatMap(deck => [...deckTiles(deck)].filter(({ floor }) => floor).map(({ tileX, tileY }) => (tileY - top) * width + tileX - left)));
  const at = (spot: number): MapPoint => ({ tileX: left + spot % width, tileY: top + Math.floor(spot % size / width) }), closed = (spot: number): boolean => { const { tileX, tileY } = at(spot); return blocked[tileY * document.width + tileX] !== 0; };
  // Where the ground below a deck is closed there is only the deck, and nobody needs a mark there.
  const up = (spot: number): boolean => spot >= size || (floors.has(spot) && closed(spot)), known = new Map<number, boolean>();
  const stands = (spot: number): boolean => {
    let there = known.get(spot);
    if (there === undefined) { const { tileX, tileY } = at(spot); known.set(spot, there = (spot < size || (floors.has(spot - size) && !closed(spot - size))) && cross(tileX, tileY, 0, 0, spot >= size) !== null); }
    return there;
  };
  const within = (spot: number): boolean => { const { tileX, tileY } = at(spot); return up(spot) === (region.deck === true) && inside.has(tileY * document.width + tileX); };
  const steps = (from: number, to: number): boolean => { const a = at(from), b = at(to), level = cross(a.tileX, a.tileY, b.tileX - a.tileX, b.tileY - a.tileY, from >= size); return level !== null && level === to >= size; };
  // A door that leads from a deck into a room is a way out as well.
  const ways = new Set(decks.flatMap(({ ends }) => ends).filter(({ way }) => way === 'door').flatMap(({ tileX, tileY }) => { const spot = (tileY - top) * width + tileX - left; return [spot + (closed(spot) ? 0 : size)]; }));
  // Whoever can climb down to a tile with a way out has one too, so it looks again until nothing changes.
  let caught: readonly number[];
  for (let found = true; found;) {
    caught = tilesWithoutWayOut({ width, height, levels: floors.size > 0 ? 2 : 1 }, steps, within, stands, spot => ways.has(spot));
    const shut = new Set(caught); found = false;
    for (const spot of caught) if (!up(spot)) for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const { tileX, tileY } = at(spot), landing = climb(tileX, tileY, dx, dy); if (landing === null || shut.has((landing[1] - top) * width + landing[0] - left)) continue;
      ways.add(spot); found = true; break;
    }
  }
  return caught!.map(at);
}
