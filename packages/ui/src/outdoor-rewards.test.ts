import {describe,it,expect,vi} from 'vitest';
import {OutdoorRewards,type OutdoorRewardEntry} from './outdoor-rewards.js';

const receipt:OutdoorRewardEntry={id:'camp:1:player',title:'Ash shore',experience:24,valid:true,items:[{itemKind:'basalt',label:'Basalt',quantity:2}]};
const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
function component(claim:(id:string)=>Promise<void>){return new OutdoorRewards(claim);}

describe('expedition reward collection',()=>{
  it('prevents duplicate requests and allows retry after full inventory without removing the receipt',async()=>{
    const claim=vi.fn<(id:string)=>Promise<void>>().mockRejectedValueOnce(new Error('reward_inventory_full')).mockResolvedValue(undefined);
    const ui=component(claim);ui.update([receipt]);
    ui.handleKeyDown('Enter');ui.handleKeyDown('Enter');await settle();
    expect(claim).toHaveBeenCalledTimes(1);
    ui.handleKeyDown('Enter');await settle();expect(claim).toHaveBeenCalledTimes(2);
    ui.update([receipt]);ui.handleKeyDown('Enter');await settle();expect(claim).toHaveBeenCalledTimes(2);
  });
  it('ignores a late response for an authoritative receipt that has already disappeared',async()=>{
    let reject!:(reason:Error)=>void;
    const claim=vi.fn<(id:string)=>Promise<void>>().mockImplementationOnce(()=>new Promise<void>((_,fail)=>{reject=fail;})).mockResolvedValue(undefined);
    const ui=component(claim);ui.update([receipt]);ui.handleKeyDown('Enter');await settle();
    const next={...receipt,id:'next'};ui.update([next]);ui.handleKeyDown('Enter');await settle();
    reject(new Error('reward_inventory_full'));await settle();
    ui.handleKeyDown('Enter');await settle();expect(claim.mock.calls).toEqual([[receipt.id],['next']]);
  });
  it('blocks collection inside the Delve and of malformed receipts',async()=>{
    const claim=vi.fn().mockResolvedValue(undefined),ui=component(claim);
    ui.update([receipt],true);ui.handleKeyDown('Enter');
    ui.update([{...receipt,valid:false}]);ui.handleKeyDown('Enter');await settle();
    expect(claim).not.toHaveBeenCalled();
  });
  it('handles synchronous connection failures and allows retry',async()=>{
    const claim=vi.fn().mockImplementationOnce(()=>{throw new Error('disconnected');}).mockResolvedValue(undefined),ui=component(claim);
    ui.update([receipt]);ui.handleKeyDown('Enter');await settle();ui.handleKeyDown('Enter');await settle();
    expect(claim).toHaveBeenCalledTimes(2);
  });
  it('says which reward is on its way, which is taken and what went wrong, each on its own card',async()=>{
    let finish!:()=>void;
    const claim=vi.fn<(id:string)=>Promise<void>>().mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;})).mockRejectedValue(new Error('reward_inventory_full'));
    const ui=component(claim),next={...receipt,id:'next'},states=()=>ui.model().rewards.map(({state})=>state);
    ui.update([receipt,next]);expect(states()).toEqual(['open','open']);
    ui.collect('next');expect(states()).toEqual(['waiting','pending']);ui.collect(receipt.id);await settle();expect(claim).toHaveBeenCalledTimes(1);
    finish();await settle();expect(states()).toEqual(['open','collected']);
    ui.handleKeyDown('Enter');await settle();expect(claim.mock.calls).toEqual([['next'],[receipt.id]]);
    expect(ui.model().rewards.map(({trouble})=>trouble)).toEqual(['Make space in your bags, then try again.',undefined]);
    ui.update([receipt,{...next,valid:false}],true);expect(ui.model().blocked).toBe(true);expect(states()).toEqual(['waiting','broken']);
  });
});
