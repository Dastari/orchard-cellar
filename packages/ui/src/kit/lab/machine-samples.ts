// The machine windows in every state they can be in, for the design sheets and the lab. The stations worked by hand run
// through the same code as in the game (`uiStationModel`); the powered machines are plain data, the game has none yet.
import { bootstrapContentDefinitions, fuelBurnTicks, itemDefinition, type ContainerSnapshot, type FrameContentDefinition, type ItemStack, type ProcessContentDefinition, type StationFireStatus, type StationFireView, type TimingProjection } from '@orchard/sim';
import { HOTBAR_SLOT_COUNT } from '@orchard/sim/inventory-layout';
import { uiFlex } from '../components/layout.js';
import { uiSlot } from '../components/inventory.js';
import { UiInventoryFilter } from '../components/inventory-panel.js';
import { uiButton } from '../components/button.js';
import { uiContentFrame, type UiContentFrameOptions } from '../components/content-frame.js';
import { uiCraftingFrame, type UiCraftingFrameElement } from '../components/crafting-frame.js';
import type { UiStationFrameElement } from '../components/machine/station-frame.js';
import { UiInventoryController, UiInventoryInteractionModel } from '../runtime/inventory.js';
import { uiMachineBackpack } from '../components/machine/backpack.js';
import type { UiMachineArrangement } from '../components/machine/layout.js';
import type { UiMachineModel } from '../components/machine/model.js';
import { uiStationModel, type UiStationFacts, type UiStationKind } from '../components/machine/stations.js';
import { uiMachineWindow } from '../components/machine/window.js';
import type { UiElement } from '../runtime/element.js';
import { UiElement as Element } from '../runtime/element.js';
import { uiLabItemArtwork } from './inventory-mock.js';
import type { UiLabMocks } from './registry.js';

const stack = (itemKind: string, quantity: number): ItemStack => ({ itemKind, quantity });
const BAG: readonly ItemStack[] = [stack('iron_ore', 14), stack('copper_ore', 9), stack('coal', 12), stack('wood', 23), stack('plank', 8), stack('copper_bar', 21), stack('tin_bar', 6), stack('raw_fish', 6), stack('raw_beef', 3), stack('grape', 17), stack('apple', 9), stack('must', 4), stack('carrot', 22), stack('beetroot', 5), stack('stick', 9), stack('iron_bar', 5), stack('rope', 3)];
const BELT: readonly (ItemStack | null)[] = [stack('pickaxe', 1), stack('axe', 1), null, stack('lantern', 1), null, stack('torch', 8)];
export const UI_LAB_MACHINE_ITEMS = [...new Set([...BAG.map(s => s.itemKind), 'cooked_fish', 'cooked_beef', 'pomace', 'bottles', 'iron_pickaxe', 'pickaxe', 'axe', 'lantern', 'torch', 'bronze_bar', 'copper_bar', 'preserved_carrot'])];
const carried = (kind: string) => BAG.reduce((sum, s) => sum + (s.itemKind === kind ? s.quantity : 0), 0);
const name = (kind: string) => itemDefinition(kind)?.displayName ?? kind;
const recipe = (id: string, input: string, count: number, outputs: readonly string[], ticksPerUnit: number, fuel = false) => ({ id: `process:${id}`, kind: 'process', input: { item: `item:${input}`, count }, outputs: outputs.map(item => ({ item: `item:${item}`, count: 1 })), ticksPerUnit,
  ...(fuel ? { fuelPolicy: { acceptedItems: ['item:coal', 'item:wood', 'item:plank'] } } : {}) }) as unknown as ProcessContentDefinition;
const SMELT = [recipe('smelt_iron_ore', 'iron_ore', 1, ['iron_bar'], 6000, true), recipe('smelt_copper_ore', 'copper_ore', 1, ['copper_bar'], 6000, true)];
const COOK = [recipe('cook_fish', 'raw_fish', 1, ['cooked_fish'], 800, true), recipe('cook_beef', 'raw_beef', 1, ['cooked_beef'], 1000, true)];
const PRESS = ['grape', 'apple'].map(kind => recipe(`press_${kind}`, kind, 1, ['must', 'pomace'], 6000)), AGE = [recipe('ferment_must', 'must', 3, ['bottles'], 36000)], CURE = ['carrot', 'beetroot'].map(kind => recipe(`preserve_${kind}`, kind, 1, [`preserved_${kind}`], 36000));

