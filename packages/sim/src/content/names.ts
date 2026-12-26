import type { MapRegion } from '../map-regions.js';
import blocked from './blocked-names.json' with { type: 'json' };
import type { SupportedContentDefinition } from './definitions.js';
import { fillNames, nameReference, readNameReferences, spelledNames, textsIn, withName, writtenName } from './name-references.js';

/**
 * Everything of the game that has a name, in one list, and what another name would do. Knows nothing of a page: Cellar
 * Studio and the developer mode inside the game both show it. Design: wiki `Systems/Names in Texts`.
 */
export type NameGroup = 'people' | 'creatures' | 'items' | 'places' | 'regions' | 'guilds';
export const NAME_GROUPS: readonly NameGroup[] = ['people', 'creatures', 'items', 'places', 'regions', 'guilds'];
export interface NamedThing {
  readonly id: string; readonly group: NameGroup;
  /** What kind of thing it is, by its definition: `npc`, `item`, `space`, or `region` for a name on the map. */
  readonly kind: string;
  /** As a player reads it. */
  readonly name: string;
  /** What people call somebody whose name has more than one word. */
  readonly short?: string;
  /** The name of their family, for a person who has one. */
  readonly family?: string;
  /** The ids whose names are inside this one, such as the farmer in the name of the farm. */
  readonly follows: readonly string[];
}
type Definitions = ReadonlyMap<string, SupportedContentDefinition>;
type NamedRegion = Pick<MapRegion, 'id' | 'name' | 'kind'>;

/** Under which heading a definition stands, or null when it is not on the list. A horse is somebody's `npc:` too, and a boat is a thing. */
export function nameGroup(entry: SupportedContentDefinition): NameGroup | null {
  if ((entry as { readonly retired?: boolean }).retired === true) return null;
  switch (entry.kind as string) {
    case 'npc': { const { mount } = entry as Extract<SupportedContentDefinition, { kind: 'npc' }>; return mount === undefined ? 'people' : mount.adapter === 'boat' ? 'items' : 'creatures'; }
    case 'creature': case 'enemy': return 'creatures';
    case 'item': return 'items';
    case 'place': case 'space': case 'zone': return 'places';
    case 'guild': return 'guilds';
    default: return null;
  }
}
/** Everything with a name, by heading and then by name. Animals have only a kind and no name yet, so they are not here. */
export function namedThings(definitions: Definitions, regions: readonly NamedRegion[] = []): readonly NamedThing[] {
  const found: NamedThing[] = regions.filter(({ name }) => name !== '').map(({ id, name }) => ({ id: `region:${id}`, group: 'regions', kind: 'region', name, follows: [] }));
  for (const entry of definitions.values()) {
    const group = nameGroup(entry), written = writtenName(entry); if (group === null || written === undefined) continue;
    const { shortName: short, familyName: family } = entry as { readonly shortName?: string; readonly familyName?: string };
    found.push({ id: entry.id, group, kind: entry.kind, name: fillNames(written, definitions), ...(short === undefined ? {} : { short }), ...(family === undefined ? {} : { family }), follows: readNameReferences(written).map(({ id }) => id) });
  }
  const order = new Map(NAME_GROUPS.map((group, at) => [group, at]));
  return found.sort((a, b) => order.get(a.group)! - order.get(b.group)! || a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id));
}

// ---------- where a name is read ----------
/** One text that a name stands in: which definition has it, and where in it. */
export interface NameUse { readonly definition: string; readonly path: string; readonly text: string }
/** Every text a name is filled into, by the id of the name. The name of a farm that holds the name of the farmer counts for both. */
export function nameUses(definitions: Definitions): ReadonlyMap<string, readonly NameUse[]> {
  const uses = new Map<string, NameUse[]>();
  for (const entry of definitions.values()) for (const [path, text] of textsIn(entry)) {
    if (!text.includes('{')) continue;
    const reached = new Set<string>(), next = [...readNameReferences(text)];
    for (const { id, form } of next) { if (reached.has(id)) continue; reached.add(id); next.push(...readNameReferences(writtenName(definitions.get(id), form) ?? '')); }
    for (const id of reached) { const list = uses.get(id); if (list) list.push({ definition: entry.id, path, text }); else uses.set(id, [{ definition: entry.id, path, text }]); }
  }
  return uses;
}
/** Texts that spell the name of a person by hand. They keep the old name, so whoever renames must know of them. */
export function nameSpelledByHand(definitions: Definitions): ReadonlyMap<string, number> {
  const count = new Map<string, number>(); for (const { person } of spelledNames(definitions.values())) count.set(person, (count.get(person) ?? 0) + 1); return count;
}
export interface TextChange extends Omit<NameUse, 'text'> { readonly before: string; readonly after: string }
/** What a player reads in these texts before and after. Texts that read the same are left out: Farmer Bob is still Bob as Old Bob. */
export const textChanges = (uses: readonly NameUse[], before: Definitions, after: Definitions): readonly TextChange[] =>
  uses.map(({ definition, path, text }) => ({ definition, path, before: fillNames(text, before), after: fillNames(text, after) })).filter((change) => change.before !== change.after);

