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
/** `wall`: the rock below an edge. `foot`: what lies before it on the lower ground. `top`: the edge itself and all that stands on it. `stair`: steps, and the stones beside them. */
export type PaintedTerrainPart = 'wall' | 'foot' | 'top' | 'stair';
export interface PaintedTerrainCell {
  /** Tile column of the map, and picture row. */
  readonly tileX: number; readonly row: number;
  /** The step of the hill it belongs to, 1 for the lowest. For a stair the level it leads up to, which gives it its light. */
  readonly level: number;
  readonly part: PaintedTerrainPart;
  /** Place in the sheet, in cells. */
  readonly sheetX: number; readonly sheetY: number;
  /** `stair` only: the picture row its last step lies on, and the level of the ground there. */
  readonly footRow?: number; readonly footLevel?: number;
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
/** The same places in the draw order as the tiles have (`raisedTerrainDepthLayers`). */
function cellsOf(square: PaintedTerrainSquare): readonly PaintedDepthCell[] {
  let cells = depthCells.get(square);
  if (cells === undefined) {
    const size = TILE_SIZE_PIXELS;
    cells = square.cells.map(({ tileX, row, level, part, sheetX, sheetY, footRow, footLevel }) => {
      const stair = part === 'stair', lightLevel = part === 'top' || stair ? level : level - 1;
      return { source: { image: square.image, x: sheetX * size, y: sheetY * size, width: size, height: size, seeThrough: true }, left: tileX * size, top: row * size, tileX, row,
        mapY: row + level, face: part === 'top' || stair ? 'flat' : 'south',
        footY: stair ? (footRow! + 1) * size + 0.25 : (row + 1) * size, depthOffset: stair ? 0 : terrainProjectedSortOffset(level, true), elevationLayer: stair ? footLevel! : lightLevel, lightLevel,
        depthPhase: part === 'wall' ? 'boundary' : 'surface', tie: `0-terrain:${level}:${part}:${row}:${tileX}` };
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
    for (const cell of cellsOf(square)) {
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
