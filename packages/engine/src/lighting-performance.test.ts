import { createCanvas, ImageData } from '@napi-rs/canvas';
import { FIXED_UNITS_PER_PIXEL, SURVIVAL_BIOMES } from '@orchard/sim';
import { afterEach, expect, it, vi } from 'vitest';
import { celestialLightingAtCalendar } from './celestial-lighting.js';
import { DirectionalShadowCache, sampleDirectionalMask, type DirectionalCaster } from './directional-shadows.js';
import { createLightOcclusionMap, type LightTrunkOccluder } from './light-occlusion.js';
import { TileLightmap, type PointLight } from './lighting.js';
import { blitReceiverCoverage, contactCoverage, createReceiverCoverage } from './receiver-coverage.js';
import { CelestialReceiverScene } from './receiver-lighting.js';
import type { TerrainArray } from './terrain.js';
import { WorldLightingRenderer } from './world-lighting-renderer.js';

const terrain = { width: 128, height: 128, baseDatum: 0 } as TerrainArray;
const sky = celestialLightingAtCalendar({ continuousDay: 30, clockHours: 12, lunarProgress: .5, lunarIllumination: 1 });
const light = { worldX: 64, worldY: 64, radiusTiles: 5, profile: 'flame' as const, color: { r: 255, g: 110, b: 50 } };
function canvasGlobals() {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
  vi.stubGlobal('ImageData', ImageData);
}
afterEach(() => vi.unstubAllGlobals());

it('reuses all occlusion buffers when the camera crosses tiles with multiple lit elevations', () => {
  canvasGlobals();
  const map = new TileLightmap();
  const lights = [0, 1, 2].map(elevationLayer => ({ ...light, elevationLayer, worldX: 128 }));
  const prepare = (x: number) => map.prepare(terrain, x, 48, 1, 96, 96, sky.combined, lights, null, 'unified', true);
  prepare(48);
  // Every newly allocated layer would need a prefix table and trunk indices.
  let allocations = 0;
  vi.stubGlobal('Uint32Array', class extends Uint32Array {
    constructor(length: number) { super(length); allocations++; }
  });
  for (const x of [64, 80, 128, 192, 128, 64, 48]) {
    prepare(x);
    if (x <= 128) for (const level of [0, 1, 2]) expect(map.sampleReceiverLight(128, 64, level).r).toBeGreaterThan(200);
  }
  expect(allocations).toBe(0);
});

it('copies aligned samples and interpolates fractional projections including margins and absent levels', () => {
  canvasGlobals();
  const map = new TileLightmap();
  map.prepare(terrain, 48, 48, 1, 96, 96, sky.combined, [light], null, 'unified', true);
  const pixels = new Uint8ClampedArray(64 * 64 * 4);
  for (const [top, level] of [[-16, 0], [-15.5, 0], [-16, 1]] as const) {
    map.writeReceiverPlane(pixels, -16, top, 64, 64, 4, level);
    const expected = new Uint8ClampedArray(pixels.length);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const { r, g, b } = map.sampleReceiverLight(x * 4 - 14, y * 4 + 2 + top, level);
      expected.set([r, g, b, 255], (y * 64 + x) * 4);
    }
    expect(Buffer.from(pixels).equals(Buffer.from(expected))).toBe(true);
  }
});

it('materializes the latest legacy overlay and halo on demand across camera and mode changes', () => {
  canvasGlobals();
  const deferred = new TileLightmap(), classic = new TileLightmap();
  const render = (map: TileLightmap, x: number, retain: boolean) => {
    const ctx = createCanvas(96, 96).getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 96, 96);
    map.prepare(terrain, x, 48, 1, 96, 96, { r: 15, g: x, b: 60 }, [light], null, 'unified', retain);
    map.composite(ctx as unknown as CanvasRenderingContext2D, x, 48, 1);
    return Buffer.from(ctx.getImageData(0, 0, 96, 96).data);
  };
  deferred.prepare(terrain, 0, 0, 1, 96, 96, sky.combined, [], null, 'unified', true);
  for (const [x, retain] of [[48, true], [64, true], [65, true], [65, false], [48, true]] as const) {
    expect(render(deferred, x, retain).equals(render(classic, x, false))).toBe(true);
  }
});

