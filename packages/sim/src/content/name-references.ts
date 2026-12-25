import type { SupportedContentDefinition } from './definitions.js';

/**
 * Names inside texts. A text never spells the name of a person, a thing or a place: it points at the definition that has
 * the name, and the name is filled in when the content is loaded. So a name is changed in one place, and the id stays.
 *
 * `{name:npc:farmer_bob}` is the whole name, `{first:npc:farmer_bob}` what people call them, and `{family:npc:willow_cook}`
 * the name of the family, for who has one. The names of items and places may point at people themselves. Design: wiki `Systems/Names in Texts`.
 */
export type NameForm = 'name' | 'first' | 'family';
export interface NameReference { readonly form: NameForm; readonly id: string }
/** Definitions by id, as they are written. */
export type NamedDefinitions = Pick<ReadonlyMap<string, SupportedContentDefinition>, 'get'>;
/** For a text that is read before the content is there: a person is then called by the words of their id. */
export const NO_NAMES: NamedDefinitions = { get: () => undefined };

const REFERENCE = /\{(name|first|family):([a-z]+(?:_[a-z]+)*:[a-z0-9]+(?:_[a-z0-9]+)*)\}/gu;
/** What somebody meant as a reference and wrote wrongly. Other braces are not ours: `{percent}` on a card, or data kept as text, which has quotes. */
const MEANT = /\{(?:\s*(?:name|first|family)\b[^{}"]*|[^{}"]*:[^{}"]*)\}?/giu;

export const nameReference = (form: NameForm, id: string): string => `{${form}:${id}}`;
export const readNameReferences = (text: string): readonly NameReference[] => text.includes('{') ? [...text.matchAll(REFERENCE)].map((found) => ({ form: found[1] as NameForm, id: found[2]! })) : [];
/** Limits on the length of a text are for what is read, and a reference is longer than its name. The filled text is measured again by the check. */
export const writtenLength = (text: string): number => text.replace(REFERENCE, 'N').length;

/** The name as it is written, which may hold references itself. Undefined for something that has none. */
export function writtenName(definition: SupportedContentDefinition | undefined, form: NameForm = 'name'): string | undefined {
  if (definition === undefined) return undefined;
  const source = definition as { readonly displayName?: unknown; readonly name?: unknown; readonly title?: unknown; readonly shortName?: unknown; readonly familyName?: unknown };
  if (form === 'family') return typeof source.familyName === 'string' ? source.familyName : undefined;
  const whole = [source.displayName, source.name, source.title].find((name): name is string => typeof name === 'string' && name.trim() !== '');
  if (form === 'name') return whole;
  if (typeof source.shortName === 'string') return source.shortName;
  // One word is short already. Of more words nobody can tell which one people use: Farmer Bob is Bob, not Farmer.
  return whole !== undefined && !whole.includes('{') && !/\s/u.test(whole) ? whole : undefined;
}

/** Everything somebody is called: Nell Swigg, and Fin Profett for Fisherman Fin. Who has no family name keeps the name everybody reads. */
export function fullName(person: { readonly displayName: string; readonly shortName?: string; readonly familyName?: string }): string {
  return person.familyName === undefined ? person.displayName : `${person.shortName ?? person.displayName} ${person.familyName}`;
}

/** `willow_innkeeper` as something one can read. Only for a name that is lost, so that no player sees braces. */
const fromId = (id: string): string => id.slice(id.indexOf(':') + 1).split('_').filter(Boolean).map((word) => word[0]!.toUpperCase() + word.slice(1)).join(' ');

function named({ form, id }: NameReference, definitions: NamedDefinitions, asked: readonly string[]): string {
  const definition = definitions.get(id), name = asked.includes(id) ? undefined : writtenName(definition, form) ?? writtenName(definition);
  return name === undefined ? fromId(id) : fill(name, definitions, [...asked, id]);
}
const fill = (text: string, definitions: NamedDefinitions, asked: readonly string[]): string => text.includes('{')
  ? text.replace(REFERENCE, (_, form: NameForm, id: string) => named({ form, id }, definitions, asked)) : text;

/** The text as a player reads it. */
export const fillNames = (text: string, definitions: NamedDefinitions): string => fill(text, definitions, []);

/** Almost no definition has a brace in it, so this quick look saves the long one. A registry freezes its definitions
 * through and through, so the answer for a frozen value stays true. */
export function hasBraces(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || !Object.isFrozen(value)) return lookForBraces(value);
  let known = BRACES.get(value);
  if (known === undefined) BRACES.set(value, known = lookForBraces(value));
  return known;
}
const BRACES = new WeakMap<object, boolean>();

function lookForBraces(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('{');
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) { for (const entry of value) if (lookForBraces(entry)) return true; return false; }
  for (const key in value) if (lookForBraces((value as Record<string, unknown>)[key])) return true;
  return false;
}

/** Every text inside a value changed. Whatever stays the same stays the very same object. */
function changeTexts<T>(value: T, change: (text: string) => string): T {
  if (typeof value === 'string') return change(value) as T;
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    let next: unknown[] | undefined;
    for (let index = 0; index < value.length; index += 1) {
      const before: unknown = value[index], after = changeTexts(before, change);
      if (after !== before) (next ??= [...value as unknown[]])[index] = after;
    }
    return (next ?? value) as T;
  }
  let next: PropertyDescriptorMap | undefined;
  for (const [key, before] of Object.entries(value)) {
    const after = changeTexts(before, change);
    if (after !== before) (next ??= Object.getOwnPropertyDescriptors(value) as PropertyDescriptorMap)[key] = { value: after, enumerable: true, configurable: true, writable: true };
  }
  // Defaults of the parser are there without being listed, such as the empty `onUse` of an item. They come along.
  return next === undefined ? value : Object.create(Object.getPrototypeOf(value) as object | null, next) as T;
}

