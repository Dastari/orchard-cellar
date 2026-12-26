import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import {
  AUTHORITY_TICKS_PER_DAY,
  bootstrapContentRegistry,
  connectedObjectAsset,
  createLiveIslandMapDocument,
  createMapPrefabDocument,
  dayProgressAtClockTime,
  type MapDocumentV3,
  type MapObjectInstance,
  type MapPrefabDocumentV2,
} from '@orchard/sim';
import { HOUSE_STOREY } from '@orchard/sim/house-set';
import { HOUSE_TILE_PROPERTIES, housePartProperties, mapHouses } from '@orchard/sim/map-houses';
import type { AssetFrameSource, AtlasFrame, LoadedAsset } from '@orchard/ui';
import { withGroundSpriteSource } from './ground-light-source.js';
import {
  enqueueLiveMapObjects,
  liveMapObjectAssetsReady,
  liveMapObjectLightFrameKey,
  liveMapObjectLightOccluders,
  liveMapObjectPointLights,
  preloadLiveMapObjectAssets,
} from './live-map-runtime.js';
import {
  enqueueMapObjects,
  mapObjectAssetsReady,
  mapObjectLightFrameKey,
  mapObjectLightOccluders,
  mapObjectPointLights,
  preloadMapObjectAssets,
  type MapObjectRecords,
  type MapObjectTerrainSampler,
} from './map-object-presentation.js';
import type { WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain.js';
import { WebGLCanvasAdapter } from './webgl/canvas-adapter.js';
import { litHouseLights } from './window-lights.js';

/** Deterministic, position-dependent terrain answers. The adapter reaches them
 * through the mocked `terrain.ts`; the direct call uses its own sampler. */
const terrainFormulas = vi.hoisted(() => ({
  elevation: (_terrain: unknown, x: number, y: number) => ((x >> 4) + (y >> 4)) % 3,
  depth: (_terrain: unknown, x: number, y: number) => (((x + y) >> 4) % 2) * 8,
  sortElevation: (_terrain: unknown, x: number, y: number) => (((x * 3 + y) >> 4) % 4) * 0.75,
  sortOffset: (elevation: number) => elevation * 0.25,
}));

vi.mock('./terrain-sampling.js', async (original) => ({
  ...await original<typeof import('./terrain-sampling.js')>(),
  terrainElevationAtWorldFoot: terrainFormulas.elevation,
  terrainProjectedDepthAtFoot: terrainFormulas.depth,
  terrainProjectedElevationAtFoot: terrainFormulas.sortElevation,
  terrainProjectedSortOffset: terrainFormulas.sortOffset,
}));

vi.mock('@orchard/ui', async (original) => {
  const frame = (x: number, height = 32) => ({ x, y: 0, width: 16, height, durationTicks: 1 });
  return {
    ...await original<typeof import('@orchard/ui')>(),
    loadGeneratedAsset: async (name: string) => ({
      name,
      emissiveFrames: name==='tile_cf_volcano_design_sheet'?{base:[[],Array.from({length:16},(_,y)=>[y,0,16]).flat()]}:name==='prop_cf_cinder_lavafall_flow'?{base:[[10,20,48,11,20,48,12,20,48]]}:undefined,
      metadata: {
        variants:name==='tile_cf_volcano_design_sheet'?{base:[frame(0,16),frame(16,16)]}:name.startsWith('prop_cinder_harbour_')?{base:Array.from({length:64},(_,index)=>frame(index*16,16))}:{},
        image: `${name}.png`,
        animations: { shimmer: [frame(0), frame(48), frame(64)], burn: [frame(0), frame(16)], sway: [frame(32), frame(48, 48)], ...(name === 'prop_willow_bell' && { ring: Array.from({ length: 8 }, (_, index) => frame(200 + index * 16)) }),
          ...(name.startsWith('scenery_village_') && { run: [0, 16, 32, 48].map(x => frame(x)), east: [0, 16, 32, 48].map(x => frame(x)) }) },
        animationMeta: { sway: { fps: 5 } },
        states: {
          base: name === 'huge_canopy_fixture'
            ? { x: 0, y: 0, width: 160, height: 240, durationTicks: 1 }
            : frame(64, name === 'tile_native_ground_fixture' ? 16 : 32),
          on: frame(80, 40),
          ...(name === 'scenery_village_sawmill' && { idle: frame(112) }),
        },
      },
      anchor: name === 'huge_canopy_fixture'
        ? [80, 232]
        : name === 'tile_native_ground_fixture'||name==='tile_cf_volcano_design_sheet' ? [8,15] : name.length % 2 === 0 ? [8, 31] : [7, 29],
    }),
  };
});

vi.mock('./world-asset-presentation.js', () => ({
  worldAssetFrameSource: (
    _context: unknown,
    asset: LoadedAsset,
    frame: AtlasFrame,
    transform: ((source: AssetFrameSource) => AssetFrameSource) | undefined,
    receivesGlobal: boolean,
  ) => {
    const source = {
      image: { asset: asset.name, receivesGlobal } as unknown as CanvasImageSource,
      x: frame.x, y: frame.y, width: frame.width, height: frame.height,
    };
    return transform?.(source) ?? source;
  },
}));

vi.mock('./light-occlusion.js', async (original) => ({
  ...await original<typeof import('./light-occlusion.js')>(),
  createFrameLightOccluder: (_asset: unknown, frame: AtlasFrame) => {
    const opaque = new Uint8Array(frame.width * frame.height);
    for (let index = 0; index < opaque.length; index += 1) opaque[index] = (index + frame.x) % 3 === 0 ? 1 : 0;
    return { left: -8, top: 1 - frame.height, width: frame.width, height: frame.height, opaque };
  },
}));

vi.mock('./connected-objects.js', async importOriginal => ({
  ...await importOriginal<typeof import('./connected-objects.js')>(),
  preloadConnectedObjectArt: async () => undefined,
  drawConnectedObject: (context: { log: unknown[] }, family: string, mask: number, x: number, y: number,
    cameraX: number, cameraY: number, scale: number, _catalogue?: unknown, picture = 'base', column?: readonly number[]) => {
    context.log.push(['connected', family, mask, x, y, cameraX, cameraY, scale, ...(picture === 'base' ? [] : [picture]), ...(column ? [column] : [])]);
    return true;
  },
  connectedObjectPicture: (family: string, mask: number) => ({
    asset: { name: family, anchor: [8, 55], metadata: { animations: {}, variants: Object.fromEntries(['base', 'on'].map(name => [name, Array.from({ length: 256 }, (_, index) => ({ x: index * 32, y: name === 'on' ? 57 : 0, width: 32, height: 57 }))])) } }, frame: mask,
  }),
}));

const registry = bootstrapContentRegistry();
const tick = (hour: number) => BigInt(Math.round(dayProgressAtClockTime(hour) * AUTHORITY_TICKS_PER_DAY));

function placement(id: string, assetName: string, visual: { kind: 'state' | 'animation'; name: string }, extra: object = {}) {
  return {
    id, assetId: 1, assetName, tileX: 0, tileY: 0, elevation: 0, layer: 'object' as const,
    quarterTurns: 0 as const, flipX: false, visual: { ...visual, frameIndex: 0 }, ...extra,
  };
}

function prefab(id: string, fields: Partial<MapPrefabDocumentV2>): MapPrefabDocumentV2 {
  return { ...createMapPrefabDocument({ id, title: id }), ...fields };
}

/** Exercises multi-placement prefabs, pivots, every quarter turn, flips, scale,
 * state-driven presentation, ground/canopy layers, lights, streetlamps, a
 * connected fence run, a disabled object and a stale prefab revision. */
function fixtureDocument(): MapDocumentV3 {
  const fence = connectedObjectAsset('wood_fence');
  const prefabs: MapPrefabDocumentV2[] = [
    prefab('tree', {
      width: 3, height: 3, pivot: { tileX: 1, tileY: 2 },
      cells: [{ id: 'trunk', tileX: 1, tileY: 2, elevation: 0, collisionMask: 0x0660 },
        { id: 'root', tileX: 2, tileY: 2, elevation: 0, collisionMask: 0x000f }],
      placements: [
        placement('trunk', 'tree_trunk_fixture', { kind: 'state', name: 'base' }, { tileX: 1, tileY: 2 }),
        placement('canopy', 'tree_canopy_fixture', { kind: 'animation', name: 'sway' }, { tileX: 1, tileY: 1, layer: 'canopy', flipX: true, quarterTurns: 1 }),
      ],
    }),
    prefab('torch', { placements: [placement('flame', 'prop_cf_standing_torch', { kind: 'animation', name: 'burn' })] }),
    prefab('streetlamp', { placements: [placement('lamp', 'prop_cf_hearth_streetlamp', { kind: 'state', name: 'base' })] }),
    prefab('standing-lamp', {
      cells: [{ id: 'base', tileX: 0, tileY: 0, elevation: 0, collisionMask: 0xffff }],
      placements: [placement('lamp', 'prop_cf_furniture_rustic_standing_lamp', { kind: 'state', name: 'base' })],
    }),
    prefab('rug', { width: 2, placements: [placement('rug', 'rug_fixture', { kind: 'state', name: 'base' }, { layer: 'ground', tileX: 1, quarterTurns: 3, flipX: true })] }),
    prefab('fence', { placements: [placement('rail', fence, { kind: 'state', name: 'base' })] }),
    prefab('sapling', {
      presentation: {
        properties: { grown: { type: 'bool', default: false } },
        rules: [{ when: { grown: true }, placementId: 'plant', appearance: { assetId: 2, assetName: 'grown_fixture', visual: { kind: 'state', name: 'on', frameIndex: 0 } }, scalePermille: 1500 }],
      },
      placements: [placement('plant', 'sapling_fixture', { kind: 'state', name: 'base' })],
    }),
  ];
  const object = (id: string, prefabId: string, tileX: number, tileY: number, fields: Partial<MapObjectInstance> = {}): MapObjectInstance => ({
    id, prefabId, prefabRevision: 0, tileX, tileY, elevation: 0, layer: 'objects',
    quarterTurns: 0, flipX: false, scale: 1, enabled: true, ...fields,
  });
  const objects: MapObjectInstance[] = [
    object('tree-a', 'tree', 10, 10),
    object('tree-b', 'tree', 20, 12, { quarterTurns: 1, flipX: true, layer: 'canopy' }),
    object('tree-c', 'tree', 30, 14, { quarterTurns: 2, scale: 2 }),
    object('tree-d', 'tree', 40, 16, { quarterTurns: 3, layer: 'gameplay' }),
    object('torch-a', 'torch', 12, 30, { scale: 2, quarterTurns: 1 }),
    object('torch-b', 'torch', 14, 30, { flipX: true }),
    object('lamp-town', 'streetlamp', 16, 30),
    object('lamp-home', 'standing-lamp', 18, 30),
    object('rug-a', 'rug', 22, 30, { layer: 'ground', quarterTurns: 1, scale: 2 }),
    object('fence-1', 'fence', 30, 40), object('fence-2', 'fence', 31, 40), object('fence-3', 'fence', 31, 41),
    object('sapling-small', 'sapling', 50, 50),
    object('sapling-grown', 'sapling', 52, 50, { state: { grown: true } }),
    object('disabled-tree', 'tree', 60, 60, { enabled: false }),
    object('stale-revision', 'torch', 62, 60, { prefabRevision: 9 }),
    object('culled-torch', 'torch', 400, 400),
  ];
  return { ...createLiveIslandMapDocument(), prefabs, objects };
}

/** What a chunk decoder would hand over: fresh copies of the same lists. */
function plainRecords(document: MapDocumentV3): MapObjectRecords {
  return {
    id: document.id,
    layers: structuredClone(document.layers),
    prefabs: structuredClone(document.prefabs),
    objects: structuredClone(document.objects),
  };
}

const directSampler: MapObjectTerrainSampler<TerrainArray> = {
  elevationAtWorldFoot: (terrain, x, y) => terrainFormulas.elevation(terrain, x, y),
  projectedDepthAtFoot: (terrain, x, y) => terrainFormulas.depth(terrain, x, y),
  projectedElevationAtFoot: (terrain, x, y) => terrainFormulas.sortElevation(terrain, x, y),
  projectedSortOffset: (elevation) => terrainFormulas.sortOffset(elevation),
};

function recordingContext(): CanvasRenderingContext2D & { log: unknown[] } {
  const log: unknown[] = [];
  return new Proxy({ log }, {
    get(target, key) {
      if (key === 'log') return target.log;
      if (key === 'getTransform') return () => ({ matrixAt: log.length });
      return (...args: unknown[]) => { log.push([String(key), ...args]); };
    },
  }) as unknown as CanvasRenderingContext2D & { log: unknown[] };
}

type Enqueue = (context: CanvasRenderingContext2D, enqueue: (x: number, y: number, item: WorldDepthItem) => void) => number;

/** Queues, then draws every item, recording the full canvas call stream. */
function drawSpecs(run: Enqueue) {
  const context = recordingContext();
  const queued: { x: number; y: number; item: WorldDepthItem }[] = [];
  const count = run(context, (x, y, item) => queued.push({ x, y, item }));
  const items = queued.map(({ x, y, item }) => {
    context.log.length = 0;
    withGroundSpriteSource(context, (source, groundX, groundY, basis) => {
      context.log.push(['ground-source', groundX, groundY, basis]);
      return source;
    }, () => item.draw());
    // `cover` came after the golden output: it only says what the item hides and draws nothing itself.
    const keys = Object.keys(item).filter(key => key !== 'cover').sort();
    const spec = { footY: item.footY, depthPhase: item.depthPhase, tie: item.tie, keys };
    return { x, y, spec, calls: structuredClone(context.log) };
  });
  return { count, items };
}

interface PresentationApi<Source> {
  readonly preload: (source: Source) => Promise<void>;
  readonly ready: (source: Source) => boolean;
  readonly enqueue: (source: Source, options: Parameters<typeof enqueueMapObjects>[1]) => number;
  readonly lights: (source: Source, authorityTick: bigint, materialized: boolean) => unknown[];
  readonly occluders: (source: Source, terrain: TerrainArray, timeMs: number) => unknown[];
  readonly frameKey: (source: Source, timeMs: number) => string;
  readonly withoutObject: (source: Source, id: string) => Source;
}

const FIXTURE_TERRAIN = { version: 7 } as unknown as TerrainArray;

/** Everything the presentation produces for the fixture: the canvas call
 * stream and painter spec of every queued item (including connected-object
 * masks and ground-sprite bases), lights, occluders and frame keys. */
async function fullOutput<Source>(source: Source, api: PresentationApi<Source>) {
  await api.preload(source);
  const draws: Record<string, ReturnType<typeof drawSpecs>> = {};
  const frameKeys: Record<string, string> = {};
  const occluders: Record<string, unknown[]> = {};
  const lights: Record<string, unknown[]> = {};
  const variants = [
    { materializedStreetlamps: false, calendarTick: tick(12) },
    { materializedStreetlamps: false, calendarTick: tick(22), contentRegistry: registry },
    { materializedStreetlamps: true, calendarTick: tick(22), contentRegistry: registry },
  ];
  for (const timeMs of [0, 200, 450]) {
    for (const [index, variant] of variants.entries()) {
      const common = { ...variant, cameraX: 37, cameraY: -11, scale: 3, timeMs, visible: (x: number) => x < 2_000 };
      draws[`${timeMs}/${index}`] = drawSpecs((context, enqueue) => api.enqueue(source, { ...common, context, enqueue }));
      // A culled caller keeps the whole-map topology source.
      draws[`${timeMs}/${index}/culled`] = drawSpecs((context, enqueue) => api.enqueue(api.withoutObject(source, 'fence-3'),
        { ...common, connectionDocument: source as MapObjectRecords, context, enqueue }));
    }
    frameKeys[timeMs] = api.frameKey(source, timeMs);
    occluders[timeMs] = api.occluders(source, FIXTURE_TERRAIN, timeMs);
  }
  for (const hour of [12, 22]) {
    for (const materialized of [false, true]) lights[`${hour}/${materialized}`] = api.lights(source, tick(hour), materialized);
  }
  return { ready: api.ready(source), draws, frameKeys, occluders, lights };
}

const adapterApi: PresentationApi<MapDocumentV3> = {
  preload: preloadLiveMapObjectAssets,
  ready: liveMapObjectAssetsReady,
  enqueue: (document, options) => enqueueLiveMapObjects(document, options),
  lights: (document, authorityTick, materialized) => liveMapObjectPointLights(document, registry, authorityTick, materialized),
  occluders: (document, terrain, timeMs) => liveMapObjectLightOccluders(document, terrain, registry, timeMs),
  frameKey: (document, timeMs) => liveMapObjectLightFrameKey(document, registry, timeMs),
  withoutObject: (document, id) => ({ ...document, objects: document.objects.filter((object) => object.id !== id) }),
};

const directApi: PresentationApi<MapObjectRecords> = {
  preload: preloadMapObjectAssets,
  ready: mapObjectAssetsReady,
  enqueue: (records, options) => enqueueMapObjects(records, options),
  lights: (records, authorityTick, materialized) => mapObjectPointLights(records, registry, authorityTick, materialized),
  occluders: (records, terrain, timeMs) => mapObjectLightOccluders(records, terrain, directSampler, registry, timeMs),
  frameKey: (records, timeMs) => mapObjectLightFrameKey(records, registry, timeMs),
  withoutObject: (records, id) => ({ ...records, objects: records.objects.filter((object) => object.id !== id) }),
};

/** Stable golden text: sorted keys, typed arrays as length plus digest, and
 * bigint, -0 and non-finite numbers spelled out. */
function goldenJson(value: unknown): string {
  return `${JSON.stringify(value, (_key, entry: unknown) => {
    if (typeof entry === 'bigint') return `${entry}n`;
    if (typeof entry === 'number' && (Object.is(entry, -0) || !Number.isFinite(entry))) return Object.is(entry, -0) ? '-0' : String(entry);
    if (ArrayBuffer.isView(entry)) {
      const bytes = new Uint8Array(entry.buffer, entry.byteOffset, entry.byteLength);
      return { typedArray: entry.constructor.name, length: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
    if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
      return Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left.localeCompare(right)));
    }
    return entry;
  })}\n`.replaceAll('},{', '},\n{');
}

describe('map object presentation', () => {
  it('retains colour-only shadows but invalidates a changed mask with the same dimensions', async () => {
    const base = fixtureDocument();
    const tree = prefab('tree', { placements: [
      placement('canopy', 'tree_canopy_fixture', { kind: 'animation', name: 'shimmer' }),
    ] });
    const records = { ...base, prefabs: [tree], objects: [base.objects[0]!] };
    await preloadMapObjectAssets(records);
    // The fixture's binary mask repeats every three atlas columns.
    const key = (timeMs: number) => mapObjectLightFrameKey(records, registry, timeMs);
    expect(key(200)).toEqual(key(0));
    expect(key(400)).not.toEqual(key(0));
  });

  it('matches the golden recorded from the pre-split live-map-runtime (c2e85788)', async () => {
    const output = await fullOutput(fixtureDocument(), adapterApi);
    expect(output.ready).toBe(true);
    expect(Object.values(output.draws).every(({ count }) => count > 10)).toBe(true);
    expect(JSON.stringify(output.draws)).toContain('"connected"');
    expect(JSON.stringify(output.draws)).toContain('"ground-source"');
    expect(Object.values(output.occluders).every((list) => list.length > 4)).toBe(true);
    expect(output.lights['22/false']!.length).toBeGreaterThan(0);
    expect(output.lights['22/false']).toContainEqual(expect.objectContaining({ worldX: 264, profile: 'streetlamp' }));
    // BUG-061 added `steady` (the un-flickered light, for Basic) to flame lights after this golden was recorded: leave it
    // out so the golden still pins the pre-split output.
    const lights = Object.fromEntries(Object.entries(output.lights).map(([key, list]) => [key, list.map((light) => {
      const rest = { ...(light as object) } as Record<string, unknown>;
      delete rest['steady'];
      // BUG-277 split streetlamps from steady lights after this recording.
      if (rest['profile'] === 'streetlamp') rest['profile'] = 'steady';
      return rest;
    })]));
    await expect(goldenJson({ ...output, lights })).toMatchFileSnapshot('./map-object-presentation.golden.json');
  });

  it('covers whoever stands in a bush, without an opening to look through', async () => {
    const base = fixtureDocument(), state = { kind: 'state', name: 'base' } as const;
    const items = async (front: string, back: string) => {
      const bush = prefab('tree', { placements: [placement('back', back, state), placement('front', front, state)] });
      const records = { ...base, prefabs: [bush], objects: [base.objects[0]!] }, found: WorldDepthItem[] = [];
      await preloadMapObjectAssets(records);
      enqueueMapObjects(records, { context: recordingContext(), cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, visible: () => true, enqueue: (_x, _y, item) => found.push(item) });
      return found;
    };
    // Every other standing thing opens where somebody is behind it.
    expect((await items('prop_other_front', 'prop_other_back')).map(({ cover }) => cover !== undefined)).toEqual([true, true]);
    expect((await items('prop_hide_bush_green_front', 'prop_hide_bush_green_back')).filter(({ cover }) => cover !== undefined)).toHaveLength(1);
  });

  it('draws, lights and occludes plain records exactly as the live document adapter does', async () => {
    const document = fixtureDocument();
    const records = plainRecords(document);
    expect(mapObjectAssetsReady(records)).toBe(liveMapObjectAssetsReady(document));
    const adapter = await fullOutput(document, adapterApi);
    expect(await fullOutput(records, directApi)).toEqual(adapter);

    expect(enqueueMapObjects(null, { context: recordingContext(), cameraX: 0, cameraY: 0, scale: 1, timeMs: 0,
      visible: () => true, enqueue: () => undefined })).toBe(0);
    expect(mapObjectPointLights(null, registry, 0n)).toEqual([]);
    expect(mapObjectLightOccluders(null, FIXTURE_TERRAIN, directSampler, registry, 0)).toEqual([]);
  });

  it('lights window-lit map-object buildings like the farmhouse and barn at night only', async () => {
    const base = fixtureDocument(), state = { kind: 'state', name: 'base' } as const;
    const farm = prefab('farmhouse', { placements: [placement('visual', 'building_cf_farmhouse', state)] });
    const barn = prefab('barn', { placements: [placement('visual', 'building_cf_barn', state)] });
    const records = {
      ...base,
      prefabs: [farm, barn],
      objects: [
        { ...base.objects[0]!, id: 'farmhouse-1', prefabId: 'farmhouse', tileX: 10, tileY: 10 },
        { ...base.objects[0]!, id: 'barn-1', prefabId: 'barn', tileX: 16, tileY: 8 },
      ],
    };
    await preloadMapObjectAssets(records);
    expect(mapObjectPointLights(records, registry, 0n, false, undefined, tick(12))).toEqual([]);
    const lights = mapObjectPointLights(records, registry, 0n, false, undefined, tick(22)); expect(lights).toHaveLength(7);
    // One light of each stands in the lowest row of its foot, beside its middle: only from there does the front take it.
    for (const [x, y] of [[168, 176], [264, 144]] as const) expect(lights.filter(light => Math.abs(light.worldX - x) <= 8 && y - light.worldY <= 9 && light.radiusTiles >= 3), `${x},${y}`).toHaveLength(1);
  });
});

/** Import boundary: the presentation module must be loadable without the
 * whole-map generator or compiler. Only value imports count (type imports are
 * erased). The walk stops at a legacy module and reports who reached it. */
const engineSource = dirname(fileURLToPath(import.meta.url));
const packagesRoot = resolve(engineSource, '../..');
const LEGACY_MODULE = /\/packages\/(?:sim\/src\/(?:index|procedural-terrain[^/]*|survival-world[^/]*|map-compiler[^/]*|map-document-v3)|engine\/src\/(?:terrain|live-map-runtime|editor-terrain))\.ts$/u;

/** The walks below meet the same files many times over, so each is parsed once. */
const parsedSpecifiers = new Map<string, string[]>();
function valueImportSpecifiers(file: string): string[] {
  const parsed = parsedSpecifiers.get(file);
  if (parsed) return parsed;
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
  const specifiers: string[] = [];
  for (const statement of source.statements) {
    if (!(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))) continue;
    if (statement.moduleSpecifier === undefined || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (clause?.isTypeOnly) continue;
      const named = clause?.namedBindings;
      if (clause !== undefined && clause.name === undefined && named !== undefined && ts.isNamedImports(named)
        && named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly)) continue;
    } else {
      if (statement.isTypeOnly) continue;
      const clause = statement.exportClause;
      if (clause !== undefined && ts.isNamedExports(clause) && clause.elements.length > 0
        && clause.elements.every((element) => element.isTypeOnly)) continue;
    }
    specifiers.push(statement.moduleSpecifier.text);
  }
  parsedSpecifiers.set(file, specifiers);
  return specifiers;
}

