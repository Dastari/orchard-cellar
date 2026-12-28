import { createCanvas, ImageData } from '@napi-rs/canvas';
import { wardrobeFetch } from '@orchard/ui/wardrobe/testing';
import { lanternLook, npcLook, residentPillow, warmResidentSheets } from './gameplay-residents.js';
import { activeHearthInteriors, authorityTickAtDayProgress, bootstrapContentRegistry, bootstrapContentRows, buildContentRegistry, FIXED_UNITS_PER_PIXEL, SURVIVAL_BIOMES } from '@orchard/sim';
import { authoredNpcArt, loadAuthoredNpcArt } from '@orchard/engine/authored-npc-art';
import type { PointLight } from '@orchard/engine/lighting';
import { carriedLook } from '@orchard/ui/wardrobe';
import { carriedPointLight } from './carried-light.js';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { LoadedAsset } from '@orchard/ui';
import { listedHouses } from '@orchard/sim/listed-houses-fixture';
import { roomPlanHomes } from '@orchard/sim/living/room-homes';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enqueueGameplayNpcs } from './gameplay-painter-npcs.js';
import { failureToastText } from './failure-wording.js';

const engine = vi.hoisted(() => ({
  drawOverworldMerchant: vi.fn(),
  merchantWorldBounds: vi.fn(() => ({ left: 22, top: 30, right: 42, bottom: 48 })),
  drawOverworldBoat: vi.fn(),
  drawOverworldHorse: vi.fn(),
  drawOverworldRogueEnemy: vi.fn(),
  drawOverworldWildlife: vi.fn(),
  drawAuthoredOverworldWildlife: vi.fn(),
  horseWorldBounds: vi.fn(),
  rogueEnemyWorldBounds: vi.fn(),
  wildlifeWorldBounds: vi.fn(),
  authoredWildlifeWorldBounds: vi.fn(() => ({ left: 22, top: 30, right: 42, bottom: 48 })),
  authoredWildlifeShadowBody: vi.fn(),
}));

vi.mock('@orchard/engine/overworld-art', async original => ({
  ...await original<typeof import('@orchard/engine/overworld-art')>(),
  ...engine,
}));

const source = bootstrapContentRegistry().npcs.get('npc:fisherman_fin')!;

function fishingDefinition(retired = false) {
  return {
    ...source,
    id: 'npc:river_sage' as const,
    runtimeKind: 'river_sage',
    displayName: 'River Sage',
    actorAsset: 'npc_cf_river_sage',
    ...(retired ? { retired: true } : {}),
  };
}

function worldNpc() {
  return {
    id: 72n,
    kind: 'river_sage',
    displayName: 'River Sage',
    x: 2 * FIXED_UNITS_PER_PIXEL,
    y: 3 * FIXED_UNITS_PER_PIXEL,
    facing: 'down',
    moving: false,
    rider: undefined,
    wanderDirection: 'fish_cast',
    authorityTick: 100n,
    health: 100,
  };
}

