import { paperPresent } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, honestWorth, TILE_SIZE_FIXED as TILE, townGood, townLawOf } from '@orchard/sim';
import type { GameLockModel } from '@orchard/ui/game';
import { buyerModel, guardModel, lasting, TownLawClient, type TownLockRecord, type TownRecord, type TownView } from './town-law.js';
import { lockKeys } from './town-window.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const registry = bootstrapContentRegistry(), law = townLawOf(registry)!, good = townGood(law, 'smith_goblet')!, space = registry.spaces.get(good.space)!.spaceId, MICROS = 1_790_000_000_000_000n, DAY = Number(MICROS / 86_400_000_000n);
const view = (more: Partial<TownView> = {}): TownView => ({ registry, spaceId: space, tick: 100, hour: 12, micros: MICROS, purse: 100_000n, carries: () => 0, inHand: 'empty', itemName: kind => kind.replaceAll('_', ' '), ...more });
const record = (more: Partial<TownRecord> = {}): TownRecord => ({ takenGoods: [], takenDays: [], carriedGoods: [], handGood: '', handStage: '', handSinceTick: 0n, handDueTick: 0n, soughtStage: '', soughtDueTick: 0n, guard: 0n, ledAtMicros: 0n, ledToCell: false, ledBy: 0n, cellOpen: false, releaseMicros: 0n,
  warnedUntil: 0n, dearerUntil: 0n, day: DAY, clearedToday: 0, soldTo: [], soldDays: [], soldBronze: [], trust: 0, knownWhen: [], knownKinds: [], knownWhat: [], knownOwed: [], knownUntil: [], ...more });
/** What the guards know of: the deed, what it was about, and what is gone since. */
const knows = (...deeds: readonly (readonly [string, string, number])[]): Partial<TownRecord> => ({ knownKinds: deeds.map(([kind]) => kind), knownWhat: deeds.map(([, what]) => what), knownOwed: deeds.map(([, , owed]) => owed), knownUntil: deeds.map(() => MICROS + 1n) });
const beside = { position: { x: good.x * TILE / 16, y: good.y * TILE / 16 + TILE / 2 }, low: true };
const EAST = BigInt(registry.npcs.get('npc:town_guard_east')!.runtimeId), BUYER = BigInt(registry.npcs.get(law.buyer.npc)!.runtimeId);

function screen(first?: TownRecord, signed = false) {
  let work: TownLockRecord | undefined, lockOpen = false; const shownLocks: GameLockModel[] = [], lockWindow = { get isOpen() { return lockOpen; }, open: (next: GameLockModel) => { lockOpen = true; shownLocks.push(next); }, refresh: (next: GameLockModel) => { shownLocks.push(next); }, close: () => { lockOpen = false; } };
  let own = first;
  const calls = { standing: vi.fn<() => { holder: string; word: string }[]>(() => []), own: () => own, ask: vi.fn(), take: vi.fn(), letGo: vi.fn(), putBack: vi.fn(), food: vi.fn(), settle: vi.fn(), sell: vi.fn(), clear: vi.fn(), lock: () => work, begin: vi.fn(), pin: vi.fn(), ease: vi.fn() }, tell = vi.fn(), sound = vi.fn();
  const client = new TownLawClient({ calls, tell, sound, lockWindow, suspend: vi.fn(), signed: () => signed });
  const offers = (who = beside, at = view(), people: Parameters<TownLawClient['interactions']>[2] = []) => client.interactions(at, who, people).filter(({ stableId }) => stableId === 'town_good:smith_goblet' || stableId.startsWith('town_person'));
  return { lockWindow, shownLocks, work: (next: TownLockRecord | undefined) => { work = next; }, client, calls, tell, sound, offers, set: (next: TownRecord | undefined) => { own = next; } };
}

