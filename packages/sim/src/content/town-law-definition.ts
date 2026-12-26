import { ContentParseError } from './parse-contract.js';
import { parseCreatureSenses, type CreatureSenses } from './senses-definition.js';

export type TownLawDefinitionId = `town_law:${string}`;

/** How long it takes to put something under a coat. */
export const TOWN_GOOD_SIZES = ['small', 'hand', 'large', 'heavy'] as const;
export type TownGoodSize = (typeof TOWN_GOOD_SIZES)[number];

/** What kind of goods a thing is. A buyer who knows about a kind pays well for it. */
export const TOWN_TRADES = ['jewellery', 'arms', 'learning', 'household', 'curios'] as const;
export type TownTrade = (typeof TOWN_TRADES)[number];

/** One thing of the town that stands in the open and belongs to somebody. */
export interface TownGood {
  readonly id: string;
  readonly item: `item:${string}`;
  readonly space: `space:${string}`;
  /** Pixels of the room: the middle of the thing, and the foot of the furniture it stands on. */
  readonly x: number;
  readonly y: number;
  /** So many pixels above that foot it stands. */
  readonly up: number;
  readonly size: TownGoodSize;
  readonly owner: `npc:${string}`;
  /** Without one it is nothing that anybody collects. */
  readonly trade?: TownTrade;
  /** Behind this lock. It cannot be seen, and it comes out when the lock opens. */
  readonly inside?: string;
  /** A key: whoever has it opens this lock without a pick. Nobody buys it. */
  readonly opens?: string;
}
export const TOWN_LOCK_KINDS = ['iron', 'brass', 'steel'] as const;
export type TownLockKind = (typeof TOWN_LOCK_KINDS)[number];
/** A cupboard, desk or chest of the town that is locked, or a chest out in the wild that belongs to nobody. */
export interface TownLock {
  readonly id: string; readonly name: string; readonly lock: TownLockKind; readonly space: `space:${string}`;
  /** Pixels of the room: the foot of the furniture. */ readonly x: number; readonly y: number;
  /** Whose it is. Without somebody it stands in the wild, needs `loot`, and nobody minds. */ readonly owner?: `npc:${string}`;
  /** What a chest in the wild holds, for each player once a day. It is honestly theirs. */ readonly loot?: `loot:${string}`;
  /** The key that opens it without a pick and without a sound. It stays with whoever has it. */ readonly key?: `item:${string}`;
}
/** One kind of lock pick. All of them open every lock; they differ in how long they last, how loud and how quick they are. */
export interface TownPick {
  readonly item: `item:${string}`;
  /** The slip at which one breaks. 0: slips do nothing to it. */ readonly slips: number;
  /** One is worn out after so many locks opened. 0: opening does nothing to it. */ readonly locks: number;
  /** How far a slip is heard, against the plain one. */ readonly noisePermille: number;
  /** How long the slow way takes, against the plain one. */ readonly slowPermille: number;
  /** How far the slow way itself is heard, in tenths of a tile. */ readonly slowTenths: number;
  /** On these locks it is taken before the others that are carried. */ readonly firstFor?: readonly TownLockKind[];
}
/** A place somebody walks to. Without a room it is out in the open. */
export interface TownPlace { readonly space?: `space:${string}`; readonly tileX: number; readonly tileY: number }
export interface TownGuard {
  readonly npc: `npc:${string}`;
  /** Hours of the game day on duty. It may run past midnight. */
  readonly fromHour: number;
  readonly untilHour: number;
  /** Walked over and over again on duty. */
  readonly round: readonly TownPlace[];
  /** Where the guard is after it. */
  readonly rest: TownPlace;
}
/** Somebody who has an ordinary trade by day, and who pays well for one kind of goods. Only somebody they trust is offered it at all. */
export interface TownFence {
  readonly id: `fence:${string}`;
  readonly trade: TownTrade;
  /** Who it is. Without one the place is not there yet, and nobody can meet them. */
  readonly npc?: `npc:${string}`;
  readonly fromHour: number;
  readonly untilHour: number;
  /** For each step of trust, from the first one that is let in: what they pay for their kind, and up to how much on one real day. */
  readonly steps: readonly { readonly trust: number; readonly kindPermille: number; readonly fullBronzeADay: number }[];
  /** Everything that is not their kind. */
  readonly restPermille: number;
  readonly afterPermille: number;
}
export interface TownLawDefinition {
  readonly id: TownLawDefinitionId;
  readonly kind: 'town_law';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: TownLawDefinitionId;
  readonly name: string;
  /** The town on the island. Guards never go further. */
  readonly edge: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  readonly senses: { readonly people: CreatureSenses; readonly guards: CreatureSenses };
  readonly taking: {
    /** Tenths of a second for each size. */
    readonly tenths: Readonly<Record<TownGoodSize, number>>;
    /** Worth more than this takes longer by `dearTenths`. */
    readonly dearFromBronze: number;
    readonly dearTenths: number;
    /** So many things fit under a coat. */
    readonly mostCarried: number;
    /** Seconds to step back after the first call. */
    readonly warnSeconds: number;
  };
  readonly guards: readonly TownGuard[];
  readonly chase: {
    /** Thousandths of the pace of a player who walks. A guard who runs is faster than that and slower than a player who runs. */
    readonly walkPermille: number;
    readonly runPermille: number;
    /** Until the word has reached a guard on duty. */
    readonly callSeconds: number;
    /** That much more for one who is off duty. */
    readonly wakeSeconds: number;
    readonly searchSeconds: number;
    readonly giveUpSeconds: number;
    /** So long somebody stands beside you before you are held, in tenths. */
    readonly holdTenths: number;
    /** Without an answer the things go back and that is all. */
    readonly chooseSeconds: number;
  };
  readonly settle: {
    /** Thousandths of the honest worth. */
    readonly backPermille: number;
    readonly payPermille: number;
    /** Never more than this share of the coins somebody carries. */
    readonly pursePermille: number;
    readonly sitSeconds: number;
    readonly room: TownPlace;
    /** Where one comes out again. */
    readonly out: TownPlace;
  };
  readonly memory: {
    /** Real minutes. */
    readonly warnedMinutes: number;
    readonly settledMinutes: number;
    readonly soughtMinutes: number;
    /** What a shop asks more, and pays less, while it remembers. */
    readonly dearerPermille: number;
    /** So many times on one day, and all shops of the town remember until the next. */
    readonly manyADay: number;
  };
  /** Somebody in a place where they should not be (`private-areas.ts`). */
  readonly trespass: {
    /** Seconds to leave, each time they are asked. After the last of them a guard is called. */
    readonly askSeconds: readonly number[];
    /** Time to go when it closes around somebody, or when they come back into the game inside. */
    readonly closingSeconds: number;
    /** Real minutes until nobody remembers it. */
    readonly forgetMinutes: number;
    /** Whoever has played for less than this is a guest everywhere. */
    readonly newcomerMinutes: number;
    /** Somebody upright within so many tiles is noticed from behind, too. */
    readonly nearTiles: number;
  };
  readonly buyer: {
    readonly npc: `npc:${string}`;
    /** Hours of the game day at which they buy. */
    readonly fromHour: number;
    readonly untilHour: number;
    /** Share of the honest price. */
    readonly payPermille: number;
    /** Up to so much bronze on one day; after it `afterPermille` of the price. */
    readonly fullBronzeADay: number;
    readonly afterPermille: number;
    /** What it costs to make a thing honest, as a share of the honest price. */
    readonly clearPermille: number;
    readonly clearedADay: number;
  };
  readonly fences: readonly TownFence[];
  readonly words: Readonly<Record<TownWord, readonly string[]>>;
  readonly goods: readonly TownGood[];
  readonly picking: {
    /** So many pins, each about so long on its way up, and so wide a band to let go in, in thousandths of the way. */
    readonly kinds: Readonly<Record<TownLockKind, { readonly pins: number; readonly riseTenths: number; readonly bandPermille: number }>>;
    /** What a lock can be picked with, the plainest first. */ readonly picks: readonly TownPick[];
    /** How far a slip can be heard, in tenths of a tile. */ readonly slipTenths: number;
    /** How much longer it takes without the game. */ readonly easyPermille: number;
    /** Oil on a lock: what is used up, how far noises there still reach, and for how long. */
    readonly oil: { readonly item: `item:${string}`; readonly noisePermille: number; readonly minutes: number };
  };
  readonly locked: readonly TownLock[];
}
/** Who says what, one of them at a time. */
export const TOWN_WORDS = ['wonder', 'notice', 'call', 'hold', 'moveOn', 'search', 'giveUp', 'thanks', 'seated', 'closing', 'closed', 'leave', 'intruder', 'leadOut'] as const;
export type TownWord = (typeof TOWN_WORDS)[number];

