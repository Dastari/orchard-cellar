// A small steam workshop run by the simulation, so the powered windows in the lab show numbers the game can show.
import { itemDefinition } from '@orchard/sim';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, machineView, run, type Machine, type Site } from '@orchard/sim/automation';
import type { UiPoweredMachineFacts } from '../components/machine/powered.js';

const machines = bootstrapMachineCatalogue();
const site: Site = { actor: 'lab', automated: true, machines, loaded: () => true, reachable: () => true, claim: () => ({ owner: 'lab', type: 'plot', id: 'lab' }), terrain: ({ tileX }) => tileX < 0 ? 'water' : 'floor' };
type Place = readonly [kind: string, x: number, y: number, stores?: Partial<Pick<Machine, 'input' | 'output' | 'fuel' | 'enabled' | 'recipe'>>];
const some = (kind: string, count: number) => [{ kind, count }];
/** Boiler, engine, a hopper of wood on a belt, the sawmill (number 5) and a bin for the planks. */
const LINE: readonly Place[] = [['boiler', 0, -1, { fuel: some('coal', 20) }], ['steam_engine', 1, -1], ['hopper', 0, 0, { input: some('wood', 28) }], ['belt_straight', 1, 0], ['sawmill', 2, 0], ['belt_straight', 5, 0], ['bin', 6, 0]];
const change = (kind: string, stores: Place[3]): readonly Place[] => LINE.map(place => place[0] === kind ? [place[0], place[1], place[2], { ...place[3], ...stores }] : place);
const without = (...kinds: string[]) => LINE.filter(([kind]) => !kinds.includes(kind));

function look(places: readonly Place[], kind: string, steps: number, carried: Readonly<Record<string, number>> = {}): UiPoweredMachineFacts {
  const start = createWorks('lab'); start.revision = places.length;
  start.machines = places.map(([name, tileX, tileY, stores], at) => ({ ...emptyMachine({ id: at + 1, kind: name, spaceId: 1, tileX, tileY, direction: 'east' }), ...structuredClone(stores ?? {}) }));
  const { works } = run(start, site, steps), id = works.machines.find(machine => machine.kind === kind)!.id;
  return { view: machineView(works, id, machines)!, tick: works.tick, name: item => itemDefinition(item)?.displayName ?? item, carried: item => carried[item] ?? 0 };
}
const CRUSHERS: readonly Place[] = [['crusher', 5, 0, { input: some('stone', 20) }], ['crusher', 7, 0, { input: some('stone', 20) }]];
/** Every state a powered window can be in, as the simulation reaches it. */
export const UI_LAB_WORKS = {
  sawmill: { working: () => look(LINE, 'sawmill', 155), 'needs-power': () => look([...without('belt_straight', 'bin', 'hopper'), ...CRUSHERS].map(place => place[0] === 'sawmill' ? ['sawmill', 2, 0, { input: some('wood', 12) }] as Place : place), 'sawmill', 40),
    'no-power': () => look(without('boiler', 'steam_engine'), 'sawmill', 40), 'out-of-wood': () => look(change('hopper', { input: [] }), 'sawmill', 20, { wood: 23 }), full: () => look(without('bin').map(place => place[0] === 'sawmill' ? ['sawmill', 2, 0, { input: some('wood', 8), output: some('plank', 32) }] as Place : place), 'sawmill', 40),
    off: () => look(change('sawmill', { enabled: false, input: some('wood', 8), output: some('plank', 12) }), 'sawmill', 20) },
  engine: { working: () => look(LINE, 'steam_engine', 40), idle: () => look(LINE.slice(0, 2), 'steam_engine', 20) },
  boiler: { working: () => look(LINE, 'boiler', 40, { coal: 12 }), 'out-of-coal': () => look(change('boiler', { fuel: [] }), 'boiler', 20, { coal: 12 }) },
} as const satisfies Record<string, Record<string, () => UiPoweredMachineFacts>>;
