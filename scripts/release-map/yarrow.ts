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
  ['village-willow-street-lamp', 471, 365], ['village-prop-lamp-garden', 478, 361],
  ['village-willow-street-lamp', 481, 360], ['isle-prop-isle-signpost', 480, 363],
  ['hearth-prop-cf-barrel-apples', 458, 361], ['hearth-prop-cf-barrel', 462, 361],
  ['hearth-prop-cf-chest', 464, 361], ['hearth-prop-cf-hearth-well', 470, 360],
  ['village-prop-cf-hearth-bench', 467, 365], ['hearth-prop-cf-farm-potted-flowers', 466, 360],
  ['hearth-prop-cf-chest', 477, 361], ['hearth-prop-cf-farm-potted-flowers', 472, 361],
  ['village-tree-cf-apple-fruiting', 455, 358], ['village-tree-cf-pear-fruiting', 469, 355],
] as const;

// A resource number can mean a different deposit in another save. Pin both
// number and position for trees. Only clear generated iron on the store step.
const trees = [
  [294982,453,354], [295819,458,355], [296654,461,356], [297486,461,357], [298316,459,358], [298323,466,358],
  [300827,474,361], [300830,477,361], [301654,469,362], [301656,471,362], [303325,476,364],
  [302498,481,363], [304975,462,366], [304982,469,366], [307484,475,367], [308309,468,368],
] as const;
export function yardClearance(tables: RowTables): Set<string> {
  const rows = (tables.world_resource ?? []).filter(r => Number(r.spaceId ?? 0) === 0);
  const clear = new Set<string>();
  for (const [id, x, y] of trees) {
    const row = rows.find(r => Number(r.id) === id);
    if (row && (Number(row.tileX) !== x || Number(row.tileY) !== y || !String(row.kind).startsWith('tree_')))
      throw Error('Recheck the tree at ' + key(x, y));
    clear.add(String(id));
  }
  for (const r of rows) if (Number(r.tileX) === 475 && Number(r.tileY) === 361 &&
    r.kind === 'ore_iron' && Number(r.spawnSiteId) === 300828) clear.add(String(r.id));
  return clear;
}

export function layFold(map: MapDocumentV3, tables: RowTables): MapDocumentV3 {
  const cells = { ...map.cells }, objects = [...map.objects];
  const clear = yardClearance(tables);
  const taken = takenTiles(tables, clear);
  const bush = objects.find(o => o.id === 'isle-hide-bush-berries-463-362');
  if (!bush || bush.tileX !== 463 || ![362, 356].includes(bush.tileY) || taken.has('463,356'))
    throw Error('Recheck the berry bush beside the packhouse');
  objects[objects.indexOf(bush)] = { ...bush, tileY: 356 };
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
      if (cell?.parts?.some(p => p.family === 'village_trail')) continue;
      if (cell?.collision || cell?.elevation || (cell?.surface ?? map.baseSurface) !== 'grass') throw Error('Changed ground at ' + tile);
      cells[tile] = { elevation: 0, ...cell, surface: 'grass', biome: 'meadow',
        parts: [...(cell?.parts ?? []), { slot: 'surface', family: 'village_trail' }] };
    }
  }
  lane(460, 361); lane(459, 362, 461); lane(459, 363, 470); lane(460, 364, 477);
  lane(467, 360); lane(467, 361); lane(466, 362, 468);
  lane(474, 361); lane(473, 362, 474); lane(471, 363, 479);
  lane(479, 362, 480); lane(480, 361); lane(480, 360); lane(480, 359);
  lane(479, 358, 480); lane(479, 357); lane(479, 356); lane(479, 355, 480);
  lane(479, 354, 480); lane(477, 353, 479); lane(468, 352, 477);
  lane(461, 353, 468); lane(452, 352, 461);
  // Follow the foot of the cliff as far as the existing camp dirt.
  if (cells['448,332']?.surface !== 'dirt') throw Error('Camp path moved');
  for (let y = 333; y <= 351; y++) {
    const start = y <= 334 ? 448 : y <= 337 ? 449 : 452;
    const end = y < 334 ? 448 : y < 337 ? 449 : 452;
    for (let x = start; x <= end; x++) {
      if (taken.has(key(x, y)) || objects.some(o => o.enabled && o.tileX === x && o.tileY === y))
        throw Error('Recheck the trail at ' + key(x, y));
    }
    lane(start, y, end);
  }
  // The two old stumps belong to the terrain decoration layer, not a tree row.
  const generatedSuppressions = [...new Set([...map.generatedSuppressions, 'decoration-20000000360',
    'decoration-20000000362', ...[...clear].map(n => 'resource-' + n)])].sort();
  return { ...map, cells, objects, generatedSuppressions };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  makeMapChange(process.argv.slice(2), {
    island: MAIN_PLACE, survey: { minX: 448, minY: 332, maxX: 486, maxY: 370 },
    change: layFold, reaches: [...houses.flatMap(([, x, y]) => [[x, y + 1], [x, y + 2]] as const), [459, 363], [471, 364], [452, 351], [448, 332]],
    says: () => 'Yarrow Fold, the three doors and the lane to Bell Lake.',
  });
}
