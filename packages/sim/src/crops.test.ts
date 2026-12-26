import { describe, expect, it } from 'vitest';
import {
  AUTHORED_CROP_DEFINITIONS,
  CROP_DEFINITIONS,
  CROP_KINDS,
  CROP_WATERING_TICKS,
  EMPTY_TOPSIDE_SOIL_DECAY_TICKS,
  cropDefinition,
  cropDefinitionForSeed,
  cropStoredKindForSeed,
  cropGrowingTimeBetween,
  cropGrowthAt,
  strawRefusal,
  winterCover,
  cropPlantingRefusal,
  moonIsUpAt,
  ticksUntilMoonlit,
  cropSeasonalGrowthBetween,
  emptySoilDecayAtTick,
  emptySoilDecayDue,
  isCropKind,
  rainWateringDue,
  isCropSeedKind,
  wateredGrowthBetween,
  type CropKind,
} from './crops.js';
import { changedPace } from './calendar-pace.js';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { buildContentRegistry } from './content/registry.js';
import { runtimeCropDefinition, runtimeCropDefinitionForSeed } from './content/runtime.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { AUTHORITY_TICKS_PER_DAY, DAYS_PER_SEASON } from './time.js';

describe('crop catalogue', () => {
  it('covers the 22 standard crop groups and maps every seed back to its crop', () => {
    expect(CROP_DEFINITIONS).toHaveLength(22);
    expect(new Set(CROP_DEFINITIONS.map(({ kind }) => kind)).size).toBe(22);
    for (const definition of CROP_DEFINITIONS) {
      expect(cropDefinition(definition.kind)).toBe(definition);
      expect(cropDefinitionForSeed(definition.seedItemKind)).toBe(definition);
    }
  });

  it('preserves licensed source-sheet order from authored metadata', () => {
    expect(CROP_KINDS).toEqual([
      'wheat', 'tomato', 'carrot', 'turnip', 'corn', 'pumpkin', 'parsley', 'cabbage',
      'cucumber', 'hot_pepper', 'red_pepper', 'yellow_pepper', 'green_pepper',
      'watermelon', 'sunflower', 'garlic', 'potato', 'strawberry', 'beetroot',
      'onion', 'leek', 'grape',
    ]);
  });

  it('runs an arbitrary active-registry crop and seed without a compiled literal union', () => {
    const base = bootstrapContentRegistry();
    const wheat = base.crops.get('crop:wheat')!;
    const wheatSeed = base.items.get('item:wheat_seeds')!;
    const wheatHarvest = base.items.get('item:wheat')!;
    const arbitraryKind: CropKind = 'moon_melon';
    const rows = [
      ...bootstrapContentRows(),
      {
        id: 'item:moon_melon_pips', kind: 'item', slug: 'moon_melon_pips',
        json: JSON.stringify({
          ...wheatSeed, id: 'item:moon_melon_pips', displayName: 'Moon Melon Pips',
          icon: { asset: 'item_cf_moon_melon_pips' }, tags: ['item.seed', 'seed.moon_melon'],
        }),
      },
      {
        id: 'item:moon_melon', kind: 'item', slug: 'moon_melon',
        json: JSON.stringify({
          ...wheatHarvest, id: 'item:moon_melon', displayName: 'Moon Melon',
          icon: { asset: 'item_cf_crop_moon_melon' }, tags: ['item.crop', 'item.food', 'crop.moon_melon'],
        }),
      },
      {
        id: 'crop:moon_melon', kind: 'crop', slug: 'moon_melon',
        json: JSON.stringify({
          ...wheat, id: 'crop:moon_melon', sourceSheetOrder: 99,
          displayName: 'Moon Melon', seedItem: 'item:moon_melon_pips',
          harvestItem: 'item:moon_melon', asset: 'crop_cf_moon_melon',
          signAsset: 'sign_cf_crop_moon_melon', growthTicks: '120', harvestQuantity: 4,
        }),
      },
    ];
    const built = buildContentRegistry(rows);
    expect(built.report.valid).toBe(true);
    const definition = runtimeCropDefinition(built.registry, arbitraryKind);
    expect(definition).toMatchObject({
      kind: arbitraryKind,
      seedItemKind: 'moon_melon_pips',
      harvestItemKind: 'moon_melon',
      growthTicks: 120n,
      harvestQuantity: 4,
    });
    expect(runtimeCropDefinitionForSeed(built.registry, 'moon_melon_pips')).toBe(definition);
    expect(cropGrowthAt(definition!, 0n, 10n, 10n, 130n)).toMatchObject({
      growthTicks: 120n, mature: true, stage: 3,
    });
  });

  it('keeps the live farming loop between 8 and 30 real minutes', () => {
    const minuteTicks = BigInt(60 * AUTHORITY_HZ);
    const durations = CROP_DEFINITIONS.map(({ growthTicks }) => growthTicks);
    expect(durations.every((ticks) => ticks >= 8n * minuteTicks)).toBe(true);
    expect(durations.every((ticks) => ticks <= 30n * minuteTicks)).toBe(true);
    expect(cropDefinition('parsley')?.growthTicks).toBe(8n * minuteTicks);
    expect(cropDefinition('grape')?.growthTicks).toBe(30n * minuteTicks);
  });

  it('has something to grow outdoors in winter: leek, cabbage, garlic and rye, and nothing else but a quest\'s own', () => {
    expect(AUTHORED_CROP_DEFINITIONS.filter(({ seasonless }) => seasonless === true).map(({ kind }) => kind).sort()).toEqual(['bob_fast_strawberry', 'cabbage', 'garlic', 'leek', 'rye']);
  });

  it('gives Bob\'s quest seed a one-water, thirty-second strawberry crop', () => {
    const definition = AUTHORED_CROP_DEFINITIONS.find(({ tags }) => tags?.includes('crop.quest')) ?? null;
    const seedItemKind = definition?.seedItemKind ?? '';
    expect(definition).toMatchObject({
      harvestItemKind: 'strawberry',
      assetKey: 'crop_cf_strawberry',
      harvestQuantity: 3,
      seasonless: true,
      tags: ['crop.quest'],
    });
    expect(definition?.growthTicks).toBe(BigInt(30 * AUTHORITY_HZ));
    if (definition === null) throw new Error('missing fast strawberry definition');
    expect(cropDefinitionForSeed(seedItemKind)).toBe(definition);
    expect(cropStoredKindForSeed(seedItemKind, definition)).toBe(definition.kind);
    expect(cropDefinition(definition.kind)).toStrictEqual(definition);
    expect(AUTHORED_CROP_DEFINITIONS).toHaveLength(32);
    expect(isCropKind(definition.kind)).toBe(false);
    expect(isCropSeedKind(seedItemKind)).toBe(false);
  });
});

