import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TerrainPicture, TerrainPicturePiece } from '@orchard/sim/terrain-pictures';
import { setGroundPictures } from './ground-pictures.js';
import { sortWorldDepthItems, type WorldDepthItem } from './renderer.js';
import type { TerrainArray } from './terrain-array.js';
import { registerWebGLWorldBackend, unregisterWebGLWorldBackend } from './webgl/hooks.js';
import type { WebGLWorldPassBackend } from './webgl/world-pass-webgl.js';
import { joinWoodPictures } from './wood-join.js';
import { enqueueWoodPictures } from './wood-pictures.js';

/** Eight lines of trees, 32 picture pixels apart, three pieces each. Every piece has its own place in the sheet, so a drawing tells which one it was. */
const LINES = 8, trees: readonly TerrainPicturePiece[] = Array.from({ length: LINES * 3 }, (_, at) => ({ layer: 'stand', level: 0, x: at % 3 * 4, y: Math.floor(at / 3), w: 3, h: 3, sheetX: at % 5 * 3, sheetY: Math.floor(at / 5) * 3, foot: (Math.floor(at / 3) + 3) * 32 }));
let hash = 0;
const landOf = (pieces: readonly TerrainPicturePiece[], count = 1): TerrainArray => {
  hash += 1;
  const pictures = Array.from({ length: count }, (_, squareX): TerrainPicture => ({ squareX, squareY: 0, painter: 'wood', version: 6, key: 'k', density: 16, images: [{ hash: `picture ${hash}`, byteLength: 1, width: 256, height: 256 }], pieces }));
  return { spaceId: 1, seed: 1, version: 1, width: 64, height: 32, baseDatum: 0, elevations: new Int16Array(2048), dirtCliffRoles: new Uint8Array(2048), woodPictures: new Map(pictures.map(picture => [`${picture.squareX},0`, picture])) } as unknown as TerrainArray;
};

/** A canvas that keeps what is drawn on it as a list of pieces of the sheet, so that one can read what a joined picture shows, and in which order. */
interface Shown { readonly from: string; readonly x: number; readonly y: number }
interface Page { width: number; height: number; shown: Shown[]; getContext: () => unknown }
let pages: Page[] = [];
function page(): Page {
  const own: Page = { width: 0, height: 0, shown: [], getContext: () => context };
  const context = { canvas: own, imageSmoothingEnabled: false, fillStyle: '', globalAlpha: 1, globalCompositeOperation: 'source-over', fillRect: () => undefined, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    drawImage: (image: Partial<Page>, ...[sx, sy, sw, sh, dx, dy]: number[]) => {
      if (image.shown === undefined) own.shown.push({ from: `${sx},${sy}`, x: dx!, y: dy! });
      else own.shown.push(...image.shown.filter(({ x, y }) => x >= sx! && y >= sy! && x < sx! + sw! && y < sy! + sh!).map(({ from, x, y }) => ({ from, x: x - sx! + dx!, y: y - sy! + dy! })));
    } };
  pages.push(own);
  return own;
}
const document_ = globalThis.document;
beforeEach(() => { pages = []; globalThis.document = { createElement: page } as unknown as Document; setGroundPictures({ image: () => ({ width: 256, height: 256 }) as unknown as CanvasImageSource }); });
afterEach(() => { setGroundPictures(null); globalThis.document = document_; });

