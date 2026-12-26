import { describe, expect, it } from 'vitest';
import { loadBootstrapPackDefinitions } from './bootstrap-pack-loader.js';
import { contentDefinitionsHash } from './registry.js';

describe('bootstrap content pack loader', () => {
  it('loads the complete committed pack deterministically through one parser boundary', () => {
    const definitions = loadBootstrapPackDefinitions();
    expect(definitions).toHaveLength(5754);
    expect(new Set(definitions.map(({ id }) => id)).size).toBe(5754);
    expect(contentDefinitionsHash(definitions).slice(0, 8)).toBe('e7cf1eec');
    expect(Object.isFrozen(definitions)).toBe(true);
  });
});