describe('water-gated crop growth', () => {
  const wheat = cropDefinition('wheat')!;
  const grape = cropDefinition('grape')!;

  it('advances only inside the watering window', () => {
    expect(wateredGrowthBetween(100n, 200n, 150n, 25n)).toBe(25n);
    expect(wateredGrowthBetween(200n, 300n, 150n, 25n)).toBe(0n);
  });

  it('pauses after water expires and resumes from settled progress', () => {
    const paused = cropGrowthAt(grape, 0n, 100n, 100n, 100n + CROP_WATERING_TICKS + 500n);
    expect(paused.growthTicks).toBe(CROP_WATERING_TICKS);
    expect(paused.watered).toBe(false);

    const resumedAt = 100n + CROP_WATERING_TICKS + 500n;
    const resumed = cropGrowthAt(grape, paused.growthTicks, resumedAt, resumedAt, resumedAt + 100n);
    expect(resumed.growthTicks).toBe(CROP_WATERING_TICKS + 100n);
    expect(resumed.watered).toBe(true);
  });

  it('does not treat the zero timestamp on never-watered soil as a watering window', () => {
    const dry = cropGrowthAt(wheat, 0n, 0n, 0n, 100n, false);
    expect(dry.growthTicks).toBe(0n);
    expect(dry.watered).toBe(false);
  });

  it('derives continuous offline growth while a sprinkler covers the tile', () => {
    const automated = cropGrowthAt(wheat, 0n, 1_000n, 0n, 1_250n, false, true);
    expect(automated.growthTicks).toBe(250n);
    expect(automated.watered).toBe(true);
    expect(automated.wateredUntilTick).toBe(1_250n + CROP_WATERING_TICKS);
  });

  it('clamps mature crops to the final visual stage', () => {
    const mature = cropGrowthAt(wheat, wheat.growthTicks, 0n, 0n, 0n);
    expect(mature).toMatchObject({ progress: 1, stage: 3, mature: true });
    expect(mature.remainingTicks).toBe(0n);
  });
});

