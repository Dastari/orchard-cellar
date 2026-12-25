import type { SpaceContentDefinitionId } from './world-definition.js';
import { writtenLength } from './name-references.js';
import { ContentParseError } from './parse-contract.js';

/**
 * Zones: parts of a land with a range of levels (wiki: Architecture/Large Lands). World and client ask `zoneAt` which zone a
 * tile lies in. A zone says nothing about who may hurt whom (`combat-regions.ts`) and nothing about names on the map
 * (`map-regions.ts`). Where nobody has drawn a zone there is none, and nothing changes.
 */
export type ZoneDefinitionId = `zone:${string}`;
/** The north-west corner of a tile. A zone holds the tiles whose middle lies inside its corners, so two zones with the
 * same border share no tile and leave none between them. */
export type ZoneCorner = readonly [tileX: number, tileY: number];
export interface ZoneContentDefinition {
  readonly id: ZoneDefinitionId;
  readonly kind: 'zone';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: ZoneDefinitionId;
  /** What players read. */
  readonly name: string;
  /** One line for whoever builds there. */
  readonly words?: string;
  readonly space: SpaceContentDefinitionId;
  /** The lowest and the highest level of what lives there. */
  readonly levels: readonly [lowest: number, highest: number];
  /** What the land is like, one word such as moor or snow. */
  readonly biome: string;
  /** One or more closed outlines; the last corner joins the first. An outline inside another one is a hole. */
  readonly areas: readonly (readonly ZoneCorner[])[];
}

export const ZONE_LEVEL_MAX = 100;
const MAX_AREAS = 16, MAX_CORNERS = 1_024, MAX_TILE = 32_767;
const fail = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
const text = (value: unknown, path: string, most: number): string => typeof value === 'string' && value.trim() !== '' && writtenLength(value) <= most ? value : fail(path, `expected 1 to ${most} characters`);
const whole = (value: unknown, path: string, least: number, most: number): number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most ? value : fail(path, `expected a whole number from ${least} to ${most}`);
const pair = (value: unknown, path: string, least: number, most: number): readonly [number, number] => Array.isArray(value) && value.length === 2
  ? [whole(value[0], `${path}[0]`, least, most), whole(value[1], `${path}[1]`, least, most)] : fail(path, 'expected two numbers');
const list = (value: unknown, path: string, least: number, most: number): readonly unknown[] => Array.isArray(value) && value.length >= least && value.length <= most ? value : fail(path, `expected ${least} to ${most} entries`);
const FIELDS = ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'words', 'space', 'levels', 'biome', 'areas'];

