import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoundedAssetRequestQueue } from './asset-request-queue.js';

describe('bounded asset request queue', () => {
  afterEach(() => vi.useRealTimers());

  it('caps concurrent work and drains every queued request', async () => {
    const queue = new BoundedAssetRequestQueue(2);
    let active = 0;
    let maximum = 0;
    const releases: Array<() => void> = [];
    const tasks = Array.from({ length: 5 }, (_, index) => queue.run(async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
      return index;
    }));
    await Promise.resolve();
    expect(queue.active).toBe(2);
    expect(queue.queued).toBe(3);
    while (releases.length > 0 || queue.queued > 0) {
      releases.splice(0).forEach((release) => release());
      await Promise.resolve();
      await Promise.resolve();
    }
    await expect(Promise.all(tasks)).resolves.toEqual([0, 1, 2, 3, 4]);
    expect(maximum).toBe(2);
    expect(queue.active).toBe(0);
  });

  it('releases a slot after a failed request', async () => {
    const queue = new BoundedAssetRequestQueue(1);
    const first = queue.run(async () => { throw new Error('nope'); });
    const second = queue.run(async () => 'ready');
    await expect(first).rejects.toThrow('nope');
    await expect(second).resolves.toBe('ready');
    expect(queue.active).toBe(0);
  });

  it('starts what can wait only when nothing else is waiting', async () => {
    const queue = new BoundedAssetRequestQueue(1), started: string[] = [];
    let release!: () => void;
    const first = queue.run(() => { started.push('running'); return new Promise<void>(done => { release = done; }); });
    const ask = (name: string, later: boolean): Promise<void> => queue.run(async () => { started.push(name); }, later);
    const rest = [ask('sharp 1', true), ask('sprite 1', false), ask('sharp 2', true), ask('sprite 2', false)];
    expect(queue.queued).toBe(4);
    release();
    await Promise.all([first, ...rest]);
    expect(started).toEqual(['running', 'sprite 1', 'sprite 2', 'sharp 1', 'sharp 2']);
    expect(queue.queued).toBe(0);
  });

  it('waits for nothing between two requests: hundreds from the store of the browser are there at once', async () => {
    vi.useFakeTimers();
    const queue = new BoundedAssetRequestQueue(6);
    let done = 0;
    const all = Promise.all(Array.from({ length: 250 }, () => queue.run(async () => { done += 1; })));
    // No timer runs in this test, so a queue that waited for one would never end.
    await all;
    expect(done).toBe(250);
    expect(vi.getTimerCount()).toBe(0);
  });
});
