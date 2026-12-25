import type { ItemStack } from '@orchard/sim';
import type { MachineLink, MachineView } from '@orchard/sim/automation';
import type { UiMachineAction, UiMachineCard, UiMachineGoods, UiMachineModel, UiMachineWorldPicture } from './model.js';
import { UI_POWERED_ACTIONS, uiMachineHero, uiSorterGroup, type UiPoweredMachineFacts } from './powered.js';
import { PICKS } from '@orchard/sim/automation';
import { list, named, round, share } from './words.js';

/** The windows of everything that carries or keeps: belts, shafts, bins, hoppers, loaders and freight cars. They use the
 * frame and the parts of the machines that work. */
export const uiIsCarrier = ({ type }: Pick<MachineView, 'type'>): boolean => type === 'belt' || type === 'store' || type === 'shaft' || type === 'pipe';
/** The places of a store or a freight car in its window: `hold:0`, `hold:1` and so on. */
export const UI_HOLD_PLACES = 9;
const places = (count: number) => Array.from({ length: count }, (_, index) => `hold:${index}`);
/** What lies in the places, the most first. */
export const uiMachineHold = ({ outputs, type, pick, pipes }: MachineView): readonly ItemStack[] => pick ? pick.map(({ kind }) => ({ itemKind: kind, quantity: 1 })) : type !== 'store' || pipes ? []
  : outputs.filter(({ stock }) => stock > 0).map(({ kind, stock }) => ({ itemKind: kind, quantity: stock })).sort((a, b) => b.quantity - a.quantity);

const ends = (links: readonly MachineLink[]) => named(links.map(({ name }) => name));
const space = (held: number, room: number, note: string): UiMachineCard => ({ title: 'Room', icon: 'box', parts: [{ kind: 'supply', icon: 'box', name: 'In it', value: `${held} of ${room}`, share: share(held, room), bar: held >= room ? 'full' : 'work', note }] });

