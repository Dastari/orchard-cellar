import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkerWeatherPainter, type WeatherPaintWorker } from './weather-painter.js';
import type { WeatherPaintAnswer, WeatherPaintOrder } from './weather-paint.worker.js';

const canvas = {} as HTMLCanvasElement, bitmap = () => ({ close: vi.fn() }) as unknown as ImageBitmap;
function hand(answer: (order: WeatherPaintOrder) => WeatherPaintAnswer | null) {
  const worker: WeatherPaintWorker & { orders: WeatherPaintOrder[] } = { orders: [], onmessage: null, onerror: null, terminate: vi.fn(),
    postMessage(order) { this.orders.push(order); const data = answer(order); if (data !== null) queueMicrotask(() => { this.onmessage?.({ data } as MessageEvent<WeatherPaintAnswer>); }); } };
  return worker;
}
beforeEach(() => { vi.stubGlobal('createImageBitmap', async () => bitmap()); });
afterEach(() => { vi.unstubAllGlobals(); });

it('starts its worker with the first picture that is wanted, and only one', async () => {
  const worker = hand(({ job }) => ({ job, image: bitmap(), puddles: [{ x: 1, y: 2, rank: .5, shape: 0 }] })), begin = vi.fn(() => worker), painter = new WorkerWeatherPainter(begin);
  expect(begin).not.toHaveBeenCalled();
  const order = { squareX: 1, squareY: 2, tiles: new Uint8Array(1), open: new Uint8Array(1) }, [ground, sheet] = await Promise.all([painter.ground(canvas, order), painter.puddles()]);
  expect(begin).toHaveBeenCalledTimes(1); expect(ground?.puddles.length).toBe(1); expect(sheet).not.toBe(null);
  expect(worker.orders.map(({ kind }) => kind).sort()).toEqual(['ground', 'puddles']);
});
it('gives null for ever after the worker broke, and keeps nobody waiting', async () => {
  const worker = hand(() => null), begin = vi.fn(() => worker), painter = new WorkerWeatherPainter(begin), waiting = painter.puddles();
  worker.onerror?.({} as ErrorEvent); expect(await waiting).toBe(null); expect(worker.terminate).toHaveBeenCalled();
  expect(await painter.cloud(0)).toBe(null); expect(begin).toHaveBeenCalledTimes(1);
});
it('goes without in a browser that cannot do it', async () => {
  vi.stubGlobal('createImageBitmap', undefined); const begin = vi.fn(); expect(await new WorkerWeatherPainter(begin).puddles()).toBe(null); expect(begin).not.toHaveBeenCalled();
});
it('asks once for each cloud and has it from then on', async () => {
  const painter = new WorkerWeatherPainter(() => worker), worker = hand(({ job }) => ({ job, image: bitmap() }));
  expect(painter.cloudPicture(1)).toBe(null); expect(painter.cloudPicture(1)).toBe(null);
  await new Promise(done => { setTimeout(done, 0); });
  expect(painter.cloudPicture(1)).not.toBe(null); expect(worker.orders.length).toBe(1);
});