/** Every text inside a value filled in. Whatever has no reference stays the very same object. */
export const fillNamesIn = <T>(value: T, definitions: NamedDefinitions): T => hasBraces(value) ? changeTexts(value, (text) => fillNames(text, definitions)) : value;

/** Every text inside a value, with the way to it. */
export function* textsIn(value: unknown, path = ''): Generator<readonly [path: string, text: string]> {
  if (typeof value === 'string') yield [path, value];
  else if (Array.isArray(value)) for (const [index, entry] of value.entries()) yield* textsIn(entry, `${path}[${index}]`);
  else if (typeof value === 'object' && value !== null) for (const [key, entry] of Object.entries(value)) yield* textsIn(entry, path === '' ? key : `${path}.${key}`);
}

/** What is wrong with the references of one text, in words for the person who writes it. */
export function nameReferenceProblems(text: string, definitions: NamedDefinitions): readonly string[] {
  if (!text.includes('{')) return [];
  const problems = [...text.replace(REFERENCE, '').matchAll(MEANT)].map(([meant]) => `${meant} is not a name reference; write ${nameReference('name', 'npc:…')} or ${nameReference('first', 'npc:…')}`);
  const look = ({ form, id }: NameReference, asked: readonly string[]): void => {
    const definition = definitions.get(id), written = nameReference(form, id);
    if (definition === undefined) problems.push(`${written} points at nothing`);
    else if (asked.includes(id)) problems.push(`${written} leads back to itself`);
    else if (writtenName(definition) === undefined) problems.push(`${written} points at something without a name`);
    else if (form === 'family' && writtenName(definition, form) === undefined) problems.push(`${written} points at somebody without a family name`);
    else if (writtenName(definition, form) === undefined) problems.push(`${written} needs a shortName on ${id}, whose name has more than one word`);
    else for (const next of readNameReferences(writtenName(definition, form)!)) look(next, [...asked, id]);
  };
  for (const reference of readNameReferences(text)) look(reference, []);
  return [...new Set(problems)];
}

