import { bootstrapContentRegistry } from '@orchard/sim';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { expect, it } from 'vitest';
import { KeyedStore } from './net/keyed-store.js';
import { enqueueGameplayResources, resourceListSelector } from './gameplay-painter-resources.js';

it('checks only resources inside the padded view and refreshes wind and suppression as the camera moves', () => {
  const registry = bootstrapContentRegistry();
  const tree = [...registry.resources.values()].find(row => row.visual.kind === 'tree' && !row.retired)!;
  const trees = [1n, 2n, 3n].map((id, tileX) => ({
    id, tileX, tileY: 0, kind: tree.runtimeKind, definitionId: tree.id, depleted: false, growthStage: 3,
  }));
  const paint = (left: number, suppressed: bigint) => {
    const checked: bigint[] = [];
    const queued: WorldDepthItem[] = [];
    const windTrees: { id: number }[] = [];
    enqueueGameplayResources({
      snapshot: { content: { registry }, crops: [], worldItems: [] },
      debugEntitiesHidden: false,
      worldResourcesIncludingPersonalQuest: () => trees,
      homesteadSurroundingResources: () => [],
      visible: { left, right: left + 16, top: 0, bottom: 16 },
      liveMapSuppressesGeneratedResource: (_snapshot: unknown, id: bigint) => {
        checked.push(id);
        return id === suppressed;
      },
      renderAuthorityTick: 1n, renderWeather: { wind: 0 }, weatherVisualTick: 0, windTrees,
      enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queued.push(item),
    } as unknown as Parameters<typeof enqueueGameplayResources>[0]);
    return { checked, drawn: queued.map(item => item.tie), wind: windTrees.map(row => row.id) };
  };
  expect(paint(8, 2n)).toEqual({ checked: [1n, 2n], drawn: ['resource:1'], wind: [1] });
  expect(paint(24, 1n)).toEqual({ checked: [2n, 3n], drawn: ['resource:2', 'resource:3'], wind: [2, 3] });
  expect(paint(24, 3n)).toEqual({ checked: [2n, 3n], drawn: ['resource:2'], wind: [2] });
});

it('skips content and soil lookups for offscreen crops and dropped items', () => {
  // Deliberately omit the registry and soil. Neither is needed outside the padded view.
  enqueueGameplayResources({
    debugEntitiesHidden: false,
    snapshot: { crops: [{ tileX: 10, tileY: 10 }], worldItems: [{ x: -1, y: -1 }] },
    worldResourcesIncludingPersonalQuest: () => [],
    homesteadSurroundingResources: () => [],
    visible: { left: 0, right: 16, top: 0, bottom: 16 },
  } as unknown as Parameters<typeof enqueueGameplayResources>[0]);
});

it('reuses unchanged resource lists and invalidates on row, quest and session changes', () => {
  const select = resourceListSelector<{ id: number; health: number }>();
  const store = new KeyedStore<number, { id: number; health: number }>();
  store.set(1, { id: 1, health: 9 });
  const quest = { id: 2, health: 4 };
  const initial = select(store, { ...quest });
  expect(select(store, quest)).toBe(initial);
  expect(select(store, { ...quest, health: 3 })).not.toBe(initial);
  const ordinary = select(store, null);
  expect(select(store, null)).toBe(ordinary);
  store.delete(1);
  expect(select(store, null)).toEqual([]);
  const next = new KeyedStore<number, { id: number; health: number }>();
  next.set(1, quest);
  next.set(2, quest);
  expect(select(next, null)).toEqual([quest, quest]);
});
