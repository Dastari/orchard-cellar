import { sentenceCase } from '../../../wording.js';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import type { ItemStack, ProcessContentDefinition, StationFireView, TimingProjection } from '@orchard/sim';
import { fuelBurnTicks } from '@orchard/sim/station-fire';
import type { UiCraftingSnapshot } from '../crafting-frame.js';
import { UI_NO_CLOCK, uiMachineCountdown, uiMachineRate, uiMachineSpan, type UiMachineAction, type UiMachineCard, type UiMachineGoods, type UiMachineLinkState, type UiMachineModel } from './model.js';

/** The machine windows of the stations worked by hand: what the game knows about one, turned into plain data. */
export type UiStationKind = 'furnace' | 'crucible' | 'campfire' | 'cooking_fire' | 'press' | 'cask' | 'barrel' | 'workbench';
export const UI_STATION_KINDS: Readonly<Record<string, UiStationKind>> = { 'frame:furnace': 'furnace', 'frame:crucible': 'crucible', 'frame:cooking': 'cooking_fire', 'frame:press': 'press', 'frame:fermentation': 'cask', 'frame:barrel': 'barrel', 'frame:crafting': 'workbench' };
export interface UiStationFacts {
  readonly kind: UiStationKind; readonly id: string; readonly title: string;
  /** The station's own places by role, from its authored frame. */
  readonly inputs: readonly number[]; readonly fuel?: number; readonly outputs: readonly number[];
  readonly stack: (index: number) => ItemStack | null;
  /** How many of an item the backpack and the belt hold. */ readonly carried: (itemKind: string) => number;
  readonly name: (itemKind: string) => string;
  /** The largest stack of an item. */ readonly most?: (itemKind: string) => number | undefined;
  /** The recipes worked here. */ readonly processes: readonly ProcessContentDefinition[];
  readonly fire?: StationFireView | null; readonly timing?: TimingProjection;
  /** False for somebody without a watch or a clock in the room: bars and words, but no time that is left. */ readonly clock?: boolean;
  readonly sealed?: boolean; /** The barrel's places can be put in order. */ readonly sort?: { readonly disabled: boolean }; /** The barrel's places can be searched. */ readonly search?: { readonly action: UiMachineAction; readonly open: boolean };
  /** A batch cooked before the window had places of its own, with its buttons. */
  readonly job?: { readonly label: string; readonly progress: number }; readonly actions?: readonly UiMachineAction[];
  readonly bench?: UiCraftingSnapshot; readonly benchStack?: (index: number) => ItemStack | null;
}
/** Buttons the host answers. Everything else a window needs goes through the item slots. */
export const UI_STATION_ACTIONS = { fuel: 'fuel', load: 'load', take: 'take', collect: 'collect', recipes: 'recipes', make: 'make', makeAll: 'make-all', clear: 'clear', sort: 'sort' } as const;

