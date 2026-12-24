import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { SLOOP_ART, shipLayers } from './ship-art.js';
import { BoatTracks, ShipWater, bowCrest, hullPicture, placeBack, wakePiece, type BoatOnWater, type Hull, type Picture } from './ship-water.js';

const hull: Hull = { footprints: SLOOP_ART.headings.map(({ footprint }) => footprint), speed: 180 }, FRAME = 16;
const boat = (x: number, y: number, more: Partial<BoatOnWater> = {}): BoatOnWater => ({ id: 'a', x, y, heading: 4, sails: 2, hull, ...more });
const count = ({ data }: Picture, is: (r: number, g: number, b: number, a: number) => boolean): number => { let sum = 0; for (let at = 0; at < data.length; at += 4) if (is(data[at]!, data[at + 1]!, data[at + 2]!, data[at + 3]!)) sum += 1; return sum; };
const white = (r: number, g: number, _: number, a: number): boolean => r > 225 && g > 225 && a > 200, dark = (r: number, _: number, b: number, a: number): boolean => a > 60 && r < 40 && b < 110;
const picture = (heading: number, sails: number, go: number, frame = 0): Picture => hullPicture(hull.footprints[heading]!, heading, sails, go, frame);

describe('the water at a hull', () => {
  it.each(hull.footprints.map((_, heading) => heading))('heading %i: foam only under way, more of it when faster, and shade in any case', heading => {
    const [still, slow, fast] = [0, .5, 1].map(go => picture(heading, 0, go)) as [Picture, Picture, Picture];
    expect(count(still, white)).toBe(0);
    expect(count(slow, white)).toBeGreaterThan(150);
    expect(count(fast, white)).toBeGreaterThan(count(slow, white));
    expect(count(still, dark)).toBeGreaterThan(200);
  });
  it('is the same every time, moves from frame to frame, and has a longer shade under sail', () => {
    expect(picture(5, 2, 1).data).toEqual(picture(5, 2, 1).data);
    expect(picture(5, 2, 1, 1).data).not.toEqual(picture(5, 2, 1, 0).data);
    expect(count(picture(5, 2, 0), dark)).toBeGreaterThan(count(picture(5, 0, 0), dark));
  });
});

describe('wake and crests', () => {
  it('loses its white with age and never reaches past its width', () => {
    const whites = [0, 2, 4, 7].map(stage => count(wakePiece(8, 24, 1, stage), white));
    expect(whites[0]).toBeGreaterThan(whites[2]!);
    expect(whites[3]).toBe(0);
    const { data, width, left } = wakePiece(8, 24, 1, 7);
    // Heading east of 32: the piece may only be as high as the wake is wide.
    for (let at = 0; at < data.length; at += 4) if (data[at + 3]! > 0) expect(Math.abs(Math.floor(at / 4 / width) + left)).toBeLessThanOrEqual(24);
  });
  it('runs off to both sides, fainter further out', () => {
    expect(bowCrest(8, 1, 0).data).not.toEqual(bowCrest(8, -1, 0).data);
    const strength = (fade: number): number => { const { data } = bowCrest(8, 1, fade); let most = 0; for (let at = 3; at < data.length; at += 4) most = Math.max(most, data[at]!); return most; };
    expect(strength(0)).toBeGreaterThan(strength(3));
  });
});

describe('where a boat has been', () => {
  const sail = (tracks: BoatTracks, steps: number, to: (step: number) => readonly [number, number], from = 0): number => { for (let step = 0; step < steps; step += 1) tracks.note(boat(...to(step)), from + step * FRAME); return from + (steps - 1) * FRAME; };
  it('knows its speed, and that it lies still again', () => {
    const tracks = new BoatTracks(), now = sail(tracks, 60, step => [step * 2.88, 0]);
    expect([...tracks.all(now)][0]!.go).toBeCloseTo(1, 1);
    for (let step = 1; step < 31; step += 1) tracks.note(boat(59 * 2.88, 0), now + step * FRAME);
    expect([...tracks.all(now + 30 * FRAME)][0]!.go).toBe(0);
  });
  it('bends with the turn', () => {
    const tracks = new BoatTracks(), now = sail(tracks, 80, step => step < 40 ? [step * 2.88, 0] : [40 * 2.88, (step - 40) * 2.3]), { steps } = [...tracks.all(now)][0]!, way = steps.at(-1)!.way;
    expect(placeBack(steps, way - 20)).toMatchObject({ x: 40 * 2.88, heading: 16 });
    expect(placeBack(steps, 20)).toMatchObject({ y: 0, heading: 8 });
    expect(placeBack(steps, way + 1)).toBeNull();
  });
  it('leaves no line when it is set down elsewhere, and is forgotten when it is gone', () => {
    const tracks = new BoatTracks(), now = sail(tracks, 60, step => [step * 2.88, 0]);
    tracks.note(boat(900, 900), now + FRAME);
    expect([...tracks.all(now + FRAME)][0]!.steps).toHaveLength(1);
    expect([...tracks.all(now + 5_000)]).toEqual([]);
    expect(tracks.size).toBe(0);
  });
});