it('reuses scratch dimensions without reusing mutable source pixels', () => {
  canvasGlobals();
  const world = new WorldLightingRenderer(terrain);
  world.begin(sky, [], [], new TileLightmap(), 0, 0, 128, 128, 1);
  const tile = createCanvas(32, 16), ctx = tile.getContext('2d');
  const draw = (width: number) => world.groundSource({
    image: tile as unknown as CanvasImageSource, width, height: 16, x: 0, y: 0,
  }, 0, 0, 0).image as unknown as typeof tile;
  ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 32, 16);
  const first = draw(16);
  expect(first.getContext('2d').getImageData(0, 0, 1, 1).data[0]).toBeGreaterThan(0);
  draw(32); ctx.clearRect(0, 0, 32, 16);
  expect(draw(16)).toBe(first);
  expect(first.getContext('2d').getImageData(0, 0, 1, 1).data[3]).toBe(0);
  world.reset(); expect(world.bytes).toBe(0);
});

it('skips stationary actor clustering until a foot, local field, sky or window changes', () => {
  const scene = new CelestialReceiverScene(4);
  const caster = { owner: 1, worldX: 8, worldY: 8, baseHeightSubunits: 0, heightSubunits: 8,
    footprint: { left: -2, right: 2, top: -2, bottom: 1 }, contact: true };
  function draw(x: number, left: number, local: number, b = 1) {
    scene.prepareSplit({ ...sky, diffuse: { ...sky.diffuse, b } }, [], [{ ...caster, worldX: x }], 1);
    return scene.actorShadowStamps(scene.rasterizeCached(local, left, 0, 32, 32, 0, 4), 0);
  }
  for (let i = 0; i < 120; i++) draw(8, 0, 1);
  expect(scene.diagnostics.stampLayouts).toBe(1);
  expect(draw(8.1, 0, 1)[0]!.anchorX).toBe(8.1);
  draw(8.1, 0, 2); draw(8.1, 0, 2, 2);
  expect(draw(8.1, 256, 2, 2)).toHaveLength(0);
  expect(draw(8.1, 0, 2, 2)).toHaveLength(1);
  expect(scene.diagnostics.stampLayouts).toBe(6);
});

