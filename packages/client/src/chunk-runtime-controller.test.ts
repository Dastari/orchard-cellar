import {describe,expect,it,vi} from 'vitest';
import type {DbConnection} from '@orchard/world-bindings';
import {runtimeChunkFixture} from '@orchard/sim/chunk-runtime-fixture';
import type {ChunkRuntimeMode} from '@orchard/sim/chunk-runtime';
import {WORLD_CHUNK_STRIDE,decodeWorldChunk,encodeWorldChunk,worldChunkHash,type WorldChunkManifest} from '@orchard/sim/world-chunk';
import {ChunkRuntimeController,effectiveChunkRuntimeMode,type ChunkRuntimeSource} from './chunk-runtime-controller.js';
import type {ChunkBlobCache} from './chunk-shadow-cache.js';
import {OverworldConnection} from './net/overworld-connection.js';

const assets=new TextEncoder().encode('{"assetPacks":{}}'),assetRevision=worldChunkHash(assets);
const source:ChunkRuntimeSource={contentHash:'content-1'};
const view=[0,0,0,0] as const;

/** One published revision: every chunk solid or open, pinned to the served asset revision. */
function revision(solid:0|1,assetRev=assetRevision,coords:ReadonlyArray<readonly [number,number]>=[[0,0]],assetIds:readonly string[]=[]){
 const chunks=runtimeChunkFixture(coords).blobs.map(blob=>{
  const base=decodeWorldChunk(blob);
  const bytes=encodeWorldChunk({...base,assetRevision:assetRev,assetIds,arrays:{...base.arrays,solidBlocked:new Uint8Array(WORLD_CHUNK_STRIDE**2).fill(solid)}});
  const decoded=decodeWorldChunk(bytes);
  return {bytes,head:{cx:decoded.cx,cy:decoded.cy,byteLength:bytes.length,contentHash:decoded.contentHash}};
 });
 const manifest:WorldChunkManifest={...runtimeChunkFixture().manifest,assetRevision:assetRev,chunks:chunks.map(chunk=>chunk.head)};
 return {bytes:chunks[0]!.bytes,hash:chunks[0]!.head.contentHash,chunks,manifest};
}

function harness(options:{authority?:ChunkRuntimeMode|undefined;buildMode?:ChunkRuntimeMode;cache?:ChunkBlobCache|null}={}){
 const callbacks:Array<()=>void>=[];const events={onInsert:(fn:()=>void)=>callbacks.push(fn),onUpdate:(fn:()=>void)=>callbacks.push(fn),onDelete:(fn:()=>void)=>callbacks.push(fn)};
 let shadow:{revision:number;contentHash:string;manifestJson:string}|undefined;let heads:Array<{cx:number;cy:number;spaceId:bigint;revision:number;contentHash:string}>=[];
 const unsubscribe=vi.fn();let applied=()=>{};
 const builder={onApplied:(fn:()=>void)=>{applied=fn;return builder;},onError:()=>builder,subscribe:()=>{queueMicrotask(applied);return {unsubscribe};}};
 const connection={db:{worldChunkShadow:{...events,spaceId:{find:(id:bigint)=>id===0n&&shadow?{...shadow,spaceId:0n}:undefined}},
  worldChunkHead:{...events,iter:()=>heads}},subscriptionBuilder:()=>builder} as unknown as DbConnection;
 const blobs=new Map<string,Uint8Array>(),held=new Map<string,Promise<void>>();const failing=new Set<string>();
 const fetchBlob=vi.fn(async(path:string)=>{
  if(path.includes('atlas.packs')){await held.get('atlas');return assets;}
  const hash=path.split('/').pop()!.replace('.bin','');await held.get(hash);
  if(failing.has(hash))throw new Error('chunk_fetch_404');
  return blobs.get(hash)!;
 });
 const state={authority:options.authority};
 const controller=new ChunkRuntimeController({buildMode:options.buildMode??'on',authority:()=>state.authority,fetchBlob,cache:options.cache===undefined?null:options.cache});
 const fire=()=>{for(const callback of callbacks)callback();};
 return {controller,connection,unsubscribe,fetchBlob,failing,state,fire,
  /** Publishes manifest and heads together (the server's CAS), or only the manifest row. */
  publish(rev:number,published:ReturnType<typeof revision>,{contentHash='content-1',withHeads=true}={}){
   for(const chunk of published.chunks)blobs.set(chunk.head.contentHash,chunk.bytes);
   shadow={revision:rev,contentHash,manifestJson:JSON.stringify(published.manifest)};
   if(withHeads)heads=published.manifest.chunks.map(head=>({cx:head.cx,cy:head.cy,spaceId:0n,revision:rev,contentHash:head.contentHash}));
   fire();
  },
  publishHeads(rev:number,published:ReturnType<typeof revision>){heads=published.manifest.chunks.map(head=>({cx:head.cx,cy:head.cy,spaceId:0n,revision:rev,contentHash:head.contentHash}));fire();},
  hold(hash:string){let release!:()=>void;held.set(hash,new Promise<void>(resolve=>{release=resolve;}));return ()=>{held.delete(hash);release();};},
 };
}

