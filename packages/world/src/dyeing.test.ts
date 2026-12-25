vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, EQUIPMENT_SLOTS, type CarriedContainers } from '@orchard/sim';
import { dyeClothes, dyesOf, type DyeServices } from './dyeing.js';
import type { WorldReducerContext } from './index.js';

type Row = { id: string; dyes: string };
const registry = bootstrapContentRegistry(), who = (name: string) => ({ toHexString: () => name });
function world() {
  const rows = new Map<string, Row>(), slots = Array.from({ length: 9 }, () => null as { itemKind: string; quantity: number } | null);
  const state = { station: true, worn: { body: 'wrap_coat' } as Record<string, string>, shown: 0, me: who('me') };
  slots[0] = { itemKind: 'beetroot', quantity: 5 };
  const id = { find: (key: string) => rows.get(key) ?? null, delete: (key: string) => rows.delete(key), update: (row: Row) => rows.set(row.id, row) };
  const services = {
    registry: () => registry, stationNear: (_: unknown, station: string) => state.station && station === 'dye_vats',
    worn: (_: unknown, slot: number) => state.worn[EQUIPMENT_SLOTS.find(({ index }) => index === slot)!.id],
    carry: (_: unknown, change: (carried: CarriedContainers) => CarriedContainers) => {
      const empty = { slots: [] as never[] }; const after = change({ hotbar: { ...empty, kind: 'hotbar' }, backpack: { slots, kind: 'backpack' } } as unknown as CarriedContainers);
      slots.splice(0, slots.length, ...after.backpack.slots as typeof slots);
    },
    show: () => { state.shown += 1; },
  } as unknown as DyeServices;
  const ctx = () => ({ sender: state.me, db: { clothes_dye: { id, insert: (row: Row) => rows.set(row.id, row) } } }) as unknown as WorldReducerContext;
  return { rows, state, beets: () => slots[0]?.quantity ?? 0, dyes: (kind = 'wrap_coat') => dyesOf(ctx(), state.me as never)(kind),
    dye: (dye: string, part = 'main', slot = 'body') => dyeClothes(services, ctx(), { slot, part, dye }) };
}
const price = registry.dyes.get('dye:red')!.cost[0]!.count;
let w: ReturnType<typeof world>; beforeEach(() => { w = world(); });

describe('the dye vats', () => {
  it('colour one part of what is worn, for goods, and show it', () => {
    w.dye('red'); expect(w.dyes()).toBe('red/-/-/-'); expect(w.beets()).toBe(5 - price); expect(w.state.shown).toBe(1);
    w.dye('red', 'lining'); expect(w.dyes()).toBe('red/-/-/red'); expect(w.beets()).toBe(5 - 2 * price);
  });
  it('wash a part back for nothing, and forget the row when all is as it was made', () => {
    w.dye('red'); const left = w.beets();
    w.dye('-'); expect(w.beets()).toBe(left); expect(w.dyes()).toBeUndefined(); expect(w.rows.size).toBe(0);
  });
  it('take nothing when it does not work', () => {
    const refused = (words: string, ...bath: Parameters<typeof w.dye>) => { const before = w.beets(); expect(() => w.dye(...bath)).toThrow(words); expect(w.beets()).toBe(before); };
    w.state.station = false; refused('dye_vats_required', 'red'); w.state.station = true;
    refused('dye_nothing_worn', 'red', 'main', 'head'); refused('dye_part_unknown', 'red', 'pocket'); refused('dye_part_unknown', 'red', 'main', 'ring');
    refused('dye_unknown', 'glitter'); refused('dye_goods_missing', 'blue'); expect(w.rows.size).toBe(0);
    refused('dye_same_colour', '-'); w.dye('red'); refused('dye_same_colour', 'red');
  });
  it('keep the colours of each character and each kind apart', () => {
    w.dye('red'); w.state.worn.body = 'greatcoat'; expect(w.dyes('greatcoat')).toBeUndefined();
    w.state.me = who('other'); expect(w.dyes()).toBeUndefined();
  });
});
