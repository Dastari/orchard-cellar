import type { SpaceContentDefinitionId } from './world-definition.js';
import { writtenLength } from './name-references.js';
import { ContentParseError } from './parse-contract.js';

/**
 * A sea (wiki: Roadmap/Oceans, Roadmap/The Crossing North). World and client read the same row, so a stream that is opened here carries ships in both at
 * once. Places are map tiles and may lie below zero: the northern water does.
 */
export type SeaDefinitionId = `sea:${string}`;
export type SeaPoint = readonly [x: number, y: number];
/** A wind stream: inside it the wind always blows along the line. */
export interface SeaStreamData {
  readonly id: string; readonly name: string;
  /** Only an open stream carries ships, is seen on the water and can stand on a chart. */ readonly open: boolean;
  /** Tiles from the middle to the edge. */ readonly halfWidth: number;
  /** Thousandths of its speed that a ship gains at most, straight along it. */ readonly gain: number;
  /** It stands on every Sea Chart. The others a sailor draws. */ readonly printed?: boolean;
  /** In the order the wind blows. */ readonly line: readonly SeaPoint[];
}
/** Water where the waves run high. */
export interface SeaSwellData {
  readonly id: string; readonly name: string; readonly open: boolean;
  /** Tiles from the middle to the edge, and over how many of them the waves grow. */ readonly halfWidth: number; readonly fade: number;
  /** Thousandths of the highest waves, on a dry day and while it rains or blows. */ readonly fair: number; readonly foul: number;
  readonly line: readonly SeaPoint[];
}
const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeaSeason = typeof SEASON_NAMES[number];
/** Water where the fish gather: in some seasons and at some hours. Gulls circle over it then, and a net fills faster. */
export interface SeaGroundData {
  readonly id: string; readonly name: string; readonly at: SeaPoint; /** In tiles. */ readonly radius: number;
  readonly seasons: readonly SeaSeason[];
  /** From this hour until that one; past midnight when the second is the smaller. */ readonly from: number; readonly until: number;
}
/** Waters where a creature hunts ships at some hours (sea-serpent.ts). */
export interface SeaLairData {
  readonly id: string; readonly name: string; readonly open: boolean; readonly at: SeaPoint; /** In tiles. */ readonly radius: number;
  /** From this hour until that one, as for a ground. */ readonly from: number; readonly until: number;
  /** Its own health, and what one ram takes from a hull. */ readonly health: number; readonly hurt: number;
  /** After so many rams that hit nothing it gives up. */ readonly rams: number;
  /** Combat experience for whoever ends it. */ readonly experience: number;
  /** Goods that drift where it gave up, and where it was slain. */ readonly spent: number; readonly slain: number;
}
/** A buoy beside a way into a harbour: red to the left of whoever comes in, green to the right. */
export interface SeaBuoyData { readonly at: SeaPoint; readonly side: 'port' | 'starboard' }
/** The turning light of a lighthouse. */
export interface SeaBeaconData {
  readonly id: string; readonly name: string; readonly at: SeaPoint;
  /** World pixels from its foot up to the lamp. */ readonly up: number;
  /** Tiles the beam reaches, and seconds of one turn. */ readonly reach: number; readonly turn: number;
  /** Where the yard of the storm signal meets the tower: world pixels to the right of its foot and up, measured as `up` is. */ readonly signal?: SeaPoint;
}
/** What goes to and fro on a passage: a ship, a balloon, baskets on a level rope, the cage of a lift, a seat that slides down a rope, a train. */
export const PASSAGE_CRAFTS = ['ship', 'balloon', 'basket', 'cage', 'slide', 'train'] as const;
export type PassageCraftKind = typeof PASSAGE_CRAFTS[number];
/** How many ride at once at the most. */
const CRAFT_PLACES: Readonly<Record<PassageCraftKind, number>> = { ship: 8, balloon: 8, basket: 2, cage: 3, slide: 1, train: 2 };
/** A craft that goes to and fro between two places by the clock, for a price. It may pass from one space into the next. */
export interface SeaPassageData {
  readonly id: string; readonly name: string; readonly open: boolean;
  readonly craft: PassageCraftKind; /** Which ship, which colour of balloon; `low` for the cage on a wall of two storeys. */ readonly look: string;
  /** One rides only from the first end to the second; the way back is empty. */ readonly oneWay?: true;
  /** Bronze for one way. */ readonly price: number;
  /** Seconds for one way, and seconds it lies at each end. */ readonly takes: number; readonly waits: number;
  /** How many ride at once. */ readonly places: number;
  /** Where one goes aboard and ashore. */ readonly ends: readonly [SeaPassageEnd, SeaPassageEnd];
  /** `high`: at each corner the height of the ground it goes level with, or 0 everywhere. So a balloon crosses a gorge without falling into it. */
  readonly legs: readonly { readonly space: SpaceContentDefinitionId; readonly line: readonly SeaPoint[]; readonly high?: readonly number[] }[];
}
export interface SeaPassageEnd { readonly name: string; readonly at: SeaPoint }
export interface SeaContentDefinition {
  readonly id: SeaDefinitionId;
  readonly kind: 'sea';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: SeaDefinitionId;
  readonly name: string;
  readonly space: SpaceContentDefinitionId;
  readonly streams: readonly SeaStreamData[];
  readonly swells: readonly SeaSwellData[];
  readonly grounds: readonly SeaGroundData[];
  readonly buoys: readonly SeaBuoyData[];
  readonly beacons: readonly SeaBeaconData[];
  readonly passages: readonly SeaPassageData[];
  readonly lairs: readonly SeaLairData[];
}

