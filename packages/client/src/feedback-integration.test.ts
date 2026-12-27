import { seenAt } from './resident-seats.js';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { SpokenRemarks } from './gameplay-residents.js';
import { TOWN_ALARM, winterCover, type TimingProjection } from '@orchard/sim';
import { edgeSpeechAnchor, speechBubbleHeadOffset, speechBubbleIsRecent, timingLabels, withoutTimeLeft } from '@orchard/ui';
import { soilWhisper } from './content/soil-whisper.js';
const source=readFileSync(new URL('./overworld-main.ts',import.meta.url),'utf8');
function execute(body:string,deps:Record<string,unknown>):unknown {
 const code=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 return new Function(...Object.keys(deps),code)(...Object.values(deps));
}
/** What the wearer of a watch is told of a time, and what everybody else is. */
const told=(clock:boolean)=>(timing:TimingProjection)=>clock?timing:withoutTimeLeft(timing);
function between(start:string,end:string):string {
 const a=source.indexOf(start),b=source.indexOf(end,a);if(a<0||b<a)throw Error('Production projection missing');return source.slice(a,b);
}
describe('actual feedback authority projections',()=>{
 it('keeps public/offscreen shouts, recipient-filtered newest tells and authority-expiring own thoughts distinct',()=>{
  const now=1_000_000;vi.spyOn(Date,'now').mockReturnValue(now);
  const identity=(id:string)=>({toHexString:()=>id});
  const message=(id:number,speaker:string,kind:string,body:string)=>({id,speaker:identity(speaker),kind,body,x:0,y:0});
  const tell=(id:number,sender:string,sent:number,body:string)=>({id,sender:identity(sender),kind:'whisper',body,sentAt:{microsSinceUnixEpoch:BigInt(sent)*1000n}});
  const snapshot={content:{},npcs:[],players:new Map(),worldSpeech:[message(1,'near','say','public'),message(2,'far','say','hidden say'),message(3,'far','shout','edge shout')],
   chatMessages:[tell(4,'near',now-100,'old tell'),tell(5,'near',now-50,'latest private'),tell(6,'far',now-50,'offscreen private'),tell(7,'expired',0,'expired private'),{...tell(8,'near',now,'not private'),kind:'say'}],
   identityHex:'near',clock:{authorityTick:12n},thought:{body:'private thought',expiresTick:12n}};
  const deps={snapshot,renderedPlayerAnchors:new Map([['near',{x:80,y:100}],['far',{x:900,y:100}],['expired',{x:50,y:50}]]),
   FIXED_UNITS_PER_PIXEL:256,cameraX:0,cameraY:0,anchorOffsetX:(x:number)=>x,anchorOffsetY:(y:number)=>y,worldZoom:1,uiScale:1,canvasUiWidth:320,canvasUiHeight:180,
   edgeSpeechAnchor,speechBubbleHeadOffset,speechBubbleIsRecent,localMount:()=>null,
   aside:undefined,speaker:undefined,spokenRemarks:new SpokenRemarks(),feedbackNow:0,sceneStage:{playing:false,hushes:()=>false},seenAt,network:{isGoneForMe:()=>false},
   TOWN_ALARM,watchers:[],personEnemy:()=>null,fightVoices:{observe:()=>[]}};
  const body='const feedbackSpeech=[];'+between('    const mountedRiderIds = new Set<string>();','    gameFeedback.setBounds(')+'return feedbackSpeech;';
  try{
   const result=execute(body,deps) as {id:string;text:string;kind:string}[];
   expect(result.map(x=>x.text)).toEqual(['public','edge shout','latest private','private thought']);
   // The alarm of the town bell is a line on the screen, never a bubble.
   expect((execute(body,{...deps,snapshot:{...snapshot,worldSpeech:[...snapshot.worldSpeech,{...message(10,'near',TOWN_ALARM.speech,TOWN_ALARM.words),spaceId:TOWN_ALARM.spaceId}]}}) as {text:string}[]).map(x=>x.text)).toEqual(['public','edge shout','latest private','private thought']);
   // While a scene plays, nobody else is heard. The chat window keeps what they say.
   expect((execute(body,{...deps,sceneStage:{playing:true,hushes:(own:boolean)=>!own}}) as {text:string}[]).map(x=>x.text)).toEqual(['public','private thought']);
   expect(result.map(x=>x.kind)).toEqual(['say','shout','tell','thought']);
   // What a resident says about their day is a bubble over their own head, for six seconds.
   const bob={id:7n,x:120*256,y:90*256};
   const resident=(extra:Record<string,unknown>)=>(execute(body,{...deps,spokenRemarks:new SpokenRemarks(),aside:'Back to work.',speaker:bob,...extra}) as {id:string;text:string;kind:string;x:number}[])
    .filter(x=>x.id.startsWith('aside:'));
   expect(resident({})).toEqual([expect.objectContaining({text:'Back to work.',kind:'say',x:120})]);
   const said=new SpokenRemarks();said.shown('7','Back to work.',0);
   expect(resident({spokenRemarks:said,feedbackNow:6_000})).toEqual([]);
   expect(resident({speaker:{...bob,x:900*256}})).toEqual([]);
   const talking={...message(9,'bob','say','Morning!'),speakerNpcId:7n,expiresTick:99n};
   expect(resident({snapshot:{...snapshot,npcs:Object.assign([],{get:()=>bob}),worldSpeech:[talking]}})).toEqual([]);
   // Somebody who is gone for this player says nothing to them.
   const heard=(gone:boolean)=>(execute(body,{...deps,network:{isGoneForMe:(id:bigint)=>gone&&id===7n},snapshot:{...snapshot,npcs:Object.assign([],{get:()=>gone?undefined:bob}),worldSpeech:[talking]}}) as {text:string}[]).some(x=>x.text==='Morning!');
   expect([heard(false),heard(true)]).toEqual([true,false]);
   // Who sits is drawn on the chair, and what they say hangs over it.
   const chair={seenAt:(_registry:unknown,_npcs:unknown,npc:{id:bigint})=>npc.id===7n?{x:131*256,y:84*256}:npc};
   expect(resident(chair)).toEqual([expect.objectContaining({x:131})]);
   expect((execute(body,{...deps,...chair,snapshot:{...snapshot,npcs:Object.assign([],{get:()=>bob}),worldSpeech:[talking]}}) as {text:string;x:number}[]).find(x=>x.text==='Morning!')?.x).toBe(131);
   snapshot.clock.authorityTick=13n;expect((execute(body,deps) as {text:string}[]).map(x=>x.text)).not.toContain('private thought');
  }finally{vi.restoreAllMocks();}
 });
 it('projects combat cents, target-following, elevation and authoritative animation age without changing damage',()=>{
  const body='const feedbackEntries=[];'+between('    for (const [combatIndex, combatText] of floatingCombatTexts.entries()) {','  if (!interfaceHidden) {\n    const mountedRiderIds').replace(/\n {2}}\n$/,'')+'return feedbackEntries;';
  const deps={floatingCombatTexts:[{targetKind:'npc',targetId:2n,amountCenti:1250,critical:true,x:0,y:0,startedAtMs:450}],feedbackNow:1000,
   snapshot:{npcs:new Map([[2n,{x:100*256,y:80*256}]]),combatTargets:new Map()},FIXED_UNITS_PER_PIXEL:256,
   projectionOn:(_x:number,_y:number,deck?:boolean)=>deck?40:8,cameraX:20,cameraY:10,worldZoom:2,uiScale:2};
  const inSight=vi.fn(()=>true);
  const result=execute(body,{...deps,inSight}) as Record<string,unknown>[];
  expect(inSight).toHaveBeenCalledWith(100,80);
  expect(execute(body,{...deps,inSight:()=>false})).toEqual([]);
  expect(result).toHaveLength(1);expect(result[0]).toMatchObject({amount:12.5,critical:true,progress:.5,presentation:'combat',x:80,y:20.5});
  // Over somebody on a deck at the height of the deck.
  expect(execute(body,{...deps,inSight,snapshot:{...deps.snapshot,npcs:new Map([[2n,{x:100*256,y:80*256,deck:true}]])}})).toMatchObject([{x:80,y:-11.5}]);
 });
 it('rechecks current notice identity, connection/space scope, points and masks before exactly one command',()=>{
  const ast=ts.createSourceFile('main.ts',source,ts.ScriptTarget.Latest,true);
  const names=['currentSkillNoticeId','feedbackSessionKey','feedbackNoticeAvailable','activateFeedbackNotice'];
  const functions=ast.statements.filter((n):n is ts.FunctionDeclaration=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text??'')).map(n=>n.getText(ast)).join('\n');
  const opened=vi.fn();
  const api=execute(`let skillPointNotice={track:'farming',points:1},feedbackNoticeValue=null,feedbackNoticeRevision=0;
   let available=true;const latestSnapshot={identityHex:'me',connected:true,rogueRun:null},network={sessionGeneration:1},activeSpaceDefinition={spaceId:'home'};
   const chatOverlay={isOpen:false},onlinePlayersVisible=false,characterNamePrompt={isActive:false},npcInteractionUi={active:false},tradeUi={active:false};
   const overworldUi={openWindow:null,openSkillTrack:opened};const retainedUiAvailable=()=>available;
   const dismissSkillPointNotice=()=>{skillPointNotice=null;};
   ${functions}
   return {scope:()=>({sessionKey:feedbackSessionKey(),noticeId:currentSkillNoticeId(),track:'farming',points:1}),
    activate:activateFeedbackNotice,replace:()=>{skillPointNotice={track:'farming',points:1}},reconnect:()=>network.sessionGeneration++,mask:()=>{available=false}};`,{opened}) as {scope:()=>unknown;activate:(s:unknown,open:boolean)=>void;replace:()=>void;reconnect:()=>void;mask:()=>void};
  const stale=api.scope();api.replace();api.activate(stale,true);expect(opened).not.toHaveBeenCalled();
  const oldConnection=api.scope();api.reconnect();api.activate(oldConnection,true);expect(opened).not.toHaveBeenCalled();
  const valid=api.scope();api.activate({...valid as object,points:2},true);expect(opened).not.toHaveBeenCalled();
  api.activate(valid,true);api.activate(valid,true);expect(opened).toHaveBeenCalledExactlyOnceWith('farming');
  api.replace();const masked=api.scope();api.mask();api.activate(masked,true);expect(opened).toHaveBeenCalledTimes(1);
 });
});


