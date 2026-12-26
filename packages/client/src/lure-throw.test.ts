import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED as TILE, type CollisionMap } from '@orchard/sim';
import { LureThrows, lurePoint, lureRings, RING_TICKS, type LureRow, type LureScene } from './lure-throw.js';

const SIZE = 40, pebble = bootstrapContentRegistry().items.get('item:pebble')!.lure!;
const at = (x: number, y: number) => ({ x: x * TILE, y: y * TILE });
const from = (x: number, tick = 111n) => ({ space: 0, listener: at(x, 10), tick, walls: [], groundAt: () => 'stone', raining: false });
const row = (more: Partial<LureRow> = {}): LureRow => ({ id: 1n, own: false, item: 'pebble', spaceId: 0, fromX: 10 * TILE, fromY: 10 * TILE, ...at(15, 10), deck: false, thrownTick: 100n, landsTick: 110n, ...more });
function thrown(rows: LureRow[], canThrow = () => true) {
  const throwAt = vi.fn(), sound = vi.fn();
  return { throwAt, sound, lures: new LureThrows({ canThrow, rows: () => rows, lureOf: kind => kind === 'pebble' ? pebble : undefined, nameOf: () => 'Pebble', throwAt, sound }) };
}
function picture() {
  const fills: number[][] = [], context = { fillRect: (...box: number[]) => { fills.push(box); }, save: () => undefined, restore: () => undefined, fillStyle: '', globalAlpha: 1 } as unknown as CanvasRenderingContext2D;
  return { fills, scene: (tick: number): LureScene => ({ context, spaceId: 0, cameraX: 0, cameraY: 0, scale: 1, tick, projectedY: (_, y) => y }) };
}

describe('a pebble in the hand', () => {
  it('says what F does, throws at the place one points at, and leaves other things alone', () => {
    const { lures, throwAt } = thrown([]);
    expect([lures.prompt('pebble'), lures.prompt('wood')]).toEqual(['[F] Throw the pebble', null]);
    expect([lures.use('wood', at(1, 1)), lures.use('pebble', at(15, 10)), lures.use('pebble', null)]).toEqual([false, true, true]);
    expect(throwAt.mock.calls).toEqual([[at(15, 10)]]);
  });
  it('offers no prompt, aim or throw without permission, but still hears nearby pebbles', () => {
    const { lures, throwAt, sound } = thrown([row({ own: false })], () => false), { scene } = picture();
    expect(lures.prompt('pebble')).toBeNull();
    expect(lures.drawAim(scene(0), 'pebble', at(10, 10), at(15, 10), { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE) })).toBe(false);
    expect(lures.use('pebble', at(15, 10))).toBe(false);
    expect(throwAt).not.toHaveBeenCalled();
    lures.listen(from(14, 110n));
    expect(sound).toHaveBeenCalledOnce();
  });
  it('shows the way it would fly up to eight tiles, and none before a wall', () => {
    const map: CollisionMap = { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE) }, { lures } = thrown([]), { fills, scene } = picture();
    expect(lures.drawAim(scene(0), 'pebble', at(10, 10), at(30, 10), map)).toBe(true);
    const right = Math.max(...fills.map(([x]) => x!)); expect(right).toBeGreaterThan(18 * 16); expect(right).toBeLessThan(18 * 16 + 5);
    map.blocked.fill(1); expect(lures.drawAim(scene(0), 'pebble', at(10, 10), at(30, 10), map)).toBe(false);
    expect(lures.drawAim(scene(0), 'wood', at(10, 10), at(30, 10), map)).toBe(false);
  });
});
describe('a pebble in the air', () => {
  it('leaves the hand, goes up and comes down to the ground', () => {
    const ups = [0, .5, 1].map(share => lurePoint(at(10, 10), at(18, 10), share));
    expect(ups.map(({ x }) => x)).toEqual([160, 224, 288]); expect(ups[1]!.up).toBeGreaterThan(ups[0]!.up); expect(ups[2]!.up).toBeCloseTo(0);
  });
  it('is drawn in its own space only, and only until it lands', () => {
    const { lures } = thrown([row()]); expect([99, 100, 109.5, 110].map(tick => lures.flying(0, tick).length)).toEqual([0, 1, 1, 0]); expect(lures.flying(4, 105)).toEqual([]);
  });
});
describe('the clack', () => {
  it('is heard once, six tiles round, and by the one who threw it from any distance', () => {
    const { lures, sound } = thrown([row()]); lures.listen(from(20, 109n)); expect(sound).not.toHaveBeenCalled();
    lures.listen(from(20)); lures.listen(from(20, 112n)); expect(sound).toHaveBeenCalledTimes(1); expect(sound.mock.calls[0]![0]).toMatchObject({ recording: 'pebble_stone' });
    const far = thrown([row()]); far.lures.listen(from(22)); expect(far.sound).not.toHaveBeenCalled();
    const own = thrown([row({ own: true })]); own.lures.listen(from(23)); expect(own.sound).toHaveBeenCalledTimes(1);
  });
  it.each([['boardwalk', 'pebble_board'], ['meadow', 'pebble_grass'], ['paving', 'pebble_stone']])('clacks on the %s where it lands', (surface, clip) => {
    const groundAt = vi.fn(() => surface), { lures, sound } = thrown([row({ deck: true })]);
    lures.listen({ ...from(16), groundAt });
    expect(groundAt).toHaveBeenCalledWith(15, 10, true);
    expect(sound.mock.calls[0]![0]).toMatchObject({ recording: clip });
  });
  it('is muffled by rain for somebody else', () => {
    const { lures, sound } = thrown([row()]); lures.listen({ ...from(20), raining: true });
    expect(sound).not.toHaveBeenCalled();
  });
  it('is not heard by whoever arrives later, nor from another space', () => {
    const late = thrown([row()]); late.lures.listen(from(15, 200n)); const away = thrown([row({ spaceId: 4 })]); away.lures.listen(from(15));
    expect([late.sound.mock.calls.length, away.sound.mock.calls.length]).toEqual([0, 0]);
  });
  it('sends rings out as far as it is heard, for the one who threw it; others see small ones', () => {
    expect(lureRings(-1, 96)).toEqual([]); expect(lureRings(RING_TICKS, 96)).toEqual([]);
    expect(lureRings(RING_TICKS - .01, 96)[0]!.radius).toBeCloseTo(96, 0); expect(lureRings(3, 96, true)).toMatchObject([{ radius: 96 }]);
    const wide = (own: boolean) => { const { lures } = thrown([row({ own })]), { fills, scene } = picture(); lures.drawRings(scene(123), false); return Math.max(...fills.map(([x]) => x!)) - 15 * 16; };
    expect(wide(true)).toBeGreaterThan(85); expect(wide(false)).toBeLessThanOrEqual(16);
  });
});
