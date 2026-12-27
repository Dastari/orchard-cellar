import { parseCampThings, type CampThing } from './camp-things-definition.js';
import { SEASONS, type Season } from '../time.js';

/**
 * The days of people who live outdoors: ferrymen, shepherds, the cook of a camp. They have no house, so their data says
 * at which hours they are where, what they do there and what they say. Whoever has a bed in a house keeps `day` instead.
 */
export const PERSON_ACTS = ['work', 'sit', 'eat', 'talk', 'sleep', 'stand', 'play'] as const;
export type PersonAct = typeof PERSON_ACTS[number];
export const PERSON_WORK = ['hammer', 'chop', 'dig', 'fork', 'stir', 'write', 'carry', 'feed', 'cast', 'guard', 'practise'] as const;
export type PersonWork = typeof PERSON_WORK[number];
export const REMARK_WEATHER = ['rain', 'clear', 'cloudy', 'windy'] as const;
export type RemarkWeather = typeof REMARK_WEATHER[number];

/** From three until eight a child runs about. Then somebody calls them in. */
export const CHILDREN_OUT = { from: 15, to: 20 } as const;

export interface PersonStop {
  readonly tileX: number;
  readonly tileY: number;
  readonly facing?: 'up' | 'down' | 'left' | 'right';
  /** In place of what they do on the rest of this round. */
  readonly act?: PersonAct;
}
export interface PersonRound {
  /** Full hours, 0 to 23. A round that ends before it begins goes over midnight. */
  readonly from: number;
  readonly to: number;
  readonly act: PersonAct;
  /** They go from one to the next and round again. */
  readonly stops: readonly PersonStop[];
  /** How long they stay at each stop, in ticks. */
  readonly stayTicks: number;
  /** The house these stops are in, for somebody who works outdoors and has a roof all the same. Left out: where their `home` is. */
  readonly spaceId?: number;
}
export interface PersonWorkFields {
  readonly act: PersonWork;
  /** What they hold for it. Left out: what their outfit holds. */
  readonly tool?: { readonly piece: string; readonly way?: string };
}
export interface PersonRemark {
  readonly say: string;
  readonly hours?: { readonly from: number; readonly to: number };
  readonly weather?: RemarkWeather;
  readonly season?: Season;
  /** Only while they are at this. */
  readonly act?: PersonAct;
  /** What the player has done, counted by the world. */
  readonly statistic?: { readonly kind: string; readonly subject?: string; readonly atLeast: number };
  /** The player has finished this. */
  readonly quest?: `quest:${string}`;
}
/** An animal that goes with somebody wherever they go. Only shown: it is nobody's, and nobody can take or hurt it. */
export interface PersonBeast {
  /** A dog walks at the heel, and lies down whenever its owner stands still. */
  readonly kind: 'horse' | 'dog';
  /** One of the five coats of the horses. A dog has only one. */
  readonly coat: number;
  /** Carries baskets and blankets. */
  readonly pack: boolean;
}
export interface PersonLifeFields {
  readonly rounds?: readonly PersonRound[];
  readonly work?: PersonWorkFields;
  readonly remarks?: readonly PersonRemark[];
  /** Their talk opens with its own first words. Without this, one of the remarks takes their place. */
  readonly keepsOpening?: true;
  readonly beast?: PersonBeast;
  /** What stands where they live. */
  readonly things?: readonly CampThing[];
}

