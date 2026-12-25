import { wardrobeArt } from '../../../wardrobe/index.js';
import { mix } from '../../camp/shapes.js';
import type { LooksColourPart } from './choices.js';

const UNKNOWN_COLOUR = ['#3c3a46', '#6f6c7c', '#a09cac'] as const;
/** The dark, middle and light colour of a choice that is only a colour. Grey until the wardrobe's colours are here. */
export function lookColours(part: LooksColourPart, kind: string, { skin }: { readonly skin?: string | undefined }): readonly [string, string, string] {
  const colours = wardrobeArt.wardrobe?.colours;
  if (part === 'hairColour') { const ramp = colours?.hair[kind]; return ramp ? [`#${ramp[2]!}`, `#${ramp[4]!}`, `#${ramp[5]!}`] : UNKNOWN_COLOUR; }
  // `natural`: the eyes that belong to the skin
  const eye = colours?.eyes.colours[kind] ?? colours?.eyes.colours[colours.skin.tones[skin ?? '']?.eyes ?? ''];
  return eye ? [mix(`#${eye}`, '#000000', .45), `#${eye}`, mix(`#${eye}`, '#ffffff', .35)] : UNKNOWN_COLOUR;
}
