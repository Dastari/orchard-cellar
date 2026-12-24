import { drawOverworldAvatar, WalkCover, walkAreas, type OverworldArt } from '@orchard/engine';
import { footObstacles, positionCollides, FIXED_UNITS_PER_PIXEL, TILE_SIZE_PIXELS, type CollisionMap, type FootBox, type ObjectBounds } from '@orchard/sim';
import type { UiRect } from '@orchard/ui/studio';
import { WALK_COLOURS } from './spatial-colours.js';
import { walkImage } from './walk-view.js';

/** A drawing with its anchor: the middle of the lower edge of the tile it stands on. */
export interface ThingPicture { readonly image: CanvasImageSource; readonly frame: UiRect; readonly anchor: readonly [number, number] }
/** Where the anchor lies in a small world of its own. */
const TILE = 40, X = TILE * TILE_SIZE_PIXELS + 8, Y = (TILE + 1) * TILE_SIZE_PIXELS, U = FIXED_UNITS_PER_PIXEL;
export interface ThingRoom { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
export interface ThingLook { readonly x: number; readonly y: number; readonly zoom: number }

const pictureBox = ({ frame, anchor }: ThingPicture): FootBox => [-anchor[0], -anchor[1], frame.width - anchor[0], frame.height - anchor[1]];
/** The back edge of each footprint box; a thing without one rises from its foot line. */
const backs = ({ feet, line }: Pick<ObjectBounds, 'feet' | 'line'>): readonly number[] => feet.length > 0 ? feet.map(box => box[1]) : [line];
/** How far the drawing rises above the back edge of its footprint: its height, where nobody has given another. */
export function drawnHeight(picture: ThingPicture, bounds: Pick<ObjectBounds, 'feet' | 'line'>, alpha: Uint8ClampedArray): number {
  const { width, height } = picture.frame; for (let at = 0; at < width * height; at++) if (alpha[at * 4 + 3]! > 150) return Math.max(0, Math.min(...backs(bounds)) + picture.anchor[1] - Math.floor(at / width)); return 0;
}
/** Where a thing ends at the top, one number for each box that has a height of its own. */
export const heightTops = (bounds: Pick<ObjectBounds, 'feet' | 'line' | 'height'>, drawn: number): readonly number[] => {
  const { height } = bounds, back = backs(bounds); return Array.isArray(height) ? height.map((one, index) => (back[index] ?? back[0]!) - one) : [Math.min(...back) - ((height as number | undefined) ?? drawn)];
};
/** The span and the lowest rows of a drawing, as a first footprint for a thing that has none. */
export function drawnFootprint(picture: ThingPicture, alpha: Uint8ClampedArray): FootBox | null {
  const { width, height } = picture.frame; let bottom = -1, left = width, right = 0;
  for (let y = height - 1; y >= 0 && (bottom < 0 || y > bottom - 8); y--) for (let x = 0; x < width; x++) if (alpha[(y * width + x) * 4 + 3]! > 150) { if (bottom < 0) bottom = y; left = Math.min(left, x); right = Math.max(right, x + 1); }
  return bottom < 0 ? null : [left - picture.anchor[0], bottom - 7 - picture.anchor[1], right - picture.anchor[0], bottom + 1 - picture.anchor[1]];
}
const collisionOf = (feet: readonly FootBox[]): CollisionMap => ({ width: TILE * 2, height: TILE * 2, blocked: new Uint8Array(TILE * TILE * 4), obstacles: footObstacles(feet, TILE, TILE) });
const collides = (map: CollisionMap, x: number, footY: number): boolean => positionCollides({ x: (X + x) * U, y: (Y + footY) * U }, map);
/** Where people end up who walk against the thing from every side, as their foot line from the anchor. */
export function thingWalkers({ feet }: Pick<ObjectBounds, 'feet'>): readonly (readonly [x: number, footY: number])[] {
  if (feet.length === 0) return []; const map = collisionOf(feet), l = Math.min(...feet.map(box => box[0])), t = Math.min(...feet.map(box => box[1])), r = Math.max(...feet.map(box => box[2])), b = Math.max(...feet.map(box => box[3])), x = Math.round((l + r) / 2), y = Math.round((t + b) / 2) + 9;
  return ([[0, -1], [-1, 0], [1, 0], [0, 1]] as const).map(([dx, dy]) => { let far = Math.max(r - l, b - t) + 40; while (far > 0 && !collides(map, x + dx * (far - 1), y + dy * (far - 1))) far--; return [x + dx * far, y + dy * far] as const; });
}

/** One thing on open ground: as the game shows it with people round it, and what its footprint and its height mean there. */
export class ThingWalk {
  #picture: { readonly of: ThingPicture; readonly alpha: Uint8ClampedArray; readonly box: FootBox } | null = null; #areas: { readonly key: string; readonly canvas: HTMLCanvasElement; readonly room: ThingRoom } | null = null;
  alpha(picture: ThingPicture): Uint8ClampedArray {
    const known = this.#picture; if (known && known.of.image === picture.image && known.of.frame.x === picture.frame.x && known.of.frame.y === picture.frame.y) return known.alpha;
    const { x, y, width, height } = picture.frame, canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const context = canvas.getContext('2d', { willReadFrequently: true }); if (!context) return new Uint8ClampedArray(width * height * 4);
    context.drawImage(picture.image, x, y, width, height, 0, 0, width, height); const alpha = context.getImageData(0, 0, width, height).data; let l = width, t = height, r = 0, b = 0; for (let at = 0; at < width * height; at++) if (alpha[at * 4 + 3]!) { const px = at % width, py = Math.floor(at / width); l = Math.min(l, px); r = Math.max(r, px + 1); t = Math.min(t, py); b = Math.max(b, py + 1); }
    this.#picture = { of: picture, alpha, box: r === 0 ? pictureBox(picture) : [l - picture.anchor[0], t - picture.anchor[1], r - picture.anchor[0], b - picture.anchor[1]] }; return alpha;
  }
  /** The ground that is shown: the thing, and room enough to walk round it. */
  room(picture: ThingPicture, { feet }: Pick<ObjectBounds, 'feet'>): ThingRoom {
    this.alpha(picture); const boxes = [this.#picture!.box, ...feet], left = Math.min(...boxes.map(box => box[0])) - 14, top = Math.min(...boxes.map(box => box[1])) - 26, right = Math.max(...boxes.map(box => box[2])) + 14, bottom = Math.max(...boxes.map(box => box[3])) + 14; return { left, top, width: right - left, height: bottom - top };
  }
  look(room: ThingRoom, bounds: UiRect): ThingLook { const zoom = Math.max(1, Math.min(12, Math.floor(Math.min(bounds.width / room.width, bounds.height / room.height)))); return { zoom, x: Math.round(bounds.x + bounds.width / 2 - (room.left + room.width / 2) * zoom), y: Math.round(bounds.y + bounds.height / 2 - (room.top + room.height / 2) * zoom) }; }
  areas(picture: ThingPicture, bounds: ObjectBounds): { readonly areas: Uint8Array; readonly room: ThingRoom } {
    const alpha = this.alpha(picture), room = this.room(picture, bounds), { width } = picture.frame, [left, top, right, bottom] = pictureBox(picture), cover = new WalkCover(X + room.left - 8, Y + room.top - 24, room.width + 16, room.height + 32), highest = Y + Math.min(...heightTops(bounds, Infinity));
    if (!bounds.flat) cover.add(0, 'thing', { left: X + left, top: Y + top, right: X + right, bottom: Y + bottom }, (x, y) => y < highest ? 0 : alpha[((y - Y - top) * width + x - X - left) * 4 + 3]!);
    for (const [l, t, r, b] of bounds.under ?? []) cover.add(0, 'over', { left: X + l, top: Y + t, right: X + r, bottom: Y + b }, () => 255);
    return { room, areas: walkAreas({ left: X + room.left, top: Y + room.top, width: room.width, height: room.height }, cover, { collision: collisionOf(bounds.feet), plane: () => 0, lift: () => 0, tileLift: () => 0, highest: 0, before: (_x, footY) => footY - Y >= bounds.line ? 1 : 0 }, 1) };
  }
  ground(context: CanvasRenderingContext2D, { x, y, width, height }: UiRect): void { context.fillStyle = WALK_COLOURS.ground; context.fillRect(x, y, width, height); }
  #ground(context: CanvasRenderingContext2D, bounds: UiRect): void { context.beginPath(); context.rect(bounds.x, bounds.y, bounds.width, bounds.height); context.clip(); context.imageSmoothingEnabled = false; context.fillStyle = WALK_COLOURS.ground; context.fillRect(bounds.x, bounds.y, bounds.width, bounds.height); }
  #thing(context: CanvasRenderingContext2D, picture: ThingPicture, { x, y, zoom }: ThingLook): void { const { frame, anchor } = picture; context.drawImage(picture.image, frame.x, frame.y, frame.width, frame.height, x - anchor[0] * zoom, y - anchor[1] * zoom, frame.width * zoom, frame.height * zoom); }
  /** People who went as far as they can from every side. Whoever is covered shows through, as they do in the game. */
  scene(context: CanvasRenderingContext2D, bounds: UiRect, picture: ThingPicture, shape: ObjectBounds, art: OverworldArt | null): void {
    const look = this.look(this.room(picture, shape), bounds), people = [...thingWalkers(shape)].sort((a, b) => a[1] - b[1]); context.save(); this.#ground(context, bounds);
    const person = ([x, footY]: readonly [number, number]) => { if (art) drawOverworldAvatar(context, art, x, footY, 'down', false, 0, -look.x / look.zoom, -look.y / look.zoom, look.zoom, null, null, undefined, 'empty', 0, true, 'normal'); };
    const behind = people.filter(([, footY]) => !shape.flat && footY < shape.line); behind.forEach(person); this.#thing(context, picture, look); context.globalAlpha = .45; behind.forEach(person); context.globalAlpha = 1; people.filter(at => !behind.includes(at)).forEach(person); context.restore();
  }
  /** The footprint on the ground, the ground that is covered, the foot line and the height. `held` is what the hand works on now. */
  plan(context: CanvasRenderingContext2D, bounds: UiRect, picture: ThingPicture, shape: ObjectBounds, held: 'feet' | 'under' | 'line' | 'height' | null, box: number): void {
    const key = `${picture.frame.x} ${picture.frame.y} ${picture.frame.width} ${JSON.stringify(shape)}`;
    if (this.#areas?.key !== key) { const { areas, room } = this.areas(picture, shape), canvas = document.createElement('canvas'); canvas.width = room.width; canvas.height = room.height; canvas.getContext('2d')?.putImageData(walkImage(areas, room.width, room.height), 0, 0); this.#areas = { key, canvas, room }; }
    const { canvas, room } = this.#areas, look = this.look(room, bounds), { x, y, zoom } = look; context.save(); this.#ground(context, bounds); this.#thing(context, picture, look);
    context.drawImage(canvas, x + room.left * zoom, y + room.top * zoom, room.width * zoom, room.height * zoom);
    const level = (at: number, colour: string, on: boolean) => { const thick = on ? 3 : 1, from = x + room.left * zoom + 6; context.fillStyle = WALK_COLOURS.shade; context.fillRect(from, y + at * zoom - thick, room.width * zoom - 12, thick * 2 + 1); context.fillStyle = colour; context.fillRect(from, y + at * zoom - Math.floor(thick / 2), room.width * zoom - 12, thick); };
    const frame = ([l, t, r, b]: FootBox, colour: string, on: boolean) => { const at = [x + l * zoom, y + t * zoom, (r - l) * zoom, (b - t) * zoom] as const; context.lineWidth = on ? 6 : 3; context.strokeStyle = WALK_COLOURS.shade; context.strokeRect(...at); context.lineWidth = on ? 3 : 1; context.strokeStyle = colour; context.strokeRect(...at);
      if (on) for (const [cx, cy] of [[l, t], [r, t], [l, b], [r, b]] as const) { context.fillStyle = WALK_COLOURS.shade; context.fillRect(x + cx * zoom - 7, y + cy * zoom - 7, 14, 14); context.fillStyle = colour; context.fillRect(x + cx * zoom - 5, y + cy * zoom - 5, 10, 10); } };
    (shape.under ?? []).forEach((one, index) => frame(one, WALK_COLOURS.under, held === 'under' && index === box)); shape.feet.forEach((one, index) => { if (held === 'feet') frame(one, WALK_COLOURS.edge, index === box); });
    if (held === 'height') heightTops(shape, drawnHeight(picture, shape, this.alpha(picture))).forEach((top, index) => level(top, WALK_COLOURS.height, index === box)); if (!shape.flat) level(shape.line, WALK_COLOURS.line, held === 'line'); context.restore();
  }
}
