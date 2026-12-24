import type {MapDocumentV3} from '@orchard/sim';

export interface ResourcePlacementRow {
  readonly id: bigint;
  readonly kind: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly spaceId: number;
}
/** `kind` only when the tree becomes one of another kind. */
export interface ResourcePlacementMove {readonly id:bigint;readonly tileX:number;readonly tileY:number;readonly kind?:string}

/** Validate every changed resource before the transaction writes any position or kind.
 * Origins are authority-checked once and immutable across subsequent edits.
 * `changeable`: whether this row may become a tree of that kind. */
export function planLiveMapResourceMoves(
  previous:MapDocumentV3|null,next:MapDocumentV3,
  find:(id:bigint)=>ResourcePlacementRow|null,
  movable:(row:ResourcePlacementRow)=>boolean,
  changeable:(row:ResourcePlacementRow,kind:string)=>boolean=()=>false,
):readonly ResourcePlacementMove[] {
  const before=new Map((previous?.resourcePlacements??[]).map(value=>[value.id,value]));
  const after=new Map((next.resourcePlacements??[]).map(value=>[value.id,value]));
  const moves:ResourcePlacementMove[]=[];
  for(const id of new Set([...before.keys(),...after.keys()])) {
    const prior=before.get(id),placement=after.get(id);
    if(JSON.stringify(prior)===JSON.stringify(placement))continue;
    const row=find(BigInt(id));
    if(!row||row.spaceId!==0||!movable(row))throw new Error('map_resource_not_movable');
    if(placement) {
      const origin=prior??{originTileX:row.tileX,originTileY:row.tileY};
      if(placement.originTileX!==origin.originTileX||placement.originTileY!==origin.originTileY)throw new Error('map_resource_origin_conflict');
      if(placement.kind!==undefined&&placement.originKind!==(prior?.originKind??row.kind))throw new Error('map_resource_origin_conflict');
    }
    if(prior&&(row.tileX!==prior.tileX||row.tileY!==prior.tileY))throw new Error('map_resource_position_conflict');
    if(prior?.kind!==undefined&&row.kind!==prior.kind)throw new Error('map_resource_kind_conflict');
    const kind=placement?.kind??prior?.originKind??row.kind;
    if(kind!==row.kind&&!changeable(row,kind))throw new Error('map_resource_kind_not_allowed');
    moves.push({id:row.id,tileX:placement?.tileX??prior!.originTileX,tileY:placement?.tileY??prior!.originTileY,...(kind===row.kind?{}:{kind})});
  }
  if(moves.length&&next.id!=='live-island')throw new Error('map_resource_wrong_space');
  return moves;
}
