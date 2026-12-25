import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { FarmKnocks, farmGateOffer, farmSignLook, farmVisitInteractions, type FarmVisitRow } from './farm-visits.js';

const registry = bootstrapContentRegistry(), closed = { spaceId: 10, gateOpen: false, friendsWelcome: true, ownerName: 'Maple' };
const visit = (state: string, name = 'Ann', untilTick = 500n): FarmVisitRow => ({ id: `10:${name}`, spaceId: 10, account: { toHexString: () => name }, name, state, untilTick });
const sign = { id: 1n, kind: 'farm_sign', definitionId: 'object:farm_sign', tileX: 10, tileY: 10, spaceId: 10 };

describe('before a farm', () => {
  const offer = (role: string | null, row?: FarmVisitRow, home = closed) => farmGateOffer({ registry, home, role, belongs: role !== null, tick: 100n, visit: row });
  it('offers the way in to those who may, and the knocker to everybody else', () => {
    expect(offer('owner')).toEqual({ prompt: 'Enter the farm', does: 'enter' }); expect(offer('guest').does).toBe('enter'); expect(offer(null)).toEqual({ prompt: 'Knock', does: 'knock' });
    expect(offer('guest', undefined, { ...closed, friendsWelcome: false }).does).toBe('knock'); expect(offer(null, undefined, { ...closed, gateOpen: true }).does).toBe('enter');
  });
  it('waits after a knock, goes in after a yes, and leaves it after a no', () => {
    expect(offer(null, visit('asked')).does).toBe('wait'); expect(offer(null, visit('visit')).does).toBe('enter'); expect(offer(null, visit('refused'))).toEqual({ prompt: 'Not today', does: 'wait' });
    expect(offer(null, visit('refused', 'Ann', 100n)).does).toBe('knock');
  });
});
describe('on the farm', () => {
  const offers = (own: boolean, visits: FarmVisitRow[] = []) => {
    const actions = { choose: vi.fn(), answer: vi.fn(), say: vi.fn() };
    return { actions, all: farmVisitInteractions({ registry, spaceId: 10, player: { x: 10.5 * TILE_SIZE_FIXED, y: 11.5 * TILE_SIZE_FIXED }, tick: 100n, home: closed, own, visits, placeables: [sign] }, actions) };
  };
  it('shows on the sign what holds, and lets only the farmer change it', () => {
    expect([farmSignLook({ gateOpen: false, friendsWelcome: false }), farmSignLook(closed), farmSignLook({ gateOpen: true, friendsWelcome: true })]).toEqual(['base', 'friends', 'everybody']);
    const mine = offers(true); mine.all[0]!.activate(); expect(mine.actions.choose).toHaveBeenCalledWith('everybody', 'Everybody is welcome now');
    const guest = offers(false); guest.all[0]!.activate(); expect(guest.actions.choose).not.toHaveBeenCalled(); expect(guest.actions.say).toHaveBeenCalledOnce();
  });
  it('lets the farmer answer the first who knocked, from wherever they are, when nothing else wants the key', () => {
    const { all, actions } = offers(true, [visit('asked', 'Ben', 400n), visit('asked'), visit('visit', 'Cat')]);
    const knock = all.find(({ kind }) => kind === 'farm-knock')!; expect(knock).toMatchObject({ last: true, prompt: '[E] Ben knocks' }); knock.activate(); expect(actions.answer).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ben' }));
    expect(offers(false, [visit('asked')]).all.some(({ kind }) => kind === 'farm-knock')).toBe(false);
  });
});
describe('news of knocks', () => {
  it('comes once, to the farmer for a knock and to whoever knocked for the answer', () => {
    const farmer = new FarmKnocks(), ann = new FarmKnocks(), words = (news: readonly { words: string }[]) => news.map((one) => one.words);
    expect(words(farmer.observe([visit('asked')], 'maple', 1n))).toEqual(['Ann knocks at your farm']); expect(farmer.observe([visit('asked')], 'maple', 2n)).toEqual([]);
    expect(ann.observe([visit('asked')], 'Ann', 1n)).toEqual([]); expect(words(ann.observe([visit('visit')], 'Ann', 2n))).toEqual(['You may come in']); expect(ann.observe([visit('visit')], 'Ann', 600n)).toEqual([]);
  });
});
