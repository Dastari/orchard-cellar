vi.mock('spacetimedb/server',()=>import('spacetimedb'));
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {it,expect,vi} from 'vitest';
import * as sim from '@orchard/sim';
import {runtimeQuestGraph} from '@orchard/sim/quest-engine';
import {turnInQuest,type QuestServices} from './quest-runs.js';
import {QuestWorld} from './quest-runs.fixture.js';
import {PLAYER_CELL_HELPER_NAMES,currentContainerLayout,legacySlotCellTable,playerCellDependencies,type LegacySlotRow} from './player-cells.fixture.js';
const source=ts.createSourceFile('index.ts',readFileSync(new URL('./index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const fn=(name:string)=>source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name)!.getText(source);
it('actual private view reads only caller equipment and reflects breakage away from any home',()=>{
  const registry=sim.bootstrapContentRegistry(),owner={toHexString:()=> 'owner'},other={toHexString:()=> 'other'};
  const inventory=new Map<number,LegacySlotRow>([[33,{slot:33,itemKind:'hearth_common_sword',quantity:1,durability:250}],[39,{slot:39,itemKind:'hearth_common_body',quantity:1,durability:0}]]);
  const cells=legacySlotCellTable(inventory,owner);
  const lookup=vi.fn(cells.by_identity.filter);cells.by_identity.filter=lookup;
  const ctx={sender:owner,db:{player_container_cell:cells,player_survival:{identity:{find:()=>({debugBackpackSlots:0})}},player_skill_node:{by_identity:{filter:()=>[]}},player_quest_baseline:{by_identity:{filter:(identity:typeof owner)=>identity===owner?
    ['weapon','body'].map(objectiveId=>({id:objectiveId,questId:'hearth_prepare_expedition',objectiveId,value:0n})):[]}}}};
  const declaration=source.statements.find(node=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(d=>d.name.getText(source)==='ownPlayerQuestBaselines')) as ts.VariableStatement;
  const call=declaration.declarationList.declarations[0]!.initializer as ts.CallExpression;
  const dependencies={...sim,...playerCellDependencies,runtimeQuestGraph,contentRegistry:()=>registry,residenceFurnishingFor:()=>{throw new Error('unexpected home scan');},DEFAULT_BACKPACK_CAPACITY:sim.BASE_BACKPACK_CAPACITY};
  // Readiness reads carried cells as the bow does (BUG-068): the same capacity helpers run here.
  const helpers=['inventoryContainerCapacity','accessibleInventoryContainerCapacity','equippedInventoryCapacity','deepPocketsRank','playerSkillRanks','carriedInventoryFor','cellsInReach','goodsInPouches','expeditionPreparationFor'];
  const code=ts.transpile(helpers.map(fn).join(';\n')+';return '+call.arguments[2]!.getText(source)+';',{target:ts.ScriptTarget.ES2022});
  const view=new Function(...Object.keys(dependencies),code)(...Object.values(dependencies)) as (ctx:unknown)=>Array<{currentValue?:bigint}>;
  expect(view(ctx).map(row=>row.currentValue)).toEqual([1n,1n]);expect(lookup).toHaveBeenCalledExactlyOnceWith(owner);
  inventory.get(33)!.durability=0;expect(view(ctx).map(row=>row.currentValue)).toEqual([0n,1n]);
  expect(view({...ctx,sender:other})).toEqual([]);
});
it('actual delivery consumes exactly two basalt, including cursor custody, and cannot pay twice',()=>{
  const registry=sim.bootstrapContentRegistry(),id='hearth_return_basalt',w=new QuestWorld(registry),{rewards}=sim.runtimeQuestDefinition(registry,id)!;
  // Taken and met before the server kept stages: only the old row is there.
  w.db['player_quest']!.insert({id:JSON.stringify(['me',id]),identity:w.me,questId:id,state:'complete',acceptedTick:1n,completedTick:2n,turnedInTick:undefined,pinned:true});
  const inventory=new Map<number,LegacySlotRow>([[0,{slot:0,itemKind:'basalt',quantity:1,durability:0,lit:true}],[1,{slot:1,itemKind:'stone',quantity:4,durability:0,lit:true}]]);
  let cursor:{itemKind:string;quantity:number}|null={itemKind:'basalt',quantity:2};
  const db={inventory_overflow_retry:{identity:{find:()=>null}},player_container_cell:legacySlotCellTable(inventory,w.me),inventory_migration:currentContainerLayout(w.me),
    inventory_cursor:{identity:{find:()=>cursor,delete:()=>{cursor=null;},update:(next:NonNullable<typeof cursor>)=>{cursor=next;}}}};
  const dependencies={...sim,...playerCellDependencies,SenderError:Error,contentRegistry:()=>registry,goodsInPouches:()=>[],takeFromPouches:vi.fn(),updateEquippedForIdentity:vi.fn()};
  // The single-cell write stores the cell through the actual helper, without the loadout side effects.
  const stubWrite='function writeInventorySlot(ctx,row){putInventoryCell(ctx,row);}';
  const code=ts.transpile(['removePlayerCarriedItem',...PLAYER_CELL_HELPER_NAMES].map(fn).join('\n')+'\n'+stubWrite+';return removePlayerCarriedItem;',{target:ts.ScriptTarget.ES2022});
  const remove=new Function(...Object.keys(dependencies),code)(...Object.values(dependencies)) as (ctx:unknown,itemKind:string,count:number,identity:unknown)=>void;
  const services:QuestServices={...w.services,take:(_ctx,identity,itemKind,count)=>remove({db},itemKind,count,identity),
    counts:()=>({itemCount:kind=>[...inventory.values()].filter(row=>row.itemKind===kind).reduce((sum,row)=>sum+row.quantity,0)+(cursor?.itemKind===kind?cursor.quantity:0)})};
  turnInQuest(w.ctx,services,id,100n);expect(w.quest(id)).toMatchObject({state:'turned_in',completedTick:2n,turnedInTick:100n});expect(w.bronze).toBe(rewards.bronze);
  expect(inventory.get(0)).toMatchObject({itemKind:'empty',quantity:0});expect(inventory.get(1)).toMatchObject({itemKind:'stone',quantity:4});expect(cursor).toEqual({itemKind:'basalt',quantity:1});
  expect(()=>turnInQuest(w.ctx,services,id,101n)).toThrow('quest_objectives_incomplete');expect(w.bronze).toBe(rewards.bronze);expect(cursor?.quantity).toBe(1);
});
