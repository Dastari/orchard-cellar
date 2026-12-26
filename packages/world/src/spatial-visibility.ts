/** Every spatial row a character can take into a room, or make there. See spatial-visibility.test.ts. */
export const spatialFilters = [
  'enemy_attack', 'enemy_fight', 'enemy_patch', 'rogue_enemy_profile', 'outdoor_enemy_profile', 'world_wildlife_profile', 'space_admin_flag',
  'player_position', 'player_jump_state', 'world_item', 'world_projectile', 'world_placeable', 'world_chest',
  'world_combat_target', 'world_npc', 'magic_cast', 'spell_state', 'travel_cast', 'travel_passage', 'spyglass_look', 'climbing_rope', 'world_campfire_state',
] as const;
