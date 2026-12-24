import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from '../content/bootstrap-registry.js';
import type { SupportedContentDefinition } from '../content/definitions.js';
import { questDefinitionIssues } from '../content/quest-check.js';
import { parseQuestDefinition, type QuestContentDefinition } from '../content/quest-definition.js';
import { sealQuest } from '../content/quest-letters.js';
import type { QuestScene } from '../content/quest-scene.js';
import { questGraphFromContent } from './content.js';
import { endSceneInQuest, startQuest } from './engine.js';
import type { QuestFacts } from './conditions.js';
import { openQuestScene, questSceneMayBegin, readQuestScene } from './scene-content.js';
import { testScene } from './test-scene.js';

const scene = testScene(0, 20, 30), nothing: () => undefined = () => undefined;
/** The test scene in a made-up quest. Each answer ends it in its own way, and silence too. */
const ending = (kept: QuestScene = scene): QuestScene => ({ ...kept, steps: kept.steps.map((step) => ['good', 'bad', 'quiet'].includes(step.id ?? '') ? { ...step, next: null, ends: `end_${step.id!}`, does: [...step.does, { kind: 'light', level: 100 }, { kind: 'door', id: 'door', open: false }] } : step) });
const quest = (played: QuestScene, lines = [['yes', 'won', 'end_good'], ['no', 'lost', 'end_bad'], ['still', 'lost', undefined]] as const as readonly (readonly [string, string, string | undefined])[]): QuestContentDefinition => parseQuestDefinition(JSON.parse(JSON.stringify({
  id: 'quest:sample', kind: 'quest', schemaVersion: 1, title: 'A sample', summary: 'Find the bread.', giver: 'npc:marlow', start: 'look',
  stages: [{ id: 'look', title: 'Look', goals: [], scene: played, lines: lines.map(([id, to, ends]) => ({ id, to, trigger: { kind: 'scene', ...(ends === undefined ? {} : { ends }) } })) }], endings: [{ id: 'won', outcome: 'success' }, { id: 'lost', outcome: 'failure' }],
})));
const facts = { count: () => 0n, itemCount: () => 0, bronze: 0n } as unknown as QuestFacts;

describe('the scene of a stage as content', () => {
  it('is read as it was written, also from text, and a mark stands for none until its words are known', () => {
    const written = quest(ending()).stages[0]!.scene!; expect(written).toEqual(JSON.parse(JSON.stringify(ending()))); expect(openQuestScene(written, nothing)).toBe(written); expect(openQuestScene(undefined, nothing)).toBeNull();
    const sealed = sealQuest(quest(ending()))!, mark = sealed.quest.stages[0]!.scene!; expect(typeof mark).toBe('string'); expect(JSON.stringify(sealed.quest)).not.toMatch(/This is a test|A test figure|lamp/u);
    expect(openQuestScene(mark, nothing)).toBeNull(); const opened = openQuestScene(mark, (seal) => seal === sealed.letters.seal ? sealed.letters.words : undefined); expect(opened).toEqual(written);
    expect(readQuestScene(JSON.stringify(scene))).toEqual(JSON.parse(JSON.stringify(scene))); expect(readQuestScene(mark as string)).toBeNull(); expect(() => readQuestScene('{"steps":')).toThrow(); expect(() => readQuestScene(JSON.stringify({ ...scene, more: 1 }))).toThrow();
  });

  it('leads on by the way that listens for its end, and by the open one after any other', () => {
    const graph = questGraphFromContent(quest(ending()), () => undefined as never, () => undefined), run = startQuest(graph, facts, 10n).run;
    expect(['end_good', 'end_bad', 'end_quiet', undefined].map((ends) => endSceneInQuest(graph, run, ends, facts, 20n)?.run.ending)).toEqual(['won', 'lost', 'lost', 'lost']);
    const deaf = questGraphFromContent(quest(ending(), [['yes', 'won', 'end_good']]), () => undefined as never, () => undefined); expect(endSceneInQuest(deaf, startQuest(deaf, facts, 10n).run, 'end_bad', facts, 20n)).toBeNull();
  });

  it('begins only while everything it waits for is so', () => {
    const at = (minute: number) => ({ ...facts, calendar: { minuteOfDay: minute } }) as unknown as QuestFacts, night = { ...scene, when: [{ bronzeAtLeast: 5 }] }; expect(questSceneMayBegin(scene, at(0))).toBe(true);
    expect([4n, 5n].map((bronze) => questSceneMayBegin(night, { ...facts, bronze } as QuestFacts))).toEqual([false, true]);
  });

  it('is checked with its quest: its ends, its conditions, its places and what stands in it', () => {
    const byId = new Map<string, SupportedContentDefinition>(bootstrapContentDefinitions().map((entry) => [entry.id, entry])), issues = (made: QuestContentDefinition) => questDefinitionIssues(made, byId).filter(({ severity }) => severity === 'error').map(({ message, path }) => `${path}: ${message}`);
    expect(issues(quest(ending()))).toEqual([]); expect(issues(quest(ending(), [['yes', 'won', 'end_good']])).join()).toContain('the scene can end in a way that leads nowhere'); expect(issues(quest({ ...ending(), withinTiles: 14 })).join()).toContain('tiles away');
    expect(issues(quest({ ...ending(), when: [{ hasItem: { item: 'item:not_there', count: 1 } }] })).join()).toContain('not_there');
    const far = { ...ending(), spaceId: 60_000, cast: ending().cast.map((entry) => ({ ...entry, spaceId: 60_000 })) }; expect(issues(quest(far)).join()).toContain('space id does not resolve: 60000');
    expect(issues(quest({ ...ending(), cast: ending().cast.map((entry) => entry.id === 'lamp' ? { ...entry, tileX: 999_999 } : entry) })).join()).toContain('must stand inside the space');
    expect(issues(quest({ ...ending(), cast: ending().cast.map((entry) => entry.id === 'lamp' && entry.kind === 'thing' ? { ...entry, look: { object: 'object:not_there' } } : entry) })).join()).toContain('cast[0].look.object');
    expect(issues(quest({ ...ending(), steps: ending().steps.map((step) => ({ ...step, does: step.does.map((move) => move.kind === 'walk' ? { ...move, tileX: 999_999 } : move) })) })).join()).toContain('a scene must stay inside its space');
  });
});
