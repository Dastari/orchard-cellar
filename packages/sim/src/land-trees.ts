import { isPlantedFruitTreeId } from './fruit-seeds.js';
import { mapCellKey } from './map-document.js';
import type { MapDocumentV3 } from './map-document-v3.js';
import type { MapPoint } from './map-editing.js';
import type { MapPrefabDocumentV2 } from './map-prefab.js';
import { resourcePlacementChanges, type MapResourcePlacement } from './map-resource-placement.js';
import { wildKindOf, type WildRow } from './wild-growth.js';

/**
 * Trees under a painted land become trees of that land (wiki: Decisions/Vision-D5). A tree stays where it stands and keeps its harvest state; only its kind
 * changes. The answer is a new map, so that one undo brings ground and trees back together.
 */
export interface LandTree {
  /** The kind in the world, as `tree_spruce`. */
  readonly kind: string;
  /** The first part of the names of its pictures on the map, as `tree_cf_spruce`. A tree without one grows in the world only. */
  readonly picture?: string;
  /** How many of the land's trees are of this kind, out of all shares. */
  readonly share: number;
}
interface LandTrees {
  readonly trees: readonly LandTree[];
  /** Kinds that belong there too and are left alone, but that nobody plants by painting. */
  readonly also?: readonly string[];
  /** Its own trees are not in the game yet; these stand in for them. */
  readonly standIn?: true;
}
const OAK = 'tree_cf_oak', BIRCH = 'tree_cf_birch', SPRUCE = 'tree_cf_spruce', PALM = 'tree_cf_palm', ACACIA = 'tree_cf_acacia';
/** The trees of each land that the game has today. A land that is not here, or without trees, leaves the trees as they are. */
export const LAND_TREES: Readonly<Record<string, LandTrees>> = {
  green: { trees: [{ kind: 'tree_oak', picture: OAK, share: 5 }, { kind: 'tree_birch', picture: BIRCH, share: 3 }, { kind: 'tree_spruce', picture: SPRUCE, share: 2 }], also: ['tree', 'tree_apple', 'tree_pear', 'tree_peach', 'tree_cherry'] },
  snow: { trees: [{ kind: 'tree_spruce', picture: SPRUCE, share: 1 }] },
  swamp: { trees: [{ kind: 'tree_birch', picture: BIRCH, share: 1 }], standIn: true },
  jungle: { trees: [{ kind: 'tree_palm', picture: PALM, share: 1 }], standIn: true },
  mushroom: { trees: [] },
  desert: { trees: [{ kind: 'tree_palm', picture: PALM, share: 7 }, { kind: 'tree_acacia', picture: ACACIA, share: 3 }], also: ['tree_date'] },
  volcanic: { trees: [{ kind: 'tree_ashwood', share: 1 }] },
};

/** What the trunk of a tree of the map blocks: the four middle parts of its tile. */
const TRUNK = 0b0110_0110_0000;

/** How big a tree of the map is drawn. */
export type LandTreeStage = 'sapling' | 'young' | 'mature';
export interface LandTreePicture { readonly assetId: number; readonly assetName: string; readonly revision: string }

export interface ChangedTrees {
  readonly document: MapDocumentV3;
  /** Trees that became another kind, those of the world and those the map draws. */
  readonly changed: readonly (MapPoint & { readonly id: string; readonly of: 'world' | 'map'; readonly from: string; readonly to: string })[];
  /** Trees that stay as they are, with the reason: somebody planted them, or there is no tree or picture for that land yet. */
  readonly left: readonly (MapPoint & { readonly id: string; readonly of: 'world' | 'map'; readonly kind: string; readonly reason: 'planted' | 'no_tree' })[];
}
export interface LandTreesInput {
  readonly land: string;
  /** The tiles under the stroke that took the land. */
  readonly tiles: Iterable<MapPoint>;
  readonly rows: readonly WildRow[];
  /** The picture of a tree by its name, or undefined where nobody has drawn it. */
  readonly picture: (assetName: string) => LandTreePicture | undefined;
  readonly lands?: Readonly<Record<string, LandTrees>>;
}

/** The kind of a drawn tree. The big pines of the villages are spruces, and all fruit trees belong together. */
const SPECIES: readonly (readonly [RegExp, string])[] = [
  [/^tree_cf_(oak|birch|spruce|palm|date|acacia|apple|pear|peach|cherry|ashwood)_/u, ''], [/^tree_(apple|pear|peach|cherry)_/u, ''], [/^tree_cf_fruit_/u, 'tree_apple'], [/^scenery_village_pine/u, 'tree_spruce'],
];
function speciesOf(assetName: string): string {
  for (const [name, kind] of SPECIES) { const found = name.exec(assetName); if (found) return kind || `tree_${found[1]!}`; }
  return 'tree';
}
const stageOf = (assetName: string): LandTreeStage => /_sapling$/u.test(assetName) ? 'sapling' : /_(?:young|small|medium)$/u.test(assetName) ? 'young' : 'mature';
const bare = (kind: string): string => kind.replace(/^resource:/u, '');

/** The same tree always becomes the same kind, whatever else lies under the stroke and in whatever order. */
function chosen(trees: readonly LandTree[], id: string, tile: MapPoint): LandTree {
  let hash = 2166136261; for (const sign of `${id}:${tile.tileX},${tile.tileY}`) hash = Math.imul(hash ^ sign.charCodeAt(0), 16777619) >>> 0;
  const all = trees.reduce((sum, { share }) => sum + share, 0); let rest = (hash >>> 8) % all;
  return trees.find(({ share }) => (rest -= share) < 0)!;
}