describe('mode selection',()=>{
 it('follows the server authority, capped by the build, and never activates on an unknown authority',()=>{
  expect(effectiveChunkRuntimeMode('off','on')).toBe('off');
  expect(effectiveChunkRuntimeMode('shadow',undefined)).toBe('shadow');expect(effectiveChunkRuntimeMode('shadow','on')).toBe('shadow');
  expect(effectiveChunkRuntimeMode('shadow','off')).toBe('off');
  expect(effectiveChunkRuntimeMode('on',undefined)).toBe('shadow');expect(effectiveChunkRuntimeMode('on','shadow')).toBe('shadow');
  expect(effectiveChunkRuntimeMode('on','on')).toBe('on');expect(effectiveChunkRuntimeMode('on','off')).toBe('off');
 });
 it('runs an `on` build as diagnostics-only shadow while the chunkAuthority seam is unconnected',async()=>{
  const h=harness({authority:undefined}),rev1=revision(0);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('shadow'));
   expect(h.controller.status.mode).toBe('shadow');expect(h.controller.store).toBeUndefined();
  }finally{h.controller.dispose();}
 });
});

describe('on mode',()=>{
 it('skips head scans while serving the same revision but validates replacements',async()=>{
  const h=harness({authority:'on'}),first=revision(0),next=revision(1);
  const scan=vi.spyOn(h.connection.db.worldChunkHead,'iter');
  try{
   h.publish(1,first);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   expect(scan).toHaveBeenCalled();scan.mockClear();
   h.fire();
   await new Promise(resolve=>setTimeout(resolve,0));
   expect(scan).not.toHaveBeenCalled();
   h.publish(2,next,{withHeads:false});
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('awaiting_heads'));
   expect(scan).toHaveBeenCalled();
   expect(h.controller.status.servingRevision).toBe('0:1');
   h.publishHeads(2,next);
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
  }finally{h.controller.dispose();}
 });
 it('keeps the old store serving until the next revision is fully pinned, then swaps atomically',async()=>{
  const prune=vi.fn(async()=>{});
  const h=harness({authority:'on',cache:{get:async()=>undefined,put:async()=>{},delete:async()=>{},prune}}),rev1=revision(0),rev2=revision(1);
  try{
   expect(h.controller.store).toBeUndefined();
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   const first=h.controller.store!;expect(first.pinnedReady).toBe(true);
   expect(h.controller.sample(5,5)).toMatchObject({ready:true,solidBlocked:false});
   expect(h.controller.status).toMatchObject({servingRevision:'0:1',pendingRevision:null,swaps:1,stale:false});
   expect(prune).toHaveBeenLastCalledWith(0,new Set([rev1.hash]));

   const release=h.hold(rev2.hash);h.publish(2,rev2);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('loading'));
   // Mid-load: the complete previous revision still serves, never the half-loaded one.
   expect(h.controller.store).toBe(first);expect(h.controller.sample(5,5)).toMatchObject({ready:true,solidBlocked:false});
   expect(h.controller.status).toMatchObject({servingRevision:'0:1',pendingRevision:'0:2'});
   release();
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
   expect(h.controller.status.state).toBe('on');expect(h.controller.store).not.toBe(first);
   expect(h.controller.store!.pinnedReady).toBe(true);expect(h.controller.sample(5,5)).toMatchObject({ready:true,solidBlocked:true});
   expect(h.controller.status).toMatchObject({pendingRevision:null,swaps:2});
   // Cache keeps the current and the previous manifest only.
   expect(prune).toHaveBeenLastCalledWith(0,new Set([rev1.hash,rev2.hash]));
  }finally{h.controller.dispose();}
 });

 it('marks a content, map or asset mismatch stale and keeps following published heads (no lock-out)',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   h.publish(1,rev1,{contentHash:'content-2'});h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('stale'));
   expect(h.controller.status).toMatchObject({stale:true,staleReasons:['content'],staleObservations:1,servingRevision:'0:1'});
   expect(h.controller.store?.pinnedReady).toBe(true);
   // Static world S6: the client has no live map document, so only content and assets are compared.
   // A newer published revision is still adopted while stale.
   const rev2=revision(1,'assets-other');h.publish(2,rev2,{contentHash:'content-1'});
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
   expect(h.controller.status).toMatchObject({state:'stale',staleReasons:['asset']});
   const rev3=revision(0);h.publish(3,rev3);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   expect(h.controller.status).toMatchObject({stale:false,staleReasons:[],servingRevision:'0:3'});
  }finally{h.controller.dispose();}
 });

 it('keeps the serving store through a content-only republish (same manifest, new revision), and while its load keeps failing (S6)',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   const serving=h.controller.store;
   expect(serving).toBeDefined();
   // Content R23 in production: the heads move to shadow revision 2 with an identical manifest.
   const release=h.hold(rev1.hash);h.publish(2,rev1,{contentHash:'content-2'});
   h.controller.update(h.connection,0n,view,{...source,contentHash:'content-2'});
   await vi.waitFor(()=>expect(h.controller.status.pendingRevision).toBe('0:2'));
   expect(h.controller.authorityGate()).toBe('superseded');
   expect(h.controller.store).toBe(serving); // WorldSource keeps serving its collision (world-source.test)
   // A chunk of the new revision that keeps failing: the resident revision keeps serving.
   h.failing.add(rev1.hash);release();
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('chunk_fetch_404'));
   expect(h.controller.store).toBe(serving);
   expect(h.controller.authorityGate()).toBe('superseded');
   // The load succeeds on a retry and swaps in.
   h.failing.delete(rev1.hash);h.controller.retry();
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
   expect(h.controller.authorityGate()).toBeNull();
   expect(h.controller.store).toBeDefined();
  }finally{h.controller.dispose();}
 });

 it('gates authority use like the server: superseded, never a lagging map or content (SW-D2) or the atlas (S4d)',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   expect(h.controller.authorityGate()).toBe('not_on');
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   expect(h.controller.authorityGate()).toBeNull();
   // BUG-055: the connection passes a serving controller's null through (chunk collision serves).
   const connectionGate=(runtimeSource:ChunkRuntimeSource)=>OverworldConnection.prototype.chunkAuthorityGate
    .call({chunkRuntime:h.controller,chunkRuntimeSource:()=>runtimeSource} as unknown as OverworldConnection);
   expect(connectionGate(source)).toBeNull();
   // SW-D2: a live map or content ahead of the publication is not a gate; the server keeps serving the
   // pinned publication, so the client keeps using it too (the lag shows in status.staleReasons).
   expect(connectionGate({...source,contentHash:'content-9'})).toBeNull();
   // A newer publication loading behind the serving store: the server already reads it.
   const rev2=revision(1),release=h.hold(rev2.hash);h.publish(2,rev2);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('loading'));
   expect(h.controller.authorityGate()).toBe('superseded');
   release();
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
   expect(h.controller.authorityGate()).toBeNull();
   // An atlas (asset) mismatch is stale for rendering only; authority is unaffected.
   const rev3=revision(0,'assets-other');h.publish(3,rev3);
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:3'));
   expect(h.controller.status.staleReasons).toEqual(['asset']);
   expect(h.controller.authorityGate()).toBeNull();
  }finally{h.controller.dispose();}
  const shadow=harness({authority:'shadow'});
  try{expect(shadow.controller.authorityGate()).toBe('not_on');}finally{shadow.controller.dispose();}
 });

 it('keeps serving through heads that lag the manifest and through failing fetches of the next revision',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0),rev2=revision(1);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));const first=h.controller.store;
   h.publish(2,rev2,{withHeads:false});
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('awaiting_heads'));
   expect(h.controller.store).toBe(first);expect(h.controller.status.servingRevision).toBe('0:1');
   h.failing.add(rev2.hash);h.publishHeads(2,rev2);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('chunk_fetch_404'));
   expect(h.controller.store).toBe(first);expect(h.controller.sample(5,5)?.ready).toBe(true);
   h.failing.clear();h.fire();
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
  }finally{h.controller.dispose();}
 });

 it('rolls back to off on the server switch, releasing everything, and comes back when switched on',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   h.state.authority='off';h.controller.authorityChanged();
   expect(h.controller.status).toMatchObject({mode:'off',state:'off',readyChunks:0,servingRevision:null});
   expect(h.controller.store).toBeUndefined();expect(h.unsubscribe).toHaveBeenCalled();
   // Table events while off never load anything.
   const calls=h.fetchBlob.mock.calls.length;h.fire();await Promise.resolve();expect(h.fetchBlob.mock.calls.length).toBe(calls);
   h.state.authority='on';h.controller.authorityChanged();
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));expect(h.controller.store?.pinnedReady).toBe(true);
  }finally{h.controller.dispose();}
 });

 it('stays off when rolled back while a revision is still loading',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   const release=h.hold(rev1.hash);h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('loading'));
   h.state.authority='off';h.controller.authorityChanged();release();
   await new Promise(resolve=>setTimeout(resolve,20));
   expect(h.controller.status).toMatchObject({mode:'off',state:'off',servingRevision:null,pendingRevision:null,swaps:0});
   expect(h.controller.store).toBeUndefined();
  }finally{h.controller.dispose();}
 });

 it('re-activates after an off/on flip that raced an in-flight load',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   const release=h.hold(rev1.hash);h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('loading'));
   h.state.authority='off';h.controller.authorityChanged();h.state.authority='on';h.controller.authorityChanged();release();
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));expect(h.controller.store?.pinnedReady).toBe(true);
  }finally{h.controller.dispose();}
 });

 it('swaps in a fully loaded next revision even while the serving revision keeps failing',async()=>{
  const coords=[[0,0],[3,0]] as const,rev1=revision(0,assetRevision,coords),rev2=revision(1,assetRevision,coords),h=harness({authority:'on'});
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   // The serving revision cannot fetch the chunk the view moves onto.
   h.failing.add(rev1.chunks[1]!.head.contentHash);
   const moved=[192,0,192,0] as const;h.controller.update(h.connection,0n,moved,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('chunk_fetch_404'));
   expect(h.controller.status.servingRevision).toBe('0:1');
   h.publish(2,rev2);
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
   expect(h.controller.status.state).toBe('on');expect(h.controller.sample(192,5)).toMatchObject({ready:true,solidBlocked:true});
  }finally{h.controller.dispose();}
 });

 it('never builds or swaps a buffer for the old space after a space change mid-refresh',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   // S4f: the atlas check no longer pauses the first pass, so it is paused at the chunk fetch.
   const release=h.hold(rev1.hash);h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.fetchBlob.mock.calls.some(([path])=>path.includes(rev1.hash))).toBe(true));
   // The player changes space while the old space's chunk is in flight.
   h.controller.update(h.connection,5n,view,source);release();
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('awaiting_publication'));
   await new Promise(resolve=>setTimeout(resolve,20));
   expect(h.controller.status).toMatchObject({state:'awaiting_publication',swaps:0,servingRevision:null,pendingRevision:null});
   expect(h.controller.store).toBeUndefined();
  }finally{h.controller.dispose();}
 });

 it('drops buffers of another space and never serves them there',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   h.controller.update(h.connection,5n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('awaiting_publication'));
   expect(h.controller.store).toBeUndefined();
  }finally{h.controller.dispose();}
 });
});

