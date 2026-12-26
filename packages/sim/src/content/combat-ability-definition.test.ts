import { describe, expect, it } from 'vitest';
import { loadBootstrapPackDefinitions } from './bootstrap-pack-loader.js';
import { parseCombatAbilityDefinition, parseContentDefinition } from './definitions.js';
import { parseEncounterDefinition, parseEnemyDefinition } from './outdoor-encounter-definition.js';
import { validateContentDefinitions } from './validate.js';

const sweep = { id: 'combat_ability:test_sweep', kind: 'combat_ability', schemaVersion: 1, name: 'Sweep', form: 'arc', reachTiles: 2, degrees: 120, windUpTicks: 14, activeTicks: 2, recoveryTicks: 14, cooldownTicks: 60, hit: { damagePermille: 1000 } };
const own = (id: string) => JSON.parse(JSON.stringify(loadBootstrapPackDefinitions().find(row => row.id === id))) as Record<string, unknown>;

describe('combat abilities as content', () => {
  it('reads a row and fixes the aim', () => {
    expect(parseContentDefinition('combat_ability', sweep)).toMatchObject({ form: 'arc', aim: 'target', hit: { damagePermille: 1000 } });
    expect(parseCombatAbilityDefinition({ ...sweep, form: 'ring' }).aim).toBe('self');
  });
  it.each([
    ['harm without half a second of warning', { windUpTicks: 9 }, /at least 10/u],
    ['a misspelt field', { reach: 3 }, /unknown field/u],
    ['a misspelt field within a part', { hit: { damage: 3 } }, /unknown field/u],
    ['a band without a width', { form: 'line' }, /needs widthTiles/u],
    ['a push over five tiles', { hit: { pushTiles: 5 } }, /pushTiles/u],
    ['a stone to hide behind that harms', { form: 'lob', widthTiles: 1, patch: { ground: 'rubble', ticks: 200, everyTicks: 200, shelter: true, damagePermille: 100 } }, /shelter/u],
    ['a safe middle as large as the ring', { form: 'ring', innerTiles: 2 }, /innerTiles/u],
    ['places that strike after the blow', { form: 'lob', widthTiles: 1, count: 3, everyTicks: 5, activeTicks: 10 }, /too short/u],
    ['a self ability that does nothing', { form: 'self', hit: undefined }, /needs self or summon/u],
    ['a shield without an end', { form: 'self', hit: undefined, self: { shieldPermille: 200 } }, /belong together/u],
  ])('refuses %s', (_what, change, message) => expect(() => parseCombatAbilityDefinition({ ...sweep, ...change })).toThrow(message));

  it('reads how an enemy fights, and leaves the old ones untouched', () => {
    const slime = own('enemy:ember_slime');
    expect(parseEnemyDefinition(slime)).toEqual(slime);
    const fighter = parseEnemyDefinition({ ...slime, rank: 'boss', abilities: ['combat_ability:test_sweep'], resist: { burning: 1000 }, group: { callTiles: 8, role: 'flank' },
      phases: [{ name: 'One', abilities: ['combat_ability:test_sweep'] }, { name: 'Two', enter: { healthBelowPermille: 500 }, abilities: ['combat_ability:test_sweep'], opens: 'combat_ability:test_sweep' }] });
    expect(fighter).toMatchObject({ rank: 'boss', resist: { burning: 1000 }, group: { role: 'flank' } });
    expect(() => parseEnemyDefinition({ ...slime, phases: [{ name: 'One', abilities: ['combat_ability:a'] }, { name: 'Two', abilities: ['combat_ability:a'] }] })).toThrow(/what begins it/u);
  });
  it('reads an arena and a certain elite', () => {
    const camp = own('encounter:cinder_ash_shore'), arena = { resetTicks: 160, healthPermillePerPlayer: 700, damagePermillePerPlayer: 80, mostPlayers: 6 };
    const [first, ...others] = camp.members as object[];
    const parsed = parseEncounterDefinition({ ...camp, arena, members: [{ ...first, elite: 'combat_ability:test_sweep' }, ...others] });
    expect(parsed.arena).toEqual(arena);
    expect(parsed.members[0]!.elite).toBe('combat_ability:test_sweep');
  });
  it('finds an ability or a helper that does not exist', () => {
    const slime = own('enemy:ember_slime'), problems = (rows: object[]) => validateContentDefinitions([
      ...loadBootstrapPackDefinitions().filter(row => !rows.some(changed => (changed as { id: string }).id === row.id)),
      ...rows.map(changed => parseContentDefinition((changed as { kind: string }).kind, changed)),
    ]).errors.filter(({ code }) => code === 'unresolved_reference').map(({ message }) => message);
    expect(problems([{ ...slime, abilities: ['combat_ability:test_sweep'] }])).toHaveLength(1);
    expect(problems([{ ...slime, abilities: ['combat_ability:test_sweep'] }, sweep])).toEqual([]);
    expect(problems([{ ...sweep, form: 'self', hit: undefined, summon: { enemy: 'enemy:nobody', count: 1, radiusTiles: 2, maximum: 1 } }])).toHaveLength(1);
  });
});
