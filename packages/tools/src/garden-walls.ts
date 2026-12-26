/**
 * Writes the rules by which a stone wall joins itself (packages/assets/content/tilesets.json):
 *
 *   npx tsx packages/tools/src/garden-walls.ts [--check]
 *
 * A wall is a few families that join each other: the plain wall, the wall under ivy, with a buttress, a pier, a pier with
 * a lamp. It runs in all eight directions. Every family has one sheet with its first 47 pictures in the order of
 * JOIN_MASKS; what follows are other pictures of the runs. Another stone is another entry of WALLS with sheets of its own
 * in the same order, a line for each family under `joins` in object-bounds.json and a label in connected-objects.ts.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JOIN_EAST, JOIN_NORTH, JOIN_NORTH_EAST, JOIN_NORTH_WEST, JOIN_SOUTH, JOIN_SOUTH_EAST, JOIN_SOUTH_WEST, JOIN_WEST } from '@orchard/sim/connected-objects';
import { assetsRoot } from './assets/load.js';

/** The four runs in the order in which their further pictures lie on a sheet: across, up and down, and the two slants. */
export const RUNS = [JOIN_EAST | JOIN_WEST, JOIN_NORTH | JOIN_SOUTH, JOIN_NORTH_EAST | JOIN_SOUTH_WEST, JOIN_SOUTH_EAST | JOIN_NORTH_WEST] as const;
/** How often each picture of a run is taken; one with a joint in the coping half as often. The weights of a run must have
 * an odd sum: the number that chooses is a multiple of 8 on every tile, so with a sum of 16 only two would ever be seen. */
const PLAIN = [[5, 4, 2, 2, 2, 2], [5, 4, 2, 2], [5, 4, 2, 2], [5, 4, 2, 2]], IVY = [[5, 4], [5, 4], [5, 4], [5, 4]];
const LOGS = [[5, 4, 2], [5, 4], [5, 4], [5, 4]];
interface Wall {
  readonly families: Readonly<Record<string, readonly (readonly number[])[]>>;
  /** A wall of the same stone that this one runs up to; the other one does not join back, a pier hides the end. */
  readonly runsUpTo?: string;
}
const FEW = [[3, 2, 2], [4, 1], [4, 1], [4, 1]];
/** A low wall runs up to one of common height, and that one up to a high one. */
function stoneWalls(set: string): Readonly<Record<string, Wall>> {
  const wall = `${set}_wall`, high = `${set}_high_wall`, low = `${set}_low_wall`;
  const kinds = (name: string) => ({ [name]: PLAIN, [`${name}_pier`]: [], [`${name}_broken`]: FEW, [`${name}_snow`]: FEW });
  return { [high]: { families: kinds(high) }, [wall]: { families: { ...kinds(wall), [`${wall}_pier_lamp`]: [] }, runsUpTo: high }, [low]: { families: kinds(low), runsUpTo: wall } };
}
export const WALLS: Readonly<Record<string, Wall>> = {
  garden_wall: { families: { garden_wall: PLAIN, garden_wall_ivy: IVY, garden_wall_buttress: [], garden_wall_pier: [], garden_wall_pier_lamp: [], garden_wall_gate_pier: [] } },
  garden_low_wall: { families: { garden_low_wall: PLAIN, garden_low_wall_pier: [] }, runsUpTo: 'garden_wall' },
  old_stone_wall: { families: { old_stone_wall: PLAIN, old_stone_wall_ivy: IVY, old_stone_wall_buttress: [], old_stone_wall_pier: [], old_stone_wall_pier_lamp: [] } },
  old_stone_low_wall: { families: { old_stone_low_wall: PLAIN, old_stone_low_wall_pier: [] }, runsUpTo: 'old_stone_wall' },
  /** The log wall of a camp, whole and broken, and the rails of a pen. */
  camp_palisade: { families: { camp_palisade: LOGS, camp_palisade_broken: LOGS } },
  camp_pen: { families: { camp_pen: [] } },
  /** The walls of the two stone sets, in three heights: whole, broken, under snow. */
  ...stoneWalls('fortress'), ...stoneWalls('palace'),
};
/** The way on top of a wall: any outline, tile by tile, with a parapet on its open sides. `walk` is the wall itself. `walk_floor` is what people
 * walk on, the floor of a deck of the map behind the front row of the wall, and `walk_open` the same without a parapet: the head of a stair, the end of
 * a bridge. `walk_span` is scenery on the ground: a floor over an arcade. Only the four straight neighbours count; the pictures for slants repeat them. */
