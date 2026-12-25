import {HEARTH_DELVE_APPROACH,HEARTH_LOBBY_SIZE,HEARTH_LOBBY_POINTS,HEARTH_LOBBY_TORCHES,
  activeHearthLobbyDefinition,type ContentRegistry} from '@orchard/sim';
import {artSlot,lazyAssetRecord} from './lazy-art.js';
import {drawUiAsset,drawOverworldChest,drawHearthDescentDoor,drawHearthOutsideDoor,drawOverworldPlaceable,drawOverworldPoiDecoration,drawAuthoredOverworldObject,type OverworldArt} from './overworld-art.js';
import {deterministicFlameFlicker,placeablePointLight} from './light-sources.js';
import type {PointLight} from './lighting.js';
import type {WorldDepthItem} from './renderer.js';
import {resolveHearthFixtureRenderer} from './hearth-fixture-presentation.js';

/** What was painted for the hall above the Delve: its picture, how many frames, how many ticks each, and the light it gives. */
export const DELVE_THINGS:Readonly<Record<string,{readonly asset:string;readonly frames:number;readonly ticks:number;
  readonly light?:{readonly lift:number;readonly radiusTiles:number;readonly strengthPerMille:number;readonly flame:boolean}}>>={
  delve_shaft:{asset:'prop_delve_shaft',frames:8,ticks:4,light:{lift:12,radiusTiles:4.5,strengthPerMille:900,flame:false}},
  delve_board:{asset:'prop_delve_board',frames:7,ticks:16,light:{lift:5,radiusTiles:3,strengthPerMille:760,flame:false}},
  delve_rack:{asset:'prop_delve_rack',frames:8,ticks:3,light:{lift:6,radiusTiles:3,strengthPerMille:760,flame:false}},
  delve_arms:{asset:'prop_delve_arms',frames:1,ticks:20},
  delve_fire:{asset:'prop_delve_fire',frames:4,ticks:3,light:{lift:6,radiusTiles:6,strengthPerMille:1000,flame:true}},
};

/** Used by both the playable scene and offline native-art review. */
export function enqueueHearthLobbyFurniture(context:CanvasRenderingContext2D,art:OverworldArt,
  registry:ContentRegistry,cameraX:number,cameraY:number,scale:number,enqueue:(x:number,y:number,item:WorldDepthItem)=>void,torchFrame=0,tick=0):void{
  const lobby=activeHearthLobbyDefinition(registry);
  if(lobby===null)return;
  const point=lobby.points.descent,x=(point.tileX+.5)*16,y=point.tileY*16;
  // The way down is the shaft in the middle of the hall; a hall without one keeps the door in its wall.
  if(!lobby.furniture.some(item=>item.kind==='delve_shaft'))enqueue(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:'hearth-lobby:door:descent',
    draw:()=>drawHearthDescentDoor(context,art,x,y,cameraX,cameraY,scale)});
  for(const torch of lobby.torches){
    const x=torch.tileX*16+8,y=(torch.tileY+1)*16;
    enqueue(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:`hearth-lobby:torch:${torch.id}`,
      draw:()=>drawOverworldPlaceable(context,art,torch.kind,false,0,torchFrame,x,y,cameraX,cameraY,scale)});
  }
  for(const item of lobby.furniture){
    const objectTag='objectTag' in item?item.objectTag:undefined;
    const rendererKind=objectTag===undefined?null:resolveHearthFixtureRenderer(registry,objectTag);
    if(objectTag!==undefined&&rendererKind===null)continue;
    const x=item.tileX*16+8,y=item.tileY*16,painted=DELVE_THINGS[item.kind];
    if(painted!==undefined){
      enqueue(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:`hearth-lobby:${item.id}`,
        draw:()=>{drawAuthoredOverworldObject(context,artSlot(painted.asset).value,'base',Math.floor(tick/painted.ticks)%painted.frames,x,y,cameraX,cameraY,scale);}});
      continue;
    }
    enqueue(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:`hearth-lobby:${item.id}`,
      draw:()=>rendererKind==='chest' ? drawOverworldChest(context,art,x,y,cameraX,cameraY,scale)
        : drawOverworldPoiDecoration(context,art,item.kind,x,y,cameraX,cameraY,scale)});
  }
}