describe('shadow mode (unchanged)',()=>{
 it('stops on a source mismatch instead of following heads',async()=>{
  const h=harness({buildMode:'shadow'}),rev1=revision(0);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('shadow'));
   expect(h.controller.store).toBeUndefined();expect(h.controller.compare(5,5,false)).toMatchObject({ready:true});
   h.controller.update(h.connection,0n,view,{...source,contentHash:'changed'});
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('source_mismatch'));
   expect(h.controller.status.stale).toBe(false);expect(h.controller.compare(5,5,false)).toBeUndefined();
  }finally{h.controller.dispose();}
 });
});

describe('spawn readiness (static world S4f)',()=>{
 const ring=[[1,1],[0,1],[1,0],[0,0]] as const;
 it('`on`: loads the centre chunk first and serves the first revision once it is resident, without waiting for the atlas check',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0,'assets-other',ring);
  try{
   const atlas=h.hold('atlas'),late=h.hold(rev1.chunks[0]!.head.contentHash);// chunk 1:1 (ring only) stays in flight
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.store).toBeDefined());
   // Served on the centre chunk alone (the pin's core), with the atlas fetch and a ring chunk still pending.
   const store=h.controller.store!;
   expect(store.peekChunk(0,0)).toBeDefined();expect(store.peekChunk(1,1)).toBeUndefined();expect(store.pinnedReady).toBe(false);
   expect(h.controller.status).toMatchObject({servingRevision:'0:1',swaps:1,stale:false});
   // Nearest first: the centre chunk was requested before any ring chunk.
   const chunkPaths=h.fetchBlob.mock.calls.map(([path])=>path).filter(path=>!path.includes('atlas'));
   expect(chunkPaths[0]).toContain(rev1.chunks[3]!.head.contentHash);
   late();
   await vi.waitFor(()=>expect(h.controller.store?.pinnedReady).toBe(true));
   expect(h.controller.store).toBe(store);
   // The atlas check lands later and only marks the runtime stale (never a stop).
   atlas();
   await vi.waitFor(()=>expect(h.controller.status.staleReasons).toEqual(['asset']));
   expect(h.controller.store).toBe(store);
  }finally{h.controller.dispose();}
 });

 it('`on`: a later revision still swaps only once every pinned chunk is resident',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0,assetRevision,ring),rev2=revision(1,assetRevision,ring);
  try{
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
   const first=h.controller.store!;
   const release=h.hold(rev2.chunks[0]!.head.contentHash);h.publish(2,rev2);
   await vi.waitFor(()=>expect(h.controller.status.pendingRevision).toBe('0:2'));
   await new Promise(resolve=>setTimeout(resolve,20));
   expect(h.controller.store).toBe(first);
   release();
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
   expect(h.controller.store!.pinnedReady).toBe(true);
  }finally{h.controller.dispose();}
 });

 it('`on`: loads the pinned atlas packs only when pack delivery is enabled, and a failure is not fatal',async()=>{
  const loads:string[][]=[];let fail=true;
  const make=(loadAtlasPacks?:(ids:readonly string[])=>Promise<void>)=>{
   const h=harness({authority:'on'});
   const controller=new ChunkRuntimeController({buildMode:'on',authority:()=>'on',fetchBlob:h.fetchBlob,cache:null,...(loadAtlasPacks?{loadAtlasPacks}:{})});
   return {h,controller};
  };
  const enabled=make(async ids=>{loads.push([...ids]);if(fail){fail=false;throw new Error('atlas_pack_404');}});
  const rev1=revision(0);
  try{
   enabled.h.publish(1,rev1);enabled.controller.update(enabled.h.connection,0n,view,source);
   await vi.waitFor(()=>expect(enabled.controller.status.atlasPackFailures).toBe(1));
   expect(enabled.controller.store?.pinnedReady).toBe(true);expect(enabled.controller.status.state).toBe('on');
   expect(loads[0]).toEqual(['terrain-core']);
   // Retried on a later refresh, then not repeated for the same packs.
   enabled.controller.update(enabled.h.connection,0n,view,{...source});
   await vi.waitFor(()=>expect(loads).toHaveLength(2));
   expect(enabled.controller.status.atlasPackFailures).toBe(1);
   enabled.controller.update(enabled.h.connection,0n,view,{...source});
   await new Promise(resolve=>setTimeout(resolve,20));
   expect(loads).toHaveLength(2);
   expect(enabled.controller.status.atlasPacksPending).toBe(false);
  }finally{enabled.controller.dispose();}
  // S6: pending while the pinned packs load (spawn readiness waits on it), cleared once they settle.
  let release!:()=>void;
  const slow=make(()=>new Promise<void>(done=>{release=done;}));
  try{
   slow.h.publish(1,rev1);slow.controller.update(slow.h.connection,0n,view,source);
   await vi.waitFor(()=>expect(slow.controller.status.atlasPacksPending).toBe(true));
   release();
   await vi.waitFor(()=>expect(slow.controller.status.atlasPacksPending).toBe(false));
  }finally{slow.controller.dispose();}
  // Disabled (no loader passed): nothing is loaded; the consolidated atlas draws.
  const disabled=make();
  try{
   disabled.h.publish(1,rev1);disabled.controller.update(disabled.h.connection,0n,view,source);
   await vi.waitFor(()=>expect(disabled.controller.status.state).toBe('on'));
   expect(disabled.controller.status.atlasPackFailures).toBe(0);
  }finally{disabled.controller.dispose();}
 });

 it('`on`: asks for the packs its pictures have in this build, not for the names the map was published with',async()=>{
  const loads:string[][]=[],h=harness({authority:'on'});
  const controller=new ChunkRuntimeController({buildMode:'on',authority:()=>'on',fetchBlob:h.fetchBlob,cache:null,
   loadAtlasPacks:async ids=>{loads.push([...ids]);},
   atlasPackOf:asset=>({prop_village_well:'props-village',prop_smithy_tub:'props-smithy'})[asset]});
  try{
   h.publish(1,revision(0,undefined,undefined,['prop_gone_since','prop_smithy_tub','prop_village_well']));controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(loads).toHaveLength(1));
   expect(loads[0]).toEqual(['props-smithy','props-village']);
   expect(controller.status.atlasPackFailures).toBe(0);
  }finally{controller.dispose();}
 });

 it('checks the map against the pictures of its own release while the worker of the release before is in charge',async()=>{
  // That worker answers from its cache by the full address: the plain one still gives the index of the old pictures (BUG-184).
  const old=new TextEncoder().encode('{"assetPacks":{"old":1}}'),rev1=revision(0);
  const outcome=async(buildMode:ChunkRuntimeMode)=>{
   const h=harness({authority:'on'}),asked:string[]=[];
   const controller=new ChunkRuntimeController({buildMode,authority:()=>'on',cache:null,
    fetchBlob:async path=>{if(path.includes('atlas.packs'))asked.push(path);return path==='/generated/atlas.packs.json'?old:await h.fetchBlob(path);}});
   try{
    h.publish(1,rev1);controller.update(h.connection,0n,view,source);
    await vi.waitFor(()=>{expect(asked).toHaveLength(1);expect(controller.status.state).toMatch(/^(?:on|stale|shadow|asset_revision_mismatch)$/u);});
    await new Promise(resolve=>setTimeout(resolve,20));
    return {state:controller.status.state,stale:[...controller.status.staleReasons],asked};
   }finally{controller.dispose();}
  };
  vi.stubEnv('VITE_PWA_BUILD_ID',undefined);
  try{
   expect(await outcome('shadow')).toMatchObject({state:'asset_revision_mismatch',asked:['/generated/atlas.packs.json']});
   expect(await outcome('on')).toMatchObject({stale:['asset']});
   vi.stubEnv('VITE_PWA_BUILD_ID','new/build');
   expect(await outcome('shadow')).toMatchObject({state:'shadow',asked:['/generated/atlas.packs.json?build=new%2Fbuild']});
   expect(await outcome('on')).toMatchObject({state:'on',stale:[]});
  }finally{vi.unstubAllEnvs();}
 });

 it('shadow is unchanged: it waits for the atlas check, loads in manifest order and never serves',async()=>{
  const h=harness({buildMode:'shadow'}),rev1=revision(0,assetRevision,ring);
  try{
   const atlas=h.hold('atlas');
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await new Promise(resolve=>setTimeout(resolve,20));
   expect(h.fetchBlob.mock.calls.every(([path])=>path.includes('atlas'))).toBe(true);
   atlas();
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('shadow'));
   const chunkPaths=h.fetchBlob.mock.calls.map(([path])=>path).filter(path=>!path.includes('atlas'));
   expect(chunkPaths.map(path=>rev1.chunks.findIndex(chunk=>path.includes(chunk.head.contentHash)))).toEqual([0,1,2,3]);
   expect(h.controller.store).toBeUndefined();expect(h.controller.status.atlasPackFailures).toBe(0);
  }finally{h.controller.dispose();}
 });

 it('`on`: reports subscribing only until the space\'s first subscription applies, then never on a pin change',async()=>{
  const h=harness({authority:'on'});
  try{
   h.controller.update(h.connection,0n,view,source);
   expect(['idle','subscribing']).toContain(h.controller.status.state);
   await vi.waitFor(()=>expect(h.controller.status.state).toBe('awaiting_publication'));
   // Nothing published (a rollback): a window move re-subscribes the regional heads, but the
   // space-wide manifest query already answered, so movement is never held for it.
   h.controller.update(h.connection,0n,[640,640,700,700],source);
   expect(h.controller.status.state).toBe('awaiting_publication');
   await new Promise(resolve=>setTimeout(resolve,10));
   expect(h.controller.status.state).toBe('awaiting_publication');
  }finally{h.controller.dispose();}
 });

 it('`on`: exposes the serving store\'s chunks whose load failed, until they load',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0,assetRevision,ring);
  try{
   h.failing.add(rev1.chunks[0]!.head.contentHash);// 1:1 fails
   h.publish(1,rev1);h.controller.update(h.connection,0n,view,source);
   await vi.waitFor(()=>expect(h.controller.failedChunks.has('1:1')).toBe(true));
   expect(h.controller.store).toBeDefined();
   h.failing.clear();h.controller.update(h.connection,0n,view,{...source});
   await vi.waitFor(()=>expect(h.controller.failedChunks.size).toBe(0));
   expect(h.controller.store!.peekChunk(1,1)).toBeDefined();
  }finally{h.controller.dispose();}
  expect(new ChunkRuntimeController({buildMode:'shadow',cache:null}).failedChunks.size).toBe(0);
 });

 it('`on`: a space change forgets the applied subscription (topside, then a cave, then back before the cave applies)',async()=>{
  const events={onInsert:()=>undefined,onUpdate:()=>undefined,onDelete:()=>undefined};
  const pending:Array<()=>void>=[];
  const builder=()=>{let applied=()=>{};const b={onApplied:(fn:()=>void)=>{applied=fn;return b;},onError:()=>b,
   subscribe:()=>{pending.push(()=>applied());return{unsubscribe:()=>undefined};}};return b;};
  const connection={db:{worldChunkShadow:{...events,spaceId:{find:()=>undefined}},worldChunkHead:{...events,iter:()=>[]}},
   subscriptionBuilder:builder} as unknown as DbConnection;
  const controller=new ChunkRuntimeController({buildMode:'on',authority:()=>'on',fetchBlob:async()=>new Uint8Array(),cache:null});
  try{
   controller.update(connection,0n,view,source);
   pending.shift()!(); // manifest
   pending.shift()!(); // heads
   await vi.waitFor(()=>expect(controller.status.state).toBe('awaiting_publication'));
   controller.update(connection,7n,view,source);// a cave: its subscription has not applied
   await vi.waitFor(()=>expect(controller.status.state).toBe('subscribing'));
   controller.update(connection,0n,view,source);// back to topside before the cave applied
   await new Promise(resolve=>setTimeout(resolve,10));
   expect(controller.status.state).toBe('subscribing');
   // The superseded cave subscription applying late changes nothing; topside's own does.
   pending.shift()!();pending.shift()!(); // obsolete cave manifest and heads
   pending.pop()!(); // current heads alone cannot establish publication absence
   await new Promise(resolve=>setTimeout(resolve,10));
   expect(controller.status.state).toBe('subscribing');
   pending.shift()!();
   await vi.waitFor(()=>expect(controller.status.state).toBe('awaiting_publication'));
  }finally{controller.dispose();}
 });
});

