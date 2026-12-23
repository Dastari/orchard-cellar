import { afterEach, describe, expect, it } from 'vitest';
import { GameUiRuntime } from '../../game-host/runtime.js';
import { delveSettled, delveTestModel as M, delveTestRecord, delveTestRegistry, delveTestStage, type DelveTestStage, type DelveTestWindow } from '../lab/testing/delve.js';
import { CALM_MS, GIVE_MS, REVEAL_MS, turningAt } from './choice.js';
import { delveFall, delveTime, type DelveStageModel } from './stage.js';
import { delveBestRoom } from './model.js';

const SIZES = [[1280, 720], [390, 844], [844, 390]] as const, DESK: DelveTestWindow = { width: 1280, height: 720, touch: false };
const run = M.run!, offers = [['lucky_strike', 90, 8], ['iron_heart', 233, 27], ['field_dressing', 275, 300]].map(([upgradeId, magnitudePermille, cost], slot) => ({ slot, upgradeId: String(upgradeId), rarity: 'rare', magnitudePermille: Number(magnitudePermille), cost: Number(cost) }));
const shop: DelveStageModel = { ...M, run: { ...run, roomKind: 'shop', maximumWaves: 0, currency: 40 }, offers };
const fight: DelveStageModel = { ...M, offers: [], run: { ...run, phase: 'combat' } };
const open: DelveTestStage[] = [];
afterEach(() => { for (const test of open.splice(0)) test.stage.dispose(); });
async function made(window: DelveTestWindow): Promise<DelveTestStage> { const test = await delveTestStage(window); open.push(test); return test; }
/** Past the pictures and the turning of the cards. */
async function face(test: DelveTestStage, model: DelveStageModel): Promise<void> {
  for (const step of [0, 1, 2_000, REVEAL_MS + 100]) { test.now += step; test.tell(model); test.draw(); await delveSettled(); }
}
const again = (test: DelveTestStage, model: DelveStageModel | null): void => { test.tell(model); test.draw(); };
const names = (test: DelveTestStage): string[] => test.stage.controls().map(part => part.id);

describe('choosing a boon', () => {
  it('takes one card for one press of its number and waits for the answer of the world', async () => {
    const test = await made(DESK); await face(test, M);
    expect(test.stage.choosing).toBe(true);
    test.roots.choice.key({ key: '2', repeat: true }); expect(test.calls).toEqual([]);
    test.roots.choice.key({ key: '2' }); test.roots.choice.key({ key: '1' }); expect(test.calls).toEqual(['choose 1']);
    test.roots.choice.key({ key: 'Escape' }); expect(test.calls).toEqual(['choose 1']);
    again(test, { ...M, run: { ...run, phase: 'doors' }, offers: [], owned: [...M.owned, { upgradeId: 'fletchers_eye', magnitudePermille: 160, stacks: 1 }] });
    // the card flies to the others before the room comes back
    expect(test.stage.choosing).toBe(true);
    test.now += GIVE_MS + 1; again(test, { ...M, run: { ...run, phase: 'doors' }, offers: [] }); expect(test.stage.choosing).toBe(false);
  });
  it('lifts a card at the first tap of a finger and takes it at the second', async () => {
    const test = await made({ width: 390, height: 844 }); await face(test, M);
    test.stage.press('card.2'); expect(test.calls).toEqual([]); again(test, M);
    test.stage.press('card.0'); expect(test.calls).toEqual([]); again(test, M);
    test.stage.press('card.0'); expect(test.calls).toEqual(['choose 0']);
  });
  it('says why a choice failed and lets the player choose again', async () => {
    const test = await made(DESK); await face(test, M);
    test.fail = 'The Delve did not answer'; test.stage.press('card.0'); await delveSettled(); again(test, M);
    test.fail = null; test.stage.press('card.1'); expect(test.calls).toEqual(['choose 0', 'choose 1']);
  });
  it('turns the cards at once where movement is reduced', () => {
    expect(CALM_MS).toBeLessThan(REVEAL_MS);
    for (let ms = 0; ms <= CALM_MS; ms += 20) for (const n of [0, 1, 2]) expect(turningAt(ms, n, true)).toMatchObject({ drop: 0, back: false, narrow: 1, there: true });
    expect([0, 1, 2].map(n => turningAt(CALM_MS, n, false).back)).toEqual([true, true, true]);
    for (const still of [true, false]) for (const n of [0, 1, 2]) expect(turningAt(still ? CALM_MS : REVEAL_MS, n, still)).toEqual({ drop: 0, back: false, narrow: 1, light: 1, see: 1, there: true });
  });
  it('is made of plain values: a run id of 64 bits does not stop it', async () => {
    const test = await made(DESK); await face(test, { ...M, offers: M.offers.map(offer => ({ ...offer, id: `2:${offer.slot}`, runId: 2n })) }); expect(names(test)).toContain('card.2');
  });
});

