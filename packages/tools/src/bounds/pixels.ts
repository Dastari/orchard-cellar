import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { assetsRoot } from '../assets/load.js';
import { framesForAsset, resolveColor } from '../assets/pixels.js';
import { decodePng, type DecodedPng } from '../assets/png.js';
import type { AssetSource, PaletteSource } from '../assets/types.js';

export interface FrameRef { readonly asset: string; readonly animation: string; readonly frame: number }
export interface FramePixels {
  readonly width: number; readonly height: number;
  /** Where the world anchor (tile centre, foot line) falls inside the frame. */
  readonly anchor: readonly [number, number];
  /** Pixels per native pixel: 2 when the redrawn art exists. */
  readonly density: number;
  readonly rgba: Uint8Array;
}

function files(directory: string, found = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'generated' && entry.name !== 'node_modules') files(path, found); }
    else if (/\.(sprite|tile)\.json$|\.hd2\.png$/.test(entry.name)) found.set(basename(path).replace(/\.(sprite|tile)\.json$/, ''), path);
  }
  return found;
}

/** Reads native drawings and, where they exist, the redrawn 2x pictures. */
export class SpritePixels {
  private readonly paths = files(assetsRoot.pathname);
  private readonly palette = JSON.parse(readFileSync(new URL('palette.json', assetsRoot), 'utf8')) as PaletteSource;
  private readonly sources = new Map<string, AssetSource | null>();
  private readonly detail = new Map<string, DecodedPng | null>();
  source(name: string): AssetSource | null {
    let source = this.sources.get(name);
    if (source === undefined) {
      const path = this.paths.get(name);
      source = path === undefined ? null : JSON.parse(readFileSync(path, 'utf8')) as AssetSource;
      this.sources.set(name, source);
    }
    return source;
  }
  frame(ref: FrameRef, redrawn = true): FramePixels | null {
    const source = this.source(ref.asset);
    if (source === null) return null;
    const groups = framesForAsset(source), animation = groups[ref.animation] === undefined ? Object.keys(groups)[0]! : ref.animation;
    const grid = groups[animation]![ref.frame % groups[animation]!.length]!, [width, height] = source.size;
    let png = this.detail.get(ref.asset);
    if (png === undefined) {
      const path = this.paths.get(`${ref.asset}.hd2.png`);
      png = path !== undefined && existsSync(path) ? decodePng(readFileSync(path)) : null;
      this.detail.set(ref.asset, png);
    }
    if (redrawn && png !== null) {
      let index = ref.frame % groups[animation]!.length;
      for (const [name, frames] of Object.entries(groups)) { if (name === animation) break; index += frames.length; }
      const rgba = new Uint8Array(width * height * 16);
      for (let y = 0; y < height * 2; y += 1) {
        const from = (y * png.width + index * width * 2) * 4;
        rgba.set(png.rgba.subarray(from, from + width * 8), y * width * 8);
      }
      return { width: width * 2, height: height * 2, anchor: source.anchor, density: 2, rgba };
    }
    const rgba = new Uint8Array(width * height * 4), colours = new Map<string, readonly number[]>();
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const character = grid[y]?.[x] ?? '.';
      let colour = colours.get(character);
      if (colour === undefined) colours.set(character, colour = resolveColor(character, this.palette, {}, source.markers ?? {}, source.sourcePalette ?? {}));
      rgba.set(colour, (y * width + x) * 4);
    }
    return { width, height, anchor: source.anchor, density: 1, rgba };
  }
}

/** The drawn foot: where the solid pixels end, in native pixels from the anchor (x from the tile centre, y from the foot line). */
export interface DrawnFoot {
  /** Lowest solid row, exclusive. */
  readonly bottom: number;
  /** Left and right (exclusive) of the solid pixels in the lowest `FOOT_ROWS` rows. */
  readonly left: number; readonly right: number;
  /** The whole picture's solid pixels. */
  readonly body: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}
export const FOOT_ROWS = 4;
/** Baked shadows are translucent, so they never count as part of the object. */
export function drawnFoot(frame: FramePixels): DrawnFoot | null {
  const solid = (x: number, y: number) => frame.rgba[(y * frame.width + x) * 4 + 3]! >= 200;
  let top = -1, bottom = -1, left = Infinity, right = -1;
  const rows: { left: number; right: number }[] = [];
  for (let y = 0; y < frame.height; y += 1) {
    let first = Infinity, last = -1;
    for (let x = 0; x < frame.width; x += 1) if (solid(x, y)) { first = Math.min(first, x); last = x; }
    rows.push({ left: first, right: last });
    if (last < 0) continue;
    if (top < 0) top = y;
    bottom = y; left = Math.min(left, first); right = Math.max(right, last);
  }
  if (bottom < 0) return null;
  const near = rows.slice(Math.max(0, bottom + 1 - FOOT_ROWS * frame.density), bottom + 1);
  const x = (value: number) => value / frame.density - frame.anchor[0], y = (value: number) => value / frame.density - frame.anchor[1];
  return {
    bottom: y(bottom + 1), left: x(Math.min(...near.map(row => row.left))), right: x(Math.max(...near.map(row => row.right)) + 1),
    body: { left: x(left), top: y(top), right: x(right + 1), bottom: y(bottom + 1) },
  };
}
