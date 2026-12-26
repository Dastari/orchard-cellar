import { calendarAt, type CalendarLead } from '@orchard/sim/calendar-pace';
import { runtimeResourceDefinition, type ContentRegistry } from '@orchard/sim';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { hangingFruit } from '@orchard/sim/orchard-harvest';
import { vineLook } from '@orchard/sim/vines';
import { encodeFarmSnapshot, farmSnapshotThing, type FarmSnapshotThing } from '@orchard/sim/farm-snapshot';
import { resourceVisualState } from '@orchard/sim/resource-visual-state';
import type { Identity } from 'spacetimedb';

/**
 * The public layout of a farm, for the small picture of it on the island: which kind of thing stands on which tile, and
 * nothing else. Never what a chest or a machine holds, whose a thing is, or who is at home.
 *
 * A farm only changes while somebody is on it (crops also with the days), so nothing looks at farms that nobody visits. A
 * visited farm gets a private note when its layout is next due; at most one farm is worked out in a second.
 */
export const FARM_LAYOUT_LOOK_TICKS = 100n;
/** While somebody is on a farm its picture follows every five minutes, and once more when the last one has left. */
export const FARM_LAYOUT_RENEW_TICKS = 6_000n;
const HERTZ = 20n;

interface Tile { readonly tileX: number; readonly tileY: number }
export interface FarmLayoutRows {
  readonly placeables: Iterable<Tile & { readonly kind: string; readonly definitionId?: string; readonly lit: boolean; readonly carriedBy?: unknown }>;
  readonly chests: Iterable<Tile & { readonly carriedBy?: unknown }>;
  readonly resources: Iterable<Tile & { readonly kind: string; readonly definitionId: string; readonly growthStage: number; readonly depleted: boolean; readonly health: number; readonly fruitReadyAtTick: bigint }>;
  readonly soil: Iterable<Tile>;
  /** Crops with the stage they have reached. */
  readonly crops: Iterable<Tile & { readonly cropKind: string; readonly stage: number }>;
  readonly machines: Iterable<Tile & { readonly kind: string; readonly direction: string }>;
  /** Stairs the owner built at a cliff, by the middle tile at the foot. */
  readonly stairs?: Iterable<Tile & { readonly kind: string; readonly climb: string }>;
  readonly rails: Iterable<Tile & { readonly links: readonly string[]; readonly branch: number }>;
}
export function farmLayout(registry: ContentRegistry, rows: FarmLayoutRows, tick: bigint, onLand = false, calendarOffset: CalendarLead = 0n): string {
  const things: FarmSnapshotThing[] = [];
  const put = (look: string, { tileX, tileY }: Tile): void => { const thing = farmSnapshotThing(look, tileX, tileY, onLand); if (thing !== null) things.push(thing); };
  for (const row of rows.soil) put('soil', row);
  for (const row of rows.crops) put(`crop:${row.cropKind}/${row.stage}`, row);
  for (const row of rows.placeables) {
    const definition = row.carriedBy === undefined ? placeableObjectDefinition(registry, row) : null;
    if (definition !== null) put(row.lit ? definition.id : `${definition.id}/off`, row);
  }
  for (const row of rows.chests) if (row.carriedBy === undefined) put('object:chest', row);
  for (const row of rows.resources) {
    const definition = runtimeResourceDefinition(registry, row);
    if (definition === null) continue;
    // Too small for single fruit: a tree with any on it is the fruiting drawing, an empty one the bare one.
    const hanging = definition.fruitHarvest === undefined ? 0 : hangingFruit(row, definition.fruitHarvest, tick, calendarOffset), bears = hanging > 0;
    put(`${definition.id}/${definition.vine !== undefined ? vineLook(row, hanging, calendarAt(calendarOffset, tick)) : bears ? 'mature' : resourceVisualState(row, definition)}`, row);
  }
  for (const row of rows.stairs ?? []) put(`stair:${row.kind}/${row.climb}`, row);
  for (const row of rows.machines) put(`machine:${row.kind}/${row.direction}`, row);
  for (const row of rows.rails) put(`rail/${[...row.links].sort().join('-') || 'east'}${row.branch ? '/1' : ''}`, row);
  return encodeFarmSnapshot(things);
}

