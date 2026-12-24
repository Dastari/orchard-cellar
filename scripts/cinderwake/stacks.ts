/**
 * Replaces the old brown sea stacks (`prop_cf_cinder_skerries` + `prop_cf_cinder_flow_skerry`) around Cinderwake
 * with the seven grey basalt sea stacks (`prop_cinder_sea_stack_1..7`), keeping the size class of each old stack
 * and removing the old bright blue surf ring. Pure: reads and writes nothing.
 */
import { normalizeMapDocumentV3, resolvedMapBiomeAt, type MapDocumentV3, type MapObjectInstance, type MapPrefabDocumentV2 } from '../../packages/sim/src/index.js';
import { inIsland, REEF_FOAM } from './ground.js';
import type { ArtEntry } from './mend.js';

export const STACK_MARK = 'cinder-stacks-';
const OLD_ROCK = 'prop_cf_cinder_skerries';

export const STACK_PIECES: readonly string[] = [
  'prop_cinder_sea_stack_1', 'prop_cinder_sea_stack_2', 'prop_cinder_sea_stack_3',
  'prop_cinder_sea_stack_4', 'prop_cinder_sea_stack_5', 'prop_cinder_sea_stack_6', 'prop_cinder_sea_stack_7',
  'prop_cinder_columns_1', 'prop_cinder_columns_2', 'prop_cinder_columns_3',
];

/**
 * Picks which of the seven grey basalt sea stacks replaces an old skerry frame (0..31) standing in open water,
 * matching the width and silhouette class of the old stack so footprints stay consistent:
 *   - 0..11 (wide reef centerpieces): 1 (broad tall), 2 (medium-wide tall), 7 (medium-wide mid)
 *   - 12..31 (standalone & companion stacks): 3 (medium), 4 (narrow tall spire), 5 (low triple), 6 (small low twin), 7 (wider mid)
 */
export function stackVariantForFrame(frame: number, hasThreeCells: boolean, nearRock = false): number {
  if (nearRock) return (frame & 1) === 0 ? 6 : 4;
  if (hasThreeCells || frame < 12) {
    if (frame === 0 || frame === 6) return 7;
    if (frame === 3 || frame === 9) return 2;
    return 1;
  }
  switch (frame) {
    case 18: case 26: return 1;
    case 19: case 31: return 2;
    case 15: case 27: return 7;
    case 14: case 23: return 3;
    case 12: case 13: case 16: case 17: case 21: case 28: return 4;
    case 22: case 25: case 30: return 5;
    case 20: case 24: case 29: default: return 6;
  }
}

/**
 * Picks a foam-free grey basalt column piece (`prop_cinder_columns_1..3`) when an old stack stands on a dry rock islet,
 * so water foam rings are never drawn across dry rock.
 */
export function dryColumnVariantForFrame(frame: number, hasThreeCells: boolean): number {
  if (hasThreeCells || frame < 12) return (frame & 1) === 0 ? 1 : 2;
  return 3;
}

