import { bootstrapContentRegistry } from '@orchard/sim';
import type { LoadedAsset } from '@orchard/ui';
import { MINIATURE_HEIGHT, MINIATURE_WIDTH } from '@orchard/engine/farm-miniature-pixels';
import { describe, expect, it, vi } from 'vitest';
import { farmGroundTiles, FarmMiniatures, type FarmLayoutRow } from './farm-miniature.js';

const registry = bootstrapContentRegistry();
const settle = () => new Promise<void>(done => { setTimeout(done, 0); });
function stage(options: { readonly step?: number; readonly pending?: () => boolean } = {}) {
  let clock = 0;
  const load = vi.fn(async (name: string) => ({ assetId: 1, name }) as unknown as LoadedAsset), rgba = new Uint8ClampedArray(16 * 16 * 4).fill(255);
  const read = vi.fn((_asset: LoadedAsset, _piece: unknown, _detail: number, patient: boolean) => {
    clock += options.step ?? 0;
    return patient && options.pending?.() === true ? 'pending' as const : { width: 16, height: 16, density: 1, anchorX: 8, anchorY: 16, rgba };
  });
  const canvas = vi.fn((pixels: Uint8ClampedArray) => ({ pixels }) as unknown as HTMLCanvasElement);
  const farms = new FarmMiniatures(load, read, () => clock, canvas);
  return { farms, load, read, canvas, pass: (ms: number) => { clock += ms; } };
}
/** The frames one farm needs: to read the layout, to make the pieces small, to lay them down. */
const draw = async ({ farms }: ReturnType<typeof stage>) => { farms.work(); await settle(); farms.work(); farms.work(); };
const row = (spaceId: number, layout = 'object:barn 58;soil 9k', revision = 1): FarmLayoutRow => ({ spaceId, revision, layout });

describe('the small pictures of farms', () => {
  it('shows the tent until the picture is ready, and then draws nothing again', async () => {
    const s = stage(), layout = row(10_000);
    expect(s.farms.of(layout, registry, 2)).toBeNull();
    await draw(s);
    const picture = s.farms.of(layout, registry, 2)!;
    expect(picture).toMatchObject({ left: -24, width: 48, height: MINIATURE_HEIGHT / 2 });
    expect((s.canvas.mock.calls[0]![0]).length).toBe(MINIATURE_WIDTH * MINIATURE_HEIGHT * 4);
    for (let n = 0; n < 50; n += 1) { expect(s.farms.of(layout, registry, 2)).toBe(picture); s.farms.work(); }
    expect(s.canvas).toHaveBeenCalledTimes(1);
  });
  it('keeps the old picture while a changed farm is drawn again', async () => {
    const s = stage(); s.farms.of(row(10_000), registry, 2); await draw(s);
    const before = s.farms.of(row(10_000), registry, 2), changed = row(10_000, 'object:barn 59', 2);
    expect(s.farms.of(changed, registry, 2)).toBe(before);
    await draw(s);
    expect(s.farms.of(changed, registry, 2)).not.toBe(before);
  });
  it('goes back to the tent when everything was taken down', async () => {
    const s = stage(); s.farms.of(row(10_000), registry, 2); await draw(s);
    s.farms.of(row(10_000, '', 2), registry, 2); s.farms.work();
    expect(s.farms.of(row(10_000, '', 2), registry, 2)).toBeNull();
  });
  it('stops when the time of a frame is used up, and shares small drawings between farms', async () => {
    const s = stage({ step: 1 }); s.farms.of(row(10_000), registry, 2); s.farms.work(2); await settle();
    s.read.mockClear(); s.farms.work(2);
    expect(s.read).toHaveBeenCalledTimes(2);
    while (s.farms.of(row(10_000), registry, 2) === null) s.farms.work(2);
    s.read.mockClear(); s.farms.of(row(10_001), registry, 2); s.farms.work(2); s.farms.work(2);
    expect(s.farms.of(row(10_001), registry, 2)).not.toBeNull();
    expect(s.read).not.toHaveBeenCalled();
  });
  it('waits for redrawn art, but not for ever', async () => {
    const s = stage({ pending: () => true }); s.farms.of(row(10_000), registry, 2); s.farms.work(); await settle();
    s.farms.work(); expect(s.farms.of(row(10_000), registry, 2)).toBeNull();
    s.pass(7_000); s.farms.work(); s.farms.work();
    expect(s.farms.of(row(10_000), registry, 2)).not.toBeNull();
  });
  it('forgets farms that were not in view for long', async () => {
    const s = stage();
    for (let n = 0; n < 130; n += 1) { s.pass(10); s.farms.of(row(10_000 + n), registry, 2); s.farms.work(); if (n === 0) await settle(); s.farms.work(); s.farms.work(); }
    expect(s.farms.diagnostics().farms).toBeLessThanOrEqual(97);
  });
  it('clears the grass of the island from the ground of a farm that has a picture, and of no other', async () => {
    const s = stage(); s.farms.of(row(10_000), registry, 2); await draw(s);
    const farm = s.farms.of(row(10_000), registry, 2), tiles = farmGroundTiles([{ tileX: 20, tileY: 30, farm }, { tileX: 40, tileY: 30, farm: null }]);
    expect(['19:28', '20:29', '21:31'].every(tile => tiles.has(tile))).toBe(true);
    expect(tiles.has('22:30') || tiles.has('40:30')).toBe(false);
  });
});
