import { afterEach, expect, it, vi } from 'vitest';
import { registerArtDetail } from '@orchard/ui';
import type { StudioSpatialArt } from '@orchard/ui/studio';
import { StudioInspectorKernel, StudioNotifications, StudioSelectionBus, StudioValidationPanel } from '../../shell/index.js';
import { MapEditorController } from './editor-controller.js';
import { MapEditorRenderer } from './editor-renderer.js';
import { MapEditorModel } from './model.js';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** A context whose `drawImage` lives on its prototype, as in a browser. Anything else it is asked for does nothing. */
function screen() {
  const drawn: { image: unknown; at: number[] }[] = [];
  const nothing = (key: string | symbol) => key !== 'then' && key !== 'drawImage';
  const base = new Proxy({}, { has: () => true, get: (_target, key) => key === 'drawImage' ? function (image: unknown, ...at: number[]) { drawn.push({ image, at }); }
    : key === 'getTransform' ? () => ({ a: 1, b: 0 }) : nothing(key) ? () => ({}) : undefined });
  return { drawn, context: Object.create(base, { imageSmoothingEnabled: { value: false, writable: true } }) as CanvasRenderingContext2D };
}
const picture = (size: number) => ({ width: size, height: size }) as unknown as CanvasImageSource;

it('draws the map in the redrawn art of the game at every zoom, and draws again when that art arrives', async () => {
  const model = new MapEditorModel('live-island', { selection: new StudioSelectionBus(), inspector: new StudioInspectorKernel(), validation: new StudioValidationPanel(),
    notifications: new StudioNotifications(), live: () => null }, null);
  const controller = new MapEditorController(model), invalidate = vi.fn(), renderer = new MapEditorRenderer(invalidate);
  const native = picture(64), dense = picture(128);
  registerArtDetail(native, { 2: [{ y: 0, height: 64, bytes: 1, load: async () => dense }] });
  const inside = renderer as unknown as Record<'terrainFor' | 'detailedArt' | 'drawDetailed', (...values: never[]) => unknown>;
  renderer.setLiveContent('detail', null);
  vi.spyOn(inside, 'terrainFor').mockReturnValue({}); vi.spyOn(inside, 'detailedArt').mockReturnValue({});
  let zoom = 3;
  vi.spyOn(inside, 'drawDetailed').mockImplementation(((context: CanvasRenderingContext2D) => { context.drawImage(native, 0, 0, 16, 16, 0, 0, 16 * zoom, 16 * zoom); }) as never);
  const { drawn, context } = screen();
  const draw = () => {
    const interaction = { liveMarkers: () => [], adoptPickingTerrain: () => undefined, snapshot: () => ({ ...controller.snapshot(), camera: { x: 0, y: 0, zoom }, viewport: { x: 0, y: 0, width: 480, height: 220 } }) } as unknown as MapEditorController;
    drawn.length = 0; renderer.draw(context, model, interaction, false, {} as StudioSpatialArt); return drawn[0];
  };
  expect(draw()).toEqual({ image: native, at: [0, 0, 16, 16, 0, 0, 48, 48] });
  // The panels share this canvas and choose their own art.
  expect(Object.hasOwn(context, 'drawImage')).toBe(false);
  for (zoom of [3, 4, 1.5, 1, .5]) {
    await vi.waitFor(() => expect(draw()).toEqual({ image: dense, at: [0, 0, 32, 32, 0, 0, 16 * zoom, 16 * zoom] }));
  }
  renderer.dispose(); controller.dispose(); model.dispose();
});

it('asks for a new picture when more art has come, until it is closed', async () => {
  const invalidate = vi.fn(), renderer = new MapEditorRenderer(invalidate), { context } = screen(), native = picture(64);
  let arrive!: (image: CanvasImageSource) => void;
  registerArtDetail(native, { 2: [{ y: 0, height: 64, bytes: 1, load: () => new Promise(resolve => { arrive = resolve; }) }] });
  const inside = renderer as unknown as { withRedrawnArt(context: CanvasRenderingContext2D, zoom: number, draw: () => void): void };
  (renderer as unknown as { detailedArt(art: object): unknown }).detailedArt({});
  vi.useFakeTimers();
  inside.withRedrawnArt(context, 2, () => { context.drawImage(native, 0, 0, 16, 16, 0, 0, 32, 32); });
  await vi.advanceTimersByTimeAsync(2_100); expect(invalidate).toHaveBeenCalledTimes(1); // memory may have room now
  arrive(picture(128)); renderer.dispose(); invalidate.mockClear();
  await vi.advanceTimersByTimeAsync(5_000); expect(invalidate).not.toHaveBeenCalled();
});