it('caches steady lights per elevation across flickering updates while matching fresh floods bit-for-bit', () => {
  canvasGlobals();
  const steadyLights = [
    { ...light, worldX: 48, worldY: 48, radiusTiles: 6, elevationLayer: 0 },
    { ...light, worldX: 96, worldY: 64, radiusTiles: 5, profile: 'steady' as const, elevationLayer: 0 },
    { ...light, worldX: 80, worldY: 96, radiusTiles: 5, color: { r: 120, g: 180, b: 255 }, elevationLayer: 0 },
    { ...light, worldX: 72, worldY: 72, radiusTiles: 5, elevationLayer: 1 },
  ];
  const cached = new TileLightmap();
  const prepareWith = (map: TileLightmap, strength: number, cameraX = 16) => {
    const dynamic = { ...light, worldX: 64, worldY: 64, radiusTiles: 5, strengthPerMille: strength, elevationLayer: 0 };
    map.prepare(terrain, cameraX, 16, 1, 128, 128, sky.combined, [...steadyLights, dynamic], null, 'unified', true);
  };
  prepareWith(cached, 900);
  const firstVisited = cached.floodTexelsVisited;
  const elev1RevBefore = cached.receiverRevisionForElevation(1);
  // Second frame primes the steady cache for elevation 0; elevation 1 is unchanged.
  prepareWith(cached, 940);
  expect(cached.receiverRevisionForElevation(1)).toBe(elev1RevBefore);
  // Third frame reuses the steady snapshot and floods only the flickering light.
  prepareWith(cached, 980);
  expect(cached.receiverRevisionForElevation(1)).toBe(elev1RevBefore);
  expect(cached.floodTexelsVisited).toBeLessThan(firstVisited / 2);

  // Verify bit-for-bit equality against a fresh TileLightmap for receiver samples,
  // ground plane writes, and deferred legacy composite (including flame halos).
  const fresh = new TileLightmap();
  prepareWith(fresh, 980);
  for (const level of [0, 1]) {
    const a = new Uint8ClampedArray(32 * 32 * 4), b = new Uint8ClampedArray(32 * 32 * 4);
    cached.writeReceiverPlane(a, 16, 16, 32, 32, 4, level);
    fresh.writeReceiverPlane(b, 16, 16, 32, 32, 4, level);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    for (const receiver of ['flat', 'south'] as const) {
      for (let x = 24; x <= 112; x += 16) for (let y = 24; y <= 112; y += 16) {
        expect(cached.sampleReceiverLight(x, y, level, receiver)).toEqual(fresh.sampleReceiverLight(x, y, level, receiver));
      }
    }
  }
  const renderOverlay = (map: TileLightmap) => {
    const ctx = createCanvas(128, 128).getContext('2d');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 128, 128);
    map.composite(ctx as unknown as CanvasRenderingContext2D, 16, 16, 1);
    return Buffer.from(ctx.getImageData(0, 0, 128, 128).data);
  };
  expect(renderOverlay(cached).equals(renderOverlay(fresh))).toBe(true);

  // Camera movement cleanly invalidates the steady cache and matches fresh output.
  prepareWith(cached, 920, 32);
  const movedFresh = new TileLightmap();
  prepareWith(movedFresh, 920, 32);
  expect(cached.sampleReceiverLight(64, 64, 0, 'south')).toEqual(movedFresh.sampleReceiverLight(64, 64, 0, 'south'));
  expect(cached.sampleReceiverLight(72, 72, 1, 'flat')).toEqual(movedFresh.sampleReceiverLight(72, 72, 1, 'flat'));
  cached.reset(); fresh.reset(); movedFresh.reset();
});

it('matches sampleCombined across day/dusk/night and reuses prebuilt prepared planes on geometry swap', () => {
  const now = 0;
  const scene = new CelestialReceiverScene(4, undefined, undefined, { budgetMs: 0, fadeMs: 400, fadeSteps: 4, clock: () => now });
  const casters = Array.from({ length: 20 }, (_, i) => ({
    owner: i + 1, worldX: 32 + (i % 5) * 24, worldY: 32 + Math.floor(i / 5) * 24,
    baseHeightSubunits: 0, heightSubunits: 12,
    footprint: { left: -4, right: 4, top: -3, bottom: 2 }, contact: true,
  }));
  const morning = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 9, lunarProgress: 0, lunarIllumination: 0 });
  const dusk = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 19, lunarProgress: 0.5, lunarIllumination: 1 });
  const night = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 23.5, lunarProgress: 0.5, lunarIllumination: 1 });
  const afternoon = celestialLightingAtCalendar({ continuousDay: 3.5, clockHours: 15, lunarProgress: 0, lunarIllumination: 0 });
  const local = { r: 60, g: 40, b: 20 };

  for (const lighting of [morning, dusk, night]) {
    scene.prepareSplit(lighting, casters, [], 1);
    for (const receiver of ['south', 'omni', 'flat'] as const) {
      for (let x = 24; x <= 128; x += 16) for (let y = 24; y <= 112; y += 16) {
        expect(scene.sampleCombinedAt(x, y, 0, receiver, 1, local)).toEqual(
          scene.sampleCombined({ worldX: x, worldY: y, heightSubunits: 0, receiver, owner: 1 }, local),
        );
      }
    }
  }

  // Geometry swap hands over prebuilt height planes without an extra synchronous rebuild.
  scene.prepareSplit(morning, casters, [], 2);
  scene.sampleCombinedAt(40, 40, 0, 'south', undefined, local);
  scene.rasterizeCached(1, 0, 0, 32, 32, 0, 4);
  const moved = { ...morning, sun: { ...morning.sun, direction: afternoon.sun.direction, altitude: afternoon.sun.altitude } };
  while (scene.diagnostics.geometrySwaps === 0) scene.prepareSplit(moved, casters, [], 2);
  // Sample immediately after swap matches a fresh scene prepared with the new angle.
  const reference = new CelestialReceiverScene(4);
  reference.prepare(moved, casters);
  for (let x = 24; x <= 128; x += 16) for (let y = 24; y <= 112; y += 16) {
    expect(scene.sampleCombinedAt(x, y, 0, 'south', 1, local)).toEqual(
      reference.sampleCombined({ worldX: x, worldY: y, heightSubunits: 0, receiver: 'south', owner: 1 }, local),
    );
  }
  scene.reset(); reference.reset();
});

