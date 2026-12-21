import { TOPSIDE_SPACE_ID } from '@orchard/sim';

interface Portal {
  readonly id: number;
  readonly fromSpace: number;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toSpace: number;
  readonly toTileX: number;
  readonly toTileY: number;
}

/** Keep one walkable tile around both thresholds and return landings.
 * A one-way arrival need not have a corresponding topside departure. */
export function homesteadBlocksPortal(
  portals: Iterable<Portal>,
  footprint: readonly { tileX: number; tileY: number }[],
  anchorX: number,
  anchorY: number,
  movingSpace?: number,
): boolean {
  const nearSite = (x: number, y: number) =>
    (Math.abs(x - anchorX) <= 1 && Math.abs(y - (anchorY + 2)) <= 1)
    || footprint.some(tile => Math.abs(x - tile.tileX) <= 1 && Math.abs(y - tile.tileY) <= 1);
  for (const portal of portals) {
    // Relocation replaces precisely these two endpoints in the same transaction.
    if (movingSpace !== undefined && (portal.id === movingSpace * 2 || portal.id === movingSpace * 2 + 1)) continue;
    if (portal.fromSpace === TOPSIDE_SPACE_ID && nearSite(portal.fromTileX, portal.fromTileY)) return true;
    if (portal.toSpace === TOPSIDE_SPACE_ID && nearSite(portal.toTileX, portal.toTileY)) return true;
  }
  return false;
}
