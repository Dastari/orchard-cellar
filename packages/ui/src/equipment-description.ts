import { runtimeEffectDefinition } from '@orchard/sim/content/runtime';
import { sentenceCase } from './wording.js';
import type { ContentRegistry, Modifier } from '@orchard/sim';
import { MAIN_HAND_SELECTED_SLOT } from '@orchard/sim/container-addressing';
import { compileEquipmentLoadout } from '@orchard/sim/equipment-loadout';
import { wornGearSets } from '@orchard/sim/gear-sets';
import { activeEquipmentSlotAccepts, EQUIPMENT_SLOTS } from '@orchard/sim/inventory-layout';
import { itemContainerContentResolver } from '@orchard/sim/item-containers';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import { weaponKindOf } from '@orchard/sim/weapon-kinds';
import { POTION_PAUSE_TICKS } from '@orchard/sim/potions';
import { STARS_MAXIMUM, goodsStars, readLabel, starredEffect } from '@orchard/sim/stars';
import { drawnRecipe } from '@orchard/sim/drawings';
import type { PlayerCellStack } from './player-cells.js';
const labels: Partial<Record<Modifier['target'],string>> = {
  attackPower:'melee power',rangedPower:'ranged power',maxHealth:'max health',maxVigour:'max vigour',maxMana:'max mana',
  criticalChance:'critical chance',armor:'armor',armorPct:'damage reduction',
  sprintSpeed:'running speed',manaRegen:'mana regeneration',vigourRegen:'vigour regeneration',
  toolVigourCost:'action vigour cost',sprintVigourCost:'sprint vigour cost',swingSpeed:'attack interval',
  hungerCost:'hunger from effort',coldResist:'cold resistance',heatResist:'heat resistance',poisonResist:'poison resistance',
};
/** Attribute modifiers are whole points, not centi-units (Gear-D3); so is the bonus to the roll for a catch. */
const attributeLabels: Partial<Record<Modifier['target'],string>> = {
  catchBonus:'luck with the fishing rod',str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma',
};
/** Flat regeneration is centi-units per second. */
const regenLabels: Partial<Record<Modifier['target'],string>> = {
  healthRegen:'health / sec',manaRegen:'mana / sec',vigourRegen:'vigour / sec',
};
const centi=(value:number)=>Number((value/100).toFixed(2));
/** One tooltip line per authored modifier, in the unit its target is stored in. */
export function equipmentModifierLabel(mod:Modifier):string {
  const sign=mod.value>=0?'+':'';
  const attribute=attributeLabels[mod.target];
  if (attribute!==undefined && mod.layer==='flat') return `${sign}${mod.value} ${attribute}`;
  const regen=regenLabels[mod.target];
  if (regen!==undefined && mod.layer==='flat') return `${sign}${centi(mod.value)} ${regen}`;
  if (mod.target==='maxHealth' && mod.layer==='flat') return `${sign}${centi(mod.value)} health`;
  const unit=mod.target==='criticalChance' ? ' points' : mod.layer==='pctAdd' || mod.target==='armorPct' || mod.target.endsWith('Resist') ? '%' : '';
  return `${sign}${centi(mod.value)}${unit} ${labels[mod.target]??mod.target}`;
}
/** What a drink or meal does for the one who takes it (Farm-D5): its stars, each bonus, and how long it lasts. What
 * stands on this very stack counts: its stars choose the effect, as the world does (`starredEffect`). */
