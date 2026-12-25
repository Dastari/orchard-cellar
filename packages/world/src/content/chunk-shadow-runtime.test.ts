import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {CHUNK_MANIFEST_MAX_LENGTH} from '@orchard/sim/chunk-runtime';
import {runtimeChunkFixture} from '@orchard/sim/chunk-runtime-fixture';
import {checkedChunk} from './checked-chunks.js';
import {planChunkStage,SHADOW_PUBLICATION_REFUSAL_CODES,shadowPublicationRefusalCode,validateShadowBlob,validateShadowPublication,ShadowChunkCollisionCache} from './chunk-shadow-runtime.js';
/** What the check of these bytes finds, as at the hand-in. */
const checked=(read:()=>Uint8Array|undefined)=>()=>{const bytes=read();return bytes&&checkedChunk(validateShadowBlob(bytes),bytes.length);};
it('publishes only complete verified data at the exact map/content/CAS revision',()=>{
 const {manifest,blobs}=runtimeChunkFixture(),input={manifestJson:JSON.stringify(manifest),contentHash:'content-1',expectedRevision:0};
 const current={mapRevision:3,mapHash:'map-3',contentHash:'content-1',shadowRevision:0};
 expect(validateShadowPublication(input,current,checked(()=>blobs[0]))).toEqual(manifest);
 const seen:string[]=[];validateShadowPublication(input,current,checked(()=>blobs[0]),chunk=>seen.push(chunk.contentHash));expect(seen).toEqual(manifest.chunks.map(head=>head.contentHash));
 expect(()=>validateShadowPublication(input,{...current,shadowRevision:1},checked(()=>blobs[0]))).toThrow(/revision_conflict/);
 expect(()=>validateShadowPublication(input,{...current,contentHash:'other'},checked(()=>blobs[0]))).toThrow(/source_conflict/);
 expect(()=>validateShadowPublication(input,current,()=>undefined)).toThrow(/missing/);
});
it('server samples only one verified chunk; absent data stays blocked',()=>{
 const {manifest,blobs}=runtimeChunkFixture(),cache=new ShadowChunkCollisionCache(1);
 expect(cache.sample(undefined,0,0,()=>undefined).ready).toBe(false);
 expect(cache.sample(manifest.chunks[0]!.contentHash,0,0,()=>blobs[0])).toMatchObject({ready:true,solidBlocked:false});
 expect(()=>cache.sample('0'.repeat(64),0,0,()=>blobs[0])).toThrow(/hash/);
});

it('names exactly the known refusals of the shadow validators, so only they become SenderError codes',()=>{
 const {manifest,blobs}=runtimeChunkFixture(),input={manifestJson:JSON.stringify(manifest),contentHash:'content-1',expectedRevision:0};
 const current={mapRevision:3,mapHash:'map-3',contentHash:'content-1',shadowRevision:0};
 const code=(run:()=>unknown)=>{try{run();}catch(error){return shadowPublicationRefusalCode(error);}throw new Error('expected a refusal');};
 expect(code(()=>validateShadowPublication(input,{...current,shadowRevision:1},checked(()=>blobs[0])))).toBe('chunk_shadow_revision_conflict');
 expect(code(()=>validateShadowPublication(input,{...current,contentHash:'other'},checked(()=>blobs[0])))).toBe('chunk_shadow_source_conflict');
 expect(code(()=>validateShadowPublication(input,current,()=>undefined))).toBe('chunk_shadow_blob_missing');
 expect(code(()=>validateShadowBlob(new Uint8Array(1024*1024+1)))).toBe('chunk_blob_too_large');
 // A malformed manifest or head list in the request is the caller's input: a code, not a fault.
 expect(code(()=>validateShadowPublication({...input,manifestJson:'{}'},current,checked(()=>blobs[0])))).toBe('invalid_chunk_manifest');
 expect(code(()=>validateShadowPublication({...input,manifestJson:JSON.stringify({...manifest,chunks:[{...manifest.chunks[0]!,contentHash:'nope'}]})},current,checked(()=>blobs[0])))).toBe('invalid_chunk_head');
 // Decoder faults, JSON syntax errors, other codes and non-Error throws are not refusals: they stay plain errors.
 expect(code(()=>validateShadowBlob(new Uint8Array(16)))).toBeNull();
 expect(code(()=>validateShadowPublication({...input,manifestJson:'{'},current,checked(()=>blobs[0])))).toBeNull();
 expect(shadowPublicationRefusalCode(new TypeError('chunk_blob_too_large'))).toBeNull();
 expect(shadowPublicationRefusalCode(new Error('owner_required'))).toBeNull();
 expect(shadowPublicationRefusalCode('chunk_blob_too_large')).toBeNull();
 expect([...SHADOW_PUBLICATION_REFUSAL_CODES].every(value=>/^(invalid_)?chunk_/u.test(value))).toBe(true);
 // Both publication reducers route their validator through the mapping.
 const index=readFileSync(new URL('../index.ts',import.meta.url),'utf8');
 const reducer=(name:string)=>index.slice(index.indexOf(`export const ${name} = `),index.indexOf('\n});',index.indexOf(`export const ${name} = `)));
 expect(reducer('stageWorldChunkBlob')).toContain('withShadowPublicationRefusals(() => validateShadowBlob(');
 expect(reducer('publishWorldChunkShadow')).toContain('commitWorldChunkShadow(ctx, input);');
 // S7b: publishLiveMapWithChunks commits through the same helper.
 const commit=index.slice(index.indexOf('function commitWorldChunkShadow('),index.indexOf('\n}\n',index.indexOf('function commitWorldChunkShadow(')));
 expect(commit).toContain('withShadowPublicationRefusals(() => validateShadowPublication(');
 expect(reducer('publishLiveMapWithChunks')).toContain('commitWorldChunkShadow(ctx, chunks);');
 expect(index).toMatch(/if \(code !== null\) throw new SenderError\(code\);\n\s+throw error;/u);
});