const fail = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
type Source = Record<string, unknown>;
function record(value: unknown, path: string, keys: readonly string[]): Source {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(path, 'expected object');
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(`${path}.${key}`, 'unknown field');
  return value as Source;
}
function whole(source: Source, path: string, name: string, least: number, most: number): number {
  const value = source[name];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= least && value <= most ? value : fail(`${path}.${name}`, `expected integer ${least}..${most}`);
}
/** All numbers of a block at once, each with the most it may be. */
function numbers<K extends string>(value: unknown, path: string, most: Readonly<Record<K, number>>): Readonly<Record<K, number>> {
  const names = Object.keys(most) as K[], source = record(value, path, names);
  return Object.fromEntries(names.map(name => [name, whole(source, path, name, 0, most[name])])) as Record<K, number>;
}
function text(value: unknown, path: string, longest: number): string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= longest ? value : fail(path, `expected 1..${longest} letters`);
}
function reference<P extends string>(value: unknown, path: string, kind: P): `${P}:${string}` {
  return typeof value === 'string' && new RegExp(`^${kind}:[a-z0-9]+(?:_[a-z0-9]+)*$`, 'u').test(value) ? value as `${P}:${string}` : fail(path, `expected ${kind}:name`);
}
function list(value: unknown, path: string, least = 1): readonly unknown[] {
  return Array.isArray(value) && value.length >= least ? value : fail(path, `expected at least ${least}`);
}
function place(value: unknown, path: string): TownPlace {
  const source = record(value, path, ['space', 'tileX', 'tileY']);
  return { ...(source['space'] === undefined ? {} : { space: reference(source['space'], `${path}.space`, 'space') }), tileX: whole(source, path, 'tileX', 0, 4_095), tileY: whole(source, path, 'tileY', 0, 4_095) };
}
const HOUR = 24;
const trade = (value: unknown, path: string): TownTrade => TOWN_TRADES.find(one => one === value) ?? fail(path, `expected ${TOWN_TRADES.join(', ')}`);

