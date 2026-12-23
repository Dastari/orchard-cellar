import { TILE_SIZE_PIXELS } from '@orchard/sim';
import type { VisibleWorldBounds, VisibleWorldCircle } from './camera.js';
import { outsideWorldCircle } from './camera.js';
import type { WorldDepthItem } from './renderer.js';
import { groundSpriteSource } from './ground-light-source.js';
import { receiverFrameSource } from './receiver-frame-source.js';
import { snapRectForContext, type AssetFrameSource } from '@orchard/ui';
import { terrainProjectedSortOffset } from './terrain-sampling.js';

/**
 * Walls painted as one picture for a map square of 16 x 16 tiles, in place of the cliff tiles (wiki: Roadmap/Cliffs). The picture is cut into
 * pieces of whole tiles, and each piece knows which part of the hill it shows, so people still pass behind a hill and in front of its foot exactly
 * where they do with tiles. Rows are picture rows: the row of the map less the height of the ground.
 */
export const PAINTED_SQUARE_TILES = 16;
/** `foot`: what lies on the lower ground before a wall. `cap`: the edge of the raised ground. `face`: the wall. `stair`: steps. `stand`: a stone or bush on the edge. */
export type PaintedTerrainLayer = 'foot' | 'cap' | 'face' | 'stair' | 'stand';
export interface PaintedTerrainPiece {
  /** Place in the square, in tiles of the picture (a map tile on level l is drawn l rows further north). */
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
  readonly layer: PaintedTerrainLayer;
  /** The step of the hill it belongs to, 1 for the lowest. */
  readonly level: number;
  /** `stair` and `stand` only: where it ends on the ground, in art pixels (32 a tile) from the top of the square. */
  readonly foot?: number;
  /** Every pixel is opaque. */ readonly solid?: true;
  /** Place in the sheet, in tiles. */
  readonly sheetX: number; readonly sheetY: number;
}
export interface PaintedTerrainSquare { readonly image: CanvasImageSource; readonly pieces: readonly PaintedTerrainPiece[] }
export interface PaintedTerrain {
  /** The painted square that holds this column and picture row; undefined: tiles are drawn there. */
  square(squareX: number, squareY: number): PaintedTerrainSquare | undefined;
}
export function paintedSquareAt(painted: PaintedTerrain, tileX: number, row: number): PaintedTerrainSquare | undefined {
  return painted.square(Math.floor(tileX / PAINTED_SQUARE_TILES), Math.floor(row / PAINTED_SQUARE_TILES));
}

type Receiver = Required<Pick<WorldDepthItem, 'footY' | 'tie' | 'elevationLayer' | 'depthPhase'>> & Pick<WorldDepthItem, 'depthOffset'>;
export interface PaintedLightPlace { readonly tileX: number; readonly row: number; /** Row of the map. */ readonly mapY: number; readonly lightLevel: number; readonly face: 'flat' | 'south' }
export interface PaintedDepthPiece extends Receiver, PaintedLightPlace { readonly source: AssetFrameSource; readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
const depthPieces = new WeakMap<PaintedTerrainSquare, readonly PaintedDepthPiece[]>();
const ART_PIXELS = 32;
/** The same places in the draw order as the tiles have (`raisedTerrainDepthLayers`); stones and bushes on an edge sort as map objects do. */
export function paintedDepthPieces(square: PaintedTerrainSquare, squareX: number, squareY: number): readonly PaintedDepthPiece[] {
  let pieces = depthPieces.get(square);
  if (pieces === undefined) {
    const size = TILE_SIZE_PIXELS, place = (level: number, x: number, y: number): number => (level * PAINTED_SQUARE_TILES + y) * PAINTED_SQUARE_TILES + x;
    // The top of a flight is cut into the edge: there it lies on the raised ground, below that before the wall.
    const caps = new Set<number>();
    for (const { layer, level, x, y, w, h } of square.pieces) if (layer === 'cap') for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) caps.add(place(level, x + i, y + j));
    pieces = square.pieces.map(({ x, y, w, h, layer, level, foot, solid, sheetX, sheetY }) => {
      const tileX = squareX * PAINTED_SQUARE_TILES + x, row = squareY * PAINTED_SQUARE_TILES + y, head = layer === 'stair' && caps.has(place(level, x, y)), upper = layer === 'cap' || layer === 'stand' || head;
      const bottom = (row + h) * size, footY = foot === undefined ? bottom : squareY * PAINTED_SQUARE_TILES * size + foot * size / ART_PIXELS;
      const lightLevel = upper || layer === 'stair' ? level : level - 1;
      return { source: { image: square.image, x: sheetX * size, y: sheetY * size, width: w * size, height: h * size, ...(solid === true ? { solid } : { seeThrough: true as const }) }, left: tileX * size, top: row * size, right: (tileX + w) * size, bottom, tileX, row,
        mapY: row + (layer === 'foot' ? level - 1 : level), face: layer === 'face' ? 'south' : 'flat', lightLevel,
        // Whoever stands on the lowest step is in front of the steps.
        footY: head ? bottom : layer === 'stair' ? footY - 2 : footY, elevationLayer: upper ? level : level - 1,
        depthOffset: upper ? terrainProjectedSortOffset(level) + (head ? 2 : 1) / 4_096 : terrainProjectedSortOffset(level, true),
        depthPhase: layer === 'stand' ? 'entity' : layer === 'face' || (layer === 'stair' && !head) ? 'boundary' : 'surface', tie: `0-terrain:${level}:${layer}:${row}:${tileX}` };
    });
    depthPieces.set(square, pieces);
  }
  return pieces;
}

/** Queues the painted pieces in view. `draw` wraps one piece with what the caller adds to every piece of terrain: the hole round the player, and light. */
export function enqueuePaintedTerrain(target: WorldDepthItem[], context: CanvasRenderingContext2D, painted: PaintedTerrain, cameraX: number, cameraY: number, scale: number,
  view: VisibleWorldBounds, circle: VisibleWorldCircle | undefined,
  draw: (receiver: Receiver, piece: PaintedDepthPiece, paint: () => void) => void): number {
  const size = TILE_SIZE_PIXELS, span = PAINTED_SQUARE_TILES * size; let submitted = 0;
  for (let squareY = Math.floor(view.top / span); squareY <= Math.floor(view.bottom / span); squareY += 1) for (let squareX = Math.floor(view.left / span); squareX <= Math.floor(view.right / span); squareX += 1) {
    const square = painted.square(squareX, squareY);
    if (square === undefined) continue;
    for (const piece of paintedDepthPieces(square, squareX, squareY)) {
      const { left, top, right, bottom, source } = piece;
      if (right <= view.left || left >= view.right || bottom <= view.top || top >= view.bottom) continue;
      if (circle && outsideWorldCircle(circle, left, top, right, bottom)) continue;
      const paint = (): void => {
        const lit = groundSpriteSource(context, receiverFrameSource(context, source), left, top);
        const to = snapRectForContext(context, { x: (left - cameraX) * scale, y: (top - cameraY) * scale, width: (right - left) * scale, height: (bottom - top) * scale });
        context.drawImage(lit.image, lit.x, lit.y, lit.width, lit.height, to.x, to.y, to.width, to.height);
      };
      target.push({ footY: piece.footY, ...(piece.depthOffset === undefined ? {} : { depthOffset: piece.depthOffset }), elevationLayer: piece.elevationLayer, depthPhase: piece.depthPhase, tie: piece.tie,
        draw: () => draw(piece, piece, paint) });
      submitted += 1;
    }
  }
  return submitted;
}
