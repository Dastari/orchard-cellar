import { ui, uiFixed, type UiElement } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import { changesInWords } from './drafts.js';
import { changeWords, definitionName, plainName, type ItemSession } from './item-session.js';
import type { ItemScreen } from './item-screen.js';

const WIDE = 224, wide = { width: 'grow' } as const;
const REFUSED: readonly (readonly [RegExp, string])[] = [
  [/revision_conflict|draft_not_empty/u, 'Somebody else changed something first. Look at it again.'], [/engine_update_required/u, 'This Studio is older than the world. Load the page again.'], [/publish_unavailable|restore_unavailable|forbidden|not_authorized|required$/u, 'You need the right to publish items.'],
  [/validation_failed/u, 'The world would not read it. Check says what is wrong.'], [/not connected|connection|closed/iu, 'The world did not answer. Try again.'],
];
/** Why the world did not take it, in words. */
export const itemRefusal = (error: unknown): string => { const said = error instanceof Error ? error.message : String(error); return REFUSED.find(([code]) => code.test(said))?.[1] ?? said; };

/** What a change is about: the thing itself, or the thing its recipe makes. */
export function changeSubject(session: ItemSession, diff: DefinitionDiff): { readonly item: string | null; readonly name: string } {
  const what = diff.after ?? diff.before; if (what?.kind === 'item') return { item: what.id, name: what.displayName };
  if (what?.kind === 'recipe') return { item: what.output.item, name: `Recipe: ${definitionName(session.definitions.get(what.output.item), what.output.item)}` };
  return { item: null, name: what?.kind === 'shop' ? `Shop: ${[...session.definitions.values()].map(entry => entry as { kind: string; shop?: string; displayName?: string }).find(entry => entry.kind === 'npc' && entry.shop === what.id)?.displayName ?? plainName(what.id)}` : plainName(diff.id) };
}

/** Sending the changes to everybody, and taking an earlier one back. */
export class ItemsGoLive {
  sending = false; error: string | null = null; sure = false; chosen: bigint | null = null; #waits: bigint | null = null;
  constructor(readonly screen: ItemScreen) {}
  async go(session: ItemSession, words: string): Promise<void> {
    const { screen } = this, { model } = session, { headRevision } = model.snapshot(), note = words.trim() || changesInWords(session.changes.map(diff => ({ name: changeSubject(session, diff).name })));
    this.sending = true; this.error = null; this.#waits = headRevision; screen.app.refresh();
    try { await model.publish(`items.${crypto.randomUUID()}`, note); this.arrived(); } catch (error: unknown) { this.sending = false; this.#waits = null; this.error = itemRefusal(error); }
    screen.app.refresh();
  }
  /** It is live when the world shows it, not when it was sent. */
  arrived(): void {
    if (this.#waits === null) return; const session = this.screen.session, state = session?.model.snapshot(); if (!state || state.headRevision === this.#waits || state.dirty) return;
    this.#waits = null; this.sending = false; this.chosen = null; this.screen.note.setValue(''); this.screen.panel = null; this.screen.news = { state: 'ready', title: 'It is live', words: 'Everybody has it now.' }; this.screen.app.refresh();
  }
  async takeBack(session: ItemSession, revision: bigint, words: string): Promise<void> {
    this.sending = true; this.error = null; this.#waits = session.model.snapshot().headRevision; this.screen.app.refresh();
    try { await session.model.restoreRevision(revision, `items.${crypto.randomUUID()}`, `${words} taken back`.slice(0, 480)); this.arrived(); } catch (error: unknown) { this.sending = false; this.#waits = null; this.error = itemRefusal(error); }
    this.screen.app.refresh();
  }
}

/** Things that taking a change back would wipe out. Players may carry them, so that is refused: the world does not look for them. */
export const wipedOut = (diffs: readonly DefinitionDiff[]): readonly string[] => diffs.flatMap(diff => diff.kind === 'delete' && diff.before?.kind === 'item' ? [diff.before.displayName] : []);

const count = (many: number, one: string, more: string): string => `${many} ${many === 1 ? one : more}`;
const row = (children: UiElement[]): UiElement => ui.flex({ direction: 'row', gap: 4, width: 'grow', align: 'center', shrink: 0 }, children);
const bad = (error: string): UiElement => ui.studio.note({ id: 'item.publish.error', state: 'refused', width: WIDE, title: 'Not live', words: error });
function changeRows(screen: ItemScreen, session: ItemSession, diffs: readonly DefinitionDiff[], id: string, open: boolean, most: number): UiElement {
  return ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(most, Math.max(1, diffs.length)) * 26) }, diffs.slice(0, 200).map((diff, index) => { const { item, name } = changeSubject(session, diff);
    return ui.studio.row({ id: `${id}.${index}`, label: name, words: changeWords(diff), picture: item ? screen.picture(item) : { icon: 'bag' }, ...(open && item && session.item(item) ? { after: 'Show', onPress: () => screen.show(item, diff.definitionKind === 'recipe' ? 'recipe' : 'facts') } : {}) }); }));
}

