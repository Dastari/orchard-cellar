import { markCanvasRevision } from './webgl/hooks.js';
import type { MapObjectConnectionRecords } from '@orchard/sim/connected-objects';
import { selectAtlasFrame, type AssetFrameSource, type LoadedAsset } from '@orchard/ui';

// Revision 15's Cinderwake bounding box in world tiles. Matches cinderwake-sea.ts
// so chunk render windows (32-tile margin) always carry every 8-neighbour cell.
const MIN_X = 608;
const MIN_Y = 48;
const WIDTH = 192;
const HEIGHT = 192;

/** The sheet of the island's cliffs also holds its ash and its stairs (drawn by scripts/cinderwake/cliff-art.ts). */
export const CINDERWAKE_SHEET = 'tile_cf_cinder_escarpment';
const STAIR_FRAMES = 22;
const ASH_FRAMES = 31;

/** The tile of the ash floor that belongs at this place, or null outside the island. The ash is ground like any other, so rims and walls lie on top of it. */
export function cinderwakeGroundFrame(biome: string, tileX: number, tileY: number): number | null {
  return (biome === 'volcanic_ash' || biome === 'lava' || biome === 'black_beach') && inside(tileX, tileY)
    ? ASH_FRAMES + (tileX & 7) + 8 * (tileY & 7) : null;
}

/** The stairs of the volcanic tile set, by its nine frames, in the stone that the roads of the island are paved with. */
export const cinderwakeStairFrame = (frame: number): number => STAIR_FRAMES + frame;

/** Where several levels fall at once the tile set begins every one of them with a crown, but the wall of the island has one crown, on its rim. Over the
 * sea (`goesOn`) a wall has no foot either: the wall of the coast goes on below it. */
export const cinderwakeFaceFrame = (frame: number, goesOn = false): number =>
  frame >= 6 && frame <= 8 ? frame + 3 : goesOn && frame >= 12 && frame <= 14 ? frame - 3 : frame;

const BRIDGE_NONE = 0;
const BRIDGE_SPAN = 1;
const BRIDGE_NORTH_RAIL = 2;
const BRIDGE_SOUTH_RAIL = 3;

export interface CinderwakeTerrainTopology {
  readonly lava: Uint8Array;
  readonly bridge: Uint8Array;
}

const topologies = new WeakMap<MapObjectConnectionRecords, CinderwakeTerrainTopology>();

/** Returns true when a Cinderwake geology/design frame represents molten lava. */
export function isCinderwakeLavaStamp(assetName: string, frameIndex: number): boolean {
  if (assetName === 'tile_cf_cinder_geology') {
    return (frameIndex >= 16 && frameIndex <= 31)
      || (frameIndex >= 67 && frameIndex <= 130)
      || (frameIndex >= 141 && frameIndex <= 268);
  }
  if (assetName === 'tile_cf_volcano_design_sheet') {
    return (frameIndex >= 186 && frameIndex <= 188)
      || (frameIndex >= 215 && frameIndex <= 217)
      || (frameIndex >= 244 && frameIndex <= 246);
  }
  return false;
}

function inside(tileX: number, tileY: number): boolean {
  return tileX >= MIN_X && tileX < MIN_X + WIDTH && tileY >= MIN_Y && tileY < MIN_Y + HEIGHT;
}

function gridIndex(tileX: number, tileY: number): number {
  return (tileY - MIN_Y) * WIDTH + (tileX - MIN_X);
}

/** Collects Cinderwake lava and bridge occupancy once per loaded document or
 * chunk window (never per frame or camera tick). */
export function cinderwakeTerrainTopology(
  records: MapObjectConnectionRecords,
): CinderwakeTerrainTopology {
  const cached = topologies.get(records);
  if (cached !== undefined) return cached;

  const lava = new Uint8Array(WIDTH * HEIGHT);
  const bridge = new Uint8Array(WIDTH * HEIGHT);
  const prefabs = new Map(records.prefabs.map((prefab) => [prefab.id, prefab]));

  for (const object of records.objects) {
    if (!object.enabled || !object.id.startsWith('summit-')) continue;
    const prefab = prefabs.get(object.prefabId);
    if (prefab === undefined) continue;
    for (const placement of prefab.placements) {
      const tileX = object.tileX + placement.tileX - prefab.pivot.tileX;
      const tileY = object.tileY + placement.tileY - prefab.pivot.tileY;
      if (!inside(tileX, tileY)) continue;
      const frame = placement.visual.frameIndex;
      const idx = gridIndex(tileX, tileY);
      if (object.layer === 'ground' && isCinderwakeLavaStamp(placement.assetName, frame)) {
        lava[idx] = 1;
      } else if (placement.assetName === 'tile_cf_quay_span') {
        bridge[idx] = BRIDGE_SPAN;
      } else if (placement.assetName === 'tile_cf_quay_rail') {
        bridge[idx] = frame === 0 ? BRIDGE_NORTH_RAIL : BRIDGE_SOUTH_RAIL;
      }
    }
  }

  const built: CinderwakeTerrainTopology = { lava, bridge };
  topologies.set(records, built);
  return built;
}

