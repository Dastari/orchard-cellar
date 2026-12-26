import { bootstrapContentRegistry, cellFlags, TILE_SIZE_FIXED as T, type MapBiomeId, type Shore } from '@orchard/sim';
import type { WorldNpc } from '@orchard/world-bindings/types';
import { expect, it, vi } from 'vitest';
import { BOAT_FAILURES, BoatLandings, SHALLOW_NO_BOAT, boatStep, launchRefusal, NO_WAY_OFF, shipToClimb } from './boat-landing.js';
import { buildShip, SHIP_DATA } from '@orchard/sim/sailing';
import { failureToastText } from './failure-wording.js';

const at = (x: number, y: number, kind = 'boat') => ({ x: (x + 0.5) * T, y: (y + 0.5) * T, kind });
/** Water above, one kind of land below; as much water as a sea has. */
function coast(biome: MapBiomeId): { shore: Shore; biomeAt: ReturnType<typeof vi.fn> } {
  const land = Array.from({ length: 3_600 }, (_, i) => i >= 3_000), biomeAt = vi.fn((_: number, y: number) => y >= 50 ? biome : 'water' as const);
  return { shore: { ground: { width: 60, height: 60, blocked: cellFlags(land.map(value => !value)) }, water: { width: 60, height: 60, blocked: cellFlags(land) }, biomeAt }, biomeAt };
}
const npc = (id: bigint, kind: string, x: number, y: number, rider?: unknown) => ({ id, ...at(x, y, kind), rider, health: 3 }) as unknown as WorldNpc;

it('says before E whether one gets off, and why not', () => {
  const say = (biome: MapBiomeId, y: number, kind = 'boat') => boatStep(new BoatLandings().way(at(5, y, kind), 'down', null, coast(biome).shore, []), null);
  expect(say('beach', 49)).toMatchObject({ kind: 'ashore', prompt: '[E] Leave boat' });
  expect(say('volcanic_ash', 49)).toEqual({ kind: 'none', prompt: 'Only rock here. Look for a beach or a dock', why: NO_WAY_OFF.rock });
  // Nothing to say out at sea, but whoever presses E hears it.
  expect(say('beach', 2)).toEqual({ kind: 'none', prompt: null, why: 'Too far from land to step off here' });
  expect(say('beach', 46, 'orchard_sloop')).toMatchObject({ kind: 'lower', prompt: '[E] Row ashore' }); expect(say('paving', 47, 'orchard_sloop')).toMatchObject({ kind: 'ashore' });
});
it('looks at the land once for a boat that lies still', () => {
  const { shore, biomeAt } = coast('volcanic_ash'), landings = new BoatLandings(); landings.way(at(5, 49), 'down', null, shore, []); const asked = biomeAt.mock.calls.length; expect(asked).toBeGreaterThan(0);
  landings.way(at(5, 49), 'down', null, { ...shore }, []); expect(biomeAt).toHaveBeenCalledTimes(asked); landings.way(at(6, 49), 'down', null, shore, []); expect(biomeAt.mock.calls.length).toBeGreaterThan(asked);
});
it('offers the empty ship beside a rowing boat, after a landing', () => {
  const registry = bootstrapContentRegistry(), boat = npc(100n, 'boat', 5, 5, 'me'), ship = npc(101n, 'orchard_sloop', 7, 5);
  expect(shipToClimb(registry, [boat, ship], boat, boat)).toBe(ship);
  for (const other of [npc(102n, 'orchard_sloop', 7, 5, 'somebody'), npc(103n, 'boat', 5, 6), npc(104n, 'orchard_sloop', 5, 11)]) expect(shipToClimb(registry, [boat, other], boat, boat)).toBeNull();
  expect(shipToClimb(registry, [ship, npc(105n, 'orchard_sloop', 5, 5)], ship, ship)).toBeNull();
  expect(boatStep({ by: 'none', why: 'rock' }, ship)).toMatchObject({ kind: 'climb', prompt: '[E] Climb aboard' }); expect(boatStep({ by: 'foot', at: boat }, ship)).toMatchObject({ kind: 'ashore' });
});
it('launches from a landing only, as long as one can be walked to', () => {
  const landings = new BoatLandings(), beach = coast('beach').shore, rock = coast('volcanic_ash').shore;
  expect(landings.mayLaunch(at(5, 50), at(5, 49), beach)).toBe(true); expect(landings.mayLaunch(at(5, 50), at(5, 49), rock)).toBe(true);
  const mixed: Shore = { ...rock, biomeAt: (x, y) => y >= 50 && x > 9 ? 'beach' : y >= 50 ? 'volcanic_ash' : 'water' }; expect(landings.mayLaunch(at(3, 50), at(3, 49), mixed)).toBe(false);
  expect([launchRefusal('boat'), launchRefusal('orchard_sloop')]).toEqual(['Boats go into the water at a beach, a flat bank or a dock', 'A ship goes into the water at a dock']);
  const withoutBoat = { ...SHIP_DATA.orchard_sloop! }; delete (withoutBoat as { boat?: string }).boat;
  const noBoat = buildShip(withoutBoat);
  expect(launchRefusal('orchard_sloop', noBoat)).toBe('A ship goes into the water at a dock or a beach');
  expect(boatStep({ by: 'none', why: 'shallow' }, null, noBoat)).toEqual({ kind: 'none', prompt: SHALLOW_NO_BOAT, why: SHALLOW_NO_BOAT });
});
it('has words for every refusal of the world', () => {
  for (const [code, words] of BOAT_FAILURES) { expect(failureToastText(new Error(code), BOAT_FAILURES)).toBe(words); expect(words.length).toBeLessThanOrEqual(90); }
});