/** Uses the same flame profile and anchors as player-placed standing torches. */
export function hearthLobbyPointLights(authorityTick:bigint,registry?:ContentRegistry){
  const torches=registry===undefined?HEARTH_LOBBY_TORCHES
    : activeHearthLobbyDefinition(registry)?.torches??[];
  return torches.flatMap(torch=>{
    const light=placeablePointLight(torch,authorityTick);
    return light===null?[]:[light];
  });
}

/** The fire, the lamps on the board and the rack, and what shines up the shaft. */
export function delveLobbyLights(authorityTick:bigint,registry:ContentRegistry):PointLight[]{
  return (activeHearthLobbyDefinition(registry)?.furniture??[]).flatMap((item,index)=>{
    const light=DELVE_THINGS[item.kind]?.light;
    if(light===undefined)return [];
    const flicker=light.flame?deterministicFlameFlicker(BigInt(index+1)*7_919n,Number(authorityTick)):{radiusOffset:0,strengthPerMille:1_000};
    return [{worldX:item.tileX*16+8,worldY:item.tileY*16-light.lift,receiverDirectionWorldY:item.tileY*16,color:{r:255,g:172,b:92},
      radiusTiles:light.radiusTiles+flicker.radiusOffset,strengthPerMille:Math.round(light.strengthPerMille*flicker.strengthPerMille/1_000),
      steady:{radiusTiles:light.radiusTiles,strengthPerMille:light.strengthPerMille},profile:light.flame?'flame' as const:'steady' as const}];
  });
}

/** The outside opening is mounted on the southern wall's cap, not the actor
 * floor plane. Submit alongside raised terrain so the cap cannot cover it. */
export function hearthLobbyOutsideDoor(context:CanvasRenderingContext2D,art:OverworldArt,
  cameraX:number,cameraY:number,scale:number):WorldDepthItem;
export function hearthLobbyOutsideDoor(context:CanvasRenderingContext2D,art:OverworldArt,
  cameraX:number,cameraY:number,scale:number,registry:ContentRegistry):WorldDepthItem|null;
export function hearthLobbyOutsideDoor(context:CanvasRenderingContext2D,art:OverworldArt,
  cameraX:number,cameraY:number,scale:number,registry?:ContentRegistry):WorldDepthItem|null{
  const lobby=registry===undefined?{points:HEARTH_LOBBY_POINTS,sizeTiles:HEARTH_LOBBY_SIZE}
    : activeHearthLobbyDefinition(registry);
  if(lobby===null)return null;
  const point=lobby.points.exit,x=(point.tileX+.5)*16,y=(lobby.sizeTiles-2)*16-1;
  return {footY:y,mapY:lobby.sizeTiles*16,elevationLayer:1,depthPhase:'entity',tie:'hearth-lobby:door:outside',
    draw:()=>drawHearthOutsideDoor(context,art,x,y,cameraX,cameraY,scale)};
}


const cave = lazyAssetRecord({ entrance: HEARTH_DELVE_APPROACH.assetId });

/** Draw only for a published crossing. The door sits on the cliff above its walkable threshold. */
export function drawCliffsideEntrance(
  context: CanvasRenderingContext2D, x: number, y: number, cameraX: number, cameraY: number, scale: number,
): void {
  const sprite = cave.entrance!;
  drawUiAsset(context, sprite, (x - sprite.anchor[0]) * scale - Math.round(cameraX * scale),
    (y - sprite.anchor[1]) * scale - Math.round(cameraY * scale), scale);
}
