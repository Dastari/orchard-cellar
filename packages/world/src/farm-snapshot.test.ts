import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry } from '@orchard/sim';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FARM_LAYOUT_RENEW_TICKS, farmLayout, farmMarkerMoved, forgetFarmLayoutFill, stepFarmLayouts, type FarmLayoutDb, type FarmLayoutRows } from './farm-snapshot.js';

const registry = bootstrapContentRegistry();
const none: FarmLayoutRows = { placeables: [], chests: [], resources: [], soil: [], crops: [], machines: [], rails: [] };
const at = (x: number, y: number) => ({ tileX: 48 + x, tileY: 48 + y });

describe('the layout of a farm', () => {
  it('says what stands where, with the stage of crops and trees', () => {
    expect(farmLayout(registry, {
      placeables: [{ ...at(5, 8), kind: 'barn', lit: true }, { ...at(1, 1), kind: 'standing_torch', lit: false }, { ...at(2, 2), kind: 'barn', lit: true, carriedBy: 'somebody' }],
      chests: [{ ...at(3, 3) }], soil: [at(9, 20)], crops: [{ ...at(9, 20), cropKind: 'tomato', stage: 2 }],
      resources: [{ ...at(20, 4), kind: 'tree_oak', definitionId: '', growthStage: 3, depleted: false, health: 5, fruitReadyAtTick: 0n }, { ...at(21, 4), kind: 'tree_oak', definitionId: '', growthStage: 1, depleted: false, health: 5, fruitReadyAtTick: 0n }],
      machines: [{ ...at(7, 7), kind: 'belt', direction: 'east' }], rails: [{ ...at(8, 7), links: ['west', 'east'], branch: 0 }], stairs: [{ ...at(6, 6), kind: 'wood', climb: 'left' }],
    }, 10n)).toBe('crop:tomato/2 9k;machine:belt/east 77;object:barn 58;object:chest 33;object:standing_torch/off 11;rail/east-west 87;resource:tree_oak/mature k4;resource:tree_oak/small l4;soil 9k;stair:wood/left 66');
  });
  it('shows fruit on a tree that bears some, and none on one that is picked bare', () => {
    const apple = { kind: 'tree_apple', definitionId: '', growthStage: 3, depleted: false, health: 5 };
    expect(farmLayout(registry, { ...none, resources: [{ ...at(5, 5), ...apple, fruitReadyAtTick: 0n }, { ...at(9, 5), ...apple, fruitReadyAtTick: 1_000_000_000n }] }, 10n))
      .toBe('resource:tree_apple/fruitless 95;resource:tree_apple/mature 55');
  });
  it('never tells whose a thing is, what it holds or who is there', () => {
    const chest = { ...at(3, 3), kind: 'chest', lit: true, id: 77n, placedBy: 'secret-owner', stateJson: '{"gold":900}', definitionId: 'object:chest' };
    expect(farmLayout(registry, { ...none, placeables: [chest] }, 0n)).toBe('object:chest 33');
  });
});

/** Plain maps in the place of the tables, which also count how often a table is read from end to end. */
function world(homes: readonly number[]) {
  const scans = { homestead: 0, homestead_layout: 0 };
  const table = <Row extends { spaceId: number }>(rows: Row[], scanned?: () => void) => {
    const held = new Map(rows.map(row => [row.spaceId, row]));
    return { held, iter: () => { scanned?.(); return held.values(); }, insert: (row: Row) => { held.set(row.spaceId, row); },
      spaceId: { find: (id: number) => held.get(id) ?? null, update: (row: Row) => { held.set(row.spaceId, row); }, delete: (id: number) => held.delete(id) } };
  };
  const where = new Map<string, number>();
  const db = {
    homestead: table(homes.map(spaceId => ({ spaceId, overworldTileX: spaceId, overworldTileY: 5 })), () => { scans.homestead += 1; }),
    farm_cave: table(homes.map(spaceId => ({ spaceId, seed: 22 }))),
    homestead_layout: table<{ spaceId: number; overworldTileX: number; overworldTileY: number; revision: number; layout: string }>([], () => { scans.homestead_layout += 1; }),
    homestead_layout_due: table<{ spaceId: number; dueTick: bigint; visited: boolean }>([]),
    player_position: { identity: { find: (who: unknown) => { const spaceId = where.get(who as string); return spaceId === undefined ? null : { spaceId }; } } },
  };
  const layouts = new Map<number, string>(), build = vi.fn((spaceId: number) => layouts.get(spaceId) ?? '');
  const run = (from: bigint, to: bigint, day = 24_000n) => { for (let tick = from; tick < to; tick += 1n) stepFarmLayouts(db as unknown as FarmLayoutDb, { tick, tickOfDay: tick % day, present: [...where.keys()].map(identity => ({ identity: identity as never })), build }); };
  return { db, typed: db as unknown as FarmLayoutDb, where, layouts, build, scans, run };
}

