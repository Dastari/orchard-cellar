import { TILE_SIZE_PIXELS, type MapPoint } from '@orchard/sim';
import { terrainElevationAt, terrainProjectedDepthForElevation, type TerrainArray } from '@orchard/engine';
import type { UiRect } from '@orchard/ui/studio';
import { PAINT_MARKS } from './spatial-colours.js';

/** Marks that stand on the map while painting: what the hand covers, what stays, what no tile can draw. */
export interface PaintView { readonly viewport: UiRect; readonly camera: { readonly x: number; readonly y: number; readonly zoom: number }; readonly terrain: TerrainArray | null }
export type PaintMark = keyof typeof PAINT_MARKS;
interface Look { readonly fill: string; readonly line: string; readonly shade: string }

const key = (x: number, y: number): string => `${x},${y}`;
/** Screen corner of a tile on the ground it lies on, or on the height it is meant for. */
export function paintTileCorner(view: PaintView, tileX: number, tileY: number, elevation?: number): { readonly x: number; readonly y: number; readonly size: number } {
  const { viewport, camera, terrain } = view, level = elevation ?? (terrain === null ? 0 : terrainElevationAt(terrain, tileX, tileY));
  const lift = terrain === null ? 0 : terrainProjectedDepthForElevation(terrain, level);
  return { x: viewport.x + (tileX * TILE_SIZE_PIXELS - camera.x) * camera.zoom, y: viewport.y + (tileY * TILE_SIZE_PIXELS - lift - camera.y) * camera.zoom, size: TILE_SIZE_PIXELS * camera.zoom };
}
/** Tiles as one shape: a light wash and a line around it, with a dark edge so it reads on snow and on night. */
export function drawPaintTiles(context: CanvasRenderingContext2D, view: PaintView, tiles: readonly MapPoint[], mark: PaintMark, options: { readonly elevation?: number; readonly pulse?: number; readonly dash?: boolean } = {}): void {
  const { viewport } = view, look: Look = PAINT_MARKS[mark], inside = new Set(tiles.map(({ tileX, tileY }) => key(tileX, tileY)));
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip();
  const lines: [number, number, number, number][] = [];
  context.globalAlpha = options.pulse === undefined ? 1 : .55 + .45 * options.pulse; context.fillStyle = look.fill;
  for (const { tileX, tileY } of tiles) {
    const { x, y, size } = paintTileCorner(view, tileX, tileY, options.elevation);
    if (x > viewport.x + viewport.width || y > viewport.y + viewport.height || x + size < viewport.x || y + size < viewport.y) continue;
    context.fillRect(x, y, size, size);
    const level = options.elevation ?? (view.terrain === null ? 0 : terrainElevationAt(view.terrain, tileX, tileY));
    const open = (dx: number, dy: number) => !inside.has(key(tileX + dx, tileY + dy)) || options.elevation === undefined && view.terrain !== null && terrainElevationAt(view.terrain, tileX + dx, tileY + dy) !== level;
    if (open(0, -1)) lines.push([x, y, x + size, y]); if (open(0, 1)) lines.push([x, y + size, x + size, y + size]);
    if (open(-1, 0)) lines.push([x, y, x, y + size]); if (open(1, 0)) lines.push([x + size, y, x + size, y + size]);
  }
  for (const [width, ink] of [[4, look.shade], [2, look.line]] as const) {
    context.lineWidth = width; context.strokeStyle = ink; context.lineCap = 'square'; context.setLineDash(options.dash && width === 2 ? [6, 5] : []); context.beginPath();
    for (const [x0, y0, x1, y1] of lines) { context.moveTo(Math.round(x0), Math.round(y0)); context.lineTo(Math.round(x1), Math.round(y1)); } context.stroke();
  }
  context.restore();
}
/** A pin with a number of tiles, over the middle of a faulty place. Where it stands, for its note. */
export function drawPaintPin(context: CanvasRenderingContext2D, view: PaintView, at: MapPoint, mark: PaintMark, chosen: boolean): { readonly x: number; readonly y: number } {
  const { x, y, size } = paintTileCorner(view, at.tileX, at.tileY), cx = Math.round(x + size / 2), top = Math.round(y - 30), look: Look = PAINT_MARKS[mark], half = chosen ? 13 : 10;
  context.save(); context.beginPath(); context.rect(view.viewport.x, view.viewport.y, view.viewport.width, view.viewport.height); context.clip();
  context.fillStyle = look.shade; context.beginPath(); context.moveTo(cx - half - 2, top - half - 2); context.lineTo(cx + half + 2, top - half - 2); context.lineTo(cx + half + 2, top + half + 2); context.lineTo(cx + 6, top + half + 2); context.lineTo(cx, top + half + 12); context.lineTo(cx - 6, top + half + 2); context.lineTo(cx - half - 2, top + half + 2); context.closePath(); context.fill();
  context.fillStyle = look.line; context.fillRect(cx - half, top - half, half * 2, half * 2); context.beginPath(); context.moveTo(cx - 4, top + half); context.lineTo(cx + 4, top + half); context.lineTo(cx, top + half + 8); context.closePath(); context.fill();
  context.fillStyle = look.shade; context.fillRect(cx - 2, top - 7, 4, 9); context.fillRect(cx - 2, top + 4, 4, 4);
  context.restore(); return { x: cx, y: top - half };
}
/** The curtain between the live map and the changed one. */
export function drawPaintCurtain(context: CanvasRenderingContext2D, viewport: UiRect, at: number): void {
  const x = Math.round(at); context.save(); context.fillStyle = PAINT_MARKS.hand.shade; context.fillRect(x - 3, viewport.y, 6, viewport.height); context.fillStyle = PAINT_MARKS.hand.line; context.fillRect(x - 1, viewport.y, 2, viewport.height);
  const y = Math.round(viewport.y + viewport.height / 2); context.fillStyle = PAINT_MARKS.hand.shade; context.fillRect(x - 12, y - 18, 24, 36); context.fillStyle = PAINT_MARKS.hand.line; context.fillRect(x - 10, y - 16, 20, 32); context.fillStyle = PAINT_MARKS.hand.shade;
  for (const side of [-1, 1]) { context.beginPath(); context.moveTo(x + side * 7, y); context.lineTo(x + side * 2, y - 6); context.lineTo(x + side * 2, y + 6); context.closePath(); context.fill(); } context.restore();
}
/** Draws `draw` on one side of the curtain only. */
export function clipPaintSide(context: CanvasRenderingContext2D, side: UiRect, draw: () => void): void { context.save(); context.beginPath(); context.rect(side.x, side.y, side.width, side.height); context.clip(); draw(); context.restore(); }
/** The map behind a page: darkened, so the page reads. */
export function drawPaintDusk(context: CanvasRenderingContext2D, r: UiRect, share: number): void { context.save(); context.globalAlpha = share; context.fillStyle = PAINT_MARKS.hand.shade; context.fillRect(r.x, r.y, r.width, r.height); context.restore(); }