it.each([['running',true],['running',false],['paused',true]] as const)('passes authoritative processor %s timing to the shared hint without inventing a deadline (watch or clock: %s)',(status,timeKnown)=>{
 const timing={status,reason:status==='paused'?'no-fuel':null,confidence:'exact',remainingActiveTicks:120n,progress:.42,stage:null};
 const processor={tileX:3,tileY:4};const processorTiming=vi.fn(()=>({object:{displayName:'Furnace'},timing}));
 const body='let feedbackHint=null;'+between('  const worldHudHidden =','\n')+'\n'+between('  const hoveredDetectedOre =','  if (!interfaceHidden) {\n    for (const [combatIndex')+'return feedbackHint;';
 const deps={interfaceHidden:false,sceneStage:{hidesHud:false},worldPointer:{x:60,y:60},overworldUi:{openWindow:null},chatOverlay:{isOpen:false},
 snapshot:{content:{registry:{}},placeables:{revision:2},liveMapDocument:{revision:4}},network:{resourceRevision:2},
 resourcePerceptionForSnapshot:()=>({buriedOre:[]}),identifiedOreAtWorldPoint:()=>null,latestCameraX:0,latestCameraY:0,latestRenderedZoom:1,
 hoveredInteractionTile:null,debugEntitiesHidden:false,pointedStationId:null,timingHoverIndex:{pick:()=>processor},activeSpaceDefinition:{spaceId:'home'},cameraX:0,cameraY:0,
 worldZoom:1,uiScale:1,projectionAt:()=>16,processorTiming,authorityTick:900n,timingLabels,timeTold:told(timeKnown)};
 expect(execute(body,{...deps,inSight:()=>false})).toBeNull();
 expect(execute(body,{...deps,sceneStage:{hidesHud:true},inSight:()=>true})).toBeNull();
 expect(processorTiming).not.toHaveBeenCalled();
 const result=execute(body,{...deps,inSight:()=>true}) as {lines:string[];progress:number;x:number;y:number};
 expect(processorTiming).toHaveBeenCalledExactlyOnceWith(expect.anything(),processor,900n);
 expect(result.progress).toBe(.42);expect(result.lines).toEqual(status==='running'?timeKnown?['In progress','0:06 left']:['In progress']:['Needs fuel']);
 expect([result.x,result.y]).toEqual([56,56]);
});

