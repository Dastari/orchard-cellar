vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseQuestDefinition, tileAnchor, TILE_SIZE_FIXED } from '@orchard/sim';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { sealQuest, testScene, type QuestContentDefinition, type QuestScene, type QuestSceneShown } from '@orchard/sim/quest-engine';
import type { TravelServices, WorldReducerContext } from './index.js';
import type { QuestServices } from './quest-runs.js';
import { abandonQuest, acceptQuest, visitQuestPlaces } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import { answerScene, endTrial, heldInScene, lookAtScene, offerScenes, ownSceneRows, pauseScenes, pauseScenesFor, protectedInScene, refuseInScene, skipScene, startTestScene, startTrial, stepScenes, triesScene, waitForSceneAnswer } from './quest-scene.js';

type Row = Record<string, unknown>;
/** A table in memory with one key and the indexes that scenes use. */
function table(key: string, indexes: Readonly<Record<string, string>> = {}) {
  const rows = new Map<unknown, Row>(), all = () => [...rows.values()];
  return { all, insert: (row: Row) => { rows.set(row[key], { ...row }); return { ...row }; }, iter: () => rows.values(),
    [key]: { find: (value: unknown) => rows.get(value) ?? null, delete: (value: unknown) => rows.delete(value), update: (row: Row) => { rows.set(row[key], { ...row }); return row; } },
    ...Object.fromEntries(Object.entries(indexes).map(([name, field]) => [name, { filter: (value: unknown) => all().filter((row) => row[field] === value) }])) } as { all: () => Row[]; insert: (row: Row) => Row; [name: string]: unknown };
}
const person = (name: string) => ({ toHexString: () => name });
function world() {
  const me = person('me'), other = person('other'), state = { tick: 5000n, trade: null as object | null, mount: null as object | null, delve: false, health: 100 };
  const db = { player_position: table('identity'), player_public: table('identity'), player_travel: table('identity'), player_seat: table('identity'), rail_rider: table('identity'), bow_charge: table('identity'), fishing_cast: table('identity'), active_dialogue: table('identity'),
    player_stats: table('identity'), world_npc: table('id'), outdoor_enemy_profile: table('npcId'), rogue_enemy_profile: table('npcId'),
    travel_cast: table('id', { by_owner: 'owner' }), player_scene: table('id', { by_identity: 'identity', by_state: 'state' }), player_scene_seen: table('id', { by_identity: 'identity' }), scene_trial: table('identity') };
  for (const identity of [me, other]) { db.player_position.insert({ identity, ...tileAnchor(20, 30), spaceId: 0, moving: false }); db.player_public.insert({ identity, online: true }); db.player_stats.insert({ identity, healthCenti: 10_000 }); }
  const services = { advancePlayerStats: () => ({ healthCenti: state.health }), tradeForPlayer: () => state.trade, mountedNpcFor: () => state.mount, handsOccupiedFor: () => false, rogueRunForIdentity: () => null, spaceIsDelve: () => state.delve } as unknown as TravelServices;
  const q = {} as QuestServices;
  const ctx = (sender: unknown) => ({ db, sender }) as unknown as WorldReducerContext, set = (name: 'player_position' | 'player_public', change: Row): void => { const rows = db[name]; (rows['identity'] as { update(row: Row): void }).update({ ...rows.all().find((row) => row['identity'] === me)!, ...change }); };
  const seen = (who: unknown = me) => { const [row] = ownSceneRows(ctx(who), q); return row === undefined ? undefined : { ...row, shown: JSON.parse(row.shown) as QuestSceneShown }; };
  return { db, state, me, other, seen, begin: () => startTestScene(ctx(me), services, state.tick), start: () => { startTestScene(ctx(me), services, state.tick); lookAtScene(ctx(me), services, q, state.tick); },
    run: (ticks: number) => { for (let i = 0; i < ticks; i += 1) { state.tick += 1n; stepScenes(ctx(me), services, q, state.tick); } },
    walk: (tiles: number) => set('player_position', { x: tileAnchor(20, 30).x + tiles * TILE_SIZE_FIXED }), online: (online: boolean) => set('player_public', { online }), fight: () => db.player_travel.insert({ identity: me, fightTick: state.tick }),
    pause: () => pauseScenes(ctx(me), services, q, state.tick, true), look: () => lookAtScene(ctx(me), services, q, state.tick), called: () => { const [row] = ownSceneRows(ctx(me), q); return row !== undefined && Object.keys(JSON.parse(row.shown) as object).join() === 'soon'; },
    answer: (answer: string, step = seen()?.step ?? 0) => answerScene(ctx(me), services, q, step, answer, state.tick), wait: () => waitForSceneAnswer(ctx(me), q, seen()!.step),
    said: () => seen()?.shown.does.flatMap((move) => move.kind === 'say' ? [move.body] : []), asks: () => seen()?.shown.ask !== undefined, refuse: (...people: unknown[]) => refuseInScene(ctx(me), ...people as never[]) };
}
let w: ReturnType<typeof world>; beforeEach(() => { w = world(); });
const QUESTION = 250;

