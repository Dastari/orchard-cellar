/**
 * What every kind of land of the island becomes on a farm (wiki: Roadmap/Farms From the Land). One row for each kind; a new land needs a new row here and
 * nothing else. Biomes of the tile map carry their own name. Lands of the terrain painter are written `ground:snow`, `water:lagoon` and `path:green.road`,
 * because the painter has a water called oasis and the map a meadow of that name.
 */
import { MAP_BIOME_IDS, type MapBiomeId } from './biomes.js';

export interface FarmLandRule {
  /** Paths and houses: this never lies in a plot. Around the plot it can still be seen. */
  readonly inPlot: boolean;
  /** Counts for the share of dry land that a plot needs. */
  readonly dry: boolean;
  readonly walk: boolean; readonly build: boolean; readonly fish: boolean;
  /** `soil`: crops grow in the ground itself. `bed`: only in a garden bed or a greenhouse. Owner, 2026-12-24; more may follow. */
  readonly plough: 'soil' | 'bed' | 'none';
  /** `wood`: trees everywhere. `open`: only round the trees of the island. `none`: no trees, whatever stands on the island. */
  readonly trees: 'wood' | 'open' | 'none';
  /** The farm shows this land instead: rims of cliffs are ordinary land there, because the farm has cliffs of its own. */
  readonly becomes?: string;
  /** Lies in or on the land: it is as wide as on the island, less a strip on each side. Kinds of one group touch without a strip. */
  readonly over?: 'water' | 'lava' | 'road';
}

type Row = Omit<FarmLandRule, 'inPlot' | 'dry' | 'walk' | 'fish' | 'trees'> & Partial<FarmLandRule>;
const land = (row: Partial<Row> = {}): FarmLandRule => ({ inPlot: true, dry: true, walk: true, build: true, plough: 'soil', fish: false, trees: 'open', ...row });
const sand = (row: Partial<Row> = {}): FarmLandRule => land({ plough: 'bed', ...row });
const water = (fish: boolean, over: 'water' | 'lava' = 'water'): FarmLandRule => ({ inPlot: true, dry: false, walk: false, build: false, plough: 'none', fish, trees: 'none', over });
const road = (): FarmLandRule => ({ inPlot: false, dry: false, walk: true, build: false, plough: 'none', fish: false, trees: 'none', over: 'road' });
/** Carries feet, but nothing heavy and nothing with roots. */
const ice = (): FarmLandRule => ({ inPlot: true, dry: false, walk: true, build: false, plough: 'none', fish: false, trees: 'none' });

const BIOMES: Readonly<Record<MapBiomeId, FarmLandRule>> = {
  water: water(true), freshwater: water(true), oasis_water: water(true),
  waterfall: { ...water(true), becomes: 'freshwater' },
  lava: water(false, 'lava'),
  plains: land(), meadow: land(), valley: land(), highland: land(), savanna: land(), oasis: land(),
  forest: land({ trees: 'wood' }),
  ridge: land({ becomes: 'highland' }),
  dirt_terrace: land(), dirt_ridge: land({ becomes: 'dirt_terrace' }),
  volcanic_ash: land(),
  beach: sand(), desert: sand(), desert_shore: sand(), black_beach: sand(),
  desert_ridge: sand({ becomes: 'desert' }), coastal_cliff: sand({ becomes: 'beach' }),
  paving: road(),
};

const each = (names: string, rule: () => FarmLandRule): Record<string, FarmLandRule> => Object.fromEntries(names.split(' ').map(name => [name, rule()]));
const GROUNDS: Readonly<Record<string, FarmLandRule>> = {
  // green, high and dry land, and the earth of caves
  ...each('grass shade sunny lush heath dry lawn dirt cave', land), ...each('forest', () => land({ trees: 'wood' })),
  ...each('beach', sand),
  // snow: the ground is frozen, so crops need a bed or a greenhouse
  ...each('snow thinsnow frozen', sand), ...each('ice darkice thinice', ice),
  // swamp
  ...each('peat mud bogmoss', land), ...each('reedland', sand),
  // jungle and purple mushrooms
  ...each('leaffloor redearth jmoss shroom threads spore', land),
  // desert
  ...each('desert dunes gravel', sand), ...each('clay', land),
  // volcanic: ash feeds plants, rock and sulphur do not
  ...each('ash cinder', land), ...each('blacksand blackbeach lavarock sulphur', sand),
  // drafts: ethereal, crystal, desolate
  ...each('paleturf deepturf strands silvermoss', land), ...each('moonsand glass glassheart', sand),
  ...each('mire sedge hump', land), ...each('deadfloor', sand),
};
const WATERS: Readonly<Record<string, FarmLandRule>> = {
  ...each('fresh sea cold hole bog lagoon glow oasis clear', () => water(true)),
  ...each('hot still boghole', () => water(false)), lava: water(false, 'lava'),
};
/** By use, whichever land the path belongs to. */
const PATHS: Readonly<Record<string, FarmLandRule>> = each('dirt track road trodden cobble brick paved boards ashway oldroad court', road);

/** The rule for a kind of land, or null when the table has no row for it. */
export function farmLandRule(kind: string): FarmLandRule | null {
  const at = kind.indexOf(':'), rows: Readonly<Record<string, FarmLandRule>> | undefined = at < 0 ? BIOMES : { ground: GROUNDS, water: WATERS, path: PATHS }[kind.slice(0, at)];
  const name = kind.slice(at + 1), key = kind.startsWith('path:') ? name.slice(name.lastIndexOf('.') + 1) : name;
  return rows !== undefined && Object.hasOwn(rows, key) ? rows[key]! : null;
}
/** All biomes of the map, for tests and for the table on the wiki. */
export const FARM_LAND_BIOMES: readonly string[] = MAP_BIOME_IDS;
export const FARM_LAND_GROUNDS: readonly string[] = Object.keys(GROUNDS);
