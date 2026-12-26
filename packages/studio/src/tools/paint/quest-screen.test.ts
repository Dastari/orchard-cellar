import { bootstrapContentDefinitions, buildContentRegistry, contentDefinitionTransportValue, CONTENT_FIELD_SCHEMAS, contentReferenceIndex, definitionSlug } from '@orchard/sim';
import { testScene, type QuestContentDefinition } from '@orchard/sim/quest-engine';
import { ui, UiRoot, type UiElement } from '@orchard/ui/studio';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import { ASKED } from '../quests/board.js';
import { onto, questChangeWords } from '../quests/changes.js';
import { QUEST_BLOCKS } from '../quests/desk.js';
import { newQuest } from '../quests/edit.js';
import { ownTalks, writeOwnTalk } from '../quests/own-talk.js';
import { removeTalk } from '../quests/talk.js';
import type { StudioFrameApp } from './app.js';
import { wipedOut } from './content-publish.js';
import { QuestScreen } from './quest-screen.js';
import { TalkSession } from './talk-session.js';

const DEFINITIONS = bootstrapContentDefinitions(), HEAD = createItemsContentHeadSnapshot(DEFINITIONS, 4n), { registry } = buildContentRegistry(DEFINITIONS.map(entry => ({ id: entry.id, kind: entry.kind, slug: definitionSlug(entry.id) ?? undefined, json: contentDefinitionTransportValue(entry) })));
const IDS = [...registry.quests.keys()], CODE = /\b(?:item|npc|quest|recipe|spell|statistic|crop|dialogue):|Centi|undefined|NaN/u;
/** The page with a draft behind it, on a screen of this size, without a world. */
function desk(width = 960, height = 540, access: 'write' | 'read_only' = 'write') {
  const publish = vi.fn(async () => undefined), kept = new Map<string, string>(), root = new UiRoot({ scale: 1, label: 'Test' }); root.resize(width, height);
  const app = { root, registry, refresh: vi.fn(), goTo: vi.fn(), pictures: { item: (id: string) => ({ item: id, art: {} }), items: {}, asset: () => undefined, frame: () => undefined, person: () => undefined }, controller: { tools: { resolve: () => ({ access }) }, session: { snapshot: () => ({ role: 'owner' }) } }, backdrop: () => ui.flex({}), map: { backdrop: () => ui.flex({}), places: () => [{ name: 'Lighthouse', words: 'The east quay', at: { tileX: 201, tileY: 384 } }] } };
  const model = createItemsTool({ access, head: HEAD, history: [] as ContentRevisionRecord[], kinds: ['npc', 'dialogue', 'quest', 'place'], persistence: { load: key => kept.get(key) ?? null, save: (key, value) => { kept.set(key, value); }, remove: key => { kept.delete(key); } }, createPublishAdapter: () => ({ publishContentChangeSet: publish, restoreContentRevision: vi.fn(async () => undefined) }) }), session = new TalkSession(model, () => undefined);
  const screen = new QuestScreen(app as unknown as StudioFrameApp); vi.spyOn(screen, 'session', 'get').mockReturnValue(session);
  let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.page(); root.mount(shown); root.arrange(); return root.entries().map(({ element }) => element); };
  return { root, screen, session, model, publish, kept, show, quest: () => screen.quest()! };
}
const said = (elements: readonly UiElement[]) => elements.flatMap(element => [element.props['label'], element.props['text'], element.props['ariaLabel']]).filter((words): words is string => typeof words === 'string');

