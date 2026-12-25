/** How the second walkable level of a map is drawn (wiki: Architecture/Decks). Whatever is on a deck is drawn over the ground with the decks laid on it,
 * so it is lifted, lit and sorted by the same rules as on a hill. The deck itself is laid row by row: a row covers whoever stands under it or behind it,
 * and never whoever stands on it. Without a deck there is no view, and nothing of this runs. */
import type { DeckLayer } from '@orchard/sim/deck';
import { DECK_HEADROOM, deckTileKey, deckTiles, type MapDeck } from '@orchard/sim/map-decks';
import type { PaintedCover } from './player-cover.js';
import type { WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainIndexAt } from './terrain-index.js';
import { terrainElevationAt, terrainLyingMapY, terrainProjectedDepthForElevation } from './terrain-sampling.js';

const TILE = 16;
export interface DeckView {
  readonly layer: DeckLayer;
  /** The ground as somebody on a deck has it under the feet. */
  readonly terrain: TerrainArray;
  /** How far the highest deck is lifted, in pixels. */
  readonly lift: number;
  /** Decks with no room for walkers below: a bridge between its banks. Only boats and swimmers pass there. */
  readonly low: ReadonlySet<MapDeck>;
}
/** Where one picture of a map object lies on the map, in pixels, before anything lifts it. */
export interface MapPiece { readonly elevation: number; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

const views = new WeakMap<TerrainArray, DeckView>();
export function deckView(ground: TerrainArray, layer: DeckLayer | undefined): DeckView | undefined {
  if (layer === undefined) return undefined;
  const known = views.get(ground);
  if (known !== undefined && known.layer === layer) return known;
  const elevations = ground.elevations.slice(), low = new Set<MapDeck>();
  let lift = 0;
  for (const deck of layer.decks) {
    let room = false;
    for (const { tileX, tileY } of deckTiles(deck)) {
      const index = terrainIndexAt(ground, tileX, tileY);
      if (deck.height - terrainElevationAt(ground, tileX, tileY) >= DECK_HEADROOM) room = true;
      if (index >= 0) elevations[index] = deck.height;
    }
    if (!room) low.add(deck);
    lift = Math.max(lift, terrainProjectedDepthForElevation(ground, deck.height));
  }
  // The rest of the ground stays the ground, read when it is asked for.
  const terrain = Object.create(ground, { elevations: { value: elevations, enumerable: true } }) as TerrainArray;
  const view: DeckView = { layer, terrain, lift, low };
  views.set(ground, view);
  return view;
}

const tileOf = (x: number, footY: number): number => deckTileKey(Math.floor(x / TILE), Math.floor((footY - 0.001) / TILE));
const deckOver = ({ layer }: DeckView, x: number, footY: number): MapDeck | undefined => layer.tiles.get(tileOf(x, footY))?.deck;
/** Whether a thing of the map with this height belongs to the deck there, and not to the ground below it. */
export const pieceOnDeck = (view: DeckView, elevation: number, x: number, footY: number): boolean => deckOver(view, x, footY)?.height === elevation;

/** Whether the floor hides somebody below it (not `high`) from a player who stands `up` there. The one below opens the floor for their own eyes only. */
export const floorHides = (view: DeckView | undefined, up: boolean, high: boolean, x: number, footY: number): boolean => view !== undefined && up && !high && deckOver(view, x, footY) !== undefined;

/** The picture of a parapet, with its posts, is no higher than this over its foot, in pixels. It reaches to the waist, like a fence. */
const PARAPET = 40;
/** Whether a piece of a deck can hide somebody who stands on a floor of this height, so that it opens round them. The floor under the feet cannot, nor a
 * parapet beside it. A tower on the deck, or another deck above, does. */
export const pieceHidesWhoIsUp = (piece: MapPiece, flat: boolean, footY: number, ownFloor: number): boolean => piece.elevation > ownFloor || !flat && footY - piece.top > PARAPET;

/** The row at which a piece of a deck is laid. A low deck comes as a whole before whoever is on it, and after all boats below it. */
function laidMapY(view: DeckView, ground: TerrainArray, deck: MapDeck, x: number, row: number): number {
  return view.low.has(deck) ? Math.max(deck.tileY * TILE, terrainLyingMapY(ground, x, (row + 1) * TILE) + 2) : row * TILE;
}
/** The row of something flat on a deck: over its floor, below everybody on it. */
export function deckLyingMapY(view: DeckView, ground: TerrainArray, x: number, footY: number): number | undefined {
  const deck = deckOver(view, x, footY);
  return deck === undefined ? undefined : laidMapY(view, ground, deck, x, Math.floor((footY - 0.001) / TILE)) + 0.5;
}
/** A hull reaches this far north of the place it is drawn at. */
const HULL = 14;
/** The row of a boat or a swimmer below a low deck: before the deck, or undefined when none is over them. */
export function belowDeckMapY(view: DeckView, ground: TerrainArray, x: number, footY: number, afloat: boolean): number | undefined {
  const here = deckOver(view, x, footY), deck = here ?? (afloat ? deckOver(view, x, footY - HULL) : undefined);
  if (deck === undefined || !view.low.has(deck)) return undefined;
  return Math.max(deck.tileY * TILE - 0.5, terrainLyingMapY(ground, x, footY) + 1);
}

/** The floor of a deck as items of the painter, one for each row of tiles that the picture covers. */
export function* deckFloorItems(view: DeckView, ground: TerrainArray, item: WorldDepthItem, piece: MapPiece, x: number, footY: number,
  at: { readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number }): Generator<WorldDepthItem> {
  const deck = deckOver(view, x, footY)!, lift = terrainProjectedDepthForElevation(ground, deck.height), low = view.low.has(deck);
  const first = Math.floor(piece.top / TILE), last = low ? first : Math.max(first, Math.ceil(piece.bottom / TILE) - 1);
  for (let row = first; row <= last; row += 1) {
    const top = low ? piece.top : Math.max(piece.top, row * TILE), bottom = low ? piece.bottom : Math.min(piece.bottom, (row + 1) * TILE);
    const draw = first === last ? item.draw : (): void => {
      const { context, cameraX, cameraY, scale } = at, y = Math.round((top - cameraY) * scale);
      context.save();
      context.beginPath();
      context.rect(Math.round((piece.left - cameraX) * scale) - 1, y, Math.ceil((piece.right - piece.left) * scale) + 2, Math.round((bottom - cameraY) * scale) - y);
      context.clip();
      item.draw();
      context.restore();
    };
    // A floor is closed, so all of it covers whoever is below. It opens round them like a crown or a cliff.
    const cover: PaintedCover = { left: piece.left, right: piece.right, top: top - lift, bottom: bottom - lift, opaque: (px, py) => px >= piece.left && px < piece.right && py >= top - lift && py < bottom - lift };
    yield { ...item, tie: first === last ? item.tie : `${item.tie}:row:${row - first}`, mapY: laidMapY(view, ground, deck, x, row), draw, cover: () => cover };
  }
}

/** The shade that a deck throws on the ground right below it, a run of tiles at a time. A low one has only water below, in its own dark. */
export function* deckShadeItems(view: DeckView, ground: TerrainArray, visible: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  at: { readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number }): Generator<{ readonly x: number; readonly footY: number; readonly item: WorldDepthItem }> {
  for (const deck of view.layer.decks) {
    if (view.low.has(deck) || deck.tileX * TILE > visible.right || (deck.tileX + deck.rows[0]!.length) * TILE < visible.left || deck.tileY * TILE > visible.bottom || (deck.tileY + deck.rows.length) * TILE < visible.top) continue;
    for (const [down, row] of deck.rows.entries()) for (let from = 0; from < row.length;) {
      const tileY = deck.tileY + down, level = terrainElevationAt(ground, deck.tileX + from, tileY); let to = from + 1;
      if (row[from] === ' ' || deck.height - level < DECK_HEADROOM) { from = to; continue; }
      while (to < row.length && row[to] !== ' ' && terrainElevationAt(ground, deck.tileX + to, tileY) === level) to += 1;
      const left = (deck.tileX + from) * TILE, right = (deck.tileX + to) * TILE, top = tileY * TILE, x = left + TILE / 2, footY = top + TILE;
      yield { x, footY, item: { footY, mapY: terrainLyingMapY(ground, x, footY) + 0.5, depthPhase: 'surface', tie: `deck-shade:${deck.id}:${down}:${from}`, draw: () => {
        const { context, cameraX, cameraY, scale } = at, x0 = Math.round((left - cameraX) * scale), y0 = Math.round((top - cameraY) * scale);
        context.fillStyle = SHADE;
        context.fillRect(x0, y0, Math.round((right - cameraX) * scale) - x0, Math.round((footY - cameraY) * scale) - y0);
      } } };
      from = to;
    }
  }
}
/** The ground shadow of all things of the map. */
const SHADE = '#00000064';
