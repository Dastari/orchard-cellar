import type { TownLawDefinition } from './town-law-definition.js';
import { mapRowsError } from '../map-regions.js';
import { ContentParseError } from './parse-contract.js';
import { parseQuestCondition, type QuestConditionContent } from './quest-definition.js';

/**
 * A place in which not everybody may be, always or at certain hours: a shop after closing, a store room, a wall for guards. The rules are in
 * `private-areas.ts`. Where it lies belongs to the map or to the plan of the room and is painted there; this row says who may be there, and when.
 */
export type PrivateAreaDefinitionId = `private_area:${string}`;
/**
 * A painted area of the map, tiles of the land in this row itself, so that place and rule go live together, a whole space, one room of its plan, or an area
 * painted into that plan. The tiles are rows `[y, from, to, from, to, ...]` as in the regions of the map.
 */
export type PrivateAreaPlace =
  | { readonly region: string }
  | { readonly land: readonly (readonly number[])[]; readonly landSpace?: `space:${string}`; /** Up on the deck over these tiles. */ readonly deck?: true }
  | { readonly space: `space:${string}`; readonly room?: string; readonly area?: string };
/** Who cares that somebody is there. Guards always do. */
export const AREA_MINDERS = ['own', 'anybody', 'guards'] as const;
export type AreaMinders = (typeof AREA_MINDERS)[number];
/**
 * What its people do about somebody who may not be there. `guard`: ask, and then call the watch. `throw_out`: ask, and then lead them out themselves.
 * `strike`: attack on sight, without a word. The last one is the red line, the others are yellow, so that a line never says anything but the truth.
 */
export const AREA_ANSWERS = ['guard', 'throw_out', 'strike'] as const;
export type AreaAnswer = (typeof AREA_ANSWERS)[number];
/** The line that goes with it. Nobody writes the line down: it follows from the answer. */
export const areaLine = (answer: AreaAnswer): 'yellow' | 'red' => answer === 'strike' ? 'red' : 'yellow';
/** A line across a door frame, in pixels of the plan. */
export type AreaThread = readonly [number, number, number, number];
/** Everything a quest can ask for, and besides whether the guards look for somebody or remember them for something they still have. */
export type AreaConditionContent = { readonly localStanding: { readonly holder: string; readonly atLeast: 'Known' | 'Friend' | 'One of ours' } } | QuestConditionContent | { readonly owesTown: true };
/** `from` 0 `to` 24 is the whole day, for a place that is closed to those on the list `block` alone. */
export interface AreaHours { readonly from: number; readonly to: number }
export interface PrivateAreaDefinition {
  readonly id: PrivateAreaDefinitionId;
  readonly kind: 'private_area';
  readonly schemaVersion: 1;
  readonly retired?: true;
  readonly replacement?: PrivateAreaDefinitionId;
  /** As one says it: "the store room". */
  readonly name: string;
  readonly places: readonly PrivateAreaPlace[];
  /** Full hours of the game day at which everybody may be there who is not on the list `block`. None: never. */
  readonly open: readonly AreaHours[];
  /** Who lives or works there. They speak first. */
  readonly belongs: readonly `npc:${string}`[];
  readonly minds: AreaMinders;
  /** Where a guard leads somebody. Without it: out of the door of the house. An area of the land needs one. */
  readonly out?: { readonly space?: `space:${string}`; readonly tileX: number; readonly tileY: number };
  readonly answer: AreaAnswer;
  /**
   * Its people know of somebody inside although nobody has seen them. Everywhere else nothing happens to whoever is not seen. Only for whole spaces, which one
   * enters through a door or another passage: nobody may be known of who only stepped over a line.
   */
  readonly withoutWitness?: true;
  /**
   * A thread in the door frame, from one point of the plan to another, in pixels: [x, y, x, y]. Whoever stands low beside it for a moment finds it, and steps
   * over it low. Whoever walks through it calls a guard, who comes and looks. Whoever is gone by then was never there.
   */
  readonly thread?: AreaThread;
  /** One of these is enough to be welcome at any hour: a guild, a rank, a quest under way, an invitation that is remembered. */
  readonly allow: readonly AreaConditionContent[];
  /** One of these is enough to be unwelcome at any hour. This list wins over `allow` and over the hours, and never over a quest that sends somebody there. */
  readonly block: readonly AreaConditionContent[];
}