describe('taking', () => {
  it('is offered only to somebody who walks low, so that nobody takes a thing by a wrong key', () => {
    const { offers } = screen();
    expect(offers({ ...beside, low: false })).toEqual([]);
    expect(offers()).toHaveLength(1);
  });
  it('looks first, then says whose it is, and only then takes it', () => {
    const it = screen(); expect(it.offers()[0]!.prompt).toBe('[E] Look at the gold goblet'); it.offers()[0]!.activate();
    expect(it.calls.ask).toHaveBeenCalledWith('smith_goblet'); expect(it.calls.take).not.toHaveBeenCalled();
    it.set(record({ handGood: 'smith_goblet', handStage: 'asked' })); expect(it.offers()[0]!.prompt).toContain('It belongs to Bram'); it.offers()[0]!.activate(); expect(it.calls.take).toHaveBeenCalledWith('smith_goblet');
    it.set(record({ handGood: 'smith_goblet', handStage: 'taking' })); it.offers()[0]!.activate(); expect(it.calls.letGo).toHaveBeenCalled();
    it.set(record({ carriedGoods: ['smith_goblet'], takenGoods: ['smith_goblet'], takenDays: [DAY] })); it.offers()[0]!.activate(); expect(it.calls.putBack).toHaveBeenCalledWith('smith_goblet');
    it.set(record({ takenGoods: ['smith_goblet'], takenDays: [DAY] })); expect(it.offers()).toEqual([]);
    it.set(record({ takenGoods: ['smith_goblet'], takenDays: [DAY - 1] })); expect(it.offers()).toHaveLength(1);
  });
  it('is drawn on its table until this player has it, and never in another room', () => {
    const it = screen(record()), enqueue = vi.fn(), scene = { context: {} as never, cameraX: 0, cameraY: 0, scale: 1, picture: () => ({}) as never, enqueue, own: null }, ties = () => enqueue.mock.calls.map(([, , item]) => (item as { tie: string }).tie);
    it.client.enqueue(view(), scene); expect(ties()).toHaveLength(law.goods.filter(one => one.space === good.space && one.inside === undefined && paperPresent(one.id, DAY)).length); expect(ties()).toContain('town_good:smith_goblet');
    enqueue.mockClear(); it.set(record({ carriedGoods: ['smith_goblet'] })); it.client.enqueue(view(), scene); expect(ties()).not.toContain('town_good:smith_goblet');
    enqueue.mockClear(); it.client.enqueue(view({ spaceId: 0 }), scene); expect(ties().filter(tie => tie.startsWith('town_good:'))).toEqual([]);
  });
  it('tells once what has happened, and nothing about what was so before', () => {
    const it = screen(record({ carriedGoods: ['smith_goblet'] })); it.client.update(view(), [], null); expect(it.tell).not.toHaveBeenCalled();
    it.set(record({ handStage: 'warned' })); it.client.update(view(), [], null); it.client.update(view(), [], null); expect(it.tell).toHaveBeenCalledOnce(); expect(it.sound).toHaveBeenCalledExactlyOnceWith('seen');
  });
});

describe('food on a table', () => {
  const at = (id: string) => { const food = townGood(law, id)!; return { here: view({ spaceId: registry.spaces.get(food.space)!.spaceId }), who: { position: { x: food.x * TILE / 16, y: food.y * TILE / 16 + TILE / 2 }, low: false } }; };
  const open = (it: ReturnType<typeof screen>, id: string) => { const { here, who } = at(id); it.client.interactions(here, who, []).find(({ stableId }) => stableId === `town_food:${id}`)!.activate(); return it.client.talk!.talk.page!; };
  it('is offered to everybody, upright too, and asks what to do with it', () => {
    const it = screen(), page = open(it, 'hall_bread');
    expect(page.answers.map(({ id }) => id)).toEqual(['food:eat', 'food:take', 'food:leave']); expect(it.client.thing).toBe('bread');
    it.client.answer('food:eat'); expect(it.calls.food).toHaveBeenCalledExactlyOnceWith('hall_bread', true); expect(it.client.talk).toBeNull(); expect(it.client.thing).toBeNull();
    open(it, 'hall_pear'); it.client.answer('food:leave'); expect(it.calls.food).toHaveBeenCalledOnce();
  });
  it('says whose it is and what it costs to be seen', () => {
    expect(open(screen(), 'inn_bread').body).toMatch(/^This belongs to .+ If somebody sees you take it, it costs you 40 bronze\.$/u);
  });
  it('is gone for the day once it is had, and a laid table gives no second piece', () => {
    const it = screen(record({ takenGoods: ['hall_bread'], takenDays: [DAY] })), { here, who } = at('hall_bread');
    expect(it.client.interactions(here, who, []).some(({ stableId }) => stableId === 'town_food:hall_bread')).toBe(false);
    expect(open(it, 'hall_chicken').answers.map(({ id }) => id)).toEqual(['food:leave']);
  });
  it('closes when one steps away from the table', () => {
    const it = screen(), { here, who } = at('hall_bread'); open(it, 'hall_bread');
    it.client.update(here, [], who.position); expect(it.client.talk).not.toBeNull();
    it.client.update(here, [], { x: 0, y: 0 }); expect(it.client.talk).toBeNull();
  });
});