export function parseZoneFields(source: Record<string, unknown>): Omit<ZoneContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  const extra = Object.keys(source).find((key) => !FIELDS.includes(key));
  if (extra !== undefined) return fail(`$.${extra}`, 'unknown field');
  const { space, biome } = source, levels = pair(source['levels'], '$.levels', 1, ZONE_LEVEL_MAX);
  if (levels[0] > levels[1]) return fail('$.levels', 'the lowest level comes first');
  return {
    name: text(source['name'], '$.name', 48), ...(source['words'] === undefined ? {} : { words: text(source['words'], '$.words', 200) }),
    space: typeof space === 'string' && /^space:[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(space) ? space as SpaceContentDefinitionId : fail('$.space', 'expected space: slug'),
    levels, biome: typeof biome === 'string' && /^[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(biome) ? biome : fail('$.biome', 'expected a slug'),
    areas: list(source['areas'], '$.areas', 1, MAX_AREAS).map((area, at) => list(area, `$.areas[${at}]`, 3, MAX_CORNERS)
      .map((corner, index) => pair(corner, `$.areas[${at}][${index}]`, 0, MAX_TILE))),
  };
}

interface Run { readonly from: number; readonly to: number; readonly zone: ZoneContentDefinition }
/** The runs of tiles of one zone in one row, left to right. */
function runsInRow(zone: ZoneContentDefinition, tileY: number): readonly Run[] {
  const middle = tileY + 0.5, crossings: number[] = [];
  for (const area of zone.areas) for (let index = 0, last = area.length - 1; index < area.length; last = index++) {
    const [ax, ay] = area[last]!, [bx, by] = area[index]!;
    if ((ay > middle) !== (by > middle)) crossings.push(ax + (bx - ax) * (middle - ay) / (by - ay));
  }
  crossings.sort((a, b) => a - b);
  const runs: Run[] = [];
  for (let index = 1; index < crossings.length; index += 2) {
    const from = Math.ceil(crossings[index - 1]! - 0.5), to = Math.ceil(crossings[index]! - 0.5) - 1;
    if (to >= from) runs.push({ from, to, zone });
  }
  return runs;
}
const rowsOf = (zone: ZoneContentDefinition): readonly [first: number, last: number] => {
  let first = Infinity, last = -Infinity;
  for (const area of zone.areas) for (const [, y] of area) { first = Math.min(first, y); last = Math.max(last, y - 1); }
  return [first, last];
};

type ZoneContent = { readonly zones: ReadonlyMap<string, ZoneContentDefinition>; readonly spaces: ReadonlyMap<string, { readonly spaceId: number }> };
interface SpaceZones { readonly zones: readonly { readonly zone: ZoneContentDefinition; readonly first: number; readonly last: number }[]; readonly rows: Map<number, readonly Run[]> }
/** Content is never changed in place: another table of zones is another index. Rows are worked out when somebody first asks. */
const indexes = new WeakMap<ZoneContent['zones'], ReadonlyMap<number, SpaceZones>>();
function indexOf(content: ZoneContent): ReadonlyMap<number, SpaceZones> {
  const known = indexes.get(content.zones); if (known !== undefined) return known;
  const made = new Map<number, { zones: { zone: ZoneContentDefinition; first: number; last: number }[]; rows: Map<number, readonly Run[]> }>();
  for (const zone of content.zones.values()) {
    const space = content.spaces.get(zone.space); if (space === undefined || zone.retired === true) continue;
    const [first, last] = rowsOf(zone), entry = made.get(space.spaceId);
    if (entry === undefined) made.set(space.spaceId, { zones: [{ zone, first, last }], rows: new Map() }); else entry.zones.push({ zone, first, last });
  }
  indexes.set(content.zones, made); return made;
}

/**
 * The zone at a tile, or null where there is none. World and client get the same answer from the same content. Cheap enough for
 * every enemy in every step: a look into one row and a search in it.
 */
export function zoneAt(content: ZoneContent, spaceId: number, tileX: number, tileY: number): ZoneContentDefinition | null {
  if (content.zones.size === 0) return null;
  const space = indexOf(content).get(spaceId); if (space === undefined) return null;
  const x = Math.floor(tileX), y = Math.floor(tileY);
  if (!Number.isFinite(x) || y < 0 || !(y <= MAX_TILE)) return null;
  let runs = space.rows.get(y);
  if (runs === undefined) {
    runs = space.zones.flatMap(({ zone, first, last }) => y < first || y > last ? [] : runsInRow(zone, y)).sort((a, b) => a.from - b.from);
    space.rows.set(y, runs);
  }
  let low = 0, high = runs.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1, run = runs[middle]!;
    if (x < run.from) high = middle - 1; else if (x > run.to) low = middle + 1; else return run.zone;
  }
  return null;
}

export interface ZoneIssue { readonly id: ZoneDefinitionId; readonly path: string; readonly message: string }
/** What is wrong with zones that read well. `sizeOf` is how many tiles a space has on a side, absent when there is no such space. */
export function zoneDefinitionIssues(zones: readonly ZoneContentDefinition[], sizeOf: (space: string) => number | undefined): readonly ZoneIssue[] {
  const issues: ZoneIssue[] = [], bySpace = new Map<string, ZoneContentDefinition[]>();
  for (const zone of zones) {
    if (zone.retired === true) continue;
    const size = sizeOf(zone.space); if (size === undefined) continue;
    const outside = zone.areas.findIndex((area) => area.some(([x, y]) => x > size || y > size));
    if (outside >= 0) { issues.push({ id: zone.id, path: `areas[${outside}]`, message: 'lies outside its space' }); continue; }
    const [first, last] = rowsOf(zone); let tiles = false;
    for (let y = first; y <= last && !tiles; y++) tiles = runsInRow(zone, y).length > 0;
    if (!tiles) { issues.push({ id: zone.id, path: 'areas', message: 'holds no tile' }); continue; }
    const others = bySpace.get(zone.space); if (others === undefined) bySpace.set(zone.space, [zone]); else others.push(zone);
  }
  for (const together of bySpace.values()) {
    const spans = together.map(rowsOf), told = new Set<string>();
    for (let y = Math.min(...spans.map(([first]) => first)), end = Math.max(...spans.map(([, last]) => last)); y <= end; y++) {
      const runs = together.flatMap((zone, index) => y < spans[index]![0] || y > spans[index]![1] ? [] : runsInRow(zone, y)).sort((a, b) => a.from - b.from);
      for (let index = 1; index < runs.length; index++) {
        const left = runs[index - 1]!, right = runs[index]!, pair = `${left.zone.id} ${right.zone.id}`;
        if (right.from > left.to || told.has(pair)) continue;
        told.add(pair); issues.push({ id: right.zone.id, path: 'areas', message: `shares tile ${right.from},${y} with ${left.zone.id}` });
      }
    }
  }
  return issues;
}
