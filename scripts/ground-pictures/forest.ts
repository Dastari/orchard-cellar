/** Painted forest for `paint.ts`: the sheets of trees, the pictures of a square as files, and the closed ground of a map file. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { MapCellOverride } from '@orchard/sim';
import type { TerrainPicture, TerrainPictureImage } from '@orchard/sim/terrain-pictures';
import { WOOD_COVERED, WOOD_WAY, readWoodSet, type WoodEdge, type WoodPicture, type WoodSet, type WoodSheet } from '@orchard/terrain-painter/wood';
import { withOutline, woodPainter, woodPicture, woodRoofs, woodTiles, type WoodSquare, type WoodTerrain } from '@orchard/engine/map-painting/wood-pictures';
import type { SquarePlace } from '@orchard/engine/map-painting/ground-pictures';
import { squaresToJudge, woodCellChanges } from '../../packages/studio/src/world-chunks/wood-ground.js';

const DATA = new URL('../../packages/terrain-painter/src/wood/data/', import.meta.url);
type Save = (width: number, height: number, data: Uint8ClampedArray) => TerrainPictureImage;
/** What the painter said about the ground of the squares it painted, by the names of the squares. */
export type WoodEdges = Readonly<Record<string, readonly WoodEdge[]>>;

/** The kinds of forest a map needs. Throws for one that has no trees: its ground would be closed, and nothing would show. */
export function woodKinds(terrain: WoodTerrain): readonly string[] {
  const { tiles, wood, unknown } = woodTiles(terrain);
  if (unknown.length > 0) throw new Error(`unknown_forest: ${unknown.join(', ')}`);
  return [...new Set(tiles.map(([x, y]) => wood(x, y)!))].filter(kind => kind !== WOOD_WAY && kind !== WOOD_COVERED).sort();
}

export async function woodSets(kinds: readonly string[]): Promise<Readonly<Record<string, WoodSet>>> {
  return Object.fromEntries(await Promise.all(kinds.map(async kind => [kind, await readWoodSet(readFileSync(new URL(`${kind}.png`, DATA)), JSON.parse(readFileSync(new URL(`${kind}.json`, DATA), 'utf8')) as WoodSheet)] as const)));
}

/** Paints forest squares one after another. A square with nothing to show gives no picture. */
export function woodToFiles(sets: Readonly<Record<string, WoodSet>>, save: Save): (square: WoodSquare) => { readonly picture: TerrainPicture | null; readonly edges: readonly WoodEdge[] } {
  const { square: paint, roof } = woodPainter(sets), roofs: Record<string, TerrainPictureImage> = {}, keep = (picture: WoodPicture): TerrainPictureImage => withOutline(save(picture.width, picture.height, picture.data), picture);
  return square => {
    const painted = paint(square);
    if (painted === null) return { picture: null, edges: [] };
    for (const kind of woodRoofs(painted)) roofs[kind] ??= keep(roof(kind));
    return { picture: woodPicture(square, painted, painted.height === 0 ? null : keep(painted), roofs), edges: painted.edges };
  };
}

const edgesFile = (out: string): string => resolve(out, 'forest-edges.json');
export const readEdges = (out: string): WoodEdges => existsSync(edgesFile(out)) ? JSON.parse(readFileSync(edgesFile(out), 'utf8')) as WoodEdges : {};
export const writeEdges = (out: string, edges: WoodEdges): void => { writeFileSync(edgesFile(out), JSON.stringify(edges)); };

/** The cells of the map that are not closed as its forest is painted. `squares`: all of its forest. Those that `wanted` picks have their edges known, and only they are judged. */
export const groundToClose = (cells: Readonly<Record<string, MapCellOverride>>, terrain: WoodTerrain, squares: readonly WoodSquare[], edges: WoodEdges, wanted: (square: SquarePlace) => boolean = () => true): ReadonlyMap<string, MapCellOverride> => {
  const keys = new Map(squares.map(({ squareX, squareY, key }) => [`${squareX},${squareY}`, key]));
  return woodCellChanges(cells, terrain, squaresToJudge(cells, terrain, squares).filter(wanted).map(({ squareX, squareY }) => ({ squareX, squareY, edges: edges[keys.get(`${squareX},${squareY}`) ?? ''] ?? [] })));
};

/** The same map with these cells. */
export function withCells<Map extends { readonly cells: Readonly<Record<string, MapCellOverride>> }>(map: Map, changes: ReadonlyMap<string, MapCellOverride>): Map {
  const cells: Record<string, MapCellOverride> = { ...map.cells };
  for (const [key, cell] of changes) if (Object.keys(cell).length === 0) delete cells[key]; else cells[key] = cell;
  return { ...map, cells };
}
