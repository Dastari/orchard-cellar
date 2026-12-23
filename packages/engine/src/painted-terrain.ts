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
 * cells of one tile, and each cell knows which part of the hill it shows, so people still pass behind a hill and in front of its foot exactly
 * where they do with tiles. Rows are picture rows: the row of the map less the height of the ground.
 */
export const PAINTED_SQUARE_TILES = 16;
/** Cells in one row of a sheet. */
export const PAINTED_SHEET_CELLS = 16;
/** `foot`: what lies on the lower ground before a wall. `cap`: the edge of the raised ground. `face`: the wall. `stair`: steps. `stand`: a stone or bush on the edge. */
export type PaintedTerrainLayer = 'foot' | 'cap' | 'face' | 'stair' | 'stand';
export interface PaintedTerrainCell {
  /** Place in the square, in tiles of the picture (a map tile on level l is drawn l rows further north). */
  readonly x: number; readonly y: number;
  readonly layer: PaintedTerrainLayer;
  /** The step of the hill it belongs to, 1 for the lowest. */
  readonly level: number;
  /** `stair` and `stand` only: where it ends on the ground, in art pixels (32 a tile) from the top of the square. */
  readonly foot?: number;
  /** Place in the sheet, counted row by row. */
  readonly at: number;
}
export interface PaintedTerrainSquare { readonly image: CanvasImageSource; readonly cells: readonly PaintedTerrainCell[] }
export interface PaintedTerrain {
  /** The painted square that holds this column and picture row; undefined: tiles are drawn there. */
  square(squareX: number, squareY: number): PaintedTerrainSquare | undefined;
}
export function paintedSquareAt(painted: PaintedTerrain, tileX: number, row: number): PaintedTerrainSquare | undefined {
  return painted.square(Math.floor(tileX / PAINTED_SQUARE_TILES), Math.floor(row / PAINTED_SQUARE_TILES));
}

type Receiver = Required<Pick<WorldDepthItem, 'footY' | 'tie' | 'elevationLayer' | 'depthPhase'>> & Pick<WorldDepthItem, 'depthOffset'>;
export interface PaintedLightPlace { readonly tileX: number; readonly row: number; /** Row of the map. */ readonly mapY: number; readonly lightLevel: number; readonly face: 'flat' | 'south' }
interface PaintedDepthCell extends Receiver, PaintedLightPlace { readonly source: AssetFrameSource; readonly left: number; readonly top: number }
const depthCells = new WeakMap<PaintedTerrainSquare, readonly PaintedDepthCell[]>();
const ART_PIXELS = 32;
/** The same places in the draw order as the tiles have (`raisedTerrainDepthLayers`); stones and bushes on an edge sort as map objects do. */
export function paintedDepthCells(square: PaintedTerrainSquare, squareX: number, squareY: number): readonly PaintedDepthCell[] {
  let cells = depthCells.get(square);
  if (cells === undefined) {
    const size = TILE_SIZE_PIXELS, place = (cell: PaintedTerrainCell): number => (cell.level * PAINTED_SQUARE_TILES + cell.y) * PAINTED_SQUARE_TILES + cell.x;
    // The top of a flight is cut into the edge: there it lies on the raised ground, below that before the wall.
    const caps = new Set(square.cells.filter(({ layer }) => layer === 'cap').map(place));
    cells = square.cells.map(cell => {
      const { x, y, layer, level, foot, at } = cell, head = layer === 'stair' && caps.has(place(cell));
      const tileX = squareX * PAINTED_SQUARE_TILES + x, row = squareY * PAINTED_SQUARE_TILES + y, upper = layer === 'cap' || layer === 'stand' || head, bottom = (row + 1) * size;
      const footY = foot === undefined ? bottom : squareY * PAINTED_SQUARE_TILES * size + foot * size / ART_PIXELS;
      const lightLevel = upper || layer === 'stair' ? level : level - 1, onRow = layer === 'stand' ? Math.ceil(footY / size) - 1 : row;
      return { source: { image: square.image, x: at % PAINTED_SHEET_CELLS * size, y: Math.floor(at / PAINTED_SHEET_CELLS) * size, width: size, height: size, seeThrough: true }, left: tileX * size, top: row * size, tileX, row,
        mapY: onRow + (layer === 'foot' ? level - 1 : level), face: layer === 'face' ? 'south' : 'flat', lightLevel,
        // Whoever stands on the lowest step is in front of the steps.
        footY: head ? bottom : layer === 'stair' ? footY - 2 : footY, elevationLayer: upper ? level : level - 1,
        depthOffset: upper ? terrainProjectedSortOffset(level) + (head ? 2 : 1) / 4_096 : terrainProjectedSortOffset(level, true),
        depthPhase: layer === 'stand' ? 'entity' : layer === 'face' || (layer === 'stair' && !head) ? 'boundary' : 'surface', tie: `0-terrain:${level}:${layer}:${row}:${tileX}` };
    });
    depthCells.set(square, cells);
  }
  return cells;
}

/** Queues the painted cells in view. `draw` wraps one cell with what the caller adds to every piece of terrain: the hole round the player, and light. */
export function enqueuePaintedTerrain(target: WorldDepthItem[], context: CanvasRenderingContext2D, painted: PaintedTerrain, cameraX: number, cameraY: number, scale: number,
  view: VisibleWorldBounds, circle: VisibleWorldCircle | undefined,
  draw: (receiver: Receiver, cell: PaintedLightPlace, paint: () => void) => void): number {
  const size = TILE_SIZE_PIXELS, span = PAINTED_SQUARE_TILES * size; let submitted = 0;
  for (let squareY = Math.floor(view.top / span); squareY <= Math.floor(view.bottom / span); squareY += 1) for (let squareX = Math.floor(view.left / span); squareX <= Math.floor(view.right / span); squareX += 1) {
    const square = painted.square(squareX, squareY);
    if (square === undefined) continue;
    for (const cell of paintedDepthCells(square, squareX, squareY)) {
      const { left, top, source } = cell;
      if (left + size <= view.left || left >= view.right || top + size <= view.top || top >= view.bottom) continue;
      if (circle && outsideWorldCircle(circle, left, top, left + size, top + size)) continue;
      const paint = (): void => {
        const lit = groundSpriteSource(context, receiverFrameSource(context, source), left, top);
        const to = snapRectForContext(context, { x: (left - cameraX) * scale, y: (top - cameraY) * scale, width: size * scale, height: size * scale });
        context.drawImage(lit.image, lit.x, lit.y, lit.width, lit.height, to.x, to.y, to.width, to.height);
      };
      target.push({ footY: cell.footY, ...(cell.depthOffset === undefined ? {} : { depthOffset: cell.depthOffset }), elevationLayer: cell.elevationLayer, depthPhase: cell.depthPhase, tie: cell.tie,
        draw: () => draw(cell, cell, paint) });
      submitted += 1;
    }
  }
  return submitted;
}
