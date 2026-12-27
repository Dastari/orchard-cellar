import townLaws from '../../../assets/content/town-law.json' with { type: 'json' };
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
  /** Without somebody it is food on a table that is laid for whoever is hungry. */
  readonly owner?: `npc:${string}`;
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
/** A place somebody walks to. Without a room it is out in the open; `deck`: up on the deck there, not on the ground below. */
export interface TownPlace { readonly space?: `space:${string}`; readonly tileX: number; readonly tileY: number; readonly deck?: true }
export interface TownGuard {
  readonly npc: `npc:${string}`;
  /** Hours of the game day on duty. It may run past midnight. */
  readonly fromHour: number;
  readonly untilHour: number;
  /** Walked over and over again on duty. */
  readonly round: readonly TownPlace[];
  /** After this stop of the round, counted from 0, comes one of the `visits` of the law: this one first, and another one each time round. */
  readonly visits?: { readonly after: number; readonly first: number };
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
/** What the town itself can come to know. A law may name others beside them. */
export const CRIME_KINDS = ['would_not_leave', 'took_food', 'took_small', 'took_hand', 'took_large', 'took_heavy', 'picked_iron', 'picked_brass', 'picked_steel', 'broke_iron', 'broke_brass', 'broke_steel', 'ran_away', 'broke_out', 'struck_guard'] as const;
export type CrimeKind = (typeof CRIME_KINDS)[number];
/** The fixed price of one deed: in money, or in time. */
export interface TownCrime {
  readonly bronze: number;
  /** Real seconds. */ readonly seconds: number;
  /** Real minutes it stays on the list. */ readonly remembersMinutes: number;
  /** What the guard reads out. `{what}` is the thing, the lock or the place. */ readonly says: string;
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
  /** Ways through the rooms of large houses. A guard makes one of them each time round, so that nobody stands there all the time and every room is seen. */
  readonly visits?: readonly (readonly TownPlace[])[];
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
    /** Without an answer the guard takes them to the cell. */
    readonly chooseSeconds: number;
  };
  readonly standing?: readonly StandingRule[];
  readonly crimes: Readonly<Record<CrimeKind, TownCrime>> & Readonly<Record<string, TownCrime | undefined>>;
  readonly settle: {
    /** So much that somebody cannot pay is one more real minute. */
    readonly bronzeAMinute: number;
    /** Nobody sits longer than this for one list, in real seconds. */
    readonly mostSeconds: number;
    /** A barred part of the watch room. Arrival in tiles, door in room pixels. */
    readonly cell?: { readonly tileX: number; readonly tileY: number; readonly x: number; readonly y: number; readonly lock: TownLockKind };
    readonly room: TownPlace;
    /** Where one comes out again. */
    readonly out: TownPlace;
  };
  readonly memory: {
    /** Real minutes. */
    readonly warnedMinutes: number;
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
    /** A blow of the people behind a red line, in thousandths of the full health, and tenths of a second from one to the next. */
    readonly strike: { readonly damagePermille: number; readonly everyTenths: number };
  };
  /** What the town does when it hears something (`town-noise.ts`). Real seconds. */
  readonly noise: {
    /** Hours of the game day at which the streets are quiet and every sound counts. */
    readonly nightFromHour: number;
    readonly nightUntilHour: number;
    /** So long a head stays turned. */
    readonly turnSeconds: number;
    /** So long a guard is on the way to a noise at the most, and looks round there. */
    readonly walkSeconds: number;
    readonly lookSeconds: number;
    /** After that nobody walks to another noise for so long. */
    readonly againSeconds: number;
    /** So long somebody sits up whom a noise has woken. */
    readonly wakeSeconds: number;
    /** So long a guard is on the way to a thread that was pulled at the most. That may be far off. */
    readonly threadSeconds: number;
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
    /** What a lock can be picked with, the plainest first. */ readonly picks?: readonly TownPick[];
    /** During an upgrade the previous pack only specifies the hook pick. */ readonly slipsAPick?: number;
    /** How far a slip can be heard, in tenths of a tile. */ readonly slipTenths: number;
    /** How much longer it takes without the game. */ readonly easyPermille: number;
    /** Oil on a lock: what is used up, how far noises there still reach, and for how long. */
    readonly oil?: { readonly item: `item:${string}`; readonly noisePermille: number; readonly minutes: number };
  };
  readonly locked: readonly TownLock[];
}
/** Who says what, one of them at a time. */
export const TOWN_WORDS = ['wonder', 'notice', 'call', 'meal', 'hold', 'moveOn', 'search', 'giveUp', 'thanks', 'seated', 'closing', 'closed', 'leave', 'intruder', 'throwOut', 'leadOut'] as const;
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
  const source = record(value, path, ['space', 'tileX', 'tileY', 'deck']);
  if (source['deck'] !== undefined && (source['deck'] !== true || source['space'] !== undefined)) fail(`${path}.deck`, 'expected true, and only in the open');
  return { ...(source['space'] === undefined ? {} : { space: reference(source['space'], `${path}.space`, 'space') }), tileX: whole(source, path, 'tileX', 0, 4_095), tileY: whole(source, path, 'tileY', 0, 4_095), ...(source['deck'] === undefined ? {} : { deck: true }) };
}
const HOUR = 24;
const trade = (value: unknown, path: string): TownTrade => TOWN_TRADES.find(one => one === value) ?? fail(path, `expected ${TOWN_TRADES.join(', ')}`);

