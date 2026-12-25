/** Draws a space of planned rooms with the renderer of the game, for a look beside its approved picture. No network, no player data.
 * Run: npx tsx packages/tools/src/render-room-study.ts <space id or plan.json> <out.png> [--style=<style>] [--unlit] [--native] [--day | --time=18:30] [--webgl] [--player=<tile x>,<tile y>] [--seen=<room>,<room>] [--check] [--seated]
 * `--check`: left the game, with people who walked as far as they can to every piece; right the ground: footprints and walls red,
 * free floor that something covers blue, what floats above everybody green, and the feet of the same people white.
 * A plan of your own is a file with `sizeTiles`, `ambient` and `roomPlan`, as in `spaces.json`; it never enters the game.
 * Windows show the night unless it is `--day`; `--time` asks the game's own hours. The light of a room is the same at all hours, unless its plan has another for the night.
 * `--seen` shows the rooms as somebody finds them who has been in these only; the plan need not be `dark` for it.
 * `--film=16,250`: also 16 pictures, 250 ms apart, as `<out>-00.png` and on: what burns, turns and drifts in the room.
 * `--sight=full` or `soft`: only what the player sees from where they stand, whatever the space says. `--walk=20,9;30,9` lets the player walk there
 * first, tile by tile in a straight line each, and the film shows the walk; `--others=24,12;30,14` puts people somewhere.
 * `--measure=1280x720`: walks up and down in a window of that size, with line of sight and without in turn, and says how long a picture takes.
 * `--slow=6` does it on a processor six times slower, as in a cheap phone.
 * `--at=400,300,480,270` shows only this part, in pixels of the space: its left and upper edge, its width and its height.
 * `--turned=<id>,<id>` shows the wheels of these ids turned, and the ways they open and flood.
 * `--seated`: somebody of the village on every seat, as they rest there in the game.
 * `--style` turns all its rooms into another style, for a set that has more than one.
 * Needs `npm run assets:build` once, and Chrome.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { createServer } from 'vite';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL, type ContentRegistry } from '@orchard/sim';
import { roomPlanProblems, type RoomPlan } from '@orchard/sim/room-plan';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import { SpritePixels } from './bounds/pixels.js';
import { roomCheck, standingPlaces } from './bounds/room.js';

const root = resolve(import.meta.dirname, '../../..'), [space, target] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
if (space === undefined || target === undefined) throw new Error('usage: render-room-study.ts <space id> <out.png>');
const flag = (name: string) => process.argv.find(arg => arg === `--${name}` || arg.startsWith(`--${name}=`));
type Space = ContentRegistry['spaces'] extends ReadonlyMap<string, infer Value> ? Value : never;
type OwnPlan = Space & { readonly roomPlan: RoomPlan };
async function readPlan(file: string): Promise<OwnPlan> {
  const { sizeTiles, ambient, roomPlan } = JSON.parse(await readFile(file, 'utf8')) as OwnPlan, style = flag('style')?.split('=')[1], known = bootstrapContentRegistry().objects;
  const plan = style === undefined ? roomPlan : { ...roomPlan, rooms: roomPlan.rooms.map(room => ({ ...room, style })), things: roomPlan.things?.map(thing => style === 'country' && known.has(`${thing.object}_pale` as never) ? { ...thing, object: `${thing.object}_pale` } : thing), doors: roomPlan.doors.map(door => ({ ...door, style })) } as RoomPlan;
  const problems = [...roomPlanProblems(plan, sizeTiles)];
  for (const id of flag('seen')?.split('=')[1]?.split(',') ?? []) if (!plan.rooms.some(room => room.id === id)) problems.push(`No room ${id}: ${plan.rooms.map(room => room.id).join(', ')}`);
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return { id: 'space:study', kind: 'space', schemaVersion: 1, spaceId: 64_999, name: 'Study', sizeTiles, generator: 'room_plan', environment: 'indoor', ambient, weather: false, audioBed: 'homestead', portals: [], roomPlan: plan };
}
const own = space.endsWith('.json') ? await readPlan(space) : null, spaceId = own?.id ?? space;
const withPlan = (registry: ContentRegistry): ContentRegistry => own === null ? registry : { ...registry, spaces: new Map([...registry.spaces, [own.id, own]]) } as ContentRegistry;
/** For `--check`: where people stand, and the areas as boxes `[left, top, right, bottom, area]`. */
function areas() {
  const registry = withPlan(bootstrapContentRegistry()), check = roomCheck(registry, registry.spaces.get(spaceId)!.spaceId, new SpritePixels()), boxes: (readonly number[])[] = [], people: { x: number; y: number }[] = [];
  check.front.forEach((foot, at) => { const x = at % check.size, y = Math.floor(at / check.size); if (foot > 0) boxes.push([x, y, x + 1, y + 1, 1]); });
  for (const { x, foot, up, feet, outline: { width, anchor, solid } } of check.pieces) if (feet.length === 0) solid.forEach((filled, at) => {
    const left = x + at % width - anchor[0], top = foot - up + Math.floor(at / width) - anchor[1];
    if (filled === 1) boxes.push([left, top, left + 1, top + 1, 2]);
  });
  for (const { left, top, right, bottom } of roomPlanCollisionForSpace(registry, registry.spaces.get(spaceId)!.spaceId)!.obstacles ?? []) boxes.push([left, top, right + 1, bottom + 1].map(side => side / FIXED_UNITS_PER_PIXEL).concat(0));
  const places = standingPlaces(check);
  for (const wanted of ['north', 'south', 'west', 'east']) for (const { side, x, y } of places) if (side === wanted && !people.some(other => Math.abs(other.x - x) < 12 && Math.abs(other.y - y) < 14)) people.push({ x, y });
  return { boxes, people, blocked: [...roomPlanCollisionForSpace(registry, registry.spaces.get(spaceId)!.spaceId)!.blocked] };
}
const spots = (name: string) => flag(name)?.split('=')[1]?.split(';').map(spot => spot.split(',').map(Number)) ?? [];
const settings = { check: flag('check') === undefined ? null : areas(), space: spaceId, own, scale: flag('native') === undefined ? 2 : 1, lit: flag('unlit') === undefined, night: flag('day') === undefined, time: flag('time')?.split('=')[1]?.split(':').map(Number) ?? null, webgl: flag('webgl') !== undefined, seated: flag('seated') !== undefined, film: flag('film')?.split('=')[1]?.split(',').map(Number) ?? null, seen: flag('seen')?.split('=')[1]?.split(',') ?? null, player: flag('player')?.split('=')[1]?.split(',').map(Number) ?? null,
  sight: flag('sight')?.split('=')[1] ?? null, walk: spots('walk'), others: spots('others'), at: spots('at')[0] ?? null, turned: flag('turned')?.split('=')[1]?.split(',') ?? [], measure: flag('measure')?.split('=')[1]?.split('x').map(Number) ?? null };
