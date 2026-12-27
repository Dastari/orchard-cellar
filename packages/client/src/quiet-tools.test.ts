import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { nearestInteractionCandidate } from './interaction-targeting.js';
import { fightFrame } from './gameplay-people-fight.js';
import { quietAction, QuietTools, type QuietPerson, type QuietView } from './quiet-tools.js';
import { WatchMarks } from './watch-marks.js';

const registry = bootstrapContentRegistry(), GUARD = BigInt(registry.npcs.get('npc:town_guard_east')!.runtimeId);
const robber: QuietPerson = { id: 1n, spaceId: 0, kind: 'x', displayName: 'Robber', x: 10 * T, y: 10 * T, facing: 'down', health: 40, wanderDirection: 'watching' }, guard: QuietPerson = { ...robber, id: GUARD, displayName: 'Guard' };
function hands() {
  const calls = { use: vi.fn(), drag: vi.fn(), letGo: vi.fn(), tell: vi.fn() }, tools = new QuietTools(calls);
  const view = (more: Partial<QuietView> = {}): QuietView => ({ registry, spaceId: 0, tick: 100n, player: { x: 10 * T, y: 9 * T, low: true, facing: 'down' }, identityHex: 'me', inHand: 'cosh', bag: [], enemies: { get: id => id === 1n ? { enemyKind: 'enemy:road_swordhand', elite: '' } : undefined }, states: [], ...more });
  return { calls, view, offers: (people: readonly QuietPerson[], more?: Partial<QuietView>) => tools.interactions(view(more), people) };
}
describe('what the E key offers', () => {
  it('offers the cosh only behind somebody calm', () => {
    const it = hands(); expect(it.offers([robber]).map(({ prompt }) => prompt)).toEqual(['[E] Strike Robber down']);
    expect(it.offers([{ ...robber, facing: 'up' }])).toEqual([]); expect(it.offers([{ ...robber, wanderDirection: 'orbit' }])).toEqual([]); expect(it.offers([robber], { inHand: 'axe' })).toEqual([]);
  });
  it('blows the first dart of the bag that does something', () => {
    const it = hands(), far = { ...robber, y: 14 * T }, pipe = { inHand: 'blowpipe', bag: ['axe', 'dart_sleep', 'dart_plain'] };
    expect(it.offers([far], { ...pipe, bag: [] })).toEqual([]); it.offers([far], pipe)[0]!.activate(); expect(it.calls.use).toHaveBeenCalledWith(1n, 'dart_sleep', 'down');
    expect(it.offers([{ ...guard, y: 14 * T }], { ...pipe, bag: ['dart_plain'] })).toEqual([]);
  });
  it('uses the held tool before ordinary conversation at the very same guard', () => {
    const it = hands();
    const offer = it.offers([guard])[0]!;
    const talk = { ...offer, kind: 'merchant', priority: 4, stableId: 'merchant' };
    expect(nearestInteractionCandidate(guard.x, guard.y - T, [talk, offer])).toBe(offer);
    offer.activate();
    offer.activate();
    offer.activate();
    expect(it.calls.use).toHaveBeenCalledTimes(1);
    expect(it.calls.tell).toHaveBeenCalledTimes(2);
  });
  it('asks twice before a guard, every time', () => {
    const it = hands(); it.offers([guard])[0]!.activate(); expect(it.calls.use).not.toHaveBeenCalled(); expect(it.calls.tell).toHaveBeenCalled();
    it.offers([guard])[0]!.activate(); expect(it.calls.use).toHaveBeenCalledWith(GUARD, '', 'down');
    it.offers([guard])[0]!.activate(); expect(it.calls.use).toHaveBeenCalledTimes(1); expect(it.calls.tell).toHaveBeenCalledTimes(2);
    expect(it.offers([guard], { states: [{ subject: `npc:${GUARD}`, kind: 'steady', until: 200n }] })).toEqual([]);
  });
  it('requires fresh confirmation after switching tools or characters or waiting', () => {
    const it = hands();
    it.offers([guard])[0]!.activate();
    const pipe = { inHand: 'blowpipe', bag: ['dart_sleep'] };
    it.offers([guard], pipe)[0]!.activate();
    it.offers([guard], { ...pipe, identityHex: 'another' })[0]!.activate();
    it.offers([guard], { ...pipe, identityHex: 'another', tick: 180n })[0]!.activate();
    expect(it.calls.use).not.toHaveBeenCalled();
  });
  it('says nothing about the moves that have to be learned', () => {
    const it = hands(); expect(it.offers([robber], { inHand: 'bowstring' })).toEqual([]); expect(it.offers([robber], { inHand: 'blowpipe', bag: ['dart_waxed'] })).toEqual([]);
  });
  it('drags a sleeper, and then only lets go', () => {
    const it = hands(), asleep = { ...robber, wanderDirection: 'asleep' };
    expect(it.offers([asleep], { inHand: 'empty' }).map(({ prompt }) => prompt)).toEqual(['[E] Drag Robber away']);
    expect(it.offers([asleep], { states: [{ subject: 'player:me', kind: 'dragging', until: 200n }] })).toMatchObject([{ prompt: '[E] Let go', exclusive: true }]);
  });
});
it('shows each move once, and dragging until it ends', () => {
  expect(quietAction('quiet_pipe', 0, false)).toEqual({ kind: 'quiet_pipe', frame: 0 }); expect(quietAction('quiet_pipe', 27, false)?.frame).toBe(6); expect(quietAction('quiet_pipe', 28, false)).toBeNull(); expect(quietAction('quiet_pipe', 5, true)).toBeNull();
  expect(quietAction('quiet_drag', 900, true)).toEqual({ kind: 'quiet_drag', frame: 0 }); expect(quietAction('swing_axe', 1, false)).toBeNull();
});
it('shows a sleeper on the ground, without a cry over the head', () => {
  expect(fightFrame({ facing: 'down', moving: false, activity: 'asleep', health: 40, clock: 0, hitAge: 9, downFor: 9 }, { kind: 'swing_sword', frames: 4 })).toMatchObject({ disarmed: true, motion: { task: 'lie' } });
  const marks = new WatchMarks(); marks.observe([robber], 0); expect(marks.observe([{ ...robber, wanderDirection: 'asleep' }], 50).size).toBe(0);
});
