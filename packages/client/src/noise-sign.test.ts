import { FARM_LAND_GROUNDS } from '@orchard/sim/farm-land-rules';
import { footstep, MAP_BIOME_IDS, noiseReach, STEP_GROUND } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { LOUD_SHOWN_MS, OwnNoise, type OwnDeeds } from './noise-sign.js';

const still = { moving: false, low: true, actionKind: 'none', actionStartedTick: 0n }, TILE = 256;
const deeds: OwnDeeds = { tick: 1_000n, running: false, ridesHorse: false, picksLock: false, surface: 'meadow', space: 0, plant: null, raining: false, casts: [] };

describe('how loud one is oneself', () => {
  const now = (own: Partial<typeof still>, more: Partial<OwnDeeds> = {}) => { const { reach, loud } = new OwnNoise().observe({ ...still, ...own }, { ...deeds, ...more }, 0); return [reach / TILE, loud]; };
  it('follows the rule of the world: pace, ground, rain, spells and picks', () => {
    expect([now({}), now({ moving: true }), now({ moving: true }, { surface: 'stone' }), now({ moving: true, low: false }), now({ moving: true, low: false }, { raining: true })])
      .toEqual([[0, false], [1, false], [1.6015625, false], [3, false], [1.5, false]]);
    expect([now({}, { casts: [{ release: 0n }] }), now({}, { picksLock: true }), now({ moving: true, low: false }, { ridesHorse: true })]).toEqual([[6, false], [2, false], [8, false]]);
  });
  it('walks from one surface to the next with the reach of the step that plays', () => {
    const noise = new OwnNoise(), walked = new Set<string>();
    const surfaces = [...MAP_BIOME_IDS, ...FARM_LAND_GROUNDS, 'wood', 'boardwalk', 'carpet', 'oak_bridge', 'stone_bridge', 'dirt', 'stone', 'snow', 'moss'];
    for (const [i, surface] of surfaces.entries()) {
      const { ground } = footstep(surface);
      walked.add(ground);
      for (const low of [true, false]) {
        const sign = noise.observe({ ...still, moving: true, low }, { ...deeds, surface }, i * 50);
        expect(sign.reach, surface).toBe(noiseReach(low ? 'low' : 'walk', { ground }));
      }
    }
    expect([...walked].sort()).toEqual(Object.keys(STEP_GROUND).sort());
  });
  it('shows the rustle even after stopping, but never carries it through a door', () => {
    const noise = new OwnNoise();
    const listen = (tick: bigint, plant: OwnDeeds['plant'], space = 0) => noise.observe(still, { ...deeds, tick, plant, space }, 0).reach;
    expect([listen(0n, null), listen(1n, 'bush'), listen(10n, 'bush'), listen(11n, 'bush'), listen(12n, null), listen(13n, null, 1)])
      .toEqual([0, 2 * TILE, 2 * TILE, 0, 2 * TILE, 0]);
  });
  it('is loud after a blow and a hook, and stays so for a second', () => {
    expect([now({}, { threwTick: 1_000n }), now({}, { threwTick: 900n })]).toEqual([[12, true], [0, false]]);
    const noise = new OwnNoise(), axe = { ...still, low: false, actionKind: 'swing_axe', actionStartedTick: 995n };
    expect(noise.observe(axe, deeds, 5_000)).toEqual({ reach: 10 * TILE, loud: true });
    expect(noise.observe(still, deeds, 5_000 + LOUD_SHOWN_MS - 1)).toEqual({ reach: 10 * TILE, loud: true });
    expect(noise.observe(still, deeds, 5_000 + LOUD_SHOWN_MS)).toEqual({ reach: 0, loud: false });
  });
  it('stands still while one chops, mines, hammers or saws on, and goes a second after the last blow', () => {
    for (const [actionKind, every] of [['swing_axe', 8], ['swing_pickaxe', 10], ['swing_axe', 28], ['work_hammer', 1_000], ['work_saw', 1_000]] as const) {
      const noise = new OwnNoise(), seen = new Set<string>(); let last = 0;
      for (let tick = 0; tick < 200; tick += 1) {
        const started = Math.floor(tick / every) * every;
        // Between two blows the row still names the last one.
        const { reach, loud } = noise.observe({ ...still, low: false, actionKind, actionStartedTick: BigInt(started) }, { ...deeds, tick: BigInt(tick) }, tick * 50);
        seen.add(`${reach / TILE} ${loud}`); last = tick;
      }
      expect([...seen], `${actionKind} ${every}`).toEqual(['10 true']);
      expect(noise.observe({ ...still, low: false }, { ...deeds, tick: BigInt(last + 21) }, (last + 21) * 50).loud).toBe(false);
    }
  });
});
