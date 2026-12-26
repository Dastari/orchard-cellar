import { QUEST_TALK_MENU } from '../quest-engine/model.js';
import { parseNpcOutfit } from './npc-definition.js';
import { QUEST_SCENE_LIMITS, QUEST_SCENE_LOOKS, type QuestSceneAnswer, type QuestSceneAsk, type QuestSceneMove, type QuestSceneStep, type QuestSceneWritten } from './quest-scene.js';
import { isQuestFigure, isQuestOwn, MAX_QUEST_SHOWN_PER_STAGE, type QuestPersonRef, type QuestShown, type QuestShownFigure, type QuestShownList, type QuestShownLook } from './quest-shown.js';
import { readQuestMark } from './quest-mark.js';
import { HEARTH_FURNISHING_CATEGORIES, type HearthFurnishingCategory } from '../hearth-furnishing-categories.js';

/**
 * How a quest is written: stages joined by lines, ending in endings. The engine reads it through
 * `quest-engine/content.ts`. Design: wiki `Roadmap/Quest System`.
 */
export type QuestDefinitionId = `quest:${string}`;
export interface QuestItemAmountContent { readonly item: `item:${string}`; readonly count: number }
export interface QuestCounterContent { readonly statisticKind: string; readonly subjectKind: string }

export type QuestConditionContent =
  | { readonly allOf: readonly QuestConditionContent[] }
  | { readonly anyOf: readonly QuestConditionContent[] }
  | { readonly not: QuestConditionContent }
  | { readonly memory: { readonly key: string; readonly equals?: string | number | boolean } }
  | { readonly questState: { readonly quest: QuestDefinitionId; readonly state: 'available' | 'active' | 'complete' | 'turned_in' } }
  | { readonly questEnding: { readonly quest: QuestDefinitionId; readonly ending: string } }
  | { readonly guild: { readonly id: `guild:${string}`; readonly membership?: 'none' | 'member' | 'finished' | 'left' | 'expelled'; readonly rankAtLeast?: string; readonly rankWhenLeft?: string; readonly timesLeftAtLeast?: number; readonly timesLeftAtMost?: number } }
  | { readonly noGuild: true }
  | { readonly standing: { readonly with: string; readonly atLeast?: number; readonly atMost?: number } }
  | { readonly knowsSpell: `spell:${string}` }
  | { readonly knowsRecipe: `recipe:${string}` }
  | { readonly wears: `item:${string}` }
  | { readonly hasItem: QuestItemAmountContent }
  | { readonly bronzeAtLeast: number }
  | { readonly skillRank: { readonly skill: string; readonly atLeast: number } }
  | { readonly statisticAtLeast: { readonly kind: string; readonly subject?: string; readonly value: number } }
  /** Minutes of the game day; a span over midnight runs from the later to the earlier number. */
  | { readonly timeOfDay: { readonly fromMinute: number; readonly toMinute: number } }
  | { readonly season: string }
  | { readonly weather: string }
  | { readonly moon: string }
  | { readonly partySizeAtLeast: number }
  | { readonly inPlace: string }
  /** How much lies in a store that all players fill together. */
  | { readonly storeHolds: { readonly store: string; readonly item: `item:${string}`; readonly atLeast: number } };

export interface QuestRewardContent {
  readonly bronze: number;
  readonly experience: readonly { readonly skill: string; readonly amount: number }[];
  readonly items: readonly QuestItemAmountContent[];
  readonly homesteadSizeTier?: number;
}
export interface QuestRewardOptionContent { readonly id: string; readonly label: string; readonly reward: QuestRewardContent }

export type QuestEffectContent =
  | { readonly kind: 'giveItems' | 'takeItems' | 'removeQuestItems'; readonly items: readonly QuestItemAmountContent[] }
  /** Lays a thing on a table for this player alone. Taking it counts for the goal. */
  | { readonly kind: 'placeSurfaceItem'; readonly goal: string; readonly surfaceId: string; readonly slot: number; readonly item: `item:${string}` }
  | { readonly kind: 'reward'; readonly reward: QuestRewardContent }
  | { readonly kind: 'remember'; readonly key: string; readonly value: string | number | boolean }
  | { readonly kind: 'changeStanding'; readonly with: string; readonly amount: number; readonly duty?: boolean }
  | { readonly kind: 'joinGuild' | 'leaveGuild' | 'finishGuild'; readonly guild: `guild:${string}` }
  | { readonly kind: 'setGuildRank'; readonly guild: `guild:${string}`; readonly rank: string }
  | { readonly kind: 'learnSpell'; readonly spell: `spell:${string}` }
  | { readonly kind: 'learnRecipe'; readonly recipe: `recipe:${string}` }
  /** A mixture of the Alchemy Bench. */ | { readonly kind: 'learnMixture'; readonly mixture: string }
  | { readonly kind: 'say'; readonly body: string; readonly tone: string; readonly durationTicks: number };

/** A pool, a vein or a bush only this player sees. It holds as much as the goal still needs. */
export interface QuestOwnResourceContent {
  readonly resourceId: string;
  readonly resourceKind: string;
  readonly spaceId: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly item: `item:${string}`;
}

export interface QuestWorkStepContent {
  /** What the key does, such as "Fit a new wheel". */
  readonly does: string;
  readonly takes?: readonly QuestItemAmountContent[];
  /** How the thing looks from then on. */
  readonly look?: QuestShownLook;
}

