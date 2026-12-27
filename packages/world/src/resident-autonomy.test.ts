import { expect, it } from 'vitest';
import {
  bootstrapContentRegistry,
  hearthInteriorCollision,
  AUTHORITY_TICKS_PER_DAY as day,
} from '@orchard/sim';
import { derivePersonality } from '../../sim/src/living/social.js';
import { chooseTrip, residentPersonality, type SocialEncounterEvent } from './resident-autonomy.js';
import { newRoutine, residentCue, residentRoster, residentStep, type ResidentHooks } from './residents.js';
import { present } from './resident-route.js';

const registry = bootstrapContentRegistry();
const roster = residentRoster(registry);
const mara = roster.find((p) => p.role === 'innkeeper')!;
const nell = roster.find((p) => p.role === 'cook')!;
const map = hearthInteriorCollision(registry, mara.post.spaceId)!;

function run(hooks: ResidentHooks = {}, plan = mara, start = plan.post) {
  let state = newRoutine(plan.id);
  let actor = { ...start, id: plan.id, health: 100, moving: false, facing: 'down', wanderDirection: 'idle' };
  let tick = 0;
  let onBreak = false;
  function step(paused = false, time = onBreak ? plan.pause : plan.start + tick, blocked = false) {
    const next = residentStep(
      plan,
      actor,
      state,
      time,
      ++tick,
      paused,
      () => null,
      () => (blocked ? null : map),
      () => true,
      1,
      hooks,
    );
    actor = { ...actor, ...next };
  }
  function until(done: () => boolean) {
    for (let i = 0; i < 900 && !done(); i++) step();
    expect(done(), JSON.stringify(residentCue(state))).toBe(true);
  }
  return {
    step,
    until,
    takeBreak(value = true) { onBreak = value; },
    get state() {
      return state;
    },
    get actor() {
      return actor;
    },
    resume() {
      state = JSON.parse(JSON.stringify(state));
    },
  };
}

it('walks to eat, wash, visit and rest, then returns to work and sleeps in the assigned bed', () => {
  const attendance: boolean[] = [];
  let stock = 1;
  const r = run({
    staffing: (e) => attendance.push(e.attending),
    canBuy: () => stock > 0,
    consume: (request) => {
      expect(present(r.actor, request.destination)).toBe(true);
      expect(request.activity).toBe('meal');
      return stock-- ? { consumed: true, receipt: 'meal-1' } : { consumed: false, reason: 'Empty pantry' };
    },
    companion: () => ({ ...nell.post, id: nell.id }),
  });
  delete r.state.autonomy;
  r.step();
  expect(attendance).toEqual([true]);
  const traits = r.state.autonomy!.traits;
  for (const [need, action] of [
    ['satiety', 'meal'],
    ['hygiene', 'wash'],
    ['belonging', 'visit'],
    ['comfort', 'rest'],
  ] as const) {
    if (action === 'visit') r.takeBreak();
    r.state.person.levels[need] = 100;
    r.step();
    expect(r.state.autonomy!.trip?.offer.activity).toBe(action);
    expect(r.state.person.current).toBeNull();
    expect(attendance.at(-1)).toBe(false);
    r.resume();
    r.until(() => r.state.person.current?.offer.activity === action);
    expect(r.state.person.levels[need]).toBeLessThanOrEqual(100);
    if (action === 'meal') {
      r.until(() => r.state.person.current?.endTick === r.state.person.tick + 1);
      r.step(true);
      expect(stock).toBe(1);
      expect(r.state.person.current).toBeNull();
      r.step();
      r.resume();
    }
    r.until(() => r.state.autonomy!.memories.some((m) => m.cause === action));
    expect(r.state.person.levels[need]).toBeGreaterThan(100);
    if (action === 'visit') r.takeBreak(false);
    r.until(() => r.actor.wanderDirection === 'working');
  }
  expect(stock).toBe(0);
  expect(r.state.autonomy!.traits).toEqual(traits);
  expect(r.state.autonomy!.relationships).toMatchObject([{ id: String(nell.id), trust: 2 }]);
  expect(r.state.autonomy!.desires.find((g) => g.horizon === 'wish')?.status).toBe('fulfilled');
  for (let i = 0; i < 500; i++) r.step(false, day - 500 + i);
  expect(r.state.bed).toBe(mara.home!.id);
  expect(r.actor.wanderDirection).toBe('sleep');
});

