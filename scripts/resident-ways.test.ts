import { bootstrapContentRegistry, runtimeTraversalPolicy, TILE_SIZE_FIXED as tile } from '@orchard/sim';
import { expect, it } from 'vitest';
import { houseDoors } from '../packages/world/src/people-rounds.js';
import { rentalFerry } from '../packages/world/src/resident-housing.js';
import { residentGround } from '../packages/world/src/resident-route.js';
import { childFaults, lodgerFaults, residentFaults, sampleGround } from './resident-ways.js';

// The ground is cut out of the island's real map; beds, goals, doors, the ferry and the feet of buildings come from the content of today.
// Make it anew with `npx tsx scripts/resident-ways.ts <map.json> --save` when the map moved a place residents go to.
const registry = bootstrapContentRegistry(), { map, water, sources } = sampleGround();

it('lets every resident reach work, meals and rest from bed, and bed again', () => {
  const { people, faults } = residentFaults(registry, residentGround(registry, map, () => water), sources);
  expect(people).toBe(30);
  expect(faults).toEqual([]);
}, 60_000);

it('lets every child reach every stop of its round, be seen there and go home again', () => {
  const ground = residentGround(registry, map, () => water), { people, ways, faults } = childFaults(registry, ground, sources);
  expect([people, ways]).toEqual([10, 123]);
  expect(faults).toEqual([]);
  // Where two of them stood before: behind the stocks, and behind a post of the quay.
  const moved = (id: string, stop: number, tileX: number, tileY: number) => {
    const npc = registry.npcs.get(id)!, rounds = npc.rounds!.map(round => ({ ...round, stops: round.stops.map((at, index) => index === stop ? { ...at, tileX, tileY } : at) }));
    return childFaults({ ...registry, npcs: new Map([...registry.npcs, [id, { ...npc, rounds }]]) }, ground, sources).faults.map(({ who, because }) => `${who}: ${because}`);
  };
  expect(moved('npc:child_tiberia', 1, 156, 400)).toEqual(['npc:child_tiberia: prop_willow_stocks stands before them']);
  expect(moved('npc:child_gerhardus', 2, 214, 408)).toEqual(['npc:child_gerhardus: prop_willow_dolphin stands before them']);
}, 60_000);

it('lets everybody whose round names a house get from the bed to the work and back', () => {
  const ground = residentGround(registry, map, () => water);
  expect(lodgerFaults(registry, ground, sources)).toEqual({ people: 1, ways: 4, faults: [] });
  // A crate on the step shuts them in.
  const { x, y } = houseDoors(registry)(registry.spaces.get('space:willow_tide_house')!.spaceId)!.enter.from, crate = { left: x - tile, right: x + tile, top: y - tile, bottom: y + tile / 2 };
  expect(lodgerFaults(registry, { ...ground, obstacles: [...ground.obstacles!, crate] }).faults.length).toBeGreaterThan(0);
}, 60_000);

it('would notice a dock that counts as a wall', () => {
  // The water below the boards where the ferry lands. Only the Delve quartermaster still goes home over the sea.
  const { x, y } = rentalFerry(registry)!.outbound.to, boards = { left: x - tile, right: x + tile, top: y - tile, bottom: y + tile };
  const shut = residentFaults(registry, { ...map, obstacles: [...map.obstacles!, boards] }).faults;
  expect(new Set(shut.map(({ who }) => who))).toEqual(new Set(['delve_quartermaster']));
}, 60_000);

it('takes what is solid only for boats into account once the abilities of the traversal policy decide', () => {
  expect(runtimeTraversalPolicy(registry)?.mode).toBe('shadow');
  expect(residentGround(registry, map, () => water)).toBe(map);
  const rules = new Map([...registry.worldRules].map(([id, row]) => [id, row.profile === 'traversal' ? { ...row, mode: 'active' as const } : row]));
  expect(residentGround({ ...registry, worldRules: rules }, map, () => water).obstacles!.length).toBeGreaterThan(map.obstacles!.length);
});
