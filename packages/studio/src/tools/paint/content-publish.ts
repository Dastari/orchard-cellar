import { CanvasTextEditor, ui, uiFixed, type UiElement, type UiStudioPictureSource } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import { overtaken, say, type Published } from './published.js';
import { changesInWords } from './drafts.js';
import type { StudioFrameApp } from './app.js';
import { changeWords, definitionName, plainName, type ContentSession } from './content-session.js';

const WIDE = 256, wide = { width: 'grow' } as const;
const REFUSED: readonly (readonly [RegExp, string])[] = [
  [/quest_words_unknown/u, 'The world is missing private quest letters. Your draft is safe. Ask the owner to restore the letters.'],
  [/revision_conflict|draft_not_empty/u, 'Somebody else changed something first. Your draft is safe. Look at it again.'], [/engine_update_required/u, 'This Studio is older than the world. Load the page again.'], [/publish_unavailable|restore_unavailable|forbidden|not_authorized|required$/u, 'You need the right to publish this.'],
  [/validation_failed/u, 'The world would not read it. Check says what is wrong.'], [/not connected|connection|closed/iu, 'The world did not answer. Try again.'],
];
/** Why the world did not take it, in words. */
export const contentRefusal = (error: unknown): string => { const said = error instanceof Error ? error.message : String(error); const held = /content_in_use: (.*)/su.exec(said)?.[1];
  const homeless = /person_without_home: (.*)/su.exec(said)?.[1];
  return held !== undefined ? `Players still have it. ${held}.` : homeless !== undefined ? `${homeless}. Give them another bed under Day.` : REFUSED.find(([code]) => code.test(said))?.[1] ?? said; };

/** What a change is about: the thing or the person itself, or what a recipe makes and a talk belongs to. */
export function changeSubject(session: ContentSession, diff: Pick<DefinitionDiff, 'id' | 'before' | 'after'>): { readonly id: string; readonly kind: 'item' | 'person' | 'other'; readonly name: string } {
  const what = diff.after ?? diff.before, people = () => [...session.definitions.values()].flatMap(entry => entry.kind === 'npc' ? [entry] : []), other = (id: string, name: string) => ({ id, kind: 'other' as const, name });
  switch (what?.kind) {
    case 'item': return { id: what.id, kind: 'item', name: what.displayName };
    case 'recipe': return { id: what.output.item, kind: 'item', name: `Recipe: ${definitionName(session.definitions.get(what.output.item), what.output.item)}` };
    case 'npc': return { id: what.id, kind: 'person', name: what.displayName };
    case 'dialogue': { const says = people().find(entry => entry.dialogue === what.id); return says ? { id: says.id, kind: 'person', name: `Talk: ${says.displayName}` } : other(what.id, `Talk: ${plainName(what.id)}`); }
    case 'shop': return other(what.id, `Shop: ${people().find(entry => entry.shop === what.id)?.displayName ?? plainName(what.id)}`);
    default: return other(diff.id, definitionName(what, diff.id));
  }
}

/** What the windows need of the page they stand on. */
export interface ContentPage {
  readonly app: StudioFrameApp; readonly session: ContentSession | null; readonly writable: boolean; readonly goLive: ContentGoLive; readonly note: CanvasTextEditor;
  /** The first word of every id on this page, and what the changes are changes to. */
  readonly name: string; readonly about: string;
  panel: string | null; news: { readonly title: string; readonly words: string; readonly state: 'ready' | 'needs' } | null;
  toggle(panel: 'publish' | 'before'): void;
  page(): UiElement; key(event: KeyboardEvent): boolean;
  /** What was typed last goes into the draft. */
  settle(): void;
  /** Shows what was changed on this page. Null: it does not stand on it. */
  opens(diff: DefinitionDiff): (() => void) | null;
  /** What the world could read, but would leave a player stuck. It keeps the changes from going live. */
  unready?(): readonly { readonly id: string; readonly name: string; readonly many: number; readonly show: () => void }[];
}

/** Sending the changes to everybody, and taking an earlier one back. */
export class ContentGoLive {
  sending = false; error: string | null = null; sure = false; chosen: bigint | null = null;
  #pending: { session: ContentSession; revision: bigint; again: boolean; leaves: boolean; accepted: boolean } | null = null;
  #last: { session: ContentSession; revision: bigint; again: boolean } | null = null;
  #chosenHead: bigint | null = null;
  constructor(readonly screen: ContentPage) {}