export function uiCarrierModel(facts: UiPoweredMachineFacts): UiMachineModel {
  const { view } = facts, { state, power, production, from, to } = view, may = (right: 'withdraw' | 'start' | 'stop') => facts.may?.(right) !== false;
  const low = (kind: string) => facts.name(kind).toLowerCase(), held = view.outputs.filter(({ stock }) => stock > 0), first = held[0], total = held.reduce((sum, { stock }) => sum + stock, 0);
  const running = state === 'working' || state === 'overloaded', take: UiMachineAction = { id: UI_POWERED_ACTIONS.take, label: total > 0 ? `Take ${Math.max(...held.map(({ stock }) => stock))}` : 'Take', icon: 'collect', disabled: total < 1 };
  const onOff: UiMachineAction[] = view.enabled ? may('stop') ? [{ id: UI_POWERED_ACTIONS.off, label: 'Turn off', icon: 'lever' }] : [] : may('start') ? [{ id: UI_POWERED_ACTIONS.on, label: 'Turn on', icon: 'play' }] : [];
  const base = { id: `machine.${view.id}`, title: view.name, frame: 'workshop' as const, running, caption: facts.note ?? view.description, ...(facts.note === undefined ? {} : { note: facts.note }) };
  const stopped = ((): UiMachineModel['status'] | null => state === 'off' ? { state: 'off', title: 'Turned off', text: view.type === 'shaft' ? 'It turns nothing.' : 'Everything in it stays where it is.', ...(onOff[0] ? { action: { ...onOff[0], tone: 'green' } } : {}) }
    : state === 'bad_site' ? { state: 'trouble', title: 'It cannot stand here', text: 'The ground below it changed. What is in it is safe.' } : null)();

  if (view.type === 'shaft') {
    const { gives, others, users, sources } = power ?? { gives: 0, others: 0, users: [], sources: [] }, turns = sources.some(({ stuck }) => !stuck);
    return { ...base, size: 'belts', inputTitle: 'From', outputTitle: 'To',
      status: stopped ?? (state === 'overloaded' ? { state: 'trouble', icon: 'turn', title: users.reduce((sum, { need }) => sum + need, 0) > gives ? 'Too little power' : 'Too much for it', text: users.reduce((sum, { need }) => sum + need, 0) > gives ? `The machines want ${round(others)}, and there is ${round(gives)}. All work slower.` : `It carries ${round(power?.has ?? 0)}, and the machines behind it need more.` }
        : running ? { state: 'working', icon: 'turn', title: 'Turning', text: `${round(Math.max(0, gives - others))} of ${round(gives)} left over.`, progress: share(others, gives), time: `${round(others)} of ${round(gives)}` }
        : !sources.length ? { state: 'needs', icon: 'turn', title: 'Nothing turns it', text: 'Join it to a wheel, a mill, a horse walk or an engine.' }
        : !turns ? { state: 'trouble', icon: 'turn', title: `${ends(sources)} stands still`, text: 'Look what it wants: water, fuel, feed or a hand.' }
        : { state: 'waiting', icon: 'turn', title: 'Nobody uses the power', text: users.length ? 'The machines on it have nothing to do.' : 'Lead it to a machine.' }),
      inputs: sources.length ? sources.slice(0, 3).map(source => ({ icon: 'turn', name: source.name, words: source.stuck ? 'stands still' : `gives ${round(source.gives)}`, ...(source.stuck ? { tone: 'warn' as const } : {}), link: 'shaft', linkState: running ? 'run' : 'stopped' }))
        : [{ icon: 'turn', name: 'Nothing yet', words: 'no wheel, no engine', link: 'shaft', linkState: 'stopped' }],
      outputs: [{ icon: 'turn', name: 'Turning power', words: `${round(others)} of ${round(gives)} in use`, fill: share(others, gives), fillBar: 'power', link: 'shaft', linkState: running ? 'run' : 'stopped' }],
      goesTo: users.slice(0, 3).map(user => ({ words: `${user.name} ${round(user.need)}` })), hero: uiMachineHero(facts),
      cards: [{ title: 'Power in use', icon: 'turn', parts: [{ kind: 'pair', name: 'It can give', value: round(gives) }, { kind: 'pair', name: 'In use now', value: round(others) }, { kind: 'pair', name: 'Left over', value: round(Math.max(0, gives - others)), tone: others > gives ? 'bad' : 'good' }] }],
      controls: { left: onOff, right: [] } };
  }
  if (view.pipes) return pipesModel(facts, base, stopped, onOff, total);
  if (view.pick) { const { pick } = view, group = uiSorterGroup(facts), chosen = pick.map(entry => entry.group === null ? low(entry.kind) : `all ${entry.group}`), choose = facts.bag !== undefined;
    return { ...base, size: 'full', grid: places(PICKS), inputTitle: 'Straight on', inputs: [], outputs: [],
      status: stopped ?? (state === 'output_full' ? { state: 'full', title: first ? `The ${low(first.kind)} cannot go on` : 'It cannot go on', text: 'The belt on its side is full, or there is none.', ...(may('withdraw') ? { action: { ...take, tone: 'green' } } : {}) }
        : !pick.length ? { state: 'needs', title: 'Nothing is chosen', text: choose ? 'Press goods in your backpack: they go straight on, all others to the sides.' : 'Everything goes to the sides.' }
        : { state: running ? 'working' : 'ready', title: first && running ? `Sorting ${low(first.kind)}` : 'It sorts', text: `Straight on: ${list(chosen)}. All others to the sides.` }),
      hero: uiMachineHero(facts), cards: [{ title: 'Belts', icon: 'swap', parts: [{ kind: 'pair', name: 'From', value: from.length ? ends(from) : 'nothing' }, { kind: 'pair', name: 'To', value: to.length ? ends(to) : 'nothing' }] },
        { title: 'Carried', parts: [{ kind: 'pair', name: 'At full speed', value: `${round(production.perMinute)} a min` }, { kind: 'pair', name: 'Last minute', value: String(production.lastMinute), tone: production.lastMinute > 0 ? 'good' : 'warn' }] }],
      controls: { left: onOff, right: choose ? [{ id: UI_POWERED_ACTIONS.group, label: group ? `All ${group.name}` : 'Whole group', icon: 'list', disabled: !group }, { id: UI_POWERED_ACTIONS.clear, label: 'Clear', icon: 'cross', disabled: !pick.length }] : [] } }; }
  if (view.type === 'belt') return { ...base, size: 'belts', inputTitle: 'From', outputTitle: 'On it',
    status: stopped ?? (state === 'output_full' ? { state: 'full', title: first ? `The ${low(first.kind)} cannot go on` : 'It cannot go on', text: to.length ? `${ends(to)} cannot take it now.` : 'The belt ends here. Lead it to a machine or a bin.', ...(may('withdraw') ? { action: { ...take, tone: 'green' } } : {}) }
      : first ? { state: 'working', title: `Carrying ${low(first.kind)}`, text: to.length ? `It goes to ${ends(to)}.` : 'It goes on to the end of the belt.' }
      : { state: 'waiting', title: 'Nothing on it', text: from.length ? 'It waits for the next piece.' : 'Lead a machine or a hopper onto it.' }),
    inputs: from.length ? from.slice(0, 3).map((end): UiMachineGoods => ({ icon: 'box', name: end.name, words: end.stuck ? 'has nothing now' : 'sends goods', link: 'belt', linkState: end.stuck ? 'empty' : running ? 'run' : 'stopped' }))
      : [{ icon: 'box', name: 'Nothing yet', words: 'lead goods here', link: 'belt', linkState: 'empty' }],
    outputs: [first ? { itemKind: first.kind, name: facts.name(first.kind), words: running ? 'moving along' : 'waits here', fill: 1, link: 'belt', linkState: running ? 'run' : 'stopped' } : { icon: 'dot', name: 'Free', words: 'room for one', fill: 0, link: 'belt', linkState: 'empty' }],
    goesTo: to.slice(0, 3).map(end => ({ words: `to ${end.name}`, ...(end.stuck ? { warn: true } : {}) })), hero: { ...uiMachineHero(facts), ...(first ? { load: first.kind } : {}) },
    cards: [{ title: 'Carried', parts: [{ kind: 'pair', name: 'At full speed', value: `${round(production.perMinute)} a min` }, { kind: 'pair', name: 'Last minute', value: String(production.lastMinute), tone: production.lastMinute > 0 ? 'good' : 'warn' }, { kind: 'chart', values: production.parts }] }],
    controls: { left: onOff, right: may('withdraw') ? [take] : [] } };

  const room = total + view.room, more = held.length - UI_HOLD_PLACES, takes = facts.bag !== undefined;
  return { ...base, size: 'full', grid: places(UI_HOLD_PLACES), inputTitle: 'In it', inputs: [], outputs: [], ...(more > 0 && facts.note === undefined ? { caption: `And ${more} more kind${more === 1 ? '' : 's'}` } : {}),
    status: stopped ?? (view.room < 1 ? { state: 'full', title: 'No room left', text: to.length ? `${ends(to)} cannot take more.` : 'Take something out.', ...(may('withdraw') ? { action: { ...take, tone: 'green' } } : {}) }
      : total < 1 ? { state: 'waiting', title: 'Empty', text: from.length ? 'It waits for the belt.' : takes ? 'Put something in from your backpack, or lead a belt here.' : 'Nothing is in it.' }
      : running ? { state: 'working', title: 'Passing goods on', text: `They go to ${ends(to)}.` }
      : { state: 'ready', title: `Holds ${total} piece${total === 1 ? '' : 's'}`, text: may('withdraw') ? 'Press one to take it.' : 'Kept for whoever works here.' }),
    hero: uiMachineHero(facts),
    cards: [space(total, room, view.room > 0 ? `Room for ${view.room} more` : 'Full'), { title: 'Belts', icon: 'swap', parts: [{ kind: 'pair', name: 'From', value: from.length ? ends(from) : 'nothing' }, { kind: 'pair', name: 'To', value: to.length ? ends(to) : 'nothing' }] }],
    controls: { left: onOff, right: may('withdraw') ? [take] : [] } };
}

