import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, treasureDistanceFits, treasureNumbers } from '@orchard/sim';
import { isShovel, readTreasureMap } from './treasure-maps.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry(), numbers = treasureNumbers(registry), ann = new Identity(5n), here = { tileX: 200, tileY: 200 }, MINUTE = 60_000_000n;
interface Tree { id: bigint; kind: string; tileX: number; tileY: number; depleted: boolean; growthStage: number }
interface Spot { identity: Identity; spaceId: number; tileX: number; tileY: number; beside: string; readMicros: bigint }
function world(trees: readonly Tree[]) {
  let spot: Spot | null = null;
  const db = { world_resource: { by_chunk: { filter: ([spaceId, x, y]: readonly number[]) => spaceId === 0 ? trees.filter((tree) => tree.tileX >> 4 === x && tree.tileY >> 4 === y) : [] } },
    treasure_spot: { insert: (row: Spot) => { spot = row; }, identity: { find: () => spot, update: (row: Spot) => { spot = row; }, delete: () => { spot = null; } } } } as unknown as WorldReducerContext['db'];
  const read = (more: { at?: { tileX: number; tileY: number }; hasShovel?: boolean; now?: bigint; seed?: number; open?: (x: number, y: number) => boolean; hidden?: (id: bigint) => boolean } = {}) => readTreasureMap(db, registry, { identity: ann, here: more.at ?? here, hasShovel: more.hasShovel ?? true, nowMicros: more.now ?? 1n, seed: [more.seed ?? 1],
    ground: { spaceId: 0, sizeTiles: 832, open: more.open ?? (() => true), hidden: more.hidden ?? (() => false) } }, (code) => { throw new Error(code); });
  return { read, spot: () => spot };
}
const wood = Array.from({ length: 900 }, (_none, index): Tree => ({ id: BigInt(index), kind: index % 2 === 0 ? 'tree_oak' : 'tree_birch', tileX: 60 + (index % 30) * 9, tileY: 60 + Math.floor(index / 30) * 9, depleted: false, growthStage: 3 }));

describe('the cross on a treasure map', () => {
  it('lies at the foot of a real tree, a walk away, and is dug up there with a shovel', () => {
    const { read, spot } = world(wood); expect(read()).toBe('read'); const cross = spot()!;
    expect(wood.some((tree) => tree.kind === cross.beside && tree.tileX === cross.tileX && tree.tileY + 1 === cross.tileY)).toBe(true); expect(treasureDistanceFits(numbers, here, cross)).toBe(true);
    expect(() => read()).toThrow('treasure_far'); expect(spot()).toBe(cross);
    expect(() => read({ at: cross, hasShovel: false })).toThrow('treasure_needs_shovel'); expect(spot()).toBe(cross);
    expect(read({ at: cross })).toBe('dug'); expect(spot()).toBeNull(); expect(read({ at: cross, seed: 2 })).toBe('read');
  });
  it('is not the same for everybody and every map', () => {
    const places = new Set(Array.from({ length: 12 }, (_none, seed) => { const { read, spot } = world(wood); read({ seed }); return `${spot()!.tileX}/${spot()!.tileY}`; })); expect(places.size).toBeGreaterThan(8);
  });
  it('keeps away from trees that are felled, young or hidden, from stones, and from ground nobody can stand on', () => {
    for (const change of [{ depleted: true }, { growthStage: 1 }, { kind: 'rock_large' }]) expect(() => world(wood.map((tree) => ({ ...tree, ...change }))).read()).toThrow('treasure_nowhere');
    expect(() => world(wood).read({ hidden: () => true })).toThrow('treasure_nowhere'); expect(() => world(wood).read({ open: () => false })).toThrow('treasure_nowhere');
    const { read, spot } = world(wood); read({ open: (tileX) => tileX > 260 }); expect(spot()!.tileX).toBeGreaterThan(260);
  });
  it('gets another place after an hour, for a cross that somebody cannot get to', () => {
    const { read, spot } = world(wood); read(); const first = spot()!;
    expect(() => read({ now: 1n + 59n * MINUTE, seed: 9 })).toThrow('treasure_far'); expect(read({ now: 1n + 60n * MINUTE, seed: 9 })).toBe('read'); expect(spot()).not.toEqual(first);
    // Whoever has found it by then still digs it up.
    const cross = spot()!; expect(read({ at: cross, now: 900n * MINUTE })).toBe('dug');
  });
  it('knows every shovel of the game', () => {
    const shovels = [...registry.items.values()].filter(({ id, retired }) => retired !== true && /_shovel$|:shovel$/u.test(id)); expect(shovels.length).toBeGreaterThan(3);
    for (const { id } of shovels) expect(isShovel(registry, id.slice('item:'.length)), id).toBe(true); expect(isShovel(registry, 'iron_pickaxe')).toBe(false);
  });
});