export function parseTownLawDefinition(value: string | unknown): TownLawDefinition {
  let json: unknown = value;
  if (typeof value === 'string') try { json = JSON.parse(value) as unknown; } catch { throw new ContentParseError('invalid_json', '$', 'invalid town law JSON'); }
  const source = record(json, 'town_law', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'edge', 'senses', 'taking', 'guards', 'chase', 'settle', 'memory', 'trespass', 'buyer', 'fences', 'words', 'goods', 'picking', 'locked']);
  if (source['kind'] !== 'town_law') throw new ContentParseError('kind_mismatch', 'kind', 'expected town_law');
  if (source['schemaVersion'] !== 1) throw new ContentParseError('unsupported_schema_version', 'schemaVersion', 'expected 1');
  const edge = numbers(source['edge'], 'edge', { left: 4_095, top: 4_095, right: 4_095, bottom: 4_095 });
  if (edge.right <= edge.left || edge.bottom <= edge.top) fail('edge', 'expected a box');
  const senses = record(source['senses'], 'senses', ['people', 'guards']);
  const taking = record(source['taking'], 'taking', ['tenths', 'dearFromBronze', 'dearTenths', 'mostCarried', 'warnSeconds']);
  const settle = record(source['settle'], 'settle', ['backPermille', 'payPermille', 'pursePermille', 'sitSeconds', 'room', 'out']);
  const trespass = record(source['trespass'], 'trespass', ['askSeconds', 'closingSeconds', 'forgetMinutes', 'newcomerMinutes', 'nearTiles']);
  const buyer = record(source['buyer'], 'buyer', ['npc', 'fromHour', 'untilHour', 'payPermille', 'fullBronzeADay', 'afterPermille', 'clearPermille', 'clearedADay']);
  const words = record(source['words'], 'words', TOWN_WORDS);
  const goods = list(source['goods'], 'goods').map((entry, index): TownGood => {
    const path = `goods[${index}]`, good = record(entry, path, ['id', 'item', 'space', 'x', 'y', 'up', 'size', 'owner', 'trade', 'inside', 'opens']), id = text(good['id'], `${path}.id`, 40);
    if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(id)) fail(`${path}.id`, 'expected a plain name');
    return { id, item: reference(good['item'], `${path}.item`, 'item'), space: reference(good['space'], `${path}.space`, 'space'), x: whole(good, path, 'x', 0, 4_095), y: whole(good, path, 'y', 0, 4_095),
      up: whole(good, path, 'up', 0, 64), size: TOWN_GOOD_SIZES.find(size => size === good['size']) ?? fail(`${path}.size`, `expected ${TOWN_GOOD_SIZES.join(', ')}`), owner: reference(good['owner'], `${path}.owner`, 'npc'), ...(good['trade'] === undefined ? {} : { trade: trade(good['trade'], `${path}.trade`) }),
      ...(good['inside'] === undefined ? {} : { inside: text(good['inside'], `${path}.inside`, 40) }), ...(good['opens'] === undefined ? {} : { opens: text(good['opens'], `${path}.opens`, 40) }) };
  });
  const fences = list(source['fences'], 'fences', 0).map((entry, index): TownFence => {
    const path = `fences[${index}]`, fence = record(entry, path, ['id', 'trade', 'npc', 'fromHour', 'untilHour', 'steps', 'restPermille', 'afterPermille']);
    const steps = list(fence['steps'], `${path}.steps`).map((step, at) => { const one = record(step, `${path}.steps[${at}]`, ['trust', 'kindPermille', 'fullBronzeADay']);
      // Nobody pays as much as an honest shop, or nobody would go to one.
      return { trust: whole(one, `${path}.steps[${at}]`, 'trust', 1, 10), kindPermille: whole(one, `${path}.steps[${at}]`, 'kindPermille', 0, 900), fullBronzeADay: whole(one, `${path}.steps[${at}]`, 'fullBronzeADay', 0, 1_000_000) }; });
    if (steps.some((step, at) => at > 0 && step.trust <= steps[at - 1]!.trust)) fail(`${path}.steps`, 'expected the least trust first');
    return { id: reference(fence['id'], `${path}.id`, 'fence'), trade: trade(fence['trade'], `${path}.trade`), ...(fence['npc'] === undefined ? {} : { npc: reference(fence['npc'], `${path}.npc`, 'npc') }),
      fromHour: whole(fence, path, 'fromHour', 0, HOUR), untilHour: whole(fence, path, 'untilHour', 0, HOUR), steps, restPermille: whole(fence, path, 'restPermille', 0, 900), afterPermille: whole(fence, path, 'afterPermille', 0, 1_000) };
  });
  if (new Set(fences.map(({ id }) => id)).size !== fences.length) fail('fences', 'every buyer needs a name of their own');
  const picking = record(source['picking'], 'picking', ['kinds', 'picks', 'slipTenths', 'easyPermille', 'oil']), kinds = record(picking['kinds'], 'picking.kinds', TOWN_LOCK_KINDS);
  const oil = record(picking['oil'], 'picking.oil', ['item', 'noisePermille', 'minutes']);
  const picks = list(picking['picks'], 'picking.picks').map((entry, index): TownPick => {
    const path = `picking.picks[${index}]`, pick = record(entry, path, ['item', 'slips', 'locks', 'noisePermille', 'slowPermille', 'slowTenths', 'firstFor']);
    return { item: reference(pick['item'], `${path}.item`, 'item'), slips: whole(pick, path, 'slips', 0, 20), locks: whole(pick, path, 'locks', 0, 60), noisePermille: whole(pick, path, 'noisePermille', 0, 4_000),
      slowPermille: whole(pick, path, 'slowPermille', 100, 4_000), slowTenths: whole(pick, path, 'slowTenths', 0, 400),
      ...(pick['firstFor'] === undefined ? {} : { firstFor: list(pick['firstFor'], `${path}.firstFor`).map((kind, at) => TOWN_LOCK_KINDS.find(one => one === kind) ?? fail(`${path}.firstFor[${at}]`, `expected ${TOWN_LOCK_KINDS.join(', ')}`)) }) };
  });
  const locked = list(source['locked'], 'locked', 0).map((entry, index): TownLock => {
    const path = `locked[${index}]`, lock = record(entry, path, ['id', 'name', 'lock', 'space', 'x', 'y', 'owner', 'loot', 'key']), id = text(lock['id'], `${path}.id`, 40);
    if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(id)) fail(`${path}.id`, 'expected a plain name');
    if (lock['owner'] !== undefined && lock['loot'] !== undefined) fail(`${path}.loot`, 'what belongs to somebody holds goods of the town, not loot');
    return { id, name: text(lock['name'], `${path}.name`, 40), lock: TOWN_LOCK_KINDS.find(kind => kind === lock['lock']) ?? fail(`${path}.lock`, `expected ${TOWN_LOCK_KINDS.join(', ')}`), space: reference(lock['space'], `${path}.space`, 'space'),
      x: whole(lock, path, 'x', 0, 16_383), y: whole(lock, path, 'y', 0, 16_383), ...(lock['owner'] === undefined ? { loot: reference(lock['loot'], `${path}.loot`, 'loot') } : { owner: reference(lock['owner'], `${path}.owner`, 'npc') }), ...(lock['key'] === undefined ? {} : { key: reference(lock['key'], `${path}.key`, 'item') }) };
  });
  // A lock and a thing are remembered in one list, so no name may stand for both.
  if (new Set([...goods, ...locked].map(({ id }) => id)).size !== goods.length + locked.length) fail('goods', 'every thing needs a name of its own');
  for (const { inside, opens, id } of goods) for (const lock of [inside, opens]) if (lock !== undefined && !locked.some(one => one.id === lock)) fail(`goods.${id}`, `there is no lock ${lock}`);
  return {
    id: reference(source['id'], 'id', 'town_law'), kind: 'town_law', schemaVersion: 1,
    ...(source['retired'] === undefined ? {} : { retired: source['retired'] === true || fail('retired', 'expected true') as never }),
    ...(source['replacement'] === undefined ? {} : { replacement: reference(source['replacement'], 'replacement', 'town_law') }),
    name: text(source['name'], 'name', 40), edge,
    senses: { people: parseCreatureSenses(senses['people'], 'senses.people'), guards: parseCreatureSenses(senses['guards'], 'senses.guards') },
    taking: { tenths: numbers(taking['tenths'], 'taking.tenths', { small: 600, hand: 600, large: 600, heavy: 600 }), dearFromBronze: whole(taking, 'taking', 'dearFromBronze', 0, 1_000_000), dearTenths: whole(taking, 'taking', 'dearTenths', 0, 600),
      mostCarried: whole(taking, 'taking', 'mostCarried', 1, 24), warnSeconds: whole(taking, 'taking', 'warnSeconds', 1, 30) },
    guards: list(source['guards'], 'guards').map((entry, index): TownGuard => {
      const path = `guards[${index}]`, guard = record(entry, path, ['npc', 'fromHour', 'untilHour', 'round', 'rest']);
      return { npc: reference(guard['npc'], `${path}.npc`, 'npc'), fromHour: whole(guard, path, 'fromHour', 0, HOUR), untilHour: whole(guard, path, 'untilHour', 0, HOUR),
        round: list(guard['round'], `${path}.round`, 2).map((stop, at) => place(stop, `${path}.round[${at}]`)), rest: place(guard['rest'], `${path}.rest`) };
    }),
    chase: numbers(source['chase'], 'chase', { walkPermille: 2_000, runPermille: 2_000, callSeconds: 60, wakeSeconds: 60, searchSeconds: 300, giveUpSeconds: 600, holdTenths: 100, chooseSeconds: 300 }),
    settle: { backPermille: whole(settle, 'settle', 'backPermille', 0, 1_000), payPermille: whole(settle, 'settle', 'payPermille', 0, 4_000), pursePermille: whole(settle, 'settle', 'pursePermille', 0, 1_000),
      sitSeconds: whole(settle, 'settle', 'sitSeconds', 5, 600), room: place(settle['room'], 'settle.room'), out: place(settle['out'], 'settle.out') },
    memory: numbers(source['memory'], 'memory', { warnedMinutes: 1_440, settledMinutes: 1_440, soughtMinutes: 1_440, dearerPermille: 500, manyADay: 100 }),
    trespass: {
      // Nobody is called for somebody who was never asked, or who had no time to go.
      askSeconds: list(trespass['askSeconds'], 'trespass.askSeconds').map((seconds, at) => typeof seconds === 'number' && Number.isInteger(seconds) && seconds >= 5 && seconds <= 120 ? seconds : fail(`trespass.askSeconds[${at}]`, 'expected integer 5..120')),
      closingSeconds: whole(trespass, 'trespass', 'closingSeconds', 10, 600), forgetMinutes: whole(trespass, 'trespass', 'forgetMinutes', 0, 1_440), newcomerMinutes: whole(trespass, 'trespass', 'newcomerMinutes', 0, 1_440), nearTiles: whole(trespass, 'trespass', 'nearTiles', 0, 8),
    },
    buyer: { npc: reference(buyer['npc'], 'buyer.npc', 'npc'), fromHour: whole(buyer, 'buyer', 'fromHour', 0, HOUR), untilHour: whole(buyer, 'buyer', 'untilHour', 0, HOUR), payPermille: whole(buyer, 'buyer', 'payPermille', 0, 1_000),
      fullBronzeADay: whole(buyer, 'buyer', 'fullBronzeADay', 0, 1_000_000), afterPermille: whole(buyer, 'buyer', 'afterPermille', 0, 1_000), clearPermille: whole(buyer, 'buyer', 'clearPermille', 0, 2_000), clearedADay: whole(buyer, 'buyer', 'clearedADay', 0, 24) },
    fences,
    words: Object.fromEntries(TOWN_WORDS.map(word => [word, list(words[word], `words.${word}`).map((line, at) => text(line, `words.${word}[${at}]`, 80))])) as unknown as TownLawDefinition['words'],
    goods,
    picking: { kinds: Object.fromEntries(TOWN_LOCK_KINDS.map(kind => [kind, numbers(kinds[kind], `picking.kinds.${kind}`, { pins: 8, riseTenths: 60, bandPermille: 500 })])) as unknown as TownLawDefinition['picking']['kinds'],
      picks, oil: { item: reference(oil['item'], 'picking.oil.item', 'item'), noisePermille: whole(oil, 'picking.oil', 'noisePermille', 0, 1_000), minutes: whole(oil, 'picking.oil', 'minutes', 1, 1_440) }, slipTenths: whole(picking, 'picking', 'slipTenths', 0, 400), easyPermille: whole(picking, 'picking', 'easyPermille', 1_000, 10_000) },
    locked,
  };
}

