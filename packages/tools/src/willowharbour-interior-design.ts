/** Deliberate room programmes, not random furnishing density. Native tile units.
 *
 * Each plan follows its building outside: the front room opens at the shared door (16,27), wings sit on the
 * side they have outdoors, and private rooms lie behind the front room through a real doorway.
 *
 * House rules, checked by `hearth-interiors.test.ts`:
 * - beds, storage, stoves, washstands, bookcases and hearths stand against a north wall;
 * - all seating art faces south, so chairs, armchairs and sofas go north of (or beside) their table and stools south;
 * - a table on a rug, and a sofa or bench behind one, centre themselves on it (`hearthInteriorNativePlacements`).
 */
import {readFileSync,writeFileSync} from 'node:fs';
import {bootstrapContentRegistry,HEARTH_INTERIORS} from '@orchard/sim';
type Bounds=readonly[number,number,number,number];
type Tile=readonly[number,number];
type Fixture=readonly[string,number,number,number?];
interface Design {
  readonly rooms:readonly Bounds[];readonly fixtures:readonly Fixture[];readonly windows:readonly Tile[];
  readonly floors?:readonly {readonly bounds:Bounds;readonly style:'townhouse'|'stone'|'soil'}[];
  /** Where the keeper stands, and where a customer stands to be served. */
  readonly service:Tile;readonly approach:Tile;
}
const r=(kind:string,x:number,y:number):Fixture=>[`furniture_rustic_${kind}`,x,y];
const t=(kind:string,x:number,y:number):Fixture=>[`furniture_townhouse_${kind}`,x,y];
/** Fixed props anchor on the top edge of their tile, so small ones are stored a row lower than the tile they stand on. */
const f=(kind:string,x:number,y:number):Fixture=>[kind,x,kind==='barrel'||kind==='farm_potted_flowers'?y+1:y];
/** Native lower base (half width, depth) of props that are not residence furniture. */
const FIXED:Readonly<Record<string,readonly[number,number]>>={
  farm_hay_stack:[14,12],farm_hay_bale:[12,8],farm_potted_flowers:[7,6],workbench:[16,10],barrel:[7,8],anvil:[10,8],
};
const barrels=(...tiles:readonly Tile[])=>tiles.map(([x,y])=>f('barrel',x,y));
/** Long table: chairs behind it, stools in front. */
const dining=(x:number,y:number):Fixture[]=>[r('dining_table',x,y),r('chair',x-1,y-2),r('chair',x+1,y-2),r('stool',x-1,y+1),r('stool',x+1,y+1)];
/** Sofa behind a rug, a low table in the middle and an armchair at each side. */
const lounge=(x:number,y:number):Fixture[]=>[t('patterned_rug',x,y),t('side_table',x,y),t('loveseat',x,y-3),t('armchair',x-2,y-1),t('armchair',x+2,y-1)];
/** Six tiles of north wall, bed in the outer corner: bed, lamp, cupboard, desk. */
const bedroom=(x:number,y:number):Fixture[]=>[r('bed',x,y+1),r('standing_lamp',x+1,y),r('cupboard',x+2,y),r('writing_table',x+4,y),r('stool',x+4,y+1),r('runner',x+1,y+2)];
const bedroomEast=(x:number,y:number):Fixture[]=>[r('bed',x+5,y+1),r('standing_lamp',x+4,y),r('cupboard',x+2,y),r('writing_table',x,y),r('stool',x,y+1),r('runner',x+3,y+2)];
const bathroom=(x:number,y:number,width:number):Fixture[]=>[t('washstand',x,y),t('wall_mirror',x,y+1),t('bath',x+width-2,y),t('round_rug',x+width-3,y+3),t('flower_planter',x+width-1,y+4)];