const fail = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
type Source = Record<string, unknown>;
function record(value: unknown, path: string, keys: readonly string[]): Source {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(path, 'expected object');
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(`${path}.${key}`, 'unknown field');
  return value as Source;
}
const list = (value: unknown, path: string, least: number): readonly unknown[] => Array.isArray(value) && value.length >= least && value.length <= 32 ? value : fail(path, `expected ${least}..32 entries`);
const matching = <T extends string>(value: unknown, path: string, form: RegExp, wanted: string): T => typeof value === 'string' && form.test(value) ? value as T : fail(path, `expected ${wanted}`);
/** The names of rooms, painted areas and regions. */
const PLACE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const reference = <P extends string>(value: unknown, path: string, kind: P) => matching<`${P}:${string}`>(value, path, new RegExp(`^${kind}:[a-z0-9]+(?:_[a-z0-9]+)*$`, 'u'), `${kind}:name`);
/** No map is wider or higher. */
const LAND_TILES = 4_096;
const hour = (value: unknown, path: string): number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 24 ? value : fail(path, 'expected a full hour, 0..24');

function outside(value: unknown): NonNullable<PrivateAreaDefinition['out']> {
  const source = record(value, 'out', ['space', 'tileX', 'tileY']);
  const tile = (name: 'tileX' | 'tileY'): number => { const at = source[name]; return typeof at === 'number' && Number.isInteger(at) && at >= 0 && at <= 4_095 ? at : fail(`out.${name}`, 'expected a tile, 0..4095'); };
  return { ...(source['space'] === undefined ? {} : { space: reference(source['space'], 'out.space', 'space') }), tileX: tile('tileX'), tileY: tile('tileY') };
}