describe('drawing it', () => {
  const canvas = (): HTMLCanvasElement => createCanvas(1, 1) as unknown as HTMLCanvasElement;
  const voyage = (isWater: (x: number, y: number) => boolean, still = false) => {
    const water = new ShipWater(canvas), surface = createCanvas(800, 400), context = surface.getContext('2d');
    let drawn = 0;
    for (let step = 0; step < 90; step += 1) { const now = step * FRAME; context.clearRect(0, 0, 800, 400); water.note(boat(40 + step * 2.88, 100), now); drawn = water.draw(context as unknown as CanvasRenderingContext2D, 0, 0, 2, 400, 200, now, isWater, still); }
    const { data } = context.getImageData(0, 0, 800, 400), painted = (left: number, right: number): number => { let sum = 0; for (let y = 0; y < 400; y += 1) for (let x = left; x < right; x += 1) if (data[(y * 800 + x) * 4 + 3]! > 0) sum += 1; return sum; };
    return { water, drawn, painted };
  };
  it('has a wake behind the ship and nothing ahead of it, in few pictures', () => {
    const { water, drawn, painted } = voyage(() => true);
    expect(painted(300, 480)).toBeGreaterThan(1_000);
    expect(painted(760, 800)).toBe(0);
    expect(drawn).toBeGreaterThan(15);
    expect(drawn).toBeLessThan(50);
    expect(water.bytes).toBeLessThan(6 * 1024 * 1024);
  });
  // The slower, the less white water, but never none: it came and went below half speed.
  it.each([[1, 200], [.8, 200], [.6, 150], [.5, 120], [.4, 90], [.3, 50], [.2, 8]])('keeps white water behind the stern all the time at %f of full speed', (speed, least) => {
    const water = new ShipWater(canvas), surface = createCanvas(1200, 400), context = surface.getContext('2d'), step = hull.speed * FRAME / 1_000 * speed, stern = Math.min(...hull.footprints[4]!.map(([x]) => x));
    // Far enough for the whole wake, then a second of pictures.
    const first = Math.ceil(120 / step), frames = first + 62, bare: number[] = [];
    for (let at = 0; at < frames; at += 1) {
      const now = at * FRAME, x = 60 + at * step;
      context.clearRect(0, 0, 1200, 400); water.note(boat(x, 100), now); water.draw(context as unknown as CanvasRenderingContext2D, 0, 0, 2, 600, 200, now, () => true);
      if (at < first) continue;
      const { data } = context.getImageData(Math.round((x + stern - 14) * 2), 160, 24, 80);
      let foam = 0;
      for (let pixel = 0; pixel < data.length; pixel += 4) if (white(data[pixel]!, data[pixel + 1]!, data[pixel + 2]!, data[pixel + 3]! + 60)) foam += 1;
      if (foam < least) bare.push(at);
    }
    expect(bare).toEqual([]);
  });
  it('lets the wake of a boat that stops grow old', () => {
    const water = new ShipWater(canvas), surface = createCanvas(800, 400), context = surface.getContext('2d'), behind = (now: number): number => {
      context.clearRect(0, 0, 800, 400); water.draw(context as unknown as CanvasRenderingContext2D, 0, 0, 2, 400, 200, now, () => true);
      const { data } = context.getImageData(0, 0, 330, 400); let sum = 0; for (let pixel = 3; pixel < data.length; pixel += 4) if (data[pixel]! > 0) sum += 1; return sum;
    };
    let now = 0;
    for (let step = 0; step < 60; step += 1) { now = step * FRAME; water.note(boat(40 + step * 2.88, 100), now); water.draw(context as unknown as CanvasRenderingContext2D, 0, 0, 2, 400, 200, now, () => true); }
    expect(behind(now)).toBeGreaterThan(300);
    for (let step = 1; step < 110; step += 1) water.note(boat(40 + 59 * 2.88, 100), now + step * FRAME);
    expect(behind(now + 109 * FRAME)).toBe(0);
  });
  it('stays off quays and land', () => {
    const { painted } = voyage(tileX => tileX < 18);
    expect(painted(18 * 32, 800)).toBe(0);
    expect(painted(400, 18 * 32)).toBeGreaterThan(500);
  });
  it('takes the place of the water in the sheets', () => {
    const pose = { heading: 4, sails: 2, side: 'port', anchor: 'up', moving: true, loaded: false, seconds: 0 } as const;
    expect(shipLayers(SLOOP_ART, pose)).toHaveLength(shipLayers(SLOOP_ART, pose, false).length + 1);
  });
});