/** Over so many tiles at its edge a stream fades in. */
export const STREAM_FADE = 4;
const MOST = 32, CORNERS = 64, FAR = 8_192;
const fail = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(path, 'expected object');
  const extra = Object.keys(value).find(key => !keys.includes(key));
  return extra === undefined ? value as Record<string, unknown> : fail(`${path}.${extra}`, 'unknown field');
}
const text = (value: unknown, path: string, most: number): string => typeof value === 'string' && value.trim() !== '' && writtenLength(value) <= most ? value : fail(path, `expected 1 to ${most} characters`);
const whole = (value: unknown, path: string, least: number, most: number): number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most ? value : fail(path, `expected a whole number from ${least} to ${most}`);
const point = (value: unknown, path: string): SeaPoint => Array.isArray(value) && value.length === 2 ? [whole(value[0], `${path}[0]`, -FAR, FAR), whole(value[1], `${path}[1]`, -FAR, FAR)] : fail(path, 'expected [x, y]');
const flag = (value: unknown, path: string): boolean => typeof value === 'boolean' ? value : fail(path, 'expected true or false');
const slug = (value: unknown, path: string): string => typeof value === 'string' && /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(value) ? value : fail(path, 'expected a slug');
const spaceName = (value: unknown, path: string): SpaceContentDefinitionId => typeof value === 'string' && /^space:[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(value) ? value as SpaceContentDefinitionId : fail(path, 'expected space: slug');
function list<T extends { readonly id: string }>(value: unknown, path: string, read: (entry: unknown, path: string) => T): readonly T[] {
  if (!Array.isArray(value) || value.length > MOST) return fail(path, `expected at most ${MOST} entries`);
  const entries = value.map((entry, at) => read(entry, `${path}[${at}]`)), twice = entries.findIndex(({ id }, at) => entries.findIndex(other => other.id === id) !== at);
  return twice < 0 ? entries : fail(`${path}[${twice}].id`, 'is there twice');
}
function line(value: unknown, path: string, high?: readonly number[]): readonly SeaPoint[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > CORNERS) return fail(path, `expected 2 to ${CORNERS} points`);
  const points = value.map((one: unknown, at) => point(one, `${path}[${at}]`));
  const still = points.findIndex(([x, y], at) => at > 0 && x === points[at - 1]![0] && y === points[at - 1]![1] && high?.[at] === high?.[at - 1]);
  return still < 0 ? points : fail(`${path}[${still}]`, 'is the same as the point before');
}

