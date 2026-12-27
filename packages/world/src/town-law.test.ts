vi.mock('spacetimedb/server', () => {
  const column: object = new Proxy({}, { get: () => () => column });
  return { table: () => ({}), t: new Proxy({}, { get: () => () => column }), SenderError: class SenderError extends Error {} };
});
import { describe, expect, it, vi } from 'vitest';
import { paperPresent, realDay, authorityTickAtDayProgress, bootstrapContentRegistry, childrenOf, CELL_DOOR, deckLayer, guardRound, honestWorth, lockPin, onWatch, playerWalkMilliTiles, roomPlanCollisionForSpace, roomSightCollision, skyRadiance, TILE_SIZE_FIXED, TOWN_ALARM, townGood, townLawOf, townLock, type CrimeKind, parsePrivateAreaDefinition, privateAreasAt, type NoiseKind, type AreaGuest, type ContentRegistry, type MapDeck, type MapRegion } from '@orchard/sim';
import { calendarAt, type CalendarLead } from '@orchard/sim/calendar-pace';
import { takeTableFood } from './table-food.js';
import { leaveShelf, askForGood, clearGood, guardLamps, letGoOfGood, ownTownLawRows, putGoodBack, sellGood, settleWithGuard, takeGood, tickTownLaw, townDearer, type TownServices } from './town-law.js';
import { LOOKS_ROUND, wake } from './sleep.js';
import { comesBackInside, minds, ownPrivateAreasRows } from './private-areas.js';
import { beginLock, easeLock, openLock, ownTownLockRows, setPin } from './town-locks.js';
import { ownStandingRows, rememberLocal } from './place-standing.js';
import { knowCrime, noteDeed } from './known-crimes.js';
import { houseDoors, stepRounds, unwatchedPlace } from './people-rounds.js';
import { levelOf } from './decks.js';
import { makeLureNoise, makeNoise, noisesNow } from './noises.js';
import { residentStride } from './residents.js';
import { present, site, type Site } from './resident-route.js';
import { roomRadiance, watchTick, type WatchedPlace } from './watching.js';

const tiles = (value: number) => value * TILE_SIZE_FIXED, registry = bootstrapContentRegistry(), law = townLawOf(registry)!;
const bootstrap = registry;
const NOON = authorityTickAtDayProgress(0n, .25), MIDNIGHT = authorityTickAtDayProgress(0n, .75), DAY = skyRadiance(NOON);
const SMITHY = registry.spaces.get('space:willow_smith')!.spaceId, WATCH_ROOM = registry.spaces.get('space:willow_watch_room')!.spaceId, STREET = 0;
const idOf = (npc: string) => BigInt(registry.npcs.get(npc as `npc:${string}`)!.runtimeId);
const EAST = idOf('npc:town_guard_east'), WEST = idOf('npc:town_guard_west'), SMITH = idOf('npc:willow_smith'), BUYER = idOf('npc:quay_night_buyer');
/** The gold goblet on the table of the smith. */
const GOBLET = 'smith_goblet', worth = honestWorth(registry, 'item:gold_goblet');

/** A town without walls: the tables this file uses, one player and the people one puts there. */
function town({ calendarTick = NOON, purse = 100_000n, furnished = false, decks = [] as readonly MapDeck[], regions = [] as readonly MapRegion[], registry = bootstrap } = {}) {
  const writes = vi.fn();
  type Row = Record<string, unknown>;
  const text = (value: unknown): string => typeof value === 'bigint' || typeof value === 'number' ? String(value) : (value as object).toString();
  const table = (key: string, ...by: string[]) => {
    const held = new Map<string, Row>();
    const put = (row: Row) => { writes(row); held.set(text(row[key]), row); return row; };
    let next = 1n;
    return { held, iter: () => held.values(), insert: (row: Row) => put(row[key] === 0n ? { ...row, [key]: next++ } : row),
      [key]: { find: (id: unknown) => held.get(text(id)) ?? null, update: put, delete: (id: unknown) => { writes(id); return held.delete(text(id)); } },
      ...Object.fromEntries(by.map(name => [`by_${name}`, { filter: (value: unknown) => {
        const column = { space: 'spaceId', chunk: 'spaceId', identity: 'identity', maker: 'maker' }[name]!, wanted = Array.isArray(value) ? value[0] : value;
        return [...held.values()].filter(row => text(row[column]) === text(wanted));
      } }])) };
  };
  const db = {
    connection_presence_v2: table('connectionId', 'identity'), connection_notice: table('connectionId'), player_stats: table('identity'), character_spell: table('id', 'identity'),
    chance_key: table('id'), player_known_recipe: table('id'),
    player_position: table('identity'), player_input: table('identity'), player_cover: table('identity'), player_wallet: table('identity'),
    npc_doubt: table('npcId'), spell_state: table('id', 'space'), world_npc: table('id', 'chunk'), world_speech: table('id', 'space'), world_clock: table('id'), world_placeable: table('id', 'chunk'),
    local_standing: table('identity'), inn_supply: { town: { find: () => null } }, active_dialogue: table('identity'), town_taken: table('id', 'identity'), town_hand: table('identity'), town_name: table('identity'), town_sought: table('identity'), town_guard: table('npcId'), town_lock: table('identity'), town_sold: table('id', 'identity'), trespass: table('identity'), area_welcome: table('identity'), area_pursuit: table('npcId', 'identity'), town_heard: table('npcId'), door_thread: table('identity'), world_noise: table('id', 'maker'), town_deed: table('id'), known_crime: table('id', 'identity'),
  };
  const me = { toString: () => 'me', toHexString: () => 'me', isEqual: (other: unknown) => String(other) === 'me' };
  let tick = 1_000n, offlineMicros = 0n, night = false, mounted = false, trust = 0, guest: AreaGuest = { everywhere: false, business: new Set<bigint>(), facts: () => ({ statistic: () => 0n, itemCount: () => 0 }) as never }, hour = calendarTick, lead: CalendarLead | null = null, away = false;
  const start = 1_790_000_000_000_000n, bag: string[] = [], found: string[] = [], eaten: string[] = [], blows: number[] = [], struckFrom: bigint[] = []; let health = 1_000;
  const ctx = { db, sender: me, databaseIdentity: 'the world', get timestamp() { return { microsSinceUnixEpoch: start + tick * 50_000n + offlineMicros }; } } as never;
  const stand = (more: Row) => { db.player_position.held.set('me', { identity: me, spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6), chunkX: 0, chunkY: 1, moving: false, low: true, shroud: 0, actionKind: 'none', actionStartedTick: 0n,
    equippedKind: 'none', equippedLit: false, ...db.player_position.held.get('me'), ...more }); };
  stand({});
  db.player_input.held.set('me', { identity: me, sprinting: false });
  db.player_wallet.held.set('me', { identity: me, balanceBronze: purse });
  db.world_clock.held.set('0', { id: 0, authorityTick: tick });
  const person = (id: bigint, spaceId: number, x: number, y: number, facing: string) => db.world_npc.held.set(String(id), { id, spaceId, x: tiles(x + .5), y: tiles(y + .5), chunkX: 0, chunkY: 0, facing, moving: false, health: 100, wanderDirection: 'standing', displayName: 'Somebody', rider: undefined });
  const services: TownServices = {
    registry: () => registry, calendarTick: () => calendarTick, busyHands: () => false,
    requireReady: () => { if (mounted) throw new Error('mounted_action_forbidden'); }, mayBeLed: () => !mounted,
    teleport: (_ctx, _position, spaceId, x, y) => stand({ spaceId, x, y }), give: (_ctx, item) => { bag.push(item); return true; }, eat: (_ctx, item) => { eaten.push(item); }, has: (_ctx, item) => bag.includes(item), spend: (_ctx, item) => { bag.splice(bag.indexOf(item), 1); }, earned: () => undefined, trust: () => trust, find: (_ctx, _identity, loot) => { found.push(loot); },
    areas: { guest: () => guest },
    strike: (_ctx, _one, from, permille, door) => { blows.push(permille); struckFrom.push((from as unknown as { readonly id: bigint }).id); health -= permille; if (health <= 0 && door !== null) { health = 350; stand({ spaceId: door.spaceId, x: door.x, y: door.y }); } },
  };
  const size = 640, layer = deckLayer(decks), open = { width: size, height: size, blocked: new Uint8Array(size * size), ...(layer === undefined ? {} : { decks: layer }) };
  // Furnished: the real smithy, with its counter between the smith and whoever buys something.
  const place: WatchedPlace = { ...furnished ? { collision: roomPlanCollisionForSpace(registry, SMITHY)!, tall: () => roomSightCollision(registry, SMITHY) } : { collision: open }, radiance: furnished ? roomRadiance(registry.spaces.get('space:willow_smith')!.ambient as never) : DAY, raining: false, lampsLit: true, map: null, biomeAt: () => 'meadow' };
  let owned: ReadonlySet<bigint> = new Set();
  const step = (count = 1) => { for (let n = 0; n < count; n += 1) {
    tick += 1n; db.world_clock.held.set('0', { id: 0, authorityTick: tick });
    const players = (away ? [] : [...db.player_position.held.values()]) as never, watch = watchTick(ctx, registry, tick, players, () => night ? { ...place, radiance: 0 } : place, { noises: noisesNow(db as never, tick) });
    watch.settleCovers();
    owned = tickTownLaw(ctx, services, { tick, calendarTick: lead === null ? hour : calendarAt(lead, tick), lead: lead ?? hour - tick, players, watch, ground: space => furnished && (space === SMITHY || space === WATCH_ROOM) ? roomPlanCollisionForSpace(registry, space) : open, regions: () => regions, up: one => levelOf(one, open), write: npc => { writes(npc); db.world_npc.held.set(String(npc.id), npc); } });
  } };
  const said = () => [...db.world_speech.held.values()].map(({ body }) => body as string), hears = (word: keyof typeof law.words) => said().some(line => law.words[word].includes(line));
  const ask = () => askForGood(ctx, services, GOBLET), take = () => takeGood(ctx, services, GOBLET);
  /** Both presses and the wait between them. */
  const reach = () => { ask(); step(10); take(); };
  const name = () => db.town_name.held.get('me'), sought = () => db.town_sought.held.get('me'), taken = () => db.town_taken.held.get(`me:${GOBLET}`), hand = () => db.town_hand.held.get('me'), purseNow = () => db.player_wallet.held.get('me')!['balanceBronze'] as bigint;
  const guard = (id = EAST) => db.world_npc.held.get(String(id))!;
  /** As if somebody had it under the coat already. */
  const carry = () => { reach(); step(80); expect(taken()).toMatchObject({ carried: true }); };
  /** Somebody saw them do it. */
  const knows = (kind: CrimeKind, what = '') => knowCrime(ctx, services, me as never, kind, SMITH, what), deeds = () => [...db.known_crime.held.values()].map(({ kind, what, owedBronze, waived }) => ({ kind, what, owedBronze, waived }));
  /** Held by a guard with the goblet under the coat, which somebody saw them take. */
  const caught = () => { carry(); knows(`took_${townGood(law, GOBLET)!.size}`, GOBLET); db.town_sought.held.set('me', { identity: me, stage: 'held', sinceTick: tick, dueTick: tick + 1_200n, spaceId: SMITHY, x: 0, y: 0, seenTick: tick, besideTick: tick, guard: EAST }); person(EAST, SMITHY, 16, 24, 'left'); db.town_guard.held.set(String(EAST), { npcId: EAST, leg: 0, via: -1, target: me, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 }); };
  const noise = (kind: NoiseKind, spaceId = SMITHY, x = 15, y = 24) => makeNoise(db as never, me as never, { spaceId, x: tiles(x + .5), y: tiles(y + .5) }, kind, tick);
  /** A pebble that lands here, thrown from the other end of the room. */
  const pebble = (turn: 1 | 2 | 3, x = 13, y = 26) => makeLureNoise(db as never, { maker: me as never, spaceId: SMITHY, x: tiles(x + .5), y: tiles(y + .5), reach: tiles(6), fromX: tiles(x + .5), fromY: tiles(y - 9.5) }, turn, tick);
  const micros = () => start + tick * 50_000n + offlineMicros;
  return { eaten, micros, darken: () => { night = true; }, noise, pebble, said, heard: (id = WEST) => db.town_heard.held.get(String(id)), doubt: (id = SMITH) => db.npc_doubt.held.get(String(id)), owns: () => { step(); return [...owned]; }, now: () => tick, ctx, services, db, writes, bag, found, blows, struckFrom, pursuit: (id = SMITH) => db.area_pursuit.held.get(String(id)), stand, person, step, hears, ask, take, reach, carry, knows, deeds, caught, name, sought, taken, hand, purseNow, guard, inside: () => db.trespass.held.get('me'), shut: (tileX: number, tileY: number) => { open.blocked[tileY * size + tileX] = 1; }, welcome: (more: Partial<AreaGuest>) => { guest = { ...guest, ...more }; }, pace: (run: CalendarLead) => { lead = run; }, clock: (at: bigint) => { hour = at; }, leaveGame: (gone: boolean, seconds = 0) => { away = gone; offlineMicros += BigInt(seconds) * 1_000_000n; }, mount: (on: boolean) => { mounted = on; }, trusted: (step: number) => { trust = step; }, minutes: (count: number) => { tick += BigInt(count * 1_200); } };
}

const until = (it: ReturnType<typeof town>, done: () => boolean, most = 1_600) => { for (let n = 0; n < most && !done(); n += 5) it.step(5); return done(); };

describe('taking a thing of the town', () => {
  it('needs two presses with time to read between them, from the low walk', () => {
    const it = town();
    expect(it.take).toThrow('town_look_first');
    it.ask(); it.step(2);
    expect(it.hand()).toMatchObject({ stage: 'asked' });
    expect(it.take).toThrow('town_too_quick');
    it.step(10); it.take(); it.step(120);
    expect(it.taken()).toMatchObject({ item: 'item:gold_goblet', carried: true });
    const upright = town(); upright.stand({ low: false });
    expect(upright.ask).toThrow('town_stand_low');
  });
  it('forgets the first press, so that an old one never counts', () => {
    const it = town(); it.ask(); it.step(250);
    expect(it.hand()).toBeUndefined();
    expect(it.take).toThrow('town_look_first');
  });
  it('takes nothing when one lets go, stands up or steps away', () => {
    for (const leave of [(it: ReturnType<typeof town>) => letGoOfGood(it.ctx), (it: ReturnType<typeof town>) => it.stand({ low: false }), (it: ReturnType<typeof town>) => it.stand({ x: tiles(15.7) })]) {
      const it = town(); it.reach(); it.step(3); leave(it); it.step(200);
      expect(it.taken()).toBeUndefined();
    }
  });
  it('gives each thing once a day, and one may put it back', () => {
    const it = town(); it.carry();
    expect(it.ask).toThrow('town_taken_today');
    putGoodBack(it.ctx, it.services, GOBLET);
    expect(it.taken()).toBeUndefined();
    it.ask();
  });
  it('never puts it into the bag', () => { const it = town(); it.carry(); expect(it.bag).toEqual([]); });
});

describe('food on a table', () => {
  const INN = registry.spaces.get('space:willow_inn')!.spaceId, HALL = registry.spaces.get('space:farmers_union_hall')!.spaceId, INNKEEPER = BigInt(registry.npcs.get('npc:willow_innkeeper')!.runtimeId);
  const at = (id: string, spaceId: number) => { const food = townGood(law, id)!, it = town(); it.stand({ spaceId, x: food.x * TILE_SIZE_FIXED / 16, y: (food.y + 12) * TILE_SIZE_FIXED / 16, low: false }); return { ...it, have: (eat: boolean, what = id) => takeTableFood(it.ctx, it.services, what, eat) }; };
  it('gives one piece a day of a laid table, to eat there or to take along, and nobody minds', () => {
    const it = at('hall_bread', HALL); it.person(INNKEEPER, HALL, 14, 17, 'up');
    it.have(true); expect(it.eaten).toEqual(['bread']); expect(it.bag).toEqual([]);
    expect(() => it.have(true)).toThrow('town_taken_today'); expect(() => it.have(false, 'hall_chicken')).toThrow('town_table_once');
    it.step(40); expect(it.deeds()).toEqual([]); expect(it.sought()).toBeUndefined();
    it.leaveGame(false, 86_400); it.have(false, 'hall_chicken'); expect(it.bag).toEqual(['cooked_chicken']);
  });
  it('is a small theft at the inn when somebody sees it: it is known, it has to be paid, and no bell rings', () => {
    const it = at('inn_bread', INN); it.person(INNKEEPER, INN, 19, 28, 'up'); it.have(false); it.step(5);
    expect(it.bag).toEqual(['bread']); expect(it.hears('meal')).toBe(true);
    expect(it.deeds()).toEqual([{ kind: 'took_food', what: 'inn_bread', owedBronze: 15, waived: false }]);
    expect(it.sought()).toBeDefined(); expect(it.writes.mock.calls.some(([row]) => (row as { readonly kind?: unknown } | undefined)?.kind === TOWN_ALARM.speech)).toBe(false);
  });
  it('is nothing at all when nobody sees it, and every piece there is one of its own', () => {
    const it = at('inn_bread', INN); it.person(INNKEEPER, INN, 19, 28, 'down'); it.have(true); it.have(true, 'inn_beef'); it.step(40);
    expect(it.eaten).toEqual(['bread', 'cooked_beef']); expect(it.deeds()).toEqual([]); expect(it.sought()).toBeUndefined();
  });
  it('never goes under the coat, and has to be within reach', () => {
    const it = at('inn_bread', INN); it.stand({ low: true });
    expect(() => askForGood(it.ctx, it.services, 'inn_bread')).toThrow('town_no_such_thing'); expect(() => it.have(true, 'inn_mutton')).toThrow('out_of_range'); expect(() => it.have(true, GOBLET)).toThrow('town_no_such_thing');
  });
});

