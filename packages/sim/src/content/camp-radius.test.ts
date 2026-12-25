import { expect, it } from 'vitest';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { LEAST_LEVEL_CAMP_TILES } from './camp-radius.js';
import { parseZoneDefinition } from './definitions.js';
import { validateContentDefinitions } from './validate.js';

const all = bootstrapContentDefinitions();
const camp = all.find(row => row.kind === 'encounter' && row.retired !== true && row.radiusTiles < LEAST_LEVEL_CAMP_TILES)!;
if (camp?.kind !== 'encounter') throw new Error('a small camp without levels is needed here');
const enemy = camp.members[0]!.enemy;
const refused = (change: object, more: Parameters<typeof validateContentDefinitions>[0] = [], levels = false, authored: 'all' | ReadonlySet<string> = 'all', kind: 'errors' | 'warnings' = 'errors') => validateContentDefinitions([...all.map(row => row.id === camp.id ? { ...camp, ...change }
  : row.kind === 'enemy' && row.id === enemy ? (({ level: _none, ...rest }) => levels ? { ...rest, level: 7 } : rest)(row) : row), ...more] as typeof all, { authoredIds: authored })[kind]
  .filter(({ definitionId, path, message }) => definitionId === camp.id && path === 'radiusTiles' && message.includes('levels needs a radius')).map(({ message }) => message.split('come from ')[1]);
const zone = parseZoneDefinition({ id: 'zone:test_land', kind: 'zone', schemaVersion: 1, name: 'Test land', space: 'space:island', levels: [4, 6], biome: 'moor',
  areas: [[[camp.tileX - 3, camp.tileY - 3], [camp.tileX + 3, camp.tileY - 3], [camp.tileX + 3, camp.tileY + 3], [camp.tileX - 3, camp.tileY + 3]]] });

it('a small camp is fine as long as nothing in it has a level', () => { expect(refused({})).toEqual([]); });
it('a camp with levels must be wide enough that nobody runs past it, wherever its levels come from', () => {
  expect(refused({ levels: [5, 7], radiusTiles: LEAST_LEVEL_CAMP_TILES - 1 })).toEqual([camp.id]);
  expect(refused({ levels: [5, 7], radiusTiles: LEAST_LEVEL_CAMP_TILES })).toEqual([]);
  expect(refused({}, [zone])).toEqual(['zone:test_land']);
  expect(refused({}, [], true)).toEqual([enemy]);
});
it('what was published before only warns, until the camp or what gives it levels is edited', () => {
  const old = new Set<string>();
  expect([refused({}, [zone], false, old), refused({}, [zone], false, old, 'warnings')]).toEqual([[], ['zone:test_land']]);
  for (const edited of ['zone:test_land', camp.id]) expect(refused({}, [zone], false, new Set([edited])), edited).toEqual(['zone:test_land']);
});
