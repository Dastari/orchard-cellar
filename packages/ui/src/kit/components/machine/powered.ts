import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { PICKS } from '@orchard/sim/automation';
import type { Command, MachineGoods, MachineLink, MachineView } from '@orchard/sim/automation';
import type { ItemStack } from '@orchard/sim';
import { uiCarrierModel, uiIsCarrier } from './carriers.js';
import { uiMachineCountdown, uiMachineSpan, type UiMachineAction, type UiMachineCard, type UiMachineCardPart, type UiMachineGoods, type UiMachineHero, type UiMachineHeroArt, type UiMachineModel, type UiMachineWorldPicture } from './model.js';
import { list, round, share } from './words.js';

/** The windows of the machines of a workshop: what the simulation says about one, turned into plain data. Every number
 * is the simulation's own. */
export interface UiPoweredMachineFacts {
  readonly view: MachineView;
  /** The tick of the view, for the time that is left. */ readonly tick: number;
  /** False for somebody without a watch or a clock in the room: bars and words, but no time that is left. */ readonly clock?: boolean;
  readonly name: (itemKind: string) => string;
  /** How many the player carries. */ readonly carried: (itemKind: string) => number;
  /** What the player may do with it. Left out for its owner. */ readonly may?: (op: 'withdraw' | 'start' | 'stop' | 'choose' | 'remove' | 'pick') => boolean;
  /** Whether the player may put this in. */ readonly mayLoad?: (itemKind: string, store: 'input' | 'fuel') => boolean;
  /** One line in place of the description. */ readonly note?: string;
  /** The group a sorter would take a kind for, such as every metal. */ readonly groupOf?: (itemKind: string) => { readonly tag: string; readonly name: string } | null;
  /** How it stands in the world. A machine without a drawing of its own shows this. */ readonly look?: UiMachineWorldPicture;
  /** What the player carries, for a machine that takes anything: it gets the backpack beside it. */ readonly bag?: readonly (ItemStack | null)[];
  /** Double speed for ten minutes: whether it can be used here, or runs now. */ readonly boost?: 'ready' | 'on';
  /** Who works at it, and the button that leads there. */ readonly staff?: { readonly label: string; readonly line?: string };
  /** The round button with the wrench is open: taking it down, double speed and staff. */ readonly tools?: boolean;
}
export const UI_POWERED_ACTIONS = { on: 'on', off: 'off', take: 'take', load: 'load', fuel: 'fuel', change: 'change', crank: 'crank', tools: 'tools', remove: 'remove', boost: 'boost', staff: 'staff', put: 'put', group: 'group', clear: 'clear' } as const;
/** The place in the window that shows the fuel. */
export const UI_POWERED_FUEL = 'fuel';
/** The machines that have a drawing. A mill saws like the sawmill; the engine's drawing shows its boiler too. */
const HEROES: Readonly<Record<string, UiMachineHeroArt>> = { sawmill: 'sawmill', mill: 'sawmill', press: 'press', steam_engine: 'steam_engine', boiler: 'steam_engine' };
const SOURCES: ReadonlySet<string> = new Set(['steam_engine', 'wheel', 'jar', 'windmill', 'horse_walk', 'hand_crank']);
const atWork = ({ state }: MachineView) => state === 'working' || state === 'low_power';
const belts = (count: number) => count > 0 ? `Room for ${count} more belt${count === 1 ? '' : 's'}` : undefined;

/** Whether the crank of a machine that is worked by hand does anything now. */
const canTurn = (view: MachineView) => view.type === 'hand_crank' ? view.enabled && view.state !== 'bad_site' && (view.charge?.leftTicks ?? 0) < (view.charge?.totalTicks ?? 0)
  : view.turns !== null && view.enabled && view.state !== 'needs_input' && view.state !== 'output_full' && view.state !== 'bad_site';
/** Whether a stack from the backpack can go into a store. */
export const uiMachineTakes = ({ view, mayLoad }: UiPoweredMachineFacts, { itemKind }: ItemStack): boolean => view.pick ? view.pick.length < PICKS && !view.pick.some(({ told }) => told === itemKind) && mayLoad?.(itemKind, 'input') !== false
  : view.type === 'store' && !view.pipes && view.room > 0 && mayLoad?.(itemKind, 'input') !== false;
