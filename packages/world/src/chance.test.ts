import { hashSeedParts, statelessRoll } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { chance, chanceNumber, keyedHash, stirChance, type ChanceKey } from './chance.js';

const KEY: ChanceKey = { a: 0x03020100, b: 0x07060504, c: 0x0b0a0908, d: 0x0f0e0d0c };
/** The bytes 0, 1, 2 ... as text of two bytes a letter. */
const counting = (bytes: number): string => Array.from({ length: bytes / 2 }, (_, at) => String.fromCharCode(at * 2 | (at * 2 + 1) << 8)).join('');
const bytesOf = ([high, low]: readonly [number, number]): string => Buffer.from(new Uint32Array([low, high]).buffer).toString('hex').toUpperCase();

function world(key: ChanceKey | null = null) {
  let row = key === null ? null : { id: 0, ...key };
  return { chance_key: { insert: (next: typeof row) => { if (row !== null) throw new Error('exists'); row = next; },
    id: { find: () => row, update: (next: typeof row) => { row = next; } } } };
}
const PARTS = [123, 'somebody', 500n, 7n, 'bow'] as const;

describe('the dice of the world', () => {
  // From `openssl mac -macopt hexkey:000102...0f -macopt size:8 SIPHASH` over the bytes 0, 1, 2 ...
  it.each([[0, '310E0EDD47DB6F72'], [2, '5A4FA9D909806C0D'], [6, 'CEE3FE586E46C9CB'], [8, '6224939A79F5F593'], [14, 'EEF27A8E90CA23F7'],
    [22, '883EA3E395675393'], [64, 'D8CA02850BC4D2AC']] as const)('hashes %i bytes like SipHash-2-4', (bytes, expected) => {
    expect(bytesOf(keyedHash(KEY, counting(bytes)))).toBe(expected);
  });

  it('gives the same roll for the same parts, and another one with another key or other parts', () => {
    const seed = chance(world(KEY), PARTS);
    expect(chance(world(KEY), PARTS)).toEqual(seed);
    for (const bit of ['a', 'b', 'c', 'd'] as const) expect(chance(world({ ...KEY, [bit]: KEY[bit] ^ 1 }), PARTS)).not.toEqual(seed);
    expect(chance(world(KEY), [...PARTS.slice(0, 2), 501n, ...PARTS.slice(3)])).not.toEqual(seed);
    // A part is a part: moving a letter to its neighbour, or writing a number as text, is something else.
    expect(chance(world(KEY), ['ab', 'c'])).not.toEqual(chance(world(KEY), ['a', 'bc']));
    expect(chance(world(KEY), [1])).not.toEqual(chance(world(KEY), ['1']));
  });

  it('rolls independently of what the parts alone would give', () => {
    const rolls = 20_000, db = world(KEY), agrees = Array.from({ length: rolls }, (_, tick) => statelessRoll([...chance(db, [1, 'somebody', tick]), 'critical'], 10)
      === statelessRoll([1, 'somebody', tick, 'critical'], 10)).filter(Boolean).length;
    expect(agrees / rolls).toBeGreaterThan(0.09); expect(agrees / rolls).toBeLessThan(0.11);
  });

  it('keeps every face of the die as likely as before', () => {
    const rolls = 40_000, faces = 20, seen = new Array<number>(faces).fill(0), numbers = new Array<number>(faces).fill(0), db = world(KEY);
    for (let tick = 0; tick < rolls; tick += 1) {
      seen[statelessRoll([...chance(db, [1, 'somebody', BigInt(tick)]), 'loot'], faces)]! += 1; numbers[chanceNumber(db, ['camp', tick]) % faces]! += 1;
    }
    // 19 degrees of freedom: 43.8 is passed once in a thousand times, and these rolls are always the same ones.
    const strain = (counts: readonly number[]) => counts.reduce((sum, count) => sum + (count - rolls / faces) ** 2 / (rolls / faces), 0);
    expect(strain(seen)).toBeLessThan(43.8); expect(strain(numbers)).toBeLessThan(43.8);
  });

  it('takes the parts as they are until there is a key', () => {
    expect(hashSeedParts(chance(world(), PARTS))).toBe(hashSeedParts(PARTS));
  });

  it('is stirred by every connection, and remembers all of them', () => {
    const keyAfter = (...connections: string[]): ChanceKey | null => { const db = world(); connections.forEach((one, at) => stirChance(db, one, BigInt(at))); return db.chance_key.id.find(); };
    const mine = 'aa'.repeat(16), theirs = 'bb'.repeat(16), other = 'bc'.repeat(16);
    expect(keyAfter(mine)).toEqual(keyAfter(mine));
    // Whoever knows their own connections, before and after, still needs the one of somebody else.
    expect(keyAfter(mine, theirs, mine)).not.toEqual(keyAfter(mine, other, mine));
    expect(new Set([keyAfter(mine), keyAfter(theirs), keyAfter(mine, theirs), keyAfter(theirs, mine)].map(key => JSON.stringify(key))).size).toBe(4);
    const { a, b, c, d } = keyAfter(mine)!; expect(new Set([a, b, c, d]).size).toBe(4);
  });
});