describe('when a farm is worked out', () => {
  beforeEach(forgetFarmLayoutFill);

  it('gives old farms their picture after an update, one farm a second', () => {
    const w = world(Array.from({ length: 60 }, (_, i) => 10_000 + i));
    w.run(1n, 201n);
    expect(w.build).toHaveBeenCalledTimes(10);
    w.run(201n, 1_201n);
    expect(w.db.homestead_layout.held.size).toBe(60);
    expect(w.build).toHaveBeenCalledTimes(60);
  });
  it('costs nothing in a quiet world: no farm is looked at again and no table is read through', () => {
    const w = world([10_000]); w.run(1n, 100n); w.build.mockClear(); const before = { ...w.scans };
    w.where.set('me', 0); w.run(100n, 20_000n);
    expect(w.build).not.toHaveBeenCalled();
    expect(w.scans).toEqual(before);
  });
  it('follows a visited farm every few minutes, and again when the last one has left', () => {
    const w = world([10_000]); w.run(1n, 100n); w.build.mockClear();
    w.where.set('me', 10_000); w.layouts.set(10_000, 'object:barn 58');
    w.run(100n, 100n + FARM_LAYOUT_RENEW_TICKS);
    expect(w.build).not.toHaveBeenCalled();
    w.run(100n + FARM_LAYOUT_RENEW_TICKS, 200n + FARM_LAYOUT_RENEW_TICKS);
    expect(w.build).toHaveBeenCalledTimes(1);
    expect(w.db.homestead_layout.held.get(10_000)).toMatchObject({ revision: 2, layout: 'object:barn 58' });
    w.layouts.set(10_000, 'object:barn 59'); w.where.set('me', 0);
    w.run(200n + FARM_LAYOUT_RENEW_TICKS, 400n + FARM_LAYOUT_RENEW_TICKS);
    expect(w.db.homestead_layout.held.get(10_000)).toMatchObject({ revision: 3, layout: 'object:barn 59' });
    expect(w.db.homestead_layout_due.held.size).toBe(0);
  });
  it('writes nothing when nothing changed', () => {
    const w = world([10_000]); w.run(1n, 100n); const row = w.db.homestead_layout.held.get(10_000);
    w.where.set('me', 10_000); w.run(100n, 200n); w.where.clear(); w.run(200n, 400n);
    expect(w.build).toHaveBeenCalledTimes(2);
    expect(w.db.homestead_layout.held.get(10_000)).toBe(row);
  });
  it('looks once a day at the farms with plants', () => {
    const w = world([10_000, 10_001]); w.layouts.set(10_000, 'crop:tomato/1 9k;soil 9k'); w.layouts.set(10_001, 'object:barn 58');
    w.run(1n, 100n); w.build.mockClear(); w.layouts.set(10_000, 'crop:tomato/2 9k;soil 9k');
    w.run(23_990n, 24_100n);
    expect(w.build.mock.calls).toEqual([[10_000]]);
    expect(w.db.homestead_layout.held.get(10_000)!.revision).toBe(2);
  });
  it('takes the picture along when the marker moves, and starts one for a new farm', () => {
    const w = world([10_000]); w.run(1n, 100n);
    farmMarkerMoved(w.typed, { spaceId: 10_000, overworldTileX: 40, overworldTileY: 41 }, 0n);
    expect(w.db.homestead_layout.held.get(10_000)).toMatchObject({ overworldTileX: 40, overworldTileY: 41 });
    farmMarkerMoved(w.typed, { spaceId: 10_005, overworldTileX: 1, overworldTileY: 2 }, 90n);
    expect(w.db.homestead_layout_due.held.get(10_005)).toEqual({ spaceId: 10_005, dueTick: 90n, visited: false });
  });
  it('retires the cave with the picture of a farm that no longer exists', () => {
    const w = world([10_000, 10_001]);
    w.run(1n, 100n);
    w.db.homestead_layout_due.insert({ spaceId: 10_000, dueTick: 100n, visited: false });
    w.db.homestead.spaceId.delete(10_000);
    w.run(100n, 200n);
    expect([...w.db.farm_cave.held.keys()]).toEqual([10_001]);
    expect([...w.db.homestead_layout.held.keys()]).toEqual([10_001]);
  });
  it('keeps the old picture of a farm that cannot be read, and the world goes on', () => {
    const w = world([10_000, 10_001]), warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    w.build.mockImplementation((spaceId) => { if (spaceId === 10_000) throw new Error('broken'); return 'soil 00'; });
    expect(() => w.run(1n, 100n)).not.toThrow();
    expect([...w.db.homestead_layout.held.keys()]).toEqual([10_001]);
    expect(warn).toHaveBeenCalledTimes(1); warn.mockRestore();
  });
});

describe('the wiring in the module', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  const body = (name: string) => source.slice(source.indexOf(`function ${name}(`), source.indexOf('\n}\n', source.indexOf(`function ${name}(`)));
  it('reads a farm by its own chunks and never through a view', () => {
    expect(body('currentFarmLayout')).not.toMatch(/\.iter\(\)/u);
    expect(source.match(/currentFarmLayout\(/gu)).toHaveLength(2);
    expect(source).not.toMatch(/spacetimedb\.view\([^;]*homestead_layout/u);
  });
  it('moves the picture wherever the marker moves', () => {
    const moves = source.match(/homestead\.spaceId\.update\(\{ \.\.\.home, overworldTileX/gu)!.length;
    // And once for each of the two ways to found a farm.
    expect(source.match(/farmMarkerMoved\(ctx\.db/gu)).toHaveLength(moves + 2);
  });
});