export const WILLOW_INTERIOR_DESIGNS:Readonly<Record<string,Design>>={
 // Central gable and two matching wings: common room, kitchen behind it, two private rooms in each wing.
 inn:{rooms:[[9,13,23,27],[12,4,20,8],[18,9,19,12],[2,12,7,16],[8,14,8,15],[2,20,7,25],[8,22,8,23],[25,12,30,16],[24,14,24,15],[25,20,30,25],[24,22,24,23]],
  fixtures:[
   t('washstand',12,4),r('cooking_range',15,4),r('cooking_range',16,4),r('cupboard',17,4),...barrels([19,4],[20,4],[12,8],[13,8]),r('writing_table',15,7),
   r('cupboard',9,13),r('cupboard',11,13),...barrels([13,13],[14,13]),t('cabinet',9,16),t('cabinet',11,16),t('cabinet',13,16),
   r('hearth',21,13),r('runner',21,14),r('standing_lamp',23,13),r('standing_lamp',17,13),
   ...dining(12,20),...dining(20,20),...dining(12,25),...dining(20,25),r('potted_fern',9,27),r('potted_fern',23,27),
   ...bedroom(2,12),r('potted_fern',2,16),...bedroom(2,20),f('farm_potted_flowers',2,25),
   ...bedroomEast(25,12),t('flower_planter',30,16),
   r('bed',30,21),r('cupboard',27,20),r('bookshelf',26,20),r('bookshelf',25,20),r('runner',28,22),r('standing_lamp',30,25)],
  windows:[[14,4],[16,13],[7,12],[7,20],[25,12],[29,20]],floors:[{bounds:[12,4,20,8],style:'stone'}],service:[14,15],approach:[14,18]},
 // Gable on the right, long wing on the left: library hall, reading room in the wing, two rooms behind.
 guild:{rooms:[[12,13,23,27],[2,16,10,24],[11,19,11,20],[11,4,16,8],[15,9,16,12],[19,4,24,8],[22,9,23,12]],
  fixtures:[
   t('bookcase',12,13),r('bookshelf',14,13),t('bookcase',17,13),t('bookcase',19,13),r('bookshelf',21,13),r('writing_table',17,16),t('cabinet',19,16),
   ...dining(13,23),...dining(21,23),r('standing_lamp',12,17),r('standing_lamp',23,17),r('potted_fern',12,27),r('potted_fern',23,27),
   t('bookcase',2,16),t('bookcase',4,16),t('bookcase',7,16),t('bookcase',9,16),...lounge(6,22),t('floor_lamp',2,20),r('potted_fern',2,24),r('potted_fern',10,24),
   ...bedroom(11,4),r('potted_fern',11,8),
   t('bed',23,5),t('wardrobe',21,4),r('writing_table',19,4),r('stool',19,5),r('runner',21,6),t('floor_lamp',24,8),r('potted_fern',19,8)],
  windows:[[6,16],[16,4],[19,4]],service:[18,15],approach:[18,18]},
 // Gable on the left, wing on the right: shop, storeroom in the wing, bedroom and kitchen behind.
 'general-store':{rooms:[[10,13,21,27],[23,16,30,23],[22,19,22,20],[9,4,14,8],[13,9,14,12],[17,4,22,8],[18,9,19,12]],
  fixtures:[
   r('cupboard',10,13),...barrels([12,13]),r('cupboard',15,13),...barrels([17,13]),r('cupboard',20,13),r('writing_table',14,16),t('cabinet',16,16),r('writing_table',18,16),
   ...barrels([10,19],[11,19],[10,20],[10,23],[11,23],[10,24]),f('farm_potted_flowers',21,22),f('farm_potted_flowers',21,23),f('farm_potted_flowers',21,24),
   t('flower_planter',19,22),t('flower_planter',19,24),r('bench',12,26),r('standing_lamp',10,27),r('standing_lamp',21,27),
   r('cupboard',23,16),r('cupboard',25,16),r('writing_table',27,16),r('stool',27,17),r('standing_lamp',30,16),
   ...barrels([30,20],[30,21],[29,21],[30,22],[23,23],[24,23],[24,22],[26,23]),
   ...bedroom(9,4),r('potted_fern',9,8),
   r('cooking_range',17,4),t('washstand',18,4),t('cabinet',20,4),t('side_table',20,7),r('stool',19,7),r('stool',22,7)],
  windows:[[28,16],[13,4],[18,4]],floors:[{bounds:[17,4,22,8],style:'stone'}],service:[16,15],approach:[16,18]},
 // Gable on the right, wing on the left: shop and sample furniture, timber workroom in the wing, two rooms behind.
 carpenter:{rooms:[[11,13,22,27],[2,16,9,23],[10,19,10,20],[11,4,16,8],[15,9,16,12],[19,4,24,8],[21,9,22,12]],
  fixtures:[
   r('cupboard',11,13),r('bookshelf',13,13),r('cupboard',17,13),r('standing_lamp',20,13),t('cabinet',17,16),r('writing_table',19,16),
   f('workbench',13,18),f('workbench',13,22),...barrels([11,24],[11,25]),...dining(20,23),r('potted_fern',11,27),r('potted_fern',22,27),
   f('workbench',4,17),f('workbench',7,17),r('bookshelf',2,16),r('bench',3,20),r('bench',6,20),...barrels([2,22],[2,23],[3,23]),r('bench',6,23),r('standing_lamp',9,16),
   ...bedroom(11,4),r('potted_fern',11,8),
   r('bed',24,5),r('standing_lamp',23,4),r('cupboard',21,4),t('washstand',19,4),r('runner',22,6),...barrels([19,8])],
  windows:[[19,13],[5,16],[16,4],[20,4]],service:[18,15],approach:[18,18]},
 // Gable on the left, stone forge wing on the right: shop, forge, two rooms behind.
 smith:{rooms:[[9,13,20,27],[23,15,30,24],[21,18,22,20],[8,4,13,8],[12,9,13,12],[17,4,22,8],[19,9,20,12]],
  fixtures:[
   r('cupboard',9,13),r('standing_lamp',11,13),r('cupboard',14,13),...barrels([18,13]),t('cabinet',14,16),r('writing_table',16,16),
   r('woven_rug',11,23),t('side_table',11,23),r('bench',11,20),r('stool',9,22),r('stool',13,22),f('workbench',18,22),...barrels([20,25],[20,26]),r('potted_fern',9,27),
   r('hearth',24,15),r('hearth',28,15),f('anvil',25,19),f('workbench',28,20),...barrels([30,18],[23,23],[23,24],[24,24],[30,24]),r('bench',27,23),
   ...bedroom(8,4),r('potted_fern',8,8),
   ...bedroomEast(17,4),...barrels([17,8])],
  windows:[[16,13],[26,15],[13,4],[17,4]],floors:[{bounds:[21,15,30,24],style:'stone'}],service:[15,15],approach:[15,18]},
 // One rectangular house with the door left of centre: showroom, bedroom and kitchen behind.
 furnisher:{rooms:[[12,13,27,27],[12,4,18,8],[13,9,14,12],[21,4,27,8],[25,9,26,12]],
  fixtures:[
   t('wardrobe',15,13),r('cupboard',17,13),t('bookcase',19,13),t('floor_lamp',23,13),t('flower_planter',27,13),t('cabinet',17,16),t('cabinet',19,16),
   t('bed',12,20),t('floor_lamp',14,19),t('round_rug',12,25),r('potted_fern',12,27),
   ...lounge(21,22),t('dining_table',25,26),[`furniture_townhouse_table_lamp`,25,25,-1],t('chair',24,24),t('chair',26,24),r('stool',24,27),r('stool',26,27),r('potted_fern',27,20),
   t('bed',17,5),t('wardrobe',15,4),t('floor_lamp',14,4),r('writing_table',12,4),r('stool',12,5),r('runner',15,6),r('potted_fern',18,8),
   r('cooking_range',21,4),t('washstand',22,4),t('cabinet',24,4),t('side_table',23,7),r('stool',22,7),r('stool',25,7),r('potted_fern',27,4)],
  windows:[[21,13],[13,4],[23,4]],floors:[{bounds:[12,4,18,8],style:'townhouse'},{bounds:[12,13,27,27],style:'townhouse'},{bounds:[21,4,27,8],style:'stone'}],
  service:[18,15],approach:[18,18]},
 // Narrow, deep gable: one living room with the kitchen on its back wall, a bedroom behind, a bedroom and bathroom beside it.
 'garden-cottage':{rooms:[[10,13,17,27],[11,4,16,8],[12,9,13,12],[19,13,24,17],[18,15,18,16],[19,21,24,25],[18,23,18,24]],
  fixtures:[
   r('cupboard',10,13),r('cooking_range',14,13),t('washstand',15,13),...barrels([17,13]),...dining(12,18),...lounge(12,26),r('standing_lamp',10,21),r('potted_fern',17,21),
   ...bedroom(11,4),t('flower_planter',16,8),...bedroomEast(19,13),r('potted_fern',24,17),...bathroom(19,21,6)],
  windows:[[16,13],[16,4],[19,13],[21,21]],floors:[{bounds:[11,4,16,8],style:'townhouse'},{bounds:[19,21,24,25],style:'stone'}],service:[16,16],approach:[16,18]},
 // One rectangular house with the door left of centre: living room with kitchen and hearth, bedroom and bathroom behind.
 'orchard-cottage':{rooms:[[12,13,25,27],[12,4,17,8],[13,9,14,12],[20,4,25,8],[22,9,23,12]],
  fixtures:[
   r('cooking_range',15,13),t('washstand',16,13),r('cupboard',18,13),...barrels([20,13]),r('hearth',24,13),r('runner',24,14),
   ...dining(21,19),...lounge(21,26),r('standing_lamp',25,22),r('bookshelf',12,13),r('bench',12,20),f('farm_potted_flowers',12,24),r('potted_fern',12,27),r('potted_fern',25,27),
   ...bedroom(12,4),r('potted_fern',12,8),...bathroom(20,4,6)],
  windows:[[17,13],[17,4],[22,4]],floors:[{bounds:[20,4,25,8],style:'stone'}],service:[16,16],approach:[16,18]},
 // Broad barn: hay on one side, tools and feed on the other, an earth aisle from the doors, a bunk room behind.
 barn:{rooms:[[7,11,25,27],[12,3,18,7],[14,8,15,10]],
  fixtures:[
   ...([[8,12],[10,12],[12,12],[8,13],[10,13],[12,13],[8,14],[10,14]] as const).map(([x,y])=>f('farm_hay_stack',x,y)),f('farm_hay_bale',12,15),f('farm_hay_bale',8,16),f('farm_hay_bale',10,16),
   ...([[8,25],[10,25],[8,26],[10,26]] as const).map(([x,y])=>f('farm_hay_stack',x,y)),f('farm_hay_bale',12,26),
   f('workbench',21,12),f('workbench',24,12),r('bench',21,15),r('standing_lamp',18,11),...barrels([25,15],[25,16],[24,16],[25,19],[25,20],[24,20],[25,26],[24,26],[25,25]),
   f('farm_hay_bale',21,26),f('farm_hay_bale',21,25),r('standing_lamp',7,20),
   r('bed',12,4),r('standing_lamp',13,3),r('cupboard',14,3),r('writing_table',17,3),r('stool',17,4),r('runner',13,5),r('potted_fern',18,7)],
  windows:[[9,11],[23,11],[18,3]],floors:[{bounds:[14,11,17,27],style:'soil'}],service:[16,13],approach:[16,16]},
 // Narrow, deep glasshouse on a stone base: four planting beds either side of a paved path.
 greenhouse:{rooms:[[9,8,23,27]],
  fixtures:[
   r('writing_table',9,8),r('stool',9,9),r('cupboard',12,8),t('washstand',20,8),...barrels([22,8],[23,8]),r('standing_lamp',14,8),r('standing_lamp',18,8),
   ...[12,14,16].flatMap(y=>[f('farm_potted_flowers',10,y),t('flower_planter',12,y),r('potted_fern',20,y),f('farm_potted_flowers',22,y)]),
   ...[20,22,24].flatMap(y=>[r('potted_fern',10,y),f('farm_potted_flowers',12,y),f('farm_potted_flowers',20,y),t('flower_planter',22,y)]),
   r('bench',10,27),r('bench',21,27)],
  windows:[[10,8],[16,8],[20,8]],floors:[{bounds:[9,8,23,27],style:'stone'},...([[10,11,12,16],[20,11,22,16],[10,19,12,24],[20,19,22,24]] as const).map(bounds=>({bounds,style:'soil' as const}))],
  service:[16,10],approach:[16,12]},
};
const fingerprint=(asset:string)=>{let hash=2166136261;for(const c of asset){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}return ((hash>>>4)%1296).toString(36).padStart(2,'0');};
const digits=(values:readonly number[])=>values.map(value=>value.toString(36)).join('');
export function writeWillowInteriorDesigns(){
 const path='packages/assets/content/spaces.json',spaces=JSON.parse(readFileSync(path,'utf8'));
 const objects=[...bootstrapContentRegistry().objects.values()];
 for(const interior of HEARTH_INTERIORS){
  const design=WILLOW_INTERIOR_DESIGNS[interior.kind]!,space=spaces.find((s:{spaceId:number})=>s.spaceId===interior.spaceId);
  space.hearthInterior=[space.hearthInterior[0],design.rooms.map(digits).join(';'),
   design.fixtures.map(([kind,x,y,support],index)=>{
    const asset=`prop_cf_${kind}`;
    if(!objects.some(o=>o.components.sprite?.asset===asset))throw new Error(`No native definition for ${kind}`);
    const token=fingerprint(asset)+digits([x,y]),base=FIXED[kind];
    // A relative support (-1 is the previous fixture) keeps plans readable when items are added.
    if(support!==undefined)return token+'-'+(index+support+1).toString(36);
    return base?token+digits(base)+'!'+kind:token;
   }).join(';'),digits([...design.service,...design.approach])];
  space.hearthInteriorFloors=design.floors??[];space.hearthInteriorWindows=design.windows;
 }
 writeFileSync(path,JSON.stringify(spaces,null,2)+'\n');
}
if(process.argv[1]?.endsWith('willowharbour-interior-design.ts'))writeWillowInteriorDesigns();