/** What goes through pipes never passes through a hand. */
const solid = (goods: readonly MachineGoods[]) => goods.filter(({ medium }) => medium === 'item');
const fullest = (view: MachineView) => solid(view.outputs).sort((a, b) => b.stock - a.stock)[0];
/** What the player can put in: a kind that is missing first. */
const loadable = ({ view, carried, mayLoad }: UiPoweredMachineFacts) => solid(view.inputs).filter(goods => goods.perUnit > 0 && goods.stock < goods.room && carried(goods.kind) > 0 && mayLoad?.(goods.kind, 'input') !== false)
  .sort((a, b) => Number(view.missing.includes(b.kind)) - Number(view.missing.includes(a.kind)))[0];
const burnable = ({ view: { fuel }, carried, mayLoad }: UiPoweredMachineFacts) => fuel && fuel.stock.reduce((sum, stack) => sum + stack.count, 0) < fuel.room ? fuel.accepts.find(kind => carried(kind) > 0 && mayLoad?.(kind, 'fuel') !== false) : undefined;

const RIGHTS: Readonly<Record<string, 'withdraw' | 'start' | 'stop' | 'choose' | 'remove'>> = { on: 'start', off: 'stop', take: 'withdraw', change: 'choose', remove: 'remove' };
const allowed = ({ may }: UiPoweredMachineFacts, action: string) => { const right = RIGHTS[action]; return right === undefined || may?.(right) !== false; };

const told = ({ pick }: MachineView): readonly string[] => pick?.map(entry => entry.told) ?? [];
/** The whole group of the kind a sorter was told last. Null when that already is one, or belongs to none. */
export function uiSorterGroup({ view, groupOf }: UiPoweredMachineFacts): { readonly tag: string; readonly name: string } | null {
  const last = view.pick?.at(-1);
  return last && last.group === null ? groupOf?.(last.kind) ?? null : null;
}
/** The one command a button or a place of the window sends, or null when there is nothing to do. `of` is the stack that
 * was pressed: one in the machine for `take`, one in the backpack for `put`. */
export function uiPoweredCommand(action: string, facts: UiPoweredMachineFacts, of?: ItemStack | null): Exclude<Command, { op: 'place' }> | null {
  const { view, carried } = facts, { id } = view;
  if (!allowed(facts, action)) return null;
  // What a sorter is told is its own right, and no goods change hands.
  if (facts.view.pick && (of || action === UI_POWERED_ACTIONS.group || action === UI_POWERED_ACTIONS.clear) && facts.may?.('pick') === false) return null;
  // A belt and a store keep what is in them where others keep what they need.
  const store = uiIsCarrier(view) ? 'input' as const : 'output' as const;
  switch (action) {
    case UI_POWERED_ACTIONS.crank: return canTurn(view) ? { id, op: 'crank' } : null;
    case UI_POWERED_ACTIONS.remove: return { id, op: 'remove' };
    case UI_POWERED_ACTIONS.boost: return facts.boost === 'ready' ? { id, op: 'boost' } : null;
    case UI_POWERED_ACTIONS.put: if (view.pick) return of && uiMachineTakes(facts, of) ? { id, op: 'pick', pick: [...told(view), of.itemKind] } : null; return of && uiMachineTakes(facts, of) ? { id, op: 'deposit', store: 'input', stack: { kind: of.itemKind, count: Math.min(view.room, of.quantity) } } : null;
    case UI_POWERED_ACTIONS.group: { const group = uiSorterGroup(facts); return group ? { id, op: 'pick', pick: [...told(view).slice(0, -1).filter(name => name !== `tag:${group.tag}`), `tag:${group.tag}`] } : null; }
    case UI_POWERED_ACTIONS.clear: return view.pick?.length ? { id, op: 'pick', pick: [] } : null;
    case UI_POWERED_ACTIONS.on: return { id, op: 'start' };
    case UI_POWERED_ACTIONS.off: return { id, op: 'stop' };
    case UI_POWERED_ACTIONS.take: { if (view.pick && of) { const at = view.pick.findIndex(({ kind }) => kind === of.itemKind); return at < 0 ? null : { id, op: 'pick', pick: told(view).filter((_, index) => index !== at) }; } if (of) return { id, op: 'withdraw', store, stack: { kind: of.itemKind, count: of.quantity } }; const goods = fullest(view); return goods && goods.stock > 0 ? { id, op: 'withdraw', store, stack: { kind: goods.kind, count: goods.stock } } : null; }
    case UI_POWERED_ACTIONS.load: { const goods = loadable(facts); return goods ? { id, op: 'deposit', store: 'input', stack: { kind: goods.kind, count: Math.min(goods.room - goods.stock, carried(goods.kind)) } } : null; }
    case UI_POWERED_ACTIONS.fuel: { const kind = burnable(facts); if (!kind) return null; const waiting = view.fuel!.stock.reduce((sum, stack) => sum + stack.count, 0); return { id, op: 'deposit', store: 'fuel', stack: { kind, count: Math.min(view.fuel!.room - waiting, carried(kind)) } }; }
    case UI_POWERED_ACTIONS.change: { const { recipes } = view, at = recipes.findIndex(recipe => recipe.id === (view.chosen ?? view.recipe?.id)), next = recipes[(at + 1) % recipes.length]; return next ? { id, op: 'choose', recipe: next.id } : null; }
    default: return null;
  }
}