describe('a scene behind a curtain', () => {
  it('plays step by step for one player, and is gone afterwards', () => {
    w.start(); expect(w.seen()).toMatchObject({ spaceId: 0, step: 1, stepTick: 5000n, dueTick: 5040n, shown: { light: 100, figures: [] } }); expect(w.seen(w.other)).toBeUndefined();
    w.run(39); expect(w.seen()!.step).toBe(1); w.run(1); expect(w.seen()).toMatchObject({ step: 2, stepTick: 5040n });
    w.run(QUESTION - 41); expect(w.said()).toEqual(['This is a test.']); w.run(1); expect(w.asks()).toBe(true);
    expect(() => w.answer('perhaps')).toThrow('scene_answer_unknown'); w.answer('no'); expect(w.said()).toEqual(['Then please report it.']);
    expect(() => w.answer('no')).toThrow('scene_question_over'); expect(() => w.answer('no', 6)).toThrow('scene_question_over');
    w.run(210); expect(w.seen()).toBeUndefined(); expect(w.db.player_scene.all()).toEqual([]);
  });

  it('begins when the game of its player has the pictures, and tells only those until then', () => {
    w.begin(); expect(w.called()).toBe(true); expect(JSON.stringify(w.seen()!.shown)).not.toMatch(/test|door/u); w.refuse(w.me); w.run(300); expect(w.called()).toBe(true); w.look(); expect(w.seen()).toMatchObject({ step: 1, stepTick: 5300n, dueTick: 5340n });
    w.run(1000); w.begin(); w.walk(20); w.run(12_020); expect(w.db.player_scene.all()).toEqual([]);
  });

  it('takes silence for an answer, or waits for as long as the player likes', () => {
    w.start(); w.run(QUESTION + 210); w.answer(''); expect(w.said()).toEqual(['No answer is an answer too.']); w.run(1000);
    w.start(); w.run(QUESTION); w.answer(''); expect(w.said()).toEqual(['No answer is an answer too.']); w.run(1000);
    w.start(); w.run(QUESTION); w.wait(); w.run(5000); expect(w.seen()).toMatchObject({ dueTick: undefined }); w.answer('yes'); expect(w.said()).toEqual(['Good. The test goes on.']);
  });

  it('takes nobody for silent who did not see the time run out, and asks them again', () => {
    // The line is dead or the game is loading, and the world does not know it yet.
    w.start(); w.run(QUESTION + 299); expect(w.asks()).toBe(true); w.run(1); expect(w.called()).toBe(true); expect(() => w.answer('', 6)).toThrow('scene_question_over');
    w.look(); expect(w.said()).toEqual(['This is a test.']); w.run(60); expect(w.asks()).toBe(true);
    // An answer that was under way when the time ran out still counts.
    w.run(205); w.answer('yes'); expect(w.said()).toEqual(['Good. The test goes on.']);
  });

  it('waits when its player walks away, loses the connection or fights, and goes on from its last safe point', () => {
    w.start(); w.walk(13); w.run(100); expect(w.seen()!.step).toBe(3); w.walk(15); w.run(1); expect(w.seen()).toBeUndefined();
    w.walk(7); w.run(20); expect(w.seen()).toBeUndefined(); w.walk(3); w.run(10); w.look(); expect(w.seen()!.step).toBe(1);
    w.run(QUESTION); w.online(false); w.run(100); expect(w.seen()).toBeUndefined(); w.online(true); w.run(10); w.look(); expect(w.said()).toEqual(['This is a test.']);
    w.run(60); expect(w.asks()).toBe(true); w.fight(); w.run(150); expect(w.seen()).toBeUndefined(); w.run(60); w.look(); expect(w.said()).toEqual(['This is a test.']);
  });

  it('goes on only when the screen of its player shows the game, and not twice', () => {
    w.start(); w.run(QUESTION); w.online(false); w.run(10); w.look(); expect(w.seen()).toBeUndefined();
    // Back, but the land is still loading: nothing of the scene is told, and nobody takes them for busy.
    w.online(true); w.run(10); expect(w.called()).toBe(true); w.run(400); expect(w.seen()).toMatchObject({ step: 5, dueTick: undefined, shown: { soon: [{ kind: 'thing' }, { kind: 'person' }] } }); w.refuse(w.me);
    w.look(); expect(w.said()).toEqual(['This is a test.']); w.run(30); w.look(); expect(w.seen()).toMatchObject({ step: 5, stepTick: w.state.tick - 30n });
    w.online(false); w.run(1); w.online(true); w.run(20); w.walk(15); w.look(); expect(w.called()).toBe(true); w.run(10); expect(w.seen()).toBeUndefined();
  });

  it('stops the moment a connection ends or a new one comes, though they still count as online', () => {
    w.start(); w.run(QUESTION); w.pause(); expect(w.seen()).toBeUndefined(); w.run(400); expect(w.called()).toBe(true); w.pause(); expect(w.called()).toBe(true);
    w.look(); expect(w.said()).toEqual(['This is a test.']);
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    for (const name of ['settleLeavingCharacter', 'enterWorld']) { const from = source.indexOf(`function ${name}(`); expect(source.slice(from, source.indexOf('\n}\n', from)), name).toContain('pauseScenes(ctx, '); }
  });

  it('keeps the answer of somebody who then walks away', () => {
    w.start(); w.run(QUESTION); w.answer('no'); w.run(60); w.walk(20); w.run(10); w.walk(0); w.run(10); w.look(); expect(w.said()).toEqual(['Then please report it.']);
  });

  it('is given up when nobody comes back', () => {
    w.start(); w.walk(20); w.run(12_000); expect(w.db.player_scene.all()).toHaveLength(1); w.run(20); expect(w.db.player_scene.all()).toEqual([]);
  });

  it('begins only for somebody who is free, and keeps others from interrupting', () => {
    const refused = (text: string): void => { expect(() => w.start()).toThrow(text); expect(w.db.player_scene.all()).toEqual([]); };
    w.state.trade = {}; refused('Finish the trade first'); w.state.trade = null; w.state.mount = {}; refused('Dismount first'); w.state.mount = null; w.state.delve = true; refused('Not in a delve'); w.state.delve = false; w.state.health = 0; refused('You are knocked out'); w.state.health = 1;
    w.db.active_dialogue.insert({ identity: w.me }); refused('Finish your talk first'); (w.db.active_dialogue['identity'] as { delete(value: unknown): void }).delete(w.me); w.fight(); refused('Not in a fight'); w.run(200);
    w.refuse(w.me, w.other); w.start(); expect(() => w.start()).toThrow('playing already'); expect(() => w.refuse(w.other, w.me)).toThrow('player_is_busy'); w.refuse(w.other);
  });

  it('can be started only by people who test the game', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), start = source.slice(source.indexOf('export const playTestScene ='));
    expect(start.slice(0, start.indexOf('});'))).toContain("requireStudioScope(ctx, 'operate.players');\n  startTestScene(");
    for (const [name, end, who] of [['requestTrade', 'acceptTradeRequest', 'ctx.sender, target'], ['inviteToParty', 'acceptPartyInvite', 'invitee']] as const) expect(source.slice(source.indexOf(`export const ${name} =`), source.indexOf(`export const ${end} =`))).toContain(`refuseInScene(ctx, ${who});`);
  });
});

