import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import type { ContentRegistry } from './content/registry.js';
import { SPELL_NUMBERS, type SpellContentDefinition, type SpellNumber, type SpellTraining, type TrainedSpellNumber } from './content/spell-definition.js';
import { trainedSkillCapabilities } from './skill-effects.js';

/** Slug of a `spell` row: `fire` for `spell:fire`. Saved with the character, so it never changes. */
export type Spell = string;

/** Physical abilities use the spell bar without drawing a staff or wand. */
export function needsSpellFocus(row: SpellContentDefinition): boolean {
  return row.spellKind !== 'taunt' && row.spellKind !== 'trap';
}

/** The spells of the active content, ready to look up. */
export interface SpellBook {
  /** By slug, in the order of the bar. */
  readonly spells: ReadonlyMap<Spell, SpellContentDefinition>;
  /** What reading each primer teaches. */
  readonly primers: ReadonlyMap<string, readonly Spell[]>;
  /** The spell each scroll casts once. */
  readonly scrolls: ReadonlyMap<string, Spell>;
}

const slug = (id: string) => id.slice(id.indexOf(':') + 1);
function compile(registry: ContentRegistry): SpellBook {
  const rows = [...registry.spells.values()].filter((row) => row.retired !== true).sort((a, b) => a.order - b.order);
  const primers = new Map<string, Spell[]>(), scrolls = new Map<string, Spell>();
  for (const { id, learn, scroll } of rows) {
    if (learn.primer !== undefined) primers.set(slug(learn.primer), [...primers.get(slug(learn.primer)) ?? [], slug(id)]);
    if (scroll !== undefined) scrolls.set(slug(scroll), slug(id));
  }
  return { spells: new Map(rows.map((row) => [slug(row.id), row])), primers, scrolls };
}

const compiled = new WeakMap<ContentRegistry, SpellBook>();
/** Content that was published before spells had rows has none; until rows are published over it, the ones that ship with
 * the game apply, so nobody loses a spell in between. */
export function spellBook(registry: ContentRegistry): SpellBook {
  const known = compiled.get(registry);
  if (known !== undefined) return known;
  const book = compile(registry.spells.size > 0 ? registry : bootstrapContentRegistry());
  compiled.set(registry, book);
  return book;
}

/** The Magic level somebody needs to read a primer; 0 when anyone can. */
export function primerLevel(book: SpellBook, itemKind: string): number {
  return Math.max(0, ...(book.primers.get(itemKind) ?? []).map((spell) => book.spells.get(spell)?.learn.level ?? 0));
}
/** What the label of such a book says below its name; null for a primer that anyone can read and for other items. */
export function primerNote(book: SpellBook, itemKind: string): string | null {
  const level = primerLevel(book, itemKind);
  return level === 0 ? null : `Teaches ${book.primers.get(itemKind)!.map((spell) => book.spells.get(spell)!.name).join(' and ')}. You can read it from Magic level ${level}`;
}

/** Everything about a cast that training can change. What a row does not give is 0. */
export type SpellNumbers = Readonly<Record<TrainedSpellNumber, number>>;
const ABSENT = Object.fromEntries(SPELL_NUMBERS.map((name) => [name, 0])) as Record<SpellNumber, number>;

/** A spell's numbers at the given ranks of the capabilities that train it. */
export function spellNumbers(row: SpellContentDefinition, trained: ReadonlyMap<string, number> = new Map()): SpellNumbers {
  const numbers: Record<TrainedSpellNumber, number> = {
    ...ABSENT, ...row.numbers, manaCenti: row.price.manaCenti, refundCenti: 0, castTicks: row.castTicks,
    cooldownTicks: row.cooldownTicks, recoveryTicks: row.recoveryTicks, range: row.target.range ?? 0,
  };
  const percent: Partial<Record<TrainedSpellNumber, number>> = {};
  for (const { capability, ranks, above = 0, from, adds = {}, percent: parts = {} } of row.training) {
    const rank = Math.min(ranks, trained.get(capability) ?? 0);
    const times = from === undefined ? Math.max(0, rank - above) : Number(rank >= from);
    if (times === 0) continue;
    for (const name of Object.keys(adds) as TrainedSpellNumber[]) numbers[name] = Math.max(0, numbers[name] + adds[name]! * times);
    for (const name of Object.keys(parts) as TrainedSpellNumber[]) percent[name] = (percent[name] ?? 100) + parts[name]! * times;
  }
  for (const name of Object.keys(percent) as TrainedSpellNumber[]) numbers[name] = Math.max(0, Math.round(numbers[name] * percent[name]! / 100));
  return numbers;
}
/** The same for a character's skill ranks. */
export function trainedSpellNumbers(registry: ContentRegistry, ranks: Readonly<Record<string, number>>, row: SpellContentDefinition): SpellNumbers {
  return spellNumbers(row, trainedSkillCapabilities(registry, ranks));
}

/** The spell whose training a capability is, and the number it changes first: what the skill window shows. */
export function spellTrainedBy(book: SpellBook, capability: string): { readonly row: SpellContentDefinition; readonly number: TrainedSpellNumber; readonly training: SpellTraining } | null {
  for (const row of book.spells.values()) for (const training of row.training) {
    if (training.capability === capability) return { row, number: Object.keys(training.adds ?? training.percent ?? {})[0] as TrainedSpellNumber, training };
  }
  return null;
}
