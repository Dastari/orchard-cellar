import { ContentParseError } from './parse-contract.js';

/** What a watcher sees and hears. The rule that uses it is in `watching.ts`. */
export interface CreatureSenses {
  readonly sightTiles: number;
  /** Full width of the look, ahead of the face. */
  readonly sightDegrees: number;
  /** 1,000 hears like a person. */
  readonly hearingPermille: number;
}

export function parseCreatureSenses(value: unknown, path: string): CreatureSenses {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ContentParseError('invalid_type', path, 'expected object');
  const source = value as Record<string, unknown>;
  const integer = (name: keyof CreatureSenses, minimum: number, maximum: number): number => {
    const found = source[name];
    if (typeof found !== 'number' || !Number.isSafeInteger(found) || found < minimum || found > maximum) {
      throw new ContentParseError('invalid_type', `${path}.${name}`, `expected integer ${minimum}..${maximum}`);
    }
    return found;
  };
  return { sightTiles: integer('sightTiles', 0, 16), sightDegrees: integer('sightDegrees', 1, 360), hearingPermille: integer('hearingPermille', 0, 4_000) };
}
