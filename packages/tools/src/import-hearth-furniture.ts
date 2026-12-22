/** First behaviour-spanning native furniture set from the reviewed32+4 plan.
 * Native source pixels only. Draft assets require review before publication.
 * Pass suffixes to import only those pieces; `--approve` records a finished review. */
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {normalize,resolve} from 'node:path';
import remaining from './hearth-furniture-crops.json' with { type: 'json' };
const root=resolve(import.meta.dirname,'../../..');
const initialCrops=[
  ['rustic_chair','Chairs',16,32,16,0],
  ['rustic_dining_table','Tables',50,33,8,24],
  ['rustic_bed','Beds',16,32,32,64],
  ['rustic_chest','Chest_Anim',16,16,0,0],
  ['rustic_woven_rug','Carpets',48,48,96,320],
  ['townhouse_table_lamp','Standing_Lamps',16,32,48,192],
  ['townhouse_wall_mirror','Bathroom_Furniture',16,32,0,224],
  ['rustic_potted_fern','House_Plants',16,32,32,0],
] as const;
const crops=[...initialCrops,...remaining.entries.map(entry=>[entry.suffix,entry.sheet,entry.width,entry.height,entry.x,entry.y] as const)];
const run=promisify(execFile),wanted=process.argv.slice(2).filter(arg=>!arg.startsWith('--')),approve=process.argv.includes('--approve');
const burnFrame=(name:string)=>(remaining.entries.find(entry=>entry.suffix===name) as {additionalFrames?:readonly {x:number}[]}|undefined)?.additionalFrames?.[0];
async function importPiece([name,sheet,width,height,x,y]:readonly [string,string,number,number,number,number]){
  // A lit stove sits beside its unlit twin on the sheet, on either side.
  const burn=burnFrame(name),litFirst=burn!==undefined&&burn.x<x;
  const output=resolve(root,`packages/assets/props/prop_cf_furniture_${name}.sprite.json`);
  const previous=existsSync(output)?JSON.parse(readFileSync(output,'utf8')) as Record<string,unknown>:null;
  await run(resolve(root,'node_modules/.bin/tsx'),['packages/tools/src/import-image.ts',
    normalize(`references/art/kenmi/cute-fantasy/core/Buildings/House_Decor/${sheet}.png`),
    '--size',`${width}x${height}`,'--source-size',`${width}x${height}`,'--crop',`${litFirst?burn.x:x},${y}`,
    '--category','props','--name',`prop_cf_furniture_${name}`,
    ...(burn?['--frame-grid','2x1','--frame-stride',`${width}x${height}`,'--animation-names','base']:[])],{cwd:root});
  const current=JSON.parse(readFileSync(output,'utf8')) as Record<string,unknown>;
  if(burn){
    const {base}=current['frames'] as {base:unknown[]},[off,lit]=litFirst?[base[1],base[0]]:[base[0],base[1]];
    current['frames']={base:[off],off:[off],burn:[lit]};
  }
  const reviewed=remaining.entries.find(entry=>entry.suffix===name) ?? (name==='rustic_dining_table'?remaining.existingCropCorrection:undefined);
  if(reviewed)current['anchor']=reviewed.anchor;
  writeFileSync(output,JSON.stringify(current,null,2)+'\n');
  // Re-importing unchanged pixels preserves the bounded native-art review.
  // Any source/crop/metadata change returns the asset to draft.
  if(approve){current['approved']=true;writeFileSync(output,JSON.stringify(current,null,2)+'\n');}
  else if(previous?.['approved']===true){
    const prior={...previous,approved:false},next={...current,approved:false};
    if(JSON.stringify(prior)===JSON.stringify(next)){
      current['approved']=true;writeFileSync(output,JSON.stringify(current,null,2)+'\n');
    }
  }
}
const queue=crops.filter(([name])=>wanted.length===0||wanted.includes(name));
await Promise.all(Array.from({length:3},async()=>{for(let crop=queue.shift();crop;crop=queue.shift())await importPiece(crop);}));
