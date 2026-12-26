import { DraftFields } from '../paint/draft-fields.js';
import { onto } from './changes.js';
import { parseContentDefinition, SKILL_TRACKS, type ContentRegistry, type PlaceContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import type { QuestConditionContent, QuestContentDefinition, QuestEffectContent, QuestGoalContent, QuestItemAmountContent, QuestRewardContent } from '@orchard/sim/quest-engine';
import { CanvasTextEditor, ui, uiFixed, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import { ANY, COUNTED_WORK, plain, QuestWords, type Said } from './words.js';

const wide = { width: 'grow' } as const, SHOWN = 60;
/** Pushes what follows to the right. A spacer would also grow downwards and make a list long. */
export const push = (): UiElement => ui.flex({ width: 'grow' });
export const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
export const count = (many: number, one: string, more = `${one}s`): string => `${many} ${many === 1 ? one : more}`;
/** One thing to pick from a list. */
export interface Pick { readonly id: string; readonly name: string; readonly words?: string; readonly picture?: UiStudioPictureSource }
export interface Picking { readonly title: string; readonly all: readonly Pick[]; readonly chosen?: string; readonly pick: (id: string) => void }
/** A place with an `id` is one of the content: it can be moved, and every quest that names it goes along. One without is only a spot on the map. */
export interface NamedPlace { readonly id?: `place:${string}`; readonly name: string; readonly words: string; readonly spaceId: number; readonly tileX: number; readonly tileY: number }

/** What the desk needs of the page it lies on. */
export interface DeskHost {
  readonly refresh: () => void; readonly writable: () => boolean; readonly live: () => ContentRegistry;
  /** The content with the draft on top. */ readonly content: () => ReadonlyMap<string, SupportedContentDefinition>;
  readonly change: (name: string, values: readonly SupportedContentDefinition[], more?: boolean) => boolean; readonly refuse: (words: string) => void;
  readonly item: (id: string) => UiStudioPictureSource; readonly face: (npc: string) => UiStudioPictureSource; readonly places: () => readonly NamedPlace[];
}
type Items = readonly QuestItemAmountContent[];
type ItemId = QuestItemAmountContent['item'];
const TILE = 256;

/** The fields every panel of a quest is made of. A field keeps what is typed in it; when nobody types it says what the draft says. */
export class QuestDesk {
  /** The part of a list that lies open. */ open: string | null = null; picking: Picking | null = null; #search = new CanvasTextEditor({ maxLength: 40, onChange: () => this.host.refresh() });
  readonly #fields = new DraftFields(); readonly #scrolls = new Map<string, number>(); #words: { readonly from: object; readonly value: QuestWords } | null = null;
  constructor(readonly host: DeskHost) {}

  /** Names from the draft: a person or a quest that is new has one too. */
  get words(): QuestWords {
    const from = this.host.content(); if (this.#words?.from === from) return this.#words.value;
    const live = this.host.live(), of = <K extends 'npc' | 'quest' | 'place' | 'guild'>(kind: K) => new Map([...from].filter((entry): entry is [string, Extract<SupportedContentDefinition, { kind: K }>] => entry[1].kind === kind));
    const value = new QuestWords({ ...live, npcs: of('npc'), quests: of('quest'), places: of('place'), guilds: of('guild') } as ContentRegistry); this.#words = { from, value }; return value;
  }
  /** Changes that the game would not read are not taken, and say why. `base` is the reading of the draft that the change was made to. */
  edit(name: string, value: SupportedContentDefinition, more = false, base?: SupportedContentDefinition): boolean {
    try { return this.host.change(name, [parseContentDefinition(value.kind, base ? onto(base, value, this.host.content().get(value.id)) : value)], more); } catch (error: unknown) { this.host.refuse(error instanceof Error ? error.message : String(error)); return false; }
  }

  // ---------- fields ----------
  editor(key: string, value: string, take: (value: string) => void, most = 60, lines = false): CanvasTextEditor { return this.#fields.field(key, value, take, { most, lines }); }
  /** What was typed last goes into the draft. */
  settle(): void { this.#fields.settle(); }
  text(id: string, name: string, value: string, set: (value: string) => void, options: { readonly most?: number; readonly none?: string } = {}): UiElement {
    return row([ui.text(name, { layout: { width: uiFixed(58) } }), ui.input({ id, label: name, editor: this.editor(id, value, next => { const said = next.trim(); if ((said !== '' || options.none !== undefined) && said !== value) set(said); }, options.most), readOnly: !this.host.writable(), ...(options.none === undefined ? {} : { placeholder: options.none }), layout: wide })]);
  }
  letter(id: string, name: string, value: string, set: (value: string) => void, rows = 4): UiElement { return ui.textArea({ id, label: name, rows, readOnly: !this.host.writable(), editor: this.editor(id, value, next => { if (next.trim() !== '' && next !== value) set(next); }, 600, true), layout: wide }); }
  amount(id: string, name: string, value: number, set: (value: number) => void, options: { readonly step?: number; readonly least?: number; readonly after?: string } = {}): UiElement {
    const { step = 1, least = 1 } = options, locked = !this.host.writable(), to = (next: number) => { const whole = Math.max(least, Math.round(next)); if (Number.isSafeInteger(whole) && whole !== value) set(whole); };
    return ui.flex({ direction: 'row', width: 'grow', align: 'center', gap: 4, shrink: 0, height: uiFixed(20) }, [ui.text(name, { layout: wide, overflow: 'ellipsis' }), ...(options.after ? [ui.studio.quiet(options.after)] : []), ui.button({ id: `${id}.less`, label: '', ariaLabel: `${name}: less`, icon: 'minus', size: 'sm', disabled: locked || value <= least, onPress: () => to(value - step) }),
      ui.input({ id, label: name, size: 'sm', inputMode: 'numeric', readOnly: locked, editor: this.editor(id, String(value), next => { if (/^\d+$/u.test(next.trim())) to(Number(next)); }, 9), layout: { width: uiFixed(48) } }), ui.button({ id: `${id}.more`, label: '', ariaLabel: `${name}: more`, icon: 'plus', size: 'sm', disabled: locked, onPress: () => to(value + step) })]);
  }
  pickButton(id: string, name: string, value: string, picking: () => Picking): UiElement { return row([ui.text(name, { layout: { width: uiFixed(58) } }), ui.button({ id, label: value, ariaLabel: `${name}: ${value}`, icon: 'swap', size: 'md', disabled: !this.host.writable(), layout: wide, onPress: () => this.pick(picking()) })]); }
  add(id: string, label: string, picking: () => Picking): UiElement { return ui.button({ id, label, icon: 'plus', size: 'sm', disabled: !this.host.writable(), layout: wide, onPress: () => this.pick(picking()) }); }
  drop(id: string, label: string, take: () => void, disabled = false): UiElement { return ui.button({ id, label, icon: 'cross', size: 'sm', disabled: disabled || !this.host.writable(), onPress: take }); }
  /** Stays where it was pulled to when the page is built anew. `most`: only as tall as what is in it, and never taller than this. */
  scroll(key: string, children: UiElement[], most?: number): UiElement { return ui.scrollArea({ id: key, width: 'grow', ...(most === undefined ? { height: 'grow' as const } : { height: 'fit' as const, maxHeight: uiFixed(most) }), gap: 4, initialScrollY: this.#scrolls.get(key) ?? 0, onScroll: area => { this.#scrolls.set(key, area.scroll.y); } }, children); }
  /** A line of a list that opens to its fields when it is pressed. */
  part(id: string, said: Said, fields: () => UiElement[], after?: string): UiElement[] {
    const lies = this.open === id; return [ui.studio.row({ id, label: said.text, picture: { icon: said.icon }, chosen: lies, after: after ?? (lies ? 'Close' : 'Change'), onPress: () => { this.open = lies ? null : id; this.host.refresh(); } }), ...(lies ? [ui.flex({ width: 'grow', gap: 4, shrink: 0, padding: { left: 12, right: 2, bottom: 4 } }, fields())] : [])];
  }

  // ---------- picking ----------
  pick(picking: Picking): void { this.#search.setValue(''); this.picking = picking; this.host.refresh(); }
  stopPicking(): boolean { if (!this.picking) return false; this.picking = null; this.host.refresh(); return true; }
  picker(picking: Picking): UiElement[] {
    const words = this.#search.snapshot().value.toLowerCase().split(/\s+/u).filter(Boolean), first = words[0] ?? '', found = picking.all.filter(({ name, words: more = '' }) => words.every(word => `${name} ${more}`.toLowerCase().includes(word))), begins = ({ name }: Pick) => Number(!name.toLowerCase().startsWith(first));
    const shown = (first === '' ? found : [...found].sort((a, b) => begins(a) - begins(b))).slice(0, SHOWN);
    return [...(picking.all.length > 8 ? [ui.input({ id: 'quest.pick.search', label: 'Find', placeholder: 'Type a part of the name', editor: this.#search, layout: wide })] : []), ui.scrollArea({ width: 'grow', height: 'grow', gap: 2 }, [
      ...shown.map(({ id, name, words: more, picture }) => ui.studio.row({ id: `quest.pick.${id}`, label: name, ...(more ? { words: more } : {}), picture: picture ?? { icon: 'dot' }, chosen: id === picking.chosen, onPress: () => { this.picking = null; picking.pick(id); this.host.refresh(); } })),
      ...(shown.length === 0 ? [ui.text('Nothing has that name.')] : found.length > shown.length ? [ui.studio.quiet(`${found.length - shown.length} more: type a part of the name`)] : [])])];
  }
  readonly #sorted = (all: Pick[]): Pick[] => all.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  anItem(title: string, pick: (item: ItemId) => void, chosen?: string, only?: (id: string) => boolean): Picking { return { title, ...(chosen ? { chosen } : {}), all: this.#sorted([...this.host.live().items.values()].filter(({ id, retired }) => retired !== true && (only?.(id) ?? true)).map(({ id, displayName }) => ({ id, name: displayName, picture: this.host.item(id) }))), pick: id => pick(id as ItemId) }; }
  aPerson(title: string, pick: (npc: QuestContentDefinition['giver']) => void, chosen?: string): Picking { return { title, ...(chosen ? { chosen } : {}), all: this.#sorted([...this.words.registry.npcs.values()].filter(({ retired }) => retired !== true).map(({ id, displayName }) => ({ id, name: displayName, picture: this.host.face(id) }))), pick: id => pick(id as QuestContentDefinition['giver']) }; }
  aQuest(title: string, pick: (quest: QuestContentDefinition['id']) => void, not: readonly string[] = []): Picking { return { title, all: this.#sorted([...this.words.registry.quests.values()].filter(({ id, retired }) => retired !== true && !not.includes(id)).map(({ id, title: name, giver }) => ({ id, name, words: `${this.words.person(giver)} asks`, picture: this.host.face(giver) }))), pick: id => pick(id as QuestContentDefinition['id']) }; }
  aPlace(title: string, pick: (place: NamedPlace) => void, only = false): Picking { const places = this.host.places().filter(({ id }) => !only || id !== undefined); return { title, all: places.map(({ id, name, words }, index) => ({ id: String(index), name, words, picture: { icon: id ? 'search' : 'dot' } })), pick: id => pick(places[Number(id)]!) }; }
  aGuild(title: string, pick: (guild: `guild:${string}`) => void, chosen?: string): Picking {
    return { title, ...(chosen ? { chosen } : {}), all: this.#sorted([...this.words.registry.guilds.values()].filter(({ retired }) => retired !== true).map(({ id, displayName }) => ({ id, name: displayName, picture: { icon: 'tools' } as const }))), pick: id => pick(id as `guild:${string}`) };
  }
  aGuildRank(title: string, guildId: string, pick: (rank: string) => void, chosen?: string): Picking {
    const ranks = this.words.registry.guilds.get(guildId)?.ranks ?? [];
    return { title, ...(chosen ? { chosen } : {}), all: ranks.map(({ id, name }, index) => ({ id, name: `${index + 1}. ${name}`, picture: { icon: 'up' } as const })), pick };
  }
  #named(title: string, of: 'spells' | 'recipes', pick: (id: string) => void): Picking {
    const live = this.host.live(); return { title, all: this.#sorted(of === 'spells' ? [...live.spells.values()].map(({ id }) => ({ id, name: plain(id), picture: { icon: 'flame' } as const })) : [...live.recipes.values()].filter(({ retired }) => retired !== true).map(({ id, output }) => ({ id, name: this.words.item(output.item), words: plain(id), picture: this.host.item(output.item) }))), pick };
  }
  /** What counted work is done with; null for anything at all. */
  aSubject(work: string, pick: (subject: string | null) => void): Picking {
    const { of, verb } = COUNTED_WORK.find(({ id }) => id === work)!, live = this.host.live(), title = `${verb} what?`; if (of === 'item') return this.anItem(title, id => pick(id.slice(5)));
    const slug = (id: string) => id.slice(id.indexOf(':') + 1), all = of === 'crop' ? [...live.crops.values()].map(({ id, displayName }) => ({ id: slug(id), name: displayName })) : of === 'enemy' ? [...live.enemies.values()].map(({ runtimeKind, displayName }) => ({ id: runtimeKind, name: displayName }))
      : of === 'spell' ? [...live.spells.values()].map(({ id, name }) => ({ id: slug(id), name })) : [...(of === 'creature' ? live.creatures : live.resources).values()].map(({ id }) => ({ id: slug(id), name: plain(id) }));
    return { title, all: [...(of === 'enemy' || of === 'spell' || of === 'creature' ? [{ id: ANYTHING, name: `Any ${ANY[of]}`, picture: { icon: 'swap' } as const }] : []), ...this.#sorted(all.map(entry => ({ ...entry, picture: { icon: 'tools' } as const })))], pick: id => pick(id === ANYTHING ? null : id) };
  }
  /** Where the work has to be done to count. */
  atPlace(key: string, goal: Work, set: (place: QuestPlaceId | null) => void): UiElement {
    return this.pickButton(`${key}.at`, 'Where', goal.place === undefined ? 'Anywhere' : this.words.place(goal.place), () => { const { title, all, pick } = this.aPlace('Only at which place?', ({ id }) => set(id!), true); return { title, all: [{ id: ANYTHING, name: 'Anywhere', picture: { icon: 'swap' } }, ...all], pick: id => id === ANYTHING ? set(null) : pick(id) }; });
  }

  // ---------- parts of a quest ----------
  items(id: string, items: Items, set: (name: string, items: Items, more?: boolean) => void, options: { readonly none?: boolean; readonly verb?: string } = {}): UiElement[] {
    return [...items.flatMap(({ item, count: many }, index) => [row([ui.studio.picture({ label: this.words.item(item), picture: this.host.item(item), layout: { width: uiFixed(18), height: uiFixed(18) } }), this.amount(`${id}.${index}`, this.words.item(item), many, next => set('how many', items.map((entry, at) => at === index ? { ...entry, count: next } : entry), true)),
      this.drop(`${id}.${index}.away`, '', () => set('thing taken away', items.filter((_, at) => at !== index)), options.none !== true && items.length === 1)], 2)]),
      this.add(`${id}.add`, options.verb ?? 'One more thing', () => this.anItem('Which thing?', item => set('thing', items.some(entry => entry.item === item) ? items : [...items, { item, count: 1 }])))];
  }
  reward(id: string, pays: QuestRewardContent, set: (name: string, pays: QuestRewardContent, more?: boolean) => void): UiElement[] {
    const free = SKILL_TRACKS.filter(track => !pays.experience.some(({ skill }) => skill === track));
    return [this.amount(`${id}.bronze`, 'Money, in bronze', pays.bronze, bronze => set('money', { ...pays, bronze }, true), { step: 25, least: 0, after: this.words.reward({ bronze: pays.bronze, experience: [], items: [] })[0]?.text ?? 'none' }), ...this.items(`${id}.items`, pays.items, (name, items, more) => set(name, { ...pays, items }, more), { none: true, verb: 'Give a thing' }),
      ...pays.experience.map(({ skill, amount }, index) => row([this.amount(`${id}.skill.${skill}`, `${plain(skill)}, points`, amount, next => set('points', { ...pays, experience: pays.experience.map((entry, at) => at === index ? { ...entry, amount: next } : entry) }, true), { step: 5 }), this.drop(`${id}.skill.${skill}.away`, '', () => set('points taken away', { ...pays, experience: pays.experience.filter((_, at) => at !== index) }))], 2)),
      ...(free.length ? [this.add(`${id}.skill.add`, 'Give points in a skill', () => ({ title: 'Which skill?', all: free.map(track => ({ id: track, name: plain(track), picture: { icon: 'up' } as const })), pick: skill => set('points', { ...pays, experience: [...pays.experience, { skill, amount: 10 }] }) }))] : [])];
  }
  /** Everything that happens in one place, one below the other. */
  effects(id: string, effects: readonly QuestEffectContent[], set: (name: string, effects: readonly QuestEffectContent[], more?: boolean) => void): UiElement[] {
    const at = (index: number, name: string, next: QuestEffectContent, more?: boolean) => set(name, effects.map((entry, place) => place === index ? next : entry), more), more = (effect: QuestEffectContent) => { this.open = `${id}.${effects.length}`; set('what happens', [...effects, effect]); };
    return [...effects.flatMap((effect, index) => { const key = `${id}.${index}`; return this.part(key, this.words.effect(effect), () => [
      ...('items' in effect ? this.items(`${key}.items`, effect.items, (name, items, again) => at(index, name, { ...effect, items }, again)) : effect.kind === 'say' ? [this.letter(`${key}.say`, 'The thought', effect.body, body => at(index, 'thought', { ...effect, body }, true), 3)] : effect.kind === 'reward' ? this.reward(`${key}.pay`, effect.reward, (name, reward, again) => at(index, name, { ...effect, reward }, again))
        : effect.kind === 'learnSpell' ? [this.pickButton(`${key}.spell`, 'Spell', plain(effect.spell), () => this.#named('Which spell?', 'spells', spell => at(index, 'spell', { ...effect, spell: spell as typeof effect.spell })))] : effect.kind === 'learnRecipe' ? [this.pickButton(`${key}.recipe`, 'Recipe', plain(effect.recipe), () => this.#named('Which recipe?', 'recipes', recipe => at(index, 'recipe', { ...effect, recipe: recipe as typeof effect.recipe })))]
          : effect.kind === 'joinGuild' || effect.kind === 'leaveGuild' || effect.kind === 'finishGuild' ? [this.pickButton(`${key}.guild`, 'Guild', this.words.guild(effect.guild), () => this.aGuild('Which guild?', guild => at(index, 'guild', { ...effect, guild }), effect.guild))]
            : effect.kind === 'setGuildRank' ? [this.pickButton(`${key}.guild`, 'Guild', this.words.guild(effect.guild), () => this.aGuild('Which guild?', guild => at(index, 'guild', { ...effect, guild, rank: this.words.registry.guilds.get(guild)?.ranks[1]?.id ?? effect.rank }), effect.guild)), this.pickButton(`${key}.rank`, 'Rank', this.words.guildRank(effect.guild, effect.rank), () => this.aGuildRank('Which rank?', effect.guild, rank => at(index, 'rank', { ...effect, rank }), effect.rank))]
              : effect.kind === 'changeStanding' ? [this.pickButton(`${key}.with`, 'Guild', this.words.guild(effect.with), () => this.aGuild('Which guild?', guild => at(index, 'standing', { ...effect, with: guild }), effect.with)), this.amount(`${key}.amount`, 'Standing', Math.max(1, effect.amount), amount => at(index, 'standing', { ...effect, amount }, true), { step: 10, least: 1 }), ui.checkbox({ id: `${key}.duty`, label: 'Counts toward daily duty limit', value: effect.duty === true, disabled: !this.host.writable(), onChange: () => at(index, 'standing', effect.duty === true ? { kind: 'changeStanding', with: effect.with, amount: effect.amount } : { ...effect, duty: true }) })]
          : effect.kind === 'placeSurfaceItem' ? [ui.text('Only this player sees it. It lies there until the goal it belongs to is done.', { wrap: true, layout: wide })] : []), row([push(), this.drop(`${key}.away`, 'Take away', () => { this.open = null; set('what happens', effects.filter((_, place) => place !== index)); })])]); }),
      this.add(`${id}.add`, 'Something happens', () => ({ title: 'What happens?', all: [{ id: 'give', name: 'The player gets something', picture: { icon: 'bag' } }, { id: 'take', name: 'Something is taken', words: 'As much as the player has of it', picture: { icon: 'load' } }, { id: 'say', name: 'The player thinks something', picture: { icon: 'info' } }, { id: 'pay', name: 'Money and points', picture: { icon: 'collect' } }, { id: 'spell', name: 'The player learns a spell', picture: { icon: 'flame' } }, { id: 'recipe', name: 'The player learns to make something', picture: { icon: 'tools' } }, { id: 'joinGuild', name: 'The player joins a guild', picture: { icon: 'plus' } }, { id: 'changeStanding', name: 'The player gains guild standing', picture: { icon: 'plus' } }, { id: 'setGuildRank', name: 'The player gains a guild rank', picture: { icon: 'up' } }, { id: 'finishGuild', name: 'The player finishes a guild', picture: { icon: 'check' } }, { id: 'leaveGuild', name: 'The player leaves a guild', picture: { icon: 'cross' } }], pick: what => {
        if (what === 'give' || what === 'take') this.pick(this.anItem(what === 'give' ? 'What do they get?' : 'What is taken?', item => more({ kind: what === 'give' ? 'giveItems' : 'takeItems', items: [{ item, count: 1 }] })));
        else if (what === 'say') more({ kind: 'say', body: 'What was that?', tone: 'thought', durationTicks: 120 }); else if (what === 'pay') more({ kind: 'reward', reward: { bronze: 100, experience: [], items: [] } });
        else if (what === 'spell') this.pick(this.#named('Which spell?', 'spells', spell => more({ kind: 'learnSpell', spell: spell as `spell:${string}` })));
        else if (what === 'recipe') this.pick(this.#named('Which recipe?', 'recipes', recipe => more({ kind: 'learnRecipe', recipe: recipe as `recipe:${string}` })));
        else if (what === 'joinGuild' || what === 'leaveGuild' || what === 'finishGuild') this.pick(this.aGuild('Which guild?', guild => more({ kind: what, guild })));
        else if (what === 'changeStanding') this.pick(this.aGuild('Which guild?', guild => more({ kind: 'changeStanding', with: guild, amount: 10 })));
        else this.pick(this.aGuild('Which guild?', guild => this.pick(this.aGuildRank('Which rank?', guild, rank => more({ kind: 'setGuildRank', guild, rank }))))); } }))];
  }
  /** Asks what a player must have or be. */
  aCondition(title: string, not: string, pick: (asks: QuestConditionContent) => void): Picking {
    return { title, all: [{ id: 'quest', name: 'Another quest is done', picture: { icon: 'check' } }, { id: 'ending', name: 'Another quest ended in one way', picture: { icon: 'swap' } }, { id: 'item', name: 'The player carries something', picture: { icon: 'bag' } }, { id: 'money', name: 'The player has money', picture: { icon: 'collect' } }, { id: 'skill', name: 'The player is good at something', picture: { icon: 'up' } }, { id: 'spell', name: 'The player knows a spell', picture: { icon: 'flame' } }, { id: 'recipe', name: 'The player knows how to make something', picture: { icon: 'tools' } }, { id: 'place', name: 'The player is at a place', picture: { icon: 'search' } }, { id: 'guildMember', name: 'The player belongs to a guild', picture: { icon: 'tools' } }, { id: 'guildRank', name: 'The player holds a guild rank', picture: { icon: 'up' } }, { id: 'standing', name: 'The player has guild standing', picture: { icon: 'plus' } }, { id: 'noGuild', name: 'The player is not in any guild', picture: { icon: 'cross' } }, { id: 'night', name: 'It is night', picture: { icon: 'clock' } }, { id: 'day', name: 'It is day', picture: { icon: 'clock' } }, { id: 'season', name: 'It is a season', picture: { icon: 'turn' } }],
      pick: what => {
        if (what === 'quest') this.pick(this.aQuest('Which quest is done?', quest => pick({ questState: { quest, state: 'turned_in' } }), [not]));
        else if (what === 'ending') this.pick(this.aQuest('Which quest?', quest => this.pick({ title: 'Which ending?', all: this.words.registry.quests.get(quest)!.endings.map(({ id, title: name }) => ({ id, name: name ?? plain(id) })), pick: ending => pick({ questEnding: { quest, ending } }) }), [not]));
        else if (what === 'item') this.pick(this.anItem('What do they carry?', item => pick({ hasItem: { item, count: 1 } }))); else if (what === 'money') pick({ bronzeAtLeast: 100 });
        else if (what === 'skill') this.pick({ title: 'Good at what?', all: SKILL_TRACKS.map(track => ({ id: track, name: plain(track), picture: { icon: 'up' } as const })), pick: skill => pick({ skillRank: { skill, atLeast: 5 } }) });
        else if (what === 'spell') this.pick(this.#named('Which spell?', 'spells', spell => pick({ knowsSpell: spell as `spell:${string}` }))); else if (what === 'recipe') this.pick(this.#named('Which recipe?', 'recipes', recipe => pick({ knowsRecipe: recipe as `recipe:${string}` })));
        else if (what === 'place') this.pick(this.aPlace('At which place?', ({ id }) => pick({ inPlace: id! }), true));
        else if (what === 'guildMember') this.pick(this.aGuild('Which guild?', id => pick({ guild: { id, membership: 'member' } })));
        else if (what === 'guildRank') this.pick(this.aGuild('Which guild?', id => this.pick(this.aGuildRank('At least which rank?', id, rankAtLeast => pick({ guild: { id, rankAtLeast } })))));
        else if (what === 'standing') this.pick(this.aGuild('Which guild?', id => pick({ standing: { with: id, atLeast: 100 } })));
        else if (what === 'noGuild') pick({ noGuild: true });
        else if (what === 'season') this.pick({ title: 'Which season?', all: ['spring', 'summer', 'autumn', 'winter'].map(id => ({ id, name: plain(id), picture: { icon: 'turn' } as const })), pick: season => pick({ season }) }); else pick({ timeOfDay: what === 'night' ? { fromMinute: 21 * 60, toMinute: 5 * 60 } : { fromMinute: 6 * 60, toMinute: 20 * 60 } }); } };
  }
  conditions(id: string, asks: readonly QuestConditionContent[], not: string, set: (name: string, asks: readonly QuestConditionContent[], more?: boolean) => void): UiElement[] {
    return [...asks.flatMap((part, index) => { const key = `${id}.${index}`, turned = 'not' in part, inner = turned ? part.not : part, put = (next: QuestConditionContent, more?: boolean) => set('only if', asks.map((entry, at) => at === index ? turned ? { not: next } : next : entry), more);
      return this.part(key, { icon: 'lock', text: this.words.condition(part) }, () => [
        ...('hasItem' in inner ? [this.amount(`${key}.many`, 'How many', inner.hasItem.count, many => put({ hasItem: { ...inner.hasItem, count: many } }, true))] : 'bronzeAtLeast' in inner ? [this.amount(`${key}.many`, 'Bronze', inner.bronzeAtLeast, bronzeAtLeast => put({ bronzeAtLeast }, true), { step: 25 })] : 'skillRank' in inner ? [this.amount(`${key}.many`, 'At least', inner.skillRank.atLeast, atLeast => put({ skillRank: { ...inner.skillRank, atLeast } }, true))]
          : 'standing' in inner ? [this.amount(`${key}.standing`, 'Standing at least', inner.standing.atLeast ?? 0, atLeast => put({ standing: { ...inner.standing, atLeast } }, true), { step: 25, least: 0 })]
          : 'guild' in inner && inner.guild.rankAtLeast !== undefined ? [this.pickButton(`${key}.rank`, 'Rank', this.words.guildRank(inner.guild.id, inner.guild.rankAtLeast), () => this.aGuildRank('At least which rank?', inner.guild.id, rankAtLeast => put({ guild: { ...inner.guild, rankAtLeast } }), inner.guild.rankAtLeast))]
          : 'timeOfDay' in inner ? [this.amount(`${key}.from`, 'From this hour', Math.floor(inner.timeOfDay.fromMinute / 60), hour => put({ timeOfDay: { ...inner.timeOfDay, fromMinute: Math.min(23, hour) * 60 } }, true), { least: 0 }), this.amount(`${key}.to`, 'To this hour', Math.floor(inner.timeOfDay.toMinute / 60), hour => put({ timeOfDay: { ...inner.timeOfDay, toMinute: Math.min(23, hour) * 60 } }, true), { least: 0 })] : []),
        row([ui.button({ id: `${key}.not`, label: turned ? 'Only if it is so' : 'Only if it is not so', icon: 'swap', size: 'sm', disabled: !this.host.writable(), layout: wide, onPress: () => set('only if', asks.map((entry, at) => at === index ? turned ? inner : { not: part } : entry)) }), this.drop(`${key}.away`, 'Take away', () => { this.open = null; set('only if', asks.filter((_, at) => at !== index)); })])]); }),
      this.add(`${id}.add`, asks.length ? 'And only if' : 'Only if', () => this.aCondition('What must be so?', not, part => set('only if', [...asks, part])))];
  }

  // ---------- goals ----------
  /** The words a goal has by itself, as long as nobody wrote others. */
  own(goal: QuestGoalContent): string { return goal.kind === 'location' || goal.kind === 'action' ? goal.label : this.words.goal(goal).text; }
  goalFields(key: string, goal: QuestGoalContent, set: (name: string, goal: QuestGoalContent, more?: boolean) => void): UiElement[] {
    const put = (name: string, next: QuestGoalContent, more?: boolean) => set(name, next.label === this.own(goal) || next.label === goal.label && goal.label === this.own(goal) ? { ...next, label: this.own(next) } : next, more);
    const label = this.text(`${key}.label`, 'Players read', goal.label, words => set('words of a goal', { ...goal, label: words }, true), { most: 120 });
    switch (goal.kind) {
      case 'collect': return [label, ...this.items(`${key}.items`, goal.items, (name, items, more) => put(name, { ...goal, items }, more))];
      case 'talk': return [label, this.pickButton(`${key}.who`, 'With', goal.npcs.map(id => this.words.person(id)).join(' or '), () => this.aPerson('Talk to whom?', npc => put('person', { ...goal, npcs: [npc] }), goal.npcs[0])), this.add(`${key}.or`, 'Or somebody else', () => this.aPerson('Or to whom?', npc => put('person', { ...goal, npcs: goal.npcs.includes(npc) ? goal.npcs : [...goal.npcs, npc] }))), this.amount(`${key}.many`, 'How often', goal.count, many => put('how often', { ...goal, count: many }, true))];
      case 'statistic': { const work = COUNTED_WORK.find(({ id }) => id === goal.statisticKind); return [label, ...(work?.of ? [this.pickButton(`${key}.what`, 'What', goal.anySubject ? 'Anything' : this.words.subject(goal.statisticKind, goal.subjectKind), () => this.aSubject(goal.statisticKind, subject => put('what', workWith(goal, subject))))] : []), this.amount(`${key}.many`, 'How many', goal.count, many => put('how many', { ...goal, count: many }, true)), ...(goal.ownResource ? [] : [this.atPlace(key, goal, place => put('place', workAt(goal, place)))]), ...(goal.ownResource ? [ui.studio.quiet('This player finds a place of their own for it.')] : [])]; }
      case 'location': { const where = this.pickButton(`${key}.where`, 'Where', this.placeName(goal), () => this.aPlace('Go where?', place => set('place', { ...goTo(place), id: goal.id, label: goal.label.startsWith('Go to ') ? `Go to ${place.name}` : goal.label, ...marks(goal) })));
        return 'place' in goal ? [label, where, ...this.placeFields(goal.place)] : [label, where, ...this.spotFields(key, goal, set)]; }
      case 'give': return [label, this.pickButton(`${key}.who`, 'To', goal.npcs.map(id => this.words.person(id)).join(' or '), () => this.aPerson('Give it to whom?', npc => put('person', { ...goal, npcs: [npc] }), goal.npcs[0])), this.pickButton(`${key}.what`, 'What', this.words.item(goal.item), () => this.anItem('Give what?', item => put('what', { ...goal, item }), goal.item)),
        this.amount(`${key}.many`, 'How many', goal.count, many => put('how many', { ...goal, count: many }, true)), ui.studio.quiet('They take it in parts. It stands in their menu by itself.')];
      case 'stay': return [label, this.pickButton(`${key}.where`, 'Where', this.words.place(goal.place), () => this.aPlace('Stay where?', ({ id }) => put('place', { ...goal, place: id! }), true)), this.amount(`${key}.many`, 'How many seconds', goal.seconds, seconds => put('how long', { ...goal, seconds }, true)), ui.studio.quiet('Only time spent there counts, and it adds up.')];
      case 'equipment': return [label, this.pickButton(`${key}.what`, 'What', goal.category === 'weapon' ? 'A weapon' : 'Body armour', () => ({ title: 'Wear what?', all: [{ id: 'weapon', name: 'A weapon' }, { id: 'body', name: 'Body armour' }], pick: category => put('what', { ...goal, category: category as 'weapon' }) }))];
      case 'furnishing': return [label, this.pickButton(`${key}.what`, 'What', plain(goal.category), () => ({ title: 'Which furniture?', all: FURNITURE.map(id => ({ id, name: plain(id), picture: { icon: 'box' } as const })), pick: category => put('what', { ...goal, category: category as 'seat' }) }))];
      case 'action': return [label, this.amount(`${key}.many`, 'How often', goal.count, many => set('how often', { ...goal, count: many }, true))];
      default: return [label];
    }
  }
  spotFields(key: string, goal: Spot, set: (name: string, goal: QuestGoalContent, more?: boolean) => void): UiElement[] {
    return [this.amount(`${key}.x`, 'Tiles from the west', Math.floor(goal.x / TILE), x => set('place', { ...goal, x: x * TILE + TILE / 2 }, true), { least: 0 }), this.amount(`${key}.y`, 'Tiles from the north', Math.floor(goal.y / TILE), y => set('place', { ...goal, y: y * TILE + TILE / 2 }, true), { least: 0 }), this.amount(`${key}.near`, 'How near, in tiles', Math.round(goal.radiusFixed / TILE), near => set('how near', { ...goal, radiusFixed: near * TILE }, true)),
      this.text(`${key}.called`, 'Name it', '', name => { const place = this.newPlace(name, goal); if (place) set('place', { id: goal.id, kind: 'location', label: goal.label, place, ...marks(goal) }); }, { none: 'Then every quest can use it', most: 48 })];
  }
  /** A spot gets a name, under which it is kept from now on. */
  newPlace(name: string, goal: Spot): PlaceContentDefinition['id'] | null {
    const content = this.host.content(), space = [...content.values()].find(entry => entry.kind === 'space' && entry.spaceId === goal.spaceId), stem = name.toLowerCase().replaceAll(/['’]/gu, '').replace(/[^a-z0-9]+/gu, '_').replace(/^_+|_+$/gu, ''); if (space?.kind !== 'space' || stem === '') return null;
    let id: PlaceContentDefinition['id'] = `place:${stem}`; for (let next = 2; content.has(id); next += 1) id = `place:${stem}_${next}`;
    return this.edit('new place', { id, kind: 'place', schemaVersion: 1, name, space: space.id, at: { tileX: Math.floor(goal.x / TILE), tileY: Math.floor(goal.y / TILE) }, radius: Math.min(64, Math.max(1, Math.round(goal.radiusFixed / TILE))), shown: 'found' }) ? id : null;
  }
  /** Where a place is belongs to the place: a change here goes for every quest that names it. */
  placeFields(id: string): UiElement[] {
    const place = this.host.content().get(id); if (place?.kind !== 'place') return [];
    const key = `quest.${id.replace(':', '.')}`, set = (name: string, part: Partial<PlaceContentDefinition>) => this.edit(name, { ...place, ...part }, true, place), uses = [...this.words.registry.quests.values()].filter(quest => quest.retired !== true && JSON.stringify(quest).includes(`"${id}"`)).length;
    return [this.text(`${key}.name`, 'Its name', place.name, name => set('name of a place', { name }), { most: 48 }), this.amount(`${key}.x`, 'Tiles from the west', place.at.tileX, tileX => set('where a place is', { at: { ...place.at, tileX } }), { least: 0 }), this.amount(`${key}.y`, 'Tiles from the north', place.at.tileY, tileY => set('where a place is', { at: { ...place.at, tileY } }), { least: 0 }),
      ...(place.radius === undefined ? [] : [this.amount(`${key}.near`, 'How far it reaches, in tiles', place.radius, radius => set('how far a place reaches', { radius: Math.min(64, radius) }))]), ui.studio.quiet(uses > 1 ? `${uses} quests use this place. They all go along.` : 'Quests that use this place go along.')];
  }
  placeName(goal: Go): string {
    if ('place' in goal) return this.words.place(goal.place);
    const near = this.host.places().filter(({ spaceId }) => spaceId === goal.spaceId).map(place => ({ place, far: Math.hypot(place.tileX - goal.x / TILE, place.tileY - goal.y / TILE) })).sort((a, b) => a.far - b.far)[0]; return near === undefined ? 'A place' : near.far < 3 ? near.place.name : near.far < 100 ? `Near ${near.place.name}` : 'A place';
  }
}
type Work = Extract<QuestGoalContent, { kind: 'statistic' }>; type QuestPlaceId = NonNullable<Work['place']>;
const ANYTHING = '*';
/** The same work done with something else, or with anything. */
const workWith = ({ anySubject, ...goal }: Work, subject: string | null): Work => { void anySubject; return { ...goal, subjectKind: subject ?? '', ...(subject === null ? { anySubject: true } : {}), ...(goal.ownResource && subject !== null ? { ownResource: { ...goal.ownResource, item: `item:${subject}` as const } } : {}) }; };
const workAt = ({ place: was, ...goal }: Work, place: QuestPlaceId | null): Work => { void was; return { ...goal, ...(place === null ? {} : { place }) }; };
export const FURNITURE = ['seat', 'table', 'lamp', 'rug'] as const;
type Go = Extract<QuestGoalContent, { kind: 'location' }>; type Spot = Extract<Go, { spaceId: number }>;
const goTo = ({ id, name, spaceId, tileX, tileY }: NamedPlace): Go => { const goal = { id: 'go', kind: 'location', label: `Go to ${name}` } as const; return id ? { ...goal, place: id } : { ...goal, spaceId, x: tileX * TILE + TILE / 2, y: tileY * TILE + TILE / 2, radiusFixed: 6 * TILE }; };
/** What holds for a goal wherever it leads. */
const marks = ({ optional, hidden, sticky, hours }: QuestGoalContent) => ({ ...(optional === undefined ? {} : { optional }), ...(hidden === undefined ? {} : { hidden }), ...(sticky === undefined ? {} : { sticky }), ...(hours === undefined ? {} : { hours }) });

/** The blocks on the shelf: only what the game can play today. Each asks for what it still has to know. */
export interface QuestBlock { readonly id: string; readonly name: string; readonly words: string; readonly art: string; readonly icon: Said['icon']; readonly make: (desk: QuestDesk, add: (goal: QuestGoalContent) => void) => void }
const counted = (id: string, name: string, work: string, words: string, art: string): QuestBlock => ({ id, name, words, art, icon: 'tools', make: (desk, add) => desk.pick(desk.aSubject(work, subject => { const goal = workWith({ id: work, kind: 'statistic', label: '-', statisticKind: work, subjectKind: '', count: 1 }, subject); add({ ...goal, label: desk.words.goal(goal).text }); })) });
export const QUEST_BLOCKS: readonly QuestBlock[] = [
  { id: 'talk', name: 'Talk to', words: 'Speak with somebody', art: 'icon_cf_quest_offer', icon: 'info', make: (desk, add) => desk.pick(desk.aPerson('Talk to whom?', npc => add({ id: `talk_${npc.slice(4)}`, kind: 'talk', label: `Talk to ${desk.words.person(npc)}`, npcs: [npc], count: 1 }))) },
  { id: 'bring', name: 'Bring', words: 'Things to hand in', art: 'item:strawberry', icon: 'bag', make: (desk, add) => desk.pick(desk.anItem('Bring what?', item => add({ id: `bring_${item.slice(5)}`, kind: 'collect', label: `Bring 1 ${desk.words.item(item)}`, items: [{ item, count: 1 }] }))) },
  { id: 'give', name: 'Give', words: 'To a person, in as many parts as they like', art: 'item:apple', icon: 'load', make: (desk, add) => desk.pick(desk.aPerson('Give to whom?', npc => desk.pick(desk.anItem('Give what?', item => { const goal = { id: `give_${item.slice(5)}`, kind: 'give', label: '-', npcs: [npc], item, count: 1 } as const; add({ ...goal, label: desk.words.goal(goal).text }); })))) },
  { id: 'go', name: 'Go to', words: 'Reach a place', art: 'item:field_map', icon: 'search', make: (desk, add) => desk.pick(desk.aPlace('Go where?', place => add(goTo(place)))) },
  { id: 'stay', name: 'Stay', words: 'Hold a place for a time', art: 'item:watch', icon: 'clock', make: (desk, add) => desk.pick(desk.aPlace('Stay where?', ({ id }) => { const goal = { id: 'stay', kind: 'stay', label: '-', place: id!, seconds: 60 } as const; add({ ...goal, label: desk.words.goal(goal).text }); }, true)) },
  counted('make', 'Make', 'items_crafted', 'Craft things', 'item:hammer'), counted('cook', 'Cook', 'food_cooked', 'Cook food', 'item:cooked_fish'), counted('plant', 'Plant', 'crops_planted', 'Sow a crop', 'item:carrot_seeds'), counted('grow', 'Grow', 'crops_harvested', 'Harvest a crop', 'item:carrot'),
  counted('fish', 'Catch', 'fish_caught', 'Catch fish', 'item:raw_fish'), counted('hunt', 'Hunt', 'animals_hunted', 'Hunt animals', 'item:raw_beef'), counted('drive', 'Drive off', 'creatures_driven_off', 'Scare animals away', 'item:raw_fish'), counted('mine', 'Mine', 'ore_nodes_depleted', 'Dig out ore', 'item:iron_pickaxe'), counted('sell', 'Sell', 'items_sold', 'Sell to a shop', 'item:gold_piece'), counted('place', 'Put down', 'placeables_placed', 'Put a thing in the world', 'item:chest'),
  counted('defeat', 'Defeat', 'enemies_defeated', 'Fight an enemy', 'item:arming_sword'), counted('cast', 'Cast', 'spells_cast', 'Cast a spell or read a scroll', 'item:ash_wand'),
  { id: 'wear', name: 'Wear', words: 'A weapon, or armour', art: 'item:copper_sword', icon: 'lock', make: (desk, add) => desk.pick({ title: 'Wear what?', all: [{ id: 'weapon', name: 'A weapon' }, { id: 'body', name: 'Body armour' }], pick: category => add(category === 'weapon' ? { id: 'weapon', kind: 'equipment', label: 'Hold a weapon', category: 'weapon' } : { id: 'armour', kind: 'equipment', label: 'Wear body armour', category: 'body' }) }) },
  { id: 'room', name: 'Furnish', words: 'Furniture in their own room', art: 'item:furniture_rustic_chair', icon: 'box', make: (desk, add) => desk.pick({ title: 'Which furniture?', all: FURNITURE.map(id => ({ id, name: plain(id), picture: { icon: 'box' } as const })), pick: id => { const category = id as typeof FURNITURE[number], goal = { id, kind: 'furnishing', label: '-', category } as const; add({ ...goal, label: desk.words.goal(goal).text }); } }) },
  { id: 'other', name: 'Other work', words: 'Trees, rocks, fields, bottles, chests', art: 'item:iron_axe', icon: 'tools', make: (desk, add) => desk.pick({ title: 'What work?', all: COUNTED_WORK.filter(({ of }) => of === null).map(({ id, verb, what }) => ({ id, name: `${verb}${what ? ` ${what}` : ''}`, picture: { icon: 'tools' } as const })), pick: statisticKind => { const goal = { id: statisticKind, kind: 'statistic', label: '-', statisticKind, subjectKind: '', count: 1 } as const; add({ ...goal, label: desk.words.goal(goal).text }); } }) },
];
