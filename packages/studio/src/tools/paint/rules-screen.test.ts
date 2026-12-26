import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, definitionSlug, type SupportedContentKind } from '@orchard/sim';
import { ui, UiRoot, type UiElement } from '@orchard/ui/studio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SCOPES } from '../../../../sim/src/studio-scopes.js';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { PEOPLE_DRAFT_KINDS, RULES_DRAFT_KINDS } from '../items/live-model.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import type { StudioFrameApp } from './app.js';
import { ContentSession } from './content-session.js';
import { RULE_FACTS, RULE_GROUPS } from './rules-groups.js';
import { RulesScreen } from './rules-screen.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n), { registry } = buildContentRegistry(DEFINITIONS.map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
const of = (kind: string) => DEFINITIONS.filter(entry => entry.kind === kind && entry.retired !== true);
/** The page with its three drafts behind it, on a screen of this size, without a world. */
function table(width = 960, height = 540, access: 'write' | 'read_only' = 'write', scopes: readonly string[] = CONTENT_SCOPES) {
  const publish = vi.fn(async () => undefined), restore = vi.fn(async () => undefined), root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, height);
  const make = (kinds?: readonly SupportedContentKind[]) => createItemsTool({ access, head: HEAD, ...(kinds ? { kinds } : {}), history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: restore }) }), session = (kinds?: readonly SupportedContentKind[]) => new ContentSession(make(kinds), () => undefined);
  const back = vi.fn(), nameOf = vi.fn((actor: string) => actor === 'a1' ? 'Hetty' : null), tryContent = vi.fn<(draft: { upserts: readonly { id: string }[] }) => boolean>(() => true), items = session(), people = session(PEOPLE_DRAFT_KINDS), rules = session(RULES_DRAFT_KINDS);
  const app = { root, registry, game: { back, tryContent }, refresh: vi.fn(), go: vi.fn(), backdrop: () => ui.flex({}), controller: { liveAdapter: () => ({ view: () => ({ scopes }), nameOf }) }, pictures: { item: (id: string) => ({ item: id, art: {} }), items: {}, asset: () => undefined, frame: () => undefined },
    items: { session: items, show: vi.fn() }, talk: { session: people }, people: { show: vi.fn() }, quests: { unready: () => [], show: vi.fn() } };
  const screen = new RulesScreen(app as unknown as StudioFrameApp); vi.spyOn(screen, 'rules', 'get').mockReturnValue(rules);
  let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.page(); root.mount(shown); root.arrange(); return root.entries().map(({ element }) => element); };
  const press = (id: string) => { const found = show().find(element => element.id === id); if (!found) throw new Error(`no ${id}`); expect(found.disabled, id).not.toBe(true); root.focus.set(found); expect(root.key({ key: 'Enter' }), id).toBe(true); };
  return { screen, items, people, rules, publish, restore, show, press, back, tryContent, nameOf, root };
}
afterEach(() => { vi.useRealTimers(); });