it('shares verified decodes only within a publication and still checks each head', async () => {
  const { publicationBlobReader } = await import('@orchard/sim/world-chunk');
  const { verifyRuntimeChunk } = await import('@orchard/sim/chunk-runtime');
  const { manifest, blobs } = runtimeChunkFixture();
  const head = manifest.chunks[0]!;
  let reads = 0;
  const read = () => { reads++; return blobs[0]!.slice(); };
  const reader = publicationBlobReader(read);
  const verify = (source = manifest) => verifyRuntimeChunk(reader(head.contentHash)!, source, head.cx, head.cy, reader);
  const chunk = verify();
  expect(verify()).toBe(chunk);
  expect(() => verify({ ...manifest, assetRevision: 'changed' })).toThrow('chunk_revision_mismatch');
  expect(() => verify({ ...manifest, chunks: [{ ...head, contentHash: '0'.repeat(64) }] })).toThrow(/hash/);
  expect(reads).toBe(1);
  const next = publicationBlobReader(read);
  expect(verifyRuntimeChunk(next(head.contentHash)!, manifest, head.cx, head.cy, next)).not.toBe(chunk);
  expect(reads).toBe(2);
});

it('takes a manifest up to the one shared limit and refuses one character more',()=>{
 const {manifest,blobs}=runtimeChunkFixture(),json=JSON.stringify(manifest);
 const current={mapRevision:3,mapHash:'map-3',contentHash:'content-1',shadowRevision:0};
 const publish=(length:number)=>validateShadowPublication({manifestJson:json+' '.repeat(length-json.length),contentHash:'content-1',expectedRevision:0},current,checked(()=>blobs[0]));
 expect(publish(1024*1024+1)).toEqual(manifest); // The map of 0.108 was the first one above the old limit.
 expect(publish(CHUNK_MANIFEST_MAX_LENGTH)).toEqual(manifest);
 expect(()=>publish(CHUNK_MANIFEST_MAX_LENGTH+1)).toThrow('chunk_manifest_too_large');
 // All three reducers, also the one of a land, ask the shared constant, no number of their own.
 const index=readFileSync(new URL('../index.ts',import.meta.url),'utf8');
 expect(index.match(/manifestJson\.length > CHUNK_MANIFEST_MAX_LENGTH/gu)).toHaveLength(3);
 expect(index).not.toMatch(/manifestJson\.length > \d/u);
});

it('has room for a whole land in the north, handed in twice, and refuses one chunk too many',()=>{
 const {manifest}=runtimeChunkFixture(),current={mapRevision:3,mapHash:'map-3',contentHash:'content-1',shadowRevision:0};
 /** 1,344 x 1,152 tiles are 21 x 18 chunks. */
 const land=(count:number,byteLength:number)=>{
  const chunks=Array.from({length:count},(_,at)=>({cx:at%21,cy:Math.floor(at/21),contentHash:at.toString(16).padStart(64,'0'),byteLength}));
  const known=new Map(chunks.map(head=>[head.contentHash,{...head,spaceId:BigInt(manifest.spaceId),assetRevision:manifest.assetRevision,picturesJson:'[]'}]));
  return validateShadowPublication({manifestJson:JSON.stringify({...manifest,width:21*64,height:18*64,chunks}),contentHash:'content-1',expectedRevision:0},current,hash=>known.get(hash)).chunks.length;
 };
 const each=Math.ceil(88_900_000/378),full=256;
 expect(land(378,each)).toBe(378);
 expect(land(full,1024*1024)).toBe(full);
 expect(()=>land(full+1,1024*1024)).toThrow('chunk_shadow_publication_too_large');
 const waiting=Array.from({length:2*378-1},(_,at)=>({contentHash:String(at),stagedAtMicros:0n,byteLength:each}));
 expect(planChunkStage(waiting,new Set(),1n,each).allowed).toBe(true);
});
