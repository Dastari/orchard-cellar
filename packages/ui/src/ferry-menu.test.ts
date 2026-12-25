import {describe,it,expect,vi} from 'vitest';
import {bootstrapContentRegistry,type SpaceContentDefinition} from '@orchard/sim';
import {FerryMenu} from './ferry-menu.js';
const settle=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
const registry=bootstrapContentRegistry();
describe('ferry destination menu',()=>{
  it('departs only after an explicit destination and suppresses duplicate pending requests',async()=>{
    let finish!:()=>void;
    const travel=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;})),arrived=vi.fn();
    const menu=new FerryMenu(travel,arrived,()=>registry);menu.open('orchard');
    expect(travel).not.toHaveBeenCalled();expect(menu.key('Enter')).toBe(false);
    menu.key('Digit2');menu.key('Digit1');await settle();expect(travel.mock.calls).toEqual([['orchard','cinderwake']]);
    finish();await settle();expect(arrived).toHaveBeenCalledOnce();
  });
  it('offers a homeward touch target and retains the menu after a failed departure',async()=>{
    const travel=vi.fn().mockRejectedValueOnce(new Error('ferry_landing_blocked')).mockResolvedValue(undefined),arrived=vi.fn();
    const menu=new FerryMenu(travel,arrived,()=>registry);menu.open('cinderwake');
    menu.depart(0);expect(menu.model().pending).toBe(true);await settle();
    expect(travel).toHaveBeenCalledWith('cinderwake','orchard');expect(arrived).not.toHaveBeenCalled();
    expect(menu.model()).toMatchObject({pending:false,error:'The other dock is blocked. Try again.'});
    menu.depart(0);await settle();expect(arrived).toHaveBeenCalledOnce();
  });
  it('uses renamed authored destination ids and fails closed for retired live content',async()=>{
    const provider=[...registry.spaces.values()].find(({ferry})=>ferry!==undefined)!;
    const renamed:SpaceContentDefinition={...provider,id:'space:renamed_ferry_ui',ferry:provider.ferry!.map(([
      ,name,thresholdX,thresholdY,arrivalX,arrivalY,availabilityRegion,flags,
    ],index)=>[`route_${index}`,name,thresholdX,thresholdY,arrivalX,arrivalY,availabilityRegion,flags] as const)};
    const spaces=new Map(registry.spaces);spaces.delete(provider.id);spaces.set(renamed.id,renamed);
    const travel=vi.fn().mockResolvedValue(undefined),arrived=vi.fn();
    const menu=new FerryMenu(travel,arrived,()=>({spaces}));menu.open('route_0');
    expect(menu.key('Digit2')).toBe(true);await settle();
    expect(travel).toHaveBeenCalledWith('route_0','route_2');

    const retiredSpaces=new Map(registry.spaces);retiredSpaces.set(provider.id,{...provider,retired:true});
    const unavailable=new FerryMenu(travel,arrived,()=>({spaces:retiredSpaces}));
    unavailable.open('orchard');expect(unavailable.key('Digit1')).toBe(false);expect(unavailable.model()).toMatchObject({from:'',shores:[]});await settle();
    expect(travel).toHaveBeenCalledTimes(1);
  });
});
