import type { GameLodestoneModel, GameMemoryStone } from '@orchard/ui/game';
import { ESSENCES, TRAVEL, type LodestoneLook, type LodestoneNetwork } from '@orchard/sim/travel';
import { EMPTY_MEMORY_STONE, isLodestoneLook, isMarkedStone, isMemoryStone, placeName, WORN_MEMORY_STONE, type MemoryMark } from '@orchard/sim/memory-stones';

/** The memory stones in this player's bag and what the windows of Mark, Recall and the lodestones say about them. The
 * server has the last word. */
export interface CarriedItem { readonly itemKind: string; readonly quantity: number; readonly container?: string; readonly index?: number; readonly durability?: number }
export interface HeldStone {
  /** Its cell, as the server wants it named. */ readonly cell: string; readonly marked: boolean; readonly number: number; readonly journeys: number;
  readonly look: LodestoneLook | null; /** Where it leads, or why it leads nowhere. */ readonly place: string; readonly tiles: number;
}
export const essenceIn = (carried: Iterable<CarriedItem>): number => [...carried].reduce((sum, { itemKind, quantity }) => sum + ((ESSENCES as readonly string[]).includes(itemKind) ? quantity : 0), 0);
export function heldStones(network: LodestoneNetwork, carried: Iterable<CarriedItem>, marks: readonly MemoryMark[]): readonly HeldStone[] {
  const stones: HeldStone[] = [];
  for (const { itemKind, quantity, container, index, durability } of carried) {
    if (quantity <= 0 || !isMemoryStone(itemKind) || (container !== 'hotbar' && container !== 'backpack') || index === undefined) continue;
    const cell = `${container}:${index}`; if (!isMarkedStone(itemKind)) { stones.push({ cell, marked: false, number: 0, journeys: durability ?? TRAVEL.stoneCharges, look: null, place: 'Empty stone', tiles: 0 }); continue; }
    const mark = marks.find(one => one.number === durability);
    stones.push(mark === undefined ? { cell, marked: true, number: 0, journeys: 0, look: null, place: 'Not your place', tiles: 0 }
      : { cell, marked: true, number: mark.number, journeys: mark.journeys, look: isLodestoneLook(mark.look) ? mark.look : 'grass', ...((({ name, tiles }) => ({ place: name, tiles }))(placeName(network, mark))) });
  }
  return stones;
}
const left = (journeys: number): string => journeys === 0 ? 'No journeys left' : journeys === 1 ? '1 journey left' : `${journeys} journeys left`;
const away = (stone: HeldStone, more: string): string => stone.tiles > 0 ? `${stone.tiles} tiles away from it. ${more}` : more;
const NONE = 'You carry no memory stone. Make one at a workbench from stone and Essence.';

/** Into which stone a Mark puts this place. */
export function markModel(stones: readonly HeldStone[], essence: number): GameLodestoneModel {
  return { title: 'Mark', essence, action: 'Mark', warns: stones.length === 0,
    notice: stones.length === 0 ? NONE : 'The stone keeps the place you stand on. A place that is in it already is forgotten.',
    rows: stones.map(stone => ({ id: stone.cell, name: stone.place, look: stone.look ?? 'grass', known: true, picture: stone.look === null ? 'stone' : 'land', shut: stone.marked && stone.number === 0,
      note: stone.marked && stone.number === 0 ? 'Wipe it at a lodestone first' : left(stone.journeys), ...(stone.number > 0 ? { action: 'Replace' } : {}) })) };
}
/** Where a Recall leads. `barred`: why no journey is possible now. */
export function recallModel(stones: readonly HeldStone[], essence: number, barred: string | null): GameLodestoneModel {
  const { essence: price } = TRAVEL.recall, marked = stones.filter(stone => stone.marked), poor = essence < price, notice = marked.length === 0 ? stones.length === 0 ? NONE : 'Your stones are empty. Cast Mark where you want to come back to.' : barred ?? (poor ? `A Recall needs ${price} Essence.` : null);
  return { title: 'Recall', essence, action: 'Go', warns: notice !== null, notice: notice ?? `Stand still for six seconds. It costs ${price} Essence and one journey of the stone.`,
    rows: marked.map(stone => ({ id: String(stone.number), name: stone.place, look: stone.look ?? 'grass', known: true, picture: stone.look === null ? 'stone' : 'land', shut: stone.number === 0 || stone.journeys === 0 || barred !== null || poor,
      note: stone.number === 0 ? 'Somebody else marked it, or it has forgotten' : away(stone, left(stone.journeys)) })) };
}
/** The stones that can be filled or wiped at a lodestone. */
export function tendedStones(stones: readonly HeldStone[], essence: number): readonly GameMemoryStone[] {
  const { refillEssence: price, stoneCharges: full } = TRAVEL;
  return stones.map(({ cell, marked, number, journeys, look, place }) => ({ id: cell, name: place, look, note: marked && number === 0 ? 'Wipe it to use it' : `${journeys} of ${full} journeys`,
    fill: marked && number === 0 || journeys >= full ? null : { price, shut: essence < price }, wipe: marked }));
}
/** What the item's label says besides its name. */
export function stoneNote(itemKind: string, durability: number | undefined, network: LodestoneNetwork | null, marks: readonly MemoryMark[]): string | null {
  if (!isMemoryStone(itemKind) || network === null) return null; const [stone] = heldStones(network, [{ itemKind, quantity: 1, container: 'hotbar', index: 0, ...(durability === undefined ? {} : { durability }) }], marks)!;
  if (stone === undefined) return null; const { marked, number, journeys, place, tiles } = stone, full = TRAVEL.stoneCharges;
  if (marked && number === 0) return 'Somebody else marked it, or it has forgotten.\nWipe it at a lodestone.';
  return `${itemKind === EMPTY_MEMORY_STONE ? 'Cast Mark to put a place in it' : tiles > 0 ? `${place}, ${tiles} tiles` : place}\n${journeys} of ${full} journeys${itemKind === WORN_MEMORY_STONE || journeys === 0 ? `. Fill it at a lodestone: ${TRAVEL.refillEssence} Essence` : ''}`;
}