interface Frame { readonly items: readonly string[]; readonly shown: readonly Shown[]; readonly made: number }
function frame(land: TerrainArray, others: readonly WorldDepthItem[], join = true, webgl = false): Frame {
  const screen = page(), context = screen.getContext() as CanvasRenderingContext2D, before = pages.length, items: WorldDepthItem[] = [];
  if (webgl) registerWebGLWorldBackend(context, {} as WebGLWorldPassBackend);
  enqueueWoodPictures(items, land, { context, cameraX: 0, cameraY: 0, scale: 1, visible: { left: 0, top: 0, right: 512, bottom: 256 } });
  const sorted = sortWorldDepthItems([...items, ...others.map(other => ({ ...other, draw: () => { screen.shown.push({ from: String(other.tie), x: 0, y: 0 }); } }))]);
  if (join) joinWoodPictures(sorted);
  for (const item of sorted) item.draw();
  if (webgl) unregisterWebGLWorldBackend(context);
  return { items: sorted.map(({ tie }) => String(tie)), shown: screen.shown, made: pages.length - before };
}
const somebody = (tie: string, x: number, footY: number, more: Partial<WorldDepthItem> = {}): WorldDepthItem => ({ tie, footY, elevationLayer: 0, depthPhase: 'entity', place: { x, projection: 0 }, draw: () => undefined, ...more });

describe('lines of painted trees in few pieces', () => {
  it('draws a square with nobody in it as one picture, made once, that shows the same pieces in the same order', () => {
    const land = landOf(trees), single = frame(land, [], false), first = frame(land, []);
    expect(single.items).toHaveLength(LINES);
    expect([first.items.length, first.made]).toEqual([1, 1]);
    expect(first.shown).toEqual(single.shown);
    expect(frame(land, [])).toMatchObject({ made: 0, shown: single.shown });
  });

  it('parts the lines where somebody stands, in that square only', () => {
    const land = landOf(trees, 2), one = [somebody('npc:1', 40, 100)], single = frame(land, one, false).shown;
    let last: Frame | undefined;
    for (let time = 0; time < 10; time += 1) {
      last = frame(land, one);
      // Whoever is in between is drawn after the same trees and before the same trees, whichever blocks are there already.
      const order = (shown: readonly Shown[]): string[][] => { const near = shown.filter(({ x }) => x < 256), at = near.findIndex(({ from }) => from === 'npc:1'); return [near.slice(0, at), near.slice(at + 1)].map(part => part.map(({ from, x, y }) => `${from}@${x},${y}`)); };
      expect(order(last.shown)).toEqual(order(single));
    }
    // Behind, the person, in front; and the other square whole.
    expect([last!.items.length, last!.made]).toEqual([4, 0]);
  });

  it('makes no new pictures for somebody who walks up and down', () => {
    const land = landOf(trees), walk = (): number => Array.from({ length: 60 }, (_, step) => frame(land, [somebody('npc:1', 40, 50 + step * 3)]).made).reduce((sum, made) => sum + made, 0);
    expect(walk()).toBeGreaterThan(0); expect(walk()).toBe(0);
  });

  it('leaves the lines together for whoever is beside the square, and parts them for things nobody knows the size of', () => {
    const land = landOf(trees), house = somebody('house', 0, 100, { cover: () => ({ asset: null as never, frame: { width: 40, height: 90 } as never, left: 300, top: 10, scale: 1 }) });
    frame(land, []);
    expect(frame(land, [somebody('npc:1', 400, 100), house]).items).toHaveLength(3);
    const unknown = { ...somebody('light', 0, 100) }; delete (unknown as { place?: unknown }).place;
    expect(frame(land, [unknown]).items.length).toBeGreaterThan(2);
  });

  it('keeps the order of trees of two heights where they cover each other, and leaves them together where they do not', () => {
    // A tree on the hill stands one row further south on the map than it is drawn.
    const above = trees.map(piece => ({ ...piece, level: 1 })), land = landOf([...trees, ...above]), single = frame(land, [], false);
    let last: Frame | undefined;
    for (let time = 0; time < 10; time += 1) { last = frame(land, []); expect(last.shown).toEqual(single.shown); }
    expect(last!.made).toBe(0);
    const beside = landOf([...trees.filter(({ x }) => x < 4).map(piece => ({ ...piece, w: 2 })), ...above.filter(({ x }) => x > 4)]);
    frame(beside, []);
    expect(frame(beside, []).items).toHaveLength(2);
  });

  it('does nothing on the graphics card', () => {
    const land = landOf(trees);
    expect(frame(land, [], true, true)).toMatchObject({ made: 0, items: { length: LINES } });
  });
});