describe('a guard', () => {
  const held = record({ soughtStage: 'held', guard: EAST, soughtDueTick: 1_300n, carriedGoods: ['smith_goblet'], ...knows(['took_hand', 'smith_goblet', 0]) }), guard = { id: EAST, spaceId: space, x: beside.position.x, y: beside.position.y, displayName: 'Town Guard' }, guardAt = { x: beside.position.x + TILE, y: beside.position.y };
  it('asks by itself, and again only when spoken to', () => {
    const it = screen(held); it.client.update(view(), [guard], null);
    expect(it.client.talk?.npcId).toBe(EAST);
    it.client.dismiss(); it.client.update(view(), [guard], null);
    expect(it.client.talk).toBeNull(); expect(it.calls.settle).not.toHaveBeenCalled();
    it.offers(beside, view(), [guard])[0]!.activate(); expect(it.client.talk?.talk.time?.left).toBe(1);
    it.client.answer('watch:pay'); expect(it.calls.settle).toHaveBeenCalledWith('pay');
    it.set(record()); it.client.update(view(), [guard], null); expect(it.client.talk).toBeNull();
  });
  it('has their question answered first, before any talk with them or with somebody nearer', () => {
    const interactions = new WorldInteractionRegistry<typeof held, never>(), { client } = screen(held), talk = vi.fn(), at = beside.position;
    interactions.register('talk', () => [{ kind: 'merchant', stableId: 'merchant:guard', ...guardAt, prompt: 'talk', activate: talk }, { kind: 'merchant', stableId: 'merchant:near', x: at.x, y: at.y, prompt: 'talk', activate: talk }]);
    interactions.register('town-law', () => client.interactions(view(), beside, [{ ...guard, ...guardAt }]));
    expect(interactions.resolve(held, at.x, at.y)?.prompt).toBe('[E] Answer Town Guard');
  });
  it('notes each price, the value of a missing goblet and what a short purse can cover', () => {
    const list = record({ ...held, carriedGoods: [], ...knows(['took_hand', 'smith_goblet', 840], ['picked_brass', 'smith_chest', 0], ['would_not_leave', 'private_area:ember_and_iron', 0]) });
    const { page, time } = guardModel(law, list, view(), 'Night Guard');
    expect(time).toEqual({ left: 1, hurry: false });
    expect(page.body).toContain('gold goblet'); expect(page.body).toContain('Say nothing and you sit.');
    expect(page.body).not.toContain('watch-book');
    expect(page.answers.map(({ note }) => note)).toEqual(['12 silver 40 bronze', '8 silver 40 bronze and 2 and a half minutes in the cell', undefined]);
    expect(page.answers[2]!.label).toBe('Show me the log.');
    expect(page.book.entries.map(({ price }) => price)).toEqual(['2 silver or 1 minute', '1 silver 50 bronze or 1 minute', '50 bronze or half a minute']);
    expect(page.book.entries[0]).toMatchObject({ heading: 'Ember and Iron', deed: 'Took the gold goblet.', returned: 'Not given back, 8 silver 40 bronze to make good.' });
    expect(page.book.entries[1]!.deed).toBe('Opened Bram’s chest without a key.');
    const [pay, sit] = guardModel(law, list, view({ purse: 640n }), 'Night Guard').page.answers;
    expect(pay!.note).toBe('Short of 12 silver 40 bronze. 6 silver 40 bronze and 2 minutes in the cell');
    expect(sit!.note).toBe('6 silver 40 bronze and 3 minutes and 10 seconds in the cell');
  });
  it('speaks of the worst three, newest first for ties, and keeps the words while the time runs', () => {
    const list = record({ ...held, knownWhen: [1n, 0n], ...knows(['took_hand', 'smith_goblet', 0], ['picked_iron', 'store_cupboard', 0], ['ran_away', '', 0], ['picked_steel', 'archive_desk', 0], ['struck_guard', '', 0]) });
    const { page } = guardModel(law, list, view(), 'Guard');
    expect(page.body).not.toContain('goblet'); expect(page.body).toContain('[[page:watch-book|And the list just goes on.]]');
    expect(page.answers).toHaveLength(2); expect(page.book.entries).toHaveLength(5);
    expect(page.book.entries[0]!.heading).toContain('Day 1, 6:00'); expect(page.book.entries[1]!.heading).not.toContain('Day');
    const gone = guardModel(law, { ...list, knownOwed: [840, 0, 0, 0, 0] }, view(), 'Guard');
    expect(gone.page.body).toContain('gold goblet');
    const later = guardModel(law, list, view({ tick: 1200 }), 'Guard');
    expect(later.page.body).toBe(page.body); expect(later.time.hurry).toBe(true);
  });
  it('says what goes back and omits expired deeds', () => {
    const { page } = guardModel(law, { ...held, knownKinds: ['took_hand', 'ran_away'], knownWhat: ['smith_goblet', ''], knownOwed: [0, 0], knownUntil: [MICROS + 1n, MICROS] }, view(), 'Guard');
    expect(page.book.entries).toHaveLength(1); expect(page.book.entries[0]!.returned).toContain('To be returned');
    expect(page.answers.map(a => a.id)).toEqual(['watch:pay', 'watch:sit']);
    expect(page.body).toContain('What is under your coat goes back.');
  });
  it('has words for every deed that has a price', () => {
    for (const [kind, crime] of Object.entries(law.crimes)) expect(guardModel(law, record(knows([kind, '', 0])), view(), 'Guard').page.book.entries[0]!.deed, kind).toBe(crime!.says.replace('{what}', law.name) + '.');
    expect([0, 1, 20, 30, 60, 90, 130, 600].map(lasting)).toEqual(['no time', '1 second', '20 seconds', 'half a minute', '1 minute', '1 and a half minutes', '2 minutes and 10 seconds', '10 minutes']);
  });
  it('tells whoever got away that they are known, and whoever was only shown the door that the things went back', () => {
    const lost = (more: Partial<TownRecord>) => { const it = screen(record({ soughtStage: 'sought', carriedGoods: ['smith_goblet'], ...more })); it.client.update(view(), [], null); it.set(record({ carriedGoods: more.knownKinds === undefined ? [] : ['smith_goblet'], ...more })); it.client.update(view(), [], null); return it.tell.mock.lastCall![0] as string; };
    expect(lost(knows(['took_hand', 'smith_goblet', 0]))).toContain('know your face'); expect(lost({})).toContain('goes back');
  });
  it('says that a guard was called, unless the sign of the place says it already', () => {
    for (const signed of [false, true]) { const it = screen(record(), signed); it.client.update(view(), [], null); it.set(record({ soughtStage: 'sought' })); it.client.update(view(), [], null); expect(it.sound).toHaveBeenCalledWith('seen'); expect(it.tell).toHaveBeenCalledTimes(signed ? 0 : 1); }
  });
  it('speaks after the fade once, then releases without asking the player to settle again', () => {
    const sitting = record({ soughtStage: 'sitting', ledAtMicros: MICROS, ledBy: EAST, ledToCell: true, releaseMicros: MICROS + 60_000_000n });
    const it = screen(sitting);
    it.client.update(view(), [], null); expect(it.client.talk).toBeNull();
    const awake = view({ micros: MICROS + 4_000_000n });
    it.client.update(awake, [], null);
    expect(it.client.talk?.talk.nodeId).toBe('watch:cell');
    it.client.answer('watch:done'); it.client.update(awake, [], null); expect(it.client.talk).toBeNull();
    it.set({ ...sitting, soughtStage: '' }); it.client.update(view({ micros: MICROS + 60_000_000n }), [], null);
    expect(it.client.talk?.talk.nodeId).toBe('watch:release');
    it.client.dismiss(); expect(it.calls.settle).not.toHaveBeenCalled();
  });
  it('offers the door only to its prisoner and counts real seconds remaining', () => {
    const cell = law.settle.cell!, here = view({ spaceId: registry.spaces.get(law.settle.room.space!)!.spaceId });
    const player = { low: true, position: { x: cell.x * 16, y: (cell.y - 14) * 16 } };
    const it = screen(record({ soughtStage: 'sitting', releaseMicros: MICROS + 88_000_000n }));
    expect(it.client.sitting(here)).toBe('In the cell. 1 minute and 28 seconds left');
    expect(it.client.sitting(here, '[E] Pick the lock')).toBe('[E] Pick the lock · 1:28 left');
    expect(screen().client.interactions(here, player, [])).toEqual([]);
    it.client.interactions({ ...here, carries: () => 1 }, player, [])[0]!.activate();
    expect(it.calls.begin).toHaveBeenCalledWith('cell_door');
  });
  it('lets the player know how long they still sit', () => { expect(screen(record({ soughtStage: 'sitting', soughtDueTick: 700n })).client.sitting(view())).toBe('Watch room. 30 seconds left'); expect(screen().client.sitting(view())).toBeNull(); });
});

