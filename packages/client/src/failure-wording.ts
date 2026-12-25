import { landRuleReason } from '@orchard/sim';
import { sentenceCase } from '@orchard/ui';

/** Player-facing wording for authority rejections. The HUD toast shows the whole message, wrapping
 * by words onto a second line (BUG-043), so keep each wording to about 90 characters. */
export type FailureWording = readonly (readonly [code: string, text: string])[];
// Placing a recipe first returns the grid's other items to the pack; it fails only when they don't fit.
export const RECIPE_PLACE_FAILURES: FailureWording = [['container_full', 'No room to clear the crafting grid']];
// At the anvil a wrong tool means an undamaged one, so it keeps its specific wording.
export const ANVIL_FAILURES: FailureWording = [['wrong_tool', 'Select a damaged tool']];

/** A trade bench takes the goods from the bag itself, so there is no grid to speak of. */
export const BENCH_FAILURES: FailureWording = [
  ['recipe_inputs_missing', 'You do not have everything it needs'], ['recipe_output_blocked', 'Make room in your bag first'],
  ['station_required', 'Stand closer to the anvil'], ['forge_hearth_required', 'The hearth is too far away'], ['hearth_fuel_missing', 'The hearth needs coal, wood or planks'],
  ['metal_is_dark', 'The metal is too cold. Pump the bellows'], ['metal_is_bright', 'The metal is bright already'], ['hammer_is_busy', 'One blow at a time'],
  ['blow_not_needed', 'It has enough of that blow'], ['piece_not_shaped', 'It still needs a few blows'], ['metal_still_hot', 'Let it cool, or use a Quench Trough'],
  ['nothing_on_the_anvil', 'Nothing lies on the anvil'], ['not_hot_work', 'That is not forged hot'],
];

/** A bow runs out of arrows, a sling out of pebbles. */
export const ammunitionFailures = (ammunition: string): FailureWording => [['out_of_arrows', `No ${ammunition.toLowerCase()}s left`]];

