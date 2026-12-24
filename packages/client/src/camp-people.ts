import { characterRestoreMicrosLeft, HOTBAR_SLOT_COUNT, skillLevelForExperience, type ItemStack, type SkillTrack } from '@orchard/sim';
import { settledAppearance } from '@orchard/sim/appearance';
import type { CampCharacter, CampHero, CampLooks as CampPersonLooks, CampSheet } from '@orchard/ui/camp';
import type { CampLooks, CampRows } from './net/camp-connection.js';

/** The account's rows in the words of the choosing screen. */
const SKILLS: readonly { readonly track: SkillTrack; readonly name: string; readonly title: string }[] = [
  { track: 'farming', name: 'Farming', title: 'Farmer' }, { track: 'magic', name: 'Magic', title: 'Mage' },
  { track: 'explorer', name: 'Journeyman', title: 'Explorer' }, { track: 'combat', name: 'Combat', title: 'Fighter' },
  { track: 'industry', name: 'Industry', title: 'Engineer' },
];
/** Index of the equipment cell, in the order the page shows them. */
const WORN = [
  { slot: 'head', label: 'Head', index: 1 }, { slot: 'body', label: 'Body', index: 9 }, { slot: 'hands', label: 'Hands', index: 6 },
  { slot: 'legs', label: 'Legs', index: 7 }, { slot: 'feet', label: 'Feet', index: 8 }, { slot: 'neck', label: 'Neck', index: 0 },
  { slot: 'watch', label: 'Watch', index: 2 }, { slot: 'main_hand', label: 'Main hand', index: 3 }, { slot: 'off_hand', label: 'Off hand', index: 5 },
  { slot: 'backpack', label: 'Pack', index: 4 },
] as const;
const DAY = 86_400_000;
export const PLAIN_LOOKS: CampLooks = settledAppearance({ hairKind: 'mop', shirtKind: 'farmer_white_brown', pantsKind: 'farmer_blue', shoesKind: 'brown' });

/** How long ago, as one would say it. */
export function seenWords(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000), hours = Math.floor(minutes / 60), days = Math.floor((now - at) / DAY);
  if (minutes < 2) return 'Just now';
  if (minutes < 60) return `${minutes} minutes ago`;
  if (hours < 24) return hours === 1 ? 'An hour ago' : `${hours} hours ago`;
  if (days === 1) return 'Yesterday';
  if (days < 60) return `${days} days ago`;
  return `${Math.floor(days / 30)} months ago`;
}
/** What a character is seen with at the fire: what it wears, and the first thing at hand. */
const gearOf = ({ worn, held }: CampRows['sheets'][number]): Pick<CampPersonLooks, 'worn' | 'held'> =>
  ({ worn: worn.map(({ itemKind }) => itemKind), held: [...held].sort((a, b) => a.slot - b.slot).map(({ itemKind }) => itemKind) });
const placeWords = (place: string): string => place === 'farm' ? 'On the farm' : place;

