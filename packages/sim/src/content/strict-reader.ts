import { ContentParseError } from './parse-contract.js';

export const refuse = (path: string, message: string): never => { throw new ContentParseError('invalid_type', path, message); };

/** Reads one object and refuses what it does not know, so that a misspelt field never fails silently. */
export class StrictReader {
  private readonly known = new Set<string>();
  constructor(private readonly source: Record<string, unknown>, private readonly path: string) {}
  static of(value: unknown, path: string): StrictReader {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return refuse(path, 'expected object');
    return new StrictReader(value as Record<string, unknown>, path);
  }
  /** The value as it stands, for a parser of its own. */
  raw(key: string): unknown { return this.take(key); }
  has(key: string): boolean { return this.source[key] !== undefined; }
  private take(key: string): unknown { this.known.add(key); return this.source[key]; }
  number(key: string, least: number, most: number): number {
    const value = this.take(key);
    return typeof value === 'number' && value >= least && value <= most ? value : refuse(`${this.path}.${key}`, `expected a number from ${least} to ${most}`);
  }
  whole(key: string, least: number, most: number): number {
    const value = this.number(key, least, most);
    return Number.isInteger(value) ? value : refuse(`${this.path}.${key}`, 'expected a whole number');
  }
  bool(key: string): boolean {
    const value = this.take(key);
    return typeof value === 'boolean' ? value : refuse(`${this.path}.${key}`, 'expected boolean');
  }
  text(key: string, pattern: RegExp, wanted: string): string {
    const value = this.take(key);
    return typeof value === 'string' && pattern.test(value) ? value : refuse(`${this.path}.${key}`, `expected ${wanted}`);
  }
  one<T extends string>(key: string, choices: readonly T[]): T {
    const value = this.take(key);
    return (choices as readonly unknown[]).includes(value) ? value as T : refuse(`${this.path}.${key}`, `expected one of ${choices.join(', ')}`);
  }
  part<T>(key: string, parse: (part: StrictReader) => T): T {
    const part = StrictReader.of(this.take(key), `${this.path}.${key}`), parsed = parse(part);
    part.end();
    return parsed;
  }
  /** `{}` when the field is left out, so that no field is ever present and undefined. */
  maybe<K extends string, T>(key: K, read: (key: K) => T): { readonly [P in K]?: T } {
    return this.has(key) ? { [key]: read(key) } as { readonly [P in K]?: T } : {};
  }
  allow(keys: readonly string[]): void { for (const key of keys) this.known.add(key); }
  end(): void {
    const extra = Object.keys(this.source).find(key => this.source[key] !== undefined && !this.known.has(key));
    if (extra !== undefined) refuse(`${this.path}.${extra}`, 'unknown field');
  }
}