it.each([[false,true],[true,true],[true,false]])('preserves crop projection and reveals soil-water detail only with soilWhisperer=%s (watch or clock: %s)',(soilWhisperer,timeKnown)=>{
 const row={id:1n,spaceId:'home',tileX:3,tileY:4,cropKind:'turnip',growthTicks:20n,growthUpdatedAtTick:700n};
 const soil={watered:true,wateredAtTick:700n},definition={displayName:'Turnip',wateringTicks:200n};
 const timing={status:'paused',reason:'dry',confidence:'exact',remainingActiveTicks:120n,progress:.42,stage:2};
 const projectTiming=vi.fn(()=>timing),cropGrowthAt=vi.fn(()=>({watered:true,wateredUntilTick:960n}));
 const body='let feedbackHint=null;'+between('  const worldHudHidden =','\n')+'\n'+between('  const hoveredDetectedOre =','  if (!interfaceHidden) {\n    for (const [combatIndex')+'return feedbackHint;';
 const deps={interfaceHidden:false,sceneStage:{hidesHud:false},worldPointer:{x:60,y:60},overworldUi:{openWindow:null},chatOverlay:{isOpen:false},
 snapshot:{content:{registry:{}},placeables:{revision:2},resources:{revision:3},crops:{size:1},soil:new Map([[1n,soil]]),liveMapDocument:{revision:4}},network:{resourceRevision:2},
 resourcePerceptionForSnapshot:()=>({buriedOre:[]}),identifiedOreAtWorldPoint:()=>null,latestCameraX:0,latestCameraY:0,latestRenderedZoom:1,
 hoveredInteractionTile:null,debugEntitiesHidden:false,pointedStationId:null,timingHoverIndex:{pick:()=>null},growthTimingHoverIndex:{pick:()=>({kind:'crop',row})},
 activeSpaceDefinition:{spaceId:'home'},cameraX:0,cameraY:0,worldZoom:1,uiScale:1,projectionAt:()=>16,authorityTick:900n,timingLabels,timeTold:told(timeKnown),timeKnown,soilWhisper,
 cropDefinitionForSnapshot:()=>definition,cropAutomaticallyWateredForSnapshot:()=>false,cropCalendarOffsetForSnapshot:()=>50n,
 cropGreenhouseProtectedForSnapshot:()=>true,winterCover,projectTiming,cropGrowthAt,personalFarmingSkills:{soilWhisperer}};
 expect(execute(body,{...deps,inSight:()=>false})).toBeNull();
 expect(projectTiming).not.toHaveBeenCalled();
 const result=execute(body,{...deps,inSight:()=>true}) as {lines:string[];progress:number};
 expect(projectTiming).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'crop',storedGrowthTicks:20n,growthUpdatedAtTick:700n,wateredAtTick:700n,calendarOffsetTicks:50n,greenhouseProtected:true}),900n);
 expect(result.progress).toBe(.42);expect(result.lines).toEqual(['Paused: needs water',soilWhisperer?timeKnown?'42% 0:03 water':'42% soil 30% wet':'Stage 3']);
 expect(cropGrowthAt).toHaveBeenCalledTimes(soilWhisperer?1:0);
});


