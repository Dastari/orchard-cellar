import {describe,it,expect} from 'vitest';
import {bootstrapContentRegistry,bootstrapContentRows} from './content/bootstrap-registry.js';
import {buildContentRegistry} from './content/registry.js';
import {HEARTH_INTERIORS,HEARTH_INTERIOR_ARRIVAL,HEARTH_INTERIOR_EXIT,hearthInteriorCollision,hearthInteriorNativePlacements,hearthInteriorFurnitureObstacles,hearthInteriorRescueTile,runtimeHearthInteriorForSpace} from './hearth-interiors.js';
import {hearthFurnitureCells,hearthFurniturePresentationAnchor} from './hearth-furniture-placement.js';
import {positionCollides} from './movement.js';
import {TILE_SIZE_FIXED} from './state.js';
import {runtimeSpacePortalPlans} from './content/runtime.js';
import {parseSpaceContentDefinition} from './content/world-definition.js';
import {roomPlanHomes} from './living/room-homes.js';

/** A house that is still written as a list of tiles; houses drawn from a floor plan have their own checks in village-room-plans.test.ts. */
const LISTED=65527;

describe('Willowharbour service interiors',()=>{
  it.each(HEARTH_INTERIORS)('$kind keeps entry, exit and service frontage connected with a full player body',interior=>{
    const collision=hearthInteriorCollision(interior.spaceId),unit=TILE_SIZE_FIXED;
    const center=(x:number,y:number)=>({x:(x+.5)*unit,y:(y+.5)*unit});
    const queue=[HEARTH_INTERIOR_ARRIVAL as {tileX:number;tileY:number}],seen=new Set([`${queue[0]!.tileX},${queue[0]!.tileY}`]);
    expect(positionCollides(center(queue[0]!.tileX,queue[0]!.tileY),collision)).toBe(false);
    for(let i=0;i<queue.length;i++){
      const current=queue[i]!;
      for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]] as const){
        const x=current.tileX+dx,y=current.tileY+dy,key=`${x},${y}`;
        if(seen.has(key)||x<0||y<0||x>=32||y>=32)continue;
        const start=center(current.tileX,current.tileY);let clear=true;
        for(let step=0;step<=unit;step++)if(positionCollides({x:start.x+dx*step,y:start.y+dy*step},collision)){clear=false;break;}
        if(clear){seen.add(key);queue.push({tileX:x,tileY:y});}
      }
    }
    for(const target of [HEARTH_INTERIOR_EXIT,interior.approach,interior.service])
      expect(seen.has(`${target.tileX},${target.tileY}`),JSON.stringify(target)).toBe(true);
    // A two-tile aisle runs from the south door up to where people are served.
    for(let y=interior.approach.tileY;y<=27;y++)for(const x of [15,16])expect(seen.has(`${x},${y}`),`${x},${y}`).toBe(true);
    const dx=interior.approach.tileX-interior.service.tileX,dy=interior.approach.tileY-interior.service.tileY;
    expect(dx*dx+dy*dy).toBeLessThanOrEqual(9);
    // Every carved room has a reachable point; disconnected furnished alcoves fail.
    for(const [left,top,right,bottom] of interior.rooms){
      expect([...seen].some(key=>{const [x,y]=key.split(',').map(Number);return x!>=left&&x!<=right&&y!>=top&&y!<=bottom;}),JSON.stringify([left,top,right,bottom])).toBe(true);
    }
  });
  it.each(HEARTH_INTERIORS)('$kind keeps three-course wall panels off playable floors',interior=>{
    const collision=hearthInteriorCollision(interior.spaceId);
    for(let y=0;y<31;y++)for(let x=0;x<32;x++){
      if(!collision.blocked[y*32+x]||collision.blocked[(y+1)*32+x])continue;
      for(let offset=0;offset<3;offset++){
        expect(y-offset).toBeGreaterThanOrEqual(0);
        expect(collision.blocked[(y-offset)*32+x],`wall at ${x},${y} over floor ${y-offset}`).toBe(1);
      }
    }
  });
  it.each(HEARTH_INTERIORS)('$kind places native furniture on room floors with supported tabletop decorations',interior=>{
    const map=hearthInteriorCollision(interior.spaceId),placements=hearthInteriorNativePlacements(interior);
    expect(new Set(interior.furniture.map(item=>item.id)).size).toBe(interior.furniture.length);
    for(const item of placements){
      for(const cell of hearthFurnitureCells(item))expect(map.blocked[cell.tileY*32+cell.tileX],item.id).toBe(0);
      expect(hearthFurniturePresentationAnchor(item,placements),item.id).not.toBeNull();
      if(item.shape.layer==='tabletop'){
        const parent=placements.find(candidate=>candidate.id===item.supportId)!;
        expect(parent.shape.tabletopSurface,item.id).toBeDefined();
        const surface=parent.shape.tabletopSurface!;
        const left=parent.tileX-Math.floor((parent.shape.width-1)/2)+surface.insetLeft;
        const top=parent.tileY-parent.shape.height+1+surface.insetTop;
        for(const cell of hearthFurnitureCells(item)){
          expect(cell.tileX).toBeGreaterThanOrEqual(left);expect(cell.tileX).toBeLessThan(left+surface.width);
          expect(cell.tileY).toBeGreaterThanOrEqual(top);expect(cell.tileY).toBeLessThan(top+surface.height);
        }
      }
    }
  });
  it.each(HEARTH_INTERIORS)('$kind keeps every fixed fixture base inside its room envelope',interior=>{
    const map=hearthInteriorCollision(interior.spaceId);
    for(const obstacle of hearthInteriorFurnitureObstacles(interior)){
      expect(obstacle).not.toBeNull();if(obstacle===null)continue;
      for(let y=Math.floor(obstacle.top/TILE_SIZE_FIXED);y<=Math.floor(obstacle.bottom/TILE_SIZE_FIXED);y++)
        for(let x=Math.floor(obstacle.left/TILE_SIZE_FIXED);x<=Math.floor(obstacle.right/TILE_SIZE_FIXED);x++)
          expect(map.blocked[y*map.width+x],`${interior.kind} fixture base ${x},${y}`).toBe(0);
    }
  });
  it.each(HEARTH_INTERIORS)('$kind centres tables on their rugs and lines sofas up with them',interior=>{
    const placements=hearthInteriorNativePlacements(interior);
    const bounds=(item:(typeof placements)[number])=>{
      const cells=hearthFurnitureCells(item),anchor=hearthFurniturePresentationAnchor(item,placements)!;
      return {cells,x:anchor.x,y:anchor.y-item.shape.height*8};
    };
    for(const item of placements.filter(item=>item.shape.layer==='standing')){
      const own=bounds(item);
      for(const rug of placements.filter(rug=>rug.shape.layer==='floor')){
        const mat=bounds(rug),covered=own.cells.filter(cell=>mat.cells.some(tile=>tile.tileX===cell.tileX&&tile.tileY===cell.tileY)).length;
        if(item.shape.tabletopSurface&&covered>0){
          expect(covered,`${item.id} hangs off ${rug.id}`).toBe(own.cells.length);
          expect([own.x,own.y],`${item.id} on ${rug.id}`).toEqual([mat.x,mat.y]);
        }
        const above=item.tileY===mat.cells[0]!.tileY-1&&item.shape.width>1&&item.shape.seatPoseOffsetPixels!==undefined;
        if(above&&Math.abs(own.x-mat.x)<16)expect(own.x,`${item.id} behind ${rug.id}`).toBe(mat.x);
      }
    }
  });
  it.each(HEARTH_INTERIORS)('$kind stands tall furniture against a wall and leaves its front open',interior=>{
    const map=hearthInteriorCollision(interior.spaceId),floor=(x:number,y:number)=>map.blocked[y*32+x]===0;
    for(const item of interior.furniture.filter(item=>/_(bed|cupboard|wardrobe|bookcase|bookshelf|hearth|cooking_range|washstand|bath)$/.test(item.kind))){
      // Beds are two tiles deep, so their headboard is one row further back. The furnisher displays one bed on the shop floor.
      const back=item.tileY-(item.kind.endsWith('bed')?2:1),display=interior.kind==='furnisher'&&item.kind==='furniture_townhouse_bed'&&item.tileX===12;
      if(!display)expect(floor(item.tileX,back),`${item.id} stands away from the wall`).toBe(false);
      expect(floor(item.tileX,item.tileY+1),`${item.id} faces a wall`).toBe(true);
    }
  });
  it('returns anyone saved inside a new wall to the doormat and leaves everyone else alone',()=>{
    const registry=bootstrapContentRegistry(),at=(tileX:number,tileY:number,spaceId=LISTED)=>({spaceId,x:(tileX+.5)*TILE_SIZE_FIXED,y:(tileY+.5)*TILE_SIZE_FIXED});
    expect(hearthInteriorRescueTile(registry,at(13,10))).toEqual(HEARTH_INTERIOR_ARRIVAL); // between two bedrooms
    expect(hearthInteriorRescueTile(registry,at(16,24))).toBeNull();
    expect(hearthInteriorRescueTile(registry,at(1,1,0))).toBeNull();
  });
  it('provides thirteen distinct town spaces and refuses unknown geometry',()=>{
    const planned=roomPlanHomes(bootstrapContentRegistry()).filter(row=>row.kind!=='room');
    expect(new Set([...HEARTH_INTERIORS,...planned].map(row=>row.spaceId)).size).toBe(13);
    expect(new Set([...HEARTH_INTERIORS,...planned].map(row=>row.kind)).size).toBe(13);
    expect(()=>hearthInteriorCollision(0)).toThrow('Unknown village interior');
  });
  it('preserves stable layout when the authored space and furniture object are renamed',()=>{
    const rows=bootstrapContentRows(),spaceRow=rows.find(row=>row.id==='space:willow_orchard_cottage')!;
    const objectRow=rows.find(row=>row.id==='object:furniture_rustic_dining_table')!;
    const space=JSON.parse(String(spaceRow.json)) as {id:string;portals:{fromSpace:string;toSpace:string}[]},object=JSON.parse(String(objectRow.json)) as {id:string};
    space.id='space:lantern_house';
    for(const portal of space.portals){
      if(portal.fromSpace==='space:willow_orchard_cottage')portal.fromSpace=space.id;
      if(portal.toSpace==='space:willow_orchard_cottage')portal.toSpace=space.id;
    }
    object.id='object:long_oak_table';
    const built=buildContentRegistry(rows.filter(row=>row.id!==spaceRow.id&&row.id!==objectRow.id).concat([
      {id:space.id,kind:'space',slug:'lantern_house',json:space},
      {id:object.id,kind:'object',slug:'long_oak_table',json:object},
    ]));
    expect(built.report.errors).toEqual([]);
    const interior=runtimeHearthInteriorForSpace(built.registry,LISTED);
    expect(interior).toMatchObject({name:'Applewood Cottage',spaceId:LISTED,kind:'orchard-cottage'});
    expect(interior?.furniture.find(item=>item.kind==='furniture_rustic_dining_table')?.definitionId)
      .toBe('object:long_oak_table');
    expect(hearthInteriorCollision(built.registry,LISTED)?.blocked).toEqual(hearthInteriorCollision(LISTED).blocked);
  });
  it('fails neutral for missing, retired, or ambiguous authored furniture',()=>{
    const base=bootstrapContentRegistry(),original=base.objects.get('object:furniture_rustic_dining_table')!;
    const missingObjects=new Map(base.objects);missingObjects.delete(original.id);
    expect(runtimeHearthInteriorForSpace({...base,objects:missingObjects},LISTED)).toBeNull();
    expect(hearthInteriorCollision({...base,objects:missingObjects},LISTED)).toBeNull();
    const retiredObjects=new Map(base.objects);retiredObjects.set(original.id,{...original,retired:true});
    expect(runtimeHearthInteriorForSpace({...base,objects:retiredObjects},LISTED)).toBeNull();
    const ambiguousObjects=new Map(base.objects);ambiguousObjects.set('object:duplicate_table',{...original,id:'object:duplicate_table'});
    expect(runtimeHearthInteriorForSpace({...base,objects:ambiguousObjects},LISTED)).toBeNull();
  });
});


