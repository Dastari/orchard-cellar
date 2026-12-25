import {daylightHoursAtTick} from './celestial-lighting.js';
import {authorityDayProgress,clockMinutesAtDayProgress} from './time.js';
import type {MapDocumentV3} from './map-document-v3.js';
export const STREETLAMP_DEFINITION='object:hearth_streetlamp';
/** The town lamp players can switch: it becomes a world row (`mapStreetlampPlans`). */
export const STREETLAMP_ASSET='prop_cf_hearth_streetlamp';
/** Lamps that are only drawn from the map. Nobody switches them; they follow the clock like a town lamp left on `auto`. */
const SCENERY_LAMP_ASSETS:ReadonlySet<string>=new Set(['prop_village_lamp_quay','prop_village_lamp_yard','prop_village_lamp_garden','structure_village_lighthouse',
 'prop_isle_old_oak','prop_isle_stone_door','prop_isle_stone_door_top','prop_isle_wagon',
 'prop_isle_farm_gate','prop_isle_root_cellar','prop_isle_grave_lamp','prop_isle_fin_hut','prop_isle_ferry_bell','prop_isle_ferry','prop_isle_spire',
 'prop_house_pale_lamp','prop_house_old_lamp',
 'prop_garden_wall_pier_lamp','prop_garden_wall_gate_pier',
 'prop_old_stone_wall_pier_lamp','prop_old_stone_gate_pier','prop_old_stone_gate_pier_bell',
 'prop_willow_street_lamp','prop_willow_quay_lamp','prop_willow_crook_lamp','prop_willow_fountain','prop_willow_old_willow','building_willow_lighthouse',
 'building_star_tower','prop_star_tower_lantern',
 'building_willow_smithy','building_willow_workshop','building_willow_coal_shed','building_willow_brick_stack','building_willow_pole_hut','prop_willow_charcoal_mound',
 'building_farmers_union_hall','prop_farmers_union_steelyard',
 'building_ashguard_hall','prop_ashguard_notices','prop_ashguard_brazier','prop_ashguard_lantern','prop_ashguard_ring_1','prop_ashguard_ring_8',
 'building_sunken_court','prop_sunken_court_lamp','prop_sunken_court_candles',
 'building_wood_lodge','building_wood_lodge_lookout',
 'prop_fortress_wall_pier_lamp','prop_fortress_tower_round','prop_fortress_tower_cone','prop_fortress_tower_slim','prop_fortress_tower_wide','prop_fortress_tower_square',
 'prop_fortress_tower_square_cap','prop_fortress_gatehouse','prop_fortress_gate','prop_fortress_gate_shut','prop_fortress_gate_side','prop_fortress_walk_gate',
 'prop_fortress_wall_window','prop_fortress_wall_light','prop_palace_wall_pier_lamp','prop_palace_tower_round','prop_palace_tower_cone','prop_palace_tower_slim',
 'prop_palace_tower_wide','prop_palace_tower_square','prop_palace_tower_square_cap','prop_palace_gatehouse','prop_palace_gate','prop_palace_gate_shut',
 'prop_palace_gate_side','prop_palace_walk_gate','prop_palace_wall_window','prop_palace_wall_light',
 'prop_bridge_lantern_far','prop_bridge_lantern_near','prop_bridge_lantern_side']);
/** True for map art with a `base` and an `on` drawing that the time of day chooses between. */
export const isClockLampAsset=(assetName:string):boolean=>assetName===STREETLAMP_ASSET||SCENERY_LAMP_ASSETS.has(assetName);
export type StreetlampMode='auto'|'on'|'off';
/** Reserved world_placeable identity range for map-materialized town lamps. */
export const STREETLAMP_ID_BASE=3_400_000_000n;
const STREETLAMP_GRID=512;
/** True for the reserved identities `settleTownStreetlamps` inserts under world authority. */
export function isMaterializedStreetlampId(id:bigint):boolean{
 return id>=STREETLAMP_ID_BASE&&id<STREETLAMP_ID_BASE+BigInt(STREETLAMP_GRID*STREETLAMP_GRID);
}
export function streetlampState(stateJson:string,calendarTick:bigint):{lit:boolean;stateJson:string}{
 const state=JSON.parse(stateJson) as {mode?:unknown};
 const mode=state.mode??'auto';
 if(!['auto','on','off'].includes(String(mode)))throw new Error('Invalid streetlamp mode');
 const minutes=clockMinutesAtDayProgress(authorityDayProgress(calendarTick));
 const {sunrise,sunset}=daylightHoursAtTick(calendarTick);
 const clockHours=minutes/60;
 const lit=mode==='on'||(mode==='auto'&&(clockHours>=sunset||clockHours<sunrise));
 return {lit,stateJson:JSON.stringify({mode,lit})};
}
export interface StreetlampPlan {readonly id:bigint;readonly tileX:number;readonly tileY:number;readonly objectId:string}
/** The document fields the plans read: a whole document, or the server's static view (static world S3b). */
export type StreetlampPlanSource=Pick<MapDocumentV3,'objects'|'prefabs'>;
const plansCache=new WeakMap<StreetlampPlanSource,readonly StreetlampPlan[]>();
/** Stable reserved coordinate identities; lamp locations are authored on the map. */
export function mapStreetlampPlans(document:StreetlampPlanSource):readonly StreetlampPlan[]{
 const cached=plansCache.get(document);if(cached)return cached;
 const prefabs=new Map(document.prefabs.map(p=>[p.id,p]));
 const plans:StreetlampPlan[]=[];
 for(const object of document.objects){
  if(!object.enabled)continue;
  const prefab=prefabs.get(object.prefabId);
  if(!prefab?.placements.some(p=>p.assetName===STREETLAMP_ASSET))continue;
  // Town lamp prefabs contain one unrotated, pivot-aligned native fixture.
  if(object.quarterTurns!==0||object.flipX||(object.scale??1)!==1||prefab.revision!==object.prefabRevision||prefab.placements.length!==1)throw new Error(`Unsupported streetlamp transform: ${object.id}`);
  const p=prefab.placements[0]!;
  if(p.quarterTurns!==0||p.flipX)throw new Error(`Unsupported streetlamp placement transform: ${object.id}`);
  const tileX=object.tileX+p.tileX-prefab.pivot.tileX,tileY=object.tileY+p.tileY-prefab.pivot.tileY;
  if(tileX<0||tileY<0||tileX>=STREETLAMP_GRID||tileY>=STREETLAMP_GRID||!Number.isInteger(tileX)||!Number.isInteger(tileY))throw new Error('Streetlamp outside reserved map grid');
  plans.push({id:STREETLAMP_ID_BASE+BigInt(tileY*STREETLAMP_GRID+tileX),tileX,tileY,objectId:object.id});
 }
 if(new Set(plans.map(p=>p.id)).size!==plans.length)throw new Error('Duplicate streetlamp position');
 plansCache.set(document,plans);return plans;
}