describe('being seen', () => {
  it('is a warning the first time and no crime', () => {
    const it = town(); it.person(SMITH, SMITHY, 15, 27, 'up'); it.reach(); it.step(80);
    expect(it.hears('notice')).toBe(true);
    expect(it.taken()).toBeUndefined();
    expect(it.sought()).toBeUndefined();
    expect(it.name()!['warnedUntil']).toBeGreaterThan(0n);
  });
  it('calls a guard the second time', () => {
    const it = town(); it.person(SMITH, SMITHY, 15, 27, 'up'); it.reach(); it.step(150); it.reach(); it.step(68);
    expect(it.hears('call')).toBe(true);
    expect(it.sought()).toMatchObject({ stage: 'called' });
  });
  it('is known only when it was seen, and only what was really taken', () => {
    const seen = (letsGo: boolean) => { const it = town(); it.person(SMITH, SMITHY, 15, 27, 'up'); it.reach(); it.step(150); it.reach(); until(it, () => it.sought() !== undefined); expect(it.hears('call')).toBe(true); expect([it.deeds(), it.taken()]).toEqual([[], undefined]); if (letsGo) letGoOfGood(it.ctx); it.step(70); return it; };
    const taken = seen(false); expect(taken.taken()).toMatchObject({ carried: true }); expect(taken.deeds()).toEqual([{ kind: `took_${townGood(law, GOBLET)!.size}`, what: GOBLET, owedBronze: 0, waived: false }]);
    const left = seen(true); expect(left.taken()).toBeUndefined(); expect(left.deeds()).toEqual([]);
    const alone = town(); alone.carry(); expect(alone.deeds()).toEqual([]);
  });
  it('rings the bell of the town for a theft, once for each chase, and never for the first word', () => {
    const it = town(), bells = () => it.writes.mock.calls.filter(([row]) => (row as { readonly kind?: unknown } | undefined)?.kind === TOWN_ALARM.speech).length;
    it.person(SMITH, SMITHY, 15, 27, 'up'); it.reach(); it.step(80); expect(it.hears('notice')).toBe(true); expect(bells()).toBe(0);
    it.step(70); it.reach(); it.step(68); expect(it.hears('call')).toBe(true); expect(bells()).toBe(1);
    // Taking again while they are after somebody is the same chase, also when the bell itself has long been still.
    it.db.world_speech.held.clear(); it.reach(); it.step(80); expect(it.sought()).toBeDefined(); expect(bells()).toBe(1);
  });
  it('rings no bell for somebody who only will not leave, until they take something', () => {
    const it = town({ calendarTick: MIDNIGHT }), bells = () => it.writes.mock.calls.filter(([row]) => (row as { readonly kind?: unknown } | undefined)?.kind === TOWN_ALARM.speech).length;
    it.stand({ low: false }); it.person(SMITH, SMITHY, 15, 27, 'up'); it.step((law.trespass.askSeconds[0]! + law.trespass.askSeconds[1]!) * 20 + 200);
    expect(it.inside()).toMatchObject({ stage: 'called' }); expect(it.sought()).toBeDefined(); expect(bells()).toBe(0);
    it.db.town_name.held.set('me', { ...it.name(), identity: 'me', warnedUntil: 9_000_000_000_000_000n });
    it.stand({ low: true }); it.reach(); it.step(80); expect(it.hears('call')).toBe(true); expect(bells()).toBe(1);
  });
  it('is not seen by people of the roads out of doors, nor by a robber; whoever of them stands in the room does see it', () => {
    const PEDLAR = idOf('npc:pedlar'), ROBBER = 9_000_001n, watched = (id: bigint, spaceId: number) => { const it = town(); it.person(id, spaceId, 12, 24, 'right'); it.reach(); it.step(80); return it; };
    for (const it of [watched(PEDLAR, 0), watched(ROBBER, SMITHY)]) { expect(it.taken()).toMatchObject({ carried: true }); expect(it.name()).toBeUndefined(); expect(it.hears('notice')).toBe(false); }
    const seen = watched(PEDLAR, SMITHY); expect(seen.hears('notice')).toBe(true); expect(seen.taken()).toBeUndefined();
  });
  it('is no matter for a child: they look and that is all, and nobody is warned or called', () => {
    for (const { runtimeId } of childrenOf(registry).values()) {
      const child = BigInt(runtimeId), it = town(); it.person(child, SMITHY, 15, 27, 'up');
      it.reach(); it.step(150); expect(it.taken(), runtimeId).toMatchObject({ carried: true });
      expect([it.sought(), it.name(), it.db.world_speech.held.size, it.guard(child)['facing']]).toEqual([undefined, undefined, 0, 'up']);
    }
    // Not even when the player has been warned already, and is seen again.
    const known = town(); known.person(SMITH, SMITHY, 15, 27, 'up'); known.reach(); known.step(150); known.db.world_npc.held.clear(); known.db.world_speech.held.clear();
    known.person(BigInt([...childrenOf(registry).keys()][0]!), SMITHY, 15, 27, 'up'); known.reach(); known.step(150);
    expect([known.sought(), known.hears('call')]).toEqual([undefined, false]); expect(known.taken()).toMatchObject({ carried: true });
  });
  it('is seen by the smith at the usual place behind the counter, but not while the smith looks at the forge', () => {
    const at = registry.npcs.get('npc:willow_smith')!.home!, look = (facing: string) => { const it = town({ furnished: true }); it.stand({ y: tiles(24.5) }); it.person(SMITH, SMITHY, at.tileX, at.tileY, facing); it.reach(); it.step(80); return it; };
    const ahead = look('down'); expect(ahead.hears('notice')).toBe(true); expect(ahead.taken()).toBeUndefined();
    const away = look('up'); expect(away.taken()).toMatchObject({ carried: true }); expect(away.name()).toBeUndefined();
  });
  it('does not happen behind the back of somebody', () => {
    const it = town(); it.person(SMITH, SMITHY, 15, 30, 'down'); it.reach(); it.step(80);
    expect(it.taken()).toMatchObject({ carried: true });
    expect(it.sought()).toBeUndefined();
  });
});

describe('guards', () => {
  it('come, stand beside the player and speak first; nobody loses health or a thing', () => {
    const it = town(); it.carry(); it.knows('took_hand', GOBLET); it.person(EAST, SMITHY, 15, 29, 'up');
    it.db.town_sought.insert({ identity: { toString: () => 'me', toHexString: () => 'me', isEqual: (other: unknown) => String(other) === 'me' }, stage: 'called', sinceTick: 1_100n, dueTick: 1_100n, spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6), seenTick: 1_100n, besideTick: 0n, guard: 0n });
    it.step(300);
    expect(it.sought()).toMatchObject({ stage: 'held', guard: EAST });
    expect(it.hears('hold')).toBe(true);
    expect(it.taken()).toMatchObject({ carried: true });
    expect(Math.hypot((it.guard()['x'] as number) - tiles(15.5), (it.guard()['y'] as number) - tiles(24.6))).toBeLessThan(tiles(2));
  });
  it('come close to somebody who stands right at a counter, where the middle of the tile is not free', () => {
    const it = town({ furnished: true }); it.carry(); it.knows('took_hand', GOBLET); it.stand({ y: tiles(24.5) }); it.person(WEST, SMITHY, 16, 26, 'up');
    it.db.town_sought.held.set('me', { identity: it.db.player_position.held.get('me')!['identity'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), spaceId: SMITHY, x: tiles(15.5), y: tiles(24.5), seenTick: it.now(), besideTick: 0n, guard: 0n });
    it.step(200); expect(it.sought()).toMatchObject({ stage: 'held', guard: WEST });
  });
  it('reach a house at the other end of the town in time, from the round of the other guard', () => {
    const it = town(); it.carry(); it.knows('took_hand', GOBLET); it.person(WEST, 0, 122, 406, 'down');
    it.db.town_sought.held.set('me', { identity: it.db.player_position.held.get('me')!['identity'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6), seenTick: it.now(), besideTick: 0n, guard: 0n });
    let seconds = 0; while (it.sought()?.['stage'] !== 'held' && seconds < 60) { it.step(20); seconds += 1; }
    expect(it.sought()).toMatchObject({ stage: 'held', guard: WEST }); expect(seconds).toBeLessThan(55);
  });
  it('finish the last stretch round a house without turning back for another street', () => {
    // At the last stop the goal is 14 tiles away. Going north around the house puts it beyond
    // straight reach again, where a fresh street search would send the guard to another stop.
    const round = [[155, 410], [155, 390], [169, 390], [169, 410]].map(([tileX, tileY]) => ({ tileX: tileX!, tileY: tileY! }));
    const guard = law.guards.find(({ npc }) => npc === 'npc:town_guard_west')!;
    const streets = { ...law, guards: [{ npc: guard.npc, fromHour: guard.fromHour, untilHour: guard.untilHour, rest: guard.rest, round }] };
    const it = town({ registry: { ...registry, townLaws: new Map([[law.id, streets]]) } });
    for (let x = 156; x <= 166; x += 1) for (let y = 404; y <= 420; y += 1) it.shut(x, y);
    it.knows('ran_away'); it.stand({ ...site(STREET, 169, 410), low: false }); it.person(WEST, STREET, 155, 410, 'right');
    it.db.town_sought.held.set('me', { identity: it.ctx['sender'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), ...site(STREET, 169, 410), seenTick: it.now(), besideTick: 0n, guard: 0n });
    let north = 410;
    for (let n = 0; n < 300 && it.sought()?.['stage'] !== 'held'; n += 1) {
      it.step();
      north = Math.min(north, Math.floor((it.guard(WEST)['y'] as number) / TILE_SIZE_FIXED));
      expect(it.db.town_guard.held.get(String(WEST))!['via']).toBe(-1);
    }
    expect(north).toBeLessThan(404);
    expect(it.sought()).toMatchObject({ stage: 'held', guard: WEST });
  });
  it('come however far it is: the time of the search begins when they are there, or have seen somebody', () => {
    const short = { ...law, chase: { ...law.chase, giveUpSeconds: 15 } }, far = law.guards.find(({ npc }) => npc === 'npc:town_guard_west')!.round.filter(({ space }) => space === undefined).reduce((a, b) => a.tileX - a.tileY < b.tileX - b.tileY ? a : b);
    const called = (more: Record<string, unknown> = {}) => {
      const it = town({ registry: { ...registry, townLaws: new Map([[law.id, short]]) } as ContentRegistry }); it.carry(); it.knows('took_hand', GOBLET); it.person(WEST, 0, far.tileX, far.tileY, 'down');
      it.db.town_sought.held.set('me', { identity: it.db.player_position.held.get('me')!['identity'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6), seenTick: it.now(), besideTick: 0n, guard: 0n, ...more }); return it;
    };
    const waits = called(); let seconds = 0; while (waits.sought()?.['stage'] !== 'held' && seconds < 60) { waits.step(20); seconds += 1; }
    expect(waits.sought()).toMatchObject({ stage: 'held', guard: WEST }); expect(seconds).toBeGreaterThan(15);
    // Nobody there: they look round for as long as ever, and then it is over.
    const gone = called(); gone.stand({ spaceId: STREET, x: tiles(300), y: tiles(300) }); gone.step(20 * (seconds + law.chase.searchSeconds + 5)); expect(gone.sought()).toBeUndefined();
    // And no search is longer than three times that in all, also if they never get there.
    const never = called({ spaceId: 9_999_999 }); never.step(20 * 44); expect(never.sought()).toMatchObject({ stage: 'called' }); never.step(20 * 2); expect(never.sought()).toBeUndefined();
  });
  it('end a call at three minutes even if no guard was free, and still remember the deed', () => {
    const it = town(); it.knows('took_hand', GOBLET);
    it.db.town_sought.held.set('me', { identity: it.ctx['sender'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), ...site(SMITHY, 15, 24), seenTick: it.now(), besideTick: 0n, guard: 0n });
    it.minutes(2); it.step(1_199);
    expect(it.sought()).toMatchObject({ stage: 'called' });
    it.step();
    expect(it.sought()).toBeUndefined(); expect(it.deeds()).toHaveLength(1);
  });
  it('hold nobody through a deck: from below they go round to its end, and up', () => {
    const way = (ends: MapDeck['ends']): MapDeck => ({ id: 'way', tileX: 8, tileY: 23, height: 3, rows: ['#########', '.........', '#########'], ends });
    const chased = (deck: MapDeck, up: boolean, from: readonly [number, number, string] = [15, 25, 'up']) => {
      const it = town({ decks: [deck] }); it.caught(); it.stand({ deck: up }); it.person(EAST, SMITHY, ...from);
      it.db.town_sought.held.set('me', { ...it.sought()!, stage: 'chase', x: tiles(15.5), y: tiles(24.6), besideTick: 0n });
      it.step(120); return it;
    };
    expect(chased(way([]), false).sought()).toMatchObject({ stage: 'held' });
    // No way up: right below, and still not beside them.
    expect(chased(way([]), true).sought()).not.toMatchObject({ stage: 'held' });
    const climbed = chased(way([{ tileX: 8, tileY: 24, side: 'w', way: 'stairs' }]), true, [5, 24, 'right']); climbed.step(200);
    expect(climbed.sought()).toMatchObject({ stage: 'held' }); expect(climbed.guard()).toMatchObject({ deck: true });
  });
  describe('on the wall over the gate of the castle', () => {
    const FLOOR = '..............', wall: MapDeck = { id: 'castle-gate-wall', tileX: 142, tileY: 353, height: 4, rows: [`${' '.repeat(14)}....`, `${' '.repeat(14)}....`, ...Array.from({ length: 3 }, () => `${' '.repeat(14)}..//`), `${FLOOR}..`, '################'].map(row => row.padEnd(18)),
      ends: [158, 159].map(tileX => ({ tileX, tileY: 357, side: 's' as const, way: 'stairs' as const })) };
    const regions: MapRegion[] = [{ id: 'castle-gate-wall', name: 'the wall', kind: 'private', deck: true, rows: [[353, 156, 159], [354, 156, 159], [355, 156, 159], [356, 156, 159], [357, 156, 159], [358, 142, 157]] }];
    const plan = law.guards.find(({ npc }) => npc === 'npc:town_guard_west')!, foot = plan.round.findIndex(({ tileX, tileY }) => tileX === 158 && tileY === 359);
    const there = () => { const it = town({ decks: [wall], regions }); for (let x = 142; x <= 157; x += 1) for (const y of [358, 359]) if (x < 146 || x > 149) it.shut(x, y);
      // Under the stair and the floor beside it is masonry, as in the castle.
      for (let x = 156; x <= 159; x += 1) for (let y = 353; y <= 357; y += 1) it.shut(x, y); it.person(WEST, STREET, 158, 359, 'up');
      it.db.town_guard.held.set(String(WEST), { npcId: WEST, leg: foot + 1, via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 }); it.db.world_npc.held.set(String(WEST), { ...it.guard(WEST), ...site(STREET, 158, 359) }); return it; };
    const tile = (it: ReturnType<typeof town>) => { const { x, y, deck } = it.guard(WEST) as { x: number; y: number; deck?: boolean }; return [Math.floor(x / TILE_SIZE_FIXED), Math.floor(y / TILE_SIZE_FIXED), deck === true]; };
    it('they go up, to its end, and down again', () => {
      const it = there(); it.stand({ spaceId: STREET, x: tiles(170.5), y: tiles(380.5), low: false }); const been = new Set<string>(); for (let n = 0; n < 60; n += 1) { it.step(20); been.add(tile(it).join()); }
      expect([...been].some(at => at.startsWith('142,358') && at.endsWith('true')), [...been].join(' ')).toBe(true); expect(tile(it)[2]).toBe(false);
    });
    it('the way back from the stair is walked to its end, though it leads round a corner that is farther away', () => {
      // As in the castle: from the foot of the stair the way to the court goes round its far side.
      const it = there(); it.stand({ spaceId: STREET, x: tiles(170.5), y: tiles(380.5), low: false });
      for (let y = 353; y <= 400; y += 1) it.shut(155, y);
      const back = plan.round.findIndex(({ tileX, tileY }, at) => at > foot && tileX === 158 && tileY === 359) + 1; it.db.town_guard.held.set(String(WEST), { ...it.db.town_guard.held.get(String(WEST))!, leg: back });
      const been = new Set<string>(); let seconds = 0; while (it.db.town_guard.held.get(String(WEST))!['leg'] === back && seconds < 40) { it.step(20); seconds += 1; been.add(tile(it).join()); }
      expect(seconds, [...been].join(' ')).toBeLessThan(25); expect([...been].filter(at => at.endsWith('true'))).toEqual([]);
    });
    it('a bridge that begins at its banks is a piece of the street: they stop on it and go on, and do not look for the wall', () => {
      const bridge: MapDeck = { id: 'river', tileX: 137, tileY: 379, height: 0, rows: ['......', '......'], ends: [379, 380].flatMap(tileY => [{ tileX: 137, tileY, side: 'w' as const, way: 'level' as const }, { tileX: 142, tileY, side: 'e' as const, way: 'level' as const }]) };
      const it = town({ decks: [wall, bridge], regions }), whole = guardRound(law, plan), on = whole.findIndex(({ tileX, tileY }) => tileX === 140 && tileY === 380); expect(whole[on + 1]).toMatchObject({ tileX: 129, tileY: 380 });
      for (let x = 137; x <= 142; x += 1) for (let y = 370; y <= 390; y += 1) it.shut(x, y);
      it.stand({ spaceId: STREET, x: tiles(170.5), y: tiles(380.5), low: false }); it.person(WEST, STREET, 146, 380, 'left'); it.db.world_npc.held.set(String(WEST), { ...it.guard(WEST), ...site(STREET, 146, 380) });
      it.db.town_guard.held.set(String(WEST), { npcId: WEST, leg: on, via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 });
      let seconds = 0; while (tile(it)[0] as number > 130 && seconds < 40) { it.step(20); seconds += 1; expect(tile(it)[1]).toBeGreaterThan(376); }
      expect(tile(it).slice(0, 2)).toEqual([130, 380]); expect(seconds).toBeLessThan(20);
    });
    it('whoever is up there without leave is asked twice, and then led down', () => {
      const it = there(); it.stand({ spaceId: STREET, x: tiles(150.5), y: tiles(358.5), low: false, deck: true }); let asked = 0, seconds = 0;
      while (it.db.player_position.held.get('me')!['y'] === tiles(358.5) && seconds < 120) { it.step(20); seconds += 1; asked = Math.max(asked, Number(it.inside()?.['asked'] ?? 0)); }
      const { tileX, tileY } = registry.privateAreas.get('private_area:castle_walls')!.out!, { x, y } = it.db.player_position.held.get('me') as { x: number; y: number };
      expect([Math.floor(x / TILE_SIZE_FIXED), Math.floor(y / TILE_SIZE_FIXED), asked]).toEqual([tileX, tileY, 2]);
    });
    it('whoever is called to the town leaves it at once, by the stair', () => {
      const it = there(); it.stand({ spaceId: SMITHY }); it.db.world_npc.held.set(String(WEST), { ...it.guard(WEST), ...site(STREET, 145, 358), deck: true });
      it.db.town_sought.held.set('me', { identity: it.db.player_position.held.get('me')!['identity'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6), seenTick: it.now(), besideTick: 0n, guard: 0n });
      const way: number[] = []; let seconds = 0; while (tile(it)[2] === true && seconds < 60) { way.push(tile(it)[0] as number); it.step(20); seconds += 1; }
      expect(way).toEqual([...way].sort((a, b) => a - b)); expect(seconds, way.join()).toBeLessThan(9); expect(it.sought()).toMatchObject({ stage: 'called' });
    });
  });
  describe('in the rooms of the castle', () => {
    const room = (name: string) => registry.spaces.get(`space:castle_${name}` as 'space:x')!.spaceId, UPPER = room('upper'), plan = law.guards.find(({ npc }) => npc === 'npc:town_guard_west')!, whole = guardRound(law, plan);
    const on = (it: ReturnType<typeof town>, id: bigint, leg: number) => it.db.town_guard.held.set(String(id), { npcId: id, leg, via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 });
    const called = (it: ReturnType<typeof town>) => it.db.town_sought.held.set('me', { identity: it.db.player_position.held.get('me')!['identity'], stage: 'called', sinceTick: it.now(), dueTick: it.now(), spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6), seenTick: it.now(), besideTick: 0n, guard: 0n });
    it('they go through all of them, door by door and up the stairs, and out again', () => {
      const it = town(), first = whole.findIndex(({ space }) => space === 'space:castle_ground'); it.stand({ spaceId: STREET, x: tiles(170.5), y: tiles(380.5), low: false }); it.person(WEST, STREET, 147, 356, 'up'); on(it, WEST, first);
      const been: number[] = []; for (let n = 0; n < 260 && it.db.town_guard.held.get(String(WEST))!['leg'] as number <= first + law.visits![0]!.length; n += 1) { it.step(20); const at = it.guard(WEST)['spaceId'] as number; if (been.at(-1) !== at) been.push(at); }
      expect(been).toEqual([STREET, ...['ground', 'back_rooms', 'upper', 'back_rooms', 'guests', 'back_rooms', 'ground'].map(room), STREET]);
    });
    it('whoever is upstairs without leave is asked twice, and then led out before the great door', () => {
      const it = town(); it.stand({ spaceId: UPPER, x: tiles(30.5), y: tiles(9.5), low: false }); it.person(WEST, UPPER, 27, 9, 'right'); on(it, WEST, whole.findIndex(({ space }) => space === 'space:castle_upper'));
      let seconds = 0, asked = 0; for (; it.db.player_position.held.get('me')!['spaceId'] === UPPER && seconds < 120; seconds += 1) { it.step(20); asked = Math.max(asked, Number(it.inside()?.['asked'] ?? 0)); }
      const { spaceId, x, y } = it.db.player_position.held.get('me') as { spaceId: number; x: number; y: number }; expect([spaceId, Math.floor(x / TILE_SIZE_FIXED), Math.floor(y / TILE_SIZE_FIXED), asked]).toEqual([STREET, 138, 344, 2]);
    });
    it('whoever is called from up there comes down and out by the nearest way', () => {
      const it = town(); it.carry(); it.person(WEST, UPPER, 30, 9, 'down'); on(it, WEST, 0); called(it); const been: number[] = [];
      for (let n = 0; n < 240 && it.sought()?.['stage'] !== 'held' && been.at(-1) !== STREET; n += 1) { it.step(5); const at = it.guard(WEST)['spaceId'] as number; if (been.at(-1) !== at) been.push(at); }
      expect(been).toEqual([UPPER, room('back_rooms'), room('ground'), STREET]);
    });
    it('somebody off duty is woken when the guard on duty is at the far end of the castle, and not for a way through the town', () => {
      const bed = law.guards.find(({ npc }) => npc === 'npc:town_guard_east')!.rest, goes = (space: number, x: number, y: number) => { const it = town(); it.carry(); it.person(WEST, space, x, y, 'down'); it.person(EAST, WATCH_ROOM, bed.tileX, bed.tileY, 'down'); called(it); it.step(10 * 20); return [WEST, EAST].map(id => it.db.town_guard.held.get(String(id))?.['target'] !== undefined); };
      expect(goes(UPPER, 30, 9)).toEqual([false, true]); expect(goes(STREET, 150, 418)).toEqual([true, false]);
    });
    it('never both of them are inside: the second goes on with the round', () => {
      const evening = authorityTickAtDayProgress(0n, 14 / 24), first = whole.findIndex(({ space }) => space === 'space:castle_ground'), east = law.guards.find(({ npc }) => npc === 'npc:town_guard_east')!, theirs = guardRound(law, east).findIndex(({ space }) => space?.startsWith('space:castle_')), rooms = new Set(law.visits!.flat().map(({ space }) => registry.spaces.get(space!)!.spaceId));
      const both = (inside: boolean) => { const it = town({ calendarTick: evening }); it.stand({ spaceId: STREET, x: tiles(170.5), y: tiles(380.5), low: false }); on(it, WEST, first); on(it, EAST, theirs);
        it.person(WEST, inside ? room('ground') : STREET, inside ? 23 : 147, inside ? 31 : 356, 'up'); it.person(EAST, STREET, 153, 345, 'up'); let most = 0, been = 0;
        for (let n = 0; n < 400; n += 1) { it.step(10); const count = [WEST, EAST].filter(id => rooms.has(it.guard(id)['spaceId'] as number)).length; most = Math.max(most, count); been += count; } return [most, been > 0]; };
      expect(both(true)).toEqual([1, true]); expect(both(false)).toEqual([1, true]);
      // By day the other one is asleep, whatever stop they were at, and keeps nobody out.
      const it = town(); it.stand({ spaceId: STREET, x: tiles(170.5), y: tiles(380.5), low: false }); on(it, WEST, first); on(it, EAST, theirs); it.person(EAST, WATCH_ROOM, 4, 7, 'down'); it.person(WEST, STREET, 147, 356, 'up'); it.step(20); expect(it.db.town_guard.held.get(String(WEST))!['leg']).toBe(first);
    });
    it('nobody goes from room to room in a house that is not on a round', () => {
      const inner = [...registry.spaces.values()].flatMap(({ portals }) => portals ?? []).find(({ fromSpace, toSpace }) => fromSpace !== 'space:island' && toSpace !== 'space:island' && !law.visits!.flat().some(({ space }) => space === toSpace || space === fromSpace))!;
      const far = registry.spaces.get(inner.toSpace)!.spaceId, it = town(); it.carry(); it.person(WEST, registry.spaces.get(inner.fromSpace)!.spaceId, inner.fromTileX, inner.fromTileY, 'down');
      it.stand({ spaceId: far }); it.db.town_sought.held.set('me', { ...called(it).get('me')!, spaceId: far }); it.step(100); expect(it.guard(WEST)['spaceId']).not.toBe(far);
    });
  });
  it('let somebody go who carries nothing', () => {
    const it = town(); it.person(SMITH, SMITHY, 15, 27, 'up'); it.person(EAST, SMITHY, 18, 27, 'up'); it.reach(); it.step(150); it.reach(); expect(until(it, () => it.sought() !== undefined)).toBe(true); letGoOfGood(it.ctx);
    // By day the guard is off duty: they are woken first, and may have started for their room.
    it.step(1_000);
    expect(it.sought()).toBeUndefined();
    expect(it.hears('moveOn')).toBe(true);
  });
  it('let whoever does not answer sit, but wait beside a rider until they are down', () => {
    const it = town({ purse: 500n }); it.caught(); it.mount(true); it.step(1_300);
    expect(it.sought()).toMatchObject({ stage: 'held' }); expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: SMITHY });
    it.mount(false); it.step(1); expect(it.sought()).toMatchObject({ stage: 'sitting' }); expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: WATCH_ROOM });
    expect(it.taken()).toMatchObject({ carried: false }); expect(it.purseNow()).toBe(500n); expect(ownTownLawRows(it.ctx)[0]!.knownKinds).toEqual([]);
  });
  it('come over to somebody who is known for something, and to nobody else', () => {
    const met = (prepare: (it: ReturnType<typeof town>) => void) => { const it = town(); it.stand({ low: false }); prepare(it); it.person(EAST, SMITHY, 15, 28, 'up'); it.step(120); return it; };
    expect(met(it => it.knows('struck_guard')).sought()).toMatchObject({ stage: 'held', guard: EAST });
    for (const nothing of [met(() => undefined), met(it => knowCrime(it.ctx, it.services, it.ctx['sender'], 'struck_guard', 0n))]) expect(nothing.sought()).toBeUndefined();
    // After its time it is forgotten.
    expect(met(it => { it.knows('ran_away'); it.minutes(law.crimes.ran_away.remembersMinutes + 1); }).sought()).toBeUndefined();
  });
  it('are called by whoever sees a blow, and never by the one who was struck, by a child, by somebody asleep or by nobody', () => {
    const struck = (facing: string, more: { except?: bigint; asleep?: boolean; who?: bigint } = {}) => {
      const it = town(), who = more.who ?? SMITH; it.person(who, SMITHY, 15, 26, facing);
      if (more.asleep === true) it.db.world_npc.held.set(String(who), { ...it.guard(who), wanderDirection: 'sleep' });
      noteDeed(it.ctx, it.ctx['sender'], 'struck_guard', it.now(), { except: more.except ?? EAST }); it.step(30);
      expect(it.db.town_deed.held.size).toBe(0);
      return it;
    };
    const seen = struck('up');
    expect(seen.deeds()).toEqual([{ kind: 'struck_guard', what: '', owedBronze: 0, waived: false }]);
    expect(seen.hears('call')).toBe(true); expect(seen.sought()).toMatchObject({ stage: 'called' });
    for (const it of [struck('up', { except: SMITH }), struck('up', { asleep: true }), struck('down'), struck('up', { who: BigInt([...childrenOf(registry).keys()][0]!) })]) { expect(it.deeds()).toEqual([]); expect(it.sought()).toBeUndefined(); }
  });
  it('write it down when somebody runs who was held already', () => {
    const it = town(); it.caught(); it.stand({ x: tiles(15.5 + 6), low: false }); it.step(1);
    expect(it.sought()).toMatchObject({ stage: 'chase' }); expect(it.deeds().map(({ kind }) => kind)).toEqual([`took_${townGood(law, GOBLET)!.size}`, 'ran_away']);
  });
  it('are slower than somebody who runs and faster than somebody who walks', () => {
    expect(law.chase.runPermille).toBeGreaterThan(1_050);
    expect(law.chase.runPermille).toBeLessThan(1_250);
    expect(playerWalkMilliTiles(registry)).toBeGreaterThan(0);
  });
  it('lose somebody who left, and still know what they did', () => {
    const it = town(); it.caught(); it.stand({ spaceId: STREET, x: tiles(300), y: tiles(300) }); it.step(1_300);
    expect(it.sought()).toBeUndefined();
    expect(it.deeds()).toHaveLength(2);
    expect(it.taken()).toMatchObject({ carried: true });
  });
  it.each([[EAST, NOON], [WEST, authorityTickAtDayProgress(0n, .8)]])('lets guard %s walk from the watch table to the assigned bed', (who, calendarTick) => {
    const it = town({ furnished: true, calendarTick });
    const { room } = law.settle, { rest } = law.guards.find(({ npc }) => idOf(npc) === who)!;
    it.stand({ spaceId: STREET, x: tiles(170), y: tiles(400), low: false });
    it.person(who, WATCH_ROOM, room.tileX, room.tileY, 'down');
    until(it, () => it.guard(who)['wanderDirection'] === 'sleep', 600);
    expect(it.guard(who)).toMatchObject({ spaceId: WATCH_ROOM, wanderDirection: 'sleep' });
    expect([it.guard(who)['x'], it.guard(who)['y']].map(at => Math.floor(at as number / TILE_SIZE_FIXED))).toEqual([rest.tileX, rest.tileY]);
  });
  it('walk their round in the street, and off duty they lie in their bed', () => {
    const rest = law.guards.find(({ npc }) => npc === 'npc:town_guard_east')!.rest, room = registry.spaces.get('space:willow_watch_room')!;
    const it = town(); it.stand({ spaceId: STREET, x: tiles(170), y: tiles(400), low: false }); it.person(WEST, STREET, 165, 392, 'down'); it.person(EAST, STREET, 169, 396, 'down');
    const from = { ...it.guard(WEST) }; it.step(60); expect(it.guard(WEST)['x']).not.toBe(from['x']);
    it.step(500); // through the place where players come out, and to the bed
    expect(it.guard(EAST)).toMatchObject({ spaceId: WATCH_ROOM, wanderDirection: 'sleep', moving: false });
    expect([it.guard(EAST)['x'], it.guard(EAST)['y']].map(at => Math.floor(at as number / TILE_SIZE_FIXED))).toEqual([rest.tileX, rest.tileY]);
    // A bed and a chest for each of them.
    const beds = room.roomPlan!.things!.filter(({ object }) => object.endsWith('_bed')).map(({ at: [x, y] }) => `${(x - 8) / 16},${y / 16}`);
    expect(beds).toHaveLength(law.guards.length + 1);
    expect(beds).toEqual(expect.arrayContaining(law.guards.map(({ rest }) => `${rest.tileX},${rest.tileY}`)));
    expect(room.roomPlan!.things!.filter(({ object }) => /(?:chest|trunk)$/u.test(object))).toHaveLength(2);
  });
  it('bring the light of their lantern into the place where they are, after dark', () => {
    const AFTER = authorityTickAtDayProgress(0n, .8), it = town(); it.person(EAST, STREET, 169, 396, 'down'); it.person(WEST, WATCH_ROOM, 5, 7, 'down'); it.person(SMITH, STREET, 160, 390, 'down');
    const lamps = (space: number, tick = AFTER) => guardLamps(it.ctx, registry, space, tick);
    expect(lamps(STREET)).toEqual([expect.objectContaining({ x: tiles(169.5), y: tiles(396.5), reach: tiles(registry.items.get('item:lantern')!.light!.radiusTiles), byClock: false })]);
    expect([lamps(WATCH_ROOM), lamps(STREET, NOON)]).toEqual([[], []]);
  });
  it('cost nothing while nobody is in the town', () => {
    const it = town(); it.stand({ spaceId: STREET, x: tiles(20), y: tiles(20) }); it.person(WEST, STREET, 165, 392, 'down'); it.step(2); it.writes.mockClear(); it.step(40);
    expect(it.writes).not.toHaveBeenCalled();
  });
});

