import { TILE_SIZE_PIXELS, type MapPoint, type SpaceContentDefinition } from '@orchard/sim';
import type { RoomShape } from '@orchard/sim/room-plan';
import { terrainElevationAt, terrainProjectedDepthForElevation, type TerrainArray } from '@orchard/engine';
import { drawPrivateLineOnFloor as drawPrivateLine } from '@orchard/engine/private-line';
import type { UiRect } from '@orchard/ui/studio';
import { MAP_SPATIAL_COLOURS, PAINT_MARKS, PRIVATE_LINE_COLOURS, REGION_COLOURS } from './spatial-colours.js';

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
// Under an upper deck the lower surface is still there, but the hand cannot change it.
export function hatchGround(context: CanvasRenderingContext2D, view: PaintView, upper: PaintView, tiles: readonly MapPoint[]): void {
  const { viewport } = view;
  // Leave the floor at full brightness while dimming the surface below it.
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height);
  for (const { tileX, tileY } of tiles) {
    const { x, y, size } = paintTileCorner(upper, tileX, tileY);
    context.rect(x, y, size, size);
  }
  context.clip('evenodd'); drawPaintDusk(context, viewport, .32); context.restore();
  if (!tiles.length) return;
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip();
  context.beginPath();
  for (const { tileX, tileY } of tiles) {
    const { x, y, size } = paintTileCorner(view, tileX, tileY);
    if (x > viewport.x + viewport.width || y > viewport.y + viewport.height || x + size < viewport.x || y + size < viewport.y) continue;
    for (let offset = size / 2; offset < 2 * size; offset += size / 2) {
      const start = Math.max(0, offset - size), end = Math.min(size, offset);
      context.moveTo(x + start, y + end); context.lineTo(x + end, y + start);
    }
  }
  context.globalAlpha = .55;
  context.lineWidth = 3; context.strokeStyle = PAINT_MARKS.known.shade; context.stroke();
  context.lineWidth = 1; context.strokeStyle = PAINT_MARKS.known.line; context.stroke();
  context.restore();
}

