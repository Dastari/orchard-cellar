import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, parseMapDocumentV3, serializeMapDocumentV3, type MapDocumentV3 } from '@orchard/sim';
import { northObjects } from '@orchard/sim/north-prefabs';
import { WILD_PIECES } from '@orchard/sim/north-wild';
import { workAtCrossings } from './large-lands/crossings.js';
import { placedInLand } from './large-lands/land-chunks.js';
import { sightsAt } from './large-lands/sights.js';
import { walkedWithThings } from './large-lands/stand.js';
import { thingsOnLand } from './large-lands/things.js';
import { rowsInBends, wildOnLand } from './large-lands/wild.js';

/** A meadow with a road from west to east, a river from north to south whose boards carry the road, and a bend of trunks beside it. */
const WIDTH = 96, HEIGHT = 64, ROAD = 30, WEST = 44, EAST = 54;
type Cell = MapDocumentV3['cells'][string];
const ground = (x: number, y: number): Cell => {
  const river = x >= WEST && x <= EAST, road = y >= ROAD && y < ROAD + 3, land = { slot: 'land', family: 'green' };
  if (river) return (road ? { surface: 'stone', biome: 'paving', parts: [land, { slot: 'path:boards', family: 'green' }] } : { surface: 'water', biome: 'freshwater', parts: [] }) as Cell;
  if (y === 45 && x >= 10 && x <= 24) return { surface: 'grass', biome: 'forest', parts: [land], collision: 'force_block', collisionReason: 'log' } as Cell;
  return { surface: 'grass', biome: 'forest', parts: road ? [land, { slot: 'path:dirt', family: 'green' }] : [land] } as Cell;
};
const cells: Record<string, Cell> = {}; for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) cells[`${x},${y}`] = ground(x, y);
const map: MapDocumentV3 = { ...parseMapDocumentV3(JSON.stringify({ schemaVersion: 3, id: 'draft', title: 'Draft', width: WIDTH, height: HEIGHT, tileSize: 16, themeId: 'orchard_stone', baseElevation: 0, baseSurface: 'grass', baseBiome: 'meadow', defaultCliffFamily: 'stone_1', defaultSurfaceFamily: 'grass_1', revision: 0, cells: {}, transitions: [], stairRuns: [], scenery: [], anchors: [], prefabs: [], objects: [], landmarks: [], layers: [], generatedSuppressions: [], provenance: { kind: 'authored', source: 'offline-editor' } })), cells };
const boards = Array.from({ length: (EAST - WEST + 1) * 3 }, (_, n) => (ROAD + n % 3) * WIDTH + WEST + Math.floor(n / 3)), picture = () => ({ assetId: 7, revision: 'r' }), box = { left: 0, top: 0 };
const standing = (pieces: readonly { readonly piece: Parameters<typeof northObjects>[0][number] }[]): MapDocumentV3 => { const { prefabs, objects } = northObjects(pieces.map(({ piece }) => piece), 0, new Map(), picture, 't'); return { ...map, prefabs, objects }; };
const isWay = (x: number, y: number): boolean => cells[`${x},${y}`]?.parts?.some(({ slot }) => slot.startsWith('path:')) === true;

