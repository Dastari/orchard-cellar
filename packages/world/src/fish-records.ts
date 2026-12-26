import { fishGrams, fishingHour as fishingHourAt, isWeatherMode, nextFishRecord, type ContentRegistry, type FishingHour, type SkillCheckSeedPart } from '@orchard/sim';
import type { Identity } from 'spacetimedb';
import type { WorldReducerContext } from './index.js';

/** What everybody has caught of the fish with a weight, for the Angler's Notebook. The rules are in `@orchard/sim` (`fish-kinds.ts`). */

type Database = Pick<WorldReducerContext['db'], 'fish_record' | 'heaviest_fish'>;

/** Season, night and rain as everybody sees them now. */
export function fishingHour(ctx: Pick<WorldReducerContext, 'db'>, calendarTick: bigint, dayMinutes: number): FishingHour {
  const mode = ctx.db.world_environment.id.find(0)?.weatherMode ?? 'auto';
  return fishingHourAt(calendarTick, isWeatherMode(mode) ? mode : 'auto', dayMinutes);
}

/** Weighs the fish of one catch and writes down what is new. Fish without a weight are only fish. */
export function weighCatch(ctx: { readonly db: Database; readonly timestamp: WorldReducerContext['timestamp'] }, registry: ContentRegistry, identity: Identity,
  drops: readonly { readonly itemKind: string }[], seedParts: readonly SkillCheckSeedPart[]): void {
  for (const { itemKind } of drops) {
    const fish = registry.items.get(`item:${itemKind}`)?.fish; if (fish === undefined) continue;
    const id = `${identity.toHexString()}/${itemKind}`, old = ctx.db.fish_record.id.find(id), next = nextFishRecord(old, fishGrams(fish, [...seedParts, itemKind]));
    if (old === null) ctx.db.fish_record.insert({ id, identity, itemKind, ...next, firstMicros: ctx.timestamp.microsSinceUnixEpoch });
    else ctx.db.fish_record.id.update({ ...old, ...next });
    // Who was there first keeps the place: the next one has to be heavier.
    const best = ctx.db.heaviest_fish.itemKind.find(itemKind), mine = { itemKind, identity, grams: next.lastGrams };
    if (best === null) ctx.db.heaviest_fish.insert(mine); else if (mine.grams > best.grams) ctx.db.heaviest_fish.itemKind.update(mine);
  }
}

/** The heaviest fish of every kind and who caught it, under the name they have now. */
export function fishBestRows(db: Pick<WorldReducerContext['db'], 'heaviest_fish' | 'player_public'>): { itemKind: string; grams: number; name: string }[] {
  return [...db.heaviest_fish.iter()].map(({ itemKind, grams, identity }) => ({ itemKind, grams, name: db.player_public.identity.find(identity)?.displayName ?? '' }));
}
