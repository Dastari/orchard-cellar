import { describe, expect, it } from 'vitest';

import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { hearthFurnitureShapeFromDefinition } from './hearth-furniture-placement.js';

const registry = bootstrapContentRegistry();
/** Where each finished good of the trades goes in a home. */
const PLACES = {
  banner: 'wall', curtains: 'wall', masters_tapestry: 'wall', coat_hook: 'wall', fine_lantern_bracket: 'wall', cushion: 'floor', fine_cushion: 'floor', turned_bowl: 'tabletop',
  fine_casket: 'standing', masters_cabinet: 'standing', masters_egg: 'standing', masters_rose: 'standing',
} as const;

describe('finished goods of the trades in a home', () => {
  it.each(Object.entries(PLACES))('%s goes on the %s', (good, layer) => {
    const object = registry.objects.get(`object:${good}`)!;
    expect(object.components.placement?.item).toBe(`item:${good}`);
    expect(hearthFurnitureShapeFromDefinition(object)?.layer).toBe(layer);
  });

  it('lets the egg and the rose stand on a table as well, and keeps things in the casket and the cabinet', () => {
    for (const good of ['masters_egg', 'masters_rose']) expect(hearthFurnitureShapeFromDefinition(registry.objects.get(`object:${good}`)!)?.alsoOnTable, good).toBe(true);
    expect(['fine_casket', 'masters_cabinet'].map((good) => registry.objects.get(`object:${good}`)!.components.container?.slotCount)).toEqual([16, 16]);
  });

  it('gives light with the lantern only while it burns', () => {
    expect(registry.objects.get('object:fine_lantern_bracket')!.components.light?.when).toEqual({ state: 'lit', equals: true });
  });
});
