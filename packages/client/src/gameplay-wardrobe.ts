import { dyedKind, EQUIPMENT_SLOTS, splitDyedKind } from '@orchard/sim';
import { bustLook, carriedLook, personLook, quiverItemLook, wardrobeLooks, wornItemLook, type LookHold, type StoredAppearance, type WardrobeLook } from '@orchard/ui/wardrobe';
import type { OverworldView } from './net/overworld-connection.js';

/** Kinds that another player's row may name. The world sends at most one per visible slot. */
const VISIBLE_GEAR_LIMIT = 12;
type WardrobeSnapshot = Pick<OverworldView, 'appearances' | 'identityHex' | 'playerCells'>;
export type WardrobeRole = 'world' | 'doll' | 'portrait';

function wornKinds(snapshot: WardrobeSnapshot, id: string, visibleGear: string | undefined): readonly string[] {
  // Only the owner has equipment cells. Of others we know what the world shows of them, never their bags.
  if (snapshot.identityHex !== id) return visibleGear ? visibleGear.split(',', VISIBLE_GEAR_LIMIT) : [];
  // The colours of the own clothes are in the same words that everybody gets.
  const dyed = ownDyes(visibleGear);
  return [...snapshot.playerCells.container('equipment')].flatMap(cell => cell.quantity && EQUIPMENT_SLOTS[cell.index] !== undefined ? [dyedKind(cell.itemKind, dyed.get(cell.itemKind))] : []);
}
/** The dyes of what somebody wears, by kind. */
export function ownDyes(visibleGear: string | undefined): ReadonlyMap<string, string> {
  return new Map((visibleGear?.includes('@') ? visibleGear.split(',') : []).map(splitDyedKind).filter(({ dyes }) => dyes !== '').map(({ itemKind, dyes }) => [itemKind, dyes]));
}
/** Somebody in this gear, with nothing in the hands: for a mirror. */
export const gearLook = (stored: StoredAppearance, gear: string): WardrobeLook => ({ ...personLook(stored), worn: Object.fromEntries(gear.split(',', VISIBLE_GEAR_LIMIT).flatMap(told => { const look = wornItemLook(told); return look ? [look] : []; })) });
/** A stored appearance with everything the player wears and holds, keeping the last complete look while new sheets load. */
export function dressedAppearance<T extends StoredAppearance>(
  snapshot: WardrobeSnapshot,
  id: string,
  stored: T,
  held = 'empty',
  lit = true,
  role: WardrobeRole = 'world',
  looks: LookHold = wardrobeLooks,
): T & { readonly wardrobe: WardrobeLook } {
  const kinds = wornKinds(snapshot, id, (stored as { visibleGear?: string }).visibleGear);
  const worn = Object.fromEntries(kinds.flatMap(kind => { const look = wornItemLook(kind); return look ? [look] : []; }));
  const thing = role === 'world' ? carriedLook(held, lit) : undefined;
  const quiver = role === 'portrait' ? undefined : kinds.map(quiverItemLook).find(look => look !== undefined);
  const full: WardrobeLook = { ...personLook(stored), worn, ...(quiver ? { quiver } : {}), ...(thing ? { held: thing } : {}) };
  const wanted = role === 'portrait' ? bustLook(full) : full;
  const seed = role === 'world' ? undefined : () => {
    const world = looks.peek(`world:${id}`);
    if (world === undefined) return undefined;
    return role === 'portrait' ? bustLook(world) : { ...world, held: undefined };
  };
  return { ...stored, wardrobe: looks.resolve(`${role}:${id}`, wanted, seed) };
}
