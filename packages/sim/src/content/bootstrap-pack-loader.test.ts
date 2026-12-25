import { describe, expect, it } from 'vitest';
import { loadBootstrapPackDefinitions } from './bootstrap-pack-loader.js';
import { contentDefinitionsHash } from './registry.js';

describe('bootstrap content pack loader', () => {
  it('loads the complete committed pack deterministically through one parser boundary', () => {
    const definitions = loadBootstrapPackDefinitions();
    expect(definitions).toHaveLength(3303);
    expect(new Set(definitions.map(({ id }) => id)).size).toBe(3303);
    expect(contentDefinitionsHash(definitions).slice(0, 8)).toBe('cc6d2679');
    expect(Object.isFrozen(definitions)).toBe(true);
  });
});
