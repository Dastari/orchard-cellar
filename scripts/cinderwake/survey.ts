/**
 * Finds every place of Cinderwake where the drawing breaks: cliffs without a rim, walls that do not meet, lava that misses its fall or its bridge,
 * a coast without an edge, stairs under paving, a sea with cut shades, and feet that are stopped where nothing is drawn.
 * It knows what `surveyMapDocument` of @orchard/sim does not: the pictures that are laid on this island one by one.
 *
 *   npx tsx scripts/cinderwake/survey.ts <map.json> [--out report.json] [--at-most 0]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { activeSurvivalLandmarks, bootstrapContentRegistry, collisionMapForCompiledMapDocument, compileMapDocument, createTileWalker, parseMapDocumentV3, surveyMapDocument, terrainDocumentForMapV3, TOPSIDE_SPACE_ID, type MapDocumentV3 } from '../../packages/sim/src/index.js';
import { cinderwakeSeaField } from '../../packages/engine/src/cinderwake-sea.js';
import { liveMapObjectCollisionObstacles } from '../../packages/engine/src/live-map-runtime.js';
import { AROUND, CLIFF, GEOLOGY, inIsland, ISLAND, isLava, isLooseKerb, isOldWall, key, PAVING, RAIL, readCinderGround, REEF_FOAM, reefTiles, SIDES, SPAN, tileOf, type CinderGround, type Laid, type Tile } from './ground.js';
import { BEHIND } from './woods.js';

/** `root`: what has to be mended, the map, the rule that chooses the tiles, or the picture. */
export const CINDER_FAULTS = {
  rim_covered: { root: 'map', words: 'The rim of a cliff lies under a picture of the floor' },
  wall_open_at_step: { root: 'art', words: 'The wall has a hole where the cliff turns' },
  coast_without_edge: { root: 'map', words: 'Land ends in the sea without an edge' },
  coast_wall_crowned: { root: 'map', words: 'A second crown runs through the middle of a high wall' },
  coast_wall_missing: { root: 'map', words: 'The wall under the south coast is missing or too short' },
  coast_tooth: { root: 'map', words: 'A tongue of land one tile wide has no room for its two edges' },
  coast_wall_loose: { root: 'map', words: 'A piece of coast wall hangs under nothing' },
  wall_on_flat_ground: { root: 'map', words: 'A picture of a wall stands where the ground has no step' },
  ledge_too_narrow: { root: 'map', words: 'Two walls run into each other: the ledge between them is less than two tiles deep' },
  lava_too_thin: { root: 'map', words: 'A tooth or a neck of lava less than three tiles wide' },
  gap_in_lava_too_thin: { root: 'map', words: 'A strip of ash in the lava less than two tiles wide' },
  lava_picture_missing: { root: 'map', words: 'The ground says lava and the picture does not, or the other way round' },
  lava_seam: { root: 'rules', words: 'Two patterns of lava meet in a straight line' },
  fall_off_river: { root: 'map', words: 'The lava fall is not as wide as its river, or not below it' },
  river_off_bridge: { root: 'map', words: 'The river comes out from under the bridge at another place than it went in' },
  lava_under_road: { root: 'map', words: 'Lava runs under the paving of a road, which closes the road' },
  road_into_rail: { root: 'map', words: 'A road ends at the railing of a bridge' },
  kerb_loose: { root: 'map', words: 'A kerb lies on the ash without its road' },
  stairs_covered: { root: 'map', words: 'Paving lies over the steps' },
  sea_over_land: { root: 'map', words: 'Surf is laid behind high ground and shows on top of it' },
  foam_on_land: { root: 'map', words: 'Surf washes around rocks that stand on dry land' },
  sea_faded_twice: { root: 'map', words: 'A picture of the sea fades by itself, and the game fades it once more: that makes a band' },
  sea_hole: { root: 'map', words: 'The dark water has a hole: no picture of the sea lies there' },
  sea_cut: { root: 'rules', words: 'The deep water ends in a straight line' },
  feet_stopped: { root: 'map', words: 'Open ground that nobody can walk on, with nothing to show for it' },
  feet_too_free: { root: 'map', words: 'People walk where a wall, lava or the sea is drawn' },
} as const satisfies Readonly<Record<string, { readonly root: 'map' | 'rules' | 'art'; readonly words: string }>>;
export type CinderFaultKind = keyof typeof CINDER_FAULTS;
export interface CinderFault { readonly kind: CinderFaultKind; readonly detail: string; readonly tiles: readonly Tile[] }