export function parseSeaFields(source: Record<string, unknown>): Omit<SeaContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'space', 'streams', 'swells', 'grounds', 'buoys', 'beacons', 'passages', 'lairs']);
  const { space, buoys = [] } = source;
  return {
    name: text(source['name'], '$.name', 48),
    space: spaceName(space, '$.space'),
    streams: list(source['streams'], '$.streams', (value, path): SeaStreamData => {
      const row = record(value, path, ['id', 'name', 'open', 'printed', 'halfWidth', 'gain', 'line']);
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32), open: flag(row['open'], `${path}.open`),
        ...(row['printed'] === undefined ? {} : { printed: flag(row['printed'], `${path}.printed`) }), halfWidth: whole(row['halfWidth'], `${path}.halfWidth`, STREAM_FADE + 1, 64), gain: whole(row['gain'], `${path}.gain`, 0, 1_000), line: line(row['line'], `${path}.line`) };
    }),
    swells: list(source['swells'], '$.swells', (value, path): SeaSwellData => {
      const row = record(value, path, ['id', 'name', 'open', 'halfWidth', 'fade', 'fair', 'foul', 'line']), halfWidth = whole(row['halfWidth'], `${path}.halfWidth`, 2, 512);
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32), open: flag(row['open'], `${path}.open`), halfWidth, fade: whole(row['fade'], `${path}.fade`, 1, halfWidth),
        fair: whole(row['fair'], `${path}.fair`, 0, 1_000), foul: whole(row['foul'], `${path}.foul`, 0, 1_000), line: line(row['line'], `${path}.line`) };
    }),
    grounds: source['grounds'] === undefined ? [] : list(source['grounds'], '$.grounds', (value, path): SeaGroundData => {
      const row = record(value, path, ['id', 'name', 'at', 'radius', 'seasons', 'from', 'until']), seasons: unknown = row['seasons'];
      const from = whole(row['from'], `${path}.from`, 0, 23), until = whole(row['until'], `${path}.until`, 0, 24);
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32),
        at: point(row['at'], `${path}.at`), radius: whole(row['radius'], `${path}.radius`, 2, 64),
        seasons: Array.isArray(seasons) && seasons.length > 0 ? SEASON_NAMES.filter(name => seasons.includes(name)).length === seasons.length ? seasons as readonly SeaSeason[] : fail(`${path}.seasons`, 'expected seasons, each once') : fail(`${path}.seasons`, 'expected at least one season'),
        from, until: from === until ? fail(`${path}.until`, 'is the same as from') : until };
    }),
    buoys: !Array.isArray(buoys) || buoys.length > MOST * 4 ? fail('$.buoys', `expected at most ${MOST * 4} entries`) : buoys.map((value: unknown, at): SeaBuoyData => {
      const path = `$.buoys[${at}]`, row = record(value, path, ['at', 'side']), side = row['side'];
      return { at: point(row['at'], `${path}.at`), side: side === 'port' || side === 'starboard' ? side : fail(`${path}.side`, 'expected port or starboard') };
    }),
    beacons: source['beacons'] === undefined ? [] : list(source['beacons'], '$.beacons', (value, path): SeaBeaconData => {
      const row = record(value, path, ['id', 'name', 'at', 'up', 'reach', 'turn', 'signal']);
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32), at: point(row['at'], `${path}.at`), up: whole(row['up'], `${path}.up`, 0, 256), reach: whole(row['reach'], `${path}.reach`, 4, 64), turn: whole(row['turn'], `${path}.turn`, 2, 60), ...(row['signal'] === undefined ? {} : { signal: point(row['signal'], `${path}.signal`) }) };
    }),
    passages: source['passages'] === undefined ? [] : list(source['passages'], '$.passages', (value, path): SeaPassageData => {
      const row = record(value, path, ['id', 'name', 'open', 'craft', 'look', 'price', 'takes', 'waits', 'places', 'ends', 'legs', 'oneWay']), { ends, legs } = row, craft = PASSAGE_CRAFTS.find(kind => kind === row['craft']) ?? fail(`${path}.craft`, `expected one of ${PASSAGE_CRAFTS.join(', ')}`);
      const end = (at: 0 | 1): SeaPassageEnd => { const one = record((ends as readonly unknown[])[at], `${path}.ends[${at}]`, ['name', 'at']); return { name: text(one['name'], `${path}.ends[${at}].name`, 32), at: point(one['at'], `${path}.ends[${at}].at`) }; };
      if (!Array.isArray(ends) || ends.length !== 2) return fail(`${path}.ends`, 'expected two ends');
      if (!Array.isArray(legs) || legs.length < 1 || legs.length > 3) return fail(`${path}.legs`, 'expected 1 to 3 legs');
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32), open: flag(row['open'], `${path}.open`), craft, ...(row['oneWay'] === undefined ? {} : { oneWay: flag(row['oneWay'], `${path}.oneWay`) || fail(`${path}.oneWay`, 'expected true, or nothing') }),
        look: slug(row['look'], `${path}.look`), price: whole(row['price'], `${path}.price`, 0, 1_000_000), takes: whole(row['takes'], `${path}.takes`, 5, 600), waits: whole(row['waits'], `${path}.waits`, 5, 600), places: whole(row['places'], `${path}.places`, 1, CRAFT_PLACES[craft]),
        ends: [end(0), end(1)], legs: legs.map((leg: unknown, at) => {
          const here = `${path}.legs[${at}]`, one = record(leg, here, ['space', 'line', 'high']), { high } = one, corners = Array.isArray(one['line']) ? one['line'].length : 0;
          if (high !== undefined && (!Array.isArray(high) || high.length !== corners)) return fail(`${here}.high`, 'expected a height for every corner');
          const heights = high === undefined ? undefined : (high as readonly unknown[]).map((value, corner) => whole(value, `${here}.high[${corner}]`, 0, 64));
          return { space: spaceName(one['space'], `${here}.space`), line: line(one['line'], `${here}.line`, heights), ...(heights === undefined ? {} : { high: heights }) };
        }) };
    }),
    lairs: source['lairs'] === undefined ? [] : list(source['lairs'], '$.lairs', (value, path): SeaLairData => {
      const row = record(value, path, ['id', 'name', 'open', 'at', 'radius', 'from', 'until', 'health', 'hurt', 'rams', 'experience', 'spent', 'slain']), from = whole(row['from'], `${path}.from`, 0, 23), until = whole(row['until'], `${path}.until`, 0, 24);
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32), open: flag(row['open'], `${path}.open`), at: point(row['at'], `${path}.at`), radius: whole(row['radius'], `${path}.radius`, 12, 256),
        from, until: from === until ? fail(`${path}.until`, 'is the same as from') : until, health: whole(row['health'], `${path}.health`, 1, 10_000), hurt: whole(row['hurt'], `${path}.hurt`, 0, 10), rams: whole(row['rams'], `${path}.rams`, 1, 12),
        experience: whole(row['experience'], `${path}.experience`, 0, 10_000), spent: whole(row['spent'], `${path}.spent`, 0, 6), slain: whole(row['slain'], `${path}.slain`, 0, 6) };
    }),
  };
}
