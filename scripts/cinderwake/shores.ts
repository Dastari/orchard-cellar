/**
 * Two flat shores of black sand on Cinderwake (Ship-D2, 25 December 2026):
 * ground at the height of the water so boats can land there, framed by basalt steps and sea stacks.
 * Pure: reads and writes nothing.
 */
import { normalizeMapDocumentV3, resolvedMapBiomeAt, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';
import { key, readCinderGround, type Kind, type Tile } from './ground.js';
import type { ArtEntry } from './mend.js';
import { reshape } from './reshape.js';

export const SHORE_MARK = 'cinder-shores-';

/** [left, y, tiles]: '.' sea, 's' black sand, '0' and '1' ash of that height, '_' unchanged. */
const WEST_GRID: readonly (readonly [number, number, string])[] = [
  [621, 145, '00011111'], [620, 146, '0000111111'], [619, 147, '00011111111'], [619, 148, '00111111111'], [619, 149, '001111111111'], [620, 150, '01111111111111'],
  [619, 151, '..0111000000111'], [619, 152, '....sssssssss11'], [619, 153, '.....ssssssssss1'], [619, 154, '.....ssssssssss1'], [619, 155, '......sssssssss1'], [619, 156, '......sssssssss1'], [619, 157, '.....sssssssss1'], [619, 158, '....sssssssss11'], [619, 159, '...ssssssssss1'],
  [619, 160, '...ssssss1111'], [619, 161, '00000011111111'], [619, 162, '00000011111111'], [619, 163, '0000000111111'], [621, 164, '000001111'],
];

const EAST_GRID: readonly (readonly [number, number, string])[] = [
  [776, 156, '11111000'], [776, 157, '1111100000'], [776, 158, '11111110000'], [776, 159, '111111110000'], [776, 160, '111111110000'], [776, 161, '11111111000'], [776, 162, '1111111000'],
  [774, 163, '1sssssss...'], [773, 164, '1sssssss....'], [773, 165, '1ssssss.....'], [773, 166, '1sssss......'], [772, 167, '1ssssss.....'], [772, 168, '1ssssss.....'], [772, 169, '1sssssss....'], [772, 170, '1ssssssss...'], [772, 171, '11sssssss...'],
  [773, 172, '111111110000'], [773, 173, '1111111100000'], [773, 174, '1111111100000'], [772, 175, '11111110000000'], [771, 176, '11111000000000'],
];

/**
 * Closes the narrow level-2 ash ledge between the eastern cliff of the Founders' gate and the eastern lava river
 * (`x = 737..742, y = 116..124`) so nobody can climb or rope around the Founders' gate from either black sand shore
 * without passing the gate (`y = 125..128`). Rows 116..118 stay level-3 ash to preserve the lava fall width at 744,116;
 * rows 119..124 extend the lava river to the cliff foot.
 */
const GATE_EAST_FLANK_CLIFF: readonly (readonly [number, number, number])[] = [
  [116, 738, 739], [117, 738, 739], [118, 738, 739],
];
const GATE_EAST_FLANK_LAVA: readonly (readonly [number, number, number])[] = [
  [119, 738, 739], [120, 738, 739], [121, 737, 739], [122, 737, 740], [123, 737, 741], [124, 737, 742],
];

export interface ShoreThing { readonly art: string; readonly at: Tile }

export const SHORE_THINGS: readonly ShoreThing[] = [
  // West shore
  { art: 'beach_fire', at: [628, 156] },
  { art: 'beach_driftwood_1', at: [625, 158] },
  { art: 'beach_driftwood_2', at: [631, 154] },
  { art: 'beach_cask', at: [631, 157] },
  { art: 'beach_driftwood_3', at: [626, 154] },
  { art: 'sea_stack_1', at: [613, 161] },
  { art: 'sea_stack_2', at: [617, 149] },
  { art: 'sea_stack_3', at: [616, 163] },
  // East shore
  { art: 'beach_boat', at: [776, 168] },
  { art: 'beach_driftwood_1', at: [777, 165] },
  { art: 'beach_driftwood_3', at: [779, 171] },
  { art: 'beach_cask', at: [775, 170] },
  { art: 'beach_driftwood_2', at: [778, 164] },
  { art: 'sea_stack_1', at: [788, 172] },
  { art: 'sea_stack_3', at: [790, 175] },
  { art: 'sea_stack_2', at: [789, 161] },
];

export const SHORE_PIECES: readonly string[] = [...new Set(SHORE_THINGS.map(({ art }) => `prop_cinder_${art}`))];

/** Ramp tiles from the west shore up onto the lower ash plain. */
const RAMP_OPEN: ReadonlySet<string> = new Set(['627,151', '628,151', '627,152', '628,152']);

export const SHORE_GOALS: readonly { readonly at: Tile; readonly what: string }[] = [
  { at: [626, 156], what: 'the west black sand shore' },
  { at: [627, 150], what: 'the top of the west ramp' },
];

export const SECLUDED_SHORE_START: Tile = [776, 166];

function prefabOf(piece: string, art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 {
  return {
    schemaVersion: 2, kind: 'map_prefab', id: `cinderwake-shore-${piece.replaceAll('_', '-')}`, title: art.name,
    width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision,
    tags: ['authored.scenery'], collection: { id: 'cinderwake-shores', label: 'Cinderwake shores', color: '#4c495e' },
    behaviors: [{ kind: 'static' }], cells: [],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
  };
}

export interface BuiltShores {
  readonly document: MapDocumentV3;
  readonly cells: number;
  readonly things: number;
  readonly dropped: readonly string[];
  readonly sand: ReadonlySet<string>;
}

/** Builds both black sand shores on Cinderwake. Refuses if already built. */
export function buildShores(map: MapDocumentV3, artOf: (piece: string) => ArtEntry, art: readonly ArtEntry[], assetRegistryRevision: string): BuiltShores {
  if (map.objects.some(({ id }) => id.startsWith(SHORE_MARK))) throw new Error('the black sand shores are already built');
  const tiles = new Map<string, { readonly kind: Kind; readonly level: number; readonly open: true }>(), sand = new Set<string>();
  for (const [left, y, row] of [...WEST_GRID, ...EAST_GRID]) {
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i]!; if (ch === '_') continue;
      const x = left + i, at = key(x, y);
      if (ch === 's') sand.add(at);
      tiles.set(at, ch === '.' ? { kind: 'sea', level: 0, open: true } : ch === 's' ? { kind: 'sand', level: 0, open: true } : { kind: 'ash', level: ch === '1' ? 1 : 0, open: true });
    }
  }
  for (const [y, x0, x1] of GATE_EAST_FLANK_CLIFF) {
    for (let x = x0; x <= x1; x += 1) tiles.set(key(x, y), { kind: 'ash', level: 3, open: true });
  }
  for (const [y, x0, x1] of GATE_EAST_FLANK_LAVA) {
    for (let x = x0; x <= x1; x += 1) tiles.set(key(x, y), { kind: 'lava', level: 2, open: true });
  }
  const { document: reshaped, cells: changed, dropped } = reshape(map, {
    tiles,
    stairs: [{ level: 1, left: 627, width: 2, upper: 150 }],
    drop: ({ tileX, tileY, layer }) => tiles.has(key(tileX, tileY)) && layer !== 'ground',
  }, art, assetRegistryRevision);

  const transitions = reshaped.transitions.map(t => t.upperTileY === 150 && t.lowerTileX >= 627 && t.lowerTileX <= 628 ? { ...t, look: 'ramp' as const } : t);
  const cells = { ...reshaped.cells };
  for (const at of sand) {
    const next = { ...cells[at], surface: 'sand' as const, biome: 'black_beach' as const, elevation: 0 };
    delete next.collision; delete next.collisionReason;
    cells[at] = next;
  }
  // What the painter draws as a step has to be one: the low coastal ash shelves of the headlands, rock beside the sand,
  // and the row of sand below a wall. Only the way up stays open.
  const shut = (at: string) => { if (!RAMP_OPEN.has(at) && cells[at] !== undefined) cells[at] = { ...cells[at], collision: 'force_block', collisionReason: 'cliff' }; };
  for (const [at, edit] of tiles) if (edit.kind === 'ash' && edit.level === 0) shut(at);
  for (const at of sand) {
    const [x, y] = at.split(',').map(Number) as [number, number];
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const n = key(x + dx, y + dy), c = cells[n];
      if (c?.biome === 'volcanic_ash' && (c.elevation ?? 0) === 0) shut(n);
    }
    if (cells[key(x, y - 1)]?.biome === 'volcanic_ash') shut(at);
  }
  const ground = readCinderGround({ ...reshaped, cells, transitions });
  const prefabs = new Map(reshaped.prefabs.map(prefab => [prefab.id, prefab]));
  const keptObjects = reshaped.objects.filter(object => !(sand.has(key(object.tileX, object.tileY)) && object.layer === 'ground'));
  const placed: MapObjectInstance[] = SHORE_THINGS.map(({ art: piece, at: [tileX, tileY] }) => {
    const made = prefabOf(piece, artOf(piece), assetRegistryRevision), prefab = prefabs.get(made.id) ?? made;
    prefabs.set(prefab.id, prefab);
    return {
      id: `${SHORE_MARK}${piece.replaceAll('_', '-')}-${tileX}-${tileY}`, prefabId: prefab.id, prefabRevision: prefab.revision,
      tileX, tileY, elevation: ground.level(tileX, tileY), layer: 'objects', quarterTurns: 0, flipX: false, enabled: true,
    };
  });
  const document = normalizeMapDocumentV3({ ...reshaped, cells, transitions, prefabs: [...prefabs.values()], objects: [...keptObjects, ...placed] });
  // Ensure every placed sea stack stands in water and every beach prop stands on black sand.
  for (const { art: piece, at: [x, y] } of SHORE_THINGS) {
    const biome = resolvedMapBiomeAt(document, x, y);
    if (piece.startsWith('sea_stack_') && biome !== 'water') throw new Error(`${piece} at ${x},${y} stands on ${biome}, not water`);
    if (piece.startsWith('beach_') && biome !== 'black_beach') throw new Error(`${piece} at ${x},${y} stands on ${biome}, not black_beach`);
  }
  return { document, cells: changed, things: placed.length, dropped, sand };
}
