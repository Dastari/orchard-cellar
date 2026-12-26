import boundsJson from '../../assets/content/object-bounds.json' with { type: 'json' };
import tilesetsJson from '../../assets/content/tilesets.json' with { type: 'json' };
import {
  JOIN_EAST, JOIN_NORTH, JOIN_NORTH_EAST, JOIN_NORTH_WEST, JOIN_SOUTH, JOIN_SOUTH_EAST, JOIN_SOUTH_WEST, JOIN_WEST,
  parseRuleCatalogue, resolveRuleFrame, type RuleCatalogue, type AvailableRuleFamily,
} from './rule-catalogue.js';
export { JOIN_EAST, JOIN_NORTH, JOIN_NORTH_EAST, JOIN_NORTH_WEST, JOIN_SOUTH, JOIN_SOUTH_EAST, JOIN_SOUTH_WEST, JOIN_WEST, JOIN_MASKS } from './rule-catalogue.js';
import type { ObjectContentDefinition } from './content/object-definition.js';
import type { TilesetContentDefinition } from './content/definitions.js';
import { fenceJoinMask } from './crafting.js';
import type { MapDocumentV3, MapObjectInstance } from './map-document-v3.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';

export type ConnectedObjectFamily = string;
export const MANUAL_OBJECT_CONNECTION_TAG = 'studio.connection.manual';
const bootstrapCatalogue = parseRuleCatalogue({schemaVersion:1,families:tilesetsJson.flatMap<unknown>(t => t.ruleCatalogue?.families ?? [])});
const catalogueCache = new WeakMap<ReadonlyMap<string, TilesetContentDefinition>, RuleCatalogue>();
/** Legacy content without an envelope uses the committed compatibility catalogue.
 * An explicit empty catalogue is authoritative and disables joins. */
export function connectedObjectCatalogue(tilesets?: ReadonlyMap<string, TilesetContentDefinition>): RuleCatalogue {
  if (!tilesets) return bootstrapCatalogue;
  const cached = catalogueCache.get(tilesets); if (cached) return cached;
  const catalogues = [...tilesets.values()].flatMap(t => t.ruleCatalogue ? [t.ruleCatalogue] : []);
  const catalogue = catalogues.length ? parseRuleCatalogue({schemaVersion:1,families:catalogues.flatMap(c => c.families)}) : bootstrapCatalogue;
  catalogueCache.set(tilesets,catalogue); return catalogue;
}
function availableFamilies(catalogue: RuleCatalogue): readonly AvailableRuleFamily[] {
  return catalogue.families.filter((f): f is AvailableRuleFamily => f.kind === 'connect4' && !('unavailable' in f));
}
export function connectedObjectFamily(assetName: string, catalogue = bootstrapCatalogue): ConnectedObjectFamily | null {
  return availableFamilies(catalogue).find(f => f.members.assetIds.includes(assetName))?.id ?? null;
}
/** Live identities never infer membership from their artwork. */
export function connectedObjectDefinitionFamily(definition: ObjectContentDefinition | null | undefined, catalogue = bootstrapCatalogue): ConnectedObjectFamily | null {
  if (!definition) return null;
  const families = availableFamilies(catalogue);
  return (families.find(f => f.members.definitionIds.includes(definition.id))
    ?? families.find(f => f.members.tags.some(tag => definition.components.identity?.tags.includes(tag))))?.id ?? null;
}
const joinHeights = boundsJson.joins as Readonly<Record<string, { readonly height?: number } | undefined>>;
const tops = boundsJson.tops as Readonly<Record<string, number | undefined>>;
/** A wall taller than a person covers whoever stands behind it; a fence or hedge only reaches to the waist. */
export const connectedObjectIsTall = (family: ConnectedObjectFamily): boolean => joinHeights[family]?.height !== undefined;
export function connectedObjectIsExact(assetName: string, catalogue = bootstrapCatalogue): boolean {
  return availableFamilies(catalogue).some(f => f.members.exactAssetIds.includes(assetName));
}
export function connectedObjectResolvedFrame(family: ConnectedObjectFamily, mask: number, catalogue = bootstrapCatalogue, entropy = 0, season?: string) {
  const rule = catalogue.families.find(f => f.id === family && f.kind === 'connect4');
  return rule ? resolveRuleFrame(rule,mask,entropy,season) : null;
}
export function connectedObjectAsset(family: ConnectedObjectFamily, catalogue = bootstrapCatalogue): string {
  return connectedObjectResolvedFrame(family,0,catalogue)?.assetId ?? '';
}
export function connectedObjectFrame(family: ConnectedObjectFamily, mask: number, catalogue = bootstrapCatalogue): number {
  return connectedObjectResolvedFrame(family,mask,catalogue)?.frame ?? 0;
}

