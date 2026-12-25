import { describe, expect, it } from 'vitest';
import {
  HOMESTEAD_BUILD_UNDO_TICKS,
  homesteadBuildDefinitions,
  homesteadBuildFootprintTiles,
  homesteadBuildRemovalRefund,
  runtimeHomesteadBuildDefinition,
} from './homestead-build.js';
import { placeableKinds } from './crafting.js';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry } from './content/registry.js';
import { recipeIngredientStacks } from './recipes.js';
import type { ItemContentDefinition } from './content/definitions.js';
import type { ObjectContentDefinition } from './content/object-definition.js';

describe('homestead build registry', () => {
  it('includes every ordinary placeable in the data palette', () => {
    const registry = bootstrapContentRegistry();
    const outdoors = [...placeableKinds(registry)].filter(kind =>
      registry.objects.get(`object:${kind}`)?.components.placement?.spaces.includes('homestead'));
    expect([...homesteadBuildDefinitions(registry).keys()].sort()).toEqual(outdoors.sort());
    const residenceOnly = [...placeableKinds(registry)].filter(kind =>
      registry.objects.get(`object:${kind}`)?.components.placement?.spaces.every(space => space === 'residence'));
    expect(residenceOnly).toHaveLength(316);
    expect(residenceOnly).toContain('delver_memorial_planter');
    expect(residenceOnly.filter(kind => kind !== 'delver_memorial_planter')).toHaveLength(315);
    for (const kind of residenceOnly) expect(runtimeHomesteadBuildDefinition(registry, kind)).toBeNull();
  });

  it('projects a renamed prefab whose item and object ids share no suffix', () => {
    const item: ItemContentDefinition = {
      id: 'item:estate_kit_alpha', kind: 'item', schemaVersion: 1,
      displayName: 'Grand Orchard House', icon: { asset: 'prop_cf_shed' },
      quality: 'rare', maxStack: 1, tags: ['item.placeable'],
      economy: { buy: null, sell: 0 }, onUse: [],
    };
    const object: ObjectContentDefinition = {
      id: 'object:grand_orchard_house', kind: 'object', schemaVersion: 1,
      displayName: 'Grand Orchard House', components: {
        identity: { tags: ['build.prefab'] },
        collision: {
          footprint: Array.from({ length: 4 }, () => Array<number>(7).fill(15)),
          blocksMovement: true,
        },
        placement: {
          item: item.id, layer: 'object', spaces: ['homestead'], facing: false,
          footprint: Array.from({ length: 4 }, () => Array<number>(7).fill(15)),
        },
      },
    };
    const registry = buildContentRegistry([
      ...bootstrapContentRows(),
      { id: item.id, kind: item.kind, json: item },
      { id: object.id, kind: object.kind, json: object },
    ]).registry;
    expect(runtimeHomesteadBuildDefinition(registry, {
      kind: 'estate_kit_alpha', definitionId: object.id,
    })).toMatchObject({
      itemKind: 'estate_kit_alpha', layer: 'prefab',
      footprint: { width: 7, height: 4 }, minimumSizeTier: 1,
    });
  });

  it('expands bottom-centre footprints deterministically', () => {
    expect(homesteadBuildFootprintTiles({ footprint: { width: 3, height: 2 } }, 10, 12)).toEqual([
      { tileX: 9, tileY: 11 }, { tileX: 10, tileY: 11 }, { tileX: 11, tileY: 11 },
      { tileX: 9, tileY: 12 }, { tileX: 10, tileY: 12 }, { tileX: 11, tileY: 12 },
    ]);
    expect(homesteadBuildFootprintTiles({ footprint: { width: 2, height: 2 } }, 20, 20)).toEqual([
      { tileX: 20, tileY: 19 }, { tileX: 21, tileY: 19 },
      { tileX: 20, tileY: 20 }, { tileX: 21, tileY: 20 },
    ]);
  });

  it('returns the intact build during undo grace and material salvage later for stations and houses', () => {
    const registry = bootstrapContentRegistry();
    expect(homesteadBuildRemovalRefund('furnace', 10n, 10n + HOMESTEAD_BUILD_UNDO_TICKS, registry))
      .toEqual([{ itemKind: 'furnace', quantity: 1 }]);
    expect(homesteadBuildRemovalRefund('furnace', 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, registry))
      .toEqual([{ itemKind: 'stone', quantity: 4 }]);
    expect(homesteadBuildRemovalRefund('barn', 10n, 10n + HOMESTEAD_BUILD_UNDO_TICKS, registry))
      .toEqual([{ itemKind: 'barn', quantity: 1 }]);
    expect(homesteadBuildRemovalRefund('barn', 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, registry))
      .not.toEqual([{ itemKind: 'barn', quantity: 1 }]);
    expect(homesteadBuildRemovalRefund('barn', 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, registry).length)
      .toBeGreaterThan(0);
    expect(homesteadBuildRemovalRefund('sawbench', 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, registry))
      .not.toEqual([{ itemKind: 'sawbench', quantity: 1 }]);
  });

  it('always returns the whole piece for walls, fences and gates via the content mark', () => {
    const registry = bootstrapContentRegistry();
    const wholeRefundKinds = [
      'fence',
      'fence_gate',
      'garden_gate',
      'garden_low_wall',
      'garden_wall',
      'hedge',
      'old_stone_low_wall',
      'old_stone_wall',
    ];
    for (const kind of wholeRefundKinds) {
      expect(runtimeHomesteadBuildDefinition(registry, kind)?.returnsWholeOnRemoval, kind).toBe(true);
      expect(homesteadBuildRemovalRefund(kind, 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, registry), kind)
        .toEqual([{ itemKind: kind, quantity: 1 }]);
      expect(homesteadBuildRemovalRefund(kind, 0n, 100_000n, registry), kind)
        .toEqual([{ itemKind: kind, quantity: 1 }]);
    }
    expect(
      [...homesteadBuildDefinitions(registry).values()]
        .filter((definition) => definition.returnsWholeOnRemoval)
        .map((definition) => definition.itemKind)
        .sort(),
    ).toEqual([...wholeRefundKinds].sort());

    // Driven by content mark, not a hardcoded list in code: unmarking a wall falls back to salvage,
    // and marking another object returns the whole piece.
    const unmarkedWall = registry.objects.get('object:garden_wall')!;
    const markedFurnace = registry.objects.get('object:furnace')!;
    const customRegistry = buildContentRegistry([
      ...bootstrapContentRows().filter((row) => row.id !== unmarkedWall.id && row.id !== markedFurnace.id),
      {
        id: unmarkedWall.id,
        kind: unmarkedWall.kind,
        json: {
          ...unmarkedWall,
          components: {
            ...unmarkedWall.components,
            placement: { ...unmarkedWall.components.placement!, returnsWholeOnRemoval: false },
          },
        },
      },
      {
        id: markedFurnace.id,
        kind: markedFurnace.kind,
        json: {
          ...markedFurnace,
          components: {
            ...markedFurnace.components,
            placement: { ...markedFurnace.components.placement!, returnsWholeOnRemoval: true },
          },
        },
      },
    ]).registry;
    expect(homesteadBuildRemovalRefund('garden_wall', 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, customRegistry))
      .toEqual([{ itemKind: 'cut_stone', quantity: 2 }]);
    expect(homesteadBuildRemovalRefund('furnace', 10n, 11n + HOMESTEAD_BUILD_UNDO_TICKS, customRegistry))
      .toEqual([{ itemKind: 'furnace', quantity: 1 }]);
  });

  it('never gains items or material by building and removing in a loop', () => {
    const registry = bootstrapContentRegistry();
    const lateTick = 10n + HOMESTEAD_BUILD_UNDO_TICKS + 1n;

    for (const definition of homesteadBuildDefinitions(registry).values()) {
      const kind = definition.itemKind;
      const bag = new Map<string, number>([[kind, 3]]);
      for (let cycle = 0; cycle < 10; cycle += 1) {
        const have = bag.get(kind) ?? 0;
        if (have < 1) break;
        bag.set(kind, have - 1);
        const removeTick = cycle % 2 === 0 ? 10n + HOMESTEAD_BUILD_UNDO_TICKS : lateTick;
        for (const stack of homesteadBuildRemovalRefund(kind, 10n, removeTick, registry)) {
          bag.set(stack.itemKind, (bag.get(stack.itemKind) ?? 0) + stack.quantity);
        }
      }
      if (definition.returnsWholeOnRemoval) {
        expect(Object.fromEntries(bag), kind).toEqual({ [kind]: 3 });
      } else {
        expect(bag.get(kind) ?? 0, kind).toBeLessThanOrEqual(3);
      }

      if (definition.recipeId !== undefined) {
        const recipe = registry.compiled.recipes[definition.recipeId]!;
        const perUnitCost = recipeIngredientStacks(recipe).reduce((sum, stack) => sum + stack.quantity, 0)
          / Math.max(1, recipe.output.quantity);
        const lateRefund = homesteadBuildRemovalRefund(kind, 10n, lateTick, registry);
        if (definition.returnsWholeOnRemoval) {
          expect(lateRefund, kind).toEqual([{ itemKind: kind, quantity: 1 }]);
        } else {
          const salvageCount = lateRefund.reduce((sum, stack) => sum + stack.quantity, 0);
          expect(salvageCount, kind).toBeLessThanOrEqual(Math.floor(perUnitCost / 2));
        }
      }
    }
  });
});