const registry = bootstrapContentRegistry(), HERE = { tileX: 20, tileY: 30 }, scene = testScene(0, 20, 30);
/** A made-up quest: its first stage has the test scene, and each way it can end leads somewhere else. */
const sample = (played: QuestScene = { ...scene, steps: scene.steps.map((step) => step.id === 'good' ? { ...step, next: null, ends: 'one', does: [...step.does, { kind: 'light', level: 100 }, { kind: 'door', id: 'door', open: false }] } : step.id === 'bad' ? { ...step, next: null, ends: 'two', does: [...step.does, { kind: 'light', level: 100 }, { kind: 'door', id: 'door', open: false }] } : step) }): QuestContentDefinition => parseQuestDefinition({
  id: 'quest:sample_scene', kind: 'quest', schemaVersion: 1, title: 'A sample quest', summary: 'Find the bread.', giver: 'npc:marlow', start: 'look',
  stages: [
    { id: 'look', title: 'Look', goals: [], scene: played, lines: [{ id: 'said_yes', to: 'after', trigger: { kind: 'scene', ends: 'one' } }, { id: 'said_no', to: 'lost', trigger: { kind: 'scene', ends: 'two' } }, { id: 'said_nothing', to: 'quiet', trigger: { kind: 'scene' } }] },
    { id: 'after', title: 'After', goals: [], lines: [{ id: 'rang', to: 'won', trigger: { kind: 'event', counter: { statisticKind: 'quest_actions', subjectKind: 'bell' }, count: 1 } }] },
    { id: 'quiet', title: 'Quiet', goals: [], lines: [{ id: 'rang_too', to: 'won', trigger: { kind: 'event', counter: { statisticKind: 'quest_actions', subjectKind: 'bell' }, count: 1 } }] },
  ],
  endings: [{ id: 'won', outcome: 'success', reward: { bronze: 5, experience: [], items: [] } }, { id: 'lost', outcome: 'failure' }],
});
/** A world where somebody has the sample quest, and where scenes can be tried. */
function questWorld(quest = sample(), letters: ReadonlyMap<string, readonly string[]> = new Map()) {
  const w = new QuestWorld({ ...registry, quests: new Map([[quest.id, quest]]) } as typeof registry), { me, ctx } = w, state = { health: 100, blocked: false };
  for (const [seal, words] of letters) w.letters.set(seal, words);
  for (const name of ['player_public', 'player_travel', 'player_seat', 'rail_rider', 'bow_charge', 'fishing_cast', 'active_dialogue', 'player_stats'] as const) (w.db as Record<string, unknown>)[name] = table('identity');
  (w.db as Record<string, unknown>)['travel_cast'] = table('id', { by_owner: 'owner' });
  (w.db as Record<string, unknown>)['player_scene_seen'] = table('id', { by_identity: 'identity' });
  (w.db as Record<string, unknown>)['world_npc'] = table('id');
  (w.db as Record<string, unknown>)['outdoor_enemy_profile'] = table('npcId');
  (w.db as Record<string, unknown>)['rogue_enemy_profile'] = table('npcId');
  const db = w.db as unknown as Record<string, ReturnType<typeof table>>, put = (name: string, row: Row): void => (db[name]!['identity'] as { update(row: Row): void }).update(row), at = () => w.db['player_position']!.identity.find(me)!;
  db['player_public']!.insert({ identity: me, online: true });
  db['player_stats']!.insert({ identity: me, healthCenti: 10_000 });
  const stand = (place: { readonly tileX: number; readonly tileY: number }, spaceId = 0): void => put('player_position', { ...at(), identity: me, spaceId, ...tileAnchor(place.tileX, place.tileY), moving: false, facing: 'up' });
  const services = { advancePlayerStats: () => ({ healthCenti: state.health }), tradeForPlayer: () => null, mountedNpcFor: () => null, handsOccupiedFor: () => false, rogueRunForIdentity: () => null, spaceIsDelve: () => false,
    instanceForSpace: () => null, activeSpaceDefinition: (_: unknown, spaceId: number) => spaceId < 2 ? {} : null, collisionForSpace: () => ({ width: 64, height: 64, blocked: new Uint8Array(64 * 64).fill(state.blocked ? 1 : 0) }),
    teleportPlayer: (_: unknown, p: Row, spaceId: number, x: number, y: number) => put('player_position', { ...p, spaceId, x, y }) } as unknown as TravelServices, q = w.services;
  w.onStage = (tick) => offerScenes(ctx, q, w.identity, tick);
  const rows = () => w.db['player_scene']!.by_identity.filter(me), seen = () => { const [row] = ownSceneRows(ctx, q); return row === undefined ? undefined : { ...row, shown: JSON.parse(row.shown) as QuestSceneShown }; };
  const run = (ticks: number): void => { for (let i = 0; i < ticks; i += 1) { w.tick += 1n; stepScenes(ctx, services, q, w.tick); } }, look = () => lookAtScene(ctx, services, q, w.tick);
  stand({ tileX: 40, tileY: 40 });
  return { w, state, db, stand, at, rows, seen, run, look, accept: () => acceptQuest(ctx, q, 'sample_scene', w.tick), abandon: () => abandonQuest(ctx, q, 'sample_scene', w.tick), offer: () => offerScenes(ctx, q, w.identity, w.tick),
    called: () => rows().some((row) => row['state'] === 'called'), answer: (answer: string) => answerScene(ctx, services, q, seen()!.step, answer, w.tick), pause: (leaves: boolean) => pauseScenes(ctx, services, q, w.tick, leaves), stage: () => w.run('sample_scene')?.['stage'], ending: () => w.run('sample_scene')?.['ending'],
    tries: () => triesScene(ctx, w.identity), stop: () => endTrial(ctx, services, w.identity), attempt: (path: readonly number[] = [0], text = JSON.stringify(scene)) => startTrial(ctx, services, text, path, w.tick), online: (online: boolean) => put('player_public', { identity: me, online }), fight: () => db['player_travel']!.insert({ identity: me, fightTick: w.tick }), visit: () => visitQuestPlaces(ctx, q, at() as never, w.tick),
    skip: () => skipScene(ctx, services, q, w.tick), held: () => heldInScene(ctx, q, w.identity, w.tick), safe: () => protectedInScene(ctx, q, w.identity, w.tick), pauseFor: () => pauseScenesFor(ctx, services, q, w.identity, w.tick) };
}
const plain = (value: unknown): string => JSON.stringify(value, (_key, part: unknown) => typeof part === 'bigint' ? `${part}n` : part);
/** Comes to the scene and lets it begin. */
const begins = (q: ReturnType<typeof questWorld>): void => { q.stand(HERE); q.run(10); q.look(); };

