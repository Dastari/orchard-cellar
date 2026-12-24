import {EQUIPMENT_SLOTS,bootstrapContentRegistry,runtimePlayerAppearanceCatalog} from '@orchard/sim';
import {expect,it,vi} from 'vitest';
import {UiRoot} from '../runtime/root.js';
import {uiCharacter} from './character.js';
import type {CharacterScreenModel} from '../../character-screen.js';
const model:CharacterScreenModel={appearanceCatalog:runtimePlayerAppearanceCatalog(bootstrapContentRegistry())!,playerId:'mara',displayName:'Mara',appearance:{hairKind:'mop',shirtKind:'farmer_green',pantsKind:'farmer_white_brown',shoesKind:'brown',hairColour:'brown',skin:'light',eyes:'natural',beard:'none'},baseAttributes:{str:10,dex:10,con:10,int:10,wis:10,cha:10},resolvedAttributes:{str:12,dex:10,con:10,int:10,wis:10,cha:10},health:8000,maxHealth:10000,mana:5000,maxMana:10000,vigour:9000,maxVigour:10000,tracks:[],effects:['Rested'],equipment:[{slot:2,itemKind:'watch',quantity:1}]};
it('keeps appearance preview across authority updates, displays all equipment and exposes navigation',()=>{
 const root=new UiRoot({scale:1});root.resize(640,600);const change=vi.fn(),navigate=vi.fn(),openSkills=vi.fn();const frame=uiCharacter({model,onAppearance:change,onNavigate:navigate,onOpenSkills:openSkills});root.mount(frame);root.arrange();
 const nodes=()=>root.entries().map(e=>e.element);
 expect(nodes().filter(n=>n.kind==='tab').map(n=>n.id)).toEqual(['book.tab.character','book.tab.quests','book.tab.statistics']);
 expect(nodes().some(n=>n.id==='book.tab.skills')).toBe(false);
 expect(nodes().filter(n=>n.kind==='slot')).toHaveLength(EQUIPMENT_SLOTS.length);expect(nodes().some(n=>n.label==='Strength 10 base, +2 from equipment')).toBe(true);
 const next=nodes().find(n=>n.label==='Next Hair')!;expect(next).toBeDefined();root.focus.set(next,'keyboard');root.key({key:'Enter'});expect(change).toHaveBeenCalledWith({...model.appearance,hairKind:'quiff'});
 frame.updateCharacter({...model,health:9000});root.arrange();expect(nodes().some(n=>n.label==='Quiff')).toBe(true);expect(root.focus.current).toBe(next);
 expect(['Hair','Hair colour','Skin','Eyes','Beard','Chest','Legs','Boots'].every(name=>nodes().some(n=>n.label===`Next ${name}`))).toBe(true);
 const skills=nodes().find(n=>n.id==='character.skills')!;expect(skills.kind).toBe('button');expect(skills.parent?.id).toBe('character.professions.header');
 expect(nodes().some(n=>n.id==='character.skills.points')).toBe(false);
 root.focus.set(skills,'keyboard');root.key({key:'Enter'});expect(openSkills).toHaveBeenCalledOnce();
 frame.updateCharacter({...model,tracks:[{track:'farming',experience:1200n,spentPoints:2,bonusPoints:0},{track:'combat',experience:200n,spentPoints:0,bonusPoints:0}]});root.arrange();
 const mark=nodes().find(n=>n.id==='character.skills.points')!;expect(mark).toBeDefined();expect(mark.props['points']).toBe(3);
 const stats=nodes().find(n=>n.id==='book.tab.statistics')!;root.focus.set(stats,'keyboard');root.key({key:'Enter'});expect(navigate).toHaveBeenCalledWith('statistics');root.dispose();
});

it('renders live authored progression instead of a fixed level fifty cap',async()=>{
 const {BOOTSTRAP_PROGRESSION}=await import('@orchard/sim');
 const root=new UiRoot({scale:1});root.resize(640,600);
 const frame=uiCharacter({model:{...model,progression:{...BOOTSTRAP_PROGRESSION,levelCap:3,xpCurve:{scale:10,exponent:1}},tracks:[{track:'farming',experience:30n}]},onAppearance:vi.fn()});
 root.mount(frame);root.arrange();
 expect(root.entries().some(entry=>entry.element.label==='Farming Lv 3 Max')).toBe(true);
 root.dispose();
});

it.each([[390, 780], [360, 640], [844, 390]])('keeps every equipment slot on the page on a %i x %i screen, also after turning it', async (width, height) => {
  const { uiGameBookPage } = await import('./character-book.js');
  const root = new UiRoot({ scale: 1 }); root.resize(width, height);
  const frame = uiCharacter({ model, onAppearance: vi.fn(), page: uiGameBookPage(width, height) }); root.mount(frame);
  const check = () => {
    root.arrange();
    const nodes = root.entries().map(entry => entry.element), leaf = nodes.find(node => node.id === 'character.figure')!.rect;
    const slots = nodes.filter(node => node.kind === 'slot').map(node => node.rect);
    expect(slots).toHaveLength(EQUIPMENT_SLOTS.length);
    for (const slot of slots) {
      expect(slot.x).toBeGreaterThanOrEqual(leaf.x);
      expect(slot.x + slot.width).toBeLessThanOrEqual(leaf.x + leaf.width - 14);
    }
    const overlaps = slots.some((a, i) => slots.some((b, j) => j > i && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
    expect(overlaps).toBe(false);
  };
  check();
  root.resize(height, width); frame.setPage(uiGameBookPage(height, width)); check();
  root.resize(width, height); frame.setPage(uiGameBookPage(width, height)); check();
  root.dispose();
});
