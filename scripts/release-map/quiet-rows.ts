/**
 * The rows a map is made from, without what changes by itself from one minute to the next: clocks, growth, and where animals and people walk.
 * Every step reads these, and a step is kept as long as they are the same; so a cow that takes a step does not make the whole map again. Nothing is
 * checked less: `publish.ts` looks at the rows of the minute, with everybody where they stand, before it changes the map.
 */
import { isBoat, isFreeMount, isWildAnimal } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';

type Row = Readonly<Record<string, unknown>>;
/** Columns that count by themselves. No maker asks for one of them. */
const TICKS: ReadonlySet<string> = new Set(['moving', 'wanderDirection', 'nextDecisionTick', 'authorityTick', 'panicUntilTick', 'panicSource', 'panicSourceX', 'panicSourceY', 'lastHitCritical', 'residentAction', 'residentMood',
  'lastProcessedSequence', 'actionKind', 'actionStartedTick', 'equippedKind', 'equippedLit', 'low', 'shroud', 'health', 'yieldProgress', 'yieldsProduced', 'fruitReadyAtTick', 'miningClaimedBy', 'miningPartyId', 'miningClaimUntilTick',
  'regrowthProgress', 'growthTicks', 'growthUpdatedAtTick', 'honey', 'nextProductionTick', 'watered', 'wateredAtTick']);
const idOf = (row: Row): string => JSON.stringify(row['id'] ?? row['identity'] ?? '');

/** Wild animals and the people of a place stand where they live, and so do horses and camels: one that rests where something solid comes is led aside by
 * `publish.ts`. Who goes indoors is still the same neighbour, so the room is no difference either. With a rider they keep their tile. Guards do too, and a boat keeps its berth and the way it lies: where somebody steps ashore is part of the ground. */
function quiet(table: string, row: Row): Row {
  const still = Object.fromEntries(Object.entries(row).filter(([column]) => !TICKS.has(column))); if (table === 'player_position') delete still['facing'];
  if (table !== 'world_npc' || isBoat(row)) return still;
  delete still['facing']; const atHome = isWildAnimal(row) || isFreeMount(row) || Number(row['spaceId'] ?? 0) !== 0 || (row['residentAction'] ?? '') !== '';
  return atHome ? { ...still, x: row['homeX'], y: row['homeY'], chunkX: 0, chunkY: 0, spaceId: 0 } : still;
}
export function quietRows(tables: RowTables): RowTables {
  return Object.fromEntries(Object.entries(tables).map(([table, rows]) => [table, rows.map(row => quiet(table, row)).sort((a, b) => idOf(a) < idOf(b) ? -1 : 1)]));
}
