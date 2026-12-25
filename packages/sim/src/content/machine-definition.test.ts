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
      { ...row('machine:shaft'), engine: { type: 'shaft', speed: 1, carries: 0 } }, { ...row('machine:shaft'), span: { kind: 'ramp', reach: 4 } },
      { ...row('machine:shaft'), span: { kind: 'rope', reach: 0 } }, { ...row('machine:shaft'), span: { kind: 'rope', reach: 4, cost: { tiles: 0, items: [] } } },
    ]) expect(() => parseContentDefinition('machine', broken)).toThrow();
  });

  it('takes a shaft with a second foot, a price for its length and a most it carries', () => {
    const rope = {
      ...row('machine:shaft'), id: 'machine:test_rope', engine: { type: 'shaft', speed: 1, carries: 24 },
      span: { kind: 'rope', reach: 24, cost: { tiles: 4, items: [{ item: 'item:rope', count: 1 }] } },
    };
    expect(parseContentDefinition('machine', rope)).toEqual(rope);
    expect(errors(rope)).toEqual([]);
  });

  it('takes belts that carry goods down a cliff, or up with turning power', () => {
    const belt = { ...row('machine:belt_straight'), id: 'machine:test_cliff', engine: { type: 'belt', travelTicks: 8 } };
    const down = { ...belt, span: { kind: 'cliff', reach: 8, cost: { tiles: 1, items: [{ item: 'item:plank', count: 2 }] } } };
    const up = { ...belt, span: { kind: 'cliff', up: true, reach: 8 }, power: { need: 8 }, shaft: { ports: [{ side: 'west', x: 0, y: 0, flow: 'in' }] } };
    for (const machine of [down, up]) {
      expect(parseContentDefinition('machine', machine)).toEqual(machine);
      expect(errors(machine)).toEqual([]);
    }
  });

  it.each<[string, string, (machine: Row) => void]>([
    ['machine:shaft', 'item:unobtainium', (m) => { m.span = { kind: 'rope', reach: 24, cost: { tiles: 4, items: [{ item: 'item:unobtainium', count: 1 }] } }; }],
    ['machine:shaft', 'goes on to the east', (m) => { m.span = { kind: 'trestle', reach: 4 }; }],
    ['machine:shaft', 'each foot stands on one tile', (m) => { m.span = { kind: 'rope', reach: 4 }; m.footprint = [{ x: 0, y: 0, ground: 'floor' }, { x: 0, y: 1, ground: 'floor' }]; }],
    ['machine:mill', 'only a shaft or a belt can stand in two places', (m) => { m.span = { kind: 'rope', reach: 4 }; }],
    ['machine:shaft', 'no goods', (m) => { m.span = { kind: 'rope', reach: 4 }; m.stores = [{ role: 'input', medium: 'item', room: 1 }]; }],
    ['machine:belt_straight', 'not over a rope', (m) => { m.span = { kind: 'rope', reach: 4 }; }],
    ['machine:belt_straight', 'laid with single ones', (m) => { m.span = { kind: 'trestle', reach: 4 }; }],
    ['machine:belt_straight', '32 tiles at most', (m) => { m.span = { kind: 'trestle', reach: 33 }; }],
    ['machine:belt_corner', 'leave to the east', (m) => { m.span = { kind: 'trestle', reach: 4 }; m.ports = [{ side: 'west', x: 0, y: 0, flow: 'in', medium: 'item' }, { side: 'north', x: 0, y: 0, flow: 'out', medium: 'item' }]; }],
    ['machine:shaft', 'goes on to the east', (m) => { m.span = { kind: 'cliff', reach: 4 }; }],
    ['machine:mill', 'only a shaft or a belt can stand in two places', (m) => { m.span = { kind: 'cliff', reach: 4 }; }],
    ['machine:shaft', 'one way, up or down', (m) => { m.span = { kind: 'cliff', up: true, reach: 4 }; }],
    ['machine:belt_straight', 'one way, up or down', (m) => { m.span = { kind: 'trestle', up: false, reach: 4 }; }],
    ['machine:shaft', 'a bridge is a belt over one tile', (m) => { m.span = { kind: 'bridge', reach: 1 }; }],
    ['machine:belt_bridge', 'a bridge is a belt over one tile', (m) => { m.span = { kind: 'bridge', reach: 2 }; }],
    ['machine:belt_bridge', 'goods going straight on', (m) => { m.ports = [...m.ports as Row[], { side: 'north', x: 0, y: 0, flow: 'in', medium: 'item' }]; }],
    ['machine:belt_straight', 'only go up a cliff with turning power', (m) => { m.span = { kind: 'cliff', up: true, reach: 4 }; }],
    ['machine:belt_straight', 'or lifts goods', (m) => { m.span = { kind: 'cliff', reach: 4 }; m.power = { need: 2 }; }],
    ['machine:belt_straight', 'no turning power', (m) => { m.span = { kind: 'cliff', reach: 4 }; m.shaft = { ports: [{ side: 'west', x: 0, y: 0, flow: 'in' }] }; }],
    ['machine:mill', 'exactly one of them', (m) => { m.item = 'item:wood'; }],
    ['machine:mill', 'item:unobtainium', (m) => { m.cost = [{ item: 'item:unobtainium', count: 1 }]; }],
    ['machine:mill', 'the first tile must be 0, 0', (m) => { m.footprint = [{ x: 1, y: 0, ground: 'floor' }]; }],
    ['machine:mill', 'not on a tile', (m) => { m.ports = [{ side: 'west', x: 3, y: 0, flow: 'in', medium: 'item' }]; }],
    ['machine:mill', 'listed twice', (m) => { m.ports = [...m.ports as Row[], (m.ports as Row[])[0]!]; }],
    ['machine:mill', 'a store for a liquid needs a port for a pipe', (m) => { m.stores = [...m.stores as Row[], { role: 'input', medium: 'liquid', room: 50 }]; }],
    ['machine:mill', 'and the other way round', (m) => { m.ports = [...m.ports as Row[], { side: 'west', x: 0, y: 0, flow: 'in', medium: 'liquid' }]; }],
    ['machine:belt_straight', 'a belt carries no liquid', (m) => { m.ports = [...m.ports as Row[], { side: 'north', x: 0, y: 0, flow: 'in', medium: 'liquid' }]; }],
    ['machine:water_pump', 'needs a store for what it lifts', (m) => { m.stores = []; }],
    ['machine:pipe', 'a pipe takes and gives a liquid', (m) => { m.ports = []; }],
    ['machine:mill', 'no process belongs to station.nowhere', (m) => { m.engine = { ...m.engine as Row, stationTag: 'station.nowhere' }; }],
    ['machine:mill', 'needs turning power, fuel or a hand', (m) => { delete m.power; }],
    ['machine:mill', 'cannot hold what process:mill_planks makes', (m) => { m.stores = [{ role: 'input', medium: 'item', room: 8 }, { role: 'output', medium: 'item', room: 3 }]; }],
    ['machine:hand_mill', 'neither turning power nor fuel', (m) => { m.power = { need: 1 }; }],
    ['machine:boiler', 'fuel store needs fuel', (m) => { delete m.fuel; }],
    ['machine:boiler', 'what a boiler boils comes through a pipe', (m) => { m.engine = { type: 'boiler' }; }],
    ['machine:boiler', 'listed twice', (m) => { m.ports = [...m.ports as Row[], (m.ports as Row[]).at(-1)!]; }],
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
