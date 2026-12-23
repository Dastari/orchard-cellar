import { PAVING_FAMILIES, type MapPoint, type TerrainPaint, type TerrainTransition } from '@orchard/sim';
import type { TerrainSample } from '../map/terrain-picture.js';

/** The jobs of the map, in the order a place is made: first the ground, then what stands on it, then the check. */
export const MAP_JOBS = [
  { id: 'look', name: 'Look', words: 'Move the map, pick a thing up' },
  { id: 'ground', name: 'Ground', words: 'Grass, sand, earth' },
  { id: 'water', name: 'Water', words: 'Rivers, ponds and the sea' },
  { id: 'path', name: 'Paths', words: 'Trails, brick, setts, planks' },
  { id: 'height', name: 'Height', words: 'Raise and lower the land' },
  { id: 'stairs', name: 'Stairs', words: 'Steps and slopes up a cliff' },
  { id: 'walls', name: 'Walls', words: 'Fences, hedges and walls in one line' },
  { id: 'things', name: 'Things', words: 'Houses, trees, furniture' },
  { id: 'check', name: 'Check', words: 'Places that are not right yet' },
  { id: 'compare', name: 'Compare', words: 'Your map beside the live one' },
] as const;
export type MapJob = typeof MAP_JOBS[number]['id'];
export type PaintJob = Extract<MapJob, 'ground' | 'water' | 'path' | 'height'>;
export const isPaintJob = (job: MapJob): job is PaintJob => job === 'ground' || job === 'water' || job === 'path' || job === 'height';

export const PAINT_SHAPES = [
  { id: 'brush', name: 'Brush', key: 'b' }, { id: 'line', name: 'Line', key: 'l' }, { id: 'box', name: 'Box', key: 'r' }, { id: 'fill', name: 'Fill', key: 'f' }, { id: 'pick', name: 'Pick', key: 'i' },
] as const;
export type PaintShape = typeof PAINT_SHAPES[number]['id'];

export interface PaintSet { readonly id: string; readonly job: PaintJob; readonly name: string; /** For the name of a step: "Undo river". */ readonly noun: string; readonly words: string; readonly sample: TerrainSample;
  /** What a stroke does; land that is made level takes the height it began on. */ readonly paint: (startElevation: number) => TerrainPaint }

const rect = (x: number, y: number, width: number, height: number): MapPoint[] => Array.from({ length: width * height }, (_, index) => ({ tileX: x + index % width, tileY: y + Math.floor(index / width) }));
const always = (paint: TerrainPaint) => () => paint;
const short = (id: string): string => id.split('_').at(-1)!;
const VIEW = { x: 6, y: 6, width: 4, height: 3 };
const ground = (id: string, name: string, words: string, paint: Extract<TerrainPaint, { kind: 'ground' }>): PaintSet => ({ id, job: 'ground', name, noun: name.toLowerCase(), words, paint: always(paint),
  sample: { id, view: VIEW, strokes: [{ paint: { kind: 'ground', biome: 'beach', surface: 'sand' } as TerrainPaint, tiles: rect(0, 0, 16, 16) }, { paint, tiles: rect(7, 0, 9, 8) }].slice(paint.surface === 'sand' ? 1 : 0) } });
const water = (id: string, name: string, words: string, biome: 'freshwater' | 'water', tiles: MapPoint[]): PaintSet => ({ id, job: 'water', name, noun: name.toLowerCase(), words, paint: always({ kind: 'water', biome }), sample: { id, view: VIEW, strokes: [{ paint: { kind: 'water', biome }, tiles }] } });
const hill = rect(5, 3, 7, 5);
const height = (id: string, name: string, words: string, paint: PaintSet['paint'], sample: TerrainPaint, tiles = hill, view: TerrainSample['view'] = { x: 6, y: 4, width: 4, height: 3 }): PaintSet => ({ id, job: 'height', name, noun: name.toLowerCase(), words, paint, sample: { id, view, strokes: [{ paint: sample, tiles }] } });