interface LayoutRow { spaceId: number; overworldTileX: number; overworldTileY: number; revision: number; layout: string }
interface DueRow { spaceId: number; dueTick: bigint; visited: boolean }
type HomeRow = Pick<LayoutRow, 'spaceId' | 'overworldTileX' | 'overworldTileY'>;
interface Keyed<Row> { find(spaceId: number): Row | null; update(row: Row): unknown; delete(spaceId: number): unknown }
/** The part of the database this needs, so the tests can lend it plain maps. */
export interface FarmLayoutDb {
  readonly homestead: { readonly spaceId: Pick<Keyed<HomeRow>, 'find'>; iter(): Iterable<HomeRow> };
  readonly farm_cave: { readonly spaceId: Pick<Keyed<unknown>, 'delete'> };
  readonly homestead_layout: { readonly spaceId: Keyed<LayoutRow>; iter(): Iterable<LayoutRow>; insert(row: LayoutRow): unknown };
  readonly homestead_layout_due: { readonly spaceId: Keyed<DueRow>; iter(): Iterable<DueRow>; insert(row: DueRow): unknown };
  readonly player_position: { readonly identity: { find(identity: Identity): { readonly spaceId: number } | null } };
}
function due(db: FarmLayoutDb, spaceId: number, dueTick: bigint, visited: boolean): void {
  const row = { spaceId, dueTick, visited };
  if (db.homestead_layout_due.spaceId.find(spaceId) === null) db.homestead_layout_due.insert(row);
  else db.homestead_layout_due.spaceId.update(row);
}
/** A farm was founded or its marker moved: its picture goes along at once. */
export function farmMarkerMoved(db: FarmLayoutDb, home: HomeRow, tick: bigint): void {
  const layout = db.homestead_layout.spaceId.find(home.spaceId);
  if (layout === null) due(db, home.spaceId, tick, false);
  else db.homestead_layout.spaceId.update({ ...layout, overworldTileX: home.overworldTileX, overworldTileY: home.overworldTileY });
}

/** Set once this running copy of the world has looked for farms without a picture. */
let filled = false;
export function forgetFarmLayoutFill(): void { filled = false; }

export interface FarmLayoutStep {
  readonly tick: bigint;
  /** Ticks since the calendar day began. */
  readonly tickOfDay: bigint;
  readonly present: Iterable<{ readonly identity: Identity }>;
  /** Works one farm out from its rows. */
  readonly build: (spaceId: number) => string;
}
/**
 * One step a second. Between visits it reads one small private table and nothing else: farms are listed once after a start
 * of the world (those without a picture yet) and once a day (those with plants).
 */
export function stepFarmLayouts(db: FarmLayoutDb, { tick, tickOfDay, present, build }: FarmLayoutStep): void {
  if (tick % HERTZ !== 0n) return;
  if (!filled) {
    let place = 0n;
    for (const home of db.homestead.iter()) if (db.homestead_layout.spaceId.find(home.spaceId) === null) due(db, home.spaceId, tick + HERTZ * place++, false);
    filled = true;
  }
  if (tickOfDay < HERTZ) {
    let place = 1n;
    for (const { spaceId, layout } of db.homestead_layout.iter()) {
      if (/(?:^|;)(?:crop|resource):/u.test(layout) && db.homestead_layout_due.spaceId.find(spaceId) === null) due(db, spaceId, tick + HERTZ * place++, false);
    }
  }
  if (tick % FARM_LAYOUT_LOOK_TICKS === 0n) {
    const visited = new Set<number>();
    for (const { identity } of present) {
      const spaceId = db.player_position.identity.find(identity)?.spaceId ?? 0;
      if (spaceId === 0 || visited.has(spaceId) || db.homestead.spaceId.find(spaceId) === null) continue;
      visited.add(spaceId);
      const row = db.homestead_layout_due.spaceId.find(spaceId);
      if (row === null) due(db, spaceId, tick + FARM_LAYOUT_RENEW_TICKS, true);
      else if (!row.visited) db.homestead_layout_due.spaceId.update({ ...row, visited: true });
    }
    for (const row of [...db.homestead_layout_due.iter()]) if (row.visited && !visited.has(row.spaceId)) due(db, row.spaceId, tick, false);
  }
  let next: DueRow | undefined;
  for (const row of db.homestead_layout_due.iter()) if (row.dueTick <= tick && (next === undefined || row.dueTick < next.dueTick)) next = row;
  if (next === undefined) return;
  const home = db.homestead.spaceId.find(next.spaceId);
  // The note of a visited farm stays, or nobody would notice that its last visitor leaves.
  if (next.visited && home !== null) due(db, next.spaceId, tick + FARM_LAYOUT_RENEW_TICKS, true);
  else db.homestead_layout_due.spaceId.delete(next.spaceId);
  if (home === null) {
    db.homestead_layout.spaceId.delete(next.spaceId);
    db.farm_cave.spaceId.delete(next.spaceId);
    return;
  }
  const current = db.homestead_layout.spaceId.find(next.spaceId);
  let layout: string;
  // One farm with a row that cannot be read keeps its old picture. It must never stop the beat of the world.
  try { layout = build(next.spaceId); } catch (error) { console.warn(`farm layout ${next.spaceId}: ${String(error)}`); return; }
  const { spaceId, overworldTileX, overworldTileY } = home;
  if (current === null) db.homestead_layout.insert({ spaceId, overworldTileX, overworldTileY, revision: 1, layout });
  else if (current.layout !== layout) db.homestead_layout.spaceId.update({ ...current, revision: current.revision + 1, layout });
}
