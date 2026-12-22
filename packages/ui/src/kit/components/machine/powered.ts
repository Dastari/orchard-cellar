import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import type { Command, MachineGoods, MachineLink, MachineView } from '@orchard/sim/automation';
import { uiMachineCountdown, uiMachineSpan, type UiMachineAction, type UiMachineCard, type UiMachineCardPart, type UiMachineGoods, type UiMachineHeroArt, type UiMachineModel } from './model.js';

/** The windows of machines that run on turning power: what the simulation says about one, turned into plain data. Every
 * number is the simulation's own. */
export interface UiPoweredMachineFacts {
  readonly view: MachineView;
  /** The tick of the view, for the time that is left. */ readonly tick: number;
  readonly name: (itemKind: string) => string;
  /** How many the player carries. */ readonly carried: (itemKind: string) => number;
  /** What the player may do with it. Left out for its owner. */ readonly may?: (op: 'withdraw' | 'start' | 'stop' | 'choose') => boolean;
  /** Whether the player may put this in. */ readonly mayLoad?: (itemKind: string, store: 'input' | 'fuel') => boolean;
  /** One line in place of the description. */ readonly note?: string;
}
export const UI_POWERED_ACTIONS = { on: 'on', off: 'off', take: 'take', load: 'load', fuel: 'fuel', change: 'change' } as const;
/** The place in the window that shows the fuel. */
export const UI_POWERED_FUEL = 'fuel';
/** The machines that have a drawing. A mill saws like the sawmill; the engine's drawing shows its boiler too. */
const HEROES: Readonly<Record<string, UiMachineHeroArt>> = { sawmill: 'sawmill', mill: 'sawmill', press: 'press', steam_engine: 'steam_engine', boiler: 'steam_engine' };
export const uiHasPoweredWindow = (machineKind: string): boolean => HEROES[machineKind] !== undefined;

const round = (value: number) => String(Math.round(value * 10) / 10);
const list = (words: readonly string[]) => words.length < 2 ? words[0] ?? '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
const share = (part: number, whole: number) => whole > 0 ? Math.max(0, Math.min(1, part / whole)) : 0;
const belts = (count: number) => count > 0 ? `Room for ${count} more belt${count === 1 ? '' : 's'}` : undefined;

const fullest = (view: MachineView) => [...view.outputs].sort((a, b) => b.stock - a.stock)[0];
/** What the player can put in: a kind that is missing first. */
const loadable = ({ view, carried, mayLoad }: UiPoweredMachineFacts) => [...view.inputs].filter(goods => goods.perUnit > 0 && goods.stock < goods.room && carried(goods.kind) > 0 && mayLoad?.(goods.kind, 'input') !== false)
  .sort((a, b) => Number(view.missing.includes(b.kind)) - Number(view.missing.includes(a.kind)))[0];
const burnable = ({ view: { fuel }, carried, mayLoad }: UiPoweredMachineFacts) => fuel && fuel.stock.reduce((sum, stack) => sum + stack.count, 0) < fuel.room ? fuel.accepts.find(kind => carried(kind) > 0 && mayLoad?.(kind, 'fuel') !== false) : undefined;

const RIGHTS: Readonly<Record<string, 'withdraw' | 'start' | 'stop' | 'choose'>> = { on: 'start', off: 'stop', take: 'withdraw', change: 'choose' };
const allowed = ({ may }: UiPoweredMachineFacts, action: string) => { const right = RIGHTS[action]; return right === undefined || may?.(right) !== false; };

