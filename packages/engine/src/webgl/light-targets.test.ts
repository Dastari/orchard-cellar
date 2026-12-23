import { expect, it, vi } from 'vitest';
import type { ActorShadowStamp } from '../actor-shadow-stamps.js';
import { LightTargets, type LightPlane } from './light-targets.js';

function setup() {
  const deleted: unknown[] = [];
  const gl = { FRAMEBUFFER_COMPLETE: 1, createTexture: () => ({}), createFramebuffer: () => ({}), checkFramebufferStatus: () => 1,
    deleteTexture: (texture: unknown) => deleted.push(texture), deleteFramebuffer: (buffer: unknown) => deleted.push(buffer),
    ...Object.fromEntries(['activeTexture', 'bindTexture', 'texParameteri', 'texStorage2D', 'texSubImage2D', 'pixelStorei', 'bindFramebuffer', 'framebufferTexture2D']
      .map((name) => [name, vi.fn()])) };
  const sink = { open: vi.fn(), draw: vi.fn(), close: vi.fn(), beforeWrite: vi.fn() };
  return { deleted, sink, targets: new LightTargets(gl as unknown as WebGL2RenderingContext, sink) };
}
const plane = (change: Partial<LightPlane> = {}): LightPlane => ({ pixels: new Uint8ClampedArray(4 * 4 * 4), width: 4, height: 4, revision: 1, left: 64, top: 32, step: 4, ...change });
const stamp = (change: Partial<ActorShadowStamp> = {}) => ({ pixels: new Uint8ClampedArray(2 * 3 * 4), width: 2, height: 3, revision: 1,
  anchorX: 70, anchorY: 40, offsetX: -1, offsetY: -2, ...change }) as ActorShadowStamp;

it('renders a level once and keeps it while its plane and body shadows stand still', () => {
  const { sink, targets } = setup(), light = plane(), shadow = stamp();
  targets.begin(); const field = targets.field(0, light, [shadow, stamp({ empty: true } as never)]);
  expect(field).toMatchObject({ left: 64, top: 32, width: 16, height: 16 });
  expect(sink.draw).toHaveBeenCalledTimes(2); expect(sink.draw.mock.calls[1]!.slice(1)).toEqual([5, 6, 2, 3, 2, 3, true]);
  expect(targets.field(0, light, [shadow])).toBe(field); // Same frame: many terrain runs ask.
  targets.begin(); expect(targets.field(0, light, [shadow])).toBe(field); expect(targets.renders).toBe(0); expect(targets.uploads).toBe(2);
});
it('re-renders without re-uploading when a shadow only moves, and uploads changed pixels', () => {
  const { sink, targets } = setup(), light = plane(), shadow = stamp();
  targets.begin(); targets.field(0, light, [shadow]);
  targets.begin(); targets.field(0, light, [Object.assign(shadow, { anchorX: 73 })]);
  expect(targets.renders).toBe(1); expect(targets.uploads).toBe(2); expect(sink.draw.mock.lastCall![1]).toBe(8);
  targets.begin(); targets.field(0, { ...light, revision: 2 }, [shadow]); expect(targets.uploads).toBe(3);
  targets.begin(); targets.field(0, { ...light, revision: 2 }, [Object.assign(shadow, { revision: 2 })]); expect(targets.uploads).toBe(4);
});
it('separates levels, bounds them, and restores the default target even when drawing fails', () => {
  const { deleted, sink, targets } = setup();
  targets.begin(); expect(targets.field(0, plane(), []).entry).not.toBe(targets.field(1, plane(), []).entry);
  for (let level = 2; level < 20; level++) { targets.begin(); targets.field(level, plane(), []); }
  expect(targets.count).toBe(32); expect(targets.bytes).toBe(16 * (16 * 16 + 4 * 4) * 4);
  sink.draw.mockImplementationOnce(() => { throw new Error('lost'); }); sink.close.mockClear();
  targets.begin(); expect(() => targets.field(19, plane(), [])).toThrow('lost'); expect(sink.close).toHaveBeenCalledOnce();
  deleted.length = 0; targets.dispose(); expect(deleted).toHaveLength(48); expect(targets.bytes).toBe(0);
});
it('refuses a plane whose pixels do not cover its size', () => {
  const { targets } = setup(); targets.begin();
  expect(() => targets.field(0, plane({ width: 5 }), [])).toThrow('webgl_light_plane_size');
});
