import { joinWoodPictures } from '@orchard/engine/wood-join';
import { protocolPainterWitness } from './render-protocol-painter-witness.js';
import { beginPainterItem, endPainterItem } from '@orchard/engine/painter-context';
import { WorldItemIdentities, WorldItemKind, prepareWorldDepthItem } from '@orchard/engine/painter-depth';
import { compareWorldDepthItems, type WorldDepthItem } from '@orchard/engine/renderer';
import type { ActorShadowBody } from '@orchard/engine/overworld-art';
import type { DirectionalCaster } from '@orchard/engine/directional-shadows';
import type { UnifiedLightReceiver } from '@orchard/engine/lighting';
import { lightingOwner } from '@orchard/engine/world-lighting-renderer';
import { belowDeckMapY, deckLyingMapY, type DeckView } from '@orchard/engine/deck-view';
import { terrainLyingMapY, terrainProjectedDepthAtFoot, terrainProjectedElevationAtFoot, terrainProjectedSortOffset, terrainStandingMapY,
  terrainShadowContactAtFoot, terrainVisualProjectionRowsPerLevel, type TerrainArray } from '@orchard/engine/terrain-sampling';

interface GameplayPainterInput {
  readonly terrain: TerrainArray;
  readonly context: CanvasRenderingContext2D;
  readonly scale: number;
  readonly seasonalDynamic: boolean;
  readonly projectionAt: (worldX: number, worldFootY: number) => number;
  /** Optional elevation-to-projection mapper to avoid sampling terrain twice per item. */
  readonly projectionFromElevation?: (elevation: number) => number;
  readonly drawWorldReceiver: (footX: number, footY: number, draw: () => void, face?: UnifiedLightReceiver) => void;
  /** The decks of this map (deck-view.ts), and the light on them. */
  readonly decks?: DeckView | undefined;
  readonly drawDeckReceiver?: GameplayPainterInput['drawWorldReceiver'];
}
interface PainterStorage {
  readonly items: WorldDepthItem[];
  readonly moving: DirectionalCaster[];
  readonly identities: WorldItemIdentities;
  terrain: TerrainArray;
}
const storage = new WeakMap<CanvasRenderingContext2D, PainterStorage>();
const queueIdentities = new WeakMap<WorldDepthItem[], WorldItemIdentities>();
function isStaticItemTie(name: string): boolean {
  const colon = name.indexOf(':');
  if (colon < 0) return true;
  const prefix = name.slice(0, colon);
  return prefix !== 'player' && prefix !== 'npc' && prefix !== 'merchant'
    && prefix !== 'rogue-enemy' && prefix !== 'boat' && prefix !== 'combat-target'
    && prefix !== 'hive' && prefix !== 'placeable';
}
/** Reuse the frame queue while retaining the established painter order. */
export function createGameplayPainter(input: GameplayPainterInput) {
  const { context, scale, seasonalDynamic, projectionFromElevation, decks } = input, ground = input.terrain;
  protocolPainterWitness?.begin(ground, context, scale);
  let retained = storage.get(context);
  if (retained === undefined) {
    retained = { items: [], moving: [], identities: new WorldItemIdentities(), terrain: ground };
    storage.set(context, retained); queueIdentities.set(retained.items, retained.identities);
  }
  if (retained.terrain !== ground) { retained.identities.clear(); retained.terrain = ground; }
  const { items: worldDepthItems, moving: movingCelestialCasters, identities } = retained;
  identities.beginFrame();
  worldDepthItems.length = 0; movingCelestialCasters.length = 0;
  const enqueueOn = (terrain: TerrainArray, onDeck: boolean, projectionAt: GameplayPainterInput['projectionAt'], drawWorldReceiver: GameplayPainterInput['drawWorldReceiver']) => (
    worldX: number,
    worldFootY: number,
    item: WorldDepthItem,
    terrainSampleY = worldFootY,
    // Paving, rails and other ground pieces lie flat: they take the light of the
    // ground pixel by pixel. One sample for a whole piece painted square shadows.
    unifiedReceiver: UnifiedLightReceiver = item.depthPhase === 'surface' ? 'flat' : 'south',
    shadowContactY = terrainSampleY,
    shadowBody?: ActorShadowBody,
    /** Somebody on a wall is at no height of the ground. */
    hanging?: { readonly level: number; readonly lift: number },
  ): void => {
    const elevation = hanging?.level ?? terrainProjectedElevationAtFoot(terrain, worldX, terrainSampleY);
    const projection = hanging !== undefined ? hanging.lift : projectionFromElevation !== undefined
      ? projectionFromElevation(elevation)
      : projectionAt(worldX, terrainSampleY);
    const tieName = item.debugTie ?? String(item.tie);
    if (item.visibleAtProjection !== undefined && isStaticItemTie(tieName)
      && !item.visibleAtProjection(projection)) {
      return;
    }
    const identity = identities.get(tieName);
    if (seasonalDynamic && identity.kind !== WorldItemKind.Static && hanging === undefined) {
      // Upright actor volumes follow the interpolated contact each frame. Their
      // artwork/animation is lit independently of the ground shadow footprint.
      const boat = identity.kind === WorldItemKind.Boat;
      const { level, offsetY } = terrainShadowContactAtFoot(terrain, worldX, terrainSampleY);
      movingCelestialCasters.push({ owner: lightingOwner(worldX, terrainSampleY),
        worldX, worldY: shadowContactY + offsetY + (shadowBody?.offsetY ?? 0), baseHeightSubunits: level * 4,
        heightSubunits: Math.max(1, Math.round((shadowBody?.heightPixels ?? (boat ? 12 : 22)) / (terrainVisualProjectionRowsPerLevel(terrain) * 4))),
        footprint: { left: -(shadowBody?.halfWidth ?? (boat ? 12 : 4)), right: shadowBody?.halfWidth ?? (boat ? 12 : 4), top: -2, bottom: 1 }, contact: shadowBody?.contact ?? true });
    }
    const queued: WorldDepthItem = {
      ...item,
      // For player-cover.ts and wood-join.ts.
      place: { x: worldX, projection },
      sortIdentity: identity,
      footY: item.footY - projection,
      mapY: item.mapY ?? (decks === undefined ? undefined : onDeck ? item.depthPhase === 'surface' ? deckLyingMapY(decks, ground, worldX, item.footY) : undefined
        : identity.kind === WorldItemKind.Static ? undefined : belowDeckMapY(decks, ground, worldX, item.footY, true))
        ?? (item.depthPhase === 'surface' ? terrainLyingMapY(terrain, worldX, item.footY)
        : hanging === undefined && terrainSampleY < item.footY ? terrainStandingMapY(terrain, worldX, item.footY, terrainSampleY) : item.footY),
      // What stands before something else on its own row says so itself: the end of a slanting wall, a gate over a wall, somebody on a bench.
      depthOffset: (item.depthOffset ?? 0) + terrainProjectedSortOffset(elevation),
      elevationLayer: Math.ceil(Math.max(0, elevation - 0.001)),
      depthPhase: item.depthPhase ?? 'entity',
      draw: () => {
        if (item.visibleAtProjection && !item.visibleAtProjection(projection)) return;
        const nested = beginPainterItem(context);
        try {
          context.translate(0, -projection * scale);
          drawWorldReceiver(worldX, terrainSampleY, item.draw, unifiedReceiver);
        } finally { endPainterItem(context, nested); }
      },
    };
    prepareWorldDepthItem(queued, identities);
    worldDepthItems.push(queued);
    protocolPainterWitness?.enqueue(worldX, queued.footY, item.debugTie ?? item.tie);
  };
  const enqueueWorldDepth = enqueueOn(ground, false, input.projectionAt, input.drawWorldReceiver);
  return { worldDepthItems, movingCelestialCasters, enqueueWorldDepth,
    /** The same for whatever is on a deck. */
    enqueueOnDeck: decks === undefined ? enqueueWorldDepth : enqueueOn(decks.terrain, true,
      (x, y) => terrainProjectedDepthAtFoot(decks.terrain, x, y), input.drawDeckReceiver ?? input.drawWorldReceiver) };
}

export function sortGameplayWorldDepthItems(items: WorldDepthItem[]): WorldDepthItem[] {
  const identities = queueIdentities.get(items);
  if (identities === undefined) throw new Error('unowned_gameplay_painter_queue');
  // Raised-terrain and authored-map producers still use the legacy input shape.
  for (const item of items) if (item.sortKey === undefined) prepareWorldDepthItem(item, identities);
  identities.prepareOrder();
  items.sort(compareWorldDepthItems);
  identities.finishFrame();
  joinWoodPictures(items);
  return items;
}

/** Read-only cache telemetry; no retained view or new per-frame snapshot. */
export function gameplayPainterIdentityDiagnostics(context: CanvasRenderingContext2D) {
  return storage.get(context)?.identities.diagnostics ?? { retained: 0, limit: 4096, retired: 0, peak: 0 };
}
