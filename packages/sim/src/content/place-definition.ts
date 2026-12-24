import { TILE_SIZE_FIXED } from '../state.js';
import type { SpaceContentDefinitionId } from './world-definition.js';
import { writtenLength } from './name-references.js';
import { ContentParseError } from './parse-contract.js';

/**
 * Named places (wiki: Roadmap/Quest System, "Named places"). A place has a name that never changes, so quests, talk and
 * map say `place:mill_bridge` and nobody writes a coordinate twice. When the map changes, only the row of the place does.
 */
export type PlaceDefinitionId = `place:${string}`;
export interface PlaceTile { readonly tileX: number; readonly tileY: number }
/** When the map shows it: always, once somebody has been there, or never, for a secret. */
export const PLACE_SHOWN = ['always', 'found', 'never'] as const;
export interface PlaceContentDefinition {
  readonly id: PlaceDefinitionId;
  readonly kind: 'place';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: PlaceDefinitionId;
  /** What players read. */
  readonly name: string;
  /** One line for whoever writes a quest: what one sees there. */
  readonly words?: string;
  readonly space: SpaceContentDefinitionId;
  /** Where somebody stands who has arrived. A tile one can walk on. */
  readonly at: PlaceTile;
  /** How far the place reaches, in tiles. Either this or an outline. */
  readonly radius?: number;
  /** The corners of a place that is not round, such as a wood. */
  readonly outline?: readonly PlaceTile[];
  readonly shown: typeof PLACE_SHOWN[number];
}
/** The same place as the world measures it. */
export interface PlaceArea { readonly spaceId: number; readonly x: number; readonly y: number; readonly radiusFixed: number; readonly outline?: readonly { readonly x: number; readonly y: number }[] }

const MAX_RADIUS = 64, MAX_CORNERS = 64;
const fail = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(path, 'expected object');
  const extra = Object.keys(value).find((key) => !keys.includes(key));
  return extra === undefined ? value as Record<string, unknown> : fail(`${path}.${extra}`, 'unknown field');
}
const text = (value: unknown, path: string, most: number): string => typeof value === 'string' && value.trim() !== '' && writtenLength(value) <= most ? value : fail(path, `expected 1 to ${most} characters`);
const whole = (value: unknown, path: string, least: number, most: number): number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most ? value : fail(path, `expected a whole number from ${least} to ${most}`);
function tile(value: unknown, path: string): PlaceTile { const source = record(value, path, ['tileX', 'tileY']); return { tileX: whole(source['tileX'], `${path}.tileX`, 0, 65_535), tileY: whole(source['tileY'], `${path}.tileY`, 0, 65_535) }; }

export function parsePlaceFields(source: Record<string, unknown>): Omit<PlaceContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', ['id', 'kind', 'schemaVersion', 'retired', 'replacement', 'name', 'words', 'space', 'at', 'radius', 'outline', 'shown']);
  if ((source['radius'] === undefined) === (source['outline'] === undefined)) return fail('$.radius', 'expected either a radius or an outline');
  const { space, outline, shown } = source;
  if (outline !== undefined && (!Array.isArray(outline) || outline.length < 3 || outline.length > MAX_CORNERS)) return fail('$.outline', `expected 3 to ${MAX_CORNERS} corners`);
  return {
    name: text(source['name'], '$.name', 48), ...(source['words'] === undefined ? {} : { words: text(source['words'], '$.words', 200) }),
    space: typeof space === 'string' && /^space:[a-z0-9]+(?:_[a-z0-9]+)*$/u.test(space) ? space as SpaceContentDefinitionId : fail('$.space', 'expected space: slug'), at: tile(source['at'], '$.at'),
    ...(outline === undefined ? { radius: whole(source['radius'], '$.radius', 1, MAX_RADIUS) } : { outline: (outline as readonly unknown[]).map((corner, index) => tile(corner, `$.outline[${index}]`)) }),
    shown: PLACE_SHOWN.find((entry) => entry === shown) ?? fail('$.shown', `expected ${PLACE_SHOWN.join(', ')}`),
  };
}

export function placeArea(place: PlaceContentDefinition, spaceId: number): PlaceArea {
  return {
    spaceId, x: place.at.tileX * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: place.at.tileY * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, radiusFixed: (place.radius ?? 1) * TILE_SIZE_FIXED,
    ...(place.outline === undefined ? {} : { outline: place.outline.map(({ tileX, tileY }) => ({ x: tileX * TILE_SIZE_FIXED, y: tileY * TILE_SIZE_FIXED })) }),
  };
}
/** Whether somebody stands in a place: in its circle, or inside its corners. */
export function placeContains({ spaceId, x, y, radiusFixed, outline }: PlaceArea, at: { readonly spaceId: number; readonly x: number; readonly y: number }): boolean {
  if (at.spaceId !== spaceId) return false;
  if (outline === undefined) { const dx = at.x - x, dy = at.y - y; return dx * dx + dy * dy <= radiusFixed * radiusFixed; }
  let inside = false;
  outline.forEach((corner, index) => {
    const last = outline[(index + outline.length - 1) % outline.length]!;
    if ((corner.y > at.y) !== (last.y > at.y) && at.x < (last.x - corner.x) * (at.y - corner.y) / (last.y - corner.y) + corner.x) inside = !inside;
  });
  return inside;
}

/** The places of a set of content, by name. */
export function placeAreas(content: { readonly places: ReadonlyMap<string, PlaceContentDefinition>; readonly spaces: ReadonlyMap<string, { readonly spaceId: number }> }): (id: string) => PlaceArea | undefined {
  return (id) => { const place = content.places.get(id), space = place && content.spaces.get(place.space); return place === undefined || space === undefined ? undefined : placeArea(place, space.spaceId); };
}

export interface PlaceIssue { readonly path: string; readonly message: string }
/** What is wrong with a place that reads well. `size` is how many tiles its space has on a side, absent when there is no such space. */
export function placeDefinitionIssues(place: PlaceContentDefinition, size: number | undefined): readonly PlaceIssue[] {
  const issues: PlaceIssue[] = [];
  if (size !== undefined) for (const [path, at] of [['at', place.at], ...(place.outline ?? []).map((corner, index) => [`outline[${index}]`, corner] as const)] as const) {
    if (at.tileX > size || at.tileY > size || path === 'at' && (at.tileX === size || at.tileY === size)) issues.push({ path, message: 'lies outside its space' });
  }
  const area = placeArea(place, 0);
  if (place.outline !== undefined && !placeContains(area, area)) issues.push({ path: 'at', message: 'lies outside its own outline' });
  return issues;
}