/** Deterministic mirror for visual variety without shifting centred stacks asymmetrically. */
const shouldFlip = (x: number, y: number): boolean => (((Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0) & 1) === 1;

function prefabOf(id: string, art: ArtEntry, assetRegistryRevision: string): MapPrefabDocumentV2 {
  return {
    schemaVersion: 2, kind: 'map_prefab', id, title: art.name,
    width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision,
    tags: ['authored.scenery'], collection: { id: 'cinderwake-stacks', label: 'Cinderwake sea stacks', color: '#4c495e' },
    behaviors: [{ kind: 'static' }], cells: [],
    placements: [{ id: 'visual', assetId: art.assetId, assetName: art.name, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'object', quarterTurns: 0, flipX: false }],
  };
}

export interface BuiltStacks {
  readonly document: MapDocumentV3;
  readonly replaced: number;
  readonly dryReplaced: number;
  readonly waterReplaced: number;
  readonly cells: number;
  readonly dropped: readonly string[];
  readonly byVariant: Readonly<Record<number, number>>;
}

/** Replaces all old brown sea stacks that carry `prop_cf_cinder_flow_skerry` on Cinderwake. */
export function buildStacks(map: MapDocumentV3, artOf: (piece: string) => ArtEntry, assetRegistryRevision: string): BuiltStacks {
  if (map.objects.some(({ id }) => id.startsWith(STACK_MARK))) throw new Error('the grey sea stacks are already built');
  const prefabs = new Map(map.prefabs.map(prefab => [prefab.id, prefab]));
  const cells = { ...map.cells };
  const dropped: string[] = [];
  const byVariant: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  let replaced = 0, dryReplaced = 0, waterReplaced = 0, shutCells = 0;

  const objects: MapObjectInstance[] = map.objects.map(object => {
    if (!inIsland(object.tileX, object.tileY)) return object;
    const prefab = prefabs.get(object.prefabId);
    if (prefab === undefined) return object;
    const hasSurf = prefab.placements.some(({ assetName }) => assetName === REEF_FOAM);
    const rock = prefab.placements.find(({ assetName }) => assetName === OLD_ROCK);
    if (!hasSurf || rock === undefined) return object;

    const onWater = resolvedMapBiomeAt(map, object.tileX, object.tileY) === 'water';
    let made: MapPrefabDocumentV2;
    let tag: string;
    if (onWater) {
      let nearRock = false;
      for (let dy = -1; dy <= 1 && !nearRock; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if ((dx !== 0 || dy !== 0) && resolvedMapBiomeAt(map, object.tileX + dx, object.tileY + dy) !== 'water') { nearRock = true; break; }
        }
      }
      const variant = stackVariantForFrame(rock.visual.frameIndex, prefab.cells.length >= 3, nearRock);
      made = prefabOf(`cinderwake-sea-stack-${variant}`, artOf(`sea_stack_${variant}`), assetRegistryRevision);
      byVariant[variant] = (byVariant[variant] ?? 0) + 1;
      waterReplaced += 1;
      tag = `${variant}`;
    } else {
      const col = dryColumnVariantForFrame(rock.visual.frameIndex, prefab.cells.length >= 3);
      made = prefabOf(`cinderwake-islet-columns-${col}`, artOf(`columns_${col}`), assetRegistryRevision);
      // Keep the old rock-islet stack footprint closed so replacing a 3-cell skerry with foam-free basalt columns
      // never opens an inaccessible pocket on the tiny dry islet.
      for (const cell of prefab.cells) {
        const at = `${object.tileX + cell.tileX - prefab.pivot.tileX},${object.tileY + cell.tileY - prefab.pivot.tileY}`;
        if (cells[at] !== undefined && cells[at].collision !== 'force_block') {
          cells[at] = { ...cells[at], collision: 'force_block', collisionReason: 'cliff' };
          shutCells += 1;
        }
      }
      dryReplaced += 1;
      tag = `col${col}`;
    }
    const nextPrefab = prefabs.get(made.id) ?? made;
    prefabs.set(nextPrefab.id, nextPrefab);
    replaced += 1;
    dropped.push(`${OLD_ROCK}+${REEF_FOAM} at ${object.tileX},${object.tileY}`);
    return {
      ...object,
      id: `${STACK_MARK}${tag}-${object.tileX}-${object.tileY}`,
      prefabId: nextPrefab.id,
      prefabRevision: nextPrefab.revision,
      flipX: shouldFlip(object.tileX, object.tileY),
    };
  });

  if (replaced === 0) throw new Error('no old sea stacks found to replace');
  const used = new Set(objects.map(({ prefabId }) => prefabId));
  const keptPrefabs = [...prefabs.values()].filter(({ id, placements }) => used.has(id) || !placements.some(({ assetName }) => assetName === REEF_FOAM));
  return {
    document: normalizeMapDocumentV3({ ...map, cells, prefabs: keptPrefabs, objects }),
    replaced,
    dryReplaced,
    waterReplaced,
    cells: shutCells,
    dropped,
    byVariant,
  };
}
