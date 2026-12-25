import { runtimeNpcMount, isMountWithinReach, type ContentRegistry } from '@orchard/sim';
import { runtimeObjectContainerSize } from '@orchard/sim/content/runtime';
import { placeableObjectDefinition, type PlaceableContentReference } from '@orchard/sim/crafting';
import type { ShipHold, WorldNpc } from '@orchard/world-bindings/types';
import type { FilledContainerCells } from './net/filled-container-cells.js';
import type { WorldInteraction } from './world-interactions.js';

/** The hold as its window shows it. Its own list has only the plain goods; filled chests and pouches lie in the shared
 * table under the number of the hold. The same object comes back until something in the hold changes. */
export function shownHold(): (hold: ShipHold | undefined, filled: FilledContainerCells | undefined) => ShipHold | undefined {
  let last: { readonly hold: ShipHold; readonly stacks: ReturnType<FilledContainerCells['get']>; readonly shown: ShipHold } | undefined;
  return (hold, filled) => {
    const stacks = hold?.container === undefined ? undefined : filled?.get(hold.container);
    if (hold === undefined || stacks === undefined) return hold;
    if (last?.hold !== hold || last.stacks !== stacks) {
      const taken = new Set(stacks.map(({ index }) => index));
      last = { hold, stacks, shown: { ...hold, cells: [...hold.cells.filter(({ index }) => !taken.has(index)),
        ...stacks.map(({ index, itemKind, quantity, durability, lit, contents, label }) => ({ index, itemKind, quantity, durability, lit, contents, label }))] } };
    }
    return last.shown;
  };
}

/** Whether what somebody carries in the arms goes into a hold or a freight car: a chest or a barrel. */
export function goesAboard(registry: ContentRegistry, carried: PlaceableContentReference | null): boolean {
  return carried !== null && runtimeObjectContainerSize(registry, placeableObjectDefinition(registry, carried)) === 'large';
}

export interface ShipLoading {
  readonly registry: ContentRegistry;
  readonly npcs: Iterable<WorldNpc>;
  readonly holds: { get(boatId: bigint): ShipHold | undefined } | undefined;
  readonly player: { readonly x: number; readonly y: number };
  /** What the player carries, by name, when it goes aboard. */
  readonly load: string | null;
  readonly stow: (boatId: bigint) => void;
}
/** Beside the player's own ship E puts what they carry into the hold, before it takes them aboard. */
export function shipLoading({ registry, npcs, holds, player, load, stow }: ShipLoading): WorldInteraction<never>[] {
  if (load === null || holds === undefined) return [];
  const found: WorldInteraction<never>[] = [];
  for (const npc of npcs) {
    const mount = runtimeNpcMount(registry, npc);
    if (mount?.adapter !== 'boat' || npc.rider !== undefined || npc.health === 0 || holds.get(npc.id) === undefined
      || !isMountWithinReach(player, npc, mount)) continue;
    found.push({ kind: 'ship_loading', stableId: `ship-loading:${npc.id}`, x: npc.x, y: npc.y, priority: -1, prompt: `[E] Load ${load}`, activate: () => stow(npc.id) });
  }
  return found;
}
