import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { fishingHour, weighCatch } from './fish-records.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry(), ann = new Identity(5n), ben = new Identity(6n);
type Row = { readonly id: string; readonly itemKind: string; readonly caught: number; readonly heaviestGrams: number; readonly lastGrams: number; readonly firstMicros: bigint };
function world() {
  const rows = new Map<string, Row>();
  const ctx = { timestamp: { microsSinceUnixEpoch: 9n }, db: { fish_record: { insert: (row: Row) => { if (rows.has(row.id)) throw new Error('twice'); rows.set(row.id, row); },
    id: { find: (id: string) => rows.get(id) ?? null, update: (row: Row) => { rows.set(row.id, row); } } } } } as unknown as WorldReducerContext;
  return { rows, land: (who: Identity, kinds: readonly string[], cast: number) => weighCatch(ctx, registry, who, kinds.map((itemKind) => ({ itemKind })), [cast]) };
}

describe('the notebook of an angler', () => {
  it('keeps one line for each character and kind, with the heaviest and the last', () => {
    const { rows, land } = world(), heaviest: number[] = [], pike = () => rows.get(`${ann.toHexString()}/pike`)!;
    for (let cast = 0; cast < 40; cast += 1) { land(ann, ['raw_fish', 'pike'], cast); heaviest.push(pike().lastGrams); expect(pike().heaviestGrams).toBe(Math.max(...heaviest)); }
    expect([pike().caught, pike().firstMicros, new Set(heaviest).size > 30]).toEqual([40, 9n, true]);
    land(ben, ['pike', 'bream'], 1);
    expect([...rows.values()].map(({ itemKind, caught }) => `${itemKind} ${caught}`)).toEqual(['pike 40', 'pike 1', 'bream 1']);
  });
  it('writes nothing for fish without a weight and for finds', () => {
    const { rows, land } = world(); land(ann, ['raw_fish', 'wood', 'nothing_we_know'], 1); expect(rows.size).toBe(0);
  });
  it('reads the weather of the world, and does not trip over a mode it does not know', () => {
    const under = (weatherMode?: string) => fishingHour({ db: { world_environment: { id: { find: () => weatherMode === undefined ? null : { weatherMode } } } } } as unknown as WorldReducerContext, 5n);
    expect(under('rain')).toEqual({ season: 'spring', night: false, rain: true }); expect(under('clear').rain).toBe(false); expect(under('hail')).toEqual(under('auto')); expect(under()).toEqual(under('auto'));
  });
});