export const KNOWN_FAILURES = [
  ['inventory_full', 'Not enough inventory space'],
  ['container_full', 'Not enough inventory space'],
  ['insufficient_vigour', 'Insufficient vigour'],
  ['anvil_copper_missing', 'Anvil repair needs 5 copper'],
  ['anvil_not_in_reach', 'Face a nearby anvil'],
  // Every slot rule (allow and deny lists, item types, take-only outputs) refuses with this one code.
  ['slot_rejects_item', "That item doesn't go in that slot"],
  ['not_resting', 'Only while you rest. Wait ten seconds after a fight or a spell'],
  ['recipe_inputs_missing', "The grid doesn't match the recipe"],
  ['recipe_output_blocked', 'Put down what you hold, or make room in your bag'],
  ['recipe_not_found', 'That recipe is not available'],
  ['item_reserved', 'That drop is reserved for its miner'],
  ['mining_claimed_by_other_party', 'Another miner or party is working this node'],
  ['pickaxe_tier_too_low', 'This vein needs a stronger pickaxe'],
  ['fishing_requires_water', 'Fishing requires a clear water tile'],
  ['tool_not_damaged', 'Tool is already fully repaired'],
  ['wrong_tool', 'That needs a different tool'],
  ['target_out_of_range', 'Too far away'],
  ['resource_depleted', 'Nothing left to gather'],
  ['hands_occupied', 'Your hands are full'],
  ['tool_broken', 'This tool is broken'],
  ['nothing_to_stow', 'You carry nothing that goes in there'],
  ['container_missing', 'It is not there any more'],
  ['container_at_work', 'It is still at work. Take it when it is done'],
  ['no_safe_dismount_position', 'No safe place to step off here'],
  ['out_of_arrows', 'No arrows left'],
  ['backpack_in_use', 'Empty the extra pack slots before unequipping it'],
  ['stable_hand_required', 'Learn Stable Hand in Farming first'],
  ['steeplechase_required', 'Learn Steeplechase in Journeyman first'],
  ['surefooted_required', 'Learn Surefooted or Cliff Climber in Journeyman first'],
  ['jump_no_safe_landing', 'No safe jump landing'],
  ['jump_cooldown', 'Still landing'],
  ['climb_too_tired', 'You are too tired to climb. Rest a little'],
  ['rope_no_wall', 'Stand at an edge to let the rope down, or before a wall you can throw it up'],
  ['rope_hangs_here', 'A rope hangs here already'],
  ['rope_outdoors_only', 'There is no wall for a rope in here'],
  ['rope_of_somebody_else', 'This rope belongs to somebody else'],
  ['rope_gone', 'The rope is gone'],
  ['boat_occupied', 'Somebody is in this boat'],
  ['boat_of_somebody_else', 'This boat belongs to somebody else'],
  ['boat_belongs_to_ship', 'This boat belongs to a ship'],
  ['disembark_first', 'Go ashore first'],
  ['action_in_progress', 'Your hands are busy'],
  ['crop_needs_daylight', 'Nothing but Graveroot grows without light'],
  ['crop_needs_darkness', 'Graveroot grows only without light. Plant it in your cellar'],
  ['resource_closed', 'It is closed. Come back at night'],
  ['cellar_only', 'It grows only in the dark. Put it in your cellar'],
  ['crystals_not_ready', 'No crystals yet. They are still growing.'],
  ['honeycomb_not_ready', 'No honeycomb yet. The bees are still filling the combs.'],
  ['animal_not_ready', 'Not yet — this animal has nothing to give.'],
  ['animal_following_other', 'This animal is following someone else'],
  ['beekeeping_required', 'Learn Beekeeping in Farming first'],
  ['animal_skill_required', 'Learn Animal Friend or Herd Keeper first'],
  ['closes_way_out', 'That would close somebody in'],
  ['farm_land_line', 'Your land ends at the line'], ['farm_land_strip', 'The strip along the line stays free'],
  ['farm_land_foot', 'The ground at the foot of a cliff is too stony'], ['farm_land_edge', 'A cliff runs through it'], ['farm_land_stair', 'The stair stays free'],
  ['farm_land_water', 'Not in the water'], ['farm_land_lava', 'Not in the lava'], ['farm_land_ice', 'The ice does not carry that'],
  ['farm_land_bed', 'Nothing grows in this ground. Use a garden bed'],
  ['farm_land_fixed', 'A farm stays where its land is'],
  ['farm_no_room', 'There is no room to come in'], ['farm_out_of_range', 'Stand on the farm to go in'], ['homestead_private', 'The owner has closed this farm'],
  ['farm_plot_road', 'A road or a bridge lies here'], ['farm_plot_place', 'Too near to a house, a door or a special place'], ['farm_plot_taken', 'Another farm lies here'],
  ['farm_plot_wet', 'Too much water for a farm'], ['farm_plot_no_way_in', 'Nobody can walk to this place'], ['farm_plot_no_house', 'No level ground for a house that one can walk to'],
  ['farm_plot_occupied', 'Somebody has put something here'],
  ['farm_stair_no_cliff', 'Point at the foot of a cliff'], ['farm_stair_bends', 'The cliff bends too much here'], ['farm_stair_no_room', 'There is no room to step on and off'],
  ['farm_stair_stair', 'Another stair is here'], ['farm_stair_line', 'Too near to the line of the farm'], ['farm_stair_house', 'The house stands here'],
  ['farm_stair_occupied', 'Something stands or grows here'], ['farm_stair_somebody', 'Somebody stands here'], ['farm_stair_materials', 'Not enough material for this stair'],
  ['farm_stair_out_of_range', 'Go closer to the cliff'], ['farm_stair_shuts_in', 'Somebody could not get down any more'], ['farm_stair_missing', 'No stair of yours is here'],
  ['farm_stair_needs_farm', 'Only on a farm with cliffs'],
  ['no_room_for_item', 'No free space for the item in that slot'],
  ['spell_not_learned', 'You have not learned this spell'],
  ['grimoire_disabled', 'Spell pages and grimoires are not open yet'],
  ['grimoire_has_chapter', 'Take the chapter out before trading this grimoire'],
  ['spell_page_not_found', 'There is no page here'],
  ['spell_page_out_of_range', 'Go closer to take the page'],
  ['spell_page_condition_unmet', 'This page is not ready to be found right now'],
  ['spell_page_already_found', 'You have already found this page'],
  ['page_not_sealed', 'That page has no wax seal'],
  ['seal_condition_unmet', 'The wax seal will not open here yet'],
  ['missing_sealed_page', 'Carry the sealed page to open it'],
  ['spell_trail_not_found', 'That spell trail does not exist'],
  ['spell_trail_not_started', 'Find a page of this spell first'],
  ['bookbinding_bench_busy', 'This bench is already working on a page or chapter'],
  ['page_not_mendable', 'That page does not need mending'],
  ['missing_bookbinding_materials', 'You do not have all the pages and materials it needs'],
  ['more_self_found_pages_required', 'Find more of these pages yourself before binding this chapter'],
  ['bookbinding_job_not_found', 'Nothing is being bound on this bench'],
  ['bookbinding_not_owner', 'Somebody else is using this bench'],
  ['bookbinding_not_ready', 'The binding is not finished yet'],
  ['bench_too_small_for_chapter', 'This press can only bind smaller chapters'],
  ['stale_cast', 'That was too slow. Try again'],
  ['tool_skill_required', 'More specialization ranks are required for this tool'],
  ['descent_entrance_unavailable', 'Stand by the trapdoor and keep it clear'],
  ['descent_capacity_reached', 'The Delve is full. Try again in a moment'],
  ['descent_already_active', 'You are in the Delve already'],
  ['descent_door_not_ready', 'The doors are still shut'],
  ['descent_door_out_of_range', 'Go closer to the door'],
  ['descent_inventory_locked', 'Your bag waits above until you leave the Delve'],
  ['equipment_light_required', 'Equip a switchable light in your Off Hand slot'],
  ['guild_not_found', 'That guild is not available'],
  ['guild_already_member', 'You already belong to a guild'],
  ['guild_not_member', 'You do not belong to that guild'],
  ['guild_expelled', 'You cannot rejoin that guild'],
  ['guild_join_cooldown', 'Wait one real day before joining another guild'],
  ['guild_rank_not_found', 'That guild rank is not available'],
  ['guild_rank_order_required', 'Earn the earlier rank first'],
  ['guild_rank_required', 'Reach the top rank first'],
  ['guild_level_required', 'Your skill level is too low for that rank'],
  ['guild_standing_required', 'You need more standing for that rank'],
  ['guild_trial_required', 'Finish the rank trial first'],
  ['guild_invalid_standing', 'That standing change is not valid'],
  ['homestead_owner_required', landRuleReason(null, 'homestead_owner_required')],
  ['homestead_builder_required', landRuleReason(null, 'homestead_builder_required')],
  ['space_build_disabled', landRuleReason(null, 'space_build_disabled')],
  ['furniture_requires_residence', landRuleReason(null, 'furniture_requires_residence')],
  ['homestead_topside_only', landRuleReason(null, 'homestead_topside_only')],
  ['homestead_gate_owner_only', landRuleReason(null, 'homestead_gate_owner_only')],
  ['island_placement_camp_only', landRuleReason(null, 'island_placement_camp_only')],
  ['island_crops_camp_only', landRuleReason(null, 'island_crops_camp_only')],
  ['starting_island_deeds_closed', landRuleReason(null, 'starting_island_deeds_closed')],
  ['action_not_allowed_here', landRuleReason(null, 'action_not_allowed_here')],
] as const satisfies FailureWording;

export function failureToastText(error: unknown, overrides: FailureWording = []): string {
  const raw = error instanceof Error ? error.message : String(error);
  const known = [...overrides, ...KNOWN_FAILURES].find(([code]) => raw.toLowerCase().includes(code));
  return known?.[1] ?? sentenceCase(raw);
}

// Rejections the player can already see (the swing animation simply doesn't repeat) show no toast.
export const SILENT_FAILURES = ['swing_too_soon'] as const;
