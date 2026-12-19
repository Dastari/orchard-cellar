import { expect, it } from 'vitest';
import { bootstrapContentRegistry, hearthInteriorCollision } from '@orchard/sim';
import { activateEconomy } from './economy.js';
import { openInn } from './inn-orders.js';
import { residentCare } from './resident-care.js';
import { residentRoster, newRoutine, residentStep } from './residents.js';

const registry = bootstrapContentRegistry();
const plan = residentRoster(registry).find((p) => p.role === 'innkeeper')!;
const bed = plan.home!.position;
const map = hearthInteriorCollision(registry, bed.spaceId)!;

function setup() {
  let state = openInn(registry);
  activateEconomy(state).households.push({ id: 'home', bronze: 100, spent: 0, earned: 100, meals: 0 });
  const actor = { ...bed, id: plan.id, health: 100, moving: false, facing: 'down', wanderDirection: 'idle' };
  const hooks = residentCare(
    registry,
    () => state,
    (next) => {
      state = next;
    },
    () => 'home',
    () => actor,
  );
  return {
    actor,
    hooks,
    get state() {
      return state;
    },
    resume() {
      state = JSON.parse(JSON.stringify(state));
    },
  };
}

it('walks home, restarts interrupted self-care and settles the completed treatment exactly once', () => {
  const r = setup();
  Object.assign(r.actor, plan.post);
  let routine = newRoutine(plan.id);
  routine.person.levels.health = 80;
  let tick = 0;
  function step(paused = false, blocked = false) {
    Object.assign(
      r.actor,
      residentStep(
        plan,
        r.actor,
        routine,
        plan.start,
        ++tick,
        paused,
        () => null,
        () => (blocked ? null : map),
        () => true,
        1,
        r.hooks,
      ),
    );
  }
  function beforeCompletion() {
    for (let i = 0; i < 900 && routine.person.current?.endTick !== routine.person.tick + 1; i++) step();
    expect(routine.person.current?.offer.activity).toBe('care');
    expect(r.actor).toMatchObject({ ...bed, moving: false });
  }
  beforeCompletion();
  step(true);
  expect(routine.person.current).toBeNull();
  beforeCompletion();
  step(false, true);
  expect(r.state.revision).toBe(0);
  expect(routine.person.levels.health).toBe(80);
  beforeCompletion();
  routine = JSON.parse(JSON.stringify(routine));
  step();
  expect(routine.person.levels.health).toBe(280);
  r.resume();
  expect(r.hooks.care!(plan.id, tick, bed)).toBe(false);
  expect(r.hooks.care!(plan.id, tick - 1, bed)).toBe(false);
  expect(r.state.revision).toBe(1);
  expect(r.state.economy!.households[0]).toMatchObject({ bronze: 96, spent: 4 });
  expect(r.state.economy!.merchant.accounts[0]!.bronze).toBe(4);
  expect(r.state.economy!.merchant.bins.slice(-2)).toMatchObject([
    { item: 'garlic', units: 15 },
    { item: 'parsley', units: 15 },
  ]);
});

it('refuses wrong locations, moving actors, blocked stock, poverty and depleted lots after reload', () => {
  const r = setup();
  const buy = (tick: number) => r.hooks.care!(plan.id, tick, bed);
  expect(r.hooks.care!(plan.id, 1, plan.post)).toBe(false);
  r.actor.moving = true;
  expect(buy(1)).toBe(false);
  r.actor.moving = false;
  expect(buy(1)).toBe(true);
  const household = r.state.economy!.households[0]!;
  household.bronze = 3;
  expect(buy(2)).toBe(false);
  household.bronze = 96;
  const bin = r.state.economy!.merchant.bins.at(-1)!;
  bin.blocked = true;
  expect(buy(2)).toBe(false);
  bin.blocked = false;
  for (let tick = 2; tick <= 16; tick++) expect(buy(tick)).toBe(true);
  r.resume();
  expect(r.hooks.canCare!(plan.id)).toBe(false);
  expect(buy(17)).toBe(false);
  expect(r.state.economy!.households[0]!.bronze).toBe(36);
});
