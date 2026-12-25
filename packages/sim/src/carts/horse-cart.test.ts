import { describe, expect, it } from 'vitest';
import { biomeWalked, deckLayer } from '../deck.js';
import { TILE_SIZE_FIXED, type CollisionMap, type Direction, type PlayerState } from '../state.js';
import { CART_CHAIN, CART_GROUND, cartHasRoom, cartLevel, cartObstacle, cartPace, cartRing, cartSpec, cartWorn, couple, drive, harness, horseGround, isCartRoad, lineUp, type CartTeam, type Drive } from './horse-cart.js';
import { USUAL_TRAVEL_PACE } from '../travel-pace.js';

const T = TILE_SIZE_FIXED, SIZE = 60;
function field(blocked: (x: number, y: number) => boolean = () => false): CollisionMap {
  const cells = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) cells[y * SIZE + x] = Number(blocked(x, y) || x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1);
  return { width: SIZE, height: SIZE, blocked: cells, obstacles: [] };
}
const start = (heading = 0, x = 30, y = 30, kind: 'farm' | 'pedlar' | 'dray' = 'farm'): Drive => {
  const { horse, facing, team } = harness({ kind, x: x * T, y: y * T, heading, rolled: 0 });
  return { team, player: { position: horse, facing, moving: false, location: 'estate' } };
};
function run(from: Drive, direction: Direction, steps: number, map: CollisionMap, seen?: (now: Drive, before: Drive) => void): Drive {
  let now = from;
  for (let i = 0; i < steps; i += 1) { const next = drive(now.player, now.team, direction, map, 1600); seen?.(next, now); now = next; }
  return now;
}
const three = (map: CollisionMap): Drive => {
  let now = start(0, 35, 30, 'farm');
  for (const kind of ['pedlar', 'dray'] as const) {
    const ring = cartRing(now.team.links.at(-1)!, 'back'), team = couple(now.team, { kind, x: Math.round(ring.x - 1.6 * T), y: Math.round(ring.y), heading: 0, rolled: 0 });
    now = { ...now, team: team! };
  }
  return run(now, 'right', 30, map);
};
const apart = (team: CartTeam): number[] => team.links.map(({ behind }, i) => behind - (i === 0 ? 0 : team.links[i - 1]!.behind));