/** Where a tile of this height is seen: every level lifts it by one row. */
export const seenAt = (ground: CinderGround, x: number, y: number): Tile => [x, y - ground.level(x, y)];

/** The tiles that the fortress of the caldera hides: nobody sees them, so they may be closed. */
const behindFort = (x: number, y: number): boolean => x >= 711 && x <= 731 && y >= 94 && y <= 101;

/** Tiles no further apart than `reach` make one place. */
function places(tiles: readonly Tile[], reach = 2): Tile[][] {
  const left = new Map(tiles.map(tile => [key(...tile), tile])), found: Tile[][] = [];
  for (const [at, tile] of left) {
    left.delete(at); const place = [tile];
    for (const [x, y] of place) for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) { const near = key(x + dx, y + dy), next = left.get(near); if (next !== undefined) { left.delete(near); place.push(next); } }
    found.push(place.sort((a, b) => a[1] - b[1] || a[0] - b[0]));
  }
  return found;
}

/** True when some square of `size` tiles around the tile matches all through. */
function inSquare(x: number, y: number, size: number, matches: (x: number, y: number) => boolean): boolean {
  for (let top = y - size + 1; top <= y; top += 1) for (let left = x - size + 1; left <= x; left += 1) {
    let whole = true; for (let i = 0; whole && i < size * size; i += 1) whole = matches(left + i % size, top + Math.floor(i / size));
    if (whole) return true;
  }
  return false;
}

/** The tiles of a cliff picture that are drawn right up to their borders, so that two of them side by side close the wall. */
export function openCliffFrames(sheet: { readonly frames: { readonly base: readonly (readonly string[])[] } }): Set<number> {
  const open = new Set<number>(), solid = (character: string | undefined) => character !== undefined && character !== '.' && character !== ' ';
  // The wall itself: 6-8 below the crown, 9-11 the shaft, 12-14 the foot without its last three rows.
  for (let frame = 6; frame <= 14; frame += 1) { const rows = sheet.frames.base[frame] ?? []; if (rows.length !== 16 || rows.slice(frame < 9 ? 8 : 0, frame < 12 ? 16 : 13).some(row => !solid(row[0]) || !solid(row[15]))) open.add(frame); }
  return open;
}

/** Every opaque floor picture. The cliff's own rim is drawn before them, so any of them hides it. */
const isFloor = (laid: Laid): boolean => !laid.object && (laid.asset === GEOLOGY && !isLava(laid) && !isOldWall(laid) || laid.asset === PAVING);

