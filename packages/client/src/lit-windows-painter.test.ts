import { bootstrapContentRegistry, TOPSIDE_SPACE_ID } from '@orchard/sim';
import { AUTHORITY_TICKS_PER_DAY, dayProgressAtClockTime } from '@orchard/sim/time';
import type { PointLight } from '@orchard/engine/lighting';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import { litHousePicture, windowHour } from '@orchard/engine/window-lights';
import { expect, it, vi } from 'vitest';
import { enqueueGameplayDecorations } from './gameplay-painter-decorations.js';
import { enqueueGameplayPlaceables } from './gameplay-painter-placeables.js';

const drawn = vi.hoisted(() => ({ room: vi.fn<(registry: unknown, plan: unknown, frame: { readonly night: boolean }) => void>(), landmark: vi.fn<(...args: unknown[]) => void>(), building: vi.fn<(...args: unknown[]) => boolean>(() => true) }));
vi.mock('@orchard/engine/overworld-art', async importOriginal => ({ ...await importOriginal<typeof import('@orchard/engine/overworld-art')>(),
  drawOverworldPoiDecoration: drawn.landmark, drawAuthoredOverworldObject: drawn.building }));
vi.mock('@orchard/engine/room-things', async importOriginal => ({ ...await importOriginal<typeof import('@orchard/engine/room-things')>(), enqueueRoomThings: drawn.room }));

const tick = (hour: number, minute = 0) => BigInt(Math.round(dayProgressAtClockTime(hour, minute) * AUTHORITY_TICKS_PER_DAY)), registry = bootstrapContentRegistry();
const barn = { id: 7n, kind: 'barn', definitionId: 'object:barn', stateJson: '{}', tileX: 5, tileY: 6, spaceId: 9, open: false, lit: false };
const house = { id: 3, kind: 'farm_house', tileX: 8, tileY: 9, variant: 0, animationOffset: 0 };
/** The farmhouse gets the hour and picks its drawing itself. The age of the world says noon all the time; only the time of day moves. */
function paint(hour: number, over: object = {}) {
  const pointLights: PointLight[] = [], queue: WorldDepthItem[] = [], placeables = Object.assign([barn], { get: () => barn });
  drawn.landmark.mockClear(); drawn.building.mockClear();
  const box = { left: 0, top: 0, right: 400, bottom: 400 };
  const input = {
    collectLights: true, debugEntitiesHidden: false, activeSpaceDefinition: { spaceId: Number(TOPSIDE_SPACE_ID), generator: 'debug_flat' },
    snapshot: { content: { registry }, placeables, homesteads: [], portals: [], players: [], chests: [], combatTargets: [], surfaces: [], hives: [], questWorldItems: [], activeChest: null,
      activePlaceable: null, openPlaceableSlots: new Map(), clock: { authorityTick: tick(12) }, environment: { calendarTick: tick(hour) } },
    topsideMapRecords: null, pointLights, projectedLight: (light: PointLight) => light, topsideDecorations: () => [house],
    visible: box, lightVisible: box, terrain: { width: 30, height: 30, elevations: new Int16Array(900), defaultCliffFamily: 'stone_1' },
    enqueueWorldDepth: (_x: number, _y: number, item: WorldDepthItem) => queue.push(item), drawSouthFacingReceiver: (_x: number, _y: number, draw: () => void) => draw(),
    context: {}, art: { itemIcons: {}, natureDecorations: {}, poiDecorations: {} }, cameraX: 0, cameraY: 0, scale: 1, projectionAt: () => 0, targetableEntities: [],
    clientProcessorRuntime: () => null, frameLightingModel: 'unified', visualTickClock: { renderTick: 0 }, renderWeather: { wind: 0 }, farmMiniature: () => null,
    objectPresentations: { resolve: () => ({ definitionId: 'object:barn', authored: true, stateJsonValid: true, state: {}, light: null, collision: null,
      sprite: { assetName: 'building_cf_barn', asset: { name: 'building_cf_barn' }, animation: 'base', scale: 1 } }) },
    ...over,
  };
  enqueueGameplayDecorations(input as unknown as Parameters<typeof enqueueGameplayDecorations>[0]);
  enqueueGameplayPlaceables(input as unknown as Parameters<typeof enqueueGameplayPlaceables>[0]);
  for (const item of queue) item.draw();
  return { lights: pointLights, house: drawn.landmark.mock.calls.filter(call => call[2] === 'farm_house').map(call => call.at(-1)), barn: drawn.building.mock.calls.map(call => call[2]) };
}