it('culls offscreen flickering lights by viewport reach and preserves bit-for-bit parity with blockers and elevations', () => {
  canvasGlobals();
  const wideTerrain: TerrainArray = {
    spaceId: 0, seed: 1, version: 1, width: 128, height: 128,
    defaultCliffFamily: 'stone_1', projectionStyle: 'raised', baseDatum: 0,
    biomes: new Uint8Array(128 * 128).fill(SURVIVAL_BIOMES.indexOf('plains')),
    blocked: new Uint8Array(128 * 128), horseJumpableTerrain: new Uint8Array(128 * 128),
    elevations: new Int16Array(128 * 128), dirtCliffRoles: new Uint8Array(128 * 128), dirtTerraces: new Uint8Array(128 * 128),
  };
  for (let y = 10; y < 18; y++) for (let x = 10; x < 24; x++) wideTerrain.elevations[y * 128 + x] = 1;
  const unit = FIXED_UNITS_PER_PIXEL;
  const opaque = new Uint8Array(16 * 16).fill(1);
  const trunks: LightTrunkOccluder[] = [
    {
      obstacle: { left: 196 * unit, right: 204 * unit, top: 196 * unit, bottom: 204 * unit },
      receiver: { left: 192, top: 188, width: 16, height: 16, opaque },
      footX: 200, footY: 204, shadowMode: 'column', elevationLayer: 0,
    },
    {
      obstacle: { left: 240 * unit, right: 248 * unit, top: 210 * unit, bottom: 218 * unit },
      receiver: { left: 236, top: 202, width: 16, height: 16, opaque },
      footX: 244, footY: 218, shadowMode: 'silhouette', elevationLayer: 1,
    },
  ];
  const occlusion = createLightOcclusionMap(wideTerrain, [
    { left: 220 * unit, right: 228 * unit, top: 180 * unit, bottom: 188 * unit },
  ], [], trunks);

  const visibleSteady: PointLight[] = [
    { worldX: 180, worldY: 196, radiusTiles: 6, color: { r: 255, g: 180, b: 90 }, profile: 'steady', elevationLayer: 0 },
    { worldX: 220, worldY: 200, radiusTiles: 5, color: { r: 140, g: 200, b: 255 }, profile: 'steady', elevationLayer: 1 },
  ];
  const map = new TileLightmap();
  const run = (strength: number, camX = 128, includeMoving = false) => {
    const lights: PointLight[] = [
      ...visibleSteady,
      // Far offscreen flickering emitter: well beyond viewport + guard band + radius reach.
      { worldX: 1600, worldY: 1600, radiusTiles: 8, strengthPerMille: strength, color: { r: 255, g: 120, b: 40 }, profile: 'flame', elevationLayer: 0 },
      ...(includeMoving ? [{ worldX: 210 + (strength - 900) / 5, worldY: 196, radiusTiles: 4, strengthPerMille: strength, color: { r: 255, g: 150, b: 60 }, profile: 'flame' as const, elevationLayer: 0 }] : []),
    ];
    map.prepare(wideTerrain, camX, 128, 1, 256, 256, sky.combined, lights, occlusion, 'unified', true);
    return lights;
  };
  run(900);
  const buildsBefore = map.fieldRebuilds;
  const revBefore = map.receiverRevision;
  const occBefore = map.occlusionRebuilds;
  // Flickering offscreen emitter triggers zero rebuilds, zero revision bumps, zero occlusion rebuilds.
  for (let s = 910; s <= 1020; s += 10) run(s, 128);
  expect(map.fieldRebuilds).toBe(buildsBefore);
  expect(map.receiverRevision).toBe(revBefore);
  expect(map.occlusionRebuilds).toBe(occBefore);

  // Panning within the 64px scrolling guard band (128..191) triggers zero rebuilds.
  for (let x = 132; x < 192; x += 8) run(950, x);
  expect(map.fieldRebuilds).toBe(buildsBefore);
  expect(map.occlusionRebuilds).toBe(occBefore);

  // Moving/flickering on-screen light + elevation 0/1 parity against fresh lightmap.
  const activeLights = run(965, 160, true);
  const fresh = new TileLightmap();
  fresh.prepare(wideTerrain, 160, 128, 1, 256, 256, sky.combined, activeLights, occlusion, 'unified', true);
  for (const level of [0, 1]) {
    const a = new Uint8ClampedArray(64 * 64 * 4), b = new Uint8ClampedArray(64 * 64 * 4);
    map.writeReceiverPlane(a, 128, 128, 64, 64, 4, level);
    fresh.writeReceiverPlane(b, 128, 128, 64, 64, 4, level);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    for (let x = 144; x <= 288; x += 16) for (let y = 144; y <= 288; y += 16) {
      expect(map.sampleReceiverLight(x, y, level, 'south')).toEqual(fresh.sampleReceiverLight(x, y, level, 'south'));
    }
  }
  // Moving emitter changes elevation 0 -> elevation 1 stays cached and accurate.
  const movedElev = [
    ...visibleSteady,
    { worldX: 230, worldY: 204, radiusTiles: 5, strengthPerMille: 970, color: { r: 255, g: 140, b: 60 }, profile: 'flame' as const, elevationLayer: 1 },
  ];
  map.prepare(wideTerrain, 160, 128, 1, 256, 256, sky.combined, movedElev, occlusion, 'unified', true);
  const freshElev = new TileLightmap();
  freshElev.prepare(wideTerrain, 160, 128, 1, 256, 256, sky.combined, movedElev, occlusion, 'unified', true);
  for (const level of [0, 1]) {
    const a = new Uint8ClampedArray(64 * 64 * 4), b = new Uint8ClampedArray(64 * 64 * 4);
    map.writeReceiverPlane(a, 128, 128, 64, 64, 4, level);
    freshElev.writeReceiverPlane(b, 128, 128, 64, 64, 4, level);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  }
  map.reset(); fresh.reset(); freshElev.reset();
});

