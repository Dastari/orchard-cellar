import type { Sheet } from '@orchard/ui/resident-kit';

// One deferred chunk, shared by every actor. The client build strips unrelated
// timelines and authoring metadata before bundling these native indexed pixels.
const assets = import.meta.glob<Sheet>(
  [
    '../../assets/characters/{player_cf_*,action_cf_*,wearable_cf_plate_*,tool_cf_iron_axe_action,tool_cf_iron_sword_action,tool_cf_wooden_bow_action}.sprite.json',
    '../../assets/characters/npc_cf_{bartender_katy,bartender_bruno,chef_chloe,lumberjack_jack,farmer_buba,miner_mike,farmer_bob,fisherman_fin,witch,desert_person_01,desert_person_02,desert_trader_01,desert_trader_02,desert_person_03,desert_person_04}.sprite.json',
    '../../assets/ui/{icon_item_apple,icon_tool_iron_axe,icon_weapon_*_sword,icon_gear_hearth_*_sword,icon_weapon_*_bow}.sprite.json',
  ],
  { eager: true, import: 'default', query: '?resident' },
);

export const sheets = new Map(
  Object.entries(assets).map(([path, sheet]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.sprite.json'.length),
    sheet,
  ]),
);
