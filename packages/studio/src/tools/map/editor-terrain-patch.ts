import {
  SURVIVAL_BIOMES, TERRAIN_MATERIAL_DEFINITIONS, resolvedMapCellAt, 
  mapDocumentUsesSurvivalIslandBase, survivalBiomeAt, survivalBiomeAllowsHorseJump,
  expandStairRun, stairRunValid, survivalDirtTerraceAt, survivalDirtCliffRoleAt, SURVIVAL_DIRT_CLIFF_ROLES, surfaceFamilyIndex,
  type CellPart, type MapDocumentV2, type MapDocumentV3, type MapDocumentV3CellOverride, type MapSurfaceKind, type SurvivalBiome, type TerrainTransition,
} from '@orchard/sim';
import type { TerrainArray } from '@orchard/engine/terrain';
import { mapGeneratedBaseTerrainKey } from './editor-terrain-derivatives.js';

const surfaceBiome = (surface: MapSurfaceKind): SurvivalBiome => surface==='water'?'freshwater'
  :surface==='sand'?'beach':surface==='stone'||surface==='cave_floor'?'highland':surface==='dirt'?'dirt_terrace':'plains';

type Writable<T> = { -readonly [K in keyof T]: T[K] };
/** A private copy of the terrain whose tiles may be written: nothing else holds its arrays. */
export function writableMapEditorTerrain(previous: TerrainArray, document: MapDocumentV3): TerrainArray {
  const length=previous.width*previous.height;
  const authoredSurfaces=previous.authoredSurfaces?.slice()??Array.from(previous.biomes,index=>{
    const biome=SURVIVAL_BIOMES[index];
    return (biome==='water'||biome==='freshwater'||biome==='waterfall'||biome==='oasis_water'?'water'
      :biome==='beach'||biome==='desert_shore'||biome==='black_beach'?'sand'
      :biome==='highland'||biome==='ridge'||biome==='desert_ridge'||biome==='coastal_cliff'?'stone'
      :biome==='dirt_terrace'||biome==='dirt_ridge'?'dirt':'grass') as MapSurfaceKind;
  });
  return {...previous,
    elevations:previous.elevations.slice(),biomes:previous.biomes.slice(),blocked:previous.blocked.slice(),
    horseJumpableTerrain:previous.horseJumpableTerrain.slice(),dirtTerraces:previous.dirtTerraces.slice(),dirtCliffRoles:previous.dirtCliffRoles.slice(),
    cliffFamilyIds:[...(previous.cliffFamilyIds??[document.defaultCliffFamily??'stone_1'])],
    cliffFamilies:previous.cliffFamilies?.slice()??new Uint8Array(length).fill(1),
    surfaceFamilies:previous.surfaceFamilies?.slice()??new Uint8Array(length).fill(surfaceFamilyIndex(document.defaultSurfaceFamily??'grass_1')),
    terrainOverrides:previous.terrainOverrides?.slice()??(Array(length).fill(null) as null[]),
    ledges:previous.ledges?.slice()??new Uint8Array(length),authoredSurfaces,
    ...(previous.authoredFarmland?{authoredFarmland:previous.authoredFarmland.slice()}:{}),
    ...(previous.cellParts?{cellParts:new Map(previous.cellParts)}:{}),
    raisedTerrainCollisionClassified:true};
}
/** Writes tiles of a document into a writable terrain. `cellOf` is what the document says of a tile, or nothing.
 * False when the terrain cannot hold them, because it would need more kinds of cliff than it has room for. */