/** Pipes and tanks: one liquid at a time, and nothing for a hand to take. */
function pipesModel(facts: UiPoweredMachineFacts, base: Pick<UiMachineModel, 'id' | 'title' | 'frame' | 'running' | 'caption' | 'note'>, stopped: UiMachineModel['status'] | null, onOff: UiMachineAction[], total: number): UiMachineModel {
  const { view } = facts, { liquid, from, to, state } = view, what = liquid ? facts.name(liquid) : 'Nothing', tank = view.type === 'store', room = total + view.room, lost = 'What is in it runs out when it is taken down.';
  return { ...base, size: 'belts', inputTitle: 'From', outputTitle: tank ? 'In it' : 'Carries',
    status: stopped ?? (state === 'overloaded' ? { state: 'trouble', icon: 'drop', title: 'The line is too long', text: `${view.description}.` }
      : !liquid ? { state: 'waiting', icon: 'drop', title: 'Empty', text: tank ? 'Lead a pipe here from a pump or a press.' : 'Join it to a pump, a press or a tank.' }
      : tank && view.room < 1 ? { state: 'full', icon: 'drop', title: 'Full', text: `It holds ${total} ${what.toLowerCase()}. ${lost}` }
      : { state: 'working', icon: 'drop', title: tank ? `Holds ${total} ${what.toLowerCase()}` : `Carries ${what.toLowerCase()}`, text: tank ? lost : 'It takes another liquid once this one is gone.', ...(tank ? { progress: share(total, room), time: `${total} of ${room}` } : {}) }),
    inputs: from.length ? from.slice(0, 3).map((end): UiMachineGoods => ({ icon: 'drop', name: end.name, words: end.stuck ? 'has nothing now' : 'sends it here', link: 'pipe', linkState: end.stuck ? 'empty' : 'run' })) : [{ icon: 'drop', name: tank ? 'Nothing yet' : 'Whatever it touches', words: tank ? 'lead a pipe here' : 'on all four sides', link: 'pipe', linkState: liquid ? 'run' : 'empty' }],
    outputs: [liquid ? { itemKind: liquid, name: what, words: tank ? `${total} of ${room}` : 'flows through', fill: tank ? share(total, room) : 1, link: 'pipe', linkState: 'run' } : { icon: 'dot', name: 'Free', words: 'takes any one liquid', fill: 0, link: 'pipe', linkState: 'empty' }],
    goesTo: to.slice(0, 3).map(end => ({ words: `to ${end.name}`, ...(end.stuck ? { warn: true } : {}) })), hero: uiMachineHero(facts), cards: tank ? [{ title: 'Room', icon: 'drop', parts: [{ kind: 'supply', icon: 'drop', name: 'In it', value: `${total} of ${room}`, share: share(total, room), bar: view.room < 1 ? 'full' : 'work', note: view.room > 0 ? `Room for ${view.room} more` : 'Full' }] }] : [], controls: { left: onOff, right: [] } };
}

