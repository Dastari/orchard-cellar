import { describe, expect, it } from 'vitest';
import { HEARTH_FURNITURE_SHAPES } from '../hearth-furniture-state.js';
import { bootstrapContentDefinitions } from '../content/bootstrap-registry.js';
import type { ItemContentDefinition } from '../content/definitions.js';
import type { ObjectContentDefinition } from '../content/object-definition.js';
import type { LifecycleEvent } from './events.js';
import { raiseEvent } from './raise.js';
import { createHandlerRegistry } from './registry.js';
import { createReadOnlySnapshot, type ReadOnlySnapshotInput } from './snapshot.js';
import { registerObjectDataGraphs } from './data-graph.js';
import { registerProcessorHandlers } from './handlers/processors.js';
import { PLACEABLE_HANDLER_REGISTRATIONS } from './handlers/placeables.js';

const tile = { spaceId: '0', x: 11, y: 10, tags: ['grass'] } as const;
const objects = bootstrapContentDefinitions().filter(
  (definition): definition is ObjectContentDefinition => definition.kind === 'object',
);

function snapshot(
  definitionId: string,
  state: Readonly<Record<string, boolean>> = {},
  tags: readonly string[] = [],
): ReturnType<typeof createReadOnlySnapshot> {
  const target = { entityType: 'object' as const, id: '7', definitionId, tags, tile, state };
  const input: ReadOnlySnapshotInput = {
    tick: 1000n,
    registry: { engineVersion: 1, revision: 1n, contentHash: 'bootstrap-object-graphs',
      definitions: Object.fromEntries(objects.map((definition) => [definition.id, {
        id: definition.id, kind: definition.kind, tags: definition.components.identity?.tags ?? [],
      }])) },
    space: { id: '0', kind: 'homestead', tags: ['outdoors'] },
    calendar: { minuteOfDay: 720, season: 'spring' },
    actor: {
      entityType: 'player', id: 'player', tags: [], tile: { ...tile, x: 10 },
      bronze: 100n, vitals: { hunger: 5000, vigour: 7500 }, inventory: [],
      worldRoles: ['player'], homesteadRoles: { '0': 'owner' }, questStates: {},
      statistics: {}, skillRanks: {},
    },
    target,
    nearbyObjects: [],
  };
  return createReadOnlySnapshot(input);
}

function effects(event: LifecycleEvent, view: ReturnType<typeof createReadOnlySnapshot>) {
  const registry = registerObjectDataGraphs(
    registerProcessorHandlers(objects, createHandlerRegistry()), objects, 1,
  );
  const result = raiseEvent(registry, event, view);
  if ('blocked' in result) throw new Error(result.blocked);
  return result.effects;
}

function use(definitionId: string): LifecycleEvent {
  return { type: 'use', actor: { entityType: 'player', id: 'player' },
    target: { entityType: 'object', id: '7', definitionId } };
}

