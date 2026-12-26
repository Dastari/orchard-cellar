import {describe,it,expect,vi} from 'vitest';
vi.mock('@orchard/ui',()=>({loadGeneratedAsset:vi.fn(async(name:string)=>({name}))}));
vi.mock('./overworld-art.js',()=>({drawAuthoredOverworldObject:vi.fn(()=>true)}));
import {drawAuthoredOverworldObject} from './overworld-art.js';
import {loadGeneratedAsset} from '@orchard/ui';
import {connectedObjectCatalogue,type AvailableRuleFamily} from '@orchard/sim';
import {connectedObjectPicture,drawConnectedObject,preloadConnectedObjectArt,slantColumns} from './connected-objects.js';

describe('connected native sprite rendering',()=>{
 it('uses the common topology sheet for a corner instead of cycling a one-frame original',async()=>{
  await preloadConnectedObjectArt('wood_fence');
  const ctx={} as CanvasRenderingContext2D;
  expect(drawConnectedObject(ctx,'wood_fence',6,24,32,0,0,2)).toBe(true);
  expect(loadGeneratedAsset).toHaveBeenCalledWith('prop_cf_join_wood_fence','summer');
  expect(drawAuthoredOverworldObject).toHaveBeenLastCalledWith(ctx,{name:'prop_cf_join_wood_fence'},'base',5,24,32,0,0,2);
  drawConnectedObject(ctx,'wood_fence',10,24,32,0,0,2);
  expect(drawAuthoredOverworldObject).toHaveBeenLastCalledWith(ctx,{name:'prop_cf_join_wood_fence'},'base',2,24,32,0,0,2);
 });
 it('fetches the sheet of a wall when it is first drawn: the squares of the map do not name what players build',async()=>{
  const ctx={} as CanvasRenderingContext2D,sheet='prop_cf_join_hedge';
  const asked=()=>vi.mocked(loadGeneratedAsset).mock.calls.filter(([name])=>name===sheet).length;
  expect(asked()).toBe(0);
  expect(drawConnectedObject(ctx,'hedge',6,24,32,0,0,2)).toBe(false);
  expect(drawConnectedObject(ctx,'hedge',6,24,32,0,0,2)).toBe(false);
  expect(asked()).toBe(1);
  await vi.waitFor(()=>expect(drawConnectedObject(ctx,'hedge',6,24,32,0,0,2)).toBe(true));
  expect(asked()).toBe(1);
 });
 it('draws a published family frame and reloads changed asset identity',async()=>{
  const original=connectedObjectCatalogue().families[0] as AvailableRuleFamily;
  const catalogue={schemaVersion:1 as const,families:[{...original,masks:[{mask:6,roles:['custom']}],fallback:['custom'],roles:{custom:{frame:{assetId:'published_fence',frame:17},blocksMovement:true,blocksLight:false,variants:[],seasonalRemaps:{}}}}]};
  await preloadConnectedObjectArt('wood_fence',catalogue);
  const ctx={} as CanvasRenderingContext2D;
  expect(drawConnectedObject(ctx,'wood_fence',6,24,32,0,0,2,catalogue)).toBe(true);
  expect(loadGeneratedAsset).toHaveBeenCalledWith('published_fence','summer');
  expect(drawAuthoredOverworldObject).toHaveBeenLastCalledWith(ctx,{name:'published_fence'},'base',17,24,32,0,0,2);
  expect(drawConnectedObject(ctx,'wood_fence',6,24,32,0,0,2,{schemaVersion:1,families:[]})).toBe(false);
 });
 it('rotates authored join art around the cell centre',async()=>{
  const original=connectedObjectCatalogue().families[0] as AvailableRuleFamily;
  const catalogue={schemaVersion:1 as const,families:[{...original,transforms:[0,1] as const,masks:[],fallback:['turned'],roles:{turned:{frame:{assetId:'turned_fence',frame:4,transform:1 as const},blocksMovement:true,blocksLight:false,variants:[],seasonalRemaps:{}}}}]};
  await preloadConnectedObjectArt('wood_fence',catalogue);
  const ctx={save:vi.fn(),restore:vi.fn(),translate:vi.fn(),rotate:vi.fn()} as unknown as CanvasRenderingContext2D;
  expect(drawConnectedObject(ctx,'wood_fence',0,24,32,8,8,2,catalogue)).toBe(true);
  expect(ctx.translate).toHaveBeenCalledWith(32,32);
  expect(ctx.rotate).toHaveBeenCalledWith(Math.PI/2);
  expect(drawAuthoredOverworldObject).toHaveBeenLastCalledWith(ctx,{name:'turned_fence'},'base',4,0,8,0,0,2);
  expect(ctx.restore).toHaveBeenCalledOnce();
 });
 it('draws the pier of a wall with its lamp lit, and says which picture stands at a place',async()=>{
  const ctx={} as CanvasRenderingContext2D;
  expect(connectedObjectPicture('garden_wall_pier_lamp',10,24,32)).toBeNull();
  await preloadConnectedObjectArt('garden_wall_pier_lamp');
  expect(drawConnectedObject(ctx,'garden_wall_pier_lamp',10,24,32,0,0,2,undefined,'on')).toBe(true);
  expect(drawAuthoredOverworldObject).toHaveBeenLastCalledWith(ctx,{name:'prop_garden_wall_pier_lamp'},'on',10,24,32,0,0,2);
  // A straight run has several pictures: the one that covers people is the one that is drawn.
  await preloadConnectedObjectArt('garden_wall');const frames=new Set<number>();
  for(let tile=0;tile<40;tile++){
   drawConnectedObject(ctx,'garden_wall',10,tile*16+8,32,0,0,2);
   const picture=connectedObjectPicture('garden_wall',10,tile*16+8,32)!;frames.add(picture.frame);
   expect(drawAuthoredOverworldObject).toHaveBeenLastCalledWith(ctx,picture.asset,'base',picture.frame,tile*16+8,32,0,0,2);
  }
  expect(frames.size).toBeGreaterThan(3);
 });
 it('cuts a slanted wall into columns that touch at whole device pixels',async()=>{
  expect(slantColumns(10)).toBeNull();
  expect(slantColumns(16|64)!.map(([,foot])=>foot)).toEqual([6,2,-2,-6]);
  // Where the wall also runs on towards us, no part of it stands farther back than that.
  expect(slantColumns(16|4)!.map(([,foot])=>foot)).toEqual([0,0,0,0]);
  await preloadConnectedObjectArt('old_stone_wall');const rects:number[][]=[];
  const ctx={save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),clip:vi.fn(),rect:(...rect:number[])=>{rects.push(rect);}} as unknown as CanvasRenderingContext2D;
  for(const [column] of slantColumns(16|64)!)expect(drawConnectedObject(ctx,'old_stone_wall',16|64,24,32,.3,.7,2.6,undefined,'base',column)).toBe(true);
  expect(ctx.clip).toHaveBeenCalledTimes(4);expect(ctx.restore).toHaveBeenCalledTimes(4);
  for(const [index,[left,,width]] of rects.entries()){
   expect(Number.isInteger(left)&&Number.isInteger(width)).toBe(true);
   if(index>0)expect(left).toBe(rects[index-1]![0]!+rects[index-1]![2]!);
  }
 });

});
