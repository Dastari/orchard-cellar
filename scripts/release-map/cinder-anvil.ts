/** Offline map step for BUG-234. makeMapChange also writes the way back. */
import { pathToFileURL } from 'node:url';
import { HEARTH_ISLANDS, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { makeMapChange } from '../map-change-make.js';
import { solidTiles, takenTiles } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';

export function moveCinderAnvil(map: MapDocumentV3, tables: RowTables): MapDocumentV3 {
  const anvil = map.objects.find(o => o.id === 'cinder-gate-anvil-727-115');
  if (!anvil?.enabled || anvil.prefabId !== 'cinderwake-place-anvil' || anvil.tileX !== 727
    || anvil.elevation !== 4 || (anvil.tileY !== 115 && anvil.tileY !== 114)) {
    throw new Error('The anvil at the gate is no longer in the expected place');
  }
  if (anvil.tileY === 114) return map;
  const destination = map.cells['727,114'];
  if (destination?.elevation !== anvil.elevation || destination.surface !== 'stone'
    || takenTiles(tables).has('727,114') || solidTiles(map)(727, 114)
    || map.objects.some(o => o.enabled && o.tileX === 727 && o.tileY === 114)) {
    throw new Error('The stone north of the anvil is not free');
  }
  return { ...map, objects: map.objects.map(o => o === anvil ? { ...o, tileY: 114 } : o) };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  makeMapChange(process.argv.slice(2), {
    island: HEARTH_ISLANDS.cinderwake, survey: { minX: 720, minY: 110, maxX: 732, maxY: 122 },
    reaches: [[727, 116]], change: moveCinderAnvil, says: () => 'The anvil stands clear of the eastern arrival.',
  });
}
