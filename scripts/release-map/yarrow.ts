import { pathToFileURL } from 'node:url';
import type { MapDocumentV3, MapObjectInstance } from '@orchard/sim';
import { MAIN_PLACE, key } from '../main-island/ground.js';
import { makeMapChange } from '../map-change-make.js';
import { takenTiles } from '../map-change-room.js';
import type { RowTables } from '../map-change-rows.js';

const houses = [
  ['hearth-village-barn', 460, 360],
  ['village-building-river-hut', 467, 359],
  ['village-willow-provisions', 474, 360],
] as const;
const yard = [
  ['village-willow-street-lamp', 461, 365], ['village-prop-lamp-yard', 465, 361],
  ['village-willow-crook-lamp', 471, 365], ['village-prop-lamp-garden', 478, 361],
  ['village-willow-street-lamp', 481, 358],
  ['hearth-prop-cf-barrel-apples', 458, 361], ['hearth-prop-cf-barrel', 462, 361],
  ['hearth-prop-cf-chest', 464, 361], ['hearth-prop-cf-hearth-well', 470, 360],
  ['village-prop-cf-hearth-bench', 467, 365], ['hearth-prop-cf-farm-potted-flowers', 466, 360],
  ['hearth-prop-cf-chest', 477, 361], ['hearth-prop-cf-farm-potted-flowers', 472, 361],
  ['village-tree-cf-apple-fruiting', 455, 358], ['village-tree-cf-pear-fruiting', 469, 355],
] as const;

// Only generated woodland, pinned to the reviewed trees. The iron site at 475,361,
// the old pear, the berry bush and everything placed by players keep their tiles.
const trees = [295819, 296654, 297486, 298316, 298323, 300827, 300830, 301654, 301656, 303325];
export function layFold(map: MapDocumentV3, tables: RowTables): MapDocumentV3 {
  const cells = { ...map.cells }, objects = [...map.objects];
  const taken = takenTiles(tables, new Set(trees.map(String)));
  for (const [prefabId, tileX, tileY] of [...houses, ...yard]) {
    const prefab = map.prefabs.find(p => p.id === prefabId);
    const id = 'yarrow-' + tileX + '-' + tileY;
    const old = map.objects.find(o => o.id === id);
    if (old?.enabled && old.prefabId === prefabId && old.tileX === tileX && old.tileY === tileY) continue;
    if (!prefab || old || taken.has(key(tileX, tileY)) || map.objects.some(o => o.enabled && o.tileX === tileX && o.tileY === tileY))
      throw Error('The place for ' + id + ' is no longer free');
    const one: MapObjectInstance = { id, prefabId, prefabRevision: prefab.revision, tileX, tileY, elevation: 0,
      quarterTurns: 0, flipX: false, layer: 'objects', enabled: true };
    objects.push(one);
  }
  function lane(x: number, y: number, end = x) {
    for (; x <= end; x++) {
      const tile = key(x, y), cell = cells[tile];
      if (cell?.parts?.some(p => p.family === 'village_worn')) continue;
      if (cell?.collision || cell?.elevation || cell && cell.surface !== 'grass') throw Error('Changed ground at ' + tile);
      cells[tile] = { elevation: 0, ...cell, surface: 'stone', biome: 'paving',
        parts: [...(cell?.parts ?? []), { slot: 'surface', family: 'village_worn' }] };
    }
  }
  lane(460, 361); lane(459, 362, 461); lane(459, 363, 470); lane(460, 364, 477);
  lane(467, 360); lane(467, 361); lane(466, 362, 468);
  lane(474, 361); lane(473, 362, 474); lane(471, 363, 479);
  lane(479, 362, 480); lane(480, 361); lane(480, 360); lane(480, 359);
  lane(479, 358, 480); lane(479, 357); lane(479, 356); lane(479, 355, 480);
  lane(480, 354, 482); lane(482, 353, 483); lane(483, 352);
  const generatedSuppressions = [...new Set([...map.generatedSuppressions, ...trees.map(n => 'resource-' + n)])].sort();
  return { ...map, cells, objects, generatedSuppressions };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  makeMapChange(process.argv.slice(2), {
    island: MAIN_PLACE, survey: { minX: 450, minY: 349, maxX: 486, maxY: 369 },
    change: layFold, reaches: [...houses.flatMap(([, x, y]) => [[x, y + 1], [x, y + 2]] as const), [459, 363], [471, 364]],
    says: () => 'Yarrow Fold, the three doors and the lane to Bell Lake.',
  });
}