it('never restores hydration for a missing receipt, refused sale or inaccessible destination', () => {
  for (const consume of [undefined, () => ({ consumed: false as const, reason: 'Cannot afford water' })]) {
    const r = run(consume ? { consume } : {});
    r.state.person.levels.hydration = 100;
    r.until(() => r.state.autonomy!.memories.some((m) => m.valence < 0));
    expect(r.state.person.levels.hydration).toBeLessThanOrEqual(100);
    expect(r.state.person.urgent).toContain('hydration');
    if (consume) expect(r.actor.wanderDirection).not.toBe('working');
  }
  const r = run({
    consume: () => {
      throw Error('No attendance');
    },
  });
  r.state.person.levels.hydration = 100;
  r.step(false, mara.start, true);
  expect(residentCue(r.state).line).toContain('Cannot reach');
  expect(r.state.person.current).toBeNull();
});

it('hands over only when a replacement physically reaches the post and releases on dialogue', () => {
  const log: string[] = [];
  const hooks: ResidentHooks = { staffing: (e) => log.push(e.npcId + '/' + e.attending) };
  const first = run(hooks);
  const roster = residentRoster(registry, { worker: nell.id, forNpc: mara.id });
  const relief = run(
    hooks,
    roster.find((p) => p.id === nell.id)!,
    nell.post,
  );
  first.step();
  first.state.person.levels.energy = 100;
  first.step();
  relief.step();
  expect(log).toEqual([mara.id + '/true', mara.id + '/false']);
  relief.until(() => relief.actor.wanderDirection === 'working');
  expect(present(relief.actor, mara.post)).toBe(true);
  relief.step(true);
  expect(log.slice(-2)).toEqual([nell.id + '/true', nell.id + '/false']);
});

it('abandons a visit if the other resident leaves and expires stale wishes', () => {
  let here = true;
  const r = run({ companion: () => (here ? { ...nell.post, id: nell.id } : undefined) });
  r.state.person.levels.belonging = 100;
  r.step();
  expect(r.actor.wanderDirection).toBe('working');
  r.takeBreak();
  r.until(() => r.state.person.current?.offer.activity === 'visit');
  here = false;
  r.state.autonomy!.desires[0]!.expiresTick = r.state.person.tick + 1;
  r.step();
  expect(r.state.autonomy!.relationships).toEqual([]);
  expect(r.state.autonomy!.desires[0]!.status).toBe('expired');
  expect(r.state.person.levels.belonging).toBeLessThanOrEqual(100);
});

it('weighs shelter against an outdoor shift and never warms a resident in transit', () => {
  const fern = roster.find((p) => p.role === 'resident_gardener')!;
  for (const raining of [false, true]) {
    const state = newRoutine(fern.id);
    state.person.levels.warmth = 300;
    const npc = {
      ...fern.post,
      id: fern.id,
      moving: false,
      health: 100,
      wanderDirection: 'working',
      facing: 'down',
    };
    const island = {
      width: 512,
      height: 512,
      blocked: new Uint8Array(512 * 512),
      elevations: new Int16Array(512 * 512),
    };
    residentStep(
      fern,
      npc,
      state,
      fern.start,
      1,
      false,
      (id) => {
        const { enter, exit, position } = fern.home!;
        const entering = Number(enter.runtimeId) === id;
        return {
          ...(entering ? enter : exit),
          fromSpace: entering ? 0 : position.spaceId,
          toSpace: entering ? position.spaceId : 0,
        };
      },
      (space) => (space === 0 ? island : hearthInteriorCollision(registry, space)),
      () => true,
      1,
      { raining },
    );
    expect(state.autonomy!.trip?.offer.activity).toBe(raining ? 'shelter' : 'service');
    expect(state.person.levels.warmth).toBe(300);
    if (raining) expect(residentCue(state).line).toContain('rain');
  }
});

it('revalidates a saved meal site on the debit boundary', () => {
  const plan = { ...mara, sites: { ...mara.sites! } };
  const r = run(
    {
      consume: () => {
        throw Error('Table was removed');
      },
    },
    plan,
  );
  r.state.person.levels.satiety = 100;
  r.until(() => r.state.person.current?.endTick === r.state.person.tick + 1);
  r.resume();
  plan.sites.meal = [];
  r.step();
  expect(r.state.person.levels.satiety).toBeLessThanOrEqual(100);
  expect(r.state.autonomy!.memories.at(-1)?.cause).toBe('Destination blocked');
});