function packageExport(packageName: string, subpath: string): string {
  const manifest = JSON.parse(readFileSync(resolve(packagesRoot, packageName, 'package.json'), 'utf8')) as { exports: Record<string, string> };
  const exact = manifest.exports[subpath];
  const wildcard = manifest.exports['./*'];
  const target = exact ?? (wildcard === undefined ? undefined : wildcard.replace('*', subpath.slice(2)));
  if (target === undefined) throw new Error(`@orchard/${packageName} does not export ${subpath}`);
  return resolve(packagesRoot, packageName, target);
}

function resolveImport(from: string, specifier: string): string | null {
  if (specifier.startsWith('.')) {
    const base = resolve(dirname(from), specifier).replace(/\.js$/u, '');
    for (const candidate of [`${base}.ts`, `${base}/index.ts`, base]) {
      if (/\.(?:ts|json)$/u.test(candidate) && existsSync(candidate)) return candidate;
    }
    throw new Error(`Unresolved import ${specifier} from ${from}`);
  }
  const match = /^@orchard\/([^/]+)(\/.*)?$/u.exec(specifier);
  if (match === null) return null;
  return packageExport(match[1]!, match[2] === undefined ? '.' : `.${match[2]}`);
}

/** Direct dependencies of `entry` through which a legacy module is reachable. */
function legacyReachThrough(entry: string): Map<string, string[]> {
  const reach = new Map<string, string[]>();
  for (const specifier of valueImportSpecifiers(entry)) {
    const start = resolveImport(entry, specifier);
    if (start === null) continue;
    const seen = new Set<string>();
    const stack = [start];
    const found: string[] = [];
    while (stack.length > 0) {
      const file = stack.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (LEGACY_MODULE.test(file)) { found.push(file.slice(packagesRoot.length + 1)); continue; }
      if (!file.endsWith('.ts')) continue;
      for (const next of valueImportSpecifiers(file)) {
        const resolved = resolveImport(file, next);
        if (resolved !== null) stack.push(resolved);
      }
    }
    if (found.length > 0) reach.set(specifier, found.sort());
  }
  return reach;
}