describe('complete Willowharbour interior catalogue',()=>{
  // Owner rule, 2026-12-22: anything standing in a house is something the player can make too.
  it('only furnishes houses with things that have a recipe and a materials list',()=>{
    const registry=bootstrapContentRegistry(),recipes=new Set([...registry.recipes.values()].filter(recipe=>!recipe.retired).map(recipe=>recipe.output.item));
    const missing=new Set<string>();
    for(const interior of HEARTH_INTERIORS)for(const {definitionId} of interior.furniture){
      const item=registry.objects.get(definitionId as `object:${string}`)?.components.placement?.item;
      if(!item||!recipes.has(item))missing.add(definitionId);
    }
    expect([...missing]).toEqual([]);
  });
  it.each(HEARTH_INTERIORS)('$kind has a bidirectional authored exterior door and safe arrival',interior=>{
    const registry=bootstrapContentRegistry(),portals=runtimeSpacePortalPlans(registry);
    const incoming=portals.filter(portal=>portal.toSpaceId===interior.spaceId);
    const outgoing=portals.filter(portal=>portal.fromSpaceId===interior.spaceId);
    expect(incoming).toHaveLength(1);expect(outgoing).toHaveLength(1);
    const entrance=incoming[0]!,exit=outgoing[0]!;
    expect(entrance.fromSpaceId).toBe(exit.toSpaceId);
    expect([entrance.toTileX,entrance.toTileY]).toEqual([interior.arrival.tileX,interior.arrival.tileY]);
    expect([exit.fromTileX,exit.fromTileY]).toEqual([interior.exit.tileX,interior.exit.tileY]);
    expect([exit.toTileX,exit.toTileY]).toEqual([entrance.fromTileX,entrance.fromTileY+1]);
    // The doorway is drawn on the last floor row, so its threshold must be the exit tile (BUG-134).
    const collision=hearthInteriorCollision(interior.spaceId),floor=(tileY:number)=>collision.blocked[tileY*collision.width+exit.fromTileX]===0;
    expect(floor(exit.fromTileY)).toBe(true);expect(floor(exit.fromTileY+1)).toBe(false);
    expect(positionCollides({x:(entrance.toTileX+.5)*TILE_SIZE_FIXED,y:(entrance.toTileY+.5)*TILE_SIZE_FIXED},hearthInteriorCollision(interior.spaceId))).toBe(false);
  });
  it('gives compact houses domestic rooms and a broad conservatory its own planted floor',()=>{
    const registry=bootstrapContentRegistry();
    for(const kind of ['garden-cottage','orchard-cottage']){
      const interior=HEARTH_INTERIORS.find(room=>room.kind===kind)!;
      expect(interior.rooms.length).toBeGreaterThanOrEqual(5);
      for(const role of ['bed','bath','cooking_range','dining_table'])
        expect(interior.furniture.some(item=>item.kind.endsWith(`_${role}`)),`${kind}: ${role}`).toBe(true);
      const footprint=hearthInteriorCollision(interior.spaceId).blocked.filter(blocked=>!blocked).length;
      const inn=hearthInteriorCollision(65520);
      expect(footprint).toBeLessThan(inn.blocked.filter(blocked=>!blocked).length);
    }
    const conservatory=[...registry.spaces.values()].find(space=>space.hearthInterior?.[0]==='p')!;
    expect(conservatory.hearthInteriorFloors?.filter(region=>region.style==='soil')).toHaveLength(4);
  });
  it('resolves explicit native barrel art when its compact fingerprint collides, but rejects duplicate native art',()=>{
    const base=bootstrapContentRegistry(),barn=HEARTH_INTERIORS.find(room=>room.kind==='barn')!;
    expect(barn.furniture.some(item=>item.definitionId==='object:barrel'&&item.objectTag==='container.barrel')).toBe(true);
    const barrel=base.objects.get('object:barrel')!,objects=new Map(base.objects);
    objects.set('object:duplicate_barrel',{...barrel,id:'object:duplicate_barrel'});
    expect(runtimeHearthInteriorForSpace({...base,objects},barn.spaceId)).toBeNull();
  });
  it('names furniture by a short code that outdoor art cannot take away',()=>{
    const base=bootstrapContentRegistry(),house=HEARTH_INTERIORS.find(room=>room.spaceId===LISTED)!,objects=new Map(base.objects);
    const code=(asset:string)=>{let hash=2166136261;for(const c of asset){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}return (hash>>>4)%1296;};
    const post=objects.get('object:village_bollard')!,wanted=code(`prop_cf_${house.furniture[0]!.kind}`);
    let n=0;while(code(`prop_village_clash_${n}`)!==wanted)n++;
    objects.set('object:village_clash',{...post,id:'object:village_clash',components:{...post.components,sprite:{...post.components.sprite!,asset:`prop_village_clash_${n}`}}});
    expect(runtimeHearthInteriorForSpace({...base,objects},house.spaceId)).toEqual(house);
  });
  it('rejects unknown materials and invalid floor-region bounds',()=>{
    const rows=bootstrapContentRows(),row=rows.find(entry=>entry.id==='space:willow_garden_cottage')!;
    const space=JSON.parse(String(row.json));
    expect(()=>parseSpaceContentDefinition({...space,hearthInteriorFloors:[{bounds:[1,1,2,2],style:'unknown'}]})).toThrow('unknown interior floor style');
    const changed={...space,hearthInteriorFloors:[{bounds:[1,1,33,2],style:'stone'}]};
    expect(buildContentRegistry(rows.map(entry=>entry.id===row.id?{...entry,json:changed}:entry)).report.errors)
      .toContainEqual(expect.objectContaining({path:'hearthInteriorFloors[0]',code:'invalid_world_definition'}));
  });
});
