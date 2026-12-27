import {EQUIPMENT_SLOTS,bootstrapContentRegistry,runtimePlayerAppearanceCatalog} from '@orchard/sim';
import {expect,it,vi} from 'vitest';
import {UiRoot} from '../runtime/root.js';
import {uiCharacter} from './character.js';
import type {CharacterScreenModel} from '../../character-screen.js';
const model:CharacterScreenModel={appearanceCatalog:runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!,playerId:'mara',displayName:'Mara',appearance:{hairKind:'mop',shirtKind:'farmer_green',pantsKind:'farmer_white_brown',shoesKind:'brown',hairColour:'brown',skin:'light',eyes:'natural',beard:'none'},baseAttributes:{str:10,dex:10,con:10,int:10,wis:10,cha:10},resolvedAttributes:{str:12,dex:10,con:10,int:10,wis:10,cha:10},health:8000,maxHealth:10000,mana:5000,maxMana:10000,vigour:9000,maxVigour:10000,tracks:[],effects:[{kind:'rested',name:'Rested',seconds:372},{kind:'chilled',name:'Chilled',seconds:20,harmful:true}],equipment:[{slot:2,itemKind:'watch',quantity:1}]};
it('displays all equipment, leaves looks to their own page and exposes navigation',()=>{
 const root=new UiRoot({scale:1});root.resize(640,600);const navigate=vi.fn(),openSkills=vi.fn();const frame=uiCharacter({model,onNavigate:navigate,onOpenSkills:openSkills});root.mount(frame);root.arrange();
 const nodes=()=>root.entries().map(e=>e.element);
 expect(nodes().filter(n=>n.kind==='tab').map(n=>n.id)).toEqual(['book.tab.character','book.tab.look','book.tab.skills','book.tab.quests','book.tab.statistics','book.tab.standing']);
 expect(nodes().filter(n=>n.kind==='slot')).toHaveLength(EQUIPMENT_SLOTS.length);expect(nodes().some(n=>n.label==='Strength 12: 10 base, +2 from equipment')).toBe(true);
 expect(nodes().some(n=>n.label.startsWith('Next '))).toBe(false);const turn=nodes().find(n=>n.id==='character.turn.right')!;root.focus.set(turn,'keyboard');
 frame.updateCharacter({...model,health:9000});root.arrange();expect(root.focus.current).toBe(turn);
 // Every profession leads to its own tree, and tells what is to spend there.
 const farming=()=>nodes().find(n=>n.id==='character.profession.farming')!;expect(farming().label).toBe('Farming, level 0');
 root.focus.set(farming(),'keyboard');root.key({key:'Enter'});expect(openSkills).toHaveBeenCalledExactlyOnceWith('farming');
 frame.updateCharacter({...model,tracks:[{track:'farming',experience:1200n,spentPoints:2,bonusPoints:0},{track:'combat',experience:200n,spentPoints:0,bonusPoints:0}]});root.arrange();
 expect(farming().label).toMatch(/^Farming, level \d+, \d+ points? to spend$/);
 expect(nodes().find(n=>n.id==='character.effect.rested')!.label).toBe('Rested, 7 min');expect(nodes().find(n=>n.id==='character.effect.chilled')!.label).toMatch(/^Chilled, 20 s/);
 const looks=nodes().find(n=>n.id==='character.looks')!;root.focus.set(looks,'keyboard');root.key({key:'Enter'});expect(navigate).toHaveBeenCalledWith('look');
 const stats=nodes().find(n=>n.id==='book.tab.statistics')!;root.focus.set(stats,'keyboard');root.key({key:'Enter'});expect(navigate).toHaveBeenCalledWith('statistics');root.dispose();
});

it('renders live authored progression instead of a fixed level fifty cap',async()=>{
 const {BOOTSTRAP_PROGRESSION}=await import('@orchard/sim');
 const root=new UiRoot({scale:1});root.resize(640,600);
 const frame=uiCharacter({model:{...model,progression:{...BOOTSTRAP_PROGRESSION,levelCap:3,xpCurve:{scale:10,exponent:1}},tracks:[{track:'farming',experience:30n}]}});
 root.mount(frame);root.arrange();
 expect(root.entries().some(entry=>entry.element.label==='Farming, level 3, full')).toBe(true);
 root.dispose();
});

it.each([[390, 780], [360, 640], [844, 390]])('keeps every equipment slot on the page on a %i x %i screen, also after turning it', async (width, height) => {
  const { uiGameBookPage } = await import('./character-book.js');
  const root = new UiRoot({ scale: 1 }); root.resize(width, height);
  const frame = uiCharacter({ model, page: uiGameBookPage(width, height) }); root.mount(frame);
  const check = () => {
    root.arrange();
    const page = uiGameBookPage(root.viewport.width, root.viewport.height), nodes = root.entries().map(entry => entry.element), first = nodes.find(node => node.kind === 'slot')!.rect, leaf = { x: first.x - 6, width: page.width };
    const slots = nodes.filter(node => node.kind === 'slot').map(node => node.rect);
    expect(slots).toHaveLength(EQUIPMENT_SLOTS.length);
    for (const slot of slots) {
      expect(slot.x).toBeGreaterThanOrEqual(leaf.x);
      expect(slot.x + slot.width).toBeLessThanOrEqual(leaf.x + leaf.width + 6);
    }
    const overlaps = slots.some((a, i) => slots.some((b, j) => j > i && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
    expect(overlaps).toBe(false);
  };
  check();
  root.resize(height, width); frame.setPage(uiGameBookPage(height, width)); check();
  root.resize(width, height); frame.setPage(uiGameBookPage(width, height)); check();
  root.dispose();
});