export function writeMapEditorTerrainCells(terrain: TerrainArray, document: MapDocumentV3, points: readonly {readonly tileX:number;readonly tileY:number}[],
  cellOf: (key: string) => MapDocumentV3CellOverride | undefined): boolean {
  const target=terrain as Writable<TerrainArray>, familyIds=target.cliffFamilyIds as string[], cells: Record<string, MapDocumentV3CellOverride>={};
  const doc={...document,schemaVersion:2,cells} as unknown as MapDocumentV2, generated=mapDocumentUsesSurvivalIslandBase(document);
  for(const {tileX,tileY} of points) {
    const index=tileY*target.width+tileX,key=`${tileX},${tileY}`,semantic=cellOf(key);
    if(semantic!==undefined)cells[key]=semantic;
    const cell=resolvedMapCellAt(doc,tileX,tileY);
    const surface=cell.feature==='river'?'water':cell.feature==='path'?'dirt':cell.surface;
    const hasSurface=semantic?.surface!==undefined||semantic?.feature!==undefined;
    const biome=semantic?.biome??(hasSurface?surfaceBiome(surface):generated?survivalBiomeAt(target.seed,tileX,tileY):document.baseBiome??surfaceBiome(surface));
    target.elevations[index]=cell.elevation;target.biomes[index]=Math.max(0,SURVIVAL_BIOMES.indexOf(biome));
    target.blocked[index]=cell.collision==='force_block'||(cell.collision!=='force_walk'&&(cell.ledge||!TERRAIN_MATERIAL_DEFINITIONS[cell.surface].walkable||cell.feature==='river'))?1:0;
    target.horseJumpableTerrain[index]=survivalBiomeAllowsHorseJump(biome)?1:0;
    if(!familyIds.includes(cell.cliffFamily))familyIds.push(cell.cliffFamily);
    if(familyIds.length>255)return false;
    target.cliffFamilies![index]=familyIds.indexOf(cell.cliffFamily)+1;target.surfaceFamilies![index]=surfaceFamilyIndex(cell.surfaceFamily);
    (target.terrainOverrides as (typeof cell.terrainOverride)[])[index]=cell.terrainOverride;target.ledges![index]=Number(cell.ledge);
    if(cell.parts.length>0)((target.cellParts??=new Map()) as Map<number,readonly CellPart[]>).set(index,cell.parts);else (target.cellParts as Map<number,readonly CellPart[]>|undefined)?.delete(index);
    (target.authoredSurfaces as MapSurfaceKind[])[index]=cell.surface;
    if(cell.feature==='farmland')target.authoredFarmland??=new Uint8Array(target.width*target.height);
    if(target.authoredFarmland)target.authoredFarmland[index]=Number(cell.feature==='farmland');
    target.dirtTerraces[index]=generated?Number(survivalDirtTerraceAt(target.seed,tileX,tileY)):0;
    target.dirtCliffRoles[index]=generated?SURVIVAL_DIRT_CLIFF_ROLES.indexOf(survivalDirtCliffRoleAt(target.seed,tileX,tileY)):0;
    if(hasSurface||semantic?.biome!==undefined){target.dirtTerraces[index]=0;target.dirtCliffRoles[index]=0;}
    if(surface==='dirt')target.dirtTerraces[index]=1;
  }
  return true;
}

/** Every flight of a map, as the full compilation lists them. */
const flightsOf = (document: MapDocumentV3): TerrainTransition[] => [...document.transitions,
  ...(document.stairRuns ?? []).flatMap(run => stairRunValid(run) ? expandStairRun(run) : [])];
/** The tiles a flight that came or went is drawn on, with the walls beside it. */
function flightTilesChanged(document: MapDocumentV3, before: readonly TerrainTransition[], after: readonly TerrainTransition[]): {tileX:number;tileY:number}[] {
  const keyed=(flights: readonly TerrainTransition[]) => new Map(flights.map(flight => [JSON.stringify(flight), flight]));
  const was=keyed(before), is=keyed(after), tiles=new Map<string,{tileX:number;tileY:number}>();
  for(const [key, flight] of [...was, ...is]) {
    if(was.has(key)&&is.has(key))continue;
    const [top,bottom]=[flight.upperTileY,flight.lowerTileY].sort((a,b)=>a-b) as [number,number];
    const [left,right]=[flight.upperTileX,flight.lowerTileX].sort((a,b)=>a-b) as [number,number];
    for(let tileY=Math.max(0,top-1);tileY<=Math.min(document.height-1,bottom+1);tileY+=1)
      for(let tileX=Math.max(0,left-1);tileX<=Math.min(document.width-1,right+1);tileX+=1)tiles.set(`${tileX},${tileY}`,{tileX,tileY});
  }
  return [...tiles.values()];
}

/** Copy-on-write visual channels. Shared semantic resolution owns tile rules;
 * this path only replaces changed cells and never mutates the generator cache. */
export function patchMapEditorTerrain(previous: TerrainArray, before: MapDocumentV3, after: MapDocumentV3):
  {terrain:TerrainArray; changed:readonly {tileX:number;tileY:number}[]}|null {
  if(before.id!==after.id || mapGeneratedBaseTerrainKey(before)!==mapGeneratedBaseTerrainKey(after))return null;
  const keys=[...new Set([...Object.keys(before.cells),...Object.keys(after.cells)])]
    .filter(key=>JSON.stringify(before.cells[key])!==JSON.stringify(after.cells[key]));
  if(keys.length>4096)return null;
  const changed=keys.map(key=>{const [x,y]=key.split(',');return {tileX:Number(x),tileY:Number(y)};});
  const terrain=writableMapEditorTerrain(previous,after);
  if(!writeMapEditorTerrainCells(terrain,after,changed,key=>after.cells[key]))return null;
  const stairs=JSON.stringify(before.transitions)!==JSON.stringify(after.transitions)||JSON.stringify(before.stairRuns)!==JSON.stringify(after.stairRuns);
  if(!stairs)return {changed,terrain:{...terrain,version:after.revision}};
  const terrainTransitions=flightsOf(after),seen=new Set(keys);
  return {terrain:{...terrain,terrainTransitions,version:after.revision},
    changed:[...changed,...flightTilesChanged(after,flightsOf(before),terrainTransitions).filter(({tileX,tileY})=>!seen.has(`${tileX},${tileY}`))]};
}
