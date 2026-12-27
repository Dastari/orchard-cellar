import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TerrainPicture, TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import { setGroundPictures } from './ground-pictures.js';
import { WorldItemIdentities, prepareWorldDepthItem } from './painter-depth.js';
import { pictureOutline } from './picture-outline.js';
import { openCoverRoundPlayer } from './player-cover.js';
import { compareWorldDepthItems, sortWorldDepthItems, type WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { terrainLaidMapY, terrainProjectedSortOffset } from './terrain-sampling.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';
import { enqueueWoodPictures, isWoodPicture, laidOnHills, type WoodView } from './wood-pictures.js';

const tree = (x: number, y: number, w: number, h: number, foot: number, more: Partial<TerrainPicturePiece> = {}): TerrainPicturePiece => ({ layer: 'stand', level: 0, x, y, w, h, sheetX: x, sheetY: y, foot, ...more });
const pictureOf = (pieces: readonly TerrainPicturePiece[], squareX = 0, squareY = 0, hash = 'own'): TerrainPicture =>
  ({ squareX, squareY, painter: 'wood', version: 6, key: 'k', density: 32, images: [{ hash, byteLength: 1, width: 512, height: 512 }], pieces });
const landOf = (...pictures: readonly TerrainPicture[]): TerrainArray => ({ spaceId: 1, seed: 1, version: 1, width: 32, height: 32, baseDatum: 0, elevations: new Int16Array(1024), dirtCliffRoles: new Uint8Array(1024),
  woodPictures: new Map(pictures.map(picture => [`${picture.squareX},${picture.squareY}`, picture])) }) as unknown as TerrainArray;

interface Drawn { readonly from: readonly number[]; readonly to: readonly number[] }
function viewOf(more: Partial<WoodView> = {}): { view: WoodView; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  const context = { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), drawImage: (_: unknown, ...n: number[]) => { drawn.push({ from: n.slice(0, 4), to: n.slice(4) }); } } as unknown as CanvasRenderingContext2D;
  return { drawn, view: { context, cameraX: 0, cameraY: 0, scale: 1, visible: { left: 0, top: 0, right: 256, bottom: 256 }, ...more } };
}
const here = { width: 512, height: 512 } as unknown as CanvasImageSource;
/** A canvas that takes everything and shows nothing. Nobody may read from it. */
const canvas = (): HTMLCanvasElement => { const own = { width: 0, height: 0, getContext: () => ({ canvas: own, drawImage: () => undefined }) }; return own as unknown as HTMLCanvasElement; };
const document_ = globalThis.document;
beforeEach(() => { globalThis.document = { createElement: canvas } as unknown as Document; });
afterEach(() => { setGroundPictures(null); globalThis.document = document_; });

