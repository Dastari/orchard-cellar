import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {enqueueGameplayDecorations} from './gameplay-painter-decorations.js';
import {mapObjectPointLights} from '@orchard/engine/map-object-presentation';
import {TOPSIDE_SPACE_ID} from '@orchard/sim';
import type {PointLight} from '@orchard/engine/lighting';
vi.mock('@orchard/engine/map-object-presentation',()=>({mapObjectPointLights:vi.fn()}));
it('collects offscreen map-light influence with contact projection only on the active visible topside',()=>{
  const source={worldX:110,worldY:50,radiusTiles:2,color:{r:255,g:196,b:120},terrainContactX:95,receiverDirectionWorldY:70};
  vi.mocked(mapObjectPointLights).mockReturnValue([source,{...source,worldX:200}]);
  const lights:PointLight[]=[],projectedLight=vi.fn((light:PointLight)=>light);
  const input={collectLights:true,debugEntitiesHidden:false,
    activeSpaceDefinition:{spaceId:Number(TOPSIDE_SPACE_ID),generator:'debug_flat'},
    snapshot:{content:{registry:{}},placeables:[],homesteads:[],clock:{authorityTick:42n}},topsideMapRecords:null,
    pointLights:lights,projectedLight,topsideDecorations:()=>[],
    visible:{left:0,top:0,right:100,bottom:100},lightVisible:{left:0,top:0,right:100,bottom:100}};
  const render=()=>enqueueGameplayDecorations(input as unknown as Parameters<typeof enqueueGameplayDecorations>[0]);
  render();expect(lights).toEqual([source]);expect(projectedLight).toHaveBeenCalledWith(source,70,95);
  for(const state of ['interior','hidden','lighting-off'] as const){
    lights.length=0;vi.mocked(mapObjectPointLights).mockClear();
    input.activeSpaceDefinition.spaceId=state==='interior'?30000:TOPSIDE_SPACE_ID;
    input.debugEntitiesHidden=state==='hidden';input.collectLights=state!=='lighting-off';
    render();expect(lights,state).toEqual([]);expect(mapObjectPointLights,state).not.toHaveBeenCalled();
  }
});
it('gives lamps drawn from the map the time of day, not the age of the world',()=>{
  const lights:PointLight[]=[];vi.mocked(mapObjectPointLights).mockClear().mockReturnValue([]);
  enqueueGameplayDecorations({collectLights:true,debugEntitiesHidden:false,
    activeSpaceDefinition:{spaceId:Number(TOPSIDE_SPACE_ID),generator:'debug_flat'},
    snapshot:{content:{registry:{}},placeables:[],homesteads:[],clock:{authorityTick:42n},environment:{calendarTick:1_000n,cropCalendarOffset:900n}},
    topsideMapRecords:null,pointLights:lights,projectedLight:(light:PointLight)=>light,topsideDecorations:()=>[],
    visible:{left:0,top:0,right:100,bottom:100},lightVisible:{left:0,top:0,right:100,bottom:100},
  } as unknown as Parameters<typeof enqueueGameplayDecorations>[0]);
  const call=vi.mocked(mapObjectPointLights).mock.calls[0]!;
  expect([call[2],call[5]]).toEqual([42n,942n]);
});
it('draws those lamps with the time of day as well',()=>{
  // The lit picture of a lamp needs the same clock; without it every lamp on the map stays in its day picture.
  expect(readFileSync(new URL('./gameplay-painter-setup.ts',import.meta.url),'utf8')).toContain('calendarTick: calendarTickForSnapshot(snapshot),');
});
