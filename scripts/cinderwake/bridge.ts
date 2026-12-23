/**
 * The middle bridge of the western river. On the old map it stood four tiles too far to the east: the road from the north ran into its railing, and
 * the river had to slip through under it at an angle. Now it spans the river, and the road turns its corner on solid ground and leads onto it.
 */
import type { MapDocumentV3, MapObjectInstance } from '../../packages/sim/src/index.js';
import { PAVING, RAIL, SPAN } from './ground.js';

const BRIDGE = { minX: 685, maxX: 693, minY: 175, maxY: 177 }, WEST = 4, PIECES = 9 * 3 + 6;
/** The pieces of the paving: 0 the road, 2 its eastern, 3 its southern and 4 its western kerb, 7 the corner in the south-east. */
const CORNER: readonly (readonly [x: number, y: number, frame: number])[] = [
  [689, 174, 4], ...[175, 176, 177].flatMap(y => [[690, y, 0], [691, y, 0], [692, y, 0], [693, y, 2]] as const), [691, 178, 3], [692, 178, 3], [693, 178, 7],
];

export function settleBridge(map: MapDocumentV3): MapDocumentV3 {
  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), asset = ({ prefabId }: MapObjectInstance) => { const list = prefabs.get(prefabId)?.placements ?? []; return list.length === 1 ? list[0]!.assetName : ''; };
  const paving = (frame: number) => { const found = map.prefabs.find(({ placements: [one, ...more] }) => more.length === 0 && one?.assetName === PAVING && one.visual.frameIndex === frame); if (found === undefined) throw new Error(`the map lacks piece ${frame} of the paving`); return found; };
  const corner = new Set(CORNER.map(([x, y]) => `${x},${y}`)); let moved = 0;
  const objects = map.objects.flatMap((object): MapObjectInstance[] => {
    const { id, tileX: x, tileY: y } = object, name = asset(object); if (!id.startsWith('summit-') || y < BRIDGE.minY - 1 || y > BRIDGE.maxY + 1) return [object];
    if ([SPAN, RAIL, 'prop_cf_quay_pile'].includes(name) && x >= BRIDGE.minX && x <= BRIDGE.maxX) { moved += 1; return [{ ...object, tileX: x - WEST }]; }
    if (name === 'prop_cf_standing_torch' && x === BRIDGE.minX - 1) return [{ ...object, tileX: x - WEST }];
    if (name === PAVING && (corner.has(`${x},${y}`) || x >= BRIDGE.minX - WEST && x < BRIDGE.minX && y >= BRIDGE.minY && y <= BRIDGE.maxY)) return [];
    return [object];
  });
  if (moved !== PIECES) throw new Error(`the middle bridge of the western river has ${moved} pieces, not ${PIECES}`);
  return { ...map, objects: [...objects, ...CORNER.map(([x, y, frame]): MapObjectInstance => { const { id, revision } = paving(frame); return { id: `summit-road-corner-${x}-${y}`, prefabId: id, prefabRevision: revision, tileX: x, tileY: y, elevation: 1, layer: 'ground', quarterTurns: 0, flipX: false, enabled: true }; })] };
}
