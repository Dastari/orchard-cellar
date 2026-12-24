/**
 * Imports the owner-approved grimoire, spell page, chapter cover, and world-page-glint art
 * directly from the procedural source sheets in `art/hd/families/grimoire/{items,world}.mjs`
 * (read-only):
 *
 *   npx tsx packages/tools/src/import-grimoire-art.ts /path/to/art/hd
 *
 * Writes:
 * - `packages/assets/detail/icons/<name>.hd2.png` + `.hd4.png` and `packages/assets/ui/<name>.sprite.json`
 *   for the 4 grimoires, all page states across the 6 roads, loose page stacks, and 3 chapter ranks.
 * - `packages/assets/detail/icons/prop_spell_page_<road>.hd2.png` and `packages/assets/props/prop_spell_page_<road>.sprite.json`
 *   with 4 glint frames (`glint`) and 1 steady reduced-flashes frame (`still`).
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPalette, workspaceRoot } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface RenderedImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

const ROADS = ['fire', 'storm', 'rain', 'light', 'ways', 'ichor'] as const;

const argFolder = process.argv[2];
if (argFolder === undefined) {
  throw new Error('Usage: tsx packages/tools/src/import-grimoire-art.ts <art/hd folder>');
}
const hdRoot = resolve(argFolder);
const itemsModulePath = join(hdRoot, 'families/grimoire/items.mjs');
const worldModulePath = join(hdRoot, 'families/grimoire/world.mjs');
if (!existsSync(itemsModulePath) || !existsSync(worldModulePath)) {
  throw new Error(`Expected grimoire source scripts under ${hdRoot}/families/grimoire/`);
}

const { item } = await import(pathToFileURL(itemsModulePath).href) as {
  item: (name: string, options?: Record<string, unknown>, scale?: number) => RenderedImage;
};
const { pagePic, glint, smallPic } = await import(pathToFileURL(worldModulePath).href) as {
  pagePic: (road: string) => RenderedImage;
  glint: (surface: RenderedImage, x: number, y: number, frame: number) => void;
  smallPic: () => RenderedImage;
};

const palette = await loadPalette();
const SYMBOLS = Object.keys(palette.colors);

/** Enforces Art Bible pixel hygiene: binary alpha (no half-transparent pixels) and no pure #000000 black. */
function cleanImage(image: RenderedImage): Cell {
  const rgba = new Uint32Array(image.width * image.height);
  const bytes = new Uint8Array(rgba.buffer);
  for (let i = 0; i < image.data.length; i += 4) {
    const a = image.data[i + 3]!;
    if (a < 128) continue;
    let r = image.data[i]!, g = image.data[i + 1]!, b = image.data[i + 2]!;
    if (r === 0 && g === 0 && b === 0) { r = 5; g = 6; b = 6; }
    bytes[i] = r; bytes[i + 1] = g; bytes[i + 2] = b; bytes[i + 3] = 255;
  }
  return { width: image.width, height: image.height, rgba };
}

