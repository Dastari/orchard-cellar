vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseQuestDefinition, placeAreas, QUEST_OWN_COUNTER, type ContentRegistry } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { mendCart, sampleCart, sampleCarter, STEP_SAMPLES } from '../../sim/src/quest-engine/steps.fixture.js';
import { drivenOffBy } from './driven-off.js';
import { acceptQuest, countQuestWork, questFacts, refreshQuests } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { openOwnTalk, questShownRows, questShownTo } from './quest-shown.js';
import { passQuestSecond, putInStore, storeHolds, workOnOwn } from './quest-steps.js';
import { chooseInQuestTalk, questTalkShown } from './quest-talk.js';

const base = bootstrapContentRegistry(), farm = placeAreas(base)('place:bob_farm')!, marlow = BigInt(base.npcs.get('npc:marlow')!.runtimeId);
const registry = { ...base, quests: new Map([...base.quests, ...Object.values(STEP_SAMPLES).map((entry) => parseQuestDefinition(entry)).map((quest) => [quest.id, quest] as const)]) } as ContentRegistry;
/** One player who has taken a sample, in a world that counts the way the real one does. */
function begin(quest: string, before: (w: QuestWorld) => void = () => undefined) {
  const w = new QuestWorld(registry), { ctx, services, identity } = w;
  w.onCount = (kind, subject, amount) => { if (kind !== QUEST_OWN_COUNTER) countQuestWork(ctx, services, identity, w.tick, kind, subject, amount); refreshQuests(ctx, services, identity, w.tick, { kind, subject }); };
  before(w); acceptQuest(ctx, services, quest, w.tick);
  return {
    w, stage: () => (w.run(quest)?.['ending'] ?? w.run(quest)?.['stage']) as string, count: (goal: string) => w.statistics.get(`${QUEST_OWN_COUNTER}:${quest}:${goal}`) ?? 0n,
    press: (thing: bigint) => workOnOwn(ctx, services, questShownTo(ctx, services, thing)!, w.tick += 1n),
    second: () => { passQuestSecond(ctx, services, identity, w.tick += 1n); refreshQuests(ctx, services, identity, w.tick); },
    gift: () => { const at = { npcId: marlow, nodeId: 'hello' }, entry = questTalkShown(ctx, services, at, true, () => w.tick).menu.find(({ label }) => label.startsWith('Give')); if (entry) chooseInQuestTalk(ctx, services, at, 'hello', entry.id, w.tick += 1n); return entry?.label; },
  };
}