export interface CinderwakeLavaMask {
  /** 8-bit canonical non-lava mask: N(1) E(2) S(4) W(8) NE(16) SE(32) SW(64) NW(128). */
  readonly bankMask: number;
  /** The same eight neighbours, every dry one of them, whatever lies beside it. The curve of the bank follows these. */
  readonly dry: number;
  readonly bridgeNorth: boolean;
  readonly bridgeSouth: boolean;
}

/** Computes the 8-neighbour bank/corner mask for a Cinderwake lava cell.
 * Bridge parapets directly north or south open an underpass instead of sealing
 * the river behind a dry bank wall. */
export function cinderwakeLavaMaskAt(
  topology: CinderwakeTerrainTopology,
  tileX: number,
  tileY: number,
): CinderwakeLavaMask {
  const hasLava = (x: number, y: number): boolean =>
    inside(x, y) && topology.lava[gridIndex(x, y)] === 1;
  const bridgeAt = (x: number, y: number): number =>
    inside(x, y) ? topology.bridge[gridIndex(x, y)]! : BRIDGE_NONE;

  const bridgeNorth = bridgeAt(tileX, tileY - 1) === BRIDGE_SOUTH_RAIL;
  const bridgeSouth = bridgeAt(tileX, tileY + 1) === BRIDGE_NORTH_RAIL;

  const isFlow = (x: number, y: number): boolean => {
    if (hasLava(x, y)) return true;
    const b = bridgeAt(x, y);
    // Treat the bridge channel directly above/below a molten cell as open flow
    // so the river runs beneath the stone bridge rather than ending in a wall.
    return (b === BRIDGE_NORTH_RAIL && y === tileY + 1)
      || (b === BRIDGE_SOUTH_RAIL && y === tileY - 1);
  };

  const n = !isFlow(tileX, tileY - 1);
  const e = !isFlow(tileX + 1, tileY);
  const s = !isFlow(tileX, tileY + 1);
  const w = !isFlow(tileX - 1, tileY);
  const ne = !n && !e && !isFlow(tileX + 1, tileY - 1);
  const se = !s && !e && !isFlow(tileX + 1, tileY + 1);
  const sw = !s && !w && !isFlow(tileX - 1, tileY + 1);
  const nw = !n && !w && !isFlow(tileX - 1, tileY - 1);

  const bankMask = (+n) | (+e << 1) | (+s << 2) | (+w << 3)
    | (+ne << 4) | (+se << 5) | (+sw << 6) | (+nw << 7);

  // Under a bridge the river goes straight on: the tiles beside its channel count as the row they belong to.
  const beside = (dx: number, dy: number): boolean => !isFlow(tileX + dx, tileY + dy) && !((dy < 0 ? bridgeNorth : bridgeSouth) && hasLava(tileX + dx, tileY));
  const dry = (+n) | (+e << 1) | (+s << 2) | (+w << 3)
    | (+beside(1, -1) << 4) | (+beside(1, 1) << 5) | (+beside(-1, 1) << 6) | (+beside(-1, -1) << 7);

  return { bankMask, dry, bridgeNorth, bridgeSouth };
}

// Native palettes from art/custom/cinderwake.palette.json,
// art/custom/cinderwake-quay.palette.json, and art/custom/masonry-overlay.palette.json.
const LAVA_CRUST_J: readonly [number, number, number] = [0x79, 0x26, 0x37];
const LAVA_CRUST_K: readonly [number, number, number] = [0xb9, 0x28, 0x30];
const LAVA_CRUST_L: readonly [number, number, number] = [0xe7, 0x3a, 0x20];
const LAVA_CRUST_M: readonly [number, number, number] = [0xff, 0x55, 0x1c];
const LAVA_CRUST_N: readonly [number, number, number] = [0xff, 0x71, 0x1e];
const SOFFIT_SHADOW: readonly [number, number, number] = [0x1c, 0x14, 0x20];

// Native emissive RGBs from tile_cf_cinder_geology (palette keys l, m, n, o, p).
const EMISSIVE_RGBS = new Set<number>([
  (0xe7 << 16) | (0x3a << 8) | 0x20,
  (0xff << 16) | (0x55 << 8) | 0x1c,
  (0xff << 16) | (0x71 << 8) | 0x1e,
  (0xff << 16) | (0x91 << 8) | 0x25,
  (0xff << 16) | (0xbd << 8) | 0x42,
]);