export const WALKS: Readonly<Record<string, Wall>> = Object.fromEntries(['fortress', 'palace'].flatMap(set => ['', '_snow'].map(snow => [`${set}_walk${snow}`, { families: { [`${set}_walk${snow}`]: [], [`${set}_walk_open${snow}`]: [], [`${set}_walk_span${snow}`]: [], [`${set}_walk_floor${snow}`]: [] } }])));
export const WALL_FAMILIES: readonly string[] = Object.values(WALLS).flatMap(({ families }) => Object.keys(families));

export function wallFamilies({ families, runsUpTo }: Wall): readonly Record<string, unknown>[] {
  const others = [...Object.keys(families), ...(runsUpTo === undefined ? [] : Object.keys(WALLS[runsUpTo]!.families))];
  return Object.entries(families).map(([family, runs]) => ({
    id: family, kind: 'connect4', topology: 'eight-way', neighbourPredicate: 'connects-to',
    members: { definitionIds: [`object:${family}`], assetIds: [`prop_${family}`], tags: [], exactAssetIds: [] },
    masks: [], fallback: [], roles: {}, transforms: [0],
    smart: { halo: 1, formations: ['isolated', 'line', 'slant', 'corner', 'tee', 'cross'] },
    compatibleFamilies: others.filter(id => id !== family),
    sheet: { assetId: `prop_${family}`, runs: runs.map((weights, index) => ({ mask: RUNS[index], weights })) },
  }));
}

/** Rows that join only from west to east: the face of a terrace, and what grows or breaks at the foot of a wall. Their
 * sheets show the row alone, its left end, its right end, and then the middle. Under snow the same. */
const ROW_MIDDLES: Readonly<Record<string, readonly number[]>> = { terrace_face: [3, 2, 2], terrace_face_high: [3, 2, 2], foot_rock: [3, 2, 2, 2], foot_water: [3, 2, 2, 2], foot_lawn: [3, 2, 2, 2] };
export const ROWS: Readonly<Record<string, readonly number[]>> = Object.fromEntries(['fortress', 'palace'].flatMap(set => Object.entries(ROW_MIDDLES).flatMap(([name, middle]) => ['', '_snow'].map(snow => [`${set}_${name}${snow}`, middle] as const))));
export function rowFamily(family: string, middle: readonly number[]): Record<string, unknown> {
  const assetId = `prop_${family}`, blocksMovement = !/_foot_(water|lawn)/.test(family), masks = Array.from({ length: 16 }, (_, mask) => mask);
  const placeOf = (mask: number): string => (mask & JOIN_EAST) === 0 ? (mask & JOIN_WEST) === 0 ? 'alone' : 'right' : (mask & JOIN_WEST) === 0 ? 'left' : 'middle';
  const role = (frame: number, variants: readonly unknown[] = []) => ({ frame: { assetId, frame }, blocksMovement, blocksLight: false, variants, seasonalRemaps: {} });
  return {
    id: family, kind: 'connect4', topology: 'cardinal', neighbourPredicate: 'connects-to',
    members: { definitionIds: [`object:${family}`], assetIds: [assetId], tags: [], exactAssetIds: [] },
    masks: masks.map(mask => ({ mask, roles: [placeOf(mask)] })), fallback: [],
    roles: { alone: role(0), left: role(1), right: role(2), middle: role(3, middle.map((weight, index) => ({ assetId, frame: 3 + index, weight }))) },
    transforms: [0], smart: { halo: 1, formations: ['isolated', 'line'] }, compatibleFamilies: [],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('content/tilesets.json', assetsRoot), old = await readFile(file, 'utf8');
  const sets = JSON.parse(old) as { id: string; ruleCatalogue?: { families: { id: string }[] } }[], catalogue = sets.find(set => set.id === 'tileset:basic')!.ruleCatalogue!;
  const mine = [...Object.values(WALLS).flatMap(wallFamilies), ...Object.values(WALKS).flatMap(wallFamilies), ...Object.entries(ROWS).map(([family, middle]) => rowFamily(family, middle))] as unknown as { id: string }[], ids = new Set(mine.map(({ id }) => id));
  const at = catalogue.families.findIndex(({ id }) => ids.has(id)), kept = catalogue.families.filter(({ id }) => !ids.has(id));
  catalogue.families = at < 0 ? [...kept, ...mine] : [...kept.slice(0, at), ...mine, ...kept.slice(at)];
  const now = `${JSON.stringify(sets, null, 2)}\n`;
  if (now === old) console.log('The rules of the walls are up to date.');
  else if (process.argv.includes('--check')) { console.error('The rules of the walls differ: npx tsx packages/tools/src/garden-walls.ts'); process.exitCode = 1; }
  else { await writeFile(file, now); console.log(`Wrote ${mine.length} families.`); }
}
