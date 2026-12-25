import { expect, it } from 'vitest';
import { bootstrapContentRegistry, delveLootId, rollLoot, type DelveTheme } from './index.js';

const registry = bootstrapContentRegistry();
const FOUND: Readonly<Record<DelveTheme, string>> = { ice: 'winterhide', drowned: 'marsh_oilskin', caps: 'marsh_oilskin', roots: 'rangers_green', volcanic: 'dune_scale', sands: 'dune_scale', cave: 'crystal_plate', dungeon: 'black_bulwark' };
const finds = (theme: DelveTheme, what: 'chest' | 'guardian', rolls: number): string[] => Array.from({ length: rolls }, (_, roll) => rollLoot(registry.loots, { lootId: delveLootId(theme, what), seedParts: ['clothes', theme, what, roll] }).drops.map(({ itemKind }) => `item:${itemKind}`)).flat();

it.each(Object.entries(FOUND) as [DelveTheme, string][])('lets the ground "%s" give the clothes %s, and no others', (theme, set) => {
  const pieces = registry.gearSets.get(`gear_set:${set}`)!.pieces, sewn = [...registry.gearSets.values()].flatMap(one => one.pieces) as readonly string[];
  for (const what of ['guardian', 'chest'] as const) expect(new Set(finds(theme, what, 1_500).filter(kind => sewn.includes(kind)))).toEqual(new Set(pieces));
});
it('gives them seldom: a guardian oftener than a chest', () => {
  const pieces = registry.gearSets.get('gear_set:winterhide')!.pieces as readonly string[], share = (what: 'chest' | 'guardian'): number => finds('ice', what, 3_000).filter(kind => pieces.includes(kind)).length / 3_000;
  expect(share('guardian')).toBeGreaterThan(.12); expect(share('guardian')).toBeLessThan(.22); expect(share('chest')).toBeGreaterThan(.04); expect(share('chest')).toBeLessThan(.1);
});
