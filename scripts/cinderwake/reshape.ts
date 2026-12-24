/**
 * Changes the ground of the mended Cinderwake (map 18 and later) in a few places and draws the pictures around them anew: rims, coast walls, lava, glowing
 * ash, surf and paving, by the same rules as `mend.ts`. With no change it gives the same island back. Pure: reads and writes nothing.
 */
import { normalizeMapDocumentV3, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2, type TerrainTransition } from '../../packages/sim/src/index.js';
import { cinderwakeLavaFrame } from '../../packages/engine/src/cinderwake-terrain.js';
import { ashFrame } from '../cinderwake-geology-art.js';
import { shoreFrame } from '../cinderwake-shore.js';
import { AROUND, CLIFF, GEOLOGY, inIsland, isHotAsh, isLava, isQuay, key, PAVING, readCinderGround, reefTiles, tileOf, type Kind } from './ground.js';
import { type ArtEntry, rimFrames } from './mend.js';

/** The wall under a south coast is this high. */
const COAST_ROWS = 3, REACH = 5;
const SWELL = 'prop_cf_cinder_swell', SHELF = 'tile_cf_cinder_flow_shelf';
/** What `mend.ts` and this file lay by themselves. */
const LAID = /^summit-(?:rim|top|wall|lava|hot|surf)-/u;

export interface GroundChange {
  /** New ground and height of a tile. `open` takes away what the ground itself closes there, as under a building that goes. */
  readonly tiles: ReadonlyMap<string, { readonly kind?: Kind; readonly level?: number; readonly open?: true }>;
  /** In here the paving is laid anew: `paved` says where. */
  readonly repave?: (x: number, y: number) => boolean;
  readonly paved?: ReadonlySet<string>;
  readonly stairs?: readonly { readonly level: number; readonly left: number; readonly width: number; readonly upper: number }[];
  /** Lava runs on below these, as below a bridge, and people walk over them. */
  readonly decks?: ReadonlySet<string>;
  /** Things that go. */
  readonly drop?: (object: MapObjectInstance, assets: readonly string[]) => boolean;
}
export interface Reshaped { readonly document: MapDocumentV3; readonly cells: number; readonly dropped: readonly string[]; readonly laid: number }

/** The kerb of a tile beside the paving, or null: `cinderCurbFrame`, by the frames of the paving sheet. */
function kerb(x: number, y: number, paved: (x: number, y: number) => boolean): number | null {
  const n = paved(x, y - 1), e = paved(x + 1, y), s = paved(x, y + 1), w = paved(x - 1, y);
  if (n && w) return 9; if (n && e) return 10; if (s && w) return 11; if (s && e) return 12; if (s) return 1; if (n) return 3; if (e) return 4; if (w) return 2;
  return paved(x + 1, y + 1) ? 5 : paved(x - 1, y + 1) ? 6 : paved(x + 1, y - 1) ? 8 : paved(x - 1, y - 1) ? 7 : null;
}