describe('the page of rules', () => {
  it('stands for every kind of rule, at every size, and says no code in what a person reads first', () => {
    for (const [width, height, access] of [[640, 360, 'write'], [960, 540, 'read_only'], [1706, 610, 'write']] as const) { const { screen, show } = table(width, height, access);
      for (const group of RULE_GROUPS) { screen.open(group.id); show(); for (const kind of group.kinds) for (const entry of [of(kind)[0], of(kind).at(-1)]) if (entry) { expect(screen.show(entry.id), entry.id).toBe(true); for (const element of show()) { const said = element.props['label'] ?? element.props['text']; if (typeof said === 'string') expect(said, entry.id).not.toMatch(/undefined|NaN|\[object/u); } } } }
  });
  it('takes one press for a number, says what it was, and undoes it in one step', () => {
    const { screen, people, press, show } = table(), enemy = of('enemy')[0]! as Extract<(typeof DEFINITIONS)[number], { kind: 'enemy' }>; screen.show(enemy.id); press('rules.fact.health.more'); press('rules.fact.health.more');
    expect(people.definitions.get(enemy.id)).toMatchObject({ health: enemy.health + 10 }); expect(show().some(({ label }) => label === `was ${enemy.health}`)).toBe(true); people.undo(); expect(people.changes).toEqual([]);
  });
  it('gives nobody a button for what their rights do not hold', () => {
    const without = CONTENT_SCOPES.filter(scope => scope !== 'actors'), { screen, show } = table(960, 540, 'write', without), enemy = of('enemy')[0]!; screen.show(enemy.id); const steps = show().filter(({ id }) => /^rules[.]fact[.].*[.](less|more)$/u.test(id ?? '')); expect(steps.length).toBeGreaterThan(4); for (const step of steps) expect(step.disabled, step.id).toBe(true);
    const reader = table(960, 540, 'read_only'); reader.screen.show(of('shop')[0]!.id); expect(reader.show().filter(({ id }) => id?.startsWith('rules.offer.')).every(({ disabled }) => disabled)).toBe(true);
  });
  it('changes a price where it is sold, and keeps shop and thing in one draft', () => {
    const { screen, items, press } = table(), shop = of('shop')[0]! as Extract<(typeof DEFINITIONS)[number], { kind: 'shop' }>, id = shop.offers[0]!.item, was = items.definitions.get(id)!; screen.show(shop.id); press(`rules.price.${id}.more`); press(`rules.offer.${shop.offers[1]!.item}.away`);
    expect(items.changes.map(diff => diff.id).sort()).toEqual([id, shop.id].sort()); expect(was.kind).toBe('item');
  });
  it('keeps the draft and never offers to undo a rival publication received before our refusal', async () => {
    const { screen, people, press, publish, back } = table();
    const enemy = of('enemy')[0]!;
    let refuse!: (error: Error) => void;
    publish.mockReturnValueOnce(new Promise<undefined>((_, reject) => { refuse = reject; }));
    screen.show(enemy.id); press('rules.fact.health.more');
    const draft = people.definitions.get(enemy.id);
    screen.toggle('publish'); press('rules.publish.return');
    await vi.waitFor(() => expect(publish).toHaveBeenCalledOnce());
    people.model.receiveHead(createItemsContentHeadSnapshot(DEFINITIONS, 5n));
    screen.goLive.arrived();
    expect(screen.goLive.sending).toBe(true);
    refuse(new Error('revision_conflict'));
    await vi.waitFor(() => expect(screen.goLive.sending).toBe(false));
    expect(screen.goLive.error).toContain('Somebody else');
    expect(screen.goLive.undoable).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(people.definitions.get(enemy.id)).toEqual(draft);
  });
  it.each([false, true])('undo after returning to the game, history missing at press = %s (BUG-252)', async missing => {
    const { screen, people, press, publish, restore, back, show, root, nameOf } = table(), fact = RULE_FACTS.enemy![0]!, enemy = of('enemy')[0]! as Extract<(typeof DEFINITIONS)[number], { kind: 'enemy' }>; screen.show(enemy.id); press(`rules.fact.${fact.path}.more`); const made = people.definitions.get(enemy.id)!; screen.toggle('publish'); press('rules.publish.return');
    await vi.waitFor(() => expect(publish).toHaveBeenCalledOnce()); expect(back).not.toHaveBeenCalled(); expect(screen.goLive.undoable).toBeNull();
    const live = (health: number, revision: bigint) => createItemsContentHeadSnapshot(DEFINITIONS.map(entry => entry.id === enemy.id ? { ...enemy, health } : entry), revision), set = (health: number) => JSON.stringify({ upserts: [{ id: enemy.id, kind: 'enemy', json: JSON.stringify(contentDefinitionTransportValue({ ...enemy, health })) }], deletes: [] });
    people.model.receiveHead(live(enemy.health + 5, 5n)); screen.goLive.arrived(); await vi.waitFor(() => expect(back).toHaveBeenCalledOnce()); expect(made).toMatchObject({ health: enemy.health + 5 });
    // Before the list of changes has come there is nothing to press.
    expect(show().some(({ id }) => id === 'rules.news.undo')).toBe(false);
    people.model.receiveHistory([{ revision: 5n, parentRevision: 4n, contentHash: '', changeSetJson: set(enemy.health + 5), inverseChangeSetJson: set(enemy.health), actor: 'a1', occurredAt: '2026-12-25T03:00:00.000Z', note: 'Stronger' }]);
    if (missing) {
      const undo = show().find(element => element.id === 'rules.news.undo')!;
      root.focus.set(undo);
      people.model.receiveHistory([]);
      expect(root.key({ key: 'Enter' })).toBe(true);
      expect(restore).not.toHaveBeenCalled();
      expect(screen.news).toMatchObject({ state: 'needs', title: 'It was not taken back' });
      expect(screen.news?.words).toContain('history');
      return;
    }
    press('rules.news.undo'); await vi.waitFor(() => expect(restore).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revision: 5n, expectedRevision: 5n, note: 'Stronger taken back' }))); people.model.receiveHead(live(enemy.health, 6n)); screen.goLive.arrived(); await vi.waitFor(() => expect(screen.goLive.sending).toBe(false)); expect(back).toHaveBeenCalledOnce(); expect(screen.news?.words).toContain('as it was before');
    const inverse = { ...people.model.history()[0]!, revision: 6n, parentRevision: 5n, changeSetJson: set(enemy.health), inverseChangeSetJson: set(enemy.health + 5), note: 'Stronger taken back' };
    people.model.receiveHistory([inverse]);
    expect(screen.goLive.undoable?.again).toBe(true);
    press('rules.news.undo');
    await vi.waitFor(() => expect(restore).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 6n, expectedRevision: 6n, note: 'Stronger' })));
    people.model.receiveHead(live(enemy.health + 5, 7n));
    people.model.receiveHistory([{ ...inverse, revision: 7n, parentRevision: 6n, changeSetJson: set(enemy.health + 5), inverseChangeSetJson: set(enemy.health) }]);
    screen.goLive.arrived();
    await vi.waitFor(() => expect(screen.goLive.undoable?.again).toBe(false));
    const shown = screen.goLive.undoable!;
    screen.goLive.select(6n, 7n);
    press(`rules.fact.${fact.path}.more`);
    const draft = people.definitions.get(enemy.id);
    people.model.receiveHead(live(enemy.health + 15, 8n));
    screen.goLive.undo(shown);
    expect(screen.news?.words).toContain('Somebody else');
    await screen.goLive.takeBack(people, 6n, 'Earlier');
    expect(screen.goLive.error).toContain('Somebody else');
    expect(people.model.snapshot().dirty).toBe(true);
    expect(people.definitions.get(enemy.id)).toEqual(draft);
    expect(restore).toHaveBeenCalledTimes(2);
    expect(nameOf).not.toHaveBeenCalled(); screen.toggle('before'); expect(show().some(({ id }) => id?.startsWith('rules.before.'))).toBe(true); expect(nameOf).toHaveBeenCalledWith('a1');
  });
  it('finds a name in every group, not only in the one that is open', () => {
    const { screen, show } = table(), enemy = of('enemy')[0]!; screen.open('shops'); expect(show().some(({ id }) => id === `rules.row.${enemy.id}`)).toBe(false); const field = show().find(({ id }) => id === 'rules.search')!; (field.props['editor'] as { setValue(value: string): void }).setValue(enemy.id); expect(show().some(({ id }) => id === `rules.row.${enemy.id}`)).toBe(true);
  });
  it('shows a draft to its author only, and keeps it', () => {
    const { screen, people, press, publish, tryContent } = table(), enemy = of('enemy')[0]!; screen.show(enemy.id); press('rules.fact.health.more'); screen.toggle('publish'); press('rules.publish.try');
    expect(tryContent).toHaveBeenCalledOnce(); expect(tryContent.mock.calls[0]![0].upserts).toMatchObject([{ id: enemy.id, kind: 'enemy' }]); expect(publish).not.toHaveBeenCalled(); expect(people.changes).toHaveLength(1); expect(screen.panel).toBeNull();
    tryContent.mockReturnValueOnce(false); screen.toggle('publish'); press('rules.publish.try'); expect(screen.goLive.error).toContain('cannot show');
  });
  it('takes the form of every fact a moment after the last key, or at once when one leaves', () => {
    vi.useFakeTimers(); const { screen, rules, show } = table(), object = of('object')[0]!; screen.show(object.id); show(); screen.settle(); expect(rules.changes).toEqual([]); expect(screen.show('item:bread')).toBe(false); expect(screen.show('quest:nothing')).toBe(false);
  });
});