describe('the wild of a land', () => {
  const rows = rowsInBends(map), keep = [{ tileX: 70, tileY: 14, radius: 9 }], wild = wildOnLand(map, (x) => x < WEST ? 'wood' : 'moor', keep), solid = wild.filter(({ piece }) => piece.solid);
  it('is the same for the same ground, and grows on both sides as each land has it', () => {
    expect(wildOnLand(map, (x) => x < WEST ? 'wood' : 'moor', keep)).toEqual(wild);
    const kinds = (west: boolean): Set<string> => new Set(wild.filter(({ piece: { tileX } }) => tileX < WEST === west).map(({ piece: { asset } }) => asset));
    expect([...kinds(true)]).toEqual(expect.arrayContaining(['prop_north_fern', 'prop_north_tree_redwood'])); expect(kinds(true).has('prop_north_heather')).toBe(false); expect([...kinds(false)]).toEqual(expect.arrayContaining(['prop_north_heather']));
  });
  it('leaves ways, water and hubs free', () => {
    for (const { piece: { tileX, tileY, asset } } of wild) { expect(isWay(tileX, tileY) || cells[`${tileX},${tileY}`]!.surface === 'water', `${asset} at ${tileX},${tileY}`).toBe(false); }
    for (const { piece: { tileX, tileY } } of solid) expect(Math.hypot(tileX - 70, tileY - 14)).toBeGreaterThanOrEqual(9);
  });
  it('shows on every closed tile of a bend why nobody gets through', () => {
    expect(rows.map(({ piece: { tileX, tileY } }) => `${tileX},${tileY}`)).toEqual(Array.from({ length: 15 }, (_, n) => `${10 + n},45`));
    for (const [n, { piece }] of rows.entries()) { expect(piece).toMatchObject({ asset: 'prop_north_row_log', solid: true }); if (n > 0) expect(piece.visual).not.toEqual(rows[n - 1]!.piece.visual); }
  });
  it('does not show the same large piece twice on one screen, and turns to another drawing first', () => {
    const large = wild.filter(({ piece: { asset } }) => !(asset in WILD_PIECES)); expect(large.length).toBeGreaterThan(1);
    for (const [n, { piece }] of large.entries()) for (const { piece: other } of large.slice(n + 1)) if (other.asset === piece.asset) expect(Math.hypot(piece.tileX - other.tileX, piece.tileY - other.tileY)).toBeGreaterThan(40);
  });
});

describe('the pieces of a crossing', () => {
  it('turn the boards of the draft into a bridge one still walks over', () => {
    const { bridges, pieces, cells: changed } = workAtCrossings(map, box, { c06: boards }), after = { ...map, cells: { ...map.cells, ...changed } };
    expect(bridges.length).toBeGreaterThan(20); expect(pieces.some(({ asset }) => asset.startsWith('prop_north_rapids_s_'))).toBe(true);
    expect(Object.values(after.cells).some((cell) => cell.parts?.some(({ slot }) => slot === 'path:boards'))).toBe(false);
    expect(walkedWithThings(after, bootstrapContentRegistry(), [2, ROAD + 1]).full[(ROAD + 1) * WIDTH + WIDTH - 3]).toBe(1);
  });
  it('carry people over the water at every other kind of crossing', () => {
    for (const id of ['c04', 'c12', 'c17', 'c19']) {
      const { pieces, bridges, cells: laid } = workAtCrossings(map, box, { [id]: boards }), over = Object.entries(laid).filter(([, cell]) => cell.parts?.some(({ slot }) => slot === 'water') === true).map(([key]) => key.split(',').map(Number) as [number, number]);
      expect(pieces.length + bridges.length, id).toBeGreaterThan(EAST - WEST); expect(new Set(over.map(([x]) => x)).size, id).toBe(EAST - WEST + 1);
      // Nothing of the boards is left, and each tile one walks on over the water shows something to walk on.
      for (let y = ROAD; y < ROAD + 3; y += 1) for (let x = WEST; x <= EAST; x += 1) expect(laid[`${x},${y}`]?.parts?.some(({ slot }) => slot === 'path:boards') ?? true, `${id} at ${x},${y}`).toBe(false);
      const floor = new Set([...pieces, ...bridges].filter(({ layer }) => layer === 'ground').map(({ tileX, tileY }) => `${tileX},${tileY}`));
      for (const [x, y] of over) expect([-1, 0, 1].some((dx) => floor.has(`${x + dx},${y}`)) || (id === 'c19' && [-1, 0, 1].some((dx) => [1, 2].some((up) => floor.has(`${x + dx},${y - up}`)))), `${id} at ${x},${y}`).toBe(true);
    }
  });
  it('says which crossing has none yet', () => { expect(workAtCrossings(map, box, { c99: boards }).left).toEqual(['crossing c99 has no pieces yet']); });
});

