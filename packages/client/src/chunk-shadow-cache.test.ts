import {IDBFactory,IDBIndex,IDBObjectStore} from 'fake-indexeddb';
import {describe,expect,it,vi} from 'vitest';
import {CHUNK_CACHE_MAX_BYTES,CHUNK_CACHE_MAX_ENTRIES,IndexedDbChunkCache,browserChunkBlobCache} from './chunk-shadow-cache.js';
it('persists across cache instances, refreshes LRU on read and enforces byte/count limits',async()=>{
 const factory=new IDBFactory();let now=0;const clock=vi.spyOn(Date,'now').mockImplementation(()=>++now);
 try{
  const cache=new IndexedDbChunkCache(factory,6,2);
  await cache.put('a',new Uint8Array([1,2]));await cache.put('b',new Uint8Array([3,4]));
  expect(await cache.get('a')).toEqual(new Uint8Array([1,2]));
  await cache.put('c',new Uint8Array([5,6]));expect(await cache.get('b')).toBeUndefined();
  const reloaded=new IndexedDbChunkCache(factory,6,2);expect(await reloaded.get('a')).toEqual(new Uint8Array([1,2]));
  await reloaded.put('d',new Uint8Array(5));expect(await reloaded.get('a')).toBeUndefined();expect(await reloaded.get('c')).toBeUndefined();
  await reloaded.put('oversized',new Uint8Array(7));expect(await reloaded.get('oversized')).toBeUndefined();
  await reloaded.delete('d');expect(await reloaded.get('d')).toBeUndefined();
 }finally{clock.mockRestore();}
});
it('defaults to the 256 entry / 64 MiB budget',()=>{
 const cache=new IndexedDbChunkCache(new IDBFactory());
 expect([cache.maxEntries,cache.maxBytes]).toEqual([256,64*1024*1024]);expect([CHUNK_CACHE_MAX_ENTRIES,CHUNK_CACHE_MAX_BYTES]).toEqual([256,64*1024*1024]);
 cache.close();
});
it('owns stored bytes and serializes concurrent writes under its hard budget',async()=>{
 const cache=new IndexedDbChunkCache(new IDBFactory(),4,2),bytes=new Uint8Array([7,8]);
 await cache.put('a',bytes);bytes[0]=0;expect(await cache.get('a')).toEqual(new Uint8Array([7,8]));
 await Promise.all([cache.put('b',new Uint8Array(2)),cache.put('c',new Uint8Array(2)),cache.put('d',new Uint8Array(2))]);
 const values=await Promise.all(['a','b','c','d'].map(key=>cache.get(key)));expect(values.filter(Boolean)).toHaveLength(2);
});
it('evicts with one bounded metadata index read per write and no blob value reads',async()=>{
 const cache=new IndexedDbChunkCache(new IDBFactory(),1024,3);
 for(const key of ['a','b','c'])await cache.put(key,new Uint8Array(100));
 const getAll=vi.spyOn(IDBObjectStore.prototype,'getAll'),indexGetAll=vi.spyOn(IDBIndex.prototype,'getAll');
 const storeCursor=vi.spyOn(IDBObjectStore.prototype,'openCursor'),storeGet=vi.spyOn(IDBObjectStore.prototype,'get');
 const indexCursor=vi.spyOn(IDBIndex.prototype,'openCursor');
 try{
  await cache.put('d',new Uint8Array(100));await cache.put('e',new Uint8Array(900));
  expect(getAll).not.toHaveBeenCalled();expect(indexGetAll.mock.calls).toEqual([[undefined,257],[undefined,257]]);
  expect(indexGetAll.mock.contexts.every(index=>(index as IDBIndex).objectStore.name==='meta'&&(index as IDBIndex).name==='touched')).toBe(true);
  expect(storeGet.mock.contexts.filter(store=>(store as IDBObjectStore).name==='blobs')).toEqual([]);expect(storeCursor).not.toHaveBeenCalled();
  expect(indexCursor).not.toHaveBeenCalled();
 }finally{vi.restoreAllMocks();}
 // 'e' (900) needs 800 bytes freed: a, b ... evicted oldest first until within budget.
 expect(await Promise.all(['a','b','c','d','e'].map(async key=>(await cache.get(key))!==undefined))).toEqual([false,false,false,true,true]);
});
it('accounts for every row when another writer exceeds the default metadata batch',async()=>{
 const factory=new IDBFactory(),large=new IndexedDbChunkCache(factory,1024,258);
 for(let i=0;i<258;i++)await large.put(String(i),new Uint8Array(1));
 large.close();
 const small=new IndexedDbChunkCache(factory,2,2);
 await small.put('new',new Uint8Array([1]));
 expect(await small.get('256')).toBeUndefined();
 expect(await small.get('257')).toEqual(new Uint8Array(1));
 expect(await small.get('new')).toEqual(new Uint8Array([1]));
 small.close();
});
it('excludes the replaced row from the eviction budget and refreshes its recency',async()=>{
 const cache=new IndexedDbChunkCache(new IDBFactory(),4,2);
 await cache.put('a',new Uint8Array(3));await cache.put('b',new Uint8Array(1));
 await cache.put('a',new Uint8Array(1));
 expect(await cache.get('b')).toBeDefined();
 await cache.put('a',new Uint8Array(2));
 await cache.put('c',new Uint8Array(2));
 expect(await cache.get('a')).toEqual(new Uint8Array(2));
 expect(await cache.get('b')).toBeUndefined();
 cache.close();
});
it('reads in readonly transactions and applies LRU touches with the next write',async()=>{
 let now=0;const clock=vi.spyOn(Date,'now').mockImplementation(()=>++now);
 try{
  const factory=new IDBFactory(),cache=new IndexedDbChunkCache(factory,1024,2);
  await cache.put('a',new Uint8Array(1));await cache.put('b',new Uint8Array(1));
  const {IDBDatabase}=await import('fake-indexeddb');const transaction=vi.spyOn(IDBDatabase.prototype,'transaction');
  expect(await cache.get('a')).toEqual(new Uint8Array(1));expect(transaction.mock.calls.map(call=>call[1])).toEqual(['readonly']);
  transaction.mockRestore();
  // 'a' was read after 'b' was written, so 'b' is now the least recently used.
  await cache.put('c',new Uint8Array(1));
  expect(await cache.get('b')).toBeUndefined();expect(await cache.get('a')).toEqual(new Uint8Array(1));
 }finally{clock.mockRestore();}
});
it('prunes entries outside the current and previous manifest for that space only',async()=>{
 const cache=new IndexedDbChunkCache(new IDBFactory());
 for(const key of ['cur','prev','old'])await cache.put(key,new Uint8Array([1]),0);
 await cache.put('cellar',new Uint8Array([2]),7);
 const values=vi.spyOn(IDBObjectStore.prototype,'getAll'),keys=vi.spyOn(IDBObjectStore.prototype,'getAllKeys');
 const storeGet=vi.spyOn(IDBObjectStore.prototype,'get'),cursor=vi.spyOn(IDBObjectStore.prototype,'openCursor');
 const keyCursor=vi.spyOn(IDBObjectStore.prototype,'openKeyCursor');
 try {
  await cache.prune(0,new Set(['cur','prev']));
  expect(values.mock.contexts.map(store=>(store as IDBObjectStore).name)).toEqual(['meta']);
  expect(values.mock.calls).toEqual([[undefined,257]]);
  expect(keys.mock.contexts.map(store=>(store as IDBObjectStore).name)).toEqual(['blobs']);
  expect(keys.mock.calls).toEqual([[undefined,257]]);
  expect(storeGet).not.toHaveBeenCalled();expect(cursor).not.toHaveBeenCalled();expect(keyCursor).not.toHaveBeenCalled();
 } finally {vi.restoreAllMocks();}
 expect(await cache.get('old')).toBeUndefined();
 expect(await cache.get('cur')).toEqual(new Uint8Array([1]));expect(await cache.get('prev')).toEqual(new Uint8Array([1]));
 expect(await cache.get('cellar')).toEqual(new Uint8Array([2]));
});
it.each([4,258])('sweeps orphan keys and stale rows among %i entries without dropping other spaces',async count=>{
 const factory=new IDBFactory(),cache=new IndexedDbChunkCache(factory,1024,300);
 await cache.put('retained',new Uint8Array([1]));
 const db=await new Promise<IDBDatabase>(resolve=>{const open=factory.open('orchard-world-chunks-v2');open.onsuccess=()=>resolve(open.result);});
 const tx=db.transaction(['blobs','meta'],'readwrite');
 for(let i=0;i<count;i++){
  const hash='x'+String(i).padStart(3,'0');
  tx.objectStore('meta').put({hash,spaceId:i===count-1?0:1,byteLength:1,touched:i});
  tx.objectStore('blobs').put({hash,bytes:new Uint8Array([2]).buffer});
 }
 tx.objectStore('blobs').put({hash:'z-orphan',bytes:new Uint8Array([3]).buffer});
 await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
 await cache.prune(0,new Set(['retained']));
 for(const store of ['meta','blobs']){
  const keys=db.transaction(store).objectStore(store).getAllKeys();
  const rows=await new Promise<IDBValidKey[]>(resolve=>{keys.onsuccess=()=>resolve(keys.result);});
  expect(rows).toHaveLength(count);expect(rows).toContain('retained');expect(rows).toContain('x'+String(count-2).padStart(3,'0'));
  expect(rows).not.toContain('x'+String(count-1).padStart(3,'0'));expect(rows).not.toContain('z-orphan');
 }
 expect(cache.failures).toBe(0);
 db.close();cache.close();
});
describe('failure tolerance',()=>{
 it('closes the database handle at connection teardown and then acts as a miss',async()=>{
  const cache=new IndexedDbChunkCache(new IDBFactory());await cache.put('a',new Uint8Array([1]));cache.close();
  await expect(cache.get('a')).resolves.toBeUndefined();await expect(cache.put('b',new Uint8Array([1]))).resolves.toBeUndefined();
 });
 it('runs memory-only when IndexedDB cannot open',async()=>{
  const throwing={open:()=>{throw new Error('SecurityError');},deleteDatabase:()=>{throw new Error('SecurityError');}} as unknown as IDBFactory;
  const cache=new IndexedDbChunkCache(throwing);
  await expect(cache.put('a',new Uint8Array([1]))).resolves.toBeUndefined();await expect(cache.get('a')).resolves.toBeUndefined();
  await expect(cache.prune(0,new Set())).resolves.toBeUndefined();await expect(cache.delete('a')).resolves.toBeUndefined();
  expect(cache.failures).toBe(1);
  const failing={open:()=>{const request={} as IDBOpenDBRequest;queueMicrotask(()=>request.onerror?.(new Event('error')));return request;},
   deleteDatabase:()=>({})} as unknown as IDBFactory;
  const denied=new IndexedDbChunkCache(failing);await expect(denied.get('a')).resolves.toBeUndefined();expect(denied.failures).toBe(1);
 });
 it('has no browser cache without IndexedDB',()=>{
  expect(typeof indexedDB).toBe('undefined');expect(browserChunkBlobCache()).toBeUndefined();
 });
 it('drops an entry whose metadata and blob disagree',async()=>{
  const factory=new IDBFactory(),cache=new IndexedDbChunkCache(factory);await cache.put('a',new Uint8Array([1,2]));
  const db=await new Promise<IDBDatabase>(resolve=>{const request=factory.open('orchard-world-chunks-v2',1);request.onsuccess=()=>resolve(request.result);});
  await new Promise<void>(resolve=>{const tx=db.transaction('meta','readwrite');tx.objectStore('meta').delete('a');tx.oncomplete=()=>resolve();});db.close();
  expect(await cache.get('a')).toBeUndefined();
 });
 it('batches readonly getMany reads, repairs inconsistent rows, and coalesces putMany under hard limits',async()=>{
  let now=0;const clock=vi.spyOn(Date,'now').mockImplementation(()=>++now);
  try{
   const factory=new IDBFactory(),cache=new IndexedDbChunkCache(factory,6,3);
   await cache.putMany([
    {hash:'a',bytes:new Uint8Array([1,2])},
    {hash:'b',bytes:new Uint8Array([3,4])},
    {hash:'c',bytes:new Uint8Array([5,6])},
   ]);
   const {IDBDatabase}=await import('fake-indexeddb');const txSpy=vi.spyOn(IDBDatabase.prototype,'transaction');
   const batch=await cache.getMany(['a','b','missing']);
   expect(txSpy.mock.calls.map(call=>call[1])).toEqual(['readonly']);
   txSpy.mockRestore();
   expect(batch.get('a')).toEqual(new Uint8Array([1,2]));
   expect(batch.get('b')).toEqual(new Uint8Array([3,4]));
   expect(batch.has('missing')).toBe(false);
   // 'a' and 'b' were touched after 'c' was written, so 'c' evicts first on overflow.
   await cache.putMany([{hash:'d',bytes:new Uint8Array([7,8])}]);
   expect(await cache.get('c')).toBeUndefined();
   expect(await cache.get('a')).toEqual(new Uint8Array([1,2]));
   expect(await cache.get('d')).toEqual(new Uint8Array([7,8]));
   // Corrupt metadata/blob mismatch is detected and cleaned during getMany.
   const db=await new Promise<IDBDatabase>(resolve=>{const r=factory.open('orchard-world-chunks-v2',1);r.onsuccess=()=>resolve(r.result);});
   await new Promise<void>(resolve=>{const tx=db.transaction('meta','readwrite');tx.objectStore('meta').delete('a');tx.oncomplete=()=>resolve();});
   db.close();
   const after=await cache.getMany(['a','d']);
   expect(after.has('a')).toBe(false);
   expect(after.get('d')).toEqual(new Uint8Array([7,8]));
   expect(await cache.get('a')).toBeUndefined();
   cache.close();
  }finally{clock.mockRestore();}
 });
});
