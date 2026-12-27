import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { spatialFilters } from './spatial-visibility.js';

// The client-receives check compares this list with the schema of a running world.
const schema = JSON.parse(readFileSync(new URL('../client-receives.json', import.meta.url), 'utf8')) as {
  readonly views: Record<string, { columns: readonly string[]; perCaller: boolean }>;
  readonly tables: Record<string, readonly string[]>;
};

/** Only tables whose writers cannot produce a row in a planned room outside the published world. */
const fixedSpaces = [
  // Only peaceful room plans are accepted. Profiled creatures cannot move in or be spawned by an admin.
  // Attacks, fights and patches originate at the enemy, and flags require an admin-addressable space.
  'enemy_attack.space_id', 'enemy_fight.space_id', 'enemy_patch.space_id', 'rogue_enemy_profile.space_id',
  'outdoor_enemy_profile.space_id', 'world_wildlife_profile.space_id', 'space_admin_flag.space_id',
  // Homestead allocation reserves its own numbers. The cellar, plots, stock and workers all require a farm.
  'homestead.space_id', 'homestead.residence_space_id', 'homestead_layout.space_id', 'cellar_excavation.space_id',
  'farm_plot.space_id', 'farm_stair.space_id', 'farm_animal.space_id', 'farmhand.space_id',
  // The map publisher accepts only the island. Surfaces and ordinary portals come from published definitions.
  'world_chunk_head.space_id', 'world_chunk_shadow.space_id', 'world_surface.space_id', 'space_portal.from_space', 'space_portal.to_space',
  // The island generates trees, hives and resources. Farming elsewhere requires land rights, absent in interiors.
  'world_tree.space_id', 'world_hive.space_id', 'world_resource.space_id', 'world_soil.space_id', 'world_crop.space_id', 'plant_care.space_id',
  // Ship activities require the sea. Building a cart requires land rights and taking a team through requires horse ground.
  'sea_drift.space_id', 'sea_hunt.space_id', 'ship_helm.space_id', 'horse_cart.space_id', 'horse_team.space_id',
  // Both ends require a permitted casting ground and destination. A planned room cannot hold a memory mark.
  'travel_portal.space_id', 'travel_portal.other_space',
];

it('accounts for every public space column, including both ends of a crossing', () => {
  const columns = Object.entries(schema.tables).flatMap(([name, fields]) =>
    fields.filter(field => /(?:^|_)space(?:_|$)/u.test(field)).map(field => `${name}.${field}`));
  expect([...fixedSpaces, ...spatialFilters.map(name => `${name}.space_id`)].sort()).toEqual(columns.sort());
});

it.each(spatialFilters)('offers the same columns for %s only to the visitor', name => {
  expect(schema.views[`room_${name}`]).toMatchObject({ columns: schema.tables[name], perCaller: true });
});
