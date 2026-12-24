import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGeneratedAsset, onArtMended } from './assets.js';

class ControlledImage {
  static readonly instances: ControlledImage[] = [];
  onload: ((event: Event) => void) | null = null;
  onerror: ((event: Event | string) => void) | null = null;
  complete = false;
  naturalWidth = 0;
  url = '';
  #src = '';
  get src(): string { return this.#src; }
  set src(value: string) { this.#src = value; if (value !== '') this.url = value; }

  constructor() { ControlledImage.instances.push(this); }
}

const record = (assetId: number, category: string) => ({ assetId, category, anchor: [0, 0], collision: [], animations: {}, animationMeta: {}, variants: {},
  variantMeta: {}, states: { base: { x: assetId, y: 0, width: 1, height: 1 } }, tags: [],
  placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false } });
function stubManifest() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({
    schemaVersion: 1, revision: 'test-revision', revisionId: 1, placeholderAssetId: 0,
    atlases: { 'props:summer': 'atlas_props_summer.png', 'tools:summer': 'atlas_tools_summer.png' },
    assetsById: { 0: 'missing', 1: 'flowers' }, assets: { missing: record(0, 'tools'), flowers: record(1, 'props') },
  }) })));
}
/** The pictures asked for so far, by file; `answer` lets the newest one of a file load or fail. */
const asked = (file: string) => ControlledImage.instances.filter(image => image.url.includes(file));
function answer(file: string, how: 'load' | 'error') {
  const image = asked(file).at(-1)!;
  if (how === 'load') { image.naturalWidth = 1; image.onload?.(new Event('load')); } else image.onerror?.(new Event('error'));
}

describe('generated atlas image recovery', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10_000); vi.stubGlobal('Image', ControlledImage); stubManifest(); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
  afterEach(() => {
    ControlledImage.instances.length = 0;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
  });

  it('puts the real art in place of the missing picture when a page comes late, and asks again with more time', async () => {
    const loading = loadGeneratedAsset('flowers');
    await vi.advanceTimersByTimeAsync(15_040); // the first try gives up and lets its connection go
    expect(asked('props')).toHaveLength(1); expect(asked('props')[0]!.src).toBe('');
    await vi.advanceTimersByTimeAsync(1_000); expect(asked('props')).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(44_000); expect(asked('props')[1]!.src).not.toBe(''); // the second one has longer
    await vi.advanceTimersByTimeAsync(2_000); answer('tools', 'load');
    const shown = await loading, mended = vi.fn(), stop = onArtMended(mended);
    expect(shown).toMatchObject({ assetId: 0, name: 'flowers', metadata: { image: 'atlas_tools_summer.png' } });

    await vi.advanceTimersByTimeAsync(5_100); expect(asked('props')).toHaveLength(3); answer('props', 'error');
    await vi.advanceTimersByTimeAsync(1_100); expect(asked('props')).toHaveLength(4); answer('props', 'error');
    await vi.advanceTimersByTimeAsync(0); expect(mended).not.toHaveBeenCalled(); expect(shown.assetId).toBe(0);
    await vi.advanceTimersByTimeAsync(15_100); expect(asked('props')).toHaveLength(5); answer('props', 'load');
    await vi.advanceTimersByTimeAsync(0);
    expect(mended).toHaveBeenCalledTimes(1);
    expect(shown).toMatchObject({ assetId: 1, name: 'flowers', image: asked('props')[4], metadata: { image: 'atlas_props_summer.png', states: { base: { x: 1 } } } });
    // From now on everybody gets the page that has come.
    await expect(loadGeneratedAsset('flowers')).resolves.toMatchObject({ assetId: 1, image: shown.image });
    expect(asked('props')).toHaveLength(5); stop();
  });
});
