/**
 * Cuts finished drawings of the art folder of ART-D1 (solids seen from the front, at two pixels per native pixel) into game pieces: a sprite at half size in
 * its own colours, with the 2x drawing beside it under `packages/assets/detail/<folder>/`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reduceCell, type Cell } from '../wardrobe/reduce.js';
import { namedColours, pixelGrid } from './drawing-sprite.js';
import { assetsRoot, loadPalette } from './load.js';
import { encodePng } from './png.js';

export interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
export interface Piece {
  readonly im: Picture;
  readonly over?: Picture | null;
  readonly shadow?: Uint8Array | null;
  readonly cx: number;
  readonly foot: number;
  readonly feet?: readonly (readonly [number, number, number, number])[];
  readonly height?: number;
  readonly flat?: boolean;
}
export interface PieceSpec {
  readonly category: 'buildings' | 'props';
  readonly flat?: boolean;
  /** Outdoor clock-lit piece: produces `base` (day) and `on` (night). */
  readonly lit?: boolean;
  /** Indoor lamp piece: produces `base` (day, lit) and `night` (unlit at night). */
  readonly nightOff?: boolean;
  /** Indoor lamp or window: produces `base` (day, dark) and `night` (burning, or with the night outside). */
  readonly nightOn?: boolean;
  /** Always-lit indoor piece (hearth, desk lamp): keeps flame colours emissive in `base`. */
  readonly alwaysLit?: boolean;
  /** Coals that glow by day as well: the colours of fire shine at all hours. */
  readonly embers?: boolean;
  /** Wall-mounted piece whose anchor sits on its bottom edge (placed with `up` in roomPlan). */
  readonly hangs?: boolean;
  /** How many drawings one round of the flames has at night, and how many of them pass in a second. Only for a `lit` piece. */
  readonly flames?: { readonly count: number; readonly fps: number };
  /** A piece that never stands still, by day and by night: how many drawings one round has, and how many pass in a second. A `lit` piece also needs `flames` for the night. */
  readonly moves?: { readonly count: number; readonly fps: number };
  /** `turn` is how far the round of the flames has come, 0 to 1. */
  readonly draw: (lit: number, turn: number) => Piece;
}

const SHADOW = 0x64;
const GLOW = new Set(['#ed7614', '#ffa214', '#ffc825', '#fff1a0', '#ffd27a', '#d89a3c', '#c98a3c', '#a8692c']);
const FIRE_ONLY = new Set(['#ed7614', '#ffa214', '#ffc825', '#fff1a0']);

function whole({ im, over, shadow }: Piece): Picture {
  const data = new Uint8ClampedArray(im.width * im.height * 4);
  for (let at = 0; at < data.length; at += 4) {
    const top = over !== undefined && over !== null && over.data[at + 3]! > 0 ? over.data : im.data;
    if (top[at + 3]! > 0) data.set([top[at]!, top[at + 1]!, top[at + 2]!, 255], at);
    else if (shadow?.[at / 4] === 1) data[at + 3] = SHADOW;
  }
  return { width: im.width, height: im.height, data };
}

const cellOf = ({ width, height, data }: Picture): Cell =>
  reduceCell({ width, height, rgba: new Uint32Array(data.slice().buffer).map(colour => (colour >>> 24 === 255 ? colour : 0)) });