/** Tiles as one shape: a light wash and a line around it, with a dark edge so it reads on snow and on night. */
export function drawPaintTiles(context: CanvasRenderingContext2D, view: PaintView, tiles: readonly MapPoint[], mark: PaintMark, options: { readonly elevation?: number; readonly pulse?: number; readonly dash?: boolean; readonly outline?: boolean } = {}): void {
  const { viewport } = view, look: Look = PAINT_MARKS[mark], inside = new Set(tiles.map(({ tileX, tileY }) => key(tileX, tileY)));
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip();
  const lines: [number, number, number, number][] = [];
  context.globalAlpha = options.pulse === undefined ? 1 : .55 + .45 * options.pulse; context.fillStyle = look.fill;
  for (const { tileX, tileY } of tiles) {
    const { x, y, size } = paintTileCorner(view, tileX, tileY, options.elevation);
    if (x > viewport.x + viewport.width || y > viewport.y + viewport.height || x + size < viewport.x || y + size < viewport.y) continue;
    if (!options.outline) context.fillRect(x, y, size, size);
    const level = options.elevation ?? (view.terrain === null ? 0 : terrainElevationAt(view.terrain, tileX, tileY));
    const open = (dx: number, dy: number) => !inside.has(key(tileX + dx, tileY + dy)) || options.elevation === undefined && view.terrain !== null && terrainElevationAt(view.terrain, tileX + dx, tileY + dy) !== level;
    if (open(0, -1)) lines.push([x, y, x + size, y]); if (open(0, 1)) lines.push([x, y + size, x + size, y + size]);
    if (open(-1, 0)) lines.push([x, y, x, y + size]); if (open(1, 0)) lines.push([x + size, y, x + size, y + size]);
  }
  for (const [width, ink] of [[4, look.shade], [2, look.line]] as const) {
    context.lineWidth = options.outline ? width / 2 : width; context.strokeStyle = ink; context.lineCap = 'square'; context.setLineDash(options.dash && width === 2 ? [6, 5] : []); context.beginPath();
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

/** Named land as a wash of its own colour with a line where one name ends. `owner` holds a number per tile, 0 for no name;
 * `colors` the colour of each number from 1 on. The chosen one is washed more strongly. */
export function drawPaintRegions(context: CanvasRenderingContext2D, view: PaintView, land: { readonly width: number; readonly height: number; readonly owner: Uint16Array; readonly colors: readonly (string | undefined)[]; readonly chosen: number; readonly wash?: boolean }): void {
  const { viewport, camera, terrain } = view, size = TILE_SIZE_PIXELS * camera.zoom, { width, height, owner, chosen } = land;
  // High ground is drawn further up, so rows below the picture may still show in it.
  const lift = 8, left = Math.max(0, Math.floor(camera.x / TILE_SIZE_PIXELS)), right = Math.min(width - 1, Math.ceil(left + viewport.width / size) + 1), top = Math.max(0, Math.floor(camera.y / TILE_SIZE_PIXELS)), bottom = Math.min(height - 1, Math.ceil(top + viewport.height / size) + lift);
  const lines: [number, number, number, number][] = [], level = (x: number, y: number) => terrain === null ? 0 : terrainElevationAt(terrain, x, y), corner = (x: number, y: number) => paintTileCorner(view, x, y);
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip();
  for (let tileY = top; tileY <= bottom; tileY += 1) for (let tileX = left; tileX <= right; tileX += 1) {
    const who = owner[tileY * width + tileX]!; if (who === 0) continue;
    const { x, y } = corner(tileX, tileY); if (y > viewport.y + viewport.height || y + size < viewport.y) continue;
    // Tiles of one height and one name are washed in one go, so no seams show between them.
    if (land.wash !== false) { const here = level(tileX, tileY); if (tileX === left || owner[tileY * width + tileX - 1] !== who || level(tileX - 1, tileY) !== here) {
      let to = tileX; while (to < right && owner[tileY * width + to + 1] === who && level(to + 1, tileY) === here) to += 1;
      const x0 = Math.round(x), y0 = Math.round(y); context.globalAlpha = who === chosen ? .46 : .26; context.fillStyle = land.colors[who - 1] ?? REGION_COLOURS[(who - 1) % REGION_COLOURS.length]!; context.fillRect(x0, y0, Math.round(x + (to - tileX + 1) * size) - x0, Math.round(y + size) - y0);
    } }
    if (tileY === 0 || owner[(tileY - 1) * width + tileX] !== who) lines.push([x, y, x + size, y]); if (tileX === 0 || owner[tileY * width + tileX - 1] !== who) lines.push([x, y, x, y + size]);
    if (tileX === width - 1 || owner[tileY * width + tileX + 1] === 0) lines.push([x + size, y, x + size, y + size]); if (tileY === height - 1 || owner[(tileY + 1) * width + tileX] === 0) lines.push([x, y + size, x + size, y + size]);
  }
  context.globalAlpha = 1; const thick = camera.zoom < 1 ? 1 : 2;
  for (const [wide, ink] of [[thick * 2, PAINT_MARKS.hand.shade], [thick, PAINT_MARKS.hand.line]] as const) {
    context.lineWidth = wide; context.strokeStyle = ink; context.lineCap = 'square'; context.beginPath(); for (const [x0, y0, x1, y1] of lines) { context.moveTo(Math.round(x0), Math.round(y0)); context.lineTo(Math.round(x1), Math.round(y1)); } context.stroke();
  }
  context.restore();
}

export interface RoomOverlayMark {
  readonly selectedRoom?: number;
  readonly selectedThing?: number;
  readonly selectedLamp?: number;
  readonly selectedDoor?: number;
  readonly draftShape?: RoomShape | null;
  readonly unreachable?: readonly (readonly [x: number, y: number])[];
  readonly showGuides?: boolean;
}

/** Spatial overlays for editing a `room_plan` space: room outlines, doorways, lamps, portals, and unreachable ground. */
export function drawRoomPlanOverlay(
  context: CanvasRenderingContext2D,
  space: SpaceContentDefinition,
  camera: { readonly x: number; readonly y: number; readonly zoom: number },
  overlay: RoomOverlayMark,
): void {
  const plan = space.roomPlan;
  if (!plan) return;
  const sx = (x: number) => (x - camera.x) * camera.zoom;
  const sy = (y: number) => (y - camera.y) * camera.zoom;
  const drawShape = (shape: RoomShape, mark: PaintMark) => {
    const look: Look = PAINT_MARKS[mark];
    context.save();
    context.strokeStyle = look.line;
    context.fillStyle = look.fill;
    context.lineWidth = 2;
    context.beginPath();
    if (shape.length === 3) {
      context.arc(sx(shape[0]), sy(shape[1]), shape[2] * camera.zoom, 0, Math.PI * 2);
    } else {
      context.rect(sx(shape[0]), sy(shape[1]), (shape[2] - shape[0]) * camera.zoom, (shape[3] - shape[1]) * camera.zoom);
    }
    context.fill();
    context.stroke();
    context.restore();
  };

  if (overlay.unreachable && overlay.unreachable.length > 0) {
    context.save();
    context.fillStyle = PAINT_MARKS.bad.fill;
    const size = Math.max(2, 4 * camera.zoom);
    for (const [x, y] of overlay.unreachable) context.fillRect(sx(x), sy(y), size, size);
    context.restore();
  }

  if (overlay.showGuides !== false) {
    if (overlay.selectedRoom !== undefined) {
      const room = plan.rooms[overlay.selectedRoom];
      if (room) for (const shape of room.shapes) drawShape(shape, 'raise');
    }
    plan.doors.forEach((door, index) => {
      drawShape(door.bounds, index === overlay.selectedDoor ? 'good' : 'held');
    });
    (plan.lamps ?? []).forEach((lamp, index) => {
      const x = sx(lamp.at[0]), y = sy(lamp.at[1]);
      context.save();
      context.strokeStyle = index === overlay.selectedLamp ? PAINT_MARKS.raise.line : PAINT_MARKS.known.line;
      context.lineWidth = index === overlay.selectedLamp ? 2 : 1;
      context.setLineDash([4, 4]);
      context.beginPath();
      context.arc(x, y, lamp.radius * camera.zoom, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
      context.fillStyle = index === overlay.selectedLamp ? MAP_SPATIAL_COLOURS.selectedMarker : PAINT_MARKS.raise.line;
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fill();
      context.restore();
    });
    if (overlay.selectedThing !== undefined) {
      const thing = plan.things?.[overlay.selectedThing];
      if (thing) {
        const x = sx(thing.at[0]), y = sy(thing.at[1]);
        context.save();
        context.strokeStyle = PAINT_MARKS.good.line;
        context.lineWidth = 2;
        context.strokeRect(x - 8 * camera.zoom, y - 12 * camera.zoom, 16 * camera.zoom, 14 * camera.zoom);
        context.restore();
      }
    }
    const pin = (tileX: number, tileY: number, mark: PaintMark, letter: string) => {
      const x = sx(tileX * 16), y = sy(tileY * 16), size = 16 * camera.zoom, look: Look = PAINT_MARKS[mark];
      context.save();
      context.fillStyle = look.fill;
      context.strokeStyle = look.line;
      context.lineWidth = 2;
      context.fillRect(x, y, size, size);
      context.strokeRect(x, y, size, size);
      context.fillStyle = MAP_SPATIAL_COLOURS.selectedMarker;
      context.font = 'bold 11px monospace';
      context.fillText(letter, x + 4, y + 12);
      context.restore();
    };
    pin(plan.arrival[0], plan.arrival[1], 'good', 'IN');
    pin(plan.exit[0], plan.exit[1], 'known', 'EX');
    for (const portal of space.portals ?? []) {
      if (portal.fromSpace === space.id) pin(portal.fromTileX, portal.fromTileY, 'held', 'DO');
    }
  }

  if (overlay.draftShape) drawShape(overlay.draftShape, 'good');
}

export type PrivateLineLook = keyof typeof PRIVATE_LINE_COLOURS;
/** One stretch of the line as the game draws it, in device dots. */
export { drawPrivateLine };
/** A line on the land, as high as the floor on which it lies, tile by tile: it climbs with the ground. `side`: the floor is right of it or below it (1), or on the other side. */
export function drawPrivateEdge(context: CanvasRenderingContext2D, view: PaintView, line: PrivateLineLook, edge: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; readonly side: 1 | -1 }): void {
  const flat = edge.top === edge.bottom, first = (flat ? edge.left : edge.top) / TILE_SIZE_PIXELS, tiles = (edge.right - edge.left + edge.bottom - edge.top) / TILE_SIZE_PIXELS, across = (flat ? edge.top : edge.left) / TILE_SIZE_PIXELS, { viewport } = view;
  const lift = (at: number) => { const tileX = flat ? first + at : across - (edge.side === 1 ? 0 : 1), tileY = flat ? across - (edge.side === 1 ? 0 : 1) : first + at, { x, y, size } = paintTileCorner(view, tileX, tileY); return flat ? { x, y: y + (edge.side === 1 ? 0 : size), size } : { x: x + (edge.side === 1 ? 0 : size), y, size }; };
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip();
  for (let at = 0; at < tiles;) {
    const from = lift(at); let to = at + 1; while (to < tiles && (flat ? lift(to).y === from.y : Math.abs(lift(to).y - from.y - (to - at) * from.size) < .5)) to += 1;
    const long = (to - at) * from.size; drawPrivateLine(context, line, from, flat ? { x: from.x + long, y: from.y } : { x: from.x, y: from.y + long }, view.camera.zoom, to - at > 1); at = to;
  }
  context.restore();
}
/** The line as a small picture beside what it means. */
export const PRIVATE_SAMPLE = Object.freeze({ width: 36, height: 12, density: 2 });
export function paintPrivateSample(canvas: HTMLCanvasElement, line: PrivateLineLook): void {
  const { width, height, density } = PRIVATE_SAMPLE; canvas.width = width * density; canvas.height = height * density;
  const context = canvas.getContext('2d'); if (context) drawPrivateLine(context, line, { x: density, y: density * height / 2 }, { x: density * (width - 1), y: density * height / 2 }, density, false);
}
/** The tiles of the private areas of a room or of the land: a wash in the colour of their line, the chosen one stronger and with an edge. */
export function drawPrivateTiles(context: CanvasRenderingContext2D, view: PaintView, line: PrivateLineLook, tiles: readonly MapPoint[], chosen: boolean): void {
  const { fill, line: edge, shade } = PRIVATE_LINE_COLOURS[line], { viewport } = view, inside = new Set(tiles.map(({ tileX, tileY }) => key(tileX, tileY))), lines: [number, number, number, number][] = [];
  context.save(); context.beginPath(); context.rect(viewport.x, viewport.y, viewport.width, viewport.height); context.clip(); context.fillStyle = fill; context.globalAlpha = chosen ? 1 : .5;
  for (const { tileX, tileY } of tiles) {
    const { x, y, size } = paintTileCorner(view, tileX, tileY); context.fillRect(x, y, size, size);
    if (!inside.has(key(tileX, tileY - 1))) lines.push([x, y, x + size, y]); if (!inside.has(key(tileX, tileY + 1))) lines.push([x, y + size, x + size, y + size]); if (!inside.has(key(tileX - 1, tileY))) lines.push([x, y, x, y + size]); if (!inside.has(key(tileX + 1, tileY))) lines.push([x + size, y, x + size, y + size]);
  }
  for (const [wide, ink] of chosen ? [[4, shade], [2, edge]] as const : [[1, edge]] as const) { context.lineWidth = wide; context.strokeStyle = ink; context.lineCap = 'square'; context.beginPath(); for (const [x0, y0, x1, y1] of lines) { context.moveTo(Math.round(x0), Math.round(y0)); context.lineTo(Math.round(x1), Math.round(y1)); } context.stroke(); }
  context.restore();
}

export interface BackdropKey {
  readonly tileX: number;
  readonly tileY: number;
  readonly share: number;
  readonly width: number;
  readonly height: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly document: unknown;
  readonly terrainIdentity: unknown;
  readonly terrain: unknown;
  readonly liveMarkers: unknown;
  readonly visualVersion: number;
  readonly art: unknown;
}

function sameBackdropKey(a: BackdropKey | null, b: BackdropKey): boolean {
  return a !== null
    && a.tileX === b.tileX && a.tileY === b.tileY && a.share === b.share
    && a.width === b.width && a.height === b.height
    && a.scaleX === b.scaleX && a.scaleY === b.scaleY
    && a.document === b.document && a.terrainIdentity === b.terrainIdentity
    && a.terrain === b.terrain && a.liveMarkers === b.liveMarkers
    && a.visualVersion === b.visualVersion && a.art === b.art;
}

/** Retains the dimmed static map backdrop behind content pages so hovering,
 * typing and scrolling blit one cached bitmap instead of redrawing the live island. */
export class BackdropCache {
  #canvas: HTMLCanvasElement | null = null;
  #key: BackdropKey | null = null;

  constructor(
    private readonly createCanvas: () => HTMLCanvasElement | null = () =>
      typeof document === 'undefined' ? null : document.createElement('canvas'),
  ) {}

  draw(
    context: CanvasRenderingContext2D,
    bounds: UiRect,
    key: Omit<BackdropKey, 'width' | 'height' | 'scaleX' | 'scaleY'>,
    render: (target: CanvasRenderingContext2D, localBounds: UiRect) => void,
  ): void {
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const transform = typeof context.getTransform === 'function' ? context.getTransform() : null;
    const scaleX = transform && transform.a > 0 ? transform.a : 1;
    const scaleY = transform && transform.d > 0 ? transform.d : 1;
    const pixelW = Math.max(1, Math.round(bounds.width * scaleX));
    const pixelH = Math.max(1, Math.round(bounds.height * scaleY));
    const fullKey: BackdropKey = {
      ...key, width: bounds.width, height: bounds.height, scaleX, scaleY,
    };

    if (!sameBackdropKey(this.#key, fullKey) || this.#canvas === null || this.#canvas.width !== pixelW || this.#canvas.height !== pixelH) {
      const canvas = this.#canvas ?? this.createCanvas();
      if (canvas === null) {
        render(context, bounds);
        return;
      }
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;
      const off = canvas.getContext('2d');
      if (off === null) {
        render(context, bounds);
        return;
      }
      off.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      off.imageSmoothingEnabled = false;
      off.clearRect(0, 0, bounds.width, bounds.height);
      render(off, { x: 0, y: 0, width: bounds.width, height: bounds.height });
      this.#canvas = canvas;
      this.#key = fullKey;
    }

    const smoothing = context.imageSmoothingEnabled;
    context.imageSmoothingEnabled = false;
    context.drawImage(this.#canvas, bounds.x, bounds.y, bounds.width, bounds.height);
    context.imageSmoothingEnabled = smoothing;
  }

  clear(): void {
    this.#key = null;
  }

  dispose(): void {
    if (this.#canvas !== null) {
      this.#canvas.width = 0;
      this.#canvas.height = 0;
      this.#canvas = null;
    }
    this.#key = null;
  }
}