describe('map object presentation import boundary', () => {
  const entry = resolve(engineSource, 'map-object-presentation.ts');

  it('imports no generator, compiler, map document, terrain or sim barrel module directly', () => {
    const direct = valueImportSpecifiers(entry).map((specifier) => resolveImport(entry, specifier)).filter((file): file is string => file !== null);
    expect(direct.length).toBeGreaterThan(10);
    expect(direct.filter((file) => LEGACY_MODULE.test(file))).toEqual([]);
    expect(valueImportSpecifiers(entry)).not.toContain('@orchard/sim');
  });

  it('takes sim values only from generator-free leaf modules', () => {
    const reach = legacyReachThrough(entry);
    for (const specifier of valueImportSpecifiers(entry).filter((value) => value.startsWith('@orchard/sim/'))) {
      expect(reach.get(specifier), specifier).toBeUndefined();
    }
    expect(legacyReachThrough(resolve(packagesRoot, 'sim/src/map-object-records.ts'))).toEqual(new Map());
  });

  it('reaches legacy modules only through pre-existing shared modules the S6a split still has to cut', () => {
    // Shrink this list as S6a moves these onto sim subpaths; it must never grow.
    // S6a cut every entry: map-object presentation now reaches no legacy module.
    const preExisting: string[] = [];
    const through = [...legacyReachThrough(entry).keys()];
    expect(through.filter((specifier) => !preExisting.includes(specifier))).toEqual([]);
  });
});


