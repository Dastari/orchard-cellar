import type { SupportedContentDefinition } from '@orchard/sim';
import { ui, uiFixed, type CanvasTextEditor, type UiElement } from '@orchard/ui/studio';
import type { DefinitionDiff } from '../items/contracts.js';
import type { ItemsToolModel } from '../items/model.js';
import { count, row } from './desk.js';

const WIDE = 224, wide = { width: 'grow' } as const;
const REFUSED: readonly (readonly [RegExp, string])[] = [
  [/revision_conflict|draft_not_empty/u, 'Somebody else changed something first. Look at it again.'], [/engine_update_required/u, 'This Studio is older than the world. Load the page again.'], [/publish_unavailable|restore_unavailable|forbidden|not_authorized|required$/u, 'You need the right to publish quests and people.'],
  [/validation_failed/u, 'The world would not read it. Check says what is wrong.'], [/not connected|connection|closed/iu, 'The world did not answer. Try again.'],
];
export const storyRefusal = (error: unknown): string => { const said = error instanceof Error ? error.message : String(error); return REFUSED.find(([code]) => code.test(said))?.[1] ?? said; };

/** The draft as the page uses it. */
export interface StorySession { readonly model: ItemsToolModel; readonly changes: readonly DefinitionDiff[]; throwAway(): void; onTop(mine: boolean): void }
export interface StoryHost { readonly session: StorySession | null; readonly note: CanvasTextEditor; readonly writable: boolean; panel: 'publish' | 'before' | null; news: { readonly title: string; readonly words: string; readonly state: 'ready' | 'needs' } | null; readonly refresh: () => void; readonly toggle: (panel: 'publish' | 'before') => void; readonly show: (quest: string) => void; /** How many quests are not in order, among the changed ones. */ readonly unready: () => readonly { readonly id: string; readonly name: string; readonly many: number }[]; readonly low: () => boolean }