/** Finds these names as whole words, the longest first. */
const wordsOf = (names: Iterable<string>): RegExp => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${[...names].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
/** Who can be spoken of. A boat or a horse is an `npc:` too, but its name is a thing's name. */
const isPerson = (entry: SupportedContentDefinition): entry is Extract<SupportedContentDefinition, { kind: 'npc' }> => entry.kind === 'npc' && entry.mount === undefined && entry.retired !== true;

export interface SpelledName { readonly definition: string; readonly path: string; readonly text: string; readonly person: string; readonly spelled: string }
/** Texts that spell the name of a person instead of pointing at them. Such a text keeps the old name when the person gets another one. A plant called Fern is found too: whoever asks decides. */
export function spelledNames(definitions: Iterable<SupportedContentDefinition>): readonly SpelledName[] {
  const all = [...definitions], byId = new Map(all.map((entry) => [entry.id, entry] as const)), called = new Map<string, string>();
  for (const person of all) if (isPerson(person)) for (const form of ['name', 'first', 'family'] as const) { const name = writtenName(person, form); if (name !== undefined) called.set(fillNames(name, byId), person.id); }
  if (called.size === 0) return [];
  const names = wordsOf(called.keys());
  return all.flatMap((entry) => [...textsIn(entry)].flatMap(([path, text]) => entry.kind === 'npc' && (path === 'displayName' || path === 'shortName' || path === 'familyName') ? []
    : [...text.replace(REFERENCE, '').matchAll(names)].map(([spelled]) => ({ definition: entry.id, path, text, person: called.get(spelled)!, spelled }))));
}

/** What a person's name in a text is written as: `whole` for a text that is nothing but the name, such as who speaks. */
type NameLinks = { readonly inText: ReadonlyMap<string, string>; readonly whole: ReadonlyMap<string, string> };
function peopleLinks(definitions: ReadonlyMap<string, SupportedContentDefinition>): NameLinks {
  const inText = new Map<string, string>(), whole = new Map<string, string>(), twice = new Set<string>(), who = new Map<string, string>();
  const add = (to: Map<string, string>, name: string, form: NameForm, id: string): void => { if ((who.get(name) ?? id) !== id) twice.add(name); who.set(name, id); to.set(name, nameReference(form, id)); };
  for (const person of definitions.values()) {
    if (!isPerson(person)) continue;
    const name = fillNames(writtenName(person)!, definitions), short = writtenName(person, 'first');
    add(whole, name, 'name', person.id); add(inText, name, name === short ? 'first' : 'name', person.id);
    if (short !== undefined) add(inText, fillNames(short, definitions), 'first', person.id);
    // A family name alone may be a word of its own, and more than one person has it. After the first name it is clear.
    if (person.familyName !== undefined && short !== undefined) { const full = fullName(person); if (inText.has(full)) twice.add(full); inText.set(full, `${nameReference('first', person.id)} ${nameReference('family', person.id)}`); }
  }
  // Two people with one name: only the writer knows who is meant.
  for (const name of twice) { inText.delete(name); whole.delete(name); }
  return { inText, whole };
}

/**
 * A changed definition with its references put back. Somebody who writes sees names and types names; this makes them
 * references again, by what stood there `before`. In what people say, the name of any person becomes one as well.
 */
export function linkNamesIn<T extends SupportedContentDefinition>(changed: T, before: SupportedContentDefinition | undefined, definitions: ReadonlyMap<string, SupportedContentDefinition>, earlier: ReadonlyMap<string, SupportedContentDefinition> = definitions): T {
  const texts = new Map<string, string>(), stood = new Map<string, string>();
  for (const [, written] of textsIn(before)) {
    const references = readNameReferences(written); if (references.length === 0) continue;
    texts.set(fillNames(written, earlier), written);
    for (const { form, id } of references) for (const names of [earlier, definitions]) stood.set(fillNames(nameReference(form, id), names), nameReference(form, id));
  }
  const people = changed.kind === 'dialogue' || changed.kind === 'quest' ? peopleLinks(definitions) : null;
  if (texts.size === 0 && people === null) return changed;
  const links = new Map([...people?.inText ?? [], ...stood]), names = links.size === 0 ? null : wordsOf(links.keys());
  const link = (text: string): string => {
    const written = texts.get(text) ?? people?.whole.get(text); if (written !== undefined) return written;
    if (names === null) return text;
    let made = '', from = 0;
    for (const found of text.matchAll(REFERENCE)) { made += text.slice(from, found.index).replace(names, (name) => links.get(name)!) + found[0]; from = found.index + found[0].length; }
    return made + text.slice(from).replace(names, (name) => links.get(name)!);
  };
  return changeTexts(changed, link);
}

/** Somebody with another name. What people call them follows: one word needs no short name, and Farmer Bob who becomes Farmer Hob is Hob. */
export function withName<T extends { readonly displayName: string; readonly shortName?: string }>(person: T, displayName: string): T {
  const words = displayName.trim().split(/\s+/u), old = person.displayName.trim().split(/\s+/u), called = person.shortName ?? (old.length === 1 ? old[0] : undefined), next = { ...person, displayName };
  if (words.length === 1) { delete (next as { shortName?: string }).shortName; return next; }
  return { ...next, shortName: called !== undefined && words.includes(called) ? called : old.length > 1 && old.at(-1) === called ? words.at(-1)! : words[0]! };
}