export interface ConnectedObjectCell {
  readonly tileX: number; readonly tileY: number; readonly elevation: number;
  readonly family: ConnectedObjectFamily; readonly space: string | number;
  readonly definition?: ObjectContentDefinition;
}
/** The neighbours a piece joins. Where slants count, one does only if the wall does not already go round that corner. */
export function joinMask(slants: boolean, tileX: number, tileY: number, connectsAt: (tileX: number, tileY: number) => boolean): number {
  const mask = fenceJoinMask(tileX, tileY, connectsAt);
  if (!slants) return mask;
  const slant = (bit: number, beside: number, x: number, y: number) => (mask & beside) === 0 && connectsAt(tileX + x, tileY + y) ? bit : 0;
  return mask | slant(JOIN_NORTH_EAST, JOIN_NORTH | JOIN_EAST, 1, -1) | slant(JOIN_SOUTH_EAST, JOIN_SOUTH | JOIN_EAST, 1, 1)
    | slant(JOIN_SOUTH_WEST, JOIN_SOUTH | JOIN_WEST, -1, 1) | slant(JOIN_NORTH_WEST, JOIN_NORTH | JOIN_WEST, -1, -1);
}
export function connectedObjectIndex(cells: readonly ConnectedObjectCell[], catalogue = bootstrapCatalogue): (cell: ConnectedObjectCell) => number {
  const key = (cell: ConnectedObjectCell, x = cell.tileX, y = cell.tileY) => `${cell.space}:${cell.elevation}:${x}:${y}`;
  const occupied = new Map<string, ConnectedObjectCell[]>();
  for (const cell of cells) { const k=key(cell); const at=occupied.get(k) ?? []; at.push(cell); occupied.set(k,at); }
  const families = new Map(availableFamilies(catalogue).map(f => [f.id,f]));
  return cell => joinMask(families.get(cell.family)?.topology === 'eight-way',cell.tileX,cell.tileY,(x,y) => (occupied.get(key(cell,x,y)) ?? []).some(neighbor => {
    const family = families.get(cell.family); if (!family) return false;
    if (cell.family !== neighbor.family && !family.compatibleFamilies.includes(neighbor.family)) return false;
    if (family.neighbourPredicate === 'same-family') return cell.family === neighbor.family;
    if (family.neighbourPredicate === 'matching-tags') return family.members.tags.some(tag => neighbor.definition?.components.identity?.tags.includes(tag));
    const connectsTo = cell.definition?.components.placement?.connectsTo;
    if (connectsTo === undefined) return true; // legacy map prefab / exact gate
    return connectsTo.some(id => id === neighbor.definition?.id || neighbor.definition?.components.identity?.tags.includes(id));
  }));
}

export function mapObjectConnectionFamily(prefab: MapPrefabDocumentV2, object: MapObjectInstance): ConnectedObjectFamily | null {
  if (prefab.placements.length !== 1 || (object.scale ?? 1) !== 1) return null;
  return connectedObjectFamily(prefab.placements[0]!.assetName);
}
/** The records connected-object topology reads; a whole map document satisfies this. */
export type MapObjectConnectionRecords = Pick<MapDocumentV3, 'id' | 'objects' | 'prefabs'>;
const mapConnections = new WeakMap<MapObjectConnectionRecords, ReadonlyMap<string,{family:ConnectedObjectFamily;mask:number}>>();
export function mapObjectConnectionMasks(document: MapObjectConnectionRecords): ReadonlyMap<string, {family:ConnectedObjectFamily;mask:number}> {
  const retained = mapConnections.get(document); if(retained)return retained;
  const prefabs=new Map(document.prefabs.map(prefab=>[prefab.id,prefab]));
  const cells=document.objects.flatMap(object=>{
    const prefab=prefabs.get(object.prefabId);
    const family=prefab ? mapObjectConnectionFamily(prefab,object):null;
    return object.enabled && family ? [{object,prefab:prefab!,tileX:object.tileX,tileY:object.tileY,
      // The way on a wall goes on as the floor of a deck, which lies flat and stands higher on the map.
      elevation:object.elevation+(tops[family]??0),family,space:`${document.id}:${tops[family]===undefined?object.layer:'top'}`}] : [];
  });
  const mask=connectedObjectIndex(cells);
  const result = new Map(cells.filter(cell=>!cell.prefab.tags.includes(MANUAL_OBJECT_CONNECTION_TAG) && !connectedObjectIsExact(cell.prefab.placements[0]!.assetName))
    .map(cell=>[cell.object.id,{family:cell.family,mask:mask(cell)}]));
  mapConnections.set(document,result); return result;
}

