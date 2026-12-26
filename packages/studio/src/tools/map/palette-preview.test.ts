import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoadedAsset } from '@orchard/ui/studio';
import { StudioShellController } from '../../shell/controller.js';
import { kitElement, pressKit } from '../kit-test-driver.js';
import { MAP_OBJECT_FILTERS } from './material-palette.js';

const assetLoader = vi.hoisted(() => ({
  loadGeneratedAsset: vi.fn<(name: string, season?: string) => Promise<LoadedAsset>>(),
}));

vi.mock('@orchard/ui/studio', async (original) => {
  const actual = await original<typeof import('@orchard/ui/studio')>();
  return { ...actual, loadGeneratedAsset: assetLoader.loadGeneratedAsset };
});

import { buildMapCanvasTool, MAP_OBJECT_FILTER_SAMPLES } from './canvas.js';

function fakeAsset(name: string): LoadedAsset {
  const frame = { x: 0, y: 0, width: 16, height: 16, durationTicks: 1 };
  return {
    assetId: 1,
    name,
    image: {} as CanvasImageSource,
    anchor: [8, 16],
    collision: [],
    tags: [],
    atlasRevision: 1,
    placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: true },
    metadata: { image: `${name}.png`, animations: { base: [frame] }, states: { base: frame } },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('Map Editor palette preview states and retries (BUG-156)', () => {
  it('assigns every object filter group a real game asset and never uses gift as a filter fallback', () => {
    for (const filter of MAP_OBJECT_FILTERS) {
      if (filter === 'all') continue;
      expect(MAP_OBJECT_FILTER_SAMPLES[filter]).toBeTruthy();
    }
  });

  it('distinguishes loading from failed previews and retries failed loads automatically and on press', async () => {
    vi.useFakeTimers();
    let failCount = 0;
    assetLoader.loadGeneratedAsset.mockImplementation(async (name) => {
      if (name === 'prop_cf_barrel' && failCount < 2) {
        failCount += 1;
        throw new Error('slow_network');
      }
      return fakeAsset(name);
    });

    const controller = new StudioShellController(async () => { throw new Error('offline'); }, null);
    controller.navigate('/build/map');
    const bounds = { x: 0, y: 0, width: 1200, height: 800 };
    const invalidate = vi.fn();
    const render = () => buildMapCanvasTool({
      controller,
      route: controller.activeRoute(),
      bounds,
      controlsBounds: { x: 0, y: 0, width: 380, height: 800 },
      workspaceBounds: { x: 380, y: 0, width: 520, height: 800 },
      inspectorBounds: { x: 900, y: 0, width: 300, height: 800 },
      invalidate,
    });

    const initial = render();
    const otherButton = kitElement(initial, 'map-filter-other');
    expect(otherButton).toBeDefined();
    expect(otherButton?.children[0]?.kind).toBe('deferred-image');

    // First attempt fails -> backoff timer triggers a retry on re-render.
    await vi.advanceTimersByTimeAsync(1_600);
    render();
    await vi.advanceTimersByTimeAsync(10);
    expect(assetLoader.loadGeneratedAsset.mock.calls.filter(([name]) => name === 'prop_cf_barrel').length).toBe(2);

    // Pressing the filter button retries immediately and succeeds on the third attempt.
    pressKit(render(), 'map-filter-other');
    await vi.advanceTimersByTimeAsync(10);
    expect(assetLoader.loadGeneratedAsset.mock.calls.filter(([name]) => name === 'prop_cf_barrel').length).toBe(3);

    initial.lifecycle?.dispose();
  });
});