/** Words that say whether somebody is a man or a woman. No new name changes them. */
const HE_OR_SHE = /(?<![\p{L}\p{N}_])(?:he|she|him|his|hers?|himself|herself|man|woman|boy|girl|lad|lass|lady|gentleman|husband|wife|father|mother|brother|sister|son|daughter)(?![\p{L}\p{N}_])/giu;
/** What somebody says about themselves. In their own talk "he" and "she" are somebody else. */
const OF_ONESELF = /^(?:man|woman|boy|girl|lad|lass|lady|gentleman)$/iu;
export interface SaysHeOrShe extends NameUse { readonly word: string }
/**
 * Texts that may say he or she of this person: they stand where the person is named, or the person says it. For somebody who
 * reads them again after a new name. It finds too much rather than too little, because only a reader knows who is meant.
 */
export function heOrShe(definitions: Definitions, id: string, uses: readonly NameUse[]): readonly SaysHeOrShe[] {
  const person = definitions.get(id); if (person?.kind !== 'npc' || person.mount !== undefined) return [];
  // In a talk what is said together belongs together; a quest is read as a whole. Who speaks is no word about anybody.
  const together = (definition: string, path: string): string => `${definition} ${definition.startsWith('dialogue:') ? /^nodes\[\d+\]/u.exec(path)?.[0] ?? path : ''}`;
  const named = new Set(uses.filter(({ path }) => !/(?:^|\.)speaker$/u.test(path)).map(({ definition, path }) => together(definition, path))), found: SaysHeOrShe[] = [];
  for (const definition of new Set([...uses.map((use) => use.definition), ...(person.dialogue ? [person.dialogue] : [])])) for (const [path, text] of textsIn(definitions.get(definition))) {
    if (!/\s/u.test(text)) continue;
    const near = named.has(together(definition, path)), word = [...text.matchAll(HE_OR_SHE)].map(([said]) => said).find((said) => near || definition === person.dialogue && OF_ONESELF.test(said));
    if (word !== undefined) found.push({ definition, path, text, word });
  }
  return found;
}

// ---------- another name ----------
/** The same definition with another name. Nothing else of it changes, and never its id. */
export function withOtherName<T extends SupportedContentDefinition>(entry: T, name: string): T {
  if (entry.kind === 'npc' && entry.mount === undefined) return withName(entry, name) as T;
  const field = ['displayName', 'name', 'title'].find((key) => typeof (entry as unknown as Record<string, unknown>)[key] === 'string');
  return field === undefined ? entry : { ...entry, [field]: name };
}
/** Everybody of a family with another family name, and nobody else: a family has one name. Empty for somebody without one. */
export function withOtherFamilyName(definitions: Definitions, id: string, name: string): readonly SupportedContentDefinition[] {
  const own = definitions.get(id), family = own?.kind === 'npc' ? own.familyName : undefined; if (family === undefined) return [];
  return [...definitions.values()].flatMap((entry) => entry.kind === 'npc' && entry.familyName === family ? [{ ...entry, familyName: name }] : []);
}
/** A full name has to fit in the frame of whoever is selected. */
export const FAMILY_NAME_LONGEST = 16;
export const NAME_LONGEST = 48;
/** Why this cannot be a name at all, in plain words, or null. */
export function nameFault(name: string, longest = NAME_LONGEST): string | null {
  if (name.trim() === '') return 'It needs a name.';
  if (name !== name.trim()) return 'No space before or after it.';
  if (name.length > longest) return `No more than ${longest} letters.`;
  return /[{}\p{Cc}\p{Cf}]/u.test(name) ? 'Only letters and signs one can read. No { and no }.' : null;
}

/** Letters without accents, so that names are compared by what one sees and hears. */
const plain = (word: string): string => word.replace(/[Ææ]/gu, 'ae').replace(/[Øø]/gu, 'o').replace(/[Ðð]/gu, 'd').replace(/[Þþ]/gu, 'th').replace(/ß/gu, 'ss').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** How a word sounds, roughly: the first sound, then the consonants. */
function sound(word: string): string {
  const w = word.replace(/[^a-z]/gu, '').replace(/^kn/u, 'n').replace(/^wr/u, 'r').replace(/ph/gu, 'f').replace(/gh/gu, '').replace(/ck|q/gu, 'k').replace(/sch|sh|ch/gu, 'x').replace(/c(?=[eiy])/gu, 's').replace(/c/gu, 'k')
    .replace(/th/gu, 't').replace(/z/gu, 's').replace(/dt/gu, 't').replace(/w/gu, 'v').replace(/j/gu, 'y');
  return (w[0] ?? '').replace(/[aeiouy]/u, 'a') + w.slice(1).replace(/[aeiouyh]/gu, '').replace(/(.)\1+/gu, '$1');
}
/** How many letters one must change to get from one word to the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (let i = 1; i <= a.length; i += 1) { const next = [i]; for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length]!;
}
/** Why two words are easily mixed up, or null. The same rules as the draw of names in the wiki. */
export function mixedUp(word: string, other: string): string | null {
  const a = plain(word), b = plain(other); if (a === b) return 'the same name';
  if (a.length > 2 && b.length > 2 && a.slice(0, 3) === b.slice(0, 3)) return 'both begin alike';
  const apart = distance(a, b); if (apart <= 2 && sound(a) === sound(b)) return 'they sound alike';
  return apart === 1 && Math.min(a.length, b.length) >= 4 ? 'one letter apart' : null;
}