describe('rain watering', () => {
  const sweep = BigInt(AUTHORITY_TICKS_PER_DAY / 24);

  it('tops up dry tiles and tiles whose window lapses before the next sweep', () => {
    const now = 10_000n;
    expect(rainWateringDue({ watered: false, wateredAtTick: 0n }, now, sweep)).toBe(true);
    // Watered long enough ago that the window closes within this shower's hour.
    expect(rainWateringDue(
      { watered: true, wateredAtTick: now + sweep - CROP_WATERING_TICKS }, now, sweep,
    )).toBe(true);
    // Still comfortably wet: the shower writes nothing.
    expect(rainWateringDue({ watered: true, wateredAtTick: now }, now, sweep)).toBe(false);
    expect(rainWateringDue(
      { watered: true, wateredAtTick: now + sweep - CROP_WATERING_TICKS + 1n }, now, sweep,
    )).toBe(false);
  });

  it('respects the crop\'s own shorter watering window', () => {
    const now = 10_000n;
    const soil = { watered: true, wateredAtTick: now - 100n };
    expect(rainWateringDue(soil, now, sweep)).toBe(false);
    expect(rainWateringDue(soil, now, sweep, 50n)).toBe(true);
  });

  it('settles the lapsed window before a fresh stamp so no growth is lost', () => {
    const grape = cropDefinition('grape')!;
    const wateredAt = 1_000n;
    const rainTick = wateredAt + CROP_WATERING_TICKS + 500n;
    const settled = cropGrowthAt(grape, 0n, wateredAt, wateredAt, rainTick);
    expect(settled.growthTicks).toBe(CROP_WATERING_TICKS);
    // Re-stamping after settling continues from the earned progress.
    const afterRain = cropGrowthAt(grape, settled.growthTicks, rainTick, rainTick, rainTick + 200n);
    expect(afterRain.growthTicks).toBe(CROP_WATERING_TICKS + 200n);
    // Stamping without settling first would have discarded that whole window.
    expect(cropGrowthAt(grape, 0n, wateredAt, rainTick, rainTick + 200n).growthTicks).toBe(200n);
  });
});

describe('season-gated crop growth', () => {
  const seasonTicks = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON);
  const winterStarts = seasonTicks * 3n;

  it('counts spring through autumn but pauses throughout winter', () => {
    expect(cropSeasonalGrowthBetween(100n, 250n)).toBe(150n);
    expect(cropSeasonalGrowthBetween(winterStarts + 100n, winterStarts + 250n)).toBe(0n);
    expect(cropSeasonalGrowthBetween(winterStarts - 100n, winterStarts + 100n)).toBe(100n);
  });

  it('lets greenhouse crops grow continuously through winter', () => {
    expect(cropSeasonalGrowthBetween(winterStarts + 100n, winterStarts + 250n, true)).toBe(150n);
  });

  it('reports outdoor winter dormancy while greenhouse crops remain active', () => {
    const wheat = cropDefinition('wheat')!;
    const plantedTick = winterStarts + 100n;
    const outdoor = cropGrowthAt(wheat, 0n, plantedTick, 0n, plantedTick + 200n, false, true);
    const greenhouse = cropGrowthAt(wheat, 0n, plantedTick, 0n, plantedTick + 200n, false, true, 0n, true);

    expect(outdoor).toMatchObject({ growthTicks: 0n, inSeason: false });
    expect(greenhouse).toMatchObject({ growthTicks: 200n, inSeason: true });
  });

  it('grows at half speed in winter under straw, and at full speed again in spring', () => {
    const year = seasonTicks * 4n;
    expect(cropSeasonalGrowthBetween(winterStarts + 100n, winterStarts + 300n, 'straw')).toBe(100n);
    expect(cropSeasonalGrowthBetween(winterStarts - 100n, winterStarts + 100n, 'straw')).toBe(150n);
    expect(cropSeasonalGrowthBetween(year - 100n, year + 100n, 'straw')).toBe(150n);
    // A day of 200 minutes: half of the real time counts too.
    const paces = changedPace(winterStarts, 0n, 200);
    expect(Number(cropGrowingTimeBetween(paces, 0n, 24_000n, 'straw'))).toBeCloseTo(12_000, -2);
    const wheat = cropDefinition('wheat')!, from = winterStarts + 100n;
    const under = (strawAtTick: bigint) => cropGrowthAt(wheat, 0n, from, 0n, from + 200n, false, true, 0n, winterCover(false, { strawAtTick }));
    expect(under(0n)).toMatchObject({ growthTicks: 0n, inSeason: false, slowed: false });
    expect(under(from)).toMatchObject({ growthTicks: 100n, inSeason: true, slowed: true });
    expect(cropGrowthAt(wheat, 0n, 100n, 0n, 300n, false, true, 0n, 'straw')).toMatchObject({ growthTicks: 200n, slowed: false });
  });

  it('refuses straw where it would be wasted', () => {
    const wheat = cropDefinition('wheat')!;
    expect(strawRefusal(wheat, { strawAtTick: 0n }, false, false)).toBeNull();
    expect(strawRefusal(wheat, { strawAtTick: 5n }, false, false)).toBe('bed_already_covered');
    expect(strawRefusal(wheat, {}, false, true)).toBe('crop_already_mature');
    expect(strawRefusal(wheat, {}, true, false)).toBe('crop_needs_no_straw');
    expect(strawRefusal(cropDefinition('leek')!, {}, false, false)).toBe('crop_needs_no_straw');
  });

  it('keeps Bob\'s fast quest strawberries active outdoors during winter', () => {
    const definition = AUTHORED_CROP_DEFINITIONS.find(({ tags }) => tags?.includes('crop.quest'))!;
    const plantedTick = winterStarts + 100n;
    expect(cropGrowthAt(
      definition, 0n, plantedTick, plantedTick, plantedTick + 200n,
    )).toMatchObject({ growthTicks: 200n, inSeason: true });
  });
});

