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
/** What a sorter in the lab may be told as a whole. */
const groupOf = (kind: string) => machines.groupOf(kind);
type Place = readonly [kind: string, x: number, y: number, stores?: Partial<Pick<Machine, 'input' | 'output' | 'fuel' | 'enabled' | 'recipe' | 'progress' | 'making' | 'burning' | 'pick'>>];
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
const bagged = (facts: UiPoweredMachineFacts): UiPoweredMachineFacts => ({ ...facts, bag: UI_LAB_BAG, groupOf });
/** A jar with a storm in it, which turns whatever stands beside it. */
const storm = (x: number, y: number): Place => ['storm_jar', x, y, { burning: { kind: 'storm', left: 90_000_000 } }];
/** A pump in the river, a pipe, a tank and a barrel filler behind it. */
const WATER: readonly Place[] = [['water_pump', 0, 0], storm(0, 1), ['pipe', 1, 0], ['liquid_tank', 2, 0], ['pipe', 4, 0], ['pipe', 4, 1], ['pipe', 5, 1], ['barrel_filler', 5, 0, { input: some('barrel', 4) }], ['storm_jar', 4, -1, { burning: { kind: 'storm', left: 90_000_000 } }]];
/** Everything that gives turning power, and what uses it. */
const TURNED = (source: Place, x: number, y: number): readonly Place[] => [source, ['mill', x, y, { input: some('wood', 20) }]];
const GRIND: readonly Place[] = [storm(0, -1), ['millstone', 1, 0, { input: some('wheat', 20) }], ['belt_straight', 3, 0], ['shaft', 3, -1], ['packing_table', 4, 0, { input: [...some('linen_cloth', 2), ...some('flour', 9)] }]];
const SORT = (input: Machine['input'], pick: string[]): readonly Place[] => [['belt_straight', 0, 0], ['sorter', 1, 0, { input, pick }], ['bin', 2, 0], ['bin', 1, -1], ['bin', 1, 1]];
const CRUSHERS: readonly Place[] = [['crusher', 5, 0, { input: some('stone', 20) }], ['crusher', 7, 0, { input: some('stone', 20) }], ['crusher', 9, 0, { input: some('stone', 20) }]];
/** Every state a powered window can be in, as the simulation reaches it. */
export const UI_LAB_WORKS = {
  sawmill: { working: () => look(LINE, 'sawmill', 155), 'needs-power': () => look([...without('belt_straight', 'bin', 'hopper'), ...CRUSHERS].map(place => place[0] === 'sawmill' ? ['sawmill', 2, 0, { input: some('wood', 12) }] as Place : place), 'sawmill', 40),
    'no-power': () => look(without('boiler', 'steam_engine'), 'sawmill', 40), 'out-of-wood': () => look(change('hopper', { input: [] }), 'sawmill', 20, { wood: 23 }), full: () => look(without('bin').map(place => place[0] === 'sawmill' ? ['sawmill', 2, 0, { input: some('wood', 8), output: some('plank', 32) }] as Place : place), 'sawmill', 40),
    off: () => look(change('sawmill', { enabled: false, input: some('wood', 8), output: some('plank', 12) }), 'sawmill', 20) },
  engine: { working: () => look(LINE, 'steam_engine', 40), idle: () => look(LINE.slice(0, 2), 'steam_engine', 20) },
  boiler: { working: () => look(LINE, 'boiler', 40, { coal: 12 }), 'out-of-coal': () => look(change('boiler', { fuel: [] }), 'boiler', 20, { coal: 12 }),
    piped: () => look([...WATER.slice(0, 3), ['boiler', 2, 0, { fuel: some('coal', 9) }], ['steam_engine', 3, 0], ['mill', 4, 0, { input: some('wood', 20) }]], 'boiler', 90, { coal: 12 }) },
  crusher: { working: () => look([['boiler', 0, -1, { fuel: some('coal', 20) }], ['steam_engine', 1, -1], ['crusher', 2, 0, { input: some('stone', 20) }]], 'crusher', 45), 'no-power': () => look([['crusher', 2, 0, { input: some('stone', 20) }]], 'crusher', 20) },
  wheel: { turning: () => look(WHEEL, 'waterwheel', 45), idle: () => look(WHEEL.slice(0, 2), 'waterwheel', 10), dry: () => look([['waterwheel', 4, 0]], 'waterwheel', 10) },
  'hand-mill': { ready: () => look([['hand_mill', 0, 0, { input: some('wood', 12), output: some('plank', 9), progress: 8000, making: 'process:saw_planks' }]], 'hand_mill', 0, { wood: 23 }), empty: () => look([['hand_mill', 0, 0]], 'hand_mill', 10, { wood: 23 }), full: () => look([['hand_mill', 0, 0, { input: some('wood', 12), output: some('plank', 32) }]], 'hand_mill', 10, { wood: 23 }) },
  belt: { carrying: () => look(change('belt_straight', { input: some('wood', 1) }), 'belt_straight', 2), empty: () => look([['belt_straight', 1, 0]], 'belt_straight', 10), stuck: () => look([['belt_straight', 1, 0, { input: some('plank', 1) }]], 'belt_straight', 30) },
  shaft: { turning: () => look(WHEEL, 'shaft', 45), still: () => look([['shaft', 1, 0]], 'shaft', 10) },
  bin: { holding: () => bagged(look([['belt_straight', 5, 0], ['bin', 6, 0, { input: [...some('plank', 18), ...some('beam', 4)] }]], 'bin', 10)), empty: () => bagged(look([['bin', 6, 0]], 'bin', 10)), full: () => bagged(look([['bin', 6, 0, { input: [...some('plank', 20), ...some('iron_bar', 12)] }]], 'bin', 10)) },
  hopper: { sending: () => bagged(look(LINE, 'hopper', 40)) },
  windmill: { turning: () => look(TURNED(['windmill', 0, 0], 2, 0), 'windmill', 45), idle: () => look([['windmill', 0, 0]], 'windmill', 10) },
  'horse-walk': { walking: () => look(TURNED(['horse_walk', 1, 0, { fuel: some('carrot', 6) }], 1, 1), 'horse_walk', 45), hungry: () => look(TURNED(['horse_walk', 1, 0], 1, 1), 'horse_walk', 10, { carrot: 22 }) },
  crank: { still: () => look(TURNED(['hand_crank', 0, 0], 1, 0), 'hand_crank', 10), turning: () => look(TURNED(['hand_crank', 0, 0, { burning: { kind: 'hand', left: 600_000 } }], 1, 0), 'hand_crank', 20) },
  gauge: { turning: () => look([storm(0, 0), ['power_gauge', 1, 0], ['mill', 2, 0, { input: some('wood', 20) }]], 'power_gauge', 45), overloaded: () => look([storm(0, 0), ['power_gauge', 1, 0], ['gearbox', 2, 0], ['mill', 2, 1, { input: some('wood', 20) }], ['mill', 3, 0, { input: some('wood', 20) }]], 'power_gauge', 45) },
  millstone: { working: () => look(GRIND, 'millstone', 30), 'no-power': () => look(GRIND.slice(1), 'millstone', 10), 'out-of-wheat': () => look([storm(0, -1), ['millstone', 1, 0]], 'millstone', 10, { wheat: 30 }) },
  packer: { waiting: () => look(GRIND, 'packing_table', 10), working: () => look(GRIND, 'packing_table', 90) },
  spinner: { working: () => look([storm(0, -1), ['spinning_frame', 1, 0, { input: some('fiber', 24) }]], 'spinning_frame', 30), 'no-power': () => look([['spinning_frame', 1, 0, { input: some('wool', 8) }]], 'spinning_frame', 10) },
  loom: { working: () => look([storm(0, -1), ['power_loom', 1, 0, { input: some('string', 12) }]], 'power_loom', 60), 'out-of-string': () => look([storm(0, -1), ['power_loom', 1, 0]], 'power_loom', 10, { string: 9 }) },
  lathe: { working: () => look([storm(0, -1), ['power_lathe', 1, 0, { input: some('wood', 12) }]], 'power_lathe', 60) },
  mixer: { working: () => look([storm(0, -1), ['power_mixer', 1, 0, { input: [...some('beetroot', 6), ...some('salt', 3)] }]], 'power_mixer', 60), 'out-of-salt': () => look([storm(0, -1), ['power_mixer', 1, 0, { input: some('beetroot', 6) }]], 'power_mixer', 10) },
  papermill: { working: () => look([storm(0, -1), ['paper_mill', 1, 0, { input: some('fiber', 12) }]], 'paper_mill', 60) },
  'belt-furnace': { working: () => look([storm(0, -1), ['fed_furnace', 1, 0, { input: some('iron_ore', 8), fuel: some('coal', 4) }]], 'fed_furnace', 60), 'out-of-coal': () => look([storm(0, -1), ['fed_furnace', 1, 0, { input: some('iron_ore', 8) }]], 'fed_furnace', 10) },
  drum: { working: () => look([storm(0, -1), ['drum_tannery', 1, 0, { input: [...some('raw_hide', 8), ...some('tan_liquor', 16)] }]], 'drum_tannery', 60) },
  foundry: { working: () => look([storm(0, -1), ['foundry', 1, 0, { input: [...some('copper_bar', 9), ...some('tin_bar', 3)], fuel: some('coal', 4) }]], 'foundry', 60) },
  kiln: { working: () => look([storm(0, -1), ['tunnel_kiln', 1, 0, { input: some('clay', 12), fuel: some('coal', 4) }]], 'tunnel_kiln', 60) },
  'trip-hammer': { working: () => look([storm(0, -1), ['trip_hammer', 1, 0, { input: some('iron_bar', 12) }]], 'trip_hammer', 60) },
  sorter: { new: () => bagged(look(SORT([], []), 'sorter', 5)), sorting: () => bagged(look(SORT(some('coal', 1), ['coal', 'iron_ore']), 'sorter', 1)), stuck: () => bagged(look([['sorter', 1, 0, { input: some('coal', 1), pick: ['coal'] }]], 'sorter', 30)) },
  pump: { working: () => look(WATER, 'water_pump', 45), 'no-power': () => look(WATER.filter(([kind]) => kind !== 'storm_jar'), 'water_pump', 10) },
  pipe: { flowing: () => look(WATER, 'pipe', 60), empty: () => look([['pipe', 1, 0]], 'pipe', 10) },
  tank: { holding: () => look(WATER.slice(0, 4), 'liquid_tank', 300), empty: () => look([['liquid_tank', 2, 0]], 'liquid_tank', 10), full: () => look([['liquid_tank', 2, 0, { input: some('fruit_juice', 80) }]], 'liquid_tank', 10) },
  filler: { working: () => look(WATER, 'barrel_filler', 420), 'no-water': () => look([storm(4, -1), ['barrel_filler', 5, 0, { input: some('barrel', 4) }]], 'barrel_filler', 10) },
} as const satisfies Record<string, Record<string, () => UiPoweredMachineFacts>>;
/** How the ones without a drawing of their own stand in the world. */
export const UI_LAB_LOOKS: Readonly<Record<string, Omit<UiMachineWorldPicture, 'asset'> & { readonly asset: string }>> = {
  crusher: { asset: 'automation_crusher', animation: 'run' }, wheel: { asset: 'automation_waterwheel_east', animation: 'run_east' }, 'hand-mill': { asset: 'automation_hand_mill', animation: 'run_east' }, belt: { asset: 'automation_belt_straight', animation: 'run_east', run: 'level' },
  shaft: { asset: 'automation_shaft', animation: 'run_east', run: 'level' }, bin: { asset: 'automation_bin', animation: 'idle_east' }, hopper: { asset: 'automation_hopper', animation: 'run_east' },
  windmill: { asset: 'automation_wind_mill', animation: 'run' }, 'horse-walk': { asset: 'automation_horse_walk', animation: 'run' }, crank: { asset: 'automation_hand_crank', animation: 'run_east' }, gauge: { asset: 'automation_power_gauge', animation: 'run_east' }, millstone: { asset: 'automation_millstone', animation: 'run' },
  packer: { asset: 'automation_packing_table', animation: 'run' }, spinner: { asset: 'automation_spinning_frame', animation: 'run' }, loom: { asset: 'automation_power_loom', animation: 'run' }, lathe: { asset: 'automation_power_lathe', animation: 'run' }, mixer: { asset: 'automation_power_mixer', animation: 'run' }, papermill: { asset: 'automation_paper_mill', animation: 'run' }, 'belt-furnace': { asset: 'automation_fed_furnace', animation: 'run' }, drum: { asset: 'automation_drum_tannery', animation: 'run' }, foundry: { asset: 'automation_foundry', animation: 'run' }, kiln: { asset: 'automation_tunnel_kiln', animation: 'run' }, 'trip-hammer': { asset: 'automation_trip_hammer', animation: 'run' }, sorter: { asset: 'automation_sorter', animation: 'run_east' }, pump: { asset: 'automation_water_pump', animation: 'run_east' }, pipe: { asset: 'automation_pipe', animation: 'm10', run: 'level' }, tank: { asset: 'automation_liquid_tank', animation: 'idle' }, filler: { asset: 'automation_barrel_filler', animation: 'run' }, freight: { asset: 'rail_freight_car', animation: 'loaded_e' },
};