describe('the Trader', () => {
  it('sells as long as you can pay and says how much is missing', async () => {
    const test = await made(DESK); await face(test, shop);
    test.stage.press('card.2'); expect(test.calls).toEqual([]);
    test.stage.press('card.0'); expect(test.calls).toEqual(['choose 0']);
    const left: DelveStageModel = { ...shop, run: { ...shop.run!, currency: 32 }, offers: offers.slice(1), owned: [...M.owned, { upgradeId: 'lucky_strike', magnitudePermille: 90, stacks: 1 }] };
    again(test, left); test.now += GIVE_MS + 1; again(test, left); again(test, left);
    expect(test.stage.choosing).toBe(true); expect(names(test)).not.toContain('card.0');
    test.stage.press('card.1'); expect(test.calls).toEqual(['choose 0', 'choose 1']);
  });
  it('lets you go with Escape, once', async () => {
    const test = await made(DESK); await face(test, shop);
    test.roots.choice.key({ key: 'Escape' }); test.roots.choice.key({ key: 'Escape' }); expect(test.calls).toEqual(['leave trader']);
  });
  it('stays open when leaving fails', async () => {
    const test = await made(DESK); await face(test, shop);
    test.fail = 'No'; test.roots.choice.key({ key: 'Escape' }); await delveSettled(); again(test, shop); test.fail = null; test.roots.choice.key({ key: 'Escape' });
    expect(test.calls).toEqual(['leave trader', 'leave trader']);
  });
});

describe('the way in and the way out', () => {
  const outside: DelveStageModel = { ...M, run: null, offers: [], owned: [], recent: false };
  it('starts one run from the entrance and closes when the run is there', async () => {
    const test = await made(DESK); again(test, outside); test.stage.open('entrance'); test.draw();
    expect(test.stage.talkingNow).toBe(true); expect(test.stage.covering).toBe(true);
    test.roots.talk.key({ key: 'Enter' }); test.roots.talk.key({ key: 'Enter' }); expect(test.calls).toEqual(['start']);
    again(test, fight); expect(test.stage.talkingNow).toBe(false); expect(test.stage.running).toBe(true);
  });
  it('asks before a run is given up and stays by default', async () => {
    const test = await made(DESK); again(test, fight); test.stage.open('entrance'); expect(test.stage.talkingNow).toBe(false);
    test.stage.open('leave'); test.draw(); expect(test.stage.covering).toBe(false);
    test.roots.talk.key({ key: 'Escape' }); expect(test.calls).toEqual([]); again(test, fight); expect(test.stage.talkingNow).toBe(false);
  });
  it('shows an ending by itself once, and not days later', async () => {
    const test = await made(DESK), ended: DelveStageModel = { ...outside, recent: true, record: delveTestRecord };
    again(test, ended); expect(test.stage.talkingNow).toBe(true); test.roots.talk.key({ key: 'Escape' });
    again(test, ended); expect(test.stage.talkingNow).toBe(false);
    again(test, { ...ended, record: { ...delveTestRecord, runId: 8n }, recent: false }); expect(test.stage.talkingNow).toBe(false);
    again(test, { ...ended, record: { ...delveTestRecord, runId: 9n, outcome: 'left' } }); expect(test.stage.talkingNow).toBe(false);
    again(test, { ...ended, record: { ...delveTestRecord, runId: 10n } }); expect(test.stage.talkingNow).toBe(true);
  });
  it('forgets everything when somebody else plays', async () => {
    const test = await made(DESK); again(test, outside); test.stage.open('entrance'); again(test, { ...outside, sessionKey: 'other' }); expect(test.stage.talkingNow).toBe(false);
  });
});

