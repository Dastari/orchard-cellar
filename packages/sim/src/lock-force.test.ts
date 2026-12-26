import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './index.js';
import { parseWeaponKindFields } from './content/weapon-kind-definition.js';
import { breaksLocks, CRACKS_STAY_TICKS, cracksNow, forceWear, lockForce } from './lock-force.js';

const registry = bootstrapContentRegistry(), hammers = [...registry.items.values()].filter(({ combat }) => combat?.kind === 'weapon_kind:great_hammer').map(({ id }) => id.slice('item:'.length));
describe('breaking a lock open', () => {
  it('needs more strength, more blows and more noise the better the lock', () => {
    expect(hammers).toContain('iron_sledge');
    for (const hammer of hammers) expect((['iron', 'brass', 'steel'] as const).map(lock => lockForce(registry, hammer, lock)))
      .toEqual([{ strength: 12, blows: 3, noiseTiles: 10 }, { strength: 15, blows: 5, noiseTiles: 12 }, { strength: 18, blows: 8, noiseTiles: 14 }]);
  });
  it('works with nothing but a great hammer', () => {
    expect([...registry.items.keys()].map(id => id.slice('item:'.length)).filter(kind => breaksLocks(registry, kind)).sort()).toEqual([...hammers].sort());
    expect([lockForce(registry, 'empty', 'iron'), lockForce(registry, 'axe', 'iron')]).toEqual([null, null]);
  });
  it('counts the blows at one lock, and forgets them a minute after the last', () => {
    const row = { lock: 'here', cracks: 2, struckTick: 100n }, stays = BigInt(CRACKS_STAY_TICKS);
    expect([cracksNow(row, 'here', 100n), cracksNow(row, 'here', 100n + stays), cracksNow(row, 'here', 101n + stays), cracksNow(row, 'there', 100n), cracksNow(null, 'here', 100n)]).toEqual([2, 2, 0, 0, 0]);
  });
  it('wears the tool like ten blows for each lock, however many it takes', () => {
    for (const blows of [1, 3, 5, 8]) expect(Array.from({ length: blows }, (_, at) => forceWear(at + 1, blows)).reduce((sum, wear) => sum + wear, 0)).toBe(10);
    expect([forceWear(1, 5), forceWear(1, 3)]).toEqual([2, 3]);
  });
  it('is refused in the content for a lock that is not known or never gives', () => {
    const { blows } = registry.weaponKinds.get('weapon_kind:great_hammer')!, kind = (force: unknown) => () => parseWeaponKindFields({ name: 'A', note: 'B', hands: 2, blows, force }), good = { strength: 12, blows: 3, noiseTiles: 10 };
    expect(kind({ iron: good })()).toMatchObject({ force: { iron: good } });
    expect(kind({ warded: good })).toThrow(); expect(kind({ iron: { ...good, blows: 0 } })).toThrow(); expect(kind({ iron: { strength: 12, blows: 3 } })).toThrow();
  });
});