it('loses health under sustained deprivation and recovers only while sleeping at the bed', () => {
  const r = run({}, mara, mara.home!.position);
  const levels = r.state.person.levels;
  Object.assign(levels, { health: 600, hydration: 0, warmth: 0 });
  for (let i = 0; i < 25; i++) r.step(true);
  expect(r.state.person.levels.health).toBe(598);
  Object.assign(r.state.person.levels, { hydration: 800, warmth: 800 });
  for (let i = 0; i < 25; i++) r.step(false, day - 100);
  expect(r.actor.wanderDirection).toBe('sleep');
  expect(r.state.person.levels.health).toBe(599);
  for (let i = 0; i < 25; i++) r.step(false, day - 100, true);
  expect(r.state.person.levels.health).toBe(599);
});

it('resumes work during care shortages and retries when the household can buy treatment', () => {
  let available = false;
  const r = run({ canCare: () => available, care: () => false });
  r.state.person.levels.health = 90;
  r.step();
  expect(r.state.person.urgent).toContain('health');
  expect(r.actor.wanderDirection).toBe('working');
  available = true;
  r.until(() => r.state.person.current?.offer.activity === 'care');
  r.until(() => r.state.autonomy!.memories.some((m) => m.cause === 'Care unavailable'));
  r.until(() => r.actor.wanderDirection === 'working');
  expect(r.state.person.levels.health).toBe(90);
});

it('samples the occupied room and protects the occupant from outdoor winter weather', () => {
  const rooms = new Set<number>();
  const w = run({
    raining: true,
    cold: true,
    climate: (actor) => {
      rooms.add(actor.spaceId);
      return { season: 'winter', temperatureC: 20, sheltered: true, cold: false, hot: false, raining: false };
    },
  });
  w.state.person.levels.warmth = 620;
  for (let i = 0; i < 100; i++) w.step();
  expect([...rooms]).toEqual([mara.post.spaceId]);
  expect(w.state.person.levels.warmth).toBeGreaterThan(620);
});

it('works when no companion is available and prioritizes a drink over visiting', () => {
  const alone = run();
  alone.state.person.levels.belonging = 0;
  alone.step();
  expect(alone.actor.wanderDirection).toBe('working');
  const thirsty = run({
    companion: () => ({ ...nell.post, id: nell.id }),
    consume: () => ({ consumed: true, receipt: 'paid' }),
  });
  Object.assign(thirsty.state.person.levels, { belonging: 0, hydration: 100 });
  thirsty.step();
  expect(thirsty.state.autonomy!.trip?.offer.activity).toBe('drink');
});

it('returns to work between missed visits without forgetting the need or resetting the wait on reload', () => {
  let here = true;
  const r = run({ companion: () => (here ? { ...nell.post, id: nell.id } : undefined) });
  r.state.person.levels.belonging = 100;
  r.step();
  expect(r.actor.wanderDirection).toBe('working');
  r.takeBreak();
  r.until(() => r.state.person.current?.offer.activity === 'visit');
  here = false;
  r.step();
  const missed = r.state.person.tick;
  r.takeBreak(false);
  here = true;
  r.until(() => r.actor.wanderDirection === 'working');
  r.resume();
  while (r.state.person.tick < missed + 1200) r.step();
  expect(r.actor.wanderDirection).toBe('working');
  expect(r.state.person.urgent).toContain('belonging');
  expect(r.state.autonomy!.relationships).toHaveLength(0);
  r.takeBreak();
  r.until(() => r.state.autonomy!.trip?.offer.activity === 'visit');
  r.until(() => r.state.autonomy!.relationships.length === 1);
});

it('makes demonstrably different break choices for distinct personalities and preserves save/reload determinism', () => {
  const sites = mara.sites!;
  const peer = { ...nell.post, id: nell.id, name: 'Nell' };
  const actor = { ...mara.home!.position, id: mara.id };

  const runProfile = (personality: ReturnType<typeof derivePersonality>) => {
    const state = newRoutine(mara.id);
    state.autonomy!.personality = personality;
    Object.assign(state.person.levels, {
      satiety: 800,
      hydration: 800,
      hygiene: 800,
      toilet: 800,
      energy: 800,
      belonging: 600,
      enjoyment: 600,
      comfort: 600,
    });
    const first = chooseTrip(
      state.person,
      state.autonomy!,
      'home',
      mara.post,
      sites,
      actor,
      { companion: () => peer },
      () => map,
    );
    const reloaded = JSON.parse(JSON.stringify(state)) as typeof state;
    const second = chooseTrip(
      reloaded.person,
      reloaded.autonomy!,
      'home',
      mara.post,
      sites,
      actor,
      { companion: () => peer },
      () => map,
    );
    expect(second).toEqual(first);
    return first?.offer.activity;
  };

  const gregarious = derivePersonality(Number(mara.id), {
    sociability: 90,
    warmth: 85,
    curiosity: 20,
    diligence: 45,
    frankness: 45,
    temperament: 'gregarious',
  });
  const inquisitive = derivePersonality(Number(mara.id), {
    sociability: 28,
    warmth: 50,
    curiosity: 92,
    diligence: 45,
    frankness: 45,
    temperament: 'inquisitive',
  });
  const reserved = derivePersonality(Number(mara.id), {
    sociability: 14,
    warmth: 32,
    curiosity: 18,
    diligence: 50,
    frankness: 38,
    temperament: 'reserved',
  });

  expect(runProfile(gregarious)).toBe('visit');
  expect(runProfile(inquisitive)).toBe('read');
  expect(runProfile(reserved)).toBe('rest');
});