export function courseNote(registry:ContentRegistry, itemKind:string, label?:string):string|null {
  const item=registry.items.get(`item:${itemKind}`);
  const plain=(item?.onUse??[]).flatMap(use=>use.effects).flatMap(step=>'applyEffect' in step
    ? [step.applyEffect.effectId] : []).find(id=>registry.effects.get(`effect:${id}`)?.course!==undefined);
  const effect=plain===undefined?undefined:runtimeEffectDefinition(registry,starredEffect(registry,itemKind,label,plain));
  if (item===undefined || effect==null) return null;
  const stars=goodsStars(registry,itemKind,label), minutes=Math.round(effect.durationTicks/1200);
  const blend=readLabel(label).blend;
  const wines=blend?.map(kind=>registry.items.get(`item:${kind}`)?.displayName).filter(Boolean);
  return [...(wines?.length ? [`Blended with ${wines.join(' and ')}`] : []), ...(stars===0?[]:[starsText(stars)]), ...effect.modifiers.map(equipmentModifierLabel),
    `Lasts ${minutes} minutes`, `One ${effect.course} at a time`].join('\n');
}
const restoreLabels={healthCenti:'health',manaCenti:'mana',vigourCenti:'vigour'} as const;
const lasts=(ticks:number):string=>{ const seconds=Math.round(ticks/20); return seconds<60?`${seconds} seconds`:seconds===60?'a minute':`${Number((seconds/60).toFixed(1))} minutes`; };
/** What a potion does for the one who drinks it: at once, little by little, or for a while. */
export function potionNote(registry:ContentRegistry, itemKind:string):string|null {
  const uses: Readonly<Record<string, string>> = {
    herbal: 'Read in the notebook at an Alchemy Bench. Learn three ingredients.',
    wine_yeast: 'F on a working cask. One bottle matures a quarter sooner.',
    animal_tonic: 'F on an animal. One extra at each of three gatherings, once a day.',
    plant_feed: 'F on a bed. Feed up to nine crops, vines or fruit trees.',
    vial_antidote: 'F to drink. Shift + F on a friend. Clears poison, burning, sleep and slowing. Keeps poison off for 10 seconds.',
    ...Object.fromEntries(['red', 'purple', 'blue'].map(colour => [`${colour}_mushroom`, 'For the Alchemy Bench. Eaten raw it turns your stomach.'])),
    vial_poison: 'F to coat a blade for 20 hits. Poison lasts four seconds.',
    vial_sleep: 'F to coat a blade for 20 hits. An unwary enemy sleeps until struck.',
    vial_numbing: 'F to coat a blade for 20 hits. Slows an enemy for four seconds.',
  };
  if (uses[itemKind]) return uses[itemKind];
  const effect=(registry.items.get(`item:${itemKind}`)?.onUse??[]).flatMap(use=>use.effects).flatMap(step=>'applyEffect' in step ? [registry.effects.get(`effect:${step.applyEffect.effectId}`)] : []).find(one=>one?.potion!==undefined);
  if (effect?.potion===undefined) return null;
  const {group,restores}=effect.potion, minute=effect.modifiers.map(mod=>mod.value*effect.durationTicks/2000);
  return [...Object.entries(restores??{}).map(([vital,amount])=>`${centi(amount)} ${restoreLabels[vital as keyof typeof restoreLabels]} at once`),
    ...(group==='mend'?minute.map(points=>`${Math.round(points)} health over ${lasts(effect.durationTicks)}`):effect.modifiers.map(equipmentModifierLabel)),
    ...(group==='guard'?[`Lasts ${lasts(effect.durationTicks)}`]:[]), `One potion every ${Number(POTION_PAUSE_TICKS)/20} seconds`].join('\n');
}
const inTiles=(reach:number)=>`${Number((reach/TILE_SIZE_FIXED).toFixed(1))} tiles`;
/** What the kind of a weapon or shield means for the one who carries it (wiki: Systems/Weapon Kinds). */
export function weaponKindLines(registry:ContentRegistry, itemKind:string):readonly string[] {
  const kind=weaponKindOf(registry,itemKind);
  if (kind===null) return [];
  const {blows,draw,guard}=kind, lines=[guard!==undefined?kind.name:`${kind.name} / ${kind.hands===2?'two hands':'one hand'}`];
  if (blows!==undefined) {
    const {light,second,heavy,special}=blows, ticks=(blow:typeof light)=>blow.windup+blow.strike*(blow.strikes??1)+blow.recovery;
    lines.push(`Reaches ${inTiles(light.shape.reach)}, a blow every ${((ticks(light)+ticks(second))/40).toFixed(1)} s`);
    lines.push(`Hold F until it glints: heavy blow, ${(heavy.damage/light.damage).toFixed(1)} times the damage`, `Y: ${special.name}, with Weapon Arts`);
  }
  if (draw!==undefined) lines.push(`${draw.thrown===true?'Flies':'Shoots'} ${Math.round(draw.rangePixels/16)} tiles, full draw ${Number((draw.drawMs/1000).toFixed(1))} s`, `Y while drawing: ${draw.special.name}, with Weapon Arts`);
  if (guard!==undefined) lines.push(`Covers ${guard.degrees}°`, `F while blocking: ${guard.push.name}, with Weapon Arts`);
  return lines;
}
const starsText=(stars:number):string=>`${stars} of ${STARS_MAXIMUM} stars`;
/** What stands on farm goods: the stars, and on a bottle the year and who filled it. Null for plain ones. */
export function goodsNote(registry:ContentRegistry, itemKind:string, label?:string):string|null {
  const drawn=drawnRecipe(registry,itemKind,label);
  if (drawn!==null) return `Teaches: ${registry.items.get(`item:${drawn.output.itemKind}`)?.displayName ?? drawn.id}`;
  const {year,maker}=readLabel(label), course=courseNote(registry,itemKind,label), stars=goodsStars(registry,itemKind,label);
  const from=[maker===undefined?'':`Made by ${maker}`,year===undefined?'':`year ${year}`].filter(Boolean).join(', ');
  const lines=[course===null&&stars>0?starsText(stars):null,course,potionNote(registry,itemKind),from===''?null:from[0]!.toUpperCase()+from.slice(1)].filter(line=>line!==null);
  return lines.length===0?null:lines.join('\n');
}
/** The same preview serves inventory and purchase/crafting cards. It never
 * changes the player's trained ranks, selected item or inventory custody. */
