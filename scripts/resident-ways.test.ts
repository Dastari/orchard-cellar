import { bootstrapContentRegistry, runtimeTraversalPolicy } from '@orchard/sim';
import { expect, it } from 'vitest';
import { residentGround } from '../packages/world/src/resident-route.js';
import { residentFaults, sampleGround } from './resident-ways.js';

// The ground is cut out of the island's real map; beds, goals, doors, the ferry and the feet of buildings come from the content of today.
// Make it anew with `npx tsx scripts/resident-ways.ts <map.json> --save` when the map moved a place residents go to.
const registry = bootstrapContentRegistry(), { map, water, sources } = sampleGround();

it('lets every resident reach work, meals and rest from bed, and bed again', () => {
  const { people, faults } = residentFaults(registry, residentGround(registry, map, () => water), sources);
  expect(people).toBe(16);
  expect(faults).toEqual([]);
}, 60_000);

it('would notice a dock that counts as a wall', () => {
  const shut = residentFaults(registry, { ...map, obstacles: [...map.obstacles!, ...water.obstacles!] }).faults;
  expect(new Set(shut.map(({ who }) => who))).toEqual(new Set(['farmer_bob', 'marlow', 'fisherman_fin', 'delve_quartermaster']));
}, 60_000);

it('takes what is solid only for boats into account once the abilities of the traversal policy decide', () => {
  expect(runtimeTraversalPolicy(registry)?.mode).toBe('shadow');
  expect(residentGround(registry, map, () => water)).toBe(map);
  const rules = new Map([...registry.worldRules].map(([id, row]) => [id, row.profile === 'traversal' ? { ...row, mode: 'active' as const } : row]));
  expect(residentGround({ ...registry, worldRules: rules }, map, () => water).obstacles!.length).toBeGreaterThan(map.obstacles!.length);
});