/** The one slot name for places that are too many to draw at once. */
export const UI_STATION_LIST = 'entity:all';
export const stationSlot = (index: number) => `entity:${index}`;
/** Everything one piece of work takes, in the order of the station's places. */
export const processInputs = (process: ProcessContentDefinition) => [process.input, ...(process.moreInputs ?? [])];
const slug = (id: string) => id.startsWith('item:') ? id.slice(5) : id;
const lower = (name: string) => name.toLowerCase();
/** "Iron Bar" reads "Iron bar" in a window. */
const UNCOUNTED = /(ore|coal|wood|bread|must|pomace|sand|clay|corn|garlic|wheat|barley|spinach|lettuce|rice|cotton|flax|beef|pork|mutton|chicken|fish|leather|hide|glass|flour|dough|salt|bark|tannin|liquor|dye|wool|yarn|silk|cloth|thread|fiber|filigree|dust|powder|oil|paper|wax|glue|s)$/u;
/** "3 grapes", "14 iron ore", "1 tomato". Names that are already many, or cannot be counted, stay as they are. */
export function uiCountOf(count: number, name: string): string { return `${count} ${uiManyOf(count, name)}`; }
export function uiManyOf(count: number, name: string): string {
  const word = lower(name); if (count === 1 || UNCOUNTED.test(word)) return word;
  return /(tomato|potato|ch|sh|x)$/u.test(word) ? `${word}es` : /[^aeiou]y$/u.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`;
}
const one = (name: string) => { const word = lower(name); return UNCOUNTED.test(word) ? word : `${/^[aeiou]/u.test(word) ? 'an' : 'a'} ${word}`; };
const seconds = (ticks: number | bigint) => Number(ticks) / AUTHORITY_HZ;
/** What a fire says about the dish: a few have their own words. */
const COOKING: Readonly<Record<string, string>> = { cooked_fish: 'Frying a fish', cooked_beef: 'Roasting a piece of beef', cooked_chicken: 'Roasting a chicken', cooked_mutton: 'Roasting mutton', cooked_pork: 'Roasting pork' };
const FUELS = ['coal', 'wood', 'plank'] as const;

const act = (id: string, label: string, more: Partial<UiMachineAction> = {}): UiMachineAction => ({ id, label, ...more });
/** Only one button of a window is green, so the button in the strip takes it from the same one below. */
function settle(model: UiMachineModel): UiMachineModel {
  if (model.status.action?.tone !== 'green') return model;
  const calm = (a: UiMachineAction): UiMachineAction => a.tone === 'green' ? { ...a, tone: 'peach' } : a;
  return { ...model, controls: { left: model.controls.left.map(calm), right: model.controls.right.map(calm) }, ...(model.collect ? { collect: calm(model.collect) } : {}) };
}
const count = (facts: UiStationFacts, stack: ItemStack | null) => { if (!stack) return 'Empty'; const most = facts.most?.(stack.itemKind); return most ? `${stack.quantity} of ${most}` : `${stack.quantity}`; };
/** How full an output is, as a bar with its words. */
/** Time that is left, for whoever can tell the time. */
const timeLeft = (facts: UiStationFacts, left: number | null): Pick<UiMachineModel['status'], 'time'> => left === null || facts.clock === false ? {} : { time: uiMachineCountdown(left) };
/** The same in a line of its own, which must say something. */
const doneIn = (facts: UiStationFacts, working: boolean, left: number, otherwise = 'waiting') => !working ? { value: otherwise, tone: 'text' as const } : facts.clock === false ? { value: UI_NO_CLOCK, tone: 'text' as const } : { value: uiMachineSpan(left), tone: 'good' as const };
const room = (facts: UiStationFacts, itemKind: string | undefined, stack: ItemStack | null): Pick<UiMachineGoods, 'fill' | 'fillBar' | 'note' | 'noteTone'> => {
  const most = itemKind ? facts.most?.(itemKind) : undefined; if (!most) return {}; const have = stack?.quantity ?? 0, full = have >= most;
  return { fill: Math.min(1, have / most), fillBar: full ? 'full' : 'work', note: full ? 'No room left' : `Room for ${most - have} more`, ...(full ? { noteTone: 'warn' as const } : {}) };
};
/** The item this place holds, else the one the bag has most of, else the first the station takes. */
function chosen(facts: UiStationFacts, held: string | undefined): ProcessContentDefinition | undefined {
  const by = (kind: string | undefined) => facts.processes.find(p => slug(p.input.item) === kind); const now = by(held); if (now) return now;
  // Fruit is worth more in many other places, so a cask is filled with must as long as there is some.
  const must = facts.kind === 'cask' ? by('must') : undefined; if (must && facts.carried('must') >= must.input.count) return must;
  let best: ProcessContentDefinition | undefined, most = 0; for (const p of facts.processes) { const n = facts.carried(slug(p.input.item)); if (n > most) { most = n; best = p; } }
  return best;
}

export function uiStationModel(facts: UiStationFacts): UiMachineModel {
  return settle(facts.kind === 'workbench' ? benchModel(facts) : facts.kind === 'barrel' ? barrelModel(facts) : facts.fire ? facts.kind === 'crucible' ? pourModel(facts, facts.fire) : fireModel(facts, facts.fire) : timedModel(facts));
}

// ---------- furnace, campfire, cooking fire: they burn something ----------
function fireModel(facts: UiStationFacts, fire: StationFireView): UiMachineModel {
  const furnace = facts.kind === 'furnace', small = facts.kind === 'campfire', recipe = fire.recipe, made = recipe?.outputKind ?? fire.output?.itemKind;
  const wanted = chosen(facts, recipe?.inputKind ?? fire.input?.itemKind), rawKind = recipe?.inputKind ?? fire.input?.itemKind ?? (wanted && slug(wanted.input.item));
  const outKind = recipe?.outputKind ?? fire.output?.itemKind ?? (wanted && slug(wanted.outputs[0]!.item));
  const unit = recipe?.unitTicks ?? wanted?.ticksPerUnit ?? 0, per = recipe?.inputCount ?? wanted?.input.count ?? 1, makes = recipe?.outputCount ?? wanted?.outputs[0]?.count ?? 1;
  const things = !outKind ? 'pieces' : /_bar$/u.test(outKind) ? 'bars' : furnace ? 'pieces' : 'meals', single = things.slice(0, -1);
  const fuelKind = fire.fuel?.itemKind ?? fire.burning?.itemKind ?? FUELS.find(kind => facts.carried(kind) > 0) ?? (furnace ? 'coal' : 'wood');
  const working = fire.status === 'working', have = fire.input?.quantity ?? 0, rawName = rawKind ? facts.name(rawKind) : furnace ? 'Ore' : 'Raw food', outName = outKind ? facts.name(outKind) : furnace ? 'Bars' : 'Cooked food';
  const fuelName = fuelKind === 'plank' ? 'planks' : lower(facts.name(fuelKind)), addFuel = act(UI_STATION_ACTIONS.fuel, fuelKind === 'plank' ? 'Add planks' : `Add ${fuelName}`, { icon: 'load', disabled: FUELS.every(kind => facts.carried(kind) === 0) });
  const inBag = rawKind ? facts.carried(rawKind) : 0, loadable = facts.processes.some(p => facts.carried(slug(p.input.item)) > 0);
  const load = act(UI_STATION_ACTIONS.load, 'Load', { icon: 'load', tone: 'green' }), collect = act(UI_STATION_ACTIONS.collect, 'Collect', { icon: 'collect', disabled: !fire.output, ...(fire.output && !working ? { tone: 'green' as const } : {}) });
  const left = recipe ? seconds(recipe.unitTicks - fire.work.doneTicks) : 0, progress = recipe && unit > 0 ? Math.min(1, fire.work.doneTicks / unit) : undefined;
  const status = (): UiMachineModel['status'] => {
    switch (fire.status) {
      case 'working': return { state: 'working', title: furnace ? `Smelting ${one(outName)}` : (outKind && COOKING[outKind]) ?? `Cooking ${one(outName)}`, text: small ? 'Smells good already.' : have > per ? furnace ? 'The next ore goes in by itself.' : 'The next piece goes on by itself.' : 'This is the last one.', progress, ...timeLeft(facts, left) };
      case 'no_fuel': return { state: 'trouble', icon: 'flame', title: `Out of ${fuelName}`, text: small ? 'Add wood, planks or coal.' : 'Add coal, wood or planks to go on.', short: { text: 'Add coal, wood or planks.' }, ...(progress ? { progress } : {}), ...(addFuel.disabled ? {} : { action: { ...addFuel, tone: 'green' as const } }) };
      case 'output_full': return { state: 'full', title: furnace ? 'The furnace is full' : 'The plate is full', text: `Take the ${uiManyOf(2, outName)} to make room.`, ...(progress ? { progress } : {}), action: { ...collect, tone: 'green', disabled: false } };
      case 'unlit': return { state: 'off', icon: 'flame', title: 'The fire is out', text: 'Light it to go on. Nothing is lost.' };
      default: {
        if (fire.output && !have) return { state: 'ready', title: `${uiCountOf(fire.output.quantity, outName)} ${fire.output.quantity === 1 ? 'is' : 'are'} ready`, text: furnace ? 'Take them, or load more ore.' : 'Take it while it is warm.', action: { ...collect, tone: 'green' } };
        const title = furnace ? rawKind ? `Out of ${uiManyOf(2, rawName)}` : 'Nothing to smelt' : 'Nothing to cook';
        const text = furnace ? rawKind && inBag ? `One ${single} needs ${per}. You have ${inBag} in your bag.` : 'Bring ore, clay or sand.' : 'Add raw fish or meat.';
        return { state: 'needs', title, text, ...(loadable ? { action: load } : {}) };
      }
    }
  };
  const waiting = fire.fuel?.quantity ?? 0, leftTicks = fire.burning?.leftTicks ?? 0, enough = fire.fuelForUnits > 0 || !recipe && (leftTicks > 0 || waiting > 0), carriedFuel = facts.carried(fuelKind);
  const heat = seconds(leftTicks + waiting * fuelBurnTicks(fuelKind));
  const fuel: UiMachineCard = { title: small ? 'Fire' : 'Supplies', short: 'Fire', icon: 'flame', weight: 1.35, ...(fire.status === 'no_fuel' ? { rim: 'trouble' as const } : {}), parts: [{ kind: 'fuel', itemKind: fuelKind, count: waiting, ...(facts.fuel === undefined ? {} : { slot: stationSlot(facts.fuel) }),
    head: leftTicks > 0 ? facts.clock === false ? working ? 'Burning' : 'Embers' : working ? `Burns ${uiMachineCountdown(seconds(leftTicks))} more` : `Embers, ${uiMachineCountdown(seconds(leftTicks))} left` : waiting ? 'Not lit yet' : 'Nothing is burning',
    line: !leftTicks && !waiting ? `${carriedFuel} ${fuelName} in your bag` : !recipe && !wanted ? facts.clock === false ? waiting ? `${waiting} ${fuelName} waiting` : 'The last piece' : `Lasts ${uiMachineSpan(heat)}` : recipe ? fire.fuelForUnits ? `Enough for ${uiCountOf(fire.fuelForUnits, single)}` : `Too little for one ${single}` : `Enough for ${uiCountOf(Math.max(0, Math.floor(heat / seconds(unit || 1))), single)}`,
    left: fire.burning ? fire.burning.leftTicks / Math.max(1, fire.burning.totalTicks) : 0, state: leftTicks > 0 ? working ? 'burn' : 'rest' : waiting ? 'new' : 'out', enough }] };
  const units = Math.floor(have / per), pairs: UiMachineCard['parts'] = [{ kind: 'pair', name: 'At full speed', value: unit ? uiMachineRate(seconds(unit), makes) : 'nothing yet' },
    { kind: 'pair', name: furnace ? 'Smelted in' : 'All done in', ...doneIn(facts, working, Math.ceil(left + Math.max(0, fire.work.unitsPossible - 1) * seconds(unit))) },
    { kind: 'pair', name: 'Still to make', value: units ? uiCountOf(units * makes, single) : 'none' }];
  const links = (into: boolean): UiMachineLinkState => working ? 'run' : fire.status === 'output_full' || fire.status === 'no_fuel' ? into ? 'stopped' : fire.status === 'no_fuel' ? 'empty' : 'stopped' : 'empty';
  const burning = working || fire.status === 'embers' || leftTicks > 0;
  return {
    id: facts.id, title: facts.title, frame: 'hearth', size: small ? 'small' : 'full',
    ...(small ? {} : { made: { ...(made ? { itemKind: made } : outKind ? { itemKind: outKind } : {}), name: outName, rate: unit ? `Makes ${makes} every ${uiMachineSpan(seconds(unit))}` : 'Nothing chosen' } }),
    status: status(),
    inputs: [{ slot: stationSlot(facts.inputs[0] ?? 0), ...(rawKind ? { itemKind: rawKind } : {}), name: rawName, words: count(facts, fire.input), have, need: per, linkState: links(true), ...(have ? {} : { tone: 'warn' as const }) }],
    outputs: [{ slot: stationSlot(facts.outputs[0] ?? 1), ...(outKind ? { itemKind: outKind } : {}), name: outName, words: count(facts, fire.output), linkState: links(false), ...(small ? {} : room(facts, outKind, fire.output)), ...(fire.status === 'output_full' ? { tone: 'warn' as const } : {}) }],
    inputTitle: furnace ? 'Input' : 'Raw', outputTitle: furnace ? 'Output' : 'Cooked',
    ...(rawKind ? { need: { label: `One ${single} needs`, itemKind: rawKind, have, need: per }, bag: [{ itemKind: rawKind, count: inBag, action: UI_STATION_ACTIONS.load }] } : {}),
    ...(small ? {} : { collect }),
    hero: { art: facts.kind === 'furnace' ? 'furnace' : small ? 'campfire' : 'cooking_fire', state: working ? 'burn' : burning && fire.status !== 'unlit' ? 'ember' : 'off', room: 'fire', lit: true, ...(small && fire.input ? { food: fire.input.itemKind } : {}) },
    ...(small ? {} : { caption: furnace ? 'Ore in, bars out' : 'Roasts fish and meat' }),
    cards: small ? [fuel, ...jobCard(facts)] : [fuel, { title: 'Production', parts: pairs }, ...jobCard(facts)],
    controls: { left: [addFuel], right: [...(facts.actions ?? []), ...(small ? [collect] : [act(UI_STATION_ACTIONS.take, furnace ? 'Take ore out' : 'Take food off', { disabled: !fire.input })])] },
    running: working, cold: !working,
  };
}
/** The crucible is a furnace that takes several metals: the same fire, with a place and a need for each of them. */
function pourModel(facts: UiStationFacts, fire: StationFireView): UiMachineModel {
  const base = fireModel({ ...facts, kind: 'furnace' }, fire), recipe = facts.processes.find(p => p.id === fire.recipe?.id) ?? chosen(facts, fire.input?.itemKind) ?? facts.processes[0];
  if (!recipe) return base;
  const needs = processInputs(recipe).map(({ item, count: need }, at) => { const itemKind = slug(item), stack = facts.stack(facts.inputs[at] ?? 0); return { itemKind, name: facts.name(itemKind), need, stack, have: stack?.itemKind === itemKind ? stack.quantity : 0, inBag: facts.carried(itemKind) }; });
  const working = fire.status === 'working', pours = Math.min(...needs.map(({ have, need }) => Math.floor(have / need))), short = needs.filter(({ have, need }) => have < need), all = (list: readonly string[]) => list.join(' and ');
  const made = recipe.outputs[0]!, outKind = slug(made.item), outName = facts.name(outKind), loadable = needs.some(({ inBag }) => inBag > 0), unit = seconds(fire.recipe?.unitTicks ?? recipe.ticksPerUnit);
  const load = act(UI_STATION_ACTIONS.load, 'Load', { icon: 'load', tone: 'green' as const }), out = fire.output, status = (): UiMachineModel['status'] => {
    if (working) return { ...base.status, title: `Melting ${uiCountOf(made.count, outName)}`, text: pours > 1 ? 'The next pour follows by itself.' : 'This is the last pour.' };
    if (fire.status === 'output_full') return { ...base.status, title: 'The mould is full' };
    if (fire.status === 'no_fuel' || fire.status === 'unlit' || !short.length) return base.status;
    if (out && short.length === needs.length) return { state: 'ready', title: `${uiCountOf(out.quantity, outName)} ${out.quantity === 1 ? 'is' : 'are'} ready`, text: 'Take them, or load more metal.', action: { ...act(UI_STATION_ACTIONS.collect, 'Collect', { icon: 'collect' }), tone: 'green' } };
    return { state: 'needs', title: `${all(short.map(({ need, have, name }) => uiCountOf(need - have, name)))} missing`, text: `One pour needs ${all(needs.map(({ need, name }) => uiCountOf(need, name)))}.`, short: { title: short.length > 1 ? 'Metal is missing' : `${uiCountOf(short[0]!.need - short[0]!.have, short[0]!.name)} missing` }, ...(short.some(({ inBag }) => inBag > 0) ? { action: load } : {}) };
  };
  const words = (goods: (typeof needs)[number]) => goods.have < goods.need ? `needs ${goods.need}` : count(facts, goods.stack);
  return { ...base, status: status(),
    made: { itemKind: outKind, name: outName, rate: `Makes ${made.count} from ${all(needs.map(({ need, name }) => uiCountOf(need, name)))} in ${uiMachineSpan(unit)}`, shortRate: `Makes ${made.count} in ${uiMachineSpan(unit)}` },
    inputs: needs.map((goods, at) => ({ slot: stationSlot(facts.inputs[at] ?? 0), itemKind: goods.itemKind, name: goods.name, short: goods.name.split(' ')[0]!, words: words(goods), have: goods.have, need: goods.need, linkState: base.inputs[0]!.linkState!, ...(goods.have < goods.need ? { tone: 'warn' as const } : {}) })),
    bag: needs.map(({ itemKind, inBag }) => ({ itemKind, count: inBag, action: UI_STATION_ACTIONS.load })),
    hero: { art: 'crucible', state: working ? 'run' : out && !pours ? 'done' : 'idle', room: 'fire', lit: true }, caption: 'Mixes metals',
    // The fuel lasts for so many pours, not bars.
    cards: base.cards.map((card, at) => at === 0 ? { ...card, parts: card.parts.map(part => part.kind === 'fuel' ? { ...part, line: part.line.replace(/^Enough for (\d+) bars?$/u, (_, pours: string) => `Lasts ${pours} ${pours === '1' ? 'pour' : 'pours'}`).replace('one bar', 'one pour') } : part) } : at !== 1 ? card : { ...card, parts: [{ kind: 'pair', name: 'Speed', value: uiMachineRate(unit, made.count) }, { kind: 'pair', name: 'All poured in', ...doneIn(facts, working, Math.ceil(unit - seconds(fire.work.doneTicks) + Math.max(0, fire.work.unitsPossible - 1) * unit)) },
      { kind: 'pair', name: 'Still to make', value: pours ? uiCountOf(pours * made.count, outName.split(' ').at(-1)!) : 'none' }] }),
    controls: { left: [...base.controls.left, act(UI_STATION_ACTIONS.load, 'Load metal', { icon: 'load', disabled: !loadable })], right: base.controls.right.map(action => action.id === UI_STATION_ACTIONS.take ? { ...action, label: 'Take metal out', disabled: needs.every(({ stack }) => !stack) } : action) } };
}
/** The fuel's place while the server has not said yet how the fire is. */
function fuelPlace(facts: UiStationFacts, working: boolean): UiMachineCard {
  const fuel = facts.stack(facts.fuel!), kind = fuel?.itemKind ?? 'coal';
  return { title: 'Fire', icon: 'flame', weight: 1.35, parts: [{ kind: 'fuel', slot: stationSlot(facts.fuel!), itemKind: kind, count: fuel?.quantity ?? 0, head: working ? 'Burning' : fuel ? 'Not lit yet' : 'Nothing is burning',
    line: fuel ? `${fuel.quantity} ${lower(facts.name(kind))} waiting` : `${facts.carried(kind)} ${lower(facts.name(kind))} in your bag`, left: working ? 1 : 0, state: working ? 'burn' : fuel ? 'new' : 'out', enough: working || !!fuel }] };
}
function jobCard(facts: UiStationFacts): UiMachineCard[] {
  return facts.job ? [{ title: 'Your batch', icon: 'hourglass', parts: [{ kind: 'supply', icon: 'clock', name: facts.job.label, value: `${Math.round(facts.job.progress * 100)}%`, share: facts.job.progress, bar: facts.job.progress >= 1 ? 'ready' : 'work' }] }] : [];
}

// ---------- press and cask, and a fire the server says nothing about: they only take time ----------
const TIMED = {
  press: { frame: 'workshop', caption: 'Presses and strains', needs: 'Each jug needs', link: 'arrow', art: 'press', run: 'run', put: 'Put in fruit', take: 'Take fruit out', empty: ['No fruit in the press', 'Put in grapes or any fruit from a tree.'] },
  cask: { frame: 'cellar', caption: 'Keep it cool, dark and closed', needs: 'One bottle needs', link: 'pipe', art: 'cask', run: 'rest', put: 'Fill the cask', take: 'Empty the cask', empty: ['The cask is empty', 'Put in 3 must, 6 fruit of one kind, or wine to age.'] },
  furnace: { frame: 'hearth', caption: 'Ore in, bars out', needs: 'One bar needs', link: 'arrow', art: 'furnace', run: 'burn', put: 'Load ore', take: 'Take ore out', empty: ['Nothing to smelt', 'Bring ore, clay or sand.'] },
  crucible: { frame: 'hearth', caption: 'Mixes metals', needs: 'One pour needs', link: 'arrow', art: 'crucible', run: 'run', put: 'Load metal', take: 'Take metal out', empty: ['Nothing to melt', 'Bring copper bars and tin bars.'] },
  campfire: { frame: 'hearth', caption: 'Roasts fish and meat', needs: 'One meal needs', link: 'arrow', art: 'campfire', run: 'burn', put: 'Add food', take: 'Take food off', empty: ['Nothing to cook', 'Add raw fish or meat.'] },
  cooking_fire: { frame: 'hearth', caption: 'Roasts fish and meat', needs: 'One meal needs', link: 'arrow', art: 'cooking_fire', run: 'burn', put: 'Add food', take: 'Take food off', empty: ['Nothing to cook', 'Add raw fish or meat.'] },
} as const;
function timedModel(facts: UiStationFacts): UiMachineModel {
  const kind = facts.kind as keyof typeof TIMED, look = TIMED[kind], held = facts.stack(facts.inputs[0] ?? 0), recipe = chosen(facts, held?.itemKind), rawKind = held?.itemKind ?? (recipe && slug(recipe.input.item));
  const timing = facts.timing, working = timing?.status === 'running', outs = facts.outputs.map(index => ({ index, stack: facts.stack(index) })), any = outs.some(o => o.stack), have = held?.quantity ?? 0, per = recipe?.input.count ?? 1;
  const part = timing?.progress ?? 0, remaining = timing?.remainingActiveTicks == null ? null : seconds(timing.remainingActiveTicks), unit = working && remaining !== null && part > 0 && part < 1 ? remaining / (1 - part) : seconds(recipe?.ticksPerUnit ?? facts.processes[0]?.ticksPerUnit ?? 0);
  const product = slug((recipe ?? facts.processes[0])?.outputs[0]?.item ?? ''), rawName = rawKind ? facts.name(rawKind) : kind === 'press' ? 'Fruit' : 'Input', name = product ? facts.name(product) : 'Nothing yet';
  const full = timing?.reason === 'output-full', lacks = have > 0 && have < per, collect = act(UI_STATION_ACTIONS.collect, 'Collect', { icon: 'collect', disabled: !any, ...(any && !working ? { tone: 'green' as const } : {}) });
  const loadable = facts.processes.some(p => facts.carried(slug(p.input.item)) > 0), load = act(UI_STATION_ACTIONS.load, 'Load', { icon: 'load', tone: 'green' }), outWord = lower(name);
  const status = (): UiMachineModel['status'] => {
    if (working) return kind === 'cask' ? { state: 'working', icon: 'hourglass', title: 'Sealed and resting', text: have >= per * 2 ? 'The next bottle follows by itself.' : 'Good things take time.', progress: part, ...timeLeft(facts, remaining) }
      : { state: 'working', title: kind === 'press' ? `Pressing ${uiManyOf(2, rawName)}` : `Making ${one(name)}`, text: have > per ? 'The next ones go in by themselves.' : 'This is the last one.', progress: part, ...timeLeft(facts, remaining) };
    if (full) { const stuck = outs.at(-1)?.stack; return { state: 'full', title: `No room for more ${stuck ? uiManyOf(2, facts.name(stuck.itemKind)) : outWord}`, text: 'Collect it and the work goes on.', action: { ...collect, tone: 'green', disabled: false } }; }
    if (timing?.status === 'awaiting-settlement') return { state: 'ready', title: 'The work is done', text: 'Collect to see it.', action: { ...collect, tone: 'green', disabled: false } };
    if (timing?.reason === 'no-fuel') return { state: 'trouble', icon: 'flame', title: 'Nothing is burning', text: 'Add coal, wood or planks to go on.' };
    if (timing?.reason === 'fire-out') return { state: 'off', icon: 'flame', title: 'The fire is out', text: 'Light it to go on. Nothing is lost.' };
    if (lacks) return { state: 'needs', title: `${uiCountOf(per - have, rawName)} missing`, text: `${look.needs} ${per}.`, ...(rawKind && facts.carried(rawKind) ? { action: load } : {}) };
    if (any && !have) return { state: 'ready', title: kind === 'press' ? 'Your must is ready' : `Your ${uiManyOf(2, name)} are ready`, text: kind === 'cask' ? 'They keep as long as you like.' : 'All of it is done.', action: { ...collect, tone: 'green' } };
    if (have) return { state: 'waiting', title: 'Getting ready', text: 'One moment.' };
    return { state: 'needs', title: look.empty[0], text: look.empty[1], ...(loadable ? { action: load } : {}) };
  };
  const link = (into: boolean): UiMachineLinkState => working ? into || kind !== 'cask' ? 'run' : 'empty' : full ? 'stopped' : any && !into && !have ? 'run' : 'empty';
  const all = working && remaining !== null ? remaining + Math.max(0, Math.floor(have / per) - 1) * unit : 0;
  const cards: UiMachineCard[] = [{ title: 'Production', weight: 1.15, parts: [{ kind: 'pair', name: 'At full speed', value: uiMachineRate(unit) }, { kind: 'pair', name: kind === 'press' ? 'All pressed in' : 'All done in', ...doneIn(facts, working, all) }, { kind: 'pair', name: 'One takes', value: uiMachineSpan(unit) }] },
    facts.fuel !== undefined ? fuelPlace(facts, working) : { title: kind === 'cask' ? 'In the cask' : kind === 'press' ? 'In the press' : 'Work', icon: 'hourglass', parts: [{ kind: 'pair', name: rawName, value: String(have), tone: lacks ? 'warn' : 'text' }, { kind: 'pair', name: `Will make ${lower(name)}`, value: String(Math.floor(have / per)) }, { kind: 'pair', name: 'In your bag', value: String(rawKind ? facts.carried(rawKind) : 0) }] }, ...jobCard(facts)];
  const stuck = (index: number) => full && index === outs.length - 1;
  return { id: facts.id, title: facts.title, frame: look.frame, size: kind === 'campfire' ? 'small' : 'full',
    made: { ...(product ? { itemKind: product } : {}), name, rate: recipe ? `Makes ${recipe.outputs.length < 2 ? recipe.outputs[0]?.count ?? 1 : recipe.outputs.map(o => `${o.count} ${lower(facts.name(slug(o.item)))}`).join(' and ')}${per > 1 ? ` from ${per} ${uiManyOf(per, rawName)}` : ''} every ${uiMachineSpan(unit)}` : 'Nothing chosen',
      ...(recipe ? { shortRate: `Makes ${recipe.outputs[0]?.count ?? 1}${recipe.outputs.length > 1 ? ' of each' : ''} every ${uiMachineSpan(unit)}` } : {}) }, status: status(),
    inputs: [{ slot: stationSlot(facts.inputs[0] ?? 0), ...(rawKind ? { itemKind: rawKind } : {}), name: rawName, words: count(facts, held), have, need: per, link: look.link, linkState: link(true) },
      ...(kind !== 'crucible' || !recipe ? [] : processInputs(recipe).slice(1).map(({ item, count: need }, at) => { const stack = facts.stack(facts.inputs[at + 1] ?? 0); return { slot: stationSlot(facts.inputs[at + 1] ?? 0), itemKind: slug(item), name: facts.name(slug(item)), words: count(facts, stack), have: stack?.quantity ?? 0, need, link: look.link, linkState: link(true) }; }))],
    outputs: outs.map(({ index, stack }, at): UiMachineGoods => { const item = stack?.itemKind ?? slug((recipe ?? facts.processes[0])?.outputs[at]?.item ?? ''); return { slot: stationSlot(index), ...(item ? { itemKind: item } : {}), name: item ? facts.name(item) : 'Output', short: item ? facts.name(item).split(' ').at(-1)! : 'Output', words: count(facts, stack), link: look.link, linkState: link(false), ...(outs.length === 1 ? room(facts, item || undefined, stack) : {}), ...(stuck(at) ? { tone: 'warn' as const } : {}) }; }),
    ...(rawKind ? { need: { label: look.needs, itemKind: rawKind, have, need: per }, bag: [{ itemKind: rawKind, count: facts.carried(rawKind), action: UI_STATION_ACTIONS.load }] } : {}), collect,
    hero: { art: look.art, state: working ? look.run : full ? 'blocked' : any && !have ? 'ready' : have ? 'loaded' : 'idle', room: kind === 'press' ? 'shop' : working && kind !== 'cask' ? 'fire' : 'vault', lit: working || kind !== 'cask' },
    caption: look.caption, cards, controls: { left: [act(UI_STATION_ACTIONS.load, look.put, { icon: 'load', disabled: !loadable }), act(UI_STATION_ACTIONS.take, look.take, { disabled: !held })], right: [...(facts.actions ?? [])] }, running: working, cold: !working };
}

// ---------- the preserving barrel: fill it, seal it, wait ----------
function barrelModel(facts: UiStationFacts): UiMachineModel {
  const cures = new Map(facts.processes.map(p => [slug(p.input.item), p])), done = new Set(facts.processes.flatMap(p => p.outputs.map(o => slug(o.item)))), raw = new Map<string, number>(); let cured = 0, curedKind: string | undefined;
  for (const index of facts.inputs) { const stack = facts.stack(index); if (!stack) continue; if (done.has(stack.itemKind)) { cured += stack.quantity; curedKind = stack.itemKind; } else raw.set(stack.itemKind, (raw.get(stack.itemKind) ?? 0) + stack.quantity); }
  const [kind] = [...raw].sort((a, b) => b[1] - a[1])[0] ?? [], n = kind ? raw.get(kind)! : 0, recipe = kind ? cures.get(kind) : undefined, sealed = facts.sealed === true, timing = facts.timing, working = sealed && timing?.status === 'running';
  const ready = !sealed && raw.size === 1 && !cured && n >= 4 && n <= 24 && !!recipe, best = chosen(facts, kind), want = best && slug(best.input.item), load = act(UI_STATION_ACTIONS.load, 'Load', { icon: 'load', tone: 'green' }), loadable = !!want && facts.carried(want) > 0;
  const collect = act(UI_STATION_ACTIONS.collect, 'Collect', { icon: 'collect', tone: 'green' }), seal = act('seal', 'Seal', { icon: 'lock', tone: 'green' }), name = kind ? facts.name(kind) : 'Crops', product = recipe ? slug(recipe.outputs[0]!.item) : curedKind;
  const remaining = timing?.remainingActiveTicks == null ? null : seconds(timing.remainingActiveTicks), whole = seconds(recipe?.ticksPerUnit ?? facts.processes[0]?.ticksPerUnit ?? 36_000);
  const status = (): UiMachineModel['status'] => {
    if (working) return { state: 'working', icon: 'lock', title: `Sealed: ${uiCountOf(n, name)} ${n === 1 || UNCOUNTED.test(name) ? 'is' : 'are'} curing`, text: 'It opens by itself when it is done.', short: { title: `${uiCountOf(n, name)} curing`, text: 'It opens by itself.' }, progress: timing.progress, ...timeLeft(facts, remaining) };
    if (sealed) return { state: 'ready', title: 'The barrel has done its work', text: 'Collect to open it.', action: collect };
    if (cured && !raw.size) return { state: 'ready', title: `${uiCountOf(cured, facts.name(curedKind!))}`, text: 'They fill you up more and sell for more.', action: collect };
    if (raw.size > 1 || cured && raw.size) return { state: 'needs', title: 'Only one kind of crop at a time', text: 'Take the others out, then seal it.' };
    if (kind && !recipe) return { state: 'needs', title: `${name} does not keep in a barrel`, text: 'Take it out and put in crops.' };
    if (n > 24) return { state: 'needs', title: 'Too many for one barrel', text: `Take ${n - 24} out, then seal it.` };
    if (ready) return { state: 'ready', title: 'Ready to seal', text: `${uiCountOf(n, name)}, ${uiMachineSpan(whole)}. No peeking.`, action: seal };
    if (n) return { state: 'needs', title: `${4 - n} more to seal it`, text: 'It takes 4 or more of one kind.', ...(loadable ? { action: load } : {}) };
    return { state: 'needs', title: 'The barrel is empty', text: 'Put in 4 or more crops of one kind.', ...(loadable ? { action: load } : {}) };
  };
  return { id: facts.id, title: facts.title, frame: 'cellar', size: 'full', made: { ...(product ? { itemKind: product } : {}), name: product ? facts.name(product) : 'Nothing yet', rate: `Cures 4 to 24 at once in ${uiMachineSpan(whole)}`, shortRate: `4 to 24 in ${uiMachineSpan(whole)}`, ...(facts.sort ? { action: act(UI_STATION_ACTIONS.sort, 'Sort', { icon: 'sort', disabled: facts.sort.disabled }) } : {}), ...(facts.search ? { search: facts.search.action } : {}) }, ...(facts.search?.open ? { searching: true } : {}), status: status(),
    inputs: [{ name, linkState: ready || working ? 'run' : 'empty', sealed }], outputs: [], grid: facts.inputs.length > 9 ? [UI_STATION_LIST] : facts.inputs.map(stationSlot), inputTitle: 'In the barrel',
    hero: { art: 'barrel', state: working ? 'rest' : sealed || cured ? 'ready' : n ? 'loaded' : 'idle', room: 'vault', lit: true }, caption: working ? 'Good things take time' : 'Fill it, then seal it',
    cards: [{ title: 'How full', icon: 'box', weight: 1.15, parts: [{ kind: 'supply', icon: 'box', name, value: `${n || cured} of 24`, share: (n || cured) / 24, bar: 'work', mark: 4 / 24, note: cured ? 'Empty it to start again' : n >= 4 ? sealed ? 'Shut until it is done' : `Room for ${Math.max(0, 24 - n)} more` : 'At least 4 to seal it' }] },
      { title: 'Curing', icon: 'hourglass', parts: [{ kind: 'pair', name: 'One batch', value: uiMachineSpan(whole) }, { kind: 'pair', name: 'Ready in', ...doneIn(facts, working && remaining !== null, remaining ?? 0, 'not sealed') }] }],
    controls: { left: [act(UI_STATION_ACTIONS.load, 'Put in crops', { icon: 'load', disabled: sealed || !loadable }), act(UI_STATION_ACTIONS.take, 'Take crops out', { disabled: sealed || !n })], right: [...(facts.actions ?? []).filter(a => a.id !== 'seal'), act('seal', sealed ? 'Sealed' : 'Seal', { icon: 'lock', disabled: !ready, tone: 'peach' })] }, running: working, cold: false };
}

// ---------- the workbench: nine places, a recipe, one thing at a time ----------
function benchModel(facts: UiStationFacts): UiMachineModel {
  const byHand = facts.bench?.byHand === true, bench = facts.bench ?? { recipes: [], selected: null, pattern: [], output: null }, recipe = bench.recipes.find(r => r.id === bench.selected), output = bench.output ?? null, locked = bench.requirement;
  const laid = Array.from({ length: 9 }, (_, index) => facts.benchStack?.(index) ?? null), any = laid.some(Boolean), planned = bench.pattern.some(Boolean), shown = output ?? (planned ? recipe?.output : undefined), able = !!output && !locked;
  // What the chosen recipe needs, and what still lies missing from its pattern.
  const needs = new Map<string, number>(bench.needs?.map(({ itemKind, quantity }) => [itemKind, quantity])); if (!needs.size) for (const kind of bench.pattern) if (kind) needs.set(kind, (needs.get(kind) ?? 0) + 1); if (!needs.size) for (const stack of laid) if (stack) needs.set(stack.itemKind, (needs.get(stack.itemKind) ?? 0) + 1);
  const owned = (kind: string) => facts.carried(kind) + laid.reduce((sum, stack) => sum + (stack?.itemKind === kind ? stack.quantity : 0), 0);
  const list = [...needs].map(([kind, need]) => ({ kind: 'need' as const, itemKind: kind, name: facts.name(kind), have: owned(kind), need })), missing = list.find(item => item.have < item.need);
  const here = byHand ? bench.recipes.filter(r => r.status !== 'station') : bench.recipes, ready = bench.recipes.filter(r => (r.status ?? 'ready') === 'ready').length, recipes = act(UI_STATION_ACTIONS.recipes, 'Recipes', { icon: 'list' });
  const status = (): UiMachineModel['status'] => locked && (output || planned) ? { state: 'locked', title: shown ? `${facts.name(shown.itemKind)}: not yet` : 'Not yet', text: sentenceCase(locked) }
    : able ? { state: 'ready', title: `Ready to make ${one(facts.name(output.itemKind))}`, text: 'Press Make, or take it from its place.', short: { text: 'Press Make, or take it.' }, action: act(UI_STATION_ACTIONS.makeAll, 'Make all') }
      : missing ? { state: 'needs', title: `${uiCountOf(missing.need - missing.have, missing.name)} missing`, text: 'Find some, or pick another recipe.' }
        : planned ? { state: 'needs', title: 'Lay out the pattern', text: 'The faint pictures show where things go.' }
          : any ? { state: 'needs', icon: 'info', title: 'This makes nothing yet', text: 'Try another layout, or pick a recipe.', action: { ...recipes, tone: 'green' } }
            : { state: 'needs', icon: 'list', title: byHand ? 'What will you make?' : 'What shall we make?', text: 'Pick a recipe, or lay things out yourself.', action: { ...recipes, tone: 'green' } };
  return { id: facts.id, title: facts.title, frame: 'workshop', size: 'full',
    made: { ...(shown ? { itemKind: shown.itemKind, count: shown.quantity } : {}), name: shown ? facts.name(shown.itemKind) : 'Nothing chosen', rate: shown ? `Makes ${shown.quantity} at once` : `You know ${uiCountOf(here.length, 'recipe')}${byHand ? ' for your hands' : ''}`, /* The status line has the same button when it is the one that helps. */ ...(status().action?.id === recipes.id ? {} : { action: recipes }) },
    status: status(), inputs: [{ name: 'Pattern', linkState: able ? 'run' : 'empty' }], grid: laid.map((_, index) => `crafting:${index}`), inputTitle: 'Pattern', outputTitle: 'Makes',
    outputs: [{ slot: 'result', ...(shown ? { itemKind: shown.itemKind } : {}), name: shown ? facts.name(shown.itemKind) : 'Nothing yet', words: able ? 'Take it' : '', linkState: able ? 'run' : 'empty' }],
    hero: { art: byHand ? 'hands' : 'workbench', state: 'base', room: byHand ? 'field' : 'shop', lit: true, ...(shown ? { over: { itemKind: shown.itemKind, part: able ? 1 : list.length ? list.filter(item => item.have >= item.need).length / list.length * .6 : 0 } } : {}) },
    cards: [{ title: 'It needs', icon: 'list', weight: 1.4, parts: list.length ? list.slice(0, 4) : [{ kind: 'pair', name: 'Pick a recipe first', value: '' }, { kind: 'pair', name: 'The pattern shows where things go', value: '' }] },
      { title: 'Recipes', icon: 'tools', parts: [{ kind: 'pair', name: 'You know', value: String(here.length) }, { kind: 'pair', name: 'Can make now', value: String(ready), tone: ready ? 'good' : 'text' },
        ...(shown && bench.experience ? [bench.firstBonus
          ? { kind: 'pair' as const, name: 'First piece', value: `+${bench.experience} (×${bench.firstFactor ?? 5})`, tone: 'good' as const }
          : { kind: 'pair' as const, name: 'Experience', value: `+${bench.experience}`, tone: 'good' as const }] : [])] }],
    controls: { left: [act(UI_STATION_ACTIONS.clear, byHand ? 'Take all back' : 'Clear the bench', { disabled: !any })], right: [act(UI_STATION_ACTIONS.makeAll, 'Make all', { disabled: !able }), act(UI_STATION_ACTIONS.make, 'Make', { icon: 'tools', tone: able ? 'green' : 'peach', disabled: !able })] }, running: false };
}