describe('a guard on the ground', () => {
  it('stays there and looks round for ten seconds after waking alone in a house', () => {
    const it = town(); it.person(EAST, SMITHY, 15, 29, 'up'); wake(it.ctx, it.guard() as never, it.now(), LOOKS_ROUND, npc => { it.db.world_npc.held.set(String(npc.id), npc); });
    const where = { x: it.guard()['x'], y: it.guard()['y'] }, ways = new Set<unknown>(); for (let n = 0; n < 190; n += 1) { it.step(); ways.add(it.guard()['facing']); }
    expect(it.guard()).toMatchObject(where); expect(ways.size).toBe(4); it.step(200); expect(it.guard()).not.toMatchObject(where);
  });
  it('is noticed within two tiles also in the dark, and not from further off', () => {
    for (const [tilesAway, noticed] of [[1.5, true], [4, false]] as const) {
      const it = town(), stop = law.guards.find(({ npc }) => npc === 'npc:town_guard_east')!.round.find(({ space }) => space === undefined)!; it.stand({ spaceId: STREET, x: tiles(stop.tileX + 9.5), y: tiles(stop.tileY + .5), low: false });
      it.darken(); it.person(EAST, STREET, stop.tileX, stop.tileY, 'down'); it.person(WEST, STREET, stop.tileX - tilesAway, stop.tileY, 'left');
      it.db.world_npc.held.set(String(EAST), { ...it.guard(), wanderDirection: 'asleep' }); it.db.spell_state.held.set(`npc:${EAST}|asleep`, { id: `npc:${EAST}|asleep`, subject: `npc:${EAST}`, kind: 'asleep', until: 9_999n, spaceId: 0 });
      // The first look of a guard comes within six ticks.
      it.step(6); expect(it.db.npc_doubt.held.has(String(WEST)), String(tilesAway)).toBe(noticed);
    }
  });
  it('is found by another, who rings the bell, shakes them awake and looks round with them', () => {
    const it = town(), stop = law.guards.find(({ npc }) => npc === 'npc:town_guard_east')!.round.find(({ space }) => space === undefined)!;
    it.stand({ spaceId: STREET, x: tiles(stop.tileX + 9.5), y: tiles(stop.tileY + .5), low: false });
    it.person(EAST, STREET, stop.tileX, stop.tileY, 'down'); it.person(WEST, STREET, stop.tileX - 5, stop.tileY, 'right');
    it.db.world_npc.held.set(String(EAST), { ...it.guard(), wanderDirection: 'asleep' }); it.db.spell_state.held.set(`npc:${EAST}|asleep`, { id: `npc:${EAST}|asleep`, subject: `npc:${EAST}`, kind: 'asleep', until: 9_999n, spaceId: 0 });
    it.step(8); expect(it.db.npc_doubt.held.get(String(WEST))).toMatchObject({ x: it.guard()['x'], y: it.guard()['y'] }); expect([...it.db.world_speech.held.values()].some(({ kind }) => kind === 'bell')).toBe(true);
    expect(it.guard()).toMatchObject({ wanderDirection: 'asleep' });
    for (let n = 0; n < 200 && it.guard()['wanderDirection'] === 'asleep'; n += 1) it.step();
    expect(it.guard()['wanderDirection']).not.toBe('asleep'); expect(it.db.spell_state.held.size).toBe(0);
    const where = { x: it.guard()['x'], y: it.guard()['y'] }; it.step(100); expect(it.guard()).toMatchObject(where);
    it.step(1_200); expect(it.guard()).not.toMatchObject(where);
  });
});
describe('settling', () => {
  const took = law.crimes[`took_${townGood(law, GOBLET)!.size}`];
  it('of the whole list at once: whoever pays stays where they are, and it is forgotten', () => {
    const it = town(); it.caught(); it.knows('picked_brass', 'smith_chest'); settleWithGuard(it.ctx, it.services, 'pay');
    expect(100_000n - it.purseNow()).toBe(BigInt(took.bronze + law.crimes.picked_brass.bronze));
    expect(it.taken()).toMatchObject({ carried: false }); expect([it.deeds(), it.sought()]).toEqual([[], undefined]);
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: SMITHY }); expect(townDearer(it.ctx, registry, SMITH)).toBe(0);
    expect([...it.db.world_speech.held.values()]).toMatchObject([{ speakerNpcId: EAST, speaker: 'the world' }]);
  });
  it('makes good what is gone, in money, also for whoever sits', () => {
    const gone = (way: string, purse = 100_000n) => { const it = town({ calendarTick: MIDNIGHT, purse }), quay = registry.npcs.get(law.buyer.npc)!.home; it.caught();
      const { ...held } = it.sought()!; it.db.town_sought.held.delete('me'); it.person(BUYER, SMITHY, 15, 24, 'down'); expect(quay).toBeDefined(); it.stand({ low: false }); sellGood(it.ctx, it.services, GOBLET);
      expect(it.deeds()).toMatchObject([{ what: GOBLET, owedBronze: worth }]); it.db.town_sought.held.set('me', held); it.db.player_wallet.held.set('me', { identity: it.ctx['sender'], balanceBronze: purse }); settleWithGuard(it.ctx, it.services, way); return it; };
    const paid = gone('pay'); expect(100_000n - paid.purseNow()).toBe(BigInt(took.bronze + worth)); expect(paid.sought()).toBeUndefined();
    const sat = gone('sit'); expect(100_000n - sat.purseNow()).toBe(BigInt(worth)); expect(sat.sought()).toMatchObject({ stage: 'sitting', dueTick: sat.now() + BigInt(took.seconds * 20) });
    // A breakout restores the deed, but never charges for the same property twice.
    for (const [prisoner, due] of [[sat, 0], [gone('sit', 100n), worth - 100]] as const) {
      prisoner.step(100); prisoner.db.world_npc.held.clear();
      openLock(prisoner.ctx, prisoner.services, law, prisoner.ctx['sender'], CELL_DOOR, { how: 'picked', seenBy: 0n });
      prisoner.step(40);
      expect(ownTownLawRows(prisoner.ctx)[0]).toMatchObject({ knownKinds: ['took_hand'], knownOwed: [due] });
    }
    // Too little: all of it, and a minute more for each 300 that are missing.
    const poor = gone('pay', 100n); expect(poor.purseNow()).toBe(0n); expect(poor.sought()).toMatchObject({ stage: 'sitting', dueTick: poor.now() + BigInt(Math.ceil((took.bronze + worth - 100) * 60 / law.settle.bronzeAMinute) * 20) });
  });
  it('knows what came out of a lock that somebody saw them open, or break, and nothing about a chest in the wild', () => {
    const opened = (how: 'picked' | 'broke', seenBy: bigint, id = 'smith_chest') => { const it = town(); openLock(it.ctx, it.services, law, it.ctx['sender'], id, { how, seenBy }); return it.deeds(); }, metal = townLock(law, 'smith_chest')!.lock, wild = law.locked.find(({ loot }) => loot !== undefined)!.id;
    expect(opened('picked', SMITH)).toMatchObject([{ kind: `picked_${metal}`, what: 'smith_chest' }]); expect(opened('broke', SMITH)).toMatchObject([{ kind: `broke_${metal}` }]);
    expect([opened('broke', 0n), opened('broke', SMITH, wild)]).toEqual([[], []]);
  });
  it('is never needed by somebody new in the game: the guard shows them the door', () => {
    const it = town(); it.welcome({ newcomer: true }); it.caught(); it.knows('struck_guard'); it.db.town_sought.held.set('me', { ...it.sought()!, stage: 'chase', x: tiles(15.5), y: tiles(24.6), besideTick: 0n }); expect(until(it, () => it.deeds().length === 0)).toBe(true);
    expect(it.hears('moveOn')).toBe(true); expect(it.db.player_position.held.get('me')?.['spaceId']).toBe(STREET); expect([it.sought(), it.deeds()]).toEqual([undefined, []]); expect(it.taken()).toMatchObject({ carried: false }); expect(it.purseNow()).toBe(100_000n);
  });
  it('lets whoever sits out again by itself, and nobody stays in the room', () => {
    const it = town(); it.caught(); settleWithGuard(it.ctx, it.services, 'sit');
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: WATCH_ROOM });
    expect(it.purseNow()).toBe(100_000n);
    it.step(took.seconds * 20 - 5);
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: WATCH_ROOM });
    it.step(10);
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: STREET });
    it.stand({ spaceId: WATCH_ROOM }); it.step(1);
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: STREET });
  });
  it('lets time pass while away and never sends the player back into the cell on reconnect', () => {
    const it = town(); it.caught(); settleWithGuard(it.ctx, it.services, 'sit');
    const view = ownTownLawRows(it.ctx)[0]!;
    expect(view.ledAtMicros).toBeGreaterThan(0n);
    expect(view.releaseMicros - view.ledAtMicros).toBe(BigInt(took.seconds) * 1_000_000n);
    expect(view.knownKinds).toEqual([]);
    it.step(); expect(it.guard()['spaceId']).toBe(WATCH_ROOM);
    it.leaveGame(true); it.step(100); expect(it.sought()?.['stage']).toBe('sitting');
    // No authority ticks run while the world is idle. The deadline is still real time.
    it.leaveGame(false, took.seconds); it.step(2);
    expect(it.now()).toBeLessThan(view.soughtDueTick);
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: STREET }); expect(it.deeds()).toEqual([]);
    expect(it.sought()).toBeUndefined();
  });
  it('keeps the lock on the inside and restores the old list on escape, with a new entry only if seen', () => {
    for (const seen of [false, true]) {
      const it = town(); it.caught(); settleWithGuard(it.ctx, it.services, 'sit'); it.step(100);
      it.db.world_npc.held.clear(); it.bag.push('tension_iron', 'hook_pick');
      it.stand({ ...site(WATCH_ROOM, 5, 5), low: true });
      if (seen) it.person(SMITH, WATCH_ROOM, 5, 8, 'up');
      beginLock(it.ctx, it.services, CELL_DOOR); easeLock(it.ctx, it.services);
      expect(until(it, () => ownTownLawRows(it.ctx)[0]?.cellOpen === true)).toBe(true);
      expect(() => beginLock(it.ctx, it.services, CELL_DOOR)).toThrow('town_no_lock');
      it.step(40); expect(it.sought()).toBeUndefined();
      expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: STREET });
      expect(ownTownLawRows(it.ctx)[0]!.knownKinds).toEqual(seen ? ['took_hand', 'broke_out'] : ['took_hand']);
      expect(it.taken()?.['carried']).toBe(false); expect(it.bag).toEqual(['tension_iron', 'hook_pick']);
      it.stand({ ...site(WATCH_ROOM, 5, 5) });
      expect(() => beginLock(it.ctx, it.services, CELL_DOOR)).toThrow('town_no_lock');
    }
  });

  it('does not move a rider into the room, who may still pay', () => {
    const it = town(); it.caught(); it.mount(true);
    expect(() => settleWithGuard(it.ctx, it.services, 'sit')).toThrow('mounted_action_forbidden');
    expect(it.taken()).toMatchObject({ carried: true });
    expect(it.sought()).toMatchObject({ stage: 'held' });
    settleWithGuard(it.ctx, it.services, 'pay');
    expect(it.sought()).toBeUndefined();
  });
  it('is only for somebody who is held', () => { const it = town(); expect(() => settleWithGuard(it.ctx, it.services, 'pay')).toThrow('town_not_held'); });
  it('makes all shops dearer until the next day after the third time', () => {
    const it = town(); it.caught(); it.db.town_name.held.set('me', { ...it.name(), identity: 'me', warnedUntil: 0n, settledUntil: 0n, soughtUntil: 0n, dearerUntil: 0n, keeper: '', day: Math.floor((1_790_000_000 + 60) / 86_400), timesToday: 2, clearedToday: 0 });
    settleWithGuard(it.ctx, it.services, 'pay');
    expect(townDearer(it.ctx, registry, idOf('npc:willow_storekeeper'))).toBe(law.memory.dearerPermille);
  });
});