interface QuestGoalBase {
  readonly id: string;
  readonly label: string;
  readonly optional?: boolean;
  /** Not shown to the player before it is done. */
  readonly hidden?: boolean;
  /** Once done it stays done. */
  readonly sticky?: boolean;
  /** The hours in which something waits there, when it is not all day. A hint for the Pocket Compass: it never keeps a goal from being done.
   * Sealing a quest writes it, from the scene the goal leads to (`quest-hours.ts`). */
  readonly hours?: QuestGoalHours;
}
/** Full hours of the clock, as with a remark of a person: from the first until just before the last, also over midnight. */
export interface QuestGoalHours { readonly from: number; readonly to: number }
export type QuestGoalContent = QuestGoalBase & (
  | { readonly kind: 'equipment'; readonly category: 'weapon' | 'body' }
  | { readonly kind: 'furnishing'; readonly category: HearthFurnishingCategory }
  | { readonly kind: 'collect'; readonly items: readonly QuestItemAmountContent[] }
  | { readonly kind: 'statistic'; readonly statisticKind: string; readonly subjectKind: string; readonly count: number; readonly ownResource?: QuestOwnResourceContent; readonly anySubject?: true; readonly place?: `place:${string}` }
  /** `store`: it goes into a store that all players fill together, and what anybody brings counts for everybody. */
  | { readonly kind: 'give'; readonly npcs: readonly QuestPersonRef[]; readonly item: `item:${string}`; readonly count: number; readonly store?: string }
  /** One press of the key after the other beside a thing of the quest's own: mend it, load it, open it, spoil it. */
  | { readonly kind: 'work'; readonly thing: `own:${string}`; readonly steps: readonly QuestWorkStepContent[] }
  /** Seconds spent at a named place. A line that asks for "not there" decides what leaving means. */
  | { readonly kind: 'stay'; readonly place: `place:${string}`; readonly seconds: number; readonly dailyLimit?: number }
  | { readonly kind: 'action'; readonly actionKind: string; readonly count: number }
  /** A named place, or a spot on the map for a goal that no named place fits. */
  | { readonly kind: 'location'; readonly place: `place:${string}` }
  | { readonly kind: 'location'; readonly spaceId: number; readonly x: number; readonly y: number; readonly radiusFixed: number }
  | { readonly kind: 'talk'; readonly npcs: readonly QuestPersonRef[]; readonly count: number }
  | { readonly kind: 'condition'; readonly when: QuestConditionContent }
  | { readonly kind: 'days'; readonly counter: QuestCounterContent; readonly perDay: number; readonly days: number }
);

export type QuestLineTriggerContent =
  | { readonly kind: 'done' }
  | { readonly kind: 'handIn' }
  | { readonly kind: 'choice'; readonly choice: string; readonly needsGoals?: boolean }
  | { readonly kind: 'timeout' }
  /** `place`: only what happens there. */
  | { readonly kind: 'event'; readonly counter: QuestCounterContent; readonly count: number; readonly place?: `place:${string}` }
  | { readonly kind: 'when' }
  /** The scene of the stage is over. `ends`: only when it ended in this way. */
  | { readonly kind: 'scene'; readonly ends?: string };

export interface QuestLineContent {
  readonly id: string;
  /** A stage or an ending. */
  readonly to: string;
  readonly trigger: QuestLineTriggerContent;
  readonly conditions?: readonly QuestConditionContent[];
  readonly effects?: readonly QuestEffectContent[];
}

/** Something small the first time a thing happens, once for each player and without moving the quest on. */
export interface QuestMomentContent {
  readonly id: string;
  readonly event: 'water_crop';
  readonly subjectKind: string;
  readonly effects: readonly QuestEffectContent[];
}

export type QuestAnswerPullContent = { readonly kind: 'accept' } | { readonly kind: 'handIn' } | { readonly kind: 'choice'; readonly choice: string };
export interface QuestTalkAnswerContent {
  readonly id: string;
  readonly label: string;
  /** The next page, or `menu` for the person's own menu. Absent: the talk ends. */
  readonly to?: string;
  readonly tone?: 'accept' | 'decline';
  readonly conditions?: readonly QuestConditionContent[];
  /** What the player reads beside an answer they cannot give yet. Absent: they do not see the answer. */
  readonly lacks?: string;
  /** Once for each time the stage begins. */
  readonly effects?: readonly QuestEffectContent[];
  readonly pulls?: QuestAnswerPullContent;
}
export interface QuestTalkPageContent {
  readonly id: string;
  /** Absent: the name of the person. */
  readonly speaker?: string;
  readonly body: string;
  /** Other words for some players: the first whose conditions are true. */
  readonly variants?: readonly { readonly conditions: readonly QuestConditionContent[]; readonly body: string }[];
  /** Absent: the player can only end the talk. */
  readonly answers?: readonly QuestTalkAnswerContent[];
}
/** What one person has to say in a stage. The game puts it into their own menu. */
export interface QuestTalkContent {
  readonly id: string;
  readonly npc: QuestPersonRef;
  /** Absent: the title of the quest. */
  readonly label?: string;
  /** Only while the goals are still open, or only once they are met. */
  readonly goals?: 'open' | 'done';
  readonly conditions?: readonly QuestConditionContent[];
  /** The first one is said first. */
  readonly pages: readonly QuestTalkPageContent[];
}

export interface QuestStageContent {
  readonly id: string;
  /** Absent: the title and the summary of the quest. */
  readonly title?: string;
  readonly text?: string;
  readonly goals: readonly QuestGoalContent[];
  /** How many of the goals that are not optional. Absent: all of them. */
  readonly need?: number;
  /** One goal after the other. */
  readonly ordered?: boolean;
  readonly clockTicks?: number;
  readonly onEnter?: readonly QuestEffectContent[];
  readonly moments?: readonly QuestMomentContent[];
  readonly talks?: readonly QuestTalkContent[];
  /** People and things that only this player sees. */
  readonly shows?: QuestShownList;
  /** Plays once for this player while the stage lasts, when they come near. */
  readonly scene?: QuestSceneWritten;
  /** Tried from top to bottom; the first that fits is taken. */
  readonly lines: readonly QuestLineContent[];
}

