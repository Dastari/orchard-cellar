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

/** The words of a watcher, one of them at a time. */
export interface WatcherCalls {
  /** A noise, or a shape for a moment: "What was that?" */
  readonly wonders: readonly string[];
  /** Sure of somebody. */
  readonly sure: readonly string[];
  /** Nothing found, back to work. */
  readonly calms: readonly string[];
}
const LONGEST_CALL = 48;
export function parseWatcherCalls(value: unknown, path: string): WatcherCalls {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ContentParseError('invalid_type', path, 'expected object');
  const source = value as Record<string, unknown>;
  const words = (name: keyof WatcherCalls): readonly string[] => {
    const found = source[name];
    if (!Array.isArray(found) || found.length === 0) throw new ContentParseError('invalid_type', `${path}.${name}`, 'expected at least one call');
    return Object.freeze(found.map((call, index) => {
      if (typeof call !== 'string' || call.trim() === '' || call.length > LONGEST_CALL) throw new ContentParseError('invalid_type', `${path}.${name}[${index}]`, `expected 1..${LONGEST_CALL} letters`);
      return call;
    }));
  };
  return { wonders: words('wonders'), sure: words('sure'), calms: words('calms') };
}