describe('the herbs for spells', () => {
  const registry = bootstrapContentRegistry(), day = BigInt(AUTHORITY_TICKS_PER_DAY);
  const herb = (kind: string) => runtimeCropDefinition(registry, kind)!;
  const grown = (kind: string, from: bigint, to: bigint) => cropGrowthAt(herb(kind), 0n, from, from, to, false, true, 0n);
  it('knows the moon from 21:00 to 5:00', () => {
    const at = (hour: number) => (day * BigInt((hour + 18) % 24)) / 24n;
    expect([at(6), at(20), at(21), at(0), at(4), at(5)].map(moonIsUpAt)).toEqual([false, false, true, true, true, false]);
  });
  it('lets Moonwort grow in moonlight only, ripening in 5 real minutes of night', () => {
    expect(grown('moonwort', 0n, day / 2n)).toMatchObject({ growthTicks: 0n, asleep: true, mature: false });
    // 21:00 is day * 15 / 24; 3.5 real minutes later (4200 ticks) it is 70% grown (stage 2).
    const moonRise = (day * 15n) / 24n;
    expect(grown('moonwort', 0n, moonRise + 4_200n)).toMatchObject({ asleep: false, mature: false, stage: 2 });
    expect(grown('moonwort', 0n, moonRise + 6_000n)).toMatchObject({ mature: true });
    // By day Fireleaf grows immediately up to its cap.
    expect(grown('fireleaf', 0n, 6_000n).growthTicks).toBe(6_000n);
  });
  it.each([[0n, 1n], [0n, 6_000n], [0n, 6_001n], [day * 22n / 24n, 750n], [day * 22n / 24n, 751n], [day - 1n, 13_000n]])('finds the hour at which so much moonlight has passed (%s, %s)', (from, ticks) => {
    const wait = ticksUntilMoonlit(from, ticks);
    expect(cropSeasonalGrowthBetween(from, from + wait, true, true)).toBe(ticks);
    expect(cropSeasonalGrowthBetween(from, from + wait - 1n, true, true)).toBe(ticks - 1n);
  });
  it('wants Graveroot in the cellar and everything else in daylight', () => {
    expect([cropPlantingRefusal(herb('graveroot'), true), cropPlantingRefusal(herb('graveroot'), false)]).toEqual([null, 'crop_needs_darkness']);
    for (const other of [herb('moonwort'), herb('wheat'), null]) expect([cropPlantingRefusal(other, false), cropPlantingRefusal(other, true)]).toEqual([null, 'crop_needs_daylight']);
  });
  it('makes no money with a herb beyond the work: seeds cost 10, a harvest brings 12', () => {
    for (const kind of ['fireleaf', 'moonwort', 'graveroot']) {
      const { harvestQuantity, harvestSellPriceBronze, seedBuyPriceBronze } = herb(kind);
      expect([seedBuyPriceBronze, harvestQuantity * harvestSellPriceBronze]).toEqual([10, 12]);
    }
  });
});

describe('empty overworld soil decay', () => {
  it('gives newly tilled soil seven game days of grace', () => {
    expect(emptySoilDecayAtTick(100n, 0n)).toBe(100n + EMPTY_TOPSIDE_SOIL_DECAY_TICKS);
  });

  it('restarts the grace period from the newest watering or empty-soil refresh', () => {
    expect(emptySoilDecayAtTick(100n, 250n)).toBe(250n + EMPTY_TOPSIDE_SOIL_DECAY_TICKS);
    expect(emptySoilDecayAtTick(300n, 250n)).toBe(300n + EMPTY_TOPSIDE_SOIL_DECAY_TICKS);
  });

  it('decays exactly at the deadline only while the tile is empty', () => {
    expect(emptySoilDecayDue(699n, 700n, false)).toBe(false);
    expect(emptySoilDecayDue(700n, 700n, false)).toBe(true);
    expect(emptySoilDecayDue(900n, 700n, true)).toBe(false);
  });
});
