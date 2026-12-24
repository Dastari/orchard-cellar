import type { ContentRegistry } from '@orchard/sim';
import { runtimeObjectFootprintTiles } from '@orchard/sim/content/object-capabilities';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { outdoorSeats, type OutdoorSeat } from '@orchard/sim/hearth-seating';
import { hearthFurnitureCells, hearthFurniturePresentationAnchor } from '@orchard/sim/hearth-furniture-placement';
import { hearthFurnitureDefinition, hearthFurniturePlacementFromRow } from '@orchard/sim/hearth-furniture-state';
import { PLAYER_HITBOX_FOOT_OFFSET } from '@orchard/sim/movement';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '@orchard/sim/state';
interface SeatRow {readonly id:bigint;readonly kind:string;readonly definitionId?:string;readonly spaceId:number;readonly tileX:number;readonly tileY:number;readonly stateJson:string;readonly carriedBy?:unknown;}

/** Public player pose/contact identifies the seat without exposing private
 * custody. Never use interpolated/predicted coordinates to choose a parent. */
export function seatedFurnitureForPlayer(player:{readonly actionKind:string;readonly spaceId:number;readonly x:number;readonly y:number},
  rows:Iterable<SeatRow>,registry:ContentRegistry){
  if(player.actionKind!=='sitting')return null;
  for(const row of rows){
    if(row.spaceId!==player.spaceId||row.carriedBy!==undefined)continue;
    try{const state:unknown=JSON.parse(row.stateJson);if(state===null||typeof state!=='object'||Array.isArray(state))continue;}catch{continue;}
    const placement=hearthFurniturePlacementFromRow(registry,row);
    if(!placement||placement.shape.seatPoseOffsetPixels===undefined)continue;
    const eligible=hearthFurnitureDefinition(registry,placement.shape.id);
    if(!eligible||eligible.definition.id!==`object:${placement.shape.id}`)continue;
    const anchor=hearthFurniturePresentationAnchor(placement,[])!;
    if(player.x===anchor.x*FIXED_UNITS_PER_PIXEL&&player.y===anchor.y*FIXED_UNITS_PER_PIXEL+PLAYER_HITBOX_FOOT_OFFSET)
      return {row,placement,anchor};
  }
  return null;
}
/** The place on a garden bench where this player sits, by the position the server gave them. */
export function outdoorSeatOfPlayer(player:{readonly actionKind:string;readonly spaceId:number;readonly x:number;readonly y:number},
  rows:Iterable<SeatRow>,registry:ContentRegistry):OutdoorSeat|null{
  if(player.actionKind!=='sitting')return null;
  for(const row of rows){
    // Nobody sits further than a bench is long from its middle.
    if(row.spaceId!==player.spaceId||row.carriedBy!==undefined||Math.abs(row.tileX-player.x/TILE_SIZE_FIXED)>6||Math.abs(row.tileY-player.y/TILE_SIZE_FIXED)>2)continue;
    const seat=outdoorSeats(placeableObjectDefinition(registry,row),row.tileX,row.tileY).find(({seated})=>seated.x===player.x&&seated.y===player.y);
    if(seat)return seat;
  }
  return null;
}
/** Something that one sits on: a chair in a house, a bench in a garden. */
export function isSeat(registry:ContentRegistry,row:SeatRow):boolean{
  return hearthFurniturePlacementFromRow(registry,row)?.shape.seatPoseOffsetPixels!==undefined
    ||(placeableObjectDefinition(registry,row)?.components.seats?.length??0)>0;
}
/** Whether somebody can still sit down on this seat, as far as one can see. */
export function seatHasRoom(registry:ContentRegistry,row:SeatRow,players:Iterable<Parameters<typeof outdoorSeatOfPlayer>[0]>):boolean{
  if(!isSeat(registry,row))return false;
  const places=Math.max(1,placeableObjectDefinition(registry,row)?.components.seats?.length??0);
  let taken=0;
  for(const player of players)if(seatedFurnitureForPlayer(player,[row],registry)!==null||outdoorSeatOfPlayer(player,[row],registry)!==null)taken+=1;
  return taken<places;
}
export function hearthSeatedFrame(renderTick:number,startedTick:bigint,reducedMotion=false):number{
  if(reducedMotion)return 0;
  return Math.floor(Math.max(0,renderTick-Number(startedTick))*2/AUTHORITY_HZ)%2;
}

export function facedHearthSeat<Row extends SeatRow>(rows:Iterable<Row>,registry:ContentRegistry,spaceId:number,tile:{tileX:number;tileY:number}):Row|null{
  for(const row of rows){
    if(row.spaceId!==spaceId||row.carriedBy!==undefined)continue;
    if((placeableObjectDefinition(registry,row)?.components.seats?.length??0)>0){
      if(runtimeObjectFootprintTiles(registry,row,'placement').some(cell=>cell.tileX===tile.tileX&&cell.tileY===tile.tileY))return row;
      continue;
    }
    const placement=hearthFurniturePlacementFromRow(registry,row);
    if(!placement||placement.shape.seatPoseOffsetPixels===undefined
      ||!hearthFurnitureDefinition(registry,placement.shape.id))continue;
    if(hearthFurnitureCells(placement).some(cell=>cell.tileX===tile.tileX&&cell.tileY===tile.tileY))return row;
  }
  return null;
}
