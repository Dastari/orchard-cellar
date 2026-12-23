/**
 * The checks of the Art Bible (wiki: Art/Art Bible/Checking New Art). Only what a program can judge without mistakes:
 * form, scale, repetition and mood stay with the eye.
 */
import type { DecodedPng } from './png.js';

export interface BibleRamps {
  readonly light: { readonly groundShadow: string };
  readonly ramps: Readonly<Record<string, { readonly use: string; readonly steps: readonly string[] }>>;
}
export interface BibleOffenders {
  /** Standing things with too much vivid colour. The list may only get shorter. */
  readonly vivid: readonly string[];
  /** Standing things that are vivid on purpose, with the reason. */
  readonly vividOnPurpose: Readonly<Record<string, string>>;
  /** Things that can cover a whole player and do not state which part is above people's heads (`under`). The list may only get shorter. */
  readonly hides: readonly string[];
}
export interface PictureFacts { readonly solid: number; readonly partial: number; readonly black: number; readonly vivid: number }

export const VIVID_LIMIT = 0.15;
/** OKLab chroma from which a colour counts as vivid. */
export const VIVID_CHROMA = 0.13;
const GROUND_SHADOW = 0x64;

const linear = Array.from({ length: 256 }, (_, value) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
export function chroma(red: number, green: number, blue: number): number {
  const r = linear[red]!, g = linear[green]!, b = linear[blue]!;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return Math.hypot(1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s);
}

/** `partial` counts pixels that are neither solid, nor clear, nor the ground shadow. */
export function pictureFacts({ rgba }: Pick<DecodedPng, 'rgba'>): PictureFacts {
  let solid = 0, partial = 0, black = 0, vivid = 0;
  const known = new Map<number, boolean>();
  for (let at = 0; at < rgba.length; at += 4) {
    const alpha = rgba[at + 3]!;
    if (alpha === 0) continue;
    const colour = (rgba[at]! << 16) | (rgba[at + 1]! << 8) | rgba[at + 2]!;
    if (alpha !== 255) {
      if (alpha !== GROUND_SHADOW || colour !== 0) partial += 1;
      continue;
    }
    solid += 1;
    if (colour === 0) black += 1;
    let strong = known.get(colour);
    if (strong === undefined) known.set(colour, strong = chroma(rgba[at]!, rgba[at + 1]!, rgba[at + 2]!) > VIVID_CHROMA);
    if (strong) vivid += 1;
  }
  return { solid, partial, black, vivid: solid === 0 ? 0 : vivid / solid };
}

/** Buildings, fences, furniture, village things and trees. Not ground, water, small plants, ore, creatures, pictures or interface. */
export function isStandingThing(folder: string, name: string): boolean {
  if (/^(tile|nature|crop|resource)_|_willow_bank_|_waterfall$/.test(name)) return false;
  return folder === 'structures' || folder === 'village' || (folder === 'nature' && name.startsWith('tree_'));
}

export function rampFaults(ramps: BibleRamps['ramps']): string[] {
  return Object.entries(ramps).flatMap(([name, { steps }]) => {
    const faults: string[] = [];
    if (steps.length < 5 || steps.length > 8) faults.push(`ramp ${name} has ${steps.length} steps; 5 to 8 are allowed`);
    if (steps.some(step => !/^#[0-9a-f]{6}$/.test(step))) return [...faults, `ramp ${name} has a step that is not #rrggbb`];
    const light = steps.map(step => [1, 3, 5].reduce((sum, at, index) => sum + parseInt(step.slice(at, at + 2), 16) * [0.2126, 0.7152, 0.0722][index]!, 0));
    if (light.some((value, index) => index > 0 && value <= light[index - 1]!)) faults.push(`ramp ${name} does not get lighter with each step`);
    return faults;
  });
}

/** `vivid` holds the share of vivid colour of every standing thing. */
export function vividFaults(vivid: ReadonlyMap<string, number>, { vivid: known, vividOnPurpose }: BibleOffenders): { readonly faults: string[]; readonly mended: string[] } {
  const listed = new Set(known), over = [...vivid].filter(([name, share]) => share > VIVID_LIMIT && !(name in vividOnPurpose));
  const still = new Set(over.map(([name]) => name));
  return {
    faults: over.filter(([name]) => !listed.has(name)).map(([name, share]) => `${name}: ${Math.round(share * 100)} % vivid colour; at most ${VIVID_LIMIT * 100} % for standing things`),
    mended: known.filter(name => !still.has(name)),
  };
}

/** `hides` holds the place behind each thing where it covers a whole player. */
export function hidingFaults(hides: ReadonlyMap<string, { readonly at: readonly [number, number] }>, { hides: known }: BibleOffenders): { readonly faults: string[]; readonly mended: string[] } {
  return {
    faults: [...hides].filter(([name]) => !known.includes(name)).map(([name, { at }]) => `${name}: it covers a whole player at ${at.join(', ')}; state the part above as an \`under\` area in content/object-bounds.json`),
    mended: known.filter(name => !hides.has(name)),
  };
}
