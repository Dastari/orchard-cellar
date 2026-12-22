// The machine windows in every state they can be in, for the design sheets and the lab. The stations worked by hand run
// through the same code as in the game (`uiStationModel`); the powered machines come from a small workshop
// that the simulation runs (`machine-works.ts`).
import { bootstrapContentDefinitions, fuelBurnTicks, itemDefinition, stationFireView, type ContainerSnapshot, type FrameContentDefinition, type ItemStack, type ProcessContentDefinition, type StationFireStatus, type StationFireView, type TimingProjection } from '@orchard/sim';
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
import type { UiMachineArrangement, UiMachineRoom } from '../components/machine/layout.js';
import type { UiMachineModel } from '../components/machine/model.js';
import { uiStationModel, type UiStationFacts, type UiStationKind } from '../components/machine/stations.js';
import { uiPoweredMachineModel, type UiPoweredMachineFacts } from '../components/machine/powered.js';
import { uiMachineWindow } from '../components/machine/window.js';
import { uiFreightModel, uiMachineHold, type UiFreightFacts } from '../components/machine/carriers.js';
import { UI_LAB_BAG, UI_LAB_LOOKS, UI_LAB_WORKS } from './machine-works.js';
import type { UiElement } from '../runtime/element.js';
import { UiElement as Element } from '../runtime/element.js';
import { uiLabItemArtwork } from './inventory-mock.js';
import type { UiLabMocks } from './registry.js';

const stack = (itemKind: string, quantity: number): ItemStack => ({ itemKind, quantity });
const BAG = UI_LAB_BAG;
const BELT: readonly (ItemStack | null)[] = [stack('pickaxe', 1), stack('axe', 1), null, stack('lantern', 1), null, stack('torch', 8)];
export const UI_LAB_MACHINE_ITEMS = [...new Set([...BAG.map(s => s.itemKind), 'cooked_fish', 'cooked_beef', 'pomace', 'bottles', 'iron_pickaxe', 'pickaxe', 'axe', 'lantern', 'torch', 'bronze_bar', 'copper_bar', 'preserved_carrot', 'beam', 'stone', 'sand'])];
export const UI_LAB_MACHINE_LOOKS = [...new Set(Object.values(UI_LAB_LOOKS).map(({ asset }) => asset))];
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
export interface UiMachineSample { readonly model: UiMachineModel; readonly stacks: Readonly<Record<string, ItemStack | null>>; readonly result?: ItemStack; /** What a station's live frame reads. */ readonly facts?: UiStationFacts;
  /** How it stands in the world, by its name in `UI_LAB_LOOKS`. */ readonly look?: string; /** Goods go in from the backpack. */ readonly bagged?: boolean }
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

/** The powered machines, from the same simulation the game runs. */
const held = (list: readonly ItemStack[]) => Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`hold:${index}`, list[index] ?? null]));
const powered = (facts: UiPoweredMachineFacts, look?: string): UiMachineSample => ({ stacks: { fuel: facts.view.fuel?.stock[0] ? stack(facts.view.fuel.stock[0].kind, facts.view.fuel.stock[0].count) : null, ...held(uiMachineHold(facts.view)) }, model: uiPoweredMachineModel(facts), ...(look ? { look } : {}), bagged: facts.bag !== undefined });
const states = <K extends string>(samples: Readonly<Record<K, () => UiPoweredMachineFacts>>, look?: string) => Object.fromEntries(Object.entries<() => UiPoweredMachineFacts>(samples).map(([state, facts]) => [state, () => powered(facts(), look)])) as Record<K, () => UiMachineSample>;
const freight = (cargo: readonly ItemStack[], more: Partial<UiFreightFacts> = {}): UiMachineSample => ({ stacks: held(cargo), look: 'freight', bagged: true, model: uiFreightModel({ id: '1', cargo, places: 8, most: () => 99, name, standing: true, near: true, bag: BAG, takes: () => true,
  beside: [{ id: 1, name: 'Loader', flow: 'load', stack: stack('plank', 24) }, { id: 2, name: 'Bin', flow: 'unload', stack: cargo[0] ?? null }], ...more }) });

