import { buildDenseContainer, diffDenseContainer, type ContainerSnapshot, type runtimeStoredStackCodec, type SparseContainerBuild } from '@orchard/sim';
import { SPELL_POUCH_CELL, SPELL_POUCH_ITEM, SPELL_POUCH_ITEMS, SPELL_POUCH_RESTRICTIONS } from '@orchard/sim/spell-pouch';
import { applyPlayerContainerWrites, playerCellId, playerContainerRows, putPlayerCell, type PlayerCellRow } from './container-cells.js';
import type { AdminInventoryStackRow } from './admin/procedures.js';
import type { WorldReducerContext } from './index.js';

/**
 * The Spell Pouch: the player container `pouch`. Its twelve cells take one ingredient each; the pouch itself lies in
 * `SPELL_POUCH_CELL`, which no menu loads, so once it is put on it stays. It is no part of the carried bag: nothing
 * sells, crafts or drops from it, only spells draw on it.
 */
type Db = Pick<WorldReducerContext['db'], 'player_container_cell'>;
type Identity = WorldReducerContext['sender'];
type Codec = ReturnType<typeof runtimeStoredStackCodec>;

export function wearsPouch(db: Db, identity: Identity): boolean {
  return db.player_container_cell.id.find(playerCellId(identity, 'pouch', SPELL_POUCH_CELL)) !== null;
}
export function putOnPouch(db: Db, identity: Identity): void {
  putPlayerCell(db, identity, 'pouch', SPELL_POUCH_CELL, { itemKind: SPELL_POUCH_ITEM, quantity: 1, durability: 0, lit: false });
}
/** The ingredients in the pouch, in slot order. */
export function pouchCells(db: Db, identity: Identity): PlayerCellRow[] {
  return playerContainerRows(db, identity, 'pouch').filter(({ index }) => index < SPELL_POUCH_ITEMS.length).sort((left, right) => left.index - right.index);
}
/** All twelve cells for Studio's view of a player, empty ones as `empty` like the bag's; nothing without a pouch. */
export function pouchView(db: Db, identity: Identity): AdminInventoryStackRow[] {
  if (!wearsPouch(db, identity)) return [];
  const cells = new Map(pouchCells(db, identity).map(cell => [cell.index, cell]));
  return SPELL_POUCH_ITEMS.map((_, index) => ({ area: 'pouch', index, itemKind: cells.get(index)?.itemKind ?? 'empty', quantity: cells.get(index)?.quantity ?? 0 }));
}
/** The pouch as the open menu moves things in and out of it; null for a character without one. */
export function loadPouch(db: Db, identity: Identity, codec: Codec): SparseContainerBuild<PlayerCellRow> | null {
  return wearsPouch(db, identity)
    ? buildDenseContainer({ id: 'pouch', capacity: SPELL_POUCH_ITEMS.length, cells: pouchCells(db, identity), codec, restrictions: SPELL_POUCH_RESTRICTIONS }) : null;
}
export function writePouch(db: Db, identity: Identity, build: SparseContainerBuild<PlayerCellRow>, after: ContainerSnapshot, codec: Codec): void {
  applyPlayerContainerWrites(db, identity, 'pouch', diffDenseContainer(build, after, codec));
}
