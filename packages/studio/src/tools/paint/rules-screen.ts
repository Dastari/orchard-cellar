import { CONTENT_FIELD_SCHEMAS, parseContentDefinition, type SupportedContentDefinition, type SupportedContentKind } from '@orchard/sim';
import { CanvasTextEditor, ui, uiFixed, UiSchemaFormState, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import { CONTENT_KIND_SCOPE } from '../../../../sim/src/studio-scopes.js';
import { studioLiveContentSnapshot } from '../../shell/live-content-readiness.js';
import type { DefinitionDiff } from '../items/contracts.js';
import { itemsHeadFromConnection, itemsHistoryFromConnection } from '../items/connection.js';
import { studioRulesModel } from '../items/live-model.js';
import type { StudioFrameApp } from './app.js';
import { contentBeforeWindow, ContentGoLive, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import { ContentSession, definitionName, plainName } from './content-session.js';
import { DraftFields } from './draft-fields.js';
import { drawingOf, ELSEWHERE, KIND_NAMES, lootChance, movedOffer, OWN_PAGE, percentWords, readFact, RULE_FACTS, RULE_GROUPS, ruleDraftOf, ruleGroupOf, rulePageOf, shownFact, stepOf, withFact, withLootEntry, withMoreLoot, withOffer, withoutLootEntry, withoutOffer, type RuleFact, type RuleGroupId } from './rules-groups.js';

type Definition = SupportedContentDefinition; type Shop = Extract<Definition, { kind: 'shop' }>; type Loot = Extract<Definition, { kind: 'loot' }>;
/** The list of groups scrolls on a low screen, so its names need the room of the bar beside them. */
/** What a job is tall, and tall enough on a low screen. */
const JOB = 24, LOW_JOB = 22;
const wide = { width: 'grow' } as const, SHOWN = 120, REST = 400;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
interface Choosing { readonly title: string; readonly pick: (id: string) => void; readonly not: ReadonlySet<string> }
interface Form { readonly id: string; readonly source: Definition; readonly state: UiSchemaFormState }

/** Everything of the game that is a rule or a number: shops and prices, loot, enemies, animals, crops, things, magic. The most used
 * numbers stand on top in plain words, and every other fact of the thing below them. */
export class RulesScreen implements ContentPage {
  readonly name = 'rules';
  job: RuleGroupId = 'shops'; panel: 'publish' | 'before' | null = null; news: ContentPage['news'] = null;
  readonly goLive: ContentGoLive; readonly note: CanvasTextEditor;
  #chosen: string | null = null; #kind: SupportedContentKind = 'shop'; #rules: ContentSession | null = null; #search: CanvasTextEditor; #choosing: Choosing | null = null; #all = false; #form: Form | null = null; #timer: ReturnType<typeof setTimeout> | null = null; #fault: { readonly id: string; readonly words: string } | null = null; readonly #fields = new DraftFields();
  constructor(readonly app: StudioFrameApp) { this.goLive = new ContentGoLive(this); this.note = new CanvasTextEditor({ maxLength: 120 }); this.#search = this.#empty(); }
  #empty(): CanvasTextEditor { return new CanvasTextEditor({ maxLength: 40, onChange: () => this.app.refresh() }); }

  // ---------- the drafts ----------
  /** The draft of the rules themselves. Shops belong to the items, enemies and places to the people. */
  get rules(): ContentSession | null {
    const { controller } = this.app, live = controller.liveAdapter(); if (live === null || studioLiveContentSnapshot(live).mode !== 'ready') return null;
    const access = controller.tools.resolve('/author/world-tables', controller.session.snapshot().role)?.access ?? 'hidden', model = studioRulesModel(controller, access);
    if (this.#rules?.model !== model) this.#rules = new ContentSession(model, () => { this.news = null; this.app.refresh(); });
    return this.#rules;
  }
  #sessionOf(kind: SupportedContentKind): ContentSession | null { const draft = ruleDraftOf(kind); return draft === 'items' ? this.app.items.session : draft === 'people' ? this.app.talk.session : draft === 'rules' ? this.rules : null; }
  get session(): ContentSession | null { return this.#sessionOf(this.#kind); }
  get about(): string { const draft = ruleDraftOf(this.#kind); return draft === 'items' ? 'the items and shops' : draft === 'people' ? 'the people and places' : 'the rules'; }
  /** The world asks again for every one of them. */
  mayChange(kind: SupportedContentKind): boolean { const scopes = this.app.controller.liveAdapter()?.view().scopes; return this.#sessionOf(kind)?.model.snapshot().access === 'write' && (scopes === undefined || scopes.includes(CONTENT_KIND_SCOPE[kind])); }
  get writable(): boolean { return this.mayChange(this.#kind); }
  /** The items and the people hear of the world on their own pages. */
  live(): void { const { rules } = this, view = this.app.controller.liveAdapter()?.view(); if (rules && view) { const head = itemsHeadFromConnection(view); if (head) rules.model.receiveHead(head); rules.model.receiveHistory(itemsHistoryFromConnection(view)); rules.follow(); } this.goLive.arrived(); }
  opens(diff: DefinitionDiff): (() => void) | null { const kind = diff.definitionKind as SupportedContentKind, own = OWN_PAGE[kind]; return ruleGroupOf(kind) ? () => this.show(diff.id) : own === undefined ? null : () => { const { app } = this; if (kind === 'item' || kind === 'recipe') app.items.opens(diff)?.(); else if (own === 'rooms') { app.roomEditor.opens(diff)?.(); return; } else app.talk.opens(diff)?.(); app.go(own); }; }
  unready(): ReturnType<NonNullable<ContentPage['unready']>> { return ruleDraftOf(this.#kind) === 'people' ? this.app.quests.unready().map(entry => ({ ...entry, show: () => { entry.show(); this.app.go('quests'); } })) : []; }

  // ---------- around it ----------
  /** Opens the page of one definition. False: it does not stand here. */
  show(id: string): boolean {
    const kind = id.slice(0, id.indexOf(':')) as SupportedContentKind, entry = this.#sessionOf(kind)?.definitions.get(id), group = entry ? rulePageOf(entry) : null; if (!group) return false; this.settle();
    // A draft that is on its way to everybody is not left alone.
    if (this.goLive.sending && ruleDraftOf(kind) !== ruleDraftOf(this.#kind)) return false;
    if (id !== this.#chosen) { this.#choosing = null; this.#form = null; this.#fault = null; this.#all = false; } if (ruleDraftOf(kind) !== ruleDraftOf(this.#kind)) this.panel = null;
    this.job = group.id; this.#chosen = id; this.#kind = kind; this.app.refresh(); return true;
  }
  get chosen(): string | null { return this.#chosen; }
  open(job: RuleGroupId): void { this.settle(); if (this.goLive.sending) return; this.job = job; this.#search = this.#empty(); this.#choosing = null; this.news = null; const kind = RULE_GROUPS.find(({ id }) => id === job)!.kinds[0]; if (kind) { if (ruleDraftOf(kind) !== ruleDraftOf(this.#kind)) this.panel = null; this.#kind = kind; this.#chosen = null; this.#form = null; this.#all = false; } this.app.refresh(); }
  toggle(panel: 'publish' | 'before'): void { this.settle(); this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  settle(): void { this.#fields.settle(); if (this.#timer !== null) this.#takeForm(); }
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), { session } = this;
    if (event.ctrlKey || event.metaKey) { if (!session) return false; if (key === 'z') { this.settle(); if (event.shiftKey) session.redo(); else session.undo(); return true; } if (key === 'y') { session.redo(); return true; } return false; }
    if (event.key === 'Escape') { if (this.#choosing) this.#choosing = null; else this.panel = null; this.app.refresh(); return true; }
    if (/^[1-9]$/u.test(key)) { this.open(RULE_GROUPS[Number(key) - 1]!.id); return true; }
    if (key === 'arrowdown' || key === 'arrowup') { const list = this.#found(), next = list[list.findIndex(({ id }) => id === this.#chosen) + (key === 'arrowdown' ? 1 : -1)]; if (next) this.show(next.id); return true; }
    return false;
  }
  #change(name: string, value: Definition, more = false): boolean {
    const session = this.#sessionOf(value.kind); if (!session || !this.mayChange(value.kind)) return false; this.news = null;
    try { this.#fault = null; if (session.change(name, [parseContentDefinition(value.kind, value)], { more })) return true; this.#fault = { id: value.id, words: session.error ?? '' }; } catch (error: unknown) { this.#fault = { id: value.id, words: error instanceof Error ? error.message : String(error) }; }
    this.app.refresh(); return false;
  }

  // ---------- what a thing is called and how it looks ----------
  nameOf(entry: Definition): string {
    if (entry.kind === 'shop') { for (const one of this.#sessionOf('npc')?.definitions.values() ?? []) if (one.kind === 'npc' && one.shop === entry.id) return one.displayName; }
    if (entry.kind === 'process') { const made = entry.outputs[0]?.item; if (made) return this.#itemName(made); }
    if (entry.kind === 'spawn') return `${this.#named(entry.target)}: ${plainName(entry.id)}`;
    if (entry.kind === 'balance') return plainName(entry.id);
    return definitionName(entry, entry.id);
  }
  #named(id: string): string { const kind = id.slice(0, id.indexOf(':')) as SupportedContentKind, found = this.#sessionOf(kind)?.definitions.get(id); return found ? this.nameOf(found) : plainName(id); }
  #itemName(id: string): string { return definitionName(this.#sessionOf('item')?.definitions.get(id), id); }
  picture(entry: Definition): UiStudioPictureSource {
    const { pictures } = this.app, art = (name: unknown): UiStudioPictureSource | null => typeof name === 'string' ? () => pictures.frame(name) : null;
    const drawing = drawingOf(entry); if (drawing) return () => pictures.person(drawing) ?? pictures.frame(drawing);
    // Ore, stones and plants to pick show what one gets from them.
    const loot = entry.kind === 'loot' ? entry : entry.kind === 'resource' ? this.#sessionOf('loot')?.definitions.get(entry.loot) : undefined;
    const item = entry.kind === 'item' ? entry.id : entry.kind === 'crop' ? entry.harvestItem : entry.kind === 'process' ? entry.outputs[0]?.item : entry.kind === 'shop' ? entry.offers[0]?.item : loot?.kind === 'loot' ? loot.groups.flatMap(({ entries }) => entries.flatMap(({ target }) => 'item' in target ? [target.item] : []))[0] : undefined;
    if (item) return pictures.item(item);
    return art(readFact(entry, 'presentation.asset') ?? readFact(entry, 'components.sprite.asset') ?? readFact(entry, 'visual.asset') ?? readFact(entry, 'iconAsset')) ?? { icon: ruleGroupOf(entry.kind)?.icon ?? 'box' };
  }
  /** What stands in the list. Whoever types a name finds it in every group, not only in the one that is open. */
  #found(): readonly Definition[] {
    const words = this.#search.snapshot().value.toLowerCase().split(/\s+/u).filter(Boolean), groups = RULE_GROUPS.filter(({ id }) => words.length > 0 || id === this.job), kinds = [...new Set(groups.flatMap(group => group.kinds))];
    return kinds.flatMap(kind => [...this.#sessionOf(kind)?.definitions.values() ?? []].filter(entry => entry.kind === kind && entry.retired !== true && groups.some(({ id }) => id === rulePageOf(entry)?.id)).map(entry => ({ entry, name: this.nameOf(entry) })).filter(({ entry, name }) => words.every(word => `${name} ${entry.id} ${KIND_NAMES[kind] ?? ''} ${entry.kind === 'balance' ? entry.group : ''}`.toLowerCase().includes(word))).sort((a, b) => a.name.localeCompare(b.name)).map(({ entry }) => entry));
  }
  /** How many changes wait in one of the three drafts. */
  waiting(): number { return this.rules?.changes.length ?? 0; }

  // ---------- the page ----------
  page(): UiElement {
    const { app } = this, { studio } = ui, { width, height } = app.root.viewport; if (!this.#sessionOf(this.#kind)) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The rules are on their way.')]);
    const list = this.#found(), chosen = this.job === 'elsewhere' ? null : (this.#chosen !== null ? this.session!.definitions.get(this.#chosen) : undefined) ?? list[0] ?? null;
    if (chosen) { this.#chosen = chosen.id; if (!this.goLive.sending) this.#kind = chosen.kind; }
    const fits = (tall: number) => height >= UI_STUDIO_TOP + 8 + RULE_GROUPS.length * tall, low = !fits(JOB + 2), scrolls = !fits(LOW_JOB), strip = UI_STUDIO_JOBS + (scrolls ? 14 : 0), room = width - strip, deep = height - UI_STUDIO_TOP - UI_STUDIO_SHELF, all = Math.min(room - 16, 900), left = Math.max(Math.round(all * .32), Math.min(196, Math.round(all * .4))), body = Math.min(deep - 16, 488), sessions = new Set((['shop', 'enemy', 'loot'] as const).flatMap(kind => this.#sessionOf(kind) ?? [])), changed = new Set([...sessions].flatMap(session => session.changes.map(({ definitionKind }) => ruleGroupOf(definitionKind as SupportedContentKind)?.id)));
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'rules.jobs', edge: 'left', layout: { width: uiFixed(strip), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: low ? 0 : 2 }, children: (jobs => scrolls ? [ui.scrollArea({ width: 'grow', height: 'grow' }, jobs)] : jobs)(RULE_GROUPS.map(({ id, name, icon }) => studio.job({ id: `rules.job.${id}`, label: name, picture: { icon }, chosen: this.job === id, layout: { height: uiFixed(low ? LOW_JOB : JOB) }, ...(changed.has(id) ? { mark: { text: '!', tone: 'ready' as const } } : {}), onPress: () => this.open(id) }))) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [ui.studio.ground(), ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8 }, this.job === 'elsewhere' ? [this.#elsewhere(Math.min(all, 560), body)]
        : [this.#list(list, chosen, left, body), chosen ? this.#one(chosen, all - left - 8, body) : ui.flex({ width: uiFixed(all - left - 8) }, [])]), ...this.#floats(room)]), this.#shelf()]),
    ]);
  }
  #window(id: string, title: string, width: number, body: number, children: UiElement[], onClose?: () => void): UiElement { return ui.studio.pane({ id: `rules.${id}`, title, ...(onClose ? { onClose } : {}), width, height: body, children }); }
  #list(list: readonly Definition[], chosen: Definition | null, width: number, body: number): UiElement {
    const at = Math.max(0, chosen ? list.indexOf(chosen) - SHOWN + 20 : 0), shown = list.slice(at, at + SHOWN), group = RULE_GROUPS.find(({ id }) => id === this.job)!;
    return this.#window('list', group.name, width, body, [ui.input({ id: 'rules.search', label: 'Find', placeholder: 'Any name, in every group', editor: this.#search, layout: wide }),
      ui.scrollArea({ width: 'grow', height: 'grow' }, [...(shown.length === 0 ? [ui.text('Nothing has that name.')] : shown.map(entry => ui.studio.row({ id: `rules.row.${entry.id}`, label: this.nameOf(entry), words: group.kinds.length > 1 || this.#search.snapshot().value.trim() !== '' ? entry.kind === 'balance' ? plainName(entry.group) : KIND_NAMES[entry.kind] ?? plainName(entry.kind) : entry.id, picture: this.picture(entry), chosen: entry.id === chosen?.id, ...(this.mayChange(entry.kind) ? {} : { after: 'Look only' }), onPress: () => this.show(entry.id) }))), ...(list.length > shown.length ? [ui.studio.quiet(`${list.length - shown.length} more. Type a part of the name.`, { layout: wide })] : [])])]);
  }
  #one(entry: Definition, width: number, body: number): UiElement {
    const { studio } = ui, may = this.mayChange(entry.kind), fault = this.#fault?.id === entry.id ? this.#fault.words : null, choosing = this.#choosing;
    if (choosing) return this.#window('choose', choosing.title, width, body, this.#chooser(choosing), () => { this.#choosing = null; this.app.refresh(); });
    const facts = (RULE_FACTS[entry.kind] ?? []).filter(fact => shownFact(entry, fact) !== null), own = entry.kind === 'shop' || entry.kind === 'loot', form = this.#all || !own && facts.length === 0;
    const parts = form ? [this.#every(entry, may)] : [ui.scrollArea({ width: 'grow', height: 'grow', gap: 4 }, [...facts.map(fact => this.#number(entry, fact, may)), ...(entry.kind === 'shop' ? this.#shop(entry, may) : entry.kind === 'loot' ? this.#loot(entry, may) : [])])];
    return this.#window('one', this.nameOf(entry), width, body, [
      row([studio.picture({ label: this.nameOf(entry), picture: this.picture(entry), well: true, layout: { width: uiFixed(38), height: uiFixed(38) } }), ui.flex({ width: 'grow', gap: 2 }, [ui.fact({ name: 'What', value: KIND_NAMES[entry.kind] ?? plainName(entry.kind) }), ui.fact({ name: width < 420 ? 'Id' : 'Id, never changes', value: entry.id })]),
        ...(own || facts.length > 0 ? [ui.button({ id: 'rules.all', label: this.#all ? 'Less' : 'Every fact', icon: 'list', size: 'sm', onPress: () => { this.settle(); this.#all = !this.#all; this.app.refresh(); } })] : [])], 8),
      ...(may ? [] : [studio.quiet('You may look at it. To change it you need the right for it, which the owner gives.', { layout: wide })]),
      ...(entry.kind === 'balance' && typeof entry.description === 'string' ? [ui.text(entry.description, { wrap: true, layout: wide })] : []),
      ...(fault ? [studio.row({ id: 'rules.fault', label: 'The world would not read that', words: fault, lines: 2, picture: { icon: 'cross' } })] : []), ...parts,
    ]);
  }
  #number(entry: Definition, fact: RuleFact, may: boolean): UiElement { return this.#stepper(`rules.fact.${fact.path}`, fact.name, `${entry.id}.${fact.path}`, shownFact(entry, fact)!, { step: stepOf(shownFact(entry, fact)!, fact), least: (fact.least ?? 0), was: this.#was(entry, fact) }, may, next => { const now = this.#now(entry); if (now && shownFact(now, fact) !== next) this.#change(fact.name.toLowerCase(), withFact(now, fact, next), true); }); }
  #was(entry: Definition, fact: RuleFact): number | null { const live = this.#sessionOf(entry.kind)?.model.liveDefinition(entry.id); return live ? shownFact(live, fact) : null; }
  #now<T extends Definition>(entry: T): T | null { return (this.#sessionOf(entry.kind)?.definitions.get(entry.id) as T | undefined) ?? null; }
  #stepper(id: string, name: string, key: string, now: number, limits: { readonly step: number; readonly least: number; readonly was?: number | null }, may: boolean, set: (next: number) => void, picture?: UiStudioPictureSource): UiElement {
    const { step, least, was } = limits, take = (next: number) => { if (Number.isFinite(next)) set(Math.max(least, Math.round(next * 1000) / 1000)); }, editor = this.#fields.field(key, String(now), value => { if (/^-?\d+([.]\d+)?$/u.test(value.trim())) take(Number(value)); }, { most: 12 });
    return ui.flex({ direction: 'row', width: 'grow', align: 'center', gap: 4, shrink: 0, height: uiFixed(20) }, [...(picture ? [ui.studio.picture({ label: name, picture, layout: { width: uiFixed(18), height: uiFixed(18) } })] : []), ui.text(name, { overflow: 'ellipsis', layout: wide }), ...(was !== undefined && was !== null && was !== now ? [ui.studio.quiet(`was ${was}`, { layout: { width: uiFixed(40) } })] : []),
      ui.button({ id: `${id}.less`, label: '', ariaLabel: `${name}: less`, icon: 'minus', size: 'sm', disabled: !may || now <= least, onPress: () => take(now - step) }), ui.input({ id, label: name, editor, inputMode: 'decimal', size: 'sm', readOnly: !may, layout: { width: uiFixed(48) } }), ui.button({ id: `${id}.more`, label: '', ariaLabel: `${name}: more`, icon: 'plus', size: 'sm', disabled: !may, onPress: () => take(now + step) })]);
  }

  // ---------- shops ----------
  /** What stands in the shop and what it costs. The price belongs to the thing, so it is the same in every shop. */
  #shop(shop: Shop, may: boolean): UiElement[] {
    const session = this.#sessionOf('shop')!, keep = (name: string, change: (now: Shop) => Shop) => () => { const now = this.#now(shop); if (now) this.#change(name, change(now)); };
    const line = (id: string, index: number): UiElement => { const item = session.definitions.get(id), buy = item?.kind === 'item' ? item.economy.buy : null, live = session.model.liveDefinition(id);
      const price = item?.kind !== 'item' ? ui.text(`${plainName(id)} is gone`) : this.#stepper(`rules.price.${id}`, item.displayName, `${id}.price`, buy ?? 0, { step: buy !== null && buy >= 100 ? 10 : 1, least: 1, was: live?.kind === 'item' ? live.economy.buy : null }, may && this.mayChange('item'), next => { const now = session.definitions.get(id); if (now?.kind === 'item' && now.economy.buy !== next) this.#change(`price of ${now.displayName}`, { ...now, economy: { ...now.economy, buy: next } }, true); }, this.app.pictures.item(id));
      return row([price, ui.button({ id: `rules.offer.${id}.up`, label: '', ariaLabel: 'Further up', icon: 'up', size: 'sm', disabled: !may || index === 0, onPress: keep('order in the shop', now => movedOffer(now, id, -1)) }), ui.button({ id: `rules.offer.${id}.away`, label: '', ariaLabel: 'Take it out of the shop', icon: 'cross', size: 'sm', disabled: !may, onPress: keep('taken out of the shop', now => withoutOffer(now, id)) })]); };
    return [ui.heading(`${shop.offers.length} ${shop.offers.length === 1 ? 'thing' : 'things'} to buy, price in bronze`), ...shop.offers.map(({ item }, index) => line(item, index)),
      ui.button({ id: 'rules.offer.more', label: 'Sell one more thing', icon: 'plus', size: 'md', layout: wide, disabled: !may, onPress: () => this.#choose('Which thing?', new Set(shop.offers.map(({ item }) => item)), id => { const now = this.#now(shop); if (now) this.#change('one more thing in the shop', withOffer(now, id)); }) }),
      ui.studio.quiet('A price is the same in every shop.', { layout: wide })];
  }

  // ---------- loot ----------
  #loot(loot: Loot, may: boolean): UiElement[] {
    const change = (name: string, make: (now: Loot) => Loot, more = false) => { const now = this.#now(loot); if (now) this.#change(name, make(now), more); };
    return loot.groups.flatMap((group, index) => [ui.heading(group.entries.length > 1 ? 'One of these' : index === 0 ? 'Always this' : 'And this'), ...((group.conditions?.length ?? 0) > 0 ? [ui.studio.quiet('Only sometimes. Every fact says when.', { layout: wide })] : []),
      ...group.entries.flatMap(entry => { const { target } = entry, item = 'item' in target ? target.item : null, name = item ? this.#itemName(item) : `Another list: ${plainName('loot' in target ? String(target.loot) : entry.id)}`, id = `rules.loot.${group.id}.${entry.id}`, key = `${loot.id}.${group.id}.${entry.id}`;
        const amount = (part: 'min' | 'max', words: string) => this.#stepper(`${id}.${part}`, words, `${key}.${part}`, Number((target as { min?: number; max?: number })[part] ?? 1), { step: 1, least: 1 }, may, next => change(`how much ${name}`, now => withLootEntry(now, group.id, entry.id, one => { const was = one.target as { min: number; max: number }, made = { ...was, [part]: next }; return { ...one, target: { ...made, min: part === 'max' ? Math.min(made.min, next) : next, max: part === 'min' ? Math.max(made.max, next) : next } } as typeof one; }), true));
        return [row([ui.studio.row({ id, label: name, words: `${group.entries.length > 1 ? percentWords(lootChance(group, entry)) : 'The only one'}${(entry.conditions?.length ?? 0) > 0 ? ', only sometimes' : ''}`, picture: item ? this.app.pictures.item(item) : { icon: 'collect' } }), ui.button({ id: `${id}.away`, label: '', ariaLabel: `No more ${name}`, icon: 'cross', size: 'sm', disabled: !may || group.entries.length < 2, onPress: () => change(`no more ${name}`, now => withoutLootEntry(now, group.id, entry.id)) })]),
          ...(group.entries.length > 1 ? [this.#stepper(`${id}.weight`, 'How often, against the others', `${key}.weight`, entry.weight, { step: 1, least: 1 }, may, next => change(`how often ${name}`, now => withLootEntry(now, group.id, entry.id, one => ({ ...one, weight: next })), true))] : []), ...(item ? [amount('min', 'At least'), amount('max', 'At most')] : [])]; }),
      ui.button({ id: `rules.loot.${group.id}.more`, label: 'One more thing', icon: 'plus', size: 'sm', disabled: !may, onPress: () => this.#choose('Which thing?', new Set(), item => change('one more thing in the loot', now => withMoreLoot(now, group.id, item))) })]);
  }
  #choose(title: string, not: ReadonlySet<string>, pick: (id: string) => void): void { this.settle(); this.#search = this.#empty(); this.#choosing = { title, not, pick }; this.app.refresh(); }
  #chooser({ pick, not }: Choosing): UiElement[] {
    const words = this.#search.snapshot().value.toLowerCase().split(/\s+/u).filter(Boolean), all = [...this.#sessionOf('item')?.definitions.values() ?? []].filter(entry => entry.kind === 'item' && entry.retired !== true && !not.has(entry.id) && words.every(word => `${entry.displayName} ${entry.id}`.toLowerCase().includes(word)));
    return [ui.input({ id: 'rules.choose.search', label: 'Find a thing', placeholder: 'bread, iron, lamp', editor: this.#search, layout: wide }), ui.scrollArea({ width: 'grow', height: 'grow' }, [...all.slice(0, 60).map(entry => ui.studio.row({ id: `rules.choose.${entry.id}`, label: definitionName(entry, entry.id), words: entry.id, picture: this.app.pictures.item(entry.id), onPress: () => { this.#choosing = null; this.#search = this.#empty(); pick(entry.id); this.app.refresh(); } })), ...(all.length > 60 ? [ui.studio.quiet(`${all.length - 60} more. Type a part of the name.`, { layout: wide })] : [])])];
  }

  // ---------- every fact ----------
  /** The form of everything the game knows of this thing. It is taken into the draft a moment after the last change. */
  #every(entry: Definition, may: boolean): UiElement {
    const written = this.#sessionOf(entry.kind)!.model.snapshot().definitions.find(({ id }) => id === entry.id) ?? entry;
    // An undo, or somebody else, may have changed the thing: the form starts again from what is there, with the same parts open.
    if (this.#form?.id !== entry.id || this.#timer === null && this.#form.source !== written && JSON.stringify(this.#form.state.value) !== JSON.stringify(written)) { const open = this.#form?.id === entry.id ? this.#form.state.expanded : []; const state = new UiSchemaFormState(written); for (const key of open) state.expanded.add(key); this.#form = { id: entry.id, source: written, state }; }
    const references = [...this.#sessionOf(entry.kind)!.definitions.values()].map(one => ({ id: one.id, kind: one.kind, label: definitionName(one, one.id) }));
    return ui.schemaForm({ id: 'rules.form', graph: CONTENT_FIELD_SCHEMAS, schema: CONTENT_FIELD_SCHEMAS.roots[entry.kind]!, state: this.#form.state, readOnly: !may, references, onOpenReference: id => { this.reach(id); }, onApply: () => { this.#takeForm(); }, onChange: () => { if (this.#timer !== null) clearTimeout(this.#timer); this.#timer = setTimeout(() => { this.#takeForm(); }, REST); } });
  }
  #takeForm(): void {
    if (this.#timer !== null) clearTimeout(this.#timer); this.#timer = null; const form = this.#form, session = form && this.#sessionOf(form.id.slice(0, form.id.indexOf(':')) as SupportedContentKind), now = form && session?.definitions.get(form.id); if (!form || !now) return;
    try { form.state.commitNumbers(); } catch (error: unknown) { this.#fault = { id: form.id, words: error instanceof Error ? error.message : String(error) }; this.app.refresh(); return; }
    this.#change('facts', structuredClone(form.state.value) as Definition, true);
  }
  /** Opens the page of any definition, here or on the page that is its own. */
  reach(id: string): boolean {
    const kind = id.slice(0, id.indexOf(':')) as SupportedContentKind, own = OWN_PAGE[kind], { app } = this; if (!own) return this.show(id);
    if (kind === 'recipe') { const recipe = app.items.session?.definitions.get(id); if (recipe?.kind !== 'recipe') return false; app.items.show(recipe.output.item, 'recipe'); } else if (own === 'items') app.items.show(id); else if (own === 'rooms') { app.roomEditor.showPrivate(id); return true; } else if (own === 'people') app.people.show(id); else if (own === 'talk') app.talk.showTalk(id); else app.quests.show(id);
    app.go(own); return true;
  }

  // ---------- the rest ----------
  #elsewhere(width: number, body: number): UiElement { return this.#window('elsewhere', 'What cannot be changed here', width, body, [ui.scrollArea({ width: 'grow', height: 'grow', gap: 6 }, ELSEWHERE.map(({ name, why, where }) => ui.flex({ width: 'grow', gap: 2, shrink: 0 }, [ui.heading(name), ui.text(why, { wrap: true, layout: wide }), ui.fact({ icon: 'right', name: 'Change it at', value: where })])))]); }
  #shelf(): UiElement {
    const { studio } = ui, { session } = this, changes = (session?.changes ?? []).filter(({ definitionKind }) => ruleGroupOf(definitionKind as SupportedContentKind) !== null || definitionKind === 'item');
    return studio.band({ id: 'rules.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', align: 'center' }, children: changes.length === 0 ? [studio.quiet('What you change stands here until it goes live.', { layout: wide })]
      : changes.slice(0, 12).map(diff => { const entry = (diff.after ?? diff.before)!; return studio.choice({ id: `rules.changed.${diff.id}`, label: this.nameOf(entry), picture: this.picture(entry), fit: 'contain', layout: { width: uiFixed(78) }, chosen: diff.id === this.#chosen, onPress: () => { this.opens(diff)?.(); } }); }) });
  }
  #floats(room: number): UiElement[] {
    const { session } = this, floats: UiElement[] = [];
    if (session && this.panel) floats.push(ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [this.panel === 'publish' ? contentPublishWindow(this, session) : contentBeforeWindow(this, session)]));
    const news = this.news; if (news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 260) / 2))), bottom: uiFixed(6) } }, [contentNews(this, news)]));
    return floats;
  }
}