const slow = Number(flag('slow')?.split('=')[1] ?? 1);
if (settings.sight !== null && settings.walk.length === 0 && settings.player === null) throw new Error('--sight needs --player or --walk');
if (settings.measure !== null && (settings.sight === null || settings.walk.length < 2)) throw new Error('--measure needs --sight and a --walk of two places or more');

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
import {loadOverworldArt,drawOverworldAvatar,drawAuthoredOverworldObject,drawOverworldPoiDecoration} from '/packages/engine/src/overworld-art.ts';
import {enqueueRoomThings,roomAmbient,roomPlanLights} from '/packages/engine/src/room-things.ts';
import {enqueueRoomWater} from '/packages/engine/src/room-water.ts';
import {roomPlanSightGround} from '/packages/sim/src/sight-field.ts';
import {LineOfSight} from '/packages/client/src/line-of-sight.ts';
import {darkRooms,drawRoomCover} from '/packages/engine/src/room-dark.ts';
import {windowsLitAt} from '/packages/engine/src/window-lights.ts';
import {AUTHORITY_TICKS_PER_DAY,dayProgressAtClockTime} from '/packages/sim/src/time.ts';
import {WebGLWorldPassBackend} from '/packages/engine/src/webgl/world-pass-webgl.ts';
import {shineLightFields} from '/packages/engine/src/light-field.ts';
import {createGameplayPainter,sortGameplayWorldDepthItems} from '/packages/client/src/gameplay-painter.ts';
import {bootstrapContentRegistry} from '/packages/sim/src/index.ts';
import {residentSeats} from '/packages/client/src/resident-seats.ts';
import {drawSeatedResident,villagers,warmResidentSheets} from '/packages/client/src/gameplay-residents.ts';
const settings=${JSON.stringify(settings)},post=body=>fetch('/__room-result',{method:'POST',body:JSON.stringify(body)});
try{
 const art=await loadOverworldArt();const lazyArt=await import('/packages/engine/src/lazy-art.ts');lazyArt.warmLazyArt(art,6);await lazyArt.loadAllLazyArt();
 const known=bootstrapContentRegistry(),registry=settings.own?{...known,spaces:new Map([...known.spaces,[settings.own.id,settings.own]])}:known,plain=registry.spaces.get(settings.space),space=settings.sight?{...plain,sight:settings.sight}:plain;
 const sighted=settings.sight?{...registry,spaces:new Map([...registry.spaces,[settings.space,space]])}:registry;
 if(!space?.roomPlan)throw new Error('not a space of planned rooms: '+settings.space);
 let {scale}=settings;const shapes=[...space.roomPlan.rooms.flatMap(room=>room.shapes.map(shape=>({shape,height:room.height}))),...space.roomPlan.doors.map(door=>({shape:door.bounds,height:0}))]
   .map(({shape,height})=>shape.length===3?[shape[0]-shape[2],shape[1]-shape[2]-height,shape[0]+shape[2],shape[1]+shape[2]]:[shape[0],shape[1]-height,shape[2],shape[3]]);
 let left=Math.min(...shapes.map(b=>b[0]))-24,top=Math.min(...shapes.map(b=>b[1]))-24,width=Math.max(...shapes.map(b=>b[2]))+24-left,height=Math.max(...shapes.map(b=>b[3]))+24-top;
 if(settings.at)[left,top,width,height]=settings.at;
 const canvas=document.createElement('canvas');canvas.width=width*scale;canvas.height=height*scale;
 const page=canvas.getContext('2d'),gpu=settings.webgl?new WebGLWorldPassBackend():null,ctx=gpu?.context??page;gpu?.reserve(canvas.width,canvas.height,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;
 const terrain=terrainForSpace(space,1,1,registry),sky0=celestialLightingAtTick(0n),off={intensity:0,illumination:{r:0,g:0,b:0}};
 const night=settings.time?windowsLitAt(BigInt(Math.round(dayProgressAtClockTime(...settings.time)*AUTHORITY_TICKS_PER_DAY))):settings.night,ambient=roomAmbient(space.roomPlan,space.ambient,night);
 const sky={...sky0,diffuse:ambient,combined:ambient,sun:{...sky0.sun,...off},moon:{...sky0.moon,...off}};
 const lightmap=new TileLightmap(),lighting=new WorldLightingRenderer(terrain),ground=new GroundChunkCache(),dark=settings.seen&&darkRooms({...space.roomPlan,dark:true},new Set(settings.seen)),lights=roomPlanLights(dark?.plan??space.roomPlan,space.ambient,night,space.sight==='full'?roomPlanSightGround(registry,space.roomPlan,space.sizeTiles):undefined),turned=new Set(settings.turned),visible={left,top,right:left+width,bottom:top+height};
 if(settings.lit){
   if(!await worldAtlasVariants.prepare()||!worldAtlasVariants.commit())throw new Error('Lighting atlas unavailable');
   setWorldAssetPresentation(ctx,worldAtlasVariants,'omit-baked-shadow');
   setGroundLightSource(ctx,(source,x,y,level)=>lighting.groundSource(source,x,y,level));
 }
 const seats=settings.seated?residentSeats(registry,space.spaceId):[],people=[...villagers.values()];if(settings.seated)await Promise.all([1,2,4].map(density=>warmResidentSheets(density).catch(()=>{})));
 let missing=0,painted=0,now=0;const crowd=[...settings.check?.people??[],...settings.player&&!settings.walk.length?[{x:settings.player[0]*16,y:settings.player[1]*16}]:[],...settings.others.map(([x,y])=>({x:x*16,y:y*16}))];
 // The way of the player, one place for each pixel.
 const way=settings.walk.map(([x,y])=>({x:x*16,y:y*16})).flatMap((to,index,all)=>{const from=all[index-1];if(!from)return [to];const steps=Math.ceil(Math.hypot(to.x-from.x,to.y-from.y));return Array.from({length:steps},(_,step)=>({x:from.x+(to.x-from.x)*(step+1)/steps,y:from.y+(to.y-from.y)*(step+1)/steps}));});
 const eyes=new LineOfSight(),walker=way.length?{...way[0]}:crowd[0];if(way.length)crowd.push(walker);let looking=!!settings.sight;
 const see=at=>{Object.assign(walker,at);if(looking)eyes.update({identity:'me',registry:sighted,spaceId:space.spaceId,x:walker.x,y:walker.y-1,doors:[],dark:undefined,remembered:[],now:0,calm:true});};
 if(settings.sight)for(const at of way.length?way:[walker])see(at);
 const paint=(fade)=>{
   missing=0;gpu?.begin({cssWidth:canvas.width,cssHeight:canvas.height,dpr:1,zoom:scale,deviceZoom:scale,integerScale:scale,worldScale:'smooth',width:canvas.width,height:canvas.height});if(!gpu)installCanvasDetail(ctx,scale,()=>{missing++;});
   if(settings.lit){lightmap.prepare(terrain,left,top,scale,canvas.width,canvas.height,ambient,lights,createLightOcclusionMap(terrain,[],[],[],art.cliff),'unified',true);lighting.begin(sky,[],[],lightmap,left,top,width,height);}
   ground.draw(ctx,art,terrain,left,top,scale,canvas.width,canvas.height);
   if(settings.lit){lighting.compositeGround(ctx,scale);lighting.compositeFlameGlows(ctx,lights,scale);}
   if(dark)drawRoomCover(ctx,dark.cover,left,top,scale);
   const {worldDepthItems,enqueueWorldDepth}=createGameplayPainter({terrain,context:ctx,scale,seasonalDynamic:settings.lit,
     projectionAt:(x,y)=>terrainProjectedDepthAtFoot(terrain,x,y),drawWorldReceiver:(x,y,draw,face='south')=>settings.lit?lighting.drawReceiver(ctx,x,y,0,face,draw):draw()});
   enqueueRoomThings(registry,dark?.plan??space.roomPlan,{context:ctx,cameraX:left,cameraY:top,scale,now,night,...(fade?{people:()=>crowd}:{}),visible,enqueue:enqueueWorldDepth});
   enqueueRoomWater(space.roomPlan,turned,{context:ctx,cameraX:left,cameraY:top,scale,now,visible,enqueue:enqueueWorldDepth});
   for(const {placeable,tileX,tileY} of (space.landmarks??[]).flatMap(landmark=>landmark.decorations)){const asset=placeable&&registry.objects.get(placeable.object)?.components.sprite?.asset,x=tileX*16+8,y=(tileY+1)*16;if(asset)enqueueWorldDepth(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:'placeable:'+placeable.runtimeId,draw:()=>{const art=lazyArt.artSlot(asset).loaded;if(art)lighting.drawReceiver(ctx,x,y,0,'south',()=>drawAuthoredOverworldObject(ctx,art,turned.has(placeable.runtimeId)?'on':'base',0,x,y,left,top,scale));}});}
   // The tables on which quests lay their things out.
   for(const {id,tileX,tileY} of space.surfaces??[]){const x=tileX*16+8,y=(tileY+1)*16;enqueueWorldDepth(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:'surface:'+id,draw:()=>{const table=()=>drawOverworldPoiDecoration(ctx,art,'marlow_tent_table',x,y,left,top,scale);if(settings.lit)lighting.drawReceiver(ctx,x,y,0,'south',table);else table();}});}
   crowd.forEach(({x,y},index)=>enqueueWorldDepth(x,y,{footY:y,elevationLayer:0,depthPhase:'entity',tie:'player:'+index,draw:()=>drawOverworldAvatar(ctx,art,x,y,'down',false,0,left,top,scale,null)}));
   seats.forEach((seat,index)=>{enqueueWorldDepth(seat.x,seat.depth,{footY:seat.depth,elevationLayer:0,depthPhase:'entity',tie:'seated:'+index,draw:()=>drawSeatedResident(ctx,people[index%people.length].work,seat,0,left,top,scale)});});
   sortGameplayWorldDepthItems(worldDepthItems);const seen=looking?eyes.part(worldDepthItems,ctx):{under:[],over:worldDepthItems};
   for(const item of seen.under)item.draw();if(looking)eyes.draw(ctx,left,top,scale,canvas.width,canvas.height);for(const item of seen.over)item.draw();
   if(settings.lit)shineLightFields(ctx,lights,left,top,scale);
   gpu?.composite(page,canvas.width,canvas.height);
   painted=worldDepthItems.length;
 };
 // The denser copies of the art arrive while the first frames are drawn.
 for(let frame=0;frame<80;frame++){
   paint(true);
   const {bands,ready}=worldArtDiagnostics();if(missing===0&&frame>3&&bands===ready)break;
   await new Promise(done=>setTimeout(done,100));
 }
 let shown=canvas;
 if(settings.check){
   shown=document.createElement('canvas');shown.width=canvas.width*2;shown.height=canvas.height;const both=shown.getContext('2d');both.drawImage(canvas,0,0);crowd.length=0;paint(false);both.drawImage(canvas,canvas.width,0);
   const inside=document.createElement('canvas');inside.width=width;inside.height=height;const areas=inside.getContext('2d');
   for(const [l,t,r,b,area] of settings.check.boxes){areas.clearRect(l-left,t-top,r-l,b-t);areas.fillStyle=['#ff2020','#2060ff','#20d040'][area];areas.fillRect(l-left,t-top,r-l,b-t);}
   // Straight walls stand on whole tiles. Outside, where nothing is drawn, no area is shown.
   const walls=settings.check.blocked;areas.fillStyle='#ff2020';walls.forEach((filled,at)=>{const size=Math.sqrt(walls.length),x=at%size*16-left,y=Math.floor(at/size)*16-top;if(filled)areas.fillRect(x,y,16,16);});
   const drawn=page.getImageData(0,0,canvas.width,canvas.height).data,mask=areas.getImageData(0,0,width,height);
   for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*scale*canvas.width+x*scale)*4;if([0,1,2].every(c=>drawn[at+c]-drawn[c]<14))mask.data[(y*width+x)*4+3]=0;}
   areas.putImageData(mask,0,0);
   both.imageSmoothingEnabled=false;both.globalAlpha=.45;both.drawImage(inside,canvas.width,0,canvas.width,canvas.height);both.globalAlpha=1;
   // The foot box of everybody, as the game asks about it.
   both.fillStyle='#ffffff';for(const {x,y} of settings.check.people)both.fillRect(canvas.width+(x-4-left)*scale,(y-12-top)*scale,8*scale,6*scale);
 }
 const png=shown.toDataURL('image/png'),film=[];
 if(settings.film)for(let picture=0;picture<settings.film[0];picture++){now=picture*settings.film[1];if(way.length)see(way[Math.round((way.length-1)*picture/Math.max(1,settings.film[0]-1))]);paint(true);film.push(canvas.toDataURL('image/png'));}
 let times;
 if(settings.measure){
   [canvas.width,canvas.height]=settings.measure;scale=2;width=canvas.width/scale;height=canvas.height/scale;gpu?.reserve(canvas.width,canvas.height,canvas.width,canvas.height);await fetch('/__room-slow');
   const taken={off:[],on:[]},looks=[],middle=(list,share=.5)=>list.sort((a,b)=>a-b)[Math.floor(list.length*share)];
   // Up and down the way at the pace of a walk, about a pixel in each picture. The first pictures of each turn warm up and do not count.
   for(let turn=0;turn<6;turn++){
     looking=turn%2===1;
     for(let picture=0;picture<130;picture++){
       const along=(picture+turn*40)%(way.length*2-2),at=way[along<way.length?along:way.length*2-2-along],start=performance.now();
       see(at);const looked=performance.now();
       left=at.x-width/2;top=at.y-height/2;Object.assign(visible,{left,top,right:left+width,bottom:top+height});paint(true);
       page.getImageData(0,0,1,1);
       if(picture>=10){taken[looking?'on':'off'].push(performance.now()-start);if(looking)looks.push(looked-start);}
       if(picture%20===0)await new Promise(done=>setTimeout(done,0));
     }
   }
   times=Object.fromEntries(Object.entries(taken).map(([name,list])=>[name,{middle:+middle(list).toFixed(2),slowest5:+middle(list,.95).toFixed(2)}]));times.look={middle:+middle(looks).toFixed(2),slowest5:+middle(looks,.95).toFixed(2)};
 }
 await post({png,film,times,width:shown.width,height:shown.height,missing,painted});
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
      } else if (request.url === '/__room-slow') void slowDown().then(() => response.end('ok'), (error: unknown) => { finish(JSON.stringify({ error: String(error) })); response.end(); });
      else next();
    });
  } }],
});
/** Asks the browser itself to run slower, by its own tools for that. */
async function slowDown(): Promise<void> {
  if (slow <= 1) return;
  const [port] = (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(pages.find(page => page.type === 'page')!.webSocketDebuggerUrl);
  await new Promise<void>((done, reject) => {
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Emulation.setCPUThrottlingRate', params: { rate: slow } }));
    socket.onmessage = () => done(); socket.onerror = () => reject(new Error('the browser cannot be slowed down'));
  });
}
const profile = await mkdtemp(resolve(tmpdir(), 'orchard-room-study-'));
await server.listen();
const address = server.httpServer?.address();
if (address === null || address === undefined || typeof address === 'string') throw new Error('no address');
const chrome = spawn(process.env['CHROME_BIN'] ?? '/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', ...(slow > 1 ? ['--remote-debugging-port=0'] : []),
  `--user-data-dir=${profile}`, `http://127.0.0.1:${address.port}/__room`], { stdio: 'ignore' });
let timer: ReturnType<typeof setTimeout> | undefined;
try {
  const late = new Promise<never>((_done, reject) => { timer = setTimeout(() => reject(new Error('the picture took longer than five minutes')), 300_000); });
  const { png, film = [], error, ...facts } = JSON.parse(await Promise.race([result, late])) as { png?: string; film?: readonly string[]; error?: string; width?: number; height?: number; missing?: number; painted?: number; times?: object };
  if (error !== undefined || png === undefined) throw new Error(error ?? 'no picture');
  const file = resolve(target);
  await mkdir(dirname(file), { recursive: true });
  const write = (path: string, picture: string) => writeFile(path, Buffer.from(picture.slice('data:image/png;base64,'.length), 'base64'));
  await write(file, png);
  for (const [index, picture] of film.entries()) await write(file.replace(/(\.png)?$/, `-${String(index).padStart(2, '0')}.png`), picture);
  console.log(file, JSON.stringify(facts));
} finally {
  clearTimeout(timer); chrome.kill(); await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
