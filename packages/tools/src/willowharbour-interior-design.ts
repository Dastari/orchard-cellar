/** Deliberate room programmes, not random furnishing density. Native tile units.
 *
 * Small rooms, well filled (owner direction 2026-12-22): a front room about eleven tiles by eight opens at the shared
 * door (16,27), wings sit on the side they have outdoors, and bedrooms, kitchens and bathrooms lie behind it.
 *
 * House rules, checked by `hearth-interiors.test.ts`:
 * - beds, storage, stoves, washstands, bookcases and hearths stand against a north wall;
 * - only south-facing seats can be sat on, so those go north of a table; side and back views complete the set;
 * - a table on a rug, and a sofa or bench behind one, centre themselves on it (`hearthInteriorNativePlacements`);
 * - wall pieces are stored on the floor row below the wall they hang on.
 */
import {readFileSync,writeFileSync} from 'node:fs';
import {bootstrapContentRegistry,HEARTH_INTERIORS,type HearthInteriorFloorStyle} from '@orchard/sim';
type Bounds=readonly[number,number,number,number];
type Tile=readonly[number,number];
type Fixture=readonly[string,number,number,number?];
interface Design {
  readonly rooms:readonly Bounds[];readonly fixtures:readonly Fixture[];readonly windows:readonly Tile[];
  readonly floors?:readonly {readonly bounds:Bounds;readonly style:HearthInteriorFloorStyle}[];
  /** Where the keeper stands, and where a customer stands to be served. */
  readonly service:Tile;readonly approach:Tile;
}
const r=(kind:string,x:number,y:number):Fixture=>[`furniture_rustic_${kind}`,x,y];
const t=(kind:string,x:number,y:number):Fixture=>[`furniture_townhouse_${kind}`,x,y];
/** Fixed props anchor on the top edge of their tile, so small ones are stored a row lower than the tile they stand on. */
const f=(kind:string,x:number,y:number):Fixture=>[kind,x,kind==='barrel'?y+1:y];
/** Native lower base (half width, depth) of props that are not residence furniture. */
const FIXED:Readonly<Record<string,readonly[number,number]>>={
  workbench:[16,10],barrel:[7,8],anvil:[10,8],
};
const barrels=(...tiles:readonly Tile[])=>tiles.map(([x,y])=>f('barrel',x,y));
type Top=readonly[string,number];
/** Stand small things on a table or counter: `[piece, tiles from its left edge]`. */
const on=(base:Fixture,...tops:readonly Top[]):Fixture[]=>{
  const [kind,x,y]=base,wide=kind.endsWith('dining_table'),deep=wide||kind.endsWith('side_table')||kind.endsWith('tea_table');
  return [base,...tops.map(([piece,dx],index):Fixture=>[`furniture_${piece}`,x-(wide?1:0)+dx,deep?y-1:y,-1-index])];
};
/** Counters from x to x2; `tops` name what stands on which tile. */
const counter=(kind:string,x:number,x2:number,y:number,tops:Readonly<Record<number,string>>={})=>
  Array.from({length:x2-x+1},(_,i)=>on([`furniture_${kind}`,x+i,y],...(tops[x+i]?[[tops[x+i]!,0] as const]:[]))).flat();
interface Bedroom{readonly bed?:string;readonly rug?:string;readonly plants?:readonly[string,string];readonly corner?:'desk'|'books'|'trunk';readonly top?:string;readonly wall?:string|null}
/** Six by five tiles. Bed, nightstand and cupboard along the wall, then a corner of their own: a desk, a reading chair or
 * a trunk with a guitar. `east` puts the bed in the right-hand corner. Leave the doorway in the south wall under the rug. */
