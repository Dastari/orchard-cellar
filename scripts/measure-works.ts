/**
 * What one large works costs the server: lines with every kind of machine, pipes, a sorter and an arm, beside as many
 * machines of the older kinds. Run with `npx tsx scripts/measure-works.ts [machines]`. It counts the time of the
 * processor, so that a busy computer changes little. The numbers are for reading, not for a gate.
 */
import {
  STEP_TICKS, bootstrapMachineCatalogue, createWorks, emptyMachine, readWorks, run, writeWorks,
  type Direction, type Machine, type Site, type Works,
} from '../packages/sim/src/automation/index.js';

const most = Number(process.argv[2] ?? 200), machines = bootstrapMachineCatalogue(), HIGH = 14;
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true, claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }),
  terrain: ({ tileX }) => (tileX <= 1 ? 'water' : 'floor'),
};
type Put = (kind: string, tileX: number, tileY: number, direction?: Direction, rest?: Partial<Machine>) => void;
const some = (kind: string, count: number) => [{ kind, count }];
/** 41 machines: a wheel, a horse, a windmill and a crank on one shaft; grain to flour to sacks; water into barrels. */
function mixed(put: Put, y: number) {
  put('waterwheel', 2, y + 4); put('power_joint', 3, y + 4); put('horse_walk', 3, y + 3, 'east', { fuel: some('wheat', 32) }); put('hand_crank', 3, y + 5, 'north'); put('power_joint', 4, y + 4); put('power_gauge', 5, y + 4); put('gearbox', 6, y + 4); put('clutch', 7, y + 4);
  put('hopper', 5, y + 5, 'east', { input: some('wheat', 32) }); put('crane_arm', 6, y + 5); put('hopper', 7, y + 5); put('millstone', 8, y + 5); put('shaft', 10, y + 4); put('shaft', 11, y + 4); put('belt_straight', 10, y + 5); put('belt_straight', 11, y + 5);
  put('packing_table', 12, y + 5, 'east', { input: some('linen_cloth', 32) }); put('belt_straight', 14, y + 5); put('sorter', 15, y + 5, 'east', { pick: ['tag:goods.packed'] }); put('belt_straight', 16, y + 5); put('bin', 17, y + 5); put('belt_straight', 15, y + 6, 'south'); put('bin', 15, y + 7);
  put('waterwheel', 2, y + 8); put('gearbox', 3, y + 8); put('shaft', 3, y + 9, 'south'); put('gearbox', 3, y + 10, 'west'); put('water_pump', 2, y + 11); put('gearbox', 2, y + 10, 'west'); put('pipe', 3, y + 11); put('pipe', 4, y + 11); put('pipe', 5, y + 11); put('liquid_tank', 6, y + 11); put('pipe', 8, y + 11); put('pipe', 8, y + 10);
  put('windmill', 9, y + 9); put('barrel_filler', 11, y + 10, 'east', { input: some('barrel', 16) }); put('pipe', 9, y + 10); put('pipe', 10, y + 11); put('pipe', 9, y + 11); put('pipe', 11, y + 11); put('bin', 13, y + 10);
}
/** Ten machines of the kinds that were there before. */
function older(put: Put, y: number) {
  put('waterwheel', 2, y); put('shaft', 3, y); put('mill', 4, y); put('hopper', 4, y - 1, 'south', { input: some('wood', 32) });
  for (let x = 5; x < 9; x++) put('belt_straight', x, y);
  put('splitter', 9, y); put('bin', 9, y + 1);
}
function works(lay: (put: Put, y: number) => void, high: number): Works {
  const made = createWorks('a');
  for (let y = 2; made.machines.length < most; y += high)
    lay((kind, tileX, tileY, direction = 'east', rest = {}) => { if (made.machines.length < most) made.machines.push({ ...emptyMachine({ id: made.machines.length + 1, kind, spaceId: 1, tileX, tileY, direction }), ...structuredClone(rest) }); }, y);
  made.revision = made.machines.length;
  return made;
}
/** Goods never run out and never pile up. */
const refill = (made: Works) => {
  for (const m of made.machines) {
    if (m.kind === 'hopper' && m.input.length > 0) m.input = [{ kind: m.input[0]!.kind, count: 32 }];
    if (m.kind === 'bin' || m.kind === 'liquid_tank') m.input = [];
    if (m.kind === 'horse_walk') m.fuel = some('wheat', 32);
    if (m.kind === 'packing_table') m.input = [...some('linen_cloth', 32), ...m.input.filter(({ kind }) => kind !== 'linen_cloth')];
    if (m.kind === 'barrel_filler') m.input = [...some('barrel', 16), ...m.input.filter(({ kind }) => kind !== 'barrel')];
  }
  return made;
};
const timed = <T>(work: () => T) => { const from = process.cpuUsage(), value = work(), { user, system } = process.cpuUsage(from); return { ms: (user + system) / 1000, value }; };

for (const [name, lay, high] of [['every kind', mixed, HIGH], ['older kinds', older, 4]] as const) {
  let row = writeWorks(run(works(lay, high), site, 200).works);
  for (let i = 0; i < 150; i++) row = writeWorks(run(refill(readWorks(row, machines, 0)), site, 1).works); // let the engine warm up
  const states = new Map<string, number>();
  for (const { state } of readWorks(row, machines, 0).machines) states.set(state, (states.get(state) ?? 0) + 1);
  // The server reads the row, takes one step, and writes it again.
  const step = Array.from({ length: 400 }, () => timed(() => { row = writeWorks(run(refill(readWorks(row, machines, 0)), site, 1).works); }).ms).sort((a, b) => a - b);
  const mean = step.reduce((sum, ms) => sum + ms, 0) / step.length;
  const away = (seconds: number) => { const { ms, value } = timed(() => { let work = 0; for (let i = 0; i < 8; i++) ({ work } = run(refill(readWorks(row, machines, 0)), site, seconds * 20 / STEP_TICKS)); return work; }); return `${(ms / 8).toFixed(0)} ms, ${value} updates`; };
  console.log(`${name}: ${most} machines, a row of ${row.length} bytes\n  one step ${mean.toFixed(2)} ms, one in a hundred takes over ${step[396]!.toFixed(2)} ms; ten steps a second make ${(mean * 10).toFixed(0)} ms\n  away for a minute ${away(60)}; for an hour ${away(3600)}; for a day ${away(86_400)}\n  ${[...states].map(([state, count]) => `${count} ${state}`).join(', ')}`);
}
