import { expect, it } from 'vitest';
import { emissionPartition, WebGLWorldPassBackend, type WebGLSourceOptions } from './world-pass-webgl.js';
import { INSTANCE_STRIDE as STRIDE, WorldGeometry } from './geometry.js';
import { DEFAULT_VECTOR_STYLE } from './vector-surface.js';
import { registerArtDetail, worldArt } from '@orchard/ui';
import { setWorldDetail } from '../world-detail.js';

it.each(['rgb', 'ground', 'rotated-ground'] as const)('partitions %s emission without overlap, retaining alpha and ground coordinates', mode => {
  const backend = Object.create(WebGLWorldPassBackend.prototype) as WebGLWorldPassBackend;
  const geometry = Object.create(WorldGeometry.prototype) as WorldGeometry;
  const vertices = new Float32Array(1024);
  Reflect.set(geometry, 'data', vertices); Reflect.set(geometry, 'count', 0);
  Reflect.set(backend, 'geometry', geometry);
  Reflect.set(backend, 'requireFrame', () => {});
  Reflect.set(backend, 'textures', { page: () => ({ width: 4, height: 4 }) });
  for (const name of ['prepare', 'flush']) Reflect.set(backend, name, () => {});
  for (const name of ['pageUnit', 'lightUnit']) Reflect.set(backend, name, () => 0);
  Reflect.set(backend, 'cutaway', null); Reflect.set(backend, 'batch', 1);
  Reflect.set(backend, 'basis', { u: 0, v: 0, ux: 0, vx: 0, uy: 0, vy: 0 });
  const image = {} as CanvasImageSource;
  const source = { image, x: 0, y: 0, width: 4, height: 4, emissiveSpans: [1, 1, 2] };
  const basis = mode === 'rotated-ground' ? { a: 0, b: -2, c: -2, d: 0 } : undefined;
  const options: WebGLSourceOptions = mode === 'rgb' ? { receiverRgb: { r: 32, g: 32, b: 32 }, revision: 0 }
    : { ground: { field: { left: 0, top: 0, width: 100, height: 100, entry: { batch: 1 } } as never,
      worldX: 40, worldY: 50, ...(basis ? { basis } : {}) }, revision: 0 };
  Reflect.set(backend, 'pending', { source, options });
  Reflect.get(backend, 'image').call(backend, image, 0, 0, 4, 4, 0, 0, 4, 4, {
    matrix: [1, 0, 0, 1, 0, 0], alpha: .5, composite: 'source-over', smooth: false, clip: null, filter: null, vector: DEFAULT_VECTOR_STYLE,
  });
  const count = Reflect.get(geometry, 'count') as number;
  const coverage = Array.from({ length: 16 }, () => [] as number[]);
  for (let i = 0; i < count; i++) {
    const at = i * STRIDE, [x, y, width, , , height] = vertices.subarray(at, at + 6) as unknown as number[];
    for (let py = y!; py < y! + height!; py++) for (let px = x!; px < x! + width!; px++) coverage[py * 4 + px]!.push(vertices[at + 20]!);
    expect(vertices[at + 19]).toBe(.5);
    if (mode !== 'rgb') {
      expect(vertices[at + 10]).toBeCloseTo((40 + x! * (basis?.a ?? 1) + y! * (basis?.c ?? 0)) / 100);
      expect(vertices[at + 11]).toBeCloseTo((50 + x! * (basis?.b ?? 0) + y! * (basis?.d ?? 1)) / 100);
    }
  }
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++)
    expect(coverage[y * 4 + x]).toEqual([y === 1 && (x === 1 || x === 2) ? 4 : mode === 'rgb' ? 1 : 2]);
});

it('merges equal emissive rows, so a tall flame stays a handful of quads', () => {
  const spans = Array.from({ length: 12 }, (_, row) => [row + 2, 3, 4]).flat();
  const parts = emissionPartition(spans, 10, 16);
  expect(parts).toEqual([0, 0, 10, 2, 0, 0, 2, 3, 12, 0, 3, 2, 4, 12, 1, 7, 2, 3, 12, 0, 0, 14, 10, 2, 0]);
  expect(emissionPartition(spans, 10, 16)).toBe(parts);
});

it('samples the denser copy through native coordinates at two pixels per pixel, and only then', async () => {
  const native = { width: 64, height: 64 } as unknown as CanvasImageSource, dense = { width: 128, height: 64 } as unknown as CanvasImageSource;
  registerArtDetail(native, { 2: [{ y: 32, height: 32, bytes: 1, load: async () => dense }] });
  expect(worldArt(native, 32, 16, 2)).toBe('pending'); await Promise.resolve(); await Promise.resolve();
  const context = {} as CanvasRenderingContext2D;
  const draw = (scale: number) => {
    const backend = Object.create(WebGLWorldPassBackend.prototype) as WebGLWorldPassBackend, geometry = Object.create(WorldGeometry.prototype) as WorldGeometry;
    const vertices = new Float32Array(256), pages: unknown[] = [];
    Reflect.set(geometry, 'data', vertices); Reflect.set(geometry, 'count', 0); Reflect.set(backend, 'geometry', geometry);
    Reflect.set(backend, 'textures', { page: (image: { width: number; height: number }) => { pages.push(image); return { width: image.width, height: image.height }; } });
    for (const name of ['prepare', 'flush', 'requireFrame']) Reflect.set(backend, name, () => {});
    for (const name of ['pageUnit', 'lightUnit']) Reflect.set(backend, name, () => 0);
    Reflect.set(backend, 'adapter', { context }); Object.defineProperty(backend, 'context', { value: context });
    Reflect.set(backend, 'cutaway', null); Reflect.set(backend, 'pending', null); Reflect.set(backend, 'detail', scale > 1);
    Reflect.set(backend, 'basis', { u: 0, v: 0, ux: 0, vx: 0, uy: 0, vy: 0 }); setWorldDetail(context, scale, 0);
    Reflect.get(backend, 'image').call(backend, native, 16, 40, 16, 8, 0, 0, 16 * scale, 8 * scale, {
      matrix: [1, 0, 0, 1, 0, 0], alpha: 1, composite: 'source-over', smooth: false, clip: null, filter: null, vector: DEFAULT_VECTOR_STYLE });
    return { page: pages[0], uv: [...vertices.subarray(6, 10)] };
  };
  expect(draw(1)).toEqual({ page: native, uv: [16 / 64, 40 / 64, 16 / 64, 8 / 64] });
  expect(draw(2)).toEqual({ page: dense, uv: [16 / 64, 8 / 32, 16 / 64, 8 / 32] });
});