const TODAY = Math.floor((1_790_000_000 + 60) / 86_400);
describe('one who knows about a kind', () => {
  const kind = law.fences.find(({ trade }) => trade === townGood(law, GOBLET)!.trade)!, quay = registry.npcs.get(law.buyer.npc)!.home;
  // For this test the smith is the one, on the quay.
  const met = { ...registry, townLaws: new Map([[law.id, { ...law, fences: [{ ...kind, npc: 'npc:willow_smith' as const }] }]]) };
  const there = (trust: number) => { const it = town({ calendarTick: MIDNIGHT }); it.carry(); it.trusted(trust); it.services = { ...it.services, registry: () => met }; it.db.world_npc.held.delete(String(BUYER)); it.person(SMITH, STREET, quay.tileX, quay.tileY, 'down'); it.stand({ spaceId: STREET, x: tiles(quay.tileX + 1.5), y: tiles(quay.tileY + .5), low: false }); return it; };
  it('is nobody at all for a stranger', () => { const it = there(0); expect(() => sellGood(it.ctx, it.services, GOBLET)).toThrow('out_of_range'); expect(it.db.town_sold.held.size).toBe(0); });
  it('pays by how far the seller is trusted, and has a limit of their own', () => {
    const first = kind.steps[0]!, it = there(first.trust); sellGood(it.ctx, it.services, GOBLET);
    expect(it.purseNow() - 100_000n).toBe(BigInt(Math.floor(worth * first.kindPermille / 1_000))); expect([...it.db.town_sold.held.values()]).toMatchObject([{ buyer: kind.id, bronze: Math.floor(worth * first.kindPermille / 1_000), day: TODAY }]);
    const best = there(kind.steps.at(-1)!.trust); sellGood(best.ctx, best.services, GOBLET); expect(best.purseNow()).toBeGreaterThan(it.purseNow());
  });
});

describe('the one who buys at night', () => {
  const quay = registry.npcs.get(law.buyer.npc)!.home;
  const there = (calendarTick: bigint) => { const it = town({ calendarTick }); it.carry(); it.person(BUYER, STREET, quay.tileX, quay.tileY, 'down'); it.stand({ spaceId: STREET, x: tiles(quay.tileX + 1.5), y: tiles(quay.tileY + .5), low: false }); return it; };
  it('pays half, and less after a full day', () => {
    const it = there(MIDNIGHT); sellGood(it.ctx, it.services, GOBLET);
    const half = Math.floor(worth / 2), full = Math.min(half, law.buyer.fullBronzeADay);
    expect(it.purseNow() - 100_000n).toBe(BigInt(full + Math.floor((half - full) / 4)));
    expect(() => sellGood(it.ctx, it.services, GOBLET)).toThrow('town_not_carried');
    const late = there(MIDNIGHT); late.db.town_sold.held.set('me:fence:anybody', { id: 'me:fence:anybody', identity: late.ctx['sender'], buyer: 'fence:anybody', day: TODAY, bronze: law.buyer.fullBronzeADay });
    sellGood(late.ctx, late.services, GOBLET);
    expect(late.purseNow() - 100_000n).toBe(BigInt(Math.floor(half / 4)));
    const next = there(MIDNIGHT); next.db.town_sold.held.set('me:fence:anybody', { id: 'me:fence:anybody', identity: next.ctx['sender'], buyer: 'fence:anybody', day: TODAY - 1, bronze: law.buyer.fullBronzeADay });
    sellGood(next.ctx, next.services, GOBLET); expect(next.purseNow() - 100_000n).toBe(BigInt(full + Math.floor((half - full) / 4))); expect(ownTownLawRows(next.ctx)[0]).toMatchObject({ soldTo: ['fence:anybody'], soldDays: [TODAY], soldBronze: [half] });
  });
  it('is nowhere on the quay at noon: they walk home through the door and sleep there', () => {
    const who = registry.npcs.get(law.buyer.npc)!, post = site(STREET, quay.tileX, quay.tileY), open = { width: 640, height: 640, blocked: new Uint8Array(640 * 640), obstacles: [] };
    const sleep = who.rounds!.find(({ act }) => act === 'sleep')!, bed = site(sleep.spaceId!, sleep.stops[0]!.tileX, sleep.stops[0]!.tileY), inside = roomPlanCollisionForSpace(registry, bed.spaceId)!, doors = houseDoors(registry);
    const day = (hour: number, from: Site) => { let person = { id: BUYER, ...from, facing: 'down', moving: false, wanderDirection: 'stand' }, steps = 0;
      for (let tick = 0n; tick < 1200n; tick += 1n) { const next = stepRounds(who, person, { tick, hour, map: person.spaceId === STREET ? open : inside, stride: residentStride(registry), watched: () => true, doors }); if (next !== null) { person = { ...person, ...next }; steps += 1; } } return { person, steps }; };
    const noon = day(12, post); expect(noon.person).toMatchObject({ ...bed, moving: false, wanderDirection: 'sleep' }); expect(noon.steps).toBeGreaterThan(10);
    expect(day(23, bed).person).toMatchObject({ ...post, moving: false, wanderDirection: 'stand' });
    // On the quay in every hour in which they buy, and asleep in all others, also when nobody has looked.
    for (let hour = 0; hour < 24; hour += 1) { const here = { id: BUYER, ...post, facing: 'down', moving: false, wanderDirection: '' }, there = { ...here, ...unwatchedPlace(who, here, { tick: 0n, hour, watched: () => false, doors }) };
      expect([present(there, post), there.wanderDirection], String(hour)).toEqual(onWatch(hour, law.buyer) ? [true, 'stand'] : [false, 'sleep']); }
    // The law has to leave them alone, or nobody would move them.
    const it = town(); it.person(BUYER, STREET, quay.tileX, quay.tileY, 'down'); expect(it.owns()).toEqual([EAST, WEST]);
  });
  it('is not there by day', () => { const it = there(NOON); expect(() => sellGood(it.ctx, it.services, GOBLET)).toThrow('town_buyer_only_at_night'); });
  it('buys nothing from somebody a guard holds', () => {
    const it = there(MIDNIGHT); it.db.town_sought.held.set('me', { identity: it.ctx['sender'], stage: 'held', sinceTick: 0n, dueTick: 99_999n, spaceId: STREET, x: 0, y: 0, seenTick: 0n, besideTick: 0n, guard: 1n });
    expect(() => sellGood(it.ctx, it.services, GOBLET)).toThrow('town_held'); expect(() => clearGood(it.ctx, it.services, GOBLET)).toThrow('town_held');
  });
  it('only lets a paper be taken on its day and clears it with the recipe intact', () => {
    const it = town({ calendarTick: MIDNIGHT }), id = 'paper_forge_rare', give = vi.fn(() => true);
    it.stand({ spaceId: SMITHY, x: tiles(322 / 16), y: tiles(238 / 16) });
    expect(() => askForGood(it.ctx, it.services, id)).toThrow('town_no_such_thing');
    it.minutes(1440); it.step();
    askForGood(it.ctx, it.services, id); it.step(10);
    takeGood(it.ctx, it.services, id); it.step(80);
    it.person(BUYER, STREET, quay.tileX, quay.tileY, 'down');
    it.stand({ spaceId: STREET, x: tiles(quay.tileX + 1.5), y: tiles(quay.tileY + .5), low: false });
    clearGood(it.ctx, { ...it.services, give }, id);
    expect(give).toHaveBeenCalledWith(it.ctx, 'drawing_rare', expect.stringMatching(/^recipe:/u));
    expect(100_000n - it.purseNow()).toBeGreaterThan(BigInt(honestWorth(registry, 'item:drawing_rare')));
  });
  it('can put back, sell or clear a paper carried across midnight on a day without that paper', () => {
    const id = 'paper_forge_rare', day = 86_400_000_000n, minute = 60_000_000n;
    for (const action of ['return', 'sell', 'clear']) {
      const it = town({ calendarTick: MIDNIGHT });
      it.stand({ spaceId: SMITHY, x: tiles(322 / 16), y: tiles(238 / 16) });
      it.minutes(1440);
      expect(paperPresent(id, realDay(it.micros()))).toBe(true);
      it.minutes(Number((day - it.micros() % day) / minute) - 1); it.step();
      askForGood(it.ctx, it.services, id); it.step(10);
      takeGood(it.ctx, it.services, id); it.step(80);
      const taken = () => it.db.town_taken.held.get('me:' + id);
      expect(taken()).toMatchObject({ day: realDay(it.micros()), carried: true });
      it.minutes(2); it.step();
      expect(paperPresent(id, realDay(it.micros()))).toBe(false);
      if (action === 'return') {
        putGoodBack(it.ctx, it.services, id);
        expect(taken()).toBeUndefined();
        expect(() => askForGood(it.ctx, it.services, id)).toThrow('town_no_such_thing');
        continue;
      }
      it.person(BUYER, STREET, quay.tileX, quay.tileY, 'down');
      it.stand({ spaceId: STREET, x: tiles(quay.tileX + 1.5), y: tiles(quay.tileY + .5), low: false });
      if (action === 'sell') {
        sellGood(it.ctx, it.services, id);
        expect(it.purseNow()).toBeGreaterThan(100_000n);
      } else {
        clearGood(it.ctx, it.services, id);
        expect(it.bag).toEqual(['drawing_rare']);
      }
      expect(taken()).toMatchObject({ carried: false });
    }
  });
  it('makes one thing a day honest, which then lies in the bag', () => {
    const it = there(MIDNIGHT); clearGood(it.ctx, it.services, GOBLET);
    expect(it.bag).toEqual(['gold_goblet']);
    expect(100_000n - it.purseNow()).toBe(BigInt(Math.ceil(worth / 2)));
    expect(it.taken()).toMatchObject({ carried: false });
  });
});

