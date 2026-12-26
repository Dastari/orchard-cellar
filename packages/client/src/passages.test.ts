import { bootstrapContentRegistry, TILE_SIZE_FIXED } from '@orchard/sim';
import { HEADING_TURN, SHIP_DATA } from '@orchard/sim/sailing';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { crewPlaces, passageEnd, passageNow, seaPassages, type SeaPassage } from '@orchard/sim/sea-passage';
import { describe, expect, it } from 'vitest';
import { BEFORE_CREW, PassageClock, aboardAt, balloonSights, coins, crewAboard, ferryPose, passageCrafts, passageHeight, offerRank, passageOffer } from './passages.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const content = bootstrapContentRegistry(), packet = seaPassages(content)[0]!, rest = packet.waits * AUTHORITY_HZ, go = packet.takes * AUTHORITY_HZ;
const rider = (some = {}) => ({ identity: { toHexString: () => 'a' }, passage: packet.id, toEnd: 1, place: 0, ...some });
const at = (end: 0 | 1) => { const { tileX, tileY } = passageEnd(packet, end); return { x: tileX * TILE_SIZE_FIXED, y: tileY * TILE_SIZE_FIXED }; };
describe('a ferry on the screen', () => {
  it('is drawn where the clock of the world has it, for whoever looks that way', () => {
    const tick = rest + go / 2, now = passageNow(packet, tick), [craft] = passageCrafts(content, now.spaceId, tick, null);
    expect(craft).toMatchObject({ x: now.x * 16, y: now.y * 16 });
    expect(passageCrafts(content, now.spaceId, tick, { left: now.x + 50, top: 0, right: now.x + 90, bottom: 60 })).toEqual([]);
    expect(passageCrafts(content, now.spaceId + 1, tick, null)).toEqual([]);
  });
  it('carries its sails under way and none at the quay', () => {
    const pose = (tick: number) => ferryPose(passageCrafts(content, 0, tick, null)[0]!, 0, 0, 12, 1);
    expect(pose(10)).not.toEqual(pose(rest + go / 2));
  });
  it('keeps every rider on deck, each at a place of their own, through the whole way', () => {
    for (let tick = 0; tick < (rest + go) * 2; tick += 7) {
      const now = passageNow(packet, tick), places = Array.from({ length: packet.places }, (_, place) => aboardAt(content, rider({ place }), 0, tick)!);
      expect(new Set(places.map(({ x, y }) => `${Math.round(x / 32)}:${Math.round(y / 32)}`)).size).toBe(packet.places);
      for (const { x, y, up } of places) { expect(Math.hypot(x / TILE_SIZE_FIXED - now.x, y / TILE_SIZE_FIXED - now.y)).toBeLessThan(2.6); expect(up).toBeGreaterThan(0); }
    }
    expect(aboardAt(content, rider(), 3, 0)).toBeNull(); expect(aboardAt(content, rider({ passage: 'gone' }), 0, 0)).toBeNull();
  });
  it('moves riders without a leap from one frame to the next, also at a late step', () => {
    const clock = new PassageClock(); clock.step(1_000); clock.step(1_001);
    expect(clock.frame(0)).toBe(1_000); expect(clock.frame(.5)).toBe(1_000.5); expect(clock.frame(1)).toBe(1_001);
    clock.step(5_000); expect(clock.frame(.5)).toBe(5_000);
    let before = aboardAt(content, rider(), 0, rest)!, far = 0;
    for (let tick = rest + .25; tick < rest + go; tick += .25) { const here = aboardAt(content, rider(), 0, tick)!; far = Math.max(far, Math.hypot(here.x - before.x, here.y - before.y) / TILE_SIZE_FIXED); before = here; }
    expect(far).toBeLessThan(.4);
  });
});
describe('friends on a ship', () => {
  it('stand inside the hull on every heading, each at a place of their own, behind the sails', () => {
    for (const [kind, { hull }] of Object.entries(SHIP_DATA)) for (let heading = 0; heading < HEADING_TURN; heading += HEADING_TURN / 32) {
      const places = Array.from({ length: crewPlaces(kind) }, (_, place) => crewAboard(kind, { x: 1_000, y: 1_000 }, heading, place));
      expect(new Set(places.map(({ x, y }) => `${Math.round(x / 32)}:${Math.round(y / 32)}`)).size).toBe(places.length);
      for (const { x, y, footY } of places) { expect(Math.hypot(x - 1_000, y - 1_000) / 16).toBeLessThan(hull.length / 2 - 6); expect(footY).toBeGreaterThan(1_000); expect(footY).toBeLessThan(1_000 + BEFORE_CREW * 16); }
    }
    expect(crewPlaces('boat')).toBe(0); expect(crewPlaces('trading_ketch')).toBeGreaterThan(crewPlaces('orchard_sloop'));
  });
});
describe('a balloon', () => {
  const balloon: Pick<SeaPassage, 'craft' | 'takes'> = { craft: 'balloon', takes: 60 };
  it('stands on the ground, rises, and comes down softly', () => {
    const up = (gone: number) => passageHeight(balloon, { waiting: false, left: (60 - gone) * AUTHORITY_HZ });
    expect(passageHeight(balloon, { waiting: true, left: 9 })).toBe(up(0)); expect(up(30)).toBeGreaterThan(70); expect(up(60)).toBe(up(0));
    for (let gone = .1; gone <= 60; gone += .1) expect(Math.abs(up(gone) - up(gone - .1))).toBeLessThan(2);
  });
  it('burns its fire while it rises and by night, and its shade shrinks on the ground', () => {
    const passage = { ...packet, craft: 'balloon' as const, look: 'red', takes: 60 }, seen = (gone: number | null, hour: number) => { const now = { ...passageNow(packet, 0), waiting: gone === null, left: (60 - (gone ?? 0)) * AUTHORITY_HZ }; return balloonSights({ passage, now, x: 160, y: 160, up: passageHeight(passage, now) }, 0, hour); };
    expect([seen(null, 12), seen(null, 23), seen(3, 12), seen(30, 12), seen(30, 23)].map(({ back }) => back.group)).toEqual(['base', 'on', 'fly_on', 'fly', 'fly_on']);
    expect(seen(null, 12).shade.frame).toBe(0); expect(seen(30, 12).shade.frame).toBe(4); expect(seen(30, 12).shade.up).toBe(0); expect(seen(30, 12).back.up).toBe(seen(30, 12).front.up);
  });
});
describe('what one is offered at the quay', () => {
  it('names the way, the fare and the time while the ferry lies there', () => {
    const offer = passageOffer(content, null, at(0), 0, 0)!;
    expect(offer.kind).toBe('board'); expect(offer.prompt).toContain(packet.ends[1].name); expect(offer.prompt).toContain(coins(packet.price)); expect(offer.prompt).toContain('0:25');
  });
  it('leaves E to a ship of ones own at the quay: the ferry is offered where it lies, and its notice stands behind everything else', () => {
    const stand = at(0), ship = { x: stand.x + 2 * TILE_SIZE_FIXED, y: stand.y }, chosen = (tick: number, ships: readonly (typeof ship)[], friend = false) => {
      const all = new WorldInteractionRegistry<null>(), offer = passageOffer(content, null, stand, 0, tick)!, activate = () => undefined;
      all.register('passage', () => [{ kind: 'ferry', stableId: 'passage', x: offer.x, y: offer.y, prompt: offer.prompt, ...offerRank(offer, stand, ships), activate }]);
      all.register('ship', () => ships.map(spot => ({ kind: 'boat' as const, stableId: 'own ship', ...spot, prompt: null, activate })));
      if (friend) all.register('friend', () => [{ kind: 'player', stableId: 'a friend', x: stand.x + TILE_SIZE_FIXED, y: stand.y, prompt: null, activate }]);
      return all.resolve(null, stand.x, stand.y)?.stableId;
    };
    expect([0, rest + 20].map(tick => chosen(tick, []))).toEqual(['passage', 'passage']); expect([0, rest + 20].map(tick => chosen(tick, [ship]))).toEqual(['own ship', 'own ship']);
    // Two who travel together stand side by side: the ferry goes before trading while it is here, and only then.
    expect([0, rest + 20].map(tick => chosen(tick, [], true))).toEqual(['passage', 'a friend']);
  });
  it('says when it comes back, right to the tick', () => {
    for (const end of [0, 1] as const) for (let tick = 0; tick < (rest + go) * 2; tick += 97) {
      const offer = passageOffer(content, null, at(end), 0, tick)!; if (offer.kind === 'board') continue;
      let left = 0; while (!(passageNow(packet, tick + left).waiting && passageNow(packet, tick + left).end === end)) left += 1;
      expect(offer.prompt).toContain(`here in ${Math.floor(Math.ceil(left / AUTHORITY_HZ) / 60)}:${String(Math.ceil(left / AUTHORITY_HZ) % 60).padStart(2, '0')}`);
    }
  });
  it('offers nothing away from the quays, and a way ashore only until it sails', () => {
    expect(passageOffer(content, null, { x: 0, y: 0 }, 0, 0)).toBeNull(); expect(passageOffer(content, null, at(0), 4, 0)).toBeNull();
    expect(passageOffer(content, rider(), at(0), 0, 0)?.kind).toBe('ashore'); expect(passageOffer(content, rider(), at(0), 0, rest + 20)?.kind).toBe('under_way');
  });
});