export interface QuestEndingContent {
  readonly id: string;
  /** Absent: the title of the quest. */
  readonly title?: string;
  readonly text?: string;
  readonly outcome: 'success' | 'failure' | 'open';
  readonly reward?: QuestRewardContent;
  readonly chooseOne?: readonly QuestRewardOptionContent[];
  readonly effects?: readonly QuestEffectContent[];
}

export interface QuestContentDefinition {
  readonly id: QuestDefinitionId;
  readonly kind: 'quest';
  readonly schemaVersion: 1;
  readonly retired?: true;
  readonly replacement?: QuestDefinitionId;
  readonly title: string;
  readonly summary: string;
  readonly giver: `npc:${string}`;
  readonly contract?: { readonly board: `npc:${string}`; readonly grade: string; readonly order: number };
  readonly prerequisites?: readonly QuestDefinitionId[];
  readonly offerWhen?: readonly QuestConditionContent[];
  /** How the quest is offered. Absent: the person's own talk does it. */
  readonly offer?: QuestTalkContent;
  readonly repeat?: { readonly kind: 'afterTicks'; readonly ticks: number } | { readonly kind: 'day' };
  readonly start: string;
  readonly onStart?: readonly QuestEffectContent[];
  readonly onAbandon?: readonly QuestEffectContent[];
  readonly stages: readonly QuestStageContent[];
  readonly endings: readonly QuestEndingContent[];
}

