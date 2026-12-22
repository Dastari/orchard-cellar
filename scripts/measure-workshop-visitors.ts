/**
 * What a client gets sent for a workshop: the whole of it on every beat, as the owner once got it (`own_workshop`),
 * beside what everybody gets now, the owner too (`visited_workshop` and `visited_machine`).
 * Run with `npx tsx scripts/measure-workshop-visitors.ts`. The numbers are for reading, not for a gate.
 */
import { performance } from 'node:perf_hooks';
import {
  bootstrapMachineCatalogue, createWorks, emptyMachine, run, shareLayout, shareStates, writeWorks,
  type Direction, type Machine, type Site, type Works,
} from '../packages/sim/src/automation/index.js';

const machines = bootstrapMachineCatalogue();
const site: Site = {
  actor: 'a', automated: true, machines, loaded: () => true, reachable: () => true,
  claim: () => ({ owner: 'a', type: 'plot', id: 'lot' }), terrain: ({ tileX }) => (tileX === 0 ? 'water' : 'floor'),
};
/** Each line has a wheel, a shaft, a mill, its hopper, a belt of the given length, and a bin. */
function workshop(lines: number, belt: number) {
  const works = createWorks('a', 1_000_000);
  const put = (kind: string, tileX: number, tileY: number, direction: Direction = 'east', rest: Partial<Machine> = {}) => {
    works.machines.push({ ...emptyMachine({ id: works.machines.length + 1, kind, spaceId: 1, tileX, tileY, direction }), ...rest });
  };
  for (let line = 0; line < lines; line++) {
    const y = line * 4 + 2;
    put('waterwheel', 1, y);
    put('shaft', 2, y);
    put('mill', 3, y);
    put('hopper', 3, y - 1, 'south', { input: [{ kind: 'wood', count: 32 }] });
    for (let x = 4; x < 4 + belt; x++) put('belt_straight', x, y);
    put('bin', 4 + belt, y);
  }
  works.revision = works.machines.length;
  return works;
}
const refill = (works: Works): Works => {
  for (const m of works.machines) {
    if (m.kind === 'hopper') m.input = [{ kind: 'wood', count: 32 }];
    if (m.kind === 'bin') m.input = [];
  }
  return works;
};
/** A row as it goes over the wire: 2 bytes for the space, 4 for the id, 4 and the text. A change sends old and new. */
const row = (text: string) => 10 + text.length;
const SECONDS = 20;
const kb = (bytes: number) => `${(bytes / 1024 / SECONDS).toFixed(1)} kB/s`;
for (const [name, lines, belt] of [['small: 1 line, 9 machines', 1, 4], ['usual: 4 lines, 40 machines', 4, 5], ['full: 8 lines, 128 machines', 8, 11]] as const) {
  let works = run(refill(workshop(lines, belt)), site, 100).works;
  let before = shareStates(works, machines), whole = 0, split = 0, changed = 0, spent = 0;
  const first = row(shareLayout(works)) + [...before.values()].reduce((sum, text) => sum + row(text), 0);
  let old = writeWorks(works).length;
  for (let i = 0; i < SECONDS * 10; i++) {
    works = run(refill(works), site, 1).works;
    const json = writeWorks(works).length;
    whole += old + json;
    old = json;
    const from = performance.now(), now = shareStates(works, machines);
    spent += performance.now() - from;
    for (const id of new Set([...before.keys(), ...now.keys()])) {
      const a = before.get(id), b = now.get(id);
      if (a === b) continue;
      changed++;
      split += (a === undefined ? 0 : row(a)) + (b === undefined ? 0 : row(b));
    }
    before = now;
  }
  console.log(`${name} (${works.machines.length}) | whole ${kb(whole)} | split ${kb(split)}, ${(changed / SECONDS).toFixed(0)} lines a second | on arrival ${(first / 1024).toFixed(1)} kB, for each command ${(2 * row(shareLayout(works)) / 1024).toFixed(1)} kB | ${(spent / SECONDS / 10).toFixed(2)} ms a beat`);
}