export const PAINT_SETS: readonly PaintSet[] = [
  ground('meadow', 'Meadow', 'The grass of the main island', { kind: 'ground', biome: 'meadow', surface: 'grass' }),
  ground('light', 'Light grass', 'Grass of the second kind', { kind: 'ground', biome: 'meadow', surface: 'grass', surfaceFamily: 'grass_2' }),
  ground('moor', 'Moor grass', 'Grass of the third kind', { kind: 'ground', biome: 'highland', surface: 'grass', surfaceFamily: 'grass_3' }),
  ground('dark', 'Dark grass', 'Grass of the fourth kind', { kind: 'ground', biome: 'forest', surface: 'grass', surfaceFamily: 'grass_4' }),
  ground('beach', 'Beach', 'Sand by the sea', { kind: 'ground', biome: 'beach', surface: 'sand' }),
  ground('earth', 'Earth', 'Bare soil', { kind: 'ground', biome: 'dirt_terrace', surface: 'dirt' }),
  ground('drygrass', 'Dry grass', 'Grass of the south', { kind: 'ground', biome: 'savanna', surface: 'grass' }),
  ground('desert', 'Desert', 'Red sand', { kind: 'ground', biome: 'desert', surface: 'sand' }),
  ground('ash', 'Ash', 'Ground of the volcano', { kind: 'ground', biome: 'volcanic_ash', surface: 'stone' }),
  ground('lava', 'Lava', 'It burns', { kind: 'ground', biome: 'lava', surface: 'stone' }),
  water('river', 'River', 'Fresh water. Its banks come by themselves, and a waterfall where it leaves high ground', 'freshwater', rect(5, 7, 11, 4)),
  water('sea', 'Sea', 'Salt water. A beach comes by itself', 'water', rect(7, 0, 9, 16)),
  ...PAVING_FAMILIES.map((family): PaintSet => ({ id: short(family.id), job: 'path', name: ({ trail: 'Trail', crag: 'Crag path', mown: 'Mown', yard: 'Earth yard', worn: 'Quay', brick: 'Brick', setts: 'Setts', deck: 'Planks' } as Readonly<Record<string, string>>)[short(family.id)] ?? family.label, noun: family.label.toLowerCase(),
    words: family.label, paint: always({ kind: 'path', family: family.id }), sample: { id: short(family.id), view: VIEW, strokes: [{ paint: { kind: 'path', family: family.id }, tiles: rect(5, 7, 11, 5) }] } })),
  height('raise', 'Raise', 'One step up', always({ kind: 'height', change: 1 }), { kind: 'height', change: 1 }),
  height('lower', 'Lower', 'One step down', always({ kind: 'height', change: -1 }), { kind: 'height', change: -1 }, rect(6, 5, 4, 5), { x: 6, y: 4, width: 4, height: 3 }),
  height('level', 'Level', 'As high as where the stroke begins', elevation => ({ kind: 'level', elevation }), { kind: 'height', change: 1 }, rect(3, 5, 12, 3), { x: 6, y: 4, width: 4, height: 3 }),
  ...([['stone_1', 'Grey cliff'], ['stone_2', 'Pale cliff'], ['stone_3', 'Dark cliff'], ['desert_1', 'Red cliff']] as const).map(([cliffFamily, name]) => height(cliffFamily, name, `Raises land with a ${name.toLowerCase()}`, always({ kind: 'height', change: 1, cliffFamily }), { kind: 'height', change: 1, cliffFamily })),
];
export const paintSetsOf = (job: PaintJob): readonly PaintSet[] => PAINT_SETS.filter(set => set.job === job);
export const paintSet = (id: string): PaintSet => PAINT_SETS.find(set => set.id === id)!;

const flight = (kind: 'stairs' | 'slope'): readonly TerrainTransition[] => [0, 1].map(lane => ({ contourLevel: 1, kind, direction: 'up' as const, lowerTileX: 8 + lane, lowerTileY: 8, upperTileX: 8 + lane, upperTileY: 7 }));
const cliffs = [{ paint: { kind: 'height', change: 1 } as const, tiles: rect(1, 0, 15, 8) }];
export const STAIR_KINDS = [
  { id: 'stairs', name: 'Steps', sample: { id: 'steps', view: { x: 7, y: 5, width: 4, height: 3 }, strokes: cliffs, transitions: flight('stairs') } },
  { id: 'slope', name: 'Slope', sample: { id: 'slope', view: { x: 7, y: 5, width: 4, height: 3 }, strokes: cliffs, transitions: flight('slope') } },
] as const satisfies readonly { readonly id: 'stairs' | 'slope'; readonly name: string; readonly sample: TerrainSample }[];
export type StairKind = typeof STAIR_KINDS[number]['id'];
/** The picture of a job, where it is a piece of terrain. */
export const JOB_SAMPLES: Partial<Readonly<Record<MapJob, TerrainSample>>> = {
  ground: { id: 'job-ground', view: { x: 6, y: 6, width: 2, height: 2 }, strokes: [{ paint: { kind: 'ground', biome: 'beach', surface: 'sand' }, tiles: rect(0, 0, 16, 16) }, { paint: { kind: 'ground', biome: 'meadow', surface: 'grass' }, tiles: rect(7, 7, 9, 9) }] },
  water: { id: 'job-water', view: { x: 6, y: 8, width: 2, height: 2 }, strokes: [{ paint: { kind: 'water', biome: 'freshwater' }, tiles: rect(7, 0, 9, 16) }] },
  path: { id: 'job-path', view: { x: 6, y: 6, width: 2, height: 2 }, strokes: [{ paint: { kind: 'path', family: PAVING_FAMILIES.find(({ id }) => short(id) === 'setts')!.id }, tiles: rect(7, 7, 9, 9) }] },
  height: { id: 'job-height', view: { x: 7, y: 5, width: 2, height: 2 }, strokes: [{ paint: { kind: 'height', change: 1 }, tiles: hill }] },
  stairs: { id: 'job-stairs', view: { x: 8, y: 5, width: 2, height: 2 }, strokes: cliffs, transitions: flight('stairs') },
};
