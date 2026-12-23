import {readFileSync,existsSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {mapMaterialChoices,mapPaletteColumns} from './material-palette.js';
import {OFFLINE_TERRAIN_AUTHORING_PALETTE} from './terrain-authoring-palette.js';
import {MAP_BIOME_IDS,PAVING_FAMILIES,applyMapDocumentV3Edit,createEmptyMapDocument,migrateMapDocumentV2,type MapDocumentV3} from '@orchard/sim';

describe('semantic material palette',()=>{
 it('covers every biome with reproducible previews and safe collision defaults',()=>{
  const choices=mapMaterialChoices(OFFLINE_TERRAIN_AUTHORING_PALETTE);
  for(const biome of MAP_BIOME_IDS)expect(choices.some(c=>c.id===`biome-${biome}`)).toBe(true);
  for(const choice of choices){
   const path=new URL(`../../../../assets/tiles/${choice.preview.assetId}.tile.json`,import.meta.url);
   if(choice.preview.group)continue;
   expect(existsSync(path),choice.id).toBe(true);
   const asset=JSON.parse(readFileSync(path,'utf8'));expect(asset.frames.base[choice.preview.frameIndex]).toBeDefined();
   expect(choice.patch.collision).toBe(choice.id==='biome-lava'?'force_block':'inherit');
  }
  expect(choices.find(c=>c.id==='biome-paving')?.patch.surface).toBe('stone');
 });
 it('selects the native grass family for every stone cliff brush',()=>{
  const choices=mapMaterialChoices(OFFLINE_TERRAIN_AUTHORING_PALETTE);
  for(const n of [1,2,3,4])expect(choices.find(c=>c.id===`stone_${n}`)?.patch.surfaceFamily).toBe(`grass_${n}`);
 });
 it('paints every paving family, joins a widened street, and clears it with any other brush',()=>{
  const choices=mapMaterialChoices(OFFLINE_TERRAIN_AUTHORING_PALETTE),brush=(id:string)=>choices.find(c=>c.id===id)!;
  const paint=(document:MapDocumentV3,id:string,points:readonly {tileX:number;tileY:number}[])=>applyMapDocumentV3Edit(document,{kind:'terrain',
   command:{kind:'paint',points,patch:brush(id).patch},biome:brush(id).biome,automaticSurround:true}).document;
  const base=migrateMapDocumentV2(createEmptyMapDocument({id:'paving',title:'Paving',width:12,height:12}));
  const row=[2,3,4,5].flatMap(tileX=>[4,5].map(tileY=>({tileX,tileY})));
  for(const family of PAVING_FAMILIES){
   const path=new URL(`../../../../assets/tiles/village/${family.assetId}.tile.json`,import.meta.url);
   expect(JSON.parse(readFileSync(path,'utf8')).frames[brush(family.id).preview.group!][0],family.id).toBeDefined();
   const street=paint(base,family.id,row);
   expect(street.cells['3,4']?.parts,family.id).toEqual([{slot:'surface',family:family.id}]);
   expect(paint(street,'grass_1',row).cells['3,4']?.parts,family.id).toBeUndefined();
  }
  // A street painted over another keeps the rest of the first one.
  const mixed=paint(paint(base,'village_yard',row),'village_setts',row.slice(0,4));
  expect(mixed.cells['2,4']?.parts?.[0]?.family).toBe('village_setts');
  expect(mixed.cells['5,4']?.parts?.[0]?.family).toBe('village_yard');
 });
 it('keeps medium icons fixed while growing column count',()=>{
  expect(mapPaletteColumns(72)).toBe(1);expect(mapPaletteColumns(95)).toBe(2);expect(mapPaletteColumns(180)).toBe(3);expect(mapPaletteColumns(290)).toBe(6);
 });
});
