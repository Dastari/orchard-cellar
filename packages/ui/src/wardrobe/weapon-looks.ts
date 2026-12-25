/** The four sets of the far north. The importer brings them as parts of their own, so that the older parts keep their share. */
export const NORTHERN_WEAPONS: Readonly<Record<string, string>> = {
  storm_glass_sword: 'sword_storm', storm_glass_rapier: 'rapier_storm', storm_glass_spear: 'spear_storm', storm_glass_daggers: 'pair_storm', storm_glass_knife_belt: 'knives_storm',
  cinder_great_sword: 'greatsword_cinder', cinder_mace: 'mace_cinder', cinder_hammer: 'hammer_cinder', cinder_crossbow: 'crossbow_cinder',
  scaled_axe: 'axe_scale', scaled_great_axe: 'greataxe_scale', scaled_halberd: 'halberd_scale', scaled_whip: 'whip_scale', scaled_bow: 'bow_scale',
  moon_silver_dagger: 'dagger_moonsilver', moon_silver_staff: 'staff_moonsilver', moon_silver_bow: 'bow_moonsilver',
};
export const NORTHERN_SHIELDS: Readonly<Record<string, string>> = { scaled_buckler: 'buckler_scale', cinder_shield: 'tall_cinder' };
/**
 * How the weapons and shields of `families/weapons` look (wiki: Systems/Weapon Kinds): item kind, design. The designs stand in files of
 * their own below `packages/assets/wardrobe/more/`, made by `npm run import:weapons -w @orchard/tools`.
 */
export const WEAPON_DESIGNS: Readonly<Record<string, string>> = {
  bronze_great_sword: 'greatsword_bronze', iron_great_sword: 'greatsword_iron', moonlit_great_sword: 'greatsword_moon', bronze_great_axe: 'greataxe_bronze', ember_great_axe: 'greataxe_ember',
  oak_maul: 'maul_oak', iron_sledge: 'sledge_iron', ram_hammer: 'hammer_ram', thunder_hammer: 'hammer_thunder', steel_spear: 'spear_steel', feathered_spear: 'spear_feather', frost_spear: 'spear_frost',
  war_bill: 'halberd_bill', moon_halberd: 'halberd_moon', bronze_daggers: 'pair_bronze', steel_daggers: 'pair_steel', fang_daggers: 'pair_fangs', star_daggers: 'pair_star',
  quarterstaff: 'quarterstaff', iron_shod_staff: 'staff_shod', serpent_staff: 'staff_dragon', storm_pole: 'staff_storm', leather_whip: 'whip_leather', chain_whip: 'whip_chain', braided_whip: 'whip_braided', ember_whip: 'whip_ember',
  knife_belt: 'knives_iron', silver_knife_belt: 'knives_silver', star_knife_belt: 'knives_star', smallsword: 'smallsword', glass_rapier: 'rapier_glass', winged_axe: 'axe_wing', frost_axe: 'axe_frost',
  winged_mace: 'mace_winged', sun_mace: 'mace_sun', moon_dagger: 'dagger_moon', dawn_sword: 'sword_dawn',
  long_ash_bow: 'bow_ash', long_yew_bow: 'bow_yew', comet_bow: 'bow_comet', rider_bow: 'bow_swift', moth_bow: 'bow_moth', raven_crossbow: 'crossbow_raven', ...NORTHERN_WEAPONS,
};
/** Shield item, drawing. The piece on the arm is called `shield_<drawing>`. */
export const SHIELD_DESIGNS: Readonly<Record<string, string>> = {
  oak_buckler: 'buckler_oak', steel_buckler: 'buckler_steel', silver_buckler: 'buckler_silver', mirror_buckler: 'buckler_mirror',
  tall_oak_shield: 'tall_oak', tall_iron_shield: 'tall_iron', painted_shield: 'tall_painted', dawn_shield: 'tall_dawn', ...NORTHERN_SHIELDS,
};
/** Weapons that leave more than cold steel in the air: only legendary ones and the four sets. The colour is that of their stone or stuff. */
export const WEAPON_TRAILS: Readonly<Record<string, 'ember' | 'frost' | 'storm' | 'moon' | 'scale' | 'sun'>> = {
  ember_great_axe: 'ember', ember_whip: 'ember', cinder_great_sword: 'ember', cinder_mace: 'ember', cinder_hammer: 'ember',
  frost_spear: 'frost', frost_axe: 'frost', glass_rapier: 'frost', moonlit_great_sword: 'frost',
  thunder_hammer: 'storm', storm_pole: 'storm', storm_glass_sword: 'storm', storm_glass_rapier: 'storm', storm_glass_spear: 'storm', storm_glass_daggers: 'storm',
  moon_halberd: 'moon', star_daggers: 'moon', moon_dagger: 'moon', moon_silver_dagger: 'moon', moon_silver_staff: 'moon',
  scaled_axe: 'scale', scaled_great_axe: 'scale', scaled_halberd: 'scale', scaled_whip: 'scale', sun_mace: 'sun', dawn_sword: 'sun',
};
