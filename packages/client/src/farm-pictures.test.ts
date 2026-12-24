import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import type { FarmPaintAnswer, FarmPaintOrder } from './farm-paint.worker.js';
import { FarmPictures, type FarmPaintWorker } from './farm-pictures.js';

const SIDE = 64;
type Land = Parameters<FarmPictures['of']>[0];
const land = (more: Partial<Land> = {}): Land => ({ spaceId: 9, width: SIDE, height: SIDE, biomes: new Uint8Array(SIDE * SIDE), elevations: new Int16Array(SIDE * SIDE), cliffFamilies: new Uint8Array(SIDE * SIDE), cliffFamilyIds: ['stone_1'], terrainTransitions: [], ...more });
const stair = (x: number, y: number): TerrainTransition => ({ contourLevel: 1, kind: 'stairs', direction: 'up', made: 'wood', lowerTileX: x, lowerTileY: y, upperTileX: x, upperTileY: y - 1 });
class Hand implements FarmPaintWorker {
  onmessage: FarmPaintWorker['onmessage'] = null; onerror: FarmPaintWorker['onerror'] = null;
  readonly orders: FarmPaintOrder[] = [];
  postMessage(order: FarmPaintOrder): void { this.orders.push(order); }
  jobs() { return this.orders.filter(order => order.kind === 'paint'); }
  /** Answers the last order. */
  paint(picture: 'made' | 'none' = 'made', job = this.jobs().at(-1)!.job): { close: ReturnType<typeof vi.fn> } {
    const image = { close: vi.fn() };
    this.onmessage!({ data: { job, picture: picture === 'none' ? null : { pieces: [{ layer: 'cap', level: 1, x: 0, y: 0, w: 1, h: 1, sheetX: 0, sheetY: 0 }], image: image as unknown as ImageBitmap } } satisfies FarmPaintAnswer });
    return image;
  }
}
const setup = () => { const hand = new Hand(), start = vi.fn(() => hand), clock = { now: 0 }; return { hand, start, clock, pictures: new FarmPictures(start, () => clock.now) }; };
const name = (map: Land['terrainTransitions'] | undefined | ReadonlyMap<string, { readonly images: readonly { readonly hash: string }[] }>, place: string): string => (map as ReadonlyMap<string, { readonly images: readonly { readonly hash: string }[] }>).get(place)!.images[0]!.hash;
afterEach(() => { vi.restoreAllMocks(); });

describe('pictures of a farm', () => {
  it('starts no worker before a picture is asked for, and paints one after the other', () => {
    const { hand, start, pictures } = setup(), { groundPictures, wallPictures } = pictures.of(land());
    expect([groundPictures!.size, wallPictures!.size]).toEqual([16, 16]);
    expect(start).not.toHaveBeenCalled();
    const first = name(groundPictures, '1,1'), second = name(wallPictures, '1,1');
    expect(pictures.image(first)).toBe('pending');
    expect(pictures.image(second)).toBe('pending');
    expect(hand.orders.map(({ kind }) => kind)).toEqual(['land', 'paint']);
    const image = hand.paint();
    expect(pictures.image(first)).toBe(image);
    expect(groundPictures!.get('1,1')!.pieces).toHaveLength(1);
    expect(hand.jobs()).toMatchObject([{ layer: 'ground', squareX: 1, squareY: 1 }, { layer: 'wall', squareX: 1, squareY: 1 }]);
    // Nothing to paint there: the square is no longer named, so the game shows its own ground.
    hand.paint('none');
    expect(wallPictures!.has('1,1')).toBe(false);
  });

  it('leaves out what has gone out of the view', () => {
    const { hand, clock, pictures } = setup(), { groundPictures } = pictures.of(land()), at = (place: string) => name(groundPictures, place);
    for (const place of ['0,0', '1,0', '2,0']) pictures.image(at(place));
    clock.now = 10_000; pictures.image(at('2,0'));
    hand.paint();
    expect(hand.jobs().map(({ squareX }) => squareX)).toEqual([0, 2]);
    hand.paint();
    pictures.image(at('1,0'));
    expect(hand.jobs().map(({ squareX }) => squareX)).toEqual([0, 2, 1]);
  });

  it('keeps every picture a new stair does not reach, and shows the old walls until the new ones are here', () => {
    const { hand, pictures } = setup(), before = pictures.of(land());
    for (const [map, place] of [[before.groundPictures, '0,0'], [before.wallPictures, '0,0'], [before.wallPictures, '3,3']] as const) { pictures.image(name(map, place)); hand.paint(); }
    const old = before.wallPictures!.get('0,0')!, shown = pictures.image(old.images[0]!.hash), jobs = hand.jobs().length;
    const after = pictures.of(land({ terrainTransitions: [stair(5, 6)] }));
    expect(after.groundPictures!.get('0,0')).toBe(before.groundPictures!.get('0,0'));
    expect(after.wallPictures!.get('3,3')).toBe(before.wallPictures!.get('3,3'));
    expect(after.wallPictures!.get('0,0')).toBe(old);
    expect(pictures.image(old.images[0]!.hash)).toBe(shown);
    // Painted again without anybody asking, and put in its place.
    expect(hand.jobs().slice(jobs)).toMatchObject([{ layer: 'wall', squareX: 0, squareY: 0 }]);
    const image = hand.paint();
    expect(pictures.image(name(after.wallPictures, '0,0'))).toBe(image);
    expect((shown as unknown as { close: ReturnType<typeof vi.fn> }).close).toHaveBeenCalledOnce();
  });

  it('throws away an answer for a farm the player has left', () => {
    const { hand, pictures } = setup(), first = pictures.of(land());
    pictures.image(name(first.groundPictures, '0,0'));
    const { job } = hand.jobs()[0]!, second = pictures.of(land({ spaceId: 10 }));
    expect(hand.paint('made', job).close).toHaveBeenCalledOnce();
    expect(pictures.image(name(first.groundPictures, '0,0'))).toBeNull();
    expect(pictures.image(name(second.groundPictures, '0,0'))).toBe('pending');
  });

  it('goes on with tiles when no worker can be had', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pictures = new FarmPictures(() => { throw new Error('no worker'); }), { groundPictures } = pictures.of(land());
    pictures.image(name(groundPictures, '0,0'));
    expect(pictures.image(name(groundPictures, '0,0'))).toBeNull();
    expect(pictures.of(land())).toEqual({});
  });
});
