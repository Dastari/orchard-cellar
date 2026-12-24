import { afterEach, describe, expect, it } from 'vitest';
import { SURVIVAL_BIOMES, type SurvivalBiome } from '@orchard/sim';
import type { TerrainPicture } from '@orchard/sim/terrain-pictures';
import { seaPictureAt, setGroundPictures, setSeaPictures, groundPicturesVersion } from './ground-pictures.js';
import { SEA_FAR, seaField } from './sea-field.js';
import { SeaWash, WASH_FRAMES, washAt } from './sea-wash.js';
import { SeaWaves, crestAt, crestPose, seaStrength } from './sea-waves.js';
import type { TerrainArray } from './terrain-array.js';

const picture: TerrainPicture = { squareX: 0, squareY: 0, painter: 'sea', version: 1, key: 'k', density: 32, images: [{ hash: 'sea', byteLength: 1, width: 512, height: 512 }, { hash: 'way', byteLength: 1, width: 512, height: 32 }], pieces: [
  { layer: 'sea', level: 0, x: 4, y: 0, w: 12, h: 16, sheetX: 0, sheetY: 0 }, { layer: 'shore', level: 0, x: 4, y: 3, w: 2, h: 1, sheetX: 0, sheetY: 0, image: 1 }] };
/** Meadow west of tile 4, and sea. */
function coast(change: Partial<TerrainArray> = {}, own: (x: number, y: number) => SurvivalBiome = x => x < 4 ? 'meadow' : 'water'): TerrainArray {
  const biomes = Uint8Array.from({ length: 48 * 48 }, (_, i) => SURVIVAL_BIOMES.indexOf(own(i % 48, Math.floor(i / 48))));
  return { spaceId: 1, version: 0, width: 48, height: 48, biomes, seaPictures: new Map([['0,0', picture]]), ...change } as unknown as TerrainArray;
}
const sheet = {} as CanvasImageSource;
afterEach(() => { setGroundPictures(null); setSeaPictures(true); });

describe('painted sea of a square', () => {
  it('has a switch of its own, back to the old water', () => {
    const terrain = coast(), seen = groundPicturesVersion();
    expect(seaPictureAt(terrain, 0, 0)).toBeNull();
    setGroundPictures({ image: () => sheet });
    const square = seaPictureAt(terrain, 0, 0);
    // The way to the shore is for the wash, and never drawn itself.
    expect(square !== null && square !== 'pending' && [square.has(4, 3), square.has(3, 3)]).toEqual([true, false]);
    setSeaPictures(false);
    expect([seaPictureAt(terrain, 0, 0), groundPicturesVersion()]).toEqual([null, seen + 2]);
  });
});

describe('land round the sea', () => {
  it('is measured, and shelters the side away from the wind', () => {
    const east = seaField(coast(), 0, 0, 1, 0), west = seaField(coast(), 0, 0, -1, 0);
    expect([east.depth(2, 8), east.depth(4, 8), east.depth(8, 8), east.depth(15, 8)]).toEqual([0, .5, 4.5, SEA_FAR]);
    expect(east.shelter(5, 8)).toBeGreaterThan(.9);
    expect(east.shelter(14, 8)).toBeLessThan(east.shelter(8, 8));
    expect(west.shelter(5, 8)).toBe(0);
    // A coast in the next square counts too.
    expect(seaField(coast(), 1, 0, 1, 0).shelter(0, 8)).toBeGreaterThan(0);
  });
});

describe('crests', () => {
  const count = (strength: number, wind: 1 | -1 = -1, own?: (x: number, y: number) => SurvivalBiome): number => {
    const terrain = coast({}, own), field = seaField(terrain, 0, 0, wind, 0);
    let found = 0;
    for (let turn = 0; turn < 20; turn += .1) for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) if (crestAt(field, 0, 0, x, y, turn, strength) !== null) found += 1;
    return found;
  };
  it('rise with the wind, less behind land, and never on it', () => {
    expect(count(.9)).toBeGreaterThan(count(seaStrength(.1)) * 1.3);
    expect(count(.9, 1)).toBeLessThan(count(.9, -1) * .8);
    expect(count(1, 1, () => 'meadow')).toBe(0);
    const field = seaField(coast(), 0, 0, -1, 0);
    for (let turn = 0; turn < 30; turn += .25) for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) { const crest = crestAt(field, 0, 0, x, y, turn, 1); if (crest !== null) expect(crest.x).toBeGreaterThan(5.5); }
  });

  it('are the same for everybody at the same moment, and rise elsewhere the next time', () => {
    const field = seaField(coast({}, () => 'water'), 0, 0, 1, 0), places = new Set<string>();
    for (let turn = 0; turn < 60; turn += .5) { const crest = crestAt(field, 0, 0, 3, 3, turn, 1); expect(crest).toEqual(crestAt(field, 0, 0, 3, 3, turn, 1)); if (crest !== null) places.add(`${crest.x}`); }
    expect(places.size).toBeGreaterThan(5);
  });

  it('are white on top only when the wind is strong enough', () => {
    const white = (cap: boolean): number => { const { data } = crestPose(0, 1, 4, cap, 5); let n = 0; for (let at = 0; at < data.length; at += 4) if (data[at + 3]! > 200) n += 1; return n; };
    expect([white(false), white(true) > 20]).toEqual([0, true]);
  });

  it('are not there on a map without a painted sea', () => {
    const waves = new SeaWaves(() => { throw new Error('no canvas needed'); });
    expect(waves.draw({} as CanvasRenderingContext2D, coast({ seaPictures: undefined }), 0, 0, 2, 400, 300, 0, { x: 1, y: 0, strength: 1 })).toBe(0);
  });
});

