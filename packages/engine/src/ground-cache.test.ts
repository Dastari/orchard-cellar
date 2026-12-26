import { describe, expect, it, vi } from 'vitest';
import {
  authoredFarmlandGroundLayersAt,
  ChunkLruCache,
  GroundChunkCache,
  cellarGroundVisualLayersAt,
  groundCacheCapacityForViewport,
  groundTileInsideTerrain,
} from './ground-cache.js';
import {terrainForSpace,type TerrainArray} from './terrain.js';
import {spaceDefinitionFor} from '@orchard/sim';
import type {OverworldArt} from './overworld-art.js';

describe('chunked ground cache', () => {
  it('rebuilds remote residence chunks after saved edits and same-size expansion',()=>{
    const cache=new GroundChunkCache();
    const render=vi.spyOn(cache as unknown as {renderChunk:(...args:unknown[])=>HTMLCanvasElement},'renderChunk')
      .mockImplementation(()=>({}) as HTMLCanvasElement);
    const context={drawImage:vi.fn()} as unknown as CanvasRenderingContext2D;
    const art={} as OverworldArt;
    const terrain=(rank:number,revision:number,cells:unknown[]=[])=>terrainForSpace(spaceDefinitionFor(30000,{
      spaceId:60000,residenceSpaceId:30000,residenceExpansionRank:rank,
      residenceArchitectureJson:JSON.stringify({recipeVersion:1,revision:String(revision),cells}),
    })!,1,1);
    const draw=(value:TerrainArray)=>cache.drawTilePreview(context,art,value,20,20,0,0,1);
    const east=terrain(1,0);draw(east);draw(east);
    expect(render).toHaveBeenCalledTimes(1);
    const south=terrain(2,0);draw(south);
    expect(render).toHaveBeenCalledTimes(2);
    const edited=terrain(2,1,[{tileX:20,tileY:20,floor:'townhouse',partition:'wall'}]);
    draw(edited);draw(edited);
    expect(render).toHaveBeenCalledTimes(3);
    expect(render.mock.calls[2]?.slice(2)).toEqual([1,1]);
    expect(cache.residentCount).toBe(1);
    expect(edited.blocked[20*32+20]).toBe(1);
    expect(edited.residenceEnvelopeBlocked?.[20*32+20]).toBe(0);
  });

  it('retains distant ground chunks through a sparse elevation edit',()=>{
    const cache=new GroundChunkCache();
    const render=vi.spyOn(cache as unknown as {renderChunk:(...args:unknown[])=>HTMLCanvasElement},'renderChunk').mockImplementation(()=>({}) as HTMLCanvasElement);
    const context={drawImage:vi.fn()} as unknown as CanvasRenderingContext2D;
    const before:TerrainArray={spaceId:1,seed:1,version:0,width:128,height:128,generator:'debug_flat',biomes:new Uint8Array(16384),
      blocked:new Uint8Array(0),horseJumpableTerrain:new Uint8Array(0),elevations:new Int16Array(16384),dirtTerraces:new Uint8Array(16384),dirtCliffRoles:new Uint8Array(16384)};
    const draw=(terrain:TerrainArray,x:number,y:number)=>cache.drawTilePreview(context,{} as OverworldArt,terrain,x,y,0,0,1);
    draw(before,10,10);draw(before,100,100);expect(render).toHaveBeenCalledTimes(2);
    const next={...before,version:1,elevations:before.elevations.slice()};next.elevations[10*128+10]=2;
    cache.adoptSparseTerrain(before,next,[{tileX:10,tileY:10}]);
    draw(next,100,100);expect(render).toHaveBeenCalledTimes(2);
    draw(next,10,10);expect(render).toHaveBeenCalledTimes(3);
  });

  it('sizes sparse-edit invalidation from the edited tile\'s own old and new elevation', () => {
    const width = 64;
    const flat = (): TerrainArray => ({ spaceId: 1, seed: 1, version: 0, width, height: 64, generator: 'debug_flat',
      biomes: new Uint8Array(width * 64), blocked: new Uint8Array(0), horseJumpableTerrain: new Uint8Array(0), elevations: new Int16Array(width * 64),
      dirtTerraces: new Uint8Array(width * 64), dirtCliffRoles: new Uint8Array(width * 64) });
    // Distinct heights on the edited tile and each orthogonal neighbour, so
    // reading any other cell changes the invalidated rows.
    const withHeights = (version: number, centre: number): TerrainArray => {
      const terrain = { ...flat(), version };
      const at = (x: number, y: number, value: number) => { terrain.elevations[y * width + x] = value; };
      at(20, 30, centre); at(21, 30, 1); at(19, 30, 2); at(20, 29, 5); at(20, 31, 6);
      return terrain;
    };
    const invalidated = (previous: TerrainArray, next: TerrainArray, points: readonly { tileX: number; tileY: number }[]) => {
      const cache = new GroundChunkCache();
      const calls: [number, number][] = [];
      vi.spyOn(cache, 'invalidateResource').mockImplementation((x, y) => { calls.push([x, y]); });
      cache.adoptSparseTerrain(previous, next, points);
      const ys = calls.map(([, y]) => y);
      const xs = calls.map(([x]) => x);
      return `${calls.length}:x${Math.min(...xs)}..${Math.max(...xs)}:y${Math.min(...ys)}..${Math.max(...ys)}`;
    };
    expect({
      raised: invalidated(withHeights(0, 0), withHeights(1, 3), [{ tileX: 20, tileY: 30 }]),
      lowered: invalidated(withHeights(0, 4), withHeights(1, 0), [{ tileX: 20, tileY: 30 }]),
      corner: invalidated(flat(), { ...flat(), version: 1, elevations: Int16Array.from({ length: width * 64 }, (_, index) => index === 63 * width + 63 ? 2 : index % 3) },
        [{ tileX: 63, tileY: 63 }, { tileX: 0, tileY: 0 }]),
    }).toMatchInlineSnapshot(`
      {
        "corner": "110:x-2..65:y-4..69",
        "lowered": "85:x18..22:y22..38",
        "raised": "75:x18..22:y23..37",
      }
    `);
  });

  it('leaves unused cells in a partial boundary chunk transparent', () => {
    const terrain = { width: 80, height: 56 };
    expect(groundTileInsideTerrain(terrain, 79, 55)).toBe(true);
    expect(groundTileInsideTerrain(terrain, 80, 55)).toBe(false);
    expect(groundTileInsideTerrain(terrain, 79, 56)).toBe(false);
  });

  it('invalidates only the resource chunk', () => {
    const cache = new ChunkLruCache<number>(64);
    const build = vi.fn(() => 1);
    cache.getOrCreate(0, 0, build);
    cache.getOrCreate(1, 0, build);
    cache.invalidateResource(17, 3);
    cache.getOrCreate(0, 0, build);
    cache.getOrCreate(1, 0, build);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it('only composes cellar floor details from tile-sized cave sheets', () => {
    const width = 32;
    const height = 32;
    const terrain: TerrainArray = {
      spaceId: 30_001,
      seed: 42,
      version: 1,
      width,
      height,
      generator: 'cellar',
      biomes: new Uint8Array(width * height).fill(4),
      blocked: new Uint8Array(width * height),
      horseJumpableTerrain: new Uint8Array(width * height),
      elevations: new Int16Array(width * height),
      raisedTerrainCollisionClassified: true,
      dirtCliffRoles: new Uint8Array(width * height),
      dirtTerraces: new Uint8Array(width * height),
    };
    const assets = new Set<string>();
    for (let tileY = 2; tileY < height - 2; tileY += 1) {
      for (let tileX = 2; tileX < width - 2; tileX += 1) {
        for (const layer of cellarGroundVisualLayersAt(terrain, tileX, tileY)) {
          assets.add(layer.asset);
        }
      }
    }
    expect(assets).toContain('tile_cf_cave_floor_middle');
    expect(assets).toContain('tile_cf_cave_floor_decoration');
    expect(assets).not.toContain('tile_cf_cave_floor_stalagmite');
  });

  it('caches authored farmland as dry fill plus topology inset only', () => {
    const mask = new Uint8Array(9);
    mask[4] = 1;
    const terrain: TerrainArray = {
      spaceId: 1, seed: 1, version: 1, width: 3, height: 3,
      biomes: new Uint8Array(9).fill(4),
      blocked: new Uint8Array(9),
      horseJumpableTerrain: new Uint8Array(9),
      elevations: new Int16Array(9),
      raisedTerrainCollisionClassified: true,
      dirtCliffRoles: new Uint8Array(9),
      dirtTerraces: new Uint8Array(9),
      authoredFarmland: mask,
    };

    expect(authoredFarmlandGroundLayersAt(terrain, 1, 1)).toEqual([
      { asset: 'tile_cf_farmland', frame: 0 },
    ]);
    mask[1] = 1;
    expect(authoredFarmlandGroundLayersAt(terrain, 1, 1)).toEqual([
      expect.objectContaining({ asset: 'tile_cf_farmland' }),
      expect.objectContaining({ asset: 'tile_cf_farmland_grass_inset' }),
    ]);
    expect(authoredFarmlandGroundLayersAt(terrain, 0, 0)).toEqual([]);
    expect(authoredFarmlandGroundLayersAt(terrain, 1, 1))
      .not.toContainEqual(expect.objectContaining({ asset: 'tile_cf_farmland_wet' }));
  });

  it('evicts the least recently used chunk beyond capacity', () => {
    const cache = new ChunkLruCache<string>(2);
    cache.getOrCreate(0, 0, () => 'a');
    cache.getOrCreate(1, 0, () => 'b');
    cache.getOrCreate(0, 0, () => 'unused');
    cache.getOrCreate(2, 0, () => 'c');
    expect(cache.has(0, 0)).toBe(true);
    expect(cache.has(1, 0)).toBe(false);
    expect(cache.has(2, 0)).toBe(true);
  });

  it('Architecture/Performance: keeps a 4K minimum-zoom frame resident without evict-then-rebake', () => {
    const viewportWidth = 4096;
    const viewportHeight = 2160;
    const minimumZoom = 1.5;
    const columns = Math.ceil(viewportWidth / minimumZoom / 256) + 1;
    const rows = Math.ceil(viewportHeight / minimumZoom / 256) + 1;
    const cache = new ChunkLruCache<number>(
      groundCacheCapacityForViewport(viewportWidth, viewportHeight, minimumZoom),
    );
    const build = vi.fn((value: number) => value);
    for (let y = 0; y < rows; y += 1) for (let x = 0; x < columns; x += 1) {
      cache.getOrCreate(x, y, () => build(y * columns + x));
    }
    const firstPassBuilds = build.mock.calls.length;
    for (let y = 0; y < rows; y += 1) for (let x = 0; x < columns; x += 1) {
      cache.getOrCreate(x, y, () => build(y * columns + x));
    }
    expect(cache.capacity).toBeGreaterThanOrEqual(columns * rows);
    expect(build).toHaveBeenCalledTimes(firstPassBuilds);
  });
});

it('selects the authored grass family and interior floor independently of the world projection',async()=>{
 const {groundAssetForTile}=await import('./ground-cache.js');
 const {terrainArrayForMapDocument}=await import('./editor-terrain.js');
 const {createEmptyMapDocument,applyMapEdit}=await import('@orchard/sim');
 const base=createEmptyMapDocument({id:'materials',title:'Materials',width:8,height:8});
 const document=applyMapEdit(base,{kind:'paint',points:[{tileX:2,tileY:2}],patch:{surface:'cave_floor',cliffFamily:'dungeon_1'}}).document;
 const terrain=terrainArrayForMapDocument(document);
 const dungeon={} as OverworldArt['rogueDungeonFloor'],grass={} as OverworldArt['grass'];
 const art={rogueDungeonFloor:dungeon,grass,terrainAssets:{tile_cf_grass_2_middle:grass}} as unknown as OverworldArt;
 expect(groundAssetForTile(art,terrain,2,2,'highland')).toBe(dungeon);
 const meadow={...terrain,defaultSurfaceFamily:'grass_2' as const};
 expect(groundAssetForTile(art,meadow,1,1,'meadow')).toBe(grass);
});

it('uses neighboring grass palette fringe art without crossing height planes',async()=>{
 const {authoredGrassFringeLayersAt}=await import('./ground-cache.js');
 const {terrainArrayForMapDocument}=await import('./editor-terrain.js');
 const {createEmptyMapDocument,applyMapEdit}=await import('@orchard/sim');
 let document=createEmptyMapDocument({id:'fringe',title:'Fringe',width:5,height:5});
 document=applyMapEdit(document,{kind:'paint',points:[{tileX:2,tileY:2}],patch:{surface:'sand'}}).document;
 document=applyMapEdit(document,{kind:'paint',points:[{tileX:2,tileY:1}],patch:{surface:'grass',surfaceFamily:'grass_2'}}).document;
 const terrain=terrainArrayForMapDocument(document);
 expect(authoredGrassFringeLayersAt(terrain,2,2)).toEqual(expect.arrayContaining([expect.objectContaining({assetId:'tile_cf_grass_2_sheet',frame:1})]));
 terrain.elevations[1*5+2]=1;
 expect(authoredGrassFringeLayersAt(terrain,2,2)).toBeNull();
});

it('selects complete native cardinal and diagonal grass fringes for all four palettes',async()=>{
 const {authoredGrassFringeLayersAt}=await import('./ground-cache.js');
 const {terrainArrayForMapDocument}=await import('./editor-terrain.js');
 const {createEmptyMapDocument,applyMapEdit}=await import('@orchard/sim');
 for(const family of ['grass_1','grass_2','grass_3','grass_4'] as const){
  for(const [dx,dy,frame] of [[0,-1,1],[0,1,33],[-1,0,16],[1,0,18],[-1,-1,65],[1,-1,64],[-1,1,49],[1,1,48]]){
   let document=createEmptyMapDocument({id:'fringe-directions',title:'Fringe',width:5,height:5});
   document=applyMapEdit(document,{kind:'paint',points:Array.from({length:25},(_,i)=>({tileX:i%5,tileY:Math.floor(i/5)})),patch:{surface:family==='grass_4'?'sand':'grass',surfaceFamily:'grass_4'}}).document;
   document=applyMapEdit(document,{kind:'paint',points:[{tileX:2+dx!,tileY:2+dy!}],patch:{surface:'grass',surfaceFamily:family}}).document;
   const terrain=terrainArrayForMapDocument(document);
   // Grass 1–3 fringe onto lower-priority grass 4; grass 4 fringes onto beach.
   expect(authoredGrassFringeLayersAt(terrain,2,2)).toEqual([{assetId:`tile_cf_${family}_sheet`,frame}]);
  }
 }
});

it('ends another grass with the fringe of the river bank beside it, never with a straight edge',async()=>{
 const {authoredGrassFringeLayersAt}=await import('./ground-cache.js');
 const {terrainArrayForMapDocument}=await import('./editor-terrain.js');
 const {createEmptyMapDocument,migrateMapDocumentV2,terrainDocumentForMapV3,TerrainStroke}=await import('@orchard/sim');
 const map=migrateMapDocumentV2(createEmptyMapDocument({id:'bank',title:'Bank',width:12,height:12})),box=(x:number,y:number,w:number,h:number)=>Array.from({length:w*h},(_,i)=>({tileX:x+i%w,tileY:y+Math.floor(i/w)}));
 const river=new TerrainStroke(map,{kind:'water',biome:'freshwater'});river.add(box(1,1,3,10));
 const moor=new TerrainStroke(river.finish(),{kind:'ground',biome:'highland',surface:'grass',surfaceFamily:'grass_3'});moor.add(box(5,1,5,10));
 const terrain=terrainArrayForMapDocument(terrainDocumentForMapV3(moor.finish()));
 expect(authoredGrassFringeLayersAt(terrain,5,5)).toEqual([{assetId:'tile_cf_grass_1_sheet',frame:16}]);
 expect(authoredGrassFringeLayersAt(terrain,7,5)).toEqual([]);
});

it('uses native corners and opaque fill for combined grass neighbors',async()=>{
 const {authoredGrassFringeLayersAt}=await import('./ground-cache.js');
 const {terrainArrayForMapDocument}=await import('./editor-terrain.js');
 const {createEmptyMapDocument,applyMapEdit}=await import('@orchard/sim');
 const frames=[null,1,18,2,33,-1,34,-1,16,0,-1,-1,32,-1,-1,-1];
 for(let mask=0;mask<16;mask++){
  let document=createEmptyMapDocument({id:'fringe-masks',title:'Fringe',width:5,height:5});
  document=applyMapEdit(document,{kind:'paint',points:Array.from({length:25},(_,i)=>({tileX:i%5,tileY:Math.floor(i/5)})),patch:{surface:'grass',surfaceFamily:'grass_4'}}).document;
  const points=[[0,-1],[1,0],[0,1],[-1,0]].flatMap(([dx,dy],index)=>mask&(1<<index)?[{tileX:2+dx!,tileY:2+dy!}]:[]);
  document=applyMapEdit(document,{kind:'paint',points,patch:{surface:'grass',surfaceFamily:'grass_2'}}).document;
  const frame=frames[mask];
  expect(authoredGrassFringeLayersAt(terrainArrayForMapDocument(document),2,2)).toEqual(frame===null?[]:[{assetId:frame===-1?'tile_cf_grass_2_middle':'tile_cf_grass_2_sheet',frame:frame===-1?0:frame}]);
 }
});

describe('ground chunks baked with lazy art (static world S6)', () => {
  it('rebakes only the chunks that read a stand-in, once more art has loaded', async () => {
    const { recordingArt, recordingCanvasFactory } = await import('./testing/draw-list-recorder.js');
    const lazy = await import('./lazy-art.js');
    let resolve!: () => void;
    lazy.setLazyArtLoaderForTests(name => new Promise(done => { resolve = () => done({ ...(recordingArt() as unknown as Record<string, unknown>)[name] as object, name } as never); }));
    try {
      const slot = lazy.artSlot('tile_cf_lazy_ground_probe');
      const factory = recordingCanvasFactory();
      const cache = new GroundChunkCache(512, factory.create);
      const base = recordingArt();
      let loading = true;
      // Reading the pending slot while baking marks the bake provisional.
      const art = new Proxy({}, { get: (_target, key) => { if (loading) void slot.value; return (base as unknown as Record<string | symbol, unknown>)[key]; } }) as OverworldArt;
      const render = vi.spyOn(cache as unknown as { renderChunk: (...args: unknown[]) => HTMLCanvasElement }, 'renderChunk');
      const terrain = terrainForSpace(spaceDefinitionFor(30000, { spaceId: 60000, residenceSpaceId: 30000, residenceExpansionRank: 1,
        residenceArchitectureJson: JSON.stringify({ recipeVersion: 1, revision: '0', cells: [] }) })!, 1, 1);
      const context = { drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }),
        imageSmoothingEnabled: false } as unknown as CanvasRenderingContext2D;
      const draw = () => cache.draw(context, art, terrain, 0, 0, 1, 256, 256);
      draw();
      const first = render.mock.calls.length;
      expect(first).toBeGreaterThan(0);
      draw();
      expect(render.mock.calls.length).toBe(first); // cached, nothing new loaded
      loading = false;
      resolve();
      await vi.waitFor(() => expect(slot.ready).toBe(true));
      draw();
      expect(render.mock.calls.length).toBe(2 * first); // every provisional chunk rebaked once
      draw();
      expect(render.mock.calls.length).toBe(2 * first);
    } finally { lazy.setLazyArtLoaderForTests(null); }
  });
  it('shows ground that was dug at once, and dry ground as soon as the rain is over', async () => {
    const { recordingArt, recordingCanvasFactory } = await import('./testing/draw-list-recorder.js'), { WetLand } = await import('./wet-land.js'), factory = recordingCanvasFactory().create;
    const art = recordingArt() as unknown as OverworldArt, cache = new GroundChunkCache(512, factory), wet = new WetLand({ roof: async () => null, puddles: async () => null, cloud: async () => null,
      ground: async ({ width, height }) => ({ image: { width, height } as ImageBitmap, close: () => {}, puddles: [] }) }, factory);
    cache.wet = wet;
    const terrain = terrainForSpace(spaceDefinitionFor(30000, { spaceId: 60000, residenceSpaceId: 30000, residenceExpansionRank: 1, residenceArchitectureJson: JSON.stringify({ recipeVersion: 1, revision: '0', cells: [] }) })!, 1, 1);
    const drawImage = vi.fn(), context = { drawImage, save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), globalAlpha: 1, getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }), imageSmoothingEnabled: false } as unknown as CanvasRenderingContext2D;
    const ground = (): unknown => (cache as unknown as { chunks: { peek(x: number, y: number): unknown } }).chunks.peek(0, 0); let now = 1_000, raining = true;
    /** What the last frame drew: the one picture of the square, or the ground and then its wet. */
    const frame = async (times = 1): Promise<unknown[]> => {
      for (let n = 0; n < times; n += 1) { now += 16; wet.begin(raining ? { wet: 1, pools: 0, day: 1, nowMs: now, light: null } : null, { covered: () => false, closed: () => false }); drawImage.mockClear(); cache.draw(context, art, terrain, 0, 0, 1, 200, 200); for (let turn = 0; turn < 4; turn += 1) await Promise.resolve(); }
      return drawImage.mock.calls.map(([image]) => image);
    };
    const first = await frame(60), before = ground(); expect(first.length).toBe(1); expect(first[0]).not.toBe(before);
    cache.invalidateResource(3, 3); const [dug] = await frame(); expect(ground()).not.toBe(before); expect(dug).toBe(ground());
    const again = await frame(60); expect(again.length).toBe(1); expect(again[0]).not.toBe(ground());
    raining = false; expect(await frame()).toEqual([ground()]);
  });
  it('makes the ground wet again wherever it was painted again: art that came later, a dug tile', async () => {
    const { recordingArt, recordingCanvasFactory } = await import('./testing/draw-list-recorder.js'), { WetLand } = await import('./wet-land.js'), lazy = await import('./lazy-art.js');
    let resolve!: () => void;
    lazy.setLazyArtLoaderForTests(name => new Promise(done => { resolve = () => done({ ...(recordingArt() as unknown as Record<string, unknown>)[name] as object, name } as never); }));
    try {
      const slot = lazy.artSlot('tile_cf_lazy_wet_probe'), base = recordingArt(), ordered: string[] = [];
      let loading = true;
      const art = new Proxy({}, { get: (_target, key) => { if (loading) void slot.value; return (base as unknown as Record<string | symbol, unknown>)[key]; } }) as OverworldArt;
      const cache = new GroundChunkCache(512, recordingCanvasFactory().create), wet = new WetLand({ roof: async () => null, puddles: async () => null, cloud: async () => null,
        ground: async (_canvas, order) => { ordered.push(`${order.squareX},${order.squareY}`); return { image: { width: 512 } as ImageBitmap, close: () => {}, puddles: [] }; } });
      cache.wet = wet; wet.begin({ wet: 1, pools: 1, day: 1, nowMs: 1_000, light: null }, { covered: () => false, closed: () => false });
      const terrain = terrainForSpace(spaceDefinitionFor(30000, { spaceId: 60000, residenceSpaceId: 30000, residenceExpansionRank: 1, residenceArchitectureJson: JSON.stringify({ recipeVersion: 1, revision: '0', cells: [] }) })!, 1, 1);
      const context = { drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), globalAlpha: 1, getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }), imageSmoothingEnabled: false } as unknown as CanvasRenderingContext2D;
      const frames = async (): Promise<void> => { for (let n = 0; n < 30; n += 1) { cache.draw(context, art, terrain, 0, 0, 1, 256, 256); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); } };
      await frames(); const first = [...ordered]; expect(first).toContain('0,0'); expect(new Set(first).size).toBe(first.length);
      loading = false; resolve(); await vi.waitFor(() => expect(slot.ready).toBe(true));
      await frames(); expect(ordered.slice(first.length)).toEqual(first);
      await frames(); expect(ordered.length).toBe(2 * first.length);
      cache.invalidateResource(3, 3); await frames(); expect(ordered.slice(2 * first.length)).toEqual(['0,0']);
      // The sea paints its foam into the ground many times a second. That is no new ground.
      const { SeaWash } = await import('./sea-wash.js'), { markCanvasRevision } = await import('./webgl/hooks.js'), canvasAt = (cache as unknown as { chunks: { peek(x: number, y: number): HTMLCanvasElement } }).chunks.peek(0, 0), before = ordered.length;
      const surf = vi.spyOn(SeaWash.prototype, 'washes').mockReturnValue(true);
      try { for (let wave = 1; wave < 6; wave += 1) { markCanvasRevision(canvasAt, 1_000 + wave); await frames(); } } finally { surf.mockRestore(); }
      expect(ordered.length).toBe(before);
      markCanvasRevision(canvasAt, 2_000); await frames(); expect(ordered.slice(before)).toEqual(['0,0']);
    } finally { lazy.setLazyArtLoaderForTests(null); }
  });
});
