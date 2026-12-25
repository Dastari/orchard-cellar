import type { ContentRegistry } from './content/registry.js';
import type { PlayerAppearanceCatalogDefinition } from './content/loadout-definition.js';
import { activeNewPlayerLoadout } from './new-player-loadout.js';
import { APPEARANCE_FIELDS, OLD_HAIR_KINDS, PLAIN_TRAITS, type PlayerAppearanceSelection } from './stored-appearance.js';

export {
  APPEARANCE_FIELDS, PLAIN_TRAITS, sameAppearance, settledAppearance, type PlayerAppearanceSelection, type StoredPlayerAppearance,
} from './stored-appearance.js';

/**
 * The choices a player has, or null without an active new-player loadout. Content from before the wardrobe names the
 * old hair kinds and no traits: it gives the matching styles and colours, and only the plain trait of everything else.
 */
export function runtimePlayerAppearanceCatalog(
  registry: Pick<ContentRegistry, 'loadouts'>,
): PlayerAppearanceChoices | null {
  const authored = activeNewPlayerLoadout(registry)?.appearance;
  if (authored === undefined) return null;
  const unique = (values: readonly string[]): readonly string[] => [...new Set(values)];
  return {
    hairKinds: unique(authored.hairKinds.map((kind) => OLD_HAIR_KINDS.get(kind)?.[0] ?? kind)),
    shirtKinds: authored.shirtKinds,
    pantsKinds: authored.pantsKinds,
    shoesKinds: authored.shoesKinds,
    hairColours: authored.hairColours ?? unique([PLAIN_TRAITS.hairColour, ...authored.hairKinds.flatMap((kind) => OLD_HAIR_KINDS.get(kind)?.[1] ?? [])]),
    skins: authored.skins ?? [PLAIN_TRAITS.skin],
    eyes: authored.eyes ?? [PLAIN_TRAITS.eyes],
    beards: authored.beards ?? [PLAIN_TRAITS.beard],
  };
}
export type PlayerAppearanceChoices = Required<PlayerAppearanceCatalogDefinition>;
/** Which list of the catalogue a name comes from. */
export const APPEARANCE_CHOICES = Object.freeze({
  hairKind: 'hairKinds', shirtKind: 'shirtKinds', pantsKind: 'pantsKinds', shoesKind: 'shoesKinds',
  hairColour: 'hairColours', skin: 'skins', eyes: 'eyes', beard: 'beards',
} as const satisfies Readonly<Record<keyof PlayerAppearanceSelection, keyof PlayerAppearanceChoices>>);

/** Whether every name of a settled appearance is one the catalogue offers. */
export function isPlayerAppearanceSelection(catalog: PlayerAppearanceChoices, value: PlayerAppearanceSelection): boolean {
  return APPEARANCE_FIELDS.every((field) => catalog[APPEARANCE_CHOICES[field]].includes(value[field]));
}

function saltedHash(value: string, salt: number): number {
  let hash = (0x811c9dc5 ^ salt) >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  return hash >>> 0;
}

function pick(values: readonly string[], identityHex: string, salt: number): string {
  return values[saltedHash(identityHex.toLowerCase(), salt) % values.length]!;
}
/** Colours that a character has only by choice. */
const DYED_HAIR: readonly string[] = ['teal', 'rose'];
/** The plain name when it is offered, else the first one. */
function plain(values: readonly string[], name: string): string {
  return values.includes(name) ? name : values[0]!;
}

/**
 * Generates a stable initial look for a player identity. Persistence remains
 * the authority; using the identity as entropy makes creation deterministic if
 * a connection transaction is retried and does not expose a reroll endpoint.
 */
export function generatePlayerAppearance(
  catalog: PlayerAppearanceChoices,
  identityHex: string,
): PlayerAppearanceSelection {
  const grown = catalog.hairColours.filter((colour) => !DYED_HAIR.includes(colour));
  return {
    hairKind: pick(catalog.hairKinds, identityHex, 0x1f123bb5),
    shirtKind: pick(catalog.shirtKinds, identityHex, 0x5f356495),
    pantsKind: pick(catalog.pantsKinds, identityHex, 0x2d83cdac),
    shoesKind: pick(catalog.shoesKinds, identityHex, 0x769c33b1),
    hairColour: pick(grown.length > 0 ? grown : catalog.hairColours, identityHex, 0x3b9f02d7),
    skin: pick(catalog.skins, identityHex, 0x64c1e8a3),
    eyes: plain(catalog.eyes, PLAIN_TRAITS.eyes),
    beard: plain(catalog.beards, PLAIN_TRAITS.beard),
  };
}
