import { splitDyedKind } from '@orchard/sim/dyeing';
import type { WornSlot } from './catalogue.js';
import type { HeldLook, WornChoice } from './look.js';
import { SHIELD_DESIGNS, WEAPON_DESIGNS } from './weapon-looks.js';

/**
 * How items look on a character. An item that is not here is worn without being seen, and carried as its picture.
 * Two items may share a design in other colours; a new item only needs a line in these tables.
 */
export interface HeldChoice { readonly design: string; readonly way?: string }
const RANKS = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
/** The working end of a tool. The wooden ones have no tier in their name. */
const TIERS: Readonly<Record<string, string>> = { '': 'wood.ash', stone_: 'gem.pebble', copper_: 'metal.copper', iron_: 'metal.iron', silver_: 'metal.silver', gold_: 'metal.gold' };
const HELD: Record<string, HeldChoice> = {
  watering_can: { design: 'can_tin' }, fishing_rod: { design: 'rod_cane' }, hammer: { design: 'hammer_forge' }, pry_bar: { design: 'pry_bar' },
  torch: { design: 'torch_rag' }, lantern: { design: 'lantern_barn' }, ash_staff: { design: 'staff_root' }, ash_wand: { design: 'wand_twig' },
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

/** Items of their own design. Without a way they have the colours the design was drawn in. */
const OWN_DESIGNS: Readonly<Record<string, string | readonly [design: string, way: string]>> = {
  dirk: ['dirk', 'metal.bronze/metal.brass/cloth.green/leather.dark'], short_sword: ['short_sword', 'metal.bronze/metal.brass/cloth.red/wood.dark'],
  arming_sword: ['arming_sword', 'metal.iron/metal.iron/cloth.red/leather.brown'], parrying_dagger: ['parrying_dagger', 'metal.iron/metal.bronze/cloth.teal/leather.brown'],
  leaf_blade: ['leaf_blade', 'metal.iron/metal.bronze/cloth.green/leather.tan'], sabre: 'sabre', stiletto: 'stiletto',
  broadsword: ['broadsword', 'metal.steel/metal.bronze/cloth.blue/leather.dark'], rapier: 'rapier', kris: ['kris', 'metal.silver/metal.gold/cloth.red/wood.dark'], flamberge: 'flamberge',
  hunting_spear: ['hunting_spear', 'metal.bronze/metal.iron/cloth.red/wood.ash'], trident: ['trident', 'metal.iron/metal.brass/cloth.teal/wood.dark'], halberd: 'halberd',
  tomahawk: 'tomahawk', bearded_axe: ['bearded_axe', 'metal.iron/metal.brass/cloth.red/wood.ash'], double_axe: 'double_axe', crescent_axe: 'crescent_axe',
  club: 'club', flanged_mace: ['flanged_mace', 'metal.iron/metal.bronze/cloth.red/leather.black'], morning_star: ['morning_star', 'metal.steel/metal.brass/cloth.red/wood.dark'], war_hammer: 'war_hammer',
  sling: 'sling', bow_short: 'bow_short', bow_long: 'bow_long', recurve_bow: 'bow_recurve', bow_horn: 'bow_horn', bow_vine: 'bow_vine', crossbow_light: 'crossbow_light', crossbow_heavy: 'crossbow_heavy',
  staff_crook: 'staff_crook', staff_ringed: 'staff_ringed', staff_orb: 'staff_orb', staff_winged: 'staff_winged', staff_crystal: 'staff_crystal_claw',
  wand_bone: 'wand_bone', wand_spiral: 'wand_spiral', wand_crystal: 'wand_crystal', wand_star: 'wand_star', spell_book: 'spell_book',
  staff_brazier: 'staff_brazier', staff_storm: 'staff_storm', staff_star: 'staff_star', wand_ember: 'wand_ember', wand_moon: 'wand_moon',
  broom: 'broom', ladle: 'ladle', frying_pan: 'frying_pan', pitchfork: ['pitchfork', 'metal.bronze/wood.ash/metal.iron/-'], sickle: ['sickle', 'metal.bronze/wood.red/metal.brass/-'],
  scythe: ['scythe', 'metal.iron/wood.ash/metal.steel/-'], leather_knife: ['knife', 'metal.bronze/metal.iron/cloth.red/wood.oak'],
  hatchet: ['hatchet', 'metal.copper/metal.copper/cloth.red/wood.oak'], steel_axe: 'axe_bearded', axe_moon: 'axe_moon',
  bronze_pickaxe: ['pick_mattock', 'metal.bronze/wood.ash/-/cloth.linen'],
  pick_smith: ['pick_smith', 'metal.iron/wood.oak/metal.brass/leather.brown'], pick_sun: 'pick_sun',
  hoe_claw: ['hoe_claw', 'metal.iron/wood.oak/metal.copper/leather.dark'], hoe_swan: ['hoe_swan', 'metal.steel/wood.red/metal.silver/cloth.teal'],
  shovel_round: ['shovel_round', 'metal.iron/wood.oak/metal.brass/cloth.red'], spade_tulip: ['spade_tulip', 'metal.steel/wood.dark/metal.gold/gem.emerald'],
  bucket: 'pail_wood', can_copper: 'can_copper', rod_reel: 'rod_reel', torch_cage: 'torch_cage', lantern_paper: 'lantern_paper',
};
const entry = (value: string | readonly [string, string]): readonly [string, string?] => typeof value === 'string' ? [value] : value;
for (const [kind, value] of Object.entries(OWN_DESIGNS)) { const [design, way] = entry(value); HELD[kind] = { design, ...(way === undefined ? {} : { way }) }; }
for (const [kind, design] of Object.entries(WEAPON_DESIGNS)) HELD[kind] = { design };

const WORN: Record<string, readonly [WornSlot, WornChoice]> = {};
for (const rank of RANKS) for (const slot of ['head', 'body', 'legs', 'feet', 'hands', 'shield'] as const) WORN[`hearth_${rank}_${slot}`] = [slot, { piece: `${slot}_hearth_${rank}` }];
for (const [kind, design] of Object.entries(SHIELD_DESIGNS)) WORN[kind] = ['shield', { piece: `shield_${design}` }];

/** The pieces of each slot by item. An item has the name of its design unless it is written out. */
const OWN_PIECES: Readonly<Record<Exclude<WornSlot, 'shield'>, readonly (string | readonly [kind: string, design: string, way?: string])[]>> = {
  head: ['straw_hat', 'chefs_hat', 'tricorn', 'felt_cap', ['bobble_hat', 'wool_hat'], 'wizard_hat', 'crown', 'flower_garland', 'cooks_headscarf', 'bandana', 'cloth_hood', 'leather_cap',
    'miners_helmet', 'kettle_hat', ['mail_coif', 'mail_coif', 'metal.iron/leather.brown/metal.brass/cloth.blue'], 'sallet', ['greathelm', 'greathelm', 'metal.steel/metal.gold/metal.copper/cloth.red'],
    'fur_hood', 'souwester', 'ranger_hood', 'scale_helm', 'crystal_helm', 'bulwark_helm', 'star_hat', 'raven_hood', 'flat_cap', 'sun_bonnet', 'boater', 'felt_hat', 'plumed_beret'],
  body: ['overalls', 'chef_jacket', 'smith_apron', 'linen_tunic', ['flannel', 'flannel_braces'], ['vest', 'sleeveless_vest'], 'long_robe', 'wrap_coat', ['studded_jerkin', 'leather_jerkin'], 'brigandine',
    ['bronze_mail', 'scale_hauberk', 'metal.bronze/leather.brown/metal.brass/cloth.red'], ['steel_cuirass', 'breastplate'], ['iron_cuirass', 'full_cuirass', 'metal.iron/metal.bronze/cloth.red/leather.dark'], 'cook_apron',
    'fur_parka', 'oilskin_coat', 'ranger_coat', 'dune_hauberk', 'crystal_cuirass', 'bulwark_plate', 'star_robe', 'raven_robe', 'summer_shirt', 'knit_jumper', 'greatcoat', 'feast_coat', 'summer_dress', 'feast_dress', 'shawl_blouse'],
  legs: ['kilt', 'trousers', ['dungarees', 'overalls'], 'breeches', 'long_skirt', 'leather_leggings', ['mail_chausses', 'mail_chausses', 'metal.iron/leather.brown/metal.brass/cloth.blue'], 'greaves',
    'hide_trousers', 'swamp_waders', 'ranger_leggings', 'sirwal', 'crystal_greaves', 'bulwark_legs', 'star_trousers', 'raven_wraps', 'summer_shorts', 'layered_skirt'],
  feet: ['sandals', 'gumboots', 'soft_shoes', 'work_boots', 'riding_boots', 'fur_boots', 'clogs', 'sabatons',
    'snow_boots', 'wader_boots', 'ranger_boots', 'curled_boots', 'crystal_sabatons', 'bulwark_boots', 'star_slippers', 'raven_boots', 'dance_shoes', 'lace_boots'],
  hands: ['fingerless_gloves', 'wrist_wraps', 'work_gloves', 'leather_bracers', ['mail_mittens', 'mail_mittens', 'metal.iron/leather.brown/metal.brass/cloth.blue'], 'gauntlets',
    'fur_mitts', 'oil_gloves', 'archer_gloves', 'scale_gloves', 'crystal_gauntlets', 'bulwark_fists', 'star_gloves', 'raven_gloves', 'lace_gloves', 'knit_mittens'],
  cloak: ['short_cape', 'hooded_cloak', 'ragged_mantle', 'wolf_pelt', 'reed_pack', 'leaf_cloak', 'sand_cloak', 'crystal_mantle', 'war_cape', 'star_mantle', 'raven_cape', 'long_scarf', 'feast_shawl', 'field_basket', 'satchel', 'tool_belt'],
};
for (const [slot, pieces] of Object.entries(OWN_PIECES) as [WornSlot, (typeof OWN_PIECES)['head']][]) for (const value of pieces) {
  const [kind, design, way] = typeof value === 'string' ? [value, value, undefined] as const : value;
  WORN[kind] = [slot, { piece: `${slot}_${design}`, ...(way === undefined ? {} : { way }) }];
}
/** Orbs float beside the free hand, where a shield would be. */
const ORBS: Readonly<Record<string, string | readonly [design: string, way: string]>> = {
  orb_glass: 'orb', orb_ember: ['orb', 'gem.topaz/metal.iron/-/-'], orb_storm: 'orb_ringed', orb_moon: ['orb_ringed', 'gem.amethyst/metal.gold/-/-'],
};
for (const [kind, value] of Object.entries(ORBS)) { const [design, way] = entry(value); WORN[kind] = ['shield', { piece: `shield_${design}`, ...(way === undefined ? {} : { way }) }]; }
const QUIVERS = new Set(['quiver_basket', 'quiver_hunter', 'quiver_bolts']);

/** Items whose icon is the wardrobe's own drawing in the colours of the item: item kind, drawing and way. */
export function wardrobeIcons(): readonly { readonly kind: string; readonly drawing: string; readonly way?: string }[] {
  const icon = (kind: string, drawing: string, way?: string) => ({ kind, drawing, ...(way === undefined ? {} : { way }) });
  return [
    ...['ash_staff', 'ash_wand'].map(kind => icon(kind, `held_${HELD[kind]!.design}`)),
    ...Object.keys(OWN_DESIGNS).map(kind => icon(kind, `held_${HELD[kind]!.design}`, HELD[kind]!.way)),
    ...Object.entries(OWN_PIECES).flatMap(([, pieces]) => pieces.map(value => { const kind = typeof value === 'string' ? value : value[0], choice = WORN[kind]![1]; return icon(kind, `worn_${choice.piece}`, choice.way); })),
    ...Object.keys(ORBS).map(kind => { const choice = WORN[kind]![1]; return icon(kind, `worn_${choice.piece}`, choice.way); }),
    ...[...QUIVERS].map(kind => icon(kind, `held_${kind}`)),
  ];
}
export function heldItemLook(kind: string): HeldChoice | undefined { return HELD[kind]; }
const things = new Map<string, HeldLook>();
/** Anything that can be selected: the design of the item, or else its picture in the hand or in both arms. */
export function carriedLook(kind: string, lit = true): HeldLook | undefined {
  const design = HELD[kind]; if (design !== undefined) return { ...design, lit };
  if (kind === '' || kind === 'empty') return undefined;
  let thing = things.get(kind); if (thing === undefined) things.set(kind, thing = { thing: kind }); return thing;
}
/** A quiver is seen on the back while it is in the off hand slot. */
export function quiverItemLook(kind: string): WornChoice | undefined { return QUIVERS.has(kind) ? { piece: kind } : undefined; }
/** A worn item by its kind, with its dyes when they are told with it (`greatcoat@red/-/-/-`). */
export function wornItemLook(told: string): readonly [WornSlot, WornChoice] | undefined {
  const { itemKind, dyes } = splitDyedKind(told), look = WORN[itemKind]; return look === undefined || dyes === '' ? look : [look[0], { ...look[1], dyes }];
}