it('keeps the still lamps of the Classic field and solves only the lights that change, with the same picture', () => {
  canvasGlobals();
  const ground: TerrainArray = {
    spaceId: 0, seed: 1, version: 1, width: 64, height: 64,
    defaultCliffFamily: 'stone_1', projectionStyle: 'raised', baseDatum: 0,
    biomes: new Uint8Array(64 * 64).fill(SURVIVAL_BIOMES.indexOf('plains')),
    blocked: new Uint8Array(64 * 64), horseJumpableTerrain: new Uint8Array(64 * 64),
    elevations: new Int16Array(64 * 64), dirtCliffRoles: new Uint8Array(64 * 64), dirtTerraces: new Uint8Array(64 * 64),
  };
  for (let y = 4; y < 9; y++) for (let x = 4; x < 14; x++) ground.elevations[y * 64 + x] = 1;
  const unit = FIXED_UNITS_PER_PIXEL;
  const walls = [{ left: 120 * unit, right: 160 * unit, top: 150 * unit, bottom: 170 * unit }];
  const occlusion = createLightOcclusionMap(ground, walls);
  const lamps: PointLight[] = Array.from({ length: 12 }, (_, i) => ({
    worldX: 60 + i % 4 * 50, worldY: 70 + Math.floor(i / 4) * 55, radiusTiles: 5, strengthPerMille: 1100,
    color: { r: 255, g: 170 + i * 4, b: 80 }, elevationLayer: i % 3 === 0 ? 1 : 0, ...(i % 5 === 0 ? { unshaded: true } : {}),
  }));
  const kiln = (strengthPerMille: number): PointLight => ({
    worldX: 140, worldY: 130, radiusTiles: 6, strengthPerMille, color: { r: 255, g: 120, b: 40 }, profile: 'flame', elevationLayer: 0,
  });
  const torch = (worldX: number): PointLight => ({ ...light, worldX, worldY: 160 });
  const map = new TileLightmap();
  const field = (of: TileLightmap) => {
    const { lightPixels, haloPixels } = of as unknown as { lightPixels: Uint8ClampedArray; haloPixels: Uint8ClampedArray };
    return Buffer.concat([Buffer.from(lightPixels), Buffer.from(haloPixels)]);
  };
  /** Prepares the kept map and a fresh one, compares them, and says how much work each did. */
  const work = (lights: readonly PointLight[], over = occlusion, cameraX = 64) => {
    const fresh = new TileLightmap();
    for (const each of [map, fresh]) each.prepare(ground, cameraX, 64, 1, 160, 160, sky.combined, lights, over, 'classic');
    expect(field(map).equals(field(fresh))).toBe(true);
    const share = map.floodTexelsVisited / fresh.floodTexelsVisited;
    fresh.reset();
    return share;
  };
  expect(work([...lamps, kiln(900)])).toBe(1);
  // The second change finds out which lights stand still; from then on they are free.
  work([...lamps, kiln(910)]);
  for (const strength of [920, 930, 905]) expect(work([kiln(strength), ...lamps])).toBeLessThan(.35);
  // Somebody walks by with a torch, stands still, and puts it out.
  for (const x of [100, 104, 104]) expect(work([...lamps, kiln(900 + x), torch(x)])).toBeLessThan(.5);
  expect(work([...lamps, kiln(940)])).toBeLessThan(.35);
  // A lamp goes out, one changes its colour, one comes back.
  work([...lamps.slice(1), kiln(950)]);
  expect(work([...lamps.slice(1), kiln(951)])).toBeLessThan(.35);
  work([{ ...lamps[0]!, color: { r: 90, g: 90, b: 255 } }, ...lamps.slice(1), kiln(952)]);
  work([...lamps, kiln(953)]);
  work(lamps);
  // Another wall, another view, no light at all: nothing of the old field may stay.
  work([...lamps, kiln(954)], createLightOcclusionMap(ground, []));
  work([...lamps, kiln(955)], occlusion, 320);
  work([...lamps, kiln(956)], occlusion, 320);
  map.prepare(ground, 320, 64, 1, 160, 160, sky.combined, [], occlusion, 'classic');
  expect(field(map).some((value, index) => index % 4 !== 3 && value !== 0)).toBe(false);
  map.reset();
});

