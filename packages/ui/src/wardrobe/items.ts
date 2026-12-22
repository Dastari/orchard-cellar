import type { WornSlot } from './catalogue.js';
import type { WornChoice } from './look.js';

/**
 * How items look on a character. An item that is not here is worn or held without being seen.
 * Two items may share a design in other colours; a new item only needs a line in these tables.
 */
export interface HeldChoice { readonly design: string; readonly way?: string }
const RANKS = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
/** The working end of a tool. The wooden ones have no tier in their name. */
const TIERS: Readonly<Record<string, string>> = { '': 'wood.ash', stone_: 'gem.pebble', copper_: 'metal.copper', iron_: 'metal.iron', silver_: 'metal.silver', gold_: 'metal.gold' };
const HELD: Record<string, HeldChoice> = {
  watering_can: { design: 'can_tin' }, fishing_rod: { design: 'rod_cane' }, hammer: { design: 'hammer_forge' },
  torch: { design: 'torch_rag' }, lantern: { design: 'lantern_barn' }, ash_staff: { design: 'staff_root' }, ash_wand: { design: 'wand_twig' }, apple: { design: 'apple' },
  sword: { design: 'sword_iron' }, bow: { design: 'bow_wooden' },
};
for (const tier of ['wooden', 'stone', 'copper', 'silver', 'gold']) HELD[`${tier}_sword`] = { design: `sword_${tier}` };
for (const tier of ['copper', 'iron', 'silver', 'gold']) HELD[`${tier}_bow`] = { design: `bow_${tier}` };
for (const rank of RANKS) for (const weapon of ['sword', 'bow']) HELD[`hearth_${rank}_${weapon}`] = { design: `${weapon}_hearth_${rank}` };
for (const [tier, head] of Object.entries(TIERS)) {
  HELD[`${tier}axe`] = { design: 'axe_felling', way: `${head}/wood.ash/-/-` };
  HELD[`${tier}pickaxe`] = { design: 'pick_mattock', way: `${head}/wood.ash/-/cloth.linen` };
  HELD[`${tier}hoe`] = { design: 'hoe_plate', way: `${head}/wood.ash/-/-` };
  HELD[`${tier}shovel`] = { design: 'spade_farm', way: `${head}/wood.ash/-/-` };
}

const WORN: Record<string, readonly [WornSlot, WornChoice]> = {};
for (const rank of RANKS) for (const slot of ['head', 'body', 'legs', 'feet', 'hands', 'shield'] as const) WORN[`hearth_${rank}_${slot}`] = [slot, { piece: `${slot}_hearth_${rank}` }];

export function heldItemLook(kind: string): HeldChoice | undefined { return HELD[kind]; }
export function wornItemLook(kind: string): readonly [WornSlot, WornChoice] | undefined { return WORN[kind]; }
