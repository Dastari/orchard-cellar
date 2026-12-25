import { describe, expect, it } from 'vitest';
import type { SupportedContentDefinition } from './definitions.js';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { interiorArtFingerprint, objectsWithInteriorArt } from './interior-art.js';

describe('the pictures a room keeps as two letters', () => {
  const definitions = new Map(bootstrapContentDefinitions().map(definition => [definition.id as string, definition]));
  it('finds the same objects, in the same order, as reading every definition', () => {
    const scan = (art: string) => [...definitions.values()].filter(one => one.kind === 'object' && one.retired !== true
      && one.components.sprite?.asset.startsWith('prop_cf_') === true && interiorArtFingerprint(one.components.sprite.asset) === art);
    const all = [...new Set([...definitions.values()].flatMap(one => one.kind === 'object' && one.components.sprite ? [interiorArtFingerprint(one.components.sprite.asset)] : []))];
    expect(all.length).toBeGreaterThan(50);
    for (const art of [...all, '--']) expect(objectsWithInteriorArt(definitions, art)).toEqual(scan(art));
  });
  it('reads the definitions once, however many pieces ask', () => {
    let read = 0; class Counted extends Map<string, SupportedContentDefinition> { override values() { read += 1; return super.values(); } }
    const counted = new Counted(definitions); for (let piece = 0; piece < 20; piece += 1) objectsWithInteriorArt(counted, '0a');
    expect(read).toBe(1);
  });
});