describe('painted forest in the painter order', () => {
  it('draws people before and behind the trees by their feet, and the shade below both', () => {
    setGroundPictures({ image: () => here });
    const items: WorldDepthItem[] = [], names: string[] = [], { view } = viewOf();
    expect(enqueueWoodPictures(items, landOf(pictureOf([tree(2, 1, 3, 4, 160), tree(3, 4, 3, 4, 256), tree(6, 4, 2, 4, 256), { ...tree(2, 4, 4, 2, 0), layer: 'foot', level: 1 }])), view)).toBe(3);
    for (const [name, footY] of [['far', 60], ['between', 100], ['near', 140]] as const) items.push({ footY, tie: name, elevationLayer: 0, depthPhase: 'entity', draw: () => undefined });
    for (const { tie, footY } of sortWorldDepthItems(items)) names.push(`${String(tie).replace(/^0-wood:0:0:/, '')}@${footY}`);
    // A line of trees with one foot is one item; 256 picture pixels are 128 in the world.
    expect(names).toEqual(['1:foot@0', 'far@60', '0:160@80', 'between@100', '0:256@128', 'near@140']);
  });

  it('cuts both density and place from the picture and leaves out what is not in view', () => {
    setGroundPictures({ image: () => here });
    const items: WorldDepthItem[] = [], { view, drawn } = viewOf({ scale: 2, cameraX: 16, cameraY: 0, visible: { left: 16, top: 0, right: 144, bottom: 128 } });
    enqueueWoodPictures(items, landOf(pictureOf([tree(2, 1, 3, 4, 160, { sheetX: 5, sheetY: 7 }), tree(12, 1, 2, 4, 160)])), view);
    for (const item of items) item.draw();
    expect(drawn).toEqual([{ from: [80, 112, 48, 64], to: [32, 32, 96, 128] }]);
  });

  /** A hill of height 2 on the map rows 4 to 15. */
  const hill = (...pictures: readonly TerrainPicture[]): TerrainArray => { const land = landOf(...pictures); (land.elevations as Int16Array).fill(2, 4 * 32, 16 * 32); return land; };
  /** The shade is drawn on the rows 3 to 10 of the screen, so it lies on the rows 5 to 12 of the map. */
  const shade: TerrainPicturePiece = { ...tree(2, 3, 4, 8, 0), layer: 'foot', level: 3 };

  /** The tiles of the screen a piece of shade covers. */
  const tilesOf = (item: WorldDepthItem): readonly (readonly [number, number])[] => (laidOnHills.get(item)?.parts ?? []).flatMap(({ left, top, width, height }) => Array.from({ length: width * height / 256 }, (_, at) => [left / 16 + at % (width / 16), top / 16 + Math.floor(at / (width / 16))] as const));

  it('lays the shade of high ground over that ground, and gives trees the light of their height', () => {
    setGroundPictures({ image: () => here });
    const items: WorldDepthItem[] = [], lit: number[] = [], land = hill(pictureOf([shade, tree(2, 1, 3, 4, 160, { level: 2 })])), { view } = viewOf({ light: { ground: (level, draw) => { lit.push(level); draw(); }, at: () => undefined } });
    registerWebGLWorldBackend(view.context, {} as WebGLWorldPassBackend);
    const trees = enqueueWoodPictures(items, land, view);
    // The ground as the terrain renderer lays it, tile by tile.
    for (let y = 5; y <= 12; y += 1) for (let x = 2; x < 6; x += 1) items.push({ footY: (y - 1) * 16, mapY: terrainLaidMapY(land, x, y, 2), depthOffset: terrainProjectedSortOffset(2), elevationLayer: 2, depthPhase: 'surface', tie: `ground:${x}:${y}`, draw: () => undefined });
    const order = sortWorldDepthItems([...items]), covered: string[] = [];
    for (const [at, item] of order.entries()) for (const [x, y] of tilesOf(item)) {
      covered.push(`${x}:${y}`);
      expect(at).toBeGreaterThan(order.findIndex(({ tie }) => tie === `ground:${x}:${y + 2}`));
    }
    // Every tile of it once.
    expect(covered.sort()).toEqual(Array.from({ length: 32 }, (_, tile) => `${2 + tile % 4}:${3 + (tile >> 2)}`).sort());
    for (const item of items) item.draw();
    unregisterWebGLWorldBackend(view.context);
    expect(lit).toEqual(Array.from({ length: trees }, () => 2));
  });

  it('keeps the shade of a hill below everybody who stands in it, from the first row to the last', () => {
    setGroundPictures({ image: () => here });
    const land = hill(pictureOf([shade]));
    for (let row = 5; row <= 12; row += 1) {
      const items: WorldDepthItem[] = [], { view } = viewOf();
      enqueueWoodPictures(items, land, view);
      // Drawn two rows further north than they stand, with the feet at the back edge of the tile.
      items.push({ footY: (row - 2) * 16 + 1, tie: 'somebody', elevationLayer: 2, depthPhase: 'entity', draw: () => undefined });
      const order = sortWorldDepthItems(items), at = order.findIndex(({ tie }) => tie === 'somebody'), own = order.findIndex(item => tilesOf(item).some(([, y]) => y === row - 2));
      expect(own).toBeGreaterThanOrEqual(0); expect(own).toBeLessThan(at);
    }
  });

  it('shows nothing while a picture is on its way or cannot be had, and asks one square further than the view', () => {
    let answer: CanvasImageSource | 'pending' | null = 'pending';
    const asked: string[] = [], { view } = viewOf({ visible: { left: 0, top: 0, right: 200, bottom: 200 } });
    const land = landOf(pictureOf([tree(2, 1, 3, 4, 160)]), pictureOf([tree(2, 1, 3, 4, 160)], 1, 0, 'next'), pictureOf([tree(2, 1, 3, 4, 160)], 2, 0, 'far'));
    const count = (): number => enqueueWoodPictures([], land, view);
    expect(count()).toBe(0);
    setGroundPictures({ image: hash => { asked.push(hash); return answer; } });
    expect(count()).toBe(0); expect(asked).toEqual(['own', 'next']);
    answer = null; expect(count()).toBe(0);
    answer = here; expect(count()).toBe(1);
    setGroundPictures(null); expect(count()).toBe(0);
  });

  it('opens a crown over the player where it covers them, with every other crown over the same place', () => {
    // The left half of the first crown is clear.
    const outline = pictureOutline(Uint8Array.from({ length: 512 * 512 * 4 }, (_, at) => ((at >> 2) % 512 < 96 && at >> 2 < 512 * 160 ? 0 : 255)), 512, 512, 32);
    const near = tree(2, 1, 4, 4, 256), closed = tree(2, 1, 4, 4, 288, { sheetY: 6 });
    const told = (...pieces: readonly TerrainPicturePiece[]): TerrainPicture => { const own = pictureOf(pieces); return { ...own, images: own.images.map(one => ({ ...one, hash: 'told', outline })) }; };
    setGroundPictures({ image: () => here });
    const at = (x: number, picture: TerrainPicture): { tests: number; opened: number } => {
      const items: WorldDepthItem[] = [], identities = new WorldItemIdentities(), { view } = viewOf();
      enqueueWoodPictures(items, landOf(picture), view);
      items.push({ footY: 70, tie: 'player:me', elevationLayer: 0, depthPhase: 'entity', place: { x, projection: 0 }, draw: () => undefined });
      for (const item of items) prepareWorldDepthItem(item, identities);
      identities.prepareOrder(); items.sort(compareWorldDepthItems);
      globalThis.Path2D ??= class { ellipse(): void { /* only counted */ } rect(): void { /* only counted */ } } as unknown as typeof Path2D;
      return openCoverRoundPlayer(items, { context: view.context, cameraX: 0, cameraY: 0, scale: 1, now: 0, localTie: 'player:me' });
    };
    expect(at(64, told(near, closed))).toEqual({ tests: 2, opened: 2 });
    expect(at(200, told(near, closed))).toEqual({ tests: 0, opened: 0 });
    // Below the clear half nothing opens; a crown further in front covers that place as well.
    expect(at(40, told(near))).toEqual({ tests: 1, opened: 0 }); expect(at(64, told(near))).toEqual({ tests: 1, opened: 1 });
    expect(at(40, told(near, closed))).toEqual({ tests: 2, opened: 2 });
    // A picture without an outline covers everything.
    expect(at(40, pictureOf([near]))).toEqual({ tests: 1, opened: 1 });
  });

  it('sends only nearby trees through the cutaway, never the hidden forest path underneath', () => {
    globalThis.Path2D ??= class { ellipse(): void { /* only counted */ } rect(): void { /* only counted */ } } as unknown as typeof Path2D;
    setGroundPictures({ image: () => here });
    let clipped = false; const drawn: { clipped: boolean; left: number; area: number }[] = [];
    const context = { globalAlpha: 1, canvas: { width: 256, height: 256 }, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), save: () => undefined, clip: () => { clipped = true; }, restore: () => { clipped = false; },
      drawImage: (_: unknown, ...n: number[]) => { drawn.push({ clipped, left: n[4]!, area: n[6]! * n[7]! }); } } as unknown as CanvasRenderingContext2D;
    const items: WorldDepthItem[] = [], identities = new WorldItemIdentities(), { view } = viewOf({ context });
    // One line of trees: one over the player, one far to the right.
    const floor = tree(2, 1, 4, 4, 0, { layer: 'trail', sheetX: 10 });
    enqueueWoodPictures(items, landOf(pictureOf([tree(2, 1, 4, 4, 256), tree(12, 1, 4, 4, 256), floor])), view);
    items.push({ footY: 70, tie: 'player:me', elevationLayer: 0, depthPhase: 'entity', place: { x: 64, projection: 0 }, draw: () => undefined });
    for (const item of items) prepareWorldDepthItem(item, identities);
    identities.prepareOrder(); items.sort(compareWorldDepthItems);
    expect(openCoverRoundPlayer(items, { context, cameraX: 0, cameraY: 0, scale: 1, now: 0, localTie: 'player:me' }).opened).toBe(1);
    for (const item of items) item.draw();
    // The far tree goes whole and past the mask. Of the near one the mask gets a part, once for each of its three steps, and the rest goes past it.
    expect(drawn.filter(({ left }) => left >= 192)).toEqual([{ clipped: false, left: 192, area: 64 * 64 }]);
    const masked = drawn.filter(one => one.clipped), rest = drawn.filter(one => !one.clipped && one.left < 192);
    expect(masked).toHaveLength(3); expect(new Set(masked.map(({ area }) => area)).size).toBe(1);
    expect(masked[0]!.area + rest.reduce((sum, { area }) => sum + area, 0)).toBe(64 * 64);
  });

  it('draws on a Canvas from one copy in the light of the hour, and lays the light of a lamp over the part it reaches', () => {
    const made: { width: number; height: number; grid?: Uint8ClampedArray }[] = [];
    globalThis.document = { createElement: () => { const own: (typeof made)[number] & { getContext?: unknown } = { width: 0, height: 0 }; made.push(own);
      own.getContext = () => new Proxy({ canvas: own, putImageData: ({ data }: ImageData) => { own.grid = data; } }, { get: (target, key) => (target as Record<PropertyKey, unknown>)[key] ?? (() => undefined), set: () => true }); return own; } } as unknown as Document;
    globalThis.ImageData ??= class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} } as unknown as typeof ImageData;
    setGroundPictures({ image: () => here });
    const land = landOf(pictureOf([tree(0, 0, 16, 1, 160), tree(0, 12, 16, 1, 480)], 0, 0, 'lamp')), night = { r: 80, g: 90, b: 200 };
    const drawn: { mode: string; to: readonly number[] }[] = [];
    // A lamp shines round 40,20 as far as 48 pixels.
    const frame = (hour: { r: number; g: number; b: number }): void => {
      drawn.length = 0;
      const context = { globalAlpha: 1, globalCompositeOperation: 'source-over', getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
        drawImage: (_: unknown, ...n: number[]) => { drawn.push({ mode: context.globalCompositeOperation, to: n.slice(4) }); } };
      const { view } = viewOf({ context: context as unknown as CanvasRenderingContext2D, light: { ground: () => { throw new Error('too dear on a Canvas'); },
        at: (x, y) => { const near = Math.max(0, 1 - Math.hypot(x - 40, y - 20) / 48); return { r: Math.min(255, hour.r + 160 * near), g: Math.min(255, hour.g + 80 * near), b: hour.b }; } } });
      const items: WorldDepthItem[] = []; enqueueWoodPictures(items, land, view); for (const item of items) item.draw();
      expect(context.globalCompositeOperation).toBe('source-over');
    };
    frame(night);
    // Whole pieces, and light over the near one only, no wider than the lamp needs.
    expect(drawn.map(({ mode, to }) => [mode, to[1]])).toEqual([['source-over', 0], ['lighter', 0], ['source-over', 192]]);
    expect(drawn[0]!.to).toEqual([0, 0, 256, 16]);
    expect(drawn[1]!.to[0]).toBe(0); expect(drawn[1]!.to[2]).toBeLessThan(200);
    const light = made.find(({ grid }) => grid !== undefined)!.grid!;
    // Red is what the lamp adds most of; blue it does not add at all.
    const sum = (channel: number): number => light.reduce((total, value, at) => (at % 4 === channel ? total + value : total), 0);
    expect(sum(0)).toBeGreaterThan(sum(1)); expect(sum(1)).toBeGreaterThan(0); expect(sum(2)).toBe(0);
    // The copy in the light of the hour stays until that light has changed visibly.
    const before = made.length; frame(night); frame({ ...night, r: 82 }); expect(made.length).toBe(before);
    frame({ ...night, r: 120 }); expect(made.length).toBe(before + 1);
  });

  it('never shows two far lights side by side, however many pictures wait for theirs', () => {
    let made = 0;
    globalThis.document = { createElement: () => { made += 1; const own = { width: 0, height: 0, getContext: (): unknown => new Proxy({ canvas: own }, { get: (target, key) => (target as Record<PropertyKey, unknown>)[key] ?? (() => undefined), set: () => true }) }; return own; } } as unknown as Document;
    setGroundPictures({ image: () => here });
    const lands = ['one', 'two', 'three', 'four', 'five'].map(name => landOf(pictureOf([tree(0, 0, 16, 1, 160)], 0, 0, `leap-${name}`)));
    const frame = (red: number): number => { const before = made; const { view } = viewOf({ light: { ground: () => undefined, at: () => ({ r: red, g: red, b: 200 }) } });
      for (const land of lands) { const items: WorldDepthItem[] = []; enqueueWoodPictures(items, land, view); for (const item of items) item.draw(); } return made - before; };
    expect(frame(200)).toBeGreaterThanOrEqual(5);
    expect(frame(100)).toBeGreaterThanOrEqual(5);
    expect(frame(100)).toBe(0);
  });

  it('knows its own pictures', () => { expect([{ painter: 'wood' }, { painter: 'wall' }].map(isWoodPicture)).toEqual([true, false]); });
});