interface FireSample { readonly status: StationFireStatus; readonly raw?: number; readonly out?: number; readonly fuel?: number; readonly left?: number; readonly done?: number }
function fire(kind: 'furnace' | 'campfire', from: ProcessContentDefinition, fuelKind: string, s: FireSample): StationFireView {
  const input = from.input.item.slice(5), output = from.outputs[0]!.item.slice(5), raw = s.raw ?? 0, fuel = s.fuel ?? 0, left = s.left ?? 0, unit = from.ticksPerUnit, done = (s.done ?? 0) * unit, each = fuelBurnTicks(fuelKind), units = Math.min(raw, Math.floor((left + fuel * each + done) / unit)), working = s.status === 'working';
  return { stationId: 1n, kind, atTick: 0n, status: s.status, recipe: raw ? { id: from.id, inputKind: input, inputCount: 1, outputKind: output, outputCount: 1, unitTicks: unit } : null,
    work: { doneTicks: done, startTick: working ? 0n : null, endTick: working ? 1n : null, stopTick: null, unitsPossible: units }, burning: left ? { itemKind: fuelKind, totalTicks: each, leftTicks: left, endTick: working ? 1n : null } : null,
    fuel: fuel ? stack(fuelKind, fuel) : null, fuelForUnits: raw ? Math.floor((left + fuel * each + done) / unit) : 0, input: raw ? stack(input, raw) : null, output: s.out ? stack(output, s.out) : null, slots: kind === 'furnace' ? { input: 0, fuel: 1, output: 2 } : { input: 0, fuel: 2, output: 1 } };
}
export interface UiMachineSample { readonly model: UiMachineModel; readonly stacks: Readonly<Record<string, ItemStack | null>>; readonly result?: ItemStack; /** What a station's live frame reads. */ readonly facts?: UiStationFacts }
function station(kind: UiStationKind, title: string, slots: readonly (ItemStack | null)[], more: Partial<UiStationFacts>): UiMachineSample {
  const facts: UiStationFacts = { kind, id: `machine.${kind}`, title, inputs: [0], outputs: [1], stack: index => slots[index] ?? null, carried, name, most: kind => itemDefinition(kind)?.maxStack, processes: [], ...more };
  const stacks: Record<string, ItemStack | null> = {}; slots.forEach((s, index) => { stacks[`entity:${index}`] = s; }); for (let index = 0; index < 9; index++) stacks[`crafting:${index}`] = facts.benchStack?.(index) ?? null;
  return { model: uiStationModel(facts), facts, stacks, ...(facts.bench?.output ? { result: facts.bench.output } : {}) };
}
const furnace = (s: FireSample) => { const view = fire('furnace', SMELT[0]!, 'coal', s); return station('furnace', 'Furnace', [view.input, view.fuel, view.output], { fuel: 1, outputs: [2], processes: SMELT, fire: view }); };
const camp = (kind: 'campfire' | 'cooking_fire', s: FireSample) => { const view = fire('campfire', COOK[kind === 'campfire' ? 0 : 1]!, 'wood', s); return station(kind, kind === 'campfire' ? 'Campfire' : 'Cooking Fire', [view.input, view.output, view.fuel], { fuel: 2, processes: COOK, fire: view }); };
const time = (status: TimingProjection['status'], progress = 0, seconds: number | null = null, reason: string | null = null): TimingProjection => ({ status, reason, stage: null, progress, remainingActiveTicks: seconds === null ? null : BigInt(seconds * 20), nextTransitionTick: null, confidence: 'exact' });
const press = (fruit: number, must: number, pomace: number, timing: TimingProjection) => station('press', 'Fruit Press', [fruit ? stack('grape', fruit) : null, must ? stack('must', must) : null, pomace ? stack('pomace', pomace) : null], { outputs: [1, 2], processes: PRESS, timing });
const cask = (must: number, bottles: number, timing: TimingProjection) => station('cask', 'Fermentation Cask', [must ? stack('must', must) : null, bottles ? stack('bottles', bottles) : null], { processes: AGE, timing });
const barrel = (slots: readonly (ItemStack | null)[], timing: TimingProjection, sealed = false) => station('barrel', 'Preserving Barrel', Array.from({ length: 8 }, (_, k) => slots[k] ?? null), { inputs: [0, 1, 2, 3, 4, 5, 6, 7], outputs: [], processes: CURE, timing, sealed });
const PICK = ['iron_bar', 'iron_bar', 'iron_bar', null, 'stick', null, null, 'stick', null], pickaxe = stack('iron_pickaxe', 1), RECIPES = Array.from({ length: 24 }, (_, k) => ({ id: k ? `r${k}` : 'pick', label: k ? `Recipe ${k}` : 'Iron pickaxe', output: pickaxe, status: k < 7 ? 'ready' as const : 'missing' as const }));
const bench = (laid: boolean, chosen: boolean, requirement?: string) => station('workbench', 'Workbench', [], { inputs: [], outputs: [], benchStack: index => laid && PICK[index] ? stack(PICK[index]!, 1) : null,
  bench: { recipes: RECIPES, selected: chosen ? 'pick' : null, pattern: chosen ? PICK : [], output: laid ? pickaxe : null, ...(requirement ? { requirement } : {}) } });