const fail = (path: string, message: string): never => { throw new Error(`${path}: ${message}`); };
/** Reads one object and refuses every key nobody asked for, so a misspelled word cannot be lost in silence. */
class Reader {
  readonly #source: Record<string, unknown>;
  readonly #read = new Set<string>();
  constructor(value: unknown, readonly path: string) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'expected object');
    this.#source = value as Record<string, unknown>;
  }
  has(key: string): boolean { return this.#source[key] !== undefined; }
  raw(key: string): unknown { this.#read.add(key); return this.#source[key]; }
  at(key: string): string { return `${this.path}.${key}`; }
  text(key: string): string { const value = this.raw(key); return typeof value === 'string' && value.length > 0 ? value : fail(this.at(key), 'expected non-empty string'); }
  /** A name that goes between the game and the world, as part of a longer one. */
  slug(key: string): string { const value = this.raw(key); return typeof value === 'string' && /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(value) ? value : fail(this.at(key), 'expected slug'); }
  /** Text that may be empty: a counter without a subject. */
  subject(key: string): string { const value = this.raw(key); return value === undefined ? '' : typeof value === 'string' ? value : fail(this.at(key), 'expected string'); }
  integer(key: string, minimum = 0): number { const value = this.raw(key); return Number.isSafeInteger(value) && (value as number) >= minimum ? value as number : fail(this.at(key), `expected safe integer >= ${minimum}`); }
  flag(key: string): boolean { const value = this.raw(key); return typeof value === 'boolean' ? value : fail(this.at(key), 'expected true or false'); }
  state(key: string): string | number | boolean {
    const value = this.raw(key);
    return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ? value : fail(this.at(key), 'expected text, number, true or false');
  }
  one<const T extends string>(key: string, allowed: readonly T[]): T { const value = this.raw(key); return allowed.find((entry) => entry === value) ?? fail(this.at(key), `expected ${allowed.join(', ')}`); }
  id<K extends string>(key: string, kind: K): `${K}:${string}` { return reference(this.raw(key), kind, this.at(key)); }
  list<T>(key: string, each: (value: unknown, path: string) => T): T[] { const value = this.raw(key); return Array.isArray(value) ? value.map((entry: unknown, index) => each(entry, `${this.at(key)}[${index}]`)) : fail(this.at(key), 'expected array'); }
  object(key: string): Reader { return new Reader(this.raw(key), this.at(key)); }
  /** Keys that may be absent stay absent. */
  maybe<K extends string, T>(key: K, read: (key: K) => T): { readonly [P in K]?: T } { return this.has(key) ? { [key]: read(key) } as { [P in K]: T } : {}; }
  end<T>(value: T): T { for (const key of Object.keys(this.#source)) if (!this.#read.has(key)) fail(this.at(key), 'is not known here'); return value; }
}
function reference<K extends string>(value: unknown, kind: K, path: string): `${K}:${string}` {
  return typeof value === 'string' && new RegExp(`^${kind}:[a-z0-9]+(?:_[a-z0-9]+)*$`, 'u').test(value) ? value as `${K}:${string}` : fail(path, `expected ${kind}: slug`);
}
/** Somebody of the game, or somebody only the player of this quest sees. */
const person = (value: unknown, path: string): QuestPersonRef => reference(value, typeof value === 'string' && isQuestOwn(value) ? 'own' : 'npc', path);
const unsigned = (source: Reader, key: string): string => {
  const value = source.text(key);
  return /^\d+$/u.test(value) && BigInt(value) <= 0xffff_ffff_ffff_ffffn ? value : fail(source.at(key), 'expected unsigned 64-bit integer text');
};

const itemAmount = (value: unknown, path: string): QuestItemAmountContent => { const source = new Reader(value, path); return source.end({ item: source.id('item', 'item'), count: source.integer('count', 1) }); };
const counter = (value: unknown, path: string): QuestCounterContent => { const source = new Reader(value, path); return source.end({ statisticKind: source.text('statisticKind'), subjectKind: source.subject('subjectKind') }); };

const GUILD_MEMBERSHIP = ['none', 'member', 'finished', 'left', 'expelled'] as const;
const CONDITIONS: Readonly<Record<string, (source: Reader) => QuestConditionContent>> = {
  allOf: (source) => ({ allOf: source.list('allOf', parseQuestCondition) }),
  anyOf: (source) => ({ anyOf: source.list('anyOf', parseQuestCondition) }),
  not: (source) => ({ not: parseQuestCondition(source.raw('not'), source.at('not')) }),
  memory: (source) => { const part = source.object('memory'); return { memory: part.end({ key: part.text('key'), ...part.maybe('equals', (key) => part.state(key)) }) }; },
  questState: (source) => { const part = source.object('questState'); return { questState: part.end({ quest: part.id('quest', 'quest'), state: part.one('state', ['available', 'active', 'complete', 'turned_in']) }) }; },
  questEnding: (source) => { const part = source.object('questEnding'); return { questEnding: part.end({ quest: part.id('quest', 'quest'), ending: part.text('ending') }) }; },
  guild: (source) => {
    const part = source.object('guild');
    return { guild: part.end({ id: part.id('id', 'guild'), ...part.maybe('membership', (key) => part.one(key, GUILD_MEMBERSHIP)), ...part.maybe('rankAtLeast', (key) => part.text(key)), ...part.maybe('rankWhenLeft', (key) => part.text(key)),
      ...part.maybe('timesLeftAtLeast', (key) => part.integer(key)), ...part.maybe('timesLeftAtMost', (key) => part.integer(key)) }) };
  },
  noGuild: (source) => ({ noGuild: (source.flag('noGuild') || fail(source.at('noGuild'), 'expected true')) as true }),
  standing: (source) => { const part = source.object('standing'); return { standing: part.end({ with: part.text('with'), ...part.maybe('atLeast', (key) => part.integer(key, Number.MIN_SAFE_INTEGER)), ...part.maybe('atMost', (key) => part.integer(key, Number.MIN_SAFE_INTEGER)) }) }; },
  knowsSpell: (source) => ({ knowsSpell: source.id('knowsSpell', 'spell') }),
  knowsRecipe: (source) => ({ knowsRecipe: source.id('knowsRecipe', 'recipe') }),
  wears: (source) => ({ wears: source.id('wears', 'item') }),
  hasItem: (source) => ({ hasItem: itemAmount(source.raw('hasItem'), source.at('hasItem')) }),
  bronzeAtLeast: (source) => ({ bronzeAtLeast: source.integer('bronzeAtLeast') }),
  skillRank: (source) => { const part = source.object('skillRank'); return { skillRank: part.end({ skill: part.text('skill'), atLeast: part.integer('atLeast') }) }; },
  statisticAtLeast: (source) => { const part = source.object('statisticAtLeast'); return { statisticAtLeast: part.end({ kind: part.text('kind'), ...part.maybe('subject', (key) => part.text(key)), value: part.integer('value') }) }; },
  timeOfDay: (source) => { const part = source.object('timeOfDay'); return { timeOfDay: part.end({ fromMinute: part.integer('fromMinute'), toMinute: part.integer('toMinute') }) }; },
  season: (source) => ({ season: source.text('season') }),
  weather: (source) => ({ weather: source.text('weather') }),
  moon: (source) => ({ moon: source.text('moon') }),
  partySizeAtLeast: (source) => ({ partySizeAtLeast: source.integer('partySizeAtLeast', 1) }),
  inPlace: (source) => ({ inPlace: source.text('inPlace') }),
  storeHolds: (source) => { const part = source.object('storeHolds'); return { storeHolds: part.end({ store: part.slug('store'), item: part.id('item', 'item'), atLeast: part.integer('atLeast', 1) }) }; },
};
export function parseQuestCondition(value: unknown, path: string): QuestConditionContent {
  const source = new Reader(value, path), keys = Object.keys(value as object), read = CONDITIONS[keys[0] ?? ''];
  return keys.length === 1 && read !== undefined ? source.end(read(source)) : fail(path, 'expected one condition');
}

function parseReward(value: unknown, path: string): QuestRewardContent {
  const source = new Reader(value, path);
  return source.end({
    bronze: source.integer('bronze'),
    experience: source.list('experience', (entry, at) => { const part = new Reader(entry, at); return part.end({ skill: part.text('skill'), amount: part.integer('amount') }); }),
    items: source.list('items', itemAmount),
    ...source.maybe('homesteadSizeTier', (key) => source.integer(key)),
  });
}
const parseRewardOption = (value: unknown, path: string): QuestRewardOptionContent => { const source = new Reader(value, path); return source.end({ id: source.text('id'), label: source.text('label'), reward: parseReward(source.raw('reward'), source.at('reward')) }); };

function readEffect(source: Reader): QuestEffectContent {
  const kind = source.text('kind');
  switch (kind) {
    case 'giveItems': case 'takeItems': case 'removeQuestItems': return { kind, items: source.list('items', itemAmount) };
    case 'placeSurfaceItem': return { kind, goal: source.text('goal'), surfaceId: unsigned(source, 'surfaceId'), slot: source.integer('slot'), item: source.id('item', 'item') };
    case 'reward': return { kind, reward: parseReward(source.raw('reward'), source.at('reward')) };
    case 'remember': return { kind, key: source.text('key'), value: source.state('value') };
    case 'changeStanding': return { kind, with: source.text('with'), amount: source.integer('amount', Number.MIN_SAFE_INTEGER), ...source.maybe('duty', (key) => source.flag(key)) };
    case 'joinGuild': case 'leaveGuild': case 'finishGuild': return { kind, guild: source.id('guild', 'guild') };
    case 'setGuildRank': return { kind, guild: source.id('guild', 'guild'), rank: source.text('rank') };
    case 'learnSpell': return { kind, spell: source.id('spell', 'spell') };
    case 'learnRecipe': return { kind, recipe: source.id('recipe', 'recipe') };
    case 'learnMixture': return { kind, mixture: source.slug('mixture') };
    case 'say': return { kind, body: source.text('body'), tone: source.text('tone'), durationTicks: source.integer('durationTicks', 1) };
    default: return fail(source.at('kind'), `unknown quest effect ${kind}`);
  }
}
const parseEffect = (value: unknown, path: string): QuestEffectContent => { const source = new Reader(value, path); return source.end(readEffect(source)); };

function parseOwnResource(value: unknown, path: string): QuestOwnResourceContent {
  const source = new Reader(value, path);
  return source.end({ resourceId: unsigned(source, 'resourceId'), resourceKind: source.text('resourceKind'), spaceId: source.integer('spaceId'),
    tileX: source.integer('tileX', Number.MIN_SAFE_INTEGER), tileY: source.integer('tileY', Number.MIN_SAFE_INTEGER), item: source.id('item', 'item') });
}

function parseWorkStep(value: unknown, path: string): QuestWorkStepContent {
  const source = new Reader(value, path);
  return source.end({ does: source.text('does'), ...source.maybe('takes', (key) => source.list(key, itemAmount)), ...source.maybe('look', (key) => parseLook(source.raw(key), source.at(key))) });
}
function goalHours(value: unknown, path: string): QuestGoalHours {
  const source = new Reader(value, path), hour = (key: string): number => { const read = source.integer(key); return read < 24 ? read : fail(source.at(key), 'expected an hour from 0 to 23'); };
  return source.end({ from: hour('from'), to: hour('to') });
}
function readGoal(source: Reader): QuestGoalContent {
  const kind = source.text('kind'), shared: QuestGoalBase = {
    id: source.text('id'), label: source.text('label'),
    ...source.maybe('optional', (key) => source.flag(key)), ...source.maybe('hidden', (key) => source.flag(key)), ...source.maybe('sticky', (key) => source.flag(key)), ...source.maybe('hours', (key) => goalHours(source.raw(key), source.at(key))),
  };
  switch (kind) {
    case 'equipment': return { ...shared, kind, category: source.one('category', ['weapon', 'body']) };
    case 'furnishing': return { ...shared, kind, category: source.one('category', HEARTH_FURNISHING_CATEGORIES) };
    case 'collect': return { ...shared, kind, items: source.list('items', itemAmount) };
    case 'statistic': return { ...shared, kind, statisticKind: source.text('statisticKind'), subjectKind: source.subject('subjectKind'), count: source.integer('count', 1), ...source.maybe('ownResource', (key) => parseOwnResource(source.raw(key), source.at(key))),
      ...(source.has('anySubject') ? { anySubject: source.flag('anySubject') || fail(source.at('anySubject'), 'is true or not there') } as { anySubject: true } : {}), ...source.maybe('place', (key) => source.id(key, 'place')) };
    case 'give': return { ...shared, kind, npcs: source.list('npcs', person), item: source.id('item', 'item'), count: source.integer('count', 1), ...source.maybe('store', (key) => source.slug(key)) };
    case 'work': return { ...shared, kind, thing: source.id('thing', 'own'), steps: source.list('steps', parseWorkStep) };
    case 'stay': return { ...shared, kind, place: source.id('place', 'place'), seconds: source.integer('seconds', 1), ...source.maybe('dailyLimit', (key) => source.integer(key, 1)) };
    case 'action': return { ...shared, kind, actionKind: source.text('actionKind'), count: source.integer('count', 1) };
    case 'location': return source.has('place') ? { ...shared, kind, place: source.id('place', 'place') } : { ...shared, kind, spaceId: source.integer('spaceId'), x: source.integer('x', Number.MIN_SAFE_INTEGER), y: source.integer('y', Number.MIN_SAFE_INTEGER), radiusFixed: source.integer('radiusFixed', 1) };
    case 'talk': return { ...shared, kind, npcs: source.list('npcs', person), count: source.integer('count', 1) };
    case 'condition': return { ...shared, kind, when: parseQuestCondition(source.raw('when'), source.at('when')) };
    case 'days': return { ...shared, kind, counter: counter(source.raw('counter'), source.at('counter')), perDay: source.integer('perDay', 1), days: source.integer('days', 1) };
    default: return fail(source.at('kind'), `unknown quest goal ${kind}`);
  }
}
const parseGoal = (value: unknown, path: string): QuestGoalContent => { const source = new Reader(value, path); return source.end(readGoal(source)); };

function readTrigger(source: Reader): QuestLineTriggerContent {
  const kind = source.one('kind', ['done', 'handIn', 'choice', 'timeout', 'event', 'when', 'scene']);
  if (kind === 'scene') return { kind, ...source.maybe('ends', (key) => source.slug(key)) };
  if (kind === 'choice') return { kind, choice: source.text('choice'), ...source.maybe('needsGoals', (key) => source.flag(key)) };
  if (kind === 'event') return { kind, counter: counter(source.raw('counter'), source.at('counter')), count: source.integer('count', 1), ...source.maybe('place', (key) => source.id(key, 'place')) };
  return { kind };
}
function parseLine(value: unknown, path: string): QuestLineContent {
  const source = new Reader(value, path), trigger = source.object('trigger');
  return source.end({ id: source.text('id'), to: source.text('to'), trigger: trigger.end(readTrigger(trigger)),
    ...source.maybe('conditions', (key) => source.list(key, parseQuestCondition)), ...source.maybe('effects', (key) => source.list(key, parseEffect)) });
}
function parseMoment(value: unknown, path: string): QuestMomentContent {
  const source = new Reader(value, path);
  return source.end({ id: source.text('id'), event: source.one('event', ['water_crop']), subjectKind: source.text('subjectKind'), effects: source.list('effects', parseEffect) });
}
function parseAnswer(value: unknown, path: string): QuestTalkAnswerContent {
  const source = new Reader(value, path);
  const pull = (part: Reader): QuestAnswerPullContent => { const kind = part.one('kind', ['accept', 'handIn', 'choice']); return part.end(kind === 'choice' ? { kind, choice: part.text('choice') } : { kind }); };
  return source.end({
    id: source.slug('id'), label: source.text('label'), ...source.maybe('to', (key) => source.slug(key)), ...source.maybe('tone', (key) => source.one(key, ['accept', 'decline'])),
    ...source.maybe('conditions', (key) => source.list(key, parseQuestCondition)), ...source.maybe('lacks', (key) => source.text(key)),
    ...source.maybe('effects', (key) => source.list(key, parseEffect)), ...source.maybe('pulls', (key) => pull(source.object(key))),
  });
}
function parsePage(value: unknown, path: string): QuestTalkPageContent {
  const source = new Reader(value, path), id = source.slug('id');
  return source.end({
    id: id === QUEST_TALK_MENU ? fail(source.at('id'), 'is the name of the menu') : id, ...source.maybe('speaker', (key) => source.text(key)), body: source.text('body'),
    ...source.maybe('variants', (key) => source.list(key, (entry, at) => { const part = new Reader(entry, at); return part.end({ conditions: part.list('conditions', parseQuestCondition), body: part.text('body') }); })),
    ...source.maybe('answers', (key) => source.list(key, parseAnswer)),
  });
}
function parseTalk(value: unknown, path: string): QuestTalkContent {
  const source = new Reader(value, path), pages = source.list('pages', parsePage);
  return source.end({
    id: source.slug('id'), npc: person(source.raw('npc'), source.at('npc')), ...source.maybe('label', (key) => source.text(key)), ...source.maybe('goals', (key) => source.one(key, ['open', 'done'])),
    ...source.maybe('conditions', (key) => source.list(key, parseQuestCondition)), pages: pages.length > 0 ? pages : fail(source.at('pages'), 'expected at least one page'),
  });
}
function parseLook(value: unknown, path: string): QuestShownLook {
  const source = new Reader(value, path);
  return source.has('item') ? source.end({ item: source.id('item', 'item') }) : source.end({ object: source.id('object', 'object'), ...source.maybe('lit', (key) => source.flag(key)), ...source.maybe('open', (key) => source.flag(key)) });
}
function parseShown(value: unknown, path: string): QuestShown {
  const source = new Reader(value, path), kind = source.one('kind', ['person', 'thing', 'npc', 'object']);
  const base = { id: source.slug('id'), ...source.maybe('until', (key) => source.one(key, ['quest', 'ever'])) };
  const only = (key: string) => source.flag(key) ? true as const : fail(source.at(key), 'is true or not there'), greeting = () => source.maybe('greeting', (key) => source.text(key));
  if (kind === 'npc') return source.end({ ...base, kind, npc: source.id('npc', 'npc'), ...source.maybe('gone', only), ...greeting() });
  const at = { ...base, spaceId: source.integer('spaceId'), tileX: source.integer('tileX'), tileY: source.integer('tileY') };
  if (kind === 'object') {
    const look = parseLook(source.raw('look'), source.at('look'));
    return source.end({ ...at, kind, object: source.id('object', 'object'), look: 'object' in look ? look : fail(source.at('look'), 'expected an object') });
  }
  const name = source.text('name');
  return source.end(kind === 'person'
    ? { ...at, name, kind, facing: source.one('facing', ['up', 'down', 'left', 'right']), outfit: parseNpcOutfit(source.raw('outfit')), ...greeting(), ...source.maybe('standsFor', (key) => source.id(key, 'npc')), ...source.maybe('follows', only) }
    : { ...at, name, kind, look: parseLook(source.raw('look'), source.at('look')), ...source.maybe('line', (key) => source.text(key)), ...source.maybe('quiet', only) });
}
/** The list as it is written, or the mark that stands in its place. */
export function parseShownList(value: unknown, path = 'shows'): QuestShownList {
  if (typeof value === 'string') return readQuestMark(value) === null ? fail(path, 'expected array') : value;
  if (!Array.isArray(value)) return fail(path, 'expected array');
  if (value.length > MAX_QUEST_SHOWN_PER_STAGE) fail(path, `expected ${MAX_QUEST_SHOWN_PER_STAGE} at most`);
  return value.map((entry: unknown, index) => parseShown(entry, `${path}[${index}]`));
}
const FACINGS = ['up', 'down', 'left', 'right'] as const;
function parseSceneMove(value: unknown, path: string): QuestSceneMove {
  const source = new Reader(value, path), kind = source.one('kind', ['show', 'hide', 'walk', 'turn', 'set', 'say', 'light', 'door', 'sound', 'cover', 'look', 'flash', 'words', 'camera', 'hold']);
  const tile = () => ({ tileX: source.integer('tileX'), tileY: source.integer('tileY') });
  switch (kind) {
    case 'light': return source.end({ kind, level: source.integer('level') });
    case 'cover': return source.end(source.flag('on') ? { kind, on: true, way: source.one('way', ['fade', 'iris', 'wipe']), colour: source.one('colour', ['black', 'white']), ...source.maybe('round', (key) => source.slug(key)) } : { kind, on: false });
    case 'look': return source.end({ kind, look: source.one('look', QUEST_SCENE_LOOKS), level: source.integer('level') });
    case 'flash': return source.end({ kind });
    case 'words': return source.end({ kind, body: source.text('body') });
    case 'camera': return source.end(source.raw('back') !== undefined ? { kind, back: source.flag('back') ? true as const : fail(source.at('back'), 'is true or not there') } : source.raw('to') !== undefined ? { kind, to: source.slug('to'), near: source.integer('near') } : { kind, ...tile(), near: source.integer('near') });
    case 'hold': return source.end({ kind, on: source.flag('on') });
    case 'sound': return source.end({ kind, sound: source.slug('sound') });
    case 'door': { const id = source.slug('id'); return source.end(source.flag('open') ? { kind, id, open: true, ...tile() } : { kind, id, open: false }); }
    case 'show': case 'hide': return source.end({ kind, who: source.slug('who') });
    case 'walk': return source.end({ kind, who: source.slug('who'), ...tile() });
    case 'turn': return source.end({ kind, who: source.slug('who'), facing: source.one('facing', FACINGS) });
    case 'say': return source.end({ kind, who: source.slug('who'), body: source.text('body') });
    default: return source.end({ kind, who: source.slug('who'), ...source.maybe('lit', (key) => source.flag(key)), ...source.maybe('open', (key) => source.flag(key)) });
  }
}
function parseSceneAsk(source: Reader): QuestSceneAsk {
  const answer = (value: unknown, path: string): QuestSceneAnswer => { const part = new Reader(value, path); return part.end({ id: part.slug('id'), label: part.text('label'), ...part.maybe('to', (key) => part.slug(key)) }); };
  return source.end({
    who: source.slug('who'), body: source.text('body'), answers: source.list('answers', answer),
    ...source.maybe('silence', (key) => { const part = source.object(key); return part.end({ to: part.slug('to') }); }),
  });
}
function parseSceneStep(value: unknown, path: string): QuestSceneStep {
  const source = new Reader(value, path);
  return source.end({
    ...source.maybe('id', (key) => source.slug(key)), ticks: source.integer('ticks', 1), does: source.list('does', parseSceneMove),
    ...source.maybe('ask', (key) => parseSceneAsk(source.object(key))), ...source.maybe('mark', (key) => source.flag(key) ? true as const : fail(source.at(key), 'is true or not there')),
    ...source.maybe('next', (key) => source.raw(key) === null ? null : source.slug(key)), ...source.maybe('ends', (key) => source.slug(key)),
  });
}
/** The scene as it is written, or the mark that stands in its place. */
export function parseQuestScene(value: unknown, path = 'scene'): QuestSceneWritten {
  if (typeof value === 'string') return readQuestMark(value) === null ? fail(path, 'expected object') : value;
  const source = new Reader(value, path);
  const figure = (entry: unknown, at: string): QuestShownFigure => { const made = parseShown(entry, at); if ('follows' in made) fail(`${at}.follows`, 'is not for a scene'); return isQuestFigure(made) ? made : fail(`${at}.kind`, 'is somebody or something of the scene'); };
  const scene = source.end({ spaceId: source.integer('spaceId'), tileX: source.integer('tileX'), tileY: source.integer('tileY'), withinTiles: source.integer('withinTiles', 1), ...source.maybe('when', (key) => source.list(key, parseQuestCondition)),
    cast: source.list('cast', figure), steps: source.list('steps', parseSceneStep) });
  if (scene.cast.length > QUEST_SCENE_LIMITS.cast) fail(`${path}.cast`, `expected ${QUEST_SCENE_LIMITS.cast} at most`);
  if (scene.steps.length === 0 || scene.steps.length > QUEST_SCENE_LIMITS.steps) fail(`${path}.steps`, `expected 1 to ${QUEST_SCENE_LIMITS.steps}`);
  return scene;
}
function parseStage(value: unknown, path: string): QuestStageContent {
  const source = new Reader(value, path);
  return source.end({
    id: source.text('id'), ...source.maybe('title', (key) => source.text(key)), ...source.maybe('text', (key) => source.text(key)),
    goals: source.list('goals', parseGoal), ...source.maybe('need', (key) => source.integer(key)), ...source.maybe('ordered', (key) => source.flag(key)),
    ...source.maybe('clockTicks', (key) => source.integer(key, 1)), ...source.maybe('onEnter', (key) => source.list(key, parseEffect)),
    ...source.maybe('moments', (key) => source.list(key, parseMoment)), ...source.maybe('talks', (key) => source.list(key, parseTalk)),
    ...source.maybe('shows', (key) => parseShownList(source.raw(key), source.at(key))), ...source.maybe('scene', (key) => parseQuestScene(source.raw(key), source.at(key))),
    lines: source.list('lines', parseLine),
  });
}
function parseEnding(value: unknown, path: string): QuestEndingContent {
  const source = new Reader(value, path);
  return source.end({
    id: source.text('id'), ...source.maybe('title', (key) => source.text(key)), ...source.maybe('text', (key) => source.text(key)),
    outcome: source.one('outcome', ['success', 'failure', 'open']), ...source.maybe('reward', (key) => parseReward(source.raw(key), source.at(key))),
    ...source.maybe('chooseOne', (key) => source.list(key, parseRewardOption)), ...source.maybe('effects', (key) => source.list(key, parseEffect)),
  });
}
function parseRepeat(source: Reader): NonNullable<QuestContentDefinition['repeat']> {
  const kind = source.one('kind', ['afterTicks', 'day']);
  return source.end(kind === 'day' ? { kind } : { kind, ticks: source.integer('ticks', 1) });
}

export const QUEST_ONE_STAGE = 'goals';
export const QUEST_ONE_ENDING = 'turned_in';
type Loose = Record<string, unknown>;
/** The same object with some of its parts left away. */
export function withoutParts<T extends object, K extends keyof T>(value: T, ...parts: readonly K[]): T extends unknown ? Omit<T, K> : never {
  const rest: Partial<T> = { ...value };
  for (const part of parts) delete rest[part];
  return rest as unknown as T extends unknown ? Omit<T, K> : never;
}
/**
 * Quests used to be one list of objectives with things beside it. Rows written before the stages came still lie in the
 * live world and in its history, so they are read as what they are: one stage, one line that hands in, one ending.
 */
function fromObjectives(source: Loose): Loose {
  const { objectives, rewards, acceptItems, abandonRemovesItems, world, ...rest } = source;
  const list = (value: unknown): Loose[] => Array.isArray(value) ? value as Loose[] : [];
  const { surfaceItemsOnAccept, personalResource, narrativeTriggers } = (world ?? {}) as { surfaceItemsOnAccept?: unknown; personalResource?: Loose; narrativeTriggers?: unknown };
  const { objectiveId: ownFor, ...ownResource } = personalResource ?? {};
  const onStart = [
    ...acceptItems === undefined ? [] : [{ kind: 'giveItems', items: acceptItems }],
    ...list(surfaceItemsOnAccept).map(({ objectiveId, ...item }) => ({ kind: 'placeSurfaceItem', goal: objectiveId, ...item })),
  ];
  const delivered = list(objectives).filter((goal) => goal.kind === 'collect' && goal.consumeOnTurnIn === true).map((goal) => ({ kind: 'takeItems', items: goal.items }));
  const goals = list(objectives).map((goal) => ({ ...withoutParts(goal, 'consumeOnTurnIn'), ...(personalResource !== undefined && goal.id === ownFor ? { ownResource } : {}) }));
  const moments = list(narrativeTriggers).map(({ id, event, subjectKind, ...say }) => ({ id, event, subjectKind, effects: [{ kind: 'say', ...say }] }));
  return {
    ...rest, start: QUEST_ONE_STAGE, ...(onStart.length === 0 ? {} : { onStart }),
    ...(abandonRemovesItems === undefined ? {} : { onAbandon: [{ kind: 'removeQuestItems', items: abandonRemovesItems }] }),
    stages: [{
      id: QUEST_ONE_STAGE, goals: Array.isArray(objectives) ? goals : objectives,
      ...(moments.length === 0 ? {} : { moments }),
      lines: [{ id: 'hand_in', to: QUEST_ONE_ENDING, trigger: { kind: 'handIn' }, ...(delivered.length === 0 ? {} : { effects: delivered }) }],
    }],
    endings: [{ id: QUEST_ONE_ENDING, outcome: 'success', reward: rewards }],
  };
}

export function parseQuestDefinition(value: string | unknown): QuestContentDefinition {
  const decoded: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  const written = typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded) && 'objectives' in decoded ? fromObjectives(decoded as Loose) : decoded;
  const source = new Reader(written, '$');
  if (source.raw('kind') !== 'quest' || source.raw('schemaVersion') !== 1) throw new Error('$: invalid quest kind or schemaVersion');
  return source.end({
    id: source.id('id', 'quest'), kind: 'quest', schemaVersion: 1,
    ...source.maybe('retired', (key) => source.flag(key) ? true as const : fail(source.at(key), 'expected true')), ...source.maybe('replacement', (key) => source.id(key, 'quest')),
    title: source.text('title'), summary: source.text('summary'), giver: source.id('giver', 'npc'),
    ...source.maybe('contract', key => {
      const part = source.object(key);
      return part.end({ board: part.id('board', 'npc'), grade: part.text('grade'), order: part.integer('order', 1) });
    }),
    ...source.maybe('prerequisites', (key) => source.list(key, (entry, at) => reference(entry, 'quest', at))), ...source.maybe('offerWhen', (key) => source.list(key, parseQuestCondition)),
    ...source.maybe('offer', (key) => parseTalk(source.raw(key), source.at(key))),
    ...source.maybe('repeat', (key) => parseRepeat(source.object(key))), start: source.text('start'),
    ...source.maybe('onStart', (key) => source.list(key, parseEffect)), ...source.maybe('onAbandon', (key) => source.list(key, parseEffect)),
    stages: source.list('stages', parseStage), endings: source.list('endings', parseEnding),
  });
}

/** Everything that is said in a quest, with the place it is written at. The offer has no stage. */
export const questContentTalks = (quest: QuestContentDefinition): readonly { readonly talk: QuestTalkContent; readonly path: string; readonly stage?: string }[] => [
  ...quest.offer === undefined ? [] : [{ talk: quest.offer, path: 'offer' }],
  ...quest.stages.flatMap((stage, s) => (stage.talks ?? []).map((talk, t) => ({ talk, path: `stages[${s}].talks[${t}]`, stage: stage.id }))),
];
/** Every effect of a quest with the place it is written at. */
export function questContentEffects(quest: QuestContentDefinition): readonly { readonly effect: QuestEffectContent; readonly path: string }[] {
  const at = (path: string, effects: readonly QuestEffectContent[] | undefined) => (effects ?? []).map((effect, index) => ({ effect, path: `${path}[${index}]` }));
  return [
    ...at('onStart', quest.onStart), ...at('onAbandon', quest.onAbandon),
    ...quest.stages.flatMap((stage, s) => [
      ...at(`stages[${s}].onEnter`, stage.onEnter), ...(stage.moments ?? []).flatMap((moment, m) => at(`stages[${s}].moments[${m}].effects`, moment.effects)),
      ...stage.lines.flatMap((line, l) => at(`stages[${s}].lines[${l}].effects`, line.effects)),
    ]),
    ...quest.endings.flatMap((ending, e) => at(`endings[${e}].effects`, ending.effects)),
    ...questContentTalks(quest).flatMap(({ talk, path }) => talk.pages.flatMap((page, p) => (page.answers ?? []).flatMap((answer, a) => at(`${path}.pages[${p}].answers[${a}].effects`, answer.effects)))),
  ];
}
/** Every goal of every stage. */
export const questContentGoals = (quest: QuestContentDefinition): readonly { readonly goal: QuestGoalContent; readonly path: string }[] =>
  quest.stages.flatMap((stage, s) => stage.goals.map((goal, g) => ({ goal, path: `stages[${s}].goals[${g}]` })));
/** Everything a quest may pay out, whichever way it goes. */
export const questContentRewards = (quest: QuestContentDefinition): readonly QuestRewardContent[] => [
  ...questContentEffects(quest).flatMap(({ effect }) => effect.kind === 'reward' ? [effect.reward] : []),
  ...quest.endings.flatMap((ending) => [...ending.reward === undefined ? [] : [ending.reward], ...(ending.chooseOne ?? []).map(({ reward }) => reward)]),
];
export const questRewardItems = (quest: QuestContentDefinition): readonly string[] => questContentRewards(quest).flatMap(({ items }) => items.map(({ item }) => item));
