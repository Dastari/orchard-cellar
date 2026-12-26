import {expect,it,vi} from 'vitest';
import {clearMapObjectShadowCaches,mapObjectLightFrameKey,mapObjectPointLights} from './map-object-presentation.js';
import {AUTHORITY_TICKS_PER_DAY,bootstrapContentRegistry,createLiveIslandMapDocument,createMapPrefabDocument,dayProgressAtClockTime,type MapObjectInstance} from '@orchard/sim';
import {liveMapObjectPointLights,preloadLiveMapObjectAssets} from './live-map-runtime.js';
import {chunkMapRecordsReach} from './chunk-map-records.js';
import {mapRecordsExtent} from './map-records-extent.js';
import {projectPointLightToTerrain} from './light-projection.js';
import type {TerrainArray} from './terrain.js';
vi.mock('@orchard/ui',async importOriginal=>({...await importOriginal<typeof import('@orchard/ui')>(),
  loadGeneratedAsset:async()=>({metadata:{image:'fixture.png',animations:{burn:[{x:0,y:0,width:16,height:32,durationTicks:1}],base:[{x:0,y:0,width:16,height:48,durationTicks:1}]},states:{}},anchor:[8,31]})}));
vi.mock('./terrain-sampling.js',async importOriginal=>({...await importOriginal<typeof import('./terrain-sampling.js')>(),
  terrainElevationAtWorldFoot:(_terrain:unknown,x:number)=>x<180?2:0}));
const registry=bootstrapContentRegistry();
const nightTick=BigInt(Math.round(dayProgressAtClockTime(22,0)*AUTHORITY_TICKS_PER_DAY));
function fixture(turn:0|1|2|3=0){
  const prefab={...createMapPrefabDocument({id:'light-fixture',title:'Light fixture'}),placements:[{
    id:'visual',assetId:1,assetName:'prop_cf_standing_torch',visual:{kind:'animation' as const,name:'burn',frameIndex:0},
    tileX:0,tileY:0,elevation:0,layer:'object' as const,quarterTurns:0 as const,flipX:false}]};
  const object:MapObjectInstance={id:'torch',prefabId:prefab.id,prefabRevision:prefab.revision,tileX:10,tileY:10,
    elevation:0,layer:'objects',quarterTurns:turn,flipX:false,scale:2,enabled:true};
  return {...createLiveIslandMapDocument(),prefabs:[prefab],objects:[object]};
}
it('requires loaded, enabled native lit visuals and current live content',async()=>{
  const document=fixture();
  expect(liveMapObjectPointLights(document,registry,0n)).toEqual([]);
  await preloadLiveMapObjectAssets(document);
  expect(liveMapObjectPointLights(document,registry,0n)).toHaveLength(1);
  expect(liveMapObjectPointLights(null,registry,0n)).toEqual([]);
  expect(liveMapObjectPointLights({...document,objects:[{...document.objects[0]!,enabled:false}]},registry,0n)).toEqual([]);
  expect(liveMapObjectPointLights({...document,prefabs:[]},registry,0n)).toEqual([]);
  const off={...document,prefabs:[{...document.prefabs[0]!,placements:[{...document.prefabs[0]!.placements[0]!,visual:{kind:'state' as const,name:'off',frameIndex:0}}]}]};
  expect(liveMapObjectPointLights(off,registry,0n)).toEqual([]);
  const objects=new Map(registry.objects),definition=objects.get('object:standing_torch')!;
  objects.set(definition.id,{...definition,retired:true});
  expect(liveMapObjectPointLights(document,{...registry,objects},0n)).toEqual([]);
  objects.set(definition.id,{...definition,components:{...definition.components,sprite:{asset:'different-native-asset'}}});
  expect(liveMapObjectPointLights(document,{...registry,objects},0n)).toEqual([]);
  objects.set(definition.id,{...definition,components:{...definition.components,light:{...definition.components.light!,when:{state:'lit',equals:false}}}});
  expect(liveMapObjectPointLights(document,{...registry,objects},0n)).toEqual([]);
});
it('projects rotated scaled emitters from their physical contact on a plane boundary',async()=>{
  for(const turn of [1,3] as const){
    const document=fixture(turn);await preloadLiveMapObjectAssets(document);
    const light=liveMapObjectPointLights(document,registry,123n)[0]!;
    const offset=registry.objects.get('object:standing_torch')!.components.light!.offsetY!;
    expect(light.worldX).toBe(168+(turn===1?-1:1)*offset*2);
    expect(light.worldY).toBe(176);expect(light.terrainContactX).toBe(168);
    const sample=vi.fn((x:number)=>x<180?32:0);
    const projected=projectPointLightToTerrain(light,{} as TerrainArray,sample,light.receiverDirectionWorldY,light.terrainContactX);
    expect(sample).toHaveBeenCalledWith(168,176);
    expect(projected.elevationLayer).toBe(2);expect(projected.worldY).toBe(144);
    expect(projected.worldX).toBe(light.worldX);
  }
});
it('combines placement rotation, parent mirror and scale without changing flicker on reorder',async()=>{
  const document=fixture(1),prefab=document.prefabs[0]!;
  const transformed={...document,prefabs:[{...prefab,placements:[{...prefab.placements[0]!,tileX:2,tileY:1,quarterTurns:1 as const,flipX:true}]}],objects:[{...document.objects[0]!,flipX:true}]};
  await preloadLiveMapObjectAssets(transformed);
  const light=liveMapObjectPointLights(transformed,registry,93n)[0]!;
  const offset=registry.objects.get('object:standing_torch')!.components.light!.offsetY!;
  expect([light.worldX,light.worldY,light.terrainContactX,light.receiverDirectionWorldY]).toEqual([136,112+offset*2,136,112]);
  const other={...transformed.objects[0]!,id:'other',tileX:20};
  expect(liveMapObjectPointLights({...transformed,objects:[other,...transformed.objects]},registry,93n)[1]).toEqual(light);
});