export function equipmentDescriptionLines(
  registry:ContentRegistry, itemKind:string, inventory:readonly PlayerCellStack[], selectedSlot:number,
  trainedRanks:Readonly<Record<string,number>>, skillPriority:readonly string[] = [],
): readonly string[] | null {
  const item=registry.items.get(`item:${itemKind}`);
  if (item===undefined || item.retired===true || (item.combat===undefined && item.tool?.swing===undefined && !item.tags.includes('item.armor')
    && !item.tags.includes('item.shield') && item.equip?.slot!=='neck' && item.equip?.itemLevel===undefined)) return null;
  const content=itemContainerContentResolver(registry);
  const slot=EQUIPMENT_SLOTS.find(slot=>activeEquipmentSlotAccepts(slot.index,itemKind,content));
  if (slot===undefined) return null;
  const isTarget=(row:PlayerCellStack)=>row.container==='equipment' && row.index===slot.index;
  const previous=inventory.find(isTarget);
  const previousItem=previous===undefined?undefined:registry.items.get(`item:${previous.itemKind}`);
  const previewInventory:PlayerCellStack[]=[...inventory.filter(row=>!isTarget(row)),{
    container:'equipment',index:slot.index,itemKind,quantity:1,...(item.durability===undefined?{}:{durability:item.durability.max}),
  }];
  const previewSelected=slot.id==='main_hand'?MAIN_HAND_SELECTED_SLOT:selectedSlot;
  const before=compileEquipmentLoadout({registry,inventory,selectedSlot:previewSelected,trainedRanks,skillPriority});
  const after=compileEquipmentLoadout({registry,inventory:previewInventory,selectedSlot:previewSelected,trainedRanks,skillPriority});
  const lines=[item.displayName,`${sentenceCase(item.quality)} / ${slot.label}`];
  if (item.equip?.itemLevel!==undefined) lines.push(`Item level ${item.equip.itemLevel}`);
  const ofKind=weaponKindLines(registry,itemKind);
  lines.push(...ofKind);
  if (item.combat!==undefined) {
    const old=previousItem?.combat;
    const change=old?.attackKind===item.combat.attackKind?` (current ${old.baseDamageCenti/100})`:'';
    lines.push(`Base damage ${item.combat.baseDamageCenti/100}${change}`);
    lines.push('Bonuses apply when equipped and selected');
    if (item.ranged !== undefined) lines.push(item.combat.kind==='weapon_kind:throwing_knives' ? 'Throws knives from your bags'
      : `Shoots ${(registry.items.get(item.ranged.ammunition)?.displayName ?? 'Arrow').toLowerCase()}s from your bags`);
  }
  lines.push(...(item.modifiers??[]).map(equipmentModifierLabel));
  // What the piece does together with others, and how many of them would be worn with it.
  const together=new Set(previewInventory.filter(row=>row.container==='equipment' && row.quantity>0).map(row=>`item:${row.itemKind}`));
  for (const {set,count} of wornGearSets(registry.gearSets.values(),together)) {
    if (!set.pieces.includes(item.id)) continue;
    lines.push(`${set.displayName}: ${count} of ${set.pieces.length} worn`);
    for (const bonus of set.bonuses) lines.push(`${bonus.worn<=count?'✓ ':''}With ${bonus.worn}: ${bonus.modifiers.map(equipmentModifierLabel).join(', ')}`);
  }
  if (item.tool?.swing !== undefined) {
    if (item.combat === undefined && item.tool.swing.baseDamageCenti !== undefined) lines.push(`Base damage ${item.tool.swing.baseDamageCenti / 100}`);
    if (ofKind.length===0) lines.push('F: swing in facing direction');
    if (item.tool.specialization === 'mining') lines.push('Left click: dig cellar wall');
    if (item.tool.specialization === 'farming') lines.push('Left click: till / Right click: restore');
    if (ofKind.length===0) lines.push(`Swing ${item.tool.swing.arcDegrees} deg / ${item.tool.swing.rangeFixed / TILE_SIZE_FIXED} tiles`);
  }
  if (item.durability !== undefined) lines.push(`Max durability ${item.durability.max}`);
  if (item.equip?.skillNode!==undefined) {
    const id=item.equip.skillNode;
    const node=[...registry.skillTrees.values()].flatMap(tree=>tree.nodes).find(node=>node.id===id);
    lines.push(`+1 ${node?.name??sentenceCase(id)}`);
    const trained=after.skills.trained[id]??0;
    if (trained===0) lines.push('Inactive: train this skill first');
    else {
      lines.push(`${trained} trained + ${after.skills.bonuses[id]??0} gear = ${after.skills.effective[id]} effective (max ${after.skills.maximums[id]})`);
      lines.push(`On equip: ${before.skills.effective[id]} → ${after.skills.effective[id]} effective`);
    }
  }
  if (previousItem!==undefined && previousItem.id!==item.id) lines.push(`Replaces ${previousItem.displayName}`);
  return lines;
}
