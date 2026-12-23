/** Draws a space of planned rooms with the renderer of the game, for a look beside its approved picture. No network, no player data.
 * Run: npx tsx packages/tools/src/render-room-study.ts <space id> <out.png> [--unlit] [--native] [--day] [--webgl] [--player=<tile x>,<tile y>]
 * Needs `npm run assets:build` once, and Chrome.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '../../..'), [space, target] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (space === undefined || target === undefined) throw new Error('usage: render-room-study.ts <space id> <out.png>');
const flag = (name: string) => process.argv.find(arg => arg === `--${name}` || arg.startsWith(`--${name}=`));
const settings = { space, scale: flag('native') === undefined ? 2 : 1, lit: flag('unlit') === undefined, night: flag('day') === undefined, webgl: flag('webgl') !== undefined, player: flag('player')?.split('=')[1]?.split(',').map(Number) ?? null };

const scene = `
import {TileLightmap} from '/packages/engine/src/lighting.ts';
import {WorldLightingRenderer} from '/packages/engine/src/world-lighting-renderer.ts';
import {celestialLightingAtTick} from '/packages/engine/src/celestial-lighting.ts';
import {createLightOcclusionMap} from '/packages/engine/src/light-occlusion.ts';
import {setGroundLightSource} from '/packages/engine/src/ground-light-source.ts';
import {setWorldAssetPresentation} from '/packages/engine/src/world-asset-presentation.ts';
import {installCanvasDetail} from '/packages/engine/src/world-detail.ts';
import {worldAtlasVariants,worldArtDiagnostics} from '/packages/ui/src/index.ts';
import {terrainForSpace,terrainProjectedDepthAtFoot} from '/packages/engine/src/terrain.ts';
import {GroundChunkCache} from '/packages/engine/src/ground-cache.ts';
import {loadOverworldArt,drawOverworldAvatar} from '/packages/engine/src/overworld-art.ts';
import {enqueueRoomThings,roomPlanLights} from '/packages/engine/src/room-things.ts';
import {WebGLWorldPassBackend} from '/packages/engine/src/webgl/world-pass-webgl.ts';
import {shineLightFields} from '/packages/engine/src/light-field.ts';
import {createGameplayPainter,sortGameplayWorldDepthItems} from '/packages/client/src/gameplay-painter.ts';
import {bootstrapContentRegistry} from '/packages/sim/src/index.ts';
const settings=${JSON.stringify(settings)},post=body=>fetch('/__room-result',{method:'POST',body:JSON.stringify(body)});
try{
 const art=await loadOverworldArt();const lazyArt=await import('/packages/engine/src/lazy-art.ts');lazyArt.warmLazyArt(art,6);await lazyArt.loadAllLazyArt();
 const registry=bootstrapContentRegistry(),space=registry.spaces.get(settings.space);
 if(!space?.roomPlan)throw new Error('not a space of planned rooms: '+settings.space);
 const {scale}=settings,shapes=[...space.roomPlan.rooms.flatMap(room=>room.shapes.map(shape=>({shape,height:room.height}))),...space.roomPlan.doors.map(door=>({shape:door.bounds,height:0}))]
   .map(({shape,height})=>shape.length===3?[shape[0]-shape[2],shape[1]-shape[2]-height,shape[0]+shape[2],shape[1]+shape[2]]:[shape[0],shape[1]-height,shape[2],shape[3]]);
 const left=Math.min(...shapes.map(b=>b[0]))-24,top=Math.min(...shapes.map(b=>b[1]))-24,width=Math.max(...shapes.map(b=>b[2]))+24-left,height=Math.max(...shapes.map(b=>b[3]))+24-top;
 const canvas=document.createElement('canvas');canvas.width=width*scale;canvas.height=height*scale;
 const page=canvas.getContext('2d'),gpu=settings.webgl?new WebGLWorldPassBackend():null,ctx=gpu?.context??page;gpu?.reserve(canvas.width,canvas.height,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;
 const terrain=terrainForSpace(space,1,1,registry),sky0=celestialLightingAtTick(0n),off={intensity:0,illumination:{r:0,g:0,b:0}};
 const sky={...sky0,diffuse:space.ambient,combined:space.ambient,sun:{...sky0.sun,...off},moon:{...sky0.moon,...off}};
 const lightmap=new TileLightmap(),lighting=new WorldLightingRenderer(terrain),ground=new GroundChunkCache(),lights=roomPlanLights(space.roomPlan,space.ambient),visible={left,top,right:left+width,bottom:top+height};
 if(settings.lit){
   if(!await worldAtlasVariants.prepare()||!worldAtlasVariants.commit())throw new Error('Lighting atlas unavailable');
   setWorldAssetPresentation(ctx,worldAtlasVariants,'omit-baked-shadow');
   setGroundLightSource(ctx,(source,x,y,level)=>lighting.groundSource(source,x,y,level));
 }
 let missing=0,painted=0;
 // The denser copies of the art arrive while the first frames are drawn.
 for(let frame=0;frame<80;frame++){
   missing=0;gpu?.begin({cssWidth:canvas.width,cssHeight:canvas.height,dpr:1,zoom:scale,deviceZoom:scale,integerScale:scale,worldScale:'smooth',width:canvas.width,height:canvas.height});if(!gpu)installCanvasDetail(ctx,scale,()=>{missing++;});
   if(settings.lit){lightmap.prepare(terrain,left,top,scale,canvas.width,canvas.height,space.ambient,lights,createLightOcclusionMap(terrain,[],[],[],art.cliff),'unified',true);lighting.begin(sky,[],[],lightmap,left,top,width,height);}
   ground.draw(ctx,art,terrain,left,top,scale,canvas.width,canvas.height);
   if(settings.lit){lighting.compositeGround(ctx,scale);lighting.compositeFlameGlows(ctx,lights,scale);}
   const {worldDepthItems,enqueueWorldDepth}=createGameplayPainter({terrain,context:ctx,scale,seasonalDynamic:settings.lit,
     projectionAt:(x,y)=>terrainProjectedDepthAtFoot(terrain,x,y),drawWorldReceiver:(x,y,draw,face='south')=>settings.lit?lighting.drawReceiver(ctx,x,y,0,face,draw):draw()});
   enqueueRoomThings(registry,space.roomPlan,{context:ctx,cameraX:left,cameraY:top,scale,now:0,night:settings.night,visible,enqueue:enqueueWorldDepth});
   if(settings.player){const x=settings.player[0]*16,y=settings.player[1]*16;enqueueWorldDepth(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:'player',draw:()=>drawOverworldAvatar(ctx,art,x,y,'down',false,0,left,top,scale,null)});}
   sortGameplayWorldDepthItems(worldDepthItems);for(const item of worldDepthItems)item.draw();
   if(settings.lit)shineLightFields(ctx,lights,left,top,scale);
   gpu?.composite(page,canvas.width,canvas.height);
   painted=worldDepthItems.length;
   const {bands,ready}=worldArtDiagnostics();if(missing===0&&frame>3&&bands===ready)break;
   await new Promise(done=>setTimeout(done,100));
 }
 await post({png:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height,missing,painted});
}catch(error){await post({error:String(error?.stack??error)});}
`;
let finish!: (body: string) => void;
const result = new Promise<string>(done => { finish = done; });
const server = await createServer({
  root, configFile: false, publicDir: resolve(root, 'packages/client/public'), server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'error',
  plugins: [{ name: 'room-study', configureServer(host) {
    host.middlewares.use((request, response, next) => {
      if (request.url === '/__room') { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><script type="module" src="/__room-scene.js"></script>'); }
      else if (request.url === '/__room-scene.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(scene); }
      else if (request.url === '/__room-result' && request.method === 'POST') {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => { finish(Buffer.concat(chunks).toString('utf8')); response.end('ok'); });
      } else next();
    });
  } }],
});
const profile = await mkdtemp(resolve(tmpdir(), 'orchard-room-study-'));
await server.listen();
const address = server.httpServer?.address();
if (address === null || address === undefined || typeof address === 'string') throw new Error('no address');
const chrome = spawn(process.env['CHROME_BIN'] ?? '/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
  `--user-data-dir=${profile}`, `http://127.0.0.1:${address.port}/__room`], { stdio: 'ignore' });
let timer: ReturnType<typeof setTimeout> | undefined;
try {
  const late = new Promise<never>((_done, reject) => { timer = setTimeout(() => reject(new Error('the picture took longer than five minutes')), 300_000); });
  const { png, error, ...facts } = JSON.parse(await Promise.race([result, late])) as { png?: string; error?: string; width?: number; height?: number; missing?: number; painted?: number };
  if (error !== undefined || png === undefined) throw new Error(error ?? 'no picture');
  const file = resolve(target);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(png.slice('data:image/png;base64,'.length), 'base64'));
  console.log(file, JSON.stringify(facts));
} finally {
  clearTimeout(timer); chrome.kill(); await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
