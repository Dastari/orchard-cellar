import { sha256 } from '@noble/hashes/sha2.js';
import { expect, it, vi } from 'vitest';
import { runtimeChunkFixture } from './chunk-runtime.fixture.js';
import { decodeWorldChunk, hashWorldChunkAhead, worldChunkHash, worldChunkHashAside } from './world-chunk.js';

const native = (_algorithm: string, bytes: Uint8Array): Promise<ArrayBuffer> => Promise.resolve(sha256(bytes).slice().buffer);
const square = (): Uint8Array => runtimeChunkFixture().blobs[0]!.slice();

it('reads a square that was hashed ahead exactly as one that was not', async () => {
  const plain = square(), ahead = square(), digest = vi.fn(native);
  await hashWorldChunkAhead(ahead, digest); await hashWorldChunkAhead(ahead, digest);
  expect(digest).toHaveBeenCalledTimes(1);
  expect(decodeWorldChunk(ahead)).toEqual(decodeWorldChunk(plain));
});
it('still refuses a damaged square, and one of another address', async () => {
  const damaged = square(); damaged[damaged.length - 1]! ^= 1;
  await hashWorldChunkAhead(damaged, native);
  expect(() => decodeWorldChunk(damaged)).toThrow(/hash mismatch/);
  const other = square(); await hashWorldChunkAhead(other, native);
  expect(() => decodeWorldChunk(other, '0'.repeat(64))).toThrow(/hash mismatch/);
});
it('reads with the digest it was given, so nothing is hashed twice', async () => {
  const bytes = square(); await hashWorldChunkAhead(bytes, () => Promise.resolve(new ArrayBuffer(32)));
  expect(() => decodeWorldChunk(bytes)).toThrow(/hash mismatch/);
});
it('does the work itself where the browser has no hash, or fails', async () => {
  const failing = (): Promise<ArrayBuffer> => Promise.reject(new Error('no')), one = square(), two = square();
  await hashWorldChunkAhead(one); await hashWorldChunkAhead(two, failing); await hashWorldChunkAhead(new Uint8Array(3), native);
  expect(decodeWorldChunk(one)).toEqual(decodeWorldChunk(two));
  for (const digest of [undefined, failing, native]) expect(await worldChunkHashAside(one, digest)).toBe(worldChunkHash(one));
});

it('refuses bytes changed while the browser was hashing or after an earlier decode', async () => {
  for (const readFirst of [false, true]) {
    const bytes = square();
    const pending = hashWorldChunkAhead(bytes, native);
    if (readFirst) { await pending; decodeWorldChunk(bytes); }
    bytes[bytes.length - 1]! ^= 1;
    await pending;
    expect(() => decodeWorldChunk(bytes)).toThrow(/hash mismatch/);
  }
});