describe('database blob fallback (static world S7b, review of #297)',()=>{
 it('reads an unserved blob over the connection current at call time, so a reconnect at the same revision recovers',async()=>{
  const h=harness({authority:'on'}),rev1=revision(0);
  const reads:string[]=[];
  const withProcedure=(name:string,answer:()=>Promise<Uint8Array>)=>({...(h.connection as object),
   procedures:{readWorldChunkBlob:async()=>{reads.push(name);return answer();}}} as unknown as DbConnection);
  const dead=withProcedure('dead',()=>Promise.reject(new Error('connection closed')));
  const fresh=withProcedure('fresh',async()=>rev1.bytes);
  try{
   h.failing.add(rev1.hash);h.publish(1,rev1);
   h.controller.update(dead,0n,view,source);
   await vi.waitFor(()=>expect(reads).toContain('dead'));
   h.controller.update(fresh,0n,view,source);h.controller.retry();
   await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:1'));
   expect(reads.at(-1)).toBe('fresh');
   expect(h.controller.sample(5,5)).toMatchObject({ready:true});
  }finally{h.controller.dispose();}
 });
});

it('ignores settled duplicate positions but still reacts to stationary publication and source changes',async()=>{
 const h=harness({authority:'on'});
 try{
  h.publish(1,revision(0));h.controller.update(h.connection,0n,view,source);
  await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
  const scans=vi.spyOn(h.connection.db.worldChunkHead,'iter');
  for(let i=0;i<100;i++)h.controller.update(h.connection,0n,[...view],{...source});
  await Promise.resolve();
  expect(scans).not.toHaveBeenCalled();
  h.publish(2,revision(1));
  await vi.waitFor(()=>expect(h.controller.status.servingRevision).toBe('0:2'));
  expect(h.controller.sample(5,5)?.solidBlocked).toBe(true);
  h.controller.update(h.connection,0n,view,{contentHash:'other'});
  await vi.waitFor(()=>expect(h.controller.status.staleReasons).toEqual(['content']));
 }finally{h.controller.dispose();}
});