/** A law from before there were private areas has neither `trespass` nor the words from `closing` on. The world of a release reads the content of the one
 * before it until the new content is published, and it must not stand still until then, or it takes no new content either. Such content has no private areas,
 * so nobody asks for these numbers and nobody says these words. */
const BEFORE_AREAS = { askSeconds: [20, 10], closingSeconds: 60, forgetMinutes: 10, newcomerMinutes: 120, nearTiles: 3, strike: { damagePermille: 1_000, everyTenths: 12 } };
function fromBeforeAreas(json: unknown): unknown {
  if (typeof json !== 'object' || json === null || (json as Source)['kind'] !== 'town_law' || (json as Source)['trespass'] !== undefined) return json;
  const law = json as Source, words = law['words'], since = TOWN_WORDS.slice(TOWN_WORDS.indexOf('closing'));
  return { ...law, trespass: BEFORE_AREAS, ...(typeof words !== 'object' || words === null ? {} : { words: { ...Object.fromEntries(since.map(word => [word, ['...']])), ...words } }) };
}

/** During a rolling update the live 0.113 law still charges a share of the purse.
 * Recognise only that complete format. Keep its places and use the new prices for this town. */
function fromBeforePrices(json: unknown): unknown {
  if (typeof json !== 'object' || json === null) return json;
  const law = json as Source, old = law['settle'];
  if (law['kind'] !== 'town_law' || law['crimes'] !== undefined || typeof old !== 'object' || old === null || !('pursePermille' in old)) return json;
  const current = townLaws.find(row => row.id === law['id']);
  if (current === undefined) return json;
  const settle = record(old, 'settle', ['backPermille', 'payPermille', 'pursePermille', 'sitSeconds', 'room', 'out']);
  whole(settle, 'settle', 'backPermille', 0, 1_000);
  whole(settle, 'settle', 'payPermille', 0, 4_000);
  whole(settle, 'settle', 'pursePermille', 0, 1_000);
  whole(settle, 'settle', 'sitSeconds', 5, 600);
  const { warnedMinutes, dearerPermille, manyADay } = numbers(law['memory'], 'memory', { warnedMinutes: 1_440, settledMinutes: 1_440, soughtMinutes: 1_440, dearerPermille: 500, manyADay: 100 });
  const { bronzeAMinute, mostSeconds } = current.settle;
  return { ...law, noise: law['noise'] ?? current.noise, crimes: current.crimes, settle: { bronzeAMinute, mostSeconds, room: settle['room'], out: settle['out'] }, memory: { warnedMinutes, dearerPermille, manyADay } };
}

/** A law from before food lay on tables knows neither its price nor what is said about it. It has no such food either, until the new content is published. */
function fromBeforeFood(json: unknown): unknown {
  if (typeof json !== 'object' || json === null || (json as Source)['kind'] !== 'town_law') return json;
  const law = json as Source, crimes = law['crimes'], words = law['words'], current = townLaws.find(row => row.id === law['id']) ?? townLaws[0]!;
  if (typeof crimes !== 'object' || crimes === null || typeof words !== 'object' || words === null) return json;
  return { ...law, crimes: { took_food: current.crimes.took_food, ...crimes }, words: { meal: current.words.meal, ...words } };
}

