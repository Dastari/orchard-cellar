vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tileAnchor, TILE_SIZE_FIXED } from '@orchard/sim';
import type { QuestSceneShown } from '@orchard/sim/quest-engine';
import type { TravelServices, WorldReducerContext } from './index.js';
import { answerScene, lookAtScene, ownSceneRows, pauseScenes, refuseInScene, startTestScene, stepScenes, waitForSceneAnswer } from './quest-scene.js';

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
    travel_cast: table('id', { by_owner: 'owner' }), player_scene: table('id', { by_identity: 'identity', by_state: 'state' }) };
  for (const identity of [me, other]) { db.player_position.insert({ identity, ...tileAnchor(20, 30), spaceId: 0, moving: false }); db.player_public.insert({ identity, online: true }); }
  const services = { advancePlayerStats: () => ({ healthCenti: state.health }), tradeForPlayer: () => state.trade, mountedNpcFor: () => state.mount, handsOccupiedFor: () => false, rogueRunForIdentity: () => null, spaceIsDelve: () => state.delve } as unknown as TravelServices;
  const ctx = (sender: unknown) => ({ db, sender }) as unknown as WorldReducerContext, set = (name: 'player_position' | 'player_public', change: Row): void => { const rows = db[name]; (rows['identity'] as { update(row: Row): void }).update({ ...rows.all().find((row) => row['identity'] === me)!, ...change }); };
  const seen = (who: unknown = me) => { const [row] = ownSceneRows(ctx(who)); return row === undefined ? undefined : { ...row, shown: JSON.parse(row.shown) as QuestSceneShown }; };
  return { db, state, me, other, seen, begin: () => startTestScene(ctx(me), services, state.tick), start: () => { startTestScene(ctx(me), services, state.tick); lookAtScene(ctx(me), services, state.tick); },
    run: (ticks: number) => { for (let i = 0; i < ticks; i += 1) { state.tick += 1n; stepScenes(ctx(me), services, state.tick); } },
    walk: (tiles: number) => set('player_position', { x: tileAnchor(20, 30).x + tiles * TILE_SIZE_FIXED }), online: (online: boolean) => set('player_public', { online }), fight: () => db.player_travel.insert({ identity: me, fightTick: state.tick }),
    pause: () => pauseScenes(ctx(me), state.tick), look: () => lookAtScene(ctx(me), services, state.tick), called: () => { const [row] = ownSceneRows(ctx(me)); return row !== undefined && Object.keys(JSON.parse(row.shown) as object).join() === 'soon'; },
    answer: (answer: string, step = seen()?.step ?? 0) => answerScene(ctx(me), step, answer, state.tick), wait: () => waitForSceneAnswer(ctx(me), seen()!.step),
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