export const CONNECTED_OBJECT_LABELS: Readonly<Record<ConnectedObjectFamily,string>> = {
 wood_fence:'Wooden fence',white_fence:'White picket fence',hedge:'Hedge',
 wood_small_fence:'Small wooden fence',stone_fence:'Stone fence',stone_large_fence:'Large stone fence',
 garden_wall:'Garden wall, 3 steps high',garden_wall_ivy:'Garden wall with ivy',garden_wall_pier:'Garden wall pier',
 garden_wall_pier_lamp:'Garden wall pier with a lamp',garden_wall_gate_pier:'Garden gate pier with a lamp',
 garden_wall_buttress:'Garden wall with a buttress',garden_low_wall:'Low garden wall, 1 step high',garden_low_wall_pier:'Low garden wall pier',
 old_stone_wall:'Old stone wall, 6 steps high',old_stone_wall_ivy:'Old stone wall with ivy',old_stone_wall_buttress:'Old stone wall with a buttress',
 old_stone_wall_pier:'Old stone wall pier',old_stone_wall_pier_lamp:'Old stone wall pier with a lamp',
 old_stone_low_wall:'Low old stone wall, 2 steps high',old_stone_low_wall_pier:'Low old stone wall pier',
 camp_palisade:'Log wall of a camp',camp_palisade_broken:'Log wall of a camp, broken',camp_pen:'Rails of a pen',
 fortress_wall:'Fortress wall, 3 steps high',fortress_wall_pier:'Fortress wall, 3 steps high, pier',fortress_wall_broken:'Fortress wall, 3 steps high, broken',
 fortress_wall_snow:'Fortress wall, 3 steps high under Snow',fortress_wall_pier_lamp:'Fortress wall, 3 steps high, pier with a lamp',fortress_high_wall:'Fortress high wall, 5 steps high',
 fortress_high_wall_pier:'Fortress high wall, 5 steps high, pier',fortress_high_wall_broken:'Fortress high wall, 5 steps high, broken',fortress_high_wall_snow:'Fortress high wall, 5 steps high under Snow',
 fortress_low_wall:'Fortress low wall, 1 step high',fortress_low_wall_pier:'Fortress low wall, 1 step high, pier',fortress_low_wall_broken:'Fortress low wall, 1 step high, broken',
 fortress_low_wall_snow:'Fortress low wall, 1 step high under Snow',fortress_walk:'Fortress wall walk, 3 steps high',fortress_walk_snow:'Fortress wall walk, 3 steps high under snow',
 fortress_walk_open:'Fortress wall walk, floor of a deck without a parapet',fortress_walk_floor:'Fortress wall walk, floor of a deck',fortress_walk_open_snow:'Fortress wall walk, floor of a deck without a parapet under snow',fortress_walk_floor_snow:'Fortress wall walk, floor of a deck under snow',fortress_walk_span:'Fortress wall walk, floor over a gate or arcade',
 fortress_walk_span_snow:'Fortress wall walk, floor over a gate or arcade under snow',fortress_terrace_face:'Fortress Terrace Face, 1 Step',fortress_terrace_face_snow:'Fortress Terrace Face, 1 Step under Snow',
 fortress_terrace_face_high:'Fortress Terrace Face, 2 Steps',fortress_terrace_face_high_snow:'Fortress Terrace Face, 2 Steps under Snow',fortress_foot_rock:'Fortress Rocks at a Wall',
 fortress_foot_rock_snow:'Fortress Rocks at a Wall under Snow',fortress_foot_water:'Fortress Water Line at a Wall',fortress_foot_water_snow:'Fortress Water Line at a Wall under Snow',
 fortress_foot_lawn:'Fortress Grass at a Wall',fortress_foot_lawn_snow:'Fortress Grass at a Wall under Snow',palace_wall:'Palace wall, 2 steps high',
 palace_wall_pier:'Palace wall, 2 steps high, pier',palace_wall_broken:'Palace wall, 2 steps high, broken',palace_wall_snow:'Palace wall, 2 steps high under Snow',
 palace_wall_pier_lamp:'Palace wall, 2 steps high, pier with a lamp',palace_high_wall:'Palace high wall, 5 steps high',palace_high_wall_pier:'Palace high wall, 5 steps high, pier',
 palace_high_wall_broken:'Palace high wall, 5 steps high, broken',palace_high_wall_snow:'Palace high wall, 5 steps high under Snow',palace_low_wall:'Palace low wall, 1 step high',
 palace_low_wall_pier:'Palace low wall, 1 step high, pier',palace_low_wall_broken:'Palace low wall, 1 step high, broken',palace_low_wall_snow:'Palace low wall, 1 step high under Snow',
 palace_walk:'Palace wall walk, 3 steps high',palace_walk_snow:'Palace wall walk, 3 steps high under snow',palace_walk_open:'Palace wall walk, floor of a deck without a parapet',palace_walk_floor:'Palace wall walk, floor of a deck',
 palace_walk_open_snow:'Palace wall walk, floor of a deck without a parapet under snow',palace_walk_floor_snow:'Palace wall walk, floor of a deck under snow',palace_walk_span:'Palace wall walk, floor over a gate or arcade',palace_walk_span_snow:'Palace wall walk, floor over a gate or arcade under snow',
 palace_terrace_face:'Palace Terrace Face, 1 Step',palace_terrace_face_snow:'Palace Terrace Face, 1 Step under Snow',palace_terrace_face_high:'Palace Terrace Face, 2 Steps',
 palace_terrace_face_high_snow:'Palace Terrace Face, 2 Steps under Snow',palace_foot_rock:'Palace Rocks at a Wall',palace_foot_rock_snow:'Palace Rocks at a Wall under Snow',
 palace_foot_water:'Palace Water Line at a Wall',palace_foot_water_snow:'Palace Water Line at a Wall under Snow',palace_foot_lawn:'Palace Grass at a Wall',
 palace_foot_lawn_snow:'Palace Grass at a Wall under Snow',
 harbour_jetty:'Charred jetty',harbour_jetty_along:'Charred jetty, boards across the way',
};