describe('the one who buys at night', () => {
  const buyer = { id: BUYER, spaceId: 0, x: 0, y: 0, displayName: 'Night Buyer' }, there = { position: { x: 0, y: 0 }, low: false }, night = view({ spaceId: 0, hour: 23 });
  it('only gives the opening hours by day', () => {
    const it = screen(record({ carriedGoods: ['smith_goblet'] })), day = view({ spaceId: 0 });
    it.offers(there, day, [buyer])[0]!.activate();
    it.client.update(day, [buyer], there.position);
    expect(it.client.talk?.talk.page?.body).toContain('22:00 until 5:00');
    expect(it.client.talk?.talk.page?.answers.map(a => a.id)).toEqual(['buyer:bye']);
    it.client.answer('buyer:bye');
    expect(it.client.talk).toBeNull();
  });
  it('is left alone while they sleep', () => { const it = screen(record({ carriedGoods: ['smith_goblet'] })); expect(it.offers(there, view({ spaceId: 0 }), [{ ...buyer, wanderDirection: 'sleep' }])).toEqual([]); expect(it.offers(there, night, [{ ...buyer, wanderDirection: 'standing' }])).toHaveLength(1); });
  it('sells and keeps what is under the coat, and closes when one walks away', () => {
    const it = screen(record({ carriedGoods: ['smith_goblet'] })); it.offers(there, night, [buyer])[0]!.activate(); expect(it.client.talk).not.toBeNull();
    expect(it.client.talk?.talk.page?.answers.map(a => a.id)).toEqual(['buyer:sell', 'buyer:clear', 'buyer:bye']);
    it.client.answer('buyer:sell'); it.client.update(night, [buyer], there.position);
    expect(it.client.talk?.talk.page?.shop?.rows[0]).toMatchObject({ offerId: 'good:sell:smith_goblet', unitPrice: 420, itemKind: 'gold_goblet' });
    it.client.answer('good:sell:smith_goblet'); expect(it.calls.sell).toHaveBeenCalledWith('smith_goblet');
    it.client.answer('back'); it.client.answer('buyer:clear'); it.client.update(night, [buyer], there.position);
    it.client.answer('good:clear:smith_goblet'); expect(it.calls.clear).toHaveBeenCalledWith('smith_goblet');
    it.client.update(night, [buyer], there.position); expect(it.client.talk).not.toBeNull(); it.client.update(night, [buyer], { x: 9 * TILE, y: 0 }); expect(it.client.talk).toBeNull();
  });
  it('switches tabs, ignores an old sale and shows why nothing else may be kept today', () => {
    const it = screen(record({ carriedGoods: ['smith_goblet', 'inn_cutlery'], clearedToday: 1 }));
    it.offers(there, night, [buyer])[0]!.activate();
    it.client.answer('buyer:sell'); it.client.update(night, [buyer], there.position);
    expect(it.client.talk?.talk.page?.shop?.offers.buy).toBe('Sell');
    it.client.answer('shop:sell'); it.client.update(night, [buyer], there.position);
    const shop = it.client.talk?.talk.page?.shop;
    expect(shop?.offers.sell).toBe('Keep');
    expect(shop?.notice).toContain('One thing a day');
    expect(shop?.rows.map(row => row.maximumQuantity)).toEqual([0, 0]);
    it.client.answer('good:sell:smith_goblet'); it.client.answer('good:clear:smith_goblet');
    expect(it.calls.sell).not.toHaveBeenCalled(); expect(it.calls.clear).not.toHaveBeenCalled();
  });
  it('knows about one kind only for whoever is trusted, and only in their hours', () => {
    const fences = law.fences.map(fence => fence.trade === 'jewellery' ? { ...fence, npc: 'npc:willow_smith' as const } : fence), met = { ...registry, townLaws: new Map([[law.id, { ...law, fences }]]) }, late = { ...night, registry: met };
    const smith = { id: BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId), spaceId: 0, x: 0, y: 0, displayName: 'Bram' }, mine = { carriedGoods: ['smith_goblet', 'furnisher_clock'], trust: 1 };
    expect(screen(record({ ...mine, trust: 0 })).offers(there, late, [smith])).toEqual([]); expect(screen(record(mine)).offers(there, { ...late, hour: 12 }, [smith])).toEqual([]);
    const it = screen(record(mine)); it.offers(there, late, [smith])[0]!.activate(); expect(it.client.talk).not.toBeNull(); it.client.update(late, [smith], there.position); expect(it.client.talk).not.toBeNull();
    const { words, rows } = buyerModel(law, record(mine), night, 'Bram', { id: 'fence:jewellery', trade: 'jewellery' }), worthOf = (good: string) => honestWorth(registry, townGood(law, good)!.item);
    expect(words).toContain('jewellery'); expect(rows.map(({ gives }) => gives)).toEqual([Math.floor(worthOf('smith_goblet') * .7), Math.floor(worthOf('furnisher_clock') * .35)]);
  });
  it('lets nobody keep a second thing on one day, or one they cannot pay', () => {
    const shut = (more: Partial<TownRecord>, at = night) => buyerModel(law, record({ carriedGoods: ['smith_goblet'], ...more }), at, 'Night Buyer').rows[0]!.blocked !== '';
    expect([shut({}), shut({ clearedToday: 1 }), shut({ clearedToday: 1, day: DAY - 1 }), shut({}, { ...night, purse: 3n })]).toEqual([false, true, false, true]);
  });
});

