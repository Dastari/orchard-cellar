import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IDENTITY_SCOPE } from './identity-scope.js';

/** Every `t.identity()` column in the module's table declarations, read from the source. */
function identityColumns(): Map<string, string[]> {
  const root = new URL('./', import.meta.url), found = new Map<string, string[]>();
  const files = (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'));
  for (const file of files) {
    const source = readFileSync(new URL(file, root), 'utf8');
    for (const match of source.matchAll(/const (\w+) = table\(/g)) {
      const start = match.index + match[0].length;
      let end = start;
      for (let depth = 1; depth > 0 && end < source.length; end += 1) {
        if (source[end] === '(') depth += 1;
        else if (source[end] === ')') depth -= 1;
      }
      const body = source.slice(start, end);
      const columns = [...body.matchAll(/(\w+)\s*:\s*(?:t\.(?:option|array)\(\s*)*t\.identity\(\)/g)].map((column) => column[1]!);
      if (columns.length > 0) found.set(/name:\s*'(\w+)'/.exec(body)?.[1] ?? match[1]!, columns);
    }
  }
  return found;
}

describe('identity scope', () => {
  const declared = identityColumns();
  it('reads the real schema', () => {
    expect(declared.size).toBeGreaterThan(90);
    expect(declared.get('world_placeable')).toContain('processStartedBy');
  });
  it('says for every identity column whether it holds the account or the character', () => {
    const list = (entries: Iterable<[string, readonly string[]]>) =>
      [...entries].flatMap(([table, columns]) => columns.map((column) => `${table}.${column}`)).sort();
    expect(list(Object.entries(IDENTITY_SCOPE).map(([table, columns]) => [table, Object.keys(columns)])))
      .toEqual(list(declared));
  });
  it('keeps rights with the person, the farm with the account and belongings with the character', () => {
    expect(IDENTITY_SCOPE['membership']!['identity']).toBe('account');
    expect(IDENTITY_SCOPE['homestead']!['owner']).toBe('account');
    expect(IDENTITY_SCOPE['player_wallet']!['identity']).toBe('character');
    expect(IDENTITY_SCOPE['player_container_cell']!['identity']).toBe('character');
  });
});