/** Everybody who can be played, then everybody who can still be brought back. A character without a name was never made. */
export function campPeople(rows: CampRows, elsewhere: boolean, now: number): readonly CampCharacter[] {
  const nowMicros = BigInt(now) * 1000n;
  const people = rows.characters.filter(({ nameChosen }) => nameChosen).flatMap(row => {
    const mine = (other: { readonly identity: typeof row.identity }): boolean => other.identity.isEqual(row.identity);
    const deletedAtMicros = row.deletedAt?.microsSinceUnixEpoch;
    const left = characterRestoreMicrosLeft({ number: row.number, name: row.displayName, deletedAtMicros }, nowMicros);
    if (deletedAtMicros !== undefined && left === 0n) return [];
    const appearance = rows.appearances.find(mine), sheet = rows.sheets.find(mine), tracks = rows.skillTracks.filter(mine);
    const skills = SKILLS.map(skill => ({ ...skill, level: skillLevelForExperience(tracks.find(({ track }) => track === skill.track)?.experience ?? 0n) }));
    const best = skills.reduce((most, skill) => skill.level > most.level ? skill : most);
    const stack = (item: { readonly itemKind: string; readonly quantity?: number } | undefined): ItemStack | null => item ? { itemKind: item.itemKind, quantity: item.quantity ?? 1 } : null;
    const page: CampSheet | undefined = sheet && {
      health: [sheet.health, sheet.healthMax], vigour: [sheet.vigour, sheet.vigourMax], hunger: [sheet.hunger, sheet.hungerMax], purse: sheet.balanceBronze,
      skills: skills.map(({ name, level, track }) => ({ name, level, picture: `icon_skill_${track}_root` })),
      held: Array.from({ length: HOTBAR_SLOT_COUNT }, (_, slot) => stack(sheet.held.find(item => item.slot === slot))),
      worn: WORN.map(({ slot, label, index }) => ({ slot, label, stack: stack(sheet.worn.find(item => item.slot === index)) })),
    };
    const person: CampCharacter = {
      number: row.number, name: row.displayName, level: best.level, title: best.title, looks: { ...settledAppearance(appearance ?? PLAIN_LOOKS), ...(sheet && gearOf(sheet)) },
      where: placeWords(sheet?.place ?? ''),
      seen: row.lastEnteredAt ? seenWords(Number(row.lastEnteredAt.microsSinceUnixEpoch / 1000n), now) : page ? 'A while ago' : 'Never played',
      ...(deletedAtMicros !== undefined && { daysLeft: Math.max(1, Math.ceil(Number(left / 1000n) / DAY)) }),
      ...(elsewhere && row.played && deletedAtMicros === undefined && { away: true }), ...(page && { sheet: page }),
    };
    return [person];
  });
  return people.toSorted((a, b) => Number(a.daysLeft !== undefined) - Number(b.daysLeft !== undefined) || a.number - b.number);
}

/** Who was in the world last, so that one press is enough to go on. */
export function lastPlayed(rows: CampRows): number | undefined {
  const living = rows.characters.filter(({ nameChosen, deletedAt }) => nameChosen && deletedAt === undefined);
  const when = ({ lastEnteredAt }: (typeof living)[number]): bigint => lastEnteredAt?.microsSinceUnixEpoch ?? -1n;
  return living.reduce<(typeof living)[number] | undefined>((last, row) => last === undefined || when(row) > when(last) || when(row) === when(last) && row.played && !last.played ? row : last, undefined)?.number;
}

export const heroOf = ({ looks, name, where }: CampCharacter): CampHero =>
  ({ looks, name, line: where === 'On the farm' ? 'To the farm' : where === '' ? 'To your island' : `To ${where.replace(/^The /u, 'the ')}` });

const REFUSALS: readonly (readonly [code: string, words: string])[] = [
  ['disconnected', 'The server did not answer. Try again in a moment.'],
  ['combat_recovery', 'This one is in a fight right now. Try again in a moment.'],
  ['character_in_world', 'Somebody is playing this one right now.'],
  ['character_limit', 'All places are in use.'],
  ['character_numbers_used_up', 'This account cannot have more new characters.'],
  ['character_restore_expired', 'The thirty days are over.'],
  ['character_deleted', 'This one was deleted.'], ['character_not_found', 'This one is not there any more.'],
  ['character_not_deleted', 'This one is back already.'],
  ['character_name_mismatch', 'The name was not the same.'],
  ['invalid_appearance', 'These looks are not to be had any more. Choose others.'],
  ['authentication', 'Sign in again to go on.'],
];
export const nameIsTaken = (error: unknown): boolean => String(error).includes('display_name_taken');
/** What the server refused, for people. */
export function refusalWords(error: unknown): string {
  const code = String(error);
  return REFUSALS.find(([part]) => code.includes(part))?.[1] ?? 'Something went wrong. Please try again.';
}
