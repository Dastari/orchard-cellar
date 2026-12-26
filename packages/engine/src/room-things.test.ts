import { bootstrapContentRegistry } from '@orchard/sim';
import { ROOM_FITTINGS, roomFittingBoxes, type RoomFitting } from '@orchard/sim/room-plan';
import { roomPlanForSpace } from '@orchard/sim/room-plan-space';
import type { LoadedAsset } from '@orchard/ui';
import { describe, expect, it } from 'vitest';
import { fittingPaint, FITTING_SHADOW } from './room-fitting-paint.js';
import { coveredShare, coverOpacity } from './person-cover.js';
import { roomAmbient, roomPlanLights, thingFrame } from './room-things.js';

const RADIANS = Math.PI / 180;
describe('what stands in planned rooms', () => {
  it('fills every fitting from end to end, all the way round', () => {
    for (const look of ROOM_FITTINGS) for (let from = -180; from < 180; from += 30) {
      const fitting: RoomFitting = { look, from, to: from + 30, seed: 3 }, near = Math.abs(from + 15) > 90, paint = fittingPaint(88, fitting, !near), height = look.endsWith('seat') ? 7 : look === 'low_case' ? 13 : 38;
      for (let angle = from + 1; angle < from + 30; angle += 1.5) for (let deep = 1; deep < 7; deep += 1.5) {
        const reach = 88 - (look.endsWith('seat') ? 10 : 9) + deep, colour = paint(Math.sin(angle * RADIANS) * reach, -Math.cos(angle * RADIANS) * reach - height);
        expect(typeof colour === 'number' && colour !== FITTING_SHADOW, `${look} at ${angle}`).toBe(true);
      }
    }
  });
  it('shows a front only on the far half', () => {
    const fitting: RoomFitting = { look: 'bookcase', from: 60, to: 120, seed: 3 };
    expect(fittingPaint(88, fitting, true)(70, -50)).not.toBeNull();
    expect(fittingPaint(88, fitting, false)(70, -50)).toBeNull();
    // Beyond the side only its top is left, raised by its height.
    expect(fittingPaint(88, fitting, false)(83, 10 - 38)).not.toBeNull();
    expect(fittingPaint(88, fitting, true)(83, 10 - 38)).toBeNull();
  });
  it('gives every fitting solid ground that starts at its front', () => {
    for (let from = -180; from < 180; from += 15) {
      const fitting: RoomFitting = { look: 'bookcase', from, to: from + 15, seed: 1 }, boxes = roomFittingBoxes({ shapes: [[0, 0, 88]] }, fitting);
      const solid = (reach: number, angle: number) => boxes.some(([l, t, r, b]) => { const x = Math.sin(angle * RADIANS) * reach, y = -Math.cos(angle * RADIANS) * reach; return x >= l && x <= r && y >= t && y <= b; });
      for (let angle = from + 2; angle < from + 14; angle += 1) { expect(solid(83, angle), `${angle}`).toBe(true); expect(solid(75, angle), `${angle}`).toBe(false); }
    }
  });
  it('plays moving things at their own pace, and shows the night in windows', () => {
    const frames = (count: number) => Array.from({ length: count }, (_, x) => ({ x, y: 0, width: 1, height: 1, durationTicks: 1 }));
    const asset = { metadata: { image: '', animations: { base: frames(8), night: frames(1) }, animationMeta: { base: { fps: 4, loop: true } } } } as unknown as LoadedAsset;
    expect(thingFrame(asset, 0, false)).toEqual({ animation: 'base', frame: 0 });
    expect(thingFrame(asset, 750, false)).toEqual({ animation: 'base', frame: 3 });
    expect(thingFrame(asset, 750, false, 6)).toEqual({ animation: 'base', frame: 1 });
    expect(thingFrame(asset, 750, true, 6)).toEqual({ animation: 'night', frame: 0 });
  });
  it('lets a piece fade as it covers somebody behind it, and only then', () => {
    // A cupboard, 20 wide and 30 high.
    const cupboard = { width: 20, height: 31, anchor: [10, 30], solid: new Uint8Array(20 * 31).fill(1, 0, 600) } as const;
    expect(coveredShare(cupboard, 0, -4)).toBe(1);
    expect(coveredShare(cupboard, 10, -4)).toBe(.5);
    expect(coveredShare(cupboard, 0, -14)).toBe(.5);
    for (const [x, y] of [[0, 0], [0, 6], [20, -4], [0, -24]] as const) expect(coveredShare(cupboard, x, y)).toBe(0);
    expect(coverOpacity(0)).toBe(1); expect(coverOpacity(.6)).toBe(1); expect(coverOpacity(1)).toBe(.45);
    expect(coverOpacity(.8)).toBeLessThan(.7);
    // A piece that hangs higher than its foot line covers who stands behind that line.
    expect(coveredShare(cupboard, 0, 12, -4)).toBe(.7);
  });
  it('gives a lamp the colour of its style', () => {
    const plan = roomPlanForSpace(bootstrapContentRegistry(), 65518)!.plan, lamp = { at: [128, 176], radius: 64, light: 'warm' } as const;
    const ambient = { r: 100, g: 100, b: 100 }, at = (style?: 'grave' | 'frost') => {
      const { field } = roomPlanLights({ ...plan, lamps: [style === undefined ? lamp : { ...lamp, style }] }, ambient)[0]!, { left, top, width, pixels } = field!;
      return [...pixels.subarray(((176 - top) / 4 * width + (128 - left) / 4) * 4).slice(0, 3)] as [number, number, number];
    };
    const [wizards, grave, frost] = [at(), at('grave'), at('frost')];
    expect(wizards[0]).toBeGreaterThan(wizards[1]);
    expect(grave[1]).toBeGreaterThan(Math.max(grave[0], grave[2]));
    expect(frost[2]).toBeGreaterThan(Math.max(frost[0], frost[1]));
  });
  it('gives a lamp that lights a wall the style of the room below', () => {
    for (const [id, channel] of [['space:grave_light_hall', 1], ['space:frost_light_hall', 2]] as const) {
      const { plan } = roomPlanForSpace(bootstrapContentRegistry(), bootstrapContentRegistry().spaces.get(id)!.spaceId)!, lamp = { at: [408, 80], radius: 64, light: 'warm' } as const;
      const { left, top, width, pixels } = roomPlanLights({ ...plan, lamps: [lamp] }, { r: 100, g: 100, b: 100 })[0]!.field!, colour = [...pixels.subarray(((80 - top) / 4 * width + (408 - left) / 4) * 4).slice(0, 3)];
      expect(Math.max(...colour), id).toBe(colour[channel]);
      expect(colour[channel]).toBeGreaterThan(colour[0]!);
    }
  });
  it('lets the day into a home by day, and lights its lamp by night', () => {
    const registry = bootstrapContentRegistry(), day = { r: 170, g: 160, b: 150 };
    for (const id of ['space:marlow_tent', 'space:bob_farmhouse', 'space:fin_hut'] as const) {
      const { plan } = roomPlanForSpace(registry, registry.spaces.get(id)!.spaceId)!, [r, g, b] = plan.night!;
      expect(roomAmbient(plan, day, false), id).toBe(day);
      expect(roomAmbient(plan, day, true), id).toEqual({ r, g, b });
      // How much the lamps add to one place, over the light that is everywhere.
      const added = ([x, y]: readonly [number, number], night: boolean) => {
        const { left, top, width, height, pixels } = roomPlanLights(plan, day, night)[0]!.field!, column = Math.floor((x - left) / 4), row = Math.floor((y - top) / 4);
        return column < 0 || row < 0 || column >= width || row >= height ? 0 : pixels[(row * width + column) * 4]! - (night ? r : day.r);
      };
      const lamp = (when: 'day' | 'night') => plan.lamps!.find(row => row.when === when)!.at;
      expect(added(lamp('night'), true), id).toBeGreaterThan(added(lamp('night'), false));
      expect(added(lamp('day'), false), id).toBeGreaterThan(added(lamp('day'), true));
      // Worked out once for the day and once for the night, never mixed up.
      expect(roomPlanLights(plan, day, true)).toBe(roomPlanLights(plan, day, true));
      expect(roomPlanLights(plan, day, false)).not.toBe(roomPlanLights(plan, day, true));
    }
    expect(roomAmbient(undefined, day, true)).toBe(day);
  });
  it('adds lamps up, on top of the light that is everywhere', () => {
    const plan = roomPlanForSpace(bootstrapContentRegistry(), 65518)!.plan, lamp = { at: [128, 176], radius: 64, light: 'rune', strength: 300 } as const, ambient = { r: 60, g: 60, b: 60 };
    const middle = (count: number) => { const { left, top, width, pixels } = roomPlanLights({ ...plan, lamps: Array.from({ length: count }, () => lamp) }, ambient)[0]!.field!; return pixels[((176 - top) / 4 * width + (128 - left) / 4) * 4 + 1]!; };
    expect(middle(2) - 60).toBeGreaterThan((middle(1) - 60) * 1.9);
    expect(roomPlanLights({ ...plan, lamps: [] }, ambient)).toEqual([]);
  });
});
