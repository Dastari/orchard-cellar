/**
 * What stands where a painted forest grows. The forest is one picture, so a single tree on the same tile would show through its crowns, and nobody could
 * walk up to it any more. Wild trees and what grows around them therefore come off the map. Ore finds another place by itself. Everything else stays where
 * it is and is named: somebody has to decide about it.
 */
import {
  generateSurvivalProceduralDecorations, generateSurvivalResources, isPlantedFruitTreeId, legacySurfaceOreSlot, mapCellKey, runtimeResourceDefinition, SURVIVAL_WORLD_SEED,
  TOPSIDE_SPACE_ID, wildKindOf, type ContentRegistry, type MapDocumentV3,
} from '@orchard/sim';
import { WOOD_WAY } from '@orchard/terrain-painter/wood';
import { WOOD_SLOT } from '@orchard/engine/map-painting/wood-pictures';

/** `world`: a tree or stone that the world keeps a row about. `map`: a thing drawn on the map. `ground`: small growth of the island itself. */
export interface WoodThing { readonly of: 'world' | 'map' | 'ground'; readonly id: string; readonly kind: string; readonly tileX: number; readonly tileY: number }
export interface WoodRoom {
  /** The map without them. The same object when nothing has to go. */
  readonly document: MapDocumentV3;
  readonly gone: readonly WoodThing[];
  /** Ore: the world gives it another place as soon as the ground is closed. */
  readonly moves: readonly WoodThing[];
  /** Neither wild growth nor ore: a rock, a herb, a planted tree, a piece somebody built, the end of a stair. */
  readonly left: readonly WoodThing[];
}
/** Lies about in a wood as small growth does. */
const LITTER: ReadonlySet<string> = new Set(['loose_stone', 'fallen_branch']);
/** A row of the world, as `world_resource` has it. */
export interface WoodRow { readonly id: string | number | bigint; readonly kind: string; readonly tileX: number; readonly tileY: number; readonly spaceId?: number }

/** `rows`: the trees and stones of the world. Without them the ones the island began with are taken, where the map has put them; those lack what players planted. */
export function makeWoodRoom(document: MapDocumentV3, registry: ContentRegistry, rows?: readonly WoodRow[]): WoodRoom {
  const names = new Map<string, string>();
  for (const [key, { parts }] of Object.entries(document.cells)) { const name = parts?.find(({ slot }) => slot === WOOD_SLOT)?.family; if (name !== undefined) names.set(key, name); }
  const gone: WoodThing[] = [], moves: WoodThing[] = [], left: WoodThing[] = [], hidden = new Set(document.generatedSuppressions);
  if (names.size === 0) return { document, gone, moves, left };
  const at = (x: number, y: number) => names.get(mapCellKey(x, y)), seed = document.provenance.generatorSeed ?? SURVIVAL_WORLD_SEED;

  const placed = new Map((document.resourcePlacements ?? []).map(entry => [entry.id, entry]));
  const wild: readonly WoodRow[] = rows ?? generateSurvivalResources(seed, registry).map(({ id, kind, tileX, tileY }) => { const to = placed.get(String(id)); return { id, kind: to?.kind ?? kind, tileX: to?.tileX ?? tileX, tileY: to?.tileY ?? tileY }; });
  for (const { id, kind, tileX, tileY, spaceId = TOPSIDE_SPACE_ID } of wild) {
    if (spaceId !== TOPSIDE_SPACE_ID || at(tileX, tileY) === undefined || hidden.has(`resource-${id}`)) continue;
    const thing: WoodThing = { of: 'world', id: String(id), kind, tileX, tileY }, tree = runtimeResourceDefinition(registry, { kind })?.visual.kind === 'tree';
    if (tree && !isPlantedFruitTreeId(BigInt(id)) || LITTER.has(kind)) gone.push(thing); else if (legacySurfaceOreSlot({ id: BigInt(id), kind, spaceId }, registry) !== null) moves.push(thing); else left.push(thing);
  }

  // On a way below the crowns grass and flowers may stay.
  for (const { id, kind, tileX, tileY } of generateSurvivalProceduralDecorations(seed, registry)) {
    const wood = at(tileX, tileY); if (wood !== undefined && wood !== WOOD_WAY && !hidden.has(`decoration-${id}`)) gone.push({ of: 'ground', id: String(id), kind, tileX, tileY });
  }
  const drawn = new Map(document.prefabs.map(({ id, title, placements }) => [id, placements[0]?.assetName ?? title])), felled = new Set<string>();
  for (const { id, prefabId, tileX, tileY, enabled, layer } of document.objects) {
    const wood = at(tileX, tileY); if (wood === undefined || !enabled || layer === 'ground') continue;
    const kind = drawn.get(prefabId) ?? prefabId, grows = wildKindOf(kind), thing: WoodThing = { of: 'map', id, kind, tileX, tileY };
    if (grows === null) left.push(thing); else if (grows === 'tree' || wood !== WOOD_WAY) { gone.push(thing); felled.add(id); }
  }
  for (const { id, enabled, tileX, tileY } of document.landmarks) if (enabled && at(tileX, tileY) !== undefined) left.push({ of: 'map', id, kind: 'landmark', tileX, tileY });
  for (const { id, kind, tileX, tileY } of document.anchors) if (kind !== 'label' && at(tileX, tileY) !== undefined) left.push({ of: 'map', id, kind, tileX, tileY });
  for (const { lowerTileX, lowerTileY, upperTileX, upperTileY } of document.transitions) for (const [tileX, tileY] of [[lowerTileX, lowerTileY], [upperTileX, upperTileY]] as const)
    if (at(tileX, tileY) !== undefined) left.push({ of: 'map', id: `${tileX},${tileY}`, kind: 'stairs', tileX, tileY });

  if (gone.length === 0) return { document, gone, moves, left };
  const suppressed = gone.flatMap(({ of, id }) => of === 'world' ? [`resource-${id}`] : of === 'ground' ? [`decoration-${id}`] : []);
  return { gone, moves, left, document: { ...document, generatedSuppressions: [...hidden, ...suppressed].sort(), objects: felled.size === 0 ? document.objects : document.objects.filter(({ id }) => !felled.has(id)) } };
}

/** How many of each kind, the most first: `tree_oak 12, tree_birch 3`. */
export const countKinds = (things: readonly Pick<WoodThing, 'kind'>[]): string => {
  const counts = new Map<string, number>(); for (const { kind } of things) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([kind, count]) => `${kind} ${count}`).join(', ');
};
