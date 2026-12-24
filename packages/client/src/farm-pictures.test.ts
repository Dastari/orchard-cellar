import { afterEach, describe, expect, it, vi } from 'vitest';
import { setGroundPictures } from '@orchard/engine/ground-pictures';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import type { TerrainTransition } from '@orchard/sim/terrain-elevation';
import type { FarmPaintAnswer, FarmPaintOrder } from './farm-paint.worker.js';
import { FARM_PICTURE_WAIT_MS, FarmArrival, farmPaintHands, FarmPictures, type FarmPaintWorker } from './farm-pictures.js';

const SIDE = 64, DRY = SURVIVAL_BIOMES.indexOf('meadow'), WET = SURVIVAL_BIOMES.indexOf('water');
type Land = Parameters<FarmPictures['of']>[0];
const land = (more: Partial<Land> = {}): Land => ({ spaceId: 9, width: SIDE, height: SIDE, biomes: new Uint8Array(SIDE * SIDE).fill(DRY), dirtTerraces: new Uint8Array(SIDE * SIDE), elevations: new Int16Array(SIDE * SIDE), cliffFamilies: new Uint8Array(SIDE * SIDE), cliffFamilyIds: ['stone_1'], terrainTransitions: [], ...more });
const stair = (x: number, y: number): TerrainTransition => ({ contourLevel: 1, kind: 'stairs', direction: 'up', made: 'wood', lowerTileX: x, lowerTileY: y, upperTileX: x, upperTileY: y - 1 });
const PIECES = [{ layer: 'cap', level: 1, x: 0, y: 0, w: 1, h: 1, sheetX: 0, sheetY: 0 }];
class Hand implements FarmPaintWorker {
  onmessage: FarmPaintWorker['onmessage'] = null; onerror: FarmPaintWorker['onerror'] = null;
  readonly orders: FarmPaintOrder[] = [];
  postMessage(order: FarmPaintOrder): void { this.orders.push(order); }
  readonly terminate = vi.fn();
  jobs() { return this.orders.filter(order => order.kind === 'paint'); }
  /** Answers the last order. */
  paint(picture: 'made' | 'none' = 'made', job = this.jobs().at(-1)!.job): { close: ReturnType<typeof vi.fn> } {
    const image = { close: vi.fn() };
    this.onmessage!({ data: { job, picture: picture === 'none' ? null : { painter: 'ground', pieces: PIECES, sheets: [{ width: 32, height: 32, image: image as unknown as ImageBitmap }] } } satisfies FarmPaintAnswer });
    return image;
  }
}
const setup = () => { const hand = new Hand(), start = vi.fn(() => hand), clock = { now: 0 }; return { hand, start, clock, pictures: new FarmPictures(start, 1, () => clock.now) }; };
const name = (map: Land['terrainTransitions'] | undefined | ReadonlyMap<string, { readonly images: readonly { readonly hash: string }[] }>, place: string): string => (map as ReadonlyMap<string, { readonly images: readonly { readonly hash: string }[] }>).get(place)!.images[0]!.hash;
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); setGroundPictures(null); });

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

  it.each(['freshwater', 'oasis_water', 'waterfall'] as const)('has the painter of the sea paint %s too, with the bank beside it', biome => {
    setGroundPictures({ image: () => null });
    const { pictures } = setup(), biomes = new Uint8Array(SIDE * SIDE).fill(DRY);
    biomes[40 * SIDE + 16] = SURVIVAL_BIOMES.indexOf(biome);
    expect([...pictures.of(land({ biomes })).seaPictures!.keys()].sort()).toEqual(['0,2', '1,2']);
  });

  it('has sea and forest only where there may be some, and one roof for all squares of a forest', () => {
    setGroundPictures({ image: () => null });
    const { hand, pictures } = setup(), biomes = new Uint8Array(SIDE * SIDE).fill(DRY), at = (x: number, y: number) => y * SIDE + x;
    biomes[at(2, 40)] = WET;
    const { seaPictures, woodPictures } = pictures.of(land({ biomes, cellParts: new Map([[at(40, 24), [{ slot: 'forest', family: 'pine' }]], [at(60, 60), [{ slot: 'forest', family: 'under' }]]]) }));
    expect([...seaPictures!.keys()]).toEqual(['0,2']);
    // Crowns reach over the squares round their trunks, most of all to the north.
    expect([...woodPictures!.keys()].sort()).toEqual(['1,0', '1,1', '1,2', '2,0', '2,1', '2,2', '3,0', '3,1', '3,2']);
    const sheet = () => ({ width: 32, height: 32, image: { close: vi.fn() } as unknown as ImageBitmap }), roofs = [sheet(), sheet()];
    for (const [n, place] of ['1,1', '2,1'].entries()) {
      pictures.image(name(woodPictures, place));
      hand.onmessage!({ data: { job: hand.jobs().at(-1)!.job, picture: { painter: 'wood', pieces: PIECES, sheets: [sheet(), { roof: 'pine' }] }, roofs: [{ ...roofs[n]!, roof: 'pine' }] } });
    }
    const [one, two] = ['1,1', '2,1'].map(place => woodPictures!.get(place)!.images);
    expect([one!.length, one![0]!.hash === two![0]!.hash, one![1]!.hash === two![1]!.hash]).toEqual([2, false, true]);
    expect(pictures.image(one![1]!.hash)).toBe(roofs[0]!.image);
    expect([roofs[0]!.image.close, roofs[1]!.image.close].map(close => (close as ReturnType<typeof vi.fn>).mock.calls.length)).toEqual([0, 1]);
    expect(pictures.of(land())).not.toHaveProperty('woodPictures');
    expect(roofs[0]!.image.close).toHaveBeenCalledOnce();
  });

  it('paints everything again where the land looks different, and nothing where it only has other stairs', () => {
    const { hand, pictures } = setup(), look = new Map([[0, [{ slot: 'land' as const, family: 'snow' }]]]), before = pictures.of(land({ cellParts: look }));
    pictures.image(name(before.groundPictures, '3,3')); hand.paint();
    expect(pictures.of(land({ cellParts: look, terrainTransitions: [stair(5, 6)] })).groundPictures!.get('3,3')).toBe(before.groundPictures!.get('3,3'));
    expect(pictures.of(land({ cellParts: new Map() })).groundPictures!.get('3,3')).not.toBe(before.groundPictures!.get('3,3'));
  });

  it('goes on with tiles when no worker can be had', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pictures = new FarmPictures(() => { throw new Error('no worker'); }), { groundPictures } = pictures.of(land());
    pictures.image(name(groundPictures, '0,0'));
    expect(pictures.image(name(groundPictures, '0,0'))).toBeNull();
    expect(pictures.of(land())).toEqual({});
  });

  it('asks for a whole view: the ground nearest to the player first, walls last, several at a time', () => {
    const hands: Hand[] = [], pictures = new FarmPictures(() => { hands.push(new Hand()); return hands.at(-1)!; }, 2), high = new Int16Array(SIDE * SIDE);
    // The land in the south is so high that its ground is drawn in the view, though it lies beyond it.
    for (let x = 0; x < SIDE; x += 1) for (let y = 48; y < SIDE; y += 1) high[y * SIDE + x] = 10;
    pictures.of(land({ elevations: high }));
    const view = { minX: 16, maxX: 40, minY: 18, maxY: 44 }, order: string[] = [];
    expect(pictures.ready(view)).toBe(false);
    expect(hands).toHaveLength(2);
    for (let left = 40; left > 0 && !pictures.ready(view); left -= 1) for (const hand of hands) {
      const { layer, squareX, squareY, job } = hand.jobs().at(-1)!;
      if (order.includes(`${job}`)) continue;
      order.push(`${job}`, `${layer} ${squareX},${squareY}`); hand.paint('made', job);
    }
    const painted = order.filter((_, at) => at % 2 === 1);
    expect(pictures.ready(view)).toBe(true);
    expect(painted[0]).toBe('ground 1,1');
    expect([...painted].sort()).toEqual(['ground 1,1', 'ground 1,2', 'ground 1,3', 'ground 2,1', 'ground 2,2', 'ground 2,3', 'wall 1,1', 'wall 1,2', 'wall 2,1', 'wall 2,2']);
    expect(painted.findLastIndex(name => name.startsWith('ground'))).toBeLessThan(painted.findIndex(name => name.startsWith('wall')));
  });

  it('is ready when the painter fails, so nobody waits in the dark', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hand, pictures } = setup(), view = { minX: 0, maxX: 20, minY: 0, maxY: 20 };
    pictures.of(land());
    expect(pictures.ready(view)).toBe(false);
    hand.onerror!({ message: 'gone' });
    expect(pictures.ready(view)).toBe(true);
    expect(hand.terminate).toHaveBeenCalledOnce();
  });

  it('lets painters go that have nothing to do, and hires again', () => {
    vi.useFakeTimers();
    const { hand, start, pictures } = setup(), { groundPictures } = pictures.of(land());
    pictures.image(name(groundPictures, '0,0'));
    vi.advanceTimersByTime(60_000);
    expect(hand.terminate).not.toHaveBeenCalled();
    hand.paint();
    vi.advanceTimersByTime(60_000);
    expect(hand.terminate).toHaveBeenCalledOnce();
    pictures.image(name(groundPictures, '1,0'));
    expect(start).toHaveBeenCalledTimes(2);
    expect(hand.orders.map(({ kind }) => kind)).toEqual(['land', 'paint', 'land', 'paint']);
  });

  it('leaves one processor to the game', () => {
    expect([undefined, 1, 2, 3, 4, 16].map(farmPaintHands)).toEqual([1, 1, 1, 2, 3, 3]);
  });
});

describe('coming to a farm', () => {
  it('waits for the first view only, and once', () => {
    const arrival = new FarmArrival();
    expect(arrival.waits(null, null, 0)).toBe(false);
    // The land is still on its way: that wait is not counted.
    expect(arrival.waits(9, null, 10_000)).toBe(false);
    expect(arrival.waits(9, () => false, 20_000)).toBe(true);
    expect(arrival.waits(9, () => true, 21_000)).toBe(false);
    expect(arrival.waits(9, () => false, 21_100)).toBe(false);
    expect(arrival.waits(10, () => false, 30_000)).toBe(true);
    expect(arrival.waits(null, null, 31_000)).toBe(false);
    expect(arrival.waits(10, () => true, 32_000)).toBe(false);
  });
  it('ends after a while, whatever the painter does', () => {
    const arrival = new FarmArrival();
    expect(arrival.waits(9, () => false, 0)).toBe(true);
    expect(arrival.waits(9, () => false, FARM_PICTURE_WAIT_MS - 1)).toBe(true);
    expect(arrival.waits(9, () => false, FARM_PICTURE_WAIT_MS)).toBe(false);
    expect(arrival.waits(9, () => false, FARM_PICTURE_WAIT_MS + 1)).toBe(false);
  });
});