it('gives a quay the picture of its tile, and lights joined planks like the ground', async () => {
  const flat = (name: string) => prefab(name, { placements: [placement(name, `prop_cinder_harbour_${name}`, { kind: 'state', name: 'base' }, { layer: 'ground', visual: { kind: 'variant', name: 'base', frameIndex: 0 } })] });
  const lies = (id: string, tileX: number, tileY: number): MapObjectInstance => ({ id: `${id}-${tileX}`, prefabId: id, prefabRevision: flat(id).revision, tileX, tileY, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true });
  const map: MapObjectRecords = { id: 'quay', layers: [{ id: 'ground', order: 0 }], prefabs: [flat('floor'), flat('jetty_across')], objects: [lies('floor', 10, 3), lies('jetty_across', 20, 3), lies('jetty_across', 21, 3)] };
  await preloadMapObjectAssets(map);
  const { items } = drawSpecs((context, enqueue) => enqueueMapObjects(map, { context, enqueue, connectionDocument: map, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, visible: () => true }));
  const drawn = items.map(({ calls }) => (calls.find(call => Array.isArray(call) && call[0] === 'drawImage') as unknown[])[2]);
  expect(drawn).toEqual([(3 * 8 + 2) * 16, 2 * 32, 8 * 32]);
  expect(items.map(({ calls }) => calls.some(call => Array.isArray(call) && call[0] === 'ground-source'))).toEqual([true, true, true]);
});

it('aligns native ground tiles and their emissive source to the logical cell without shifting painter feet', async () => {
  const tile = prefab('native-ground', {placements:[placement('tile','tile_native_ground_fixture',{kind:'state',name:'base'},{layer:'ground'})]});
  const map:MapObjectRecords={id:'native-ground-test',layers:[{id:'ground',order:0}],prefabs:[tile],objects:[{id:'tile',prefabId:tile.id,prefabRevision:tile.revision,tileX:10,tileY:10,elevation:0,layer:'ground',quarterTurns:0,flipX:false,enabled:true}]};
  await preloadMapObjectAssets(map);
  const output=drawSpecs((context,enqueue)=>enqueueMapObjects(map,{context,enqueue,cameraX:0,cameraY:0,scale:1,timeMs:0,visible:()=>true}));
  expect(output.count).toBe(1);
  const item=output.items[0]!;
  expect(item.spec.footY).toBe(176);
  expect(item.calls.find(c=>Array.isArray(c)&&c[0]==='ground-source')).toEqual(['ground-source',160,160,{a:1,b:0,c:0,d:1}]);
  expect((item.calls.find(c=>Array.isArray(c)&&c[0]==='drawImage') as unknown[])[7]).toBe(-16);

  // The gameplay painter uses an upright receiver. With no flat callback,
  // the same native tile needs only one draw at its zoomed screen position.
  const context = recordingContext();
  enqueueMapObjects(map, {
    context, cameraX: 3.25, cameraY: -2.25, scale: 2, timeMs: 0,
    visible: () => true, enqueue: (_x, _y, queued) => queued.draw(),
  });
  expect(context.log).toEqual([
    ['drawImage', expect.anything(), 64, 0, 16, 16, 314, 325, 32, 32],
  ]);
});


it('clips the projected destination, retaining single-pixel overlaps and transformed artwork', async () => {
  const tile = prefab('ground-clip', { placements: [
    placement('tile', 'tile_native_ground_fixture', { kind: 'state', name: 'base' }, { layer: 'ground' }),
  ] });
  const map: MapObjectRecords = { id: 'clip', layers: [{ id: 'ground', order: 0 }], prefabs: [tile], objects: [
    { id: 'tile', prefabId: tile.id, prefabRevision: tile.revision, tileX: 10, tileY: 10,
      elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true },
  ] };
  await preloadMapObjectAssets(map);
  const queue = (cameraX: number, cameraY: number, records = map) => {
    const items: WorldDepthItem[] = [];
    enqueueMapObjects(records, {
      context: recordingContext(), cameraX, cameraY, scale: 2, timeMs: 0, viewport: { width: 64, height: 64 },
      visible: () => true, enqueue: (_x, _y, item) => items.push(item),
    });
    expect(items).toHaveLength(1);
    return items[0]!.visibleAtProjection;
  };
  // The logical cell spans [160,176). Camera coordinates are rounded at 2x.
  expect(queue(128, 160)!(0)).toBe(false);
  expect(queue(128.5, 160)!(0)).toBe(true);
  expect(queue(175.5, 160)!(0)).toBe(true);
  expect(queue(176, 160)!(0)).toBe(false);
  const raised = queue(160, 112)!;
  expect(raised(16)).toBe(false);
  expect(raised(16.5)).toBe(true);
  expect(raised(63.5)).toBe(true);
  expect(raised(64)).toBe(false);
  expect(queue(160, 192)!(-16)).toBe(false);
  expect(queue(160, 192)!(-16.5)).toBe(true);
  expect(queue(0, 0, { ...map, objects: [{ ...map.objects[0]!, quarterTurns: 1 }] })).toBeUndefined();
});

it('a tall wall covers people with the picture it takes from its neighbours, a fence does not, and its lamps burn at night', async () => {
  const of = (id: string, asset: string) => prefab(id, { placements: [placement('visual', asset, { kind: 'state', name: 'base' })] });
  const at = (prefabId: string, tileX: number, tileY: number): MapObjectInstance => ({ id: `${prefabId}-${tileX}`, prefabId, prefabRevision: 0, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true });
  const map: MapObjectRecords = {
    id: 'walls', layers: [{ id: 'objects', order: 0 }],
    prefabs: [of('wall', 'prop_garden_wall'), of('lamp', 'prop_garden_wall_pier_lamp'), of('fence', connectedObjectAsset('wood_fence'))],
    objects: [at('wall', 1, 1), at('lamp', 2, 1), at('fence', 1, 4), at('fence', 2, 4)],
  };
  await preloadMapObjectAssets(map);
  const queue = (hour: number) => {
    const context = recordingContext(), items = new Map<string, WorldDepthItem>();
    enqueueMapObjects(map, { context, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, calendarTick: tick(hour), visible: () => true, enqueue: (x, y, item) => { items.set(`${x}/${y}`, item); item.draw(); } });
    return { items, drawn: (context as unknown as { log: unknown[][] }).log.filter(([kind]) => kind === 'connected') };
  };
  const night = queue(22), day = queue(12);
  expect(night.items.get('24/32')!.cover!()).toMatchObject({ frame: { x: 64, y: 0 }, left: 16, top: -23 });
  expect(night.items.get('40/32')!.cover!()).toMatchObject({ frame: { x: 256, y: 57 } });
  expect(night.items.get('24/80')!.cover).toBeUndefined();
  expect(night.drawn).toContainEqual(['connected', 'garden_wall_pier_lamp', 8, 40, 32, 0, 0, 1, 'on']);
  expect(day.drawn).toContainEqual(['connected', 'garden_wall_pier_lamp', 8, 40, 32, 0, 0, 1]);
  expect(mapObjectPointLights(map, registry, tick(22), false, undefined, tick(22))).toMatchObject([{ radiusTiles: 5 }]);
  expect(mapObjectPointLights(map, registry, tick(12), false, undefined, tick(12))).toEqual([]);
  // Light does not stop at the short post that the wall would be without its neighbours.
  expect(mapObjectLightOccluders(map, { version: 1 } as TerrainArray, directSampler, registry, 0)).toHaveLength(2);
});

