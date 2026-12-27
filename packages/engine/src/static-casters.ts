import type { DirectionalCaster } from './directional-shadows.js';

/**
 * What stands still and casts a shadow. The list of it is made anew whenever something on the map changes its picture or the view has moved on,
 * though nearly all of it is as it was. These tell what really changed, so that only the shadows of that are worked out again (BUG-200).
 */
export function sameCaster(a: DirectionalCaster, b: DirectionalCaster): boolean {
  if (a === b) return true;
  const f = a.footprint, g = b.footprint, s = a.silhouette, t = b.silhouette;
  return a.owner === b.owner && a.worldX === b.worldX && a.worldY === b.worldY && a.baseHeightSubunits === b.baseHeightSubunits && a.heightSubunits === b.heightSubunits && a.contact === b.contact
    && f.left === g.left && f.top === g.top && f.right === g.right && f.bottom === g.bottom
    && (s === t || (s !== undefined && t !== undefined && s.opaque === t.opaque && s.width === t.width && s.height === t.height && s.anchorX === t.anchorX && s.anchorY === t.anchorY));
}

export interface CasterChanges {
  /** For each new caster its place in the old list, or -1. */
  readonly from: Int32Array;
  /** Places in the old list that have no part in the new one. */
  readonly gone: readonly number[];
  readonly come: readonly number[];
}
export function casterChanges(before: readonly DirectionalCaster[], after: readonly DirectionalCaster[]): CasterChanges {
  const from = new Int32Array(after.length).fill(-1), taken = new Uint8Array(before.length), come: number[] = [], gone: number[] = [];
  let places: Map<string | number, number[]> | null = null;
  for (let i = 0; i < after.length; i++) {
    const caster = after[i]!;
    // Mostly the order stays, too.
    if (i < before.length && taken[i] === 0 && sameCaster(before[i]!, caster)) { from[i] = i; taken[i] = 1; continue; }
    if (places === null) {
      places = new Map();
      for (let j = 0; j < before.length; j++) {
        const owner = before[j]!.owner, list = places.get(owner);
        if (list === undefined) places.set(owner, [j]); else list.push(j);
      }
    }
    const at = places.get(caster.owner)?.find((j) => taken[j] === 0 && sameCaster(before[j]!, caster));
    if (at === undefined) come.push(i); else { from[i] = at; taken[at] = 1; }
  }
  for (let j = 0; j < before.length; j++) if (taken[j] === 0) gone.push(j);
  return { from, gone, come };
}
