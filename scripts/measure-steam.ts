/**
 * What goods cost in coal when steam makes them: every process of every machine that takes turning power.
 * Run with `npx tsx scripts/measure-steam.ts`. The numbers are for reading, not for a gate.
 */
import { bootstrapMachineCatalogue, createWorks, emptyMachine, run, type Machine, type Site } from '../packages/sim/src/automation/index.js';

const machines = bootstrapMachineCatalogue();
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileY }) => (tileY === -1 ? 'water' : 'floor'),
};
const HOUR = 72_000, COAL = 100_000;

/** Coal and pieces of an hour with `count` machines on one engine, over shafts or over a gearbox. */
export function steamHour(kind: string, process: string, count: number, link: 'shaft' | 'gearbox') {
  const spec = machines.machines.get(kind)!, job = spec.processes.find(({ id }) => id === process)!;
  const works = createWorks('a');
  const put = (what: string, tileX: number, tileY: number, rest: Partial<Machine> = {}) => {
    works.machines.push({ ...emptyMachine({ id: works.machines.length + 1, kind: what, spaceId: 1, tileX, tileY, direction: 'east' }), ...rest });
  };
  put('boiler', 0, 0, { fuel: [{ kind: 'coal', count: COAL }] });
  put('steam_engine', 1, 0);
  put(link, 2, 0);
  // Large machines take the shaft in their back row and pass it on; small ones stand around gearboxes and shafts.
  const large = spec.throughShaft, input = job.inputs.map((s) => ({ ...s, count: s.count * 100_000 }));
  if (large) {
    const width = Math.max(...spec.at.east.cells.map(({ x }) => x)) + 1, row = -Math.min(...spec.at.east.shaftIn.map(({ y }) => y));
    for (let i = 0; i < count; i++) put(kind, 3 + i * width, row, { input: structuredClone(input), recipe: process });
  } else put(kind, 3, 0, { input: structuredClone(input), recipe: process });
  // Goods are taken out all the time.
  let now = works, made = 0;
  for (let at = 0; at < HOUR; at += 600) {
    now = run(now, site, 300).works;
    for (const m of now.machines) { made += m.output.filter(({ kind: k }) => k === job.outputs[0]!.kind).reduce((n, s) => n + s.count, 0); m.output = []; }
  }
  const boiler = now.machines[0]!, last = boiler.burning ? boiler.burning.left / 12_000_000 : 0;
  return { coal: COAL - boiler.fuel.reduce((n, s) => n + s.count, 0) - last, made, unit: job.outputs[0]! };
}

const gives = [...machines.machines.values()].find(({ engine }) => engine.type === 'steam_engine')!.engine;
for (const spec of machines.machines.values()) {
  if (spec.engine.type !== 'process' || !spec.power) continue;
  const full = gives.type === 'steam_engine' ? Math.floor(gives.gives / spec.power) : 1;
  for (const { id, outputs } of spec.processes) {
    const shaft = steamHour(spec.kind, id, 1, 'shaft'), gear = steamHour(spec.kind, id, 1, 'gearbox');
    const cost = ({ coal, made }: typeof shaft, share = 1) => (made ? (coal / made / share).toFixed(3) : '-');
    const every = (made: number) => (made ? `${(3600 / made).toFixed(1)} s` : '-');
    console.log([spec.kind, id.slice(8), `${outputs[0]!.kind}`, every(shaft.made), cost(shaft), every(gear.made), cost(gear), `${full} on one boiler: ${cost(shaft, full)}`].join(' | '));
  }
}
console.log(`coal an hour: ${steamHour('press', 'process:press_apple', 1, 'shaft').coal.toFixed(1)}`);