it('prefers friends over rivals, respects peer privacy, caps peer candidates and evolves encounters', () => {
  const sites = mara.sites!;
  const actor = { ...mara.home!.position, id: mara.id };
  const rivalId = nell.id;
  const friendId = 9991n;
  const privateId = 9992n;

  const state = newRoutine(mara.id);
  state.autonomy!.personality = derivePersonality(Number(mara.id), {
    sociability: 85,
    warmth: 75,
    curiosity: 30,
    diligence: 50,
    frankness: 50,
    temperament: 'gregarious',
  });
  state.autonomy!.relationships = [
    { id: String(rivalId), familiarity: 40, trust: -45, affection: -55, obligation: 0, stance: 'rival' },
    { id: String(friendId), familiarity: 50, trust: 35, affection: 50, obligation: 5, stance: 'close_friend' },
  ];
  Object.assign(state.person.levels, {
    satiety: 800,
    hydration: 800,
    hygiene: 800,
    toilet: 800,
    energy: 800,
    belonging: 600,
    enjoyment: 600,
    comfort: 600,
  });

  // Private peer is ignored; friend wins over rival regardless of candidate order.
  const privatePeer = { ...nell.post, id: privateId, private: true, activity: 'toilet' };
  const rivalPeer = { ...nell.post, id: rivalId, name: 'Rival' };
  const friendPeer = { ...mara.post, id: friendId, name: 'Friend' };

  const picked = chooseTrip(
    state.person,
    state.autonomy!,
    'home',
    mara.post,
    sites,
    actor,
    { companions: () => [privatePeer, rivalPeer, friendPeer] },
    () => map,
  );
  expect(picked?.offer.activity).toBe('visit');
  expect(picked?.counterpart).toBe(String(friendId));
  expect(state.autonomy!.thought).toContain('Friend');

  // When only the rival is present on a non-urgent break, resident avoids them and picks quiet leisure.
  const avoided = chooseTrip(
    state.person,
    state.autonomy!,
    'home',
    mara.post,
    sites,
    actor,
    { companions: () => [privatePeer, rivalPeer] },
    () => map,
  );
  expect(avoided?.offer.activity).not.toBe('visit');
  expect(state.autonomy!.reason).toContain('keep my distance');

  // Job duty still wins over visiting a close friend when belonging is not urgent.
  const dutyTrip = chooseTrip(
    state.person,
    state.autonomy!,
    'duty',
    mara.post,
    sites,
    actor,
    { companions: () => [friendPeer] },
    () => map,
  );
  expect(dutyTrip?.offer.activity).toBe('service');

  // Completing an encounter with a rival during urgent belonging records friction and fires hook.
  const events: SocialEncounterEvent[] = [];
  const rivalRun = run({
    companion: () => ({ ...nell.post, id: nell.id }),
    onSocialEncounter: (e) => events.push(e),
  });
  rivalRun.state.autonomy!.relationships = [
    { id: String(nell.id), familiarity: 35, trust: -35, affection: -45, obligation: 0, stance: 'rival' },
  ];
  rivalRun.takeBreak();
  rivalRun.state.person.levels.belonging = 90;
  rivalRun.until(() => events.length === 1);
  expect(events[0]?.outcome).toBe('friction');
  expect(events[0]?.valence).toBeLessThan(0);
  expect(rivalRun.state.autonomy!.relationships[0]?.affection).toBeLessThan(-45);
  expect(residentPersonality(rivalRun.state.person.seed, rivalRun.state.autonomy)).toBeDefined();
});