function pixelHash(x: number, y: number): number {
  let n = Math.imul(x + 471, 374761393) + Math.imul(y + 113, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function heatedAshFrameIndex(tileX: number, tileY: number): number {
  const phase = (tileX & 7) + 8 * (tileY & 7);
  return phase < 8 ? 59 + phase : 325 + phase - 8;
}

/** One pattern for all the lava of the island: two of them would meet in a straight line. */
export function cinderwakeLavaFrame(tileX: number, tileY: number): number {
  return 141 + (tileX & 15) + 16 * (tileY & 7);
}

const atlasPixelCache = new WeakMap<CanvasImageSource, Uint8ClampedArray>();
const atlasSizeCache = new WeakMap<CanvasImageSource, readonly [number, number]>();

function readAtlasPixels(
  asset: LoadedAsset,
): { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number } | null {
  const image = asset.image;
  const cached = atlasPixelCache.get(image);
  const size = atlasSizeCache.get(image);
  if (cached !== undefined && size !== undefined) {
    return { data: cached, width: size[0], height: size[1] };
  }
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const width = (image as { width?: number }).width ?? 0;
  const height = (image as { height?: number }).height ?? 0;
  if (width <= 0 || height <= 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx === null) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, width, height).data;
  atlasPixelCache.set(image, data);
  atlasSizeCache.set(image, [width, height]);
  return { data, width, height };
}

function computeEmissiveSpans(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  emissiveFlags?: Uint8Array,
): readonly number[] | undefined {
  const spans: number[] = [];
  for (let y = 0; y < height; y++) {
    let runStart = -1;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const off = i * 4;
      const isEmissive = emissiveFlags !== undefined
        ? emissiveFlags[i] === 1
        : rgba[off + 3]! > 0
          && EMISSIVE_RGBS.has((rgba[off]! << 16) | (rgba[off + 1]! << 8) | rgba[off + 2]!);
      if (isEmissive) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        spans.push(y, runStart, x - runStart);
        runStart = -1;
      }
    }
    if (runStart >= 0) spans.push(y, runStart, width - runStart);
  }
  return spans.length > 0 ? spans : undefined;
}

function makeCanvasSource(
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
  emissiveFlags?: Uint8Array,
): AssetFrameSource | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0); markCanvasRevision(canvas);
  const emissiveSpans = computeEmissiveSpans(rgba, width, height, emissiveFlags);
  return {
    image: canvas,
    x: 0,
    y: 0,
    width,
    height,
    ...(emissiveSpans === undefined ? {} : { emissiveSpans }),
  };
}

/** How much of a spot belongs to the row before, to its own and to the row after: a soft brush three tiles wide. */
const brush = (at: number): readonly [number, number, number] => [(1 - at) ** 2 / 2, 1 - (1 - at) ** 2 / 2 - at ** 2 / 2, at ** 2 / 2];
/** The share of lava around a spot below which it is bank: a straight bank lies less than two pixels inside its tile. */
const BANK_SHARE = 0.6;
/** Pixels from the bank. The shore is one smooth line over all tiles, so a slanting river has slanting banks and no scallops. */
export function bankDistance(dry: number, px: number, py: number): number {
  if (dry === 0) return 40;
  const [west, middle, east] = brush((px + 0.5) / 16), [north, row, south] = brush((py + 0.5) / 16), at = (bit: number) => (dry & bit ? 0 : 1);
  const share = north * (west * at(128) + middle * at(1) + east * at(16)) + row * (west * at(8) + middle + east * at(2)) + south * (west * at(64) + middle * at(4) + east * at(32));
  return (Math.sqrt(2 * (1 - BANK_SHARE)) - Math.sqrt(2 * Math.max(0, 1 - share))) * 16;
}

const lavaTileCache = new WeakMap<LoadedAsset, Map<string, AssetFrameSource>>();
const MAX_LAVA_CACHE_ENTRIES = 512;

/** Builds or reuses a corner-aware 16x16 Cinderwake lava tile backed by the
 * loaded native `tile_cf_cinder_geology` heated ash & flow frames. */