it('the lanterns of a bridge burn at night, and its walls let their light over', async () => {
  const of = (id: string, asset: string, tags: readonly string[]) => prefab(id, { tags, placements: [placement('visual', asset, { kind: 'state', name: 'base' })] });
  const at = (prefabId: string, tileX: number): MapObjectInstance => ({ id: `${prefabId}-${tileX}`, prefabId, prefabRevision: 0, tileX, tileY: 1, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true });
  const map = (tags: readonly string[]): MapObjectRecords => ({ id: 'bridge', layers: [{ id: 'objects', order: 0 }], prefabs: [of('wall', 'prop_bridge_stone_village_back', tags), of('lamp', 'prop_bridge_lantern_far', tags)], objects: [at('wall', 1), at('lamp', 1)] });
  const bridge = map(['bridge']), wall = map([]); await preloadMapObjectAssets(bridge);
  const occluders = (records: MapObjectRecords) => mapObjectLightOccluders(records, { version: 1 } as TerrainArray, directSampler, registry, 0);
  expect(occluders(bridge)).toEqual([]); expect(occluders(wall)).toHaveLength(1);
  // The light lies in front of the near wall of a way of two tiles: it falls on the way and on both walls.
  expect(mapObjectPointLights(bridge, registry, tick(22), false, undefined, tick(22))).toMatchObject([{ radiusTiles: 5, worldY: 32 + 48, receiverDirectionWorldY: 32 + 48 }]);
  expect(mapObjectPointLights(bridge, registry, tick(12), false, undefined, tick(12))).toEqual([]);
});

it('a slanted wall is drawn in columns, each sorted by where the wall stands in it, and a gate pier over the wall beside it', async () => {
  const of = (id: string, asset: string) => prefab(id, { placements: [placement('visual', asset, { kind: 'state', name: 'base' })] });
  const at = (prefabId: string, tileX: number, tileY: number): MapObjectInstance => ({ id: `${prefabId}-${tileX}`, prefabId, prefabRevision: 0, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true });
  const map: MapObjectRecords = {
    id: 'slant', layers: [{ id: 'objects', order: 0 }], prefabs: [of('wall', 'prop_old_stone_wall'), of('pier', 'prop_old_stone_gate_pier')],
    // From the lower left to the upper right.
    objects: [at('wall', 1, 3), at('wall', 2, 2), at('wall', 3, 1), at('pier', 4, 1)],
  };
  await preloadMapObjectAssets(map);
  const context = recordingContext(), items: { x: number; item: WorldDepthItem }[] = [];
  enqueueMapObjects(map, { context, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, calendarTick: tick(12), visible: () => true, enqueue: (x, _y, item) => { items.push({ x, item }); } });
  const middle = items.filter(({ x }) => x === 40).map(({ item }) => item);
  expect(middle.map(item => item.footY + (item.depthOffset ?? 0))).toEqual([54, 50, 46, 42]);
  expect(new Set(middle.map(item => item.tie)).size).toBe(4);
  // Together the columns cover the whole picture once.
  const covers = middle.map(item => item.cover!()!).map(cover => { if (!('frame' in cover)) throw new Error('a wall covers with a frame of its sheet'); return cover; });
  expect(covers.map(({ left, frame }) => [left, frame.width])).toEqual([[32, 4], [36, 4], [40, 4], [44, 20]]);
  for (const item of middle) item.draw();
  expect((context as unknown as { log: unknown[][] }).log.filter(([kind]) => kind === 'connected').map(entry => entry.at(-1))).toEqual([[-Infinity, -4], [-4, 0], [0, 4], [4, Infinity]]);
  expect(items.filter(({ x }) => x === 72).map(({ item }) => item.depthOffset)).toEqual([0.5]);
});

it('emits bounded native lava lights from the selected mask and keeps a fall from blocking its own seed',async()=>{
 const lava=prefab('lava',{placements:[placement('lava','tile_cf_volcano_design_sheet',{kind:'state',name:'base'},{visual:{kind:'variant',name:'base',frameIndex:1},layer:'ground'})]});
 const ash=prefab('ash',{placements:[placement('ash','tile_cf_volcano_design_sheet',{kind:'state',name:'base'},{visual:{kind:'variant',name:'base',frameIndex:0},layer:'ground'})]});
 const fall=prefab('fall',{placements:[placement('flow','prop_cf_cinder_lavafall_flow',{kind:'state',name:'base'})]});
 const at=(id:string,p:MapPrefabDocumentV2,x:number,layer:'ground'|'objects'):MapObjectInstance=>({id,prefabId:p.id,prefabRevision:p.revision,tileX:x,tileY:8,elevation:0,layer,quarterTurns:0,flipX:false,enabled:true});
 const records:MapObjectRecords={id:'native-emission',layers:[{id:'ground',order:0},{id:'objects',order:1}],prefabs:[lava,ash,fall],objects:[at('hot',lava,8,'ground'),at('off-grid',lava,9,'ground'),at('cold',ash,12,'ground'),at('fall',fall,16,'objects')]};
 await preloadMapObjectAssets(records);
 const lights=mapObjectPointLights(records,registry,0n);
 expect(lights).toHaveLength(2);
 expect(lights[0]).toMatchObject({worldX:136,worldY:136,receiverDirectionWorldY:144,terrainContactX:136,color:{r:251,g:107,b:29},radiusTiles:5,intensityPerMille:450});
 expect(lights[1]).toMatchObject({terrainContactX:264,radiusTiles:4,intensityPerMille:700});
 expect(mapObjectLightOccluders(records,{version:1} as TerrainArray,directSampler,registry,0)).toEqual([]);
});

// Optional CPU benchmark. Keep the archived placement density and prefab ordering,
// but use one fixture sprite so the draw list does not depend on an installed atlas.
it.skipIf(!process.env.ORCHARD_RESIDENT_MAP)('profiles archived object submission through moving and stationary views', async () => {
  const map: MapObjectRecords = JSON.parse(readFileSync(process.env.ORCHARD_RESIDENT_MAP!, 'utf8'));
  const prefabs = map.prefabs.map(p => ({ ...p, placements: p.placements.map(part => ({
    ...part, assetName: 'bench_tree', visual: { kind: 'state' as const, name: 'base', frameIndex: 0 },
  })) }));
  for (const [x, y] of [[710, 120], [153, 409]] as const) {
    const records = { ...map, prefabs, objects: map.objects.filter(o => Math.abs(o.tileX - x) < 64 && Math.abs(o.tileY - y) < 64) };
    await preloadMapObjectAssets(records);
    const context = recordingContext();
    for (const moving of [false, true]) {
      const durations = [];
      let submitted = 0;
      for (let i = 0; i < 110; i++) {
        const cameraX = x * 16 + (moving ? i * 2 : 0);
        const cameraY = y * 16;
        const start = performance.now();
        submitted += enqueueMapObjects(records, {
          context, cameraX, cameraY, scale: 1, timeMs: i * 16,
          visible: (px, py) => Math.abs(px - cameraX) < 480 && Math.abs(py - cameraY) < 270,
          enqueue: () => {},
        });
        if (i >= 10) durations.push(performance.now() - start);
      }
      expect(submitted).toBeGreaterThan(0);
      durations.sort((a,b) => a-b);
      console.log({x, moving, objects: records.objects.length, submitted, p50: durations[49], p95: durations[94]});
    }
  }
}, 120000);

it('resolves receiver flags independently for each registry drawing the same map stamps', async () => {
  const records = plainRecords(fixtureDocument());
  const map = { ...records, objects: records.objects.filter(object => object.id === 'lamp-home') };
  await preloadMapObjectAssets(map);
  const lamp = registry.objects.get('object:furniture_rustic_standing_lamp')!;
  const objects = new Map(registry.objects);
  objects.set(lamp.id, {
    ...lamp,
    components: { ...lamp.components, lighting: { receivesGlobal: false, castsShadow: 'none' } },
  });
  const unlit = { ...registry, objects };
  for (const contentRegistry of [unlit, registry, undefined, unlit]) {
    const context = recordingContext();
    enqueueMapObjects(map, {
      context, contentRegistry, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0,
      visible: () => true, enqueue: (_x, _y, item) => item.draw(),
    });
    expect(context.log).toContainEqual([
      'drawImage', expect.objectContaining({ receivesGlobal: contentRegistry !== unlit }),
      64, 0, 16, 32, expect.any(Number), expect.any(Number), 16, 32,
    ]);
  }
});