const swap = (sample: UiMachineSample, change: Partial<UiMachineModel>): UiMachineSample => ({ ...sample, model: { ...sample.model, ...change } });
const WORK: FireSample = { status: 'working', raw: 6, out: 4, fuel: 3, left: 8200, done: .6 };

const card = (title: string, icon: 'turn' | 'flame' | undefined, parts: UiMachineModel['cards'][number]['parts'], rim?: 'trouble', weight?: number): UiMachineModel['cards'][number] => ({ title, ...(icon ? { icon } : {}), parts, ...(rim ? { rim } : {}), ...(weight ? { weight } : {}) });
const sawmill = (o: Partial<UiMachineModel> = {}): UiMachineSample => ({ stacks: {}, model: { id: 'machine.sawmill', title: 'Powered Sawmill', frame: 'workshop', size: 'belts',
  made: { itemKind: 'plank', name: 'Plank', rate: 'Makes 6 every 6 s from 1 wood', action: { id: 'change', label: 'Change', icon: 'swap' } }, status: { state: 'working', title: 'Sawing 6 planks', text: 'The next log goes in by itself.', progress: 4 / 6, time: '2 s' },
  inputs: [{ itemKind: 'wood', name: 'Wood', words: 'from Log bin', have: 8, need: 1, link: 'belt', linkState: 'run' }], outputs: [{ itemKind: 'plank', name: 'Plank', words: '40 of 64 stored', fill: 40 / 64, link: 'belt', linkState: 'run' }], goesTo: [{ words: 'to Powered Mixer' }], freeIn: 'Room for 1 more belt', freeOut: 'Room for 1 more belt',
  hero: { art: 'sawmill', state: 'run', room: 'shop', lit: true }, caption: 'Saws logs into planks', cards: [card('Supplies', undefined, [{ kind: 'supply', icon: 'turn', name: 'Turning power', value: '8 of 8', share: 1, bar: 'power', note: 'The engine gives 24, others use 12.' }]), card('Production', undefined, [{ kind: 'pair', name: 'At full speed', value: '60 a min' }, { kind: 'pair', name: 'Last minute', value: '60', tone: 'good' }, { kind: 'chart', values: Array(10).fill(6) }])],
  controls: { left: [{ id: 'off', label: 'Turn off', icon: 'lever' }], right: [{ id: 'take', label: 'Take 40', icon: 'collect' }] }, running: true, ...o } });
