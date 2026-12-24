import {describe,it,expect} from 'vitest';
import {createEmptyMapDocument,migrateMapDocumentV2} from '@orchard/sim';
import {planLiveMapResourceMoves} from './live-map-resource-placement.js';
const base=migrateMapDocumentV2(createEmptyMapDocument({id:'live-island',title:'test',width:20,height:20}));
const row={id:42n,kind:'tree_oak',tileX:3,tileY:4,spaceId:0};
const moved={...base,resourcePlacements:[{id:'42',originTileX:3,originTileY:4,tileX:8,tileY:9}]};
describe('atomic live resource movement',()=>{
 it('plans only coordinate updates and restores origin when removed',()=>{
  expect(planLiveMapResourceMoves(base,moved,()=>row,()=>true)).toEqual([{id:42n,tileX:8,tileY:9}]);
  expect(planLiveMapResourceMoves(moved,base,()=>({...row,tileX:8,tileY:9}),()=>true)).toEqual([{id:42n,tileX:3,tileY:4}]);
  expect(planLiveMapResourceMoves(moved,moved,()=>row,()=>true)).toEqual([]);
 });
 it('rejects forged origins, missing/fixed resources and concurrent moves',()=>{
  expect(()=>planLiveMapResourceMoves(base,moved,()=>({...row,tileX:2}),()=>true)).toThrow('origin_conflict');
  expect(()=>planLiveMapResourceMoves(base,moved,()=>null,()=>true)).toThrow('not_movable');
  expect(()=>planLiveMapResourceMoves(base,moved,()=>row,()=>false)).toThrow('not_movable');
  expect(()=>planLiveMapResourceMoves(moved,base,()=>row,()=>true)).toThrow('position_conflict');
 });
 it('makes a tree another kind and back, only where that is allowed and nothing changed meanwhile',()=>{
  const spruce={...base,resourcePlacements:[{id:'42',originTileX:3,originTileY:4,tileX:3,tileY:4,originKind:'tree_oak',kind:'tree_spruce'}]},palm={...base,resourcePlacements:[{...spruce.resourcePlacements[0]!,tileX:5,kind:'tree_palm'}]};
  const plan=(from:typeof base,to:typeof base,now=row,allowed=true)=>planLiveMapResourceMoves(from,to,()=>now,()=>true,()=>allowed);
  expect(plan(base,spruce)).toEqual([{id:42n,tileX:3,tileY:4,kind:'tree_spruce'}]);
  expect(plan(spruce,palm,{...row,kind:'tree_spruce'})).toEqual([{id:42n,tileX:5,tileY:4,kind:'tree_palm'}]);
  expect(plan(palm,base,{...row,tileX:5,kind:'tree_palm'})).toEqual([{id:42n,tileX:3,tileY:4,kind:'tree_oak'}]);
  expect(plan(spruce,moved,{...row,kind:'tree_spruce'})).toEqual([{id:42n,tileX:8,tileY:9,kind:'tree_oak'}]);
  expect(()=>plan(base,spruce,row,false)).toThrow('kind_not_allowed');
  expect(()=>planLiveMapResourceMoves(base,spruce,()=>row,()=>true)).toThrow('kind_not_allowed');
  expect(()=>plan(base,spruce,{...row,kind:'tree_birch'})).toThrow('origin_conflict');
  expect(()=>plan(spruce,palm,{...row,kind:'tree_birch'})).toThrow('kind_conflict');
 });
});