const hexOf = (colour: number): string =>
  `#${[colour & 255, (colour >>> 8) & 255, (colour >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

function nearestColour(target: number, paletteList: readonly number[]): number {
  const tr = target & 255, tg = (target >>> 8) & 255, tb = (target >>> 16) & 255;
  let best = paletteList[0]!, bestDist = Number.POSITIVE_INFINITY;
  for (const candidate of paletteList) {
    const dr = (candidate & 255) - tr;
    const dg = ((candidate >>> 8) & 255) - tg;
    const db = ((candidate >>> 16) & 255) - tb;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) { bestDist = dist; best = candidate; }
  }
  return best;
}

function encodeFramesToSprite(frames: readonly Cell[]): {
  readonly grids: readonly (readonly string[])[];
  readonly sourcePalette: Readonly<Record<string, string>>;
} {
  const counts = new Map<number, number>();
  for (const cell of frames) {
    for (const colour of cell.rgba) {
      if (colour !== 0) counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([colour]) => colour);
  const kept = sorted.slice(0, SYMBOLS.length);
  const remap = new Map<number, number>();
  for (const colour of sorted) {
    remap.set(colour, kept.includes(colour) ? colour : nearestColour(colour, kept));
  }
  const used = [...new Set([...remap.values()])];
  const symbolByColour = new Map(used.map((colour, index) => [colour, SYMBOLS[index]!]));
  const grids = frames.map((cell) => Array.from({ length: cell.height }, (_, y) =>
    Array.from({ length: cell.width }, (_, x) => {
      const raw = cell.rgba[y * cell.width + x]!;
      return raw === 0 ? '.' : symbolByColour.get(remap.get(raw)!)!;
    }).join('')));
  const sourcePalette = Object.fromEntries(used.map((colour, index) => [SYMBOLS[index]!, hexOf(colour)]));
  return { grids, sourcePalette };
}

async function writeIcon(name: string, kind: string, options: Record<string, unknown>, tags: readonly string[]): Promise<void> {
  const double = cleanImage(item(kind, options, 2));
  const quad = cleanImage(item(kind, options, 4));
  if (double.width !== 32 || double.height !== 32 || quad.width !== 64 || quad.height !== 64) {
    throw new Error(`${name}: unexpected icon dimensions ${double.width}x${double.height} / ${quad.width}x${quad.height}`);
  }
  for (const [scale, cell] of [[2, double], [4, quad]] as const) {
    await writeFile(
      new URL(`packages/assets/detail/icons/${name}.hd${scale}.png`, workspaceRoot),
      encodePng(cell.width, cell.height, new Uint8Array(cell.rgba.buffer)),
    );
  }
  const small = reduceCell(double);
  const { grids, sourcePalette } = encodeFramesToSprite([small]);
  await writeFile(
    new URL(`packages/assets/ui/${name}.sprite.json`, workspaceRoot),
    `${JSON.stringify({
      name,
      category: 'ui',
      size: [16, 16],
      anchor: [8, 15],
      frames: { base: [grids[0]] },
      sourcePalette,
      sourcePaletteMode: 'exact',
      importedFrom: `${name}.hd2.png`,
      sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
      approved: true,
      frameKinds: { base: 'state' },
      tags: ['ui.icon', 'source.orchard_original', ...tags],
      placement: { layer: 'ui', builderAvailable: false },
    }, null, 2)}\n`,
  );
}

/** Pads the 26x22 (13x11 native @ 2x) world page drawing into a 32x32 (16x16 native @ 2x) frame and paints glint `f`. */
function renderWorldPageFrame(road: string, frameIndex: number): Cell {
  const raw = pagePic(road);
  const W = 32, H = 32;
  const data = new Uint8ClampedArray(W * H * 4);
  const ox = Math.floor((W - raw.width) / 2);
  const oy = Math.floor((H - raw.height) / 2) + 2;
  for (let y = 0; y < raw.height; y += 1) {
    for (let x = 0; x < raw.width; x += 1) {
      const src = (y * raw.width + x) * 4;
      if (raw.data[src + 3]! === 0) continue;
      const dst = ((y + oy) * W + (x + ox)) * 4;
      data.set(raw.data.subarray(src, src + 4), dst);
    }
  }
  const surface: RenderedImage = { width: W, height: H, data };
  // Matches `10-page-in-a-ruin.png`: glint spark sits on the lifted upper-right corner of the page.
  glint(surface, (ox + raw.width - 5) / 2, (oy + 4) / 2, frameIndex);
  return cleanImage(surface);
}

async function writeWorldPageProp(road: string): Promise<void> {
  const name = `prop_spell_page_${road}`;
  // 4 glint frames (rest, spark, star, spark) + 1 still spark frame for "reduced flashes".
  const hdFrames = [0, 1, 2, 3, 3].map((f) => renderWorldPageFrame(road, f));
  const stripWidth = 32 * hdFrames.length;
  const strip = new Uint8Array(stripWidth * 32 * 4);
  hdFrames.forEach((frame, index) => {
    const srcBytes = new Uint8Array(frame.rgba.buffer);
    for (let y = 0; y < 32; y += 1) {
      const srcOff = y * 32 * 4;
      const dstOff = (y * stripWidth + index * 32) * 4;
      strip.set(srcBytes.subarray(srcOff, srcOff + 32 * 4), dstOff);
    }
  });
  await writeFile(
    new URL(`packages/assets/detail/icons/${name}.hd2.png`, workspaceRoot),
    encodePng(stripWidth, 32, strip),
  );
  const smallFrames = hdFrames.map((frame) => reduceCell(frame));
  const { grids, sourcePalette } = encodeFramesToSprite(smallFrames);
  await writeFile(
    new URL(`packages/assets/props/${name}.sprite.json`, workspaceRoot),
    `${JSON.stringify({
      name,
      category: 'props',
      size: [16, 16],
      anchor: [8, 13],
      frames: {
        glint: grids.slice(0, 4),
        still: [grids[4]],
      },
      frameKinds: {
        glint: 'animation',
        still: 'state',
      },
      animationFps: {
        glint: 6,
      },
      lintAllow: ['sparkle'],
      tags: ['spell.page', 'source.orchard_original'],
      placement: { layer: 'object', builderAvailable: false, blocksMovement: false },
      sourcePalette,
      sourcePaletteMode: 'exact',
      approved: true,
      importedFrom: `${name}.hd2.png`,
      sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    }, null, 2)}\n`,
  );
}

async function writeApprenticePressProp(): Promise<void> {
  const name = 'prop_apprentice_bookbinders_press';
  const hd = cleanImage(smallPic());
  if (hd.width !== 48 || hd.height !== 40) {
    throw new Error(`${name}: unexpected dimensions ${hd.width}x${hd.height}`);
  }
  await writeFile(
    new URL(`packages/assets/detail/icons/${name}.hd2.png`, workspaceRoot),
    encodePng(hd.width, hd.height, new Uint8Array(hd.rgba.buffer)),
  );
  const small = reduceCell(hd);
  const { grids, sourcePalette } = encodeFramesToSprite([small]);
  await writeFile(
    new URL(`packages/assets/props/${name}.sprite.json`, workspaceRoot),
    `${JSON.stringify({
      name,
      category: 'props',
      size: [24, 20],
      anchor: [12, 18],
      frames: { base: [grids[0]] },
      frameKinds: { base: 'state' },
      tags: ['station.bookbinding', 'source.orchard_original'],
      placement: { layer: 'object', builderAvailable: true, blocksMovement: false },
      sourcePalette,
      sourcePaletteMode: 'exact',
      approved: true,
      importedFrom: `${name}.hd2.png`,
      sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    }, null, 2)}\n`,
  );
}

let count = 0;
// 1. Four grimoire books.
for (const [name, kind, dust] of [
  ['icon_grimoire_field', 'field', 'ruby'],
  ['icon_grimoire_bound', 'bound', 'emerald'],
  ['icon_grimoire_great', 'great', 'sapphire'],
  ['icon_grimoire_dark', 'dark', 'ichor'],
] as const) {
  await writeIcon(name, kind, { dust, lit: 1 }, ['spell.grimoire']);
  count += 1;
}

// 2. Pages (whole, torn halves, faded, sealed, loose stack) & 3. Chapter covers (plain, illuminated, gilded).
await writeIcon('icon_spell_page_faded', 'page', { road: 'storm', state: 'faded' }, ['spell.page']);
await writeIcon('icon_spell_page_sealed_lamp', 'page', { road: 'fire', state: 'sealed', key: 'lamp' }, ['spell.page']);
await writeIcon('icon_spell_page_sealed_moon', 'page', { road: 'rain', state: 'sealed', key: 'moon' }, ['spell.page']);
count += 3;

for (const road of ROADS) {
  await writeIcon(`icon_spell_page_${road}`, 'page', { road, state: 'whole' }, ['spell.page']);
  await writeIcon(`icon_spell_page_torn_a_${road}`, 'page', { road, state: 'left' }, ['spell.page']);
  await writeIcon(`icon_spell_page_torn_b_${road}`, 'page', { road, state: 'right' }, ['spell.page']);
  await writeIcon(`icon_spell_page_sealed_${road}`, 'page', { road, state: 'sealed', key: 'spell' }, ['spell.page']);
  await writeIcon(`icon_spell_pages_loose_${road}`, 'loose', { road }, ['spell.page']);
  await writeIcon(`icon_spell_chapter_plain_${road}`, 'chapter', { road, rank: 1 }, ['spell.chapter']);
  await writeIcon(`icon_spell_chapter_illuminated_${road}`, 'chapter', { road, rank: 2 }, ['spell.chapter']);
  await writeIcon(`icon_spell_chapter_gilded_${road}`, 'chapter', { road, rank: 3 }, ['spell.chapter']);
  await writeWorldPageProp(road);
  count += 9;
}

await writeApprenticePressProp();
count += 1;

console.log(`Imported ${count} grimoire/page/chapter/world-glint assets cleanly.`);