  select(revision: bigint, head: bigint): void {
    this.chosen = revision;
    this.#chosenHead = head;
    this.sure = false;
    this.error = null;
  }

  resume(session: ContentSession, last: NonNullable<Published['content']>): void {
    this.#last = { session, revision: last.revision, again: last.again };
    this.screen.news = { state: 'ready', title: 'It is live', words: last.again ? 'It is as it was before, for everybody.' : 'Everybody has it now.' };
    this.arrived();
  }

  dismiss(): void {
    const kept = this.screen.app.game?.published;
    if (kept && kept.content?.revision === this.#last?.revision) delete kept.content;
    this.#last = null;
    this.screen.news = null;
    this.screen.app.refresh();
  }

  /** A new thing or quest may already belong to somebody. */
  get undoable(): { readonly session: ContentSession; readonly revision: bigint; readonly note: string; readonly again: boolean } | null {
    if (!this.#last || this.sending) return null;
    const { session, revision, again } = this.#last, { model } = session, state = model.snapshot();
    if (state.headRevision !== revision || state.dirty || state.access !== 'write') return null;
    const entry = model.history().find(row => row.revision === revision);
    if (!entry) return null;
    try {
      const { diffs } = model.previewRevision(revision, 'restore_inverse');
      return diffs.length && !wipedOut(diffs).length && !wipedOut(diffs, 'quest').length
        ? { session, revision, note: entry.note || `Change ${revision}`, again } : null;
    } catch { return null; }
  }
  #refusal: ContentPage['news'] = null;
  get undoRefused(): boolean { return this.#refusal !== null && this.screen.news === this.#refusal; }
  private refused(words: string): void {
    this.screen.news = this.#refusal = { state: 'needs', title: 'It was not taken back', words };
  }
  undo(shown: NonNullable<ContentGoLive['undoable']>): void {
    const current = this.undoable;
    if (current && current.session === shown.session && current.revision === shown.revision) {
      void this.takeBack(current.session, current.revision, current.note, current.revision, !current.again);
      return;
    }
    const { session } = shown;
    this.refused(this.sending ? 'Another change is on its way. Wait for it to arrive.'
      : session.model.snapshot().headRevision !== shown.revision ? overtaken
      : session.changes.length ? 'Your draft has changes. Publish or discard them first.'
      : session.model.snapshot().access !== 'write' ? 'You need the right to publish this.'
      : 'The change is no longer available here. Check the history in Changes before.');
    this.screen.app.refresh();
  }
  /** `leaves`: whoever sent it goes back to playing as soon as everybody has it. */
  async go(session: ContentSession, words: string, leaves = false): Promise<void> {
    const { screen } = this, { model } = session, { headRevision } = model.snapshot(), note = words.trim() || changeTitle(session, session.changes);
    await this.#send(session, headRevision, false, leaves, () => model.publish(`${screen.name}.${crypto.randomUUID()}`, note));
  }

  async #send(session: ContentSession, head: bigint, again: boolean, leaves: boolean, send: () => Promise<unknown>, restore = false): Promise<void> {
    if (this.sending) return;
    const pending = { session, revision: head + 1n, again, leaves, accepted: false };
    this.#pending = pending;
    this.sending = true;
    this.error = null;
    this.screen.app.refresh();
    try {
      await send();
      pending.accepted = true;
      this.arrived();
    } catch (error) {
      this.sending = false;
      this.#pending = null;
      this.error = contentRefusal(error);
      if (restore) this.refused(this.error);
    }
    this.screen.app.refresh();
  }
  /** What everybody would have, on this screen only. The draft stays as it is. */
  try(session: ContentSession): void {
    try { const { upserts, deletes } = session.model.buildPublishRequest(`${this.screen.name}.try`, 'Try'); if (this.screen.app.game?.tryContent?.({ upserts: JSON.parse(upserts), deletes: JSON.parse(deletes) }) === true) { this.screen.panel = null; return; } this.error = 'The game cannot show this draft.'; } catch (error: unknown) { this.error = contentRefusal(error); }
    this.screen.app.refresh();
  }
  /** The subscription can arrive before the reducer reply. Neither on its own proves this was our change. */
  arrived(): void {
    const pending = this.#pending;
    if (!pending) {
      const last = this.#last;
      if (last && last.session.model.snapshot().headRevision > last.revision && this.screen.news?.state === 'ready') {
        const latest = this.screen.app.game?.published?.content;
        if (latest && latest.revision > last.revision) this.screen.news = null;
        else this.refused(overtaken);
        this.#last = null;
      }
      return;
    }
    const { session, revision, again, leaves } = pending, state = session.model.snapshot();
    if (!pending.accepted || state.headRevision < revision) return;
    this.#pending = null;
    this.sending = false;
    this.chosen = null;
    this.screen.note.setValue('');
    this.screen.panel = null;
    const { app } = this.screen;
    const kept = app.game?.published;
    const draft = kept && session === app.items.session ? 'items' : kept && session === app.talk.session ? 'talk' : 'rules';
    const last: NonNullable<Published['content']> = { page: this.screen.name, draft, revision, again };
    if (kept) kept.content = last;
    this.resume(session, last);
    // Whoever leaves at once has not read it yet: it waits for them until they sit down again.
    if (leaves && !state.dirty && state.headRevision === revision) app.game?.back();
    app.refresh();
  }

  async takeBack(session: ContentSession, revision: bigint, words: string, expected = this.#chosenHead, again = true): Promise<void> {
    if (expected === null || expected !== session.model.snapshot().headRevision) {
      this.error = overtaken;
      this.refused(overtaken);
      this.screen.app.refresh();
      return;
    }
    const note = again ? `${words} taken back` : words.replace(/ taken back$/u, '');
    await this.#send(session, expected, again, false, () => session.model.restoreRevision(revision, `${this.screen.name}.${crypto.randomUUID()}`, note.slice(0, 480)), true);
  }
}

/** What a change is called in the list. A person with their talk is one name. */
export const changeTitle = (session: ContentSession, diffs: readonly DefinitionDiff[]): string => { const names = diffs.map(diff => changeSubject(session, diff).name); return changesInWords(names.filter(name => !names.some(other => name === `Talk: ${other}`)).map(name => ({ name }))); };
/** Things and quests that taking a change back would wipe out. Players may carry them or be in the middle of them, so that is refused here at once. From 0.103.0 on the world looks for the things too, not for quests. */
export const wipedOut = (diffs: readonly DefinitionDiff[], kind: 'item' | 'quest' = 'item'): readonly string[] => diffs.flatMap(diff => diff.kind === 'delete' && diff.before?.kind === kind ? [definitionName(diff.before, diff.id)] : []);

/** The note at the foot of a page. After going live it holds the one press that takes it back. */
export function contentNews(screen: ContentPage, news: NonNullable<ContentPage['news']>, width = 260): UiElement {
  const { undoable } = screen.goLive, away = () => screen.goLive.dismiss(); say(news);
  return ui.studio.note({ id: `${screen.name}.news`, width, state: news.state, title: news.title, words: news.words, ...(news.state === 'ready' && undoable ? { actions: [ui.button({ id: `${screen.name}.news.undo`, label: undoable.again ? 'Do it again' : 'Undo it', icon: 'turn', size: 'sm', onPress: () => screen.goLive.undo(undoable) }), ui.button({ id: `${screen.name}.news.good`, label: 'Good', icon: 'check', size: 'sm', onPress: away })] } : screen.goLive.undoRefused ? { actions: [ui.button({ id: `${screen.name}.news.close`, label: 'Close', size: 'sm', onPress: away })] } : {}) });
}
/** Who changed it, when the world says so. */
const byWhom = (screen: ContentPage, actor: string): string => { const name = screen.app.controller.liveAdapter()?.nameOf?.(actor); return name ? ` by ${name}` : ''; };

const count = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`;
const row = (children: UiElement[]): UiElement => ui.flex({ direction: 'row', gap: 4, width: 'grow', align: 'center', shrink: 0 }, children);
const bad = (screen: ContentPage, error: string): UiElement => ui.studio.note({ id: `${screen.name}.publish.error`, state: 'refused', width: WIDE, title: 'Not live', words: error });
function changePicture(screen: ContentPage, session: ContentSession, { id, kind }: { readonly id: string; readonly kind: string }): UiStudioPictureSource {
  const { pictures } = screen.app, person = kind === 'person' ? session.definitions.get(id) : undefined; return kind === 'item' ? pictures.item(id) : person?.kind === 'npc' ? () => pictures.somebody(person) : { icon: 'bag' };
}
function changeRows(screen: ContentPage, session: ContentSession, diffs: readonly DefinitionDiff[], id: string, open: boolean, most: number): UiElement {
  return ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(most, Math.max(1, diffs.length)) * 26) }, diffs.slice(0, 200).map((diff, index) => { const subject = changeSubject(session, diff), opens = open ? screen.opens(diff) : null;
    return ui.studio.row({ id: `${id}.${index}`, label: subject.name, words: changeWords(diff), picture: changePicture(screen, session, subject), ...(opens ? { after: 'Show', onPress: opens } : {}) }); }));
}

/** What waits to go live, whether the world can read it, and the button that sends it. */
export function contentPublishWindow(screen: ContentPage, session: ContentSession): UiElement {
  const { goLive, app } = screen, state = session.model.snapshot(), many = state.diffs.length, { conflict } = state, faults = state.validation.errors, stuck = many > 0 && faults.length === 0 ? screen.unready?.() ?? [] : [], mend = faults.length + stuck.reduce((sum, { many: wrong }) => sum + wrong, 0), good = mend === 0, most = app.root.viewport.height < 400 ? 3 : 6;
  const window = (children: UiElement[]) => ui.studio.pane({ id: `${screen.name}.publish`, title: 'Publish', width: WIDE, onClose: () => screen.toggle('publish'), layout: { gap: 6 }, children });
  if (goLive.sending) return window([ui.heading('Going live'), ui.text('The world reads it and gives it to everybody.', { wrap: true, layout: wide })]);
  const away = ui.button({ id: `${screen.name}.publish.away`, label: goLive.sure ? 'Yes, throw away' : 'Throw away', icon: 'cross', tone: goLive.sure ? 'danger' : 'neutral', size: 'sm', onPress: () => { if (!goLive.sure) { goLive.sure = true; app.refresh(); return; } goLive.sure = false; screen.panel = null; session.throwAway(); } });
  if (conflict) { const both = conflict.overlappingIds.length; return window([ui.heading('Somebody else went live first'), ui.text(both === 0 ? 'You did not touch the same things. Put yours on top and go live.' : `${count(both, 'thing was', 'things were')} changed by both of you. Whose stays?`, { wrap: true, layout: wide }),
    ...(both === 0 ? [ui.button({ id: `${screen.name}.publish.top`, label: 'Put mine on top', tone: 'success', size: 'lg', layout: wide, onPress: () => session.onTop(true) })] : [row([ui.button({ id: `${screen.name}.publish.theirs`, label: 'Theirs', size: 'lg', layout: wide, onPress: () => session.onTop(false) }), ui.button({ id: `${screen.name}.publish.mine`, label: 'Mine', size: 'lg', tone: 'primary', layout: wide, onPress: () => session.onTop(true) })])]), away]); }
  return window([ui.heading(many === 0 ? 'Nothing has changed' : `${count(many, 'change', 'changes')} to ${screen.about}`), ...(many === 0 ? [ui.text('Change something first.')] : [changeRows(screen, session, state.diffs, `${screen.name}.publish`, true, most),
    ui.fact({ icon: good ? 'check' : 'warn', name: good ? 'The world can read it' : `${count(mend, 'thing', 'things')} to mend first`, value: good ? 'Good' : 'Closed', tone: good ? 'good' : 'bad' }), ...stuck.slice(0, 2).map(({ id, name, many: wrong, show }) => ui.studio.row({ id: `${screen.name}.publish.mend.${id}`, label: name, words: `${count(wrong, 'thing', 'things')} would leave a player stuck`, picture: { icon: 'warn' }, after: 'Show', onPress: show })), ...faults.slice(0, 2).map(({ message }) => ui.text(message, { wrap: true, layout: wide }))]),
    ...(goLive.error ? [bad(screen, goLive.error)] : []), ...(state.engineGate === 'requires_update' ? [bad(screen, 'This Studio is older than the world. Load the page again.')] : []),
    ...(screen.writable ? many > 0 ? [ui.input({ id: `${screen.name}.publish.note`, label: 'Its name in the list', placeholder: changeTitle(session, state.diffs), editor: screen.note, layout: wide }), ...(app.game ? [ui.button({ id: `${screen.name}.publish.return`, label: 'Publish and return', icon: state.canPublish && good ? 'check' : 'lock', size: 'lg', tone: 'success', layout: wide, disabled: !state.canPublish || !good, onPress: () => { void goLive.go(session, screen.note.snapshot().value, true); } })] : []),
      ...(app.game?.tryContent ? [ui.button({ id: `${screen.name}.publish.try`, label: 'Try it, only I see it', icon: 'right', size: 'md', layout: wide, disabled: !good, onPress: () => goLive.try(session) })] : []),
      ui.button({ id: `${screen.name}.publish.go`, label: app.game ? 'Publish and stay' : 'Go live', icon: state.canPublish && good ? 'check' : 'lock', size: app.game ? 'md' : 'lg', tone: app.game ? 'neutral' : 'success', layout: wide, disabled: !state.canPublish || !good, onPress: () => { void goLive.go(session, screen.note.snapshot().value); } })] : [] : [ui.text('You may look at everything. To change it you need the right for it.', { wrap: true, layout: wide })]),
    ui.flex({ direction: 'row', gap: 4, width: 'grow', justify: 'end', shrink: 0 }, [...(many > 0 ? [away] : []), ui.button({ id: `${screen.name}.publish.before`, label: 'Changes before', icon: 'turn', size: 'sm', onPress: () => screen.toggle('before') })])]);
}

/** What went live before, and what taking one of it back would do. */
export function contentBeforeWindow(screen: ContentPage, session: ContentSession): UiElement {
  const { goLive, app } = screen, { studio } = ui, history = session.model.history(), head = session.model.snapshot().headRevision, waiting = session.changes.length, small = app.root.viewport.height < 400, chosen = history.find(({ revision }) => revision === goLive.chosen) ?? null;
  const when = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const back = ((): readonly DefinitionDiff[] | null => { if (!chosen) return []; try { return session.model.previewRevision(chosen.revision, 'restore_inverse').diffs; } catch { return null; } })();
  const gone = wipedOut(back ?? []), quests = wipedOut(back ?? [], 'quest');
  return ui.studio.pane({ id: `${screen.name}.before`, title: 'Changes before', width: WIDE, onClose: () => { goLive.chosen = null; screen.toggle('before'); }, layout: { gap: 6 }, children: [
    history.length === 0 ? ui.text('Nothing has gone live before.') : ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(small ? 3 : 5, history.length) * 26) }, history.slice(0, 60).map(entry => studio.row({ id: `${screen.name}.before.${entry.revision}`, label: entry.note || `Change ${entry.revision}`, words: `${when(entry.occurredAt)}${byWhom(screen, entry.actor)}`, picture: { icon: 'turn' }, chosen: chosen?.revision === entry.revision, onPress: () => { goLive.select(entry.revision, head); app.refresh(); } }))),
    ...(chosen === null ? [studio.quiet('Press one to see what taking it back would do.', { layout: wide })] : back === null ? [ui.text('This one cannot be read here any more.', { wrap: true, layout: wide })] : back.length === 0 ? [ui.text('Everything is already as it was before it.', { wrap: true, layout: wide })] : [ui.heading('Taking it back'), changeRows(screen, session, back, `${screen.name}.back`, false, small ? 2 : 4), ...(gone.length > 0 ? [ui.text(`${gone.slice(0, 2).join(' and ')}${gone.length > 2 ? ` and ${gone.length - 2} more` : ''} would be gone, and players may carry ${gone.length === 1 ? 'it' : 'them'}. Take the recipe and the shops away instead.`, { wrap: true, layout: wide })] : []), ...(quests.length > 0 ? [ui.text(`${quests.slice(0, 2).join(' and ')} would be gone, and players may be in the middle of it.`, { wrap: true, layout: wide })] : [])]),
    ...(goLive.error ? [bad(screen, goLive.error)] : []), ...(waiting > 0 ? [ui.text(`Your own ${count(waiting, 'change waits', 'changes wait')}. Go live with ${waiting === 1 ? 'it' : 'them'} or throw ${waiting === 1 ? 'it' : 'them'} away first.`, { wrap: true, layout: wide })] : []),
    row([ui.button({ id: `${screen.name}.before.done`, label: 'Close', size: 'lg', layout: wide, onPress: () => { goLive.chosen = null; screen.toggle('before'); } }),
      ui.button({ id: `${screen.name}.before.back`, label: goLive.sure ? 'Yes, take it back' : 'Take it back', icon: 'turn', size: 'lg', tone: 'success', layout: wide, disabled: !chosen || !back?.length || gone.length > 0 || quests.length > 0 || waiting > 0 || !screen.writable || goLive.sending, onPress: () => { if (!chosen) return; if (!goLive.sure) { goLive.sure = true; app.refresh(); return; } goLive.sure = false; void goLive.takeBack(session, chosen.revision, chosen.note || `Change ${chosen.revision}`); } })])] });
}