const NAMES = new Set(blocked.names.map(plain)), SURNAMES = new Set(blocked.surnames.map(plain)), PLACES = new Set(blocked.placeWords.map(plain));
/** Not a name but what somebody is: Farmer Bob is judged by Bob. */
const TITLES = /^(?:the|old|young|farmer|fisherman|miner|smith|mother|father|sister|brother|captain|master|lady|lord|doctor|saint)$/u;
const wordsIn = (name: string): readonly string[] => plain(name).split(/[^a-z']+/u).map((word) => word.replace(/'s?$/u, '')).filter((word) => word.length > 1);
/** The first word that too many stories have used, or null. */
export function wornOut(name: string, group: NameGroup): string | null {
  if (group === 'items' || group === 'creatures') return null;
  const words = wordsIn(name).filter((word) => !TITLES.test(word));
  if (group === 'people') return words.find((word, at) => NAMES.has(word) || at > 0 && SURNAMES.has(word) || fragments(word, 2)) ?? null;
  return words.find((word) => NAMES.has(word) || PLACES.has(word) || fragments(word, 0)) ?? null;
}
/** Ashford, Ravenhollow: put together from the pieces everybody uses. */
const fragments = (word: string, more: number): boolean => blocked.starts.some((piece) => word.length > piece.length + more && word.startsWith(piece)) && blocked.ends.some((piece) => word.length > piece.length + 1 && word.endsWith(piece));

const plainNames = new WeakMap<readonly NamedThing[], ReadonlyMap<string, readonly NamedThing[]>>();
function byPlainName(things: readonly NamedThing[]): ReadonlyMap<string, readonly NamedThing[]> {
  const known = plainNames.get(things); if (known) return known;
  const made = new Map<string, NamedThing[]>(); for (const thing of things) { const name = plain(thing.name), list = made.get(name); if (list) list.push(thing); else made.set(name, [thing]); }
  plainNames.set(things, made); return made;
}

export interface NameWarning { readonly kind: 'blocked' | 'doubled' | 'similar'; readonly words: string; /** The other one, when there is one. */ readonly other?: string }
/** What to think about before this becomes the name. None of it forbids the name. */
export function nameWarnings(things: readonly NamedThing[], own: Pick<NamedThing, 'id' | 'group' | 'kind'> & Partial<Pick<NamedThing, 'follows' | 'family'>>, name: string): readonly NameWarning[] {
  const warnings: NameWarning[] = [], same = plain(name.trim()), worn = (own.follows?.length ?? 0) > 0 ? null : wornOut(name, own.group);
  if (worn !== null) warnings.push({ kind: 'blocked', words: `${worn[0]!.toUpperCase()}${worn.slice(1)} is on the list of worn-out names.` });
  // Things are many and often of one family; there only the very same name is a mistake. The boat one carries and the boat on the water are one thing.
  const doubled = byPlainName(things).get(same)?.find((other) => other.id !== own.id && (own.group === 'items' ? other.kind === own.kind : other.group !== 'items'));
  if (doubled) warnings.push({ kind: 'doubled', words: 'This name is taken already.', other: doubled.id });
  if (own.group !== 'people') return warnings;
  const family = own.family === undefined ? null : wordsIn(own.family).find((word) => SURNAMES.has(word) || NAMES.has(word)) ?? null;
  if (family !== null) warnings.push({ kind: 'blocked', words: `${family[0]!.toUpperCase()}${family.slice(1)} is on the list of worn-out names.` });
  const called = wordsIn(name).filter((word) => !TITLES.test(word));
  for (const other of things) {
    if (other.id === own.id || other.group !== 'people' || plain(other.name) === same) continue;
    const alike = called.flatMap((word) => wordsIn(other.name).filter((theirs) => !TITLES.test(theirs)).flatMap((theirs) => mixedUp(word, theirs) ?? []))[0];
    if (alike !== undefined) warnings.push({ kind: 'similar', words: `Easily mixed up with ${other.name}: ${alike}.`, other: other.id });
  }
  return warnings;
}
/** A person's name as a text points at it, for whoever writes by hand. */
export const nameToWrite = (thing: Pick<NamedThing, 'id' | 'group'>): string | null => thing.group === 'regions' ? null : nameReference('name', thing.id);
