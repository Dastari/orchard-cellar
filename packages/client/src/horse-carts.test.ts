import { expect, it } from 'vitest';
import { TILE_SIZE_FIXED as TILE, type CollisionMap } from '@orchard/sim';
import { CART_REPAIR, cartSpec } from '@orchard/sim/horse-cart';
import type { HorseCart, ShipHold } from '@orchard/world-bindings/types';
import { cartHoldNumber, cartInteractions, type CartHost } from './horse-carts.js';
import { WorldInteractionRegistry, type WorldInteraction } from './world-interactions.js';

const cart = (id: bigint, more: Partial<HorseCart> = {}): HorseCart => ({ id, kind: 'dray', step: 3, brought: [], spaceId: 0, x: 20.5 * TILE, y: 20.5 * TILE, heading: 0, rolled: 0, lead: id, place: 0, pulledBy: '', horseId: 0n, driven: false, wear: 0, loadKind: '', loadLevel: 0, authorityTick: 0n, ...more }) as unknown as HorseCart;
const map = { width: 64, height: 64, blocked: new Uint8Array(64 * 64), obstacles: [] } as unknown as CollisionMap;
/** What E does for somebody at this place, beside everything else that E does there. */
function prompt(rows: readonly HorseCart[], x: number, y: number, more: Partial<CartHost> = {}, others: readonly WorldInteraction<never>[] = [], acts: unknown[] = []): string | null {
  const own = new Map(rows.map(row => [cartHoldNumber(row.id), {} as ShipHold])), at = { x: x * TILE, y: y * TILE }, registry = new WorldInteractionRegistry<null, never>();
  registry.register('others', () => others.map(other => ({ ...other, ...at })));
  registry.register('carts', () => cartInteractions({ rows, holds: own, player: { ...at, facing: 'right' }, riding: null, pulls: null, handsFull: false, load: null, selected: '', map, count: () => 0, label: item => item,
    act: (...what) => acts.push(what), place: (...what) => acts.push(what), open: what => acts.push(what), stow: what => acts.push(what), ...more }));
  const found = registry.resolve(null, at.x, at.y);
  found?.activate();
  return found?.prompt ?? null;
}
const dismount = { kind: 'horse', stableId: 'horse:1', x: 0, y: 0, exclusive: true, prompt: '[E] Dismount Horse', activate: () => undefined } as WorldInteraction<never>;

it('harnesses the horse in front of a cart that waits, and gets off everywhere else', () => {
  const acts: unknown[] = [], riding = { riding: 'horse' } as const;
  expect(prompt([cart(1n)], 22.2, 21, riding, [dismount], acts)).toBe('[E] Harness the horse');
  expect(acts).toEqual([['hitch', 1n, 'The horse is in the shafts']]);
  expect(prompt([cart(1n)], 25, 21, riding, [dismount])).toBe('[E] Dismount Horse');
  expect(prompt([cart(1n, { step: 1 })], 22.2, 21, riding, [dismount])).toBe('[E] Dismount Horse');
  expect(prompt([cart(1n)], 22.2, 21, { ...riding, holds: undefined }, [dismount])).toBe('[E] Dismount Horse');
});
it('goes on building from where the frame was set down, two tiles in front of oneself', () => {
  const first = cartSpec('dray')!.steps[0]!.parts, site = cart(1n, { step: 0 });
  expect(prompt([site], 18.1, 20.8)).toContain('Still needed');
  expect(prompt([site], 18.1, 20.8, { count: item => (item === first[0]!.item ? 1 : 0) })).toContain('[E] Put in');
});
it('opens, mends and takes the shafts on foot', () => {
  expect(prompt([cart(1n)], 20.5, 21.6)).toBe('[E] Open the Dray');
  expect(prompt([cart(1n)], 22, 20.8)).toBe('[E] Take the shafts');
  for (const y of [19.6, 21.6]) expect(prompt([cart(1n, { wear: 10_000_000 })], 20.5, y)).toMatch(/^\[E\] Open the Dray\. Worn wheels: /);
  expect(prompt([cart(1n, { wear: 10_000_000 })], 20.5, 21.6, { holds: undefined })).toMatch(/^Worn wheels: /);
  expect(prompt([cart(1n, { wear: 10_000_000 })], 20.5, 21.6, { count: item => CART_REPAIR.find(part => part.item === item)?.count ?? 0 })).toContain('[E] Repair');
  expect(prompt([cart(1n)], 20.5, 21.6, { holds: undefined })).toBeNull();
});