const engine = (): UiMachineSample => ({ stacks: { fuel: stack('coal', 34) }, model: { id: 'machine.engine', title: 'Steam Engine', frame: 'workshop', size: 'belts', made: { icon: 'turn', name: 'Turning power', rate: 'Gives up to 24' }, status: { state: 'working', title: 'Under full steam', text: '4 left over, enough for 2 more loaders.', progress: 20 / 24, time: '20 of 24' },
  inputs: [{ icon: 'drop', name: 'Water', words: 'from Water Pump', link: 'pipe', linkState: 'run' }, { itemKind: 'coal', name: 'Coal', words: 'from Coal bin', have: 34, need: 1, link: 'belt', linkState: 'run' }], outputs: [{ icon: 'turn', name: 'Turning power', words: '20 of 24 in use', fill: 20 / 24, fillBar: 'power', link: 'shaft', linkState: 'run' }], goesTo: [{ words: 'Foundry 10' }, { words: 'Sawmill 8' }, { words: 'Loader 2' }],
  hero: { art: 'steam_engine', state: 'run', room: 'shop', lit: true }, caption: 'Fire and water turn the wheel', cards: [card('Supplies', 'flame', [{ kind: 'fuel', slot: 'fuel', itemKind: 'coal', count: 34, head: 'Burns 25 s more', line: 'Enough for 23 min', left: 25 / 40, state: 'burn', enough: true }, { kind: 'supply', icon: 'drop', name: 'Water', value: '30 of 40', share: .75, bar: 'water', note: 'Lasts 5 min' }], undefined, 2.4), card('Power in use', undefined, [{ kind: 'pair', name: 'At full steam', value: '24' }, { kind: 'pair', name: 'Now', value: '20' }, { kind: 'chart', values: [20, 20, 12, 12, 12, 20, 20, 20, 20, 20], max: 24, bar: 'power' }])],
  controls: { left: [{ id: 'off', label: 'Turn off', icon: 'lever' }], right: [{ id: 'fuel', label: 'Add coal', icon: 'load' }] }, running: true } });

/** Every state, by machine. The first one of each is the machine at work. */
export const UI_MACHINE_SAMPLES = {
  furnace: { working: () => furnace(WORK), 'out-of-ore': () => furnace({ status: 'embers', out: 0, fuel: 3, left: 6000 }), 'out-of-fuel': () => furnace({ status: 'no_fuel', raw: 6, out: 4, done: .4 }), full: () => furnace({ status: 'output_full', raw: 6, out: 99, fuel: 3, left: 6000 }), ready: () => furnace({ status: 'embers', out: 5, fuel: 1, left: 3000 }), unlit: () => furnace({ status: 'needs_input' }),
    waiting: () => { const s = furnace({ status: 'embers', fuel: 3, left: 6000 }); return swap(s, { status: { state: 'waiting', title: 'Putting in 14 iron ore', text: 'One moment.' } }); }, refused: () => swap(furnace({ status: 'embers', fuel: 3, left: 6000 }), { status: { state: 'refused', title: 'The ore did not go in', text: 'You are too far from the furnace. Step closer.', action: { id: 'ok', label: 'OK' } } }), locked: () => { const s = furnace({ status: 'embers', raw: 0, out: 4, fuel: 3, left: 6000 }); return swap(s, { hero: { ...s.model.hero, lit: false }, status: { state: 'locked', title: 'This is Isolde’s furnace', text: 'Ask them to let you use it.' } }); } },
  campfire: { cooking: () => camp('campfire', { status: 'working', raw: 5, out: 2, fuel: 1, left: 2600, done: .6 }), empty: () => camp('campfire', { status: 'embers', fuel: 1, left: 2600 }), 'out-of-wood': () => camp('campfire', { status: 'no_fuel', raw: 5, out: 2, done: .6 }), full: () => camp('campfire', { status: 'output_full', raw: 5, out: 32, fuel: 1, left: 2600 }), 'put-out': () => camp('campfire', { status: 'unlit', raw: 5, out: 2, fuel: 1, left: 2600 }) },
  'cooking-fire': { working: () => camp('cooking_fire', { status: 'working', raw: 4, out: 3, fuel: 2, left: 2600, done: .6 }), 'out-of-wood': () => camp('cooking_fire', { status: 'no_fuel', raw: 4, out: 3, done: .6 }) },
  press: { working: () => press(8, 6, 6, time('running', .6, 120)), empty: () => press(0, 0, 0, time('idle', 0, null, 'needs-input')), ready: () => press(0, 14, 14, time('idle', 0, null, 'needs-input')), full: () => press(5, 35, 99, time('blocked', 0, null, 'output-full')) },
  cask: { working: () => cask(5, 2, time('running', 2 / 3, 600)), empty: () => cask(0, 0, time('idle', 0, null, 'needs-input')), ready: () => cask(0, 3, time('idle', 0, null, 'needs-input')), short: () => cask(2, 0, time('idle', 0, null, 'needs-input')) },
  barrel: { curing: () => barrel([stack('carrot', 16)], time('running', .5, 900), true), empty: () => barrel([], time('idle', 0, null, 'unsealed')), fill: () => barrel([stack('carrot', 16)], time('idle', 0, null, 'unsealed')), mixed: () => barrel([stack('carrot', 12), stack('beetroot', 3)], time('idle', 0, null, 'unsealed')) },
  workbench: { ready: () => bench(true, true), empty: () => bench(false, false), planned: () => bench(false, true), locked: () => bench(true, true, 'REQUIRES MINING 3') },
  sawmill: { working: () => sawmill(), 'needs-power': () => sawmill({ hero: { art: 'sawmill', state: 'blocked', room: 'shop', lit: true }, status: { state: 'trouble', icon: 'turn', title: 'Not enough turning power', text: 'It needs 8 and gets 5. Turn something else off.', progress: 2 / 6, action: { id: 'users', label: 'Who uses it', icon: 'list' } }, inputs: [{ itemKind: 'wood', name: 'Wood', words: 'from Log bin', have: 8, need: 1, link: 'belt', linkState: 'stopped' }],
    cards: [card('Supplies', undefined, [{ kind: 'supply', icon: 'turn', name: 'Turning power', value: '5 of 8', share: 5 / 8, bar: 'power', short: true, note: 'The engine gives 24, others use 19.' }], 'trouble'), card('Production', undefined, [{ kind: 'pair', name: 'At full speed', value: '60 a min' }, { kind: 'pair', name: 'Last minute', value: '12', tone: 'good' }, { kind: 'chart', values: [6, 6, 0, 0, 0, 0, 0, 0, 0, 0] }])], running: false }) },
  engine: { working: engine },
} as const satisfies Record<string, Record<string, () => UiMachineSample>>;
export type UiMachineSampleId = keyof typeof UI_MACHINE_SAMPLES;
export function uiMachineSample(machine: string, state?: string): UiMachineSample {
  const all = UI_MACHINE_SAMPLES[machine as UiMachineSampleId] as Readonly<Record<string, () => UiMachineSample>>; return (all[state ?? ''] ?? Object.values(all)[0]!)();
}

