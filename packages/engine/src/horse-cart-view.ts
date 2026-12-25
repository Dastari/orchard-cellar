import type { Direction } from '@orchard/sim';
import { selectAtlasFrame, type LoadedAsset } from '@orchard/ui';
import { riderPose, wardrobeArt } from '@orchard/ui/wardrobe';

import { CARTS, cartPoint, cartView, CART_BAR_COLOURS, CART_RING_HEIGHT, CART_STAND_BEFORE, HORSE_IN_SHAFTS, PEDLAR_LANTERN, SLANTED_RIDER, type CartKind } from './cart-art.js';
import { artSlot } from './lazy-art.js';
import { drawAnchored, drawOverworldHorse, horseFrameForDirection, type ActorHolding, type OverworldArt, type PlayerAppearanceVisual } from './overworld-art.js';
import { appearanceLook, drawPlayerFigure } from './player-figure.js';

/** Horse carts as they are put together from their pictures (wiki: Art/Art Bible/Horse Carts). Pixels of the game; nothing here moves or decides anything. */
export interface ShownCart {
  readonly id: string;
  readonly kind: CartKind;
  /** The ground under the axle. */
  readonly x: number; readonly y: number;
  readonly heading: number;
  /** Way rolled in pixels, for the wheels. */
  readonly rolled: number;
  readonly loadKind: string; readonly loadLevel: number;
  /** What is built of it: the wheels, then the body, then all of it. */
  readonly built: 'site' | 'wheels' | 'body' | 'whole';
  /** Nothing holds up its front, so its legs are down. */
  readonly stands: boolean;
}
export interface Place { readonly cameraX: number; readonly cameraY: number; readonly zoom: number }
/** Whether there is such a picture. The build of the art keeps a single one as a state and wheels as variants, so it is asked for by name alone. */
const has = (asset: LoadedAsset, name: string): boolean => selectAtlasFrame(asset.metadata, name) !== null;
const LEVELS = ['', 'little', 'half', 'full'] as const;

export function drawCart(context: CanvasRenderingContext2D, cart: ShownCart, { cameraX, cameraY, zoom }: Place): void {
  const { view, toLeft } = cartView(cart.heading), body = artSlot(`vehicle_cart_${cart.kind}`).value, step = Math.floor(cart.rolled / CARTS[cart.kind].wheelStep);
  const put = (asset: LoadedAsset, name: string, frame = 0) => { if (has(asset, name)) drawAnchored(context, asset, name, frame, cart.x, cart.y, cameraX, cameraY, zoom, toLeft); };
  if (cart.built === 'site') { drawAnchored(context, artSlot('vehicle_cart_site').value, 'base', 0, cart.x, cart.y, cameraX, cameraY, zoom); return; }
  const wheel = ((step % 4) + 4) % 4, before = CART_STAND_BEFORE.includes(view), level = LEVELS[cart.loadLevel] ?? '';
  put(body, `wheels_behind_${view}`, wheel);
  if (cart.built !== 'wheels') {
    if (cart.stands && !before) put(body, `stand_${view}`);
    if (level === '' || cart.loadKind === '') put(body, view); else put(artSlot(`vehicle_cart_${cart.kind}_${cart.loadKind}`).value, `${view}_${level}`);
    if (cart.stands && before) put(body, `stand_${view}`);
  }
  put(body, `wheels_before_${view}`, wheel);
}
/** The flame of the pedlar's lantern at night, over everything else of the cart. */
export function drawCartLantern(context: CanvasRenderingContext2D, cart: ShownCart, { cameraX, cameraY, zoom }: Place): void {
  const { view, toLeft } = cartView(cart.heading), body = artSlot(`vehicle_cart_${cart.kind}`).value;
  if (cart.kind === 'pedlar' && cart.built === 'whole' && has(body, `lamp_${view}`)) drawAnchored(context, body, `lamp_${view}`, 0, cart.x, cart.y, cameraX, cameraY, zoom, toLeft);
}
export function cartLantern(cart: ShownCart): { readonly x: number; readonly y: number; readonly radiusTiles: number } | null {
  if (cart.kind !== 'pedlar' || cart.built !== 'whole') return null;
  const [x, y] = cartPoint(cart.heading, PEDLAR_LANTERN.along, PEDLAR_LANTERN.across);
  return { x: cart.x + x, y: cart.y + y - PEDLAR_LANTERN.height, radiusTiles: PEDLAR_LANTERN.radiusTiles };
}
/** The ground under a ring of a cart. */
export function shownRing(cart: Pick<ShownCart, 'kind' | 'x' | 'y' | 'heading'>, end: 'front' | 'back'): readonly [number, number] {
  const [x, y] = cartPoint(cart.heading, CARTS[cart.kind][end]);
  return [cart.x + x, cart.y + y];
}
const DEGREES: Readonly<Record<Direction, number>> = { right: 0, upRight: 45, up: 90, upLeft: 135, left: 180, downLeft: 225, down: 270, downRight: 315 };
export const directionDegrees = (facing: Direction): number => DEGREES[facing];
/** The pin at the end of the shafts, where the first cart hangs, from where the horse or the person stands. */
export function shaftPin(x: number, y: number, facing: Direction, hand: boolean): readonly [number, number] {
  const { view, toLeft } = cartView(DEGREES[facing]);
  const [dx, dy] = hand ? { side: [13, 2.5], up_side: [9, -1], down_side: [9, 8], up: [0, -7], down: [0, 12] }[view] as [number, number] : HORSE_IN_SHAFTS[view].foot;
  return [x - (toLeft ? -dx : dx), y - dy];
}
/** The bar from ring to ring. */
export function drawCartBar(context: CanvasRenderingContext2D, from: readonly [number, number], to: readonly [number, number], { cameraX, cameraY, zoom }: Place): void {
  const [ax, ay] = from, [bx, by] = to, steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2);
  if (steps < 2) return;
  const [edge, iron, light] = CART_BAR_COLOURS, unit = zoom / 2;
  const at = (i: number): [number, number] => [Math.round((ax + (bx - ax) * i / steps) * 2) * unit - Math.round(cameraX * zoom), Math.round((ay + (by - ay) * i / steps - CART_RING_HEIGHT) * 2) * unit - Math.round(cameraY * zoom)];
  context.fillStyle = edge;
  for (let i = 0; i <= steps; i += 1) { const [x, y] = at(i); context.fillRect(x - unit * 2, y - unit * 2, unit * 5, unit * 5); }
  context.fillStyle = iron;
  for (let i = 0; i <= steps; i += 1) { const [x, y] = at(i); context.fillRect(x - unit, y - unit, unit * 3, unit * 3); }
  context.fillStyle = light;
  for (let i = 0; i <= steps; i += 1) { const [x, y] = at(i); context.fillRect(x - unit, y - unit, unit * 2, unit); }
}