const bedroom=(x:number,y:number,east:boolean,{bed='rustic_bed',rug='townhouse_green_round_rug',plants=['rustic_potted_fern','rustic_potted_snake_plant'],corner='desk',top='rustic_table_book',wall='rustic_landscape'}:Bedroom={}):Fixture[]=>{
  const near=east?x:x+4,far=east?x:x+5;
  return [[`furniture_${bed}`,east?x+5:x,y+1],...on(r('nightstand',east?x+4:x+1,y),['townhouse_table_candle',0]),r('cupboard',x+2,y),
    ...(corner==='desk'?[...on(r('writing_table',near,y),[top,0]),r('stool',far,y+1)]
      :corner==='books'?[r('bookshelf',far,y),t(east?'green_armchair_right':'red_armchair_left',far,y+2),...on(r('nightstand',east?x+1:x+4,y),[top,0])]
      :[r('chest',far,y),r('guitar',east?x+1:x+4,y),...on(r('nightstand',far,y+2),[top,0])]),
    [`furniture_${rug}`,x+2,y+3],...(wall===null?[]:[[`furniture_${wall}`,east?x+5:x,y] as const]),
    [`furniture_${plants[0]}`,east?x+5:x,y+4],[`furniture_${plants[1]}`,far,y+4]];
};
/** Two-tile table with a sitter behind it and a chair at each side. */
const nook=(kind:string,x:number,y:number,...tops:readonly Top[]):Fixture[]=>[
  ...on(t(kind,x,y),...tops),r('chair',x,y-2),r('chair',x+1,y-2),r('chair_right',x-1,y),r('chair_left',x+2,y)];
/** Sofa behind a rug, a low table on it and an armchair turned in from each side. */
const lounge=(colour:'red'|'green',rug:string,x:number,y:number,...tops:readonly Top[]):Fixture[]=>[
  t(rug,x,y),...on(t('side_table',x,y-1),...tops),t(`${colour}_loveseat`,x,y-3),t(`${colour}_armchair_right`,x-2,y-1),t(`${colour}_armchair_left`,x+2,y-1)];
/** Six by five tiles: washstand and mirror, closet, bath. */
const bathroom=(x:number,y:number,plant:string):Fixture[]=>[
  t('washstand',x,y),t('wall_mirror',x,y+1),t('toilet',x+2,y),t('towel_rail',x+3,y),t('bath',x+4,y),t('round_rug',x+3,y+3),t('standing_mirror',x+5,y+4),[`furniture_${plant}`,x,y+4]];