export function cinderwakeLavaFrameSource(
  geology: LoadedAsset,
  topology: CinderwakeTerrainTopology,
  tileX: number,
  tileY: number,
  rockOverlay?: { readonly asset: LoadedAsset; readonly frameIndex: number },
): AssetFrameSource | null {
  const mask = cinderwakeLavaMaskAt(topology, tileX, tileY);
  // Pure interior river/caldera tiles with no corners, bridges, or rock overlay
  // already use the exact native atlas frame.
  if (mask.bankMask === 0 && !mask.bridgeNorth && !mask.bridgeSouth && rockOverlay === undefined) {
    return null;
  }

  let cache = lavaTileCache.get(geology);
  if (cache === undefined) {
    cache = new Map();
    lavaTileCache.set(geology, cache);
  }

  const flowFrameIdx = cinderwakeLavaFrame(tileX, tileY);
  const ashFrameIdx = heatedAshFrameIndex(tileX, tileY);
  const cacheKey = `${mask.bankMask}:${mask.dry}:${+mask.bridgeNorth}${+mask.bridgeSouth}:${flowFrameIdx}:${ashFrameIdx}:${rockOverlay?.frameIndex ?? -1}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  const pixels = readAtlasPixels(geology);
  const flowFrame = selectAtlasFrame(geology.metadata, 'base', flowFrameIdx);
  const ashFrame = selectAtlasFrame(geology.metadata, 'base', ashFrameIdx);
  if (pixels === null || flowFrame === null || ashFrame === null) return null;

  const rockPixels = rockOverlay ? readAtlasPixels(rockOverlay.asset) : null;
  const rockFrame = rockOverlay ? selectAtlasFrame(rockOverlay.asset.metadata, 'base', rockOverlay.frameIndex) : null;

  const out = new Uint8ClampedArray(16 * 16 * 4);
  const emissive = new Uint8Array(16 * 16);

  const bankMask = mask.bankMask;
  const hasE = (bankMask & 2) !== 0;
  const hasW = (bankMask & 8) !== 0;

  const angle = Math.PI / 64;
  // Use the toroidal 8x8 tile phase for world-continuous wave alignment.
  const baseWx = (tileX & 7) * 16;
  const baseWy = (tileY & 7) * 16;

  for (let py = 0; py < 16; py++) {
    for (let px = 0; px < 16; px++) {
      const idx = py * 16 + px;
      const outOff = idx * 4;
      const flowOff = ((flowFrame.y + py) * pixels.width + (flowFrame.x + px)) * 4;
      const ashOff = ((ashFrame.y + py) * pixels.width + (ashFrame.x + px)) * 4;

      const wx = baseWx + px;
      const wy = baseWy + py;
      const wave = Math.sin(wy * angle * 2 + Math.sin(wx * angle))
        + Math.sin(wx * angle * 3 + wy * angle);
      const wobble = 0.55 * wave + (pixelHash(wx, wy) - 0.5) * 0.65;

      const edgeDist = bankDistance(mask.dry, px, py);

      let r: number;
      let g: number;
      let b: number;
      let isMolten: boolean;

      const bank = edgeDist + wobble;
      if (bankMask !== 0 && bank < 1.5) {
        // Cut-away rounded basalt bank using the exact native heated ash phase.
        r = pixels.data[ashOff]!;
        g = pixels.data[ashOff + 1]!;
        b = pixels.data[ashOff + 2]!;
        isMolten = EMISSIVE_RGBS.has((r << 16) | (g << 8) | b);
      } else if (bankMask !== 0 && bank < 2.5) {
        [r, g, b] = LAVA_CRUST_J;
        isMolten = false;
      } else if (bankMask !== 0 && bank < 3.8) {
        [r, g, b] = LAVA_CRUST_K;
        isMolten = false;
      } else if (bankMask !== 0 && bank < 5.2) {
        [r, g, b] = LAVA_CRUST_L;
        isMolten = true;
      } else if (bankMask !== 0 && bank < 6.7) {
        [r, g, b] = LAVA_CRUST_M;
        isMolten = true;
      } else {
        r = pixels.data[flowOff]!;
        g = pixels.data[flowOff + 1]!;
        b = pixels.data[flowOff + 2]!;
        // Keep a warm orange transition near banks before bright yellow eddies.
        if (bankMask !== 0 && bank < 8.4 && r === 0xff && g >= 0x91) {
          [r, g, b] = LAVA_CRUST_N;
        }
        isMolten = EMISSIVE_RGBS.has((r << 16) | (g << 8) | b);
      }

      // Overlay ONLY the dark floating slag rock pixels from legacy volcano_design_sheet
      // lava frames, eliminating the flat #fb6b1d bright-orange checkerboard squares.
      if (rockPixels !== null && rockFrame !== null && isMolten && bank >= 2.8) {
        const roff = ((rockFrame.y + py) * rockPixels.width + (rockFrame.x + px)) * 4;
        const rr = rockPixels.data[roff]!;
        const rg = rockPixels.data[roff + 1]!;
        const rb = rockPixels.data[roff + 2]!;
        const ra = rockPixels.data[roff + 3]!;
        if (ra > 0 && !(rr === 0xfb && rg === 0x6b && rb === 0x1d)) {
          if (rr === 0xe8 && rg === 0x3b && rb === 0x3b) {
            [r, g, b] = LAVA_CRUST_K;
            isMolten = false;
          } else {
            // Map rock body to dark basalt slag crust matching Cinderwake's palette.
            r = 0x4b;
            g = 0x38;
            b = 0x45;
            isMolten = false;
          }
        }
      }

      // Bridge underpass soffit & parapet overhang shadows so lava visibly flows
      // beneath the stone bridge rather than stopping at a flat horizontal bank.
      if (mask.bridgeNorth && py <= 4) {
        const bankExtra = (hasW && px < 5) ? (5 - px) * 0.25 : (hasE && px > 10) ? (px - 10) * 0.25 : 0;
        const shadowRow = py - bankExtra;
        const t = shadowRow <= 0.5 ? 0.78 : shadowRow <= 1.5 ? 0.54 : shadowRow <= 2.5 ? 0.30 : shadowRow <= 3.5 ? 0.14 : 0;
        if (t > 0) {
          r = Math.round(r * (1 - t) + SOFFIT_SHADOW[0] * t);
          g = Math.round(g * (1 - t) + SOFFIT_SHADOW[1] * t);
          b = Math.round(b * (1 - t) + SOFFIT_SHADOW[2] * t);
          if (t >= 0.45) isMolten = false;
        }
      }
      if (mask.bridgeSouth && py >= 13) {
        const t = py === 15 ? 0.62 : py === 14 ? 0.32 : 0.14;
        r = Math.round(r * (1 - t) + SOFFIT_SHADOW[0] * t);
        g = Math.round(g * (1 - t) + SOFFIT_SHADOW[1] * t);
        b = Math.round(b * (1 - t) + SOFFIT_SHADOW[2] * t);
        if (t >= 0.45) isMolten = false;
      }

      out[outOff] = r;
      out[outOff + 1] = g;
      out[outOff + 2] = b;
      out[outOff + 3] = 255;
      emissive[idx] = isMolten ? 1 : 0;
    }
  }

  const built = makeCanvasSource(16, 16, out, emissive);
  if (built === null) return null;
  if (cache.size >= MAX_LAVA_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(cacheKey, built);
  return built;
}

// ---------------------------------------------------------------------------
// Cinderwake Lava Bridge Art (uses native masonry + quay stone palettes)
// ---------------------------------------------------------------------------

// Exact hex colors from masonry-overlay.palette.json and cinderwake-quay.palette.json
const BRIDGE_PALETTE: Readonly<Record<string, readonly [number, number, number, number]>> = {
  '.': [0, 0, 0, 0],
  // Masonry road slate-blue tones (masonry-overlay.palette.json)
  'j': [0x48, 0x44, 0x53, 0xff], // mortar
  'd': [0x52, 0x54, 0x62, 0xff], // shadow bevel
  'm': [0x78, 0x82, 0x8c, 0xff], // main brick face
  'h': [0x96, 0xa4, 0xab, 0xff], // highlight bevel
  'l': [0xb6, 0xb8, 0xb9, 0xff], // bright chip highlight
  's': [0x1d, 0x18, 0x28, 0x9c], // contact shadow
  // Parapet & abutment basalt-stone tones (cinderwake-quay.palette.json)
  'a': [0x21, 0x19, 0x25, 0xff], // deep outline
  'b': [0x39, 0x2f, 0x40, 0xff], // dark shadow stone
  'c': [0x54, 0x46, 0x57, 0xff], // recessed stone
  'e': [0x68, 0x59, 0x68, 0xff], // mid stone fascia
  'f': [0x81, 0x77, 0x83, 0xff], // dressed parapet top
  'g': [0x99, 0x91, 0x9a, 0xff], // lit coping bevel
  'k': [0xb6, 0xb0, 0xab, 0xff], // bright cap highlight
  'w': [0x7a, 0x46, 0x3b, 0xff], // subtle warm lava-bounce on arch underside
};

function renderPattern(rows: readonly string[]): AssetFrameSource | null {
  const height = rows.length;
  const width = rows[0]!.length;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = rows[y]!;
    for (let x = 0; x < width; x++) {
      const color = BRIDGE_PALETTE[row[x]!] ?? BRIDGE_PALETTE['.']!;
      const off = (y * width + x) * 4;
      rgba[off] = color[0];
      rgba[off + 1] = color[1];
      rgba[off + 2] = color[2];
      rgba[off + 3] = color[3];
    }
  }
  return makeCanvasSource(width, height, rgba);
}

/** Aligned bridge deck course matching tile_cf_masonry_overlay#0's 8px brick
 * rhythm (mortar on y=7 and y=15) with dressed stone abutment thresholds
 * seated directly between the north and south end newel posts. */
function bridgeDeckRow(y: number, side: 'west' | 'mid' | 'east'): string {
  const rowInCourse = y % 8;
  const stagger = y >= 8 ? 8 : 0;
  let line = '';
  for (let x = 0; x < 16; x++) {
    // Dressed transverse stone sill aligned with the end newel post centerline
    // (x=5..8 on west end, x=7..10 on east end) so approach bricks flow into
    // the post line and the bridge span begins cleanly past the gateposts.
    if (side === 'west' && x >= 5 && x <= 8) {
      if (rowInCourse === 7) line += 'j';
      else if (x === 5) line += 'j';
      else if (x === 6) line += rowInCourse === 0 ? 'l' : 'h';
      else if (x === 7) line += rowInCourse === 0 ? 'h' : rowInCourse === 6 ? 'd' : 'm';
      else line += 'd';
      continue;
    }
    if (side === 'east' && x >= 7 && x <= 10) {
      if (rowInCourse === 7) line += 'j';
      else if (x === 7) line += 'd';
      else if (x === 8) line += rowInCourse === 0 ? 'h' : rowInCourse === 6 ? 'd' : 'm';
      else if (x === 9) line += rowInCourse === 0 ? 'l' : 'h';
      else line += 'j';
      continue;
    }
    const u = (x + stagger) % 16;
    if (rowInCourse === 7 || u === 15) line += 'j';
    else if (rowInCourse === 6 || u === 14) line += 'd';
    else if (rowInCourse === 0 || u === 0) line += 'h';
    else if ((u === 1 && rowInCourse === 1) || (u === 9 && rowInCourse === 1)) line += 'l';
    else if (rowInCourse === 5) line += 'd';
    else line += 'm';
  }
  return line;
}

function bridgeSpanRows(side: 'west' | 'mid' | 'east'): string[] {
  return Array.from({ length: 16 }, (_, y) => bridgeDeckRow(y, side));
}

function bridgeNorthRailRows(side: 'west' | 'mid' | 'east'): string[] {
  // On end tiles, approach bricks extend cleanly to the end newel post (x=4 / x=11)
  // so no parapet stub overhangs past the gatepost behind the entrance torches.
  const deck = Array.from({ length: 16 }, (_, y) => bridgeDeckRow(y, side));
  const midParapet = [
    'bbbbbbbbbbbbbbbb',
    'bgggggggbggggggb',
    'cfffffffcffffffc',
    'ceeeeeecfeeeeeec',
    'bccccccacccccccb',
    'bbbbbbbbbbbbbbbb',
    'dddddddddddddddd',
    'jjjjjjjjjjjjjjjj',
  ];
  const rows: string[] = [];
  for (let y = 0; y < 8; y++) {
    const p = midParapet[y]!;
    const d = deck[y]!;
    if (side === 'west') {
      rows.push(d.slice(0, 4) + (y < 6 ? 'a' : d[4]!) + p.slice(5));
    } else if (side === 'east') {
      rows.push(p.slice(0, 11) + (y < 6 ? 'a' : d[11]!) + d.slice(12));
    } else {
      rows.push(p);
    }
  }
  for (let y = 8; y < 16; y++) rows.push(deck[y]!);
  return rows;
}

function bridgeSouthRailRows(side: 'west' | 'mid' | 'east', overLava: boolean): string[] {
  const deck = Array.from({ length: 16 }, (_, y) => bridgeDeckRow(y, side));
  const midParapet = [
    'bbbbbbbbbbbbbbbb',
    'bgggggggbggggggb',
    'cfffffffcffffffc',
    'ceeeeeecfeeeeeec',
    'bccccccacccccccb',
    'bbbbbbbbbbbbbbbb',
    overLava ? 'bewebbewebbewebb' : 'bccccbbccccbbccb',
    'aaaaaaaaaaaaaaaa',
  ];
  const rows: string[] = [];
  for (let y = 0; y < 8; y++) rows.push(deck[y]!);
  for (let y = 0; y < 8; y++) {
    const p = midParapet[y]!;
    const d = deck[8 + y]!;
    if (side === 'west') {
      rows.push(d.slice(0, 4) + 'a' + p.slice(5));
    } else if (side === 'east') {
      rows.push(p.slice(0, 11) + 'a' + d.slice(12));
    } else {
      rows.push(p);
    }
  }
  return rows;
}

/** Compact carved stone parapet newel post (end) or mid-span pier, seated
 * squarely on the north or south parapet coping without obstructing the center
 * bridge walkway (row y=201). Output is 16x32 matching prop_cf_quay_pile anchor [8,31]. */
function bridgeNewelPostRows(rail: 'north' | 'south', kind: 'end' | 'mid'): string[] {
  const empty = '................';
  const rows = Array<string>(32).fill(empty);
  const post = kind === 'end'
    ? [
        '....aaaaaaaa....',
        '...akggggggfa...',
        '...agffffffea...',
        '...afeffffeca...',
        '....acccccca....',
        '....abfeeeba....',
        '....abfeeeba....',
        '....abeedeba....',
        '....abeedeba....',
        '....acccccca....',
        '...abfeeeefba...',
        '...abccccccba...',
        '...abbbbbbbba...',
        '....aaaaaaaa....',
      ]
    : [
        '.....aaaaaa.....',
        '....agggggfa....',
        '....afffffea....',
        '....acccccca....',
        '.....afeeea.....',
        '.....afeeba.....',
        '.....aeecba.....',
        '....abfeeeba....',
        '....abccccba....',
        '....abbbbbba....',
        '.....aaaaaa.....',
      ];
  // North parapet coping sits at py=16..21; south parapet coping sits at py=24..29.
  // Align post base plinth cleanly onto its parapet so south posts never enter y-1.
  const bottomY = rail === 'north' ? 22 : 30;
  const topY = bottomY - post.length + 1;
  for (let i = 0; i < post.length; i++) {
    rows[topY + i] = post[i]!;
  }
  return rows;
}

/** Subtle stone abutment shadow replacing redundant road curbs directly behind
 * a north bridge parapet or in front of a south bridge parapet. On end tiles
 * the approach curb extends cleanly up to the gatepost centerline. */
function bridgeCurbApronRows(edge: 'north' | 'south', side: 'west' | 'mid' | 'east'): string[] {
  const empty = '................';
  const rows = Array<string>(16).fill(empty);
  const curbN = [
    'ssss',
    'hhhm',
    'hhhm',
    'dddj',
    'ssss',
  ];
  const curbS = [
    'ssss',
    'hhhm',
    'hhhm',
    'dddj',
    'ssss',
  ];
  if (edge === 'north') {
    rows[14] = '....ssssssssssss';
    rows[15] = '....ssssssssssss';
    if (side === 'mid') {
      rows[14] = 'ssssssssssssssss';
      rows[15] = 'ssssssssssssssss';
    } else if (side === 'west') {
      for (let i = 0; i < 5; i++) {
        rows[11 + i] = curbN[i]! + (i >= 3 ? 'ssssssssssss' : '............');
      }
    } else {
      rows[14] = 'ssssssssssss....';
      rows[15] = 'ssssssssssss....';
      for (let i = 0; i < 5; i++) {
        rows[11 + i] = (i >= 3 ? 'ssssssssssss' : '............') + curbN[i]!;
      }
    }
  } else {
    if (side === 'mid') {
      rows[0] = 'ssssssssssssssss';
      rows[1] = 'ssssssssssssssss';
    } else if (side === 'west') {
      for (let i = 0; i < 5; i++) {
        rows[i] = curbS[i]! + (i <= 1 ? 'ssssssssssss' : '............');
      }
    } else {
      for (let i = 0; i < 5; i++) {
        rows[i] = (i <= 1 ? 'ssssssssssss' : '............') + curbS[i]!;
      }
    }
  }
  return rows;
}

const bridgeSpriteCache = new Map<string, AssetFrameSource>();

function cachedBridgeSprite(key: string, build: () => string[]): AssetFrameSource | null {
  const existing = bridgeSpriteCache.get(key);
  if (existing !== undefined) return existing;
  const built = renderPattern(build());
  if (built !== null) bridgeSpriteCache.set(key, built);
  return built;
}

/** True when a `prop_cf_quay_pile` sits on a Cinderwake lava bridge parapet
 * (low stone newel post / pier that should not cast a 32px harbor-piling light
 * barrier across the bridge entrance). */
export function isCinderwakeBridgePost(
  records: MapObjectConnectionRecords,
  assetName: string,
  objectId: string,
  tileX: number,
  tileY: number,
): boolean {
  if (assetName !== 'prop_cf_quay_pile' || !objectId.startsWith('summit-') || !inside(tileX, tileY)) {
    return false;
  }
  const bridgeHere = cinderwakeTerrainTopology(records).bridge[gridIndex(tileX, tileY)]!;
  return bridgeHere === BRIDGE_NORTH_RAIL || bridgeHere === BRIDGE_SOUTH_RAIL;
}

/** Returns a presentation override for Cinderwake lava corners, lava bridge
 * deck/parapets/posts, and redundant road curbs directly behind bridge rails.
 * Returns `null` for all unrelated stamps so non-Cinderwake and harbor-quay
 * objects keep their original atlas sources untouched. */
export function cinderwakeTerrainOverrideSource(
  records: MapObjectConnectionRecords,
  assetName: string,
  frameIndex: number,
  layer: string,
  objectId: string,
  tileX: number,
  tileY: number,
  lookupAsset: (name: string) => LoadedAsset | undefined,
): AssetFrameSource | null {
  if (!objectId.startsWith('summit-') || !inside(tileX, tileY)) return null;

  const topology = cinderwakeTerrainTopology(records);
  const idx = gridIndex(tileX, tileY);

  // 1. Cinderwake lava river corners, inner notches, bridge underpasses & slag rocks
  if (layer === 'ground' && isCinderwakeLavaStamp(assetName, frameIndex)) {
    const geology = lookupAsset('tile_cf_cinder_geology');
    if (geology === undefined) return null;
    if (assetName === 'tile_cf_volcano_design_sheet') {
      const rockAsset = lookupAsset('tile_cf_volcano_design_sheet');
      return cinderwakeLavaFrameSource(
        geology,
        topology,
        tileX,
        tileY,
        rockAsset ? { asset: rockAsset, frameIndex } : undefined,
      );
    }
    return cinderwakeLavaFrameSource(geology, topology, tileX, tileY);
  }

  // 2. Cinderwake lava bridge center span
  if (layer === 'ground' && assetName === 'tile_cf_quay_span') {
    const side = frameIndex === 0 ? 'west' : frameIndex === 2 ? 'east' : 'mid';
    return cachedBridgeSprite(`span:${side}`, () => bridgeSpanRows(side));
  }

  // 3. Cinderwake lava bridge north & south parapets
  if (layer === 'ground' && assetName === 'tile_cf_quay_rail') {
    const bridgeHere = topology.bridge[idx]!;
    const westEnd = !inside(tileX - 1, tileY) || topology.bridge[gridIndex(tileX - 1, tileY)] !== bridgeHere;
    const eastEnd = !inside(tileX + 1, tileY) || topology.bridge[gridIndex(tileX + 1, tileY)] !== bridgeHere;
    const side = westEnd ? 'west' : eastEnd ? 'east' : 'mid';
    if (frameIndex === 0) {
      return cachedBridgeSprite(`rail:n:${side}`, () => bridgeNorthRailRows(side));
    }
    const overLava = inside(tileX, tileY + 1) && topology.lava[gridIndex(tileX, tileY + 1)] === 1;
    return cachedBridgeSprite(`rail:s:${side}:${+overLava}`, () => bridgeSouthRailRows(side, overLava));
  }

  // 4. Bridge parapet newel posts & piers (harbor quay pilings stay untouched!)
  if (assetName === 'prop_cf_quay_pile') {
    const bridgeHere = topology.bridge[idx]!;
    if (bridgeHere === BRIDGE_NORTH_RAIL || bridgeHere === BRIDGE_SOUTH_RAIL) {
      const rail = bridgeHere === BRIDGE_NORTH_RAIL ? 'north' : 'south';
      const kind = frameIndex === 1 ? 'end' : 'mid';
      return cachedBridgeSprite(`post:${rail}:${kind}`, () => bridgeNewelPostRows(rail, kind));
    }
  }

  // 5. Road curb directly flush behind north parapet or in front of south parapet
  if (layer === 'ground' && assetName === 'tile_cf_masonry_overlay') {
    if (frameIndex === 1 && inside(tileX, tileY + 1) && topology.bridge[gridIndex(tileX, tileY + 1)] === BRIDGE_NORTH_RAIL) {
      const westEnd = !inside(tileX - 1, tileY + 1) || topology.bridge[gridIndex(tileX - 1, tileY + 1)] !== BRIDGE_NORTH_RAIL;
      const eastEnd = !inside(tileX + 1, tileY + 1) || topology.bridge[gridIndex(tileX + 1, tileY + 1)] !== BRIDGE_NORTH_RAIL;
      const side = westEnd ? 'west' : eastEnd ? 'east' : 'mid';
      return cachedBridgeSprite(`curb:north:${side}`, () => bridgeCurbApronRows('north', side));
    }
    if (frameIndex === 3 && inside(tileX, tileY - 1) && topology.bridge[gridIndex(tileX, tileY - 1)] === BRIDGE_SOUTH_RAIL) {
      const westEnd = !inside(tileX - 1, tileY - 1) || topology.bridge[gridIndex(tileX - 1, tileY - 1)] !== BRIDGE_SOUTH_RAIL;
      const eastEnd = !inside(tileX + 1, tileY - 1) || topology.bridge[gridIndex(tileX + 1, tileY - 1)] !== BRIDGE_SOUTH_RAIL;
      const side = westEnd ? 'west' : eastEnd ? 'east' : 'mid';
      return cachedBridgeSprite(`curb:south:${side}`, () => bridgeCurbApronRows('south', side));
    }
  }

  return null;
}

const MASONRY = /^(?:tile_cf_(?:masonry_overlay|quay_)|prop_cinder_harbour_(?:floor|jetty_a))/;
/** Tiles of a map whose road or quay is laid out in stamps, not in the ground: 1 where masonry lies. Undefined where there is none. */
export function masonryStampTiles({ prefabs, objects }: MapObjectConnectionRecords, width: number, height: number): Uint8Array | undefined {
  const masonry = new Set(prefabs.filter(({ placements }) => placements.some(({ assetName }) => MASONRY.test(assetName))).map(({ id }) => id));
  if (masonry.size === 0) return undefined;
  const tiles = new Uint8Array(width * height);
  for (const { enabled, prefabId, tileX, tileY } of objects) if (enabled && masonry.has(prefabId) && tileX >= 0 && tileY >= 0 && tileX < width && tileY < height) tiles[tileY * width + tileX] = 1;
  return tiles;
}