describe('what stands on a map', () => {
  const registry = bootstrapContentRegistry(), rock = (tileX: number, tileY: number) => ({ piece: { asset: 'prop_north_boulder_moor_tall', visual: { kind: 'variant', name: 'base', frameIndex: 0 }, tileX, tileY, layer: 'objects', solid: true } as const });
  it('is seen when it shuts a way', () => {
    const shut = standing(Array.from({ length: HEIGHT }, (_, y) => rock(30, y))), { bare, full } = walkedWithThings(shut, registry, [2, ROAD + 1]), east = (ROAD + 1) * WIDTH + 40;
    expect([bare[east], full[east]]).toEqual([1, 0]);
  });
  it('comes along when a part goes to its place in the land, and two parts may name their things alike', () => {
    const part = standing([rock(3, 4)]), land = placedInLand([{ document: part, left: 0, top: 0 }, { document: part, left: 100, top: 50 }], { id: 'land-1', title: 'Land', width: 256, height: 128 });
    expect(land.objects.map(({ tileX, tileY }) => [tileX, tileY])).toEqual([[3, 4], [103, 54]]); expect(new Set(land.objects.map(({ id }) => id)).size).toBe(2); expect(land.prefabs).toHaveLength(1);
    expect(parseMapDocumentV3(serializeMapDocumentV3(land)).objects).toHaveLength(2);
  });
  it('is not hidden by crowns, and neither is a way', () => {
    const open = (x: number, y: number): boolean => cells[`${x},${y}`] !== undefined && cells[`${x},${y}`]!.surface !== 'water', trees = thingsOnLand(map, 1, open, []).filter(({ kind }) => kind.startsWith('tree')); expect(trees.length).toBeGreaterThan(3);
    for (const { tileX, tileY } of trees) for (let up = 2; up <= 6; up += 1) expect(isWay(tileX, tileY - up), `a tree at ${tileX},${tileY}`).toBe(false);
    const shown = { tileX: 30, tileY: 10 }, grown = wildOnLand(map, () => 'wood', [], [shown]).filter(({ piece: { asset } }) => asset.includes('tree')); expect(grown.length).toBeGreaterThan(20);
    expect(grown.filter(({ piece: { tileX, tileY } }) => Math.abs(tileX - shown.tileX) <= 5 && tileY > shown.tileY && tileY <= shown.tileY + 8)).toEqual([]);
  });
  it('has no tree to fell in it or right beside it', () => {
    const open = (x: number, y: number): boolean => cells[`${x},${y}`] !== undefined && cells[`${x},${y}`]!.surface !== 'water', bare = thingsOnLand(map, 1, open, []), [tree] = bare; expect(tree).toBeDefined();
    expect(thingsOnLand(standing([rock(tree!.tileX, tree!.tileY)]), 1, open, []).some(({ tileX, tileY }) => tileX === tree!.tileX && tileY === tree!.tileY)).toBe(false);
  });
  it('gives an area its sight beside the way, never on it or on a tile somebody needs', () => {
    const feet = () => [[-40, -20, 40, 6]] as const, needed = [{ tileX: 20, tileY: 20 }], { pieces, left } = sightsAt(map, [{ id: 'area:hm_eyrie', tileX: 20, tileY: ROAD }], needed, feet); expect(left).toEqual([]); expect(pieces).toHaveLength(2);
    for (const { piece: { tileX, tileY } } of pieces) for (let dy = -1; dy <= 0; dy += 1) for (let dx = -2; dx <= 2; dx += 1) { expect(isWay(tileX + dx, tileY + dy)).toBe(false); expect([tileX + dx, tileY + dy]).not.toEqual([20, 20]); }
  });
});