describe('locks', () => {
  const CUPBOARD = 'smith_cupboard', lock = townLock(law, CUPBOARD)!, KEYS = 'store_keys';
  const before = (id = CUPBOARD) => { const at = townLock(law, id)!, it = town(); it.stand({ spaceId: registry.spaces.get(at.space)!.spaceId, x: at.x * 16, y: at.y * 16 + tiles(.6) }); return it; };
  const work = () => { const it = before(); it.bag.push('tension_iron', 'hook_pick'); beginLock(it.ctx, it.services, CUPBOARD); return it; };
  const pin = (it: ReturnType<typeof town>) => { const row = it.db.town_lock.held.get('me')! as { seed: number; pin: number; tries: number }; return lockPin(law, lock.lock, row.seed, row.pin, row.tries); };
  /** Holds the pin of now for exactly so long that it stands in the middle of its band, or far below it. */
  const hold = (it: ReturnType<typeof town>, good: boolean) => { const { riseMs, from, to } = pin(it), ms = good ? Math.round(riseMs * (from + to) / 2_000) : 10; it.step(Math.ceil(ms / 50)); setPin(it.ctx, it.services, ms); };

  it('shows the current band after a slip and a set, and clears it when the hand lets go', () => {
    const it = work(), shown = () => ownTownLockRows(it.ctx, it.services)[0];
    const check = (completed: number, tries: number) => {
      const { riseMs, from, to } = pin(it);
      expect(shown()).toEqual({ lock: CUPBOARD, completed, tries, slips: expect.any(Number), riseMs, bandFrom: from, bandTo: to, oiled: '', oiledTick: 0n });
    };
    check(0, 0);
    hold(it, false); check(0, 1);
    hold(it, true); check(1, 1);
    easeLock(it.ctx, it.services); check(1, 1);
    letGoOfGood(it.ctx);
    expect(shown()).toMatchObject({ lock: '', completed: 0, riseMs: 0, bandFrom: 0, bandTo: 0 });
  });
  it('need an iron and a pick, and a steady hand for each pin; then all of it is under the coat, once a day', () => {
    const empty = before(); expect(() => beginLock(empty.ctx, empty.services, CUPBOARD)).toThrow('town_no_picks');
    const it = work(); for (let n = 0; n < law.picking.kinds.iron.pins; n += 1) hold(it, true);
    expect([...it.db.town_taken.held.values()].filter(row => row['carried']).map(row => row['good'])).toEqual(['smith_purse', 'smith_portrait']);
    expect(it.bag).toEqual(['tension_iron', 'hook_pick']);
    expect(() => beginLock(it.ctx, it.services, CUPBOARD)).toThrow('town_lock_open_today');
  });
  it('break the pick at the third slip, and slips are heard', () => {
    const it = work(); it.bag.push('hook_pick'); it.person(SMITH, SMITHY, 12, 15, 'down');
    hold(it, false); it.step(2); expect(it.hears('wonder')).toBe(true); expect(it.said()).toHaveLength(1); expect(it.bag.filter(item => item === 'hook_pick')).toHaveLength(2);
    hold(it, false); hold(it, false); expect(it.bag.filter(item => item === 'hook_pick')).toHaveLength(1); expect(ownTownLockRows(it.ctx, it.services)[0]).toMatchObject({ lock: CUPBOARD, slips: 0, completed: 0 });
    hold(it, false); hold(it, false); hold(it, false); expect(it.bag).toEqual(['tension_iron']); expect(it.hand()).toBeUndefined();
  });
  it('open at once and without a sound with their own key, which stays', () => {
    const chest = law.locked.find(({ key }) => key !== undefined)!, it = town(), key = chest.key!.slice('item:'.length); it.stand({ spaceId: STREET, x: chest.x * 16, y: chest.y * 16 + tiles(.6), low: false }); it.bag.push(key);
    beginLock(it.ctx, it.services, chest.id); expect(it.found).toEqual([chest.loot]); expect(it.bag).toEqual([key]); expect(it.db.npc_doubt.held.size).toBe(0);
    expect(() => beginLock(it.ctx, it.services, chest.id)).toThrow('town_lock_open_today');
  });
  it.each(['pins', 'ease'])('keeps the one witness through a quiet opening by %s', way => {
    for (const seenBy of [0n, SMITH]) {
      const it = work();
      it.bag.push('whisper_pick'); it.stand({ equippedKind: 'whisper_pick' });
      it.db.town_hand.held.set('me', { ...it.hand(), seenBy });
      if (way === 'pins') for (let n = 0; n < law.picking.kinds.iron.pins; n += 1) hold(it, true);
      else {
        easeLock(it.ctx, it.services);
        const hand = it.hand() as { sinceTick: bigint; dueTick: bigint };
        it.step(Number(hand.dueTick - hand.sinceTick) + 1);
      }
      expect(it.hand()).toBeUndefined();
      expect(it.deeds()).toEqual(seenBy ? [{ kind: 'picked_iron', what: CUPBOARD, owedBronze: 0, waived: false }] : []);
    }
  });
  it('wear a fork half as fast as a hook, and a whisper pick not by slips but by the locks it opened', () => {
    const it = work(); it.bag.push('fork_pick', 'whisper_pick'); it.stand({ equippedKind: 'fork_pick' });
    for (let n = 0; n < 5; n += 1) hold(it, false); expect(it.bag).toContain('fork_pick'); hold(it, false); expect(it.bag).not.toContain('fork_pick'); expect(it.hand()).toBeDefined();
    it.stand({ equippedKind: 'whisper_pick' }); for (let n = 0; n < 7; n += 1) hold(it, false); expect(ownTownLockRows(it.ctx, it.services)[0]).toMatchObject({ slips: 0 });
    for (let n = 0; n < law.picking.kinds.iron.pins; n += 1) hold(it, true); expect(it.bag).toEqual(['tension_iron', 'hook_pick', 'whisper_pick']); expect(it.db.town_lock.held.get('me')).toMatchObject({ slips: 6, lock: '' });
    it.db.town_lock.held.set('me', { ...it.db.town_lock.held.get('me'), slips: 54 }); it.db.town_taken.held.clear(); beginLock(it.ctx, it.services, CUPBOARD); easeLock(it.ctx, it.services); expect(it.bag).toEqual(['tension_iron', 'hook_pick']);
  });
  it('are raked open in half the time, but that is heard', () => {
    const it = work(); it.person(SMITH, SMITHY, 12, 15, 'down'); it.bag.push('lock_rake'); it.stand({ equippedKind: 'lock_rake' }); easeLock(it.ctx, it.services);
    it.step(2); expect(it.hears('wonder')).toBe(true); const { sinceTick, dueTick } = it.hand() as { sinceTick: bigint; dueTick: bigint }; expect(Number(dueTick - sinceTick)).toBeLessThan(law.picking.kinds.iron.pins * law.picking.kinds.iron.riseTenths * 3);
  });
  it('are oiled by whoever holds the flask; then a slip is hardly heard for a while, and only at that lock', () => {
    const it = before(); it.bag.push('tension_iron', 'hook_pick', 'oil_flask', 'oil_flask'); it.person(SMITH, SMITHY, 12, 15, 'down'); it.stand({ equippedKind: 'oil_flask' });
    beginLock(it.ctx, it.services, CUPBOARD); expect(it.bag).toEqual(['tension_iron', 'hook_pick', 'oil_flask']); expect(it.hand()).toBeUndefined(); expect(ownTownLockRows(it.ctx, it.services)[0]).toMatchObject({ oiled: CUPBOARD, lock: '' });
    beginLock(it.ctx, it.services, CUPBOARD); expect(it.bag).toHaveLength(3); expect(it.hand()).toMatchObject({ stage: 'picking' }); hold(it, false); it.step(2); expect(it.hears('wonder')).toBe(false);
    it.db.town_lock.held.set('me', { ...it.db.town_lock.held.get('me'), oiledTick: 0n }); hold(it, false); it.step(2); expect(it.hears('wonder')).toBe(true);
  });
  it('move the band after a slip', () => { const it = work(), first = pin(it); hold(it, false); expect(pin(it)).not.toEqual(first); });
  it('do not believe that a pin was held for longer than the time that passed', () => { const it = work(); expect(() => setPin(it.ctx, it.services, 1_400)).toThrow('town_too_quick'); expect(() => setPin(it.ctx, it.services, Number.NaN)).toThrow('town_too_quick'); });
  it('can be worked slowly without the game, and nothing slips', () => {
    const it = work(); easeLock(it.ctx, it.services); it.step(40); expect(it.db.town_taken.held.size).toBe(0); expect(() => setPin(it.ctx, it.services, 10)).toThrow('town_no_lock');
    it.step(300); expect(it.db.town_taken.held.get('me:smith_purse')).toMatchObject({ carried: true });
  });
  it('are left alone when one steps away', () => { const it = work(); it.stand({ moving: true }); it.step(1); expect(it.hand()).toBeUndefined(); expect(() => setPin(it.ctx, it.services, 10)).toThrow('town_no_lock'); });
  it('are seen like taking is', () => { const it = work(); it.person(SMITH, SMITHY, 12, 16, 'up'); it.step(80); expect(it.hears('notice')).toBe(true); expect(it.hand()).toMatchObject({ stage: 'warned' }); });
  it('open at once with their key, which is gone for the day and which nobody buys', () => {
    const it = before('store_cupboard'); it.db.town_taken.held.set(`me:${KEYS}`, { id: `me:${KEYS}`, identity: it.ctx['sender'], good: KEYS, item: 'item:found_keys', day: 0, carried: true });
    beginLock(it.ctx, it.services, 'store_cupboard'); expect(it.db.town_taken.held.get('me:store_spoons')).toMatchObject({ carried: true }); expect(it.db.town_taken.held.get(`me:${KEYS}`)?.['carried'] ?? false).toBe(false);
    const quay = registry.npcs.get(law.buyer.npc)!.home, night = town({ calendarTick: MIDNIGHT }); night.person(BUYER, STREET, quay.tileX, quay.tileY, 'down'); night.stand({ spaceId: STREET, x: tiles(quay.tileX + 1.5), y: tiles(quay.tileY + .5) });
    night.db.town_taken.held.set(`me:${KEYS}`, { id: `me:${KEYS}`, identity: night.ctx['sender'], good: KEYS, item: 'item:found_keys', day: 0, carried: true });
    expect(() => sellGood(night.ctx, night.services, KEYS)).toThrow('town_no_keys'); expect(() => clearGood(night.ctx, night.services, KEYS)).toThrow('town_no_keys');
  });
  it('of a chest in the wild may be picked by whoever stands upright, once a day; nobody calls a guard, and nothing goes under the coat', () => {
    const chest = law.locked.find(({ loot }) => loot !== undefined)!, it = town(); it.stand({ spaceId: STREET, x: chest.x * 16, y: chest.y * 16 + tiles(.6), low: false }); it.person(SMITH, STREET, Math.floor(chest.x / 16), Math.floor(chest.y / 16) + 2, 'up');
    expect(() => beginLock(it.ctx, it.services, chest.id)).toThrow('town_no_picks'); it.bag.push('tension_iron', 'hook_pick'); beginLock(it.ctx, it.services, chest.id);
    it.step(80); expect(it.hand()).toMatchObject({ stage: 'picking' }); easeLock(it.ctx, it.services); it.step(400);
    expect(it.found).toEqual([chest.loot]); expect([...it.db.town_taken.held.values()].filter(row => row['carried'])).toEqual([]); expect(it.sought()).toBeUndefined(); expect(it.name()).toBeUndefined();
    expect(() => beginLock(it.ctx, it.services, chest.id)).toThrow('town_lock_open_today');
    it.minutes(24 * 60); beginLock(it.ctx, it.services, chest.id); it.stand({ moving: true }); it.step(1); expect(it.hand()).toBeUndefined();
  });
  it('are only those the town has: what lies behind one cannot be reached for, and nothing of a player is in the list', () => {
    const it = before(); expect(() => askForGood(it.ctx, it.services, 'smith_purse')).toThrow('town_no_such_thing'); expect(() => beginLock(it.ctx, it.services, 'chest:12')).toThrow('town_no_such_thing');
    for (const { space } of law.locked) expect(registry.spaces.get(space)?.generator).not.toBe('residence');
  });
});

it('tells a player only what they may know: not from where they are being looked for', () => {
  const it = town(); expect(ownTownLawRows(it.ctx)).toEqual([]);
  it.carry(); it.db.town_sought.held.set('me', { identity: it.ctx['sender'], stage: 'chase', sinceTick: 0n, dueTick: 5n, guard: EAST });
  expect(ownTownLawRows(it.ctx)).toMatchObject([{ carriedGoods: [GOBLET], soughtStage: 'sought', soughtDueTick: 0n, guard: 0n }]);
  expect(townGood(law, GOBLET)?.owner).toBe('npc:willow_smith');
  it.knows('ran_away'); expect(ownTownLawRows(it.ctx)).toMatchObject([{ knownKinds: ['ran_away'], knownWhat: [''], knownOwed: [0], knownWhen: [NOON + 1n] }]);
  const other = { db: it.db, sender: 'other' } as never;
  expect(ownTownLawRows(other)).toEqual([]);
  it.db.known_crime.insert({ id: 0n, identity: 'other', kind: 'took_small', what: 'ring', owedBronze: 30, waived: false });
  expect(ownTownLawRows(other)).toMatchObject([{ knownKinds: ['took_small'], knownWhat: ['ring'], knownOwed: [30], carriedGoods: [], soughtStage: '' }]);
  expect(ownTownLawRows(it.ctx)).toMatchObject([{ knownKinds: ['ran_away'], carriedGoods: [GOBLET] }]);
});

