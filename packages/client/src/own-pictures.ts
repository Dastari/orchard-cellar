import type { ContentRegistry } from '@orchard/sim';
import { placeableObjectDefinition } from '@orchard/sim/crafting';
import { mapObjectPrefab } from '@orchard/sim/map-object-records';
import type { QuestShownLook } from '@orchard/sim/quest-engine';
import type { ObjectPresentationRow } from './content/object-presentation.js';
import type { LiveContentState } from './content/live-content.js';
import { objectOf, type OwnRow } from './gameplay-own-shown.js';
import type { ReadonlyKeyedStore } from './net/keyed-store.js';
import type { TopsideMapRecords } from './topside-map-records.js';

/**
 * Objects that look different for this player only. Design: wiki `Roadmap/Private Scenes`, "The world after it".
 *
 * What stands on the tile is a row of the world, or a piece of the map that has no row. A row keeps its place and only
 * gets another picture. A piece of the map is left out of what is drawn, and the other picture stands in its place.
 * Nothing else asks here: what can be done there, and where one can walk, is as it is for everybody.
 */
type OtherLook = Extract<QuestShownLook, { readonly object: string }> & { readonly there: string };
interface Placed { readonly id: bigint; readonly spaceId: number; readonly tileX: number; readonly tileY: number; readonly kind: string; readonly definitionId?: string; readonly carriedBy?: unknown }
interface Scene {
  readonly content: LiveContentState; readonly spaceId: number; readonly rows: readonly OwnRow[];
  readonly placeables: ReadonlyKeyedStore<bigint, Placed>; readonly records: TopsideMapRecords | null;
}
export interface OwnPicturesSeen {
  /** People, things and other pictures, ready to be drawn. */ readonly rows: readonly OwnRow[];
  /** The map as this player sees it. */ readonly records: TopsideMapRecords | null;
  /** Rows of the world with another picture. */ readonly altered: ReadonlyMap<bigint, ObjectPresentationRow>;
}
const NONE: ReadonlyMap<bigint, ObjectPresentationRow> = new Map();

/** Every picture an object can have, by the name of its art. */
function artOf(registry: ContentRegistry, id: string): ReadonlySet<string> {
  const components = registry.objects.get(id as `object:${string}`)?.components;
  return new Set([components?.sprite?.asset, ...(components?.overrides ?? []).map(({ sprite }) => sprite?.asset)].filter((name) => name !== undefined));
}

export class OwnPictures {
  /** Goes up when something may look different, for whoever keeps shadows. */ turn = 0;
  private scene: Scene | null = null; private revision: number | undefined; private seen: OwnPicturesSeen = { rows: [], records: null, altered: NONE };

  /** Works it out again only when something of it changed. */
  look(scene: Scene): OwnPicturesSeen {
    const { scene: last } = this;
    if (last !== null && last.rows === scene.rows && last.spaceId === scene.spaceId && last.records === scene.records && last.content.registry === scene.content.registry && this.revision === scene.placeables.revision) return this.seen;
    if (last === null || last.rows !== scene.rows || last.spaceId !== scene.spaceId) this.turn += 1;
    this.scene = scene; this.revision = scene.placeables.revision;
    const others = scene.rows.filter((row) => row.kind === 'object' && row.spaceId === scene.spaceId);
    return this.seen = others.length === 0 ? { rows: scene.rows.filter(({ kind }) => kind !== 'gone' && kind !== 'object'), records: scene.records, altered: NONE } : this.find(scene, others);
  }

  private find({ content, spaceId, rows, placeables, records }: Scene, others: readonly OwnRow[]): OwnPicturesSeen {
    const { registry } = content, altered = new Map<bigint, ObjectPresentationRow>(), drawn = rows.filter(({ kind }) => kind !== 'gone' && kind !== 'object'), taken = new Set<string>();
    for (const row of others) {
      const look = JSON.parse(row.look) as OtherLook;
      let found = false;
      for (const placed of placeables) {
        if (placed.spaceId !== spaceId || placed.tileX !== row.tileX || placed.tileY !== row.tileY || placed.carriedBy !== undefined || placeableObjectDefinition(registry, placed)?.id !== look.there) continue;
        altered.set(placed.id, objectOf(content, look, row.npcId)); found = true;
      }
      if (found || records === null) continue;
      const art = artOf(registry, look.there);
      for (const object of records.objects) {
        if (!object.enabled || object.tileX !== row.tileX || object.tileY !== row.tileY || mapObjectPrefab(records, object)?.placements.some(({ assetName }) => art.has(assetName)) !== true) continue;
        taken.add(object.id);
        if (!found) drawn.push({ ...row, kind: 'thing' });
        found = true;
      }
    }
    return { rows: drawn, altered, records: records === null || taken.size === 0 ? records : { ...records, objects: records.objects.filter(({ id }) => !taken.has(id)) } };
  }
}
