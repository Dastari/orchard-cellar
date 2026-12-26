import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { courseNote, equipmentDescriptionLines, equipmentModifierLabel } from './equipment-description.js';
import type { Modifier } from '@orchard/sim';
import { EQUIPMENT_SLOTS } from '@orchard/sim/inventory-layout';
const registry=bootstrapContentRegistry();
describe('equipment inspection',()=>{
  it('previews exact weapon power and effective ranks without mutating custody or training',()=>{
    const inventory=[{container:'equipment' as const,index:3,itemKind:'hearth_rare_sword',quantity:1,durability:125},
      {container:'equipment' as const,index:6,itemKind:'hearth_legendary_hands',quantity:1}];
    const ranks={blade_training:5};
    const before=JSON.stringify({inventory,ranks});
    const lines=equipmentDescriptionLines(registry,'hearth_legendary_sword',inventory,0,ranks,['blade_training'])!;
    expect(lines).toContain('Base damage 24 (current 20.5)');
    expect(lines).toContain('+10% melee power');
    expect(lines).toContain('5 trained + 2 gear = 7 effective (max 7)');
    expect(lines).toContain('Bonuses apply when equipped and selected');
    expect(JSON.stringify({inventory,ranks})).toBe(before);
  });
  it('says how each kind of weapon fights, and with which keys', () => {
    expect(equipmentDescriptionLines(registry,'halberd',[],0,{})).toEqual(expect.arrayContaining(['Halberd / two hands', expect.stringMatching(/^Reaches [2-4](\.\d)? tiles, a blow every \d\.\d s$/), expect.stringMatching(/^Y: .+, with Weapon Arts$/)]));
    expect(equipmentDescriptionLines(registry,'halberd',[],0,{})).not.toContain('F: swing in facing direction');
    expect(equipmentDescriptionLines(registry,'long_ash_bow',[],0,{})).toEqual(expect.arrayContaining(['Long Bow / two hands', expect.stringMatching(/^Shoots \d+ tiles, full draw/)]));
    expect(equipmentDescriptionLines(registry,'oak_buckler',[],0,{})).toEqual(expect.arrayContaining(['Buckler', expect.stringMatching(/^Covers \d+°$/), expect.stringMatching(/^F while blocking: /)]));
  });
  it('says what a bow and a sling shoot',()=>{
    expect(equipmentDescriptionLines(registry,'bow',[],0,{})).toContain('Shoots arrows from your bags');
    expect(equipmentDescriptionLines(registry,'sling',[],0,{})).toContain('Shoots pebbles from your bags');
    expect(equipmentDescriptionLines(registry,'knife_belt',[],0,{})).toContain('Throws knives from your bags');
  });
  it('explains untrained skills and uses honest shared appearance wording',()=>{
    const lines=equipmentDescriptionLines(registry,'hearth_legendary_body',[],0,{})!;
    expect(lines).toContain('Inactive: train this skill first');
    expect(lines).toContain('+0.52 armor');
    expect(equipmentDescriptionLines(registry,'wood',[],0,{})).toBeNull();
  });
  it('renders each Gear-D3 stat in its own unit and keeps existing lines unchanged',()=>{
    const line=(target:Modifier['target'],value:number,layer:Modifier['layer']='flat')=>
      equipmentModifierLabel({id:'test',target,value,layer,source:'equipment'});
    expect(line('int',3)).toBe('+3 intelligence');
    expect(line('str',8)).toBe('+8 strength');
    expect(line('cha',1)).toBe('+1 charisma');
    expect(line('manaRegen',120)).toBe('+1.2 mana / sec');
    expect(line('healthRegen',150)).toBe('+1.5 health / sec');
    expect(line('vigourRegen',5)).toBe('+0.05 vigour / sec');
    expect(line('maxHealth',12000)).toBe('+120 health');
    expect(line('maxMana',1200,'pctAdd')).toBe('+12% max mana');
    expect(line('maxHealth',1500,'pctAdd')).toBe('+15% max health');
    expect(line('attackPower',1000,'pctAdd')).toBe('+10% melee power');
    expect(line('swingSpeed',-1500,'pctAdd')).toBe('-15% attack interval');
    expect(line('criticalChance',300)).toBe('+3 points critical chance');
    expect(line('armor',52)).toBe('+0.52 armor');
    expect(line('armorPct',400)).toBe('+4% damage reduction');
    expect(line('coldResist',900)).toBe('+9% cold resistance');
  });
  it('says how many pieces of a set would be worn, and which bonuses then count',()=>{
    const worn=[{container:'equipment',index:EQUIPMENT_SLOTS.find(slot=>slot.id==='feet')!.index,itemKind:'snow_boots',quantity:1}];
    const lines=equipmentDescriptionLines(registry,'fur_hood',worn as never,0,{})!;
    expect(lines).toContain('Winterhide: 2 of 6 worn');
    expect(lines).toContain('✓ With 2: +8% cold resistance');
    expect(lines).toContain('With 4: +40 health');
    expect(equipmentDescriptionLines(registry,'fur_boots',worn as never,0,{})!.join()).not.toContain('worn');
  });
  it('renders every authored equipment modifier exactly as the previous centi formatter did',()=>{
    const legacy=(mod:Modifier)=>{
      const unit=mod.target==='criticalChance' ? ' points' : mod.layer==='pctAdd' || mod.target==='armorPct' ? '%' : '';
      return `${mod.value>=0?'+':''}${Number((mod.value/100).toFixed(2))}${unit} ${mod.target}`;
    };
    // Attributes are whole points, and resistances are percent; the old formatter knew neither.
    const mods=[...registry.items.values()].flatMap(item=>item.modifiers??[]).filter(({target})=>!['str','dex','con','int','wis','cha','coldResist','heatResist','poisonResist'].includes(target));
    expect(mods.length).toBeGreaterThan(0);
    for (const mod of mods) {
      expect(equipmentModifierLabel(mod).split(' ')[0]).toBe(legacy(mod).split(' ')[0]);
    }
  });
});

it('names the other wines and shows only the two leading benefits in the bag', () => {
  const note = courseNote(registry, 'select_grape_wine', '4|1|Maker|cherry_wine|apple_wine');
  expect(note).toContain('Blended with Cherry Wine and Apple Wine');
  expect(note).toContain('+14% max mana');
  expect(note).toContain('+7.7% melee power');
  expect(note).not.toContain('running speed');
  expect(note).toContain('One drink at a time');
  expect(courseNote(registry, 'select_white_grape_wine', '4|1|Maker|golden_grape_wine|grape_wine')).toContain('+21% vigour regeneration');
});