const standingLimits = { known: 10000, friend: 10000, ours: 10000, daily: 1000, recovery: 100, floorDepth: 1000,
  quest: 100, order: 100, work: 100, help: 100, giftBronze: 1000000, friendDiscount: 50, oursDiscount: 50 };
export interface StandingRule extends Readonly<Record<keyof typeof standingLimits, number>> {
  readonly holder: string;
  readonly name: string;
  readonly workTown?: string;
  readonly board?: string;
  readonly people: readonly string[];
  readonly quests: readonly string[];
  readonly orders: readonly string[];
  readonly icon: string;
  readonly friendBenefit: string;
  readonly shops: readonly string[];
  readonly concerns: readonly string[];
  readonly losses: Readonly<Partial<Record<CrimeKind, number>>>;
  readonly greeting: string;
  readonly hint: string;
}
function parseStanding(value: unknown): StandingRule[] {
  const holders = new Set<string>();
  return list(value, 'standing').map((entry, at) => {
    const path = `standing[${at}]`, row = record(entry, path, [...Object.keys(standingLimits), 'holder', 'name', 'workTown', 'board', 'people', 'quests', 'orders', 'concerns', 'losses', 'icon', 'friendBenefit', 'shops', 'greeting', 'hint']);
    const holder = text(row['holder'], path + '.holder', 80);
    if (!/^(?:guild:)?[a-z][a-z0-9_]*$/u.test(holder) || holders.has(holder)) fail(path + '.holder', 'expected a distinct place or guild');
    holders.add(holder);
    const limits = Object.fromEntries(Object.entries(standingLimits).map(([key, max]) => [key, whole(row, path, key, 0, max)])) as Record<keyof typeof standingLimits, number>;
    if (!limits.known || limits.known >= limits.friend || limits.friend >= limits.ours || !limits.recovery || !limits.daily || !limits.floorDepth || limits.friendDiscount > limits.oursDiscount) fail(path, 'expected increasing thresholds, daily allowance and recovery');
    const refs = (key: string, kind: string) => list(row[key], path + '.' + key, 0).map(id => reference(id, path + '.' + key, kind));
    const losses = record(row['losses'], path + '.losses', CRIME_KINDS);
    return { holder, name: text(row['name'], path + '.name', 80), ...limits,
      ...(row['workTown'] === undefined ? {} : { workTown: text(row['workTown'], path + '.workTown', 80) }),
      ...(row['board'] === undefined ? {} : { board: reference(row['board'], path + '.board', 'balance') }),
      people: refs('people', 'npc'), quests: refs('quests', 'quest'), orders: refs('orders', 'npc'),
      concerns: refs('concerns', 'private_area'), shops: refs('shops', 'npc'), icon: reference(row['icon'], path + '.icon', 'item'),
      friendBenefit: text(row['friendBenefit'], path + '.friendBenefit', 140),
      losses: Object.fromEntries(Object.keys(losses).map(kind => [kind, whole(losses, path + '.losses', kind, 0, 1000)])),
      greeting: text(row['greeting'], path + '.greeting', 140), hint: text(row['hint'], path + '.hint', 140) };
  });
}

