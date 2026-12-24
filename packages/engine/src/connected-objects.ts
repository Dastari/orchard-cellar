import type {ConnectedObjectFamily,RuleCatalogue} from '@orchard/sim';
import {
  connectedObjectAsset,connectedObjectResolvedFrame,JOIN_NORTH_EAST,JOIN_NORTH_WEST,JOIN_SOUTH,JOIN_SOUTH_EAST,JOIN_SOUTH_WEST,
} from '@orchard/sim/connected-objects';
import {loadGeneratedAsset,type AtlasFrame,type LoadedAsset} from '@orchard/ui';
import {drawAuthoredOverworldObject} from './overworld-art.js';

// Cache by authored asset, not family id: a published catalogue can change art.
const assets=new Map<string,LoadedAsset>();
const retryAfter=new Map<string,number>();
const pending=new Map<string,Promise<void>>();
export function connectedObjectArtReady(family:ConnectedObjectFamily,catalogue?:RuleCatalogue):boolean { return assets.has(connectedObjectAsset(family,catalogue)); }
function preloadAsset(name:string):Promise<void> {
  if(!name||assets.has(name))return Promise.resolve();
  if((retryAfter.get(name)??0)>Date.now())return Promise.resolve();
  const loading=pending.get(name);if(loading)return loading;
  const promise=loadGeneratedAsset(name,'summer').then(asset=>{assets.set(name,asset);retryAfter.delete(name);}).catch(error=>{retryAfter.set(name,Date.now()+5000);throw error;})
    .finally(()=>pending.delete(name));
  pending.set(name,promise);return promise;
}
export function preloadConnectedObjectArt(family:ConnectedObjectFamily,catalogue?:RuleCatalogue):Promise<void> {
  return preloadAsset(connectedObjectAsset(family,catalogue));
}
const resolvedAt=(family:ConnectedObjectFamily,mask:number,x:number,y:number,catalogue?:RuleCatalogue)=>
  connectedObjectResolvedFrame(family,mask,catalogue,Math.imul(x,73856093)^Math.imul(y,19349663),'summer');
/** The picture `drawConnectedObject` shows at this place, once it is loaded. */
export function connectedObjectPicture(family:ConnectedObjectFamily,mask:number,x:number,y:number,catalogue?:RuleCatalogue):{readonly asset:LoadedAsset;readonly frame:number}|null {
  const resolved=resolvedAt(family,mask,x,y,catalogue),asset=resolved&&!resolved.transform?assets.get(resolved.assetId):undefined;
  return resolved&&asset?{asset,frame:resolved.frame}:null;
}
/** Part of a picture across its width, in pixels from the middle of the tile. */
export type PictureColumn=readonly [from:number,to:number];
/** A wall that runs at a slant is nearer to us at one side of its tile than at the other, so nobody can stand wholly before
 * or behind it. It is drawn in columns, and each is sorted by the place where the wall stands in it. */
export function slantColumns(mask:number):readonly (readonly [column:PictureColumn,foot:number])[]|null {
  if((mask&~15)===0)return null;
  const down=[JOIN_SOUTH_WEST,JOIN_SOUTH_EAST],up=[JOIN_NORTH_WEST,JOIN_NORTH_EAST];
  return ([[-Infinity,-4],[-4,0],[0,4],[4,Infinity]] as const).map((column,index)=>{
    const side=index<2?0:1,far=index===0||index===3?6:2;
    const foot=mask&down[side]!?far:mask&up[side]!?-far:0;
    return [column,mask&JOIN_SOUTH?Math.max(0,foot):foot];
  });
}
/** The frame cut down to a column, and how far its left edge has moved. */
export function columnFrame(asset:LoadedAsset,frame:AtlasFrame,[from,to]:PictureColumn):{readonly frame:AtlasFrame;readonly shift:number} {
  const left=Math.max(0,Math.min(frame.width,asset.anchor[0]+from)),right=Math.max(left,Math.min(frame.width,asset.anchor[0]+to));
  return {frame:{...frame,x:frame.x+left,width:right-left},shift:left};
}
/** Shared live-player/Studio rendering from the active authored catalogue. */
export function drawConnectedObject(context:CanvasRenderingContext2D,family:ConnectedObjectFamily,mask:number,
  x:number,y:number,cameraX:number,cameraY:number,zoom:number,catalogue?:RuleCatalogue,animation:'base'|'on'='base',column?:PictureColumn):boolean {
  const resolved=resolvedAt(family,mask,x,y,catalogue);
  if(!resolved)return false;
  const asset=assets.get(resolved.assetId);
  if(!asset){void preloadAsset(resolved.assetId).catch(()=>undefined);return false;}
  if(!resolved.transform&&column===undefined)return drawAuthoredOverworldObject(context,asset,animation,resolved.frame,x,y,cameraX,cameraY,zoom);
  if(!resolved.transform){
    // Whole device pixels, so that two columns leave no slit and paint nothing twice.
    const edge=(at:number)=>Math.round((x+Math.max(-512,Math.min(512,at))-cameraX)*zoom),left=edge(column![0]),top=Math.round((y-512-cameraY)*zoom);
    context.save();context.beginPath();context.rect(left,top,edge(column![1])-left,Math.round(1024*zoom));context.clip();
    const drawn=drawAuthoredOverworldObject(context,asset,animation,resolved.frame,x,y,cameraX,cameraY,zoom);
    context.restore();return drawn;
  }
  context.save();
  // Join sheets are one 16px cell. Rotate about its centre, not its foot.
  context.translate((x-cameraX)*zoom,(y-8-cameraY)*zoom);
  if(resolved.transform==='flipX')context.scale(-1,1);else context.rotate(resolved.transform*Math.PI/2);
  const drawn=drawAuthoredOverworldObject(context,asset,animation,resolved.frame,0,8,0,0,zoom);
  context.restore();return drawn;
}