describe('a far land that is about to be entered',()=>{
 it('puts the ring round the place into the cache, asks for its pictures, and does not mind a lost piece',async()=>{
  const coords=[0,1,2,3,4].map(cx=>[cx,0] as const),kept=new Map<string,Uint8Array>();
  const cache={get:async(hash:string)=>kept.get(hash),put:async(hash:string,bytes:Uint8Array)=>{kept.set(hash,bytes);},prune:async()=>undefined} as unknown as ChunkBlobCache;
  const h=harness({authority:'on',cache}),published=revision(0,assetRevision,coords);
  h.publish(1,published);h.controller.update(h.connection,0n,view,source);
  await vi.waitFor(()=>expect(h.controller.status.state).toBe('on'));
  h.failing.add(published.chunks[4]!.head.contentHash);
  await h.controller.prefetch(3*64+5,10);
  expect([2,3,4].map(at=>kept.has(published.chunks[at]!.head.contentHash))).toEqual([true,true,false]);
 });
 it('asks for the publication of the sea beyond once, and fetches its ring when it is known',async()=>{
  const kept=new Map<string,Uint8Array>(),cache={get:async(hash:string)=>kept.get(hash),put:async(hash:string,bytes:Uint8Array)=>{kept.set(hash,bytes);},prune:async()=>undefined} as unknown as ChunkBlobCache;
  const h=harness({authority:'on',cache}),published=revision(0,assetRevision,[[0,0],[1,0]]);
  h.controller.update(h.connection,0n,view,source);await Promise.resolve();
  const queries:string[][]=[],connection={...h.connection,subscriptionBuilder:()=>({subscribe:(query:string[])=>{queries.push(query);}})} as unknown as typeof h.connection;
  expect(h.controller.prefetchBeyond(connection,0,5,5)).toBe(false);expect(h.controller.prefetchBeyond(connection,0,5,5)).toBe(false);
  expect(queries).toEqual([['SELECT * FROM world_chunk_shadow WHERE space_id = 0']]);
  h.publish(1,published);await vi.waitFor(()=>expect(h.controller.status.mode).toBe('on'));
  expect(h.controller.prefetchBeyond(connection,0,5,5)).toBe(true);
  await vi.waitFor(()=>expect(published.chunks.every(({head})=>kept.has(head.contentHash))).toBe(true));
  h.controller.dispose();
 });
});