export function parsePrivateAreaDefinition(value: string | unknown): PrivateAreaDefinition {
  let json: unknown = value;
  if (typeof value === 'string') try { json = JSON.parse(value) as unknown; } catch { throw new ContentParseError('invalid_json', '$', 'invalid private area JSON'); }
  const source = record(json, 'private_area', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'places', 'open', 'belongs', 'minds', 'answer', 'withoutWitness', 'thread', 'out', 'allow', 'block']);
  if (source['kind'] !== 'private_area') throw new ContentParseError('kind_mismatch', 'kind', 'expected private_area');
  if (source['schemaVersion'] !== 1) throw new ContentParseError('unsupported_schema_version', 'schemaVersion', 'expected 1');
  const name = source['name'];
  const belongs = list(source['belongs'], 'belongs', 0).map((one, at) => reference(one, `belongs[${at}]`, 'npc')), minds = AREA_MINDERS.find(one => one === source['minds']) ?? fail('minds', `expected ${AREA_MINDERS.join(', ')}`);
  if (minds === 'own' && belongs.length === 0) fail('belongs', 'somebody has to mind it, or nobody ever does');
  const answer = source['answer'] === undefined ? 'guard' : AREA_ANSWERS.find(one => one === source['answer']) ?? fail('answer', `expected ${AREA_ANSWERS.join(', ')}`);
  if (answer !== 'guard' && belongs.length === 0) fail('belongs', 'whoever answers without the watch has to be named');
  if (source['withoutWitness'] !== undefined && source['withoutWitness'] !== true) fail('withoutWitness', 'expected true');
  if (source['withoutWitness'] === true && belongs.length === 0) fail('belongs', 'somebody has to know of it');
  const conditions = (key: 'allow' | 'block') => source[key] === undefined ? [] : list(source[key], key, 0).map((entry, at): AreaConditionContent => {
    const path = `${key}[${at}]`;
    if (key === 'allow' && entry && typeof entry === 'object' && 'localStanding' in entry) {
      const part = record(record(entry, path, ['localStanding'])['localStanding'], path, ['holder', 'atLeast']);
      return { localStanding: { holder: matching(part['holder'], path, /^(?:guild:)?[a-z][a-z0-9_]*$/u, 'place or guild'),
        atLeast: matching(part['atLeast'], path, /^(Known|Friend|One of ours)$/u, 'Known, Friend or One of ours') } };
    }
    if (entry === null || typeof entry !== 'object' || !('owesTown' in entry)) return parseQuestCondition(entry, path);
    return record(entry, path, ['owesTown'])['owesTown'] === true ? { owesTown: true } : fail(`${path}.owesTown`, 'expected true');
  });
  const block = conditions('block');
  const places = list(source['places'], 'places', 1).map((entry, at): PrivateAreaPlace => {
    const path = `places[${at}]`, place = record(entry, path, ['region', 'land', 'landSpace', 'deck', 'space', 'room', 'area']);
    if (place['region'] !== undefined) return Object.keys(place).length === 1 ? { region: matching(place['region'], `${path}.region`, PLACE_ID, 'the id of a region') } : fail(path, 'a region of the land stands alone');
    if (place['land'] !== undefined || place['landSpace'] !== undefined || place['deck'] !== undefined) {
      if (Object.keys(place).some(key => key !== 'land' && key !== 'landSpace' && key !== 'deck')) fail(path, 'tiles of the land stand alone');
      if (place['deck'] !== undefined && place['deck'] !== true) fail(`${path}.deck`, 'expected true');
      const fault = mapRowsError(place['land'], LAND_TILES, LAND_TILES); if (fault !== null || (place['land'] as readonly unknown[]).length === 0) fail(`${path}.land`, `expected rows of tiles [y, from, to, ...]${fault === null ? '' : `: ${fault}`}`);
      return { ...(place['landSpace'] === undefined ? {} : { landSpace: reference(place['landSpace'], `${path}.landSpace`, 'space') }),
        land: (place['land'] as readonly (readonly number[])[]).map(row => [...row]), ...(place['deck'] === true ? { deck: true as const } : {}) };
    }
    if (place['room'] !== undefined && place['area'] !== undefined) fail(path, 'expected a room or an area, not both');
    return { space: reference(place['space'], `${path}.space`, 'space'), ...(place['room'] === undefined ? {} : { room: matching<string>(place['room'], `${path}.room`, PLACE_ID, 'the id of a room') }),
      ...(place['area'] === undefined ? {} : { area: matching<string>(place['area'], `${path}.area`, PLACE_ID, 'the id of an area') }) };
  });
  if (source['withoutWitness'] === true && !places.every(place => 'space' in place && place.room === undefined && place.area === undefined)) fail('withoutWitness', 'only for a whole space, which one enters through a door');
  const thread = source['thread'] as AreaThread | undefined;
  if (thread !== undefined) {
    if (!Array.isArray(thread) || thread.length !== 4 || !thread.every(one => Number.isInteger(one) && one >= 0 && one <= 65_535)) fail('thread', 'expected [x, y, x, y] in pixels of the plan');
    if ((thread[0] === thread[2]) === (thread[1] === thread[3])) fail('thread', 'it is stretched straight across a door frame');
    if (places.length !== 1 || !('space' in places[0]!) || places[0].room === undefined) fail('thread', 'only at the door of one room');
  }
  return {
    id: reference(source['id'], 'id', 'private_area'), kind: 'private_area', schemaVersion: 1,
    ...(source['retired'] === undefined ? {} : { retired: source['retired'] === true || fail('retired', 'expected true') as never }),
    ...(source['replacement'] === undefined ? {} : { replacement: reference(source['replacement'], 'replacement', 'private_area') }),
    name: typeof name === 'string' && name.trim() === name && name !== '' && name.length <= 40 ? name : fail('name', 'expected 1..40 letters'),
    places,
    open: list(source['open'], 'open', 0).map((entry, at): AreaHours => {
      const path = `open[${at}]`, span = record(entry, path, ['from', 'to']), from = hour(span['from'], `${path}.from`), to = hour(span['to'], `${path}.to`);
      return from % 24 === to % 24 && !(from === 0 && to === 24 && block.length > 0) ? fail(path, 'a span needs a beginning and an end; open all day, from 0 to 24, only makes sense with somebody to block') : { from, to };
    }),
    belongs, minds, ...(source['out'] === undefined ? {} : { out: outside(source['out']) }), answer, ...(source['withoutWitness'] === true ? { withoutWitness: true as const } : {}), ...(thread === undefined ? {} : { thread: [...thread] as const }), allow: conditions('allow'), block,
  };
}