describe('the scene of a stage', () => {
  it('waits for its player to come by, plays once, and its end moves the quest', () => {
    const q = questWorld(); q.accept(); expect(q.rows()).toMatchObject([{ state: 'waits', source: '["sample_scene","look",1]' }]); q.run(40); expect(q.called()).toBe(false); expect(q.seen()).toBeUndefined();
    begins(q); expect(q.seen()).toMatchObject({ step: 1, tries: false, shown: { light: 100 } }); q.run(QUESTION); q.answer('yes'); q.run(50);
    expect([q.stage(), q.w.run('sample_scene')!['road']]).toEqual(['after', ['said_yes']]); expect(q.rows()).toEqual([]); q.run(400); expect(q.seen()).toBeUndefined();
  });

  it('leads elsewhere with another answer, and elsewhere again with silence', () => {
    const no = questWorld(); no.accept(); begins(no); no.run(QUESTION); no.answer('no'); no.run(50); expect(no.ending()).toBe('lost'); expect(no.rows()).toEqual([]);
    const quiet = questWorld(); quiet.accept(); begins(quiet); quiet.run(QUESTION); quiet.answer(''); quiet.run(210); expect(quiet.stage()).toBe('quiet');
  });

  it('does not play again while its stage goes on, and plays again when the quest is taken again', () => {
    // No way of the stage listens for this end, so the quest stays where it is.
    const deaf = sample(), q = questWorld({ ...deaf, stages: deaf.stages.map((stage) => stage.id === 'look' ? { ...stage, lines: stage.lines.filter(({ id }) => id !== 'said_yes' && id !== 'said_nothing') } : stage) });
    q.accept(); begins(q); q.run(QUESTION); q.answer('yes'); q.run(50); expect(q.stage()).toBe('look'); expect(q.rows()).toMatchObject([{ state: 'over' }]); q.run(400); q.offer(); q.run(20); expect(q.seen()).toBeUndefined(); expect(q.rows()).toHaveLength(1);
    q.abandon(); expect(q.rows()).toEqual([]); q.accept(); q.run(10); expect(q.called()).toBe(true);
  });

  it('begins only while its conditions hold, and is not stopped by them in the middle', () => {
    const q = questWorld(sample({ ...sample().stages[0]!.scene as QuestScene, when: [{ hasItem: { item: 'item:bread', count: 1 } }] })); q.accept(); q.stand(HERE); q.run(40); expect(q.called()).toBe(false);
    q.w.bag.set('bread', 1); q.run(10); expect(q.called()).toBe(true); q.look(); q.w.bag.set('bread', 0); q.run(QUESTION); q.online(false); q.run(10); q.online(true); q.run(10); expect(q.called()).toBe(true); q.look(); expect(q.seen()).toMatchObject({ step: 5 });
  });

  it('begins anew for somebody who has been away for long, and is still there after a night', () => {
    const q = questWorld(); q.accept(); begins(q); q.run(QUESTION); q.pause(true); q.online(false); expect(q.seen()).toBeUndefined(); q.run(12_100); expect(q.rows()).toMatchObject([{ state: 'waits', path: [0] }]); q.online(true); q.run(10); q.look(); expect(q.seen()).toMatchObject({ step: 1 });
  });

  it('is told like any other when the quest is sealed, and nothing of it is told when its words are lost', () => {
    const sealed = sealQuest(sample())!, letters = new Map([[sealed.letters.seal, sealed.letters.words]]), open = questWorld(sealed.quest, letters); expect(typeof sealed.quest.stages[0]!.scene).toBe('string'); expect(JSON.stringify(sealed.quest)).not.toContain('This is a test');
    open.accept(); begins(open); expect(open.seen()).toMatchObject({ step: 1 }); // Nobody has read this one yet.
    const other = sealQuest(sample({ ...sample().stages[0]!.scene as QuestScene, withinTiles: 5 }))!, lost = questWorld(other.quest); lost.accept(); lost.stand(HERE); lost.run(20); expect(lost.rows()).toEqual([]);
  });
});