describe('a lock', () => {
  const chest = law.locked.find(({ id }) => id === 'smith_chest')!, before = { position: { x: chest.x * TILE / 16, y: chest.y * TILE / 16 }, low: true }, offers = (it: ReturnType<typeof screen>, at: TownView, who = before) => it.client.interactions(at, who, []).filter(({ kind }) => kind === 'town_lock');
  const working = (more: Partial<TownRecord> = {}): TownRecord => record({ handGood: chest.id, handStage: 'picking', handDueTick: 900n, ...more }), row = (more: Partial<TownLockRecord> = {}): TownLockRecord => ({ lock: chest.id, completed: 0, slips: 0, tries: 0, riseMs: 1400, bandFrom: 480, bandTo: 645, oiled: '', oiledTick: 0n, ...more }), withTools = (kind: string) => ['tension_iron', 'hook_pick', 'fork_pick'].includes(kind) ? 2 : 0, tools = view({ carries: withTools });
  it('is only tried without tools, and worked at with them, and only from the low walk', () => {
    const it = screen(record()); expect(offers(it, tools, { ...before, low: false })).toEqual([]); offers(it, view())[0]!.activate(); expect(it.calls.begin).not.toHaveBeenCalled(); expect(it.tell).toHaveBeenCalledOnce();
    offers(it, tools)[0]!.activate(); expect(it.calls.begin).toHaveBeenCalledWith(chest.id); it.set(record({ takenGoods: [chest.id], takenDays: [DAY] })); expect(offers(it, tools)).toEqual([]);
  });
  it('shows its window while one works at it, sounds for each pin, and lets go when the window is shut', () => {
    const it = screen(working()); it.work(row()); it.client.update(tools, [], null); expect(it.lockWindow.isOpen).toBe(true); expect(it.shownLocks[0]).toMatchObject({ metal: 'brass', pins: 4, pin: 0, riseMs: 1400, from: 480, to: 645 });
    it.work(row({ completed: 1 })); it.client.update(tools, [], null); expect(it.sound).toHaveBeenLastCalledWith('set'); it.work(row({ completed: 1, slips: 1, tries: 1 })); it.client.update(tools, [], null); expect(it.sound).toHaveBeenLastCalledWith('slip');
    it.work(row({ completed: 1, slips: 0, tries: 3 })); it.client.update(tools, [], null); expect(it.sound).toHaveBeenLastCalledWith('broken');
    it.lockWindow.close(); it.client.update(tools, [], null); it.client.update(tools, [], null); expect(it.calls.letGo).toHaveBeenCalledOnce(); expect(it.lockWindow.isOpen).toBe(false);
    it.set(record()); it.client.update(tools, [], null);
    it.set(working({ handSinceTick: 80n })); it.work(row({ lock: 'another' })); it.client.update(tools, [], null);
    expect(it.lockWindow.isOpen).toBe(false);
    it.work(row({ bandFrom: 510, bandTo: 675 })); it.client.update(tools, [], null);
    expect(it.lockWindow.isOpen).toBe(true);
    expect(it.shownLocks.at(-1)).toMatchObject({ from: 510, to: 675 });
  });
  it('of a chest in the wild is offered to whoever stands upright, and the chest stands open for the rest of the day', () => {
    const wild = law.locked.find(({ loot }) => loot !== undefined)!, there = view({ spaceId: 0, carries: withTools }), upright = { position: { x: wild.x * TILE / 16, y: wild.y * TILE / 16 }, low: false }, enqueue = vi.fn(), pictures: string[] = [];
    const it = screen(record()), scene = { context: {} as never, cameraX: 0, cameraY: 0, scale: 1, picture: (kind: string) => { if (kind.startsWith('wild_chest_')) pictures.push(kind); return {} as never; }, enqueue, own: null };
    expect(offers(it, there, upright)[0]!.prompt).toBe(`[E] Pick the lock of the ${wild.name.toLowerCase()}`); it.client.enqueue(there, scene); expect(pictures).toHaveLength(law.locked.filter(({ loot }) => loot !== undefined).length); expect(pictures.every(kind => kind.endsWith('_shut'))).toBe(true);
    it.set(record({ handGood: wild.id, handStage: 'easing' })); it.client.update(there, [], null); it.set(record({ takenGoods: [wild.id], takenDays: [DAY] })); it.client.update(there, [], null); expect(it.tell.mock.lastCall![0]).toContain('is open'); expect(it.sound).toHaveBeenLastCalledWith('open');
    expect(offers(it, there, upright)).toEqual([]); pictures.length = 0; it.client.enqueue(there, scene); expect(pictures).toContain(`wild_chest_${wild.lock}_open`);
  });
  it('opens with its own key, and is oiled first by whoever holds the flask', () => {
    const wild = law.locked.find(({ key }) => key !== undefined)!, upright = { position: { x: wild.x * TILE / 16, y: wild.y * TILE / 16 }, low: false }, it = screen(record()), named = wild.name.toLowerCase();
    const prompt = (more: Partial<TownView>) => offers(it, view({ spaceId: 0, carries: withTools, ...more }), upright)[0]!;
    prompt({ carries: kind => `item:${kind}` === wild.key ? 1 : 0 }).activate(); expect(it.calls.begin).toHaveBeenCalledExactlyOnceWith(wild.id);
    expect([prompt({ carries: () => 1 }).prompt, prompt({ inHand: 'oil_flask' }).prompt]).toEqual([`[E] Open the ${named} with its key`, `[E] Oil the lock of the ${named}`]);
    it.work(row({ lock: '', oiled: wild.id, oiledTick: 200n })); expect(prompt({ inHand: 'oil_flask' }).prompt).toBe(`[E] Pick the lock of the ${named}`); expect(prompt({ inHand: 'oil_flask', tick: 201 }).prompt).toBe(`[E] Oil the lock of the ${named}`);
  });
  it('says which pick works at it and how long that one lasts', () => {
    const it = screen(working()); it.work(row({ slips: 20 })); it.client.update(tools, [], null); expect(it.shownLocks[0]!.picks).toContain('fork pick, 2 with you. This one lasts 4 more slips.');
    it.client.update({ ...tools, inHand: 'hook_pick' }, [], null); expect(it.shownLocks.at(-1)!.picks).toContain('hook pick, 2 with you. This one lasts 2 more slips.');
    it.work(row({ oiled: chest.id, oiledTick: 10_000n })); it.client.update({ ...tools, tick: 9_999 }, [], null); expect(it.shownLocks.at(-1)!.hint).toContain('The oil keeps a slip quieter.');
    it.client.update({ ...tools, tick: 10_000 }, [], null); expect(it.shownLocks.at(-1)!.hint).toContain('A slip can be heard.');
  });
  it('says what was in it', () => { const it = screen(working()); it.work(row()); it.client.update(tools, [], null); it.set(record({ carriedGoods: ['smith_ring'], takenGoods: [chest.id, 'smith_ring'], takenDays: [DAY, DAY] })); it.work(row({ lock: '' })); it.client.update(tools, [], null); expect(it.tell.mock.lastCall![0]).toContain('ruby ring'); expect(it.lockWindow.isOpen).toBe(false); });
  it('is held with a key that is not a press on a button', () => {
    const window = { press: vi.fn(), release: vi.fn(), root: { focus: { current: { id: 'lock.field' } } } };
    expect(lockKeys(window, { type: 'keydown', code: 'Space', repeat: false })).toBe(true); expect(lockKeys(window, { type: 'keydown', code: 'Space', repeat: true })).toBe(true); expect(lockKeys(window, { type: 'keyup', code: 'Space', repeat: false })).toBe(true); expect([window.press.mock.calls.length, window.release.mock.calls.length]).toEqual([1, 1]);
    window.root.focus.current.id = 'lock.ease'; expect(lockKeys(window, { type: 'keydown', code: 'Space', repeat: false })).toBe(false); expect(lockKeys(window, { type: 'keydown', code: 'KeyW', repeat: false })).toBe(false);
  });
});

