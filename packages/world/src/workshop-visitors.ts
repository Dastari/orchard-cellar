import type { CollisionObstacle } from '@orchard/sim';
import {
  createWorks, feet, machineObstacles, readWorks, shareLayout, shareStates, type MachineCatalogue, type Works,
} from '@orchard/sim/automation';

/** Tiles in a chunk, and how many chunks around somebody count as near. Belts change with every piece they carry, so
 * they are only sent as far as a screen shows; machines a little further, for the windows of those in sight. */
const CHUNK_TILES = 16;
const NEAR_CHUNKS = { belt: 2, machine: 4 } as const;
/** Workshops kept in mind. More than are ever watched at once; the rest is read again when it is needed. */
const REMEMBERED = 64;

interface Remembered {
  readonly stateJson: string;
  readonly machines: MachineCatalogue;
  readonly works: Works;
  obstacles?: readonly CollisionObstacle[];
  layout?: string;
  states?: ReadonlyMap<number, string>;
}
/**
 * What the last content of a workshop row says, worked out once for the movement of every beat and for everybody who
 * looks. It is only ever a copy of the row it is asked for: an answer from another content is never given.
 */
const known = new Map<number, Remembered>();
export function rememberWorkshop(spaceId: number, stateJson: string, machines: MachineCatalogue, works?: Works): Remembered {
  const held = known.get(spaceId);
  if (held !== undefined && held.machines === machines && held.stateJson === stateJson) return held;
  const next = { stateJson, machines, works: works ?? readWorks(stateJson, machines, 0) };
  known.delete(spaceId);
  known.set(spaceId, next);
  if (known.size > REMEMBERED) known.delete(known.keys().next().value!);
  return next;
}
type Row = { readonly spaceId: number; readonly stateJson: string } | null;

/** What the machines of a space block, for everybody who walks there. */
export function workshopObstacles(row: Row, machines: MachineCatalogue): readonly CollisionObstacle[] {
  if (row === null) return [];
  const held = rememberWorkshop(row.spaceId, row.stateJson, machines);
  return held.obstacles ??= machineObstacles(held.works.machines, machines);
}
/** What stands in the workshop. */
export function visitorLayout(row: Row, machines: MachineCatalogue): { readonly revision: number; readonly layoutJson: string } {
  if (row === null) return { revision: 0, layoutJson: shareLayout(createWorks('')) };
  const held = rememberWorkshop(row.spaceId, row.stateJson, machines);
  return { revision: held.works.revision, layoutJson: held.layout ??= shareLayout(held.works) };
}
/** What goes on in the machines near somebody. One that just stands there empty has no line. */
export function visitorMachines(row: Row, machines: MachineCatalogue, viewer: { readonly chunkX: number; readonly chunkY: number }) {
  if (row === null) return [];
  const held = rememberWorkshop(row.spaceId, row.stateJson, machines);
  const states = held.states ??= shareStates(held.works, machines);
  return held.works.machines.flatMap((machine) => {
    const { id, kind } = machine;
    const stateJson = states.get(id);
    if (stateJson === undefined) return [];
    const reach = NEAR_CHUNKS[machines.machines.get(kind)?.engine.type === 'belt' ? 'belt' : 'machine'];
    // A rope is seen from either end.
    const away = Math.min(...feet(machine).map(({ tileX, tileY }) => Math.max(
      Math.abs(Math.floor(tileX / CHUNK_TILES) - viewer.chunkX), Math.abs(Math.floor(tileY / CHUNK_TILES) - viewer.chunkY))));
    return away <= reach ? [{ id, stateJson }] : [];
  });
}