describe('where one should not be', () => {
  const at = (hour: number) => authorityTickAtDayProgress(0n, ((hour - 6 + 24) % 24) / 24), rule = law.trespass;
  /** The way by which the clock of the game counts its hours, asked rather than assumed. */
  const NIGHT = MIDNIGHT, seconds = (count: number) => count * 20;
  const shop = (calendarTick = NIGHT) => { const it = town({ calendarTick }); it.stand({ low: false }); return it; };
  const watched = (calendarTick = NIGHT) => { const it = shop(calendarTick); it.person(SMITH, SMITHY, 15, 27, 'up'); return it; };
  it('is nothing at all while the shop is open', () => { const it = watched(NOON); it.step(400); expect(it.inside()).toBeUndefined(); expect(it.sought()).toBeUndefined(); });
  it('has no consequence while nobody sees it, however long', () => {
    const it = shop(); it.step(seconds(120));
    expect(it.inside()).toMatchObject({ area: 'private_area:ember_and_iron', stage: 'unseen', asked: 0 });
    expect(ownPrivateAreasRows(it.ctx)[0]).toMatchObject({ area: 'private_area:ember_and_iron', stage: 'unseen', seenBy: 0n });
    expect(it.sought()).toBeUndefined();
    it.stand({ spaceId: STREET, x: tiles(185.5), y: tiles(418.5) }); it.step(10);
    expect(it.inside()).toBeUndefined();
  });
  it('is first a word with time to go, then another, and only then a guard', () => {
    const it = watched(); it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1, seenBy: SMITH }); expect(it.hears('closed')).toBe(true); expect(it.hears('leave')).toBe(false); expect(it.sought()).toBeUndefined();
    it.step(seconds(rule.askSeconds[0]!) - 70); expect(it.inside()).toMatchObject({ asked: 1 }); expect(it.sought()).toBeUndefined();
    it.step(140); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 2 }); expect(it.sought()).toBeUndefined();
    it.step(seconds(rule.askSeconds[1]!) + 60); expect(it.inside()).toMatchObject({ stage: 'called' }); expect(it.hears('intruder')).toBe(true); expect(it.sought()).toMatchObject({ stage: 'called' });
  });
  it('is over at once for whoever goes, even when a guard is on the way', () => {
    const it = watched(); it.step(seconds(rule.askSeconds[0]! + rule.askSeconds[1]!) + 200); expect(it.sought()).toBeDefined();
    it.stand({ spaceId: STREET, x: tiles(185.5), y: tiles(418.5) }); it.step(10);
    expect(it.sought()).toBeUndefined(); expect(it.inside()).toMatchObject({ stage: 'left' }); expect(ownPrivateAreasRows(it.ctx)[0]).toMatchObject({ area: '', stage: '' });
    // And no guard comes over for it later.
    expect(it.deeds()).toEqual([{ kind: 'would_not_leave', what: 'private_area:ember_and_iron', owedBronze: 0, waived: true }]); expect(ownTownLawRows(it.ctx)).toEqual([]);
    it.minutes(rule.forgetMinutes + 1); it.step(10); expect(it.inside()).toBeUndefined();
  });
  it('is remembered for a while: nobody is asked for the third time', () => {
    const it = watched(); it.step(seconds(rule.askSeconds[0]!) + 100); expect(it.inside()).toMatchObject({ asked: 2 });
    it.stand({ spaceId: STREET, x: tiles(185.5), y: tiles(418.5) }); it.step(10); it.stand({ spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6) }); it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'called' });
  });
  const where = (it: ReturnType<typeof town>) => it.db.player_position.held.get('me')!['spaceId'];
  it('has its price when it happens again within the hour, and whoever pays stays there', () => {
    const it = watched(); it.person(EAST, SMITHY, 16, 24, 'left'); expect(until(it, () => where(it) === STREET, 4_000)).toBe(true); expect(it.deeds()).toMatchObject([{ waived: true }]);
    it.db.active_dialogue.held.set('me', { identity: it.ctx['sender'], nodeId: 'shop' });
    it.stand({ spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6) }); it.person(EAST, SMITHY, 16, 24, 'left'); expect(until(it, () => it.sought()?.['stage'] === 'held', 4_000)).toBe(true);
    expect(it.db.active_dialogue.held.has('me')).toBe(false);
    expect(it.deeds().map(({ waived }) => waived)).toEqual([true, false]); settleWithGuard(it.ctx, it.services, 'pay');
    expect(100_000n - it.purseNow()).toBe(BigInt(law.crimes.would_not_leave.bronze)); expect(where(it)).toBe(SMITHY); expect([it.sought(), it.deeds()]).toEqual([undefined, []]);
  });
  it('finds what nobody saw taken, and that goes back without a price', () => {
    const it = watched(); it.stand({ low: true }); it.db.world_npc.held.delete(String(SMITH)); it.carry(); it.stand({ low: false }); it.person(SMITH, SMITHY, 15, 27, 'up'); it.person(EAST, SMITHY, 16, 24, 'left');
    expect(until(it, () => where(it) === STREET, 4_000)).toBe(true); expect(it.taken()).toMatchObject({ carried: false }); expect(it.purseNow()).toBe(100_000n); expect(it.deeds()).toMatchObject([{ kind: 'would_not_leave', waived: true }]);
  });
  it('ends at the door with a guard, and nothing is paid or left on the list', () => {
    const it = watched(); it.person(EAST, SMITHY, 16, 24, 'left'); for (let n = 0; n < 200 && it.db.player_position.held.get('me')!['spaceId'] === SMITHY; n += 1) it.step(20);
    expect(it.hears('leadOut')).toBe(true); expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: STREET }); expect(it.sought()).toBeUndefined();
    expect(it.purseNow()).toBe(100_000n); expect(it.name()).toMatchObject({ ledBy: EAST, ledToCell: false, warnedUntil: 0n, dearerUntil: 0n });
    expect(it.deeds()).toMatchObject([{ kind: 'would_not_leave', waived: true }]); expect(ownTownLawRows(it.ctx)[0]!.knownKinds).toEqual([]);
  });
  it('does not let a thief out of the hands of the law', () => {
    const it = town({ calendarTick: NIGHT }); it.caught(); it.step(5); expect(it.sought()).toMatchObject({ stage: 'held' });
    it.stand({ spaceId: STREET, x: tiles(185.5), y: tiles(418.5) }); it.step(2); expect(it.sought()).toBeDefined();
  });
  it('never means whoever was inside when it closed, before they had time to go', () => {
    const it = watched(at(20)); it.step(20); expect(it.inside()).toBeUndefined();
    it.clock(at(21) + 40n); it.step(100);
    expect(it.inside()).toMatchObject({ stage: 'closing', asked: 0 }); expect(it.hears('closing')).toBe(true); expect(it.sought()).toBeUndefined();
    it.clock(NIGHT); it.step(seconds(rule.closingSeconds)); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 });
  });
  it('gives everybody the same real minute when it closes, however long a day is and whenever its length changes', () => {
    const pace = (atTick: bigint, calendarTick: bigint, dayMinutes: number) => ({ atTick, calendarTick, dayMinutes }), closes = at(21), grace = BigInt(seconds(rule.closingSeconds)), SHUTS = 3_000n;
    /** Somebody who goes behind the closed door so many ticks after it closed, by a calendar that gets there at the tick 3000. */
    const comesIn = (late: bigint, lead: CalendarLead) => {
      const it = watched(at(20)); it.pace(lead); it.stand({ spaceId: STREET, x: tiles(185.5), y: tiles(418.5) }); expect(calendarAt(lead, SHUTS)).toBe(closes); expect(calendarAt(lead, SHUTS - 1n)).toBeLessThan(closes);
      it.step(Number(SHUTS + late - it.now())); it.stand({ spaceId: SMITHY, x: tiles(15.5), y: tiles(24.6) }); it.step(10); return it.inside()?.['stage'];
    };
    const steady = (minutes: number) => [pace(SHUTS, closes, minutes)], slower = SHUTS + 400n, along = (lead: CalendarLead) => calendarAt(lead, slower);
    const leads: Record<string, CalendarLead> = {
      '46 minutes, as it always was': closes - SHUTS, '46 minutes, written down': steady(46), '200 minutes': steady(200),
      'slower since it closed': [pace(0n, closes - SHUTS, 46), pace(slower, along(closes - SHUTS), 200)], 'quicker since it closed': [...steady(200), pace(slower, along(steady(200)), 46)],
    };
    for (const [name, lead] of Object.entries(leads)) { expect(comesIn(grace - 40n, lead), name).toBe('closing'); expect(comesIn(grace + 40n, lead), name).not.toBe('closing'); }
  });
  it('gives time to go to whoever was served at night, when the keeper lies down again', () => {
    const it = watched(), areas = it.services.areas as { justServed?: (ctx: unknown, identity: unknown, area: string) => boolean };
    it.welcome({ letIn: new Set(['private_area:ember_and_iron']) }); it.step(200); expect(it.inside()).toBeUndefined();
    let served = true; areas.justServed = (_ctx, _identity, area) => served && area === 'private_area:ember_and_iron';
    it.welcome({ letIn: new Set() }); it.step(120); expect(it.inside()).toMatchObject({ stage: 'closing', asked: 0 });
    served = false; it.step(seconds(rule.closingSeconds) - 120); expect(it.inside()).toMatchObject({ stage: 'closing' }); it.step(240); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 });
  });
  it('gives whoever comes back into the game inside the same time', () => {
    const it = watched(); it.step(60); it.leaveGame(true); it.step(40); expect(it.inside()).toMatchObject({ stage: 'away' });
    it.leaveGame(false); it.step(10); expect(it.inside()).toMatchObject({ stage: 'closing' });
    const quiet = watched(); comesBackInside(quiet.ctx, registry, quiet.ctx['sender']); quiet.step(100); expect(quiet.inside()).toMatchObject({ stage: 'closing', asked: 0 });
  });
  it('is never said of somebody new, of a guest of the house, or of whoever sits by the law', () => {
    const fresh = watched(); fresh.welcome({ everywhere: true }); fresh.step(200); expect(fresh.inside()).toBeUndefined(); expect(ownPrivateAreasRows(fresh.ctx)[0]).toMatchObject({ everywhere: true });
    const quest = watched(); quest.welcome({ business: new Set([SMITH]) }); quest.step(200); expect(quest.inside()).toBeUndefined(); expect(ownPrivateAreasRows(quest.ctx)[0]!.welcome).toContain('private_area:ember_and_iron');
    const sits = town({ calendarTick: NIGHT }); sits.caught(); settleWithGuard(sits.ctx, sits.services, 'sit'); sits.step(200); expect(sits.inside()).toBeUndefined();
  });
  it('goes without a word when a quest gives leave in the middle of it', () => { const it = shop(); it.step(20); expect(it.inside()).toBeDefined(); it.welcome({ business: new Set([SMITH]) }); it.step(10); expect(it.inside()).toBeUndefined(); });
  it('only matters to those who live there, and to guards', () => {
    const other = shop(); other.person(idOf('npc:willow_storekeeper'), SMITHY, 15, 27, 'up'); other.step(200); expect(other.inside()).toMatchObject({ stage: 'unseen' });
    const guard = shop(), stop = law.guards[0]!.round.findIndex(({ space }) => space === 'space:willow_smith'); guard.stand({ x: tiles(16.5), y: tiles(26.9) }); guard.person(EAST, SMITHY, 16, 25, 'down');
    guard.db.town_guard.held.set(String(EAST), { npcId: EAST, leg: stop, via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 }); guard.step(60); expect(guard.inside()).toMatchObject({ stage: 'asked', seenBy: EAST });
  });
  /** A guard whose round leads through the shop, and somebody inside. */
  const round = (x = 16.5) => {
    const it = shop(), leg = law.guards[0]!.round.findIndex(({ space }) => space === 'space:willow_smith'); it.stand({ x: tiles(x), y: tiles(26.9) }); it.person(EAST, SMITHY, 16, 25, 'down');
    it.db.town_guard.held.set(String(EAST), { npcId: EAST, leg, via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 }); it.step(60); return it;
  };
  it('keeps a guard waiting who has asked, so that they do not walk on and forget it', () => {
    const it = round(); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1, seenBy: EAST });
    it.step(seconds(rule.askSeconds[0]!) - 80); expect(it.guard(EAST)).toMatchObject({ spaceId: SMITHY, moving: false }); expect(it.inside()).toMatchObject({ asked: 1 });
    it.step(140); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 2, seenBy: EAST });
    for (let n = 0; n < 40 && it.db.player_position.held.get('me')!['spaceId'] === SMITHY; n += 1) it.step(20);
    expect(it.db.player_position.held.get('me')).toMatchObject({ spaceId: STREET }); expect(it.hears('leadOut')).toBe(true);
    // A guard does not call for a guard.
    expect(it.hears('intruder')).toBe(false);
  });
  it('lets nobody wonder about somebody they have already spoken to, however far off they stand', () => {
    for (const x of [16.5, 18.5, 20.5, 22.5]) {
      const it = round(x); let wondered = 0; expect(it.inside()).toMatchObject({ asked: 1 });
      for (let n = 0; n < seconds(rule.askSeconds[0]! + rule.askSeconds[1]!) + 60; n += 1) {
        it.step(1); if (it.hears('wonder')) wondered += 1;
        // Nor does the sign say in between that nobody sees them.
        expect([x, n, it.inside()?.['stage']]).not.toEqual([x, n, 'unseen']);
      }
      expect([x, wondered]).toEqual([x, 0]);
    }
  });
  it('lets the guard go on with their round once the stranger has gone', () => {
    const it = round(); it.stand({ spaceId: STREET, x: tiles(150.5), y: tiles(380.5) }); it.step(seconds(20));
    expect(it.db.town_guard.held.get(String(EAST))!['waitTick']).toBe(0n); expect(it.guard(EAST)['spaceId']).toBe(STREET);
  });
  it('is noticed from behind as well by whoever stands beside them, but not when one walks low or farther off', () => {
    // Bram looks at the wall, and the stranger stands behind their back.
    const behind = (tilesAway: number, low = false) => { const it = shop(); it.person(SMITH, SMITHY, 15, 22, 'up'); it.stand({ x: tiles(15.5), y: tiles(22.5 + tilesAway), low }); it.step(seconds(4)); return it.inside(); };
    expect(behind(2)).toMatchObject({ stage: 'asked', seenBy: SMITH });
    expect(behind(2, true)).toMatchObject({ stage: 'unseen' }); expect(behind(4)).toMatchObject({ stage: 'unseen' });
  });
  it('is seen over a counter, which hides nobody who stands upright', () => {
    const post = registry.npcs.get('npc:willow_smith')!.home, it = town({ calendarTick: MIDNIGHT, furnished: true }); it.person(SMITH, SMITHY, post.tileX, post.tileY, 'down'); it.stand({ x: tiles(15.5), y: tiles(24.6), low: false });
    it.step(seconds(4)); expect(it.inside()).toMatchObject({ stage: 'asked', seenBy: SMITH });
  });
  it('is nothing to a child, in no house and under no rule', () => {
    const kids = [...childrenOf(registry).keys()].map(BigInt); expect(kids.length).toBeGreaterThan(0);
    for (const area of registry.privateAreas.values()) for (const kid of kids) expect(minds(registry, { ...area, minds: 'anybody', belongs: [...area.belongs, childrenOf(registry).get(String(kid))!.id] }, kid, false), area.id).toBe(false);
  });
  it('is not seen by somebody asleep', () => { const it = watched(); it.db.world_npc.held.set(String(SMITH), { ...it.guard(SMITH), wanderDirection: 'sleep' }); it.step(200); expect(it.inside()).toMatchObject({ stage: 'unseen' }); });
  it('is one word at a time: hands first, then the room', () => {
    const it = town(); it.stand({ x: tiles(11.5), y: tiles(13.5) }); it.person(SMITH, SMITHY, 11, 15, 'up'); it.db.town_hand.held.set('me', { identity: it.ctx['sender'], good: GOBLET, stage: 'warned', sinceTick: 1_000n, dueTick: 1_100n, x: 0, y: 0 });
    it.step(80); expect(it.hears('leave')).toBe(false); it.step(80); expect(it.hears('leave')).toBe(true);
  });
  describe('on the land, in any shape and on two levels', () => {
    const STORE = idOf('npc:willow_storekeeper'), out = { tileX: 40, tileY: 40 };
    /** `rows` as in a map: `y, from, to, from, to`. */
    const painted = (id: string, rows: readonly (readonly number[])[], deck = false): MapRegion => ({ id, name: id, kind: 'private', rows, ...(deck ? { deck: true as const } : {}) });
    const owned = (id: string, npc: string) => parsePrivateAreaDefinition({ id: `private_area:${id}`, kind: 'private_area', schemaVersion: 1, name: `the ${id}`, places: [{ region: id }], open: [], belongs: [npc], minds: 'own', out });
    const two: ContentRegistry = { ...registry, privateAreas: new Map([owned('yard', 'npc:willow_smith'), owned('walk', 'npc:willow_storekeeper')].map(area => [area.id, area])) };
    /** A ring of 7 x 7 with a hole of 3 x 3, a strip one tile wide, and a tile on its own. */
    const RING = [20, 21, 22, 23, 24, 25, 26].map(y => y >= 22 && y <= 24 ? [y, 20, 21, 25, 26, ...(y === 23 ? [35, 35] : [])] : [y, 20, 26, ...(y === 20 ? [30, 34] : [])]);
    /** Over the ring from west to east, with its own way up in the west. */
    const DECK: MapDeck = { id: 'walk', tileX: 19, tileY: 21, height: 2, rows: ['..........'], ends: [{ tileX: 19, tileY: 21, side: 'w', way: 'stairs' }] };
    const WALK = [[21, 19, 28]];
    const land = (regions: readonly MapRegion[], x: number, y: number, deck = false) => { const it = town({ registry: two, regions, decks: [DECK] }); it.stand({ spaceId: STREET, x: tiles(x + .5), y: tiles(y + .5), low: false, deck }); return it; };
    const near = (it: ReturnType<typeof town>, id: bigint, x: number, y: number, deck = false, facing = 'left') => { it.person(id, STREET, x, y, facing); it.db.world_npc.held.set(String(id), { ...it.guard(id), deck }); };
    it('counts in every part of a ring, a strip and a tile apart, and not in the hole or between them', () => {
      for (const [x, y, inside] of [[20, 20, true], [26, 26, true], [21, 23, true], [23, 23, false], [22, 22, false], [30, 20, true], [32, 20, true], [32, 21, false], [28, 20, false], [35, 23, true], [36, 23, false]] as const) {
        const it = land([painted('yard', RING)], x, y); near(it, SMITH, x + 2, y); it.step(60);
        expect(it.inside()?.['stage'] ?? null, `${x},${y}`).toBe(inside ? 'asked' : null);
      }
    });
    it('goes on from one part of an area to the next as one, and ends in the hole', () => {
      const it = land([painted('yard', RING)], 20, 20); near(it, SMITH, 22, 20); it.step(60); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 });
      it.stand({ x: tiles(21.5), y: tiles(23.5) }); it.step(10); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 }); it.stand({ x: tiles(23.5), y: tiles(23.5) }); it.step(10); expect(it.inside()).toMatchObject({ stage: 'left' });
    });
    it('never blames a walker below for the deck above, whoever stands beside them or over them', () => {
      for (const [x, y] of [[24, 21], [27, 21], [20, 21]] as const) for (const [ownerUp, ownerX] of [[false, x + 1], [true, x], [true, x + 2]] as const) {
        const it = land([painted('walk', WALK, true)], x, y); near(it, STORE, ownerX, y, ownerUp); it.step(200); expect(it.inside(), `${x} under ${ownerX} ${ownerUp}`).toBeUndefined();
      }
      const up = land([painted('walk', WALK, true)], 24, 21, true); near(up, STORE, 26, 21, true); up.step(60); expect(up.inside()).toMatchObject({ area: 'private_area:walk', stage: 'asked', seenBy: STORE });
    });
    it('lets everybody walk over a private yard on a deck that is open to all', () => {
      const over = land([painted('yard', RING)], 24, 21, true); near(over, SMITH, 25, 21); over.step(200); expect(over.inside()).toBeUndefined();
      const below = land([painted('yard', RING)], 24, 21); near(below, SMITH, 26, 21); below.step(60); expect(below.inside()).toMatchObject({ area: 'private_area:yard', stage: 'asked' });
    });
    it('is minded on each level by its own people, and nobody sees or hears through the floor', () => {
      const both = [painted('yard', RING), painted('walk', WALK, true)];
      for (const up of [false, true]) {
        // Right above or below them stands the owner of their level, but on the other one; a step further, on their level, the owner of the other.
        const mine = up ? STORE : SMITH, other = up ? SMITH : STORE, it = land(both, 24, 21, up); near(it, mine, 24, 21, !up); near(it, other, 26, 21, up); it.step(200);
        expect(it.inside(), `up ${up}`).toMatchObject({ area: up ? 'private_area:walk' : 'private_area:yard', stage: 'unseen', asked: 0 });
        near(it, mine, 26, 21, up); it.step(60); expect(it.inside(), `up ${up}`).toMatchObject({ stage: 'asked', seenBy: mine });
      }
    });
    it('follows whoever goes up or down in the middle of it', () => {
      const it = land([painted('yard', RING), painted('walk', WALK, true)], 24, 21); it.step(20); expect(it.inside()).toMatchObject({ area: 'private_area:yard' });
      it.stand({ deck: true }); it.step(10); expect(it.inside()).toMatchObject({ area: 'private_area:walk', stage: 'unseen' });
      const free = land([painted('walk', WALK, true)], 24, 21, true); near(free, STORE, 26, 21, true); free.step(60); expect(free.inside()).toMatchObject({ stage: 'asked' }); free.stand({ deck: false }); free.step(10); expect(free.inside()).toMatchObject({ stage: 'left' });
    });
    it('needs no mark where the ground below is closed, as on a bridge over a river', () => {
      const water = land([painted('walk', WALK, true)], 24, 21); water.shut(24, 21); near(water, STORE, 26, 21, true); water.step(60); expect(water.inside()).toMatchObject({ area: 'private_area:walk' });
    });
    it('is the same rule in a room', () => {
      const space = registry.spaces.get('space:willow_smith')!, areas = [{ id: 'low', rows: [[24, 15, 16]] }, { id: 'high', rows: [[24, 15, 16]], deck: true as const }], place = (area: string, npc: string) => ({ ...owned(area, npc), places: [{ space: space.id, area }] });
      const rooms: ContentRegistry = { ...registry, spaces: new Map([...registry.spaces, [space.id, { ...space, roomPlan: { ...space.roomPlan!, areas } }]]), privateAreas: new Map([place('low', 'npc:willow_smith'), place('high', 'npc:willow_storekeeper')].map(area => [area.id, area])) };
      for (const [x, y, deck, id] of [[15, 24, false, 'low'], [15, 24, true, 'high'], [17, 24, true, null]] as const) expect(privateAreasAt(rooms, [], { spaceId: SMITHY, x: tiles(x + .5), y: tiles(y + .5), deck }).map(area => area.id), `${x} ${deck}`).toEqual(id === null ? [] : [`private_area:${id}`]);
      const it = town({ registry: rooms, decks: [{ ...DECK, tileX: 14, tileY: 24, rows: ['....'], ends: [] }] }); it.stand({ low: false, x: tiles(15.5), y: tiles(24.5), deck: true }); it.step(10); expect(it.inside()).toMatchObject({ area: 'private_area:high' }); it.stand({ deck: false }); it.step(10); expect(it.inside()).toMatchObject({ area: 'private_area:low' });
      // Nobody turns their head for somebody right over them, but for somebody on their own floor they do.
      const head = (up: boolean) => { const one = town({ registry: rooms, decks: [{ ...DECK, tileX: 14, tileY: 24, rows: ['....'], ends: [] }] }); one.person(STORE, SMITHY, 17, 24, 'right'); one.db.world_npc.held.set(String(STORE), { ...one.guard(STORE), deck: up }); one.stand({ low: false, x: tiles(15.5), y: tiles(24.5), deck: true }); one.step(30); return one.guard(STORE)['facing']; };
      expect(head(true)).toBe('left'); expect(head(false)).toBe('right');
    });
  });
  it('counts by day in the rooms behind the shop', () => { const it = shop(NOON); it.stand({ x: tiles(11.5), y: tiles(13.5) }); it.step(10); expect(it.inside()).toMatchObject({ area: 'private_area:ember_and_iron_rooms' }); });
});

