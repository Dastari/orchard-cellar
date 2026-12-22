import { EQUIPMENT_SLOTS } from '@orchard/sim';
import { heldItemLook, personLook, quiverItemLook, wornItemLook, type StoredAppearance, type WardrobeLook } from '@orchard/ui/wardrobe';
import type { OverworldView } from './net/overworld-connection.js';

/** Kinds that another player's row may name. The world sends at most one per visible slot. */
const VISIBLE_GEAR_LIMIT = 12;
type WardrobeSnapshot = Pick<OverworldView, 'appearances' | 'identityHex' | 'playerCells'>;

function wornKinds(snapshot: WardrobeSnapshot, id: string, visibleGear: string | undefined): readonly string[] {
  // Only the owner has equipment cells. Of others we know what the world shows of them, never their bags.
  if (snapshot.identityHex !== id) return visibleGear ? visibleGear.split(',', VISIBLE_GEAR_LIMIT) : [];
  return [...snapshot.playerCells.container('equipment')].flatMap(cell => cell.quantity && EQUIPMENT_SLOTS[cell.index] !== undefined ? [cell.itemKind] : []);
}
/** A stored appearance with everything the player wears and holds. */
export function dressedAppearance<T extends StoredAppearance>(snapshot: WardrobeSnapshot, id: string, stored: T, held = 'empty', lit = true): T & { readonly wardrobe: WardrobeLook } {
  const kinds = wornKinds(snapshot, id, (stored as { visibleGear?: string }).visibleGear);
  const worn = Object.fromEntries(kinds.flatMap(kind => { const look = wornItemLook(kind); return look ? [look] : []; }));
  const design = heldItemLook(held), quiver = kinds.map(quiverItemLook).find(look => look !== undefined);
  return { ...stored, wardrobe: { ...personLook(stored), worn, ...(quiver ? { quiver } : {}), ...(design ? { held: { ...design, lit } } : {}) } };
}