const animation = (item: ItemStack) => itemDefinition(item.itemKind)?.iconAnimation ?? 'idle';
/** One sample as the game shows it: the machine and, where there is room, the backpack beside it. */
export function uiLabMachine(mocks: UiLabMocks, sample: UiMachineSample, options: { readonly arrangement?: UiMachineArrangement; readonly room?: { readonly width?: number; readonly height?: number }; readonly bag?: boolean } = {}): UiElement {
  const artwork = uiLabItemArtwork(mocks, UI_LAB_MACHINE_ITEMS);
  const model = sample.model, ghosts = new Map([...model.inputs, ...model.outputs, ...model.cards.flatMap(c => c.parts.flatMap(p => p.kind === 'fuel' ? [p] : []))].flatMap(g => g.slot && g.itemKind ? [[g.slot, stack(g.itemKind, 1)] as const] : []));
  const machine = uiMachineWindow({ model, artwork, iconAnimation: animation, onClose: () => {}, onAction: id => mocks.activate(id),
    slot: key => /^(made$|bag:|inputs:|outputs:)/u.test(key) ? undefined : uiSlot({ label: key === 'result' ? 'Craft result' : key, stack: key === 'result' ? sample.result ?? null : sample.stacks[key] ?? null, ghost: () => ghosts.get(key) ?? null, artwork, iconAnimation: animation, onPress: () => {} }) });
  machine.arrange(options.arrangement ?? model.size ?? 'full', options.room);
  if (!options.bag) return machine;
  const usable = new Set([...model.inputs.map(g => g.itemKind), ...model.cards.flatMap(c => c.parts.flatMap(p => p.kind === 'fuel' ? ['coal', 'wood', 'plank'] : p.kind === 'need' ? [p.itemKind] : []))]);
  return uiFlex({ direction: 'row', gap: 8, align: 'start', shrink: 0 }, [machine, uiMachineBackpack({ id: 'machine.backpack', usable: item => usable.has(item.itemKind), hint: () => 'Shift-click puts a stack in.', used: () => ({ count: BAG.length, capacity: 20 }),
    backpack: { id: 'machine.bag', container: 'backpack', count: 20, stack: index => BAG[index] ?? null, artwork, iconAnimation: animation, onSort: () => {} }, belt: { container: 'hotbar', count: HOTBAR_SLOT_COUNT, stack: index => BELT[index] ?? null, artwork, iconAnimation: animation, selected: () => 0 } })]);
}
/** Several windows on one sheet. */
export function uiLabMachineSheet(mocks: UiLabMocks, list: readonly (readonly [machine: string, state?: string])[], arrangement?: UiMachineArrangement, room?: { readonly width?: number; readonly height?: number }): UiElement {
  return new Element({ style: { display: 'flex', direction: 'row', wrap: true, gap: 12, align: 'start', justify: 'center', padding: 8, width: 'grow', height: 'grow' }, children: list.map(([machine, state]) => uiLabMachine(mocks, swap(uiMachineSample(machine, state), { id: `machine.${machine}.${state ?? 'first'}` }), { ...(arrangement ? { arrangement } : {}), ...(room ? { room } : {}) })) });
}

