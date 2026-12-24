/** A functional resource keeps its server ID and harvest state when moved. A tree may also become one of another kind, as when its land is painted over. */
export interface MapResourcePlacement {
  readonly id: string;
  readonly originTileX: number;
  readonly originTileY: number;
  readonly tileX: number;
  readonly tileY: number;
  /** The kind it was and the kind the map makes of it, as `tree_oak` and `tree_spruce`. Both or neither. */
  readonly originKind?: string;
  readonly kind?: string;
}
const TREE_KIND = /^tree(?:_[a-z0-9]+)*$/u;

/** False when the map leaves the resource as the world made it, so that nothing needs to be written. */
export const resourcePlacementChanges = ({ originTileX, originTileY, tileX, tileY, kind }: MapResourcePlacement): boolean =>
  originTileX !== tileX || originTileY !== tileY || kind !== undefined;

export function parseMapResourcePlacements(value: unknown, width: number, height: number): readonly MapResourcePlacement[] {
  if (!Array.isArray(value) || value.length > 100_000) throw new TypeError('invalid_map_resource_placements');
  const ids=new Set<string>();
  const result=value.map((entry: unknown):MapResourcePlacement=>{
    if (!entry || typeof entry!=='object' || Array.isArray(entry)) throw new TypeError('invalid_map_resource_placement');
    const row=entry as Record<string,unknown>;
    if(typeof row['id']!=='string'||!/^[1-9][0-9]{0,19}$/u.test(row['id'])||BigInt(row['id'])>0xffff_ffff_ffff_ffffn||ids.has(row['id']))throw new TypeError('invalid_map_resource_id');
    ids.add(row['id']);
    for(const [key,limit] of [['tileX',width],['originTileX',width],['tileY',height],['originTileY',height]] as const) {
      const coordinate=row[key];if(typeof coordinate!=='number'||!Number.isInteger(coordinate)||coordinate<0||coordinate>=limit)throw new TypeError('invalid_map_resource_position');
    }
    const kinds=[row['originKind'],row['kind']];
    if(kinds.some(kind=>kind!==undefined)&&(kinds.some(kind=>typeof kind!=='string'||kind.length>64||!TREE_KIND.test(kind))||kinds[0]===kinds[1]))throw new TypeError('invalid_map_resource_kind');
    return {id:row['id'],originTileX:row['originTileX'] as number,originTileY:row['originTileY'] as number,tileX:row['tileX'] as number,tileY:row['tileY'] as number,
      ...(kinds[1]===undefined?{}:{originKind:kinds[0] as string,kind:kinds[1] as string})};
  });
  return result.sort((a,b)=>a.id.localeCompare(b.id));
}
