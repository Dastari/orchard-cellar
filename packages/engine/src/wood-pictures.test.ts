import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TerrainPicture, TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import { setGroundPictures } from './ground-pictures.js';
import { WorldItemIdentities, prepareWorldDepthItem } from './painter-depth.js';
import { pictureOutline } from './picture-outline.js';
import { openCoverRoundPlayer } from './player-cover.js';
import { compareWorldDepthItems, sortWorldDepthItems, type WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';
import { enqueueWoodPictures, isWoodPicture, type WoodView } from './wood-pictures.js';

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

  it('lays the shade of high ground over that ground, and gives trees the light of their height', () => {
    setGroundPictures({ image: () => here });
    const items: WorldDepthItem[] = [], lit: number[] = [], { view } = viewOf({ light: { ground: (level, draw) => { lit.push(level); draw(); }, at: () => undefined } });
    registerWebGLWorldBackend(view.context, {} as WebGLWorldPassBackend);
    enqueueWoodPictures(items, landOf(pictureOf([{ ...tree(2, 4, 4, 2, 0), layer: 'foot', level: 3 }, tree(2, 1, 3, 4, 160, { level: 2 })])), view);
    items.push({ footY: 96, elevationLayer: 2, depthPhase: 'surface', tie: 'ground of the hill', draw: () => undefined });
    const order = sortWorldDepthItems(items);
    expect(order.map(({ elevationLayer, depthPhase }) => [elevationLayer, depthPhase])).toEqual([[2, 'surface'], [2, 'surface'], [2, 'entity']]);
    expect(order[0]!.tie).toBe('ground of the hill');
    for (const item of order) item.draw();
    unregisterWebGLWorldBackend(view.context);
    expect(lit).toEqual([2, 2]);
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

  it('sends only the trees round the player through the mask of the opening', () => {
    globalThis.Path2D ??= class { ellipse(): void { /* only counted */ } rect(): void { /* only counted */ } } as unknown as typeof Path2D;
    setGroundPictures({ image: () => here });
    let clipped = false; const drawn: { clipped: boolean; left: number }[] = [];
    const context = { globalAlpha: 1, canvas: { width: 256, height: 256 }, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }), save: () => undefined, clip: () => { clipped = true; }, restore: () => { clipped = false; },
      drawImage: (_: unknown, ...n: number[]) => { drawn.push({ clipped, left: n[4]! }); } } as unknown as CanvasRenderingContext2D;
    const items: WorldDepthItem[] = [], identities = new WorldItemIdentities(), { view } = viewOf({ context });
    // One line of trees: one over the player, one far to the right.
    enqueueWoodPictures(items, landOf(pictureOf([tree(2, 1, 4, 4, 256), tree(12, 1, 4, 4, 256)])), view);
    items.push({ footY: 70, tie: 'player:me', elevationLayer: 0, depthPhase: 'entity', place: { x: 64, projection: 0 }, draw: () => undefined });
    for (const item of items) prepareWorldDepthItem(item, identities);
    identities.prepareOrder(); items.sort(compareWorldDepthItems);
    expect(openCoverRoundPlayer(items, { context, cameraX: 0, cameraY: 0, scale: 1, now: 0, localTie: 'player:me' }).opened).toBe(1);
    for (const item of items) item.draw();
    expect(drawn).toEqual([{ clipped: false, left: 192 }, ...Array.from({ length: 3 }, () => ({ clipped: true, left: 32 }))]);
  });

  it('draws on a Canvas from one copy in the light of the hour, and lays the light of a lamp over the tiles near it', () => {
    let copies = 0;
    globalThis.document = { createElement: () => { copies += 1; const own = { width: 0, height: 0, getContext: () => new Proxy({ canvas: own }, { get: (target, key) => (target as Record<PropertyKey, unknown>)[key] ?? (() => undefined), set: () => true }) }; return own; } } as unknown as Document;
    setGroundPictures({ image: () => here });
    const land = landOf(pictureOf([tree(0, 0, 16, 1, 160), tree(0, 12, 16, 1, 480)], 0, 0, 'lamp')), night = { r: 80, g: 90, b: 200 };
    const drawn: { alpha: number; mode: string; to: readonly number[] }[] = [];
    // A lamp shines round 40,20 as far as 48 pixels.
    const frame = (hour: { r: number; g: number; b: number }): void => {
      const context = { globalAlpha: 1, globalCompositeOperation: 'source-over', getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
        drawImage: (_: unknown, ...n: number[]) => { drawn.push({ alpha: context.globalAlpha, mode: context.globalCompositeOperation, to: n.slice(4) }); } };
      const { view } = viewOf({ context: context as unknown as CanvasRenderingContext2D, light: { ground: () => { throw new Error('too dear on a Canvas'); },
        at: (x, y) => { const near = Math.max(0, 1 - Math.hypot(x - 40, y - 20) / 48); return { r: Math.min(255, hour.r + 160 * near), g: Math.min(255, hour.g + 80 * near), b: hour.b }; } } });
      const items: WorldDepthItem[] = []; enqueueWoodPictures(items, land, view); for (const item of items) item.draw();
      expect([context.globalAlpha, context.globalCompositeOperation]).toEqual([1, 'source-over']);
    };
    frame(night);
    const [first, ...rest] = drawn, light = rest.filter(({ mode }) => mode === 'lighter');
    expect(first).toEqual({ alpha: 1, mode: 'source-over', to: [0, 0, 256, 16] });
    expect(light.length).toBeGreaterThan(3); expect(light.length).toBeLessThan(7);
    expect(light.every(({ to }) => to[0]! < 96 && to[1] === 0 && to[2] === 16)).toBe(true);
    expect(Math.max(...light.map(({ alpha }) => alpha))).toBeGreaterThan(0.5);
    // Far from the lamp a piece is drawn once and whole.
    expect(rest.filter(({ to }) => to[1] === 192)).toEqual([{ alpha: 1, mode: 'source-over', to: [0, 192, 256, 16] }]);
    // One in native pixels, one in the light of the hour, one in that of the lamp.
    expect(copies).toBe(3);
    frame(night); frame({ ...night, r: 82 }); expect(copies).toBe(3);
    frame({ ...night, r: 120 }); expect(copies).toBe(4);
  });

  it('knows its own pictures', () => { expect([{ painter: 'wood' }, { painter: 'wall' }].map(isWoodPicture)).toEqual([true, false]); });
});