it('gives compact skill notices space without dropping rejection messages or ordinary wide prompts',()=>{
 const ast=ts.createSourceFile('main.ts',source,ts.ScriptTarget.Latest,true);
 const fn=ast.statements.find((n):n is ts.FunctionDeclaration=>ts.isFunctionDeclaration(n)&&n.name?.text==='feedbackHudProjection')!;
 const prompt={text:'[E] Use'},toast={text:'Full inventory'};
 const run=(height:number,notice:object|null,available:boolean)=>execute(fn.getText(ast)+'return feedbackHudProjection(10,height);',{
  height,skillPointNotice:notice,feedbackNoticeAvailable:()=>available,overworldUi:{feedbackHud:()=>({prompt,toast,tooltip:null})},
 }) as {prompt:unknown;toast:unknown};
 expect(run(60,{},true)).toEqual({prompt:null,toast,tooltip:null});
 expect(run(180,{},true).prompt).toBe(prompt);expect(run(60,null,true).prompt).toBe(prompt);expect(run(60,{},false).prompt).toBe(prompt);
});

it.each([90n,150n,250n])('keeps fishing cast authority at tick%s through camera and UI scaling',tick=>{
 const body='let feedbackFishing=null;'+between('  const worldHudHidden =','\n')+'\n'+between('  if (!worldHudHidden && snapshot.fishingCast !== null','  if (!worldHudHidden) for (const marker')+'return feedbackFishing;';
 const deps={interfaceHidden:false,sceneStage:{hidesHud:false},snapshot:{fishingCast:{startedTick:100n},identityHex:'me'},renderedPlayerAnchors:new Map([['me',{x:100,y:100}]]),
 renderAuthorityTick:tick,fishingBiteTicks:()=>100n,cameraX:20,cameraY:10,worldZoom:2,uiScale:2};
 expect(execute(body,deps)).toEqual({id:'me',progress:tick===90n?0:tick===150n?.5:1,x:80,y:56});
 expect(execute(body,{...deps,sceneStage:{hidesHud:true}})).toBeNull();
});