describe('the page of a quest', () => {
  it.each(IDS)('%s opens with every card and line, is in order, and says no code', id => {
    for (const [width, height, access] of [[640, 360, 'write'], [960, 540, 'read_only'], [1706, 610, 'write']] as const) { const { screen, show } = desk(width, height, access), quest = registry.quests.get(id)!;
      const open = [() => screen.show(id), () => screen.show(id, 'facts'), () => screen.show(id, 'talk'), () => screen.show(id, 'try'), () => screen.show(id, 'check'), ...quest.stages.flatMap(stage => (['goals', 'talk', 'happens', 'ways'] as const).map(tab => () => { screen.show(id); screen.open(stage.id, tab); })), ...quest.endings.map(ending => () => { screen.show(id); screen.open(ending.id); }), ...quest.stages.flatMap(stage => stage.lines.map(line => () => { screen.show(id); screen.open(line.id); }))];
      for (const part of open) { part(); for (const words of said(show())) expect(words, id).not.toMatch(CODE); }
      screen.show(id); const page = show(); expect(page.filter(element => element.id?.startsWith('quest.board.card.'))).toHaveLength(1 + quest.stages.length + quest.endings.length); expect(screen.played(quest).faults).toEqual([]); }
  });
  it.each(IDS)('%s can be changed: its words, its goals, what it pays, a stage more, and every change can be taken back', id => {
    const { screen, session, quest } = desk(), was = registry.quests.get(id)!, first = was.stages[0]!; screen.show(id);
    const edit = (screen as unknown as { desk: { edit(name: string, value: QuestContentDefinition): boolean } }).desk;
    expect(edit.edit('name of the quest', { ...quest(), title: 'Another name' })).toBe(true); expect(edit.edit('money', { ...quest(), endings: quest().endings.map(ending => ({ ...ending, reward: { experience: [], items: [], ...ending.reward, bronze: 777 } })) })).toBe(true);
    QUEST_BLOCKS.find(block => block.id === 'talk')!.make(screen.desk, goal => { edit.edit('new goal', { ...quest(), stages: quest().stages.map(stage => stage.id === first.id ? { ...stage, goals: [...stage.goals, goal] } : stage) }); }); screen.desk.picking!.pick('npc:marlow');
    expect(quest().stages[0]!.goals).toHaveLength(first.goals.length + 1); expect(screen.played(quest()).faults).toEqual([]); expect(session.model.snapshot().validation.errors).toEqual([]); expect(session.changes.map(change => change.id)).toEqual([id]);
    while (session.undoName !== null) session.undo(); expect(session.changes).toEqual([]); expect(quest()).toEqual(was);
  });
  it('does not take changes from somebody who may only look', () => { const { screen, show } = desk(960, 540, 'read_only'); screen.show('quest:marlow_first_bottle'); screen.open(screen.quest()!.stages[0]!.id, 'goals'); for (const element of show()) if (/^quest[.](?:block|stage[.]new|new)/u.test(element.id ?? '')) expect(element.disabled, element.id).toBe(true); });
  it('joins a new stage by pulling a line into the open, and keeps the draft on this computer', () => {
    const { screen, show, kept, quest, session } = desk(); screen.show('quest:fisherman_first_catch'); const board = () => show().find(element => element.id === 'quest.board')!; expect(board()).toBeDefined();
    screen.open(quest().start); show(); expect(session.undoName).toBeNull();
    screen.desk.edit('words', { ...quest(), summary: 'Another summary.' }); expect([...kept.keys()]).toHaveLength(1); expect(session.undoName).toBe('words');
  });
  it('shows what everybody can read of a quest that keeps its letters back, and says nothing of it for the others', () => {
    const { screen, show, quest, session } = desk(); screen.show('quest:fisherman_first_catch', 'check'); expect(said(show())).not.toContain('Everybody can read this');
    const made = writeOwnTalk(newQuest('quest:a_loaf_for_marlow', 'A Loaf for Marlow', quest().giver, 'Somebody'), { offer: true, handIn: true }); expect(screen.desk.edit('new quest', made)).toBe(true); expect(session.definitions.has(made.id)).toBe(true); screen.show(made.id, 'check');
    const page = show(), words = [...said(page), ...page.map(({ label }) => label)]; for (const open of ['Everybody can read this', `The title: ${made.title}`, `The summary: ${made.summary}`, `A goal: ${made.stages[0]!.goals[0]!.label}`]) expect(words).toContain(open); expect(words.join(' ')).not.toContain('I would like to do that');
  });
  it('shows a road on the board, and walks the quest by hand', () => {
    const { screen, show, quest } = desk(); screen.show('quest:marlow_first_bottle', 'check'); screen.road = new Set([ASKED, ...quest().stages[0]!.lines.map(({ id }) => id)]); expect(show().length).toBeGreaterThan(10); screen.show('quest:marlow_first_bottle', 'try'); expect(said(show()).some(words => words.startsWith('Hand it in'))).toBe(false);
  });
});

