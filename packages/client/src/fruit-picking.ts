import type { CalendarLead } from '@orchard/sim/calendar-pace';
import { fruitRipenTicks, hangingFruit, type FruitHarvest, type OrchardHarvestResource } from '@orchard/sim/orchard-harvest';

/** A picked fruit does not vanish: it leaves its place, swings into the hands of whoever stands there, and a few leaves
 * come down where it hung. Nothing here changes the game; the world has given the fruit already. */
export const FRUIT_PICK_TICKS = 11;
const LEAF_TICKS = 26;
export interface FruitPick {
  readonly tree: { readonly id: bigint; readonly tileX: number; readonly tileY: number; readonly spaceId: number };
  /** Which place it hung on. */
  readonly place: number;
  readonly startedTick: number;
  /** The hands, in world pixels. */
  readonly to: { readonly x: number; readonly y: number };
}
type Tree = OrchardHarvestResource & FruitPick['tree'];

export class FruitPicks {
  readonly #ready = new Map<bigint, bigint>();
  #picks: FruitPick[] = [];
  /** `handsAt` finds who stands nearest, or null when nobody does (rows that only now came into view, fruit shaken down). */
  see(tree: Tree, harvest: FruitHarvest, authorityTick: bigint, calendarOffset: CalendarLead, renderTick: number, handsAt: (tree: Tree) => FruitPick['to'] | null): boolean {
    const before = this.#ready.get(tree.id), ready = tree.fruitReadyAtTick ?? 0n;
    this.#ready.set(tree.id, ready);
    if (before === undefined || tree.depleted) return false;
    // One fruit has gone when the wait grew by one fruit; all of them at once were shaken down and fall by themselves.
    const from = before > authorityTick ? before : authorityTick, taken = ready - from, ripen = fruitRipenTicks(harvest);
    if (taken <= 0n || taken > ripen) return false;
    const to = handsAt(tree);
    if (to === null) return false;
    this.#picks.push({ tree, place: hangingFruit(tree, harvest, authorityTick, calendarOffset), startedTick: renderTick, to });
    return true;
  }
  /** Keeps what is still in the air; trees out of sight are forgotten. */
  settle(renderTick: number, inSight: (id: bigint) => boolean): void {
    this.#picks = this.#picks.filter(({ startedTick }) => renderTick - startedTick < LEAF_TICKS);
    for (const id of this.#ready.keys()) if (!inSight(id)) this.#ready.delete(id);
  }
  of(treeId: bigint): readonly FruitPick[] { return this.#picks.filter(({ tree }) => tree.id === treeId); }
}

/** Where the fruit is on its way from its place to the hands, or null once it is there. */
export function pickedFruitAt(from: { readonly x: number; readonly y: number }, to: FruitPick['to'], age: number): { readonly x: number; readonly y: number } | null {
  if (age < 0 || age >= FRUIT_PICK_TICKS) return null;
  const part = age / FRUIT_PICK_TICKS, eased = part * part * (3 - 2 * part);
  return { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased - Math.sin(part * Math.PI) * 5 };
}
/** Three leaves that sail down from where it hung. */
export function pickedLeaves(from: { readonly x: number; readonly y: number }, age: number, groundY: number): readonly { readonly x: number; readonly y: number }[] {
  if (age < 1 || age >= LEAF_TICKS) return [];
  return [0, 1, 2].flatMap((leaf) => {
    const y = from.y + age * (.62 + leaf * .16);
    return y > groundY ? [] : [{ x: from.x + (leaf - 1) * 3 + Math.sin(age * .32 + leaf * 2.1) * 2.4, y }];
  });
}