it('matches fresh draw commands after panning and advancing the animation and lamp clocks', async () => {
  const records = plainRecords(fixtureDocument());
  await preloadMapObjectAssets(records);
  function render(map: MapObjectRecords, cameraX: number, timeMs: number, hour: number) {
    const context = recordingContext();
    const items: WorldDepthItem[] = [];
    enqueueMapObjects(map, {
      context, cameraX, cameraY: 135.25, scale: 2, timeMs, calendarTick: tick(hour),
      viewport: { width: 320, height: 768 }, visible: () => true,
      enqueue: (_x, _y, item) => items.push(item),
    });
    for (const item of items) if (item.visibleAtProjection?.(8) !== false) item.draw();
    return context.log;
  }
  const first = render(records, 150, 0, 12);
  const second = render(records, 161.25, 200, 22);
  expect(second).not.toEqual(first);
  expect(second).toEqual(render({ ...records }, 161.25, 200, 22));
  expect(render(records, 150, 0, 12)).toEqual(first);
});

it.each(['prop_village_lamp_quay', 'structure_village_lighthouse'])('%s shines at night and is dark by day, in Canvas and in WebGL', async (assetName) => {
  const lamp = prefab('map-lamp', { placements: [placement('lamp', assetName, { kind: 'state', name: 'base' })] });
  const records: MapObjectRecords = { id: 'lamps', layers: [{ id: 'objects', order: 0 }], prefabs: [lamp], objects: [{
    id: 'lamp', prefabId: lamp.id, prefabRevision: lamp.revision, tileX: 5, tileY: 5, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] };
  await preloadMapObjectAssets(records);
  const image = vi.fn(), sink = { canvas: { width: 320, height: 320 } as HTMLCanvasElement, image, fill: vi.fn(), clear: vi.fn(), vector: vi.fn(), valid: vi.fn() };
  const webgl = new WebGLCanvasAdapter(sink), canvas = recordingContext();
  /** The column of the picture that each renderer takes: 64 is the dark one, 80 the lit one. */
  const drawn = (hour: number): unknown[] => {
    image.mockClear(); canvas.log.length = 0;
    for (const context of [canvas, webgl.context]) enqueueMapObjects(records, { context, contentRegistry: registry, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0,
      calendarTick: tick(hour), materializedStreetlamps: true, visible: () => true, enqueue: (_x, _y, item) => item.draw() });
    return [canvas.log.filter(call => (call as unknown[])[0] === 'drawImage').map(call => (call as unknown[])[2]), image.mock.calls.map(call => call[1])];
  };
  // The age of the world says noon all the time; only the time of day moves.
  const lights = (hour: number) => mapObjectPointLights(records, registry, tick(12), true, undefined, tick(hour)).length;
  for (const [hour, column, count] of [[12, 64, 0], [19, 64, 0], [20, 80, 1], [22, 80, 1], [4, 80, 1], [7, 64, 0]] as const) {
    expect(drawn(hour), `${hour}:00`).toEqual([[column], [column]]);
    expect(lights(hour), `${hour}:00`).toBe(count);
  }
});

it('the bell of the town shows the picture of its swing, and hangs still without one', async () => {
  const bell = prefab('map-bell', { placements: [placement('bell', 'prop_willow_bell', { kind: 'state', name: 'base' })] });
  const records: MapObjectRecords = { id: 'bells', layers: [{ id: 'objects', order: 0 }], prefabs: [bell], objects: [{
    id: 'bell', prefabId: bell.id, prefabRevision: bell.revision, tileX: 5, tileY: 5, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] };
  await preloadMapObjectAssets(records);
  const drawn = (bellPicture?: number | null): unknown[] => {
    const context = recordingContext();
    enqueueMapObjects(records, { context, contentRegistry: registry, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, ...(bellPicture !== undefined && { bellPicture }),
      calendarTick: tick(12), visible: () => true, enqueue: (_x, _y, item) => item.draw() });
    return context.log.filter(call => (call as unknown[])[0] === 'drawImage').map(call => (call as unknown[])[2]);
  };
  // 64 is the hanging bell; the swing begins at 200. No picture is kept for the next frame.
  expect([undefined, 0, 2, 7, null].map(picture => drawn(picture))).toEqual([[64], [200], [232], [312], [64]]);
});

it('a moving piece of the map rests in its own picture, or in the first of its movement, and only while it is told to', async () => {
  const run = (id: string, assetName: string, name: string) => prefab(`map-${id}`, { placements: [placement(id, assetName, { kind: 'animation', name })] });
  const pieces = [run('saw', 'scenery_village_sawmill', 'run'), run('shaft', 'scenery_village_shaft', 'east'), run('wheel', 'scenery_village_waterwheel', 'run')];
  const records: MapObjectRecords = { id: 'mill', layers: [{ id: 'objects', order: 0 }], prefabs: pieces, objects: pieces.map(({ id, revision }, at) => ({
    id, prefabId: id, prefabRevision: revision, tileX: 5 + at * 4, tileY: 5, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true })) };
  await preloadMapObjectAssets(records);
  /** The columns of the pictures in their sheets that are shown at four moments. */
  const shows = (standsStill?: (assetName: string) => boolean): number[][] => {
    const seen = pieces.map(() => new Set<number>());
    for (const timeMs of [0, 200, 400, 600]) {
      const context = recordingContext();
      enqueueMapObjects(records, { context, contentRegistry: registry, cameraX: 0, cameraY: 0, scale: 1, timeMs, ...(standsStill && { standsStill }), calendarTick: tick(12), visible: () => true, enqueue: (_x, _y, item) => item.draw() });
      context.log.filter(call => (call as unknown[])[0] === 'drawImage').forEach((call, at) => seen[at]!.add((call as unknown[])[2] as number));
    }
    return seen.map(pictures => [...pictures]);
  };
  const turning = [0, 16, 32, 48];
  expect(shows()).toEqual([turning, turning, turning]); expect(shows(() => false)).toEqual([turning, turning, turning]);
  // Only the saw has a picture for its rest (112).
  expect(shows(assetName => assetName !== 'scenery_village_waterwheel')).toEqual([[112], [0], turning]);
});

it.each([['building_willow_inn', 5.5, 6], ['building_cf_hearth_smith', 21, 21.5], ['building_willow_workshop', 17.5, 21]] as const)('%s has light in its windows until it is time for bed, in Canvas and in WebGL', async (assetName, awake, asleep) => {
  const house = prefab('map-house', { placements: [placement('house', assetName, { kind: 'state', name: 'base' })] });
  const records: MapObjectRecords = { id: 'houses', layers: [{ id: 'objects', order: 0 }], prefabs: [house], objects: [{
    id: 'house', prefabId: house.id, prefabRevision: house.revision, tileX: 5, tileY: 5, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true }] };
  await preloadMapObjectAssets(records);
  const image = vi.fn(), sink = { canvas: { width: 320, height: 320 } as HTMLCanvasElement, image, fill: vi.fn(), clear: vi.fn(), vector: vi.fn(), valid: vi.fn() };
  const webgl = new WebGLCanvasAdapter(sink), canvas = recordingContext();
  const drawn = (hour: number): unknown[] => {
    image.mockClear(); canvas.log.length = 0;
    for (const context of [canvas, webgl.context]) enqueueMapObjects(records, { context, contentRegistry: registry, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0,
      calendarTick: tick(hour), materializedStreetlamps: true, visible: () => true, enqueue: (_x, _y, item) => item.draw() });
    return [canvas.log.filter(call => (call as unknown[])[0] === 'drawImage').map(call => (call as unknown[])[2]), image.mock.calls.map(call => call[1])];
  };
  const lights = (hour: number, box?: { left: number; top: number; right: number; bottom: number }) => mapObjectPointLights(records, registry, tick(12), true, box, tick(hour));
  // 64 is the column of the day drawing, 80 that of the evening.
  for (const [hour, column] of [[12, 64], [19, 80], [awake, 80], [asleep, 64], [4, asleep === 6 ? 80 : 64]] as const) {
    expect(drawn(hour), `${hour}:00`).toEqual([[column], [column]]);
    expect(lights(hour), `${hour}:00`).toEqual(column === 64 ? [] : litHouseLights(assetName, 88, 96, hour).map(light => ({ ...light, terrainContactX: 88 })));
  }
  // Only houses near the screen cost anything.
  expect(lights(19, { left: 0, top: 0, right: 200, bottom: 200 })).toHaveLength(lights(19).length);
  expect(lights(19, { left: 900, top: 0, right: 1200, bottom: 200 })).toEqual([]);
});

// Isolate submission and projected culling from canvas and GPU timings.
it.skipIf(!process.env.ORCHARD_MAP_QUEUE_PROFILE)('profiles dense native tile queues during camera motion', async () => {
  const tile = prefab('dense', { placements: [
    placement('ash', 'tile_cf_volcano_design_sheet', { kind: 'state', name: 'base' },
      { visual: { kind: 'variant', name: 'base', frameIndex: 0 }, layer: 'ground' }),
  ] });
  const map: MapObjectRecords = {
    id: 'dense', layers: [{ id: 'ground', order: 0 }], prefabs: [tile],
    objects: Array.from({ length: 80 * 48 }, (_, i): MapObjectInstance => ({
      id: 'summit-' + i, prefabId: tile.id, prefabRevision: tile.revision, tileX: i % 80, tileY: Math.floor(i / 80),
      elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true,
    })),
  };
  await preloadMapObjectAssets(map);
  const context = recordingContext();
  const items: WorldDepthItem[] = [];
  const times: number[] = [];
  let count = 0;
  for (let i = 0; i < 550; i++) {
    const cameraX = 80 + (i % 300) / 2;
    const cameraY = 80 + (i % 120) / 2;
    items.length = 0;
    const start = performance.now();
    enqueueMapObjects(map, {
      context, cameraX, cameraY, scale: 1, timeMs: i * 16, viewport: { width: 960, height: 540 },
      visible: (x, y) => Math.abs(x - cameraX - 480) < 560 && Math.abs(y - cameraY - 270) < 350,
      enqueue: (_x, _y, item) => items.push(item),
    });
    for (const item of items) if (item.visibleAtProjection!(16)) count++;
    if (i >= 50) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  process.stdout.write(JSON.stringify({ count, p50: times[249], p95: times[474] }) + '\n');
  expect(count).toBe(1_161_668);
});

describe('measured map-object spatial lookup and viewport culling', () => {
  it('matches full-scan edge equivalence across transforms, elevations and zoom while bounding work on stationary and scrolling frames', async () => {
    const densePrefab = prefab('dense-prop', {
      placements: [placement('body', 'tree_trunk_fixture', { kind: 'state', name: 'base' })],
    });
    const objects: MapObjectInstance[] = [];
    for (let tileY = 0; tileY < 48; tileY += 1) {
      for (let tileX = 0; tileX < 48; tileX += 1) {
        objects.push({
          id: `obj-${tileX}-${tileY}`,
          prefabId: densePrefab.id,
          prefabRevision: densePrefab.revision,
          tileX,
          tileY,
          elevation: 0,
          layer: 'objects',
          quarterTurns: ((tileX + tileY) % 4) as 0 | 1 | 2 | 3,
          flipX: (tileX & 1) === 1,
          scale: (tileX % 7 === 0 && tileY % 7 === 0) ? 2 : 1,
          enabled: true,
        });
      }
    }
    const records: MapObjectRecords = {
      id: 'spatial-edge-test',
      layers: [{ id: 'objects', order: 1 }],
      prefabs: [densePrefab],
      objects,
    };
    await preloadMapObjectAssets(records);
    const projectionAt = (x: number, y: number) => (((x >> 4) + (y >> 4)) % 3 - 1) * 16;
    let fogProjections = 0;
    const fogCount = enqueueMapObjects(records, {
      context: recordingContext(), viewport: { width: 1920, height: 1080 },
      visibleCircle: { x: 380, y: 380, radius: 64 },
      cameraX: 0, cameraY: 0, scale: 1, timeMs: 0,
      projectionAt: (x, y) => { fogProjections++; return projectionAt(x, y); },
      projectionRange: { min: -16, max: 16 },
      visible: () => true, enqueue: () => undefined,
    });
    expect(fogCount).toBeGreaterThan(0);
    expect(fogProjections).toBeLessThan(objects.length / 2);

    for (const scale of [1, 2, 3]) {
      const viewport = { width: 160 * scale, height: 120 * scale };
      for (const step of [0, 0.5, 1, 15.5, 16, 17]) {
        const cameraX = 240 + step;
        const cameraY = 240 + step;
        const visibleBounds = {
          left: cameraX - 64,
          top: cameraY - 64,
          right: cameraX + viewport.width / scale + 64,
          bottom: cameraY + viewport.height / scale + 64,
        };
        const culledContext = recordingContext();
        const culledTies: string[] = [];
        let projectionCalls = 0;
        enqueueMapObjects(records, {
          context: culledContext,
          viewport,
          visibleBounds,
          projectionAt: (x, y) => { projectionCalls += 1; return projectionAt(x, y); },
          projectionRange: { min: -16, max: 16 },
          cameraX,
          cameraY,
          scale,
          timeMs: 0,
          visible: (x, y) => x >= visibleBounds.left && x <= visibleBounds.right && y >= visibleBounds.top && y <= visibleBounds.bottom,
          enqueue: (_x, _y, item) => {
            culledTies.push(String(item.tie));
            item.draw();
          },
        });
        // Full-scan reference: check every object's exact transformed bounds against viewport.
        const fullContext = recordingContext();
        const fullTies: string[] = [];
        enqueueMapObjects(records, {
          context: fullContext,
          cameraX,
          cameraY,
          scale,
          timeMs: 0,
          visible: () => true,
          enqueue: (x, y, item) => {
            const stampObject = records.objects.find((entry) => `live-map:00:object:${entry.id}:body` === item.tie)!;
            const screenX = Math.round((x - cameraX) * scale);
            const screenY = Math.round((y - cameraY) * scale);
            const proj = projectionAt(x, y);
            const objectScale = stampObject.scale ?? 1;
            const rotate = (vx: number, vy: number, turns: number): readonly [number, number] => (
              turns === 0 ? [vx, vy] : turns === 1 ? [-vy, vx] : turns === 2 ? [-vx, -vy] : [vy, -vx]
            );
            const [a, b] = rotate(stampObject.flipX ? -objectScale : objectScale, 0, stampObject.quarterTurns);
            const [c, d] = rotate(0, objectScale, stampObject.quarterTurns);
            // tree_trunk_fixture has length 18 (even) -> anchor [8, 31], frame 16x32
            const x0 = -8, x1 = 8, y0 = -31, y1 = 1;
            const left = screenX + (Math.min(a * x0, a * x1) + Math.min(c * y0, c * y1)) * scale;
            const right = screenX + (Math.max(a * x0, a * x1) + Math.max(c * y0, c * y1)) * scale;
            const top = screenY + (Math.min(b * x0, b * x1) + Math.min(d * y0, d * y1) - proj) * scale;
            const bottom = screenY + (Math.max(b * x0, b * x1) + Math.max(d * y0, d * y1) - proj) * scale;
            if (left < viewport.width && right > 0 && top < viewport.height && bottom > 0) {
              fullTies.push(String(item.tie));
              item.draw();
            }
          },
        });
        expect(culledTies).toEqual(fullTies);
        expect(culledContext.log).toEqual(fullContext.log);
        expect(culledTies.length).toBeLessThan(records.objects.length * 0.15);
        expect(projectionCalls).toBeLessThan(records.objects.length * 0.25);
      }
    }

    // Measure stationary vs seamless scrolling work over 30 frames.
    let stationaryEnqueued = 0;
    let stationaryProjCalls = 0;
    let scrollingEnqueued = 0;
    let scrollingProjCalls = 0;
    const viewport = { width: 320, height: 240 };
    for (let frame = 0; frame < 30; frame += 1) {
      stationaryEnqueued += enqueueMapObjects(records, {
        context: recordingContext(), viewport, cameraX: 256, cameraY: 256, scale: 2, timeMs: frame * 16,
        projectionAt: (x, y) => { stationaryProjCalls += 1; return projectionAt(x, y); },
        projectionRange: { min: -16, max: 16 },
        visible: () => true, enqueue: () => undefined,
      });
      const camX = 200 + frame * 4;
      const camY = 200 + frame * 3;
      scrollingEnqueued += enqueueMapObjects(records, {
        context: recordingContext(), viewport, cameraX: camX, cameraY: camY, scale: 2, timeMs: frame * 16,
        projectionAt: (x, y) => { scrollingProjCalls += 1; return projectionAt(x, y); },
        projectionRange: { min: -16, max: 16 },
        visible: () => true, enqueue: () => undefined,
      });
    }
    expect(stationaryEnqueued / 30).toBeLessThan(200);
    expect(scrollingEnqueued / 30).toBeLessThan(200);
    expect(stationaryProjCalls / 30).toBeLessThan(400);
    expect(scrollingProjCalls / 30).toBeLessThan(400);
  });

  it('preserves huge sprite overhangs and transparent canopy layers even when feet lie well past the default margin', async () => {
    const giantCanopy = prefab('giant-canopy', {
      placements: [placement('canopy', 'huge_canopy_fixture', { kind: 'state', name: 'base' }, { layer: 'canopy' })],
    });
    const records: MapObjectRecords = {
      id: 'huge-overhang-test',
      layers: [{ id: 'canopy', order: 2 }],
      prefabs: [giantCanopy],
      objects: [
        // Foot at worldX = 168, worldFootY = 400. Sprite is 160x240 anchored at [80, 232],
        // so its canopy reaches up to y = 168 and x in [88, 248].
        {
          id: 'giant-1', prefabId: giantCanopy.id, prefabRevision: giantCanopy.revision,
          tileX: 10, tileY: 24, elevation: 0, layer: 'canopy', quarterTurns: 0, flipX: false, scale: 1, enabled: true,
        },
        // Scale 2x variant at worldX = 648, worldFootY = 640 -> canopy reaches up to y = 176 (464px overhang!).
        {
          id: 'giant-2x', prefabId: giantCanopy.id, prefabRevision: giantCanopy.revision,
          tileX: 40, tileY: 39, elevation: 0, layer: 'canopy', quarterTurns: 0, flipX: false, scale: 2, enabled: true,
        },
      ],
    };
    await preloadMapObjectAssets(records);
    const runAt = (cameraX: number, cameraY: number, scale: number,
      visibleCircle?: { x: number; y: number; radius: number }) => {
      const viewport = { width: 160 * scale, height: 120 * scale };
      const tightVisible = {
        left: cameraX - 64, top: cameraY - 64,
        right: cameraX + 160 + 64, bottom: cameraY + 120 + 64,
      };
      const items: WorldDepthItem[] = [];
      enqueueMapObjects(records, {
        context: recordingContext(), viewport, visibleBounds: tightVisible, ...(visibleCircle && { visibleCircle }),
        projectionAt: () => 0, projectionRange: { min: 0, max: 0 },
        cameraX, cameraY, scale, timeMs: 0,
        visible: (x, y) => x >= tightVisible.left && x <= tightVisible.right && y >= tightVisible.top && y <= tightVisible.bottom,
        enqueue: (_x, _y, item) => items.push(item),
      });
      return items.map((item) => item.tie);
    };
    // Viewport y in [49, 169): 1px overlap with giant-1's top (168) even though its foot (400) is 231px below viewport!
    expect(runAt(80, 49, 1)).toEqual(['live-map:00:object:giant-1:canopy']);
    expect(runAt(80, 49, 2)).toEqual(['live-map:00:object:giant-1:canopy']);
    // The nearest corner is at (88, 168). The sight disc misses it despite
    // its bounding square overlapping, then reaches the projected canopy.
    for (const scale of [1, 2, 3]) {
      const at = (radius: number) => runAt(80, 50, scale, { x: 80, y: 160, radius });
      expect(at(10)).toEqual([]);
      expect(at(12)).toEqual(['live-map:00:object:giant-1:canopy']);
    }
    // 1px further north: viewport y in [48, 168) misses giant-1's top (168).
    expect(runAt(80, 48, 1)).toEqual([]);
    // 2x giant canopy: foot at 640 (400+ px below screen!), top at 176 overlaps viewport y in [57, 177).
    expect(runAt(560, 57, 2)).toEqual(['live-map:00:object:giant-2x:canopy']);
    expect(runAt(560, 56, 2)).toEqual([]);
  });

  it('spatially queries mapObjectPointLights without dropping offscreen light contributors reaching the viewport', async () => {
    const torch = prefab('torch', {
      placements: [placement('flame', 'prop_cf_standing_torch', { kind: 'animation', name: 'burn' })],
    });
    const objects: MapObjectInstance[] = [];
    for (let i = 0; i < 64; i += 1) {
      objects.push({
        id: `torch-${i}`, prefabId: torch.id, prefabRevision: torch.revision,
        tileX: i * 10, tileY: 10, elevation: 0, layer: 'objects',
        quarterTurns: 0, flipX: false, scale: 1, enabled: true,
      });
    }
    const records: MapObjectRecords = {
      id: 'light-spatial-test',
      layers: [{ id: 'objects', order: 1 }],
      prefabs: [torch],
      objects,
    };
    await preloadMapObjectAssets(records);
    // Viewport near torch-20 (worldX = 200*16 + 8 = 3208) with torch-21 offscreen to the right (3368)
    const bounds = { left: 3120, top: 80, right: 3320, bottom: 280 };
    const allLights = mapObjectPointLights(records, registry, tick(22), true);
    const expectedReaching = allLights.filter((light) => (
      light.worldX >= bounds.left - light.radiusTiles * 16
      && light.worldX <= bounds.right + light.radiusTiles * 16
      && light.worldY >= bounds.top - light.radiusTiles * 16
      && light.worldY <= bounds.bottom + light.radiusTiles * 16
    ));
    const spatialLights = mapObjectPointLights(records, registry, tick(22), true, bounds);
    const spatialReaching = spatialLights.filter((light) => (
      light.worldX >= bounds.left - light.radiusTiles * 16
      && light.worldX <= bounds.right + light.radiusTiles * 16
      && light.worldY >= bounds.top - light.radiusTiles * 16
      && light.worldY <= bounds.bottom + light.radiusTiles * 16
    ));
    expect(allLights).toHaveLength(64);
    expect(spatialLights.length).toBeLessThan(12);
    expect(expectedReaching.length).toBeGreaterThan(0);
    expect(spatialReaching).toEqual(expectedReaching);
  });
});

it('a house painted tile by tile is drawn as one house, throws one shadow for each tile and lifts the light of its lamp', async () => {
  const of = (id: string, asset: string, properties: ReturnType<typeof housePartProperties>) => prefab(id, {
    placements: [placement('picture', asset, { kind: 'state', name: 'base' })], presentation: { properties, rules: [] },
  });
  const at = (id: string, prefabId: string, tileX: number, tileY: number, state: NonNullable<MapObjectInstance['state']> = {}): MapObjectInstance => ({ id, prefabId, prefabRevision: 0, tileX, tileY, elevation: 0, layer: 'objects', quarterTurns: 0, flipX: false, enabled: true, state });
  const map = (storey: number): MapObjectRecords => ({
    id: 'houses', layers: [{ id: 'objects', order: 0 }],
    prefabs: [of('house', 'prop_house_old_wall', HOUSE_TILE_PROPERTIES), of('lamp', 'prop_house_old_lamp', housePartProperties('lamp')), prefab('torch', { placements: [placement('flame', 'prop_cf_standing_torch', { kind: 'animation', name: 'burn' })] })],
    objects: [...Array.from({ length: 15 }, (_, n) => at(`tile-${n}`, 'house', n % 5, Math.floor(n / 5), { storeys: 2 })), at('lamp', 'lamp', 1, 2, { storey }), at('torch', 'torch', 9, 2)],
  });
  const records = map(2), { pieces, parts } = mapHouses(records);
  expect(parts.has('lamp')).toBe(true);
  expect(mapObjectAssetsReady({ ...records, objects: [] })).toBe(true);
  expect(mapObjectAssetsReady(records)).toBe(false);
  await preloadMapObjectAssets(records);
  expect(mapObjectAssetsReady(records)).toBe(true);

  const context = recordingContext(), items: WorldDepthItem[] = [];
  const count = enqueueMapObjects(records, { context, cameraX: 0, cameraY: 0, scale: 1, timeMs: 0, calendarTick: tick(12), visible: () => true, enqueue: (_x, _y, item) => { items.push(item); } });
  // Every picture of the house once, and the torch beside it.
  expect([count, items.length]).toEqual([pieces.length + 1, pieces.length + 1]);

  const casters = mapObjectLightOccluders(records, { version: 1 } as TerrainArray, directSampler, registry, 0);
  expect(casters).toHaveLength(15 + mapObjectLightOccluders({ ...records, objects: records.objects.slice(-1) }, { version: 1 } as TerrainArray, directSampler, registry, 0).length);

  const light = (storey: number) => mapObjectPointLights({ ...map(storey), objects: map(storey).objects.slice(0, -1) }, registry, tick(22), false, undefined, tick(22));
  expect(light(2)).toHaveLength(1);
  expect(light(2)[0]).toMatchObject({ worldX: light(1)[0]!.worldX, worldY: light(1)[0]!.worldY - HOUSE_STOREY });
  // On the ground floor it also lights the ground before the wall, which stands in its own light otherwise.
  const foot = 3 * 16, [onWall, onGround, ...more] = light(1);
  expect(more).toEqual([]);
  expect(onWall!.worldY).toBeLessThan(foot);
  expect(onGround).toMatchObject({ worldX: onWall!.worldX, radiusTiles: onWall!.radiusTiles, receiverDirectionWorldY: foot });
  expect(onGround!.worldY).toBeGreaterThan(foot);
});