export function reshape(before: MapDocumentV3, change: GroundChange, art: readonly ArtEntry[], assetRegistryRevision: string): Reshaped {
  const ground = readCinderGround(before), { laid } = ground, prefabs = new Map(before.prefabs.map(prefab => [prefab.id, prefab])), decks = change.decks ?? new Set<string>();
  const kind = (x: number, y: number) => change.tiles.get(key(x, y))?.kind ?? ground.kind(x, y), level = (x: number, y: number) => change.tiles.get(key(x, y))?.level ?? ground.level(x, y);
  const quay = (x: number, y: number) => laid(x, y).some(({ asset }) => isQuay(asset)), sea = (x: number, y: number) => kind(x, y) === 'sea' && !quay(x, y), land = (x: number, y: number) => kind(x, y) === 'ash' || kind(x, y) === 'lava', lava = (x: number, y: number) => kind(x, y) === 'lava';
  const repave = change.repave ?? (() => false), road = (x: number, y: number) => repave(x, y) ? change.paved?.has(key(x, y)) === true : laid(x, y).some(({ asset, frame }) => asset === PAVING && frame === 0);

  const transitions: TerrainTransition[] = [...before.transitions.filter(({ lowerTileX: x, lowerTileY: y, upperTileY }) => !change.tiles.has(key(x, y)) && !change.tiles.has(key(x, upperTileY))), ...(change.stairs ?? []).flatMap(({ level: contourLevel, left, width, upper }) => Array.from({ length: width }, (_, i) => ({ contourLevel, kind: 'slope' as const, direction: 'up' as const, lowerTileX: left + i, lowerTileY: upper + 1, upperTileX: left + i, upperTileY: upper })))];
  const steps = new Set(transitions.flatMap(({ lowerTileX, lowerTileY, upperTileY }) => [key(lowerTileX, lowerTileY), key(lowerTileX, upperTileY)])), oldSteps = new Set(ground.stairs.flatMap(({ x, y }) => [key(x, y), key(x, y - 1)]));
  for (const { lowerTileX: x, lowerTileY, upperTileY, contourLevel } of transitions) if (inIsland(x, lowerTileY) && (level(x, upperTileY) !== contourLevel || level(x, lowerTileY) !== contourLevel - 1)) throw new Error(`the stair at ${x},${lowerTileY} does not fit its ground`);

  const cells = { ...before.cells }, touched = new Set<string>(); let changed = 0;
  for (const [at, { kind: to, open }] of change.tiles) {
    const [x, y] = tileOf(at), cell = cells[at]; if (!inIsland(x, y) || cell === undefined) throw new Error(`${at} is not on Cinderwake`);
    const same = kind(x, y) === ground.kind(x, y) && level(x, y) === ground.level(x, y), shut = open === true && cell.collision !== undefined && !lava(x, y); touched.add(at); if (same && !shut) continue;
    const next = { ...cell, elevation: level(x, y) }; if (shut) { delete next.collision; delete next.collisionReason; }
    if (to !== undefined && to !== ground.kind(x, y)) { delete next.collision; delete next.collisionReason; Object.assign(next, to === 'sea' ? { surface: 'water', biome: 'water', elevation: 0 } : to === 'sand' ? { surface: 'sand', biome: 'black_beach', elevation: 0 } : to === 'lava' ? { surface: 'stone', biome: 'lava', collision: 'force_block', collisionReason: 'lava' } : { surface: 'stone', biome: 'volcanic_ash' }); }
    cells[at] = next; changed += 1;
  }
  for (const at of [...steps, ...oldSteps]) if (steps.has(at) !== oldSteps.has(at)) touched.add(at);
  for (const at of decks) touched.add(at);
  // Everything near a change is drawn anew.
  const region = new Set<string>(); for (const at of touched) { const [x, y] = tileOf(at); for (let dy = -REACH; dy <= REACH; dy += 1) for (let dx = -REACH; dx <= REACH; dx += 1) if (inIsland(x + dx, y + dy)) region.add(key(x + dx, y + dy)); }

  const added: MapObjectInstance[] = [];
  const prefabFor = (name: string, frame: number): MapPrefabDocumentV2 => {
    const id = `cinderwake-${name.replace('tile_cf_cinder_', '').replace('tile_cf_', '').replaceAll('_', '-')}-${frame}`, known = prefabs.get(id); if (known !== undefined) return known;
    const entry = art.find(one => one.name === name); if (entry === undefined) throw new Error(`run \`npm run assets:build\` first: ${name} is missing`);
    const made: MapPrefabDocumentV2 = { schemaVersion: 2, kind: 'map_prefab', id, title: `${name} ${frame}`, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision, tags: ['authored.scenery'], collection: { id: 'cinderwake-cliffs', label: 'Cinderwake cliffs', color: '#946555' }, behaviors: [{ kind: 'static' }], cells: [],
      placements: [{ id: 'visual', assetId: entry.assetId, assetName: name, visual: { kind: 'variant', name: 'base', frameIndex: frame }, tileX: 0, tileY: 0, elevation: 0, layer: 'ground', quarterTurns: 0, flipX: false }] };
    prefabs.set(id, made); return made;
  };
  const lay = (what: string, x: number, y: number, name: string, frame: number, turn = 0) => { const { id, revision } = prefabFor(name, frame); added.push({ id: `summit-${what}-${x}-${y}${turn > 0 ? `-${turn}` : ''}`, prefabId: id, prefabRevision: revision, tileX: x, tileY: y, elevation: level(x, y), layer: 'ground', quarterTurns: 0, flipX: false, enabled: true }); };

  // Where the wall under the south coast stands, in the whole island: a wall reaches three rows down.
  const reefs = reefTiles(land), wallRow = (x: number, y: number): number => { if (!sea(x, y)) return 0; for (let row = 1; row <= COAST_ROWS; row += 1) { const up = key(x, y - row); if (land(x, y - row) && !quay(x, y - row)) return reefs.has(up) ? 0 : row; if (!sea(x, y - row)) return 0; } return 0; };
  const near = (x: number, y: number) => { for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) if (dx * dx + dy * dy <= 5 && (lava(x + dx, y + dy) || decks.has(key(x + dx, y + dy)))) return true; return false; };
  const pavedOrKerb = (x: number, y: number) => repave(x, y) ? road(x, y) || kerb(x, y, road) !== null : laid(x, y).some(({ asset }) => asset === PAVING);
  const solid = (x: number, y: number) => !sea(x, y) || wallRow(x, y) > 0;
  // Reefs have foam of their own, so only walls and new land get surf.
  const risen = (x: number, y: number) => ground.kind(x, y) === 'sea' && land(x, y);
  const walled = new Set(before.objects.filter(({ id }) => id.startsWith('summit-wall-')).map(({ tileX, tileY }) => key(tileX, tileY)));
  const surfBefore = new Set(before.objects.filter(({ id }) => id.startsWith('summit-surf-')).map(({ tileX, tileY }) => key(tileX, tileY)));
  for (const at of region) {
    const [x, y] = tileOf(at);
    if (sea(x, y)) {
      const row = wallRow(x, y); if (row > 0) { const closed = (side: number) => wallRow(x + side, y) > 0 || !sea(x + side, y); lay('wall', x, y, CLIFF, (row === COAST_ROWS ? 19 : 9) + (closed(-1) ? closed(1) ? 1 : 2 : 0)); continue; }
      if (AROUND.some(([dx, dy]) => risen(x + dx, y + dy)) && !laid(x, y).some(({ asset }) => asset === SHELF)) lay('shelf', x, y, SHELF, 0); // Deep water lies around every shore.
      const hisses = before.objects.some(({ id, tileX, tileY }) => id.startsWith('summit-hiss-') && tileX === x && tileY === y);
      if (!hisses && (surfBefore.has(at) || AROUND.some(([dx, dy]) => wallRow(x + dx, y + dy) > 0 || risen(x + dx, y + dy)))) lay('surf', x, y, GEOLOGY, AROUND.some(([dx, dy], i) => (i % 2 === 0 || dy < 0) && solid(x + dx, y + dy)) ? shoreFrame(x, y, solid) : 35);
      continue;
    }
    if (!land(x, y) || quay(x, y)) continue;
    const high = level(x, y), lower = AROUND.map(([dx, dy]) => level(x + dx, y + dy) < high || high === 0 && sea(x + dx, y + dy)), rim = lower.some(Boolean);
    if (high === 0 && !lava(x, y)) rimFrames(lower).forEach((frame, i) => lay('rim', x, y, CLIFF, frame, i));
    if (high > 0 && !steps.has(at) && pavedOrKerb(x, y)) rimFrames(lower).forEach((frame, i) => lay('top', x, y, CLIFF, frame, i));
    if (lava(x, y)) lay('lava', x, y, GEOLOGY, cinderwakeLavaFrame(x, y));
    else if (!rim && !pavedOrKerb(x, y) && !decks.has(at) && (near(x, y) || laid(x, y).some(isHotAsh))) lay('hot', x, y, GEOLOGY, ashFrame(x, y, true));
  }

  // What was laid there before goes, and so do the pictures of the sea on new land, the old paving, and the things of the place.
  const dropped: string[] = [], assets = ({ prefabId }: MapObjectInstance) => (prefabs.get(prefabId)?.placements ?? []).map(({ assetName }) => assetName);
  // The dark water lies in squares of four by four tiles. One that would lie on new land or on its wall gives way to single tiles.
  const wet = (x: number, y: number) => sea(x, y) && wallRow(x, y) === 0, laidNow = new Set(added.map(({ tileX, tileY }) => key(tileX, tileY)));
  const square = ({ tileX, tileY }: MapObjectInstance): readonly (readonly [number, number])[] => Array.from({ length: 16 }, (_, i) => [tileX - 1 + i % 4, tileY - 1 + Math.floor(i / 4)] as const);
  for (const [at, { kind: to }] of change.tiles) { const [x, y] = tileOf(at); if (to === 'sea' && wet(x, y) && !laidNow.has(at)) { laidNow.add(at); lay('sea', x, y, GEOLOGY, 35); } }
  const dry = new Set([...region].filter(at => { const [x, y] = tileOf(at); return ground.kind(x, y) === 'sea' && !quay(x, y) && !wet(x, y); }));
  const kept = before.objects.filter(object => {
    const { id, tileX, tileY, layer } = object, at = key(tileX, tileY); if (!inIsland(tileX, tileY)) return true;
    if (region.has(at) && LAID.test(id)) return false;
    const names = assets(object);
    if (names.length === 1 && names[0] === SWELL) {
      const tiles = square(object); if (!tiles.some(([x, y]) => dry.has(key(x, y)) && (risen(x, y) || !walled.has(key(x, y))))) return true;
      for (const [x, y] of tiles) if (wet(x, y) && !laidNow.has(key(x, y))) { laidNow.add(key(x, y)); lay('sea', x, y, GEOLOGY, 35); }
      return false;
    }
    if (layer === 'ground' && names.every(name => name === PAVING) && (repave(tileX, tileY) || lava(tileX, tileY) || steps.has(at) && !oldSteps.has(at))) return false;
    if (layer === 'ground' && change.tiles.has(at) && ground.kind(tileX, tileY) === 'sea' && !sea(tileX, tileY)) return false;
    if (layer === 'ground' && change.tiles.has(at) && ground.kind(tileX, tileY) === 'lava' && !lava(tileX, tileY) && (prefabs.get(object.prefabId)?.placements ?? []).every(({ assetName, visual }) => isLava({ asset: assetName, frame: visual.frameIndex }))) return false;
    if (change.drop?.(object, names) === true) { dropped.push(`${names.join(' + ')} at ${at}`); return false; }
    return true;
  });
  const beside = new Set([...steps].filter(at => !oldSteps.has(at)).flatMap(at => { const [x, y] = tileOf(at); return [key(x - 1, y), key(x + 1, y)]; }).filter(at => !steps.has(at)));
  for (const at of new Set([...region, ...change.tiles.keys(), ...(change.paved ?? [])])) { const [px, py] = tileOf(at); for (const [dx, dy] of [[0, 0], ...AROUND] as const) { const x = px + dx, y = py + dy, id = `summit-road-${x}-${y}`; if (!repave(x, y) || steps.has(key(x, y)) || beside.has(key(x, y)) || !land(x, y) || lava(x, y) || decks.has(key(x, y)) || added.some(one => one.id === id)) continue; const frame = road(x, y) ? 0 : kerb(x, y, road); if (frame !== null) lay('road', x, y, PAVING, frame); } }
  const hidden = ({ tileX: x, tileY: y, elevation, layer, prefabId }: MapObjectInstance) => layer === 'ground' && region.has(key(x, y)) && prefabs.get(prefabId)?.placements.every(({ assetName }) => assetName === GEOLOGY || assetName === CLIFF) === true && [1, 2, 3, 4, 5].some(up => up > elevation && level(x, y + up - elevation) >= up);
  // A thing stands as high as its ground.
  const objects = [...kept, ...added].filter(object => !hidden(object)).map(object => { const at = key(object.tileX, object.tileY); return change.tiles.has(at) && object.elevation !== level(object.tileX, object.tileY) ? { ...object, elevation: level(object.tileX, object.tileY) } : object; });
  const used = new Set(objects.map(({ prefabId }) => prefabId)), old = new Set(before.objects.map(({ prefabId }) => prefabId));
  return { document: normalizeMapDocumentV3({ ...before, cells, objects, transitions, prefabs: [...prefabs.values()].filter(({ id }) => used.has(id) || !old.has(id)) }), cells: changed, dropped, laid: added.length };
}