/** The model of the window: what the machine does, and the round button for what is done with it now and then. */
export function uiPoweredMachineModel(facts: UiPoweredMachineFacts): UiMachineModel {
  const model = uiIsCarrier(facts.view) ? uiCarrierModel(facts) : engineModel(facts), { boost, staff } = facts, remove = allowed(facts, UI_POWERED_ACTIONS.remove);
  if (!remove && !boost && !staff) return model;
  if (!facts.tools) return { ...model, controls: { ...model.controls, left: [...model.controls.left, { id: UI_POWERED_ACTIONS.tools, label: 'More', icon: 'wrench', round: true }] } };
  const more: UiMachineAction[] = [...(boost ? [{ id: UI_POWERED_ACTIONS.boost, label: boost === 'on' ? 'Double speed is on' : 'Double speed', icon: 'clock' as const, disabled: boost === 'on' }] : []), ...(staff ? [{ id: UI_POWERED_ACTIONS.staff, label: staff.label, icon: 'list' as const }] : [])];
  return { ...model, ...(staff?.line ? { caption: staff.line, note: staff.line } : {}),
    ...(remove ? { status: { state: 'trouble' as const, title: 'Take it down?', text: 'Its parts and goods go into your bag.', action: { id: UI_POWERED_ACTIONS.remove, label: 'Take down', icon: 'cross' as const, tone: 'red' as const } } } : {}),
    controls: { left: [{ id: UI_POWERED_ACTIONS.tools, label: 'Back', icon: 'left', round: true }], right: more, touch: more } };
}
/** How the machine looks in the well: its own drawing, or the way it stands in the world. */
export function uiMachineHero(facts: UiPoweredMachineFacts, drawn?: Omit<UiMachineHero, 'art'> & { readonly art: UiMachineHeroArt }): UiMachineHero {
  const { view, look } = facts;
  return drawn ?? { art: 'world', ...(look ? { world: look } : {}), state: atWork(view) ? 'run' : 'idle', room: 'shop', lit: view.state !== 'off' };
}
/** The machines that work, burn or turn. */
function engineModel(facts: UiPoweredMachineFacts): UiMachineModel {
  const { view, tick, clock } = facts, { state, recipe, power, fuel, work, production } = view;
  const low = (kind: string) => facts.name(kind).toLowerCase(), source = view.type !== null && SOURCES.has(view.type), feed = view.type === 'horse_walk', crankable = view.turns !== null || view.type === 'hand_crank', hand = view.turns !== null;
  const running = atWork(view), product = recipe?.outputs[0], full = fullest(view), stored = full?.stock ?? 0;
  const take: UiMachineAction = { id: UI_POWERED_ACTIONS.take, label: stored > 0 ? `Take ${stored}` : 'Take', icon: 'collect', disabled: stored < 1 };
  const wanted = loadable(facts), named = wanted ?? view.inputs[0];
  const load: UiMachineAction = { id: UI_POWERED_ACTIONS.load, label: named ? `Add ${low(named.kind)}` : 'Add goods', icon: 'load', disabled: !wanted };
  const burns = fuel?.burning?.kind ?? fuel?.stock[0]?.kind ?? fuel?.accepts.find(kind => facts.carried(kind) > 0) ?? fuel?.accepts[0] ?? '', waiting = fuel?.stock.reduce((sum, stack) => sum + stack.count, 0) ?? 0;
  const addFuel: UiMachineAction = { id: UI_POWERED_ACTIONS.fuel, label: `Add ${low(burnable(facts) ?? burns)}`, icon: 'load', disabled: !burnable(facts) };
  const green = (action: UiMachineAction): { readonly action?: UiMachineAction } => action.disabled || !allowed(facts, action.id) ? {} : { action: { ...action, tone: 'green' } };

  const link = (links: readonly MachineLink[], stopped: boolean) => links.length ? { link: 'belt' as const, linkState: stopped ? 'stopped' as const : links.every(end => end.stuck) ? 'empty' as const : 'run' as const } : { link: 'arrow' as const, linkState: running ? 'run' as const : 'empty' as const };
  const input = (goods: MachineGoods): UiMachineGoods => ({ itemKind: goods.kind, name: facts.name(goods.kind), have: goods.stock, ...(goods.perUnit > 0 ? { need: goods.perUnit } : {}),
    words: goods.links.length ? `from ${list(goods.links.map(end => end.name))}` : goods.medium === 'liquid' ? 'wants a pipe' : `${facts.carried(goods.kind)} in your bag`, ...link(goods.links, !running), ...(view.missing.includes(goods.kind) ? { rim: 'needs' as const } : {}) });
  const output = (goods: MachineGoods): UiMachineGoods => ({ itemKind: goods.kind, name: facts.name(goods.kind), words: `${goods.stock} of ${goods.room} stored`, fill: share(goods.stock, goods.room), ...link(goods.links, state === 'output_full'), ...(state === 'output_full' && goods.stock >= goods.room ? { rim: 'full' as const } : {}) });
  const targets = [...new Map(view.outputs.flatMap(goods => goods.links).map(end => [end.id, end])).values()];

  const done = work && recipe ? share(work.endTick === null ? work.done : recipe.unitTicks - (work.endTick - tick), recipe.unitTicks) : undefined;
  const status = ((): UiMachineModel['status'] => {
    const progress = done === undefined ? {} : { progress: done }, time = work?.endTick == null || clock === false ? {} : { time: uiMachineCountdown((work.endTick - tick) / AUTHORITY_HZ) };
    const missing = view.missing.map(low), lead = power ? `It needs ${round(power.need)} and gets ${round(power.has)}` : '';
    switch (state) {
      case 'working': return source && power
        ? { state: 'working', title: power.others > 0 ? 'Turning the shaft' : 'Ready to turn', text: `${round(Math.max(0, power.gives - power.others))} of ${round(power.gives)} left over.`, progress: share(power.others, power.gives), time: `${round(power.others)} of ${round(power.gives)}` }
        : product ? { state: 'working', title: view.type === 'pump' ? `Pumping ${low(product.kind)}` : `Making ${product.count} ${low(product.kind)}`, text: view.type === 'pump' ? 'It goes through the pipe.' : 'The next one starts by itself.', ...progress, ...time } : { state: 'working', title: fuel ? 'The fire burns' : 'At work', text: fuel ? 'It makes steam for the engine.' : view.description };
      case 'idle': if (hand) return { state: 'ready', title: 'Ready to turn', text: 'Every turn of the crank works on it.', progress: done ?? 0 }; return { state: 'waiting', title: source ? 'Nobody uses the power' : 'Nothing to do', text: source ? power?.users.length ? 'The machines on it have nothing to do.' : 'Lead a shaft to a machine.' : view.description };
      case 'needs_input': return { state: 'needs', title: missing.length && missing.length < 3 ? `Waiting for ${list(missing)}` : 'Waiting for goods', text: view.inputs.some(goods => goods.medium === 'liquid' && view.missing.includes(goods.kind)) ? 'It comes through a pipe.' : view.inputs.some(goods => goods.links.length) ? 'Nothing comes along the belt.' : 'Put some in, or lead a belt here.', ...progress, ...green(load) };
      case 'no_power': return { state: 'trouble', icon: 'turn', title: 'No turning power', text: `It needs ${round(power?.need ?? 0)}. Lead a shaft here from an engine or a wheel.`, ...progress };
      case 'low_power': return { state: 'trouble', icon: 'turn', title: 'Not enough turning power', text: `${lead}, so it works slower.`, ...progress, ...time };
      case 'overloaded': return { state: 'trouble', icon: 'turn', title: 'Too much for it', text: 'What stands behind it needs more turning power than it can carry.' };
      case 'no_fuel': return { state: 'trouble', icon: 'flame', ...(feed ? { icon: 'bag' as const } : {}), title: feed ? 'The horse is hungry' : burns ? `Out of ${low(burns)}` : 'The fire is out', text: fuel?.links.length ? 'Nothing comes along the belt.' : feed ? 'It walks again once it has eaten.' : 'It burns nothing until you add some.', ...progress, ...green(addFuel) };
      case 'no_water': return { state: 'trouble', icon: 'drop', title: 'No water', text: view.type === 'wheel' || view.type === 'pump' ? 'Its back has to stand in water.' : view.boils ? 'It has to stand beside water, or get it through a pipe.' : 'It has to stand beside water.' };
      case 'no_charge': if (view.type === 'hand_crank') return { state: 'needs', icon: 'turn', title: 'Nobody turns it', text: 'Every turn of the crank keeps it going for a while.' }; return { state: 'needs', icon: 'turn', title: 'The jar is empty', text: 'Cast Charge at it, or let a Thunderhead stand over it.' };
      case 'output_full': return { state: 'full', title: product ? `No room for more ${low(product.kind)}` : 'No room for more', text: targets.length ? `${list(targets.map(end => end.name))} cannot take more.` : product && view.outputs.some(goods => goods.medium === 'liquid') ? 'Lead a pipe away.' : 'Take some out, or lead a belt away.', ...progress, ...green(take) };
      case 'off': return { state: 'off', title: 'Turned off', text: 'Everything in it stays where it is.', ...progress, ...green({ id: UI_POWERED_ACTIONS.on, label: 'Turn on', icon: 'play' }) };
      case 'bad_site': return { state: 'trouble', title: 'It cannot stand here', text: 'The ground below it changed. What is in it is safe.' };
    }
  })();

  const supplies: UiMachineCardPart[] = [];
  if (fuel) { const { burning } = fuel, left = burning ? share(burning.leftTicks, burning.totalTicks) : 0;
    supplies.push({ kind: 'fuel', slot: UI_POWERED_FUEL, itemKind: burns, count: waiting, head: feed ? burning ? clock === false ? 'It has eaten' : `Walks ${uiMachineSpan(burning.leftTicks / AUTHORITY_HZ)} more` : 'It has not eaten' : burning ? clock === false ? 'Burning' : `Burns ${uiMachineSpan(burning.leftTicks / AUTHORITY_HZ)} more` : 'Nothing burns', line: fuel.lastsTicks > 0 ? clock === false ? waiting ? `${waiting} ${low(burns)} waiting` : 'The last piece' : `Enough for ${uiMachineSpan(fuel.lastsTicks / AUTHORITY_HZ)}` : feed ? 'No feed left' : 'Nothing left to burn', left, state: burning ? running ? 'burn' : 'rest' : waiting ? 'new' : 'out', enough: fuel.lastsTicks > 0 }); }
  if (view.boils && (view.boils.stock > 0 || view.boils.links.length > 0)) supplies.push({ kind: 'supply', icon: 'drop', name: `${facts.name(view.boils.kind)} from the pipe`, value: `${view.boils.stock} of ${view.boils.room}`, share: share(view.boils.stock, view.boils.room), bar: 'work', note: `One boils away with every ${burns ? low(burns) : 'fire'}.` });
  if (view.charge) { const { leftTicks, totalTicks } = view.charge;
    supplies.push({ kind: 'supply', icon: 'turn', name: view.type === 'hand_crank' ? 'Turns by itself for' : 'Storm in the jar', value: leftTicks <= 0 ? 'Empty' : clock === false ? 'Charged' : uiMachineSpan(leftTicks / AUTHORITY_HZ), share: share(leftTicks, totalTicks), bar: 'power', ...(leftTicks > 0 ? {} : { short: true }),
      note: leftTicks <= 0 ? view.type === 'hand_crank' ? 'It waits for a hand.' : 'It waits for lightning.' : running ? 'It runs down while a machine uses it.' : 'It keeps while no machine uses it.' }); }
  if (power && !source) {
    // A machine that stands still for another reason takes no power. That is no fault: the bar then shows what it could have.
    const short = state === 'no_power' || state === 'low_power', takes = running || short;
    supplies.push({ kind: 'supply', icon: 'turn', name: 'Turning power', value: takes ? `${round(power.has)} of ${round(power.need)}` : `Needs ${round(power.need)}`, share: share(takes ? power.has : power.gives - power.others, power.need), bar: 'power', ...(short ? { short } : {}),
      note: power.gives <= 0 ? 'Nothing turns the shaft.' : `The shaft gives ${round(power.gives)}, others use ${round(power.others)}.` });
  }
  const cards: UiMachineCard[] = [];
  if (supplies.length) cards.push({ title: 'Supplies', parts: supplies, ...(state === 'no_power' || state === 'low_power' || state === 'no_fuel' ? { rim: 'trouble' as const } : {}) });
  if (source && power) cards.push({ title: 'Power in use', icon: 'turn', parts: [{ kind: 'pair', name: 'It can give', value: round(power.gives) }, { kind: 'pair', name: 'In use now', value: round(power.others) }, { kind: 'pair', name: 'Left over', value: round(Math.max(0, power.gives - power.others)), tone: power.others > power.gives ? 'bad' : 'good' }] });
  if (recipe) cards.push({ title: 'Production', parts: [hand ? { kind: 'pair', name: 'Turns each time', value: String(view.turns) } : { kind: 'pair', name: 'At full speed', value: `${round(production.perMinute)} a min` }, { kind: 'pair', name: 'Last minute', value: String(production.lastMinute), tone: production.lastMinute > 0 ? 'good' : 'warn' }, { kind: 'chart', values: production.parts }] });

  const art = HEROES[view.kind], still = art === 'press' ? stored ? 'ready' : 'idle' : 'idle';
  const need = view.inputs.filter(goods => goods.perUnit > 0).map(goods => `${goods.perUnit} ${low(goods.kind)}`), freeIn = belts(view.freeInputs), freeOut = belts(view.freeOutputs);
  const onOff = [view.enabled ? { id: UI_POWERED_ACTIONS.off, label: 'Turn off', icon: 'lever' as const } : { id: UI_POWERED_ACTIONS.on, label: 'Turn on', icon: 'play' as const }].filter(({ id }) => allowed(facts, id));
  const right = [...(fuel ? [addFuel] : []), ...(solid(view.inputs).length ? [load] : []), ...(solid(view.outputs).length && allowed(facts, UI_POWERED_ACTIONS.take) ? [take] : [])];
  // A machine that is worked by hand has its crank where the thumb is; the other two shrink to their symbols on a phone.
  const crank: UiMachineAction = { id: UI_POWERED_ACTIONS.crank, label: 'Crank', icon: 'turn', disabled: !canTurn(view), ...(canTurn(view) ? { tone: 'green' as const } : {}) };
  const every = recipe && (hand ? `${view.turns} turns make ${product?.count}` : `Makes ${product?.count} every ${uiMachineSpan(recipe.unitTicks / AUTHORITY_HZ)}`);
  return {
    id: `machine.${view.id}`, title: view.name, frame: 'workshop', size: 'belts',
    made: product && recipe ? { itemKind: product.kind, name: facts.name(product.kind), rate: `${every}${need.length ? ` from ${list(need)}` : ''}`, shortRate: hand ? `${view.turns} turns for ${product.count}` : `${product.count} every ${uiMachineSpan(recipe.unitTicks / AUTHORITY_HZ)}`,
        ...(view.recipes.length > 1 && allowed(facts, UI_POWERED_ACTIONS.change) ? { action: { id: UI_POWERED_ACTIONS.change, label: 'Change', icon: 'swap' as const } } : {}) }
      : { icon: source ? 'turn' : fuel ? 'flame' : 'gear', name: source ? 'Turning power' : fuel ? 'Steam' : view.name, rate: source && power ? `Gives up to ${round(power.gives)}` : fuel ? `Burns ${list(fuel.accepts.map(low))}` : view.description },
    status, inputs: fuel && !view.inputs.length ? [{ itemKind: burns, name: facts.name(burns), have: waiting, words: fuel.links.length ? `from ${list(fuel.links.map(end => end.name))}` : `${fuel.accepts.reduce((sum, kind) => sum + facts.carried(kind), 0)} in your bag`, ...link(fuel.links, !running) }] : view.type === 'steam_engine' ? [{ icon: 'flame', name: 'Steam', words: 'from the boiler', link: 'pipe', linkState: running ? 'run' : 'empty' }] : view.type === 'jar' ? [{ icon: 'turn', name: 'Lightning', words: 'from a spell', link: 'pipe', linkState: view.charge?.leftTicks ? 'run' : 'empty' }] : view.type === 'windmill' ? [{ icon: 'turn', name: 'Wind', words: `gives ${round(power?.sources.find(end => end.id === view.id)?.gives ?? 0)} now`, link: 'pipe', linkState: running ? 'run' : 'empty' }] : view.type === 'hand_crank' ? [{ icon: 'turn', name: 'Your hands', words: view.charge?.leftTicks ? 'keep it going' : 'at the crank', link: 'pipe', linkState: running ? 'run' : 'empty' }] : view.type === 'wheel' ? [{ icon: 'drop', name: 'Water', words: state === 'no_water' ? 'none behind it' : 'runs behind it', link: 'pipe', linkState: state === 'no_water' || state === 'off' ? 'empty' : 'run' }] : view.inputs.map(input),
    outputs: source && power ? [{ icon: 'turn', name: 'Turning power', words: `${round(power.others)} of ${round(power.gives)} in use`, fill: share(power.others, power.gives), fillBar: 'power', link: 'shaft', linkState: running ? 'run' : 'stopped' }] : fuel && !view.outputs.length ? [{ icon: 'flame', name: 'Steam', words: 'to the engine', link: 'pipe', linkState: running ? 'run' : 'empty' }] : view.outputs.map(output),
    goesTo: source && power ? power.users.slice(0, 3).map(user => ({ words: `${user.name} ${round(user.need)}` })) : targets.slice(0, 2).map(end => ({ words: `to ${end.name}`, ...(end.stuck ? { warn: true } : {}) })),
    ...(freeIn ? { freeIn } : {}), ...(freeOut ? { freeOut } : {}),
    hero: uiMachineHero(facts, art && { art, state: running ? 'run' : state === 'no_power' && art !== 'steam_engine' ? 'blocked' : still, room: 'shop', lit: state !== 'off' }), caption: facts.note ?? view.description, ...(facts.note === undefined ? {} : { note: facts.note }),
    cards, controls: crankable ? { left: view.enabled ? [] : onOff, right: [...right, crank], touch: [...(view.enabled ? right.map(action => ({ ...action, round: true })) : onOff), crank] } : { left: onOff, right },
    running,
  };
}