describe('every block on the shelf', () => {
  it.each(QUEST_BLOCKS.map(({ id }) => id))('%s makes a goal that can be done', id => {
    const { screen, quest } = desk(), block = QUEST_BLOCKS.find(entry => entry.id === id)!; screen.show('quest:fisherman_first_catch'); block.make(screen.desk, goal => { screen.desk.edit('new goal', { ...quest(), stages: quest().stages.map(stage => ({ ...stage, goals: [...stage.goals, goal] })) }); });
    let asked = 0; for (let picking = screen.desk.picking; picking; picking = screen.desk.picking === picking ? null : screen.desk.picking) { asked += 1; expect(picking.all.length).toBeGreaterThan(0); for (const { name, words } of picking.all) expect(`${name} ${words ?? ''}`).not.toMatch(CODE); picking.pick(picking.all[0]!.id); }
    expect(asked).toBe(id === 'give' ? 2 : 1); const made = quest().stages[0]!.goals.at(-1)!; expect(made.label).not.toMatch(/^-$|_/u); expect(quest().stages[0]!.goals).toHaveLength(2);
    // The first thing of the list may be one that nobody can get.
    if (id !== 'bring' && id !== 'give') expect(screen.played(quest()).faults).toEqual([]);
  });
  it('counted work can be asked for at one place, and anywhere again', () => {
    const { screen, quest, show } = desk(); screen.show('quest:fisherman_first_catch'); const stage = quest().stages[0]!.id;
    QUEST_BLOCKS.find(({ id }) => id === 'defeat')!.make(screen.desk, goal => { screen.desk.edit('new goal', { ...quest(), stages: quest().stages.map(entry => entry.id === stage ? { ...entry, goals: [...entry.goals, goal] } : entry) }); }); screen.desk.picking!.pick('*');
    const goal = () => quest().stages[0]!.goals.at(-1)!; expect(goal()).toEqual({ id: 'enemies_defeated', kind: 'statistic', label: 'Defeat any enemy', statisticKind: 'enemies_defeated', subjectKind: '', anySubject: true, count: 1 });
    const press = (part: string) => { screen.open(stage, 'goals'); screen.desk.open = `quest.goal.${stage}.enemies_defeated`; const found = show().find(({ id }) => id?.endsWith(part)); expect(found, part).toBeDefined(); screen.app.root.focus.set(found!); screen.app.root.key({ key: 'Enter' } as KeyboardEvent); };
    const choose = (part: string, name: string) => { press(part); const { all, pick } = screen.desk.picking!; pick(all.find(entry => entry.name === name)!.id); };
    choose('.at', 'The Moss Stone'); expect(goal()).toMatchObject({ place: 'place:moss_stone', anySubject: true }); choose('.what', 'Cinder Skull'); expect(goal()).toMatchObject({ place: 'place:moss_stone', subjectKind: 'cinder_skull' }); expect(goal()).not.toHaveProperty('anySubject');
    choose('.at', 'Anywhere'); expect(goal()).not.toHaveProperty('place'); expect(screen.played(quest()).faults).toEqual([]);
  });
});

