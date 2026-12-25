import { describe, expect, it } from 'vitest';
import { campGrounds, campRecoveryAt, parseCampGround, policyWithCamps, type CampWithGround } from './camp-ground.js';
import { CombatRegionPolicy, type CombatRegion } from './combat-regions.js';

const island: CombatRegion = { id: 'island', spaceId: 0, minX: 500, minY: 0, maxX: 600, maxY: 100, policy: 'hostile' };
const camp = (id: string, tileX: number, ground = true): CampWithGround => ({ id, tileX, tileY: 50, radiusTiles: 6, ...(ground ? { ground: { marginTiles: 3, recovery: { tileX: tileX + 20, tileY: 50 } } } : {}) });

describe('the ground of a camp', () => {
  it('makes the square of the camp a fighting ground and leaves everything else peaceful', () => {
    const policy = policyWithCamps(new CombatRegionPolicy([island]), {}, () => [camp('road', 100)]);
    expect(policy.allowsHostileDamage({ spaceId: 0, tileX: 100, tileY: 50 })).toBe(true);
    expect(policy.allowsHostileDamage({ spaceId: 0, tileX: 109.9, tileY: 50 })).toBe(true);
    expect(policy.allowsHostileDamage({ spaceId: 0, tileX: 110.1, tileY: 50 })).toBe(false);
    expect(policy.allowsHostileDamage({ spaceId: 7, tileX: 100, tileY: 50 })).toBe(false);
    expect(policy.allowsHostileDamage({ spaceId: 0, tileX: 550, tileY: 50 })).toBe(true);
  });
  it('gives the same policy for the same map and content, and the map its own when no camp has a ground', () => {
    const map = new CombatRegionPolicy([island]), content = {};
    expect(policyWithCamps(map, content, () => [camp('road', 100)])).toBe(policyWithCamps(map, content, () => []));
    expect(policyWithCamps(map, {}, () => [camp('old', 100, false)])).toBe(map);
  });
  it('leaves out a ground that touches the map, another camp or its own place of recovery', () => {
    expect(campGrounds([island], [camp('a', 495), camp('b', 100), camp('c', 110), camp('d', 200)]).map(({ id }) => id)).toEqual(['camp-b', 'camp-d']);
    expect(campGrounds([], [{ ...camp('e', 100), ground: { marginTiles: 3, recovery: { tileX: 104, tileY: 50 } } }])).toEqual([]);
  });
  it('knows where somebody wakes who is knocked out there', () => {
    expect(campRecoveryAt([camp('road', 100)], { spaceId: 0, tileX: 101.5, tileY: 50 })).toEqual({ tileX: 120, tileY: 50 });
    expect(campRecoveryAt([camp('road', 100)], { spaceId: 0, tileX: 130, tileY: 50 })).toBeUndefined();
  });
  it('refuses a margin that would let an enemy step off the ground, and misspelt fields', () => {
    expect(() => parseCampGround({ marginTiles: 2, recovery: { tileX: 1, tileY: 1 } })).toThrow('marginTiles');
    expect(() => parseCampGround({ marginTiles: 3, recovery: { tileX: 1, tileY: 1, z: 1 } })).toThrow('recovery.z');
  });
});