/** The crucible with its own rows and the fire the game works out for them. */
const pour = (copper: number, tin: number, bars: number, coal: number, options: { readonly burn?: number; readonly done?: number } = {}): UiMachineSample => {
  const processes = bootstrapContentDefinitions().filter((d): d is ProcessContentDefinition => d.kind === 'process' && d.stationTag === 'station.crucible'), held = (kind: string, quantity: number) => quantity ? stack(kind, quantity) : null;
  const slots = [held('copper_bar', copper), held('coal', coal), held('bronze_bar', bars), held('tin_bar', tin)], burn = options.burn ?? 0;
  const view = stationFireView({ kind: 'furnace', definitions: processes, inputSlot: 0, moreInputSlots: [3], fuelSlot: 1, outputSlots: [2], maxStackForItem: kind => itemDefinition(kind)?.maxStack ?? null }, 1n,
    { slots, startTick: undefined, lit: true, fire: { burningKind: burn ? 'coal' : null, burnTicksLeft: burn, workKind: options.done === undefined ? null : 'copper_bar', workTicks: options.done ?? 0, working: false, anchorTick: 0n } }, 0n);
  return station('crucible', 'Crucible', slots, { inputs: [0, 3], fuel: 1, outputs: [2], processes, fire: view });
};
/** Every state, by machine. The first one of each is the machine at work. */
export const UI_MACHINE_SAMPLES = {
  furnace: { working: () => furnace(WORK), 'out-of-ore': () => furnace({ status: 'embers', out: 0, fuel: 3, left: 6000 }), 'out-of-fuel': () => furnace({ status: 'no_fuel', raw: 6, out: 4, done: .4 }), full: () => furnace({ status: 'output_full', raw: 6, out: 99, fuel: 3, left: 6000 }), ready: () => furnace({ status: 'embers', out: 5, fuel: 1, left: 3000 }), unlit: () => furnace({ status: 'needs_input' }),
    waiting: () => { const s = furnace({ status: 'embers', fuel: 3, left: 6000 }); return swap(s, { status: { state: 'waiting', title: 'Putting in 14 iron ore', text: 'One moment.' } }); }, refused: () => swap(furnace({ status: 'embers', fuel: 3, left: 6000 }), { status: { state: 'refused', title: 'The ore did not go in', text: 'You are too far from the furnace. Step closer.', action: { id: 'ok', label: 'OK' } } }), locked: () => { const s = furnace({ status: 'embers', raw: 0, out: 4, fuel: 3, left: 6000 }); return swap(s, { hero: { ...s.model.hero, lit: false }, status: { state: 'locked', title: 'This is Isolde’s furnace', text: 'Ask them to let you use it.' } }); } },
  crucible: { working: () => pour(9, 4, 8, 5, { burn: 5000, done: 700 }), empty: () => pour(0, 0, 0, 3), 'no-tin': () => pour(12, 0, 4, 3), 'out-of-fuel': () => pour(6, 2, 4, 0, { done: 500 }), full: () => pour(6, 2, 99, 2, { burn: 5000 }), ready: () => pour(0, 0, 8, 1, { burn: 2000 }) },
  campfire: { cooking: () => camp('campfire', { status: 'working', raw: 5, out: 2, fuel: 1, left: 2600, done: .6 }), empty: () => camp('campfire', { status: 'embers', fuel: 1, left: 2600 }), 'out-of-wood': () => camp('campfire', { status: 'no_fuel', raw: 5, out: 2, done: .6 }), full: () => camp('campfire', { status: 'output_full', raw: 5, out: 32, fuel: 1, left: 2600 }), 'put-out': () => camp('campfire', { status: 'unlit', raw: 5, out: 2, fuel: 1, left: 2600 }) },
  'cooking-fire': { working: () => camp('cooking_fire', { status: 'working', raw: 4, out: 3, fuel: 2, left: 2600, done: .6 }), 'out-of-wood': () => camp('cooking_fire', { status: 'no_fuel', raw: 4, out: 3, done: .6 }) },
  press: { working: () => press(8, 6, 6, time('running', .6, 120)), empty: () => press(0, 0, 0, time('idle', 0, null, 'needs-input')), ready: () => press(0, 14, 14, time('idle', 0, null, 'needs-input')), full: () => press(5, 35, 99, time('blocked', 0, null, 'output-full')) },
  cask: { working: () => cask(5, 2, time('running', 2 / 3, 600)), empty: () => cask(0, 0, time('idle', 0, null, 'needs-input')), ready: () => cask(0, 3, time('idle', 0, null, 'needs-input')), short: () => cask(2, 0, time('idle', 0, null, 'needs-input')) },
  barrel: { curing: () => barrel([stack('carrot', 16)], time('running', .5, 900), true), empty: () => barrel([], time('idle', 0, null, 'unsealed')), fill: () => barrel([stack('carrot', 16)], time('idle', 0, null, 'unsealed')), mixed: () => barrel([stack('carrot', 12), stack('beetroot', 3)], time('idle', 0, null, 'unsealed')) },
  workbench: { ready: () => bench(true, true), empty: () => bench(false, false), planned: () => bench(false, true), locked: () => bench(true, true, 'REQUIRES MINING 3') },
  sawmill: states(UI_LAB_WORKS.sawmill), engine: states(UI_LAB_WORKS.engine), boiler: states(UI_LAB_WORKS.boiler),
  crusher: states(UI_LAB_WORKS.crusher, 'crusher'), wheel: states(UI_LAB_WORKS.wheel, 'wheel'), 'hand-mill': states(UI_LAB_WORKS['hand-mill'], 'hand-mill'), belt: states(UI_LAB_WORKS.belt, 'belt'), shaft: states(UI_LAB_WORKS.shaft, 'shaft'), bin: states(UI_LAB_WORKS.bin, 'bin'), hopper: states(UI_LAB_WORKS.hopper, 'hopper'),
  freight: { loaded: () => freight([stack('plank', 48), stack('iron_bar', 12), stack('coal', 30)]), empty: () => freight([], { beside: [] }), moving: () => freight([stack('plank', 48)], { standing: false, beside: [] }) },
  tools: { sawmill: () => powered({ ...UI_LAB_WORKS.sawmill.working(), tools: true, boost: 'ready', staff: { label: 'Hire staff', line: 'Nobody works here yet.' } }), visitor: () => powered({ ...UI_LAB_WORKS.sawmill['out-of-wood'](), may: () => false, note: 'What you put in stays in this workshop.' }) },
} as const satisfies Record<string, Record<string, () => UiMachineSample>>;
export type UiMachineSampleId = keyof typeof UI_MACHINE_SAMPLES;
export function uiMachineSample(machine: string, state?: string): UiMachineSample {
  const all = UI_MACHINE_SAMPLES[machine as UiMachineSampleId] as Readonly<Record<string, () => UiMachineSample>>; return (all[state ?? ''] ?? Object.values(all)[0]!)();
}