/** What waits to go live, whether the world can read it, and the button that sends it. */
export function itemPublishWindow(screen: ItemScreen, session: ItemSession): UiElement {
  const { goLive, app } = screen, state = session.model.snapshot(), many = state.diffs.length, { conflict } = state, faults = state.validation.errors, most = app.root.viewport.height < 400 ? 3 : 6;
  const window = (children: UiElement[]) => ui.window({ id: 'item.publish', title: 'Publish', frame: 'notice', onClose: () => screen.toggle('publish'), layout: { width: uiFixed(WIDE), gap: 6 }, children });
  if (goLive.sending) return window([ui.heading('Going live'), ui.text('The world reads it and gives it to everybody.', { wrap: true, layout: wide })]);
  const away = ui.button({ id: 'item.publish.away', label: goLive.sure ? 'Yes, throw away' : 'Throw away', icon: 'cross', tone: goLive.sure ? 'danger' : 'neutral', size: 'sm', onPress: () => { if (!goLive.sure) { goLive.sure = true; app.refresh(); return; } goLive.sure = false; screen.panel = null; session.throwAway(); } });
  if (conflict) { const both = conflict.overlappingIds.length; return window([ui.heading('Somebody else went live first'), ui.text(both === 0 ? 'You did not touch the same things. Put yours on top and go live.' : `${count(both, 'thing was', 'things were')} changed by both of you. Whose stays?`, { wrap: true, layout: wide }),
    ...(both === 0 ? [ui.button({ id: 'item.publish.top', label: 'Put mine on top', tone: 'success', size: 'lg', layout: wide, onPress: () => session.onTop(true) })] : [row([ui.button({ id: 'item.publish.theirs', label: 'Theirs', size: 'lg', layout: wide, onPress: () => session.onTop(false) }), ui.button({ id: 'item.publish.mine', label: 'Mine', size: 'lg', tone: 'primary', layout: wide, onPress: () => session.onTop(true) })])]), away]); }
  return window([ui.heading(many === 0 ? 'Nothing has changed' : `${count(many, 'change', 'changes')} to the items`), ...(many === 0 ? [ui.text('Change something first.')] : [changeRows(screen, session, state.diffs, 'item.publish', true, most),
    ui.fact({ icon: faults.length === 0 ? 'check' : 'warn', name: faults.length === 0 ? 'The world can read it' : `${count(faults.length, 'thing', 'things')} to mend first`, value: faults.length === 0 ? 'Good' : 'Closed', tone: faults.length === 0 ? 'good' : 'bad' }), ...faults.slice(0, 2).map(({ message }) => ui.text(message, { wrap: true, layout: wide }))]),
    ...(goLive.error ? [bad(goLive.error)] : []), ...(state.engineGate === 'requires_update' ? [bad('This Studio is older than the world. Load the page again.')] : []),
    ...(screen.writable ? many > 0 ? [ui.input({ id: 'item.publish.note', label: 'Its name in the list', placeholder: changesInWords(state.diffs.map(diff => ({ name: changeSubject(session, diff).name }))), editor: screen.note, layout: wide }), ui.button({ id: 'item.publish.go', label: 'Go live', icon: state.canPublish ? 'check' : 'lock', size: 'lg', tone: 'success', layout: wide, disabled: !state.canPublish, onPress: () => { void goLive.go(session, screen.note.snapshot().value); } })] : [] : [ui.text('You may look at everything. To change items you need the right for it.', { wrap: true, layout: wide })]),
    ui.flex({ direction: 'row', gap: 4, width: 'grow', justify: 'end', shrink: 0 }, [...(many > 0 ? [away] : []), ui.button({ id: 'item.publish.before', label: 'Changes before', icon: 'turn', size: 'sm', onPress: () => screen.toggle('before') })])]);
}