describe('people who see to it themselves', () => {
  const HOME = 'private_area:ember_and_iron', COOK = idOf('npc:willow_storekeeper'), seconds = (count: number) => count * 20, rule = law.trespass;
  const answering = (more: object): ContentRegistry => ({ ...bootstrap, privateAreas: new Map([...bootstrap.privateAreas].map(([id, area]) => [id, id === HOME ? parsePrivateAreaDefinition({ ...area, ...more }) : area])) });
  /** Somebody upright in the smithy at night, before the counter, and the smith behind them. */
  const house = (more: object, seen = true) => { const it = town({ calendarTick: MIDNIGHT, registry: answering(more) }); it.stand({ low: false }); if (seen) it.person(SMITH, SMITHY, 15, 27, 'up'); return it; };
  const place = (it: ReturnType<typeof town>) => it.db.player_position.held.get('me')!['spaceId'], out = (it: ReturnType<typeof town>) => { it.stand({ spaceId: STREET, x: tiles(185.5), y: tiles(418.5) }); };

  describe('lead somebody out', () => {
    it('after two words, on foot, and without a guard, a fine or a memory of it', () => {
      const it = house({ answer: 'throw_out' }); it.step(60); expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 }); expect(it.pursuit()).toBeUndefined();
      it.stand({ x: tiles(15.5), y: tiles(20.6) }); const start = it.guard(SMITH);
      expect(until(it, () => it.pursuit() !== undefined)).toBe(true); expect(it.inside()).toMatchObject({ stage: 'thrown', asked: 2, seenBy: SMITH }); expect(it.hears('throwOut')).toBe(true); expect(it.hears('intruder')).toBe(false);
      it.step(10); expect(it.guard(SMITH)).toMatchObject({ moving: true, spaceId: SMITHY }); expect(it.guard(SMITH)['y']).toBeLessThan(start['y'] as number); expect(place(it)).toBe(SMITHY);
      expect(until(it, () => place(it) === STREET)).toBe(true); expect(it.hears('leadOut')).toBe(true);
      it.step(5); expect(it.sought()).toBeUndefined(); expect(it.name()).toMatchObject({ ledBy: SMITH, ledToCell: false, warnedUntil: 0n, dearerUntil: 0n }); expect(it.deeds()).toEqual([]); expect(it.purseNow()).toBe(100_000n); expect(it.blows).toEqual([]); expect(it.inside()).toBeUndefined();
    });
    it('cannot finish an escort through a wall even within arm’s reach', () => {
      const it = house({ answer: 'throw_out' });
      it.mount(true);
      expect(until(it, () => it.pursuit()?.['besideTick'] !== undefined && it.pursuit()?.['besideTick'] !== 0n)).toBe(true);
      it.person(SMITH, SMITHY, 15, 22, 'down');
      it.stand({ x: tiles(15.5), y: tiles(24) });
      it.shut(15, 23); it.mount(false); it.step(10);
      expect(place(it)).toBe(SMITHY);
      expect(it.pursuit()?.['besideTick']).toBe(0n);
    });
    it('and walk back to where they stood, and then their day is their own again', () => {
      const it = house({ answer: 'throw_out' }), at = () => it.guard(SMITH); it.stand({ x: tiles(15.5), y: tiles(20.6) }); const { x, y } = at();
      expect(until(it, () => place(it) === STREET)).toBe(true); expect([at()['x'], at()['y']]).not.toEqual([x, y]); expect(it.pursuit()).toMatchObject({ stage: 'back' }); expect(it.owns()).toContain(SMITH);
      expect(until(it, () => it.pursuit() === undefined)).toBe(true); expect(at()).toMatchObject({ x, y, moving: false }); expect(it.owns()).not.toContain(SMITH);
    });
    it('and let everybody be who goes by themselves', () => {
      const it = house({ answer: 'throw_out' }); it.stand({ x: tiles(15.5), y: tiles(20.6) }); expect(until(it, () => it.inside()?.['stage'] === 'thrown')).toBe(true);
      out(it); it.step(10); expect(it.pursuit()?.['stage'] ?? 'back').toBe('back'); expect(it.inside()).toMatchObject({ stage: 'left' }); expect(it.guard(SMITH)).toMatchObject({ spaceId: SMITHY });
    });
    it('and give up whom they do not find any more', () => {
      const it = house({ answer: 'throw_out' }); it.stand({ x: tiles(15.5), y: tiles(20.6) }); expect(until(it, () => it.inside()?.['stage'] === 'thrown')).toBe(true);
      it.stand({ x: tiles(300.5), y: tiles(300.5), low: true }); it.step(seconds(law.chase.searchSeconds) + 20); expect(it.pursuit()?.['stage'] ?? 'back').toBe('back'); expect(place(it)).toBe(SMITHY);
    });
    it('and leave it to a guard who is there anyway', () => {
      const it = house({ answer: 'throw_out' }, false); it.person(EAST, SMITHY, 15, 26, 'up');
      it.db.town_guard.held.set(String(EAST), { npcId: EAST, leg: law.guards[0]!.round.findIndex(({ space }) => space === 'space:willow_smith'), via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 });
      expect(until(it, () => it.sought() !== undefined || place(it) === STREET)).toBe(true); expect(it.db.area_pursuit.held.size).toBe(0);
    });
  });

  describe('attack behind a red line', () => {
    const red = (more: object = {}) => ({ answer: 'strike', ...more });
    it('on sight and without a word, and whoever falls wakes up before the door', () => {
      const it = house(red()); it.stand({ x: tiles(15.5), y: tiles(20.6) }); expect(until(it, () => it.inside()?.['stage'] === 'struck', 80)).toBe(true); expect(it.inside()).toMatchObject({ asked: 0 });
      expect(until(it, () => place(it) === STREET, 400)).toBe(true); expect(it.blows).toEqual([rule.strike.damagePermille]); expect(it.struckFrom).toEqual([SMITH]); for (const word of ['leave', 'intruder', 'throwOut', 'leadOut'] as const) expect(it.hears(word), word).toBe(false);
      it.step(400); expect(it.blows).toHaveLength(1); expect(it.sought()).toBeUndefined(); expect(it.name()).toBeUndefined(); expect(it.pursuit()).toBeUndefined();
    });
    it('and nothing at all happens to whoever is not seen', () => {
      const alone = house(red(), false); alone.step(seconds(180)); expect(alone.inside()).toMatchObject({ stage: 'unseen' });
      const behind = house(red()); behind.stand({ low: true, x: tiles(15.5), y: tiles(20.6) }); behind.person(SMITH, SMITHY, 15, 27, 'down'); behind.db.world_npc.held.set(String(SMITH), { ...behind.guard(SMITH), wanderDirection: 'sleep' }); behind.step(seconds(180));
      for (const it of [alone, behind]) { expect(it.blows).toEqual([]); expect(it.db.area_pursuit.held.size).toBe(0); expect(place(it)).toBe(SMITHY); }
    });
    it('and only those who see them come', () => {
      const both = red({ belongs: ['npc:willow_smith', 'npc:willow_storekeeper'] }), seen = house(both); seen.stand({ x: tiles(15.5), y: tiles(22.6) }); seen.person(COOK, SMITHY, 12, 27, 'up'); until(seen, () => seen.inside()?.['stage'] === 'struck', 80); expect(seen.db.area_pursuit.held.size).toBe(2);
      const turned = house(both); turned.stand({ x: tiles(15.5), y: tiles(20.6) }); turned.person(COOK, SMITHY, 20, 27, 'down'); until(turned, () => turned.inside()?.['stage'] === 'struck', 80); expect([...turned.db.area_pursuit.held.keys()]).toEqual([String(SMITH)]);
    });
    it('and whoever only runs past them is not hit: a blow has to be raised first', () => {
      const it = house(red()); it.stand({ x: tiles(15.5), y: tiles(20.6) }); until(it, () => it.inside()?.['stage'] === 'struck', 80);
      const pass = (ticks: number) => { const { x, y } = it.guard(SMITH) as unknown as { readonly x: number; readonly y: number }; it.stand({ x: x + tiles(1), y }); it.step(ticks); it.stand({ x: x + tiles(5), y }); it.step(2); };
      for (let n = 0; n < 4; n += 1) pass(4); expect(it.blows).toEqual([]); pass(12); expect(it.blows).toHaveLength(1);
    });
    it('and whoever keeps running is not hit from afar', () => {
      const it = house(red()); it.stand({ x: tiles(15.5), y: tiles(10.6) }); until(it, () => it.inside()?.['stage'] === 'struck', 200); expect(it.blows).toEqual([]);
      out(it); it.step(200); expect(it.blows).toEqual([]); expect(it.guard(SMITH)['spaceId']).toBe(SMITHY);
    });
    it('but only lead out who is new, and whom a quest sends is a guest', () => {
      const fresh = house(red()); fresh.welcome({ newcomer: true }); fresh.stand({ x: tiles(15.5), y: tiles(20.6) }); fresh.step(60); expect(fresh.inside()).toMatchObject({ stage: 'asked' });
      expect(until(fresh, () => place(fresh) === STREET)).toBe(true); expect(fresh.blows).toEqual([]); expect(fresh.hears('leadOut')).toBe(true);
      const sent = house(red()); sent.welcome({ business: new Set([SMITH]) }); sent.step(400); expect(sent.inside()).toBeUndefined(); expect(sent.blows).toEqual([]);
    });
    it('but give time to go when somebody is no longer allowed there, or the line turns red under them', () => {
      const facts = (member: boolean) => () => ({ statistic: () => 0n, itemCount: () => 0, guildMembership: () => member ? 'member' : 'expelled' }) as never;
      const it = house(red({ allow: [{ guild: { id: 'guild:masons' } }] })); it.welcome({ facts: facts(true) }); it.step(200); expect(it.inside()).toBeUndefined();
      it.welcome({ facts: facts(false) }); it.step(105); expect(it.inside()).toMatchObject({ stage: 'closing' }); expect(it.blows).toEqual([]);
      it.step(seconds(rule.closingSeconds)); expect(until(it, () => it.blows.length > 0, 400)).toBe(true);
      const old = house(red()); old.welcome({ newcomer: true }); old.step(60); expect(old.inside()).toMatchObject({ stage: 'asked' }); old.welcome({ newcomer: false }); old.step(105); expect(old.inside()).toMatchObject({ stage: 'closing' }); expect(old.blows).toEqual([]);
    });
  });

  it('know of somebody without a witness only in a house that says so, and not while nobody is awake in it', () => {
    const behind = (more: object) => { const it = house({ answer: 'strike', ...more }); it.stand({ low: true, x: tiles(15.5), y: tiles(16.6) }); it.person(SMITH, SMITHY, 15, 27, 'down'); it.step(seconds(60)); return it; };
    expect(behind({}).inside()).toMatchObject({ stage: 'unseen' }); expect(behind({}).blows).toEqual([]); expect(behind({ withoutWitness: true }).blows).toHaveLength(1);
    const empty = house({ answer: 'strike', withoutWitness: true }, false); empty.step(seconds(60)); expect(empty.blows).toEqual([]);
  });
});

describe('a town that listens', () => {
  const upright = (calendarTick = NOON) => { const it = town({ calendarTick }); it.stand({ low: false }); return it; }, seconds = (count: number) => count * 20, rule = law.noise;
  const quiet = (it: ReturnType<typeof town>) => { expect(it.sought()).toBeUndefined(); expect(it.name()).toBeUndefined(); };
  it('minds no door and no step in an open shop', () => {
    const it = upright(); it.person(SMITH, SMITHY, 13, 24, 'down'); it.person(WEST, SMITHY, 17, 24, 'down'); it.noise('door'); it.step(6);
    expect(it.doubt()).toBeUndefined(); expect(it.heard()).toBeUndefined(); expect(it.said()).toEqual([]);
  });
  it('turns its heads for a loud noise, without a word', () => {
    const it = upright(); it.person(SMITH, SMITHY, 13, 24, 'down'); it.noise('shout'); it.step(2);
    expect(it.doubt()).toMatchObject({ x: tiles(15.5), y: tiles(24.5) }); expect(it.db.world_npc.held.get(String(SMITH))).toMatchObject({ facing: 'right' }); expect(it.said()).toEqual([]);
    it.step(seconds(rule.turnSeconds) + 10); expect(it.doubt()).toBeUndefined(); quiet(it);
  });
  it('sends one guard to look, who goes back to the round, and nobody again for the next minute', () => {
    const it = upright(); it.person(SMITH, SMITHY, 13, 24, 'down'); it.person(WEST, SMITHY, 20, 27, 'down'); it.person(EAST, SMITHY, 19, 27, 'down'); it.noise('shout', SMITHY, 13, 26); it.step(2);
    expect(it.heard()).toMatchObject({ stage: 'come' }); expect(it.heard(EAST)).toBeUndefined();
    let count = 0; while (it.heard()?.['stage'] === 'come' && count < 400) { it.step(); count += 1; }
    expect(it.heard()).toMatchObject({ stage: 'look' }); expect(Math.hypot(Number(it.guard(WEST)['x']) - tiles(13.5), Number(it.guard(WEST)['y']) - tiles(26.5))).toBeLessThan(tiles(1.6)); expect(count).toBeLessThan(seconds(rule.walkSeconds));
    const faces = new Set<unknown>(); for (let n = 0; n < seconds(rule.lookSeconds) - 5; n += 1) { it.step(); faces.add(it.guard(WEST)['facing']); }
    expect(faces.size).toBe(4); expect(it.heard()).toMatchObject({ stage: 'look' });
    it.step(10); expect(it.heard()).toMatchObject({ stage: 'quiet' }); it.noise('shout'); it.step(20); expect(it.heard()).toMatchObject({ stage: 'quiet' });
    it.step(seconds(rule.againSeconds)); expect(it.heard()).toBeUndefined(); it.noise('shout'); it.step(2); expect(it.heard()).toMatchObject({ stage: 'come' }); quiet(it);
  });
  it('sends the guard who hears a pebble, turns heads for the second and looks for the hand after the third', () => {
    const with_ = (turn: 1 | 2 | 3, x = 17, y = 26) => { const it = upright(); it.person(WEST, SMITHY, x, y, 'right'); it.person(SMITH, SMITHY, 13, 28, 'down'); it.pebble(turn); it.step(2); return it; };
    const first = with_(1); expect(first.heard()).toMatchObject({ stage: 'come', x: tiles(13.5), y: tiles(26.5) }); expect(first.doubt()).toBeDefined(); expect(first.said()).toEqual([]); quiet(first);
    const second = with_(2); expect(second.heard()).toMatchObject({ stage: 'turn' }); expect(second.guard(WEST)).toMatchObject({ facing: 'left', moving: false }); quiet(second);
    const third = with_(3); expect(third.heard()).toMatchObject({ stage: 'turn', y: tiles(16.5) }); expect(third.guard(WEST)).toMatchObject({ facing: 'up' }); quiet(third);
    // It is too small a thing to fetch a guard for who has not heard it.
    expect(with_(1, 30, 26).heard()).toBeUndefined();
    // Nor does it tell on somebody who should not be there.
    const inside = upright(MIDNIGHT); inside.person(WEST, SMITHY, 17, 26, 'right'); inside.pebble(2); inside.step(2); expect(inside.said()).toEqual([]);
  });
  it('sends nobody for a noise that nobody hears, nor while they look for somebody', () => {
    const alone = upright(); alone.person(WEST, STREET, 167, 396, 'down'); alone.noise('shout'); alone.step(2); expect(alone.heard()).toBeUndefined();
    const it = upright(); it.person(SMITH, SMITHY, 13, 24, 'down'); it.person(WEST, STREET, 167, 396, 'down');
    it.db.town_sought.held.set('other', { identity: 'other', stage: 'called', sinceTick: it.now(), dueTick: it.now() + 9_000n, spaceId: SMITHY, x: 0, y: 0, seenTick: it.now(), besideTick: 0n, guard: 0n });
    it.noise('shout'); it.step(2); expect(it.heard()).toBeUndefined(); it.db.town_sought.held.clear(); it.noise('shout', SMITHY, 14); it.step(2); expect(it.heard()).toMatchObject({ stage: 'come' });
  });
  it('lets a guard turn round for a small noise in the street by night, and never by day', () => {
    for (const [hour, id, stage] of [[MIDNIGHT, EAST, 'turn'], [NOON, WEST, undefined]] as const) {
      const it = upright(hour); it.stand({ spaceId: STREET, x: tiles(187.5), y: tiles(427.5) }); it.person(id, STREET, 184, 427, 'left'); it.noise('door', STREET, 187, 427); it.step(3);
      expect(it.heard(id)?.['stage']).toBe(stage); if (stage !== undefined) expect(it.guard(id)).toMatchObject({ facing: 'right', moving: false });
      it.step(seconds(rule.turnSeconds)); expect(it.heard(id)).toBeUndefined();
    }
  });
  it('wakes a sleeper close by for a loud noise only, who then sees like anybody else and lies down again', () => {
    const asleep = (x: number, y: number, kind: NoiseKind, who = SMITH) => { const it = upright(MIDNIGHT); it.person(who, SMITHY, x, y, 'down'); const npc = it.db.world_npc.held.get(String(who))!; npc['wanderDirection'] = 'sleep'; it.noise(kind); it.step(2); return { it, act: () => it.db.world_npc.held.get(String(who))!['wanderDirection'] }; };
    expect(asleep(12, 24, 'door').act()).toBe('sleep'); expect(asleep(15, 33, 'shout').act()).toBe('sleep');
    const { it, act } = asleep(15, 30, 'shout'); expect(act()).toBe('watching'); expect(it.owns()).toContain(SMITH); expect(it.hears('wonder')).toBe(true);
    it.stand({ spaceId: STREET, x: tiles(187.5), y: tiles(427.5) }); it.step(seconds(rule.wakeSeconds) + 60); expect(act()).toBe('sleep'); expect(it.owns()).not.toContain(SMITH);
    const seen = asleep(15, 27, 'shout'); seen.it.step(30); expect(seen.it.inside()).toMatchObject({ seenBy: SMITH, asked: 1 });
    // Nobody lies down again in the middle of asking somebody to leave.
    seen.it.step(seconds(rule.wakeSeconds)); expect(seen.act()).toBe('watching');
  });
  it('lets a child sleep', () => {
    const id = BigInt([...childrenOf(registry).keys()][0]!), it = upright(MIDNIGHT); it.person(id, SMITHY, 14, 24, 'down'); it.db.world_npc.held.get(String(id))!['wanderDirection'] = 'sleep'; it.noise('shout'); it.step(3);
    expect(it.db.world_npc.held.get(String(id))!['wanderDirection']).toBe('sleep');
  });
});

