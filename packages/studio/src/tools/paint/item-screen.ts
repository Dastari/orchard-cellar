import { parseContentDefinition, TRADES, type ContentRegistry, type ItemContentDefinition, type ItemDefinitionId, type SupportedContentDefinition } from '@orchard/sim';
import { CanvasTextEditor, studioShelfRun, uiStudioLook, loadGeneratedAssetRegistry, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import { studioLiveContentSnapshot } from '../../shell/live-content-readiness.js';
import { STUDIO_OLD_ITEMS_PATH } from '../../shell/studio-host.js';
import { itemsHeadFromConnection, itemsHistoryFromConnection } from '../items/connection.js';
import { studioItemsModel } from '../items/live-model.js';
import type { DefinitionDiff } from '../items/contracts.js';
import type { StudioFrameApp } from './app.js';
import { changeSubject, ContentGoLive, contentBeforeWindow, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import { definitionName, plainName, without } from './content-session.js';
import { DraftFields } from './draft-fields.js';
import { BY_HAND, freshId, ItemSession, itemUses, pictureName, recipeCells, recipeWith, stationTagName, type ItemUse, type RecipeCell } from './item-session.js';
import { itemKindOf } from './pictures.js';

const JOBS = [['picture', 'Picture', 'search'], ['facts', 'Facts', 'list'], ['recipe', 'Recipe', 'wrench'], ['found', 'Found at', 'collect'], ['used', 'Used in', 'swap'], ['check', 'Check', 'check']] as const;
type ItemJob = typeof JOBS[number][0];
/** The shelf, by what a person calls the things on it. */
const SHELVES: readonly { readonly id: string; readonly name: string; readonly tag?: RegExp }[] = [
  { id: 'tools', name: 'Tools', tag: /^item\.tool/u }, { id: 'weapons', name: 'Weapons', tag: /^item\.weapon|^magic\./u }, { id: 'wear', name: 'To wear', tag: /^item\.armor|^gear\.(?!hand)/u }, { id: 'food', name: 'Food', tag: /^item\.food|^food\./u },
  { id: 'crops', name: 'Crops, seeds', tag: /^item\.(crop|seed)/u }, { id: 'materials', name: 'Materials', tag: /^item\.(resource|material)|^material\./u }, { id: 'furniture', name: 'Furniture', tag: /^furniture$/u }, { id: 'papers', name: 'Plans, books', tag: /^item\.document/u }, { id: 'all', name: 'All' }, { id: 'changed', name: 'Changed' },
];
const RARITY = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;

/** A number of an item, by the words a person uses for it. Shown when the item has it. */
interface NumberFact { readonly path: string; readonly name: string; readonly step: number; readonly scale?: number; readonly least: number; /** Nothing typed means none. */ readonly none?: string }
const NUMBERS: readonly NumberFact[] = [
  { path: 'economy.buy', name: 'Price in a shop', step: 5, least: 1, none: 'None' }, { path: 'economy.sell', name: 'What a shop pays', step: 5, least: 0 }, { path: 'maxStack', name: 'How many in one slot', step: 1, least: 1 },
  { path: 'durability.max', name: 'Uses before it breaks', step: 25, least: 1 }, { path: 'vigour.costCenti', name: 'Strength a swing costs', step: 1, scale: 100, least: 0 }, { path: 'tool.tier', name: 'How good a tool it is', step: 1, least: 0 },
  { path: 'combat.baseDamageCenti', name: 'Harm it does', step: 1, scale: 100, least: 0 }, { path: 'equip.itemLevel', name: 'Item level', step: 1, least: 1 }, { path: 'equip.inventoryCapacity', name: 'Room in the bag', step: 1, least: 1 },
  { path: 'food.restoreCenti', name: 'Strength it gives back', step: 1, scale: 100, least: 1 }, { path: 'fuel.smelts', name: 'Things it melts', step: 1, least: 1 }, { path: 'light.radiusTiles', name: 'Tiles it lights', step: 1, least: 1 },
];
const read = (value: unknown, path: string): unknown => path.split('.').reduce<unknown>((inner, key) => (inner as Record<string, unknown> | null | undefined)?.[key], value);
const write = <T>(value: T, path: string, next: unknown): T => { const [key, ...rest] = path.split('.'), inner = value as Record<string, unknown>; return { ...inner, [key!]: rest.length === 0 ? next : write(inner[key!] ?? {}, rest.join('.'), next) } as T; };
const wide = { width: 'grow' } as const, SHOWN = 60;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);

interface Choosing { readonly title: string; readonly words?: string; readonly of: 'item' | 'picture'; readonly pick: (id: string) => void; readonly empty?: () => void; readonly chosen?: string }

/** One thing, large, with what belongs to it beside it. The shelf holds its neighbours. */
/** The rim of a slot says how rare a thing is, as in the bag. */
const rimOf = (quality: string) => quality === 'uncommon' || quality === 'rare' || quality === 'epic' || quality === 'legendary' ? quality : 'common';
export class ItemScreen implements ContentPage {
  readonly name = 'item'; readonly about = 'the items';
  job: ItemJob = 'picture'; itemId = 'item:iron_pickaxe'; panel: 'publish' | 'before' | 'kinds' | null = null; news: { readonly title: string; readonly words: string; readonly state: 'ready' | 'needs' } | null = null;
  readonly goLive: ContentGoLive; readonly note: CanvasTextEditor;
  #shelf = 'tools'; #choosing: Choosing | null = null; #making = false; #session: ItemSession | null = null; #search: CanvasTextEditor; readonly #called: CanvasTextEditor; readonly #fields = new DraftFields(); #art: readonly string[] | null = null;
  #registry: { readonly from: ReadonlyMap<string, SupportedContentDefinition>; readonly live: ContentRegistry; readonly value: ContentRegistry } | null = null;
  constructor(readonly app: StudioFrameApp) {
    this.goLive = new ContentGoLive(this); this.note = new CanvasTextEditor({ maxLength: 120 }); this.#search = this.#field(''); this.#called = new CanvasTextEditor({ maxLength: 48, onChange: () => app.refresh() });
  }
  #field(value: string): CanvasTextEditor { return new CanvasTextEditor({ value, maxLength: 40, onChange: () => this.app.refresh() }); }

  /** The draft, as soon as the content of the world has been read and checked. */
  get session(): ItemSession | null {
    const { controller } = this.app, live = controller.liveAdapter(); if (live === null || studioLiveContentSnapshot(live).mode !== 'ready') return null;
    const access = controller.tools.resolve('/author/items', controller.session.snapshot().role)?.access ?? 'hidden', model = studioItemsModel(controller, access);
    if (this.#session?.model !== model) this.#session = new ItemSession(model, () => { this.news = null; this.app.refresh(); });
    return this.#session;
  }
  get writable(): boolean { return this.session?.model.snapshot().access === 'write'; }
  /** The world has moved on: the draft hears what is live now. */
  live(): void { const { session } = this, view = this.app.controller.liveAdapter()?.view(); if (!session || !view) return; const head = itemsHeadFromConnection(view); if (head) session.model.receiveHead(head); session.model.receiveHistory(itemsHistoryFromConnection(view)); this.goLive.arrived(); session.follow(); }
  opens(diff: DefinitionDiff): (() => void) | null { const { id, kind } = changeSubject(this.session!, diff); return kind === 'item' && this.session!.item(id) ? () => this.show(id, diff.definitionKind === 'recipe' ? 'recipe' : 'facts') : null; }
  /** What is live with the draft on top: the pictures show what one is making. */
  registry(): ContentRegistry | null {
    const live = this.app.registry, from = this.#session?.definitions; if (!live || !from || this.#session!.changes.length === 0) return live;
    if (this.#registry?.from !== from || this.#registry.live !== live) this.#registry = { from, live, value: { ...live, items: new Map([...from].flatMap(([id, entry]) => entry.kind === 'item' ? [[id as ItemDefinitionId, entry] as const] : [])) } };
    return this.#registry.value;
  }

  show(id: string, job?: ItemJob): void { if (id !== this.itemId) this.#search = this.#field(''); this.itemId = id; if (job) this.job = job; this.#choosing = null; this.#making = false; this.app.refresh(); }
  settle(): void { this.#fields.settle(); }
  toggle(panel: 'publish' | 'before' | 'kinds'): void { this.settle(); this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), { session } = this; if (!session) return false;
    if (event.ctrlKey || event.metaKey) { if (key === 'z') { this.settle(); if (event.shiftKey) session.redo(); else session.undo(); return true; } if (key === 'y') { session.redo(); return true; } return false; }
    if (event.key === 'Escape') { if (this.#choosing || this.#making) { this.#choosing = null; this.#making = false; } else this.panel = null; this.app.refresh(); return true; }
    if (/^[1-6]$/u.test(key)) { this.#open(JOBS[Number(key) - 1]![0]); return true; } return false;
  }
  #open(job: ItemJob): void { this.job = job; this.#search = this.#field(''); this.#choosing = null; this.#making = false; this.app.refresh(); }
  #choose(choosing: Choosing): void { this.#search = this.#field(''); this.#choosing = choosing; if (this.panel === 'kinds') this.panel = null; this.app.refresh(); }
  picture(id: string): UiStudioPictureSource { return this.app.pictures.item(id); }

  page(): UiElement {
    const { app, session } = this, { studio } = ui, { width, height } = app.root.viewport, item = session?.item(this.itemId) ?? session?.items()[0] ?? null;
    if (!session || !item) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The items are on their way.')]);
    this.itemId = item.id;
    const room = width - UI_STUDIO_JOBS, deep = height - UI_STUDIO_TOP - UI_STUDIO_SHELF, all = Math.min(room - 16, 780), left = Math.round(all * .38), right = all - left - 8, body = Math.min(deep - 64, 380), faults = this.#faults(item).length;
    const uses = itemUses(session, item.id), ways = uses.filter(({ from }) => from), choosing = this.#choosing, made = session.changes.find(({ id }) => id === item.id)?.kind === 'create';
    const [title, frame, children] = this.#making ? ['New item', 'window', this.#newItem(session, item)] as const : choosing ? [choosing.title, 'window', this.#chooser(session, choosing, right - 50)] as const
      : [JOBS.find(([id]) => id === this.job)![1], this.job === 'recipe' ? 'workshop' : 'window', this.#jobPage(session, item, uses, right - 50, body)] as const;
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'item.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: JOBS.map(([id, name, icon]) => studio.job({ id: `item.job.${id}`, label: name, picture: id === 'picture' ? this.picture(item.id) : { icon }, chosen: this.job === id, ...(id === 'check' && faults > 0 ? { mark: { text: String(faults), tone: 'needs' as const } } : {}), onPress: () => this.#open(id) })) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [app.backdrop(1, .7), ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8 }, [
        ui.studio.pane({ id: 'item.thing', title: item.displayName, frame: 'crate', layout: { width: uiFixed(left - 50), height: uiFixed(body), gap: 6 }, children: [studio.picture({ id: 'item.large', label: item.displayName, picture: this.picture(item.id), well: true, layout: { width: 'grow', height: 'grow' } }),
          ui.fact({ name: 'Kind', value: plainName(item.tags.find(tag => tag.startsWith('item.') && tag !== 'item.crafted') ?? item.tags.find(tag => tag !== 'item.crafted') ?? 'x.thing') }), ui.fact({ name: 'Rarity', value: plainName(`x.${item.quality}`) }), ui.fact({ name: 'Ways to get it', value: String(ways.length), tone: ways.length > 0 ? 'good' : 'warn' }),
          ...(this.writable ? [row([ui.button({ id: 'item.like', label: 'One like it', icon: 'plus', size: 'sm', layout: wide, onPress: () => { this.#called.setValue(''); this.#making = true; app.refresh(); } }), ...(made ? [ui.button({ id: 'item.away', label: 'Throw away', icon: 'cross', size: 'sm', layout: wide, onPress: () => this.#throwAway(session, item) })] : [])])] : [])] }),
        ui.studio.pane({ id: 'item.page', title, frame, ...(choosing || this.#making ? { onClose: () => { this.#choosing = null; this.#making = false; app.refresh(); } } : {}), layout: { width: uiFixed(right - 50), height: uiFixed(body), gap: 6 }, children }) ]), ...this.#floats(session, room)]),
      this.#shelfBand(session, item, room)]),
    ]);
  }
  #jobPage(session: ItemSession, item: ItemContentDefinition, uses: readonly ItemUse[], width: number, body: number): UiElement[] {
    switch (this.job) {
      case 'picture': return this.#look(session, item, width, body); case 'facts': return this.#facts(session, item); case 'recipe': return this.#recipe(session, item);
      case 'found': return this.#found(session, item, uses.filter(({ from }) => from)); case 'used': return this.#list('used', uses.filter(({ from }) => !from), 'Nothing is made from it.'); case 'check': return this.#check(session, item, uses);
    }
  }
  /** Changes that the game would not read are not taken, and say why. */
  #change(session: ItemSession, name: string, values: readonly unknown[], options?: { readonly removed?: readonly string[]; readonly more?: boolean }): boolean {
    try { return session.change(name, values.map(value => parseContentDefinition((value as SupportedContentDefinition).kind, value)), options); } catch (error: unknown) { session.error = error instanceof Error ? error.message : String(error); this.app.refresh(); return false; }
  }
  #scroll(children: UiElement[]): UiElement { return ui.scrollArea({ width: 'grow', height: 'grow', gap: 4 }, children); }

  // ---------- the pages ----------
  #text(key: string, value: string, take: (value: string) => void, digits = false): CanvasTextEditor { return this.#fields.field(key, value, take, digits ? { most: 9 } : {}); }
  #number(session: ItemSession, item: ItemContentDefinition, fact: NumberFact): UiElement {
    const { path, name, step, scale = 1, least, none } = fact, now = read(item, path) as number | null, shown = now === null ? '' : String(now / scale), was = read(session.model.liveDefinition(item.id), path) as number | null | undefined, id = `item.fact.${path}`;
    const set = (next: number | null) => { if (next !== null && !Number.isFinite(next)) return; const value = next === null ? null : Math.max(least * scale, Math.round(next * scale)); const mine = session.item(item.id); if (mine && value !== read(mine, path)) this.#change(session, name.toLowerCase(), [write(mine, path, value)], { more: true }); };
    const editor = this.#text(`${item.id}.${path}`, shown, value => { if (value.trim() === '') { if (none) set(null); return; } if (/^\d+([.]\d+)?$/u.test(value.trim())) set(Number(value)); }, true), locked = !this.writable;
    return ui.flex({ direction: 'row', width: 'grow', align: 'center', gap: 4, shrink: 0, height: uiFixed(20) }, [ui.text(name, { layout: wide }), ...(was !== undefined && was !== now ? [ui.studio.quiet(`was ${was === null ? 'none' : was / scale}`, { layout: { width: uiFixed(54) } })] : []),
      ui.button({ id: `${id}.less`, label: '', ariaLabel: `${name}: less`, icon: 'minus', size: 'sm', disabled: locked || now === null || now <= least * scale, onPress: () => set((now ?? 0) / scale - step) }), ui.input({ id, label: name, editor, inputMode: 'decimal', size: 'sm', readOnly: locked, ...(none ? { placeholder: none } : {}), layout: { width: uiFixed(48) } }),
      ui.button({ id: `${id}.more`, label: '', ariaLabel: `${name}: more`, icon: 'plus', size: 'sm', disabled: locked, onPress: () => set((now ?? 0) / scale + step) })]);
  }
  #look(session: ItemSession, item: ItemContentDefinition, width: number, body: number): UiElement[] {
    const { pictures } = this.app, locked = !this.writable, stack = { itemKind: itemKindOf(item.id), quantity: 1 };
    const name = this.#text(`${item.id}.name`, item.displayName, value => { const now = session.item(item.id), next = value.trim(); if (now && next !== '' && next !== now.displayName) this.#change(session, 'name', [{ ...now, displayName: next }], { more: true }); });
    const seen = (words: string, picture: UiElement): UiElement => ui.flex({ gap: 4, align: 'center', shrink: 0, width: uiFixed(76) }, [picture, ui.text(words, { align: 'center' })]);
    const top = [row([ui.text('Name', { layout: { width: uiFixed(44) } }), ui.input({ id: 'item.name', label: 'Name', editor: name, readOnly: locked, layout: wide })]),
      row([ui.text('Rarity', { layout: { width: uiFixed(44) } }), ui.select({ id: 'item.rarity', label: 'Rarity', value: item.quality, disabled: locked, options: RARITY.map(value => ({ value, label: plainName(`x.${value}`) })), layout: wide, onChange: quality => this.#change(session, 'rarity', [{ ...item, quality }]) })]),
      row([ui.text('In the game', { layout: { width: uiFixed(64) } }), seen('In the bag', ui.slot({ label: 'In the bag', art: pictures.items, stack: { ...stack, quantity: 1 } })), ...(item.maxStack > 1 ? [seen('Many of them', ui.slot({ label: 'Many of them', art: pictures.items, stack: { ...stack, quantity: Math.min(12, item.maxStack) } }))] : []), seen('On the ground', ui.studio.picture({ label: 'On the ground', picture: this.picture(item.id), layout: { width: uiFixed(16), height: uiFixed(28) } }))], 8)];
    if (locked) return top;
    // Where there is room the pictures lie open; on a small screen they are one press away.
    if (body < 240) return [...top, ui.button({ id: 'item.picture.other', label: 'Choose another picture', icon: 'search', size: 'md', layout: wide, onPress: () => this.#choose(this.#otherPicture(session, item)) })];
    return [...top, ui.heading('Another picture'), ...this.#chooser(session, this.#otherPicture(session, item), width)];
  }
  #otherPicture(session: ItemSession, item: ItemContentDefinition): Choosing {
    if (this.#art === null) { this.#art = []; void loadGeneratedAssetRegistry().then(({ assetsById }) => { this.#art = Object.values(assetsById).filter(name => /^(icon|item)_/u.test(name)).sort(); this.app.refresh(); }, () => { this.#art = null; }); }
    return { title: 'Choose a picture', of: 'picture', chosen: pictureName(item), pick: asset => { if (this.#change(session, 'picture', [{ ...item, icon: { asset } }])) this.#choosing = null; this.app.refresh(); } };
  }
  #facts(session: ItemSession, item: ItemContentDefinition): UiElement[] {
    const locked = !this.writable, mark = (id: string, label: string, value: boolean, next: () => unknown) => ui.checkbox({ id: `item.can.${id}`, label, value, disabled: locked, onChange: () => { this.#change(session, label.toLowerCase(), [next()]); } });
    return [this.#scroll([...NUMBERS.filter(({ path }) => read(item, path) !== undefined).map(fact => this.#number(session, item, fact)),
      ui.flex({ direction: 'row', wrap: true, gap: 6, width: 'grow', shrink: 0 }, [mark('eat', 'Can be eaten', item.food !== undefined, () => item.food ? without(item, 'food') : { ...item, food: { restoreCenti: 500 } }), mark('burn', 'Burns', item.fuel !== undefined, () => item.fuel ? without(item, 'fuel') : { ...item, fuel: { smelts: 1 } }), mark('drop', 'Can be dropped', item.droppable !== false, () => item.droppable === false ? without(item, 'droppable') : { ...item, droppable: false })]),
      ...(this.app.game ? [] : [ui.studio.row({ id: 'item.fact.all', label: 'Every fact of it', words: 'Opens the item editor of before', picture: { icon: 'gear' }, onPress: () => this.#before(item) })])])];
  }
  #before(item: ItemContentDefinition): void { const pending = this.app.controller.toolState<{ id: string | null }>('content-navigation', () => ({ id: null })); pending.id = item.id; this.app.goTo(STUDIO_OLD_ITEMS_PATH); }

  #recipe(session: ItemSession, item: ItemContentDefinition): UiElement[] {
    const { pictures } = this.app, { studio } = ui, recipe = session.recipeOf(item.id), locked = !this.writable;
    if (!recipe) return [ui.text('Nobody can make this yet.'), ui.button({ id: 'item.recipe.new', label: 'Give it a recipe', icon: 'plus', tone: 'primary', size: 'md', disabled: locked, onPress: () => this.#choose({ title: 'What is it made from?', words: 'The first thing on the grid', of: 'item', pick: from => {
      const made = { id: freshId('recipe', itemKindOf(item.id), session.definitions), kind: 'recipe', schemaVersion: 1, recipeKind: 'shaped', pattern: [[from]], output: { item: item.id, count: 1 }, stationRequirement: { objectTag: 'station.workbench' } }; if (this.#change(session, 'recipe', [made])) this.#choosing = null; this.app.refresh(); } }) })];
    const cells = recipeCells(recipe), placed = recipe.recipeKind === 'shaped', take = (name: string, next: unknown, more = false) => { if (next) this.#change(session, name, [next], { more }); };
    const put = (index: number, cell: RecipeCell | null) => { const next = recipeWith(recipe, cells.map((old, at) => at === index ? cell : old), placed); if (next === null) { this.news = { state: 'needs', title: 'A recipe needs something', words: 'Take the whole recipe away instead.' }; this.app.refresh(); return; } take('recipe', next); this.#choosing = null; this.app.refresh(); };
    const slot = (cell: RecipeCell | null, index: number): UiElement => ui.slot({ id: `item.cell.${index}`, label: cell ? definitionName(session.definitions.get(cell.item), cell.item) : 'Empty place', art: pictures.items, stack: cell ? { itemKind: itemKindOf(cell.item), quantity: cell.count } : null, onPress: () => { if (locked) { if (cell) this.show(cell.item); return; }
      this.#choose({ title: cell ? 'Something else here' : 'What goes here?', of: 'item', ...(cell ? { chosen: cell.item, empty: () => put(index, null) } : {}), pick: id => put(index, { item: id as ItemDefinitionId, count: cell?.count ?? 1 }) }); } });
    const stations = [...new Set([BY_HAND, 'station.workbench', 'station.anvil', ...[...session.definitions.values()].flatMap(entry => entry.kind === 'recipe' ? entry.stationRequirement?.objectTag ?? [] : [])])];
    const output = (count: number) => take('how many it makes', { ...recipe, output: { ...recipe.output, count: Math.max(1, count) } }, true), points = recipe.experience ?? 0;
    const step = (id: string, value: string, less: () => void, more: () => void, least = false) => [ui.button({ id: `${id}.less`, label: '', ariaLabel: 'Less', icon: 'minus', size: 'sm', disabled: locked || least, onPress: less }), ui.text(value, { align: 'center', layout: { width: uiFixed(26) } }), ui.button({ id: `${id}.more`, label: '', ariaLabel: 'More', icon: 'plus', size: 'sm', disabled: locked, onPress: more })];
    return [this.#scroll([ui.flex({ direction: 'row', gap: 12, width: 'grow', align: 'center', justify: 'center', shrink: 0 }, [ui.flex({ gap: 2, shrink: 0 }, [0, 1, 2].map(line => ui.flex({ direction: 'row', gap: 2 }, [0, 1, 2].map(column => slot(cells[line * 3 + column]!, line * 3 + column))))), studio.picture({ label: 'gives', picture: { icon: 'right' }, layout: { width: uiFixed(14), height: uiFixed(14) } }),
      ui.flex({ gap: 4, align: 'center' }, [ui.slot({ id: 'item.made', label: item.displayName, art: pictures.items, stack: { itemKind: itemKindOf(item.id), quantity: recipe.output.count } }), ui.flex({ direction: 'row', gap: 2, align: 'center', shrink: 0 }, step('item.output', String(recipe.output.count), () => output(recipe.output.count - 1), () => output(recipe.output.count + 1), recipe.output.count <= 1))])]),
      ui.checkbox({ id: 'item.recipe.placed', label: 'The places matter', value: placed, disabled: locked || !placed && recipeWith(recipe, cells, true) === null, onChange: () => take('places', recipeWith(recipe, cells, !placed)) }),
      ...(placed ? [] : cells.flatMap((cell, index) => cell ? [row([ui.text(definitionName(session.definitions.get(cell.item), cell.item), { layout: wide }), ...step(`item.input.${index}`, String(cell.count), () => take('recipe', recipeWith(recipe, cells.map((old, at) => at === index ? { ...cell, count: cell.count - 1 } : old), false), true), () => take('recipe', recipeWith(recipe, cells.map((old, at) => at === index ? { ...cell, count: cell.count + 1 } : old), false), true), cell.count <= 1)])] : [])),
      row([ui.text('Made at', { layout: { width: uiFixed(48) } }), ui.select({ id: 'item.station', label: 'Made at', value: recipe.stationRequirement?.objectTag ?? BY_HAND, disabled: locked, options: stations.map(value => ({ value, label: stationTagName(value) })), layout: wide, onChange: tag => take('where it is made', tag === BY_HAND ? without(recipe, 'stationRequirement') : { ...recipe, stationRequirement: { objectTag: tag } }) })]),
      row([ui.text('Trade', { layout: { width: uiFixed(48) } }), ui.select({ id: 'item.trade', label: 'Trade', value: recipe.trade ?? 'none', disabled: locked, options: ['none', ...TRADES].map(value => ({ value, label: value === 'none' ? 'Everybody' : plainName(`x.${value}`) })), layout: wide, onChange: trade => take('trade', trade === 'none' ? without(recipe, 'trade', 'experience') : { ...recipe, trade }) }), ...(recipe.trade ? step('item.points', String(points), () => take('points', { ...recipe, experience: Math.max(1, points - 1) }, true), () => take('points', { ...recipe, experience: points + 1 }, true), points <= 1) : [])]),
      ...(recipe.unlockHint ? [ui.fact({ icon: 'info', name: 'Learned from', value: definitionName(session.definitions.get(recipe.unlockHint.book), recipe.unlockHint.book) })] : []),
      ui.button({ id: 'item.recipe.away', label: 'Take the recipe away', icon: 'cross', size: 'sm', disabled: locked, onPress: () => { session.change('recipe', [], { removed: [recipe.id] }); } })])];
  }
  #list(id: string, uses: readonly ItemUse[], none: string): UiElement[] {
    const { session } = this; if (uses.length === 0) return [ui.text(none)];
    return [this.#scroll(uses.slice(0, SHOWN).map((use, index) => ui.studio.row({ id: `item.${id}.${index}`, label: use.name, words: use.words, ...(use.item && session?.item(use.item) ? { picture: this.picture(use.item), onPress: () => this.show(use.item!, use.item === this.itemId ? 'recipe' : undefined) } : { picture: { icon: 'info' as const } }) })))];
  }
  #found(session: ItemSession, item: ItemContentDefinition, ways: readonly ItemUse[]): UiElement[] {
    const keepers = [...session.definitions.values()].filter(entry => entry.kind === 'npc') as unknown as { shop?: string; displayName: string }[], price = item.economy.buy, locked = !this.writable, others = ways.filter(({ id }) => !id.startsWith('shop:'));
    const shops = session.shops().map(shop => ({ shop, sells: shop.offers.some(offer => offer.item === item.id), name: keepers.find(entry => entry.shop === shop.id)?.displayName ?? plainName(shop.id) })).sort((a, b) => Number(b.sells) - Number(a.sells));
    return [this.#scroll([...(ways.length === 0 ? [ui.text('Players cannot get this anywhere yet.')] : []), ...others.slice(0, SHOWN).map((use, index) => ui.studio.row({ id: `item.found.${index}`, label: use.name, words: use.words, picture: use.item ? this.picture(use.item) : { icon: 'collect' }, ...(use.item ? { onPress: () => this.show(item.id, 'recipe') } : {}) })),
      ui.heading('Who sells it'), ...(price === null ? [ui.studio.row({ id: 'item.price', label: 'It has no price yet', words: 'Give it one before a shop can sell it', picture: { icon: 'warn' }, onPress: () => this.#open('facts') })] : []),
      ...shops.map(({ shop, sells, name }) => ui.checkbox({ id: `item.shop.${shop.id}`, label: sells && price !== null ? `${name}, for ${price}` : name, value: sells, disabled: locked || price === null && !sells, onChange: () => { this.#change(session, `${name}'s shop`, [{ ...shop, offers: sells ? shop.offers.filter(offer => offer.item !== item.id) : [...shop.offers, { item: item.id }] }]); } }))])];
  }
  /** What keeps this thing from going live, from the same rules the world uses. */
  #faults(item: ItemContentDefinition): readonly string[] { const { session } = this; if (!session) return []; const recipe = session.recipeOf(item.id)?.id; return session.model.snapshot().validation.errors.filter(({ definitionId }) => definitionId === item.id || definitionId !== undefined && definitionId === recipe).map(({ message }) => message); }
  #check(session: ItemSession, item: ItemContentDefinition, uses: readonly ItemUse[]): UiElement[] {
    const { buy, sell } = item.economy, faults = this.#faults(item), checks = [['The world can read it', faults.length === 0], ['A price that pays less than it costs', buy === null || sell < buy], ['A way to get it', uses.some(({ from }) => from)], ['Something to do with it', uses.some(({ from }) => !from) || Boolean(item.tool ?? item.equip ?? item.food ?? item.combat ?? item.fuel) || item.onUse.length > 0], ['A picture', this.app.pictures.asset(pictureName(item)) !== undefined]] as const;
    return [this.#scroll([...checks.map(([name, good]) => ui.fact({ icon: good ? 'check' : 'warn', name, value: good ? 'Good' : 'Look', tone: good ? 'good' : 'warn' })), ...faults.slice(0, 6).map(words => ui.text(words, { wrap: true, layout: wide })), ...(session.error ? [ui.text(session.error, { wrap: true, layout: wide })] : [])])];
  }

  // ---------- choosing and making ----------
  #chooser(session: ItemSession, choosing: Choosing, width: number): UiElement[] {
    const { studio } = ui, words = this.#search.snapshot().value.toLowerCase().split(/[\s_]+/u).filter(Boolean), fits = (name: string) => words.every(word => name.includes(word)), size = 56, columns = Math.max(3, Math.floor((width - 8) / (size + 2)));
    const named = choosing.of === 'picture' ? new Map(session.items().map(item => [pictureName(item), item])) : null;
    const all = choosing.of === 'item' ? session.items().map(item => ({ id: item.id as string, name: item.displayName, say: `${item.displayName} ${item.tags.join(' ')}`.toLowerCase(), picture: this.picture(item.id) }))
      : [...new Set([...named!.keys(), ...(this.#art ?? [])])].map(asset => ({ id: asset, name: named!.get(asset)?.displayName ?? plainName(asset.replace(/^(icon|item|prop)_((cf|craft|wardrobe|tool|item|material|food|seed|prop|alchemy|animal)_)*/u, 'x.')), say: `${asset.replaceAll('_', ' ')} ${named!.get(asset)?.displayName ?? ''}`.toLowerCase(), picture: named!.has(asset) ? this.picture(named!.get(asset)!.id) : (() => this.app.pictures.frame(asset)) as UiStudioPictureSource }));
    const found = all.filter(entry => fits(entry.say)), first = words[0] ?? '', best = first === '' ? found : [...found].sort((a, b) => Number(!a.name.toLowerCase().startsWith(first)) - Number(!b.name.toLowerCase().startsWith(first))), shown = best.slice(0, SHOWN);
    const rows = Array.from({ length: Math.ceil(shown.length / columns) }, (_, at) => ui.flex({ direction: 'row', gap: 2, shrink: 0 }, shown.slice(at * columns, at * columns + columns).map(entry => studio.choice({ id: `item.pick.${entry.id}`, label: entry.name, picture: entry.picture, fit: 'contain', chosen: entry.id === choosing.chosen, layout: { width: uiFixed(size) }, onPress: () => choosing.pick(entry.id) }))));
    return [row([ui.input({ id: 'item.pick.search', label: 'Find', placeholder: 'Try iron, bread, blue', editor: this.#search, layout: wide }), ...(choosing.empty ? [ui.button({ id: 'item.pick.none', label: 'Leave it empty', size: 'sm', onPress: choosing.empty })] : [])]),
      this.#scroll(shown.length === 0 ? [ui.text('Nothing has that name.')] : [...rows, ...(found.length > shown.length ? [studio.quiet(`${found.length - shown.length} more: type a part of the name`)] : [])])];
  }
  #newItem(session: ItemSession, like: ItemContentDefinition): UiElement[] {
    const name = this.#called.snapshot().value.trim(), id = name ? freshId('item', name, session.definitions) : null;
    const make = (from: ItemContentDefinition | null) => { if (!id) return; const made = from ? { ...from, id, displayName: name } : { id, kind: 'item', schemaVersion: 1, displayName: name, icon: like.icon, quality: 'common', maxStack: 99, tags: like.tags.filter(tag => tag.startsWith('item.')), economy: { buy: null, sell: 1 }, onUse: [] }; if (this.#change(session, 'new item', [made])) this.show(id, 'picture'); };
    return [ui.text('What is it called?'), ui.input({ id: 'item.new.name', label: 'Name', placeholder: 'Bronze ring', editor: this.#called, layout: wide }),
      ui.studio.quiet(id ? `The game calls it ${itemKindOf(id)}. That name stays for good.` : 'The name can be changed later.', { layout: wide }),
      ui.studio.row({ id: 'item.new.like', label: `Like ${like.displayName}`, words: 'Takes over all its facts', picture: this.picture(like.id), disabled: !id, onPress: () => make(like) }), ui.studio.row({ id: 'item.new.plain', label: 'From nothing', words: 'Something to carry, and no more yet', picture: { icon: 'plus' }, disabled: !id, onPress: () => make(null) })];
  }
  #throwAway(session: ItemSession, item: ItemContentDefinition): void {
    const recipe = session.recipeOf(item.id), shops = session.shops().filter(shop => shop.offers.some(offer => offer.item === item.id)).map(shop => ({ ...shop, offers: shop.offers.filter(offer => offer.item !== item.id) }));
    this.#change(session, item.displayName, shops, { removed: [...(recipe ? [recipe.id] : []), item.id] }); this.show('item:iron_pickaxe');
  }

  // ---------- around it ----------
  #on(id: string, session: ItemSession): readonly ItemContentDefinition[] {
    const shelf = SHELVES.find(entry => entry.id === id) ?? SHELVES[0]!, { tag } = shelf; if (id === 'changed') { const changed = new Set(session.changes.map(({ id: entry, after }) => after?.kind === 'recipe' ? after.output.item : entry)); return session.items().filter(entry => changed.has(entry.id)); }
    return tag ? session.items().filter(entry => entry.tags.some(name => tag.test(name))) : session.items();
  }
  #shelfBand(session: ItemSession, item: ItemContentDefinition, room: number): UiElement {
    const { studio } = ui, shelf = SHELVES.find(({ id }) => id === this.#shelf)!, all = this.#on(this.#shelf, session), fit = Math.max(3, Math.min(30, Math.floor((room - 100) / 58) - 1)), at = Math.max(0, Math.min(all.indexOf(item) - Math.floor(fit / 2), all.length - fit)), now = uiStudioLook() === 'now', run = now ? all.slice(at, at + fit) : studioShelfRun(all, Math.max(0, all.indexOf(item)), ({ displayName }) => displayName, room - 170);
    return studio.band({ id: 'item.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) }, children: [
      ui.flex({ width: uiFixed(80), gap: 4, shrink: 0 }, [studio.word({ id: 'item.kind', label: shelf.name, bold: true, after: 'v', layout: wide, chosen: this.panel === 'kinds', onPress: () => this.toggle('kinds') }), studio.word({ id: 'item.new', label: 'New item', picture: { icon: 'plus' }, disabled: !this.writable, layout: wide, onPress: () => { this.#called.setValue(''); this.#making = true; this.app.refresh(); } })]), studio.gap(),
      ...run.map(entry => studio.choice({ ...(now ? {} : { quality: rimOf(entry.quality) }), id: `item.choice.${entry.id}`, label: entry.displayName, picture: this.picture(entry.id), fit: 'contain', ...(now ? { layout: { width: uiFixed(56) } } : {}), chosen: entry.id === item.id, onPress: () => this.show(entry.id) })),
      ...(all.length > fit ? [studio.choice({ id: 'item.all', label: `All ${session.items().length}`, picture: { icon: 'list' }, layout: { width: uiFixed(now ? 56 : 60) }, onPress: () => this.#choose({ title: 'All items', of: 'item', chosen: item.id, pick: id => this.show(id) }) })] : []), ...(all.length === 0 ? [ui.text('Nothing here yet.')] : [])] });
  }
  #floats(session: ItemSession, room: number): UiElement[] {
    const floats: UiElement[] = [], { studio } = ui;
    if (this.panel === 'publish') floats.push(ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [contentPublishWindow(this, session)])); if (this.panel === 'before') floats.push(ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [contentBeforeWindow(this, session)]));
    if (this.panel === 'kinds') floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(4), bottom: uiFixed(4) } }, [ui.studio.pane({ id: 'item.kinds', title: 'What kind?', frame: 'crate', onClose: () => this.toggle('kinds'), layout: { gap: 4 }, children: [0, 5].map(from => ui.flex({ direction: 'row', gap: 2, shrink: 0 }, SHELVES.slice(from, from + 5).map(shelf => { const all = this.#on(shelf.id, session), sample = all[Math.floor(all.length / 2)]; return studio.choice({ id: `item.kinds.${shelf.id}`, label: shelf.name, chosen: shelf.id === this.#shelf, fit: 'contain', picture: sample ? this.picture(sample.id) : { icon: 'list' }, layout: { width: uiFixed(68) }, onPress: () => { this.#shelf = shelf.id; this.panel = null; this.app.refresh(); } }); }))) })]));
    const news = session.error ? { state: 'needs' as const, title: 'That cannot be', words: session.error } : this.news; if (news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 260) / 2))), bottom: uiFixed(6) } }, [contentNews(this, news)]));
    return floats;
  }
}
