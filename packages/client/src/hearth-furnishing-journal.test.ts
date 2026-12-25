import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {it,expect} from 'vitest';
import * as sim from '@orchard/sim';
const source=ts.createSourceFile('overworld-main.ts',readFileSync(new URL('./overworld-main.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const declaration=['questStageOf','questRewards','questGiver','questLogEntries'].map(name=>source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name)!.getText(source)).join('\n');
const dependencies={...sim,liveItemDefinition:()=>null,itemsWithMe:()=>new Map(),skillTrackName:(track:string)=>track,overworldUi:{openWindow:null}};
const journal=new Function(...Object.keys(dependencies),ts.transpile(declaration+';return questLogEntries;',{target:ts.ScriptTarget.ES2022}))(...Object.values(dependencies)) as (snapshot:unknown)=>Array<{objectives:Array<{complete:boolean;progress:string}>}>;
it('renders remote private furnishing counts without nearby world rows and tracks removal',()=>{
  const snapshot={content:{registry:sim.bootstrapContentRegistry()},playerStatistics:[],questRuns:[],playerCells:{carried:()=>[]},inventoryCursor:null,
    quests:[{questId:'hearth_furnish_room',state:'active',pinned:true}],
    questBaselines:sim.HEARTH_FURNISHING_CATEGORIES.map(category=>({questId:'hearth_furnish_room',objectiveId:category,value:99n,currentValue:1n}))};
  expect(journal(snapshot)[0]!.objectives.every(item=>item.complete&&item.progress==='1/1')).toBe(true);
  snapshot.questBaselines[0]!.currentValue=0n;
  expect(journal(snapshot)[0]!.objectives[0]).toMatchObject({complete:false,progress:'0/1'});
});
it('renders current equipment readiness from the private objective projection',()=>{
  const snapshot={content:{registry:sim.bootstrapContentRegistry()},playerStatistics:[],questRuns:[],playerCells:{carried:()=>[]},inventoryCursor:null,
    quests:[{questId:'hearth_prepare_expedition',state:'active',pinned:true}],
    questBaselines:['weapon','body'].map(objectiveId=>({questId:'hearth_prepare_expedition',objectiveId,value:99n,currentValue:1n}))};
  expect(journal(snapshot)[0]!.objectives.every(item=>item.complete)).toBe(true);
  snapshot.questBaselines[0]!.currentValue=0n;
  expect(journal(snapshot)[0]!.objectives[0]).toMatchObject({complete:false,progress:'0/1'});
});
it('shows the goals of the stage the quest is in',()=>{
  const real=sim.bootstrapContentRegistry(),quest=real.quests.get('quest:hearth_prepare_expedition')!,[first]=quest.stages;
  const second={...first!,id:'second',goals:[first!.goals[1]!]},quests=new Map(real.quests).set(quest.id,{...quest,stages:[first!,second]});
  const snapshot={content:{registry:{...real,quests}},playerStatistics:[],questRuns:[] as {questId:string;stage:string}[],playerCells:{carried:()=>[]},inventoryCursor:null,
    quests:[{questId:'hearth_prepare_expedition',state:'active',pinned:true}],questBaselines:[]};
  // Taken before there were stages: it is in its first.
  expect(journal(snapshot)[0]!.objectives).toHaveLength(2);
  snapshot.questRuns.push({questId:'hearth_prepare_expedition',stage:'second'});
  expect(journal(snapshot)[0]!.objectives).toHaveLength(1);
});
