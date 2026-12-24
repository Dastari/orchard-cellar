import {TURF_BANK_CROPS} from '@orchard/sim';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {WILLOWHARBOUR_PLOTS} from './hearth-archipelago-authoring.js';
import {decodePng,hexToRgba} from './assets/png.js';
import type {AssetSource} from './assets/types.js';
const root=resolve(import.meta.dirname,'../../..');
const entries=[{name:'prop_cf_willow_waterfall',category:'props',x:0,y:0,visual:'flow',count:6},...WILLOWHARBOUR_PLOTS.map(plot=>({name:`building_cf_hearth_${plot.id.replaceAll('-','_')}`,category:'buildings',x:0,y:0,visual:'base',count:1})),
  {name:'prop_cf_willow_cobble',category:'props',x:16,y:16,visual:'base',count:1},
  ...TURF_BANK_CROPS.map(([x,y],i)=>({name:`prop_cf_willow_bank_${i}`,category:'props',x,y,visual:'base',count:1})),
  {name:'prop_cf_willow_wall_frame',category:'props',x:0,y:0,visual:'base',count:1},
  {name:'prop_cf_hearth_fountain',category:'props',x:0,y:0,visual:'flow',count:8}];
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
it.each(entries)('preserves every native source pixel for $name',async entry=>{
  const asset=JSON.parse(await readFile(resolve(root,`packages/assets/${entry.category}/${entry.name}.sprite.json`),'utf8')) as AssetSource;
  expect(asset.sourcePaletteMode).toBe('exact');expect(asset.sourcePath).toBeTruthy();
  const source=decodePng(await readFile(resolve(root,asset.sourcePath!)));
  const frames=asset.frames[entry.visual]!;expect(frames).toHaveLength(entry.count);
  const [width,height]=asset.size;
  // A house of our own drawing: its pixels are the detail sheet at half size, one frame after the other.
  if(asset.sourcePath!.startsWith('packages/assets/detail/')) {
    const sheet=Object.values(asset.frames).flat();expect([source.width,source.height]).toEqual([2*width*sheet.length,2*height]);
    for(const [frame,rows] of sheet.entries()) {
      let wrong=0;
      for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
        const alpha=[0,1,2,3].map(part=>source.rgba[((2*y+(part>>1))*source.width+2*(frame*width+x)+(part&1))*4+3]!);
        const symbol=rows[y]![x]!,shade=alpha.filter(value=>value>0&&value<255).length>=3;
        if((symbol!=='.')!==(alpha.filter(value=>value>0).length>=2)) wrong++;
        else if(symbol!=='.'&&(asset.sourcePalette![symbol]===asset.bakedShadowColor)!==shade) wrong++;
      }
      expect(wrong,`frame ${frame}`).toBe(0);
    }
    return;
  }
  for(let frame=0;frame<entry.count;frame++) {
    const expected=new Uint8Array(width*height*4),actual=new Uint8Array(expected.length);
    expect(entry.x+(frame+1)*width).toBeLessThanOrEqual(source.width);
    expect(entry.y+height).toBeLessThanOrEqual(source.height);
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      const target=(y*width+x)*4,index=((entry.y+y)*source.width+entry.x+frame*width+x)*4;
      if(source.rgba[index+3]!==0) expected.set(source.rgba.subarray(index,index+4),target);
      const symbol=frames[frame]![y]![x]!;
      if(symbol!=='.') actual.set(hexToRgba(asset.sourcePalette![symbol]!),target);
    }
    expect(hash(actual),`frame ${frame}`).toBe(hash(expected));
  }
});

it.each([0,1,2,3])('preserves arch column %i with only baked river blue removed',async column=>{
 const asset=JSON.parse(await readFile(resolve(root,`packages/assets/props/prop_cf_hearth_bridge_arch_${column}.sprite.json`),'utf8')) as AssetSource;
 const source=decodePng(await readFile(resolve(root,asset.sourcePath!)));
 for(let y=0;y<20;y++)for(let x=0;x<16;x++){
  const at=((60+y)*source.width+32+column*16+x)*4,expected=source.rgba.slice(at,at+4);
  if(expected[3]===0||(expected[0]===0&&expected[1]===149&&expected[2]===233))expected.fill(0);
  const c=asset.frames.base![0]![y]![x]!,actual=c==='.'?new Uint8Array(4):hexToRgba(asset.sourcePalette![c]!);
  expect([...actual]).toEqual([...expected]);
 }
});
