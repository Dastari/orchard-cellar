import shore from '../../packages/assets/content/south-shore.json' with { type: 'json' };
import { QUAY, QUAY_PEOPLE } from './north-quay.js';
import { shorePeople } from './shore-rounds.js';

/** Use the staged identities and clothes without activating quests, shops or travel. */
export function quayContent() {
  const place = shore.find(row => row.id === 'place:shore_quay')!;
  const npcs = Object.entries(QUAY_PEOPLE).map(([id, [tileX, tileY]]) => {
    const row = shorePeople.find(entry => entry.id === id);
    if (!row || row.kind !== 'npc') throw new Error(`Missing resident ${id}`);
    const { kind, schemaVersion, actorAsset, runtimeId, runtimeKind, traversalAbilities, outfit, facing, ai, health } = row;
    return { id, kind, schemaVersion, actorAsset, runtimeId, runtimeKind, traversalAbilities, displayName: row.displayName, shortName: row.shortName,
      outfit, facing, ai, health, questGiver: [], home: { spaceId: 1, tileX, tileY } };
  });
  return { name: 'Steinseng', width: 1344, height: 1152, knockoutPlaces: [[QUAY.tileX, QUAY.tileY, QUAY.radius]],
    places: [{ ...place, at: { tileX: QUAY.tileX, tileY: QUAY.tileY }, radius: QUAY.radius }], npcs };
}
