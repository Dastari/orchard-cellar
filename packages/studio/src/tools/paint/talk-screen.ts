import { gameCanOpen } from './embedded-tools.js';
import { parseContentDefinition, type DialogueContentDefinition, type DialogueNodeContentDefinition, type NpcContentDefinition, type QuestContentDefinition, type SupportedContentDefinition } from '@orchard/sim';
import { studioShelfRun, uiStudioLook, CanvasTextEditor, ui, uiFixed, UI_STUDIO_JOBS, UI_STUDIO_SHELF, UI_STUDIO_TOP, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import { studioLiveContentSnapshot } from '../../shell/live-content-readiness.js';
import { itemsHeadFromConnection, itemsHistoryFromConnection } from '../items/connection.js';
import type { DefinitionDiff } from '../items/contracts.js';
import { studioPeopleModel } from '../items/live-model.js';
import type { StudioFrameApp } from './app.js';
import { changeSubject, contentBeforeWindow, ContentGoLive, contentPublishWindow, contentNews, type ContentPage } from './content-publish.js';
import { definitionName, plainName, without } from './content-session.js';
import { DraftFields } from './draft-fields.js';
import { answersNow, answerWith, leadsTo, letterName, letterOf, movedAnswer, newAnswer, newLetter, questAnswer, questInTalk, talkFaults, TalkSession, talkTree, tryTalk, withAnswer, withLetter, withoutAnswer, withoutLetter, withQuest, withShopLetter, type TalkQuestState, type TalkTry } from './talk-session.js';

const JOBS = [['talk', 'Talk', 'list'], ['letters', 'All letters', 'box'], ['shop', 'Shop', 'bag'], ['quests', 'Quests', 'info'], ['try', 'Try it', 'play'], ['check', 'Check', 'check']] as const;
type TalkJob = typeof JOBS[number][0];
const STATES: readonly { readonly value: TalkQuestState; readonly label: string; readonly now: string }[] = [{ value: 'available', label: 'Before it begins', now: 'Not begun' }, { value: 'active', label: 'While it runs', now: 'It runs' }, { value: 'complete', label: 'When all is done', now: 'All is done' }, { value: 'turned_in', label: 'After it is over', now: 'It is over' }];
const TONES = [{ value: 'normal', label: 'Plain' }, { value: 'accept', label: 'Green, for a yes' }, { value: 'decline', label: 'Red, for a no' }] as const;
const wide = { width: 'grow' } as const, LETTER = 600, ANSWER = 120, SHELF_CHOICE = 58;
const row = (children: UiElement[], gap: 2 | 4 | 8 = 4): UiElement => ui.flex({ direction: 'row', gap, width: 'grow', align: 'center', shrink: 0 }, children);
const said = (name: string, field: UiElement): UiElement => row([ui.text(name, { layout: { width: uiFixed(64) } }), field]);
type Talk = DialogueContentDefinition; type Letter = DialogueNodeContentDefinition;

/** What a person says and what one can answer: the letter on the left, where each answer leads beside it. */
export class TalkScreen implements ContentPage {
  readonly name = 'talk'; readonly about = 'the talks';
  job: TalkJob = 'talk'; personId = 'npc:farmer_bob'; panel: 'publish' | 'before' | null = null; news: ContentPage['news'] = null;
  readonly goLive: ContentGoLive; readonly note: CanvasTextEditor;
  #letter: string | null = null; #answer: string | null = null; #choosing: 'letter' | 'person' | null = null; #way: string[] = []; #session: TalkSession | null = null; #try: TalkTry | null = null; #search: CanvasTextEditor; readonly #fields = new DraftFields();
  constructor(readonly app: StudioFrameApp) { this.goLive = new ContentGoLive(this); this.note = new CanvasTextEditor({ maxLength: 120 }); this.#search = this.#empty(); }
  #empty(): CanvasTextEditor { return new CanvasTextEditor({ maxLength: 40, onChange: () => this.app.refresh() }); }

  /** The draft, as soon as the content of the world has been read and checked. People and what they say are one draft. */
  get session(): TalkSession | null {
    const { controller } = this.app, live = controller.liveAdapter(); if (live === null || studioLiveContentSnapshot(live).mode !== 'ready') return null;
    const { role } = controller.session.snapshot(), access = ['/author/dialogue', '/author/npcs', '/author/quests'].map(path => controller.tools.resolve(path, role)?.access ?? 'hidden'), model = studioPeopleModel(controller, access.includes('write') ? 'write' : access.includes('read_only') ? 'read_only' : 'hidden');
    if (this.#session?.model !== model) this.#session = new TalkSession(model, () => { this.news = null; this.app.refresh(); });
    return this.#session;
  }
  /** Words need the right for stories; where a person has their shop needs the right for people. */
  #may(path: string): boolean { const { controller } = this.app; return this.session?.model.snapshot().access === 'write' && controller.tools.resolve(path, controller.session.snapshot().role)?.access === 'write'; }
  get writable(): boolean { return this.#may('/author/dialogue'); }
  live(): void { const { session } = this, view = this.app.controller.liveAdapter()?.view(); if (!session || !view) return; const head = itemsHeadFromConnection(view); if (head) session.model.receiveHead(head); session.model.receiveHistory(itemsHistoryFromConnection(view)); this.goLive.arrived(); session.follow(); }

  show(id: string, job?: TalkJob): void { if (id !== this.personId) this.#leave(); this.personId = id; if (job) this.job = job; this.#choosing = null; this.app.refresh(); }
  /** The person who says this talk. */
  showTalk(id: string): void { const says = this.session?.people().find(({ dialogue }) => dialogue === id); if (says) this.show(says.id, 'talk'); }
  opens(diff: DefinitionDiff): (() => void) | null { const { id, kind } = changeSubject(this.session!, diff); return kind === 'person' && this.session!.person(id) ? () => this.show(id, 'talk') : null; }
  toggle(panel: 'publish' | 'before'): void { this.settle(); this.panel = this.panel === panel ? null : panel; this.goLive.sure = false; this.app.refresh(); }
  #leave(): void { this.#letter = null; this.#answer = null; this.#way = []; this.#try = null; this.#choosing = null; }
  #open(job: TalkJob): void { this.job = job; this.#answer = null; this.#choosing = null; this.#try = null; this.app.refresh(); }
  #go(letter: string): void { if (this.#letter && this.#letter !== letter) this.#way.push(this.#letter); this.#letter = letter; this.#answer = null; this.#choosing = null; this.app.refresh(); }
  #back(): void { this.#letter = this.#way.pop() ?? null; this.#answer = null; this.#choosing = null; this.app.refresh(); }
  key(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase(), { session } = this; if (!session) return false;
    if (event.ctrlKey || event.metaKey) { if (key === 'z') { this.settle(); if (event.shiftKey) session.redo(); else session.undo(); return true; } if (key === 'y') { session.redo(); return true; } return false; }
    if (event.key === 'Escape') { if (this.#choosing) this.#choosing = null; else if (this.#answer) this.#answer = null; else this.panel = null; this.app.refresh(); return true; }
    if (/^[1-6]$/u.test(key)) { this.#open(JOBS[Number(key) - 1]![0]); return true; } return false;
  }
  /** What is typed goes into the draft a moment later, when other things may have changed in it. */
  #now(talk: Talk): Talk { return this.session?.talk(talk.id) ?? talk; }
  settle(): void { this.#fields.settle(); }
  /** A changed talk can leave a quest that nobody can take. */
  unready() { return this.app.quests.unready(); }
  /** Changes that the game would not read are not taken, and say why. */
  #change(name: string, values: readonly SupportedContentDefinition[], more = false): boolean {
    const session = this.session!; try { return session.change(name, values.map(value => parseContentDefinition(value.kind, value)), { more }); } catch (error: unknown) { session.error = error instanceof Error ? error.message : String(error); this.app.refresh(); return false; }
  }

  page(): UiElement {
    const { app, session } = this, { studio } = ui, { width, height } = app.root.viewport, people = session?.people() ?? [], person = people.find(({ id }) => id === this.personId) ?? people[0], talk = session?.talk(person?.dialogue);
    if (!session || !person || !talk) return ui.flex({ width: 'grow', height: 'grow', align: 'center', justify: 'center' }, [ui.text('The people are on their way.')]);
    this.personId = person.id; const letter = letterOf(talk, this.#letter) ?? letterOf(talk, talk.initialNodeId) ?? talk.nodes[0]!; this.#letter = letter.id; if (!letter.choices.some(({ id }) => id === this.#answer)) this.#answer = null;
    const room = width - UI_STUDIO_JOBS, deep = height - UI_STUDIO_TOP - UI_STUDIO_SHELF, all = Math.min(room - 16, 780), trying = this.job === 'try', left = trying ? Math.min(260, all - 378) : Math.round(all * .48), right = all - left - 8, body = Math.min(deep - 64, 380), quests = session.questsOf(person, talk), faults = this.#faults(session, person, talk, quests);
    if (uiStudioLook() !== 'now') return this.#newPage(session, people, person, talk, letter, quests, faults, room, deep);
    const face: UiStudioPictureSource = () => app.pictures.somebody(person), page = this.#page(session, person, talk, letter, quests, faults);
    const windows = trying ? this.#trying(person, talk, quests, face, left - 50, body) : [this.#letterWindow(person, talk, letter, face, left - 50, body),
      ui.studio.pane({ id: 'talk.page', title: page.title, frame: this.job === 'talk' || page.close ? 'letter' : this.job === 'shop' ? 'crate' : 'window', ...(page.close ? { onClose: page.close } : {}), layout: { width: uiFixed(right - 50), height: uiFixed(body), gap: 4 }, children: page.children })];
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'talk.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 2, right: 6, top: 4, bottom: 4 }, gap: 2 }, children: JOBS.map(([id, name, icon]) => studio.job({ id: `talk.job.${id}`, label: name, picture: id === 'talk' ? face : { icon }, chosen: this.job === id, ...(id === 'check' && faults.length > 0 ? { mark: { text: String(faults.length), tone: 'needs' as const } } : {}), onPress: () => this.#open(id) })) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [app.backdrop({ tileX: person.home.tileX, tileY: person.home.tileY }, .55), ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8 }, windows), ...this.#floats(session, room)]), this.#shelf(people, person, room)]),
    ]);
  }
  /** The trial of the new look. A: the window of the game in the middle, written in as it stands, with all letters on the left
   * where there is room and what belongs to the open answer on the right. B: a book, what they say left and the answers right. */
  #newPage(session: TalkSession, people: readonly NpcContentDefinition[], person: NpcContentDefinition, talk: Talk, letter: Letter, quests: readonly QuestContentDefinition[], faults: readonly { readonly letter: string | null; readonly words: string }[], room: number, deep: number): UiElement {
    const { app } = this, { studio } = ui, glass = uiStudioLook() === 'glass', face: UiStudioPictureSource = () => app.pictures.somebody(person), page = this.#page(session, person, talk, letter, quests, faults), tall = Math.min(deep - 12, 430);
    const wide = room >= 860, jobs = JOBS.filter(([id]) => !(glass && wide && id === 'letters')), job = glass && wide && this.job === 'letters' ? 'talk' : this.job;
    const windows = glass ? this.#sheet(person, talk, letter, face, quests, page, room, tall, wide) : [job === 'try' ? ui.flex({ direction: 'row', gap: 8, align: 'center' }, this.#trying(person, talk, quests, face, 230, tall - 60)) : studio.book({ id: 'talk.book', width: Math.min(room - 12, 800), height: tall, left: { title: person.displayName, children: this.#letterParts(person, talk, letter, face, tall - 60) }, right: { title: page.title, children: page.children, ...(page.close ? { onClose: page.close } : {}) } })];
    return ui.flex({ direction: 'row', width: 'grow', height: 'grow' }, [
      studio.band({ id: 'talk.jobs', edge: 'left', layout: { width: uiFixed(UI_STUDIO_JOBS), height: 'grow', padding: { left: 4, right: 6, top: 6, bottom: 4 }, gap: 2 }, children: jobs.map(([id, name, icon]) => studio.job({ id: `talk.job.${id}`, label: name, picture: id === 'talk' ? face : { icon }, chosen: job === id, ...(id === 'check' && faults.length > 0 ? { mark: { text: String(faults.length), tone: 'needs' as const } } : {}), onPress: () => this.#open(id) })) }),
      ui.flex({ width: 'grow', height: 'grow' }, [ui.stack({ width: 'grow', height: 'grow' }, [app.backdrop({ tileX: person.home.tileX, tileY: person.home.tileY }, .55), ui.flex({ direction: 'row', width: 'grow', height: 'grow', align: 'center', justify: 'center', gap: 8 }, windows), ...this.#floats(session, room)]), this.#shelf(people, person, room)]),
    ]);
  }
  #sheet(person: NpcContentDefinition, talk: Talk, letter: Letter, face: UiStudioPictureSource, quests: readonly QuestContentDefinition[], page: { readonly title: string; readonly children: UiElement[]; readonly close?: () => void }, room: number, tall: number, wideRoom: boolean): UiElement[] {
    const { studio } = ui, { pictures } = this.app, tree = wideRoom ? Math.min(260, Math.round(room * .22)) : 0, side = Math.round(Math.min(340, wideRoom ? room * .3 : room * .44)), sheet = Math.min(456, room - tree - side - (wideRoom ? 32 : 20)), locked = !this.writable, trying = this.job === 'try';
    const panel = (id: string, title: string, width: number, children: UiElement[], close?: () => void) => studio.pane({ id, title, frame: 'glass', ...(close ? { onClose: close } : {}), layout: { width: uiFixed(width - 16), height: uiFixed(tall - 32), gap: 4 }, children });
    const letters = wideRoom ? [panel('talk.tree', `All letters, ${talk.nodes.length}`, tree, [ui.scrollArea({ width: 'grow', height: 'grow' }, talkTree(talk).map(({ letter: entry, deep }, index) => ui.flex({ direction: 'row', width: 'grow', shrink: 0 }, [ui.flex({ width: uiFixed(Math.min(5, deep ?? 0) * 8), shrink: 0 }), studio.row({ id: `talk.letters.${index}`, label: entry.body, picture: { icon: deep === null ? 'warn' : entry.mode === 'shop' ? 'bag' : 'list' }, chosen: entry.id === letter.id, onPress: () => this.#go(entry.id) })])))])] : [];
    if (trying) {
      const now = this.#try && (this.#try.letter === null || letterOf(talk, this.#try.letter)) ? this.#try : tryTalk(talk, this.#try?.quests), shown = letterOf(talk, now.letter), to = (next: TalkTry) => { this.#try = next; this.app.refresh(); }; this.#try = now; const again = () => to(tryTalk(talk, now.quests)), size = { width: sheet - 32, height: tall - 40 };
      return [...letters, shown ? studio.talk({ face, size, onClose: () => to({ ...now, letter: null }), onChoose: id => to(answerWith(talk, now, id)), model: { id: shown.id, speaker: shown.speaker, body: shown.body, choices: answersNow(talk, now).map(({ id, label, tone, questMarker }) => ({ id, label, ...(tone && tone !== 'normal' ? { tone: tone === 'accept' ? 'success' as const : 'danger' as const } : {}), ...(questMarker ? { marker: pictures.asset(`icon_cf_quest_${questMarker}`)! } : {}) })) } })
        : ui.window({ id: 'talk.over', title: person.displayName, frame: 'letter', layout: { width: uiFixed(size.width), height: uiFixed(size.height), gap: 6 }, children: [ui.text('The talk is over.'), ui.button({ id: 'talk.over.again', label: 'Talk again', icon: 'turn', size: 'md', layout: wide, onPress: again })] }),
      panel('talk.as', 'Try it', side, [this.#scroll([ui.fact({ name: 'Letters heard', value: `${now.heard.length} of ${talk.nodes.length}` }), ...(shown?.mode === 'shop' ? [ui.fact({ icon: 'bag', name: 'The shop opens', value: 'Now', tone: 'good' })] : []), ...(quests.length === 0 ? [] : [ui.heading('As if')]),
        ...quests.flatMap(quest => [ui.text(quest.title, { wrap: true, layout: wide }), ui.select({ id: `talk.as.${quest.id}`, label: quest.title, value: now.quests[quest.id] ?? 'available', options: STATES.map(({ value, now: label }) => ({ value, label })), layout: wide, onChange: value => to({ ...now, letter: now.letter ?? talk.initialNodeId, quests: { ...now.quests, [quest.id]: value as TalkQuestState } }) })])]),
        row([ui.button({ id: 'talk.again', label: 'From the start', icon: 'turn', size: 'md', layout: wide, onPress: again }), ...(shown ? [ui.button({ id: 'talk.change', label: 'Change this', icon: 'wrench', size: 'md', layout: wide, onPress: () => { this.job = 'talk'; this.#try = null; this.#go(shown.id); } })] : [])])])];
    }
    const words = this.#words(talk, letter), first = letter.id === talk.initialNodeId, lead = leadsTo(talk, letter.id);
    const mark = (choice: Letter['choices'][number]) => choice.questMarker ? pictures.asset(`icon_cf_quest_${choice.questMarker}`) : undefined;
    const facts = [ui.text(first ? 'Every talk begins with this letter.' : lead === 0 ? 'No answer leads here yet.' : lead === 1 ? 'One answer leads here.' : `${lead} answers lead here.`, { wrap: true, layout: wide }), said('Speaker', ui.input({ id: 'talk.speaker', label: 'Who speaks', editor: this.#speaker(talk, letter), readOnly: locked, size: 'sm', layout: wide })),
      ...(talk.shop === undefined ? [] : [ui.checkbox({ id: 'talk.opens', label: 'The shop opens here', value: letter.mode === 'shop', disabled: locked, onChange: () => { this.#change('where the shop opens', [withShopLetter(talk, letter.id, letter.mode !== 'shop')]); } })]),
      ui.heading('Its answers', { right: String(letter.choices.length) }), this.#scroll(letter.choices.map((choice, index) => { const next = letterOf(talk, choice.nextNodeId); return studio.row({ id: `talk.leads.${index}`, label: `${index + 1}. ${choice.label}`, words: next ? next.body : choice.nextNodeId === null ? 'The talk ends here.' : 'It leads nowhere.', picture: { icon: next ? 'right' : 'stop' }, ...(next ? { after: 'Go', onPress: () => this.#go(next.id) } : {}) }); })),
      row([ui.button({ id: 'talk.back', label: 'Back', icon: 'left', size: 'sm', disabled: this.#way.length === 0, onPress: () => this.#back() }), ui.button({ id: 'talk.first', label: 'To the start', icon: 'turn', size: 'sm', disabled: first, onPress: () => { this.#leave(); this.app.refresh(); } }), ui.flex({ width: 'grow' }), ...(first || locked ? [] : [ui.button({ id: 'talk.away', label: 'Take away', icon: 'cross', size: 'sm', onPress: () => { if (this.#change(`letter "${letterName(letter)}"`, [withoutLetter(talk, letter.id)])) { this.#way = this.#way.filter(id => id !== letter.id); this.#back(); } } })])])];
    const at = letter.choices.findIndex(({ id }) => id === this.#answer), plain = (this.job === 'talk' || this.job === 'letters' && wideRoom) && !page.close;
    return [...letters, studio.talkSheet({ id: 'talk.sheet', speaker: letter.speaker, face, width: sheet - 32, height: tall - 40, words: ui.textArea({ id: 'talk.body', label: 'What they say', editor: words, readOnly: locked, rows: 5, layout: { width: 'grow', height: uiFixed(tall > 300 ? 72 : 55), padding: 0 } }).setProps({ quietField: true }, false),
      answers: letter.choices.map((choice, index) => { const sign = mark(choice); return { id: choice.id, label: choice.label || 'No words yet', ...(choice.tone === 'accept' ? { tone: 'success' as const } : choice.tone === 'decline' ? { tone: 'danger' as const } : {}), ...(sign ? { mark: sign } : {}), chosen: index === at, onPress: () => { this.job = 'talk'; this.#choosing = null; this.#answer = choice.id; this.app.refresh(); } }; }),
      more: ui.button({ id: 'talk.answer', label: 'One more answer', icon: 'plus', size: 'sm', tone: 'primary', disabled: locked, onPress: () => { const made = newAnswer(talk, letter.id, 'Tell me more.'); if (this.#change('new answer', [made.talk])) { this.job = 'talk'; this.#answer = made.id; this.app.refresh(); } } }) }),
    plain ? panel('talk.page', first ? 'The first letter' : 'This letter', side, facts) : panel('talk.page', page.title === 'Answer' ? `Answer ${at + 1}` : page.title, side, page.children, page.close)];
  }
  #words(talk: Talk, letter: Letter) { return this.#fields.field(`${talk.id}.${letter.id}.words`, letter.body, value => { const now = this.#now(talk), old = letterOf(now, letter.id); if (old && value.trim() !== '' && value !== old.body) this.#change('words', [withLetter(now, letter.id, { body: value })], true); }, { most: LETTER, lines: true }); }
  #speaker(talk: Talk, letter: Letter) { return this.#fields.field(`${talk.id}.${letter.id}.speaker`, letter.speaker, value => { const now = this.#now(talk), old = letterOf(now, letter.id), next = value.trim(); if (old && next !== '' && next !== old.speaker) this.#change('who speaks', [withLetter(now, letter.id, { speaker: next })], true); }); }
  #scroll(children: UiElement[]): UiElement { return ui.scrollArea({ width: 'grow', height: 'grow', gap: 4 }, children); }
  #face(person: NpcContentDefinition): UiStudioPictureSource { return () => this.app.pictures.somebody(person); }

  // ---------- the letter ----------
  #letterWindow(person: NpcContentDefinition, talk: Talk, letter: Letter, face: UiStudioPictureSource, width: number, body: number): UiElement { return ui.studio.pane({ id: 'talk.letter', title: person.displayName, frame: 'letter', layout: { width: uiFixed(width), height: uiFixed(body), gap: 4 }, children: this.#letterParts(person, talk, letter, face, body) }); }
  #letterParts(person: NpcContentDefinition, talk: Talk, letter: Letter, face: UiStudioPictureSource, body: number): UiElement[] {
    const locked = !this.writable, first = letter.id === talk.initialNodeId, small = body < 260;
    const words = this.#words(talk, letter), speaker = this.#speaker(talk, letter);
    const lead = leadsTo(talk, letter.id);
    return [
      ui.flex({ direction: 'row', gap: 8, width: 'grow', shrink: 0 }, [ui.studio.picture({ label: person.displayName, picture: face, well: true, layout: { width: uiFixed(small ? 52 : 68), height: uiFixed(small ? 60 : 84) } }), ui.flex({ width: 'grow', gap: small ? 2 : 4 }, [
        ui.heading(first ? 'What they say first' : 'What they say here'), ui.text(first ? 'Every talk begins here.' : lead === 0 ? 'No answer leads here yet.' : lead === 1 ? 'One answer leads here.' : `${lead} answers lead here.`, { wrap: true, layout: wide }),
        ...(talk.shop === undefined ? [] : [ui.checkbox({ id: 'talk.opens', label: 'The shop opens here', value: letter.mode === 'shop', disabled: locked, onChange: () => { this.#change('where the shop opens', [withShopLetter(talk, letter.id, letter.mode !== 'shop')]); } })])])]),
      ui.textArea({ id: 'talk.body', label: 'What they say', editor: words, readOnly: locked, rows: Math.max(3, Math.floor((body - (small ? 130 : 156)) / 10)), layout: { width: 'grow', grow: 1 } }),
      said('Speaker', ui.input({ id: 'talk.speaker', label: 'Who speaks', editor: speaker, readOnly: locked, size: 'sm', layout: wide })),
      row([ui.button({ id: 'talk.back', label: 'Back', icon: 'left', size: 'sm', disabled: this.#way.length === 0, onPress: () => this.#back() }), ui.button({ id: 'talk.first', label: 'To the start', icon: 'turn', size: 'sm', disabled: first, onPress: () => { this.#leave(); this.app.refresh(); } }), ui.flex({ width: 'grow' }),
        ...(first || locked ? [] : [ui.button({ id: 'talk.away', label: 'Take away', icon: 'cross', size: 'sm', onPress: () => { if (this.#change(`letter "${letterName(letter)}"`, [withoutLetter(talk, letter.id)])) { this.#way = this.#way.filter(id => id !== letter.id); this.#back(); } } })])]),
    ];
  }

  // ---------- the page beside it ----------
  #page(session: TalkSession, person: NpcContentDefinition, talk: Talk, letter: Letter, quests: readonly QuestContentDefinition[], faults: readonly { readonly letter: string | null; readonly words: string }[]): { readonly title: string; readonly children: UiElement[]; readonly close?: () => void } {
    const close = () => { if (this.#choosing) this.#choosing = null; else this.#answer = null; this.app.refresh(); };
    if (this.#choosing === 'person') return { title: 'Who?', children: this.#people(session), close };
    if (this.#choosing === 'letter' && this.#answer) return { title: 'Where does it lead?', children: this.#leads(talk, letter, this.#answer), close };
    if (this.job === 'talk' && this.#answer) return { title: 'Answer', children: this.#answerPage(talk, letter, this.#answer, quests), close };
    switch (this.job) {
      case 'letters': return { title: 'All letters', children: [this.#scroll(talkTree(talk).map(({ letter: entry, deep }, index) => ui.flex({ direction: 'row', width: 'grow', shrink: 0 }, [ui.flex({ width: uiFixed(Math.min(5, deep ?? 0) * 10), shrink: 0 }), ui.studio.row({ id: `talk.letters.${index}`, label: entry.body, words: deep === null ? 'Nothing leads to it' : entry.mode === 'shop' ? 'The shop opens' : entry.choices.length === 1 ? '1 answer' : `${entry.choices.length} answers`, picture: { icon: deep === null ? 'warn' : entry.mode === 'shop' ? 'bag' : 'list' }, chosen: entry.id === letter.id, onPress: () => this.#go(entry.id) })])))] };
      case 'shop': return { title: `${person.displayName} sells`, children: this.#shop(session, person, talk) };
      case 'quests': return { title: 'Quests', children: this.#quests(person, talk, quests) };
      case 'check': return { title: 'Check', children: this.#check(session, talk, faults) };
      default: return { title: 'Answers', children: this.#answers(talk, letter) };
    }
  }
  #answers(talk: Talk, letter: Letter): UiElement[] {
    const { studio } = ui, locked = !this.writable;
    return [this.#scroll(letter.choices.length === 0 ? [ui.text('No answer yet. The player can only close the letter.', { wrap: true, layout: wide })] : letter.choices.map((choice, index) => { const to = letterOf(talk, choice.nextNodeId), quest = choice.quest ? this.session!.quest(choice.quest.quest) : null;
      return studio.row({ id: `talk.choice.${index}`, label: choice.label || 'No words yet', words: `${choice.quest ? `${STATES.find(({ value }) => value === choice.quest!.requires)!.label}: ${quest?.title ?? plainName(choice.quest.quest)}. ` : ''}${to ? to.body : choice.nextNodeId === null ? 'The talk ends here.' : 'It leads nowhere.'}`, lines: to ? 2 : 1, picture: choice.questMarker ? () => this.app.pictures.frame(`icon_cf_quest_${choice.questMarker!}`) : { icon: to ? 'list' : 'stop' }, onPress: () => { this.#answer = choice.id; this.app.refresh(); },
        children: to ? [ui.button({ id: `talk.follow.${index}`, label: '', ariaLabel: `Go on with: ${choice.label}`, icon: 'right', size: 'md', onPress: () => this.#go(to.id) })] : [] }); })),
      ui.button({ id: 'talk.answer', label: 'One more answer', icon: 'plus', size: 'md', disabled: locked, layout: wide, onPress: () => { const made = newAnswer(talk, letter.id, 'Tell me more.'); if (this.#change('new answer', [made.talk])) { this.#answer = made.id; this.app.refresh(); } } })];
  }
  #answerPage(talk: Talk, letter: Letter, id: string, quests: readonly QuestContentDefinition[]): UiElement[] {
    const choice = letter.choices.find(entry => entry.id === id)!, locked = !this.writable, at = letter.choices.indexOf(choice), to = letterOf(talk, choice.nextNodeId), { quest } = choice, session = this.session!;
    const set = (name: string, next: Parameters<typeof withAnswer>[3]) => { this.#change(name, [withAnswer(talk, letter.id, id, next)]); };
    const words = this.#fields.field(`${talk.id}.${letter.id}.${id}`, choice.label, value => { const now = this.#now(talk), old = letterOf(now, letter.id)?.choices.find(entry => entry.id === id); if (old && value.trim() !== '' && value !== old.label) this.#change('answer', [withAnswer(now, letter.id, id, { label: value })], true); }, { most: ANSWER });
    const all = [...new Map([...quests, ...[...session.definitions.values()].filter((entry): entry is QuestContentDefinition => entry.kind === 'quest' && entry.retired !== true)].map(entry => [entry.id, entry])).values()], acts = quest?.requires === 'available' || quest?.requires === 'complete';
    const about = (next: { readonly quest?: string; readonly requires?: TalkQuestState; readonly acts?: boolean; readonly sign?: boolean }) => questAnswer((next.quest ?? quest?.quest) as `quest:${string}`, next.requires ?? quest?.requires ?? 'available', next.acts ?? quest?.action !== undefined, next.sign ?? choice.questMarker !== undefined);
    return [this.#scroll([said('They say', ui.input({ id: 'talk.answer.words', label: 'What the player says', editor: words, readOnly: locked, layout: wide })),
      ui.studio.row({ id: 'talk.answer.to', label: to ? 'It leads to' : 'The talk ends', words: to ? to.body : 'Press to let it lead to a letter', lines: to ? 2 : 1, picture: { icon: to ? 'right' : 'stop' }, disabled: locked, onPress: () => { this.#search = this.#empty(); this.#choosing = 'letter'; this.app.refresh(); } }),
      said('Colour', ui.select({ id: 'talk.answer.tone', label: 'Colour', value: choice.tone ?? 'normal', disabled: locked, options: TONES.map(entry => ({ ...entry })), layout: wide, onChange: tone => set('colour', { tone: tone === 'normal' ? undefined : tone as 'accept' | 'decline' }) })),
      said('Quest', ui.select({ id: 'talk.answer.quest', label: 'Quest', value: quest?.quest ?? 'none', disabled: locked, options: [{ value: 'none', label: 'None: it always shows' }, ...all.map(entry => ({ value: entry.id as string, label: entry.title }))], layout: wide, onChange: value => set('quest', value === 'none' ? { quest: undefined, questMarker: undefined } : about({ quest: value })) })),
      ...(quest ? [said('It shows', ui.select({ id: 'talk.answer.when', label: 'It shows', value: quest.requires, disabled: locked, options: STATES.map(({ value, label }) => ({ value, label })), layout: wide, onChange: value => set('when it shows', about({ requires: value as TalkQuestState })) })),
        ...(acts ? [ui.checkbox({ id: 'talk.answer.acts', label: quest.requires === 'available' ? 'The quest begins with it' : 'It hands the quest in', value: quest.action !== undefined, disabled: locked, onChange: () => set('what it does', about({ acts: quest.action === undefined })) }), ui.checkbox({ id: 'talk.answer.sign', label: 'With the sign of a quest', value: choice.questMarker !== undefined, disabled: locked, onChange: () => set('sign', about({ sign: choice.questMarker === undefined })) })] : [])] : [])]),
      row([ui.button({ id: 'talk.answer.up', label: 'Up', icon: 'up', size: 'sm', disabled: locked || at === 0, onPress: () => { this.#change('order', [movedAnswer(talk, letter.id, id, -1)]); } }), ui.button({ id: 'talk.answer.down', label: 'Down', icon: 'down', size: 'sm', disabled: locked || at === letter.choices.length - 1, onPress: () => { this.#change('order', [movedAnswer(talk, letter.id, id, 1)]); } }), ui.flex({ width: 'grow' }),
        ui.button({ id: 'talk.answer.away', label: 'Take away', icon: 'cross', size: 'sm', disabled: locked, onPress: () => { if (this.#change(`answer "${choice.label}"`, [withoutAnswer(talk, letter.id, id)])) { this.#answer = null; this.app.refresh(); } } })])];
  }
  #leads(talk: Talk, letter: Letter, id: string): UiElement[] {
    const { studio } = ui, now = letter.choices.find(choice => choice.id === id)!.nextNodeId, words = this.#search.snapshot().value.toLowerCase().split(/\s+/u).filter(Boolean), lead = (to: string | null) => { if (this.#change('where it leads', [withAnswer(talk, letter.id, id, { nextNodeId: to })])) this.#choosing = null; this.app.refresh(); };
    const found = talkTree(talk).filter(({ letter: { body } }) => words.every(word => body.toLowerCase().includes(word)));
    return [ui.input({ id: 'talk.lead.search', label: 'Find', placeholder: 'A word from the letter', editor: this.#search, layout: wide }), this.#scroll([
      studio.row({ id: 'talk.lead.new', label: 'A new letter', words: 'Write what they say next', picture: { icon: 'plus' }, onPress: () => { const made = newLetter(talk, letter.speaker, 'What do I say here?', letter.choices.find(choice => choice.id === id)!.label); if (this.#change('new letter', [withAnswer({ ...made.talk, nodes: made.talk.nodes.map(node => node.id === made.id ? { ...node, choices: [{ id: 'goodbye', label: 'Goodbye.', nextNodeId: null }] } : node) }, letter.id, id, { nextNodeId: made.id })])) this.#go(made.id); } }),
      studio.row({ id: 'talk.lead.end', label: 'The talk ends', picture: { icon: 'stop' }, chosen: now === null, onPress: () => lead(null) }),
      ...found.map(({ letter: entry }, index) => studio.row({ id: `talk.lead.${index}`, label: entry.body, words: entry.choices.length === 1 ? '1 answer' : `${entry.choices.length} answers`, picture: { icon: entry.mode === 'shop' ? 'bag' : 'list' }, chosen: entry.id === now, onPress: () => lead(entry.id) }))])];
  }
  #shop(session: TalkSession, person: NpcContentDefinition, talk: Talk): UiElement[] {
    const { pictures } = this.app, shop = person.shop ? session.definitions.get(person.shop) : undefined, offers = shop?.kind === 'shop' ? shop.offers : [], locked = !this.writable || !this.#may('/author/npcs');
    const keepers = session.people(), shops = [...session.definitions.values()].filter(entry => entry.kind === 'shop').map(entry => ({ value: entry.id as string, label: `Shop of ${keepers.find(other => other.shop === entry.id)?.displayName ?? plainName(entry.id)}` }));
    // The person and the talk both name the shop. They are kept the same here.
    const take = (value: string) => { const quiet = without(talk, 'shop') as unknown as Talk; this.#change('shop', value === 'none' ? [without(person, 'shop') as unknown as NpcContentDefinition, talk.nodes.reduce((next, node) => withShopLetter(next, node.id, false), quiet)] : [{ ...person, shop: value as `shop:${string}` }, { ...talk, shop: value as `shop:${string}` }]); };
    return [said('Which one', ui.select({ id: 'talk.shop', label: 'Which shop', value: person.shop ?? 'none', disabled: locked, options: [{ value: 'none', label: 'None' }, ...shops], layout: wide, onChange: take })),
      this.#scroll(offers.length === 0 ? [ui.text('This person sells nothing.')] : offers.map(({ item }) => { const thing = session.definitions.get(item); return ui.studio.row({ id: `talk.offer.${item}`, disabled: !gameCanOpen(this.app, '/author/items'), label: definitionName(thing, item), picture: pictures.item(item), after: thing?.kind === 'item' ? String(thing.economy.buy ?? '') : '', onPress: () => { this.app.items.show(item, 'found'); this.app.go('items'); } }); })),
      ui.studio.quiet('What is sold is ticked at each item.', { layout: wide })];
  }
  #quests(person: NpcContentDefinition, talk: Talk, quests: readonly QuestContentDefinition[]): UiElement[] {
    if (quests.length === 0) return [ui.text('This person asks for nothing.')];
    return [this.#scroll(quests.flatMap(quest => { const { begins, ends } = questInTalk(talk, quest.id);
      return [ui.studio.row({ id: `talk.quest.${quest.id}`, disabled: !!this.app.game, label: quest.title, words: quest.summary, lines: 2, picture: () => this.app.pictures.frame('icon_cf_quest_offer'), onPress: () => { const pending = this.app.controller.toolState<{ id: string | null }>('content-navigation', () => ({ id: null })); pending.id = quest.id; this.app.goTo('/author/quests'); } }),
        ui.fact({ icon: begins ? 'check' : 'info', name: 'It begins in this talk', value: begins ? 'Yes' : 'No', tone: begins ? 'good' : 'text' }), ui.fact({ icon: ends ? 'check' : 'info', name: 'It is handed in here', value: ends ? 'Yes' : 'No', tone: ends ? 'good' : 'text' }),
        ...(begins || ends ? [] : [ui.button({ id: `talk.write.${quest.id}`, label: 'Write it into the talk', icon: 'plus', size: 'sm', disabled: !this.writable, layout: wide, onPress: () => { if (this.#change(`"${quest.title}" in the talk`, [withQuest(talk, quest, person.displayName)])) { this.news = { state: 'ready', title: 'Four letters are written', words: 'The words are a beginning. Go through them.' }; this.#open('letters'); } } })])]; }))];
  }
  /** What the world would refuse, and what a player would stumble over. */
  #faults(session: TalkSession, person: NpcContentDefinition, talk: Talk, quests: readonly QuestContentDefinition[]): readonly { readonly letter: string | null; readonly words: string }[] {
    return [...session.model.snapshot().validation.errors.filter(({ definitionId }) => definitionId === talk.id || definitionId === person.id).map(({ message }) => ({ letter: null, words: message })), ...talkFaults(talk, person, quests)];
  }
  #check(session: TalkSession, talk: Talk, faults: readonly { readonly letter: string | null; readonly words: string }[]): UiElement[] {
    return [this.#scroll([...(faults.length === 0 ? [ui.fact({ icon: 'check', name: 'Nothing to stumble over', value: 'Good', tone: 'good' })] : faults.map(({ letter, words }, index) => ui.studio.row({ id: `talk.fault.${index}`, label: words, picture: { icon: 'warn' }, ...(letter ? { after: 'Show', onPress: () => this.#go(letter) } : {}) }))),
      ui.fact({ icon: 'info', name: 'Letters', value: String(talk.nodes.length) }), ui.fact({ icon: 'info', name: 'Answers', value: String(talk.nodes.reduce((sum, { choices }) => sum + choices.length, 0)) }), ...(session.error ? [ui.text(session.error, { wrap: true, layout: wide })] : [])])];
  }

  // ---------- trying it ----------
  #trying(person: NpcContentDefinition, talk: Talk, quests: readonly QuestContentDefinition[], face: UiStudioPictureSource, width: number, body: number): UiElement[] {
    const { pictures } = this.app, now = this.#try && (this.#try.letter === null || letterOf(talk, this.#try.letter)) ? this.#try : tryTalk(talk, this.#try?.quests), letter = letterOf(talk, now.letter), to = (next: TalkTry) => { this.#try = next; this.app.refresh(); }; this.#try = now;
    const again = () => to(tryTalk(talk, now.quests)), sign = (marker: 'offer' | 'complete' | undefined) => marker ? pictures.asset(`icon_cf_quest_${marker}`) : undefined;
    return [ui.studio.pane({ id: 'talk.as', title: 'Try it', frame: 'notice', layout: { width: uiFixed(width), height: uiFixed(Math.min(body, 260)), gap: 4 }, children: [this.#scroll([ui.fact({ name: 'Letters heard', value: `${now.heard.length} of ${talk.nodes.length}` }), ...(letter?.mode === 'shop' ? [ui.fact({ icon: 'bag', name: 'The shop opens', value: 'Now', tone: 'good' })] : []),
      ...(quests.length === 0 ? [] : [ui.heading('As if')]), ...quests.flatMap(quest => [ui.text(quest.title, { wrap: true, layout: wide }), ui.select({ id: `talk.as.${quest.id}`, label: quest.title, value: now.quests[quest.id] ?? 'available', options: STATES.map(({ value, now: label }) => ({ value, label })), layout: wide, onChange: value => to({ ...now, letter: now.letter ?? talk.initialNodeId, quests: { ...now.quests, [quest.id]: value as TalkQuestState } }) })])]),
      ui.button({ id: 'talk.again', label: 'From the start', icon: 'turn', size: 'md', layout: wide, onPress: again }), ...(letter ? [ui.button({ id: 'talk.change', label: 'Change this letter', icon: 'wrench', size: 'md', layout: wide, onPress: () => { this.job = 'talk'; this.#try = null; this.#go(letter.id); } })] : [])] }),
    ...(letter ? [ui.studio.talk({ face, onClose: () => to({ ...now, letter: null }), onChoose: id => to(answerWith(talk, now, id)), model: { id: letter.id, speaker: letter.speaker, body: letter.body, choices: answersNow(talk, now).map(({ id, label, tone, questMarker }) => { const marker = sign(questMarker); return { id, label, ...(tone && tone !== 'normal' ? { tone: tone === 'accept' ? 'success' as const : 'danger' as const } : {}), ...(marker ? { marker } : {}) }; }) } })]
      : [ui.studio.pane({ id: 'talk.over', title: person.displayName, frame: 'letter', layout: { width: uiFixed(320), gap: 6 }, children: [ui.text('The talk is over.'), ui.button({ id: 'talk.over.again', label: 'Talk again', icon: 'turn', size: 'md', layout: wide, onPress: again })] })])];
  }

  // ---------- around it ----------
  #people(session: TalkSession): UiElement[] {
    const words = this.#search.snapshot().value.toLowerCase().split(/\s+/u).filter(Boolean), found = session.people().filter(({ displayName }) => words.every(word => displayName.toLowerCase().includes(word)));
    return [ui.input({ id: 'talk.who.search', label: 'Find', placeholder: 'A name', editor: this.#search, layout: wide }), this.#scroll(found.length === 0 ? [ui.text('Nobody has that name.')] : found.map(entry => { const talk = session.talk(entry.dialogue)!; return ui.studio.row({ id: `talk.who.${entry.id}`, label: entry.displayName, words: `${talk.nodes.length} letters${entry.shop ? ', a shop' : ''}${entry.questGiver.length > 0 ? `, ${entry.questGiver.length} ${entry.questGiver.length === 1 ? 'quest' : 'quests'}` : ''}`, picture: this.#face(entry), chosen: entry.id === this.personId, onPress: () => this.show(entry.id) }); }))];
  }
  #shelf(people: readonly NpcContentDefinition[], person: NpcContentDefinition, room: number): UiElement {
    const { studio } = ui, fit = Math.max(3, Math.floor((room - 16) / SHELF_CHOICE) - (people.length * SHELF_CHOICE > room - 16 ? 1 : 0)), at = Math.max(0, Math.min(people.indexOf(person) - Math.floor(fit / 2), people.length - fit)), layout = uiStudioLook() === 'now' ? { width: uiFixed(56) } : {};
    const run = uiStudioLook() === 'now' ? people.slice(at, at + fit) : studioShelfRun(people, people.indexOf(person), ({ displayName }) => displayName, room - 72);
    return studio.band({ id: 'talk.shelf', edge: 'bottom', layout: { width: 'grow', height: uiFixed(UI_STUDIO_SHELF), padding: { left: 6, right: 6, top: 4 }, gap: 2, overflow: 'clip', ...(room > 900 ? { justify: 'center' as const } : {}) }, children: [
      ...run.map(entry => studio.choice({ id: `talk.person.${entry.id}`, label: entry.displayName, picture: this.#face(entry), fit: 'contain', layout, chosen: entry.id === person.id, onPress: () => this.show(entry.id) })),
      ...(people.length > fit ? [studio.choice({ id: 'talk.who', label: `All ${people.length}`, picture: { icon: 'list' }, layout, chosen: this.#choosing === 'person', onPress: () => { if (this.job === 'try') this.job = 'talk'; this.#search = this.#empty(); this.#choosing = 'person'; this.app.refresh(); } })] : [])] });
  }
  #floats(session: TalkSession, room: number): UiElement[] {
    const floats: UiElement[] = [], corner = (window: UiElement) => ui.flex({ position: 'absolute', inset: { right: uiFixed(4), top: uiFixed(6) } }, [window]);
    if (this.panel === 'publish') floats.push(corner(contentPublishWindow(this, session))); if (this.panel === 'before') floats.push(corner(contentBeforeWindow(this, session)));
    const news = session.error ? { state: 'needs' as const, title: 'That cannot be', words: session.error } : this.news; if (news) floats.push(ui.flex({ position: 'absolute', inset: { left: uiFixed(Math.max(4, Math.round((room - 260) / 2))), bottom: uiFixed(6) } }, [contentNews(this, news)]));
    return floats;
  }
}