describe('the run over the game', () => {
  const doors: DelveStageModel = { ...fight, run: { ...run, phase: 'doors' }, doors: [{ slot: 0, kind: 'shop', side: 'west', x: -40, y: 400, near: false }, { slot: 1, kind: 'elite', side: 'east', x: 270, y: 400, near: true }],
    clear: { ribbonRight: 156, ribbonBottom: 38, mapLeft: 259, mapBottom: 96, bars: { x: 122, y: 742, w: 72, h: 28 }, chipsRight: 200, taken: [{ x: 122, y: 774, w: 147, h: 60 }] } };
  it('gives a finger a button for the door it stands at, and leaves every other press to the game', async () => {
    const test = await made({ width: 390, height: 844 }); again(test, doors); again(test, doors);
    const runtime = new GameUiRuntime(); runtime.register({ id: 'delve-run', root: test.roots.run, priority: 120, active: () => test.stage.running, blocking: () => false });
    const sign = test.stage.controls().find(part => part.id === 'door.1')!; expect(sign).toBeDefined();
    const at = { x: sign.x + sign.w / 2, y: sign.y + sign.h / 2 };
    for (const type of ['down', 'up'] as const) runtime.pointer({ type, point: at, pointerId: 1, button: 0 }, { hostId: 'delve-run' });
    expect(test.calls).toEqual(['door 1']);
    expect(runtime.pointer({ type: 'down', point: { x: 190, y: 420 }, pointerId: 2, button: 0 }, { hostId: 'delve-run' })).toBeFalsy(); expect(test.roots.run.focus.current).toBeNull();
    runtime.dispose();
    const mouse = await made(DESK); again(mouse, doors); expect(names(mouse)).toEqual([]);
  });
});

it.each(SIZES)('keeps every control inside a window of %ix%i, large enough for a finger, and none on another', async (width, height) => {
  const screens: readonly [string, DelveStageModel, ((test: DelveTestStage) => void)?][] = [['boon', M], ['trader', shop], ['entrance', { ...M, run: null, record: { ...delveTestRecord, outcome: 'left' } }, test => test.stage.open('entrance')], ['end', { ...M, run: null, record: delveTestRecord }], ['leave', fight, test => test.stage.open('leave')]];
  for (const [name, model, before] of screens) {
    const test = await made({ width, height }); await face(test, model); before?.(test); test.draw();
    const parts = test.stage.controls(), { width: w, height: h } = test.stage.design, finger = width / w;
    expect(parts.length, name).toBeGreaterThan(0);
    for (const part of parts) {
      expect(part.x, `${name} ${part.id}`).toBeGreaterThanOrEqual(0); expect(part.y, `${name} ${part.id}`).toBeGreaterThanOrEqual(0);
      expect(part.x + part.w, `${name} ${part.id}`).toBeLessThanOrEqual(w); expect(part.y + part.h, `${name} ${part.id}`).toBeLessThanOrEqual(h);
      if (width < 1000) expect(Math.min(part.w, part.h) * finger, `${name} ${part.id}`).toBeGreaterThanOrEqual(36);
      for (const other of parts) if (other !== part) expect(part.x < other.x + other.w && other.x < part.x + part.w && part.y < other.y + other.h && other.y < part.y + part.h, `${name}: ${part.id} on ${other.id}`).toBe(false);
    }
  }
});

it('says how long a run took and what felled the player in plain words', () => {
  expect([delveTime(100n), delveTime(13_300n), delveTime(90_000n)]).toEqual(['under a minute', '11 min', '1 h 15 min']);
  expect([delveFall('', 0), delveFall('lava', 0), delveFall('Cave Archer', 1), delveFall('Ember Hound', 1), delveFall('Caldera Guardian', 0), delveFall('Caldera Guardian', 1)]).toEqual(['Your Health ran out.', 'The burning ground took the last of your Health.', 'A Cave Archer was too much for you.', 'An Ember Hound was too much for you.', 'The Caldera Guardian was too much for you.', 'The Caldera Guardian got up once more.']);
  expect(delveTestRegistry.upgrades.size).toBeGreaterThan(0);
});
it('knows that a winner has seen the last room', () => expect([delveBestRoom(0, undefined), delveBestRoom(0, 7), delveBestRoom(2, undefined), delveBestRoom(1, 5)]).toEqual([0, 7, 12, 12]));