export const WILLOW_INTERIOR_DESIGNS:Readonly<Record<string,Design>>={
 // Central gable and two matching wings: common room, kitchen behind it, a private room in each corner.
 inn:{rooms:[[9,19,23,27],[14,11,20,15],[16,16,17,18],[5,11,11,15],[9,16,10,18],[22,11,28,15],[22,16,23,18],[2,20,6,25],[7,23,8,24],[26,20,30,25],[24,23,25,24]],
  fixtures:[
   // Bar on the left, fire on the right, one table by each and a pair of armchairs in the corner.
   r('cupboard',11,19),r('cider_keg',13,19),r('cider_keg',14,19),r('climbing_ivy',15,19),...counter('rustic_kitchen_counter',11,14,22,{11:'rustic_table_mug',12:'townhouse_table_plate',14:'rustic_table_bread'}),
   r('firewood',18,19),r('hearth',19,19),t('longcase_clock',21,19),
   ...on(r('dining_table',11,26),['rustic_table_mug',0],['townhouse_table_candle',1]),r('chair',10,24),r('chair',12,24),r('stool',10,27),r('stool',12,27),r('potted_fern',9,27),
   ...on(r('dining_table',21,23),['townhouse_table_candle',1],['rustic_table_bread',2]),r('chair',20,21),r('chair',22,21),r('stool',20,24),r('stool',22,24),
   t('red_rug',21,27),...on(t('side_table',21,26),['rustic_table_lily',0],['rustic_table_mug',1]),t('red_armchair_right',19,26),t('red_armchair_left',23,26),t('potted_salvia',18,27),
   // Kitchen
   t('icebox',14,11),...counter('rustic_kitchen_counter',15,15,11,{15:'townhouse_table_pot'}),r('kitchen_sink',16,11),r('cooking_range',17,11),r('cooking_range',18,11),t('range_hood',17,12),t('range_hood',18,12),
   ...counter('rustic_kitchen_counter',19,20,11,{19:'rustic_table_cheese'}),r('oven_cloths',19,11),...on(r('writing_table',18,14),['rustic_table_bread',0],['townhouse_table_plate',1]),r('apple_barrel',14,15),r('herb_barrel',14,14),r('herb_barrel',20,15),
   // Mara, Nell, Pip, Ellis
   ...bedroom(5,11,false,{bed:'rustic_pink_bed',rug:'townhouse_red_round_rug',plants:['townhouse_potted_salvia','townhouse_potted_salvia']}),r('low_sideboard',10,14),
   ...bedroom(23,11,true,{plants:['rustic_potted_lavender','rustic_potted_sunflower'],top:'rustic_table_fern'}),
   r('bed',2,21),...on(r('nightstand',3,20),['rustic_table_mug',0]),r('cupboard',4,20),r('standing_lamp',6,20),t('round_rug',3,24),r('landscape',3,20),r('guitar',2,24),r('potted_cactus',6,25),
   r('pink_bed',30,21),...on(r('nightstand',29,20),['townhouse_table_candle',0]),r('cupboard',27,20),r('bookshelf',26,20),t('red_round_rug',28,24),t('green_armchair_left',30,24),r('potted_snake_plant',30,25),t('potted_bluebells',26,25)],
  windows:[[13,19],[10,11],[23,11],[5,20],[28,20],[20,11]],floors:[{bounds:[14,11,20,15],style:'checker'}],service:[13,21],approach:[13,24]},
 // Gable on the right, long wing on the left: library, reading room in the wing, two rooms behind.
 guild:{rooms:[[11,20,22,27],[3,19,9,25],[10,22,10,23],[10,12,15,16],[13,17,14,19],[18,12,23,16],[19,17,20,19]],
  fixtures:[
   t('bookcase',11,20),t('bookcase',15,20),t('bookcase',17,20),t('bookcase',21,20),...counter('rustic_kitchen_counter',15,18,23,{15:'townhouse_table_books',17:'rustic_table_book',18:'townhouse_table_candle'}),
   ...on(r('dining_table',12,26),['rustic_table_book',0],['townhouse_table_candle',1],['townhouse_table_books',2]),r('chair',11,24),r('chair',13,24),r('chair_back',11,27),r('chair_back',13,27),
   ...nook('red_tea_table',20,26,['rustic_table_lily',0],['rustic_table_book',1]),r('potted_fern',22,27),t('potted_salvia',22,22),
   t('bookcase',3,19),t('bookcase',5,19),r('parlour_stove',7,19),t('piano',8,19),t('blue_rug',6,24),...on(t('side_table',6,23),['townhouse_table_books',0],['rustic_table_mug',1]),t('armchair',5,21),t('armchair',7,21),t('green_armchair_right',4,23),t('green_armchair_left',8,23),
   t('floor_lamp',3,21),t('monstera',9,25),r('climbing_ivy',3,25),
   ...bedroom(10,12,false,{bed:'rustic_pink_bed',rug:'townhouse_red_round_rug',plants:['townhouse_potted_bluebells','rustic_potted_fern'],top:'townhouse_table_books'}),
   ...bedroom(18,12,true,{corner:'books',top:'rustic_table_tonic',rug:'townhouse_round_rug',plants:['rustic_potted_cactus','rustic_climbing_ivy']})],
  windows:[[4,19],[14,12],[19,12],[13,20]],floors:[{bounds:[3,19,9,25],style:'parquet'},{bounds:[11,20,22,27],style:'parquet'}],service:[16,22],approach:[16,25]},
 // Gable on the left, wing on the right: shop with the storekeeper's bedroom and kitchen behind it.
 'general-store':{rooms:[[10,20,20,27],[8,12,13,16],[11,17,12,19],[16,12,21,16],[18,17,19,19]],
  fixtures:[
   r('cider_keg',10,20),r('cupboard',13,20),r('climbing_ivy',15,20),r('cupboard',16,20),r('cider_keg',20,20),
   ...counter('rustic_kitchen_counter',13,17,23,{13:'rustic_table_bread',14:'rustic_table_cheese',16:'rustic_table_tonic',17:'townhouse_table_candle'}),
   r('apple_barrel',10,22),r('apple_barrel',10,23),r('herb_barrel',10,24),r('herb_barrel',11,24),...on(r('low_sideboard',10,27),['townhouse_table_pot',0],['rustic_table_mug',1]),...on(r('nightstand',12,27),['rustic_table_fern',0]),
   r('heather_tub',20,23),r('rose_tub',20,24),r('potted_sunflower',20,25),t('potted_bluebells',19,25),r('potted_lavender',20,26),r('potted_cactus',19,27),r('potted_fern',20,27),t('green_rug',16,27),
   ...bedroom(8,12,false,{corner:'books',top:'rustic_table_mug',plants:['rustic_potted_sunflower','rustic_potted_snake_plant']}),
   t('icebox',16,12),...counter('townhouse_teal_counter',17,17,12,{17:'townhouse_table_pot'}),r('kitchen_sink',18,12),r('cooking_range',19,12),t('range_hood',19,13),...counter('townhouse_teal_counter',20,21,12,{21:'rustic_table_bread'}),r('oven_cloths',20,12),
   ...on(t('green_tea_table',16,16),['townhouse_table_plate',0],['rustic_table_mug',1]),r('chair',16,14),r('chair',17,14),t('monstera',21,16)],
  windows:[[15,20],[12,12],[17,12]],floors:[{bounds:[16,12,21,16],style:'checker'}],service:[15,22],approach:[15,25]},
 // Gable on the right, wing on the left: shop and sample furniture, timber workroom in the wing, two bedrooms behind.
 carpenter:{rooms:[[11,20,21,27],[3,20,9,25],[10,23,10,24],[9,12,14,16],[12,17,13,19],[17,12,22,16],[18,17,19,19]],
  fixtures:[
   r('bookshelf',11,20),r('cupboard',14,20),r('round_clock',16,20),r('bookshelf',17,20),r('firewood',16,20),r('bookshelf',20,20),r('potted_snake_plant',21,20),
   ...counter('rustic_kitchen_counter',14,17,23,{14:'rustic_table_book',17:'townhouse_table_candle'}),
   ...nook('side_table',12,26,['rustic_table_fern',0],['rustic_table_mug',1]),
   f('workbench',20,24),r('firewood',21,25),r('firewood',21,26),r('firewood',20,26),r('low_sideboard',18,27),r('climbing_ivy',21,27),
   f('workbench',4,21),f('workbench',7,21),r('standing_lamp',9,20),r('firewood',3,22),r('firewood',3,23),r('firewood',4,23),r('stool',7,22),...on(r('low_sideboard',5,25),['townhouse_table_books',0]),r('chair_right',3,25),...barrels([8,25],[9,25]),
   ...bedroom(9,12,false,{plants:['rustic_potted_cactus','rustic_potted_fern'],corner:'trunk',top:'rustic_table_mug'}),
   ...bedroom(17,12,true,{bed:'rustic_bed',rug:'townhouse_round_rug',plants:['townhouse_potted_bluebells','rustic_potted_snake_plant'],top:'rustic_table_mug'})],
  windows:[[15,20],[6,20],[13,12],[18,12]],service:[16,22],approach:[16,25]},
 // Gable on the left, stone forge wing on the right: shop, forge, two bedrooms behind.
 smith:{rooms:[[11,20,21,27],[23,19,29,25],[22,23,22,24],[9,12,14,16],[12,17,13,19],[17,12,22,16],[18,17,19,19]],
  fixtures:[
   ...barrels([11,20]),r('cupboard',14,20),r('landscape',16,20),r('cider_keg',16,20),r('bookshelf',17,20),r('standing_lamp',20,20),r('firewood',21,20),
   ...counter('townhouse_teal_counter',14,17,23,{14:'rustic_table_tonic',17:'townhouse_table_candle'}),
   ...on(t('red_tea_table',12,26),['rustic_table_mug',0],['rustic_table_bread',1]),r('bench',12,24),r('chair_right',11,26),r('chair_left',14,26),r('potted_cactus',11,22),
   f('workbench',20,26),...barrels([21,27],[20,27]),r('potted_snake_plant',18,27),
   r('hearth',24,19),r('firewood',26,19),r('hearth',27,19),r('standing_lamp',23,19),f('anvil',25,23),f('workbench',28,24),...barrels([29,19],[23,25],[24,25],[29,25]),r('cider_keg',29,21),r('stool',27,22),
   ...bedroom(9,12,false,{bed:'rustic_pink_bed',rug:'townhouse_red_round_rug',plants:['rustic_potted_cactus','rustic_potted_cactus'],top:'rustic_table_mug'}),
   ...bedroom(17,12,true,{plants:['rustic_climbing_ivy','rustic_potted_fern'],corner:'trunk',top:'rustic_table_mug'})],
  windows:[[20,20],[26,19],[13,12],[18,12]],floors:[{bounds:[22,19,29,25],style:'stone'}],service:[16,22],approach:[16,25]},
 // One rectangular house: showroom across the front, Ada's bedroom and kitchen behind.
 furnisher:{rooms:[[11,20,24,27],[11,12,16,16],[14,17,15,19],[19,12,24,16],[20,17,21,19]],
  fixtures:[
   t('wardrobe',11,20),t('longcase_clock',13,20),t('bookcase',16,20),t('cabinet',18,20),t('floor_lamp',22,20),t('wardrobe',23,20),
   ...counter('townhouse_red_counter',16,19,23,{16:'townhouse_table_books',18:'rustic_table_lily',19:'townhouse_table_candle'}),
   ...on(t('dining_table',12,26),['townhouse_table_plate',0],['townhouse_table_lamp',1],['townhouse_table_plate',2]),t('chair',11,24),t('chair',13,24),r('chair_back',11,27),r('chair_back',13,27),r('potted_lavender',11,23),t('potted_bluebells',14,22),
   ...lounge('green','green_rug',22,27,['rustic_table_fern',0],['rustic_table_book',1]),t('monstera',18,27),r('climbing_ivy',24,22),
   t('red_bed',11,13),...on(r('nightstand',13,12),['townhouse_table_candle',0]),t('wardrobe',14,12),t('standing_mirror',16,12),t('red_round_rug',12,16),r('landscape',13,12),t('potted_salvia',16,16),t('red_armchair_left',16,14),
   t('icebox',19,12),...counter('townhouse_red_counter',20,20,12,{20:'townhouse_table_pot'}),r('kitchen_sink',21,12),r('cooking_range',22,12),t('range_hood',22,13),...counter('townhouse_red_counter',23,24,12,{24:'rustic_table_bread'}),r('oven_cloths',23,12),
   ...on(t('red_tea_table',23,16),['townhouse_table_plate',0],['townhouse_table_plate',1]),r('chair',23,14),r('chair',24,14),r('potted_sunflower',19,16)],
  windows:[[19,20],[12,12],[20,12],[22,20]],floors:[{bounds:[11,20,24,27],style:'townhouse'},{bounds:[11,12,16,16],style:'parquet'},{bounds:[19,12,24,16],style:'checker'}],
  service:[17,22],approach:[17,25]},
 // Narrow, deep gable: a living room with the kitchen along its back wall, two bedrooms behind, a bathroom beside it.
 'garden-cottage':{rooms:[[11,20,20,27],[9,12,14,16],[12,17,13,19],[17,12,22,16],[18,17,19,19],[22,21,27,25],[21,23,21,24]],
  fixtures:[
   t('icebox',11,20),...counter('rustic_kitchen_counter',14,14,20,{14:'townhouse_table_pot'}),r('kitchen_sink',15,20),r('cooking_range',16,20),t('range_hood',16,21),...counter('rustic_kitchen_counter',17,17,20,{17:'rustic_table_bread'}),r('oven_cloths',14,20),r('herb_barrel',20,20),
   ...on(r('dining_table',13,25),['townhouse_table_plate',0],['rustic_table_lily',1],['townhouse_table_plate',2]),r('chair',12,23),r('chair',14,23),r('chair_right',11,25),r('chair_back',13,26),r('potted_sunflower',11,27),r('potted_sunflower',11,22),
   ...lounge('green','green_rug',19,27,['rustic_table_fern',0],['rustic_table_mug',1]).slice(0,5),t('green_armchair_right',17,26),r('potted_lavender',20,22),
   ...bedroom(9,12,false,{rug:'townhouse_green_round_rug',plants:['rustic_potted_lavender','rustic_rose_tub'],top:'rustic_table_lily'}),
   ...bedroom(17,12,true,{bed:'rustic_bed',rug:'townhouse_round_rug',plants:['rustic_potted_fern','rustic_potted_sunflower'],top:'rustic_table_mug'}),
   ...bathroom(22,21,'rustic_potted_fern')],
  windows:[[15,20],[13,12],[18,12],[26,21]],floors:[{bounds:[11,20,20,21],style:'checker'},{bounds:[22,21,27,25],style:'bluetile'}],service:[16,22],approach:[16,24]},
 // One rectangular house: living room with kitchen and hearth, Wren's bedroom and a bathroom behind.
 'orchard-cottage':{rooms:[[11,20,21,27],[9,12,14,16],[12,17,13,19],[17,12,22,16],[18,17,19,19]],
  fixtures:[
   r('apple_barrel',11,20),r('cooking_range',14,20),t('range_hood',14,21),r('kitchen_sink',15,20),...counter('townhouse_red_counter',16,17,20,{16:'rustic_table_bread',17:'townhouse_table_pot'}),r('pan_rack',16,20),r('hearth',20,20),
   ...on(r('dining_table',12,25),['rustic_table_mug',0],['townhouse_table_candle',1],['rustic_table_cheese',2]),r('chair',11,23),r('chair',13,23),r('chair_left',14,25),r('chair_back',12,26),r('potted_fern',11,27),
   ...lounge('red','red_rug',19,27,['rustic_table_book',0],['rustic_table_lily',1]),r('potted_snake_plant',21,22),r('firewood',19,20),
   ...bedroom(9,12,false,{bed:'rustic_pink_bed',rug:'townhouse_red_round_rug',plants:['rustic_rose_tub','townhouse_potted_salvia'],corner:'books'}),
   ...bathroom(17,12,'rustic_climbing_ivy')],
  windows:[[15,20],[13,12],[21,12]],floors:[{bounds:[11,20,17,21],style:'checker'},{bounds:[17,12,22,16],style:'bluetile'}],service:[16,22],approach:[16,24]},
 // Fin's hut above the north bridge: one front room with a stove, a table and the fire, and a bedroom behind.
 'river-hut':{rooms:[[11,20,19,27],[9,12,14,16],[12,17,13,19]],
  fixtures:[
   t('icebox',11,20),...counter('rustic_kitchen_counter',14,14,20,{14:'townhouse_table_pot'}),r('kitchen_sink',15,20),r('cooking_range',16,20),t('range_hood',16,21),r('oven_cloths',14,20),r('hearth',18,20),
   ...on(r('dining_table',13,25),['rustic_table_mug',0],['townhouse_table_candle',1],['rustic_table_bread',2]),r('chair',12,23),r('chair',14,23),r('chair_right',11,25),r('chair_back',13,26),
   ...barrels([11,22]),r('potted_cactus',11,27),t('blue_rug',18,26),...on(t('side_table',18,25),['rustic_table_book',0]),t('green_armchair_left',19,23),r('guitar',17,23),r('potted_fern',11,23),
   ...bedroom(9,12,false,{rug:'townhouse_round_rug',plants:['rustic_potted_cactus','rustic_climbing_ivy'],corner:'trunk',top:'rustic_table_mug'})],
  windows:[[15,20],[13,12]],floors:[{bounds:[11,20,17,21],style:'checker'}],service:[16,22],approach:[16,24]},
 // Bob's cottage by the main bridge: kitchen, fire and table in one room, and a bedroom behind.
 'river-cottage':{rooms:[[11,20,21,27],[17,12,22,16],[18,17,19,19]],
  fixtures:[
   r('apple_barrel',11,20),r('herb_barrel',12,20),...counter('townhouse_red_counter',14,14,20,{14:'townhouse_table_plate'}),r('kitchen_sink',15,20),r('cooking_range',16,20),t('range_hood',16,21),r('oven_cloths',14,20),r('hearth',20,20),
   ...nook('red_tea_table',12,26,['rustic_table_bread',0],['rustic_table_mug',1]),r('potted_sunflower',11,23),
   ...lounge('green','green_rug',19,27,['rustic_table_book',0],['rustic_table_lily',1]),r('potted_fern',21,22),
   ...bedroom(17,12,true,{bed:'rustic_pink_bed',rug:'townhouse_red_round_rug',plants:['rustic_potted_sunflower','rustic_potted_lavender'],top:'rustic_table_mug'})],
  windows:[[15,20],[18,12]],floors:[{bounds:[11,20,17,21],style:'checker'}],service:[16,22],approach:[16,24]},
 // Otto's farmhouse above the barn: kitchen and fire in one room, his bedroom and a larder behind it.
 farmhouse:{rooms:[[11,20,22,27],[9,12,14,16],[12,17,13,19],[17,12,21,15],[18,16,19,19]],
  fixtures:[
   r('apple_barrel',11,20),...counter('rustic_kitchen_counter',14,14,20,{14:'rustic_table_cheese'}),r('kitchen_sink',15,20),r('cooking_range',16,20),t('range_hood',16,21),...counter('rustic_kitchen_counter',17,17,20,{17:'rustic_table_bread'}),r('pan_rack',14,20),r('hearth',21,20),
   ...on(r('dining_table',13,25),['rustic_table_mug',0],['townhouse_table_candle',1],['townhouse_table_plate',2]),r('chair',12,23),r('chair',14,23),r('chair_right',11,25),r('stool',12,26),r('stool',14,26),r('potted_sunflower',11,27),
   ...lounge('red','red_rug',20,27,['rustic_table_mug',0],['rustic_table_fern',1]),r('firewood',22,22),
   ...bedroom(9,12,false,{rug:'townhouse_green_round_rug',plants:['rustic_potted_sunflower','rustic_potted_lavender'],corner:'trunk',top:'rustic_table_mug'}),
   r('cider_keg',17,12),r('cider_keg',18,12),r('low_sideboard',20,12),r('apple_barrel',17,14),r('herb_barrel',17,15),...barrels([21,14],[21,15])],
  windows:[[15,20],[13,12],[20,12]],floors:[{bounds:[11,20,17,21],style:'checker'},{bounds:[17,12,21,15],style:'stone'}],service:[16,22],approach:[16,24]},
 // Barn: hay on one side, tools and feed on the other, an earth aisle from the doors, a bunk room behind.
 barn:{rooms:[[9,16,22,27],[13,8,18,12],[15,13,16,15]],
  fixtures:[
   ...([[9,17],[11,17],[9,18],[11,18],[9,19]] as const).map(([x,y])=>r('hay_stack',x,y)),r('hay_bale',11,20),r('hay_bale',9,21),
   ...([[9,26],[9,27],[11,27]] as const).map(([x,y])=>r('hay_stack',x,y)),r('hay_bale',11,25),
   f('workbench',20,17),r('standing_lamp',18,16),...barrels([22,16],[22,17],[21,17]),r('apple_barrel',22,21),r('herb_barrel',22,22),r('herb_barrel',21,22),r('firewood',21,19),r('firewood',22,19),
   r('hay_bale',21,27),r('hay_bale',21,26),...barrels([22,24],[21,24]),r('standing_lamp',9,23),
   ...bedroom(13,8,false,{plants:['rustic_potted_sunflower','rustic_potted_cactus'],corner:'trunk',top:'rustic_table_mug'})],
  windows:[[11,16],[20,16],[17,8]],floors:[{bounds:[14,16,17,27],style:'soil'}],service:[16,18],approach:[16,21]},
 // Narrow, deep glasshouse on a stone base: four planting beds either side of a paved path.
 greenhouse:{rooms:[[10,14,22,27]],
  fixtures:[
   ...on(r('writing_table',10,14),['rustic_table_lily',0],['rustic_table_fern',1]),r('cupboard',13,14),t('washstand',19,14),...barrels([21,14],[22,14]),r('standing_lamp',15,14),r('standing_lamp',18,14),r('climbing_ivy',12,14),
   ...([['rustic_potted_sunflower',11,17],['rustic_potted_lavender',13,17],['rustic_rose_tub',11,19],['rustic_heather_tub',13,19],
     ['townhouse_potted_bluebells',19,17],['townhouse_potted_salvia',21,17],['rustic_heather_tub',19,19],['rustic_potted_sunflower',21,19],
     ['rustic_potted_fern',19,22],['rustic_climbing_ivy',21,22],['rustic_potted_snake_plant',19,24],['rustic_potted_cactus',21,24]] as const).map(([kind,x,y]):Fixture=>[`furniture_${kind}`,x,y]),
   ...[22,23,24].flatMap(y=>[r('flower_pot',11,y),r('flower_pot',12,y),r('flower_pot',13,y)]),
   t('monstera',10,27),r('bench',12,27),r('potted_cactus',19,27),r('potted_snake_plant',20,27),t('monstera',22,27)],
  windows:[[11,14],[16,14],[20,14]],floors:[{bounds:[10,14,22,27],style:'stone'},...([[11,17,13,19],[19,17,21,19],[11,22,13,24],[19,22,21,24]] as const).map(bounds=>({bounds,style:'soil' as const}))],
  service:[16,16],approach:[16,18]},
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
