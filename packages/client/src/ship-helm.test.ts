import { describe, expect, it } from 'vitest';
import { TILE_SIZE_FIXED, type CollisionMap, type Direction } from '@orchard/sim';
import { HEADING_TURN, sailingShip, startSailing, type HelmOrder, type SailingWeather } from '@orchard/sim/sailing';
import { SeaNews, ShipHelm, SteeringChoice, glideSeconds, helmHint, helmLine, helmModel, type ShipHelmRow } from './ship-helm.js';

const ship = sailingShip('orchard_sloop')!, weather: SailingWeather = { wind: HEADING_TURN / 4, legs: 0, trim: 0 };
/** Water with land from the 60th column on. */
const water: CollisionMap = { width: 100, height: 100, blocked: Uint8Array.from({ length: 10_000 }, (_, at) => at % 100 >= 60 ? 1 : 0) };
const row = (some: Partial<ShipHelmRow> = {}): ShipHelmRow => ({
  ...startSailing(ship, { x: 30 * TILE_SIZE_FIXED, y: 50 * TILE_SIZE_FIXED, heading: HEADING_TURN / 4 }), sequence: 1, orderTick: 10n, authorityTick: 10n, ...some,
});
function helmsman(first: ShipHelmRow | null = row()) {
  const sent: { sequence: number; order: HelmOrder }[] = [], helm = new ShipHelm((_, sequence, order) => sent.push({ sequence, order }));
  let world = first;
  return {
    helm, sent, get order() { return sent.at(-1)?.order; }, set world(next: ShipHelmRow | null) { world = next; },
    hold(direction: Direction | 'idle', steps = 1, mine = world !== null) {
      for (let step = 0; step < steps; step += 1) helm.update({ boatId: 100n, ship: sailingShip('orchard_sloop'), row: world, mine, direction, water, keepOpen: [], weather });
      return helm.state;
    },
  };
}

