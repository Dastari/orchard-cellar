import {planLiveMapEntityStates} from './live-map-entity-state.js';
import {publicationMapHead} from './live-map-chunk-history.js';
import {keepUnspecifiedPolicy,publicationHeadReader} from './live-map-publication.js';
import {WorkAhead} from './work-ahead.js';
import {planLiveMapResourceMoves} from './live-map-resource-placement.js';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,expect,it} from 'vitest';
import * as sim from '@orchard/sim';
const source=ts.createSourceFile('index.ts',readFileSync(new URL('./index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
const fns=['liveMapHeadReader','commitLiveMapSnapshot'].map(name=>source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name));
if(fns.includes(undefined))throw new Error('map commit implementation missing');
const javascript=ts.transpileModule(fns.map(fn=>fn!.getText(source)).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
function fixture(blocked = false){
  const landmarks=sim.activeSurvivalLandmarks(sim.bootstrapContentRegistry(),sim.TOPSIDE_SPACE_ID);
  const initial={...sim.createLiveIslandMapDocument({landmarks}),combatRegions:sim.HEARTH_COMBAT_REGIONS};
  let row={mapId:initial.id,revision:1,documentJson:sim.serializeMapDocumentV3(initial),contentHash:sim.mapDocumentV3Hash(initial),clientMutationId:'initial'};
  const history:unknown[]=[];const archived:unknown[]=[];
  const tree={id:42n,kind:'tree_oak',definitionId:'resource:tree_oak',tileX:3,tileY:4,chunkX:0,chunkY:0,spaceId:0,health:7,regrowthProgress:35,depleted:false,growthStage:3};
  const resources=new Map([[tree.id,tree]]);
  const resourceWrites:typeof tree[]=[];
  const ctx={sender:{},timestamp:{},db:{
    world_resource:{id:{find:(id:bigint)=>resources.get(id)??null,update:(next:typeof tree)=>{resourceWrites.push(next);resources.set(next.id,next);}},by_chunk:{filter:()=>resources.values()}},
    world_chest:{by_chunk:{filter:()=>[]}},world_combat_target:{by_chunk:{filter:()=>[]}},
    live_map_document:{mapId:{find:()=>row,update:(next:typeof row)=>{row=next;}}},
    world_placeable:{by_placer:{filter:()=>[]}},world_environment:{id:{find:()=>null}},
    live_map_revision:{insert:(next:unknown)=>{history.push(next);return next;}}}};
  const dependencies={...sim,WorkAhead,keepUnspecifiedPolicy,publicationMapHead,publicationHeadReader,planLiveMapResourceMoves,planLiveMapEntityStates,SenderError:Error,activeTopsideLandmarks:()=>landmarks,insertLegacyAdminAudit:()=>{},settleTownStreetlamps:()=>{},cropCalendarTick:()=>0n,liveIslandCollisionRuntime:()=>null,
    contentRegistry:()=>sim.bootstrapContentRegistry(),archiveLiveMapChunkRevision:(_ctx:unknown,revision:unknown)=>archived.push(revision),
    runtimeResourceDefinition:(registry:sim.ContentRegistry,row:string|{kind:string})=>typeof row==='string'?sim.runtimeResourceDefinition(registry,row):[...sim.bootstrapContentRegistry().resources.values()].find(d=>d.runtimeKind==='tree_oak'),
    collisionForSpace:()=>({width:832,height:832,blocked:new Uint8Array(832*832).fill(blocked?1:0)}),
    tileOverlapsAnyPlayer:()=>false};
  const commit=new Function(...Object.keys(dependencies),`${javascript};return commitLiveMapSnapshot;`)(...Object.values(dependencies));
  return {ctx,initial,history,archived,current:()=>row,resources,resourceWrites,tree,
    commit: (context: typeof ctx, document: sim.MapDocumentV3, revision: number, mutation: string, options: { preserveUnspecifiedPolicy?: boolean } = {}) =>
      commit(context, document, revision, mutation, options)};
}
describe('combat policy custody across map publication',()=>{
  it('preserves policy omitted by an older editor and retries that mutation idempotently',()=>{
    const f=fixture();const edited={...sim.createLiveIslandMapDocument(),title:'Edited by older Studio'};
    f.commit(f.ctx,edited,1,'older-editor');
    expect(sim.parseMapDocumentV3(f.current().documentJson).combatRegions).toHaveLength(3);
    expect(f.current().contentHash).toBe(sim.mapDocumentV3Hash(
      sim.parseMapDocumentV3(f.current().documentJson),
    ));
    expect(f.current().documentJson).not.toContain('\n');
    const committedHash=f.current().contentHash;
    f.commit(f.ctx,edited,1,'older-editor');
    expect(f.history).toHaveLength(1);expect(f.current().revision).toBe(2);
    expect(f.archived).toEqual(f.history);expect(f.history[0]).toMatchObject({documentJson:''});
    expect(f.current().contentHash).toBe(committedHash);
  });
  it('allows an explicit empty policy and intentional historical restore',()=>{
    const cleared=fixture();cleared.commit(cleared.ctx,{...cleared.initial,combatRegions:[]},1,'explicit-empty');
    expect(sim.parseMapDocumentV3(cleared.current().documentJson).combatRegions).toEqual([]);
    const restored=fixture();restored.commit(restored.ctx,sim.createLiveIslandMapDocument(),1,'restore',{preserveUnspecifiedPolicy:false});
    expect(sim.parseMapDocumentV3(restored.current().documentJson).combatRegions).toBeUndefined();
  });
});

it('commits tree placement with map history, preserves harvest state, retries, and restores origin',()=>{
 const f=fixture();
 const moved={...f.initial,resourcePlacements:[{id:'42',originTileX:3,originTileY:4,tileX:40,tileY:41}]};
 f.commit(f.ctx,moved,1,'tree-move');
 expect(f.resources.get(42n)).toEqual({...f.tree,tileX:40,tileY:41,chunkX:2,chunkY:2});
 expect(sim.parseMapDocumentV3(f.current().documentJson).resourcePlacements).toEqual(moved.resourcePlacements);
 f.commit(f.ctx,moved,1,'tree-move');
 expect(f.resourceWrites).toHaveLength(1);expect(f.history).toHaveLength(1);
 f.commit(f.ctx,f.initial,2,'tree-restore',{preserveUnspecifiedPolicy:false});
 expect(f.resources.get(42n)).toEqual(f.tree);
 expect(f.history).toHaveLength(2);
});
it('rejects blocked tree destinations before applying any resource position',()=>{
 const f=fixture(true);
 const moved={...f.initial,resourcePlacements:[{id:'42',originTileX:3,originTileY:4,tileX:40,tileY:41}]};
 expect(()=>f.commit(f.ctx,moved,1,'tree-blocked')).toThrow('destination_blocked');
 expect(f.resourceWrites).toEqual([]);expect(f.history).toEqual([]);
 expect(f.resources.get(42n)).toEqual(f.tree);
});

it('makes trees another kind with the map, keeps their harvest state, and brings the old kind back',()=>{
 // Nothing is asked about free ground: the tree stands where it stood.
 const f=fixture(true);
 const snow={...f.initial,resourcePlacements:[{id:'42',originTileX:3,originTileY:4,tileX:3,tileY:4,originKind:'tree_oak',kind:'tree_spruce'}]};
 f.commit(f.ctx,snow,1,'snow');
 expect(f.resources.get(42n)).toEqual({...f.tree,kind:'tree_spruce',definitionId:'resource:tree_spruce'});
 f.commit(f.ctx,f.initial,2,'back',{preserveUnspecifiedPolicy:false});
 expect(f.resources.get(42n)).toEqual(f.tree);
});
it('leaves a planted tree its kind and takes no other kind than a tree',()=>{
 const f=fixture(),planted=sim.plantedFruitTreeId(0,3,4);f.resources.set(planted,{...f.tree,id:planted});
 const change=(id:bigint,kind:string)=>()=>f.commit(f.ctx,{...f.initial,resourcePlacements:[{id:String(id),originTileX:3,originTileY:4,tileX:3,tileY:4,originKind:'tree_oak',kind}]},1,'kind');
 expect(change(planted,'tree_spruce')).toThrow('kind_not_allowed');
 expect(change(42n,'tree_of_nowhere')).toThrow('kind_not_allowed');
 expect(f.resourceWrites).toEqual([]);expect(f.history).toEqual([]);
});

it('commits growth state once with history and validates conflicts before all writes',()=>{
 const f=fixture();f.resources.set(42n,{...f.tree,health:3});
 const next={...f.initial,entityStates:[{id:'resource:42',entityKind:'resource' as const,entityId:'42',baseState:{health:3,growthStage:3},state:{health:1,growthStage:1}}]};
 f.commit(f.ctx,next,1,'growth');
 expect(f.resources.get(42n)).toMatchObject({health:1,growthStage:1,regrowthProgress:sim.TREE_REGROWTH_SMALL_PROGRESS});
 expect(f.history).toHaveLength(1);
 f.resources.set(42n,{...f.resources.get(42n)!,health:2,growthStage:2});
 f.commit(f.ctx,{...next,title:'Other map edit'},2,'unrelated');
 expect(f.resources.get(42n)).toMatchObject({health:2,growthStage:2});
 expect(f.resourceWrites).toHaveLength(1);
 const bad={...next,entityStates:[{...next.entityStates[0]!,baseState:{health:1,growthStage:1},state:{health:3,growthStage:3}}]};
 expect(()=>f.commit(f.ctx,bad,3,'stale-growth')).toThrow('conflict');
 expect(f.history).toHaveLength(2);expect(f.resourceWrites).toHaveLength(1);
});