export interface Hauler { readonly x: number; readonly y: number; readonly facing: Direction; readonly moving: boolean; readonly frame: number }
/** The shafts on both sides of whoever goes between them: first what is `behind`, then the horse or the person, then what is `before`. */
export function drawShafts(context: CanvasRenderingContext2D, name: 'behind' | 'before', { x, y, facing }: Pick<Hauler, 'x' | 'y' | 'facing'>, hand: boolean, { cameraX, cameraY, zoom }: Place): void {
  const asset = artSlot('vehicle_cart_shafts').value, { view, toLeft } = cartView(DEGREES[facing]), full = `${hand ? 'hand_' : ''}${name}_${view}`, [pinX, pinY] = shaftPin(x, y, facing, hand);
  if (has(asset, full)) drawAnchored(context, asset, full, 0, pinX, pinY, cameraX, cameraY, zoom, toLeft);
}
/** The horse in the shafts, alone or with its rider. */
export function drawHorseInShafts(context: CanvasRenderingContext2D, art: OverworldArt, hauler: Hauler, variant: number, place: Place,
  rider: { readonly appearance: PlayerAppearanceVisual; readonly holding: ActorHolding } | null): void {
  const { x, y, facing, moving, frame } = hauler, { cameraX, cameraY, zoom } = place, { view, toLeft } = cartView(DEGREES[facing]);
  const harness = artSlot('horse_harness').value, motion = moving ? 'walk' : 'idle', slanted = view === 'up_side' || view === 'down_side';
  drawShafts(context, 'behind', hauler, false, place);
  if (slanted) {
    // Drawn to the left, as every horse; the rider of the side view sits on it.
    drawAnchored(context, artSlot(`horse_slanted_0${variant % 5 + 1}`).value, `${motion}_${view}`, frame, x, y, cameraX, cameraY, zoom, !toLeft);
    drawAnchored(context, harness, `${motion}_${view}`, frame, x, y, cameraX, cameraY, zoom, !toLeft);
    if (rider !== null) {
      const side: Direction = toLeft ? 'left' : 'right', look = appearanceLook(rider.appearance), [dx, dy] = SLANTED_RIDER[view];
      drawPlayerFigure(context, look, riderPose(look, { facing: side, ...rider.holding }, horseFrameForDirection(side, moving, frame, true), wardrobeArt.wardrobe), toLeft,
        { x: x + (toLeft ? -dx : dx), y: y + dy, cameraX, cameraY, zoom });
    }
  } else if (rider === null) {
    drawOverworldHorse(context, art, x, y, facing, moving, frame, cameraX, cameraY, zoom, false, undefined, variant);
    drawAnchored(context, harness, `${motion}_${view}`, moving ? frame : 0, x, y, cameraX, cameraY, zoom, !toLeft);
  } else {
    drawOverworldHorse(context, art, x, y, facing, moving, frame, cameraX, cameraY, zoom, true, rider.appearance, variant, undefined, rider.holding,
      () => drawAnchored(context, harness, `ridden_${motion}_${view}`, moving ? frame % 6 : frame % 2, x, y, cameraX, cameraY, zoom, toLeft));
  }
  drawShafts(context, 'before', hauler, false, place);
}
