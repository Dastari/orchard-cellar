import { describe, expect, it } from 'vitest';
import { loadBootstrapPackDefinitions } from './bootstrap-pack-loader.js';
import { contentDefinitionsHash } from './registry.js';

describe('bootstrap content pack loader', () => {
  it('loads the complete committed pack deterministically through one parser boundary', () => {
    const definitions = loadBootstrapPackDefinitions();
    expect(definitions).toHaveLength(2739);
    expect(new Set(definitions.map(({ id }) => id)).size).toBe(2739);
    expect(contentDefinitionsHash(definitions).slice(0, 8)).toBe('c8b37f7e');
    expect(Object.isFrozen(definitions)).toBe(true);
  });
});