it('matches blitReceiverCoverage bit-for-bit against direct mask and contact sampling for integer and fractional casters', () => {
  const day = celestialLightingAtCalendar({ continuousDay: 30, clockHours: 14, lunarProgress: 0.5, lunarIllumination: 1 });
  const night = celestialLightingAtCalendar({ continuousDay: 30, clockHours: 23, lunarProgress: 0.5, lunarIllumination: 1 });
  const cache = new DirectionalShadowCache();
  const casters: DirectionalCaster[] = [
    { owner: 1, worldX: 80, worldY: 80, baseHeightSubunits: 0, heightSubunits: 12, footprint: { left: -6, right: 6, top: -4, bottom: 2 }, contact: true },
    { owner: 2, worldX: 96.375, worldY: 84.625, baseHeightSubunits: 0, heightSubunits: 10, footprint: { left: -5, right: 5, top: -3, bottom: 2 }, contact: true },
  ];
  const bounds = { left: 32, top: 32, width: 32, height: 32, receiverHeight: 0, step: 4 };
  for (const lighting of [day, night]) {
    const items = casters.map(caster => ({
      caster,
      sun: cache.get(caster, lighting.sun, 0, 4),
      moon: cache.get(caster, lighting.moon, 0, 4),
    }));
    const actual = createReceiverCoverage(bounds.width * bounds.height);
    blitReceiverCoverage(actual, items, bounds);
    const expected = createReceiverCoverage(bounds.width * bounds.height);
    for (let y = 0; y < bounds.height; y++) for (let x = 0; x < bounds.width; x++) {
      const wx = bounds.left + (x + 0.5) * bounds.step, wy = bounds.top + (y + 0.5) * bounds.step;
      const idx = y * bounds.width + x;
      for (const item of items) {
        expected.sun[idx] = Math.max(expected.sun[idx]!, Math.round(sampleDirectionalMask(item.sun, item.caster, wx, wy, bounds.step) * 255));
        expected.moon[idx] = Math.max(expected.moon[idx]!, Math.round(sampleDirectionalMask(item.moon, item.caster, wx, wy, bounds.step) * 255));
        expected.contact[idx] = Math.max(expected.contact[idx]!, Math.round(contactCoverage(item.caster, wx, wy, bounds.receiverHeight) * 255));
      }
    }
    expect(Buffer.from(actual.sun).equals(Buffer.from(expected.sun))).toBe(true);
    expect(Buffer.from(actual.moon).equals(Buffer.from(expected.moon))).toBe(true);
    expect(Buffer.from(actual.contact).equals(Buffer.from(expected.contact))).toBe(true);
  }
});

