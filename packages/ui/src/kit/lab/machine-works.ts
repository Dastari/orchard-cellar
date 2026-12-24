// A small steam workshop run by the simulation, so the powered windows in the lab show numbers the game can show.
import { itemDefinition, type ItemStack } from '@orchard/sim';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, machineView, run, type Machine, type Site } from '@orchard/sim/automation';
import type { UiMachineWorldPicture } from '../components/machine/model.js';
import type { UiPoweredMachineFacts } from '../components/machine/powered.js';

const stack = (itemKind: string, quantity: number): ItemStack => ({ itemKind, quantity });
/** What somebody in the lab carries. */
export const UI_LAB_BAG: readonly ItemStack[] = [stack('iron_ore', 14), stack('copper_ore', 9), stack('coal', 12), stack('wood', 23), stack('plank', 8), stack('copper_bar', 21), stack('tin_bar', 6), stack('raw_fish', 6), stack('raw_beef', 3), stack('grape', 17), stack('apple', 9), stack('must', 4), stack('carrot', 22), stack('beetroot', 5), stack('stick', 9), stack('iron_bar', 5), stack('rope', 3)];
const machines = bootstrapMachineCatalogue();
const site: Site = { actor: 'lab', automated: true, machines, loaded: () => true, reachable: () => true, claim: () => ({ owner: 'lab', type: 'plot', id: 'lab' }), terrain: ({ tileX }) => tileX < 0 ? 'water' : 'floor' };
type Place = readonly [kind: string, x: number, y: number, stores?: Partial<Pick<Machine, 'input' | 'output' | 'fuel' | 'enabled' | 'recipe' | 'progress' | 'making'>>];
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
/** A water wheel with its back in the river, two shafts and a mill. */
const WHEEL: readonly Place[] = [['waterwheel', 0, 0], ['shaft', 1, 0], ['mill', 2, 0, { input: some('wood', 20) }]];
/** With the backpack of somebody who works here. */
const bagged = (facts: UiPoweredMachineFacts): UiPoweredMachineFacts => ({ ...facts, bag: UI_LAB_BAG });
const CRUSHERS: readonly Place[] = [['crusher', 5, 0, { input: some('stone', 20) }], ['crusher', 7, 0, { input: some('stone', 20) }], ['crusher', 9, 0, { input: some('stone', 20) }]];
/** Every state a powered window can be in, as the simulation reaches it. */
export const UI_LAB_WORKS = {
  sawmill: { working: () => look(LINE, 'sawmill', 155), 'needs-power': () => look([...without('belt_straight', 'bin', 'hopper'), ...CRUSHERS].map(place => place[0] === 'sawmill' ? ['sawmill', 2, 0, { input: some('wood', 12) }] as Place : place), 'sawmill', 40),
    'no-power': () => look(without('boiler', 'steam_engine'), 'sawmill', 40), 'out-of-wood': () => look(change('hopper', { input: [] }), 'sawmill', 20, { wood: 23 }), full: () => look(without('bin').map(place => place[0] === 'sawmill' ? ['sawmill', 2, 0, { input: some('wood', 8), output: some('plank', 32) }] as Place : place), 'sawmill', 40),
    off: () => look(change('sawmill', { enabled: false, input: some('wood', 8), output: some('plank', 12) }), 'sawmill', 20) },
  engine: { working: () => look(LINE, 'steam_engine', 40), idle: () => look(LINE.slice(0, 2), 'steam_engine', 20) },
  boiler: { working: () => look(LINE, 'boiler', 40, { coal: 12 }), 'out-of-coal': () => look(change('boiler', { fuel: [] }), 'boiler', 20, { coal: 12 }) },
  crusher: { working: () => look([['boiler', 0, -1, { fuel: some('coal', 20) }], ['steam_engine', 1, -1], ['crusher', 2, 0, { input: some('stone', 20) }]], 'crusher', 45), 'no-power': () => look([['crusher', 2, 0, { input: some('stone', 20) }]], 'crusher', 20) },
  wheel: { turning: () => look(WHEEL, 'waterwheel', 45), idle: () => look(WHEEL.slice(0, 2), 'waterwheel', 10), dry: () => look([['waterwheel', 4, 0]], 'waterwheel', 10) },
  'hand-mill': { ready: () => look([['hand_mill', 0, 0, { input: some('wood', 12), output: some('plank', 9), progress: 8000, making: 'process:saw_planks' }]], 'hand_mill', 0, { wood: 23 }), empty: () => look([['hand_mill', 0, 0]], 'hand_mill', 10, { wood: 23 }), full: () => look([['hand_mill', 0, 0, { input: some('wood', 12), output: some('plank', 32) }]], 'hand_mill', 10, { wood: 23 }) },
  belt: { carrying: () => look(change('belt_straight', { input: some('wood', 1) }), 'belt_straight', 2), empty: () => look([['belt_straight', 1, 0]], 'belt_straight', 10), stuck: () => look([['belt_straight', 1, 0, { input: some('plank', 1) }]], 'belt_straight', 30) },
  shaft: { turning: () => look(WHEEL, 'shaft', 45), still: () => look([['shaft', 1, 0]], 'shaft', 10) },
  bin: { holding: () => bagged(look([['belt_straight', 5, 0], ['bin', 6, 0, { input: [...some('plank', 18), ...some('beam', 4)] }]], 'bin', 10)), empty: () => bagged(look([['bin', 6, 0]], 'bin', 10)), full: () => bagged(look([['bin', 6, 0, { input: [...some('plank', 20), ...some('iron_bar', 12)] }]], 'bin', 10)) },
  hopper: { sending: () => bagged(look(LINE, 'hopper', 40)) },
} as const satisfies Record<string, Record<string, () => UiPoweredMachineFacts>>;
/** How the ones without a drawing of their own stand in the world. */
export const UI_LAB_LOOKS: Readonly<Record<string, Omit<UiMachineWorldPicture, 'asset'> & { readonly asset: string }>> = {
  crusher: { asset: 'automation_crusher', animation: 'run' }, wheel: { asset: 'automation_waterwheel_east', animation: 'run_east' }, 'hand-mill': { asset: 'automation_hand_mill', animation: 'run_east' }, belt: { asset: 'automation_belt_straight', animation: 'run_east', run: 'level' },
  shaft: { asset: 'automation_shaft', animation: 'run_east', run: 'level' }, bin: { asset: 'automation_bin', animation: 'idle_east' }, hopper: { asset: 'automation_hopper', animation: 'run_east' }, freight: { asset: 'rail_freight_car', animation: 'loaded_e' },
};