describe('the helm under the keys', () => {
  it('goes by the setting at the time of boarding, and says once that a change has to wait', () => {
    const choice = new SteeringChoice();
    expect([choice.use(null, true), choice.changed(true), choice.use(1n, false)]).toEqual([false, false, false]);
    expect([choice.use(1n, true), choice.changed(true), choice.changed(true)]).toEqual([false, true, false]);
    expect([choice.changed(false), choice.changed(true)]).toEqual([false, true]);
    expect([choice.use(null, true), choice.use(1n, true), choice.changed(true)]).toEqual([false, true, false]);
    expect([choice.use(1n, false), choice.changed(false)]).toEqual([true, true]);
    expect(choice.use(2n, false)).toBe(false);
  });
  it('glides back in a tenth of a second from a few pixels, in half a second from a broken line', () => {
    const back = (pixels: number) => glideSeconds({ from: { x: pixels * 16, y: 0 }, to: { x: 0, y: 0 } });
    expect([back(4), back(50), back(166), back(300)]).toEqual([.1, .25, .5, .5]);
  });
  it('asks for the helm once and waits for the world', () => {
    const { helm, hold, sent } = helmsman(null);
    hold('up', 100);
    expect(sent).toEqual([{ sequence: 1, order: { throttle: 0, steer: 0, pole: 0, anchor: 0 } }]);
    expect(helm.state).toBeNull();
    hold('idle', 30);
    expect(sent).toHaveLength(2);
  });
  it('goes on counting after the last pilot, whose orders do not count for it', () => {
    const man = helmsman(row({ sequence: 41 }));
    man.hold('idle', 1, false);
    expect(man.sent).toEqual([{ sequence: 42, order: { throttle: 0, steer: 0, pole: 0, anchor: 0 } }]);
  });
  it('sets one step of sail for each press, however long it is held', () => {
    const man = helmsman();
    man.hold('idle', 2);
    expect(man.hold('up', 20)!.throttle).toBe(1);
    man.hold('idle', 2);
    expect(man.hold('up', 20)!.throttle).toBe(2);
    man.hold('idle', 2); man.hold('up', 2);
    expect(man.hold('idle', 2)!.throttle).toBe(2);
    expect(man.hold('downLeft', 20)!).toMatchObject({ throttle: 1, steer: -1, pole: 0 });
    expect(man.hold('idle')!.steer).toBe(0);
  });
  it('counts a press that is over before the next step looks, and counts it once', () => {
    const man = helmsman();
    man.hold('idle', 2); man.helm.tap('up');
    expect(man.hold('idle', 5)!.throttle).toBe(1);
    man.helm.tap('up');
    expect(man.hold('up', 5)!.throttle).toBe(2);
  });
  it('pushes astern only for a press that began with the sails down', () => {
    const man = helmsman();
    man.hold('idle', 2); man.hold('up', 2); man.hold('idle', 2);
    expect(man.hold('down', 60)).toMatchObject({ throttle: 0, pole: 0 });
    man.hold('idle', 2);
    expect(man.hold('down', 5)).toMatchObject({ throttle: 0, pole: -1 });
    expect(man.hold('idle', 1)).toMatchObject({ pole: 0 });
  });
  it('does not raise a sail that the world has lowered', () => {
    const man = helmsman();
    man.hold('idle', 2); man.hold('up', 20);
    expect(man.hold('idle', 5)!.throttle).toBe(1);
    man.world = row({ sequence: 2, authorityTick: 100n });
    man.hold('idle');
    expect(man.hold('left', 5)).toMatchObject({ throttle: 0, steer: -1 });
    expect(man.order).toMatchObject({ throttle: 0, steer: -1 });
  });
  it('gives a sign of life each second under sail, and none at rest', () => {
    const man = helmsman();
    man.hold('idle', 300);
    expect(man.sent).toHaveLength(0);
    man.helm.tap('up'); man.hold('idle', 1);
    const [first] = man.sent;
    man.hold('idle', 60);
    expect(man.sent).toEqual([first, first]);
  });
  it('waits where it is when the world says nothing for two seconds under way', () => {
    const man = helmsman();
    man.hold('idle', 300); man.helm.tap('up');
    expect(man.hold('idle', 100)!.speed).toBeGreaterThan(0);
    const held = man.hold('idle', 60)!;
    expect(held).toMatchObject({ speed: 0, throttle: 0 });
  });
  it('lets the anchor go once, near land only, and hauls it up again', () => {
    const far = helmsman();
    far.hold('idle', 2);
    expect(far.helm.anchor()).toBe('too_deep');
    const man = helmsman(row({ x: 55 * TILE_SIZE_FIXED }));
    man.hold('idle', 2);
    expect(man.helm.anchor()).toBeNull();
    man.hold('idle', 5);
    expect(man.sent.map(({ order }) => order.anchor)).toEqual([1]);
    expect(man.helm.state!.anchor).toBe('down');
    man.hold('up', 5);
    expect(man.helm.state).toMatchObject({ throttle: 0, anchor: 'down' });
    expect(man.helm.anchor()).toBeNull();
    man.hold('idle', 5);
    expect(man.helm.state!.anchor).toBe('raising');
    expect(man.helm.anchor()).toBe('busy');
  });
  it('ties up: lowers all sails, waits until the ship lies still and says so once', () => {
    const man = helmsman();
    man.hold('idle', 2); man.helm.tap('up'); man.hold('idle', 1); man.helm.tap('up'); man.hold('idle', 60);
    expect([man.helm.underWay(), man.helm.tiedUp()]).toEqual([true, false]);
    man.helm.tieUp();
    expect(man.hold('idle', 2)!.throttle).toBe(0);
    expect(man.helm.tiedUp()).toBe(false);
    man.world = row({ sequence: 9, authorityTick: 500n });
    man.hold('idle', 2);
    expect([man.helm.tiedUp(), man.helm.tiedUp()]).toEqual([true, false]);
  });
  it('sails on when the player sets a sail again while tying up', () => {
    const man = helmsman();
    man.hold('idle', 2); man.helm.tap('up'); man.hold('idle', 30); man.helm.tieUp(); man.hold('idle', 2); man.helm.tap('up');
    expect(man.hold('idle', 30)!.throttle).toBe(1);
    man.world = row({ sequence: 9, authorityTick: 500n });
    man.hold('idle', 2);
    expect(man.helm.tiedUp()).toBe(false);
  });
  it('has nothing to do with rowing boats, horses and land', () => {
    const { helm, sent } = helmsman();
    expect(helm.update({ boatId: 100n, kind: 'boat', row: null, mine: false, direction: 'up', water, keepOpen: [], weather })).toBeNull();
    expect(helm.update(null)).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it('says in one line how the ship does', () => {
    const state = startSailing(ship, { x: 0, y: 0, heading: HEADING_TURN / 8 });
    expect(helmLine({ ...state, throttle: 1 }, ship, weather, true)).toBe('Half sail, heading north-east, wind from the west');
    expect(helmLine({ ...state, anchor: 'down' }, ship, weather, true)).toBe('At anchor, heading north-east, wind from the west');
  });
  it('names no course and no wind for a captain without a compass', () => {
    const seen = [0, 1, 2, 3, 4, 5, 6, 7].map(turn => helmLine({ ...startSailing(ship, { x: 0, y: 0, heading: turn * HEADING_TURN / 8 }), throttle: 2 }, ship, weather, false));
    expect(seen.map(line => line.replace('Full sail, wind from ', ''))).toEqual(['the side', 'behind', 'behind', 'behind', 'the side', 'ahead', 'ahead', 'ahead']);
  });
  it('gives the display the ship as it is: heading and wind in turns, the sail, the anchor, and words without a course', () => {
    const state = { ...startSailing(ship, { x: 0, y: 0, heading: HEADING_TURN / 8 }), throttle: 2 };
    expect(helmModel(state, ship, weather, true, false)).toEqual({ heading: .125, windFrom: .75, steer: 0, compass: true, anchorRefused: false, sail: 2, anchor: 'up', words: 'Full sail, wind from behind' });
    expect(helmModel({ ...state, throttle: 0, anchor: 'falling' }, ship, weather, false, false)).toMatchObject({ compass: false, sail: 0, anchor: 'dropping', words: 'Anchor going down' });
  });
  it('shows whether the anchor may go down here', () => {
    const near = helmsman(row({ x: 57 * TILE_SIZE_FIXED })), far = helmsman(row({ x: 20 * TILE_SIZE_FIXED }));
    near.hold('idle'); far.hold('idle');
    expect([near.helm.anchorRefused, far.helm.anchorRefused]).toEqual([false, true]);
  });
});

it('tells people with a touch screen nothing about keys', () => {
  expect(helmHint(true)).toBe('Drag the tiller to steer, tap the sails');
  expect(helmHint(true)).not.toMatch(/\b[WASD]\b/);
  expect(helmHint(false)).toMatch(/\bW\b.*\bS\b.*\bA\b.*\bD\b/);
});

describe('what the sea does to a ship, in words', () => {
  const at = (heading: number, throttle = 2) => ({ ...startSailing(ship, { x: 0, y: 0, heading }), throttle });
  const calm = { wind: 0, legs: 0, trim: 0 }, stream = (part: number) => ({ ...calm, streams: () => ({ heading: 0, part, gain: 300 }) }), waves = (swell: number) => ({ ...calm, swell: () => swell });
  it('feels a stream and high waves on deck, without an instrument', () => {
    const line = (heading: number, weather: Parameters<typeof helmLine>[2]) => helmLine(at(heading), ship, weather, false);
    expect(line(0, stream(1_000))).toBe('Full sail, with the stream');
    expect(line(HEADING_TURN / 2, stream(1_000))).toBe('Full sail, wrong way in a stream');
    expect(line(HEADING_TURN / 4, stream(1_000))).toBe('Full sail, wind from the side');
    expect(line(0, stream(200))).not.toContain('stream');
    expect(line(0, waves(900))).toBe('Full sail, waves running high'); expect(line(0, waves(300))).not.toContain('waves');
  });
  it('explains a stream once in a visit', () => {
    const news = new SeaNews(), first = news.tell(at(0), ship, stream(900));
    expect(first).toContain('wind stream'); expect(news.tell(at(0), ship, stream(900))).toBeNull();
    news.tell(at(0), ship, calm); expect(news.tell(at(0), ship, stream(900))).toBeNull();
    news.tell(null, null, calm); expect(news.tell(at(0), ship, stream(900))).toBeNull();
  });
  it('says each time that the crew takes in sail, and only then', () => {
    const news = new SeaNews(), words = 'The waves run too high for full sail. The crew takes it in';
    expect([news.tell(at(0, 2), ship, waves(100)), news.tell(at(0, 1), ship, waves(900)), news.tell(at(0, 1), ship, waves(900))]).toEqual([null, words, null]);
    expect([news.tell(at(0, 1), ship, waves(100)), news.tell(at(0, 1), ship, waves(900))]).toEqual([null, null]);
    expect([news.tell(at(0, 2), ship, waves(100)), news.tell(at(0, 1), ship, waves(900))]).toEqual([null, words]);
  });
});
