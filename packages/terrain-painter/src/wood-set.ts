import type { WoodPicture, WoodPlant, WoodSet, WoodTree } from './wood/woodsquare.mjs';

/** What stands beside a sheet of trees (`wood/data/<kind>.json`). A picture is given as place and size in the sheet, then place and size of the full picture it was cut from. */
export interface WoodSheet {
  readonly kind: string;
  readonly plan?: readonly unknown[];
  readonly mood: Readonly<Record<string, unknown>>;
  /** A colour, then the steps of its ramp down into the dark. */
  readonly ramps: readonly (readonly number[])[];
  readonly pictures: readonly (readonly number[])[];
  readonly trees: readonly (Omit<WoodTree, 'trunk' | 'crown'> & { readonly trunk: number; readonly crown: number })[];
  readonly low: readonly (Omit<WoodPlant, 'im'> & { readonly im: number })[];
  readonly bush: readonly (Omit<WoodPlant, 'im'> & { readonly im: number })[];
}

/**
 * Reads the one form of PNG the sheets have: a list of colours, one byte a pixel, no line filter. A canvas would round the few half clear pixels,
 * and then two browsers could paint two different forests.
 */
async function readSheet(bytes: Uint8Array): Promise<WoodPicture> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), parts: Uint8Array<ArrayBuffer>[] = [];
  let width = 0, height = 0, colours = new Uint8Array(0), clear = new Uint8Array(0);
  for (let at = 8; at + 12 <= bytes.byteLength;) {
    const length = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8)), body = bytes.slice(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8); height = view.getUint32(at + 12);
      if (body[8] !== 8 || body[9] !== 3 || body[12] !== 0) throw new Error('wood_sheet_form');
    } else if (type === 'PLTE') colours = body; else if (type === 'tRNS') clear = body; else if (type === 'IDAT') parts.push(body);
    at += length + 12;
  }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  if (width === 0 || raw.length !== (width + 1) * height) throw new Error('wood_sheet_form');
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    if (raw[y * (width + 1)] !== 0) throw new Error('wood_sheet_form');
    for (let x = 0; x < width; x += 1) {
      const colour = raw[y * (width + 1) + 1 + x]!, alpha = clear[colour] ?? 255, to = (y * width + x) * 4;
      if (alpha === 0) continue;
      data[to] = colours[colour * 3]!; data[to + 1] = colours[colour * 3 + 1]!; data[to + 2] = colours[colour * 3 + 2]!; data[to + 3] = alpha;
    }
  }
  return { width, height, data };
}

/** The trees of one kind, from its two files. The painter only borrows them: read once, use for every square. */
export async function readWoodSet(png: Uint8Array, sheet: WoodSheet): Promise<WoodSet> {
  const from = await readSheet(png);
  const pictures = sheet.pictures.map((place): WoodPicture => {
    const [sheetX, sheetY, w, h, x, y, width, height] = place as [number, number, number, number, number, number, number, number], data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < h; row += 1) {
      const start = ((sheetY + row) * from.width + sheetX) * 4;
      data.set(from.data.subarray(start, start + w * 4), ((y + row) * width + x) * 4);
    }
    return { width, height, data };
  });
  const plant = ({ im, ...rest }: WoodSheet['low'][number]): WoodPlant => ({ ...rest, im: pictures[im]! });
  const split = (colour: number): readonly number[] => [colour >> 16, colour >> 8 & 255, colour & 255];
  return {
    ...(sheet.plan === undefined ? {} : { plan: sheet.plan }),
    mood: { ...sheet.mood, ...(sheet.ramps.length === 0 ? {} : { ramps: new Map(sheet.ramps.map(([colour, ...steps]) => [colour, steps.map(split)])) }) },
    trees: sheet.trees.map(({ trunk, crown, ...rest }): WoodTree => ({ ...rest, trunk: pictures[trunk] ?? null, crown: pictures[crown] ?? null })),
    low: sheet.low.map(plant), bush: sheet.bush.map(plant),
  };
}