/** A freight car, as the game sees it. */
export interface UiFreightFacts {
  readonly id: string; readonly cargo: readonly ItemStack[]; /** Chests and barrels that stand in it. Each has one of its places. */ readonly stowed?: readonly ItemStack[]; readonly places: number; readonly most: (itemKind: string) => number;
  readonly name: (itemKind: string) => string;
  /** A car on the move gives and takes nothing. */ readonly standing: boolean;
  /** The loaders, hoppers and bins that touch it, and what one press moves: null when there is nothing for it. */
  readonly beside: readonly { readonly id: number; readonly name: string; readonly flow: 'load' | 'unload'; readonly stack: ItemStack | null; /** On the other side of a cliff. */ readonly across?: boolean }[];
  /** Whether the player stands beside it. */ readonly near: boolean; /** Beside it, but above or below a cliff. */ readonly across?: boolean;
  readonly bag: readonly (ItemStack | null)[]; readonly takes: (itemKind: string) => boolean;
  readonly look?: UiMachineWorldPicture;
}
export const UI_FREIGHT_ACTIONS = { take: 'take', put: 'put', port: 'port' } as const;
export type UiFreightCommand = { readonly op: 'load' | 'unload'; readonly stack: ItemStack; readonly port?: number };
/** How much of a stack fits into the car. */
export function uiFreightRoom({ cargo, stowed = [], places, most }: UiFreightFacts, { itemKind, quantity }: ItemStack): number {
  const limit = most(itemKind), begun = cargo.filter(stack => stack.itemKind === itemKind).reduce((sum, stack) => sum + limit - stack.quantity, 0);
  return Math.max(0, Math.min(quantity, limit, begun + (places - stowed.length - cargo.length) * limit));
}
export function uiFreightCommand(action: string, facts: UiFreightFacts, of?: ItemStack | null): UiFreightCommand | null {
  if (!facts.standing) return null;
  if (action.startsWith(`${UI_FREIGHT_ACTIONS.port}:`)) { const port = facts.beside.find(({ id }) => id === Number(action.slice(5))); return port?.stack ? { op: port.flow, stack: port.stack, port: port.id } : null; }
  if (!facts.near || !of) return null;
  if (action === UI_FREIGHT_ACTIONS.take) return { op: 'unload', stack: of };
  const quantity = facts.takes(of.itemKind) ? uiFreightRoom(facts, of) : 0;
  return action === UI_FREIGHT_ACTIONS.put && quantity > 0 ? { op: 'load', stack: { itemKind: of.itemKind, quantity } } : null;
}
const ACROSS = 'It stands at another height. Go down or up to it.';
export function uiFreightModel(facts: UiFreightFacts): UiMachineModel {
  const { cargo, stowed = [], places: count, standing, beside } = facts, used = cargo.length + stowed.length, pieces = cargo.reduce((sum, { quantity }) => sum + quantity, 0);
  const ports = beside.map((port): UiMachineAction => ({ id: `${UI_FREIGHT_ACTIONS.port}:${port.id}`, label: port.flow === 'load' ? `From ${port.name.toLowerCase()}` : `To ${port.name.toLowerCase()}`, icon: port.flow === 'load' ? 'load' : 'collect', disabled: !standing || !port.stack }));
  return { id: `freight.${facts.id}`, title: 'Freight Car', frame: 'workshop', size: 'full', grid: places(count), inputTitle: 'In it', inputs: [], outputs: [], running: !standing,
    status: !standing ? { state: 'paused', title: 'On its way', text: 'It loads and unloads when it stands still.' }
      : used >= count ? { state: 'full', title: 'Every place is taken', text: beside.length ? 'Unload it beside a bin.' : 'Take something out.' }
      : cargo.length ? { state: 'ready', title: `Holds ${pieces} piece${pieces === 1 ? '' : 's'}`, text: facts.near ? 'Press one to take it.' : facts.across ? ACROSS : 'Step beside it to reach the goods.' }
      : stowed.length ? { state: 'ready', title: stowed.length === 1 ? `Carries a ${facts.name(stowed[0]!.itemKind).toLowerCase()}` : `Carries ${stowed.length} filled things`, text: 'Press one to look inside.' }
      : { state: 'waiting', title: 'Empty', text: facts.near ? 'Put goods in from your backpack.' : facts.across ? ACROSS : 'Step beside it to load it.' },
    hero: { art: 'world', ...(facts.look ? { world: facts.look } : {}), state: standing ? 'idle' : 'run', room: 'shop' }, caption: stowed.length ? 'A chest or a barrel takes one place' : 'Eight places, one kind in each',
    cards: [{ title: 'Room', icon: 'box', parts: [{ kind: 'supply', icon: 'box', name: 'Places', value: `${used} of ${count}`, share: share(used, count), bar: used >= count ? 'full' : 'work', note: used < count ? `${count - used} free` : 'Full' }] },
      { title: 'Beside it', icon: 'swap', parts: beside.length ? beside.slice(0, 2).map(port => ({ kind: 'pair', name: port.name, value: port.across ? 'across the cliff' : port.stack ? `${port.stack.quantity} ${facts.name(port.stack.itemKind).toLowerCase()}` : port.flow === 'load' ? 'nothing for it' : 'takes nothing now' })) : [{ kind: 'pair', name: 'No loader', value: '' }, { kind: 'pair', name: 'and no bin', value: '' }] }],
    controls: { left: [], right: ports.slice(0, 2), touch: ports.slice(0, 2) } };
}
