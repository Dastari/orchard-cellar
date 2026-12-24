/**
 * What the pictures of the horse carts need to be put together (wiki: Art/Art Bible/Horse Carts). Drawings and numbers only:
 * nothing here moves, stores or draws anything.
 *
 * A cart is drawn as `wheels_behind_<view>`, then its body, then `wheels_before_<view>`; the wheels step with the way driven.
 * The empty body is `<view>` of `vehicle_cart_<kind>`, a loaded one `<view>_<level>` of `vehicle_cart_<kind>_<load>`.
 * All of them stand on their anchor, the ground under the axle. Pixels are game pixels, 16 to a tile.
 */
export type CartKind = 'farm' | 'pedlar' | 'dray';
export const CART_LOADS = ['hay', 'crops', 'boxes', 'barrels', 'mixed'] as const;
export const CART_LEVELS = ['little', 'half', 'full'] as const;
/** Carts are drawn to the right, horses to the left; the other side is the mirror. */
export const CART_VIEWS = ['side', 'up_side', 'up', 'down_side', 'down'] as const;
export type CartView = typeof CART_VIEWS[number];

/** Degrees, anticlockwise: 0 to the right, 90 away from us. In steps of 45. */
export function cartView(degrees: number): { readonly view: CartView; readonly toLeft: boolean } {
  const step = ((Math.round(degrees / 45) % 8) + 8) % 8;
  return { view: (['side', 'up_side', 'up', 'up_side', 'side', 'down_side', 'down', 'down_side'] as const)[step]!, toLeft: step >= 3 && step <= 5 };
}

/** What lies along our line of sight is drawn shorter: a way of one pixel straight up or down the picture counts as 1 / 0.65 pixels. */
export const CART_WAY_DEPTH = 0.65;
/** From the ground under the axle to a point of the cart, on the picture. `along` forward, `across` to the left of the way. */
export function cartPoint(degrees: number, along: number, across = 0): readonly [x: number, y: number] {
  const turn = degrees * Math.PI / 180, sine = Math.sin(turn), cosine = Math.cos(turn), stretch = (1 + 0.3 * Math.abs(sine)) / 2;
  return [along * cosine - across * sine, -(along * sine + across * cosine) * stretch];
}

export interface CartArt {
  /** The two rings, along the cart from the axle. */
  readonly front: number;
  readonly back: number;
  /** One picture of the wheels per so many pixels of way; four pictures, then the first again. */
  readonly wheelStep: number;
  /** Pixels that `CART_GAP.lengthwise` grows by beside this cart, because it is tall. */
  readonly tall: number;
  /** Height above the feet, empty and by level: driving sideways, slanted, and up or down. Covers, never blocks. */
  readonly height: { readonly side: readonly number[]; readonly slanted: readonly number[]; readonly lengthwise: readonly number[] };
}
const wheelStep = (radius: number): number => 2 * Math.PI * radius / 32;
export const CARTS: Readonly<Record<CartKind, CartArt>> = {
  farm: { front: 12.2, back: -13.4, wheelStep: wheelStep(6.3), tall: 0, height: { side: [17, 17, 17, 22], slanted: [18, 18, 18, 22], lengthwise: [15, 15, 15, 21] } },
  pedlar: { front: 12.2, back: -13, wheelStep: wheelStep(5.7), tall: 7, height: { side: [26, 26, 26, 29], slanted: [29, 29, 29, 30], lengthwise: [28, 28, 28, 29] } },
  dray: { front: 14, back: -15, wheelStep: wheelStep(3.7), tall: 3, height: { side: [14, 14, 15, 22], slanted: [16, 16, 17, 22], lengthwise: [14, 15, 15, 21] } },
};
/** Ground that blocks, from the foot point: left, top, right, bottom. Shafts and bars do not block. */
export const CART_FEET: Readonly<Record<CartView, readonly [number, number, number, number]>> = {
  side: [-12, -4, 11, 4], up_side: [-10, -6, 10, 6], down_side: [-10, -6, 10, 6], up: [-8, -8, 8, 8], down: [-8, -8, 8, 8],
};

/** Rings hang so high above the ground. The bar goes straight from ring to ring, two pixels thick; dark edge, iron, light. */
export const CART_RING_HEIGHT = 6.4;
export const CART_BAR_COLOURS = ['#10111e', '#535968', '#a9b0b6'] as const;
/**
 * The free way between two links. `across`: the way runs across the picture; `lengthwise`: towards or away from us, plus `tall` of the
 * taller of the two carts. In between, by the sine of the way's direction, averaged over `ease` pixels to both sides, or the gap would jump.
 */
export const CART_GAP = { across: 9, lengthwise: 23, ease: 18, pinAcross: 0, pinLengthwise: 10 } as const;

/** The flame of the pedlar's lantern (`lamp_<view>`, over the body at night) and how far it shines. Hidden by the cart where it drives towards us. */
export const PEDLAR_LANTERN = { along: -13.2, across: -3.4, height: 17.8, radiusTiles: 3 } as const;
/** Legs and hanging bar of a cart that stands alone: behind the body, or before it where we see its front. */
export const CART_STAND_BEFORE: readonly CartView[] = ['down', 'down_side'];

/**
 * The horse in the shafts. The pin of the shafts is the front ring of the first cart, or `CART_GAP.pin…` before it.
 * `foot`: from the pin to the horse's anchor, for a horse that goes to the right, or up or down. `depth`: added to the pin's y for sorting.
 * Order: `behind_<view>` of `vehicle_cart_shafts`, horse, `horse_harness`, rider, `before_<view>`. A person pulls with `hand_behind_…` and `hand_before_…`.
 */
export const HORSE_IN_SHAFTS: Readonly<Record<CartView, { readonly foot: readonly [number, number]; readonly depth: number }>> = {
  side: { foot: [16, 4.5], depth: 0 }, up_side: { foot: [11, -0.5], depth: -4 }, up: { foot: [-0.5, -3.5], depth: -8 },
  down_side: { foot: [11, 12], depth: 8 }, down: { foot: [-0.5, 19.5], depth: 19 },
};
/** A slanted horse is drawn whole, and the rider's picture of the side view sits on it, moved by so much (horse to the right; mirrored to the left). */
export const SLANTED_RIDER = { up_side: [0, -3], down_side: [-1, -3.5] } as const;