function renderNpc(
  registry: ReturnType<typeof buildContentRegistry>['registry'],
  art: object,
  options: { readonly npc?: ReturnType<typeof worldNpc>; readonly wildlifeSpecies?: string; readonly rogue?: boolean;
    readonly previous?: { x: number; y: number }; readonly current?: { x: number; y: number };
    readonly alpha?: number; readonly cameraX?: number; readonly cameraY?: number; readonly hitAt?: number;
    readonly boatShake?: number; readonly visible?: { left: number; top: number; right: number; bottom: number }; readonly effectPhase?: number; readonly reducedMotion?: boolean;
    readonly quest?: 'offer' | 'complete'; readonly calendarTick?: bigint;
  } = {},
) {
  const drawImage = vi.fn();
  const queued: WorldDepthItem[] = [];
  const targetableEntities: unknown[] = [];
  const nameplates: unknown[] = [];
  const questMarkerAnchors: unknown[] = [], pointLights: PointLight[] = [];
  const npc = options.npc ?? worldNpc();
  enqueueGameplayNpcs({
    debugEntitiesHidden: false,
    snapshot: {
      content: { registry },
      npcs: [npc],
      merchants: options.wildlifeSpecies === undefined
        ? new Map([[npc.id, { npcId: npc.id, shopId: 'shop:any' }]]) : new Map(),
      rogueEnemyProfiles: new Map(options.rogue ? [[npc.id, {}]] : []),
      outdoorEnemyProfiles: new Map(),
      clock: { authorityTick: 105n }, ...(options.calendarTick === undefined ? {} : { environment: { calendarTick: options.calendarTick } }),
    },
    npcDisplay: new Map(options.current ? [[npc.id, options.current]] : []),
    previousNpcDisplay: new Map(options.previous ? [[npc.id, options.previous]] : []),
    alpha: options.alpha ?? 1,
    renderStarted: 1_000,
    npcHitFeedback: new Map(options.hitAt === undefined ? [] : [[npc.id, options.hitAt]]),
    boatShakeRemaining: new Map(options.boatShake === undefined ? [] : [[npc.id, options.boatShake]]),
    effectPhase: options.effectPhase ?? 0,
    NPC_HIT_HOP_MS: 100,
    reducedMotionPreference: { matches: options.reducedMotion ?? true },
    visible: options.visible ?? { left: 0, top: 0, right: 320, bottom: 320 },
    collectLights: true, lightVisible: { left: -200, top: -200, right: 520, bottom: 520 }, pointLights, projectedLight: (light: PointLight) => light,
    questMarkerForNpc: () => options.quest ?? null,
    questMarkerAnchors,
    projectedWorldY: (_x: number, y: number) => y,
    targetableEntities,
    shownFeet: new Map(),
    projectTargetable: (target: unknown) => target,
    enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queued.push(item),
    context: { drawImage, save: vi.fn(), restore: vi.fn(), filter: 'none' },
    art,
    horseAnimationFrame: 4,
    cameraX: options.cameraX ?? 0,
    cameraY: options.cameraY ?? 0,
    scale: 1,
    targetableFromVisualBounds: (target: unknown) => target,
    nameplates,
    frameLightingModel: 'classic',
    drawSouthFacingReceiver: (_x: number, _y: number, draw: () => void) => draw(),
    wildlifeProfile: () => options.wildlifeSpecies === undefined
      ? null : { species: options.wildlifeSpecies, variant: 2 },
    npcTargetDimensions: () => ({ halfWidth: 8, height: 16 }),
    NPC_HIT_FLASH_MS: 100,
    // A one-cell plains window: the painter reads water from the drawn terrain (static world S6).
    terrain: { spaceId: 0, seed: 0, version: 0, width: 1, height: 1, biomes: new Uint8Array([SURVIVAL_BIOMES.indexOf('plains')]),
      blocked: new Uint8Array(1), horseJumpableTerrain: new Uint8Array(1), elevations: new Int16Array(1),
      dirtCliffRoles: new Uint8Array(1), dirtTerraces: new Uint8Array(1) },
  } as unknown as Parameters<typeof enqueueGameplayNpcs>[0]);
  return { queued, pointLights, targetableEntities, nameplates, questMarkerAnchors, drawImage };
}

