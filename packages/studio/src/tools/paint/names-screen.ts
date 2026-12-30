import { fillNames, normalizeMapDocumentV3, parseContentDefinition, type SupportedContentDefinition, type SupportedContentKind } from '@orchard/sim';
import { heOrShe, nameFault, namedThings, nameSpelledByHand, nameUses, nameWarnings, textChanges, withOtherFamilyName, withOtherName, FAMILY_NAME_LONGEST, type NamedThing, type NameUse, type NameWarning, type TextChange } from '@orchard/sim/content/names';
import { CONTENT_KIND_SCOPE } from '../../../../sim/src/studio-scopes.js';
import { CanvasTextEditor, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import type { StudioFrameApp } from './app.js';
import { changeSubject, contentBeforeWindow, ContentGoLive, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import type { ContentSession } from './content-session.js';
import { DraftFields } from './draft-fields.js';
import { regionMiddle, regionNameFault, regionsOf } from './regions-edit.js';

const JOBS = [['all', 'All', 'list'], ['people', 'People', 'npc_cf_farmer_bob'], ['creatures', 'Creatures', 'wildlife_cf_chicken_01'], ['items', 'Items', 'icon_tool_iron_pickaxe'], ['places', 'Places', 'box'], ['regions', 'Regions', 'dot'], ['guilds', 'Guilds', 'tools'], ['check', 'Check', 'warn']] as const;
type NamesJob = typeof JOBS[number][0];
/** Which draft a name belongs to. It is the draft of the page where the thing itself is made, so no two drafts ever hold the same thing. */
type Draft = 'people' | 'items' | 'map';
const draftOf = ({ kind }: Pick<NamedThing, 'kind'>): Draft => kind === 'region' ? 'map' : kind === 'item' ? 'items' : 'people';
const KINDS: Readonly<Record<string, string>> = { npc: 'Person', item: 'Item', place: 'Place in the world', space: 'House or room', enemy: 'Enemy', creature: 'Animal', region: 'Name on the map', guild: 'Guild' };
const wide = { width: 'grow' } as const, SHOWN = 120, TEXTS = 60;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
const count = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`;

type Definitions = ReadonlyMap<string, SupportedContentDefinition>;
/** All names with both drafts and the map in them, and what they were before. */
interface Names {
  readonly from: readonly unknown[]; readonly written: Definitions; readonly live: Definitions; readonly things: readonly NamedThing[]; readonly byId: ReadonlyMap<string, NamedThing>; readonly was: ReadonlyMap<string, NamedThing>;
  readonly uses: ReadonlyMap<string, readonly NameUse[]>; readonly byHand: ReadonlyMap<string, number>; readonly warnings: ReadonlyMap<string, readonly NameWarning[]>;
}
/** The part of a text around what changes, so that the change is on the first line. */
export function aroundChange({ before, after }: Pick<TextChange, 'before' | 'after'>, room = 110): string {
  let from = 0; while (from < after.length && after[from] === before[from]) from += 1;
  const start = after.length <= room || from < room / 3 ? 0 : after.lastIndexOf(' ', from - Math.floor(room / 4)) + 1, cut = after.slice(start, start + room);
  return `${start > 0 ? '…' : ''}${cut.trim()}${start + room < after.length ? '…' : ''}`.replaceAll(/\s+/gu, ' ');
}

type ReadText = TextChange & { readonly times: number };
/** Sentences first. Who speaks stands over every letter of a talk, and is said once. */
export function asRead(changes: readonly TextChange[], name: string): readonly ReadText[] {
  const found = new Map<string, TextChange & { times: number }>();
  for (const change of changes) { const key = `${change.definition} ${change.after}`, known = found.get(key); if (known) known.times += 1; else found.set(key, { ...change, times: 1 }); }
  return [...found.values()].sort((a, b) => Number(a.after === name) - Number(b.after === name));
}

/** Every name of the game in one list. A new name goes everywhere, and the id stays. */
export class NamesScreen implements ContentPage {
  readonly name = 'names';
  job: NamesJob = 'all'; panel: 'publish' | 'before' | null = null; news: ContentPage['news'] = null;
  readonly goLive: ContentGoLive; readonly note: CanvasTextEditor;
  #chosen = 'npc:farmer_bob'; #draft: Draft = 'people'; #search: CanvasTextEditor; #names: Names | null = null; #region: { readonly id: string; readonly step: unknown } | null = null; #fault: { readonly id: string; readonly words: string } | null = null; readonly #fields = new DraftFields();
  constructor(readonly app: StudioFrameApp) { this.goLive = new ContentGoLive(this); this.note = new CanvasTextEditor({ maxLength: 120 }); this.#search = this.#empty(); }
  #empty(): CanvasTextEditor { return new CanvasTextEditor({ maxLength: 40, onChange: () => this.app.refresh() }); }

  // ---------- the drafts ----------
  get about(): string { return this.#draft === 'items' ? 'the items' : 'the people and places'; }
  /** The draft of the name that is open: its steps to take back and its way to go live. A region has the ones of the map. */
  get session(): ContentSession | null { return this.#draft === 'map' ? null : this.#session(this.#draft); }
  #session(draft: 'people' | 'items'): ContentSession | null { return draft === 'items' ? this.app.items.session : this.app.talk.session; }
  get writable(): boolean { return this.session?.model.snapshot().access === 'write'; }
  /** Whether this person may give this thing another name. The world asks again. */
  mayRename(thing: NamedThing): boolean {
    const { controller } = this.app, draft = draftOf(thing); if (draft === 'map') return controller.tools.resolve('/build/map', controller.session.snapshot().role)?.access === 'write';
    const scopes = controller.liveAdapter()?.view().scopes; return this.#session(draft)?.model.snapshot().access === 'write' && (scopes === undefined || scopes.includes(CONTENT_KIND_SCOPE[thing.kind as SupportedContentKind]));
  }
  live(): void { this.goLive.arrived(); }
  opens(diff: DefinitionDiff): (() => void) | null { const { id } = changeSubject(this.session!, diff), found = this.names()?.byId.get(diff.id) ?? this.#names?.byId.get(id); return found ? () => this.show(found.id) : null; }
  unready(): ReturnType<NonNullable<ContentPage['unready']>> { return this.#draft === 'people' ? this.app.quests.unready().map(entry => ({ ...entry, show: () => { entry.show(); this.app.go('quests'); } })) : []; }

  names(): Names | null {
    const people = this.#session('people')?.model.snapshot(), items = this.#session('items')?.model.snapshot(), regions = this.app.map ? regionsOf(this.app.map.session.document) : [], before = this.app.map?.session.model.publishedDocument(), old = before ? regionsOf(before) : regions; if (!people || !items) return null;
    const from = [people.definitions, items.diffs, regions, old]; if (this.#names && this.#names.from.every((part, at) => part === from[at])) return this.#names;
    const written = new Map<string, SupportedContentDefinition>(people.definitions.map(entry => [entry.id, entry])), live = new Map(written);
    for (const { id, after } of items.diffs) if (after) written.set(id, after); else written.delete(id);
    for (const { id, before: was } of people.diffs) if (was) live.set(id, was); else live.delete(id);
    const things = namedThings(written, regions);
    return this.#names = { from, written, live, things, byId: new Map(things.map(thing => [thing.id, thing])), was: new Map(namedThings(live, old).map(thing => [thing.id, thing])), uses: nameUses(written), byHand: nameSpelledByHand(written),
      warnings: new Map(things.flatMap(thing => { const found = nameWarnings(things, thing, thing.name); return found.length > 0 ? [[thing.id, found]] : []; })) };
  }
  changedNames(names: Names): readonly NamedThing[] { return names.things.filter(({ id, name, short, family, follows }) => { const was = names.was.get(id); return was === undefined ? follows.length === 0 : (was.name !== name || was.short !== short || was.family !== family) && this.#differs(names, id); }); }
  /** Bob's farm has another name when Bob has one, but nobody changed the farm. */
  #differs({ written, live }: Names, id: string): boolean { const own = (from: Definitions) => { const entry = from.get(id) as { readonly displayName?: string; readonly name?: string; readonly shortName?: string; readonly familyName?: string } | undefined; return entry && [entry.displayName, entry.name, entry.shortName, entry.familyName].join('|'); }; return id.startsWith('region:') || own(written) !== own(live); }

  /** Gives a thing another name. False, with the reason on the page, when it cannot be one. */
  rename(id: string, name: string, short?: string): boolean {
    const names = this.names(), thing = names?.byId.get(id); if (!names || !thing || !this.mayRename(thing)) return false; const next = name.trim(), draft = draftOf(thing);
    const refuse = (words: string | null): boolean => { this.#fault = words === null ? null : { id, words }; this.app.refresh(); return words === null; };
    const wrong = nameFault(next, draft === 'map' ? 40 : undefined); if (wrong) return refuse(wrong); this.news = null; this.#fault = null;
    if (draft === 'map') return refuse(this.#renameRegion(id.slice('region:'.length), next));
    const session = this.#session(draft)!, now = session.definitions.get(id); if (!now) return false; const named = { ...withOtherName(now, next), ...(short === undefined ? {} : { shortName: short }) };
    if (thing.name === next && (named as { shortName?: string }).shortName === thing.short) { this.app.refresh(); return true; }
    try { return session.change('name', [parseContentDefinition(now.kind, named)], { more: true }) || refuse(session.error); } catch (error: unknown) { return refuse(error instanceof Error ? error.message : String(error)); }
  }
  /** Gives a whole family another name, in one step. */
  renameFamily(id: string, name: string): boolean {
    const names = this.names(), thing = names?.byId.get(id), next = name.trim(); if (!names || thing?.family === undefined || !this.mayRename(thing)) return false; if (next === thing.family) return true;
    const wrong = nameFault(next, FAMILY_NAME_LONGEST); this.news = null; this.#fault = wrong === null ? null : { id, words: wrong }; if (wrong) { this.app.refresh(); return false; }
    return this.#session('people')!.change('family name', withOtherFamilyName(names.written, id, next).map(person => parseContentDefinition(person.kind, person)), { more: true });
  }
  /** A name on the map is a step of the map. Typing on makes one step of it. */
  #renameRegion(id: string, name: string): string | null {
    const { session } = this.app.map!, fault = regionNameFault(regionsOf(session.document), name, id); if (fault) return fault;
    const own = () => regionsOf(session.document).find(region => region.id === id); if (!own() || own()!.name === name) return null;
    if (this.#region?.id === id && session.changes.at(-1) === this.#region.step) session.undo();
    const now = own()!, { document } = session; if (now.name === name) return null;
    session.change(normalizeMapDocumentV3({ ...document, revision: document.revision + 1, regions: regionsOf(document).map(region => region === now ? { ...region, name } : region) }), { name: `new name ${name}`, regions: true, tiles: 0, at: regionMiddle(now) ?? { tileX: Math.floor(document.width / 2), tileY: Math.floor(document.height / 2) } });
    this.#region = { id, step: session.changes.at(-1) }; return null;
  }
  /** The name that is live now, for this one thing only. */
  putBack(id: string): void { const was = this.names()?.was.get(id); if (was) { this.rename(id, was.name, was.short); if (was.family !== undefined) this.renameFamily(id, was.family); } }

  // ---------- around it ----------
  show(id: string): void {
    this.settle(); const thing = this.names()?.byId.get(id); if (!thing) return; if (id !== this.#chosen) this.#fault = null; this.#chosen = id;
    // A draft that is on its way to everybody is not left alone.
    if (!this.goLive.sending && this.#draft !== draftOf(thing)) { this.#draft = draftOf(thing); this.panel = null; }
    if (this.job !== 'all' && this.job !== 'check' && this.job !== thing.group) this.job = thing.group; this.app.refresh();
  }
  toggle(panel: 'publish' | 'before'): void { this.settle(); this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  settle(): void { this.#fields.settle(); }
  #open(job: NamesJob): void { this.settle(); this.job = job; this.#search = this.#empty(); this.news = null; const names = this.names(), first = names && !this.#found(names).some(({ id }) => id === this.#chosen) ? this.#found(names)[0] : undefined; if (first) this.show(first.id); this.app.refresh(); }
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), { session } = this;
    if (event.ctrlKey || event.metaKey) { const steps = session ?? this.app.map?.session; if (!steps) return false; if (key === 'z') { this.settle(); if (event.shiftKey) steps.redo(); else steps.undo(); return true; } if (key === 'y') { steps.redo(); return true; } return false; }
    if (event.key === 'Escape') { this.panel = null; this.app.refresh(); return true; }
    if (/^[1-8]$/u.test(key)) { this.#open(JOBS[Number(key) - 1]![0]); return true; }
    if (key === 'arrowdown' || key === 'arrowup') { const names = this.names(); if (!names) return false; const list = this.#found(names), next = list[list.findIndex(({ id }) => id === this.#chosen) + (key === 'arrowdown' ? 1 : -1)]; if (next) this.show(next.id); return true; }
    return false;
  }
  #found(names: Names): readonly NamedThing[] {
    const words = this.#search.snapshot().value.toLowerCase().split(/\s+/u).filter(Boolean);
    return names.things.filter(thing => (this.job === 'all' || (this.job === 'check' ? names.warnings.has(thing.id) : thing.group === this.job)) && words.every(word => `${thing.name} ${thing.family ?? ''} ${thing.id} ${KINDS[thing.kind] ?? ''}`.toLowerCase().includes(word)));
  }
  #picture({ id, kind }: NamedThing): UiStudioPictureSource {
    const { app } = this, icon = (name: 'box' | 'dot' | 'heat' | 'lock') => ({ icon: name });
    if (kind === 'item') return app.pictures.item(id); if (kind === 'npc') return () => { const person = this.#session('people')?.definitions.get(id); return person?.kind === 'npc' ? app.pictures.somebody(person) : undefined; };
    return kind === 'region' ? { glyph: 'regions' } : icon(kind === 'place' ? 'dot' : kind === 'enemy' || kind === 'creature' ? 'heat' : kind === 'guild' ? 'lock' : 'box');
  }

  // ---------- the page ----------
  page(): UiElement {
    const { app } = this, { studio } = ui, { width, height } = app.root.viewport, names = this.names();
    if (!names) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The names are on their way.')]);
    const thing = names.byId.get(this.#chosen) ?? names.things[0]!; this.#chosen = thing.id; if (!this.goLive.sending) this.#draft = draftOf(thing);
    const room = width - UI_STUDIO_JOBS, deep = height - UI_STUDIO_TOP - UI_STUDIO_SHELF, all = Math.min(room - 16, 860), left = Math.round(all * .42), body = Math.min(deep - 64, 420);
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'names.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: JOBS.map(([id, label, picture]) => studio.job({ id: `names.job.${id}`, label, picture: picture === 'list' || picture === 'box' || picture === 'dot' || picture === 'tools' || picture === 'warn' ? { icon: picture } : id === 'people' ? () => app.pictures.person(picture) : () => app.pictures.frame(picture), chosen: this.job === id, ...(id === 'check' && names.warnings.size > 0 ? { mark: { text: String(names.warnings.size), tone: 'needs' as const } } : {}), onPress: () => this.#open(id) })) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [app.backdrop(0, .62), ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8 }, [this.#list(names, thing, left, body), this.#one(names, thing, all - left - 8, body)]), ...this.#floats(room)]), this.#shelf(names, thing, room)]),
    ]);
  }
  #window(id: string, title: string, frame: 'window' | 'letter', width: number, body: number, children: UiElement[]): UiElement { return ui.studio.pane({ id: `names.${id}`, title, frame, layout: { width: uiFixed(width - 50), height: uiFixed(body), gap: 4 }, children }); }
  #list(names: Names, chosen: NamedThing, width: number, body: number): UiElement {
    const found = this.#found(names), job = JOBS.find(([id]) => id === this.job)!, at = Math.max(0, found.indexOf(chosen) - SHOWN + 20), shown = found.slice(at, at + SHOWN);
    const empty = this.job === 'guilds' && this.#search.snapshot().value === '' ? 'The game has no guilds yet. They come onto this list by themselves.' : this.job === 'check' ? 'Nothing to look at.' : 'Nothing has that name.';
    return this.#window('list', this.job === 'all' ? 'All names' : job[1], 'window', width, body, [ui.input({ id: 'names.search', label: 'Find', placeholder: 'A name or an id', editor: this.#search, layout: wide }),
      ui.scrollArea({ width: 'grow', height: 'grow' }, [...(found.length === 0 ? [ui.text(empty, { wrap: true, layout: wide })] : shown.map(thing => { const uses = names.uses.get(thing.id)?.length ?? 0, warned = names.warnings.has(thing.id);
        return ui.studio.row({ id: `names.row.${thing.id}`, label: thing.name, words: thing.id, picture: this.#picture(thing), chosen: thing.id === chosen.id, ...(uses > 0 || warned ? { after: uses > 0 ? count(uses, 'text', 'texts') : 'Look', tone: warned ? 'warn' as const : 'muted' as const } : {}), onPress: () => this.show(thing.id) }); })),
        ...(found.length > shown.length ? [ui.studio.quiet(`${found.length - shown.length} more. Type a part of the name.`, { layout: wide })] : [])])]);
  }
  #one(names: Names, thing: NamedThing, width: number, body: number): UiElement {
    const { studio } = ui, { id } = thing, may = this.mayRename(thing), was = names.was.get(id), other = was !== undefined && (was.name !== thing.name || was.short !== thing.short || was.family !== thing.family) && this.#differs(names, id), warnings = names.warnings.get(id) ?? [], uses = names.uses.get(id) ?? [], hand = names.byHand.get(id) ?? 0, fault = this.#fault?.id === id ? this.#fault.words : null, small = body < 260;
    const longest = draftOf(thing) === 'map' ? 40 : 48, field = this.#fields.field(`${id}.name`, thing.name, value => { this.rename(id, value); }, { most: longest }), person = names.written.get(id), called = person?.kind === 'npc' && person.mount === undefined && /\s/u.test(thing.name);
    // Without a new name the texts are set beside ones without any name, so that one sees where it stands.
    const beside = other ? names.live.get(id) : person && withOtherName(person, '*'), texts = beside ? textChanges(uses, new Map(names.written).set(id, beside), names.written) : [], rows = asRead(texts, thing.name), again = other ? this.#again(names, id, uses) : [];
    const said = (name: string, input: UiElement) => row([ui.text(name, { layout: { width: uiFixed(34) } }), input]);
    return this.#window('one', thing.name, 'letter', width, body, [
      row([studio.picture({ label: thing.name, picture: this.#picture(thing), well: true, layout: { width: uiFixed(38), height: uiFixed(38) } }), ui.flex({ width: 'grow', gap: 2 }, [ui.fact({ name: 'What', value: thing.group === 'items' && thing.kind === 'npc' ? 'Boat' : thing.group === 'creatures' && thing.kind === 'npc' ? 'Animal to ride' : KINDS[thing.kind] ?? thing.kind }), ui.fact({ name: 'Id, never changes', value: id.replace(/^region:/u, '') })])], 8),
      said('Name', ui.input({ id: 'names.name', label: 'Name', editor: field, readOnly: !may, layout: wide })),
      ...(called ? [said('Called', ui.input({ id: 'names.called', label: 'What people call them', editor: this.#fields.field(`${id}.called`, thing.short ?? '', value => { const now = this.names()?.byId.get(id); if (now && value.trim() !== '') this.rename(id, now.name, value.trim()); }, { most: 24 }), readOnly: !may, layout: wide }))] : []),
      ...(thing.family === undefined ? [] : [said('Family', ui.input({ id: 'names.family', label: 'The name of the whole family', editor: this.#fields.field(`${id}.family`, thing.family, value => { this.renameFamily(id, value); }, { most: FAMILY_NAME_LONGEST }), readOnly: !may, layout: wide }))]),
      ...(fault ? [studio.row({ id: 'names.fault', label: fault, picture: { icon: 'cross' } })] : []),
      ...warnings.slice(0, small ? 2 : 4).map((warning, index) => studio.row({ id: `names.warning.${index}`, label: warning.words, picture: { icon: 'warn' }, ...(warning.other === undefined ? {} : { after: 'Show', onPress: () => this.show(warning.other!) }) })),
      ...thing.follows.map(follows => studio.row({ id: `names.follows.${follows}`, label: `Has the name of ${names.byId.get(follows)?.name ?? 'somebody'} in it`, picture: { icon: 'swap' }, after: 'Show', onPress: () => this.show(follows) })),
      ...(other ? [row([ui.text(`Live now: ${[was.name, was.family].filter(Boolean).join(' ')}`, { overflow: 'ellipsis', layout: wide }), ui.button({ id: 'names.back', label: 'Put it back', icon: 'turn', size: 'sm', disabled: !may, onPress: () => this.putBack(id) })])] : []),
      ...(!may ? [studio.quiet('You may look at this name, not change it.', { layout: wide })] : other ? [studio.quiet(draftOf(thing) === 'map' ? 'Goes live with the map.' : draftOf(thing) === 'items' ? 'Goes live with the items.' : 'Goes live with people, talk, quests and places.', { layout: wide })] : []),
      ui.heading(other ? texts.length === 0 ? 'No text changes' : `${count(texts.length, 'text reads', 'texts read')} so from then on` : texts.length === 0 ? 'No text names it' : `Stands in ${count(texts.length, 'text', 'texts')}`),
      ...(hand > 0 ? [studio.quiet(`${count(hand, 'more has', 'more have')} this word typed by hand and ${hand === 1 ? 'stays' : 'stay'} as ${hand === 1 ? 'it is' : 'they are'}.`, { layout: wide })] : []),
      ...(thing.kind === 'region' ? [studio.quiet('Players read it on the map and when they walk in.', { layout: wide })] : []),
      ui.scrollArea({ width: 'grow', height: 'grow', gap: 2 }, [...(again.length > 0 ? [ui.text(`${count(again.length, 'text says', 'texts say')} he or she. Does it still fit ${thing.short ?? thing.name}? These words do not change by themselves.`, { wrap: true, layout: wide }), ...again] : []), ...rows.slice(0, TEXTS).map((text, index) => this.#text(names, text, index)), ...(rows.length > TEXTS ? [studio.quiet(`And ${rows.length - TEXTS} more.`, { layout: wide })] : [])]),
    ]);
  }
  /** Texts to read again after a new name, because they say he or she. */
  #again(names: Names, id: string, uses: readonly NameUse[]): UiElement[] {
    return heOrShe(names.written, id, uses).map(({ definition, path, text, word }, index) => {
      const after = fillNames(text, names.written), at = after.search(new RegExp(`(?<![\\p{L}\\p{N}_])${word}(?![\\p{L}\\p{N}_])`, 'u'));
      return this.#text(names, { definition, path, before: after.slice(0, Math.max(0, at)), after, times: 1 }, index, 'again');
    });
  }
  /** One text, and where it stands. */
  #text(names: Names, change: ReadText, index: number, list: 'text' | 'again' = 'text'): UiElement {
    const people = this.#session('people'), definition = people?.definitions.get(change.definition), own = names.byId.get(change.definition), where = own ? KINDS[own.kind] ?? own.name : people ? changeSubject(people, { id: change.definition, ...(definition ? { after: definition } : {}) }).name : '';
    return ui.studio.row({ id: `names.${list}.${index}`, label: aroundChange(change), ...(list === 'again' ? { picture: { icon: 'warn' as const } } : {}), words: change.times > 1 ? `${where}, ${change.times} times` : where, ...(own ? { after: 'Show', onPress: () => this.show(own.id) } : {}) });
  }
  #shelf(names: Names, thing: NamedThing, room: number): UiElement {
    const { studio } = ui, changed = this.changedNames(names), fit = Math.max(2, Math.floor((room - 100) / 74));
    return studio.band({ id: 'names.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', align: 'center' }, children: changed.length === 0 ? [studio.quiet('Names you change stand here until they go live. The ids behind them never change.', { layout: wide })]
      : [studio.quiet(count(changed.length, 'new name', 'new names'), { layout: { width: uiFixed(66), shrink: 0 } }), studio.gap(), ...changed.slice(0, fit).map(entry => studio.choice({ id: `names.changed.${entry.id}`, label: entry.name, picture: this.#picture(entry), fit: 'contain', layout: { width: uiFixed(72) }, chosen: entry.id === thing.id, onPress: () => this.show(entry.id) })), ...(changed.length > fit ? [studio.quiet(`and ${changed.length - fit} more`)] : [])] });
  }
  #floats(room: number): UiElement[] {
    const { session } = this, floats: UiElement[] = [];
    if (session && this.panel) floats.push(ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [this.panel === 'publish' ? contentPublishWindow(this, session) : contentBeforeWindow(this, session)]));
    const news = this.news; if (news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 260) / 2))), bottom: uiFixed(6) } }, [contentNews(this, news)]));
    return floats;
  }
}