export interface PieceBatch {
  readonly pieces: Readonly<Record<string, PieceSpec>>;
  /** Names of single pieces; none means all. */
  readonly only: readonly string[];
  readonly folder: string;
  readonly tag: string;
}
/** Writes the pieces and says of each where it stands: its feet and height belong in `object-bounds.json`, `upPx` in the room plan. */
export async function cutDrawnPieces({ pieces, only, folder, tag }: PieceBatch): Promise<void> {
  const characters = Object.keys((await loadPalette()).colors);
  const detail = fileURLToPath(new URL(`detail/${folder}/`, assetsRoot));
  await mkdir(detail, { recursive: true });

  for (const asset of only.length > 0 ? only : Object.keys(pieces)) {
    const spec = pieces[asset];
    if (spec === undefined) throw new Error(`unknown piece: ${asset}`);
    const round = (name: string, lit: number, count = 1) => Array.from({ length: count }, (_, frame) => [name, spec.draw(lit, frame / count)] as const);
    const states: readonly (readonly [string, Piece])[] = spec.lit === true
      ? [...round('base', 0, spec.moves?.count), ...round('on', 1, spec.flames?.count)]
      : spec.nightOff === true
        ? [...round('base', 1, spec.moves?.count), ...round('night', 0)]
        : spec.nightOn === true
          ? [...round('base', 0, spec.moves?.count), ...round('night', 1, spec.moves?.count)]
          : round('base', 1, spec.moves?.count);
    const basePiece = states[0]![1];
    const pictures = states.map(([name, piece]) => [name, whole(piece)] as const);
    const all = pictures.map(([, pic]) => pic);
    const { width: W } = all[0]!;
    let left = W, right = 0, top = Infinity, bottom = 0;
    for (const { width, height, data } of all) {
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (data[(y * width + x) * 4 + 3]! > 0) {
            left = Math.min(left, x);
            right = Math.max(right, x + 1);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y + 1);
          }
        }
      }
    }
    const l = left >> 1, t = top >> 1;
    const foot = spec.hangs === true ? Math.ceil(bottom / 2) - 1 : Math.round(basePiece.foot);
    const rawW = Math.ceil(right / 2) - l;
    const rawH = Math.max(Math.ceil(bottom / 2), foot + 1) - t;
    // Asset validation requires building sprites to use 16px multiples; pad transparently while preserving anchor alignment.
    const size = spec.category === 'buildings'
      ? [Math.ceil(rawW / 16) * 16, Math.ceil(rawH / 16) * 16] as const
      : [rawW, rawH] as const;
    const padX = Math.floor((size[0] - rawW) / 2);
    const padY = size[1] - rawH;
    const anchor = [Math.round(-basePiece.cx) - l + padX, foot - t + padY] as const;
    const upPx = spec.hangs === true ? Math.round(basePiece.foot) - foot : 0;
    const cut = ({ width, height, data }: Picture): Picture => {
      const out = new Uint8ClampedArray(size[0] * size[1] * 16);
      for (let y = 0; y < rawH * 2 && y + t * 2 < height; y += 1) {
        const dstY = y + padY * 2;
        const srcStart = ((y + t * 2) * width + l * 2) * 4;
        const srcEnd = ((y + t * 2) * width + Math.min(width, (l + rawW) * 2)) * 4;
        out.set(data.subarray(srcStart, srcEnd), (dstY * size[0] * 2 + padX * 2) * 4);
      }
      return { width: size[0] * 2, height: size[1] * 2, data: out };
    };
    const frames = pictures.map(([name, pic]) => [name, cut(pic)] as const);
    const row = frames.map(([, pic]) => pic);
    const cells = frames.map(([name, pic]) => [name, cellOf(pic)] as const);
    const { named, sourcePalette } = namedColours(cells.map(([, cell]) => cell), characters);
    const strip = new Uint8Array(row.length * size[0] * size[1] * 16);
    row.forEach(({ width, height, data }, index) => {
      for (let y = 0; y < height; y += 1) strip.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * row.length + index * width) * 4);
    });
    const hexOf = (pic: Picture): ReadonlySet<string> => {
      const out = new Set<string>();
      for (let at = 0; at < pic.data.length; at += 4) {
        if (pic.data[at + 3] === 255) {
          out.add(`#${[pic.data[at]!, pic.data[at + 1]!, pic.data[at + 2]!].map(c => c.toString(16).padStart(2, '0')).join('')}`);
        }
      }
      return out;
    };
    /** The first drawing of the second state. */
    const other = row[frames.findIndex(([name]) => name !== 'base')];
    const shining = spec.lit === true && other !== undefined
      ? [...hexOf(other)].filter(colour => spec.embers === true ? FIRE_ONLY.has(colour) : GLOW.has(colour) && !hexOf(row[0]!).has(colour))
      : spec.nightOff === true && other !== undefined
        ? [...hexOf(row[0]!)].filter(colour => FIRE_ONLY.has(colour) && !hexOf(other).has(colour))
        : spec.alwaysLit === true
          ? [...hexOf(row[0]!)].filter(colour => FIRE_ONLY.has(colour))
        : spec.nightOn === true && other !== undefined
          ? [...hexOf(other)].filter(colour => FIRE_ONLY.has(colour) && !hexOf(row[0]!).has(colour))
          : [];
    const file = `${asset}.hd2.png`;
    const flat = spec.flat === true, moving = spec.flames ?? spec.moves;
    await writeFile(join(detail, file), encodePng(size[0] * 2 * row.length, size[1] * 2, strip));
    await writeFile(fileURLToPath(new URL(`${spec.category}/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
      name: asset,
      category: spec.category,
      size,
      anchor,
      frameKinds: Object.fromEntries(cells.map(([name]) => [name, moving === undefined ? 'state' : 'animation'])),
      ...(shining.length === 0 ? {} : { emissiveColors: shining }),
      ...(moving === undefined ? {} : { fps: moving.fps }),
      approved: true,
      lintAllow: ['sparkle'],
      tags: [tag, 'review.approved'],
      placement: { layer: flat ? 'ground' : 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
      importedFrom: file,
      sourcePath: `packages/assets/detail/${folder}/${file}`,
      sourcePaletteMode: 'exact',
      sourcePalette,
      frames: Object.fromEntries([...new Set(cells.map(([name]) => name))].map(state => [state, cells.filter(([name]) => name === state).map(([, cell]) => pixelGrid(cell, named))])),
    })}\n`);
    console.log(JSON.stringify({ asset, size, anchor, upPx, states: [...new Set(cells.map(([n]) => n))], colours: Object.keys(sourcePalette).length, shining, feet: basePiece.feet ?? [], height: basePiece.height ?? 0 }));
  }
}
