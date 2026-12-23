import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CART_FEET, CART_LEVELS, CART_LOADS, CART_RING_HEIGHT, CART_VIEWS, CARTS, cartPoint, cartView, PEDLAR_LANTERN, type CartKind, type CartView } from './cart-art.js';

interface Sprite { readonly size: [number, number]; readonly anchor: [number, number]; readonly frames: Record<string, string[][]>; readonly frameKinds: Record<string, string> }
const sprite = (path: string): Sprite => JSON.parse(readFileSync(new URL(`../../assets/${path}.sprite.json`, import.meta.url), 'utf8')) as Sprite;
const KINDS = Object.keys(CARTS) as CartKind[], DEGREES: Readonly<Record<CartView, number>> = { side: 0, up_side: 45, up: 90, down_side: -45, down: -90 };
const names = (asset: Sprite, groups: readonly string[]) => groups.filter(group => asset.frames[group] === undefined);

it('turns in eight steps, three of them mirrored', () => {
  expect([0, 45, 90, 135, 180, 225, 270, 315, -45, 22, 23, 360].map(cartView).map(({ view, toLeft }) => `${view}${toLeft ? ' left' : ''}`)).toEqual([
    'side', 'up_side', 'up', 'up_side left', 'side left', 'down_side left', 'down', 'down_side', 'down_side', 'side', 'up_side', 'side']);
});

it.each(KINDS)('%s cart: every view, wheel and load has its picture', kind => {
  const cart = sprite(`props/vehicle_cart_${kind}`);
  expect(names(cart, CART_VIEWS.flatMap(view => [view, `wheels_behind_${view}`, `stand_${view}`]))).toEqual([]);
  expect(names(cart, ['side', 'up_side', 'down_side'].map(view => `wheels_before_${view}`))).toEqual([]);
  for (const [group, pictures] of Object.entries(cart.frames)) if (group.startsWith('wheels_')) expect([pictures.length, cart.frameKinds[group]], group).toEqual([4, 'variant']);
  for (const load of CART_LOADS) {
    const loaded = sprite(`props/vehicle_cart_${kind}_${load}`);
    expect([loaded.size, loaded.anchor]).toEqual([cart.size, cart.anchor]);
    expect(names(loaded, CART_VIEWS.flatMap(view => CART_LEVELS.map(level => `${view}_${level}`))), load).toEqual([]);
  }
});

it.each(KINDS)('%s cart: the rings are drawn where the bar begins', kind => {
  const { frames, anchor } = sprite(`props/vehicle_cart_${kind}`);
  for (const view of CART_VIEWS) for (const along of [CARTS[kind].front, CARTS[kind].back]) {
    // The far ring of a cart that drives straight away or towards us is behind its body, which is drawn there too.
    const [x, y] = cartPoint(DEGREES[view], along), column = Math.floor(anchor[0] + x), row = Math.floor(anchor[1] + y - CART_RING_HEIGHT), rows = frames[view]![0]!;
    expect([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => (rows[row + dy]?.[column + dx] ?? '.') !== '.')), `${view} ${along}`).toBe(true);
  }
});

it.each(KINDS)('%s cart: the heights are those of the drawings, above the back edge of the feet', kind => {
  const top = (name: string, group: string): number => { const { frames, anchor } = sprite(name); return anchor[1] - frames[group]![0]!.findIndex(row => /[^.]/.test(row)); };
  for (const view of CART_VIEWS) {
    const heights = CARTS[kind].height[view === 'side' ? 'side' : view.endsWith('side') ? 'slanted' : 'lengthwise'], drawn = [top(`props/vehicle_cart_${kind}`, view),
      ...CART_LEVELS.map(level => Math.max(...CART_LOADS.map(load => top(`props/vehicle_cart_${kind}_${load}`, `${view}_${level}`))))];
    drawn.forEach((pixels, level) => expect(Math.abs(pixels + CART_FEET[view][1] - heights[level]!), `${view} ${level}: ${pixels}`).toBeLessThanOrEqual(2));
  }
});

it('lights the lantern where its flame is drawn', () => {
  const { frames, anchor } = sprite('props/vehicle_cart_pedlar');
  for (const view of ['side', 'up_side', 'up'] as const) {
    const [x, y] = cartPoint(DEGREES[view], PEDLAR_LANTERN.along, PEDLAR_LANTERN.across), column = Math.floor(anchor[0] + x), row = Math.floor(anchor[1] + y - PEDLAR_LANTERN.height), flame = frames[`lamp_${view}`]![0]!;
    expect([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => (flame[row + dy]?.[column + dx] ?? '.') !== '.')), view).toBe(true);
  }
});

it('has shafts, slanted horses in five coats and a harness for all of them', () => {
  const shafts = sprite('props/vehicle_cart_shafts'), harness = sprite('characters/horse_harness');
  expect(names(shafts, ['', 'hand_'].flatMap(by => [...['side', 'up_side', 'down_side', 'down'].map(view => `${by}behind_${view}`), ...['side', 'up_side', 'down_side', 'up'].map(view => `${by}before_${view}`)]))).toEqual([]);
  for (const coat of [1, 2, 3, 4, 5]) {
    const horse = sprite(`characters/horse_slanted_0${coat}`);
    expect([horse.size, horse.anchor, Object.fromEntries(Object.entries(horse.frames).map(([group, pictures]) => [group, pictures.length]))]).toEqual(
      [[32, 32], [16, 31], { idle_down_side: 1, walk_down_side: 6, idle_up_side: 1, walk_up_side: 6 }]);
  }
  for (const group of [...CART_VIEWS, 'ridden']) for (const [step, count] of [['idle', 1], ['walk', 6]] as const) {
    for (const name of group === 'ridden' ? ['side', 'up', 'down'].map(view => `ridden_${step}_${view}`) : [`${step}_${group}`]) expect(harness.frames[name]?.length, name).toBe(count);
  }
});
