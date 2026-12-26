import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { comeBackRested, goAway, withRest } from './rested.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry(), HOUR = 3_600_000_000n, ann = new Identity(5n), ben = new Identity(6n);
interface Row { identity: Identity; extraLeft: bigint; awaySinceMicros: bigint }
const NOW = 1_000n * HOUR, here = { online: true, lastActiveAtMicros: NOW - 90n * HOUR }, gone = { online: false, lastActiveAtMicros: NOW - 12n * HOUR };
function world(experience: bigint) {
  const rest = new Map<string, Row>(), key = (who: Identity) => who.toHexString();
  const db = { player_skill_track: { by_identity: { filter: (who: Identity) => who.isEqual(ann) ? [{ experience }, { experience: 1_000n }] : [] } },
    player_rest: { insert: (row: Row) => { rest.set(key(row.identity), row); }, identity: { find: (who: Identity) => rest.get(key(who)) ?? null, update: (row: Row) => { rest.set(key(row.identity), row); } } } } as unknown as WorldReducerContext['db'];
  return { db, left: (who: Identity) => rest.get(key(who))?.extraLeft };
}

describe('rest in the world', () => {
  it('waits for who was away, by all they have learned, and is used up by what they learn', () => {
    const { db, left } = world(9_000n); goAway(db, ann, NOW - 12n * HOUR); comeBackRested(db, registry, ann, NOW, here); expect(left(ann)).toBe(400n);
    expect(withRest(db, registry, ann, 100n)).toBe(150n); expect(left(ann)).toBe(350n);
    for (let turn = 0; turn < 7; turn += 1) withRest(db, registry, ann, 100n);
    expect(left(ann)).toBe(0n); expect(withRest(db, registry, ann, 100n)).toBe(100n);
  });
  it('counts from the moment somebody left, not from when they last did something, and only once', () => {
    const { db, left } = world(9_000n); goAway(db, ann, NOW - 6n * HOUR); goAway(db, ann, NOW - HOUR);
    comeBackRested(db, registry, ann, NOW, { online: false, lastActiveAtMicros: NOW - 90n * HOUR }); expect(left(ann)).toBe(200n);
    comeBackRested(db, registry, ann, NOW + 50n * HOUR, here); expect(left(ann)).toBe(200n);
  });
  it('is given to who left before there was any rest, and not to who is in the world already', () => {
    const { db, left } = world(9_000n); comeBackRested(db, registry, ann, NOW, here); expect(left(ann)).toBeUndefined(); expect(withRest(db, registry, ann, 7n)).toBe(7n);
    comeBackRested(db, registry, ann, NOW, gone); expect(left(ann)).toBe(400n); expect(withRest(db, registry, ben, 7n)).toBe(7n);
    comeBackRested(db, registry, ben, NOW, gone); expect(left(ben)).toBe(200n);
  });
  it('begins when the last connection of a character is gone and ends when the character enters', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), part = (from: string, to: string) => { const start = source.indexOf(from); expect(start).toBeGreaterThan(0); return source.slice(start, source.indexOf(to, start)); };
    expect(part('function takeCharacterOutOfWorld', '\n}\n')).toContain('goAway(ctx.db, identity,');
    expect(source.match(/comeBackRested\(ctx\.db/gu)).toHaveLength(2);
  });
});
