import type { PlaceableContainerCell } from '@orchard/world-bindings/types';

/** What lies in the filled containers the player may look into (`own_filled_container_cells`), by the number on the
 * stack that is the container. A list stays the same object until something in that container changes. */
export class FilledContainerCells {
  private readonly cells = new Map<bigint, Map<number, PlaceableContainerCell>>();
  private readonly lists = new Map<bigint, readonly PlaceableContainerCell[]>();
  private mutationRevision = 0;

  /** Changes whenever any cell does. */
  get revision(): number { return this.mutationRevision; }

  set(row: PlaceableContainerCell): void {
    let cells = this.cells.get(row.placeableId);
    if (cells === undefined) { cells = new Map(); this.cells.set(row.placeableId, cells); }
    cells.set(row.index, row);
    this.changed(row.placeableId);
  }

  /** A delete for a cell that already holds another row (a replacement that arrived first) is ignored: a row that
   * changes keeps its id, and the delete names the old one. */
  delete(row: PlaceableContainerCell): void {
    const cells = this.cells.get(row.placeableId), current = cells?.get(row.index);
    if (cells === undefined || current === undefined || current.id !== row.id) return;
    cells.delete(row.index);
    if (cells.size === 0) this.cells.delete(row.placeableId);
    this.changed(row.placeableId);
  }

  clear(): void {
    if (this.cells.size === 0) return;
    this.cells.clear(); this.lists.clear(); this.mutationRevision++;
  }

  /** The goods under a number, in the order of their places. */
  get(contents: bigint): readonly PlaceableContainerCell[] | undefined {
    const cells = this.cells.get(contents);
    if (cells === undefined) return undefined;
    let list = this.lists.get(contents);
    if (list === undefined) { list = [...cells.values()].sort((left, right) => left.index - right.index); this.lists.set(contents, list); }
    return list;
  }

  private changed(contents: bigint): void { this.lists.delete(contents); this.mutationRevision++; }
}
