import { ContentParseError } from './parse-contract.js';

/** A colour for clothes and what one bath of it takes (wiki: Roadmap/Mix and Match Wardrobe, W9). One bath colours one part of one piece. */
export type DyeDefinitionId = `dye:${string}`;
export interface DyeCost { readonly item: `item:${string}`; readonly count: number }
export interface DyeFields {
  readonly displayName: string;
  /** The colour that cloth takes, by its name in the wardrobe's colour table. */
  readonly cloth: string;
  /** The same for leather. Without it leather does not take this dye. */
  readonly leather?: string;
  readonly cost: readonly DyeCost[];
}
export interface DyeContentDefinition extends DyeFields {
  readonly id: DyeDefinitionId;
  readonly kind: 'dye';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: string;
}
const refuse = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
const colour = (value: unknown, path: string): string => typeof value === 'string' && /^[a-z]+$/.test(value) ? value : refuse(path, 'expected the name of a colour');

export function parseDyeFields(source: Record<string, unknown>): DyeFields {
  if (typeof source.displayName !== 'string' || source.displayName === '') refuse('$.displayName', 'expected text');
  if (!Array.isArray(source.cost) || source.cost.length === 0) refuse('$.cost', 'expected a list that is not empty');
  const cost = (source.cost as unknown[]).map((value, index): DyeCost => {
    const path = `$.cost[${index}]`; if (typeof value !== 'object' || value === null || Array.isArray(value)) return refuse(path, 'expected object');
    const { item, count, ...others } = value as Record<string, unknown>;
    if (Object.keys(others).length > 0) refuse(`${path}.${Object.keys(others)[0]}`, 'unknown field');
    if (typeof item !== 'string' || !/^item:[a-z0-9_]+$/.test(item)) return refuse(`${path}.item`, 'expected an item id');
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 99) return refuse(`${path}.count`, 'expected a whole number from 1 to 99');
    return Object.freeze({ item: item as `item:${string}`, count });
  });
  if (new Set(cost.map(({ item }) => item)).size !== cost.length) refuse('$.cost', 'every thing is named once');
  return { displayName: source.displayName as string, cloth: colour(source.cloth, '$.cloth'), ...(source.leather === undefined ? {} : { leather: colour(source.leather, '$.leather') }), cost: Object.freeze(cost) };
}
