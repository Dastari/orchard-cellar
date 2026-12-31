import { bootstrapContentDefinitions, bootstrapContentRegistry, parseContentDefinition, type SpaceContentDefinition } from '@orchard/sim';
import { UiRoot } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import { ContentSession } from './content-session.js';
import { checkRoomPlanSpace, furnitureHasRecipe, isGuildOrPublicSpace } from './rooms-check.js';
import { RoomsScreen } from './rooms-screen.js';

const HEAD = createItemsContentHeadSnapshot(bootstrapContentDefinitions(), 7n);

function makeSpace(overrides: Partial<SpaceContentDefinition> = {}): SpaceContentDefinition {
  return parseContentDefinition('space', {
    id: 'space:test_cottage',
    kind: 'space',
    schemaVersion: 1,
    // No space of the game has this number, or its rooms would be looked at instead of these.
    spaceId: 65400,
    name: 'Test Cottage',
    sizeTiles: 32,
    generator: 'room_plan',
    environment: 'indoor',
    ambient: { r: 173, g: 163, b: 189 },
    weather: false,
    audioBed: 'homestead',
    portals: [],
    roomPlan: {
      arrival: [16, 18],
      exit: [16, 18],
      rooms: [{ id: 'main', shapes: [[176, 192, 336, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' }],
      doors: [],
      things: [],
      lamps: [{ at: [256, 256], radius: 96, light: 'warm', strength: 750 }],
    },
    ...overrides,
  }) as SpaceContentDefinition;
}

describe('live room checks', () => {
  const registry = bootstrapContentRegistry();
  it('looks at the plan it is given and not at a room of the game', () => { expect([...registry.spaces.values()].map(({ spaceId }) => spaceId)).not.toContain(makeSpace().spaceId); });

  it('passes cleanly on a reachable, well-connected house with craftable furniture', () => {
    const clean = makeSpace({
      portals: [
        { runtimeId: '4294967001', portalKind: 'cottage_out', fromSpace: 'space:test_cottage', fromTileX: 16, fromTileY: 18, toSpace: 'space:island', toTileX: 148, toTileY: 398 },
        { runtimeId: '4294967002', portalKind: 'cottage_in', fromSpace: 'space:island', fromTileX: 148, fromTileY: 398, toSpace: 'space:test_cottage', toTileX: 16, toTileY: 18 },
      ],
      roomPlan: {
        arrival: [16, 18],
        exit: [16, 18],
        rooms: [{ id: 'main', shapes: [[176, 192, 336, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' }],
        doors: [],
        things: [{ object: 'object:furniture_old_house_armchair', at: [210, 230] }],
        lamps: [{ at: [256, 256], radius: 96, light: 'warm', strength: 750 }],
      },
    });
    expect(furnitureHasRecipe(registry, 'object:furniture_old_house_armchair')).toBe(true);
    expect(checkRoomPlanSpace(registry, clean).faults).toEqual([]);
  });

  it('flags ground that cannot be reached from the door', () => {
    const sealed = makeSpace({
      roomPlan: {
        arrival: [16, 18],
        exit: [16, 18],
        rooms: [
          { id: 'main', shapes: [[176, 192, 288, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' },
          { id: 'closed_room', shapes: [[336, 192, 432, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' },
        ],
        doors: [],
        things: [],
        lamps: [],
      },
    });
    const result = checkRoomPlanSpace(registry, sealed);
    expect(result.faults.some(fault => fault.kind === 'unreachable')).toBe(true);
    expect(result.unreachable.length).toBeGreaterThan(0);

    // Connecting the two rooms with a doorway clears the unreachable fault.
    const opened = makeSpace({
      roomPlan: {
        ...sealed.roomPlan!,
        doors: [{ bounds: [288, 240, 336, 272], floor: 'old_boards', posts: 'side' }],
      },
    });
    expect(checkRoomPlanSpace(registry, opened).faults.filter(fault => fault.kind === 'unreachable')).toEqual([]);
  });

  it('flags a door without its other side and a thing in the way of a door', () => {
    const oneWay = makeSpace({
      portals: [
        { runtimeId: '4294967010', portalKind: 'cottage_out', fromSpace: 'space:test_cottage', fromTileX: 16, fromTileY: 18, toSpace: 'space:island', toTileX: 148, toTileY: 398 },
      ],
    });
    expect(checkRoomPlanSpace(registry, oneWay).faults.some(fault => fault.kind === 'one_way_door')).toBe(true);

    const blocked = makeSpace({
      roomPlan: {
        arrival: [16, 18],
        exit: [16, 18],
        rooms: [{ id: 'main', shapes: [[176, 192, 336, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' }],
        doors: [],
        // Place solid furniture directly on the arrival tile (16*16+8 = 264, 18*16+12 = 300).
        things: [{ object: 'object:furniture_old_house_apple_trays', at: [264, 304] }],
        lamps: [],
      },
    });
    expect(checkRoomPlanSpace(registry, blocked).faults.some(fault => fault.kind === 'blocked_door')).toBe(true);
  });

  it('flags furniture without a recipe in houses, but allows it in guild and public houses', () => {
    const withUnbaked = makeSpace({
      roomPlan: {
        arrival: [16, 18],
        exit: [16, 18],
        rooms: [{ id: 'main', shapes: [[176, 192, 336, 320]], height: 48, wall: 'old_oak', floor: 'old_boards' }],
        doors: [],
        things: [{ object: 'object:furniture_tower_cage', at: [220, 240] }],
        lamps: [],
      },
    });
    expect(isGuildOrPublicSpace(withUnbaked)).toBe(false);
    expect(checkRoomPlanSpace(registry, withUnbaked).faults.some(fault => fault.kind === 'missing_recipe')).toBe(true);
    expect(checkRoomPlanSpace(registry, withUnbaked, { guildOrPublic: true }).faults.filter(fault => fault.kind === 'missing_recipe')).toEqual([]);
  });
});

describe('RoomsScreen content draft workflow', () => {
  it('creates rooms, toggles dark mode, adds return doors, and saves through ordinary ContentSession publishing', () => {
    const registry = bootstrapContentRegistry();
    const publish = vi.fn(async () => undefined);
    const model = createItemsTool({
      access: 'write',
      kinds: ['npc', 'dialogue', 'quest', 'place', 'space', 'enemy'],
      head: HEAD,
      history: [] as ContentRevisionRecord[],
      createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: vi.fn(async () => undefined) }),
    });
    const session = new ContentSession(model, () => undefined);
    const root = new UiRoot({ scale: 1, label: 'Test' });
    root.resize(1100, 640);
    const app = {
      root,
      registry,
      art: null,
      map: null,
      talk: { session },
      pictures: { frame: () => undefined },
      refresh: () => undefined,
    };
    const screen = new RoomsScreen(app as never);
    expect(screen.spaces().length).toBeGreaterThan(0);

    // Memoizes merged registry across unchanged frames so RoomStageRenderer keeps its GroundChunkCache.
    const regBefore = screen.registry();
    expect(screen.registry()).toBe(regBefore);
    const checkBefore = screen.check(screen.currentSpace()!);
    expect(screen.check(screen.currentSpace()!)).toBe(checkBefore);

    // Create a new room through the ordinary ContentSession.
    const beforeCount = screen.spaces().length;
    screen.createRoom();
    expect(screen.registry()).not.toBe(regBefore);
    expect(screen.spaces().length).toBe(beforeCount + 1);
    expect(session.changes).toHaveLength(1);
    const created = screen.currentSpace()!;
    expect(created.roomPlan?.dark).toBeUndefined();

    // Toggle dark room and verify undo restores it cleanly.
    screen.toggleDark(created);
    expect(screen.currentSpace()!.roomPlan?.dark).toBe(true);
    session.undo();
    expect(screen.currentSpace()!.roomPlan?.dark).toBeUndefined();

    // Line of sight has three settings; the plain one leaves no trace in the content.
    expect(screen.currentSpace()!.sight).toBeUndefined();
    screen.setSight(screen.currentSpace()!, 'full');
    expect(screen.currentSpace()!.sight).toBe('full');
    screen.setSight(screen.currentSpace()!, 'soft');
    expect(screen.currentSpace()!.sight).toBe('soft');
    screen.setSight(screen.currentSpace()!, 'off');
    expect(screen.currentSpace()!).not.toHaveProperty('sight');

    // Add a one-way portal, verify live check flags it, then fix it with 1 click.
    screen.commitSpace('one-way door', {
      ...screen.currentSpace()!,
      portals: [{ runtimeId: '4294967020', portalKind: 'test_out', fromSpace: created.id, fromTileX: 16, fromTileY: 19, toSpace: 'space:island', toTileX: 148, toTileY: 398 }],
    });
    expect(screen.check(screen.currentSpace()!).faults.some(fault => fault.kind === 'one_way_door')).toBe(true);
    screen.addReturnDoor(screen.currentSpace()!, 0);
    expect(screen.check(screen.currentSpace()!).faults.filter(fault => fault.kind === 'one_way_door')).toEqual([]);

    // Renders its full Studio layout across every job without throwing.
    let shown: ReturnType<RoomsScreen['page']> | null = null, size: string | null = null;
    for (const job of ['rooms', 'outline', 'furniture', 'lamps', 'doors', 'private', 'check'] as const) {
      screen.job = job;
      if (shown) { root.unmount(shown); shown.dispose(); }
      shown = screen.page();
      root.mount(shown);
      root.arrange();
      const ids = new Set(root.entries().map(({ element }) => element.id));
      expect(ids.has('rooms.stage'), job).toBe(true);
      expect(ids.has('rooms.panel'), job).toBe(true);
      expect(ids.has('rooms.day'), job).toBe(true);
      expect(ids.has('rooms.night'), job).toBe(true);
      // The window of a job is the same one everywhere: nothing jumps on the way from job to job.
      const { x, y, width, height } = root.entries().find(({ element }) => element.id === 'rooms.panel')!.element.rect, now = [x, y, width, height].join(' ');
      expect(now, job).toBe(size ??= now);
      expect(y + height, job).toBeLessThanOrEqual(640);
    }
  });
});
