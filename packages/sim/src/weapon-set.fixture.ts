/** The weapons and shields of `Systems/Weapon Kinds` that came as one set. `weapon-set.test.ts` holds their rules. */
export const WEAPON_SET: ReadonlySet<string> = new Set(`
braided_whip bronze_daggers bronze_great_axe bronze_great_sword chain_whip cinder_crossbow cinder_great_sword cinder_hammer cinder_mace cinder_shield
comet_bow dawn_shield dawn_sword ember_great_axe ember_whip fang_daggers feathered_spear frost_axe frost_spear glass_rapier iron_great_sword
iron_shod_staff iron_sledge knife_belt leather_whip long_ash_bow long_yew_bow mirror_buckler moon_dagger moon_halberd moon_silver_bow
moon_silver_dagger moon_silver_staff moonlit_great_sword moth_bow oak_buckler oak_maul painted_shield quarterstaff ram_hammer raven_crossbow rider_bow
scaled_axe scaled_bow scaled_buckler scaled_great_axe scaled_halberd scaled_whip serpent_staff silver_buckler silver_knife_belt smallsword
star_daggers star_knife_belt steel_buckler steel_daggers steel_spear storm_glass_daggers storm_glass_knife_belt storm_glass_rapier storm_glass_spear
storm_glass_sword storm_pole sun_mace tall_iron_shield tall_oak_shield thunder_hammer war_bill winged_axe winged_mace
`.trim().split(/\s+/));