const definitions = bootstrapContentDefinitions(), byKind = <T extends string>(kind: T) => new Map(definitions.filter(d => d.kind === kind).map(d => [d.id, d]));
const REGISTRY = { items: byKind('item'), processes: byKind('process'), objects: byKind('object'), spaces: byKind('space') } as unknown as UiContentFrameOptions['registry'];
const FRAMES: Partial<Record<UiStationKind, string>> = { furnace: 'furnace', campfire: 'cooking', cooking_fire: 'cooking', press: 'press', cask: 'fermentation', barrel: 'barrel', workbench: 'crafting' };
/** The same sample through the window the game opens: the authored frame, live slots and a real inventory. */
export function uiLabStation(mocks: UiLabMocks, sample: UiMachineSample, room: { readonly width: number; readonly height: number; readonly touch: boolean }, open?: 'bag' | 'book'): UiElement {
  const facts = sample.facts!, artwork = uiLabItemArtwork(mocks, UI_LAB_MACHINE_ITEMS), definition = definitions.find((d): d is FrameContentDefinition => d.id === `frame:${FRAMES[facts.kind]}`)!;
  const slots = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => sample.stacks[`${prefix}:${index}`] ?? null);
  const containers: Record<string, ContainerSnapshot> = { backpack: { id: 'backpack', capacity: 20, slots: BAG }, hotbar: { id: 'hotbar', capacity: HOTBAR_SLOT_COUNT, slots: BELT }, placeable: { id: 'placeable', capacity: 8, slots: slots('entity', 8) }, crafting: { id: 'crafting', capacity: 10, slots: slots('crafting', 9) } };
  const controller = new UiInventoryController(new UiInventoryInteractionModel(containers, null, { backpack: ['placeable'], placeable: ['backpack'], hotbar: ['backpack'], crafting: ['backpack'] }), result => mocks.activate(result.status));
  const modes = room.touch ? uiFlex({ direction: 'row', gap: 4, shrink: 0 }, ['Stack', 'Split', 'Move'].map((label, index) => uiButton({ label, size: 'sm', tone: index ? 'muted' : 'warning', onPress: () => {} }))) : undefined;
  const options: UiContentFrameOptions = { definition, aliases: { entity: 'placeable', backpack: 'backpack', hotbar: 'hotbar', crafting: 'crafting' }, registry: REGISTRY, capacities: { backpack: 20, ...(facts.kind === 'barrel' ? { entity: 8 } : {}) }, controller, artwork, iconAnimation: animation,
    state: { sealed: facts.sealed === true }, ...(facts.timing ? { timing: facts.timing } : {}), station: () => ({ fire: facts.fire ?? null, object: facts.kind }), hotbarSelected: () => 0, ...(modes ? { slotActions: modes } : {}),
    inventoryControls: { backpack: { showFilter: true, filterModel: new UiInventoryFilter(), sortEnabled: () => true, onSort: () => {}, itemLabel: item => name(item.itemKind), capacity: () => 20 } }, onInvoke: id => mocks.activate(id), onClose: () => {}, bagOpen: open === 'bag' };
  const frame = facts.bench ? uiCraftingFrame({ ...options, crafting: facts.bench, onRecipe: () => {}, onRecipeFilter: () => {}, onCraft: () => {}, bookOpen: open === 'book' }) : uiContentFrame(options);
  (frame as UiStationFrameElement).setStationViewport(room.width, room.height, room.touch); if (facts.bench) (frame as UiCraftingFrameElement).setCraftingViewport(room.width, room.height, room.touch);
  return frame;
}