it('quotes the better of the cook’s two offers, including when the player owes nothing', () => {
  const { calls, client, set } = screen();
  const cook = BigInt(registry.npcs.get('npc:willow_cook')!.runtimeId);
  calls.standing.mockReturnValue([{ holder: 'willowharbour', word: 'Friend' }, { holder: 'guild:farmers', word: 'One of ours' }]);
  expect(client.dearer(view(), cook)).toBe(-50);
  set(record({ dearerUntil: MICROS + 1n }));
  expect(client.dearer(view(), cook)).toBe(law.memory.dearerPermille - 50);
});

it('knows when the shops ask more', () => {
  const it = screen(record({ dearerUntil: MICROS + 1n })), of = (npc: string) => it.client.dearer(view(), BigInt(registry.npcs.get(npc as never)!.runtimeId));
  expect(of('npc:willow_smith')).toBe(law.memory.dearerPermille); it.set(record({ dearerUntil: MICROS })); expect(of('npc:willow_smith')).toBe(0);
});

it('warns a reader of the mark before they touch the shelf lock', () => {
  const it = screen(), spaceId = registry.spaces.get('space:mage_tower_cellar')!.spaceId;
  const read = (readsMark: boolean) => it.client.interactions(view({ spaceId, readsMark }), { low: true, position: { x: 18.5 * TILE, y: 8.5 * TILE } }, [])
    .find(row => row.stableId === 'town_lock:tower_shelf')?.prompt;
  expect(read(false)).toContain('marked shelf');
  expect(read(true)).toContain('Stay low and still to cover the mark');
  expect(it.calls.begin).not.toHaveBeenCalled();
});

it('shows the wizard once, only in the work room, and never repeats the words on the front step', () => {
  const one = screen(), room = view({ spaceId: 65514 }), wizard = BigInt(registry.npcs.get('npc:tower_library')!.runtimeId);
  const show = () => one.client.update(room, [], null);
  one.set(record({ handGood: 'tower_shelf', handStage: 'appearing' })); show();
  expect(one.client.talk).toBeNull();
  one.set(record({ handGood: 'tower_shelf', handStage: 'speaking', handSinceTick: 40n, handDueTick: 160n })); show();
  expect(one.client.talk).toMatchObject({ npcId: wizard, talk: { time: { left: .5 } } });
  expect(one.client.dismiss()).toBe(true);
  show(); expect(one.client.talk).toBeNull();
  one.set(record({ ledBy: wizard, ledAtMicros: MICROS - 5_000_000n }));
  one.client.update(view({ spaceId: 0 }), [], null);
  expect(one.client.talk).toBeNull();
  one.set(record({ handGood: 'covered_shelf', handStage: 'reading' })); show();
  expect(one.client.talk?.talk.page?.letter).toBe(true);
  one.set(undefined); show(); expect(one.client.talk).toBeNull();
});