/** What a law names has to be there, and only one law is kept at a time. */
export function townLawIssues(definitions: readonly { readonly id: string; readonly kind: string; readonly retired?: boolean }[]): readonly { readonly id: string; readonly path: string; readonly message: string }[] {
  const there = new Map(definitions.map(definition => [definition.id, definition])), found: { id: string; path: string; message: string }[] = [];
  const laws = definitions.filter((definition): definition is TownLawDefinition => definition.kind === 'town_law' && definition.retired !== true);
  for (const law of laws) {
    if (laws.length > 1) found.push({ id: law.id, path: 'retired', message: 'only one town law may be in force' });
    const needs = (path: string, id: string | undefined): void => {
      if (id !== undefined && (there.get(id) === undefined || there.get(id)!.retired === true)) found.push({ id: law.id, path, message: `${id} is not there` });
    };
    law.goods.forEach((good, at) => { needs(`goods[${at}].item`, good.item); needs(`goods[${at}].space`, good.space); needs(`goods[${at}].owner`, good.owner); });
    law.locked.forEach((lock, at) => { needs(`locked[${at}].space`, lock.space); needs(`locked[${at}].owner`, lock.owner); needs(`locked[${at}].loot`, lock.loot); needs(`locked[${at}].key`, lock.key); });
    law.picking.picks.forEach((pick, at) => needs(`picking.picks[${at}].item`, pick.item)); needs('picking.oil.item', law.picking.oil.item);
    law.guards.forEach((guard, at) => { needs(`guards[${at}].npc`, guard.npc); [...guard.round, guard.rest].forEach(stop => needs(`guards[${at}].round`, stop.space)); });
    law.fences.forEach((fence, at) => needs(`fences[${at}].npc`, fence.npc));
    needs('buyer.npc', law.buyer.npc); needs('settle.room.space', law.settle.room.space); needs('settle.out.space', law.settle.out.space);
    if (law.settle.room.space === undefined) found.push({ id: law.id, path: 'settle.room', message: 'the watch room has to be a room' });
  }
  return found;
}