describe('named places', () => {
  const GO = { id: 'go', kind: 'location', label: 'Go to a spot', spaceId: 0, x: 300 * 256 + 128, y: 310 * 256 + 128, radiusFixed: 5 * 256 } as const;
  const withGoal = () => { const made = desk(), { screen, quest } = made, first = () => quest().stages[0]!; screen.show('quest:fisherman_first_catch'); screen.desk.edit('new goal', { ...quest(), stages: quest().stages.map(stage => stage.id === first().id ? { ...stage, goals: [...stage.goals, GO] } : stage) }); screen.open(first().id, 'goals'); screen.desk.open = `quest.goal.${first().id}.go`; return { ...made, goal: () => first().goals.at(-1)! }; };
  it('come first in the list, by the name players read', () => {
    const { screen, quest } = desk(); screen.show('quest:fisherman_first_catch'); QUEST_BLOCKS.find(({ id }) => id === 'go')!.make(screen.desk, goal => { screen.desk.edit('new goal', { ...quest(), stages: quest().stages.map(stage => ({ ...stage, goals: [...stage.goals, goal] })) }); });
    expect(screen.desk.picking!.all.slice(0, registry.places.size).map(({ name }) => name).sort()).toEqual([...registry.places.values()].map(({ name }) => name).sort()); screen.desk.picking!.pick(screen.desk.picking!.all.find(({ name }) => name === 'The Middle Stone')!.id);
    expect(quest().stages[0]!.goals.at(-1)).toEqual({ id: 'go', kind: 'location', label: 'Go to The Middle Stone', place: 'place:middle_stone' }); expect(screen.played(quest()).faults).toEqual([]);
  });
  it('a spot can be given a name, and is a place from then on that every quest can use', () => {
    const { screen, session, show, goal } = withGoal(); expect(show().some(({ id }) => id?.endsWith('.go.called'))).toBe(true); expect(screen.desk.newPlace("Bell's End!", GO)).toBe('place:bells_end');
    expect(session.definitions.get('place:bells_end')).toEqual({ id: 'place:bells_end', kind: 'place', schemaVersion: 1, name: "Bell's End!", space: 'space:island', at: { tileX: 300, tileY: 310 }, radius: 5, shown: 'found' }); expect(screen.desk.newPlace("Bell's End!", GO)).toBe('place:bells_end_2');
    expect(goal()).toEqual(GO); expect(screen.desk.newPlace('!!', GO)).toBeNull();
  });
  it('are moved in the place, not in the quest', () => {
    const { screen, session, show, quest } = desk(); screen.show('quest:hearth_willowharbour_arrival'); const stage = quest().stages[0]!, was = quest(); screen.open(stage.id, 'goals'); screen.desk.open = `quest.goal.${stage.id}.reach_harbour`;
    const page = show(), more = page.find(({ id }) => id === 'quest.place.willowharbour_landing.near.more')!; expect(said(page)).toContain('Willowharbour landing'); screen.app.root.focus.set(more); screen.app.root.key({ key: 'Enter' } as KeyboardEvent);
    expect(session.definitions.get('place:willowharbour_landing')).toMatchObject({ radius: 9 }); expect(quest()).toEqual(was); expect(session.changes.map(({ id }) => id)).toEqual(['place:willowharbour_landing']);
  });
  it('can be asked for at a way: only while the player is there', () => {
    const { screen } = desk(), pick = vi.fn(); screen.show('quest:fisherman_first_catch'); screen.desk.pick(screen.desk.aCondition('What must be so?', '', pick)); screen.desk.picking!.pick('place'); expect(screen.desk.picking!.all).toHaveLength(registry.places.size); screen.desk.picking!.pick(screen.desk.picking!.all.find(({ name }) => name === "Farmer Bob's farm")!.id);
    expect(pick).toHaveBeenCalledWith({ inPlace: 'place:bob_farm' }); expect(screen.desk.words.condition({ inPlace: 'place:bob_farm' })).toBe("is at Farmer Bob's farm");
  });
});