export function changeLandTrees(document: MapDocumentV3, { land, tiles, rows, picture, lands = LAND_TREES }: LandTreesInput): ChangedTrees {
  const under = new Set<string>(); for (const { tileX, tileY } of tiles) under.add(mapCellKey(tileX, tileY));
  const { trees, also = [] } = lands[land] ?? { trees: [] };
  const belongs = new Set([...trees.map(({ kind }) => kind), ...also]), at = ({ tileX, tileY }: MapPoint) => under.has(mapCellKey(tileX, tileY));
  const changed: ChangedTrees['changed'][number][] = [], left: ChangedTrees['left'][number][] = [];

  const placed = new Map((document.resourcePlacements ?? []).map(entry => [entry.id, entry]));
  for (const row of rows) {
    if (!row.tree || !at(row)) continue;
    const { id, tileX, tileY } = row, known = placed.get(id), kind = known?.kind ?? bare(row.kind), first = known?.originKind ?? kind, stay = { id, of: 'world' as const, kind, tileX, tileY };
    const back = kind !== first && belongs.has(first);
    if (belongs.has(kind) && !back) continue;
    if (isPlantedFruitTreeId(BigInt(id))) { left.push({ ...stay, reason: 'planted' }); continue; }
    if (trees.length === 0) { left.push({ ...stay, reason: 'no_tree' }); continue; }
    // Back in a land it belongs to, a tree is what it was before.
    const to = back ? first : chosen(trees, id, row).kind;
    const next: MapResourcePlacement = { ...(known ? { id, originTileX: known.originTileX, originTileY: known.originTileY, tileX: known.tileX, tileY: known.tileY } : { id, originTileX: tileX, originTileY: tileY, tileX, tileY }), ...(to === first ? {} : { originKind: first, kind: to }) };
    if (resourcePlacementChanges(next)) placed.set(id, next); else placed.delete(id);
    changed.push({ id, of: 'world', from: kind, to, tileX, tileY });
  }

  const drawn = new Map(document.prefabs.map(prefab => [prefab.id, prefab.placements[0]?.assetName ?? ''])), fresh = new Map<string, MapPrefabDocumentV2>(), swapped = new Map<string, MapPrefabDocumentV2>();
  /** A tree on the map with this picture: one the map has already, or a new one that blocks its trunk like every other tree. */
  const prefabOf = ({ assetId, assetName, revision }: LandTreePicture): MapPrefabDocumentV2 => {
    const known = fresh.get(assetName) ?? document.prefabs.find(({ pivot, placements, behaviors, cells }) => placements.length === 1 && placements[0]!.assetName === assetName && placements[0]!.tileX === pivot.tileX && placements[0]!.tileY === pivot.tileY
      && behaviors.every(({ kind }) => kind === 'static') && cells.length === 1 && cells[0]!.collisionMask === TRUNK && cells[0]!.tileX === pivot.tileX && cells[0]!.tileY === pivot.tileY);
    if (known !== undefined) return known;
    const made: MapPrefabDocumentV2 = { schemaVersion: 2, kind: 'map_prefab', id: `land-${assetName.replaceAll('_', '-')}`, title: assetName, width: 1, height: 1, tileSize: 16, pivot: { tileX: 0, tileY: 0 }, revision: 1, assetRegistryRevision: revision,
      tags: ['authored.scenery', 'land.tree'], collection: null, behaviors: [{ kind: 'static' }],
      placements: [{ id: 'visual', assetId, assetName, visual: { kind: 'state', name: 'base', frameIndex: 0 }, tileX: 0, tileY: 0, elevation: 0, layer: 'canopy', quarterTurns: 0, flipX: false }],
      cells: [{ id: 'solid-0-0', tileX: 0, tileY: 0, elevation: 0, collisionMask: TRUNK }] };
    fresh.set(assetName, made); return made;
  };
  for (const object of document.objects) {
    const name = drawn.get(object.prefabId) ?? '';
    if (!object.enabled || object.layer === 'ground' || !at(object) || wildKindOf(name) !== 'tree') continue;
    const kind = speciesOf(name), { id, tileX, tileY } = object;
    if (belongs.has(kind)) continue;
    const drawable = trees.filter(tree => tree.picture !== undefined), stage = stageOf(name);
    const found = drawable.length === 0 ? undefined : pictureOf(chosen(drawable, id, object), stage, picture);
    if (found === undefined) { left.push({ id, of: 'map', kind, tileX, tileY, reason: 'no_tree' }); continue; }
    swapped.set(id, prefabOf(found.picture)); changed.push({ id, of: 'map', from: kind, to: found.tree.kind, tileX, tileY });
  }
  if (changed.length === 0) return { document, changed, left };

  const rest: { -readonly [K in keyof MapDocumentV3]: MapDocumentV3[K] } = { ...document }; delete rest.resourcePlacements;
  return {
    document: {
      ...rest, prefabs: fresh.size > 0 ? [...document.prefabs, ...fresh.values()].sort((a, b) => a.id < b.id ? -1 : 1) : document.prefabs,
      objects: swapped.size > 0 ? document.objects.map(object => { const prefab = swapped.get(object.id); return prefab === undefined ? object : { ...object, prefabId: prefab.id, prefabRevision: prefab.revision }; }) : document.objects,
      ...(placed.size > 0 ? { resourcePlacements: [...placed.values()].sort((a, b) => a.id.localeCompare(b.id)) } : {}),
    }, changed, left,
  };
}
/** The picture of its own size, else the grown one. */
function pictureOf(tree: LandTree, stage: LandTreeStage, picture: LandTreesInput['picture']): { readonly tree: LandTree; readonly picture: LandTreePicture } | undefined {
  const found = picture(`${tree.picture!}_${stage}`) ?? picture(`${tree.picture!}_mature`);
  return found === undefined ? undefined : { tree, picture: found };
}