describe('steps of quests in the world', () => {
  it('mends a thing one press at a time, takes what each needs, and nothing when something is missing', () => {
    const { w, press, stage, count } = begin('sample_mend'), row = () => { const [seen] = questShownRows(w.ctx, w.services); return seen && [seen.line, JSON.parse(seen.look).item, seen.answers]; };
    expect(row()).toEqual(['Clear the cart', 'item:stone', true]);
    expect(press(sampleCart)).toBe('done'); expect(row()).toEqual(['Nail on boards', 'item:stone', true]);
    w.put('wood', 1); expect(press(sampleCart)).toBe('lacks'); expect([w.bag.get('wood'), count('cart')]).toEqual([1, 1n]);
    expect(w.db['player_thought']!.identity.find(w.me)).toMatchObject({ body: 'This needs 2 Wood.' });
    w.put('wood', 2); expect(press(sampleCart)).toBe('done'); expect([w.bag.get('wood'), row()]).toEqual([1, ['Fit a wheel', 'item:wood', true]]);
    // Both things or neither.
    expect(press(sampleCart)).toBe('lacks'); expect(w.bag.get('wood')).toBe(1);
    w.put('stone', 1); expect(press(sampleCart)).toBe('done'); expect([stage(), w.bag.get('wood'), w.bag.get('stone'), row()]).toEqual(['over', 0, 0, undefined]);
  });

  it('has nothing to do with a thing that only has a talk', () => {
    const talk = { ...mendCart, id: 'quest:sample_talk', stages: [{ ...mendCart.stages[0]!, goals: [], talks: [{ id: 'cart', npc: 'own:cart', pages: [{ id: 'one', body: 'Sample.', answers: [{ id: 'on', label: 'Sample', pulls: { kind: 'handIn' } }] }] }], lines: [{ id: 'mended', to: 'over', trigger: { kind: 'handIn' } }] }] };
    const quest = parseQuestDefinition(talk), w = new QuestWorld({ ...base, quests: new Map([[quest.id, quest]]) } as ContentRegistry); acceptQuest(w.ctx, w.services, 'sample_talk', 1n);
    const own = questShownTo(w.ctx, w.services, questShownRows(w.ctx, w.services)[0]!.npcId)!; expect(workOnOwn(w.ctx, w.services, own, 2n)).toBeNull(); expect(openOwnTalk(w.ctx, w.services, own)).toContain('sample_talk');
  });

  it('fills a store that belongs to everybody', () => {
    const { w, gift, stage, count, second } = begin('sample_store'); w.put('wood', 4);
    expect(gift()).toBe('Give 4 Wood, 10 are needed'); expect([storeHolds(w.ctx, 'sample_camp', 'wood'), count('wood'), w.bag.get('wood')]).toEqual([4n, 4n, 0]);
    // Somebody else brings some: it counts here too, once.
    putInStore(w.ctx, 'sample_camp', 'wood', 3n); second(); second(); expect(count('wood')).toBe(7n);
    putInStore(w.ctx, 'sample_camp', 'stone', 90n); second(); expect(count('wood')).toBe(7n);
    w.put('wood', 5); expect(gift()).toBe('Give 3 Wood'); expect([stage(), w.bag.get('wood'), storeHolds(w.ctx, 'sample_camp', 'wood')]).toEqual(['over', 2, 10n]);
    expect(questFacts(w.ctx, w.services, w.identity).storeHolds?.('sample_camp', 'wood')).toBe(10);
  });

  it('counts what already lies in the store for whoever comes later', () => {
    const late = begin('sample_store', (w) => putInStore(w.ctx, 'sample_camp', 'wood', 6n)); expect([late.count('wood'), late.stage()]).toEqual([6n, 'fill']);
    late.w.put('wood', 9); expect(late.gift()).toBe('Give 4 Wood'); expect(late.stage()).toBe('over');
    expect(begin('sample_store', (w) => putInStore(w.ctx, 'sample_camp', 'wood', 60n)).stage()).toBe('over');
  });

  it('holds a place second by second, and begins anew for whoever left', () => {
    const { w, second, stage, count } = begin('sample_hold', (world) => world.stand(0, farm.x + farm.radiusFixed * 2, farm.y));
    second(); expect([stage(), count('time')]).toEqual(['come', 0n]);
    w.stand(0, farm.x, farm.y); w.count('quest_locations_reached', 'sample_hold:field'); expect(stage()).toBe('hold');
    second(); second(); expect([stage(), count('time')]).toEqual(['hold', 2n]);
    w.stand(0, farm.x + farm.radiusFixed * 2, farm.y); second(); expect([stage(), count('time')]).toEqual(['come', 2n]);
    w.stand(0, farm.x, farm.y); w.count('quest_locations_reached', 'sample_hold:field'); second(); second(); expect(stage()).toBe('hold'); second(); expect(stage()).toBe('over');
  });

  it('lets somebody walk along to a place, and has them back where they stood when the player falls', () => {
    const { w, stage } = begin('sample_lead'), rows = () => questShownRows(w.ctx, w.services).map(({ npcId, kind, answers }) => [npcId, kind, answers]);
    expect(rows()).toEqual([[sampleCarter, 'person', true]]);
    w.count('quest_npc_talks', sampleCarter.toString()); expect([stage(), rows()]).toEqual(['lead', [[sampleCarter, 'follower', true]]]);
    w.count('times_knocked_out'); expect([stage(), rows()]).toEqual(['ask', [[sampleCarter, 'person', true]]]);
    w.count('quest_npc_talks', sampleCarter.toString()); w.stand(0, farm.x, farm.y); w.count('quest_locations_reached', 'sample_lead:field');
    expect([stage(), rows()]).toEqual(['over', []]);
  });

  it('sends whoever is noticed at the guarded place away, and nobody who is noticed elsewhere', () => {
    const { w, stage } = begin('sample_unseen', (world) => world.stand(0, farm.x + farm.radiusFixed * 2, farm.y));
    w.count('times_noticed'); expect(stage()).toBe('take');
    w.stand(0, farm.x, farm.y); w.count('times_noticed'); expect(stage()).toBe('wait');
    w.stand(0, farm.x + farm.radiusFixed * 2, farm.y); refreshQuests(w.ctx, w.services, w.identity, w.tick += 1n); expect(stage()).toBe('take');
  });

  it('counts animals driven off at the field, of the kind that was asked for', () => {
    const { w, stage, count } = begin('sample_drive', (world) => world.stand(0, farm.x, farm.y));
    w.count('creatures_driven_off', 'cow'); w.count('creatures_driven_off', 'horse'); expect(count('horses')).toBe(1n); w.count('creatures_driven_off', 'horse'); expect(stage()).toBe('over');
  });

  it('an animal is driven off when its flight is over, it lives and is well away', () => {
    const me = { toHexString: () => 'me' } as never, npc = { health: 5, x: 0, y: 6 * 256, panicUntilTick: 10n, panicSource: me, panicSourceX: 0, panicSourceY: 0 };
    expect(drivenOffBy(npc, 10n)).toBe(me);
    for (const other of [{ health: 0 }, { y: 2 * 256 }, { panicUntilTick: 11n }, { panicUntilTick: undefined }, { panicSource: undefined }]) expect(drivenOffBy({ ...npc, ...other }, 10n), JSON.stringify(Object.keys(other))).toBeNull();
  });

  it('keeps what two sides think of somebody, and asks no enemy for help', () => {
    const { w, gift, stage } = begin('sample_sides'), stands = () => ['side:a', 'side:b'].map((side) => questFacts(w.ctx, w.services, w.identity).standing?.(side));
    expect(stands()).toEqual([0, 0]); w.put('wood', 1); gift(); expect([stage(), stands()]).toEqual(['over', [20, -20]]);
    expect(() => begin('sample_sides', (world) => world.services.changeStanding(world.ctx, world.identity, 'side:b', 10, false, true))).toThrow('quest_not_available');
    expect(() => begin('sample_sides', (world) => world.services.changeStanding(world.ctx, world.identity, 'side:a', -1, false, true))).toThrow('quest_not_available');
  });

  it('is joined to the world where these things happen, and shows its tables to nobody', () => {
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8'), index = read('./index.ts'), part = (from: string, to: string) => index.slice(index.indexOf(from), index.indexOf(to, index.indexOf(from)));
    expect(part('function interactWithOwn(', 'function chooseWithOwn(')).toMatch(/ownShownWithinReach[\s\S]*workOnOwn\([\s\S]*openOwnTalk/u);
    expect(index).toMatch(/healthCenti \?\? 0\) > 0\) \{\s+passQuestSecond\(/u); expect(index).toMatch(/drivenOffBy\(npc, authorityTick\);\s+if \(drivenOff !== null\) recordWhenKnown\(ctx, drivenOff, 'creatures_driven_off'/u);
    // Whoever walks along can be spoken to wherever the player is, but not from the saddle.
    expect(part('function ownShownWithinReach(', 'function interactWithOwn(')).toMatch(/!along && own\.entry\.spaceId[\s\S]*mounted_action_forbidden[\s\S]*if \(along\) return own;[\s\S]*npc_out_of_range/u);
    expect(index.match(/'times_noticed'/gu)).toHaveLength(2);
    for (const file of ['./standing.ts', './quest-steps.ts']) expect(read(file)).not.toContain('public: true');
    expect(index).not.toMatch(/db\.(?:quest_store|player_standing)/u);
  });
});