/** What went live before, and what taking one of it back would do. */
export function itemsBeforeWindow(screen: ItemScreen, session: ItemSession): UiElement {
  const { goLive, app } = screen, { studio } = ui, history = session.model.history(), waiting = session.changes.length, small = app.root.viewport.height < 400, chosen = history.find(({ revision }) => revision === goLive.chosen) ?? null;
  const when = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const back = ((): readonly DefinitionDiff[] | null => { if (!chosen) return []; try { return session.model.previewRevision(chosen.revision, 'restore_inverse').diffs; } catch { return null; } })();
  const gone = wipedOut(back ?? []);
  return ui.window({ id: 'item.before', title: 'Changes before', frame: 'notice', onClose: () => { goLive.chosen = null; screen.toggle('before'); }, layout: { width: uiFixed(WIDE), gap: 6 }, children: [
    history.length === 0 ? ui.text('Nothing has gone live before.') : ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(small ? 3 : 5, history.length) * 26) }, history.slice(0, 60).map(entry => studio.row({ id: `item.before.${entry.revision}`, label: entry.note || `Change ${entry.revision}`, words: `Change ${entry.revision}, ${when(entry.occurredAt)}`, picture: { icon: 'turn' }, chosen: chosen?.revision === entry.revision, onPress: () => { goLive.chosen = entry.revision; goLive.sure = false; app.refresh(); } }))),
    ...(chosen === null ? [studio.quiet('Press one to see what taking it back would do.', { layout: wide })] : back === null ? [ui.text('This one cannot be read here any more.', { wrap: true, layout: wide })] : back.length === 0 ? [ui.text('Everything is already as it was before it.', { wrap: true, layout: wide })] : [ui.heading('Taking it back'), changeRows(screen, session, back, 'item.back', false, small ? 2 : 4), ...(gone.length > 0 ? [ui.text(`${gone.slice(0, 2).join(' and ')}${gone.length > 2 ? ` and ${gone.length - 2} more` : ''} would be gone, and players may carry ${gone.length === 1 ? 'it' : 'them'}. Take the recipe and the shops away instead.`, { wrap: true, layout: wide })] : [])]),
    ...(goLive.error ? [bad(goLive.error)] : []), ...(waiting > 0 ? [ui.text(`Your own ${count(waiting, 'change waits', 'changes wait')}. Go live with them or throw them away first.`, { wrap: true, layout: wide })] : []),
    row([ui.button({ id: 'item.before.done', label: 'Close', size: 'lg', layout: wide, onPress: () => { goLive.chosen = null; screen.toggle('before'); } }),
      ui.button({ id: 'item.before.back', label: goLive.sure ? 'Yes, take it back' : 'Take it back', icon: 'turn', size: 'lg', tone: 'success', layout: wide, disabled: !chosen || !back?.length || gone.length > 0 || waiting > 0 || !screen.writable || goLive.sending, onPress: () => { if (!chosen) return; if (!goLive.sure) { goLive.sure = true; app.refresh(); return; } goLive.sure = false; void goLive.takeBack(session, chosen.revision, chosen.note || `Change ${chosen.revision}`); } })])] });
}