describe('a thread in the door frame', () => {
  /** The lodger's room of the smithy, and a thread where its passage begins. The room lies above it. */
  const ROOM = 'private_area:ember_and_iron_guest', X = 23, OUTSIDE = 17.5, INSIDE = 13.5, seconds = (count: number) => count * 20;
  const strung: ContentRegistry = { ...bootstrap, privateAreas: new Map([...bootstrap.privateAreas].map(([id, area]) => [id, id === ROOM ? parsePrivateAreaDefinition({ ...area, thread: [364, 260, 388, 260] }) : area])) };
  const before = (more: Partial<AreaGuest> = {}) => { const it = town({ registry: strung }); it.welcome(more); it.person(WEST, STREET, 187, 427, 'down'); it.stand({ x: tiles(X + .5), y: tiles(OUTSIDE), low: false }); it.step(10); return it; };
  const goIn = (it: ReturnType<typeof town>, low: boolean) => { it.stand({ y: tiles(INSIDE), low }); it.step(6); return it; };
  const row = (it: ReturnType<typeof town>) => it.db.door_thread.held.get('me'), shown = (it: ReturnType<typeof town>) => ownPrivateAreasRows(it.ctx)[0]?.thread;
  it('calls the nearer guard through the castle doors, with no cost for somebody already gone', () => {
    const room = registry.spaces.get('space:castle_back_rooms')!.spaceId;
    const it = town({ calendarTick: authorityTickAtDayProgress(0n, .55) });
    it.person(EAST, STREET, 208, 404, 'right'); it.person(WEST, STREET, 147, 356, 'down');
    const at = (x: number) => it.stand({ spaceId: room, x: tiles(x / 16), y: tiles(160 / 16), low: false });
    at(160); it.step(5); at(124); it.step(5);
    expect(it.heard(WEST)).toMatchObject({ stage: 'come', spaceId: room, x: tiles(149 / 16), y: tiles(160 / 16) });
    expect(it.heard(EAST)).toBeUndefined();
    it.stand({ ...site(STREET, 200, 404) });
    expect(until(it, () => it.heard(WEST)?.['stage'] === 'look', 2_400)).toBe(true);
    expect(it.guard(WEST)['spaceId']).toBe(room);
    expect(until(it, () => it.heard(WEST) === undefined && it.guard(WEST)['spaceId'] === STREET, 2_400)).toBe(true);
    expect(it.deeds()).toEqual([]); expect(it.sought()).toBeUndefined();
  });
  it('calls the nearest guard on duty to look, and says nothing to anybody', () => {
    const it = goIn(before(), false);
    expect(it.heard()).toMatchObject({ stage: 'come', spaceId: SMITHY, x: tiles(376 / 16), y: tiles(260 / 16) });
    expect(it.said()).toEqual([]); expect(it.sought()).toBeUndefined(); expect(it.deeds()).toEqual([]); expect(shown(it)).toBe('');
  });
  it('is found by whoever stands low and still beside it for a moment, and by nobody else', () => {
    const it = before(); it.step(seconds(4)); expect(row(it)?.['seen'], 'upright').toBe(false);
    it.stand({ low: true, moving: true }); it.step(seconds(4)); expect(row(it)?.['seen'], 'on the move').toBe(false);
    it.stand({ moving: false }); it.step(seconds(1)); expect(row(it)?.['seen'], 'too short').toBe(false); expect(shown(it)).toBe('');
    it.step(seconds(2)); expect(row(it)?.['seen']).toBe(true); expect(shown(it)).toBe(ROOM);
    const far = before(); far.stand({ y: tiles(20.5), low: true }); far.step(seconds(4)); expect(row(far)?.['seen'] ?? false, 'from afar').toBe(false);
  });
  it('lets whoever has found it over it low, and not upright', () => {
    const found = () => { const it = before(); it.stand({ low: true }); it.step(seconds(3)); return it; };
    const quiet = goIn(found(), true); expect(quiet.heard()).toBeUndefined(); expect(quiet.inside()).toMatchObject({ stage: 'unseen' });
    quiet.step(seconds(20)); expect(quiet.heard(), 'once inside it is behind them').toBeUndefined();
    expect(goIn(found(), false).heard()).toMatchObject({ stage: 'come' });
    // Low alone is not enough: one has to have seen it.
    const blind = before(); blind.stand({ low: true }); expect(goIn(blind, true).heard()).toMatchObject({ stage: 'come' });
  });
  it('rings on the way out too, unless the one who found it stays low', () => {
    for (const low of [true, false]) {
      const it = before(); it.stand({ low: true }); it.step(seconds(3)); goIn(it, true);
      expect(it.heard()).toBeUndefined();
      it.stand({ y: tiles(OUTSIDE), low }); it.step(6);
      expect(it.heard()?.['stage']).toBe(low ? undefined : 'come');
    }
  });
  it('keeps two visitors at the same door separate', () => {
    const it = before(), identity = { toString: () => 'other', toHexString: () => 'other', isEqual: (id: unknown) => String(id) === 'other' };
    const other = { ...it.db.player_position.held.get('me'), identity };
    it.db.player_position.insert(other);
    it.stand({ low: true }); it.step(seconds(3));
    expect(shown(it)).toBe(ROOM);
    expect(ownPrivateAreasRows({ db: it.db, sender: identity } as never)[0]?.thread).toBe('');
    it.db.player_position.insert({ ...other, low: true, y: tiles(INSIDE) }); it.step(6);
    expect(it.heard()).toMatchObject({ stage: 'come' });
  });
  it('ignores the archivist and guards and steps past the ends of the thread', () => {
    const it = before();
    for (const y of [OUTSIDE, INSIDE, OUTSIDE]) {
      for (const id of [idOf('npc:willow_archivist'), EAST, WEST]) it.person(id, SMITHY, X, y - .5, 'down');
      it.stand({ x: tiles(X + 3), y: tiles(y) }); it.step(6);
      expect(it.heard(WEST)).toBeUndefined(); expect(it.heard(EAST)).toBeUndefined();
    }
  });
  it('is nothing to whoever may go in, to somebody new, and to whoever wakes up inside', () => {
    expect(goIn(before({ business: new Set([SMITH]) }), false).heard()).toBeUndefined();
    expect(goIn(before({ newcomer: true }), false).heard()).toBeUndefined();
    const back = town({ registry: strung }); back.person(WEST, STREET, 187, 427, 'down'); back.stand({ x: tiles(X + .5), y: tiles(INSIDE), low: false }); comesBackInside(back.ctx, strung, back.ctx['sender']); back.step(10); expect(back.heard()).toBeUndefined();
  });
  it('is forgotten with the house, and calls nobody while a guard is on the way or they look for somebody', () => {
    const it = before(); it.stand({ low: true }); it.step(seconds(3)); it.stand({ spaceId: STREET, x: tiles(300), y: tiles(300) }); it.step(6); expect(row(it)).toBeUndefined();
    const busy = before(); busy.db.town_sought.held.set('other', { identity: 'other', stage: 'called', sinceTick: busy.now(), dueTick: busy.now() + 9_000n, spaceId: SMITHY, x: 0, y: 0, seenTick: busy.now(), besideTick: 0n, guard: 0n }); expect(goIn(busy, false).heard()).toBeUndefined();
    const twice = goIn(before(), false), first = twice.heard()!['dueTick']; twice.stand({ y: tiles(OUTSIDE) }); twice.step(10); goIn(twice, false); expect(twice.heard()!['dueTick']).toBe(first);
  });
});

describe('local standing', () => {
  it('imports work just once and gives only the caller their words, even without a law record', () => {
    const game = town(), ctx = game.ctx, sender = ctx['sender'];
    Object.assign(game.db.inn_supply.town, { find: () => ({ snapshot: JSON.stringify({ reputation: { me: 9, other: 90 } }) }) });
    rememberLocal(ctx, registry, sender);
    expect(ownStandingRows(ctx, registry)[0]).toEqual({ holder: 'willowharbour', word: 'Friend', last: '' });
    expect(townDearer(ctx, registry, SMITH)).toBe(-25);
    expect(ownStandingRows({ db: game.db, sender: 'other' } as never, registry).every(row => row.word === 'Stranger')).toBe(true);
    game.knows('took_small', GOBLET);
    rememberLocal(ctx, registry, sender);
    expect(ownStandingRows(ctx, registry)[0]?.word).toBe('Known');
    expect(townDearer(ctx, registry, SMITH)).toBe(0);
  });
  it('ignores unseen deeds, counts one continuing trespass once, and recovers without a second witness', () => {
    const game = town(), ctx = game.ctx, sender = ctx['sender'];
    knowCrime(ctx, game.services, sender, 'struck_guard', 0n);
    expect(game.db.local_standing.held.size).toBe(0);
    game.knows('would_not_leave', 'private_area:castle_house');
    game.knows('would_not_leave', 'private_area:castle_house');
    const words = () => ownStandingRows(ctx, registry).map(row => row.word);
    expect(words()).toEqual(['Unwelcome', 'Unwelcome', 'Stranger']);
    game.leaveGame(true, 86400);
    rememberLocal(ctx, registry, sender);
    expect(words()).toEqual(['Stranger', 'Unwelcome', 'Stranger']);
    game.leaveGame(true, 2 * 86400);
    rememberLocal(ctx, registry, sender);
    expect(words()).toEqual(['Stranger', 'Stranger', 'Stranger']);
  });
});
describe('away from the town watch', () => {
  const place = (it: ReturnType<typeof town>) => it.db.player_position.held.get('me')!['spaceId'];
  const farmhouse = bootstrap.spaces.get('space:bob_farmhouse')!.spaceId, bob = BigInt(bootstrap.npcs.get('npc:farmer_bob')!.runtimeId);
  const observatory = bootstrap.spaces.get('space:mage_tower_observatory')!.spaceId, wizard = BigInt(bootstrap.npcs.get('npc:tower_observatory')!.runtimeId);
  it('leaves the kitchen free and lets Bob see a visitor out of his bedroom after two requests', () => {
    const it = town({ calendarTick: MIDNIGHT });
    it.person(bob, farmhouse, 4, 7, 'down');
    it.stand({ spaceId: farmhouse, x: tiles(10.5), y: tiles(8.5), low: false });
    it.step(60); expect(it.inside()).toBeUndefined();
    it.stand({ x: tiles(4.5) }); it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1, seenBy: bob });
    expect(until(it, () => it.inside()?.['asked'] === 2)).toBe(true);
    expect(until(it, () => place(it) === STREET)).toBe(true);
    expect(it.name()).toMatchObject({ ledBy: bob, warnedUntil: 0n, dearerUntil: 0n });
    expect(it.deeds()).toEqual([]); expect(it.sought()).toBeUndefined();
  });
  it('leaves a quiet visitor behind the owner alone and keeps the watcher private', () => {
    const it = town();
    it.person(bob, farmhouse, 4, 7, 'up');
    it.stand({ spaceId: farmhouse, x: tiles(4.5), y: tiles(8.5), low: true });
    it.step(700);
    expect(ownPrivateAreasRows(it.ctx)[0]).toMatchObject({ stage: 'unseen', seenBy: 0n });
    expect(it.said()).toEqual([]);
    expect(it.pursuit(bob)).toBeUndefined();
    expect(place(it)).toBe(farmhouse);
  });
  it('remembers the first warning while a visitor hides in the same bedroom', () => {
    const it = town();
    it.person(bob, farmhouse, 4, 7, 'down');
    it.stand({ spaceId: farmhouse, x: tiles(4.5), y: tiles(8.5), low: false });
    it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1, seenBy: bob });
    it.person(bob, farmhouse, 4, 7, 'up');
    it.stand({ low: true });
    expect(until(it, () => it.inside()?.['stage'] === 'unseen')).toBe(true);
    expect(it.inside()).toMatchObject({ asked: 1 });
    expect(ownPrivateAreasRows(it.ctx)[0]).toMatchObject({ seenBy: 0n });
    it.person(bob, farmhouse, 4, 7, 'down');
    it.stand({ low: false }); it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 2, seenBy: bob });
    expect(it.pursuit(bob)).toBeUndefined();
  });
  it('does not carry a warning from one household into the next', () => {
    const it = town();
    it.person(bob, farmhouse, 4, 7, 'down');
    it.stand({ spaceId: farmhouse, x: tiles(4.5), y: tiles(8.5), low: false });
    it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 });
    it.stand({ spaceId: STREET }); it.step(10);
    it.person(wizard, observatory, 13, 14, 'down');
    it.stand({ spaceId: observatory, x: tiles(13.5), y: tiles(15.5) }); it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1, seenBy: wizard });
    expect(it.said()).toContain('Ahem. The observatory is private.');
  });
  it('requires a fresh sighting when the way out becomes safe', () => {
    const it = town(); it.mount(true);
    it.person(wizard, observatory, 13, 14, 'down');
    it.stand({ spaceId: observatory, x: tiles(13.5), y: tiles(15.5), low: false });
    it.step(700);
    expect(it.pursuit(wizard)).toBeUndefined();
    expect(place(it)).toBe(observatory);
    it.shut(13, 16);
    it.stand({ low: true, y: tiles(18.5) }); it.mount(false); it.step(100);
    expect(place(it)).toBe(observatory);
    it.person(wizard, observatory, 13, 14, 'down');
    it.stand({ low: false, y: tiles(15.5) });
    expect(until(it, () => place(it) === STREET)).toBe(true);
    expect(it.deeds()).toEqual([]); expect(it.sought()).toBeUndefined();
  });
  it('checks offers from the landing and never at a distant home', () => {
    const it = town(), offers = vi.fn(() => true);
    Object.assign(it.services.areas, { offers });
    it.stand({ spaceId: farmhouse, x: tiles(10.5), y: tiles(8.5) });
    it.step(200); expect(offers).not.toHaveBeenCalled();
    it.stand({ spaceId: bootstrap.spaces.get('space:mage_tower_second')!.spaceId });
    it.step(100);
    expect(ownPrivateAreasRows(it.ctx)[0]?.welcome).toContain('private_area:tower_observatory');
  });
  it('lets the wizard cough once, then takes a lingering visitor outside', () => {
    const it = town(); it.person(wizard, observatory, 13, 14, 'down');
    it.stand({ spaceId: observatory, x: tiles(13.5), y: tiles(15.5), low: false }); it.step(60);
    expect(it.inside()).toMatchObject({ stage: 'asked', asked: 1 });
    expect(until(it, () => place(it) === STREET)).toBe(true);
    expect(it.name()).toMatchObject({ ledBy: wizard }); expect(it.deeds()).toEqual([]);
  });
  it.each(['rank', 'quest', 'newcomer'])('keeps the observatory open by %s', reason => {
    const it = town(); it.person(wizard, observatory, 13, 14, 'down');
    it.welcome({ newcomer: reason === 'newcomer', business: new Set(reason === 'quest' ? [wizard] : []),
      facts: () => ({ guildMembership: () => 'member', guildRankAtLeast: () => reason === 'rank', statistic: () => 0n, itemCount: () => 0 }) as never });
    it.stand({ spaceId: observatory, x: tiles(13.5), y: tiles(15.5), low: false }); it.step(80); expect(it.inside()).toBeUndefined();
  });
  it('welcomes somebody sent for an offer before they have a running quest', () => {
    const it = town(); it.person(wizard, observatory, 13, 14, 'down');
    const offers = vi.fn(() => true);
    Object.assign(it.services.areas, { offers });
    it.stand({ spaceId: observatory, x: tiles(13.5), y: tiles(15.5), low: false }); it.step(80);
    expect(offers).toHaveBeenCalled(); expect(it.inside()).toBeUndefined();
    offers.mockReturnValue(false); it.welcome({ business: new Set([wizard]) }); it.step(200);
    expect(it.inside()).toBeUndefined();
    it.welcome({ business: new Set() }); it.step(500);
    expect(it.said()).toEqual([]); expect(place(it)).toBe(observatory);
    expect(ownPrivateAreasRows(it.ctx)[0]).toMatchObject({ area: '', stage: '', welcome: expect.arrayContaining(['private_area:tower_observatory']) });
    expect(until(it, () => it.inside()?.['asked'] === 1)).toBe(true);
  });
  it('does not interrupt a conversation to send a visitor out', () => {
    const it = town(); it.person(wizard, observatory, 13, 14, 'down');
    it.db.active_dialogue.held.set('me', { npcId: wizard });
    it.stand({ spaceId: observatory, x: tiles(13.5), y: tiles(15.5), low: false }); it.step(600);
    expect(place(it)).toBe(observatory); expect(it.inside()).toBeUndefined();
  });
});

describe('The marked shelf', () => {
  const beside = () => {
    const game = town(), { db, ctx } = game;
    game.stand({ spaceId: 65514, x: tiles(18.875), y: tiles(8.5), low: true });
    db.player_stats.held.set('me', { identity: ctx['sender'], healthCenti: 100 });
    db.connection_presence_v2.held.set('one', { identity: ctx['sender'], connectionId: 'one' });
    db.connection_notice.held.set('one', { connectionId: 'one' });
    game.bag.push('tension_iron', 'hook_pick');
    return game;
  };
  it('needs a learned spell and two unbroken seconds low beside the wood, then opens on a page', () => {
    const game = beside(), { ctx, services, db, step, hand, stand } = game;
    db.character_spell.held.set('spark', { identity: ctx['sender'], learned: false });
    step(41);
    expect(hand()).toBeUndefined();
    expect(() => beginLock(ctx, services, 'covered_shelf')).toThrow('town_no_lock');
    db.character_spell.held.set('spark', { identity: ctx['sender'], learned: true });
    step(40);
    expect(hand()?.['stage']).toBe('studying');
    stand({ moving: true }); step(); expect(hand()).toBeUndefined();
    stand({ moving: false }); step(41); expect(hand()?.['stage']).toBe('covered');
    stand({ low: false }); step(); expect(hand()).toBeUndefined();
    stand({ low: true }); step(41);
    beginLock(ctx, services, 'tower_shelf');
    easeLock(ctx, services);
    expect(until(game, () => hand()?.['stage'] === 'reading')).toBe(true);
    expect(game.deeds()).toEqual([]); expect(db.town_taken.held.size).toBe(0);
    letGoOfGood(ctx); expect(hand()).toBeUndefined();
  });
  it('lights for two seconds, calls the wizard, then waits for safe passage even if the player dismisses the words', () => {
    const game = beside(), { ctx, services, db, step, hand } = game;
    db.active_dialogue.held.set('me', { identity: ctx['sender'] });
    beginLock(ctx, services, 'tower_shelf'); easeLock(ctx, services);
    step(Number(hand()?.['dueTick']) - Number(game.now()));
    expect(db.active_dialogue.held.size).toBe(0);
    step(39); expect(hand()?.['stage']).toBe('marked');
    step(); expect(hand()?.['stage']).toBe('appearing');
    step(12); expect(hand()?.['stage']).toBe('speaking');
    letGoOfGood(ctx); game.mount(true); step();
    expect(hand()?.['stage']).toBe('waiting'); expect(game.name()?.['ledBy']).toBeUndefined();
    game.mount(false); step(20);
    expect(hand()).toBeUndefined(); expect(game.name()?.['ledBy']).toBe(BigInt(registry.npcs.get('npc:tower_library')!.runtimeId));
    expect(db.player_position.held.get('me')?.['spaceId']).toBe(0);
    expect(game.deeds()).toEqual([]); expect(db.world_npc.held.size).toBe(0);
  });
  it('waits the full six seconds in silence and takes the player to the step', () => {
    const { ctx, services, db, step, hand } = beside();
    openLock(ctx, services, law, ctx['sender'], 'tower_shelf'); step(52 + 119);
    expect(hand()?.['stage']).toBe('speaking'); step();
    expect(hand()).toBeUndefined(); expect(db.player_position.held.get('me')?.['spaceId']).toBe(0);
  });
  it('lets a newcomer read without a visit', () => {
    const game = beside();
    game.welcome({ newcomer: true });
    openLock(game.ctx, game.services, law, game.ctx['sender'], 'tower_shelf');
    expect(game.hand()?.['stage']).toBe('reading');
  });
  it.each(['disconnect', 'death', 'door', 'stairs'])('ends the visit on %s', why => {
    const { ctx, services, db, stand, step, hand } = beside();
    openLock(ctx, services, law, ctx['sender'], 'tower_shelf'); step(45);
    expect(hand()?.['stage']).toBe('appearing');
    db.character_spell.held.set('spark', { identity: ctx['sender'], learned: true });
    if (why === 'disconnect') { db.connection_notice.held.clear(); leaveShelf(ctx, ctx['sender']); }
    if (why === 'death') db.player_stats.held.set('me', { healthCenti: 0 });
    if (why === 'door') stand({ x: tiles(15), y: tiles(11) });
    if (why === 'stairs') stand({ spaceId: 0 });
    step(200); expect(hand()).toBeUndefined(); expect(db.town_name.held.size).toBe(0);
  });
  it('keeps simultaneous visits separate and never moves a resident', () => {
    const { ctx, services, db, step, hand } = beside();
    const other = { toString: () => 'two', toHexString: () => 'two', isEqual: (value: unknown) => String(value) === 'two' } as unknown as never;
    db.player_position.held.set('two', { ...db.player_position.held.get('me'), identity: other });
    db.player_stats.held.set('two', { identity: other, healthCenti: 100 });
    for (const player of [ctx['sender'], other]) openLock(ctx, services, law, player, 'tower_shelf');
    step(52);
    expect(hand()?.['stage']).toBe('speaking'); expect(db.town_hand.held.get('two')?.['stage']).toBe('speaking');
    leaveShelf(ctx, other); expect(hand()?.['stage']).toBe('speaking'); expect(db.town_hand.held.size).toBe(1);
    expect(db.world_npc.held.size).toBe(0);
  });
});
