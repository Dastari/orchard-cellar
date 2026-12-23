import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { BOOTSTRAP_ITEM_CONTAINER_CONTENT } from './index.js';
import { EMPTY_MEMORY_STONE, isMarkedStone, isMemoryStone, landRound, markedStone, MEMORY, placeName, WORN_MEMORY_STONE } from './memory-stones.js';
import { lodestoneNetwork, refuseFreight, TRAVEL } from './travel.js';

const registry = bootstrapContentRegistry(), network = lodestoneNetwork(registry)!, stone = (id: string) => network.byId.get(id)!;
const KINDS = [EMPTY_MEMORY_STONE, WORN_MEMORY_STONE, ...(['grass', 'sand', 'fern', 'falls', 'ash'] as const).map(look => markedStone(look, 1))];
describe('memory stones', () => {
  it('are items that take one slot each, hold their number and cannot be sold or mended', () => {
    for (const kind of KINDS) {
      const item = registry.items.get(`item:${kind}` as never); expect(item, kind).toBeDefined(); expect(isMemoryStone(kind)).toBe(true); expect(item!.maxStack).toBe(1); expect(item!.economy.sell).toBe(0);
      expect(item!.durability?.max).toBe(kind === EMPTY_MEMORY_STONE ? TRAVEL.stoneCharges : MEMORY.numbers); expect(MEMORY.numbers).toBeLessThan(2 ** 16);
      // An anvil mends only what has a rule for it. It would fill a stone for next to nothing.
      expect(JSON.stringify(item)).not.toContain('useWith');
    }
    expect(isMarkedStone(EMPTY_MEMORY_STONE)).toBe(false); expect(markedStone('ash', 0)).toBe(WORN_MEMORY_STONE);
  });
  it('are no freight, however many come along', () => { expect(refuseFreight(KINDS.map(itemKind => ({ itemKind, quantity: 1 })), BOOTSTRAP_ITEM_CONTAINER_CONTENT)).toBeNull(); });
  it('show the land they remember', () => {
    for (const { tileX, tileY, look, land } of network.stones) expect(landRound(network, tileX + 5, tileY - 5)).toEqual({ look, land });
    expect(landRound(network, stone('ash').tileX + 60, stone('ash').tileY + 30).land).toBe('cinderwake'); expect(landRound(network, stone('moss').tileX, stone('moss').tileY - 55)).toEqual({ look: 'grass', land: network.homeLand });
  });
  it('name a place by the stone it lies nearest to', () => {
    const { tileX, tileY } = stone('middle'), at = (dx: number, dy: number) => placeName(network, { spaceId: network.spaceId, tileX: tileX + dx, tileY: tileY + dy });
    expect(at(2, 3)).toEqual({ name: 'By the Middle Stone', tiles: 0 }); expect(at(0, -30)).toEqual({ name: 'North of the Middle Stone', tiles: 30 }); expect(at(-20, 20)).toEqual({ name: 'South-west of the Middle Stone', tiles: 28 }); expect(at(25, 1).name).toBe('East of the Middle Stone');
    expect(placeName(network, { spaceId: 70, tileX: 1, tileY: 1 })).toEqual({ name: 'Your farm', tiles: 0 });
  });
});