/** The one command a button of the window sends, or null when there is nothing to do. */
export function uiPoweredCommand(action: string, facts: UiPoweredMachineFacts): Exclude<Command, { op: 'place' }> | null {
  const { view, carried } = facts, { id } = view;
  if (!allowed(facts, action)) return null;
  switch (action) {
    case UI_POWERED_ACTIONS.on: return { id, op: 'start' };
    case UI_POWERED_ACTIONS.off: return { id, op: 'stop' };
    case UI_POWERED_ACTIONS.take: { const goods = fullest(view); return goods && goods.stock > 0 ? { id, op: 'withdraw', store: 'output', stack: { kind: goods.kind, count: goods.stock } } : null; }
    case UI_POWERED_ACTIONS.load: { const goods = loadable(facts); return goods ? { id, op: 'deposit', store: 'input', stack: { kind: goods.kind, count: Math.min(goods.room - goods.stock, carried(goods.kind)) } } : null; }
    case UI_POWERED_ACTIONS.fuel: { const kind = burnable(facts); if (!kind) return null; const waiting = view.fuel!.stock.reduce((sum, stack) => sum + stack.count, 0); return { id, op: 'deposit', store: 'fuel', stack: { kind, count: Math.min(view.fuel!.room - waiting, carried(kind)) } }; }
    case UI_POWERED_ACTIONS.change: { const { recipes } = view, at = recipes.findIndex(recipe => recipe.id === (view.chosen ?? view.recipe?.id)), next = recipes[(at + 1) % recipes.length]; return next ? { id, op: 'choose', recipe: next.id } : null; }
    default: return null;
  }
}

