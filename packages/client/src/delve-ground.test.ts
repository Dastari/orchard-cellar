import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { delveGroundItems, delveGuardian, delvePlace, delvePlanterItems, shadeAboveRoom, type DelveGroundScene } from './delve-ground.js';

const part = { canvas: createCanvas(8, 8) as unknown as HTMLCanvasElement, x: 4, y: 4 }, gate = { doorway: vi.fn(() => ({ gap: part, light: part })), guardianGround: vi.fn(() => part), actOf: () => 'cavern' as const, kindOf: () => 'shop' as const };
const canvas = createCanvas(320, 320), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
const scene: DelveGroundScene = { context, cameraX: 0, cameraY: 0, scale: 2, elevationAt: () => 1, projectionAt: () => 16, standing: npc => npc };
type Snapshot = Parameters<typeof delveGroundItems>[1];
const list = <T extends { readonly id: bigint }>(rows: readonly T[]) => Object.assign([...rows], { get: (id: bigint) => rows.find(row => row.id === id) });
const view = (more: object): Snapshot => ({ rogueRun: { theme: 'cave', roomKind: 'combat' }, rogueRoomExits: [], rogueEnemyProfiles: list([]), npcs: list([]), placeables: list([]), delveWins: new Map(), ...more }) as unknown as Snapshot;

it('puts the light of a door under everybody and the gap behind whoever walks in', () => {
  const [light, gap] = delveGroundItems(gate, view({ rogueRoomExits: [{ slot: 1, tileX: 3, tileY: 2, direction: 'north', destinationKind: 'shop' }] }), scene);
  expect(light).toMatchObject({ depthPhase: 'surface', elevationLayer: 1 }); expect(gap).toMatchObject({ depthPhase: 'entity', footY: 2 * 16 - 16 });
  const draw = vi.spyOn(context, 'drawImage'); gap!.draw(); expect(draw).toHaveBeenCalledWith(part.canvas, 56 * 2 - 4, (40 - 16) * 2 - 4, 8, 8); draw.mockRestore();
  expect(delveGroundItems(gate, view({ rogueRun: null, rogueRoomExits: [{}] }), scene)).toEqual([]);
});
it('lights the ground under a living guardian only', () => {
  const guard = (health: number, displayName = 'Cavern Guardian') => ({ id: 5n, x: 1600, y: 3200, health, displayName }), room = (npc: object) => view({ rogueRun: { theme: 'cave', roomKind: 'boss' }, npcs: list([npc as { id: bigint }]), rogueEnemyProfiles: list([{ id: 5n }]) });
  expect(delveGuardian(room(guard(3)))?.id).toBe(5n); expect(delveGroundItems(gate, room(guard(3)), scene)).toHaveLength(1);
  expect(delveGroundItems(gate, room(guard(0)), scene)).toEqual([]); expect(delveGuardian(room(guard(3, 'Cave Slime')))).toBeUndefined();
});
it('marks the planter of whoever won more than once, for everybody to see', () => {
  const planter = (id: bigint, owner: string, kind = 'delver_memorial_planter') => ({ id, kind, tileX: 5, tileY: 5, placedBy: { toHexString: () => owner } });
  const items = delvePlanterItems(view({ rogueRun: null, placeables: list([planter(1n, 'a'), planter(2n, 'b'), planter(3n, 'c'), planter(4n, 'a', 'chest')]), delveWins: new Map([['a', 3], ['b', 1]]) }), scene);
  expect(items.map(item => item.tie)).toEqual(['delve-planter:1']);
  const draw = vi.spyOn(context, 'fillRect'); items[0]!.draw(); expect(draw).toHaveBeenCalledTimes(4); draw.mockRestore();
});
it('names the three parts of the Delve as its screens do', () => expect(['cave', 'volcanic', 'dungeon'].map(theme => delvePlace(theme).name)).toEqual(['Cavern', 'Caldera', 'Crypt']));
it('shades the rock above a room and nothing below its edge', () => {
  const c = createCanvas(40, 40).getContext('2d'); c.fillStyle = '#ffffff'; c.fillRect(0, 0, 40, 40);
  shadeAboveRoom(c as unknown as CanvasRenderingContext2D, { r: 100, g: 90, b: 80 }, -4, -5, 8, 2);
  expect([[8, 9], [23, 0], [7, 9], [24, 0], [8, 10]].map(([x, y]) => c.getImageData(x!, y!, 1, 1).data[0])).toEqual([100, 100, 255, 255, 255]);
});