export function parseTownLawDefinition(value: string | unknown): TownLawDefinition {
  let json: unknown = value;
  if (typeof value === 'string') try { json = JSON.parse(value) as unknown; } catch { throw new ContentParseError('invalid_json', '$', 'invalid town law JSON'); }
  json = fromBeforeFood(fromBeforePrices(fromBeforeAreas(json)));
  const source = record(json, 'town_law', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'edge', 'senses', 'noise', 'taking', 'guards', 'visits', 'chase', 'standing', 'crimes', 'settle', 'memory', 'trespass', 'buyer', 'fences', 'words', 'goods', 'picking', 'locked']);
  if (source['kind'] !== 'town_law') throw new ContentParseError('kind_mismatch', 'kind', 'expected town_law');
  if (source['schemaVersion'] !== 1) throw new ContentParseError('unsupported_schema_version', 'schemaVersion', 'expected 1');
  const edge = numbers(source['edge'], 'edge', { left: 4_095, top: 4_095, right: 4_095, bottom: 4_095 });
  if (edge.right <= edge.left || edge.bottom <= edge.top) fail('edge', 'expected a box');
  const senses = record(source['senses'], 'senses', ['people', 'guards']);
  const taking = record(source['taking'], 'taking', ['tenths', 'dearFromBronze', 'dearTenths', 'mostCarried', 'warnSeconds']);
  const settle = record(source['settle'], 'settle', ['bronzeAMinute', 'mostSeconds', 'room', 'out', 'cell']);
  const cell = settle['cell'] === undefined ? undefined : record(settle['cell'], 'settle.cell', ['tileX', 'tileY', 'x', 'y', 'lock']);
  const room = place(settle['room'], 'settle.room');
  if (cell !== undefined && room.space === undefined) fail('settle.room.space', 'a cell needs a room');
  const crimes = source['crimes'], priced = record(crimes, 'crimes', typeof crimes === 'object' && crimes !== null ? Object.keys(crimes) : []);
  for (const kind of CRIME_KINDS) if (priced[kind] === undefined) fail(`crimes.${kind}`, 'every deed the town can know needs a price');
  const trespass = record(source['trespass'], 'trespass', ['askSeconds', 'closingSeconds', 'forgetMinutes', 'newcomerMinutes', 'nearTiles', 'strike']), strike = record(trespass['strike'], 'trespass.strike', ['damagePermille', 'everyTenths']);
  const buyer = record(source['buyer'], 'buyer', ['npc', 'fromHour', 'untilHour', 'payPermille', 'fullBronzeADay', 'afterPermille', 'clearPermille', 'clearedADay']);
  const words = record(source['words'], 'words', TOWN_WORDS);
  const visits = source['visits'] === undefined ? undefined : list(source['visits'], 'visits').map((stops, index) => list(stops, `visits[${index}]`).map((stop, at) => {
    const one = place(stop, `visits[${index}][${at}]`); return one.space === undefined ? fail(`visits[${index}][${at}].space`, 'expected a room') : one; }));
  const goods = list(source['goods'], 'goods').map((entry, index): TownGood => {
    const path = `goods[${index}]`, good = record(entry, path, ['id', 'item', 'space', 'x', 'y', 'up', 'size', 'owner', 'trade', 'inside', 'opens']), id = text(good['id'], `${path}.id`, 40);
    if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(id)) fail(`${path}.id`, 'expected a plain name');
    if (good['owner'] === undefined && (good['trade'] ?? good['inside'] ?? good['opens']) !== undefined) fail(`${path}.owner`, 'only food on a laid table belongs to nobody');
    return { id, item: reference(good['item'], `${path}.item`, 'item'), space: reference(good['space'], `${path}.space`, 'space'), x: whole(good, path, 'x', 0, 4_095), y: whole(good, path, 'y', 0, 4_095),
      up: whole(good, path, 'up', 0, 64), size: TOWN_GOOD_SIZES.find(size => size === good['size']) ?? fail(`${path}.size`, `expected ${TOWN_GOOD_SIZES.join(', ')}`), ...(good['owner'] === undefined ? {} : { owner: reference(good['owner'], `${path}.owner`, 'npc') }), ...(good['trade'] === undefined ? {} : { trade: trade(good['trade'], `${path}.trade`) }),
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
  const picking = record(source['picking'], 'picking', ['kinds', 'slipsAPick', 'picks', 'slipTenths', 'easyPermille', 'oil']), kinds = record(picking['kinds'], 'picking.kinds', TOWN_LOCK_KINDS);
  const legacy = picking['slipsAPick'] !== undefined;
  if (legacy && (picking['picks'] !== undefined || picking['oil'] !== undefined)) fail('picking', 'use either slipsAPick or picks and oil');
  const oil = legacy ? null : record(picking['oil'], 'picking.oil', ['item', 'noisePermille', 'minutes']);
  const picks = legacy ? undefined : list(picking['picks'], 'picking.picks').map((entry, index): TownPick => {
    const path = `picking.picks[${index}]`, pick = record(entry, path, ['item', 'slips', 'locks', 'noisePermille', 'slowPermille', 'slowTenths', 'firstFor']);
    return { item: reference(pick['item'], `${path}.item`, 'item'), slips: whole(pick, path, 'slips', 0, 20), locks: whole(pick, path, 'locks', 0, 60), noisePermille: whole(pick, path, 'noisePermille', 0, 4_000),
      slowPermille: whole(pick, path, 'slowPermille', 100, 4_000), slowTenths: whole(pick, path, 'slowTenths', 0, 400),
      ...(pick['firstFor'] === undefined ? {} : { firstFor: list(pick['firstFor'], `${path}.firstFor`).map((kind, at) => TOWN_LOCK_KINDS.find(one => one === kind) ?? fail(`${path}.firstFor[${at}]`, `expected ${TOWN_LOCK_KINDS.join(', ')}`)) }) };
  });
  const locked = list(source['locked'], 'locked', 0).map((entry, index): TownLock => {
    const path = `locked[${index}]`, lock = record(entry, path, ['id', 'name', 'lock', 'space', 'x', 'y', 'owner', 'loot', 'key']), id = text(lock['id'], `${path}.id`, 40);
    if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(id)) fail(`${path}.id`, 'expected a plain name');
    if (id === 'cell_door') fail(`${path}.id`, 'reserved for the watch room');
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
      const path = `guards[${index}]`, guard = record(entry, path, ['npc', 'fromHour', 'untilHour', 'round', 'visits', 'rest']), round = list(guard['round'], `${path}.round`, 2).map((stop, at) => place(stop, `${path}.round[${at}]`));
      const goes = guard['visits'] === undefined ? undefined : record(guard['visits'], `${path}.visits`, ['after', 'first']);
      return { npc: reference(guard['npc'], `${path}.npc`, 'npc'), fromHour: whole(guard, path, 'fromHour', 0, HOUR), untilHour: whole(guard, path, 'untilHour', 0, HOUR),
        round, ...(goes === undefined ? {} : { visits: { after: whole(goes, `${path}.visits`, 'after', 0, round.length - 1), first: whole(goes, `${path}.visits`, 'first', 0, (visits?.length ?? fail(`${path}.visits`, 'the law has no visits')) - 1) } }), rest: place(guard['rest'], `${path}.rest`) };
    }),
    ...(visits === undefined ? {} : { visits }),
    chase: numbers(source['chase'], 'chase', { walkPermille: 2_000, runPermille: 2_000, callSeconds: 60, wakeSeconds: 60, searchSeconds: 300, giveUpSeconds: 600, holdTenths: 100, chooseSeconds: 300 }),
    ...(source['standing'] === undefined ? {} : { standing: parseStanding(source['standing']) }),
    crimes: Object.fromEntries(Object.entries(priced).map(([kind, entry]) => {
      const path = `crimes.${kind}`, crime = record(entry, path, ['bronze', 'seconds', 'remembersMinutes', 'says']);
      if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(kind)) fail(path, 'expected a plain name');
      return [kind, { bronze: whole(crime, path, 'bronze', 0, 1_000_000), seconds: whole(crime, path, 'seconds', 0, 3_600), remembersMinutes: whole(crime, path, 'remembersMinutes', 1, 43_200), says: text(crime['says'], `${path}.says`, 80) }];
    })) as unknown as TownLawDefinition['crimes'],
    settle: { bronzeAMinute: whole(settle, 'settle', 'bronzeAMinute', 1, 1_000_000), mostSeconds: whole(settle, 'settle', 'mostSeconds', 30, 3_600), room, out: place(settle['out'], 'settle.out'),
      ...(cell === undefined ? {} : { cell: { tileX: whole(cell, 'settle.cell', 'tileX', 0, 4_095), tileY: whole(cell, 'settle.cell', 'tileY', 0, 4_095),
        x: whole(cell, 'settle.cell', 'x', 0, 16_383), y: whole(cell, 'settle.cell', 'y', 0, 16_383),
        lock: TOWN_LOCK_KINDS.find(kind => kind === cell['lock']) ?? fail('settle.cell.lock', 'expected a lock') } }) },
    memory: numbers(source['memory'], 'memory', { warnedMinutes: 1_440, dearerPermille: 500, manyADay: 100 }),
    trespass: {
      // Nobody is called for somebody who was never asked, or who had no time to go.
      askSeconds: list(trespass['askSeconds'], 'trespass.askSeconds').map((seconds, at) => typeof seconds === 'number' && Number.isInteger(seconds) && seconds >= 5 && seconds <= 120 ? seconds : fail(`trespass.askSeconds[${at}]`, 'expected integer 5..120')),
      closingSeconds: whole(trespass, 'trespass', 'closingSeconds', 10, 600), forgetMinutes: whole(trespass, 'trespass', 'forgetMinutes', 0, 1_440), newcomerMinutes: whole(trespass, 'trespass', 'newcomerMinutes', 0, 1_440), nearTiles: whole(trespass, 'trespass', 'nearTiles', 0, 8),
      strike: { damagePermille: whole(strike, 'trespass.strike', 'damagePermille', 1, 1_000), everyTenths: whole(strike, 'trespass.strike', 'everyTenths', 3, 100) },
    },
    noise: numbers(source['noise'], 'noise', { nightFromHour: HOUR, nightUntilHour: HOUR, turnSeconds: 60, walkSeconds: 300, lookSeconds: 300, againSeconds: 3_600, wakeSeconds: 300, threadSeconds: 900 }),
    buyer: { npc: reference(buyer['npc'], 'buyer.npc', 'npc'), fromHour: whole(buyer, 'buyer', 'fromHour', 0, HOUR), untilHour: whole(buyer, 'buyer', 'untilHour', 0, HOUR), payPermille: whole(buyer, 'buyer', 'payPermille', 0, 1_000),
      fullBronzeADay: whole(buyer, 'buyer', 'fullBronzeADay', 0, 1_000_000), afterPermille: whole(buyer, 'buyer', 'afterPermille', 0, 1_000), clearPermille: whole(buyer, 'buyer', 'clearPermille', 0, 2_000), clearedADay: whole(buyer, 'buyer', 'clearedADay', 0, 24) },
    fences,
    words: Object.fromEntries(TOWN_WORDS.map(word => [word, list(words[word], `words.${word}`).map((line, at) => text(line, `words.${word}[${at}]`, 80))])) as unknown as TownLawDefinition['words'],
    goods,
    picking: { kinds: Object.fromEntries(TOWN_LOCK_KINDS.map(kind => [kind, numbers(kinds[kind], `picking.kinds.${kind}`, { pins: 8, riseTenths: 60, bandPermille: 500 })])) as unknown as TownLawDefinition['picking']['kinds'],
      ...(oil === null || picks === undefined ? { slipsAPick: whole(picking, 'picking', 'slipsAPick', 1, 20) } : {
        picks, oil: { item: reference(oil['item'], 'picking.oil.item', 'item'), noisePermille: whole(oil, 'picking.oil', 'noisePermille', 0, 1_000), minutes: whole(oil, 'picking.oil', 'minutes', 1, 1_440) },
      }), slipTenths: whole(picking, 'picking', 'slipTenths', 0, 400), easyPermille: whole(picking, 'picking', 'easyPermille', 1_000, 10_000) },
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
    law.standing?.forEach((rule, at) => {
      if (rule.holder.startsWith('guild:')) needs(`standing[${at}].holder`, rule.holder);
      needs(`standing[${at}].board`, rule.board);
      needs(`standing[${at}].icon`, rule.icon);
      for (const key of ['people', 'quests', 'orders', 'shops', 'concerns'] as const) for (const id of rule[key]) needs(`standing[${at}].${key}`, id);
    });
    law.goods.forEach((good, at) => { needs(`goods[${at}].item`, good.item); needs(`goods[${at}].space`, good.space); needs(`goods[${at}].owner`, good.owner);
      if (good.owner === undefined && (there.get(good.item) as { readonly food?: unknown } | undefined)?.food === undefined) found.push({ id: law.id, path: `goods[${at}].owner`, message: 'only food may belong to nobody' }); });
    law.locked.forEach((lock, at) => { needs(`locked[${at}].space`, lock.space); needs(`locked[${at}].owner`, lock.owner); needs(`locked[${at}].loot`, lock.loot); needs(`locked[${at}].key`, lock.key); });
    law.picking.picks?.forEach((pick, at) => needs(`picking.picks[${at}].item`, pick.item)); needs('picking.oil.item', law.picking.oil?.item);
    law.guards.forEach((guard, at) => { needs(`guards[${at}].npc`, guard.npc); [...guard.round, guard.rest].forEach(stop => needs(`guards[${at}].round`, stop.space)); });
    law.visits?.forEach((stops, at) => stops.forEach(({ space }) => needs(`visits[${at}]`, space)));
    law.fences.forEach((fence, at) => needs(`fences[${at}].npc`, fence.npc));
    needs('buyer.npc', law.buyer.npc); needs('settle.room.space', law.settle.room.space); needs('settle.out.space', law.settle.out.space);
    if (law.settle.room.space === undefined) found.push({ id: law.id, path: 'settle.room', message: 'the watch room has to be a room' });
  }
  return found;
}
