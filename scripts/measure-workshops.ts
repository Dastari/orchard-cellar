/**
 * What workshops cost the server: 1, 10 and 100 of them, 50 machines each, all working.
 * Run with `npx tsx scripts/measure-workshops.ts`. The numbers are for reading, not for a gate.
 */
import { performance } from 'node:perf_hooks';
import {
  STEP_TICKS, bootstrapMachineCatalogue, createWorks, emptyMachine, readWorks, run, writeWorks,
  type Direction, type Machine, type Site,
} from '../packages/sim/src/automation/index.js';
import { stepWorkshops, workshopRow, type WorkshopStore } from '../packages/world/src/workshop.js';

const machines = bootstrapMachineCatalogue();
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor'),
};
/** Five lines of ten machines: wheel, shaft, mill, hopper that feeds it, four belts, splitter and bin. */
function workshop(seed: number) {
  const works = createWorks('a');
  const put = (kind: string, tileX: number, tileY: number, direction: Direction = 'east', rest: Partial<Machine> = {}) => {
    works.machines.push({ ...emptyMachine({ id: works.machines.length + 1, kind, spaceId: 1, tileX, tileY, direction }), ...rest });
  };
  for (let line = 0; line < 5; line++) {
    const y = line * 4 + 2;
    put('waterwheel', 1, y);
    put('shaft', 2, y);
    put('mill', 3, y);
    put('hopper', 3, y - 1, 'south', { input: [{ kind: 'wood', count: 32 }], progress: 0 });
    for (let x = 4; x < 8; x++) put('belt_straight', x, y, 'east', x === 4 ? { input: [{ kind: 'plank', count: 1 }], progress: ((seed + line) % 4) * 2000 } : {});
    put('splitter', 8, y);
    put('bin', 8, y + 1);
  }
  return works;
}
const timed = <T>(work: () => T) => {
  const from = performance.now();
  const value = work();
  return { ms: performance.now() - from, value };
};
/** Goods never run out, so that every step has something to do. */
const refill = (works: ReturnType<typeof workshop>) => {
  for (const m of works.machines) {
    if (m.kind === 'hopper') m.input = [{ kind: 'wood', count: 32 }];
    if (m.kind === 'bin') m.input = [];
  }
  return works;
};
for (let i = 0; i < 40; i++) run(workshop(i), site, 200); // let the engine warm up

/** The beat of the server, budget and all: how long one takes, and how far the slowest workshop lags behind. */
function beats(count: number, gap: number) {
  const stores = Array.from({ length: count }, (_, i): WorkshopStore => {
    const store: WorkshopStore = {
      spaceId: i, claim: { owner: 'a', type: 'plot', id: 'lot' }, site, machines, tick: 0n, row: null,
      commit: (next, works) => { store.row = { ...workshopRow(refill(works as ReturnType<typeof workshop>), ''), lastTick: next.lastTick }; },
    };
    const works = run(workshop(i), site, 40).works;
    for (const m of works.machines) m.spaceId = i;
    works.revision = works.machines.length;
    store.row = workshopRow(works, '');
    return store;
  });
  const start = Number(stores[0]!.row!.lastTick) + gap;
  const times: number[] = [], lags: number[] = [];
  for (let beat = 1; beat <= 200; beat++) {
    const tick = BigInt(start + beat * STEP_TICKS);
    for (const store of stores) store.tick = tick;
    times.push(timed(() => stepWorkshops(stores.map((s) => ({ ...s.row!, spaceId: s.spaceId })), (id) => stores[id])).ms);
    lags.push(Math.max(...stores.map(({ row }) => Number(tick - row!.lastTick))) / 20);
  }
  const caught = lags.findIndex((lag) => lag < 2);
  times.sort((a, b) => a - b);
  return `beat ${times[100]!.toFixed(1)} ms, longest ${times.at(-1)!.toFixed(1)} ms, ${gap ? `caught up after ${caught < 0 ? 'more than 200' : caught + 1} beats` : `behind by ${lags.at(-1)!.toFixed(1)} s`}`;
}
beats(4, 0);

const lines: string[] = [];
for (const count of [1, 10, 100]) {
  const rows = Array.from({ length: count }, (_, i) => writeWorks(run(workshop(i), site, 40).works));
  const rounds = Math.ceil(300 / count);
  const watched = timed(() => {
    for (let round = 0; round < rounds; round++) for (const row of rows) writeWorks(run(refill(readWorks(row, machines, 0)), site, 1).works);
  }).ms / rounds;
  const away = (seconds: number) => {
    const steps = seconds * 20 / STEP_TICKS;
    let work = 0;
    const repeats = Math.max(1, Math.ceil(5 / count));
    const { ms } = timed(() => {
      for (let i = 0; i < repeats; i++) for (const row of rows) {
        const result = run(refill(readWorks(row, machines, 0)), site, steps);
        work += result.work;
        writeWorks(result.works);
      }
    });
    return { ms: ms / repeats, work: work / repeats };
  };
  const half = away(30), day = away(86_400);
  lines.push([
    `${count} workshop${count === 1 ? '' : 's'}`,
    `watched ${watched.toFixed(2)} ms a step (ten a second)`,
    `30 s away ${half.ms.toFixed(1)} ms, ${half.work} machine updates`,
    `24 h away ${day.ms.toFixed(1)} ms, ${day.work} machine updates`,
    `all watched on the server: ${beats(count, 0)}`,
    `all come back at once after an hour: ${beats(count, 72_000)}`,
  ].join('\n  '));
}
const row = writeWorks(run(workshop(0), site, 40).works);
console.log(lines.join('\n'));
console.log(`one row: ${row.length} bytes; read ${(timed(() => { for (let i = 0; i < 1000; i++) readWorks(row, machines, 0); }).ms / 1000).toFixed(3)} ms`);