describe('quests from "I am done" to "everybody has it"', () => {
  it('does not go live while a player could get stuck, and goes live under the names of what was changed', async () => {
    const { screen, session, publish, quest, model, show } = desk(); screen.show('quest:fisherman_first_catch'); const good = quest(); screen.desk.edit('way taken away', { ...good, stages: good.stages.map(stage => ({ ...stage, lines: [] })) }); expect(screen.unready()).toEqual([expect.objectContaining({ id: good.id })]);
    screen.toggle('publish'); expect(show().find(element => element.id === 'quest.publish.go')?.disabled).toBe(true); session.undo(); screen.desk.edit('name of the quest', { ...good, title: 'The First Fish' }); expect(show().find(element => element.id === 'quest.publish.go')?.disabled).toBe(false); expect(questChangeWords(session.changes[0]!)).toBe('Words');
    await screen.goLive.go(session, ''); expect(publish).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 4n, note: 'The First Fish', deletes: '[]' })); expect(screen.goLive.sending).toBe(true); expect(screen.news).toBeNull();
    model.receiveHead(createItemsContentHeadSnapshot(DEFINITIONS.map(entry => entry.id === good.id ? { ...entry, title: 'The First Fish' } as typeof entry : entry), 5n)); screen.goLive.arrived(); expect(screen.goLive.sending).toBe(false); expect(screen.news?.title).toBe('It is live');
  });
  it('does not go live while nobody speaks of a quest, and says which one', () => {
    const { screen, session, show, quest } = desk(); screen.show('quest:fisherman_first_catch'); const giver = quest().giver, dialogue = session.person(giver)!.dialogue; expect(session.change('answer taken away', [removeTalk(session.talk(dialogue)!, quest().id)])).toBe(true);
    screen.toggle('publish'); const page = show(), go = page.find(element => element.id === 'quest.publish.go')!; expect(session.model.snapshot().validation.errors).toEqual([]); expect(go.disabled).toBe(true); expect(page.some(element => element.id === `quest.publish.mend.${quest().id}`)).toBe(true);
    screen.unready()[0]!.show(); expect(screen.job).toBe('check'); expect(said(show())).toContain('Write the letters'); session.undo(); screen.desk.edit('name of the quest', { ...quest(), title: 'The First Fish' }); screen.toggle('publish'); expect(show().find(element => element.id === 'quest.publish.go')?.disabled).toBe(false);
  });
  it('writes the talk of a new quest into the quest, and opens every letter and answer of it', () => {
    const { screen, show, quest, session, root } = desk(); screen.show('quest:fisherman_first_catch'); const made = newQuest('quest:a_loaf_for_marlow', 'A Loaf for Marlow', quest().giver, 'Somebody'); expect(screen.desk.edit('new quest', made)).toBe(true); screen.show(made.id, 'check'); show();
    const press = (id: string) => { const element = show().find(entry => entry.id === id); expect(element, id).toBeDefined(); expect(element!.disabled, id).toBe(false); root.focus.set(element!); expect(root.key({ key: 'Enter' }), id).toBe(true); }; press('quest.mend.talk'); expect(screen.job).toBe('talk'); expect(screen.played(quest()).faults).toEqual([]); expect(session.changes.map(({ id }) => id)).toEqual([made.id]);
    for (const { talk } of ownTalks(quest())) for (const page of talk.pages) for (const answer of [undefined, ...page.answers ?? []]) { screen.show(made.id, 'talk'); screen.talks.go({ talk: talk.id, page: page.id, ...(answer ? { answer: answer.id } : {}) }); const words = said(show()); expect(words.join('|')).toContain(answer ? 'Back to the letter' : 'All talk'); for (const word of words) expect(word).not.toMatch(CODE); }
    const { talk } = ownTalks(quest())[0]!; screen.talks.go({ talk: talk.id, page: talk.pages[0]!.id, answer: 'no' }); screen.back(); expect(screen.talks.spot).toEqual({ talk: talk.id, page: talk.pages[0]!.id }); press(`quest.say.${talk.id}.request.answer.add`); expect(quest().offer!.pages[0]!.answers).toHaveLength(3); expect(screen.talks.spot?.answer).toBe('answer');
    screen.back(); screen.back(); expect(screen.job).toBe('talk'); expect(screen.talks.spot).toBeNull(); screen.back(); expect(screen.job).toBe('board');
  });
  it('does not take back a change that made a quest', () => { const quest = registry.quests.get('quest:fisherman_first_catch')!; expect(wipedOut([{ id: quest.id, definitionKind: 'quest', kind: 'delete', before: quest, changedPaths: [] } as never], 'quest')).toEqual([quest.title]); });
});

it('the rewards of a quest are found from the item', () => {
  const uses = contentReferenceIndex(CONTENT_FIELD_SCHEMAS, DEFINITIONS); for (const quest of registry.quests.values()) for (const ending of quest.endings) for (const { item } of ending.reward?.items ?? []) expect(uses.get(item)?.some(({ sourceId, path }) => sourceId === quest.id && path.includes('reward')), `${quest.id} ${item}`).toBe(true);
});

