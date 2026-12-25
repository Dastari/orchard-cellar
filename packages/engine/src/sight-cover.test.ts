import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roomPlanCollision, type RoomPlan } from '@orchard/sim/room-plan';
import { lookAround, sightGround } from '@orchard/sim/sight-field';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import { coverParts, SightCover, sightOutline, straightened, VEIL, wallRises } from './sight-cover.js';

const room = (id: string, shape: RoomPlan['rooms'][number]['shapes'][number]) => ({ id, shapes: [shape], height: 48, wall: 'panelled', floor: 'boards' }) as const;
/** A lower room, a side room beside it, and an upper one behind a wall that is thinner than the walls are high. */
const plan: RoomPlan = { arrival: [4, 12], exit: [4, 12], rooms: [room('low', [32, 160, 160, 256]), room('side', [192, 160, 320, 256]), room('high', [32, 80, 96, 128])], doors: [{ bounds: [160, 192, 192, 224], floor: 'boards' }] };
const ground = sightGround(roomPlanCollision(plan, 24)), rise = wallRises(plan, ground), look = (x: number, y: number) => lookAround(ground, [], x, y);

beforeEach(() => { vi.stubGlobal('document', { createElement: () => createCanvas(8, 8) }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('the outline of what is in sight', () => {
  it('shows the face of a wall up to its top, or to the floor behind a thin one', () => {
    expect(rise(140, 160)).toBe(48); expect(rise(60, 160)).toBe(32);
    const { faces } = sightOutline(look(96, 208), ground, rise), points = faces.flat();
    expect(points.some(([x, y]) => x > 100 && x < 150 && Math.abs(y - 112) < 2)).toBe(true);
    expect(points.filter(([x]) => x > 34 && x < 94).every(([, y]) => y > 126)).toBe(true);
  });
  it('shows no face at the sides or below', () => {
    const { faces, edges } = sightOutline(look(96, 208), ground, rise);
    expect(faces.flat().every(([x, y]) => y < 165 || x > 158)).toBe(true);
    expect(edges.flat().some(([, y]) => y > 254)).toBe(true);
  });
  it('keeps corners and drops what lies between', () => {
    expect(straightened([[0, 0], [1, 0], [2, 0], [40, 0], [40, 9], [40, 20]])).toEqual([[0, 0], [40, 0], [40, 20]]);
    expect(sightOutline(look(96, 208), ground, rise).floor.length).toBeLessThan(200);
  });
});

describe('the dark over the ground', () => {
  /** How dark a point of the place is, 0 to 1, with the camera in its corner. */
  const darkness = (cover: SightCover) => {
    const canvas = createCanvas(384, 384), context = canvas.getContext('2d'); context.fillStyle = '#ffffff'; context.fillRect(0, 0, 384, 384);
    cover.draw(context as unknown as CanvasRenderingContext2D, 0, 0, 1, 384, 384);
    return (x: number, y: number) => 1 - context.getImageData(x, y, 1, 1).data[0]! / 255;
  };
  it('is none in sight, a veil over what is remembered, and black over the rest', () => {
    const cover = new SightCover(plan, ground, 'full'); cover.look(look(96, 208));
    const first = darkness(cover); expect(first(96, 200)).toBeLessThan(.02); expect(first(130, 130)).toBeLessThan(.02); expect(first(300, 250)).toBeGreaterThan(.9); expect(first(60, 90)).toBeGreaterThan(.9);
    cover.look(look(300, 250));
    const then = darkness(cover); expect(then(300, 240)).toBeLessThan(.02); expect(then(60, 200)).toBeGreaterThan(VEIL.full - .1); expect(then(60, 200)).toBeLessThan(VEIL.full + .05);
    expect(cover.remembers(60, 200)).toBe(true); expect(cover.remembers(60, 90)).toBe(false); expect(cover.mapped(4, 12)).toBe(true); expect(cover.mapped(4, 5)).toBe(false);
  });
  it('is never more than a veil where the setting is soft', () => {
    const cover = new SightCover(plan, ground, 'soft'); cover.look(look(96, 208));
    const dark = darkness(cover); expect(dark(96, 200)).toBeLessThan(.02); expect(dark(300, 250)).toBeCloseTo(VEIL.soft, 1);
  });
  it('brings a room of an earlier day back with its walls, and nothing of the room behind', () => {
    const cover = new SightCover(plan, ground, 'full'); cover.recall(['low']);
    const dark = darkness(cover); expect(dark(120, 200)).toBeLessThan(.8); expect(dark(140, 130)).toBeLessThan(.8); expect(dark(60, 100)).toBeGreaterThan(.9); expect(dark(300, 200)).toBeGreaterThan(.9);
  });
  it('is the same drawn in parts as in one piece, also between two pixels', () => {
    const cover = new SightCover(plan, ground, 'full'); cover.recall(['low']); cover.look(look(250, 208));
    const shot = (scale: number, x: number, y: number) => {
      const canvas = createCanvas(400, 300), context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D, one = createCanvas(400, 300), whole = one.getContext('2d') as unknown as CanvasRenderingContext2D;
      for (const into of [context, whole]) { into.fillStyle = '#c0ffe0'; into.fillRect(0, 0, 400, 300); }
      cover.draw(context, x, y, scale, 400, 300);
      registerWebGLWorldBackend(whole, {} as never); cover.draw(whole, x, y, scale, 400, 300); unregisterWebGLWorldBackend(whole);
      const a = context.getImageData(0, 0, 400, 300).data, b = whole.getImageData(0, 0, 400, 300).data;
      return a.reduce((most, value, at) => Math.max(most, Math.abs(value - b[at]!)), 0);
    };
    for (const [scale, x, y] of [[1, 0, 0], [2, 131, 77], [3, 130.4, 90.7], [2.5, 60.3, 40.1]] as const) expect(shot(scale, x, y), `${scale} ${x} ${y}`).toBeLessThan(4);
  });
  it('fills what is plain and leaves out what is clear', () => {
    const cells = new Uint8Array(24 * 16 * 4); for (let at = 0; at < 24 * 16; at++) cells[at * 4 + 3] = at % 24 < 8 ? 255 : 0;
    expect(coverParts(cells, 24, 16)).toEqual([{ left: 0, top: 0, right: 4, bottom: 16, alpha: 255 }, { left: 4, top: 0, right: 12, bottom: 16, alpha: -1 }]);
  });
});
