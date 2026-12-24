import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, runtimeNpcMount } from '@orchard/sim';
import type { PlaceableContainerCell, ShipHold, WorldNpc } from '@orchard/world-bindings/types';
import { FilledContainerCells } from './net/filled-container-cells.js';
import { goesAboard, shipLoading, shownHold } from './ship-loading.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const registry = bootstrapContentRegistry();
const stack = (index: number, itemKind: string, contents?: bigint) => ({ index, itemKind, quantity: 1, durability: 0, lit: true, contents });
const hold = { id: 1n, boatId: 20n, capacity: 16, container: 90n, cells: [stack(0, 'wood')] } as unknown as ShipHold;
const cell = (index: number, itemKind: string, contents: bigint) => ({ ...stack(index, itemKind, contents), id: BigInt(100 + index), placeableId: 90n }) as unknown as PlaceableContainerCell;

describe('the hold as it is shown', () => {
  it('has the plain goods of its list and the filled things of the shared table, and stays the same while nothing changes', () => {
    const show = shownHold(), filled = new FilledContainerCells();
    expect(show(hold, filled)).toBe(hold); expect(show(undefined, filled)).toBeUndefined();
    filled.set(cell(4, 'chest', 7n));
    const first = show(hold, filled)!;
    expect(first.cells).toEqual([stack(0, 'wood'), stack(4, 'chest', 7n)]); expect(first.id).toBe(1n);
    expect(show(hold, filled)).toBe(first);
    filled.set(cell(5, 'quiver_hunter', 8n));
    expect(show(hold, filled)!.cells).toHaveLength(3);
    // Goods under another number are nobody's in this hold.
    expect(show({ ...hold, container: 91n }, filled)!.cells).toHaveLength(1);
  });
});

describe('loading a ship by hand', () => {
  const kind = [...registry.npcs.values()].find(npc => runtimeNpcMount(registry, { kind: npc.id.replace('npc:', ''), definitionId: npc.id } as never)?.adapter === 'boat')!;
  const boat = { id: 20n, definitionId: kind.id, kind: kind.id.replace('npc:', ''), x: 0, y: 0, health: 10, rider: undefined } as unknown as WorldNpc;
  const at = (more: Partial<Parameters<typeof shipLoading>[0]> = {}) => ({ registry, npcs: [boat], holds: new Map([[20n, hold]]), player: { x: 0, y: 0 }, load: 'chest', stow: vi.fn(), ...more });
  it('takes chests and barrels, not a workbench', () => {
    expect([{ kind: 'chest' }, { kind: 'barrel' }, { kind: 'workbench' }, null].map(carried => goesAboard(registry, carried))).toEqual([true, true, false, false]);
  });
  it('is offered beside the own ship, before boarding it', () => {
    const options = at(), e = new WorldInteractionRegistry<null>();
    e.register('ship', () => shipLoading(options)); e.register('boat', () => [{ kind: 'boat', stableId: 'boat:20', x: 0, y: 0, prompt: '[E] Board boat', activate: vi.fn() }]);
    const found = e.resolve(null, 0, 0)!;
    expect(found.prompt).toBe('[E] Load chest'); found.activate(); expect(options.stow).toHaveBeenCalledExactlyOnceWith(20n);
  });
  it.each([['with empty arms', { load: null }], ['at the ship of somebody else', { holds: new Map() }], ['far away', { player: { x: 1_000_000, y: 0 } }],
    ['while somebody steers it', { npcs: [{ ...boat, rider: {} } as unknown as WorldNpc] }], ['at a wreck', { npcs: [{ ...boat, health: 0 }] }]] as const)('is not offered %s', (_when, more) => {
    expect(shipLoading(at(more as never))).toEqual([]);
  });
});