describe('words typed while something else is changed', () => {
  const was = registry.quests.get('quest:farmer_bob_fast_strawberries')!, stage = was.stages[0]!, goals = (make: (goals: typeof stage.goals) => typeof stage.goals): QuestContentDefinition => ({ ...was, stages: was.stages.map(entry => entry.id === stage.id ? { ...entry, goals: make(entry.goals) } : entry) });
  it('stay when an older reading is changed somewhere else', () => {
    const typed = { ...was, title: 'Berries' }, more = goals(all => [...all, { ...all[0]!, id: 'again' }]), told = goals(all => all.map((goal, index) => index === 0 ? { ...goal, label: 'Pick them' } : goal));
    expect(onto(was, more, typed)).toEqual({ ...more, title: 'Berries' }); expect(onto(was, more, told).stages[0]!.goals.map(({ id, label }) => [id, label])).toEqual([[stage.goals[0]!.id, 'Pick them'], ...stage.goals.slice(1).map(({ id, label }) => [id, label]), ['again', stage.goals[0]!.label]]);
    expect(onto(was, goals(all => all.slice(1)), told).stages[0]!.goals).toHaveLength(stage.goals.length - 1); expect(onto(was, told, more).stages[0]!.goals).toHaveLength(stage.goals.length + 1);
  });
  it('are in the draft before a step is taken back and before a window opens', () => {
    const { screen, session, show, quest } = desk(); screen.show(was.id, 'facts'); show(); const editor = screen.desk.editor(`${was.id}.title`, was.title, title => { screen.desk.edit('name of the quest', { ...was, title }, true, was); }); editor.focus(); editor.setValue('Berries'); expect(quest().title).toBe(was.title);
    screen.toggle('publish'); expect(quest().title).toBe('Berries'); screen.key({ key: 'z', ctrlKey: true } as KeyboardEvent); expect(session.changes).toEqual([]);
  });
});