describe('bootstrap authored object behaviour parity', () => {
  it('contains the exact reviewed object graph migration batch', () => {
    // Scenery is only looked at: validate.ts refuses any behaviour on it, so it has nothing to migrate.
    const scenery = objects.filter(({ components }) => components.identity?.tags.includes('scenery.only'));
    // Pieces of the mage tower, of the old house and of the small homes that only their rooms hold; nobody places or uses them.
    const rooms = objects.filter(({ components }) => components.identity?.tags.some(tag => tag === 'tower' || tag === 'old_house' || tag === 'small_home') && components.placement === undefined);
    expect(rooms.every(({ components }) => components.interactions === undefined && components.container === undefined)).toBe(true);
    expect(objects.filter((definition) => !scenery.includes(definition) && !rooms.includes(definition)).map(({ id }) => id)).toEqual([
      'object:anvil', 'object:apprentice_bookbinders_press', 'object:archery_target', 'object:barn', 'object:barrel', 'object:beehive', 'object:bookbinders_bench', 'object:bread_oven',
      'object:camp_cooking_fire', 'object:camp_stump_seat', 'object:campfire', 'object:cauldron',
      'object:chest', 'object:cooking_fire', 'object:coop', 'object:crucible', 'object:crystal_bed', 'object:farmer_jane_memorial',
      'object:fence', 'object:fence_gate',
      'object:fermentation_cask', 'object:forge_hearth', 'object:fruit_press', 'object:furnace', 'object:greenhouse',
      'object:lantern', 'object:ore_mortar', 'object:quench_trough', 'object:treadle_lathe', 'object:steam_box', 'object:joiners_bench', 'object:tailors_table', 'object:spinning_wheel', 'object:sieve', 'object:jewellers_bench', 'object:alchemy_bench', 'object:hand_loom', 'object:tanning_vat', 'object:quern', 'object:mixing_tub', 'object:fleshing_beam', 'object:saddlers_bench', 'object:dye_vats', 'object:sawbench', 'object:shed', 'object:sign', 'object:silo', 'object:sprinkler',
      'object:standing_torch', 'object:workbench',
      // For the farm.
      'object:treading_tub', 'object:hay_rack', 'object:nest_box', 'object:farmhand_hut', 'object:farm_sign', 'object:union_sign',
      // What players build in a garden.
      'object:garden_wall', 'object:old_stone_wall', 'object:hedge', 'object:garden_bench', 'object:garden_bench_side', 'object:garden_urn',
      'object:garden_rose_arch_red', 'object:garden_rose_arch_white', 'object:garden_pavilion',
      'object:garden_gate', 'object:garden_low_wall', 'object:old_stone_low_wall',
      'object:hearth_streetlamp', 'object:hitching_rail',
      // The mail: four for a home, and the one of a village, used where it stands.
      'object:mailbox', 'object:mailbox_red', 'object:mailbox_blue', 'object:mailbox_green', 'object:village_post_box', 'object:willow_farm_hay_bale',
      'object:willow_farm_hay_stack', 'object:willow_farm_potted_flowers',
      // The wheels of the old drains, turned by anybody.
      'object:drain_wheel_blue', 'object:drain_wheel_red', 'object:drain_wheel_yellow',
      ...Object.keys(HEARTH_FURNITURE_SHAPES).map(id => `object:${id}`),
    ].sort());
    // Counted, so that a thing with a use cannot slip out of the batch above by the scenery tag. 77 before the hero places,
    // the 4 painted rowing boats that lie on the slant, the slate that hangs on a market stall, the 6 things that can give cover on the ground of the great foes, and the 3 of the children's dares (a table with a cloth, a loose leaf and a falling one).
    // The 34 pieces of Willowharbour (houses, lamps, quay goods, the works), the 41 of Marlow's camp, Bob's farm and Fin's dock, the 37 of Cinderwake and the 33 of its harbour,
    // the 22 of the country house and its garden and the 13 of the old stone walls that nobody can build, the 2 wall lamps of
    // houses from tiles, the 3 lanterns of bridges, the 26 of the mage tower and its yard, the 13 of the black shore, the 37 of the Farmers' Union, the 52 of the Ashguard hall, the 186 of the high lands, the 15 of the old drains and the 18 of their quarters, the 13 of the sunken court, the 10 of the wood lodge, the 51 of the camps, the 8 ways down into the Delve, the 168 of the two castle sets, the 77 for the rooms of a castle, the 13 round the bakery and the school and the 10 round the house on the square, the house by the river and the rope walk, and the 2 of the Tide House (the house and its slate) have a picture, a foot and at most a light.
    const heroes = scenery.filter(({ id }) => /^object:(?:willow|isle|cinder|garden|country|old_stone|house|bridge|star|farmers_union|ashguard|north|old_drains|drain|sunken_court|wood_lodge|camp|delve_mouth|fortress|palace|castle|bakery|school|square|river|rope|tide)_/u.test(id));
    expect(heroes).toHaveLength(34 + 41 + 37 + 33 + 22 + 13 + 2 + 3 + 26 + 13 + 37 + 52 + 186 + 15 + 18 + 13 + 10 + 51 + 8 + 168 + 77 + 13 + 10 + 2);
    expect(scenery).toHaveLength(77 + 4 + 1 + 6 + 3 + heroes.length);
    const looks = new Set(['identity', 'sprite', 'collision', 'states', 'light', 'lighting']);
    expect(heroes.flatMap(({ id, components }) => Object.keys(components).filter(name => !looks.has(name)).map(name => `${id} ${name}`))).toEqual([]);
    const compiledIds = new Set<string>(PLACEABLE_HANDLER_REGISTRATIONS.map(({ id }) => id));
    for (const retiredId of [
      'placeable.fence-gate-toggle', 'placeable.campfire-toggle',
      'placeable.ground-lantern-toggle', 'placeable.open.station.furnace',
      'placeable.open.station.campfire', 'placeable.open.station.press',
      'placeable.open.station.cellar', 'placeable.open.container.barrel',
      'placeable.chest-open',
    ]) expect(compiledIds.has(retiredId), retiredId).toBe(false);
  });

  it('gives every live placeable item an authored presentation and placement graph', () => {
    const placeableItems = bootstrapContentDefinitions().filter((definition): definition is ItemContentDefinition => (
      definition.kind === 'item' && definition.retired !== true && definition.tags.includes('item.placeable')
    ));
    const byItem = new Map(objects.flatMap((definition) => (
      definition.components.placement === undefined
        ? [] : [[definition.components.placement.item, definition] as const]
    )));
    expect([...byItem.keys()].sort()).toEqual(placeableItems.map(({ id }) => id).sort());
    for (const item of placeableItems) {
      const definition = byItem.get(item.id);
      expect(definition?.components.sprite, `${item.id} sprite`).toBeDefined();
      expect(definition?.components.collision, `${item.id} collision`).toBeDefined();
      expect(definition?.components.placement, `${item.id} placement`).toBeDefined();
    }
  });

  it.each([
    ['object:fence_gate', false, [{ toggleState: 'open' }, { setCollision: false }]],
    ['object:fence_gate', true, [{ toggleState: 'open' }, { setCollision: true }]],
  ] as const)('preserves the §11 row-5 %s open=%s golden', (definitionId, open, golden) => {
    expect(effects(use(definitionId), snapshot(definitionId, { open }, ['build.fence'])))
      .toEqual(golden);
  });

  it.each([
    ['object:campfire', false, [{ toggleState: 'lit' }, { setLight: { enabled: true } }]],
    ['object:campfire', true, [{ toggleState: 'lit' }, { setLight: { enabled: false } }]],
    ['object:camp_cooking_fire', false, [{ toggleState: 'lit' }, { setLight: { enabled: true } }]],
    ['object:cooking_fire', false, [{ toggleState: 'lit' }, { setLight: { enabled: true } }]],
  ] as const)('preserves the §11 light golden for %s', (definitionId, lit, golden) => {
    const event = {
      type: 'secondary' as const, actor: { entityType: 'player' as const, id: 'player' },
      selectedItem: { kind: 'hands' },
      target: { entityType: 'object' as const, id: '7', definitionId },
    };
    expect(effects(event, snapshot(definitionId, { lit }, ['emits.light']))).toEqual(golden);
  });

  it('leaves ground lantern object presentation inert because item:lantern owns use', () => {
    expect(effects(use('object:lantern'), snapshot('object:lantern', { lit: true }, ['emits.light'])))
      .toEqual([]);
  });

  it.each([
    ['object:barrel', ['container.barrel'], 'frame:barrel'],
    ['object:campfire', ['station.campfire'], 'frame:cooking'],
    ['object:camp_cooking_fire', ['station.campfire'], 'frame:cooking'],
    ['object:cooking_fire', ['station.campfire'], 'frame:cooking'],
    ['object:fermentation_cask', ['station.cellar'], 'frame:fermentation'],
    ['object:fruit_press', ['station.press'], 'frame:press'],
    ['object:furnace', ['station.furnace'], 'frame:furnace'],
    ['object:crucible', ['station.crucible'], 'frame:crucible'],
  ] as const)('preserves settle-then-open parity for %s', (definitionId, tags, frame) => {
    expect(effects(use(definitionId), snapshot(definitionId, {}, tags))).toEqual([
      { settleProcess: true }, { openFrame: frame },
    ]);
  });

  it('opens a chest from its authored object graph without a processor settlement', () => {
    expect(effects(use('object:chest'), snapshot(
      'object:chest', { hasContents: true }, ['container', 'damageable'],
    ))).toEqual([{ openFrame: 'frame:chest' }]);
  });

  it('leaves an unknown persisted object compatible and inert instead of guessing behavior', () => {
    expect(effects(use('object:future_unknown'), snapshot('object:future_unknown'))).toEqual([]);
  });
});