export function surveyCinderwake(map: MapDocumentV3, cliffSheet?: Parameters<typeof openCliffFrames>[0]): CinderFault[] {
  const ground = readCinderGround(map), { level, kind, laid, way } = ground, by = new Map<string, { readonly kind: CinderFaultKind; readonly detail: string; readonly tiles: Tile[] }>();
  const mark = (name: CinderFaultKind, detail: string, x: number, y: number) => { const at = `${name}|${detail}`, group = by.get(at) ?? { kind: name, detail, tiles: [] }; group.tiles.push([x, y]); by.set(at, group); };
  const land = (x: number, y: number) => { const own = kind(x, y); return own === 'ash' || own === 'lava'; };
  const stairs = new Set(ground.stairs.flatMap(({ x, y }) => [key(x, y), key(x, y - 1)]));
  const banks = (x: number, y: number, step: number) => [1, 2, 3].some(n => kind(x, y + n * step) === 'lava' && [1, 2, 3].slice(0, n - 1).every(m => way(x, y + m * step)));
  const bridge = (x: number, y: number) => laid(x, y).some(({ asset }) => asset === SPAN || asset === RAIL) || way(x, y) && banks(x, y, -1) && banks(x, y, 1);
  const wallAt = (x: number, y: number) => laid(x, y).find(one => isOldWall(one) || one.asset === CLIFF && one.frame >= 6);
  /** Hidden by higher ground to the south, which is drawn one row further up for every level. */
  const behindLand = (x: number, y: number) => [1, 2, 3].some(up => level(x, y + up) >= up);
  const rimAt = (x: number, y: number) => laid(x, y).some(({ asset }) => asset === CLIFF);
  const reefs = reefTiles(land), drawn = (x: number, y: number) => laid(x, y).find(one => one.asset === GEOLOGY && isLava(one)) ?? laid(x, y).find(isLava);
  const open = cliffSheet === undefined ? new Set<number>() : openCliffFrames(cliffSheet);

  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) {
    const own = kind(x, y), high = level(x, y), here = laid(x, y), lower = AROUND.map(([dx, dy]) => level(x + dx, y + dy) < high);
    // 1. Cliffs of the land itself, drawn by the game from the heights.
    if (land(x, y) && lower.some(Boolean) && !stairs.has(key(x, y))) {
      if (here.some(isFloor) && !here.some(({ asset, objectId }) => asset === CLIFF && objectId > 'summit-road')) mark('rim_covered', lower[4] ? 'front' : lower[2] || lower[6] ? 'side' : lower[0] ? 'back' : 'turn', x, y);
      if (open.size > 0 && lower[4] && (lower[2] || lower[6] || SIDES.some(([dx]) => dx !== 0 && land(x + dx, y) && level(x + dx, y + 1) === high))) mark('wall_open_at_step', `level ${high}`, x, y);
      if (lower[4]) for (let depth = 1; depth <= 2; depth += 1) if (land(x, y + depth) && level(x, y + depth) > 0 && level(x, y + depth) > level(x, y + depth + 1)) { mark('ledge_too_narrow', `level ${level(x, y + depth)}`, x, y + depth); break; }
    }
    // 2. The coast of the lowest land is laid by hand, and so is the wall that every coast stands on.
    if (land(x, y) && high === 0 && !bridge(x, y)) {
      const wet = AROUND.map(([dx, dy]) => kind(x + dx, y + dy) === 'sea' && !laid(x + dx, y + dy).some(({ asset }) => asset.startsWith('tile_cf_quay')));
      const built = here.some(({ asset }) => asset.startsWith('tile_cf_quay'));
      if (!built && wet.some(Boolean) && !rimAt(x, y) && own === 'ash') mark('coast_without_edge', wet[4] ? 'south' : wet[0] ? 'north' : wet[2] || wet[6] ? 'side' : 'turn', x, y);
    }
    if (land(x, y) && !(reefs.has(key(x, y)) && here.some(({ asset, frame }) => asset === CLIFF && frame >= 6 && frame <= 8)) && kind(x, y + 1) === 'sea' && !here.some(({ asset }) => asset.startsWith('tile_cf_quay'))) {
      const wall = wallAt(x, y + 1);
      if (wall === undefined) mark('coast_wall_missing', `under level ${high}`, x, y + 1);
      else { let rows = 1; while (wallAt(x, y + 1 + rows) !== undefined || behindLand(x, y + 1 + rows)) rows += 1; if (rows < 3 && kind(x, y + 1 + rows) === 'sea') mark('coast_wall_missing', `${rows} of 3 rows`, x, y + rows); }
      if (wall !== undefined && isOldWall(wall) && wall.frame === 32 && high > 0) mark('coast_wall_crowned', `under level ${high}`, x, y + 1);
    }
    if (land(x, y) && !reefs.has(key(x, y)) && !inSquare(x, y, 2, land)) mark('coast_tooth', `level ${high}`, x, y);
    if (own === 'sea' && wallAt(x, y) !== undefined) { let up = y; while (up > y - 4 && kind(x, up) === 'sea' && wallAt(x, up) !== undefined) up -= 1; if (!land(x, up) && up > y - 4) mark('coast_wall_loose', 'no land above it', x, y); }
    if (land(x, y) && high > 0 && here.some(one => isOldWall(one) || one.asset === 'tile_cf_volcano_design_sheet' && !isLava(one))) mark('wall_on_flat_ground', `level ${high}`, x, y);
    if (own === 'sea' && here.some(one => !one.object && one.asset === GEOLOGY) && behindLand(x, y)) mark('sea_over_land', 'hidden', x, y);
    if (own === 'ash' && !reefs.has(key(x, y)) && here.some(({ asset }) => asset === REEF_FOAM)) mark('foam_on_land', `level ${high}`, x, y);
    if (here.some(({ asset, frame }) => asset === GEOLOGY && frame < 16 || asset === 'prop_cf_cinder_swell' && frame >= 8)) mark('sea_faded_twice', 'open sea', x, y);
    // 3. Lava.
    const flows = (a: number, b: number) => kind(a, b) === 'lava' || bridge(a, b) && (kind(a, b) === 'ash' || kind(a, b) === 'lava');
    if (own === 'lava') {
      if (!inSquare(x, y, 3, flows)) mark('lava_too_thin', `level ${high}`, x, y);
      if (!here.some(isLava)) mark('lava_picture_missing', 'lava without a picture', x, y);
      for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
        const mine = drawn(x, y), other = drawn(x + dx, y + dy), family = (one: Laid) => one.asset === GEOLOGY && one.frame >= 141 ? 'pool' : 'flow';
        if (mine !== undefined && other !== undefined && level(x + dx, y + dy) === high && family(mine) !== family(other)) mark('lava_seam', dx === 1 ? 'upright' : 'level', x, y);
      }
      if (here.some(({ asset }) => asset === PAVING)) mark('lava_under_road', `level ${high}`, x, y);
    } else if (own === 'ash') {
      if (here.some(isLava)) mark('lava_picture_missing', 'a picture of lava on ash', x, y);
      if (!bridge(x, y) && !inSquare(x, y, 2, (a, b) => kind(a, b) !== 'lava')) mark('gap_in_lava_too_thin', `level ${high}`, x, y);
    }
    if (here.some(({ asset, frame }) => asset === PAVING && frame === 0) && [-1, 1].some(dy => laid(x, y + dy).some(({ asset }) => asset === RAIL))) mark('road_into_rail', `level ${high}`, x, y);
    // 4. Stairs: the steps of a flight fill the rows between the two heights.
    if (here.some(one => isLooseKerb(one, x, y, (nx, ny) => stairs.has(key(nx, ny)) || laid(nx, ny).some(({ asset }) => asset === PAVING || asset.startsWith('tile_cf_quay_'))))) mark('kerb_loose', `level ${high}`, x, y);
    if (stairs.has(key(x, y)) && here.some(({ asset }) => asset === PAVING) && level(x, y + 1) < high) mark('stairs_covered', `level ${high}`, x, y);
  }

  // 5. Falls and bridges: the river has one width and one middle above and below.
  const span = (x: number, y: number): readonly [number, number] | null => { let from = x, to = x; if (kind(x, y) !== 'lava') return null; while (kind(from - 1, y) === 'lava') from -= 1; while (kind(to + 1, y) === 'lava') to += 1; return [from, to]; };
  for (const fall of ground.falls) {
    const half = (fall.width - 1) / 2; let crest = fall.y - 5; const top = level(fall.x, crest);
    for (; crest < fall.y + 3 && level(fall.x, crest + 1) === top && kind(fall.x, crest + 1) !== 'sea'; crest += 1);
    for (const [side, y] of [['above', crest], ['below', crest + 1]] as const) {
      if (fall.sea && side === 'below') continue;
      // The two rows next to the fall as well, or its river has a shoulder right beside it.
      for (const row of [y, y + (side === 'above' ? -1 : 1), y + (side === 'above' ? -2 : 2)]) {
        const river = span(fall.x, row); if (river !== null && river[0] === fall.x - half && river[1] === fall.x + half) continue;
        mark('fall_off_river', `${side}: ${river === null ? 'no lava' : `${river[1] - river[0] + 1} wide at ${river[0]}`}, the fall ${fall.width} at ${fall.x - half}`, fall.x, row); break;
      }
    }
  }
  const bridged = [] as Tile[]; for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) if (bridge(x, y)) bridged.push([x, y]);
  for (const place of places(bridged)) {
    const top = place[0]![1] - 1, bottom = place.at(-1)![1] + 1, middle = place.find(([x]) => kind(x, top) === 'lava')?.[0];
    const above = span(middle ?? place[0]![0], top), belowX = place.find(([x]) => kind(x, bottom) === 'lava')?.[0], below = belowX === undefined ? null : span(belowX, bottom);
    if (above === null || below === null || above[0] !== below[0] || above[1] !== below[1]) mark('river_off_bridge', `in at ${above?.join('-') ?? '?'}, out at ${below?.join('-') ?? '?'}`, middle ?? place[0]![0], top);
  }

  // 6. The deep water: from one half tile to the next its strength changes softly.
  const field = cinderwakeSeaField({ prefabs: map.prefabs, objects: map.objects } as Parameters<typeof cinderwakeSeaField>[0]), across = (ISLAND.maxX - ISLAND.minX + 1) * 2, down = field.length / across;
  for (let y = 0; y < down; y += 1) for (let x = 0; x < across; x += 1) {
    const mine = field[y * across + x]!, right = x + 1 < across ? field[y * across + x + 1]! : 0, below = y + 1 < down ? field[(y + 1) * across + x]! : 0;
    if (Math.max(Math.abs(mine - right), Math.abs(mine - below), x === 0 || y === 0 ? mine : 0) > SOFT_STEP && kind(ISLAND.minX + (x >> 1), ISLAND.minY + (y >> 1)) === 'sea') mark('sea_cut', 'a hard edge', ISLAND.minX + (x >> 1), ISLAND.minY + (y >> 1));
  }

  // Every tile in the deep water needs a picture of it: a square of swell, a single tile, or surf.
  const watery = new Set<string>(), prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  for (const { prefabId, tileX, tileY, enabled } of map.objects) { const prefab = prefabs.get(prefabId); if (enabled && prefab !== undefined && inIsland(tileX, tileY)) for (const { assetName, visual } of prefab.placements) {
    if (assetName === 'prop_cf_cinder_swell') for (let i = 0; i < 16; i += 1) watery.add(key(tileX - 1 + i % 4, tileY - 1 + Math.floor(i / 4)));
    else if (assetName === 'tile_cf_cinder_flow_shelf' || assetName === GEOLOGY && (visual.frameIndex >= 35 && visual.frameIndex <= 50 || visual.frameIndex >= 131 && visual.frameIndex <= 140 || visual.frameIndex >= 381)) watery.add(key(tileX, tileY));
  } }
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) if (kind(x, y) === 'sea' && !watery.has(key(x, y)) && wallAt(x, y) === undefined && !behindLand(x, y) && !laid(x, y).some(({ asset }) => asset.startsWith('tile_cf_quay')) && field[(y - ISLAND.minY) * 2 * across + (x - ISLAND.minX) * 2]! > SOFT_STEP) mark('sea_hole', 'no water drawn', x, y);

  // 7. Feet against the drawing.
  const collision = collisionMapForCompiledMapDocument(compileMapDocument(terrainDocumentForMapV3(map))), walker = createTileWalker(collision, liveMapObjectCollisionObstacles(map));
  // A wood closes the ground its trunks stand on, and at its edge a part of the tiles beside them.
  const treed = (x: number, y: number) => map.cells[key(x, y)]?.parts?.some(({ slot }) => slot === 'forest') === true;
  const wooded = (x: number, y: number) => { const cell = map.cells[key(x, y)]; return treed(x, y) || cell?.collisionReason === 'forest' || cell?.collisionReason === BEHIND || cell?.parts?.some(({ slot }) => slot === 'solid') === true && AROUND.some(([dx, dy]) => treed(x + dx, y + dy)); };
  for (let y = ISLAND.minY; y <= ISLAND.maxY; y += 1) for (let x = ISLAND.minX; x <= ISLAND.maxX; x += 1) {
    const own = kind(x, y), stands = walker.stand(x, y);
    if (own === 'ash' && !stands && !behindFort(x, y) && !wooded(x, y) && !stairs.has(key(x, y)) && walker.obstaclesOn(x, y).length === 0 && !AROUND.some(([dx, dy]) => walker.obstaclesOn(x + dx, y + dy).length > 0 || !['ash', 'other'].includes(kind(x + dx, y + dy)) || level(x + dx, y + dy) !== level(x, y))) mark('feet_stopped', 'open ash', x, y);
    if (own === 'lava' && stands) mark('feet_too_free', 'on lava', x, y);
    if (own === 'sea' && stands && !laid(x, y).some(({ asset }) => asset.startsWith('tile_cf_quay') || asset === 'prop_cf_fishing_dock')) mark('feet_too_free', 'on the sea', x, y);
    for (const [dx, dy] of [[1, 0], [0, 1]] as const) if (level(x + dx, y + dy) !== level(x, y) && !stairs.has(key(x, y)) && !stairs.has(key(x + dx, y + dy)) && walker.walk(x, y, dx, dy)) mark('feet_too_free', 'over a cliff', x, y);
  }
  return [...by.values()].flatMap(({ kind: name, detail, tiles }) => places(tiles).map(place => ({ kind: name, detail, tiles: place }))).sort((a, b) => Object.keys(CINDER_FAULTS).indexOf(a.kind) - Object.keys(CINDER_FAULTS).indexOf(b.kind) || a.tiles[0]![1] - b.tiles[0]![1] || a.tiles[0]![0] - b.tiles[0]![0]);
}
/** The most that the shade of the deep water may change over half a tile, of 255. The shelf fades over four tiles at least; anything steeper reads as a line. */
const SOFT_STEP = 90;

