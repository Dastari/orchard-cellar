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
const flag = (value: unknown, path: string): boolean => typeof value === 'boolean' ? value : fail(path, 'expected true or false');
const slug = (value: unknown, path: string): string => typeof value === 'string' && /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(value) ? value : fail(path, 'expected a slug');
function list<T extends { readonly id: string }>(value: unknown, path: string, read: (entry: unknown, path: string) => T): readonly T[] {
  if (!Array.isArray(value) || value.length > MOST) return fail(path, `expected at most ${MOST} entries`);
  const entries = value.map((entry, at) => read(entry, `${path}[${at}]`)), twice = entries.findIndex(({ id }, at) => entries.findIndex(other => other.id === id) !== at);
  return twice < 0 ? entries : fail(`${path}[${twice}].id`, 'is there twice');
}
function line(value: unknown, path: string): readonly SeaPoint[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > CORNERS) return fail(path, `expected 2 to ${CORNERS} points`);
  const points = value.map((point: unknown, at): SeaPoint => Array.isArray(point) && point.length === 2
    ? [whole(point[0], `${path}[${at}][0]`, -FAR, FAR), whole(point[1], `${path}[${at}][1]`, -FAR, FAR)] : fail(`${path}[${at}]`, 'expected [x, y]'));
  const still = points.findIndex(([x, y], at) => at > 0 && x === points[at - 1]![0] && y === points[at - 1]![1]);
  return still < 0 ? points : fail(`${path}[${still}]`, 'is the same as the point before');
}

export function parseSeaFields(source: Record<string, unknown>): Omit<SeaContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'space', 'streams', 'swells', 'grounds']);
  const { space } = source;
  return {
    name: text(source['name'], '$.name', 48),
    space: typeof space === 'string' && /^space:[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(space) ? space as SpaceContentDefinitionId : fail('$.space', 'expected space: slug'),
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
      const row = record(value, path, ['id', 'name', 'at', 'radius', 'seasons', 'from', 'until']), at: unknown = row['at'], seasons: unknown = row['seasons'];
      const from = whole(row['from'], `${path}.from`, 0, 23), until = whole(row['until'], `${path}.until`, 0, 24);
      return { id: slug(row['id'], `${path}.id`), name: text(row['name'], `${path}.name`, 32),
        at: Array.isArray(at) && at.length === 2 ? [whole(at[0], `${path}.at[0]`, -FAR, FAR), whole(at[1], `${path}.at[1]`, -FAR, FAR)] : fail(`${path}.at`, 'expected [x, y]'),
        radius: whole(row['radius'], `${path}.radius`, 2, 64),
        seasons: Array.isArray(seasons) && seasons.length > 0 ? SEASON_NAMES.filter(name => seasons.includes(name)).length === seasons.length ? seasons as readonly SeaSeason[] : fail(`${path}.seasons`, 'expected seasons, each once') : fail(`${path}.seasons`, 'expected at least one season'),
        from, until: from === until ? fail(`${path}.until`, 'is the same as from') : until };
    }),
  };
}