it('culls off-viewport flame glows and off-viewport actor stamps without uploading them', () => {
  let uploads = 0;
  vi.stubGlobal('ImageData', ImageData);
  vi.stubGlobal('document', {
    createElement() {
      const canvas = createCanvas(1, 1);
      const ctx = canvas.getContext('2d'), put = ctx.putImageData.bind(ctx);
      ctx.putImageData = ((...args: Parameters<typeof put>) => { uploads++; put(...args); }) as typeof put;
      return canvas;
    },
  });
  const world = new WorldLightingRenderer(terrain), map = new TileLightmap();
  const drawImage = vi.fn();
  const ctx = { save: vi.fn(), restore: vi.fn(), drawImage } as unknown as CanvasRenderingContext2D;
  const offscreenActor: DirectionalCaster = {
    owner: 'guard-band-actor', worldX: 112, worldY: 112, baseHeightSubunits: 0, heightSubunits: 8,
    footprint: { left: -4, right: 4, top: -2, bottom: 1 }, contact: true,
  };
  const offscreenFlame: PointLight = { worldX: 500, worldY: 500, radiusTiles: 6, color: { r: 255, g: 140, b: 60 }, profile: 'flame' };
  // Camera viewport is [192..288] x [192..288]; actor at (112,112) is inside the 64px guard band plane [128..384], not in viewport.
  map.prepare(terrain, 192, 192, 1, 96, 96, sky.combined, [offscreenFlame], null, 'unified', true);
  world.begin(sky, [], [offscreenActor], map, 192, 192, 96, 96, 1);
  world.compositeGround(ctx, 1, 0);
  world.compositeFlameGlows(ctx, [offscreenFlame], 1);
  // Only the ground plane uploaded (1 upload); off-viewport actor stamp and flame glow were skipped.
  expect(uploads).toBe(1);
  expect(drawImage).toHaveBeenCalledTimes(1);
  world.reset(); map.reset();
});