interface Known { readonly id: string; readonly kind: string; readonly retired?: boolean }
interface SpaceWithPlan extends Known { readonly portals?: readonly { readonly fromSpace: string; readonly toSpace: string }[]; readonly roomPlan?: { readonly rooms: readonly { readonly id: string }[]; readonly areas?: readonly { readonly id: string }[] } }
/** What an area names has to be there. Regions belong to the map; the editor of the map looks after them. */
export function privateAreaIssues(definitions: readonly Known[]): readonly { readonly id: string; readonly path: string; readonly message: string }[] {
  const there = new Map(definitions.filter(({ retired }) => retired !== true).map(definition => [definition.id, definition])), found: { id: string; path: string; message: string }[] = [];
  // Where the law itself cannot be read, that is the fault to name, and not every area that follows from it.
  const laws = [...there.values()].filter((definition): definition is TownLawDefinition => definition.kind === 'town_law');
  const holders = laws.length === 0 ? null : new Set(laws.flatMap(law => law.standing?.map(rule => rule.holder) ?? []));
  const doors = [...there.values()].flatMap(definition => definition.kind === 'space' ? (definition as SpaceWithPlan).portals ?? [] : []);
  for (const area of definitions.filter((definition): definition is PrivateAreaDefinition => definition.kind === 'private_area' && definition.retired !== true)) {
    const say = (path: string, message: string): void => { found.push({ id: area.id, path, message }); };
    area.allow?.forEach((condition, at) => {
      if ('localStanding' in condition && holders?.has(condition.localStanding.holder) === false)
        say(`allow[${at}].localStanding.holder`, `${condition.localStanding.holder} has no standing rule`);
    });
    area.belongs.forEach((npc, at) => { if (!there.has(npc)) say(`belongs[${at}]`, `${npc} is not there`); });
    if (area.out?.space !== undefined && !there.has(area.out.space)) say('out.space', `${area.out.space} is not there`);
    area.places.forEach((place, at) => {
      if ('land' in place && place.landSpace !== undefined) {
        const space = there.get(place.landSpace);
        if (!space || !('generator' in space) || space.generator !== 'land') say(`places[${at}].landSpace`, 'expected a separate land');
        if (area.out?.space !== place.landSpace) say('out.space', 'lead visitors out on the same land');
      }
      if ('region' in place || 'land' in place) { if (area.out === undefined) say('out', 'an area of the land has no door; say where a guard leads people'); return; }
      const space = there.get(place.space) as SpaceWithPlan | undefined, plan = space?.roomPlan;
      if (area.withoutWitness === true && space !== undefined && !doors.some(({ fromSpace, toSpace }) => toSpace === place.space && fromSpace !== place.space)) say('withoutWitness', `no door leads into ${place.space}`);
      if (space === undefined) say(`places[${at}].space`, `${place.space} is not there`);
      // Nobody may ever be caught in a place where they should not be.
      else if (area.out === undefined && !doors.some(({ fromSpace, toSpace }) => fromSpace === place.space && toSpace !== place.space)) say('out', `no door leads out of ${place.space}; say where a guard leads people`);
      else if (area.out?.space === place.space) say('out.space', 'that is inside again');
      else if (place.room !== undefined && plan?.rooms.some(({ id }) => id === place.room) !== true) say(`places[${at}].room`, `${place.space} has no room ${place.room}`);
      else if (place.area !== undefined && plan?.areas?.some(({ id }) => id === place.area) !== true) say(`places[${at}].area`, `${place.space} has no area ${place.area}`);
    });
  }
  return found;
}