it('lights the native streetlamp from its lantern and rejects mismatched or retired fixtures',async()=>{
  const base=fixture();
  const document={...base,prefabs:[{...base.prefabs[0]!,placements:[{
    ...base.prefabs[0]!.placements[0]!,assetName:'prop_cf_hearth_streetlamp',
    visual:{kind:'animation' as const,name:'base',frameIndex:0},
  }]}]};
  await preloadLiveMapObjectAssets(document);
  expect(liveMapObjectPointLights(document,registry,0n)).toEqual([]);
  const lights=liveMapObjectPointLights(document,registry,nightTick);
  expect(liveMapObjectPointLights(document,registry,nightTick,true)).toEqual([]);
  expect(lights).toHaveLength(1);
  expect(lights[0]).toMatchObject({worldX:168,worldY:102,radiusTiles:7,receiverDirectionWorldY:176});
  const objects=new Map(registry.objects),definition=objects.get('object:hearth_streetlamp')!;
  objects.set(definition.id,{...definition,retired:true});
  expect(liveMapObjectPointLights(document,{...registry,objects},0n)).toEqual([]);
});

it('lights village lamps by the clock on the map itself, also where town lamps are world rows',async()=>{
  const base=fixture();
  for(const assetName of ['prop_village_lamp_quay','prop_village_lamp_yard','prop_village_lamp_garden','structure_village_lighthouse','prop_house_old_lamp','prop_house_pale_lamp']){
    const document={...base,prefabs:[{...base.prefabs[0]!,placements:[{
      ...base.prefabs[0]!.placements[0]!,assetName,visual:{kind:'state' as const,name:'base',frameIndex:0},
    }]}]};
    await preloadLiveMapObjectAssets(document);
    expect(liveMapObjectPointLights(document,registry,0n),assetName).toEqual([]);
    // The lamp on a house wall also lights the ground before the wall, with a light of its own.
    const lights=assetName.startsWith('prop_house_')?2:1;
    expect(liveMapObjectPointLights(document,registry,nightTick,true),assetName).toHaveLength(lights);
    // The time of day counts, not the age of the world.
    expect(mapObjectPointLights(document,registry,0n,true,undefined,nightTick),assetName).toHaveLength(lights);
    expect(mapObjectPointLights(document,registry,nightTick,true,undefined,0n),assetName).toEqual([]);
  }
});

