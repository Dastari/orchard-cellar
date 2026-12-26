import { Identity } from 'spacetimedb';
import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { fishBestRows, fishingHour, weighCatch } from './fish-records.js';
import type { WorldReducerContext } from './index.js';

const registry = bootstrapContentRegistry(), ann = new Identity(5n), ben = new Identity(6n);
type Row = { readonly id: string; readonly itemKind: string; readonly caught: number; readonly heaviestGrams: number; readonly lastGrams: number; readonly firstMicros: bigint };
function world() {
  const rows = new Map<string, Row>(), best = new Map<string, { readonly itemKind: string; readonly identity: Identity; readonly grams: number }>();
  const names = new Map([[ann.toHexString(), 'Ann'], [ben.toHexString(), 'Ben']]);
  const ctx = { timestamp: { microsSinceUnixEpoch: 9n }, db: { player_public: { identity: { find: (who: Identity) => ({ displayName: names.get(who.toHexString()) }) } },
    heaviest_fish: { iter: () => best.values(), insert: (row: { itemKind: string; identity: Identity; grams: number }) => { best.set(row.itemKind, row); }, itemKind: { find: (kind: string) => best.get(kind) ?? null, update: (row: { itemKind: string; identity: Identity; grams: number }) => { best.set(row.itemKind, row); } } },
    fish_record: { insert: (row: Row) => { if (rows.has(row.id)) throw new Error('twice'); rows.set(row.id, row); },
    id: { find: (id: string) => rows.get(id) ?? null, update: (row: Row) => { rows.set(row.id, row); } } } } } as unknown as WorldReducerContext;
  return { rows, names, best: () => fishBestRows(ctx.db), land: (who: Identity, kinds: readonly string[], cast: number) => weighCatch(ctx, registry, who, kinds.map((itemKind) => ({ itemKind })), [cast]) };
}

describe('the notebook of an angler', () => {
  it('keeps one line for each character and kind, with the heaviest and the last', () => {
    const { rows, land } = world(), heaviest: number[] = [], pike = () => rows.get(`${ann.toHexString()}/pike`)!;
    for (let cast = 0; cast < 40; cast += 1) { land(ann, ['raw_fish', 'pike'], cast); heaviest.push(pike().lastGrams); expect(pike().heaviestGrams).toBe(Math.max(...heaviest)); }
    expect([pike().caught, pike().firstMicros, new Set(heaviest).size > 30]).toEqual([40, 9n, true]);
    land(ben, ['pike', 'bream'], 1);
    expect([...rows.values()].map(({ itemKind, caught }) => `${itemKind} ${caught}`)).toEqual(['pike 40', 'pike 1', 'bream 1']);
  });
  it('keeps the heaviest of all, under the name its angler has now', () => {
    const { rows, names, best, land } = world(), own = (who: Identity) => rows.get(`${who.toHexString()}/pike`)?.heaviestGrams ?? 0;
    for (let cast = 0; cast < 12; cast += 1) { land(ann, ['pike'], cast); land(ben, ['pike'], cast + 50); const [pike] = best(); expect(pike).toEqual({ itemKind: 'pike', grams: Math.max(own(ann), own(ben)), name: own(ann) >= own(ben) ? 'Ann' : 'Ben' }); }
    names.set(ann.toHexString(), 'Anna'); names.set(ben.toHexString(), 'Benno'); expect(['Anna', 'Benno']).toContain(best()[0]!.name);
    // The same weight again does not take the place.
    const alone = world(); alone.land(ann, ['eel'], 3); alone.land(ben, ['eel'], 3); expect(alone.best()).toMatchObject([{ name: 'Ann' }]);
  });
  it('writes nothing for fish without a weight and for finds', () => {
    const { rows, land } = world(); land(ann, ['raw_fish', 'wood', 'nothing_we_know'], 1); expect(rows.size).toBe(0);
  });
  it('reads the weather of the world, and does not trip over a mode it does not know', () => {
    const under = (weatherMode?: string) => fishingHour({ db: { world_environment: { id: { find: () => weatherMode === undefined ? null : { weatherMode } } } } } as unknown as WorldReducerContext, 5n, 46);
    expect(under('rain')).toEqual({ season: 'spring', night: false, rain: true }); expect(under('clear').rain).toBe(false); expect(under('hail')).toEqual(under('auto')); expect(under()).toEqual(under('auto'));
  });
});