const nameOf = (what: SupportedContentDefinition | undefined, id: string): string => what?.kind === 'quest' ? what.title : what?.kind === 'npc' ? what.displayName : what?.kind === 'dialogue' ? `Talk: ${what.nodes[0]?.speaker ?? id}` : id.replace(/^[a-z]+:/u, '').replaceAll('_', ' ');
const PARTS: readonly (readonly [RegExp, string])[] = [[/[.]goals/u, 'goals'], [/reward|chooseOne/u, 'rewards'], [/[.]lines/u, 'ways on'], [/onStart|onEnter|onAbandon|effects|moments/u, 'what happens'], [/^title|summary|[.]title|[.]text/u, 'words'], [/^giver|prerequisites|offerWhen/u, 'who asks, and when'], [/nodes/u, 'letters'], [/questGiver/u, 'quests of this person']];
/** What a change does, in a line. */
export function storyWords(diff: DefinitionDiff): string {
  if (diff.kind === 'create') return 'New'; if (diff.kind === 'delete') return 'Taken away'; const was = diff.before, now = diff.after;
  if (was?.kind === 'quest' && now?.kind === 'quest' && was.stages.length !== now.stages.length) return `${count(now.stages.length, 'stage')}, was ${was.stages.length}`;
  const words = new Set(diff.changedPaths.map(path => PARTS.find(([part]) => part.test(path.replace(/^\$[.]?/u, '')))?.[1] ?? 'other facts')), said = [...words].join(', '); return `${said[0]!.toUpperCase()}${said.slice(1)}`;
}
export const storyNames = (diffs: readonly DefinitionDiff[]): string => { const names = [...new Set(diffs.map(diff => nameOf(diff.after ?? diff.before, diff.id)))]; return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '); };
/** Quests that taking a change back would delete: players may be in them. */
export const questsGone = (diffs: readonly DefinitionDiff[]): readonly string[] => diffs.flatMap(diff => diff.kind === 'delete' && diff.before?.kind === 'quest' ? [diff.before.title] : []);

/** Sending the changes to everybody, and taking an earlier one back. It is live when the world shows it, not when it was sent. */
export class StoryGoLive {
  sending = false; error: string | null = null; sure = false; chosen: bigint | null = null; #waits: bigint | null = null;
  constructor(readonly host: StoryHost) {}
  async #send(model: ItemsToolModel, send: () => Promise<unknown>): Promise<void> {
    this.sending = true; this.error = null; this.#waits = model.snapshot().headRevision; this.host.refresh();
    try { await send(); this.arrived(); } catch (error: unknown) { this.sending = false; this.#waits = null; this.error = storyRefusal(error); } this.host.refresh();
  }
  go({ model, changes }: StorySession, words: string): Promise<void> { return this.#send(model, () => model.publish(`quests.${crypto.randomUUID()}`, words.trim() || storyNames(changes))); }
  takeBack({ model }: StorySession, revision: bigint, words: string): Promise<void> { return this.#send(model, () => model.restoreRevision(revision, `quests.${crypto.randomUUID()}`, `${words} taken back`.slice(0, 480))); }
  arrived(): void {
    if (this.#waits === null) return; const { host } = this, state = host.session?.model.snapshot(); if (!state || state.headRevision === this.#waits || state.dirty) return;
    this.#waits = null; this.sending = false; this.chosen = null; host.note.setValue(''); host.panel = null; host.news = { state: 'ready', title: 'It is live', words: 'Players in these quests go on from where they are.' }; host.refresh();
  }
}

const bad = (words: string): UiElement => ui.studio.note({ id: 'quest.publish.error', state: 'refused', width: WIDE, title: 'Not live', words });
const rows = (host: StoryHost, diffs: readonly DefinitionDiff[], id: string, open: boolean, most: number): UiElement => ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(most, Math.max(1, diffs.length)) * 26) }, diffs.slice(0, 200).map((diff, index) => { const what = diff.after ?? diff.before;
  return ui.studio.row({ id: `${id}.${index}`, label: nameOf(what, diff.id), words: storyWords(diff), picture: { icon: what?.kind === 'quest' ? 'list' : 'info' }, ...(open && what?.kind === 'quest' ? { after: 'Show', onPress: () => host.show(what.id) } : {}) }); }));
const windowOf = (host: StoryHost, panel: 'publish' | 'before', title: string, children: UiElement[]) => ui.window({ id: `quest.${panel}`, title, frame: 'notice', onClose: () => host.toggle(panel), layout: { width: uiFixed(WIDE), gap: 6 }, children });

export function questPublishWindow(host: StoryHost, session: StorySession, goLive: StoryGoLive): UiElement {
  const state = session.model.snapshot(), many = state.diffs.length, { conflict } = state, faults = state.validation.errors, unready = host.unready(), ready = faults.length === 0 && unready.length === 0;
  if (goLive.sending) return windowOf(host, 'publish', 'Publish', [ui.heading('Going live'), ui.text('The world reads it and gives it to everybody.', { wrap: true, layout: wide })]);
  const away = ui.button({ id: 'quest.publish.away', label: goLive.sure ? 'Yes, throw away' : 'Throw away', icon: 'cross', tone: goLive.sure ? 'danger' : 'neutral', size: 'sm', onPress: () => { if (!goLive.sure) { goLive.sure = true; host.refresh(); return; } goLive.sure = false; host.panel = null; session.throwAway(); } });
  if (conflict) { const both = conflict.overlappingIds.length; return windowOf(host, 'publish', 'Publish', [ui.heading('Somebody else went live first'), ui.text(both === 0 ? 'You did not touch the same things. Put yours on top and go live.' : `${count(both, 'thing was', 'things were')} changed by both of you. Whose stays?`, { wrap: true, layout: wide }),
    ...(both === 0 ? [ui.button({ id: 'quest.publish.top', label: 'Put mine on top', tone: 'success', size: 'lg', layout: wide, onPress: () => session.onTop(true) })] : [row([ui.button({ id: 'quest.publish.theirs', label: 'Theirs', size: 'lg', layout: wide, onPress: () => session.onTop(false) }), ui.button({ id: 'quest.publish.mine', label: 'Mine', size: 'lg', tone: 'primary', layout: wide, onPress: () => session.onTop(true) })])]), away]); }
  return windowOf(host, 'publish', 'Publish', [ui.heading(many === 0 ? 'Nothing has changed' : `${count(many, 'change')} to quests`), ...(many === 0 ? [ui.text('Change something first.')] : [rows(host, state.diffs, 'quest.publish', true, host.low() ? 3 : 6),
    ui.fact({ icon: ready ? 'check' : 'warn', name: ready ? 'Every road leads to an ending' : 'Something to mend first', value: ready ? 'Good' : 'Closed', tone: ready ? 'good' : 'bad' }), ...unready.slice(0, 2).map(({ id, name, many: wrong }) => ui.studio.row({ id: `quest.publish.mend.${id}`, label: name, words: `${count(wrong, 'thing')} to mend`, picture: { icon: 'warn' }, after: 'Show', onPress: () => host.show(id) })),
    ...(unready.length === 0 ? faults.slice(0, 2).map(({ message }) => ui.text(message, { wrap: true, layout: wide })) : [])]),
    ...(goLive.error ? [bad(goLive.error)] : []), ...(state.engineGate === 'requires_update' ? [bad('This Studio is older than the world. Load the page again.')] : []),
    ...(!host.writable ? [ui.text('You may look at everything. To change quests you need the right for it.', { wrap: true, layout: wide })] : many === 0 ? [] : [ui.input({ id: 'quest.publish.note', label: 'Its name in the list', placeholder: storyNames(state.diffs), editor: host.note, layout: wide }), ui.button({ id: 'quest.publish.go', label: 'Go live', icon: state.canPublish && ready ? 'check' : 'lock', size: 'lg', tone: 'success', layout: wide, disabled: !state.canPublish || !ready, onPress: () => { void goLive.go(session, host.note.snapshot().value); } })]),
    ui.flex({ direction: 'row', gap: 4, width: 'grow', justify: 'end', shrink: 0 }, [...(many > 0 ? [away] : []), ui.button({ id: 'quest.publish.before', label: 'Changes before', icon: 'turn', size: 'sm', onPress: () => host.toggle('before') })])]);
}

/** What went live before in quests and talk, and what taking one of it back would do. */
export function questsBeforeWindow(host: StoryHost, session: StorySession, goLive: StoryGoLive): UiElement {
  const { studio } = ui, touches = (json: string) => /"kind":\s*"(?:quest|dialogue|npc)"|"(?:quest|dialogue|npc):/u.test(json), history = session.model.history().filter(({ changeSetJson }) => touches(changeSetJson)), chosen = history.find(({ revision }) => revision === goLive.chosen) ?? null, waiting = session.changes.length, low = host.low();
  const back = ((): readonly DefinitionDiff[] | null => { if (!chosen) return []; try { return session.model.previewRevision(chosen.revision, 'restore_inverse').diffs; } catch { return null; } })(), gone = questsGone(back ?? []), when = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return windowOf(host, 'before', 'Changes before', [
    history.length === 0 ? ui.text('No quest has gone live from here before.', { wrap: true, layout: wide }) : ui.scrollArea({ width: 'grow', height: uiFixed(Math.min(low ? 3 : 5, history.length) * 26) }, history.slice(0, 60).map(entry => studio.row({ id: `quest.before.${entry.revision}`, label: entry.note || `Change ${entry.revision}`, words: `Change ${entry.revision}, ${when(entry.occurredAt)}`, picture: { icon: 'turn' }, chosen: chosen === entry, onPress: () => { goLive.chosen = entry.revision; goLive.sure = false; host.refresh(); } }))),
    ...(chosen === null ? [studio.quiet('Press one to see what taking it back would do.', { layout: wide })] : back === null ? [ui.text('This one cannot be read here any more.', { wrap: true, layout: wide })] : back.length === 0 ? [ui.text('Everything is already as it was before it.', { wrap: true, layout: wide })] : [ui.heading('Taking it back'), rows(host, back, 'quest.back', false, low ? 2 : 4), ...(gone.length ? [ui.text(`${gone.slice(0, 2).join(' and ')} would be gone, and players may be in the middle of it.`, { wrap: true, layout: wide })] : [])]),
    ...(goLive.error ? [bad(goLive.error)] : []), ...(waiting > 0 ? [ui.text(`Your own ${count(waiting, 'change waits', 'changes wait')}. Go live with them or throw them away first.`, { wrap: true, layout: wide })] : []),
    row([ui.button({ id: 'quest.before.done', label: 'Close', size: 'lg', layout: wide, onPress: () => { goLive.chosen = null; host.toggle('before'); } }), ui.button({ id: 'quest.before.back', label: goLive.sure ? 'Yes, take it back' : 'Take it back', icon: 'turn', size: 'lg', tone: 'success', layout: wide, disabled: !chosen || !back?.length || gone.length > 0 || waiting > 0 || !host.writable || goLive.sending, onPress: () => { if (!chosen) return; if (!goLive.sure) { goLive.sure = true; host.refresh(); return; } goLive.sure = false; void goLive.takeBack(session, chosen.revision, chosen.note || `Change ${chosen.revision}`); } })])]);
}
