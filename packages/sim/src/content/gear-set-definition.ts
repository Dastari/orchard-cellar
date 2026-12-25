import { equipmentItemBudgetViolations, equipmentModifierAllowed } from '../equipment-budget.js';
import { MODIFIER_LAYERS, STAT_TARGETS, type Modifier } from '../modifiers.js';
import { ContentParseError } from './parse-contract.js';

/** Clothes that belong together, and what they do when several are worn at once (wiki: Roadmap/Mix and Match Wardrobe, W8). */
export type GearSetDefinitionId = `gear_set:${string}`;
export interface GearSetBonus {
  /** So many different pieces of the set must be worn. */
  readonly worn: number;
  readonly modifiers: readonly Modifier[];
}
export interface GearSetFields {
  readonly displayName: string;
  readonly pieces: readonly `item:${string}`[];
  /** Every step that is reached counts, the small ones too. */
  readonly bonuses: readonly GearSetBonus[];
}
export interface GearSetContentDefinition extends GearSetFields {
  readonly id: GearSetDefinitionId;
  readonly kind: 'gear_set';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: string;
}

const refuse = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };
const list = (value: unknown, path: string): readonly unknown[] => Array.isArray(value) && value.length > 0 ? value : refuse(path, 'expected a list that is not empty');
const row = (value: unknown, path: string, fields: readonly string[]): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return refuse(path, 'expected object');
  for (const key of Object.keys(value)) if (!fields.includes(key)) refuse(`${path}.${key}`, 'unknown field');
  return value as Record<string, unknown>;
};

export function parseGearSetFields(source: Record<string, unknown>): GearSetFields {
  if (typeof source.displayName !== 'string' || source.displayName === '') refuse('$.displayName', 'expected text');
  const pieces = list(source.pieces, '$.pieces').map((piece, index) => typeof piece === 'string' && /^item:[a-z0-9_]+$/.test(piece) ? piece as `item:${string}` : refuse(`$.pieces[${index}]`, 'expected an item id'));
  if (new Set(pieces).size !== pieces.length) refuse('$.pieces', 'a piece counts once');
  let last = 1;
  const bonuses = list(source.bonuses, '$.bonuses').map((value, index): GearSetBonus => {
    const path = `$.bonuses[${index}]`, bonus = row(value, path, ['worn', 'modifiers']), worn = bonus.worn;
    if (typeof worn !== 'number' || !Number.isInteger(worn) || worn <= last || worn > pieces.length) return refuse(`${path}.worn`, `expected a whole number above ${last} and at most ${pieces.length}`);
    last = worn;
    return Object.freeze({ worn, modifiers: Object.freeze(list(bonus.modifiers, `${path}.modifiers`).map((entry, at): Modifier => {
      const where = `${path}.modifiers[${at}]`, modifier = row(entry, where, ['id', 'target', 'layer', 'value', 'source']);
      if (typeof modifier.id !== 'string' || !(STAT_TARGETS as readonly unknown[]).includes(modifier.target) || !(MODIFIER_LAYERS as readonly unknown[]).includes(modifier.layer)
        || !equipmentModifierAllowed(modifier as unknown as Modifier)) return refuse(where, 'a bonus of a set must keep to the limits of one piece of equipment');
      return Object.freeze({ ...modifier }) as unknown as Modifier;
    })) });
  });
  for (const [index, bonus] of bonuses.entries()) if (equipmentItemBudgetViolations(bonus.modifiers).length > 0) refuse(`$.bonuses[${index}].modifiers`, 'together above the limits of one piece of equipment');
  return { displayName: source.displayName as string, pieces: Object.freeze(pieces), bonuses: Object.freeze(bonuses) };
}
