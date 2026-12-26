import { describe, expect, it } from 'vitest';
import { contentAddressedFilename, semanticAtlasPack } from './semantic-packs.js';
import { packAtlasPages } from './atlas-pages.js';

describe('semantic atlas packs', () => {
  it('isolates biomes, actors, tree species, and player cosmetics', () => {
    const pack = (category: string, name: string) => semanticAtlasPack({ category, name });
    expect(pack('tiles', 'tile_cf_grass')).toBe('terrain-core');
    expect(pack('tiles', 'tile_cf_desert_shore')).toBe('terrain-desert');
    expect(pack('trees', 'tree_cf_oak_mature')).toBe(pack('trees', 'tree_cf_oak_young'));
    expect(pack('trees', 'tree_cf_oak_mature')).not.toBe(pack('trees', 'tree_cf_spruce_mature'));
    expect(pack('characters', 'avatar_cf_farmer')).toBe('player-avatar-legacy');
    expect(pack('characters', 'npc_cf_farmer_bob')).toBe('npc-farmer');
    expect(pack('characters', 'enemy_cf_skeleton')).toBe('enemy-skeleton');
    expect(pack('characters', 'rider_cf_hair_1_brown')).toBe(pack('characters', 'action_cf_hair_1_brown'));
    expect(pack('characters', 'rider_cf_hair_1_brown')).toMatch(/^[a-z0-9-]+$/);
  });
  it('splits the former player-core pack by what a client draws (static world S6)', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'characters', name });
    for (const name of ['player_cf_base', 'rider_cf_base', 'action_cf_base', 'player_cf_hands', 'rider_cf_hands', 'action_cf_hands']) {
      expect(pack(name), name).toBe('player-body');
    }
    // The default outfit's standing and mounted frames join its cosmetic's pack.
    expect(pack('player_cf_hair')).toBe(pack('action_cf_hair_1_brown'));
    expect(pack('rider_cf_farmer_shirt')).toBe(pack('action_cf_shirt_farmer_green'));
    expect(pack('player_cf_farmer_pants')).toBe(pack('action_cf_pants_farmer_white_brown'));
    expect(pack('rider_cf_shoes')).toBe(pack('action_cf_shoes_brown'));
    expect(pack('tool_cf_torch_idle')).toBe('player-held-light');
    expect(pack('hands_cf_lantern_running')).toBe('player-held-light');
    expect(pack('tool_cf_iron_axe_action')).toBe('player-action-axe');
    expect(pack('tool_cf_wooden_fishing_rod_action')).toBe('player-action-fishing-rod');
    expect(pack('tool_cf_watering_can_action')).toBe('player-action-watering-can');
    expect(pack('tool_copper_pickaxe')).toBe(pack('tool_wood_pickaxe'));
    expect(pack('tool_copper_pickaxe')).toBe('player-tools-pickaxe');
    expect(pack('actor_cf_goblin_archer')).toBe('actor-goblin');
    expect(pack('actor_cf_knight_templar')).toBe('actor-knight');
    expect(pack('horse_cf_bramble_mounted')).toBe('mount-horse');
    expect(pack('horse_slanted_01')).toBe('mount-horse');
    expect(pack('horse_harness')).toBe('mount-horse');
    expect(pack('wearable_cf_plate_helmet')).toBe('player-wearable-plate');
  });

  it('keeps the things of the mage tower in one pack of their own', () => {
    expect(semanticAtlasPack({ category: 'props', name: 'prop_tower_orrery' })).toBe('props-tower');
    expect(semanticAtlasPack({ category: 'props', name: 'prop_cf_towel' })).not.toBe('props-tower');
  });
  it('fetches each castle set only where it stands: walls, walks, pieces and houses apart, and what lies under snow apart from the rest', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'props', name });
    for (const wall of ['wall', 'high_wall_broken', 'low_wall_pier', 'wall_pier_lamp']) expect(pack(`prop_fortress_${wall}`), wall).toBe('props-fortress-wall');
    for (const walk of ['walk', 'walk_open', 'walk_span', 'walk_floor']) expect(pack(`prop_palace_${walk}`), walk).toBe('props-palace-walk');
    for (const piece of ['tower_round', 'walk_gate', 'wall_window', 'wall_buttress']) expect(pack(`prop_fortress_${piece}`), piece).toBe('props-fortress');
    expect(pack('prop_fortress_tower_round_snow')).toBe('props-fortress-snow');
    expect(pack('prop_palace_wall_snow')).toBe('props-palace-wall-snow');
    expect(pack('prop_bridge_stone_palace_front')).toBe('props-palace');
    expect(pack('prop_house_fortress_slates_low_2')).toBe('props-house-fortress-roof');
    expect(pack('prop_house_palace_snow_wall')).toBe('props-house-palace-snow-wall');
    expect(pack('prop_house_palace_window')).toBe('props-house-palace-parts');
    expect(pack('prop_castle_bench')).toBe('props-castle');
  });
  it('fetches the roofs of a painted house by colour and pitch, and its walls by their stone', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'props', name });
    for (const sheet of ['roof_low_cut_edge', 'slates_low_5']) expect(pack(`prop_house_pale_${sheet}`), sheet).toBe('props-house-pale-roof-low');
    for (const sheet of ['wall', 'gable_steep', 'parapet']) expect(pack(`prop_house_later_${sheet}`), sheet).toBe('props-house-later-wall');
    for (const sheet of ['window', 'dormer_low', 'chimney']) expect(pack(`prop_house_old_${sheet}`), sheet).toBe('props-house-old-parts');
    expect(pack('prop_house_plant')).toBe('props-house'); // a plant in a pot is no part of a painted house
  });

  it('keeps the walls of each stone apart from the other stone and from everything else', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'props', name });
    for (const wall of ['garden_wall', 'garden_low_wall', 'garden_wall_pier_lamp']) expect(pack(`prop_${wall}`), wall).toBe('props-garden-wall');
    for (const wall of ['old_stone_wall', 'old_stone_low_wall_pier', 'old_stone_wall_ivy']) expect(pack(`prop_${wall}`), wall).toBe('props-old-stone-wall');
    expect(pack('prop_garden_bench')).toBe('props-garden');
    expect(pack('prop_old_stone_gate_open')).toBe('props-old-stone');
  });
  it('gives each family of moves of a great foe a pack of its own', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'props', name });
    expect(pack('boss_rime_stag_charge_down')).toBe('props-boss-rime-stag-charge');
    expect(pack('boss_rime_stag_charge_right_2')).toBe(pack('boss_rime_stag_charge_down'));
    expect(pack('boss_rime_stag_body_down')).not.toBe(pack('boss_rime_stag_charge_down'));
    expect(pack('boss_effects_elite')).toBe('props-boss-effects-elite');
  });

  it('keeps every kind of sailing ship in a pack of its own', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'props', name });
    expect(pack('ship_sloop_n')).toBe('props-ship-sloop');
    expect(pack('ship_sloop_wsw')).toBe(pack('ship_sloop_n'));
    expect(pack('ship_smack_n')).not.toBe(pack('ship_sloop_n'));
  });
  it('does not repack existing families when another biome is introduced', () => {
    const grass = { category: 'tiles', name: 'tile_cf_grass', width: 16, height: 16, frameCount: 47 };
    const desert = { ...grass, name: 'tile_cf_desert' };
    const build = (assets: typeof grass[]) => packAtlasPages('tiles:terrain-core', assets.filter(a => semanticAtlasPack(a) === 'terrain-core'));
    expect(build([desert, grass])).toEqual(build([grass]));
  });
  it('gives pictures named without `cf` a pack of their own family, so one of them does not bring all others', () => {
    const pack = (name: string) => semanticAtlasPack({ category: 'props', name });
    expect(pack('prop_village_hay_cart')).toBe('props-village');
    expect(pack('prop_smithy_tub')).toBe('props-smithy');
    expect(pack('prop_apiary')).toBe('props-apiary');
    expect(pack('prop_old_house_stool')).toBe('props-old-house');
    expect(pack('prop_old_drains_drip')).toBe('props-old-drains');
    // The states of a thing stay together: what is lit or opened does not wait for another pack.
    expect(pack('prop_north_mine_engine_lit')).toBe(pack('prop_north_mine_engine'));
    expect(pack('prop_north_wayside_hung_coat')).toBe('props-north-wayside');
    expect(pack('prop_north_great_gate_open')).toBe('props-north');
    expect(pack('prop_bridge_oak_cinder_front_end')).toBe('props-bridge-cinder');
    expect(pack('prop_bridge_stone_village_pier')).toBe('props-bridge-village');
    expect(pack('prop_bridge_deck_brick')).toBe('props-bridge');
    // The older names keep their packs.
    expect(pack('prop_cf_chest')).toBe('props-chest');
    expect(pack('prop_cf_willow_wall_frame')).toBe('props-willow-wall');
    expect(pack('prop_cf_hearth_well')).toBe('props-hearth-well');
  });

  it('addresses actual bytes, so duplicate seasons and omit pages share filenames', () => {
    expect(contentAddressedFilename('atlas', new Uint8Array([1, 2]))).toBe(contentAddressedFilename('atlas', new Uint8Array([1, 2])));
    expect(contentAddressedFilename('atlas', new Uint8Array([1, 2]))).not.toBe(contentAddressedFilename('atlas', new Uint8Array([1, 3])));
    expect(contentAddressedFilename('pack', '{}')).toMatch(/^pack-[a-f0-9]{64}\.json$/);
  });
});
