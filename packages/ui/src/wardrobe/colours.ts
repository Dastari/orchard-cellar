import type { WardrobeColours } from './catalogue.js';

/** `RRGGBB` as one little-endian RGBA pixel of a `Uint32Array`. */
export function pixelColour(hex: string): number {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return (0xff000000 | (value & 255) << 16 | (value & 0xff00) | value >>> 16) >>> 0;
}
const ROLES = ['main', 'trim', 'accent', 'lining'] as const;
const DEFAULT_TIE = 'cloth.red';
/** Appended to a tint: a light that is not burning. */
export const UNLIT = '+unlit';
function unlit(colour: number): number {
  const red = colour & 255, green = colour >>> 8 & 255, blue = colour >>> 16 & 255, grey = red * .2126 + green * .7152 + blue * .0722;
  const dim = (value: number): number => Math.round((grey + (value - grey) * .55) * .42);
  return (0xff000000 | dim(blue) << 16 | dim(green) << 8 | dim(red)) >>> 0;
}

/**
 * Recolours a sheet's palette by exact exchange: seven key colours of a part become the seven steps of a material.
 * No colour is ever calculated. `tint` is one of
 *   `way:metal.steel/wood.oak/cloth.red/-`, `hair:brown/cloth.red` (hair and its ribbon), `skin:deep/hazel`, or empty,
 * each optionally followed by `+unlit`.
 */
export function tintPalette(palette: Uint32Array, tint: string, colours: WardrobeColours): Uint32Array {
  const swap = new Map<number, number>();
  const exchange = (from: readonly string[], to: readonly string[] | undefined): void => {
    if (to !== undefined) from.forEach((key, index) => { if (to[index] !== undefined) swap.set(pixelColour(key), pixelColour(to[index]!)); });
  };
  const dark = tint.endsWith(UNLIT), text = dark ? tint.slice(0, -UNLIT.length) : tint, colon = text.indexOf(':');
  const kind = text.slice(0, colon), value = text.slice(colon + 1);
  if (kind === 'way') value.split('/').forEach((entry, index) => {
    const [material, name] = entry.split('.');
    if (index < ROLES.length && material !== undefined && name !== undefined) exchange(colours.keys[ROLES[index]!], colours.ramps[material]?.[name]);
  });
  else if (kind === 'hair') {
    const [colour, tie] = value.split('/') as [string, string | undefined], [material, name] = (tie ?? DEFAULT_TIE).split('.') as [string, string];
    exchange(colours.keys.hair, colours.hair[colour] ?? colours.hair['brown']); exchange(colours.keys.trim, colours.ramps[material]?.[name]);
  }
  else if (kind === 'skin') {
    const [name, eyes] = value.split('/') as [string, string | undefined], tone = colours.skin.tones[name] ?? colours.skin.tones['light'];
    exchange(colours.skin.key, tone?.ramp);
    const iris = (eyes ? colours.eyes.colours[eyes] : undefined) ?? (tone && (colours.eyes.colours[tone.eyes] ?? tone.eyes));
    if (iris !== undefined) exchange([colours.eyes.key], [iris]);
  }
  return palette.map(colour => {
    if (colour === 0) return 0;
    const changed = swap.get(colour) ?? colour; return dark ? unlit(changed) : changed;
  });
}
/** Whether a stored colour choice names materials that exist. Used before an unknown value reaches a sheet. */
export function knownWay(way: string, colours: WardrobeColours): boolean {
  const parts = way.split('/');
  return parts.length === ROLES.length && parts.every(part => {
    if (part === '-') return true;
    const [material, name] = part.split('.'); return material !== undefined && name !== undefined && colours.ramps[material]?.[name] !== undefined;
  });
}