type Source = Readonly<Record<string, unknown>>;
const record = (value: unknown, path: string, known: readonly string[]): Source => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${path}: expected object`);
  const strange = Object.keys(value).find(key => !known.includes(key)); if (strange !== undefined) throw new Error(`${path}.${strange}: unknown field`);
  return value as Source;
};
const whole = (value: unknown, path: string, minimum: number, maximum: number): number => {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) throw new Error(`${path}: expected a whole number from ${minimum} to ${maximum}`);
  return value as number;
};
const oneOf = <T extends string>(value: unknown, path: string, values: readonly T[]): T => {
  if (!values.includes(value as T)) throw new Error(`${path}: expected one of ${values.join(', ')}`);
  return value as T;
};
const list = (value: unknown, path: string, maximum: number): readonly unknown[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > maximum) throw new Error(`${path}: expected 1 to ${maximum} entries`);
  return value;
};
const name = (value: unknown, path: string, form: RegExp): string => {
  if (typeof value !== 'string' || !form.test(value)) throw new Error(`${path}: expected a name`);
  return value;
};
const SLUG = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u, MAP_TILES = 8_192;

function stop(value: unknown, path: string): PersonStop {
  const source = record(value, path, ['tileX', 'tileY', 'facing', 'act']);
  return { tileX: whole(source.tileX, `${path}.tileX`, 0, MAP_TILES), tileY: whole(source.tileY, `${path}.tileY`, 0, MAP_TILES),
    ...(source.facing === undefined ? {} : { facing: oneOf(source.facing, `${path}.facing`, ['up', 'down', 'left', 'right'] as const) }),
    ...(source.act === undefined ? {} : { act: oneOf(source.act, `${path}.act`, PERSON_ACTS) }) };
}
const hoursOf = ({ from, to }: { readonly from: number; readonly to: number }) => Array.from({ length: (to - from + 24) % 24 || 24 }, (_, index) => (from + index) % 24);
function round(value: unknown, path: string): PersonRound {
  const source = record(value, path, ['from', 'to', 'act', 'stops', 'stayTicks', 'spaceId']);
  return { from: whole(source.from, `${path}.from`, 0, 23), to: whole(source.to, `${path}.to`, 0, 23), act: oneOf(source.act, `${path}.act`, PERSON_ACTS),
    stops: list(source.stops, `${path}.stops`, 24).map((entry, index) => stop(entry, `${path}.stops[${index}]`)),
    stayTicks: source.stayTicks === undefined ? 400 : whole(source.stayTicks, `${path}.stayTicks`, 20, 72_000),
    ...(source.spaceId === undefined ? {} : { spaceId: whole(source.spaceId, `${path}.spaceId`, 0, 65_535) }) };
}
function remark(value: unknown, path: string): PersonRemark {
  const source = record(value, path, ['say', 'hours', 'weather', 'season', 'act', 'statistic', 'quest']);
  if (typeof source.say !== 'string' || source.say.trim().length < 2 || source.say.length > 160) throw new Error(`${path}.say: expected 2 to 160 characters`);
  const hours = source.hours === undefined ? undefined : record(source.hours, `${path}.hours`, ['from', 'to']);
  const counted = source.statistic === undefined ? undefined : record(source.statistic, `${path}.statistic`, ['kind', 'subject', 'atLeast']);
  return { say: source.say,
    ...(hours === undefined ? {} : { hours: { from: whole(hours.from, `${path}.hours.from`, 0, 23), to: whole(hours.to, `${path}.hours.to`, 0, 23) } }),
    ...(source.weather === undefined ? {} : { weather: oneOf(source.weather, `${path}.weather`, REMARK_WEATHER) }),
    ...(source.season === undefined ? {} : { season: oneOf(source.season, `${path}.season`, SEASONS) }),
    ...(source.act === undefined ? {} : { act: oneOf(source.act, `${path}.act`, PERSON_ACTS) }),
    ...(counted === undefined ? {} : { statistic: { kind: name(counted.kind, `${path}.statistic.kind`, SLUG),
      ...(counted.subject === undefined ? {} : { subject: name(counted.subject, `${path}.statistic.subject`, SLUG) }), atLeast: whole(counted.atLeast, `${path}.statistic.atLeast`, 1, 1_000_000_000) } }),
    ...(source.quest === undefined ? {} : { quest: name(source.quest, `${path}.quest`, /^quest:[a-z0-9]+(?:_[a-z0-9]+)*$/u) as `quest:${string}` }) };
}

/** A child is outside in the afternoon only, and never at work. */
export function requireChildsDay(rounds: readonly PersonRound[] | undefined): void {
  for (const [index, entry] of (rounds ?? []).entries()) {
    if (hoursOf(entry).some(hour => hour < CHILDREN_OUT.from || hour >= CHILDREN_OUT.to)) throw new Error(`$.rounds[${index}]: a child is out from ${CHILDREN_OUT.from} to ${CHILDREN_OUT.to} only`);
    if (entry.spaceId !== undefined) throw new Error(`$.rounds[${index}]: a child goes home by itself, without a house of the round`);
    if (entry.act === 'work' || entry.stops.some(({ act }) => act === 'work')) throw new Error(`$.rounds[${index}]: a child does not work`);
  }
}

export function parsePersonLifeFields(source: Source): PersonLifeFields {
  const rounds = source.rounds === undefined ? undefined : list(source.rounds, '$.rounds', 12).map((entry, index) => round(entry, `$.rounds[${index}]`));
  if (rounds !== undefined) {
    const taken = new Set<number>();
    for (const [index, entry] of rounds.entries()) for (const hour of hoursOf(entry)) { if (taken.has(hour)) throw new Error(`$.rounds[${index}]: somebody cannot be at two places at ${hour}`); taken.add(hour); }
  }
  const work = source.work === undefined ? undefined : record(source.work, '$.work', ['act', 'tool']);
  const tool = work?.tool === undefined ? undefined : record(work.tool, '$.work.tool', ['piece', 'way']);
  if (source.keepsOpening !== undefined && source.keepsOpening !== true) throw new Error('$.keepsOpening: is true or not there');
  const beast = source.beast === undefined ? undefined : record(source.beast, '$.beast', ['kind', 'coat', 'pack']);
  if (beast?.pack !== undefined && typeof beast.pack !== 'boolean') throw new Error('$.beast.pack: expected true or false');
  return {
    ...(beast === undefined ? {} : { beast: { kind: oneOf(beast.kind, '$.beast.kind', ['horse', 'dog'] as const), coat: beast.coat === undefined ? 0 : whole(beast.coat, '$.beast.coat', 0, 4), pack: beast.pack === true } }),
    ...(source.things === undefined ? {} : { things: parseCampThings(source.things) }),
    ...(rounds === undefined ? {} : { rounds }),
    ...(work === undefined ? {} : { work: { act: oneOf(work.act, '$.work.act', PERSON_WORK),
      ...(tool === undefined ? {} : { tool: { piece: name(tool.piece, '$.work.tool.piece', SLUG), ...(tool.way === undefined ? {} : { way: name(tool.way, '$.work.tool.way', /^\S+$/u) }) } }) } }),
    ...(source.remarks === undefined ? {} : { remarks: list(source.remarks, '$.remarks', 40).map((entry, index) => remark(entry, `$.remarks[${index}]`)) }),
    ...(source.keepsOpening === undefined ? {} : { keepsOpening: true as const }),
  };
}
