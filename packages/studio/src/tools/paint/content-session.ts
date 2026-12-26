import { CONTENT_FIELD_SCHEMAS, contentReferenceIndex, fillNamesIn, linkNamesIn, type ContentReferenceUse, type DialogueContentDefinition, type NpcContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import type { DefinitionDiff } from '../items/contracts.js';
import type { ItemsToolModel } from '../items/model.js';
import { questChangeWords } from '../quests/changes.js';

type Definition = SupportedContentDefinition;
interface Changed { readonly id: string; readonly before: Definition | null; readonly after: Definition | null }
interface ContentStep { readonly name: string; readonly changes: readonly Changed[] }

/** Work on content: every change has a name, can be taken back, and is kept on this computer until it goes live. */
export class ContentSession {
  /** Why the last change was not taken. */
  error: string | null = null;
  #done: ContentStep[] = []; #undone: ContentStep[] = []; #left: unknown = null;
  #known: { readonly source: readonly Definition[]; readonly written: ReadonlyMap<string, Definition>; readonly list: readonly Definition[]; readonly byId: ReadonlyMap<string, Definition>; uses: ReadonlyMap<string, readonly ContentReferenceUse[]> | null } | null = null;
  #told: { readonly diffs: readonly DefinitionDiff[]; readonly read: readonly DefinitionDiff[] } | null = null;
  constructor(readonly model: ItemsToolModel, readonly changed: () => void) { this.#left = model.snapshot().diffs; }

  protected all() {
    const { definitions } = this.model.snapshot(); if (this.#known?.source !== definitions) {
      const written = new Map(definitions.map(entry => [entry.id, entry])), list = definitions.map(entry => fillNamesIn(entry, written));
      this.#known = { source: definitions, written, list, byId: new Map(list.map(entry => [entry.id, entry])), uses: null };
    }
    return this.#known!;
  }
  /** With the names filled into the texts, as a player reads them. `change` makes them references again. */
  get definitions(): ReadonlyMap<string, Definition> { return this.all().byId; }
  /** Every place that names this item. */
  uses(id: string): readonly ContentReferenceUse[] { const all = this.all(); all.uses ??= contentReferenceIndex(CONTENT_FIELD_SCHEMAS, all.list); return all.uses.get(id) ?? []; }
  get changes(): readonly DefinitionDiff[] {
    const { diffs } = this.model.snapshot(), { written } = this.all(); if (this.#told?.diffs !== diffs) this.#told = { diffs, read: diffs.map(diff => ({ ...diff, before: fillNamesIn(diff.before, written), after: fillNamesIn(diff.after, written) })) };
    return this.#told.read;
  }

  /** One change under one name. `more` joins it to the last one of the same name: typing a price is one step. */
  change(name: string, values: readonly Definition[], options: { readonly removed?: readonly string[]; readonly more?: boolean } = {}): boolean {
    this.#sync(); const before = this.all().written, removed = options.removed ?? [], next = new Map([...before, ...values.map(entry => [entry.id, entry] as const)]);
    const changes = [...values.map(value => linkNamesIn(value, before.get(value.id), next, before)).map((after): Changed => ({ id: after.id, before: before.get(after.id) ?? null, after })), ...removed.map((id): Changed => ({ id, before: before.get(id) ?? null, after: null }))];
    try { this.#apply(changes, 'after'); } catch (error: unknown) { this.error = error instanceof Error ? error.message : String(error); this.changed(); return false; }
    const last = this.#done.at(-1), joins = options.more === true && this.#undone.length === 0 && last?.name === name && last.changes.length === changes.length && last.changes.every((entry, index) => entry.id === changes[index]!.id);
    if (joins) this.#done[this.#done.length - 1] = { name, changes: changes.map((entry, index) => ({ ...entry, before: last.changes[index]!.before })) }; else this.#done.push({ name, changes });
    this.#undone = []; this.#keep(); return true;
  }
  get undoName(): string | null { this.#sync(); return this.#done.at(-1)?.name ?? null; }
  get redoName(): string | null { this.#sync(); return this.#undone.at(-1)?.name ?? null; }
  undo(): void { this.#sync(); const step = this.#done.pop(); if (!step) return; this.#apply(step.changes, 'before'); this.#undone.push(step); this.#keep(); }
  redo(): void { this.#sync(); const step = this.#undone.pop(); if (!step) return; this.#apply(step.changes, 'after'); this.#done.push(step); this.#keep(); }
  throwAway(): void { this.model.clearDraft(); this.#done = []; this.#undone = []; this.#keep(); }
  /** Lays the changes on what is live now. Where somebody else changed the same thing, `mine` says whose stays. */
  onTop(mine: boolean): void { this.model.rebase(mine ? 'prefer_local' : 'prefer_remote'); this.#done = []; this.#undone = []; this.#keep(); }

  /** Somebody else, or another page, went live with other things. Nothing of this draft is touched by it, so the draft moves on with its steps. */
  follow(): void { const { conflict } = this.model.snapshot(); if (conflict === null || conflict.overlappingIds.length > 0) return; this.#sync(); this.model.rebase('safe'); this.#keep(); }

  #apply(changes: readonly Changed[], side: 'before' | 'after'): void {
    const values = changes.flatMap(entry => entry[side] ?? []); if (values.length > 0) this.model.upsertDefinitions(values);
    for (const entry of changes) if (entry[side] === null && this.definitions.has(entry.id)) this.model.deleteDefinition(entry.id);
  }
  #keep(): void { this.error = null; this.model.persistDraft(); this.#left = this.model.snapshot().diffs; this.changed(); }
  /** The draft went live, or was changed in an editor of before: the steps no longer fit what is there. */
  #sync(): void { const { diffs } = this.model.snapshot(); if (this.#left === diffs) return; this.#left = diffs; this.#done = []; this.#undone = []; }
}

// ---------- plain words ----------
/** "station.workbench" and "item:iron_bar" the way a person says them. */
export const plainName = (words: string): string => { const name = words.replace(/^[a-z_]+[:.]/u, '').replaceAll(/[_.]/gu, ' ').trim(); return `${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`; };
export const definitionName = (definition: Definition | undefined, id: string): string => {
  const said = definition as { displayName?: unknown; title?: unknown; name?: unknown } | undefined; return typeof said?.displayName === 'string' ? said.displayName : typeof said?.title === 'string' ? said.title : typeof said?.name === 'string' ? said.name : plainName(id);
};
/** A short code word from what a person typed, that nothing else has. */
export function freshWord(name: string, taken: (word: string) => boolean, before = ''): string {
  const stem = name.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 48).replace(/_+$/u, '') || 'new', first = /^[a-z]/u.test(stem) ? stem : `n_${stem}`; let word = first;
  for (let more = 2; taken(word); more++) word = `${first}_${more}`; return `${before}${word}`;
}
const FACTS: Readonly<Record<string, string>> = {
  displayName: 'Name', name: 'Name', quality: 'Rarity', maxStack: 'Stack', 'economy.buy': 'Price', 'economy.sell': 'Pays', 'durability.max': 'Uses', 'vigour.costCenti': 'Strength', 'tool.tier': 'Quality',
  'combat.baseDamageCenti': 'Harm', 'food.restoreCenti': 'Food', 'fuel.smelts': 'Fuel', 'equip.itemLevel': 'Level', 'equip.inventoryCapacity': 'Room', 'light.radiusTiles': 'Light', pattern: 'Things on the grid', inputs: 'Things on the grid', recipeKind: 'Places',
  'output.count': 'How many', 'stationRequirement.objectTag': 'Where', trade: 'Trade', experience: 'Points', offers: 'What is sold', food: 'Food', fuel: 'Fuel', stationRequirement: 'Where', droppable: 'Dropping',
};
const at = (value: unknown, path: string): unknown => path.split('.').reduce<unknown>((inner, key) => (inner as Record<string, unknown> | null | undefined)?.[key], value);
const say = (value: unknown, path: string): string | null => value === null || value === undefined ? 'none' : typeof value === 'number' ? String(path.endsWith('Centi') ? value / 100 : value) : typeof value === 'string' && !path.startsWith('icon') ? plainName(value.includes(':') || value.includes('.') ? value : `x.${value}`) : null;
const some = (many: number, one: string, more: string, did: string): string[] => many === 0 ? [] : [`${many} ${many === 1 ? one : more} ${did}`];
/** How a talk differs from another one, by its letters: "1 letter new, 2 changed". */
function talkWords(before: DialogueContentDefinition, after: DialogueContentDefinition): string {
  const was = new Map(before.nodes.map(node => [node.id, JSON.stringify(node)])), now = new Set(after.nodes.map(({ id }) => id));
  const words = [...some(after.nodes.filter(({ id }) => !was.has(id)).length, 'letter', 'letters', 'new'), ...some(after.nodes.filter(node => was.has(node.id) && was.get(node.id) !== JSON.stringify(node)).length, 'letter', 'letters', 'changed'), ...some(before.nodes.filter(({ id }) => !now.has(id)).length, 'letter', 'letters', 'taken away'), ...(before.shop === after.shop ? [] : ['Another shop'])];
  return words.length > 0 ? words.join(', ') : 'Another order';
}
/** What is different about a person: "Another name. Other looks. Works 7:00 to 15:00". */
function personWords(before: NpcContentDefinition, after: NpcContentDefinition): string {
  const other = (pick: (person: NpcContentDefinition) => unknown) => JSON.stringify(pick(before)) !== JSON.stringify(pick(after)), hours = after.day?.hours, known = ['displayName', 'shortName', 'familyName', 'actorAsset', 'outfit', 'home', 'facing', 'day', 'ai', 'shop'];
  const words = [...(other(({ displayName }) => displayName) ? [`Name ${after.displayName}, was ${before.displayName}`] : []), ...(other(({ shortName }) => shortName) && after.shortName !== undefined ? [`Called ${after.shortName}`] : []), ...(other(({ familyName }) => familyName) ? [after.familyName === undefined ? 'No family name' : `Family ${after.familyName}`] : []), ...(other(({ actorAsset, outfit }) => [actorAsset, outfit]) ? ['Other looks'] : []), ...(other(({ home }) => home) ? ['Another place'] : []), ...(other(({ facing }) => facing) ? ['Turned round'] : []),
    ...(other(({ day }) => day?.hours) ? [hours ? `Works ${hours.from}:00 to ${hours.to}:00` : 'The usual hours'] : []), ...(other(({ day }) => day?.bed) ? ['Another bed'] : []), ...(other(({ day }) => [day?.night, day?.waitsForNew]) ? ['Other nights'] : []), ...(other(({ ai }) => ai) ? ['Other work'] : []), ...(other(({ shop }) => shop) ? ['Another shop'] : []), ...(other(person => without(person, ...known)) ? ['Other facts'] : [])];
  return words.join('. ') || 'Another order';
}
/** What is different about a private area, one word for each answer of its panel. */
const PRIVATE_FACTS: Readonly<Record<string, string>> = { name: 'Name', places: 'Where it lies', open: 'Hours', allow: 'Who may come in', block: 'Who may never come in', belongs: 'Whose place it is', minds: 'Who minds it', answer: 'What they do', withoutWitness: 'Whether they have to see you', thread: 'The thread in the door', out: 'Where people end up' };
/** What a change does, in a line: "Price 20, was 10". */
export function changeWords(diff: DefinitionDiff): string {
  if (diff.before?.kind === 'dialogue' && diff.after?.kind === 'dialogue') return talkWords(diff.before, diff.after);
  if (diff.before?.kind === 'npc' && diff.after?.kind === 'npc') return personWords(diff.before, diff.after);
  if (diff.before?.kind === 'quest' && diff.after?.kind === 'quest') return questChangeWords(diff);
  if (diff.kind === 'create') return 'New'; if (diff.kind === 'delete') return 'Taken away';
  if (diff.after?.kind === 'private_area') return [...new Set(diff.changedPaths.map(path => PRIVATE_FACTS[/^\$?\.?([a-z]+)/iu.exec(path)?.[1] ?? ''] ?? 'Other facts'))].join('. ');
  const words = new Set(diff.changedPaths.map(full => {
    const path = full.replace(/^\$\.?/u, ''), name = path.startsWith('icon') ? 'Picture' : path.startsWith('questGiver') ? 'Quests' : FACTS[path] ?? 'Other facts', now = say(at(diff.after, path), path), was = say(at(diff.before, path), path);
    return FACTS[path] && now !== null && was !== null ? `${name} ${now}, was ${was}` : name;
  }));
  return [...words].join('. ');
}

/** The same thing without some of its facts. */
export const without = (value: object, ...facts: readonly string[]): Record<string, unknown> => Object.fromEntries(Object.entries(value).filter(([key]) => !facts.includes(key)));
