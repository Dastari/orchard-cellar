import {WorkAhead} from '../work-ahead.js';
import {decodeWorldChunk,encodeWorldChunk,publicationBlobReader} from '@orchard/sim/world-chunk';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {describe,expect,it,vi} from 'vitest';
import {CHUNK_MANIFEST_MAX_LENGTH} from '@orchard/sim/chunk-runtime';
import {runtimeChunkFixture} from '@orchard/sim/chunk-runtime-fixture';
import {chunkHistoryBlobReferences} from '../live-map-chunk-history.js';
import {chunkHistoryFixture} from '../live-map-chunk-history.fixture.js';
import * as checkedChunks from './checked-chunks.js';
import {CHUNK_PUBLICATION_MAX_BYTES,CHUNK_STAGE_QUOTA_BYTES,CHUNK_STAGE_TTL_MICROS,ChunkBlobReadLimiter,planChunkStage,shadowPublicationRefusalCode,validateShadowBlob,validateShadowPublication} from './chunk-shadow-runtime.js';
const source=ts.createSourceFile('index.ts',readFileSync(new URL('../index.ts',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true);
class SenderError extends Error {}
/** The real index.ts refusal mapping, compiled with this test's SenderError. */
function refusals(){
 const fn=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='withShadowPublicationRefusals');
 if(!fn)throw new Error('withShadowPublicationRefusals');
 const code=ts.transpileModule(`return ${fn.getText(source)};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 return new Function('shadowPublicationRefusalCode','SenderError',code)(shadowPublicationRefusalCode,SenderError) as <T>(run:()=>T)=>T;
}
function topLevelFunctions(names:readonly string[]):string{
 return names.map(name=>{
  const fn=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name);
  if(!fn)throw new Error(name);
  return fn.getText(source);
 }).join('\n');
}
/** The real reducer (with the real index.ts helpers it calls), compiled against injected dependencies. */
function reducer(name:string,owner:()=>void,extra:Record<string,unknown>={},helpers:readonly string[]=['commitWorldChunkShadow']){
 const statement=source.statements.find(node=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(d=>d.name.getText(source)===name));
 if(!statement||!ts.isVariableStatement(statement))throw new Error(name);
 const declaration=statement.declarationList.declarations[0]!;
 const code=ts.transpileModule(`${topLevelFunctions([...helpers,"historyBlobReader","replaceChunkHeads"])}\nreturn ${declaration.initializer!.getText(source)};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const t={array:()=>null,u8:()=>null,string:()=>null,u32:()=>null,u64:()=>null,i32:()=>null};
 const dependencies:Record<string,unknown>={accountOnly:(run:unknown)=>run,WorkAhead,mapPublicationInput:{},spacetimedb:{reducer:(_schema:unknown,handler:unknown)=>handler,procedure:(_schema:unknown,_returns:unknown,handler:unknown)=>handler},t,publicationBlobReader,requireWorldOwner:owner,validateShadowBlob,validateShadowPublication,
  contentRegistry:()=>({contentHash:'content-1'}),TOPSIDE_SPACE_ID:0,CHUNK_MANIFEST_MAX_LENGTH,LIVE_ISLAND_MAP_ID:'live-island',SenderError,withShadowPublicationRefusals:refusals(),
  requireCurrentEditor:()=>{},requireLiveMapPublisher:owner,planChunkStage,chunkHistoryBlobReferences,chunkBlobReadLimiter:new ChunkBlobReadLimiter(),chunkAuthorityDispatcher:{handedIn:()=>undefined},landRuntimes:{handedIn:()=>undefined},landSpace:()=>null,...checkedChunks,
  checkedChunksOf:(ctx:{db:checkedChunks.ChunkTables})=>checkedChunks.checkedChunks(ctx.db,check=>{ctx.db.world_chunk_checked.insert(check);}),blobsOfPublication:()=>()=>undefined,
  publishedTerrainPictures:()=>({look:()=>undefined,commit:()=>undefined}),...extra};
 const handler=new Function(...Object.keys(dependencies),code)(...Object.values(dependencies)) as (ctx:unknown,args:unknown)=>unknown;
 return ((ctx:unknown,args:unknown)=>handler(withChunkStage(ctx),args)) as (ctx:unknown,args:unknown)=>void;
}
/** The stage table, heads index and clock a fixture leaves out (empty, time 0). */
function withChunkStage(ctx:unknown):unknown{
 const value=ctx as {timestamp?:unknown;db?:Record<string,Record<string,unknown>>;withTx?:unknown};
 if(value.withTx!==undefined||value.db===undefined)return ctx;
 value.timestamp??={microsSinceUnixEpoch:0n};
 value.db['world_chunk_blob_stage']??={by_staged_by:{filter:()=>[]},contentHash:{delete:()=>true,find:()=>null},insert:()=>undefined};
 value.db['live_map_chunk_revision']??={iter:()=>[]};
 value.db['world_chunk_checked']??={contentHash:{find:()=>null,delete:()=>true},insert:()=>undefined};
 const heads=value.db['world_chunk_head']??={};
 heads['by_space']??={filter:()=>[]};
 // The heads of every space: these fixtures know one.
 heads['iter']??=()=>(heads['by_space'] as {filter:(space:bigint)=>unknown}).filter(0n);
 const blobs=value.db['world_chunk_blob'] as {contentHash?:Record<string,unknown>}|undefined;
 if(blobs?.contentHash!==undefined)blobs.contentHash['delete']??=()=>true;
 return ctx;
}
it('actual staging reducer enforces ownership before writing and deduplicates immutable blobs',()=>{
 const {blobs}=runtimeChunkFixture();let row:unknown=null;const insert=vi.fn((value:unknown)=>{row=value;});
 const ctx={senderAuth:{jwt:null},sender:{toHexString:()=>'a'},db:{membership:{identity:{find:()=>null}},studio_scope_grant:{id:{find:()=>null}},world_chunk_blob:{contentHash:{find:()=>row},insert}}};
 expect(()=>reducer('stageWorldChunkBlob',()=>{throw new Error('owner_required');})(ctx,{bytes:blobs[0]})).toThrow(/owner/);expect(insert).not.toHaveBeenCalled();
 const stage=reducer('stageWorldChunkBlob',()=>{});stage(ctx,{bytes:blobs[0]});stage(ctx,{bytes:blobs[0]});expect(insert).toHaveBeenCalledTimes(1);
 // A known refusal reaches the client as a SenderError code; a decoder fault stays a plain error.
 expect(()=>stage(ctx,{bytes:new Uint8Array(1024*1024+1)})).toThrow(new SenderError('chunk_blob_too_large'));
 let fault:unknown;try{stage(ctx,{bytes:new Uint8Array(16)});}catch(error){fault=error;}
 expect(fault).toBeInstanceOf(Error);expect(fault).not.toBeInstanceOf(SenderError);expect(insert).toHaveBeenCalledTimes(1);
});
it('hands a chunk to the ground of its own space: the island, or the land it is made for',()=>{
 const island=vi.fn(),land=vi.fn(),own=decodeWorldChunk(runtimeChunkFixture().blobs[0]!);
 const stage=reducer('stageWorldChunkBlob',()=>{},{chunkAuthorityDispatcher:{handedIn:island},landRuntimes:{handedIn:land},landSpace:(_registry:unknown,spaceId:number)=>({spaceId,sizeTiles:128})});
 const ctx=()=>({sender:'a',db:{world_chunk_blob:{contentHash:{find:()=>null},insert:()=>undefined}}});
 stage(ctx(),{bytes:runtimeChunkFixture().blobs[0]});expect(island).toHaveBeenCalledTimes(1);expect(land).not.toHaveBeenCalled();
 const bytes=encodeWorldChunk({...own,spaceId:7});stage(ctx(),{bytes});
 expect(island).toHaveBeenCalledTimes(1);expect(land).toHaveBeenCalledWith({spaceId:7,sizeTiles:128},expect.objectContaining({spaceId:7}),bytes.length);
});
it('actual publication checks completeness before replacing public heads',()=>{
 const {manifest,blobs}=runtimeChunkFixture();const inserted:unknown[]=[];const state:{blob?:Uint8Array}={};let shadow:unknown=null;
 const ctx={senderAuth:{jwt:null},sender:'a',db:{membership:{identity:{find:()=>null}},live_map_document:{mapId:{find:()=>({revision:3,contentHash:'map-3'})}},
 world_chunk_blob:{contentHash:{find:()=>state.blob?{bytes:state.blob}:null}},world_chunk_shadow:{spaceId:{find:()=>shadow,update:(r:unknown)=>{shadow=r;}},insert:(r:unknown)=>{shadow=r;}},
 world_chunk_head:{by_space:{filter:()=>[]},id:{delete:vi.fn()},insert:(r:unknown)=>inserted.push(r)}}};
 const publish=reducer('publishWorldChunkShadow',()=>{}),args={manifestJson:JSON.stringify(manifest),mapId:'live-island',contentHash:'content-1',expectedRevision:0};
 expect(()=>publish(ctx,args)).toThrow(new SenderError('chunk_shadow_blob_missing'));expect(inserted).toHaveLength(0);
 state.blob=blobs[0]!;publish(ctx,args);expect(inserted).toHaveLength(1);expect(shadow).toMatchObject({revision:1,spaceId:0n});
 let conflict:unknown;try{publish(ctx,args);}catch(error){conflict=error;}
 expect(conflict).toBeInstanceOf(SenderError);expect((conflict as Error).message).toBe('chunk_shadow_revision_conflict');expect(inserted).toHaveLength(1);
});
it('takes a map of twice the northern land in one publication and nothing above 256 MiB',()=>{
 const {manifest}=runtimeChunkFixture(),chunks=(byteLength:number)=>Array.from({length:512},(_,index)=>({cx:index%32,cy:Math.floor(index/32),contentHash:manifest.chunks[0]!.contentHash,byteLength}));
 const publish=(byteLength:number)=>validateShadowPublication({manifestJson:JSON.stringify({...manifest,width:2048,height:1024,chunks:chunks(byteLength)}),contentHash:'content-1',expectedRevision:0},
  {mapRevision:manifest.sourceRevision,mapHash:manifest.sourceHash,contentHash:'content-1',shadowRevision:0},()=>undefined);
 expect(CHUNK_PUBLICATION_MAX_BYTES).toBeGreaterThan(150*2**20);
 // Within the limit it goes on to ask for the first chunk; above it nothing is read.
 expect(()=>publish(CHUNK_PUBLICATION_MAX_BYTES/512)).toThrow('chunk_shadow_blob_missing');
 expect(()=>publish(CHUNK_PUBLICATION_MAX_BYTES/512+1)).toThrow('chunk_shadow_publication_too_large');
});
it('checks map access again on each staged blob and picture, even for admins',()=>{
 const {blobs}=runtimeChunkFixture();const insert=vi.fn();
 const ctx={db:{world_chunk_blob:{contentHash:{find:()=>null},insert}}};
 const publisher=vi.fn(()=>{throw new Error('map_required');});
 const stage=reducer('stageWorldChunkBlob',()=>{},{requireLiveMapPublisher:publisher});
 const pictures=reducer('stageTerrainPictures',()=>{},{requireLiveMapPublisher:publisher});
 expect(()=>stage(ctx,{bytes:blobs[0]})).toThrow('map_required');
 expect(()=>pictures(ctx,{pictures:[]})).toThrow('map_required');
 expect(publisher).toHaveBeenCalledTimes(2);expect(insert).not.toHaveBeenCalled();
});

describe('publishLiveMapWithChunks (static world S7b): map and chunks in one transaction',()=>{
 const {manifest,blobs}=runtimeChunkFixture();
 /** The fixture manifest pins map head 3:map-3; the map starts at 2:map-2 and the publication commits 3:map-3. */
 function world(options:{servable?:'ok'|'incomplete'|'lag';harm?:string;prepared?:'document'|'retry';mapCommits?:{revision:number;contentHash:string}}={}){
  const events:string[]=[];const inserted:unknown[]=[];let map={revision:2,contentHash:'map-2'};let shadow:{revision:number;manifestJson:string;contentHash:string}|null=null;
  const ctx={senderAuth:{jwt:null},sender:{toHexString:()=>'a'},db:{membership:{identity:{find:()=>null}},
   live_map_document:{mapId:{find:()=>map}},world_chunk_blob:{contentHash:{find:()=>({bytes:blobs[0]})}},
   world_chunk_shadow:{spaceId:{find:()=>shadow,update:(r:typeof shadow)=>{shadow=r;}},insert:(r:typeof shadow)=>{shadow=r;}},
   world_chunk_head:{by_space:{filter:()=>[]},id:{delete:vi.fn()},insert:(r:unknown)=>inserted.push(r)}}};
  const servable=options.servable??'ok';
  const dispatcher={
   select:()=>{events.push('select');return servable==='incomplete'?null:{source:'chunks',revision:shadow?.revision??0};},
   status:()=>({lastResolution:servable==='incomplete'?{ok:false,reason:'incomplete',key:'k'}:{ok:true,key:'k',...(servable==='lag'?{lag:['map']}:{})}}),
   release:()=>{events.push('release');},
  };
  const publish=reducer('publishLiveMapWithChunks',()=>{},{
   requireLiveMapPublisher:()=>{events.push('auth');},
   preparedLiveMapPublication:()=>(events.push('prepare'),options.prepared==='retry'?null:{document:{id:'live-island'},readHead:vi.fn()}),
   commitLiveMapSnapshot:(_ctx:unknown,_document:unknown,_expected:number,_mutation:string,{afterHead}:{afterHead:()=>void})=>{
    map=options.mapCommits??{revision:3,contentHash:'map-3'};events.push('head');afterHead();events.push('resource-moves');
   },
   chunkAuthorityDispatcher:dispatcher,chunkAuthoritySource:()=>({}),
   requireNobodyHarmed:(before:{revision:number},after:{revision:number},_db:unknown,_registry:unknown,refuse:(message:string)=>Error)=>{
    events.push(`harm ${before.revision}-${after.revision}`);if(options.harm!==undefined)throw refuse(options.harm);
   },
  },['publishMapAndChunks','commitWorldChunkShadow','requireServableChunkPublication','requireSameChunkAssetRevision','islandBeforePublication','requireIslandHarmsNobody']);
  const args={mapId:'live-island',expectedRevision:2,documentJson:'{}',clientMutationId:'m-1',manifestJson:JSON.stringify(manifest),contentHash:'content-1',expectedChunkRevision:0};
  return {ctx,args,publish,events,inserted,shadow:()=>shadow,setShadow:(value:typeof shadow)=>{shadow=value;}};
 }
 const refusal=(run:()=>void):string=>{try{run();}catch(error){expect(error).toBeInstanceOf(SenderError);return (error as Error).message;}throw new Error('expected a refusal');};

 it('commits the chunk heads right after the new map head, then requires the publication to serve, before the island is read',()=>{
  const w=world();w.publish(w.ctx,w.args);
  expect(w.events).toEqual(['auth','prepare','head','select','resource-moves']);
  expect(w.inserted).toHaveLength(1);expect(w.shadow()).toMatchObject({revision:1,contentHash:'content-1',manifestJson:w.args.manifestJson});
 });
 it('refuses (rolling the map back) a manifest not pinned to the head this publication commits, and drops cached runtimes',()=>{
  const w=world({mapCommits:{revision:3,contentHash:'map-3-other'}});
  expect(refusal(()=>w.publish(w.ctx,w.args))).toBe('chunk_shadow_source_conflict');
  expect(w.events).toEqual(['auth','prepare','head','release']);expect(w.inserted).toHaveLength(0);
 });
 it('refuses a publication that changes the current asset revision (only the release lane moves it)',()=>{
  const w=world();w.setShadow({revision:1,contentHash:'content-1',manifestJson:JSON.stringify({...manifest,assetRevision:'other-art'})});
  expect(refusal(()=>w.publish(w.ctx,{...w.args,expectedChunkRevision:1}))).toBe('chunk_asset_revision_changed');
  expect(w.events).toEqual(['auth','select','prepare','head','release']);expect(w.inserted).toHaveLength(0);
 });
 it('looks at the island before and after, and refuses (rolling the map back) when it takes something from anybody',()=>{
  const published={revision:1,contentHash:'content-1',manifestJson:JSON.stringify(manifest)};
  const kind=world();kind.setShadow({...published});kind.publish(kind.ctx,{...kind.args,expectedChunkRevision:1});
  expect(kind.events).toEqual(['auth','select','prepare','head','select','harm 1-2','resource-moves']);
  const harmful=world({harm:'map_change_refused:{}'});harmful.setShadow({...published});
  expect(refusal(()=>harmful.publish(harmful.ctx,{...harmful.args,expectedChunkRevision:1}))).toBe('map_change_refused:{}');
  expect(harmful.events).toEqual(['auth','select','prepare','head','select','harm 1-2','release']);
  // Without the ground as it is, nobody can say what the map takes away.
  const unknown=world({servable:'incomplete'});unknown.setShadow({...published});
  expect(refusal(()=>unknown.publish(unknown.ctx,{...unknown.args,expectedChunkRevision:1}))).toBe('map_change_unchecked');
  expect(unknown.events).toEqual(['auth','select']);
 });
 it('refuses a chunk revision conflict and a non-topside map',()=>{
  const w=world();expect(refusal(()=>w.publish(w.ctx,{...w.args,expectedChunkRevision:5}))).toBe('chunk_shadow_revision_conflict');
  const other=world();expect(refusal(()=>other.publish(other.ctx,{...other.args,mapId:'cellar'}))).toBe('chunk_shadow_space_not_supported');
  expect(other.events).toEqual(['auth']);
 });
 it('refuses a publication that would not serve, or would serve lagging',()=>{
  const incomplete=world({servable:'incomplete'});
  expect(refusal(()=>incomplete.publish(incomplete.ctx,incomplete.args))).toBe('chunk_publication_unservable:incomplete');
  expect(incomplete.events).toEqual(['auth','prepare','head','select','release']);
  const lag=world({servable:'lag'});expect(refusal(()=>lag.publish(lag.ctx,lag.args))).toBe('chunk_publication_lagging:map');
 });
 it('an identical retry is a no-op; a retry whose chunk half never committed publishes it',()=>{
  const w=world({prepared:'retry'});
  // The map half committed earlier (the head is 3:map-3); the chunk half did not.
  w.ctx.db.live_map_document.mapId.find=()=>({revision:3,contentHash:'map-3'});
  w.publish(w.ctx,w.args);expect(w.inserted).toHaveLength(1);expect(w.shadow()).toMatchObject({revision:1});
  w.publish(w.ctx,{...w.args,expectedChunkRevision:0});expect(w.inserted).toHaveLength(1);
  expect(w.events.filter(event=>event==='head')).toEqual([]);
 });
});

it('readWorldChunkBlob returns only the blob a current head references, to members',()=>{
 const {blobs}=runtimeChunkFixture();const heads=new Map([['0:1:2',{contentHash:'hash-a'}]]);const stored=new Map([['hash-a',{bytes:blobs[0]}]]);
 let member=true;
 const tx={senderAuth:{jwt:null},sender:{toHexString:()=>'a'},timestamp:{microsSinceUnixEpoch:0n},db:{membership:{identity:{find:()=>null}},world_chunk_head:{id:{find:(id:string)=>heads.get(id)??null}},
  world_chunk_blob:{contentHash:{find:(hash:string)=>stored.get(hash)??null}}}};
 const read=reducer('readWorldChunkBlob',()=>{},{requireAuthorizedSender:()=>{if(!member)throw new SenderError('not_authorized');}},[]) as unknown as
  (ctx:unknown,args:{spaceId:bigint;cx:number;cy:number;contentHash:string})=>unknown;
 const ctx={withTx:<T>(run:(value:typeof tx)=>T)=>run(tx)};
 expect(read(ctx,{spaceId:0n,cx:1,cy:2,contentHash:'hash-a'})).toBe(blobs[0]);
 expect(()=>read(ctx,{spaceId:0n,cx:1,cy:2,contentHash:'hash-b'})).toThrow(new SenderError('chunk_blob_not_published'));
 expect(()=>read(ctx,{spaceId:0n,cx:2,cy:2,contentHash:'hash-a'})).toThrow(new SenderError('chunk_blob_not_published'));
 stored.clear();expect(()=>read(ctx,{spaceId:0n,cx:1,cy:2,contentHash:'hash-a'})).toThrow(new SenderError('chunk_blob_missing'));
 member=false;expect(()=>read(ctx,{spaceId:0n,cx:1,cy:2,contentHash:'hash-a'})).toThrow(/not_authorized/);
});

describe('chunk staging quota and expiry (review of #296)',()=>{
 const row=(contentHash:string,stagedAtMicros:bigint,byteLength=1)=>({contentHash,stagedAtMicros,byteLength});
 it('expires a sender\'s stage rows after the TTL, removing only the blobs no head references',()=>{
  const plan=planChunkStage([row('old',0n),row('old-published',0n),row('new',CHUNK_STAGE_TTL_MICROS)],new Set(['old-published']),CHUNK_STAGE_TTL_MICROS,1);
  expect(plan.expired).toEqual([{contentHash:'old',deleteBlob:true},{contentHash:'old-published',deleteBlob:false}]);
  expect(plan.allowed).toBe(true);
 });
 it('bounds the unreferenced bytes one sender holds',()=>{
  expect(planChunkStage([row('a',10n,CHUNK_STAGE_QUOTA_BYTES-10)],new Set(),10n,10).allowed).toBe(true);
  expect(planChunkStage([row('a',10n,CHUNK_STAGE_QUOTA_BYTES-10)],new Set(),10n,11).allowed).toBe(false);
  // Published (referenced) and expired bytes do not count.
  expect(planChunkStage([row('a',10n,CHUNK_STAGE_QUOTA_BYTES)],new Set(['a']),10n,11).allowed).toBe(true);
  expect(planChunkStage([row('a',0n,CHUNK_STAGE_QUOTA_BYTES)],new Set(),CHUNK_STAGE_TTL_MICROS,11).allowed).toBe(true);
 });
 it('the staging reducer refuses over quota and removes its expired blobs',()=>{
  const {blobs}=runtimeChunkFixture();const deleted:string[]=[];const inserted:unknown[]=[];
  const stageRows=[{contentHash:'stale',stagedAt:{microsSinceUnixEpoch:0n},byteLength:10},{contentHash:'big',stagedAt:{microsSinceUnixEpoch:CHUNK_STAGE_TTL_MICROS},byteLength:CHUNK_STAGE_QUOTA_BYTES}];
  const ctx={senderAuth:{jwt:null},sender:{toHexString:()=>'a'},timestamp:{microsSinceUnixEpoch:CHUNK_STAGE_TTL_MICROS},db:{membership:{identity:{find:()=>null}},
   studio_scope_grant:{id:{find:()=>null}},world_chunk_head:{by_space:{filter:()=>[]}},
   world_chunk_blob:{contentHash:{find:()=>null,delete:(hash:string)=>deleted.push(`blob:${hash}`)},insert:(value:unknown)=>inserted.push(value)},
   world_chunk_blob_stage:{by_staged_by:{filter:()=>stageRows},contentHash:{delete:(hash:string)=>deleted.push(`stage:${hash}`)},insert:(value:unknown)=>inserted.push(value)}}};
  const stage=reducer('stageWorldChunkBlob',()=>{});
  expect(()=>stage(ctx,{bytes:blobs[0]})).toThrow(new SenderError('chunk_stage_quota_exceeded'));
  expect(deleted).toEqual(['stage:stale','blob:stale']);expect(inserted).toEqual([]);
  stageRows.pop();deleted.length=0;
  stage(ctx,{bytes:blobs[0]});expect(inserted).toHaveLength(2);
  expect(inserted[1]).toMatchObject({stagedBy:ctx.sender,byteLength:blobs[0]!.length});
 });
 it('a blob handed in again waits a full time anew, so the rest of its publication cannot expire it',()=>{
  const {blobs}=runtimeChunkFixture([[0,0],[1,0]]);interface Row {readonly contentHash:string;readonly stagedBy:unknown;readonly stagedAt:{readonly microsSinceUnixEpoch:bigint};readonly byteLength:number}
  const table=<T extends {readonly contentHash:string}>()=>{const rows=new Map<string,T>();return {rows,insert:(row:T)=>{rows.set(row.contentHash,row);},
   contentHash:{find:(hash:string)=>rows.get(hash)??null,update:(row:T)=>{rows.set(row.contentHash,row);},delete:(hash:string)=>rows.delete(hash)}};};
  const stored=table<{readonly contentHash:string}>(),waiting=table<Row>(),sender={toHexString:()=>'a'};
  const ctx={senderAuth:{jwt:null},sender,timestamp:{microsSinceUnixEpoch:0n},db:{membership:{identity:{find:()=>null}},studio_scope_grant:{id:{find:()=>null}},world_chunk_head:{by_space:{filter:()=>[]}},
   world_chunk_blob:stored,world_chunk_blob_stage:{...waiting,by_staged_by:{filter:()=>[...waiting.rows.values()]}}}};
  const stage=reducer('stageWorldChunkBlob',()=>{});stage(ctx,{bytes:blobs[0]});const [first]=stored.rows.keys();
  // An hour later the same publication is tried again: the first blob is there already, the second is new.
  ctx.timestamp={microsSinceUnixEpoch:CHUNK_STAGE_TTL_MICROS};stage(ctx,{bytes:blobs[0]});stage(ctx,{bytes:blobs[1]});
  expect(stored.rows.size).toBe(2);expect(stored.rows.has(first!)).toBe(true);
  expect(waiting.rows.get(first!)).toMatchObject({stagedBy:sender,stagedAt:{microsSinceUnixEpoch:CHUNK_STAGE_TTL_MICROS}});
 });
 it('the actual staging reducer preserves archived blobs after live heads move, including through expiry and quota cleanup',()=>{
  const history=chunkHistoryFixture();const {blobs}=runtimeChunkFixture();
  const hash=history.manifest.chunks[0]!.contentHash;const deleted:string[]=[];const inserted:unknown[]=[];let archivedAt=0n;
  const ctx={senderAuth:{jwt:null},sender:{toHexString:()=>'a'},timestamp:{microsSinceUnixEpoch:CHUNK_STAGE_TTL_MICROS},db:{
   membership:{identity:{find:()=>null}},studio_scope_grant:{id:{find:()=>null}},world_chunk_head:{by_space:{filter:()=>[]}},
   live_map_chunk_revision:{iter:()=>[{manifestJson:history.manifestJson}]},
   world_chunk_blob:{contentHash:{find:()=>null,delete:(value:string)=>deleted.push(`blob:${value}`)},insert:(value:unknown)=>inserted.push(value)},
   world_chunk_blob_stage:{by_staged_by:{filter:()=>[
    {contentHash:hash,stagedAt:{microsSinceUnixEpoch:archivedAt},byteLength:CHUNK_STAGE_QUOTA_BYTES},
    {contentHash:'unreferenced',stagedAt:{microsSinceUnixEpoch:0n},byteLength:1}]},
    contentHash:{delete:(value:string)=>deleted.push(`stage:${value}`)},insert:(value:unknown)=>inserted.push(value)}}};
  reducer('stageWorldChunkBlob',()=>{})(ctx,{bytes:blobs[0]});
  expect(deleted).toEqual([`stage:${hash}`,'stage:unreferenced','blob:unreferenced']);
  expect(inserted).toHaveLength(2);
  // A still-fresh historical reference is likewise excluded from temporary sender quota.
  archivedAt=CHUNK_STAGE_TTL_MICROS;deleted.length=0;inserted.length=0;
  reducer('stageWorldChunkBlob',()=>{})(ctx,{bytes:blobs[0]});
  expect(deleted).toEqual(['stage:unreferenced','blob:unreferenced']);expect(inserted).toHaveLength(2);
 });
});

describe('blob reads and asset revision (review of #296)',()=>{
 it('limits blob reads per sender per window',()=>{
  const limiter=new ChunkBlobReadLimiter(2,100n,2);
  expect([limiter.take('a',0n),limiter.take('a',1n),limiter.take('a',2n)]).toEqual([true,true,false]);
  expect(limiter.take('b',2n)).toBe(true);
  expect(limiter.take('a',100n)).toBe(true);
  expect(limiter.take('c',100n)).toBe(true); // bounded: an expired sender window is dropped
 });
 it('a Studio publication must keep the current asset revision',()=>{
  const fn=topLevelFunctions(['requireSameChunkAssetRevision']);
  const code=ts.transpileModule(`${fn}\nreturn requireSameChunkAssetRevision;`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const check=new Function('SenderError','TOPSIDE_SPACE_ID',code)(SenderError,0) as (ctx:unknown,json:string)=>void;
  let current:unknown=null;const ctx={db:{world_chunk_shadow:{spaceId:{find:()=>current}}}};
  expect(()=>check(ctx,'{"assetRevision":"a"}')).not.toThrow(); // nothing published yet
  current={manifestJson:'{"assetRevision":"a"}'};
  expect(()=>check(ctx,'{"assetRevision":"a"}')).not.toThrow();
  expect(()=>check(ctx,'{"assetRevision":"b"}')).toThrow(new SenderError('chunk_asset_revision_changed'));
 });
});