it.each([[12, false], [19, false], [20, true], [23, true], [4, true], [7, false]] as const)('at %i:00 the windows of the farmhouse and the lantern of a barn burn: %s', (hour, lit) => {
  const picture = paint(hour);
  expect(picture.house).toHaveLength(1); expect(picture.house[0]).toBeCloseTo(hour, 1); expect(picture.barn).toEqual([lit ? 'on' : 'base']);
  // Four lights for the farmhouse at 8,9 and one for the barn at 5,6; the front of each house takes them.
  expect(picture.lights.map(light => light.receiverDirectionWorldY).sort()).toEqual(lit ? [112, 160, 160, 160, 160] : []);
});

it('gives no light where lights are not collected, but still draws the lit windows', () => {
  const picture = paint(22, { collectLights: false });
  expect(picture.house).toHaveLength(1); expect(picture.house[0]).toBeCloseTo(22, 1);
  expect([picture.lights, picture.barn]).toEqual([[], ['on']]);
});

it('shows the night in the windows of a room in just the minutes in which the houses outside are lit', () => {
  const tower = registry.spaces.get('space:mage_tower_ground')!, hours: string[] = [];
  let before: boolean | undefined;
  for (let minute = 0; minute < 24 * 60; minute += 15) {
    const calendarTick = tick(0, minute), room = { ...tower, generator: 'room_plan' }; drawn.room.mockClear();
    enqueueGameplayDecorations({ collectLights: false, debugEntitiesHidden: false, activeSpaceDefinition: room, visible: {}, lightVisible: {}, pointLights: [], topsideDecorations: () => [],
      snapshot: { content: { registry }, placeables: [], homesteads: [], portals: [], clock: { authorityTick: tick(12) }, environment: { calendarTick } } } as unknown as Parameters<typeof enqueueGameplayDecorations>[0]);
    expect(drawn.room).toHaveBeenCalledTimes(1);
    const { night } = drawn.room.mock.calls[0]![2];
    expect(night, `${minute} minutes`).toBe(litHousePicture('building_cf_farmhouse', windowHour(calendarTick), calendarTick) === 'on');
    if (before !== undefined && night !== before) hours.push(`${minute / 60}:00 ${night ? 'night' : 'day'}`);
    before = night;
  }
  // Day 0 (early spring): daylight opens just after 05:00 and closes at 20:00 (World-D4).
  expect(hours).toEqual(['5.25:00 day', '20:00 night']);
});

it('draws of a dark house only the rooms that are known', () => {
  const tower = registry.spaces.get('space:mage_tower_ground')!, plan = { ...tower.roomPlan!, rooms: [], lamps: [], things: [] }, appeared = () => 1, room = { ...tower, generator: 'room_plan' };
  const draw = (over: object) => { drawn.room.mockClear(); enqueueGameplayDecorations({ collectLights: false, debugEntitiesHidden: false, activeSpaceDefinition: room, visible: {}, lightVisible: {}, pointLights: [], topsideDecorations: () => [],
    snapshot: { content: { registry }, placeables: [], homesteads: [], portals: [], clock: { authorityTick: tick(12) }, environment: { calendarTick: tick(12) } }, ...over } as unknown as Parameters<typeof enqueueGameplayDecorations>[0]); return drawn.room.mock.calls[0]!; };
  expect(draw({})[1]).toBe(tower.roomPlan); expect(draw({ roomsShown: { plan, appeared } }).slice(1)).toEqual([plan, expect.objectContaining({ appeared })]);
});
