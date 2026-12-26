import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadArtFile } from './art-image.js';
import { assetRequestQueue } from './asset-request-queue.js';

/** An answer that never comes, until its request is given up. */
const silent = (signal: AbortSignal): Promise<never> => new Promise((_, reject) => {
  signal.addEventListener('abort', () => { reject(signal.reason as Error); });
});
const list = (response: Response): Promise<unknown> => {
  if (!response.ok) throw new Error(`list ${response.status}`);
  return response.json() as Promise<unknown>;
};

describe('the lists of the art', () => {
  const ask = vi.fn<(url: string, init: { readonly signal: AbortSignal }) => Promise<Response>>();
  beforeEach(() => {
    vi.useFakeTimers(); ask.mockReset(); vi.stubGlobal('fetch', ask);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(limit => {
      const stop = new AbortController(); setTimeout(() => { stop.abort(new Error('too late')); }, limit); return stop.signal;
    });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('asks once more when no answer comes, and leaves its place in the queue in between', async () => {
    ask.mockImplementationOnce((_, { signal }) => silent(signal)).mockResolvedValueOnce(Response.json({ here: true }));
    const loading = loadArtFile('/generated/list.json', list);
    await vi.advanceTimersByTimeAsync(14_900); expect(assetRequestQueue.active).toBe(1); expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200); expect(assetRequestQueue.active).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000); await expect(loading).resolves.toEqual({ here: true });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('holds the limit for an answer that begins and never ends', async () => {
    ask.mockImplementationOnce(async (_, { signal }) => ({ ok: true, status: 200, json: () => silent(signal) }) as unknown as Response)
      .mockResolvedValueOnce(Response.json([1]));
    const loading = loadArtFile('/generated/list.json', list);
    await vi.advanceTimersByTimeAsync(16_100); await expect(loading).resolves.toEqual([1]);
  });

  it('gives the second try more time, then says that it failed and frees its place', async () => {
    ask.mockImplementation((_, { signal }) => silent(signal));
    const failed = vi.fn(); void loadArtFile('/generated/list.json', list).catch(failed);
    await vi.advanceTimersByTimeAsync(16_000 + 44_900); expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200); expect(failed).toHaveBeenCalledWith(new Error('too late'));
    expect(ask).toHaveBeenCalledTimes(2); expect(assetRequestQueue.active).toBe(0);
  });

  it('asks once more after a refusal too', async () => {
    ask.mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(Response.json('list'));
    const loading = loadArtFile('/generated/list.json', list);
    await vi.advanceTimersByTimeAsync(1_000); await expect(loading).resolves.toBe('list');
  });
});