it('keeps the fires of Cinderwake alight by day and by night, within the reach of the loaded ground',async()=>{
  const base=fixture(),fires=[...registry.objects.values()].filter(({id,components})=>id.startsWith('object:cinder_')&&components.light!==undefined);
  expect(fires.map(({id})=>id.slice('object:cinder_'.length)).sort()).toEqual(['basalt_pillar_1','basalt_pillar_2','brazier','crucible','founder_statue','founders_keep','harbour_lamp','iron_post','key_mould','ledger']);
  for(const {id,components} of fires){
    const name=components.sprite!.animationByState!.default!,document={...base,prefabs:[{...base.prefabs[0]!,placements:[{
      ...base.prefabs[0]!.placements[0]!,assetName:components.sprite!.asset,visual:{kind:name==='burn'?'animation' as const:'state' as const,name,frameIndex:0},
    }]}]};
    await preloadLiveMapObjectAssets(document);
    for(const tick of [0n,nightTick])expect(liveMapObjectPointLights(document,registry,tick,true),id).toHaveLength(id==='object:cinder_founders_keep'?4:1);
    expect(chunkMapRecordsReach(document.prefabs,registry,4).fits,id).toBe(true);
  }
});

it('lights the crown and both towers of the keep, and a map without the keep pays nothing for it',async()=>{
  const base=fixture(),prefab=base.prefabs[0]!,object={...base.objects[0]!,scale:1 as const};
  const document={...base,prefabs:[{...prefab,placements:[{...prefab.placements[0]!,assetName:'prop_cinder_founders_keep'}]}],objects:[object]};
  await preloadLiveMapObjectAssets(document);
  const at=(objects:MapObjectInstance[])=>liveMapObjectPointLights({...document,objects},registry,0n,true).map(light=>[light.worldX-168,light.worldY-176,Math.round(light.radiusTiles),light.receiverDirectionWorldY]);
  expect(at([object])).toEqual([[0,0,6,176],[0,-240,6,176],[-118,-180,3,176],[118,-180,3,176]]);
  expect(at([{...object,flipX:true}]).slice(1).map(([x])=>x===0?0:x)).toEqual([0,118,-118]);
  // The crown shines 16 tiles above the foot, and seven more round itself.
  expect(mapRecordsExtent(document).pictureTiles).toBe(23);
  expect(chunkMapRecordsReach(document.prefabs,registry,5,mapRecordsExtent(document)).fits).toBe(true);
  expect(chunkMapRecordsReach(document.prefabs,registry,4)).toEqual(chunkMapRecordsReach([...base.prefabs],registry,4));
});

it('binds a newly authored lamp without adding an engine asset mapping',async()=>{
  const base=fixture();
  const asset='arbitrary_authored_lamp';
  const definition={...registry.objects.get('object:standing_torch')!,id:'object:custom_lamp' as const,
    components:{...registry.objects.get('object:standing_torch')!.components,sprite:{asset,animationByState:{default:'burn'}}}};
  const content={...registry,objects:new Map([...registry.objects,[definition.id,definition]])};
  const document={...base,prefabs:[{...base.prefabs[0]!,placements:[{...base.prefabs[0]!.placements[0]!,assetName:asset}]}]};
  await preloadLiveMapObjectAssets(document);
  expect(liveMapObjectPointLights(document,content,0n)).toHaveLength(1);
});

it('resolves replicated map state even when on/off share one native visual',async()=>{
  const document=fixture();
  await preloadLiveMapObjectAssets(document);
  expect(liveMapObjectPointLights({...document,objects:[{...document.objects[0]!,state:{lit:false}}]},registry,0n)).toEqual([]);
});

it('indexes placements once while flicker and shadow animation clocks advance', async () => {
  const base = fixture();
  await preloadLiveMapObjectAssets(base);
  const readObjects = vi.fn(() => base.objects);
  const records = { ...base, get objects() { return readObjects(); } };
  const first = mapObjectPointLights(records, registry, 0n);
  expect(first).toHaveLength(1);
  expect(readObjects).toHaveBeenCalled();
  readObjects.mockClear();
  const frames = Array.from({ length: 12 }, (_, tick) => {
    mapObjectLightFrameKey(records, registry, tick * 50);
    return mapObjectPointLights(records, registry, BigInt(tick));
  });
  expect(readObjects).not.toHaveBeenCalled();
  expect(frames.some(frame => JSON.stringify(frame) !== JSON.stringify(first))).toBe(true);
  expect(mapObjectPointLights(records, registry, 0n)).toEqual(first);
  clearMapObjectShadowCaches();
  expect(mapObjectPointLights(records, registry, 0n)).toEqual(first);
  expect(readObjects).toHaveBeenCalled();
});
