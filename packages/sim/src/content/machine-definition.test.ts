import { describe, expect, it } from 'vitest';
import { loadBootstrapPackDefinitions } from './bootstrap-pack-loader.js';
import { parseContentDefinition } from './definitions.js';
import { buildContentRegistry } from './registry.js';

const all = loadBootstrapPackDefinitions();
type Row = Record<string, unknown>;
const row = (id: string): Row => structuredClone(all.find((entry) => entry.id === id)) as unknown as Row;
/** Errors of the whole pack when one row is changed or added. */
function errors(changed: Row) {
  const rows = [...all.filter(({ id }) => id !== changed.id), changed];
  const { report } = buildContentRegistry(rows.map((json) => ({
    id: (json as Row).id as string, kind: (json as Row).kind as string, schemaVersion: 1, json,
  })) as never);
  return report.errors.map((issue) => `${issue.code}: ${issue.message}`);
}

describe('machine rows', () => {
  it('reads every field back as it was written and refuses what it does not know', () => {
    for (const machine of all.filter(({ kind }) => kind === 'machine')) expect(parseContentDefinition('machine', machine)).toEqual(machine);
    const mill = row('machine:mill');
    for (const broken of [
      { ...mill, colour: 'red' }, { ...mill, footprint: [{ x: 0, y: 0, ground: 'lava' }] }, { ...mill, engine: { type: 'magic' } },
      { ...mill, engine: { ...mill.engine as Row, speedPermille: 0 } }, { ...mill, power: { need: -1 } },
      { ...mill, stores: [{ role: 'input', medium: 'gas', room: 4 }] }, { ...mill, cost: [{ item: 'wood', count: 1 }] },
    ]) expect(() => parseContentDefinition('machine', broken)).toThrow();
  });

  it.each<[string, string, (machine: Row) => void]>([
    ['machine:mill', 'exactly one of them', (m) => { m.item = 'item:wood'; }],
    ['machine:mill', 'item:unobtainium', (m) => { m.cost = [{ item: 'item:unobtainium', count: 1 }]; }],
    ['machine:mill', 'the first tile must be 0, 0', (m) => { m.footprint = [{ x: 1, y: 0, ground: 'floor' }]; }],
    ['machine:mill', 'not on a tile', (m) => { m.ports = [{ side: 'west', x: 3, y: 0, flow: 'in', medium: 'item' }]; }],
    ['machine:mill', 'listed twice', (m) => { m.ports = [...m.ports as Row[], (m.ports as Row[])[0]!]; }],
    ['machine:mill', 'nothing can carry a liquid yet', (m) => { m.stores = [...m.stores as Row[], { role: 'input', medium: 'liquid', room: 50 }]; }],
    ['machine:mill', 'no process belongs to station.nowhere', (m) => { m.engine = { ...m.engine as Row, stationTag: 'station.nowhere' }; }],
    ['machine:mill', 'needs turning power, fuel or a hand', (m) => { delete m.power; }],
    ['machine:mill', 'cannot hold what process:mill_planks makes', (m) => { m.stores = [{ role: 'input', medium: 'item', room: 8 }, { role: 'output', medium: 'item', room: 3 }]; }],
    ['machine:hand_mill', 'neither turning power nor fuel', (m) => { m.power = { need: 1 }; }],
    ['machine:boiler', 'fuel store needs fuel', (m) => { delete m.fuel; }],
    ['machine:waterwheel', 'needs a tile in water', (m) => { m.footprint = [{ x: 0, y: 0, ground: 'floor' }]; }],
    ['machine:belt_straight', 'even number', (m) => { m.engine = { ...m.engine as Row, travelTicks: 7 }; }],
    ['machine:splitter', 'already the straight belt', (m) => { m.engine = { ...m.engine as Row, run: 'straight' }; }],
  ])('%s is refused when %s', (id, message, change) => {
    const machine = row(id);
    expect(errors(machine)).toEqual([]);
    change(machine);
    expect(errors(machine).join('\n')).toContain(message);
  });
});

describe('processes with several inputs', () => {
  const steel = {
    id: 'process:test_steel', kind: 'process', schemaVersion: 1, stationTag: 'station.plank_mill', ticksPerUnit: 40,
    input: { item: 'item:iron_bar', count: 2 }, moreInputs: [{ item: 'item:coal', count: 1 }], outputs: [{ item: 'item:gold_bar', count: 1 }],
  };
  it('belong to machines; a station used by hand still takes one', () => {
    expect(errors(steel)).toEqual([]);
    expect(errors({ ...steel, stationTag: 'station.press' }).join('\n')).toContain('one input');
  });
  it('fit a fire with a place for each of them, and no more', () => {
    const pour = { ...steel, adapter: 'smelting', stationTag: 'station.crucible', ticksPerUnit: 1200, fuelPolicy: { acceptedItems: ['item:coal'], unitsPerItem: 1 } };
    expect(errors(pour).join('\n')).not.toContain('input slots');
    expect(errors({ ...pour, moreInputs: [...steel.moreInputs, { item: 'item:tin_bar', count: 1 }] }).join('\n')).toContain('2 input slots');
  });
  it('name each input once, and only items that exist', () => {
    expect(errors({ ...steel, moreInputs: [{ item: 'item:iron_bar', count: 1 }] })).not.toEqual([]);
    expect(errors({ ...steel, moreInputs: [{ item: 'item:unobtainium', count: 1 }] })).not.toEqual([]);
    expect(() => parseContentDefinition('process', { ...steel, moreInputs: [] })).toThrow();
  });
});