export const readMap = (path: string): MapDocumentV3 => { const file = JSON.parse(readFileSync(path, 'utf8')) as { mapRow?: { documentJson: string } }; return parseMapDocumentV3(file.mapRow?.documentJson ?? JSON.stringify(file), activeSurvivalLandmarks(bootstrapContentRegistry(), TOPSIDE_SPACE_ID)); };
export const cliffSheet = () => JSON.parse(readFileSync(new URL(`../../packages/assets/tiles/${CLIFF}.tile.json`, import.meta.url), 'utf8')) as Parameters<typeof openCliffFrames>[0];
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name: string) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? undefined : process.argv[at + 1]; };
  const map = readMap(process.argv[2] ?? ''), faults = surveyCinderwake(map, cliffSheet()), old = surveyMapDocument(map, ISLAND);
  for (const [kind, { root, words }] of Object.entries(CINDER_FAULTS)) {
    const list = faults.filter(fault => fault.kind === kind); if (list.length === 0) continue;
    console.log(`${kind} (${root}): ${words}. ${list.length} places, ${list.reduce((sum, { tiles }) => sum + tiles.length, 0)} tiles`);
    for (const detail of new Set(list.map(fault => fault.detail))) { const same = list.filter(fault => fault.detail === detail); console.log(`  ${detail}: ${same.slice(0, 14).map(({ tiles }) => `${tiles[0]![0]},${tiles[0]![1]}${tiles.length > 1 ? ` (${tiles.length})` : ''}`).join('; ')}${same.length > 14 ? `; and ${same.length - 14} more` : ''}`); }
  }
  console.log(`the survey of every island: ${old.length} places ${JSON.stringify(old.reduce<Record<string, number>>((sum, { kind }) => ({ ...sum, [kind]: (sum[kind] ?? 0) + 1 }), {}))}`);
  const out = option('out'); if (out !== undefined) writeFileSync(out, `${JSON.stringify({ faults, old }, null, 1)}\n`);
  const most = option('at-most'); if (most !== undefined && faults.length + old.length > Number(most)) process.exitCode = 2;
}
export { inIsland, tileOf };
