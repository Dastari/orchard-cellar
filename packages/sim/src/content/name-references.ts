import type { SupportedContentDefinition } from './definitions.js';

/**
 * Names inside texts. A text never spells the name of a person, a thing or a place: it points at the definition that has
 * the name, and the name is filled in when the content is loaded. So a name is changed in one place, and the id stays.
 *
 * `{name:npc:farmer_bob}` is the whole name, `{first:npc:farmer_bob}` what people call them. The names of items and places
 * may point at people themselves. Design: wiki `Systems/Names in Texts`.
 */
export type NameForm = 'name' | 'first';
export interface NameReference { readonly form: NameForm; readonly id: string }
/** Definitions by id, as they are written. */
export type NamedDefinitions = Pick<ReadonlyMap<string, SupportedContentDefinition>, 'get'>;
/** For a text that is read before the content is there: a person is then called by the words of their id. */
export const NO_NAMES: NamedDefinitions = { get: () => undefined };

const REFERENCE = /\{(name|first):([a-z]+(?:_[a-z]+)*:[a-z0-9]+(?:_[a-z0-9]+)*)\}/gu;
/** What somebody meant as a reference and wrote wrongly. Other braces are not ours: `{percent}` on a card, or data kept as text, which has quotes. */
const MEANT = /\{(?:\s*(?:name|first)\b[^{}"]*|[^{}"]*:[^{}"]*)\}?/giu;

export const nameReference = (form: NameForm, id: string): string => `{${form}:${id}}`;
export const readNameReferences = (text: string): readonly NameReference[] => text.includes('{') ? [...text.matchAll(REFERENCE)].map((found) => ({ form: found[1] as NameForm, id: found[2]! })) : [];
/** Limits on the length of a text are for what is read, and a reference is longer than its name. The filled text is measured again by the check. */
export const writtenLength = (text: string): number => text.replace(REFERENCE, 'N').length;

/** The name as it is written, which may hold references itself. Undefined for something that has none. */
export function writtenName(definition: SupportedContentDefinition | undefined, form: NameForm = 'name'): string | undefined {
  if (definition === undefined) return undefined;
  const source = definition as { readonly displayName?: unknown; readonly name?: unknown; readonly title?: unknown; readonly shortName?: unknown };
  const whole = [source.displayName, source.name, source.title].find((name): name is string => typeof name === 'string' && name.trim() !== '');
  if (form === 'name') return whole;
  if (typeof source.shortName === 'string') return source.shortName;
  // One word is short already. Of more words nobody can tell which one people use: Farmer Bob is Bob, not Farmer.
  return whole !== undefined && !whole.includes('{') && !/\s/u.test(whole) ? whole : undefined;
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

/** Almost no definition has a brace in it, so this quick look saves the long one. */
export function hasBraces(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('{');
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) { for (const entry of value) if (hasBraces(entry)) return true; return false; }
  for (const key in value) if (hasBraces((value as Record<string, unknown>)[key])) return true;
  return false;
}

/** Every text inside a value filled in. Whatever has no reference stays the very same object. */
export function fillNamesIn<T>(value: T, definitions: NamedDefinitions): T {
  if (typeof value === 'string') return fillNames(value, definitions) as T;
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    let next: unknown[] | undefined;
    for (let index = 0; index < value.length; index += 1) {
      const before: unknown = value[index], after = fillNamesIn(before, definitions);
      if (after !== before) (next ??= [...value as unknown[]])[index] = after;
    }
    return (next ?? value) as T;
  }
  let next: PropertyDescriptorMap | undefined;
  for (const [key, before] of Object.entries(value)) {
    const after = fillNamesIn(before, definitions);
    if (after !== before) (next ??= Object.getOwnPropertyDescriptors(value) as PropertyDescriptorMap)[key] = { value: after, enumerable: true, configurable: true, writable: true };
  }
  // Defaults of the parser are there without being listed, such as the empty `onUse` of an item. They come along.
  return next === undefined ? value : Object.create(Object.getPrototypeOf(value) as object | null, next) as T;
}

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
    else if (writtenName(definition, form) === undefined) problems.push(`${written} needs a shortName on ${id}, whose name has more than one word`);
    else for (const next of readNameReferences(writtenName(definition, form)!)) look(next, [...asked, id]);
  };
  for (const reference of readNameReferences(text)) look(reference, []);
  return [...new Set(problems)];
}