const animation = (item: ItemStack) => itemDefinition(item.itemKind)?.iconAnimation ?? 'idle';
/** One sample as the game shows it: the machine and, where there is room, the backpack beside it. */
export function uiLabMachine(mocks: UiLabMocks, sample: UiMachineSample, options: { readonly arrangement?: UiMachineArrangement; readonly room?: UiMachineRoom; readonly bag?: boolean } = {}): UiElement {
  const artwork = uiLabItemArtwork(mocks, UI_LAB_MACHINE_ITEMS);
  const look = sample.look === undefined ? undefined : UI_LAB_LOOKS[sample.look]; if (look) mocks.requestAsset?.(look.asset);
  // The picture arrives after the window does, so it is looked up when it is painted.
  const hero = !look ? sample.model.hero : Object.defineProperty({ ...sample.model.hero }, 'world', { enumerable: true, get: () => { const asset = mocks.assets?.get(look.asset); return asset && { ...look, asset }; } });
  const model: UiMachineModel = { ...sample.model, hero }, ghosts = new Map([...model.inputs, ...model.outputs, ...model.cards.flatMap(c => c.parts.flatMap(p => p.kind === 'fuel' ? [p] : []))].flatMap(g => g.slot && g.itemKind ? [[g.slot, stack(g.itemKind, 1)] as const] : []));
  const machine = uiMachineWindow({ model, artwork, iconAnimation: animation, onClose: () => {}, onAction: id => mocks.activate(id),
    slot: key => /^(made$|bag:|inputs:|outputs:)/u.test(key) ? undefined : uiSlot({ label: key === 'result' ? 'Craft result' : key, stack: key === 'result' ? sample.result ?? null : sample.stacks[key] ?? null, ghost: () => ghosts.get(key) ?? null, artwork, iconAnimation: animation, onPress: () => {} }) });
  machine.arrange(options.arrangement ?? model.size ?? 'full', options.room);
  if (!(options.bag ?? sample.bagged) || options.arrangement) return machine;
  const usable = sample.bagged ? new Set(BAG.map(item => item.itemKind)) : new Set([...model.inputs.map(g => g.itemKind), ...model.cards.flatMap(c => c.parts.flatMap(p => p.kind === 'fuel' ? ['coal', 'wood', 'plank'] : p.kind === 'need' ? [p.itemKind] : []))]);
  return uiFlex({ direction: 'row', gap: 8, align: 'start', shrink: 0 }, [machine, uiMachineBackpack({ id: 'machine.backpack', usable: item => usable.has(item.itemKind), hint: () => 'Shift-click puts a stack in.', used: () => ({ count: BAG.length, capacity: 20 }),
    backpack: { id: 'machine.bag', container: 'backpack', count: 20, stack: index => BAG[index] ?? null, artwork, iconAnimation: animation, onSort: () => {} }, belt: { container: 'hotbar', count: HOTBAR_SLOT_COUNT, stack: index => BELT[index] ?? null, artwork, iconAnimation: animation, selected: () => 0 } })]);
}
/** Several windows on one sheet. */
export function uiLabMachineSheet(mocks: UiLabMocks, list: readonly (readonly [machine: string, state?: string])[], arrangement?: UiMachineArrangement, room?: { readonly width?: number; readonly height?: number }): UiElement {
  return new Element({ style: { display: 'flex', direction: 'row', wrap: true, gap: 12, align: 'start', justify: 'center', padding: 8, width: 'grow', height: 'grow' }, children: list.map(([machine, state]) => uiLabMachine(mocks, swap(uiMachineSample(machine, state), { id: `machine.${machine}.${state ?? 'first'}` }), { bag: false, ...(arrangement ? { arrangement } : {}), ...(room ? { room } : {}) })) });
}

const definitions = bootstrapContentDefinitions(), byKind = <T extends string>(kind: T) => new Map(definitions.filter(d => d.kind === kind).map(d => [d.id, d]));
const REGISTRY = { items: byKind('item'), processes: byKind('process'), objects: byKind('object'), spaces: byKind('space') } as unknown as UiContentFrameOptions['registry'];
const FRAMES: Partial<Record<UiStationKind, string>> = { furnace: 'furnace', crucible: 'crucible', campfire: 'cooking', cooking_fire: 'cooking', press: 'press', cask: 'fermentation', barrel: 'barrel', workbench: 'crafting' };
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
