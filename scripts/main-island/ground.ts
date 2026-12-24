/** The ground of the map as a grid that can be changed tile by tile, and written back as the fewest cells. */
import { compiledMapElevationAt, compileMapDocument, resolvedMapBiomeAt, surveyTerrain, terrainDocumentForMapV3, type MapBiomeId, type MapDocumentV3, type MapDocumentV3CellOverride, type TerrainFault, type TerrainSurveyBox, type TerrainTransition } from '../../packages/sim/src/index.js';

/** The main island with the sea around it; the other islands lie outside. */
export const MAIN_ISLAND = { minX: 224, minY: 224, maxX: 607, maxY: 607 } as const;
/** The same with the tile where everybody arrives, below the travel stone at 386,398. */
export const MAIN_PLACE = { ...MAIN_ISLAND, arrival: { tileX: 386, tileY: 400 } } as const;
export const inMainIsland = (x: number, y: number): boolean => x >= MAIN_ISLAND.minX && x <= MAIN_ISLAND.maxX && y >= MAIN_ISLAND.minY && y <= MAIN_ISLAND.maxY;
export const key = (x: number, y: number): string => `${x},${y}`;

const GRASS: ReadonlySet<string> = new Set(['plains', 'meadow', 'forest', 'valley', 'highland', 'ridge']);
const DRY: ReadonlySet<string> = new Set(['savanna', 'oasis']);
const DESERT: ReadonlySet<string> = new Set(['desert', 'desert_shore', 'desert_ridge']);
export type Ground = 'grass' | 'dry_grass' | 'desert' | 'beach' | 'sea' | 'fresh_water' | 'dirt' | 'other';
export const groundOf = (biome: MapBiomeId): Ground => GRASS.has(biome) ? 'grass' : DRY.has(biome) ? 'dry_grass' : DESERT.has(biome) ? 'desert'
  : biome === 'beach' ? 'beach' : biome === 'water' ? 'sea' : biome === 'freshwater' || biome === 'waterfall' ? 'fresh_water' : biome === 'dirt_ridge' || biome === 'dirt_terrace' ? 'dirt' : 'other';
const SURFACE: Readonly<Partial<Record<MapBiomeId, NonNullable<MapDocumentV3CellOverride['surface']>>>> = { highland: 'stone', ridge: 'stone', beach: 'sand', desert_shore: 'sand', water: 'water', freshwater: 'water', oasis_water: 'water', waterfall: 'water', dirt_ridge: 'dirt', dirt_terrace: 'dirt' };

export class GroundPlan {
  transitions: readonly TerrainTransition[];
  readonly #biomes: MapBiomeId[] = [];
  readonly #levels: number[] = [];
  readonly #was: { readonly biomes: readonly MapBiomeId[]; readonly levels: readonly number[] };

  constructor(readonly map: MapDocumentV3) {
    const compiled = compileMapDocument(terrainDocumentForMapV3(map));
    this.transitions = map.transitions;
    for (let y = 0; y < map.height; y += 1) for (let x = 0; x < map.width; x += 1) { this.#biomes.push(resolvedMapBiomeAt(map, x, y)); this.#levels.push(compiledMapElevationAt(compiled, x, y)); }
    this.#was = { biomes: [...this.#biomes], levels: [...this.#levels] };
  }
  biome(x: number, y: number): MapBiomeId { return this.#biomes[y * this.map.width + x] ?? 'water'; }
  level(x: number, y: number): number { return this.#levels[y * this.map.width + x] ?? 0; }
  ground(x: number, y: number): Ground { return groundOf(this.biome(x, y)); }
  groundBefore(x: number, y: number): Ground { return groundOf(this.#was.biomes[y * this.map.width + x] ?? 'water'); }
  levelBefore(x: number, y: number): number { return this.#was.levels[y * this.map.width + x] ?? 0; }
  set(x: number, y: number, biome: MapBiomeId, level = this.level(x, y)): void {
    if (!inMainIsland(x, y)) throw new Error(`${x},${y} is not on the main island`);
    const index = y * this.map.width + x; this.#biomes[index] = biome; this.#levels[index] = level;
  }
  /** Ground of a kind, in the look it has nearby. */
  become(x: number, y: number, ground: Exclude<Ground, 'other'>): void {
    const usual: Record<typeof ground, MapBiomeId> = { grass: 'plains', dry_grass: 'savanna', desert: 'desert', beach: 'beach', sea: 'water', fresh_water: 'freshwater', dirt: 'dirt_terrace' };
    let biome = usual[ground];
    if (ground === 'grass' || ground === 'dry_grass' || ground === 'dirt') for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) { const near = this.biome(x + dx, y + dy); if (groundOf(near) === ground && near !== 'ridge' && near !== 'highland') { biome = near; break; } }
    this.set(x, y, biome);
  }
  /** `fall`: the middle of the crest of a waterfall that stands on the map as an object. */
  faults(fall?: readonly [number, number], box: TerrainSurveyBox = MAIN_ISLAND): TerrainFault[] {
    return surveyTerrain({ width: this.map.width, height: this.map.height, transitions: this.transitions, biomeAt: (x, y) => this.biome(x, y), elevationAt: (x, y) => this.level(x, y),
      blockedAt: (x, y) => this.biome(x, y) === 'desert_ridge', fallObjectAt: (x, y) => fall !== undefined && y === fall[1] && Math.abs(x - fall[0]) <= 1 }, box);
  }
  changed(): (readonly [number, number])[] {
    const list: [number, number][] = [];
    this.#biomes.forEach((biome, index) => { if (biome !== this.#was.biomes[index] || this.#levels[index] !== this.#was.levels[index]) list.push([index % this.map.width, Math.floor(index / this.map.width)]); });
    return list;
  }
  /** The map with this ground: cells that did not change stay as they were, to the letter. */
  document(): MapDocumentV3 {
    const cells = { ...this.map.cells };
    for (const [x, y] of this.changed()) { const biome = this.biome(x, y); cells[key(x, y)] = { elevation: this.level(x, y), surface: SURFACE[biome] ?? 'grass', biome }; }
    return { ...this.map, cells, transitions: this.transitions };
  }
}