describe('wash', () => {
  it('runs up sand in lines and breathes along rock', () => {
    const line = (sandy: boolean, phase: number): number[] => Array.from({ length: 32 }, (_, way) => way + 1).filter(way => washAt(sandy, way, phase, 1, 1, .5, .9, 1) !== 0);
    const furthest = (phase: number): number => Math.max(...line(true, phase));
    expect(furthest(.4)).toBeGreaterThan(furthest(.45));
    expect(Math.max(...line(false, .3))).toBeLessThan(13);
    expect(washAt(true, 30, .1, 0, 0, 0, 0, 1)).toBe(0);
  });

  /** Canvases that remember what was drawn on them; only sizes and calls matter here. */
  function room() {
    let clock = 0;
    const made: { width: number; height: number; draws: unknown[][] }[] = [], canvas = (): HTMLCanvasElement => {
      const own = { width: 0, height: 0, draws: [] as unknown[][] };
      made.push(own);
      const context = { drawImage: (...args: unknown[]) => { own.draws.push(args); }, save: () => undefined, restore: () => undefined, setTransform: () => undefined, putImageData: () => undefined,
        getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4).map((_, at) => at % 4 === 0 ? 64 + 1 + Math.floor(at / 4) % 32 : 0) }) };
      return Object.assign(own, { getContext: () => context }) as unknown as HTMLCanvasElement;
    };
    const ground = canvas(); ground.width = ground.height = 512;
    return { wash: new SeaWash(canvas, () => clock, Infinity), ground, drawn: made[0]!.draws, pass: (ms: number) => { clock += ms; } };
  }
  const wind = { x: 1, y: 0, strength: .2 };

  it('paints one moment after the other into the baked ground, and gives everything back out of sight', () => {
    setGroundPictures({ image: () => sheet });
    globalThis.ImageData ??= class { data: Uint8ClampedArray; constructor(readonly width: number, readonly height: number) { this.data = new Uint8ClampedArray(width * height * 4); } } as never;
    const { wash, ground, drawn, pass } = room(), terrain = coast(), seen = [{ squareX: 0, squareY: 0, canvas: ground }];
    wash.frame(terrain, seen, 0, wind);
    expect([wash.busy, wash.bytes]).toEqual([false, 512 * 32 * (WASH_FRAMES + 1) * 4]);
    expect(drawn).toEqual([]);
    wash.frame(terrain, seen, 0, wind); wash.frame(terrain, seen, 100, wind);
    // Two tiles side by side are one copy, and the same moment is painted once.
    expect(drawn.map(args => args.slice(1))).toEqual([[0, 32, 64, 32, 128, 96, 64, 32]]);
    wash.frame(terrain, seen, 400, wind);
    expect(drawn.at(-1)!.slice(1)).toEqual([0, 64, 64, 32, 128, 96, 64, 32]);
    pass(4_000); wash.frame(terrain, [], 500, wind);
    // The ground is left without foam.
    expect([drawn.at(-1)!.slice(1), wash.bytes]).toEqual([[0, 0, 64, 32, 128, 96, 64, 32], 0]);
  });

  it('leaves quays alone', () => {
    setGroundPictures({ image: () => sheet });
    const { wash, ground } = room();
    wash.frame(coast({}, x => x < 4 ? 'meadow' : x < 7 ? 'paving' : 'water'), [{ squareX: 0, squareY: 0, canvas: ground }], 0, wind);
    expect(wash.bytes).toBe(0);
  });
});
