import type { ContentRegistry, DialogueContentDefinition, NpcContentDefinition, SupportedContentDefinition } from '@orchard/sim';
import { questReadByAll, type QuestContentDefinition, type QuestLineContent } from '@orchard/sim/quest-engine';
import { CanvasTextEditor, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, type UiElement, type UiStudioBoardView, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import { ASKED, questBoard } from '../quests/board.js';
import { count, QuestDesk, QUEST_BLOCKS, push, row, type NamedPlace, type QuestBlock } from '../quests/desk.js';
import { addEnding, addGoal, changeEffects, changeEnding, changeGoal, changeLine, changeQuest, changeStage, effectsAt, insertStage, joinStages, lineOf, newQuest, raiseLine, removeEnding, removeGoal, removeLine, removeStage, type EffectPlace } from '../quests/edit.js';
import { playThrough, QuestWalk, type QuestPlayedThrough } from '../quests/play-through.js';
import { changeGiver, changeWhen, joinByWord, writeOwnTalk } from '../quests/own-talk.js';
import { QuestTalkDesk } from '../quests/talk-desk.js';
import { changeAnswer, changeLetter, questLetters, removeTalk, talkGaps, type LetterMoment, type QuestLetter } from '../quests/talk.js';
import { stageTitle } from '../quests/words.js';
import type { StudioFrameApp } from './app.js';
import { QuestScenes } from './quest-screen-scene.js';
import { contentBeforeWindow, ContentGoLive, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import type { TalkSession } from './talk-session.js';

const JOBS = [['board', 'Board', 'swap'], ['facts', 'Who asks', 'info'], ['talk', 'Talk', 'list'], ['scenes', 'Scenes', 'eye'], ['try', 'Try it', 'play'], ['check', 'Check', 'check']] as const;
type QuestJob = typeof JOBS[number][0];
const TABS = [['goals', 'Goals'], ['talk', 'Talk'], ['happens', 'Happens'], ['ways', 'Ways']] as const;
const LETTERS: Readonly<Record<LetterMoment, string>> = { asks: 'They ask', accepted: 'You said yes', reminds: 'It is not done yet', thanks: 'It is done' };
const wide = { width: 'grow' } as const;
/** Room for words in a row beside the board, without a gap under short ones. */
const linesOf = (words: string): number => Math.min(5, Math.ceil(words.length / 38));
/** Two people can say the same letter, each in their own talk. */
const nameOf = ({ dialogue, node }: QuestLetter): string => `${dialogue.id}.${node.id}`;

/** A quest as a drawing: who asks, stage after stage, and every way it can end. What is pressed opens beside it. */
export class QuestScreen implements ContentPage {
  readonly name = 'quest'; readonly about = 'quests';
  job: QuestJob = 'board'; questId = ''; panel: 'publish' | 'before' | null = null; news: { readonly title: string; readonly words: string; readonly state: 'ready' | 'needs' } | null = null;
  readonly goLive: ContentGoLive; readonly note: CanvasTextEditor; readonly desk: QuestDesk; readonly talks: QuestTalkDesk; readonly scenes: QuestScenes;
  /** The card or the line that is open. */ chosen: string | null = null; tab: typeof TABS[number][0] = 'goals'; road: ReadonlySet<string> | null = null; making = false;
  readonly #name: CanvasTextEditor; #walk: { readonly quest: QuestContentDefinition; readonly walk: QuestWalk } | null = null; readonly #views = new Map<string, UiStudioBoardView>(); #letter: string | null = null; /** The draft that the page shows, for pictures that are asked for while it is drawn. */ #shown: TalkSession | null = null;
  readonly #played = new WeakMap<QuestContentDefinition, { readonly from: object; readonly value: QuestPlayedThrough }>();

  constructor(readonly app: StudioFrameApp) {
    this.note = new CanvasTextEditor({ maxLength: 120 }); this.#name = new CanvasTextEditor({ maxLength: 48, onChange: () => app.refresh() });
    this.goLive = new ContentGoLive(this);
    this.desk = new QuestDesk({ refresh: () => app.refresh(), writable: () => this.writable, live: () => app.registry!, content: () => this.session!.definitions, change: (name, values, more) => this.session!.change(name, values, more ? { more } : {}), refuse: words => { this.session!.error = words; app.refresh(); },
      item: id => app.pictures.item(id), face: id => this.#face(id), places: () => this.#places() });
    this.talks = new QuestTalkDesk({ desk: this.desk, writable: () => this.writable, refresh: () => app.refresh(), change: (was, name, quest, more) => this.#edit(was, name, quest, more) });
    this.scenes = new QuestScenes({ app, desk: this.desk, writable: () => this.writable, change: (was, name, quest, more) => this.#edit(was, name, quest, more), say: words => { this.news = { state: 'ready', title: 'Scenes', words }; app.refresh(); } });
  }

  // ---------- the draft ----------
  /** People, what they say and their quests are one draft, and both pages take back the same steps. */
  get session(): TalkSession | null { return this.app.registry ? this.app.talk.session : null; }
  get writable(): boolean { const { controller } = this.app; return this.session?.model.snapshot().access === 'write' && controller.tools.resolve('/author/quests', controller.session.snapshot().role)?.access === 'write'; }
  /** The page of talk hears what is live now, for both. */
  live(): void { this.goLive.arrived(); }
  quests(): readonly QuestContentDefinition[] { return [...this.session?.definitions.values() ?? []].filter((entry): entry is QuestContentDefinition => entry.kind === 'quest' && entry.retired !== true).sort((a, b) => a.title.localeCompare(b.title, 'en')); }
  quest(): QuestContentDefinition | null { const all = this.quests(); return all.find(({ id }) => id === this.questId) ?? all[0] ?? null; }
  /** Every road walked, and what is wrong. Kept until the quest or anything around it changes. */
  played(quest: QuestContentDefinition): QuestPlayedThrough { const from = this.session!.definitions, known = this.#played.get(quest); if (known?.from === from) return known.value; const value = playThrough(quest, from, this.app.registry!, this.desk.words); this.#played.set(quest, { from, value }); return value; }
  /** Changed quests that would leave a player stuck. A changed talk can break a quest too. */
  unready(): readonly { readonly id: string; readonly name: string; readonly many: number; readonly show: () => void }[] { return (this.session?.changes.length ? this.quests() : []).flatMap(quest => { const many = this.played(quest).faults.filter(({ stops }) => stops).length; return many ? [{ id: quest.id, name: quest.title, many, show: () => this.show(quest.id, 'check') }] : []; }); }
  /** `was` is the quest as it stood when the change was made: words typed in between stay. */
  #edit(was: QuestContentDefinition | null, name: string, quest: QuestContentDefinition, more = false): boolean { this.road = null; this.news = null; return this.desk.edit(name, quest, more, was ?? undefined); }

  // ---------- moving about ----------
  /** What was typed last goes into the draft. */
  settle(): void { this.desk.settle(); }
  opens(diff: DefinitionDiff): (() => void) | null {
    const what = diff.after; if (what?.kind === 'quest') return () => this.show(what.id); if (what?.kind !== 'dialogue') return null;
    // A talk changed on this page belongs to a quest that it speaks of.
    const quest = what.nodes.flatMap(({ choices }) => choices.flatMap(choice => choice.quest?.quest ?? [])).find(id => id === this.questId); return quest ? () => this.show(quest, 'talk') : null;
  }
  /** What was refused a while ago is no news on another page. */
  #calm(): void { const { session } = this; if (session) session.error = null; this.news = null; this.settle(); }
  show(id: string, job: QuestJob = 'board'): void { this.#calm(); if (id !== this.questId) this.#letter = null; this.talks.spot = null; if (id !== this.questId || job !== 'board') this.chosen = null; this.questId = id; this.job = job; this.panel = null; this.making = false; this.road = null; this.desk.picking = null; this.desk.open = null; this.app.refresh(); }
  toggle(panel: 'publish' | 'before'): void { this.settle(); this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  open(id: string | null, tab?: QuestScreen['tab']): void { this.#calm(); this.desk.picking = null; this.desk.open = null; this.making = false; this.talks.spot = null; this.job = id === ASKED ? 'facts' : 'board'; this.chosen = id; if (tab) this.tab = tab; this.app.refresh(); }
  #go(job: QuestJob): void { this.#calm(); this.scenes.leave(); this.talks.spot = null; this.job = job; if (job !== 'board') this.chosen = null; this.making = false; this.road = null; this.desk.picking = null; this.desk.open = null; this.app.refresh(); }
  /** One thing less lies open. */
  back(): void { const { desk } = this; if (desk.stopPicking()) return; if (this.panel) this.panel = null; else if (this.making) this.making = false; else if (this.talks.back() || this.job === 'scenes' && this.scenes.back()) return; else { this.job = 'board'; this.chosen = null; this.road = null; } this.app.refresh(); }
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), { session } = this; if (!session) return false;
    if (event.ctrlKey || event.metaKey) { if (key === 'z') { this.settle(); if (event.shiftKey) session.redo(); else session.undo(); return true; } if (key === 'y') { session.redo(); return true; } return false; }
    if (event.key === 'Escape') { this.back(); return true; } if (/^[1-6]$/u.test(key)) { this.#go(JOBS[Number(key) - 1]![0]); return true; } return false;
  }
  #face(id: string): UiStudioPictureSource { return () => { const npc = this.#shown?.definitions.get(id); return npc?.kind === 'npc' ? this.app.pictures.person(npc.actorAsset) : undefined; }; }
  #places(): readonly NamedPlace[] {
    const all = this.session?.definitions, people = [...all?.values() ?? []].filter((entry): entry is NpcContentDefinition => entry.kind === 'npc' && entry.retired !== true).map(({ displayName, home }): NamedPlace => ({ name: `the home of ${displayName}`, words: 'Where this person lives', ...home }));
    const named = [...all?.values() ?? []].flatMap((entry): NamedPlace[] => { if (entry.kind !== 'place' || entry.retired === true) return []; const space = all!.get(entry.space); return space?.kind === 'space' ? [{ id: entry.id, name: entry.name, words: entry.words ?? 'A place with a name', spaceId: space.spaceId, ...entry.at }] : []; }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
    return [...named, ...this.app.map?.places().map(({ name, words, at }): NamedPlace => ({ name, words, spaceId: 0, ...at })) ?? [], ...people];
  }

  // ---------- the page ----------
  page(): UiElement {
    const { app, session, desk } = this, { studio } = ui, { width } = app.root.viewport, quest = session ? this.quest() : null;
    if (!session || !quest) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The quests are on their way.')]);
    this.questId = quest.id; this.#shown = session; const played = this.played(quest), { faults } = played, side = this.#side(session, quest, played), room = width - UI_STUDIO_JOBS, across = Math.min(310, Math.max(250, Math.round(room * .36))), wrong = new Map(faults.filter(({ at }) => at !== undefined).reverse().map(({ at, mark }) => [at!, mark]));
    const walked = this.job === 'try' ? this.#walking(quest).walked : this.road, drawn = questBoard(quest, desk.words, { ...(this.chosen ? { chosen: this.chosen } : this.job === 'facts' ? { chosen: ASKED } : this.job === 'try' ? { chosen: this.#walking(quest).here } : {}), ...(walked ? { walked } : {}), wrong });
    let view = this.#views.get(quest.id); if (!view) { view = { x: 0, y: 0 }; this.#views.set(quest.id, view); }
    const narrow = room < 760, beside = side !== null || this.panel !== null, playing = this.job === 'scenes', height = app.root.viewport.height - UI_STUDIO_SHELF - 26, under = playing ? this.scenes.under(quest, height) : 0;
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'quest.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: JOBS.map(([id, name, icon]) => studio.job({ id: `quest.job.${id}`, label: name, picture: id === 'facts' ? this.#face(quest.giver) : icon === 'eye' ? { glyph: icon } : { icon }, chosen: this.job === id, ...(id === 'check' && faults.length > 0 ? { mark: { text: String(faults.length), tone: 'needs' as const } } : {}), onPress: () => this.#go(id) })) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [
        ...(playing ? this.scenes.page(quest, beside ? across + 8 : 0, room, height) : [studio.board({ id: 'quest.board', label: `The drawing of ${quest.title}`, cards: drawn.cards, lines: drawn.lines, view, margin: { top: 40, bottom: 22, right: beside ? across + 16 : 0 }, onCard: id => this.open(id), onLine: id => { if (id === ASKED) this.open(ASKED); else this.open(id); }, onGround: () => { if (this.chosen) this.open(null); }, ...(this.writable ? { onJoin: (from: string, to: string | null) => this.#join(quest, from, to) } : {}) }),
        ui.flex({ position: 'absolute', inset: { left: uiFixed(6), top: uiFixed(6) } }, [ui.studio.pane({ id: 'quest.strip', title: quest.title, frame: 'glass', layout: { direction: 'row', gap: 4, align: 'center' }, children: [studio.quiet(narrow ? `${desk.words.person(quest.giver)} asks` : `${desk.words.person(quest.giver)} asks. ${count(quest.stages.length, 'stage')}, ${count(quest.endings.length, 'ending')}`), ui.button({ id: 'quest.all', label: 'All quests', icon: 'list', size: 'sm', onPress: () => this.#all() })] })]),
        ...(beside ? [] : [ui.flex({ position: 'absolute', inset: { right: uiFixed(6), top: uiFixed(8) }, direction: 'row', gap: 4 }, [ui.button({ id: 'quest.stage.new', label: 'New stage', icon: 'plus', size: 'lg', disabled: !this.writable, onPress: () => this.#newStage(quest) }), ui.button({ id: 'quest.play', label: 'Play through', icon: 'play', tone: 'success', size: 'lg', onPress: () => this.#go('check') })]).setProps({ ground: 'glass' }, false),
          ui.flex({ position: 'absolute', inset: { left: uiFixed(6), bottom: uiFixed(5) } }, [studio.slip({ parts: () => [count(drawn.cards.length, 'card'), 'Press a card to change it', ...(this.writable ? ['Pull a line from its right edge to join two'] : [])], layout: { width: uiFixed(Math.min(room - 12, 360)) } })])])]),
        ...(side ? [ui.flex({ position: 'absolute', inset: { right: uiFixed(6), top: uiFixed(8), bottom: uiFixed(6 + under) }, ...(playing && !desk.picking ? { align: 'start' as const } : {}) }, [ui.studio.pane({ id: 'quest.side', title: side.title, frame: side.frame, onClose: () => this.back(), layout: { width: uiFixed(across - 50), ...(playing && !desk.picking ? {} : { height: 'grow' as const }), gap: 4 }, children: side.children })])] : []),
        ...this.#floats(session, room - (beside ? across + 16 : 0))]),
      playing ? this.scenes.shelf(quest, room) : this.#shelf(quest, room)]),
    ]);
  }
  #side(session: TalkSession, quest: QuestContentDefinition, played: QuestPlayedThrough): { readonly title: string; readonly frame: 'window' | 'letter' | 'crate'; readonly children: UiElement[] } | null {
    const { desk } = this; if (this.making) return { title: 'New quest', frame: 'window', children: this.#newQuest(session, quest) }; if (desk.picking) return { title: desk.picking.title, frame: 'crate', children: desk.picker(desk.picking) }; if (this.panel) return null;
    if (this.job === 'facts') return { title: 'Who asks', frame: 'window', children: this.#facts(session, quest) }; if (this.job === 'talk') return { title: 'Talk', frame: 'letter', children: this.#talk(session, quest) }; if (this.job === 'scenes') { const open = this.scenes.side(quest, this.app.root.viewport.height - UI_STUDIO_SHELF - 26); return open ? { ...open, frame: 'window' } : null; } if (this.job === 'try') return { title: 'Try it', frame: 'window', children: this.#try(quest) }; if (this.job === 'check') return { title: 'Play through', frame: 'window', children: this.#check(session, quest, played) };
    const stage = quest.stages.find(({ id }) => id === this.chosen); if (stage) return { title: stageTitle(quest, stage.id), frame: 'window', children: this.#stage(quest, stage.id) };
    const ending = quest.endings.find(({ id }) => id === this.chosen); if (ending) return { title: stageTitle(quest, ending.id), frame: 'crate', children: this.#ending(quest, ending.id) };
    const found = this.chosen ? lineOf(quest, this.chosen) : undefined; if (found) return { title: 'A way on', frame: 'window', children: [desk.scroll('quest.way', [ui.studio.quiet(`From ${stageTitle(quest, found.stage.id)}`), ...this.#way(quest, found.line, found.stage.lines.length > 1)])] };
    this.chosen = null; return null;
  }

  // ---------- a stage, a way, an ending ----------
  #stage(quest: QuestContentDefinition, id: string): UiElement[] {
    const { desk } = this, stage = quest.stages.find(entry => entry.id === id)!, happens = (title: string, place: EffectPlace, key: string) => [ui.heading(title), ...desk.effects(`quest.do.${id}.${key}`, effectsAt(quest, place), (name, effects, more) => this.#edit(quest, name, changeEffects(quest, place, effects), more))];
    const page = this.tab === 'goals' ? [desk.text(`quest.stage.${id}.name`, 'Name', stage.title ?? '', title => this.#edit(quest, 'name of a stage', changeStage(quest, id, was => ({ ...was, title })), true), { none: stageTitle(quest, id) }),
        ui.heading(stage.goals.length ? 'What the player does' : 'Nothing to do yet'), ...stage.goals.flatMap(goal => desk.part(`quest.goal.${id}.${goal.id}`, desk.words.goal(goal), () => [...desk.goalFields(`quest.goal.${id}.${goal.id}`, goal, (name, next, more) => this.#edit(quest, name, changeGoal(quest, id, goal.id, () => next), more)), row([push(), desk.drop(`quest.goal.${id}.${goal.id}.away`, 'Take away', () => { desk.open = null; this.#edit(quest, 'goal taken away', removeGoal(quest, id, goal.id)); })])])),
        ui.studio.quiet('Press a block at the foot to add a goal.'), row([push(), desk.drop(`quest.stage.${id}.away`, 'Take the stage away', () => { const less = removeStage(quest, id); if (less) { this.chosen = null; this.#edit(quest, 'stage taken away', less); } }, quest.stages.length < 2)])]
      : this.tab === 'talk' ? this.talks.page(quest) ?? [...this.talks.list(quest, id), ui.text(stage.talks?.length ? 'It stands on top of what they have to say, as long as this stage lasts.' : 'Nobody says anything of their own in this stage yet.', { wrap: true, layout: wide })]
      : this.tab === 'happens' ? [...happens('When this stage begins', { at: 'enter', id }, 'enter'), ...stage.lines.flatMap(line => happens(`On the way to ${stageTitle(quest, line.to)}`, { at: 'way', id: line.id }, `way.${line.id}`)), ...(stage.moments ?? []).flatMap(moment => happens(`The first time they water ${desk.words.subject('crops_harvested', moment.subjectKind).toLowerCase()}`, { at: 'moment', stage: id, id: moment.id }, `moment.${moment.id}`))]
        : [...stage.lines.flatMap((line, index) => [ui.heading(stage.lines.length > 1 ? `Way ${index + 1}` : 'The way on'), ...this.#way(quest, line, stage.lines.length > 1, index > 0)]), ...(stage.lines.length > 1 ? [ui.text('The first way that fits is taken.', { wrap: true, layout: wide })] : []),
          desk.add(`quest.way.${id}.add`, 'One more way', () => ({ title: 'Where does it lead?', all: this.#cards(quest, id), pick: to => this.#join(quest, id, to) }))];
    return [ui.tabs({ id: 'quest.tabs', label: 'Parts of a stage', value: this.tab, layout: { width: 'grow', height: 'grow' }, onChange: tab => { this.settle(); this.tab = tab as QuestScreen['tab']; this.talks.spot = null; desk.open = null; this.app.refresh(); }, tabs: TABS.map(([tab, label]) => ({ id: tab, label, content: tab === this.tab ? desk.scroll(`quest.stage.${id}.${tab}`, page) : ui.flex({}) })) })];
  }
  #cards(quest: QuestContentDefinition, not?: string) { return [...quest.stages.filter(({ id }) => id !== not).map(({ id }) => ({ id, name: stageTitle(quest, id), words: 'A stage', picture: { icon: 'right' } as const })), ...quest.endings.map(({ id, outcome }) => ({ id, name: stageTitle(quest, id), words: outcome === 'success' ? 'An ending' : 'A bad ending', picture: { icon: outcome === 'success' ? 'check' : 'cross' } as const }))]; }
  #way(quest: QuestContentDefinition, line: QuestLineContent, more: boolean, raise = false): UiElement[] {
    const { desk } = this, key = `quest.way.${line.id}`, set = (name: string, make: (was: QuestLineContent) => QuestLineContent, again?: boolean) => this.#edit(quest, name, changeLine(quest, line.id, make), again), { trigger } = line, handed = trigger.kind === 'handIn';
    return [desk.pickButton(`${key}.to`, 'Leads to', stageTitle(quest, line.to), () => ({ title: 'Where does it lead?', chosen: line.to, all: this.#cards(quest), pick: to => set('way on', was => ({ ...was, to })) })),
      ...(trigger.kind === 'done' || handed || trigger.kind === 'choice' ? [row([ui.text('When', { layout: { width: uiFixed(58) } }), ui.select({ id: `${key}.when`, label: 'When', value: trigger.kind, size: 'md', disabled: !this.writable, options: [{ value: 'done', label: 'As soon as all is done' }, { value: 'handIn', label: 'When it is handed in' }, { value: 'choice', label: 'When the player says so' }], layout: wide, onChange: kind => this.#edit(quest, 'way on', changeWhen(quest, line.id, kind as 'done')) })]), ...(trigger.kind === 'choice' ? [ui.studio.quiet(desk.words.way({ ...line, conditions: [] }, quest) ?? '')] : [])] : [ui.fact({ name: 'When', value: desk.words.way({ ...line, conditions: [] }) ?? '' })]),
      ...desk.conditions(`${key}.if`, line.conditions ?? [], quest.id, (name, conditions, again) => set(name, was => ({ ...was, conditions }), again)),
      ...(more ? [row([push(), ...(raise ? [ui.button({ id: `${key}.up`, label: 'Before the one above', icon: 'up', size: 'sm', disabled: !this.writable, onPress: () => this.#edit(quest, 'order of the ways', raiseLine(quest, line.id)) })] : []), desk.drop(`${key}.away`, 'Take away', () => { if (this.chosen === line.id) this.chosen = null; this.#edit(quest, 'way taken away', removeLine(quest, line.id)); })])] : [])];
  }
  #ending(quest: QuestContentDefinition, id: string): UiElement[] {
    const { desk } = this, ending = quest.endings.find(entry => entry.id === id)!, key = `quest.ending.${id}`, pays = ending.reward ?? { bronze: 0, experience: [], items: [] }, place = { at: 'ending', id } as const;
    return [desk.scroll(key, [desk.text(`${key}.name`, 'Name', ending.title ?? '', title => this.#edit(quest, 'name of an ending', changeEnding(quest, id, was => ({ ...was, title })), true), { none: stageTitle(quest, id) }),
      row([ui.text('It is', { layout: { width: uiFixed(58) } }), ui.select({ id: `${key}.is`, label: 'It is', value: ending.outcome, size: 'md', disabled: !this.writable, options: [{ value: 'success', label: 'A good ending' }, { value: 'failure', label: 'A bad one, they may try again' }], layout: wide, onChange: outcome => this.#edit(quest, 'ending', changeEnding(quest, id, was => ({ ...was, outcome: outcome as 'success' }))) })]),
      ui.heading('What it pays'), ...desk.reward(`${key}.pays`, pays, (name, reward, more) => this.#edit(quest, name, changeEnding(quest, id, was => ({ ...was, reward })), more)), ...(pays.homesteadSizeTier === undefined ? [] : [ui.fact({ icon: 'up', name: 'A larger home, size', value: String(pays.homesteadSizeTier) })]),
      ui.heading('What else happens'), ...desk.effects(`${key}.do`, effectsAt(quest, place), (name, effects, more) => this.#edit(quest, name, changeEffects(quest, place, effects), more)),
      row([push(), desk.drop(`${key}.away`, 'Take the ending away', () => { const less = removeEnding(quest, id); if (less) { this.chosen = null; this.#edit(quest, 'ending taken away', less); } }, quest.endings.length < 2)])])];
  }

  // ---------- who asks, and the letters ----------
  #facts(session: TalkSession, quest: QuestContentDefinition): UiElement[] {
    const { desk } = this, effects = (title: string, place: { readonly at: 'start' | 'drop' }) => [ui.heading(title), ...desk.effects(`quest.do.${place.at}`, effectsAt(quest, place), (name, list, more) => this.#edit(quest, name, changeEffects(quest, place, list), more))], made = session.model.liveDefinition(quest.id) === null;
    return [desk.scroll('quest.facts', [
      row([ui.studio.picture({ label: desk.words.person(quest.giver), picture: this.#face(quest.giver), well: true, layout: { width: uiFixed(48), height: uiFixed(56) } }), ui.flex({ width: 'grow', gap: 4 }, [ui.text(desk.words.person(quest.giver), { role: 'header' }), ui.button({ id: 'quest.giver', label: 'Another person', icon: 'swap', size: 'sm', disabled: !this.writable, onPress: () => desk.pick(desk.aPerson('Who asks?', giver => this.#edit(quest, 'who asks', changeGiver(quest, giver)), quest.giver)) })])], 8),
      desk.text(`${quest.id}.title`, 'Name', quest.title, title => this.#edit(quest, 'name of the quest', changeQuest(quest, { title }), true)), ui.studio.quiet('What it says in the quest log'), desk.letter(`${quest.id}.summary`, 'What it says in the quest log', quest.summary, summary => this.#edit(quest, 'words in the log', changeQuest(quest, { summary }), true)),
      ui.heading('Only after'), ...(quest.prerequisites ?? []).map((id, index) => row([ui.studio.row({ id: `quest.after.${index}`, label: desk.words.quest(id), picture: { icon: 'lock' }, after: 'Show', onPress: () => this.show(id) }), desk.drop(`quest.after.${index}.away`, '', () => this.#edit(quest, 'only after', changeQuest(quest, { prerequisites: quest.prerequisites!.filter(entry => entry !== id) })))], 2)),
      desk.add('quest.after.add', 'Only after another quest', () => desk.aQuest('After which quest?', id => this.#edit(quest, 'only after', changeQuest(quest, { prerequisites: [...quest.prerequisites ?? [], id] })), [quest.id, ...quest.prerequisites ?? []])),
      ...desk.conditions('quest.offer', quest.offerWhen ?? [], quest.id, (name, offerWhen, more) => this.#edit(quest, name, changeQuest(quest, { offerWhen }), more)), ...effects('When they say yes', { at: 'start' }), ...effects('When they give it up', { at: 'drop' }),
      ...(made ? [row([push(), desk.drop('quest.away', 'Throw this quest away', () => this.#throwAway(session, quest))])] : [])])];
  }
  #talk(session: TalkSession, quest: QuestContentDefinition): UiElement[] {
    const { desk } = this, { registry } = desk.words, letters = questLetters({ npcs: registry.npcs, dialogues: this.#dialogues(session) }, quest.id), at = letters.find(letter => nameOf(letter) === this.#letter) ?? letters[0], gaps = this.played(quest).faults.some(({ mend }) => mend === 'talk'), page = this.talks.page(quest), own = [...(quest.offer ? [ui.heading('Before it begins'), ...this.talks.list(quest)] : []), ...quest.stages.flatMap(stage => [ui.heading(stageTitle(quest, stage.id)), ...this.talks.list(quest, stage.id)])];
    if (page) return [desk.scroll('quest.say', page)];
    const called = (letter: typeof letters[number]) => { const same = letters.filter(({ moment }) => moment === letter.moment); return same.length > 1 ? `${LETTERS[letter.moment]}, ${same.indexOf(letter) + 1} of ${same.length}` : LETTERS[letter.moment]; };
    const set = (name: string, dialogue: DialogueContentDefinition) => desk.edit(name, dialogue, true, at?.dialogue), mend = ui.button({ id: 'quest.talk.write', label: 'Write the letters', icon: 'plus', tone: 'primary', size: 'md', disabled: !this.writable, layout: wide, onPress: () => this.#writeTalk(session, quest) });
    if (!at) return [desk.scroll('quest.talk', [...(quest.offer ? [] : [ui.text(`${desk.words.person(quest.giver)} does not speak of this quest yet, so nobody can take it.`, { wrap: true, layout: wide })]), ...(gaps ? [mend] : []), ...own])];
    return [desk.scroll('quest.talk', [...letters.map(letter => ui.studio.row({ id: `quest.letter.${nameOf(letter)}`, label: called(letter), words: `${letter.npc.displayName}: ${letter.node.body}`, picture: this.#face(letter.npc.id), chosen: letter === at, onPress: () => { this.#letter = nameOf(letter); this.app.refresh(); } })), ...(gaps ? [mend] : []),
      ui.heading(called(at)), desk.letter(`${at.dialogue.id}.${at.node.id}`, `What ${at.npc.displayName} says`, at.node.body, body => set('letter', changeLetter(at.dialogue, at.node.id, body)), 6),
      ...(at.from.length ? [ui.studio.quiet('The player gets here by saying')] : []), ...at.from.map(({ node, choice, label }, index) => ui.input({ id: `quest.answer.${index}`, label: 'What the player says', readOnly: !this.writable, editor: desk.editor(`${at.dialogue.id}.${node}.${choice}`, label, next => { if (next.trim() !== '' && next.trim() !== label) set('answer', changeAnswer(at.dialogue, node, choice, next.trim())); }, 80), layout: wide })), ...own])];
  }
  #dialogues(session: TalkSession): ContentRegistry['dialogues'] { return new Map([...session.definitions].filter((entry): entry is [DialogueContentDefinition['id'], DialogueContentDefinition] => entry[1].kind === 'dialogue')); }
  #writeTalk(session: TalkSession, quest: QuestContentDefinition): void { const gaps = talkGaps({ npcs: this.desk.words.registry.npcs, dialogues: this.#dialogues(session) }, quest); if (this.#edit(quest, 'letters', writeOwnTalk(quest, { offer: gaps.includes('accept'), handIn: gaps.includes('turn_in') }))) this.#go('talk'); }

  // ---------- try it, and check it ----------
  #walking(quest: QuestContentDefinition): QuestWalk { if (this.#walk?.quest !== quest) this.#walk = { quest, walk: new QuestWalk(quest, this.session!.definitions, this.desk.words) }; return this.#walk.walk; }
  #try(quest: QuestContentDefinition): UiElement[] {
    const walk = this.#walking(quest), goals = walk.goals(), acts = walk.acts(), last = walk.told.slice(-5);
    return [ui.scrollArea({ width: 'grow', height: 'grow', gap: 4 }, [ui.heading(walk.over ? `Over: ${stageTitle(quest, walk.here)}` : stageTitle(quest, walk.here)), ...goals.map(({ label, done, now }) => ui.fact({ icon: done ? 'check' : 'dot', name: label, value: done ? 'Done' : now, tone: done ? 'good' : 'text' })),
      ...(acts.length ? [ui.heading('You can')] : []), ...acts.map(({ id, label, words, kind }) => ui.studio.row({ id: `quest.act.${id}`, label, words, picture: { icon: kind === 'handIn' ? 'check' : kind === 'choice' ? 'swap' : kind === 'say' ? 'info' : kind === 'condition' ? 'lock' : 'play' }, onPress: () => { walk.act(id); this.app.refresh(); } })),
      ui.heading('So far'), ...last.map(words => ui.text(words, { wrap: true, layout: wide }))]), ui.button({ id: 'quest.try.again', label: 'From the start', icon: 'turn', size: 'md', layout: wide, onPress: () => { this.#walk = null; this.app.refresh(); } })];
  }
  #check(session: TalkSession, quest: QuestContentDefinition, { faults, roads, complete, endings }: QuestPlayedThrough): UiElement[] {
    const { studio } = ui, same = (lines: readonly string[]) => this.road !== null && this.road.size === new Set(lines).size && lines.every(id => this.road!.has(id)), good = faults.length === 0;
    return [studio.note({ id: 'quest.check.says', state: good ? 'ready' : 'needs', width: Math.max(200, Math.min(310, Math.max(250, Math.round((this.app.root.viewport.width - UI_STUDIO_JOBS) * .36))) - 54), title: good ? 'Everything is in order' : `${count(faults.length, 'thing')} to mend`, words: `${complete ? 'Every road was walked' : 'The first roads were walked'}: ${count(roads.length, 'road')}, ${count(endings, 'ending')}.` }),
      this.desk.scroll('quest.check', [...(roads.length ? [ui.heading('Roads')] : []), ...roads.slice(0, 40).map((road, index) => studio.row({ id: `quest.road.${index}`, label: road.name, words: road.pays ? `${road.ends}: ${road.pays}` : road.ends, picture: { icon: road.good ? 'check' : 'warn' }, chosen: same(road.lines), after: 'Show', onPress: () => { this.road = same(road.lines) ? null : new Set([ASKED, ...road.lines]); this.app.refresh(); } })), ...(roads.length > 40 ? [studio.quiet(`and ${roads.length - 40} more`)] : []),
        ...(good ? [] : [ui.heading('To mend')]), ...faults.flatMap((fault, index) => [studio.row({ id: `quest.fault.${index}`, label: fault.title, words: fault.words, lines: linesOf(fault.words), picture: { icon: fault.stops ? 'warn' : 'info' }, ...(fault.at === undefined ? {} : { after: 'Show', onPress: () => { if (fault.talk === undefined) { this.open(fault.line ?? fault.at!, fault.line ? 'ways' : 'goals'); return; } this.#go('talk'); this.talks.go({ talk: fault.talk }); } }) }), ...(fault.mend === 'talk' && faults.findIndex(({ mend }) => mend === 'talk') === index ? [ui.button({ id: 'quest.mend.talk', label: 'Write the letters', icon: 'plus', tone: 'primary', size: 'md', disabled: !this.writable, layout: wide, onPress: () => this.#writeTalk(session, quest) })] : [])]), ...this.#readByAll(quest)]),
      ui.button({ id: 'quest.check.try', label: 'Walk it yourself', icon: 'play', size: 'md', layout: wide, onPress: () => this.#go('try') })];
  }

  /** The letters of a quest are kept back; what is not is shown to the person who writes it. */
  #readByAll(quest: QuestContentDefinition): UiElement[] {
    const open = questReadByAll(quest); if (open.length === 0) return [];
    return [ui.heading('Everybody can read this'), ui.text('The letters are kept back. These words are not, nor are the inner names. Is a secret in one of them?', { wrap: true, layout: wide }),
      ...open.map(({ what, text }, index) => {
        const label = { title: 'The title', summary: 'The summary', goal: 'A goal', reward: 'A reward to choose' }[what], row = ui.studio.row({ id: `quest.open.${index}`, label, words: text, lines: linesOf(text), picture: { icon: 'info' } });
        row.label = `${label}: ${text}`; return row; // A row draws its words, and only its label is read aloud.
      })];
  }

  // ---------- making ----------
  #newStage(quest: QuestContentDefinition, after?: string): void { const { quest: made, id } = insertStage(quest, after ?? (quest.stages.some(stage => stage.id === this.chosen) ? this.chosen! : quest.stages.at(-1)!.id)); if (this.#edit(quest, 'new stage', made)) this.open(id, 'goals'); }
  /** A line was pulled. A second way out of a stage has to ask for something, so it asks what. */
  #join(quest: QuestContentDefinition, from: string, to: string | null): void {
    const { desk } = this, stage = quest.stages.find(({ id }) => id === from); if (to === null) { this.#newStage(quest, from); return; }
    if (to === ASKED || from !== ASKED && !stage) return; const there = stage?.lines.find(line => line.to === to); if (there) { this.open(there.id); return; }
    if (!stage || stage.lines.length === 0) { const made = joinStages(quest, from, to, { bronzeAtLeast: 1 }); if (made) { this.#edit(quest, 'joined', made.quest); this.open(made.line === ASKED ? null : made.line); } else { this.session!.error = 'A quest begins with a stage. Pull the line to one.'; this.app.refresh(); } return; }
    this.chosen = from; this.job = 'board'; const asks = desk.aCondition('When do they go this way?', quest.id, part => { const made = joinStages(quest, from, to, part); if (made) { this.#edit(quest, 'one more way', made.quest); this.open(made.line); } });
    desk.pick({ ...asks, all: [...(stage.lines.some(({ trigger }) => trigger.kind === 'handIn') ? [] : [{ id: 'word', name: 'When the player says so', words: 'Somebody asks, and the answer decides', picture: { icon: 'info' } as const }]), { id: 'instead', name: `Always, not to ${stageTitle(quest, stage.lines.at(-1)!.to)}`, words: 'Turns the way that is there', picture: { icon: 'swap' } }, ...asks.all], pick: what => { if (what === 'word') { const made = joinByWord(quest, from, to); if (made && this.#edit(quest, 'one more way', made.quest)) { this.open(from, 'talk'); if (made.talk) this.talks.go({ talk: made.talk }); } } else if (what === 'instead') { const last = stage.lines.at(-1)!; this.#edit(quest, 'way on', changeLine(quest, last.id, was => ({ ...was, to }))); this.open(last.id); } else asks.pick(what); } });
  }
  #block(quest: QuestContentDefinition, block: QuestBlock): void {
    const at = quest.stages.find(({ id }) => id === this.chosen)?.id ?? quest.start; this.job = 'board'; this.chosen = at; this.tab = 'goals';
    block.make(this.desk, goal => { const { quest: made, id } = addGoal(quest, at, goal); if (this.#edit(quest, 'new goal', made)) { this.chosen = at; this.desk.open = `quest.goal.${at}.${id}`; } });
  }
  #all(): void { const { desk } = this; this.panel = null; this.making = false; desk.pick({ title: 'All quests', chosen: this.questId, all: this.quests().map(quest => { const wrong = this.played(quest).faults.length; return { id: quest.id, name: quest.title, words: `${desk.words.person(quest.giver)} asks. ${wrong ? `${count(wrong, 'thing')} to mend` : count(quest.stages.length, 'stage')}`, picture: this.#face(quest.giver) }; }), pick: id => this.show(id) }); }
  #newQuest(session: TalkSession, like: QuestContentDefinition): UiElement[] {
    const { desk } = this, name = this.#name.snapshot().value.trim(), slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/gu, '_').replace(/^[^a-z]+|_+$/gu, '').slice(0, 40), taken = session.definitions; let id = `quest:${slug}` as QuestContentDefinition['id']; for (let more = 2; taken.has(id); more++) id = `quest:${slug}_${more}`;
    const make = () => { if (slug === '') return; const quest = newQuest(id, name, like.giver, desk.words.person(like.giver)); if (this.#edit(null, 'new quest', quest)) this.show(id, 'facts'); };
    return [ui.text('What is it called?'), ui.input({ id: 'quest.new.name', label: 'Name', placeholder: 'A Loaf for the Miller', editor: this.#name, onSubmit: make, layout: wide }), ui.studio.quiet(slug ? `The game calls it ${slug}. That stays for good.` : 'The name can be changed later.', { layout: wide }),
      ui.button({ id: 'quest.new.make', label: `Begin with ${desk.words.person(like.giver)}`, icon: 'check', tone: 'success', size: 'lg', disabled: slug === '', layout: wide, onPress: make }), ui.text('It begins with one stage and one ending. Then the board says what is still missing.', { wrap: true, layout: wide })];
  }
  /** Only a quest that is not live yet: players may be in the others. */
  #throwAway(session: TalkSession, quest: QuestContentDefinition): void {
    const own = quest.id, values = [...session.definitions.values()].flatMap((entry): SupportedContentDefinition[] => {
      if (entry.kind === 'npc' && entry.questGiver.includes(own)) return [{ ...entry, questGiver: entry.questGiver.filter(id => id !== own) }];
      if (entry.kind === 'dialogue' && entry.nodes.some(({ choices }) => choices.some(choice => choice.quest?.quest === own))) return [removeTalk(entry, own)]; return [];
    });
    if (session.change('quest thrown away', values, { removed: [own] })) this.show(this.quests()[0]?.id ?? '');
  }

  // ---------- around it ----------
  #shelf(quest: QuestContentDefinition, room: number): UiElement {
    const { studio } = ui, fit = Math.max(3, Math.min(QUEST_BLOCKS.length, Math.floor((room - 100) / 52) - 2)), shown = QUEST_BLOCKS.slice(0, fit), picture = ({ art, icon }: QuestBlock): UiStudioPictureSource => art.startsWith('item:') ? this.app.registry!.items.has(art as `item:${string}`) ? this.app.pictures.item(art) : { icon } : () => this.app.pictures.frame(art), size = { width: uiFixed(50) };
    return studio.band({ id: 'quest.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) }, children: [
      ui.flex({ width: uiFixed(80), gap: 4, shrink: 0 }, [studio.word({ id: 'quest.shelf.all', label: count(this.quests().length, 'quest'), bold: true, after: 'v', layout: wide, onPress: () => this.#all() }), studio.word({ id: 'quest.new', label: 'New quest', picture: { icon: 'plus' }, disabled: !this.writable, layout: wide, onPress: () => { this.#name.setValue(''); this.desk.picking = null; this.panel = null; this.making = true; this.app.refresh(); } })]), studio.gap(),
      ...shown.map(block => studio.choice({ id: `quest.block.${block.id}`, label: block.name, picture: picture(block), fit: 'contain', disabled: !this.writable, layout: size, onPress: () => this.#block(quest, block) })),
      ...(fit < QUEST_BLOCKS.length ? [studio.choice({ id: 'quest.block.more', label: 'More', picture: { icon: 'list' }, disabled: !this.writable, layout: size, onPress: () => this.desk.pick({ title: 'What does the player do?', all: QUEST_BLOCKS.map(block => ({ id: block.id, name: block.name, words: block.words, picture: picture(block) })), pick: id => this.#block(quest, QUEST_BLOCKS.find(block => block.id === id)!) }) })] : []),
      studio.choice({ id: 'quest.block.ending', label: 'Ending', picture: { icon: 'check' }, disabled: !this.writable, layout: size, onPress: () => { const { quest: made, id } = addEnding(quest, 'Another ending', 'success'); if (this.#edit(quest, 'new ending', made)) this.open(id); } })] });
  }
  #floats(session: TalkSession, free: number): UiElement[] {
    const floats: UiElement[] = [], beside = { position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } } as const;
    if (this.panel === 'publish' && !this.desk.picking && !this.making) floats.push(ui.flex(beside, [contentPublishWindow(this, session)])); if (this.panel === 'before' && !this.desk.picking && !this.making) floats.push(ui.flex(beside, [contentBeforeWindow(this, session)]));
    const news = session.error ? { state: 'needs' as const, title: 'That cannot be', words: session.error.replace(/^\$[^:]*: /u, 'The game cannot read that: ') } : this.news; if (news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((free - 260) / 2))), bottom: uiFixed(24) } }, [contentNews(this, news)])); return floats;
  }
}