describe('authored NPC painter authority', () => {
  beforeEach(() => {
    for (const mock of Object.values(engine)) mock.mockClear();
  });

  it('gives a guard the light and the lantern of a player after dark, also while they are just outside the picture', () => {
    const registry = bootstrapContentRegistry(), NOON = authorityTickAtDayProgress(0n, .25), NIGHT = authorityTickAtDayProgress(0n, .7), light = registry.items.get('item:lantern')!.light!;
    const definition = registry.npcs.get('npc:town_guard_east')!, id = BigInt(definition.runtimeId);
    const guard = (x: number) => ({ ...worldNpc(), id, kind: definition.runtimeKind!, definitionId: definition.id, spaceId: 0, wanderDirection: 'watching', x: x * FIXED_UNITS_PER_PIXEL, y: 48 * FIXED_UNITS_PER_PIXEL });
    const shown = (x: number, calendarTick: bigint) => renderNpc(registry, {}, { npc: guard(x), calendarTick });
    expect(shown(32, NIGHT).pointLights).toEqual([carriedPointLight(light, 32, 48, id, 105n)]);
    expect(shown(32, NOON).pointLights).toEqual([]);
    const beside = shown(-20, NIGHT); expect([beside.pointLights.length, beside.queued.length, beside.nameplates.length]).toEqual([1, 0, 0]);
    expect(shown(-20, NOON).queued).toEqual([]);
    expect(renderNpc(registry, {}, { calendarTick: NIGHT }).pointLights).toEqual([]);
    const look = npcLook(definition, 'watching')!;
    expect([true, false].map(lit => lanternLook(look, lit).figure.held)).toEqual([carriedLook('lantern', true), carriedLook('lantern', false)]);
    expect(lanternLook(look, true)).toBe(lanternLook(look, true)); // one look, one drawing
    const asleep = npcLook(definition, 'sleep')!; expect(lanternLook(asleep, false)).toBe(asleep);
  });
  it('shows no quest sign over somebody asleep, and shows it again when they are up', () => {
    const registry = bootstrapContentRegistry(), signs = (wanderDirection: string) => renderNpc(registry, {}, { npc: { ...worldNpc(), wanderDirection }, quest: 'offer' }).questMarkerAnchors;
    expect(signs('idle')).toEqual([expect.objectContaining({ kind: 'offer' })]); expect(signs('sleep')).toEqual([]);
  });
  it('draws a fallen enemy from the tick of its last blow, without a name or a target', () => {
    const npc = { ...worldNpc(), kind: 'slime_small_red', displayName: 'Ember Slime', wanderDirection: 'defeated', moving: false, authorityTick: 90n };
    const alive = renderNpc(bootstrapContentRegistry(), { rogueEnemies: {} }, { npc: { ...npc, health: 5 }, rogue: true });
    expect([alive.nameplates.length, alive.targetableEntities.length]).toEqual([1, 1]);
    const fallen = renderNpc(bootstrapContentRegistry(), { rogueEnemies: {} }, { npc: { ...npc, health: 0 }, rogue: true });
    expect([fallen.nameplates.length, fallen.targetableEntities.length]).toEqual([0, 0]);
    fallen.queued[0]!.draw();
    // Fifteen authority ticks after the blow: the sixth frame of a loop of eight a second.
    expect(engine.drawOverworldRogueEnemy.mock.calls[0]!.slice(3, 9)).toEqual(['defeated', expect.any(Number), expect.any(Number), expect.any(String), false, 6]);
  });

  it('keeps Mara in the merchant depth queue with her authored target and name', async () => {
    vi.stubGlobal('fetch', await wardrobeFetch());
    vi.stubGlobal('ImageData', ImageData);
    vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
    await warmResidentSheets();
    try {
      const npc = { ...worldNpc(), id: 999991n, kind: 'willow_innkeeper', displayName: 'Mara', wanderDirection: 'idle' };
      const result = renderNpc(bootstrapContentRegistry(), {}, { npc });
      expect(result.nameplates).toMatchObject([{ name: 'Mara' }]);
      expect(result.targetableEntities).toHaveLength(1);
      expect(result.queued[0]?.tie).toBe('merchant:999991');
      result.queued[0]!.draw();
      expect(result.drawImage).toHaveBeenCalledOnce();
      expect(engine.drawOverworldMerchant).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it.each([
    ['a house of tile lists', () => listedHouses().registry, activeHearthInteriors],
    ['a house of floor plans', () => bootstrapContentRegistry(), roomPlanHomes],
  ] as const)('tucks a sleeping resident into the bed behind them and only lies them down elsewhere, in %s', async (_name, content, houses) => {
    vi.stubGlobal('fetch', await wardrobeFetch());
    vi.stubGlobal('ImageData', ImageData);
    vi.stubGlobal('document', { createElement: () => createCanvas(64, 64) });
    await warmResidentSheets();
    try {
      const registry = content();
      const interior = houses(registry).find(room => room.furniture.some(item => item.kind.endsWith('_bed')))!;
      const bed = interior.furniture.find(item => item.kind.endsWith('_bed'))!;
      const at = (tileX: number, tileY: number) => {
        const x = tileX * 16 + 8, y = tileY * 16 + 8;
        const npc = { ...worldNpc(), id: 999991n, kind: 'willow_innkeeper', displayName: 'Mara', wanderDirection: 'sleep',
          spaceId: interior.spaceId, x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL };
        const result = renderNpc(registry, {}, { npc });
        result.queued[0]!.draw();
        const [image, , , , , , top] = result.drawImage.mock.calls[0]!;
        const pixels = (image as ReturnType<typeof createCanvas>).getContext('2d').getImageData(0, 0, 64, 64).data;
        const rows = [...Array(64).keys()].filter(row => pixels.subarray(row * 256, row * 256 + 256).some((v, i) => i % 4 === 3 && v > 0));
        return { footY: result.queued[0]!.footY, y, first: top + rows[0]!, last: top + rows.at(-1)! };
      };
      const tucked = at(bed.tileX, bed.tileY + 1);
      const bedBottom = (bed.tileY + 1) * 16;
      // Only an upright head shows, between the headboard and the covers, sorted in front of the bed.
      expect(tucked.last).toBe(bedBottom - 19);
      expect(tucked.last - tucked.first).toBeLessThan(20);
      expect(tucked.footY).toBe(tucked.y);
      for (const room of houses(registry)) for (const item of room.furniture)
        if (item.kind.endsWith('_bed'))
          expect(residentPillow(registry, room.spaceId, item.tileX * 16 + 8, item.tileY * 16 + 24), item.id).not.toBeNull();
      const floor = at(bed.tileX, bed.tileY + 3);
      expect(floor.last).toBeGreaterThan(floor.y - 16);
    } finally { vi.unstubAllGlobals(); }
  });

  it('draws who rests beside a chair on it: after a chair that looks at us, before one that shows its back', () => {
    const registry = bootstrapContentRegistry(), { spaceId } = registry.spaces.get('space:willow_inn')!;
    const depth = (tileX: number, tileY: number, wanderDirection: string) => {
      const npc = { ...worldNpc(), id: 999992n, kind: 'willow_innkeeper', displayName: 'Mara', wanderDirection, spaceId,
        x: (tileX * 16 + 8) * FIXED_UNITS_PER_PIXEL, y: (tileY * 16 + 14) * FIXED_UNITS_PER_PIXEL };
      return renderNpc(registry, {}, { npc, visible: { left: 0, top: 0, right: 544, bottom: 544 } }).queued[0]!.footY;
    };
    // The long table of the tap room: chairs at 394 behind it, and at 430 before it.
    expect(depth(18, 23, 'break')).toBe(394.5);
    expect(depth(18, 23, 'working')).toBe(23 * 16 + 14);
    expect(depth(19, 26, 'break')).toBe(429.5);
  });

  it('lays somebody drawn as a whole on the pillow when their strip has a sleeper, and on no floor', async () => {
    const definition = fishingDefinition();
    const registry = buildContentRegistry([
      ...bootstrapContentRows(), { id: definition.id, kind: definition.kind, json: definition },
    ]).registry;
    const interior = roomPlanHomes(registry).find(room => room.furniture.some(item => item.kind.endsWith('_bed')))!;
    const bed = interior.furniture.find(item => item.kind.endsWith('_bed'))!;
    // Made up: 64 px cells with the feet on row 47, as every person has them. Two pictures of the sleeper, one every two seconds.
    const picture = (x: number, y: number) => ({ x, y, width: 64, height: 64, durationTicks: 1 });
    const strip = (sleeps: boolean) => ({
      image: {}, anchor: [32, 47], collision: [], tags: [],
      metadata: {
        image: '', animations: { idle_down: [picture(0, 0)], ...(sleeps ? { sleep_down: [picture(0, 64), picture(64, 64)] } : {}) },
        animationMeta: { sleep_down: { fps: .5, loop: true } },
      },
    }) as unknown as LoadedAsset;
    const draw = async (sleeps: boolean, below: number) => {
      const art = {};
      await loadAuthoredNpcArt(art, [definition], async () => strip(sleeps));
      const npc = { ...worldNpc(), id: 57n, wanderDirection: 'sleep', spaceId: interior.spaceId,
        x: (bed.tileX * 16 + 8) * FIXED_UNITS_PER_PIXEL, y: ((bed.tileY + below) * 16 + 8) * FIXED_UNITS_PER_PIXEL };
      engine.drawOverworldMerchant.mockClear();
      const result = renderNpc(registry, art, { npc });
      result.queued[0]!.draw();
      return { drawn: result.drawImage.mock.calls.map(call => call.slice(1)), standing: engine.drawOverworldMerchant.mock.calls.length };
    };
    const pillow = residentPillow(registry, interior.spaceId, bed.tileX * 16 + 8, (bed.tileY + 1) * 16 + 8)!;
    const inBed = await draw(true, 1);
    // The clock stands at 4 and gets the 0 of 57 % 19: half a second, the first picture. The head goes where a villager's goes.
    expect(inBed).toEqual({ drawn: [[0, 64, 64, 64, pillow.x - 32, pillow.y - 47, 64, 64]], standing: 0 });
    // The chin, row 32 of the cell, touches the covers 19 px above the foot of the bed.
    expect(pillow.y - 47 + 32).toBe((bed.tileY + 1) * 16 - 19);
    expect(await draw(true, 3)).toEqual({ drawn: [], standing: 1 });
    expect(await draw(false, 1)).toEqual({ drawn: [], standing: 1 });
  });

  it('renders an arbitrarily renamed legacy row with semantic fishing-cycle frames', async () => {
    const definition = fishingDefinition();
    const registry = buildContentRegistry([
      { id: definition.id, kind: definition.kind, json: definition },
    ]).registry;
    const art = {};
    await loadAuthoredNpcArt(art, [definition], async () => ({ id: 'river-art' }) as unknown as LoadedAsset);

    const rendered = renderNpc(registry, art);

    expect(rendered.queued).toHaveLength(1);
    expect(engine.merchantWorldBounds).toHaveBeenCalledWith(
      art, 2, 3, 'down', false, expect.any(Number), 'river_sage', 'fish_cast', true,
    );
    rendered.queued[0]!.draw();
    expect(engine.drawOverworldMerchant).toHaveBeenCalledWith(
      expect.anything(), art, 2, 3, 'down', false, expect.any(Number), 0, 0, 1,
      'river_sage', 'fish_cast', true,
    );
    expect(rendered.targetableEntities).toHaveLength(1);
    expect(rendered.nameplates).toHaveLength(1);
  });

  it('does not revive retained same-slug art for a retired or missing live NPC', async () => {
    const active = fishingDefinition();
    const art = {};
    const staleArt = { id: 'stale-river-art' } as unknown as LoadedAsset;
    await loadAuthoredNpcArt(art, [active], async () => staleArt);
    expect(authoredNpcArt(art, 'river_sage')).toBe(staleArt);
    const retired = fishingDefinition(true);
    const retiredRegistry = buildContentRegistry([
      { id: retired.id, kind: retired.kind, json: retired },
    ]).registry;

    for (const registry of [retiredRegistry, buildContentRegistry([]).registry]) {
      const rendered = renderNpc(registry, art);
      expect(rendered.queued).toHaveLength(0);
      expect(rendered.targetableEntities).toHaveLength(0);
      expect(rendered.nameplates).toHaveLength(0);
    }
    expect(engine.merchantWorldBounds).not.toHaveBeenCalled();
    expect(engine.drawOverworldMerchant).not.toHaveBeenCalled();
  });

  it('renders a wildlife row through an arbitrarily renamed active creature presentation', () => {
    const cow = bootstrapContentRegistry().creatures.get('creature:cow')!;
    const renamed = {
      ...cow,
      id: 'creature:moon_grazer' as const,
      presentation: { asset: 'moon_grazer', animation: 'frog', target: [14, 23] as const },
    };
    const registry = buildContentRegistry([
      { id: renamed.id, kind: renamed.kind, json: renamed },
    ]).registry;
    const npc = { ...worldNpc(), kind: 'moon_grazer', displayName: 'Moon Grazer' };
    const rendered = renderNpc(registry, {}, { npc, wildlifeSpecies: 'cow' });

    expect(rendered.queued).toHaveLength(1);
    expect(engine.authoredWildlifeWorldBounds).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({
        assetFamily: 'moon_grazer', animationProfile: 'frog',
        targetBounds: { halfWidth: 14, height: 23 },
      }), 2, 'fish_cast', 2, 3, 'down', false, expect.any(Number), false,
    );
    rendered.queued[0]!.draw();
    expect(engine.drawAuthoredOverworldWildlife).toHaveBeenCalled();
  });

  it('tells the animal how long ago it was hit, also after the hop is over', () => {
    const registry = bootstrapContentRegistry(), npc = { ...worldNpc(), kind: 'cow' };
    const age = (hitAt?: number): unknown => {
      engine.drawAuthoredOverworldWildlife.mockClear();
      renderNpc(registry, {}, { npc, wildlifeSpecies: 'cow', ...(hitAt === undefined ? {} : { hitAt }) }).queued[0]!.draw();
      return engine.drawAuthoredOverworldWildlife.mock.calls[0]!.at(-1);
    };
    expect(age(600)).toBe(400);
    expect(age()).toBe(Number.POSITIVE_INFINITY);
  });

  it('fails neutral when a retained wildlife row has no active creature definition', () => {
    const cow = bootstrapContentRegistry().creatures.get('creature:cow')!;
    const retired = { ...cow, id: 'creature:retired_cow' as const, retired: true };
    for (const registry of [
      buildContentRegistry([{ id: retired.id, kind: retired.kind, json: retired }]).registry,
      buildContentRegistry([]).registry,
    ]) {
      const rendered = renderNpc(registry, {}, { wildlifeSpecies: 'cow' });
      expect(rendered.queued).toHaveLength(0);
      expect(rendered.targetableEntities).toHaveLength(0);
    }
    expect(engine.drawAuthoredOverworldWildlife).not.toHaveBeenCalled();
  });
});


describe('NPC render-frame interpolation', () => {
  it.each([0, 0.25, 0.5, 0.75, 1])('keeps diagonal NPC motion aligned with the camera at alpha %s', async alpha => {
    const registry = bootstrapContentRegistry();
    const art = {};
    const npc = { ...worldNpc(), kind: 'sheep', moving: true, wanderDirection: 'walk' };
    const previous = { x: 64 * FIXED_UNITS_PER_PIXEL, y: 80 * FIXED_UNITS_PER_PIXEL };
    const current = { x: 68 * FIXED_UNITS_PER_PIXEL, y: 84 * FIXED_UNITS_PER_PIXEL };
    const cameraX = 10 + 4 * alpha, cameraY = 20 + 4 * alpha;
    engine.drawAuthoredOverworldWildlife.mockClear();
    const result = renderNpc(registry, art, { npc, wildlifeSpecies: 'sheep', previous, current, alpha, cameraX, cameraY });
    for (const item of result.queued) item.draw();
    const call = engine.drawAuthoredOverworldWildlife.mock.calls[0]!;
    expect(Number(call[5]) - Number(call[10])).toBe(54);
    expect(Number(call[6]) - Number(call[11])).toBe(60);
  });

  it('shakes a struck rowing boat horizontally like other wooden things and explains boat refusals', () => {
    const registry = bootstrapContentRegistry();
    const boat = { ...worldNpc(), id: 100n, kind: 'boat', displayName: 'Wooden Boat', x: 64 * FIXED_UNITS_PER_PIXEL, y: 80 * FIXED_UNITS_PER_PIXEL, health: 2 };
    engine.drawOverworldBoat.mockClear();
    const left = renderNpc(registry, {}, { npc: boat, boatShake: 12, effectPhase: 1, reducedMotion: false });
    for (const item of left.queued) item.draw();
    const right = renderNpc(registry, {}, { npc: boat, boatShake: 12, effectPhase: 3, reducedMotion: false });
    for (const item of right.queued) item.draw();
    const calm = renderNpc(registry, {}, { npc: boat, boatShake: 12, effectPhase: 1, reducedMotion: true });
    for (const item of calm.queued) item.draw();
    expect(engine.drawOverworldBoat.mock.calls.map(call => call[2])).toEqual([63, 65, 64]);
    expect(failureToastText(new Error('boat_occupied'))).toBe('Somebody is in this boat');
    expect(failureToastText(new Error('boat_of_somebody_else'))).toBe('This boat belongs to somebody else');
    expect(failureToastText(new Error('boat_belongs_to_ship'))).toBe('This boat belongs to a ship');
  });
});