describe('horse carts', () => {
  it('puts the horse before the cart, whatever way that points', () => {
    for (let heading = 0; heading < 360; heading += 45) {
      const { player, team } = start(heading), dx = player.position.x - 30 * T, dy = player.position.y - CART_GROUND - 30 * T, angle = heading * Math.PI / 180;
      expect([dx > 32, dx < -32, dy < -32, dy > 32], String(heading)).toEqual([Math.cos(angle) > 0.1, Math.cos(angle) < -0.1, Math.sin(angle) > 0.1, Math.sin(angle) < -0.1]);
      expect(team.links[0]).toMatchObject({ x: 30 * T, y: 30 * T, heading });
    }
  });

  it('rolls straight on behind the horse, and the wheels turn with the way', () => {
    const map = field(), before = start(), after = run(before, 'right', 60, map), [cart] = after.team.links, [stood] = before.team.links;
    const went = after.player.position.x - before.player.position.x;
    expect(went).toBeGreaterThan(5 * T);
    expect(Math.abs(cart!.x - stood!.x - went)).toBeLessThan(2);
    expect(Math.abs(cart!.rolled - went)).toBeLessThan(2);
    expect(cart!.y).toBe(stood!.y);
  });

  it('turns every cart where the horse turned, one after the other, and none ever jumps', () => {
    const map = field(), turned: (number | null)[] = [null, null, null], corner: ([number, number] | null)[] = [null, null, null];
    let step = 0;
    const seen = (now: Drive, old: Drive) => {
      step += 1;
      now.team.links.forEach((link, i) => {
        const was = old.team.links[i]!;
        expect(Math.hypot(link.x - was.x, link.y - was.y), `cart ${i} at step ${step}`).toBeLessThan(45);
        expect(Math.min(Math.abs(link.heading - was.heading), 360 - Math.abs(link.heading - was.heading))).toBeLessThanOrEqual(45);
        if (link.heading === 90 && turned[i] === null) { turned[i] = step; corner[i] = [link.x, link.y]; }
      });
    };
    run(three(map), 'up', 220, map, seen);
    expect(turned[0]).not.toBeNull();
    expect(turned[1]! - turned[0]!).toBeGreaterThan(4);
    expect(turned[2]! - turned[1]!).toBeGreaterThan(4);
    for (const spot of corner) expect(Math.hypot(spot![0] - corner[0]![0], spot![1] - corner[0]![1])).toBeLessThan(T);
  });

  it('keeps the same way between carts on every straight, and more where they would hide each other', () => {
    const map = field(), across = apart(run(three(map), 'right', 20, map).team), up = apart(run(three(map), 'up', 200, map).team);
    expect(across[1]).toBeCloseTo((13.4 + 9 + 12.2) * 16, -1);
    expect(across[2]).toBeCloseTo((13 + 9 + 14) * 16, -1);
    expect(up[1]).toBeCloseTo((13.4 + 30 + 12.2) * 16, -1);
  });

  it('drives a bow to turn round, never through its own cart', () => {
    const map = field(), before = start();
    const facings: number[] = [];
    const after = run(before, 'left', 80, map, now => { if (facings.at(-1) !== now.team.facing) facings.push(now.team.facing); });
    expect(facings).toEqual([1, 2, 3, 4]);
    expect(after.player.position.x).toBeLessThan(before.player.position.x);
    expect(after.player.position.y).toBeLessThan(before.player.position.y - 12 * 16);
  });

  it('backs out of a dead end the way it came', () => {
    // A lane two tiles high, shut at its end.
    const map = field((x, y) => y !== 30 && y !== 31 || x >= 40), lane = (y: number): Drive => {
      const { horse, facing, team } = harness({ kind: 'farm', x: 32 * T, y: y * T, heading: 0, rolled: 0 });
      return { team, player: { position: horse, facing, moving: false, location: 'estate' } };
    };
    const end = run(lane(31), 'right', 200, map);
    expect(run(end, 'right', 1, map).player.moving).toBe(false);
    const out = run(end, 'left', 60, map);
    expect(out.team.links[0]!.x).toBeLessThan(end.team.links[0]!.x - T);
    for (const { x, y } of out.team.links) expect(cartHasRoom(x, y, map)).toBe(true);
  });

  it('stops the whole chain when one cart has no room, and goes on once it has', () => {
    const map = field(), now = run(three(map), 'right', 10, map), last = now.team.links[2]!;
    // Somebody shuts a gate right before the last cart.
    const shut: CollisionMap = { ...map, obstacles: [{ left: last.x + 6 * 16, right: last.x + 10 * 16, top: last.y - 2 * T, bottom: last.y + 2 * T }] };
    const held = run(now, 'right', 40, shut), next = drive(held.player, held.team, 'right', shut, 1600);
    expect(next.stuck).toBe(2);
    expect(next.team).toBe(held.team);
    expect(next.player.position).toEqual(held.player.position);
    expect(drive(held.player, held.team, 'right', map, 1600).player.moving).toBe(true);
  });

  it('goes through a gate one tile wide, and where the horse went the carts follow', () => {
    const map = field((x, y) => x === 45 && y !== 30);
    const { horse, facing, team } = harness({ kind: 'farm', x: 38 * T, y: 30.55 * T, heading: 0, rolled: 0 });
    const after = run({ team, player: { position: horse, facing, moving: false, location: 'estate' } }, 'right', 150, map);
    expect(after.team.links[0]!.x).toBeGreaterThan(46 * T);
  });

  it('chains three at the most, and only what stands near enough', () => {
    const map = field(), full = three(map), ring = cartRing(full.team.links[2]!, 'back');
    expect([full.team.links.length, CART_CHAIN]).toEqual([3, 3]);
    expect(couple(full.team, { kind: 'farm', x: Math.round(ring.x - T), y: Math.round(ring.y), heading: 0, rolled: 0 })).toBeNull();
    const one = start();
    expect(couple(one.team, { kind: 'farm', x: 20 * T, y: 30 * T, heading: 0, rolled: 0 })).toBeNull();
  });

  it('leaves a cart that is hung on where it stands until the chain is tight', () => {
    const map = field(), one = start(), ring = cartRing(one.team.links[0]!, 'back');
    const team = couple(one.team, { kind: 'dray', x: Math.round(ring.x - 15 * 16), y: Math.round(ring.y), heading: 0, rolled: 0 })!, first = drive(one.player, team, 'right', map, 1600);
    expect(first.team.links[1]!.x).toBe(team.links[1]!.x);
    const later = run({ ...one, team }, 'right', 40, map);
    expect(later.team.links[1]!.x).toBeGreaterThan(team.links[1]!.x + T);
  });

  it('gives the same answer when the screen works it out in other portions', () => {
    const map = field(), way: Direction[] = ['right', 'upRight', 'up', 'left', 'downLeft', 'right'];
    let whole = three(map), parts = whole;
    for (const direction of way) whole = run(whole, direction, 25, map);
    for (const direction of way) for (let i = 0; i < 5; i += 1) parts = run(JSON.parse(JSON.stringify(parts)) as Drive, direction, 5, map);
    expect(parts).toEqual(whole);
    expect(whole.team.trail.length).toBeLessThan(120);
  });

  it('lines a team up behind a gate', () => {
    const player: PlayerState = { position: { x: 20 * T, y: 20 * T }, facing: 'up', moving: false, location: 'estate' }, team = lineUp(player.position, 2, [{ kind: 'farm', rolled: 7 }, { kind: 'dray', rolled: 0 }]);
    expect(team.links.map(({ heading, x }) => [heading, x])).toEqual([[90, 20 * T], [90, 20 * T]]);
    expect(team.links[0]!.y).toBeGreaterThan(horseGround(player.position).y);
    expect(drive(player, team, 'up', field(), 1600).player.moving).toBe(true);
  });

  it('keeps its ratio to the horse without a cart, and to somebody who walks with free hands', () => {
    const empty = { level: 0, worn: false }, before = { horse: 2_000, walk: 1_000 };
    expect(cartPace('horse', [empty], true, before)).toBe(1_610);
    for (const by of ['horse', 'person'] as const) for (const carts of [[empty], [{ level: 3, worn: false }, empty], [{ level: 2, worn: true }]]) for (const road of [true, false]) {
      const alone = by === 'horse' ? USUAL_TRAVEL_PACE.horse / 2_000 : USUAL_TRAVEL_PACE.walk / 1_000;
      expect(Math.abs(cartPace(by, carts, road, USUAL_TRAVEL_PACE) - cartPace(by, carts, road, before) * alone)).toBeLessThanOrEqual(1);
    }
    expect(cartPace('horse', [empty], true, USUAL_TRAVEL_PACE)).toBeLessThan(USUAL_TRAVEL_PACE.horse);
    expect(cartPace('person', [empty], true, USUAL_TRAVEL_PACE)).toBeLessThan(USUAL_TRAVEL_PACE.walk);
  });

  it('keeps the pace of the road on a bridge over a river, at the pace people travel at today', () => {
    const empty = { level: 0, worn: false }, wet = (x: number) => x >= 34 && x < 46, rows = [28, 29, 30, 31, 32];
    const decks = deckLayer([{ id: 'bridge', tileX: 34, tileY: 28, height: 0, rows: rows.map(() => '.'.repeat(12)), ends: rows.flatMap(tileY => [{ tileX: 34, tileY, side: 'w' as const, way: 'level' as const }, { tileX: 45, tileY, side: 'e' as const, way: 'level' as const }]) }])!;
    const goes = (map: CollisionMap, below: (x: number) => string): { x: number; up: number } => {
      let now = start(0, 28, 30), up = 0;
      for (let step = 0; step < 200; step += 1) {
        const biome = biomeWalked(below(Math.floor(now.player.position.x / T)), now.player, map); if (now.player.deck === true) up += 1;
        now = drive(now.player, now.team, 'right', map, cartPace('horse', [empty], isCartRoad(biome), USUAL_TRAVEL_PACE));
      }
      return { x: now.player.position.x, up };
    };
    const over = goes({ ...field(wet), decks }, x => (wet(x) ? 'freshwater' : 'dirt_terrace')), road = goes(field(), () => 'dirt_terrace');
    expect(over.up).toBeGreaterThan(60); expect(over.x).toBe(road.x); expect(goes(field(), () => 'plains').x).toBeLessThan(road.x - T);
  });

  it('gets slower with every cart and every load, and faster on the road', () => {
    const empty = { level: 0, worn: false }, heaped = { level: 3, worn: false };
    expect(cartPace('horse', [empty], true, USUAL_TRAVEL_PACE)).toBeGreaterThan(cartPace('horse', [heaped], true, USUAL_TRAVEL_PACE));
    expect(cartPace('horse', [heaped], true, USUAL_TRAVEL_PACE)).toBeGreaterThan(cartPace('horse', [heaped, heaped], true, USUAL_TRAVEL_PACE));
    expect(cartPace('horse', [empty], false, USUAL_TRAVEL_PACE)).toBeLessThan(cartPace('horse', [empty], true, USUAL_TRAVEL_PACE));
    expect(cartPace('person', [empty], true, USUAL_TRAVEL_PACE)).toBeLessThan(1000);
    expect(cartPace('horse', [{ level: 0, worn: true }], true, USUAL_TRAVEL_PACE)).toBeLessThan(cartPace('horse', [empty], true, USUAL_TRAVEL_PACE));
    expect([cartWorn(100), cartWorn(1e9)]).toEqual([false, true]);
    expect([cartLevel(0, 12), cartLevel(1, 12), cartLevel(6, 12), cartLevel(12, 12)]).toEqual([0, 1, 2, 3]);
  });

  it('blocks others with its feet only', () => {
    const across = cartObstacle({ x: 0, y: 0, heading: 0 }), up = cartObstacle({ x: 0, y: 0, heading: 90 });
    expect(across.right - across.left).toBeGreaterThan(up.right - up.left);
    expect(up.bottom - up.top).toBeGreaterThan(across.bottom - across.top);
    expect(cartSpec('farm')!.steps.length).toBeGreaterThan(2);
    expect(cartSpec('coach')).toBeNull();
  });
});