describe('a scene that its writer tries', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), part = (from: string, to: string): string => { const at = source.indexOf(from); expect(at, from).toBeGreaterThan(-1); return source.slice(at, source.indexOf(to, at)); };
  const everything = (q: ReturnType<typeof questWorld>): string => plain({ ...q.w.seen(), runs: q.w.db['player_quest_run']!.list(), scenes: q.w.db['player_scene']!.list(), learned: q.w.learned, kept: q.w.kept, talks: q.db['active_dialogue']!.all(), casts: q.db['travel_cast']!.all() });

  it('plays at its place from the chosen moment, without its hour, and says that it is only tried', () => {
    const q = questWorld(), at = scene.steps.findIndex(({ mark }) => mark); q.attempt(scene.steps.slice(0, at + 1).map((_, index) => index), JSON.stringify({ ...scene, when: [{ hasItem: { item: 'item:bread', count: 9 } }] }));
    expect(Math.hypot(Number(q.at()['x']) - (HERE.tileX + .5) * TILE_SIZE_FIXED, Number(q.at()['y']) - (HERE.tileY + 1) * TILE_SIZE_FIXED)).toBeLessThanOrEqual(scene.withinTiles * TILE_SIZE_FIXED); expect(q.called()).toBe(true); q.run(30); q.look();
    expect(q.seen()).toMatchObject({ step: at + 1, tries: true, shown: { light: 45 } }); expect(q.seen()!.shown.does).toContainEqual({ kind: 'say', who: 'tester', body: 'This is a test.' });
  });

  it('brings the tester back to where they stood, however it ends', () => {
    const ways: Readonly<Record<string, (q: ReturnType<typeof questWorld>) => void>> = {
      'to its end': (q) => { q.run(QUESTION); q.answer('yes'); q.run(500); }, 'by silence nobody heard': (q) => q.run(QUESTION + 400), 'by walking away': (q) => { q.stand({ tileX: 50, tileY: 50 }); q.run(1); }, 'by a lost line': (q) => { q.online(false); q.run(1); },
      'by a new connection': (q) => q.pause(false), 'by leaving the game': (q) => q.pause(true), 'by a fight': (q) => { q.fight(); q.run(1); }, 'by going back to Studio': (q) => q.stop(),
    };
    for (const [name, way] of Object.entries(ways)) { const q = questWorld(); q.stand({ tileX: 7, tileY: 9 }, 1); const home = q.at(); q.attempt(); q.look(); expect(q.at(), name).not.toEqual(home); way(q); expect(q.at(), name).toEqual(home); expect(q.tries(), name).toBe(false); expect(q.rows(), name).toEqual([]); expect(q.seen(), name).toBeUndefined(); }
    // Tried twice in a row it still goes home to where the first one began.
    const twice = questWorld(), home = twice.at(); twice.attempt(); twice.attempt(); twice.stop(); expect(twice.at()).toEqual(home);
    // And whoever never comes back from Studio is not left standing there.
    const gone = questWorld(), before = gone.at(); gone.attempt(); gone.online(false); gone.run(1210); expect(gone.at()).toEqual(before); expect(gone.tries()).toBe(false);
  });

  it('leaves no trace in the quest, the purse, the bag or the memory of anybody', () => {
    const q = questWorld(); q.accept(); q.w.bag.set('bread', 3); q.w.count('quest_actions', 'other'); const before = everything(q);
    q.attempt([0], JSON.stringify(sample().stages[0]!.scene)); q.look(); q.visit(); q.run(QUESTION); q.answer('yes'); q.visit(); q.run(200); expect(q.tries()).toBe(false); expect(everything(q)).toBe(before);
    // The scene of the quest itself did not begin meanwhile, though its place is the same, and plays as if nothing had been.
    begins(q); expect(q.seen()).toMatchObject({ step: 1, tries: false });
  });

  it('plays cleanly even when a real quest scene was already called, and keeps others from interrupting before lookAtScene', () => {
    const q = questWorld(); q.accept(); q.stand(HERE); q.run(10); expect(q.called()).toBe(true);
    // The real quest scene is already called; starting a trial puts it back to waits and serves only the trial.
    q.attempt([0], JSON.stringify(scene));
    expect(() => refuseInScene(q.w.ctx, q.w.identity)).toThrow('player_is_busy');
    expect(ownSceneRows(q.w.ctx, q.w.services)).toHaveLength(1);
    expect(ownSceneRows(q.w.ctx, q.w.services)[0]!.tries).toBe(true);
    q.look(); expect(q.seen()).toMatchObject({ step: 1, tries: true });
    q.stop(); expect(q.tries()).toBe(false);
    // Afterwards the real quest scene still plays cleanly.
    q.run(10); q.look(); expect(q.seen()).toMatchObject({ step: 1, tries: false });
  });

  it('refuses a scene that could hold somebody, and one whose place is not there', () => {
    const q = questWorld(), home = q.at(), refused = (text: string, path: readonly number[], error: string): void => { expect(() => q.attempt(path, text)).toThrow(error); expect(q.at()).toEqual(home); expect([q.tries(), q.rows()]).toEqual([false, []]); };
    refused('not a scene', [0], 'scene_not_finished'); refused('"@quest:lost:1"', [0], 'scene_not_finished'); refused(JSON.stringify({ ...scene, steps: scene.steps.slice(0, 3) }), [0], 'scene_not_finished'); refused(JSON.stringify(scene), [], 'scene_not_finished'); refused(JSON.stringify(scene), [0, 5], 'scene_not_finished');
    refused(' '.repeat(60_001), [0], 'scene_too_long'); refused(JSON.stringify({ ...scene, spaceId: 9, cast: scene.cast.map((entry) => ({ ...entry, spaceId: 9 })) }), [0], 'scene_place_not_there'); q.state.blocked = true; refused(JSON.stringify(scene), [0], 'scene_place_blocked');
  });

  it('can be tried only by people who may write quests, from Studio in the game', () => {
    const body = part('export const tryScene =', '\n}));'), order = ['requireCurrentEditor(ctx);', "requireStudioScope(ctx, 'narrative');", "throw new SenderError('developer_mode_disabled');", 'startTrial('].map((words) => body.indexOf(words));
    expect(order.every((at) => at > 0)).toBe(true); expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('lets its tester only walk, answer and go back, and lets nothing they do count', () => {
    const allowed = [...source.matchAll(/^export const (\w+) = spacetimedb\.reducer\((?:(?!^export const )[\s\S])*?whileTrying\(/gmu)].map(([, name]) => name).sort();
    expect(allowed).toEqual(['acknowledgeInventoryProtocol', 'answerScene', 'beginDeveloperMap', 'beginDeveloperMode', 'endDeveloperMode', 'heartbeat', 'lookAtScene', 'setInput', 'setMovement', 'skipScene', 'takeTimeInScene', 'tryScene']);
    expect(source).toMatch(/playAsCharacters\(spacetimedb, ctx => \{ if \(triesScene\(.*\)\) throw new SenderError\('scene_trial_runs'\); \}\);/u);
    for (const name of ['recordPlayerStatistic', 'discoverPlayerRegion', 'raisePlayerWalkOntoEvent', 'raisePlayerSystemLifecycleEvent', 'spendPlayerHunger']) expect(part(`function ${name}(`, '\n}\n'), name).toContain('triesScene(ctx, identity)');
    expect(part('function teleportPlayer(', '\n}\n')).toContain('!triesScene(ctx, position.identity)');
    expect(part('export const onDisconnect =', '\n});')).toContain('if (notice.kind === CAMP_NOTICE) endTrial(');
    expect(part('const pushes = ', 'const jumpActive =')).toContain('!triesScene(ctx, row.identity)');
    expect(part('if (sprintStatsRow !== null && sprintCostCenti > 0', 'const creditedThisTick')).toContain('!triesScene(ctx, row.identity)');
    expect(part('for (const previousPlayer of flyingOn', 'const target = projectilePlayerTarget')).toContain('triesScene(ctx, player.identity)');
    expect(part('function beginEditing(', '\n}\n').indexOf('endTrial(')).toBeLessThan(part('function beginEditing(', '\n}\n').indexOf('requireCombatActionReady('));
  });
});

describe('screen effects, holds, safety and skipping', () => {
  const heldScene: QuestScene = {
    spaceId: 0, tileX: 20, tileY: 30, withinTiles: 6,
    cast: testScene(0, 20, 30).cast,
    steps: [
      { id: 'dark', ticks: 40, does: [{ kind: 'hold', on: true }, { kind: 'cover', on: true, way: 'fade', colour: 'black' }] },
      { id: 'open', ticks: 40, does: [{ kind: 'cover', on: false }, { kind: 'hold', on: false }], ends: 'one', next: null },
    ],
  };

  it('cannot be skipped the first time, always the second, and trials are never remembered', () => {
    const q = questWorld(sample(heldScene));
    // Trial never records player_scene_seen.
    q.attempt([0], JSON.stringify(heldScene));
    q.look(); q.run(80);
    expect(q.db['player_scene_seen']!.all()).toEqual([]);

    // 1st real viewing: canSkip is false and skipScene is refused.
    q.accept(); begins(q);
    expect(q.seen()).toMatchObject({ canSkip: false });
    expect(() => q.skip()).toThrow('scene_cannot_skip');
    expect(q.held()).toBe(true);
    expect(q.safe()).toBe(true);
    // Finish 1st viewing -> remembered in player_scene_seen.
    q.run(80);
    expect(q.seen()).toBeUndefined();
    expect(q.db['player_scene_seen']!.all()).toHaveLength(1);
    expect(q.stage()).toBe('after');

    // 2nd real viewing (after abandoning & retaking): canSkip is true and skipScene finishes immediately.
    q.abandon(); q.accept(); begins(q);
    expect(q.seen()).toMatchObject({ canSkip: true });
    q.skip();
    expect(q.seen()).toBeUndefined();
    expect(q.held()).toBe(false);
    expect(q.safe()).toBe(false);
    expect(q.stage()).toBe('after');
  });

  it('enforces the 30-second hold limit on the server even if published data exceeded it', () => {
    const tooLong: QuestScene = {
      spaceId: 0, tileX: 20, tileY: 30, withinTiles: 6, cast: testScene(0, 20, 30).cast,
      steps: [{ ticks: 700, does: [{ kind: 'hold', on: true }] }, { ticks: 40, does: [{ kind: 'hold', on: false }], ends: 'one', next: null }],
    };
    const q = questWorld(sample(tooLong));
    q.accept(); begins(q);
    q.run(599); expect(q.held()).toBe(true);
    q.run(2); expect(q.held()).toBe(false);
  });

  it('blocks starting a dark or held scene while an enemy is near, and breaks off on death or disconnect', () => {
    const q = questWorld(sample(heldScene));
    q.db['world_npc']!.insert({ id: 77n, spaceId: 0, ...tileAnchor(22, 30), health: 50 });
    q.db['outdoor_enemy_profile']!.insert({ npcId: 77n });
    q.accept(); q.stand(HERE); q.run(10);
    // Enemy within 14 tiles blocks dark/held scene from being called.
    expect(q.seen()).toBeUndefined();
    // Once the enemy is defeated, the scene starts and protects the player.
    (q.db['world_npc']!['id'] as { update(row: Row): void }).update({ id: 77n, spaceId: 0, ...tileAnchor(22, 30), health: 0 });
    q.run(10); q.look();
    expect(q.seen()).toBeDefined();
    expect(q.safe()).toBe(true);
    // Knockout (healthCenti === 0) immediately breaks the scene off on the next tick.
    (q.db['player_stats']!['identity'] as { update(row: Row): void }).update({ identity: q.w.me, healthCenti: 0 });
    q.run(1);
    expect(q.seen()).toBeUndefined();
    expect(q.held()).toBe(false);
    expect(q.safe()).toBe(false);
    // Revive, resume, and verify pauseScenesFor (knockout/delve exit) clears cleanly.
    (q.db['player_stats']!['identity'] as { update(row: Row): void }).update({ identity: q.w.me, healthCenti: 10_000 });
    q.run(10); q.look();
    expect(q.seen()).toBeDefined();
    q.pauseFor();
    expect(q.seen()).toBeUndefined();
    expect(q.held()).toBe(false);
  });

  it('wires heldInScene, protectedInScene, and knockout cleanup into world/index.ts', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    const slice = (from: string, until: string) => { const at = src.indexOf(from); expect(at, from).toBeGreaterThan(0); return src.slice(at, src.indexOf(until, at)); };
    expect(slice('function acceptMovementIntent(', '\n}\n')).toContain('heldInScene(');
    expect(slice('function spendPlayerHunger(', '\n}\n')).toContain('heldInScene(');
    expect(slice('function recoverOutdoorKnockout(', '\n}\n')).toContain('wakeAfterKnockout(');
    expect(slice('function wakeAfterKnockout(', '\n}\n')).toContain('pauseScenesFor(');
    expect(slice('function finishRogueRun(', '\n}\n')).toContain('bringRogueMemberHome(');
    expect(slice('function bringRogueMemberHome(', '\n}\n')).toContain('pauseScenesFor(');
    expect(slice('const outdoorPlayers =', 'const watch =')).toContain('protectedInScene(');
    expect(slice('stepTraversalHazards(ctx, authorityTick,', 'finishWonRogueRuns')).toContain('protectedInScene(');
  });
});