export function uiPoweredMachineModel(facts: UiPoweredMachineFacts): UiMachineModel {
  const { view, tick } = facts, { state, recipe, power, fuel, work, production } = view;
  const low = (kind: string) => facts.name(kind).toLowerCase(), source = !!power && power.need === 0 && power.gives > 0 || view.kind === 'steam_engine';
  const running = state === 'working' || state === 'low_power', product = recipe?.outputs[0], full = fullest(view), stored = full?.stock ?? 0;
  const take: UiMachineAction = { id: UI_POWERED_ACTIONS.take, label: stored > 0 ? `Take ${stored}` : 'Take', icon: 'collect', disabled: stored < 1 };
  const wanted = loadable(facts), named = wanted ?? view.inputs[0];
  const load: UiMachineAction = { id: UI_POWERED_ACTIONS.load, label: named ? `Add ${low(named.kind)}` : 'Add goods', icon: 'load', disabled: !wanted };
  const burns = fuel?.burning?.kind ?? fuel?.stock[0]?.kind ?? fuel?.accepts[0] ?? '', waiting = fuel?.stock.reduce((sum, stack) => sum + stack.count, 0) ?? 0;
  const addFuel: UiMachineAction = { id: UI_POWERED_ACTIONS.fuel, label: `Add ${low(burnable(facts) ?? burns)}`, icon: 'load', disabled: !burnable(facts) };
  const green = (action: UiMachineAction): { readonly action?: UiMachineAction } => action.disabled || !allowed(facts, action.id) ? {} : { action: { ...action, tone: 'green' } };

  const link = (links: readonly MachineLink[], stopped: boolean) => links.length ? { link: 'belt' as const, linkState: stopped ? 'stopped' as const : links.every(end => end.stuck) ? 'empty' as const : 'run' as const } : { link: 'arrow' as const, linkState: running ? 'run' as const : 'empty' as const };
  const input = (goods: MachineGoods): UiMachineGoods => ({ itemKind: goods.kind, name: facts.name(goods.kind), have: goods.stock, ...(goods.perUnit > 0 ? { need: goods.perUnit } : {}),
    words: goods.links.length ? `from ${list(goods.links.map(end => end.name))}` : `${facts.carried(goods.kind)} in your bag`, ...link(goods.links, !running), ...(view.missing.includes(goods.kind) ? { rim: 'needs' as const } : {}) });
  const output = (goods: MachineGoods): UiMachineGoods => ({ itemKind: goods.kind, name: facts.name(goods.kind), words: `${goods.stock} of ${goods.room} stored`, fill: share(goods.stock, goods.room), ...link(goods.links, state === 'output_full'), ...(state === 'output_full' && goods.stock >= goods.room ? { rim: 'full' as const } : {}) });
  const targets = [...new Map(view.outputs.flatMap(goods => goods.links).map(end => [end.id, end])).values()];

  const done = work && recipe ? share(work.endTick === null ? work.done : recipe.unitTicks - (work.endTick - tick), recipe.unitTicks) : undefined;
  const status = ((): UiMachineModel['status'] => {
    const progress = done === undefined ? {} : { progress: done }, time = work?.endTick == null ? {} : { time: uiMachineCountdown((work.endTick - tick) / AUTHORITY_HZ) };
    const missing = view.missing.map(low), lead = power ? `It needs ${round(power.need)} and gets ${round(power.has)}` : '';
    switch (state) {
      case 'working': return source && power
        ? { state: 'working', title: power.others > 0 ? 'Turning the shaft' : 'Ready to turn', text: `${round(Math.max(0, power.gives - power.others))} of ${round(power.gives)} left over.`, progress: share(power.others, power.gives), time: `${round(power.others)} of ${round(power.gives)}` }
        : product ? { state: 'working', title: `Making ${product.count} ${low(product.kind)}`, text: 'The next one starts by itself.', ...progress, ...time } : { state: 'working', title: fuel ? 'The fire burns' : 'At work', text: fuel ? 'It makes steam for the engine.' : view.description };
      case 'idle': return { state: 'waiting', title: source ? 'Nobody uses the power' : 'Nothing to do', text: source ? 'Lead a shaft to a machine.' : view.description };
      case 'needs_input': return { state: 'needs', title: missing.length && missing.length < 3 ? `Waiting for ${list(missing)}` : 'Waiting for goods', text: view.inputs.some(goods => goods.links.length) ? 'Nothing comes along the belt.' : 'Put some in, or lead a belt here.', ...progress, ...green(load) };
      case 'no_power': return { state: 'trouble', icon: 'turn', title: 'No turning power', text: `It needs ${round(power?.need ?? 0)}. Lead a shaft here from an engine or a wheel.`, ...progress };
      case 'low_power': return { state: 'trouble', icon: 'turn', title: 'Not enough turning power', text: `${lead}, so it works slower.`, ...progress, ...time };
      case 'no_fuel': return { state: 'trouble', icon: 'flame', title: burns ? `Out of ${low(burns)}` : 'The fire is out', text: fuel?.links.length ? 'Nothing comes along the belt.' : 'It burns nothing until you add some.', ...progress, ...green(addFuel) };
      case 'no_water': return { state: 'trouble', icon: 'drop', title: 'No water', text: 'It has to stand beside water.' };
      case 'output_full': return { state: 'full', title: product ? `No room for more ${low(product.kind)}` : 'No room for more', text: targets.length ? `${list(targets.map(end => end.name))} cannot take more.` : 'Take some out, or lead a belt away.', ...progress, ...green(take) };
      case 'off': return { state: 'off', title: 'Turned off', text: 'Everything in it stays where it is.', ...progress, ...green({ id: UI_POWERED_ACTIONS.on, label: 'Turn on', icon: 'play' }) };
      case 'bad_site': return { state: 'trouble', title: 'It cannot stand here', text: 'The ground below it changed. What is in it is safe.' };
    }
  })();

  const supplies: UiMachineCardPart[] = [];
  if (fuel) { const { burning } = fuel, left = burning ? share(burning.leftTicks, burning.totalTicks) : 0;
    supplies.push({ kind: 'fuel', slot: UI_POWERED_FUEL, itemKind: burns, count: waiting, head: burning ? `Burns ${uiMachineSpan(burning.leftTicks / AUTHORITY_HZ)} more` : 'Nothing burns', line: fuel.lastsTicks > 0 ? `Enough for ${uiMachineSpan(fuel.lastsTicks / AUTHORITY_HZ)}` : 'Nothing left to burn', left, state: burning ? running ? 'burn' : 'rest' : waiting ? 'new' : 'out', enough: fuel.lastsTicks > 0 }); }
  if (power && !source) {
    // A machine that stands still for another reason takes no power. That is no fault: the bar then shows what it could have.
    const short = state === 'no_power' || state === 'low_power', takes = running || short;
    supplies.push({ kind: 'supply', icon: 'turn', name: 'Turning power', value: takes ? `${round(power.has)} of ${round(power.need)}` : `Needs ${round(power.need)}`, share: share(takes ? power.has : power.gives - power.others, power.need), bar: 'power', ...(short ? { short } : {}),
      note: power.gives <= 0 ? 'Nothing turns the shaft.' : `The shaft gives ${round(power.gives)}, others use ${round(power.others)}.` });
  }
  const cards: UiMachineCard[] = [];
  if (supplies.length) cards.push({ title: 'Supplies', parts: supplies, ...(state === 'no_power' || state === 'low_power' || state === 'no_fuel' ? { rim: 'trouble' as const } : {}) });
  if (source && power) cards.push({ title: 'Power in use', icon: 'turn', parts: [{ kind: 'pair', name: 'It can give', value: round(power.gives) }, { kind: 'pair', name: 'In use now', value: round(power.others) }, { kind: 'pair', name: 'Left over', value: round(Math.max(0, power.gives - power.others)), tone: power.others > power.gives ? 'bad' : 'good' }] });
  if (recipe) cards.push({ title: 'Production', parts: [{ kind: 'pair', name: 'At full speed', value: `${round(production.perMinute)} a min` }, { kind: 'pair', name: 'Last minute', value: String(production.lastMinute), tone: production.lastMinute > 0 ? 'good' : 'warn' }, { kind: 'chart', values: production.parts }] });

  const art = HEROES[view.kind] ?? 'sawmill', still = art === 'press' ? stored ? 'ready' : 'idle' : 'idle';
  const need = view.inputs.filter(goods => goods.perUnit > 0).map(goods => `${goods.perUnit} ${low(goods.kind)}`), freeIn = belts(view.freeInputs), freeOut = belts(view.freeOutputs);
  return {
    id: `machine.${view.id}`, title: view.name, frame: 'workshop', size: 'belts',
    made: product && recipe ? { itemKind: product.kind, name: facts.name(product.kind), rate: `Makes ${product.count} every ${uiMachineSpan(recipe.unitTicks / AUTHORITY_HZ)}${need.length ? ` from ${list(need)}` : ''}`, shortRate: `${product.count} every ${uiMachineSpan(recipe.unitTicks / AUTHORITY_HZ)}`,
        ...(view.recipes.length > 1 && allowed(facts, UI_POWERED_ACTIONS.change) ? { action: { id: UI_POWERED_ACTIONS.change, label: 'Change', icon: 'swap' as const } } : {}) }
      : { icon: source ? 'turn' : fuel ? 'flame' : 'gear', name: source ? 'Turning power' : fuel ? 'Steam' : view.name, rate: source && power ? `Gives up to ${round(power.gives)}` : fuel ? `Burns ${list(fuel.accepts.map(low))}` : view.description },
    status, inputs: fuel && !view.inputs.length ? [{ itemKind: burns, name: facts.name(burns), have: waiting, words: fuel.links.length ? `from ${list(fuel.links.map(end => end.name))}` : `${fuel.accepts.reduce((sum, kind) => sum + facts.carried(kind), 0)} in your bag`, ...link(fuel.links, !running) }] : view.kind === 'steam_engine' ? [{ icon: 'flame', name: 'Steam', words: 'from the boiler', link: 'pipe', linkState: running ? 'run' : 'empty' }] : view.inputs.map(input),
    outputs: source && power ? [{ icon: 'turn', name: 'Turning power', words: `${round(power.others)} of ${round(power.gives)} in use`, fill: share(power.others, power.gives), fillBar: 'power', link: 'shaft', linkState: running ? 'run' : 'stopped' }] : fuel && !view.outputs.length ? [{ icon: 'flame', name: 'Steam', words: 'to the engine', link: 'pipe', linkState: running ? 'run' : 'empty' }] : view.outputs.map(output),
    goesTo: source && power ? power.users.slice(0, 3).map(user => ({ words: `${user.name} ${round(user.need)}` })) : targets.slice(0, 2).map(end => ({ words: `to ${end.name}`, ...(end.stuck ? { warn: true } : {}) })),
    ...(freeIn ? { freeIn } : {}), ...(freeOut ? { freeOut } : {}),
    hero: { art, state: running ? 'run' : state === 'no_power' && art !== 'steam_engine' ? 'blocked' : still, room: 'shop', lit: state !== 'off' }, caption: facts.note ?? view.description, ...(facts.note === undefined ? {} : { note: facts.note }),
    cards, controls: { left: [view.enabled ? { id: UI_POWERED_ACTIONS.off, label: 'Turn off', icon: 'lever' as const } : { id: UI_POWERED_ACTIONS.on, label: 'Turn on', icon: 'play' as const }].filter(({ id }) => allowed(facts, id)), right: [...(fuel ? [addFuel] : []), ...(view.inputs.length ? [load] : []), ...(view.outputs.length && allowed(facts, UI_POWERED_ACTIONS.take) ? [take] : [])] },
    running,
  };
}
