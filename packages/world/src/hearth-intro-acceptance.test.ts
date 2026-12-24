vi.mock('spacetimedb/server',()=>import('spacetimedb'));
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,it,expect,vi} from 'vitest';
import * as sim from '@orchard/sim';
import {isQuestOwnNpcId,readQuestTalkNode,runtimeQuestGraph} from '@orchard/sim/quest-engine';
import {acceptQuest,creditQuestSpeaker,questRefusal,questRowId} from './quest-runs.js';
import {QuestWorld} from './quest-runs.fixture.js';
const source=ts.createSourceFile('index.ts',readFileSync(new URL('./index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const registry=sim.bootstrapContentRegistry(),QUEST='hearth_willowharbour_arrival';
const declaration=(name:string)=>source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name)!.getText(source);
function fixture(){
  const w=new QuestWorld(registry),pip=BigInt(registry.npcs.get('npc:willow_harbour_guide')!.runtimeId);
  w.stand(0,207.5*sim.TILE_SIZE_FIXED,397.5*sim.TILE_SIZE_FIXED);
  w.count('quest_npc_talks',pip.toString(),5n);
  return {w,pip,accept:()=>acceptQuest(w.ctx,w.services,QUEST,w.tick),credit:(npc=pip,tick=w.tick)=>creditQuestSpeaker(w.ctx,w.services,QUEST,npc,tick),
    state:()=>w.quest(QUEST)?.['state'],reached:()=>w.statistics.get(`quest_locations_reached:${QUEST}:reach_harbour`),talks:()=>w.statistics.get(`quest_npc_talks:${pip}`)};
}
describe('admitted NPC quest acceptance',()=>{
  it('credits current Pip conversation and current harbour position without replaying lifetime talks',()=>{
    const f=fixture();f.accept();expect(f.state()).toBe('active');f.credit();expect(f.state()).toBe('complete');
    expect(f.talks()).toBe(5n);expect(f.reached()).toBe(1n);
    const before=f.w.db['player_quest_baseline']!.list();f.credit();expect(f.w.db['player_quest_baseline']!.list()).toEqual(before);
    expect(f.reached()).toBe(1n);
  });
  it('does not credit Pip history when acceptance happens at Fin on Orchard',()=>{
    const f=fixture();f.w.stand(0,409*sim.TILE_SIZE_FIXED,317*sim.TILE_SIZE_FIXED);
    f.accept();f.credit(7n);expect(f.state()).toBe('active');expect(f.reached()).toBeUndefined();
  });
  it('does not alter an earlier or finished acceptance',()=>{
    const f=fixture();f.accept();const taken=JSON.stringify(f.w.seen(),(_key,value:unknown)=>typeof value==='bigint'?String(value):value);
    f.credit(f.pip,101n);expect(JSON.stringify(f.w.seen(),(_key,value:unknown)=>typeof value==='bigint'?String(value):value)).toBe(taken);
    const old=f.w.quest(QUEST)!;f.w.db['player_quest']!.id.update({...old,state:'turned_in',completedTick:100n,turnedInTick:100n});
    f.credit();expect(f.state()).toBe('turned_in');expect(f.reached()).toBeUndefined();
  });
});

function dialogueFixture(){
  const f=fixture(),active={npcId:f.pip,dialogueId:'willow_harbour_guide',nodeId:'hearth_arrival_request'};
  const effect=vi.fn(()=>f.accept()),credit=vi.fn(creditQuestSpeaker),update=vi.fn((row:typeof active)=>Object.assign(active,row));
  const ctx=Object.assign(f.w.ctx,{senderAuth:{jwt:null}});
  Object.assign(ctx.db,{membership:{identity:{find:()=>null}},world_clock:{id:{find:()=>({authorityTick:f.w.tick})}},active_dialogue:{identity:{find:()=>active,update,delete:vi.fn()}}});
  const admission=vi.fn(()=>({active,seen:{gone:false}})),rememberInteraction=vi.fn();
  const dependencies={...sim,contentRegistry:()=>registry,readQuestTalkNode,runtimeQuestGraph,isQuestOwnNpcId,questRefusal,questRowId,questServices:f.w.services,refreshPlayerQuests:()=>undefined,
    recordPlayerStatistic:f.w.services.record,SenderError:Error,requireAuthorizedSender:vi.fn(),
    rememberInteraction,cropCalendarTick:()=>99n,activeMerchantSession:admission,raiseDialogueChoiceEvent:effect,creditQuestSpeaker:credit,questPersonSeen:()=>({gone:false})};
  const statement=source.statements.find(node=>ts.isVariableStatement(node)&&
    node.declarationList.declarations.some(item=>item.name.getText(source)==='chooseDialogueOption')) as ts.VariableStatement;
  const initializer=statement.declarationList.declarations[0]!.initializer as ts.CallExpression;
  const callback=initializer.arguments[1]!.getText(source);
  const code=ts.transpile(declaration('questRequirementMatches')+';return ('+callback+');',{target:ts.ScriptTarget.ES2022});
  const choose=new Function(...Object.keys(dependencies),code)(...Object.values(dependencies)) as (ctx:unknown,args:{choiceId:string})=>void;
  return {...f,active,effect,credit,update,admission,rememberInteraction,choose:(choiceId:string)=>choose(ctx,{choiceId})};
}
describe('actual chooseDialogueOption acceptance caller with database and lifecycle boundaries faked',()=>{
  it('applies the admitted Accept effect before crediting the current conversation and location',()=>{
    const f=dialogueFixture();f.choose('accept');
    expect(f.rememberInteraction).toHaveBeenCalledExactlyOnceWith(expect.anything(),99n,expect.objectContaining({
      kind:'dialogue_choice',npcId:f.pip,nodeId:'hearth_arrival_request',choiceId:'accept',questAction:'accept',
    }));
    expect(f.update).toHaveBeenCalledWith(expect.objectContaining({socialGreeting:''}));
    expect(f.state()).toBe('complete');expect(f.active.nodeId).toBe('hearth_arrival_accepted');
    expect(f.effect).toHaveBeenCalledOnce();expect(f.credit).toHaveBeenCalledOnce();
    expect(f.effect.mock.invocationCallOrder[0]!).toBeLessThan(f.credit.mock.invocationCallOrder[0]!);
    expect(f.credit.mock.invocationCallOrder[0]!).toBeLessThan(f.update.mock.invocationCallOrder[0]!);
    expect(f.talks()).toBe(5n);
    f.active.nodeId='hearth_arrival_request';
    expect(()=>f.choose('accept')).toThrow('dialogue_choice_unavailable');
    expect(f.credit).toHaveBeenCalledOnce();
  });
  it('rejects forged and unavailable choices before lifecycle effects or acceptance credit',()=>{
    const f=dialogueFixture();expect(()=>f.choose('forged_accept')).toThrow('dialogue_choice_not_found');
    f.w.db['player_quest']!.insert({id:JSON.stringify(['me',QUEST]),identity:f.w.me,questId:QUEST,state:'turned_in',acceptedTick:1n,completedTick:1n,turnedInTick:1n,pinned:false});
    expect(()=>f.choose('accept')).toThrow('dialogue_choice_unavailable');
    expect(f.rememberInteraction).not.toHaveBeenCalled();
    expect(f.effect).not.toHaveBeenCalled();expect(f.credit).not.toHaveBeenCalled();expect(f.update).not.toHaveBeenCalled();
  });
  it('cannot grant acceptance credit when live NPC admission fails',()=>{
    const f=dialogueFixture();f.admission.mockImplementation(()=>{throw new Error('merchant_out_of_range');});
    expect(()=>f.choose('accept')).toThrow('merchant_out_of_range');
    expect(f.effect).not.toHaveBeenCalled();expect(f.credit).not.toHaveBeenCalled();
  });
});