/** Canonical palette entries have semantic one-cell geometry, independent of
 * how wide any source atlas crop happened to be. Gates remain separate objects. */
export function smartConnectedObjectPrefabs(prefabs: readonly MapPrefabDocumentV2[]): readonly MapPrefabDocumentV2[] {
 const groups=new Map<ConnectedObjectFamily,MapPrefabDocumentV2>();
 for(const prefab of prefabs) {
  const placement=prefab.placements.length===1?prefab.placements[0]:undefined;
  if(!placement||connectedObjectIsExact(placement.assetName))continue;
  const family=connectedObjectFamily(placement.assetName);if(!family)continue;
  if(!groups.has(family)||placement.assetName===connectedObjectAsset(family))groups.set(family,prefab);
 }
 return [...groups].map(([family,source])=>({
  ...source,id:`smart-${family.replaceAll('_','-')}`,title:CONNECTED_OBJECT_LABELS[family] ?? family,width:1,height:1,pivot:{tileX:0,tileY:0},
  tags:[...source.tags.filter(tag=>tag!==MANUAL_OBJECT_CONNECTION_TAG),'studio.smart-family'],
  placements:[{...source.placements[0]!,tileX:0,tileY:0,elevation:0,quarterTurns:0,flipX:false,
   ...(source.placements[0]!.assetName===connectedObjectAsset(family)?{visual:{kind:'variant' as const,name:'base',frameIndex:connectedObjectFrame(family,0)}}:{})}],
  cells:[{id:'cell-0',tileX:0,tileY:0,elevation:0,collisionMask:source.cells.some(cell=>cell.collisionMask!==0)?65535:0}],
 }));
}
