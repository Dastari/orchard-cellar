/** The whole mend of Cinderwake, made from the map of the day. Pure: reads and writes nothing. Heights, roads, things and people keep their places. */
import { normalizeMapDocumentV3, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';
import { cinderwakeLavaFrame } from '../../packages/engine/src/cinderwake-terrain.js';
import { ashFrame } from '../cinderwake-geology-art.js';
import { shoreFrame } from '../cinderwake-shore.js';
import { settleBridge } from './bridge.js';
import { AROUND, CLIFF, GEOLOGY, inIsland, ISLAND, isHotAsh, isLava, isLooseKerb, isOldWall, isPlainAsh, key, LAVAFALL, PAVING, RAIL, readCinderGround, REEF_FOAM, reefTiles, SPAN, tileOf } from './ground.js';
import { FALLS, lavaTiles } from './lava.js';

export interface ArtEntry { readonly assetId: number; readonly name: string }
export interface CinderMend { readonly document: MapDocumentV3; readonly cooled: readonly string[]; readonly molten: readonly string[]; readonly gone: readonly string[]; readonly removed: number; readonly laid: number }
/** The mark of a mended island: the rims of its coast. */
const MARK = 'summit-rim-', COLLECTION = { id: 'cinderwake-cliffs', label: 'Cinderwake cliffs', color: '#946555' };
/** The first picture of lava that cools in the sea. */
const HISS = 131;
/** The wall under the south coast is this high. */
const COAST_ROWS = 3;
const SWELL = 'prop_cf_cinder_swell', SHELF = 'tile_cf_cinder_flow_shelf';
const between = (n: number, low: number, high: number) => n >= low && n <= high;
const isFoam = (asset: string, frame: number) => asset === GEOLOGY && (between(frame, 35, 50) || between(frame, 381, 411));

/** The pieces of the cliff sheet for a tile of land, by its lower neighbours clockwise from the north: `scripts/cinderwake/cliff-art.ts` draws them. */
export function rimFrames(lower: readonly boolean[]): number[] {
  const [n, ne, e, se, s, sw, w, nw] = lower as [boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean], frames: number[] = [];
  if (n) frames.push(...(w && e ? [0, 2] : [w ? 0 : e ? 2 : 1])); if (s) frames.push(...(w && e ? [6, 8] : [w ? 6 : e ? 8 : 7]));
  if (!n && !s) { if (w) frames.push(3); if (e) frames.push(5); }
  if (se && !s && !e) frames.push(15); if (sw && !s && !w) frames.push(16); if (ne && !n && !e) frames.push(17); if (nw && !n && !w) frames.push(18);
  return frames;
}

/** Single tiles of sea that cut into the coast, too narrow for any edge, become land as high as the land around them. The two in the third line let the eastern
 * river pour into the sea over its whole width. */
const NEW_LAND: ReadonlyMap<string, number> = new Map([
  ['698,64', 3], ['642,99', 2], ['625,160', 0], ['626,160', 0], ['638,190', 0], ['761,190', 0], ['659,206', 0], ['688,219', 0], ['698,222', 0], ['664,207', 0], ['621,160', 0], ['621,162', 0], ['637,193', 0], ['695,223', 0],
  ['768,189', 0], ['768,190', 0],
  // The cliff under the western river goes down in even steps to its fall, so that the bank beside it stays open.
  ['681,182', 1], ['682,182', 1], ['683,182', 1], ['684,182', 1], ['684,183', 1], ['685,183', 1], ['685,184', 1], ['686,183', 1], ['686,184', 1], ['686,185', 1], ['687,184', 1], ['687,185', 1], ['688,185', 1], ['689,185', 1],
]);

/** `taken`: the tiles where somebody or something is. No lava comes there. */
export function mendCinderwake(before: MapDocumentV3, art: readonly ArtEntry[], assetRegistryRevision: string, taken: ReadonlySet<string> = new Set()): CinderMend {
  if (before.objects.some(({ id }) => id.startsWith(MARK))) throw new Error('the cliffs of Cinderwake are already mended');
  const map = settleBridge(before);
  const ground = readCinderGround(map), { laid } = ground, level = (x: number, y: number) => NEW_LAND.get(key(x, y)) ?? ground.level(x, y), kind = (x: number, y: number) => NEW_LAND.has(key(x, y)) ? 'ash' : ground.kind(x, y), prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab])), added: MapObjectInstance[] = [];
  const bridge = (x: number, y: number) => laid(x, y).some(({ asset }) => asset === SPAN || asset === RAIL), quay = (x: number, y: number) => laid(x, y).some(({ asset }) => asset.startsWith('tile_cf_quay'));
  const was = (x: number, y: number) => kind(x, y) === 'lava', lava = lavaTiles(was, bridge, (x, y) => taken.has(key(x, y)) && !was(x, y)), sea = (x: number, y: number) => kind(x, y) === 'sea' && !quay(x, y);
  for (const tile of lava) { const [x, y] = tileOf(tile); if (kind(x, y) !== 'ash' && kind(x, y) !== 'lava') throw new Error(`the lava would leave the island at ${tile}`); }
  const near = (x: number, y: number, far: number) => { for (let dy = -far; dy <= far; dy += 1) for (let dx = -far; dx <= far; dx += 1) if (dx * dx + dy * dy <= far * far + 1 && lava.has(key(x + dx, y + dy))) return true; return false; };

  const prefabFor = (name: string, frame: number): MapPrefabDocumentV2 => {
    const id = `cinderwake-${name.replace('tile_cf_cinder_', '').replace('tile_cf_', '').replaceAll('_', '-')}-${frame}`, known = prefabs.get(id); if (known !== undefined) return known;
    const entry = art.find(one => one.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`);
    const made: MapPrefabDocumentV2 = { schemaVersion: 2, kind: 'map_prefab', id, title: `${name} ${frame}`, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'], collection: COLLECTION, behaviors: [{ kind: 'static' }], cells: [],
      placements: [{ id: 'visual', assetId: entry.assetId, assetName: name, visual: { kind: 'variant', name: 'base', frameIndex: frame }, tileX: 0, tileY: 0, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false }] };
    prefabs.set(id, made); return made;
  };
  const lay = (what: string, x: number, y: number, name: string, frame: number, turn = 0) => { const { id } = prefabFor(name, frame);
    added.push({ id: `summit-${what}-${x}-${y}${turn > 0 ? `-${turn}` : ''}`, prefabId: id, prefabRevision: 1, tileX: x, tileY: y, elevation: level(x, y), layer: 'ground', quarterTurns: 0, flipX: false, enabled: true }); };

  // 1. The ground: lava where the rivers run now. Heights stay.
  const cells = { ...map.cells }, cooled: string[] = [], molten: string[] = [];
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) {
    const at = key(x, y); if (NEW_LAND.has(at) && cells[at] !== undefined) cells[at] = { ...cells[at]!, elevation: level(x, y), surface: 'stone', biome: 'volcanic_ash' };
    const cell = cells[at]; if (cell === undefined || was(x, y) === lava.has(at)) continue;
    if (lava.has(at)) { cells[at] = { ...cell, biome: 'lava', collision: 'force_block', collisionReason: 'lava' }; molten.push(at); }
    else { const open = { ...cell, biome: 'volcanic_ash' as const }; delete open.collision; delete open.collisionReason; cells[at] = open; cooled.push(at); }
  }

  // 2. The coast: a rim around the lowest land, and one wall under every south coast, behind the lava falls as well.
  const land = (x: number, y: number) => kind(x, y) === 'ash' || kind(x, y) === 'lava';
  const reefs = reefTiles(land), steps = new Set(ground.stairs.flatMap(({ x, y }) => [key(x, y), key(x, y - 1)]));
  const rims = new Set<string>(), wall = new Map<string, number>();
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) {
    if (!land(x, y) || quay(x, y)) continue;
    const high = level(x, y), lower = AROUND.map(([dx, dy]) => level(x + dx, y + dy) < high || high === 0 && sea(x + dx, y + dy));
    if (lower.some(Boolean)) rims.add(key(x, y));
    if (high === 0 && !lava.has(key(x, y))) rimFrames(lower).forEach((frame, i) => lay('rim', x, y, CLIFF, frame, i));
    // Where a road runs along the edge, the rim lies on the paving.
    if (high > 0 && !steps.has(key(x, y)) && laid(x, y).some(({ asset }) => asset === PAVING)) rimFrames(lower).forEach((frame, i) => lay('top', x, y, CLIFF, frame, i));
    if (sea(x, y + 1) && !reefs.has(key(x, y))) for (let row = 1; row <= COAST_ROWS && sea(x, y + row); row += 1) wall.set(key(x, y + row), row);
  }
  for (const [at, row] of wall) { const [x, y] = tileOf(at), closed = (side: number) => wall.has(key(x + side, y)) || !sea(x + side, y); lay('wall', x, y, CLIFF, (row === COAST_ROWS ? 19 : 9) + (closed(-1) ? closed(1) ? 1 : 2 : 0)); }

  // The kerb of the quay road goes on over the tile of new land beside the quay.
  lay('kerb', 659, 206, PAVING, 3);

  // 3. The lava itself, in one pattern, and the glowing ash beside it.
  for (const tile of lava) { const [x, y] = tileOf(tile); lay('lava', x, y, GEOLOGY, cinderwakeLavaFrame(x, y)); }
  const besideSteps = new Set(ground.stairs.flatMap(({ x, y }) => [key(x - 1, y), key(x + 1, y), key(x - 1, y + 1), key(x + 1, y + 1)]).filter(at => !steps.has(at)));
  const hot = new Set<string>();
  for (const tile of lava) { const [px, py] = tileOf(tile); for (let y = py - 3; y <= py + 3; y += 1) for (let x = px - 3; x <= px + 3; x += 1) { const at = key(x, y); if (hot.has(at) || lava.has(at) || kind(x, y) === 'sea' || rims.has(at) || quay(x, y) || laid(x, y).some(({ asset }) => asset === PAVING)) continue; if (near(x, y, 1) || near(x, y, 2) || laid(x, y).some(isHotAsh)) hot.add(at); } }
  for (const at of hot) { const [x, y] = tileOf(at); lay('hot', x, y, GEOLOGY, ashFrame(x, y, true)); }

  // 4. What goes: laid ash (the ground draws it now), old lava, old walls, paving on steps, and plants that would stand in the new lava.
  const foamAt = new Set<string>(), gone: string[] = []; let removed = 0;
  const kept = map.objects.flatMap((object): MapObjectInstance[] => {
    const { id, tileX, tileY } = object, prefab = prefabs.get(object.prefabId); if (!inIsland(tileX, tileY) || prefab === undefined || !id.startsWith('summit-')) return [object];
    const at = key(tileX, tileY), pieces = prefab.placements.map(({ assetName, visual }) => ({ asset: assetName, frame: visual.frameIndex })), drop = () => { removed += 1; return []; };
    const fall = FALLS[id]; if (fall !== undefined) { const other = [...prefabs.values()].find(one => one.placements.length === 1 && one.placements[0]!.assetName === LAVAFALL && one.placements[0]!.visual.name === fall.picture); if (other === undefined) throw new Error(`the map lacks the lava fall "${fall.picture}"`); return [{ ...object, tileX: fall.x, tileY: fall.y, prefabId: other.id, prefabRevision: other.revision }]; }
    if (object.layer === 'ground') {
      const [only] = pieces.length === 1 ? pieces : [];
      // The game fades the deep water by itself. Pictures of the sea that fade a second time make bands.
      if (only?.asset === SWELL && between(only.frame, 8, 15)) { const whole = [...prefabs.values()].find(one => one.placements.length === 1 && one.placements[0]!.assetName === SWELL && one.placements[0]!.visual.frameIndex === only.frame % 4); if (whole === undefined) throw new Error('the map lacks the open swell'); return [{ ...object, prefabId: whole.id, prefabRevision: whole.revision }]; }
      if (only?.asset === GEOLOGY && between(only.frame, 0, 15)) { lay('sea', tileX, tileY, GEOLOGY, 35); return drop(); }
      if (only?.asset === GEOLOGY && between(only.frame, HISS, HISS + 9)) return drop();
      if (only?.asset === SHELF && !sea(tileX, tileY)) return drop();
      if (pieces.every(one => isPlainAsh(one) || isHotAsh(one) || isOldWall(one))) return drop();
      if (pieces.every(isLava)) { const [x, y] = [tileX, tileY], open = AROUND.every(([dx, dy]) => lava.has(key(x + dx, y + dy))); return pieces.every(({ asset }) => asset !== GEOLOGY) && lava.has(at) && open ? [object] : drop(); }
      if (pieces.every(({ asset }) => asset === 'tile_cf_volcano_design_sheet')) return drop(); // The old rampart behind the tower.
      // The steps have kerbs of their own, so the kerbs of the road end above and below them.
      if (pieces.every(({ asset }) => asset === PAVING) && lava.has(at)) { if (bridge(tileX, tileY - 1) || bridge(tileX, tileY + 1)) return drop(); throw new Error(`the lava would run under the road at ${at}`); } // The kerb ends where the bridge begins.
      if (pieces.every(({ asset }) => asset === PAVING) && (steps.has(at) || besideSteps.has(at))) return drop();
      if (pieces.length === 1 && isFoam(pieces[0]!.asset, pieces[0]!.frame)) { foamAt.add(at); return drop(); }
      return [object];
    }
    // A reef that has grown onto the island stands on dry rock: its columns stay, the foam around them goes.
    if (kind(tileX, tileY) === 'ash' && !reefs.has(at) && pieces.some(({ asset }) => asset === REEF_FOAM)) {
      if (sea(tileX - 1, tileY) || sea(tileX + 1, tileY)) { gone.push(`${prefab.title} at ${at}`); return drop(); } // These would hang over the edge.
      const id = `${prefab.id}-dry`, dry = prefabs.get(id) ?? { ...prefab, id, collection: COLLECTION, placements: prefab.placements.filter(({ assetName }) => assetName !== REEF_FOAM) }; prefabs.set(id, dry); return [{ ...object, prefabId: id }];
    }
    if (pieces.every(({ asset }) => asset === 'prop_cf_quay_pile')) return [object]; // The posts of the bridges.
    if (lava.has(at) || near(tileX, tileY, 1) && !was(tileX, tileY) && molten.some(tile => Math.hypot(tileOf(tile)[0] - tileX, tileOf(tile)[1] - tileY) < 2)) { gone.push(`${prefab.title} at ${at}`); return drop(); }
    return [object];
  });
  // Where paving beside the steps or under the fortress has gone, its kerb goes with it, and the kerb that leaned on that one.
  const stones = kept.flatMap(({ id, prefabId, tileX, tileY }) => { const prefab = prefabs.get(prefabId); return (prefab?.placements ?? []).filter(({ assetName }) => assetName === PAVING || assetName.startsWith('tile_cf_quay_')).map(({ assetName: asset, visual, tileX: dx, tileY: dy }) => ({ id, asset, frame: visual.frameIndex, x: tileX + dx - prefab!.pivot.tileX, y: tileY + dy - prefab!.pivot.tileY })); });
  const loose = new Set<string>();
  for (let found = true; found;) {
    const paved = new Set(stones.filter(({ id }) => !loose.has(id)).map(({ x, y }) => key(x, y))), before = loose.size;
    for (const stone of stones) if (stone.id.startsWith('summit-road-') && isLooseKerb(stone, stone.x, stone.y, (x, y) => paved.has(key(x, y)) || steps.has(key(x, y)))) loose.add(stone.id);
    found = loose.size > before;
  }
  // Higher ground is drawn one row further up for every level, so it hides the sea behind it, and a picture laid there would lie on top of the land.
  const hidden = ({ tileX: x, tileY: y, elevation, layer, prefabId }: MapObjectInstance) => layer === 'ground' && prefabs.get(prefabId)?.placements.every(({ assetName }) => assetName === GEOLOGY || assetName === CLIFF) === true && [1, 2, 3].some(up => up > elevation && level(x, y + up - elevation) >= up);
  // 5. The surf follows the shore: land, and the walls it stands on.
  const solid = (x: number, y: number) => !sea(x, y) || wall.has(key(x, y));
  const surf = new Set(foamAt); for (const at of wall.keys()) { const [x, y] = tileOf(at); for (const [dx, dy] of AROUND) if (!solid(x + dx, y + dy)) surf.add(key(x + dx, y + dy)); }
  // Where lava falls into the sea, the water glows and hisses, five tiles wide and two deep.
  const hissing = new Set<string>(); for (const { x, y, picture } of Object.values(FALLS)) if (picture === 'ocean') for (let i = 0; i < 10; i += 1) { const at = [x - 2 + i % 5, y + 1 + Math.floor(i / 5)] as const; hissing.add(key(...at)); lay('hiss', ...at, GEOLOGY, HISS + i); }
  // Surf that only touches the back corner of a rock would float alone: a north shore has none.
  const washes = (x: number, y: number) => AROUND.some(([dx, dy], i) => (i % 2 === 0 || dy < 0) && solid(x + dx, y + dy));
  for (const at of surf) { const [x, y] = tileOf(at); if (!solid(x, y) && !hissing.has(at)) lay('surf', x, y, GEOLOGY, washes(x, y) ? shoreFrame(x, y, solid) : 35); }

  const objects = [...kept.filter(object => !loose.has(object.id)), ...added].filter(object => !inIsland(object.tileX, object.tileY) || !hidden(object)), used = new Set(objects.map(({ prefabId }) => prefabId)), old = new Set(before.objects.map(({ prefabId }) => prefabId));
  return { document: normalizeMapDocumentV3({ ...map, cells, objects, prefabs: [...prefabs.values()].filter(({ id }) => used.has(id) || !old.has(id)) }), cooled, molten, gone, removed, laid: added.length };
}