describe('the page for the scenes of a quest', () => {
  const ID = 'quest:marlow_first_bottle', scene = testScene(0, 20, 30), SPOTS = [{ at: 'scene' }, { at: 'cast', who: 'tester' }, { at: 'cast', who: 'lamp' }, { at: 'moment', step: 'good' }, { at: 'move', step: 'good', index: 0 }, { at: 'move', step: 'm6', index: -1 }] as const;
  /** The page with the test scene in the first stage of a quest. */
  function staged(width = 960, height = 540, access: 'write' | 'read_only' = 'write') {
    const page = desk(width, height), { screen } = page, app = screen.app as unknown as Record<string, unknown>, frame = vi.fn(() => 1); vi.stubGlobal('requestAnimationFrame', frame); app['map'] = null; app['art'] = null; app['quests'] = screen; Object.assign(app['pictures'] as object, { somebody: () => undefined });
    screen.show(ID); const quest = screen.quest()!; expect(screen.desk.edit('new scene', { ...quest, stages: quest.stages.map((stage, index) => index ? stage : { ...stage, scene }) })).toBe(true); if (access === 'read_only') vi.spyOn(screen, 'writable', 'get').mockReturnValue(false); screen.show(ID, 'scenes'); page.show();
    const live = { tryScene: vi.fn<(scene: string, path: readonly number[]) => Promise<void>>(async () => undefined), view: () => ({}) }, controller = app['controller'] as Record<string, unknown>; controller['liveAdapter'] = () => live;
    const kept = new Map<string, string>(), back = vi.fn(), game = { back, drafts: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } } };
    return { ...page, app, live, back, kept, scenes: screen.scenes, inGame: () => { app['game'] = game; }, button: (id: string) => page.show().find(element => element.id === id) };
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([[640, 360], [960, 540], [1706, 610]])('opens everything of a scene at %i by %i and says no code', (width, height) => {
    for (const access of ['write', 'read_only'] as const) {
      const { scenes, show, button, root } = staged(width, height, access);
      for (const spot of SPOTS) { scenes.go(spot); const page = show(), words = said(page); for (const text of words) expect(text, JSON.stringify(spot)).not.toMatch(CODE); expect(words).toContain('This is a test.'); expect(page.some(({ id }) => id === 'quest.side')).toBe(true); }
      const line = button('scene.line')!; expect(line.rect.width).toBeGreaterThan(0); expect(line.rect.y + line.rect.height).toBeLessThanOrEqual(root.viewport.height);
      scenes.play(); show(); expect(scenes.playing).toBe(true); expect(button('quest.side')).toBeUndefined(); scenes.stop(); expect(scenes.playing).toBe(false);
    }
  });
  it('plays from the chosen moment, and folds the line away on a small page', () => {
    const small = staged(640, 360), large = staged(960, 540); for (const page of [small, large]) { page.scenes.go({ at: 'moment', step: 'm5' }); page.show(); page.scenes.play(); } expect(small.button('scene.line')).toBeUndefined(); expect(large.button('scene.line')).toBeDefined(); expect(said(large.show()).join()).toContain('Stop');
    large.scenes.stop(); expect(large.scenes.spot).toEqual({ at: 'moment', step: 'm5' });
  });

  it('tries the scene as it lies here, from the chosen moment, and goes back into the game', async () => {
    const { scenes, live, back, kept, inGame, show, session, screen } = staged(); inGame(); scenes.go({ at: 'moment', step: 'bad' }); show(); const before = JSON.stringify([...session.definitions.values()]); await scenes.try();
    expect(live.tryScene).toHaveBeenCalledOnce(); const [text, path] = live.tryScene.mock.calls[0]!; expect(JSON.parse(text)).toMatchObject({ tileX: 20, tileY: 30, cast: [{ id: 'lamp' }, { id: 'tester' }] }); expect(path).toEqual([0, 1, 2, 3, 4, 5, 7]); expect(back).toHaveBeenCalledOnce();
    // The draft is untouched, and nothing goes live.
    expect(JSON.stringify([...session.definitions.values()])).toBe(before); expect(screen.news).toBeNull();
    // Whoever comes back finds it open as they left it.
    scenes.stageId = null; screen.show('quest:fisherman_first_catch'); show(); (screen.app as unknown as { goTo: unknown }).goTo = vi.fn(); scenes.again(); show(); expect([screen.questId, screen.job, scenes.spot]).toEqual([ID, 'scenes', { at: 'moment', step: 'bad' }]); expect(kept.size).toBe(0);
  });
  it('stays in Studio and says why when it cannot be tried', async () => {
    const outside = staged(); await outside.scenes.try(); expect(outside.live.tryScene).not.toHaveBeenCalled(); expect(outside.screen.news!.words).toContain('press F4');
    const refused = staged(); refused.inGame(); for (const [error, words] of [['scene_place_blocked', 'free ground'], ['scene_place_not_there', 'not in the world'], ['Content changed. Reopen the map.', 'has changed'], ['developer_mode_disabled', 'did not let you']] as const) { refused.live.tryScene.mockRejectedValueOnce(new Error(error)); await refused.scenes.try(); expect(refused.screen.news!.words).toContain(words); expect(refused.screen.news!.words).not.toContain('_'); } expect(refused.back).not.toHaveBeenCalled();
    const broken = staged(); broken.inGame(); const quest = broken.quest(); broken.screen.desk.edit('shorter', { ...quest, stages: quest.stages.map((stage, index) => index ? stage : { ...stage, scene: { ...scene, steps: scene.steps.slice(0, 3) } }) }); broken.show(); await broken.scenes.try(); expect(broken.live.tryScene).not.toHaveBeenCalled(); expect(broken.screen.news!.words).toContain('It ends in the dark');
    const looks = staged(960, 540, 'read_only'); expect(looks.button('scene.try')!.disabled).toBe(true);
  });
  it('offers ready clothes when adding somebody even if no NPC has an outfit yet', () => {
    const { scenes, screen, show } = staged();
    scenes.go({ at: 'scene' }); show();
    const before = scenes.current()!.scene.cast.length;
    scenes.panels.addSomebody(scenes.current()!);
    const pick = screen.desk.picking;
    expect(pick).not.toBeNull();
    expect(pick!.all.length).toBeGreaterThan(0);
    pick!.pick(pick!.all[0]!.id);
    show();
    expect(scenes.current()!.scene.cast.length).toBe(before + 1);
    expect(scenes.current()!.scene.cast.at(-1)!.kind).toBe('person');
  });
});
