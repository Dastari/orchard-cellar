import type { Direction } from '@orchard/sim';
import { settledAppearance, type StoredPlayerAppearance } from '@orchard/sim/appearance';
import { artDetailVersion } from '../../art-density.js';
import type { LoadedAsset } from '../../assets.js';
import { paintUiCharacterPortrait } from '../components/character-portrait.js';
import { drawFigurePreview, heldItemLook, personLook, wardrobeArt, wardrobeFigures, wornItemLook, type WardrobeLook } from '../../wardrobe/index.js';
import { campCanvas, campPixels, type CampCanvas } from './brush.js';
import { mix } from './shapes.js';
import { lightCampFigure, solidBounds, type CampLight } from './light.js';

/** Every person of the camp's screens is drawn by `campFigure`, and nothing else here knows how a person is made: the
 * wardrobe dresses them, and until its sheets are here the kit's portrait painter draws the older person. */
export interface CampLooks extends StoredPlayerAppearance {
  /** Kinds of the things this character wears over the clothes. */
  readonly worn?: readonly string[];
  /** Kinds this character has at hand, the first ones first. One that the wardrobe can draw is held. */
  readonly held?: readonly string[];
}
const UNKNOWN_COLOUR = ['#3c3a46', '#6f6c7c', '#a09cac'] as const;
/** The dark, middle and light colour of a choice that is only a colour. Grey until the wardrobe's colours are here. */
export function lookColours(part: 'hairColour' | 'eyes', kind: string, { skin }: { readonly skin?: string }): readonly [string, string, string] {
  const colours = wardrobeArt.wardrobe?.colours;
  if (part === 'hairColour') { const ramp = colours?.hair[kind]; return ramp ? [`#${ramp[2]!}`, `#${ramp[4]!}`, `#${ramp[5]!}`] : UNKNOWN_COLOUR; }
  // `natural`: the eyes that belong to the skin
  const eye = colours?.eyes.colours[kind] ?? colours?.eyes.colours[colours.skin.tones[skin ?? '']?.eyes ?? ''];
  return eye ? [mix(`#${eye}`, '#000000', .45), `#${eye}`, mix(`#${eye}`, '#ffffff', .35)] : UNKNOWN_COLOUR;
}
/** What the figure wears and holds. */
export function dressed(looks: CampLooks): WardrobeLook {
  const worn = Object.fromEntries((looks.worn ?? []).flatMap(kind => { const piece = wornItemLook(kind); return piece ? [piece] : []; }));
  // An apple is held up to the mouth, which would hide the face of someone who only stands there.
  const held = looks.held?.map(heldItemLook).find(thing => thing !== undefined && thing.design !== 'apple');
  return { ...personLook(looks), worn, ...(held && { held }) };
}
export type CampArt = (name: string) => LoadedAsset | undefined;
export interface CampFigure {
  readonly canvas: CampCanvas; readonly size: number;
  /** Highest row with anything on it, in the figure's own pixels. */
  readonly top: number;
  /** All its art has arrived. */
  readonly whole: boolean;
}
/** A person stands on a cell of 64 by 64, round the 32 by 40 of the world's own, so hats and staffs have room. */
const CELL = 64;
/** The soles, on that cell. */
export const CAMP_SOLES = { x: 31.5, y: 39.4 } as const;
/** Where the upper body ends: everything above it sinks with a breath. */
export const CAMP_BELT = 34.4;

const figures = new Map<string, CampFigure>();
/** Pixels of all the figures that are kept: enough for every screen, and little memory on a phone. */
const KEPT_PIXELS = 9_000_000;
let kept = 0;
/** A person `scale` picture pixels to one of the cell's, in the light of its place or as it is. Null until the art is there. */
export function campFigure(looks: CampLooks, facing: Direction, scale: number, art: CampArt, light?: CampLight | 'moonlight'): CampFigure | null {
  const key = JSON.stringify([looks, facing, scale, light, artDetailVersion()]), known = figures.get(key);
  if (known !== undefined) { figures.delete(key); figures.set(key, known); return known; }
  const size = CELL * scale, { canvas, context } = campCanvas(size, size);
  // art arrives piece by piece: what is drawn before all of it is there is shown, but not kept
  let missing = false;
  const box = { x: 16 * scale, y: 8 * scale, width: 32 * scale, height: 40 * scale };
  if (!drawFigurePreview(context, wardrobeFigures, dressed(looks), facing, box))
    paintUiCharacterPortrait(context, settledAppearance(looks), facing, box, name => { const asset = art(name); missing ||= asset === undefined; return asset; });
  const image = campPixels(context, size, size), [, top, , bottom] = solidBounds(image);
  if (bottom <= top) return null;
  if (light !== undefined) {
    const data = context.createImageData(size, size);
    data.data.set(light === 'moonlight' ? moonlit(image.data, size) : lightCampFigure(image, light));
    context.putImageData(data, 0, 0);
  }
  const figure = { canvas, size, top, whole: !missing };
  if (missing) return figure;
  figures.set(key, figure); kept += size * size;
  for (const [old, { size: its }] of figures) { if (kept <= KEPT_PIXELS) break; figures.delete(old); kept -= its * its; }
  return figure;
}

/** Somebody who has left but can come back: only moonlight, half of what stands behind shows through. */
function moonlit(data: Uint8ClampedArray, size: number): Uint8ClampedArray {
  const steps = [[29, 44, 92], [60, 90, 156], [111, 152, 216], [169, 205, 246], [226, 240, 255]] as const, out = new Uint8ClampedArray(data.length);
  const there = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && data[(y * size + x) * 4 + 3] === 255;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    if (!there(x, y)) continue;
    const at = (y * size + x) * 4, edge = !there(x - 1, y) || !there(x + 1, y) || !there(x, y - 1) || !there(x, y + 1);
    const lightness = (.3 * data[at]! + .59 * data[at + 1]! + .11 * data[at + 2]!) / 255;
    out.set(edge ? [207, 226, 255] : steps[Math.min(4, Math.floor(lightness * 5.4))]!, at); out[at + 3] = edge ? 178 : 128;
  }
  return out;
}
const outlines = new Map<string, CampCanvas>();
/** Nobody yet: the outline of somebody at the free place. */
export function campShade(scale: number, art: CampArt, looks: CampLooks): CampCanvas | null {
  const figure = campFigure(looks, 'down', scale, art);
  if (figure === null) return null;
  const key = `${scale}:${artDetailVersion()}`, known = outlines.get(key);
  if (known !== undefined) return known;
  const { size } = figure, source = campPixels(figure.canvas.getContext('2d') as CanvasRenderingContext2D, size, size).data;
  const { canvas, context } = campCanvas(size, size), data = context.createImageData(size, size);
  const there = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && source[(y * size + x) * 4 + 3] === 255;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const at = (y * size + x) * 4;
    if (there(x, y)) data.data.set(there(x - 2, y - 2) ? [95, 134, 216, 107] : [212, 228, 255, 153], at);
    else if (there(x - 1, y) || there(x + 1, y) || there(x, y - 1) || there(x, y + 1)) data.data.set((x + y) % 9 < 6 ? [255, 227, 154, 255] : [11, 10, 24, 255], at);
  }
  context.putImageData(data, 0, 0);
  if (figure.whole) outlines.set(key, canvas);
  return canvas;
}
