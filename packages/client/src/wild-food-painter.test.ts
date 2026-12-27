import { bootstrapContentRegistry } from '@orchard/sim';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { LoadedAsset } from '@orchard/ui';
import { expect, it, vi } from 'vitest';
import { enqueueGameplayResources } from './gameplay-painter-resources.js';

/** Each look has a place of its own on the sheet, so that the drawn column tells which one it was. */
const sheet = (...looks: string[]): LoadedAsset => ({ image: {}, anchor: [8, 15], metadata: { animations: Object.fromEntries(looks.map((look, x) => [look, [{ x: x * 16, y: 0, width: 16, height: 16, durationTicks: 1 }]])) } }) as unknown as LoadedAsset;
const hearthResources = { plant_wild_berries: sheet('ripe', 'picked'), nature_cf_mushroom_08: sheet('sway') };

function drawn(kind: string, depleted: boolean): number[] {
  const queued: WorldDepthItem[] = [], drawImage = vi.fn();
  enqueueGameplayResources({
    debugEntitiesHidden: false, snapshot: { content: { registry: bootstrapContentRegistry() }, crops: [], worldItems: [] },
    worldResourcesIncludingPersonalQuest: () => [{ id: 8_700_000_201n, kind, tileX: 10, tileY: 10, spaceId: 0, depleted }], homesteadSurroundingResources: () => [],
    liveMapSuppressesGeneratedResource: () => false, seed: 1, visible: { left: 0, top: 0, right: 320, bottom: 320 }, windTrees: [],
    renderWeather: { raining: false, wind: 0 }, weatherVisualTick: 0, visualTickClock: { renderTick: 0 }, enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queued.push(item),
    context: { drawImage, save: vi.fn(), restore: vi.fn() }, art: { hearthResources, missingItem: sheet('base') }, cameraX: 0, cameraY: 0, scale: 2, treeShakeRemaining: new Map(), effectPhase: 0,
    drawSouthFacingReceiver: (_x: number, _y: number, draw: () => void) => draw(),
  } as unknown as Parameters<typeof enqueueGameplayResources>[0]);
  for (const item of queued) item.draw();
  return drawImage.mock.calls.map(call => call[1] as number);
}

it('leaves the bush of picked berries standing, and takes a picked mushroom away', () => {
  expect(drawn('wild_berries', false)).toEqual([0]);
  expect(drawn('wild_berries', true)).toEqual([16]);
  expect(drawn('wild_mushroom', false)).toEqual([0]);
  expect(drawn('wild_mushroom', true)).toEqual([]);
});
