import { describe, expect, it } from 'vitest';
import { arenaGrowth, shareThresholdCenti } from './encounter-arena.js';
import { damageOutdoorEncounter, newOutdoorEncounter } from './outdoor-encounters.js';

describe('a fight for one to six', () => {
  const arena = { resetTicks: 160, healthPermillePerPlayer: 700, damagePermillePerPlayer: 80, mostPlayers: 6 };
  it('grows for each player after the first, up to its most', () => {
    expect([1, 2, 6, 9].map(players => arenaGrowth(arena, players))).toEqual([
      { healthPermille: 1000, damagePermille: 1000 }, { healthPermille: 1700, damagePermille: 1080 },
      { healthPermille: 4500, damagePermille: 1400 }, { healthPermille: 4500, damagePermille: 1400 }]);
    expect(arenaGrowth(undefined, 6)).toEqual({ healthPermille: 1000, damagePermille: 1000 });
  });
  it('asks a twentieth of up to six, and less of each when more came', () => {
    expect([1, 6, 12, 60].map(many => shareThresholdCenti(100_000, many))).toEqual([5_000, 5_000, 2_500, 500]);
    expect(shareThresholdCenti(500, 1)).toBe(100);
  });
  it('pays everybody of twelve who did their part', () => {
    let state = newOutdoorEncounter('great-one', 120_000, { revision: '1', combatExperience: 50, drops: [] }, 7), grants: readonly unknown[] = [];
    // Each does 1/24 or 1/8: the small part is below a twentieth, and still counts among twelve.
    const parts = Array.from({ length: 12 }, (_, index) => [`player${index}`, index < 6 ? 5_000 : 15_000] as const);
    for (const [who, damage] of parts) { const result = damageOutdoorEncounter(state, who, damage, 10n, 100n); state = result.state; grants = result.completion?.grants ?? grants; }
    expect(grants).toHaveLength(12);
  });
});
