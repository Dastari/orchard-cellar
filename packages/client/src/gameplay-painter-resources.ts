import { calendarAt } from '@orchard/sim/calendar-pace';
import { levelOf } from './painter-level.js';
import { fallingFruit, FRUIT_FALL_TICKS, hangingFruitPoints, hangPlaces, type HangPoint } from './hanging-fruit.js';
import { hangingFruit } from '@orchard/sim/orchard-harvest';
import { spriteCover } from '@orchard/engine/player-cover';
import type { LoadedAsset } from '@orchard/ui';
import { resourceVisualState } from './resource-visual-state.js';
import { MINING_GLANCE_TICKS } from './mining-feedback.js';
import { profilePainterProducer } from './painter-producer-profile.js';
import { naturalObjectId } from '@orchard/sim/content/natural-object';
import { resolveObjectDefinitionAppearance } from '@orchard/sim/content/object-archetype';
import { runtimeItemDefinition, runtimeItemHasTag, runtimeResourceDefinition, runtimeIsRecoverableProjectileItem } from '@orchard/sim/content/runtime';
import { cropGrowthAt, winterCover } from '@orchard/sim/crops';
import { resourceIsOpen } from '@orchard/sim/wild-plants';
import { recoverableArrowDirection } from '@orchard/sim/ranged';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { authoredResourceVisual, drawAuthoredOverworldObject, drawAuthoredResourceVisual, drawHangingFruit, drawOverworldArrow, drawOverworldCrop, drawOverworldItem, hearthResourceVisualAsset, natureDecorationFrame } from '@orchard/engine/overworld-art';
import { treeVariantFrame } from '@orchard/engine/tree-art';
import { vineLook, vineRowEnds } from '@orchard/sim/vines';
import { pickedFruitAt, pickedLeaves } from './fruit-picking.js';
import { worldPointVisible } from '@orchard/engine/camera';
import { deterministicFlameFlicker } from '@orchard/engine/light-sources';
import { treeSwayOffset } from '@orchard/engine/weather-effects';
import type { GameplayPainterInputs, RenderWorldResource } from './gameplay-painter-inputs.js';

const RESOURCE_CELL_PIXELS = 256;
const RESOURCE_CELL_BIAS = 0x100000;
const RESOURCE_CELL_STRIDE = 0x200000;
function resourceCellKey(cellX: number, cellY: number): number {
  return (cellY + RESOURCE_CELL_BIAS) * RESOURCE_CELL_STRIDE + (cellX + RESOURCE_CELL_BIAS);
}

// Keep the list identity stable for the spatial index. Quest resources are
// derived rows, so a fresh object with unchanged fields can reuse the list.
export function resourceListSelector<T extends object>() {
  let source: Iterable<T> | undefined;
  let revision: number | undefined;
  let extra: T | null = null;
  let rows: readonly T[] = [];
  return (store: Iterable<T> & { readonly revision?: number }, personal: T | null) => {
    if (store === source && revision !== undefined && revision === store.revision
      && (extra === personal || (extra && personal && sameResource(extra, personal)))) return rows;
    source = store;
    revision = store.revision;
    extra = personal;
    rows = personal ? [...store, personal] : [...store];
    return rows;
  };
}

function sameResource<T extends object>(a: T, b: T): boolean {
  for (const key in a) if (a[key] !== b[key]) return false;
  return true;
}

/** Which of the four mats lies on a tile, so that a row does not repeat. */
export const strawMatAt = (tileX: number, tileY: number): number => (Math.imul(tileX, 0x9e3779b1) ^ Math.imul(tileY, 0x85ebca6b)) >>> 13 & 3;

interface IndexedResource {
  readonly order: number;
  readonly resource: RenderWorldResource;
}
interface ResourceSpatialIndex {
  readonly cells: ReadonlyMap<number, readonly IndexedResource[]>;
  readonly minCellX: number;
  readonly maxCellX: number;
  readonly minCellY: number;
  readonly maxCellY: number;
}
const seenResourceLists = new WeakSet<readonly RenderWorldResource[]>();
const resourceSpatialCache = new WeakMap<readonly RenderWorldResource[], ResourceSpatialIndex>();

function visibleResourceList(
  list: readonly RenderWorldResource[],
  visible: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
): readonly RenderWorldResource[] {
  if (list.length < 64) return list;
  let index = resourceSpatialCache.get(list);
  if (index === undefined) {
    // Only index lists reused across frames so per-frame fresh arrays pay zero build cost.
    if (!seenResourceLists.has(list)) {
      seenResourceLists.add(list);
      return list;
    }
    const cells = new Map<number, IndexedResource[]>();
    let minCellX = Number.POSITIVE_INFINITY;
    let maxCellX = Number.NEGATIVE_INFINITY;
    let minCellY = Number.POSITIVE_INFINITY;
    let maxCellY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < list.length; i += 1) {
      const resource = list[i]!;
      const x = resource.tileX * 16 + 8;
      const y = (resource.tileY + 1) * 16;
      const cellX = Math.floor(x / RESOURCE_CELL_PIXELS);
      const cellY = Math.floor(y / RESOURCE_CELL_PIXELS);
      if (cellX < minCellX) minCellX = cellX;
      if (cellX > maxCellX) maxCellX = cellX;
      if (cellY < minCellY) minCellY = cellY;
      if (cellY > maxCellY) maxCellY = cellY;
      const key = resourceCellKey(cellX, cellY);
      let bucket = cells.get(key);
      if (bucket === undefined) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push({ order: i, resource });
    }
    index = { cells, minCellX, maxCellX, minCellY, maxCellY };
    resourceSpatialCache.set(list, index);
  }
  const startX = Math.max(index.minCellX, Math.floor(visible.left / RESOURCE_CELL_PIXELS));
  const endX = Math.min(index.maxCellX, Math.floor(visible.right / RESOURCE_CELL_PIXELS));
  const startY = Math.max(index.minCellY, Math.floor(visible.top / RESOURCE_CELL_PIXELS));
  const endY = Math.min(index.maxCellY, Math.floor(visible.bottom / RESOURCE_CELL_PIXELS));
  if (startX > endX || startY > endY) return [];
  if (startX === index.minCellX && endX === index.maxCellX
    && startY === index.minCellY && endY === index.maxCellY) return list;
  const matched: IndexedResource[] = [];
  let ordered = true;
  let lastOrder = -1;
  for (let cellY = startY; cellY <= endY; cellY += 1) {
    for (let cellX = startX; cellX <= endX; cellX += 1) {
      const bucket = index.cells.get(resourceCellKey(cellX, cellY));
      if (bucket === undefined) continue;
      if (bucket[0]!.order < lastOrder) ordered = false;
      for (let i = 0; i < bucket.length; i += 1) matched.push(bucket[i]!);
      lastOrder = bucket[bucket.length - 1]!.order;
    }
  }
  if (!ordered) matched.sort((a, b) => a.order - b.order);
  return matched.map(entry => entry.resource);
}

type Inputs = Pick<GameplayPainterInputs,
  'debugEntitiesHidden' | 'worldResourcesIncludingPersonalQuest' | 'snapshot' | 'homesteadSurroundingResources' | 'seed' |
  'liveMapSuppressesGeneratedResource' | 'visible' | 'windTrees' | 'renderWeather' | 'weatherVisualTick' |
  'enqueueWorldDepth' | 'context' | 'art' | 'cameraX' | 'cameraY' |
  'scale' | 'visualTickClock' | 'treeShakeRemaining' | 'resourceGlanceRemaining' | 'fruitPicks' | 'effectPhase' | 'drawSouthFacingReceiver' |
  'miningClassFromWire' | 'cropDefinitionForSnapshot' | 'renderAuthorityTick' | 'cropAutomaticallyWateredForSnapshot' | 'cropCalendarOffsetForSnapshot' |
  'cropGreenhouseProtectedForSnapshot' | 'collectLights' | 'lightVisible' | 'pointLights' |
  'projectedLight' | 'objectPresentations' | 'upper'
> & { readonly farmGround?: ReadonlySet<string> };

/** The tallest tree stands this far above its foot, beyond the margin that `visible` has. */
const TREE_OVERHANG_PIXELS = 48;

// A white flash on the struck face, then sparks flying off it, bright then cooling, over MINING_GLANCE_TICKS.
const GLANCE_SPARKS = [[-1, -1], [1, -1], [-1.4, 0], [1.4, 0], [-0.7, 0.8], [0.7, 0.8]] as const;
export function drawGlanceSparks(context: CanvasRenderingContext2D, worldX: number, worldY: number,
  cameraX: number, cameraY: number, scale: number, age: number): void {
  // Same quantization as drawAnchored, so the sparks share the vein's pixel phase.
  const at = (x: number, y: number, size: number) => context.fillRect(Math.round(x * scale) - Math.round(cameraX * scale),
    Math.round(y * scale) - Math.round(cameraY * scale), Math.max(1, Math.round(size * scale)), Math.max(1, Math.round(size * scale)));
  if (age < 3) {
    context.fillStyle = '#ffffff';
    at(worldX - 1, worldY, 1); at(worldX + 1, worldY, 1); at(worldX, worldY - 1, 1); at(worldX, worldY + 1, 1); at(worldX, worldY, 1);
  }
  context.fillStyle = age < 4 ? '#ffffff' : age < 8 ? '#fee761' : '#feae34';
  const size = age < 6 ? 2 : 1, distance = 3 + age * 1.5;
  for (const [dx, dy] of GLANCE_SPARKS) at(worldX + dx * distance, worldY + dy * distance, size);
}

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
function buildEnqueueGameplayResources(input: Inputs): void {
  const {
    debugEntitiesHidden, worldResourcesIncludingPersonalQuest, snapshot, homesteadSurroundingResources, seed,
    liveMapSuppressesGeneratedResource, visible, windTrees, renderWeather, weatherVisualTick,
    enqueueWorldDepth, context, art, cameraX, cameraY,
    scale, visualTickClock, treeShakeRemaining, resourceGlanceRemaining, effectPhase, drawSouthFacingReceiver,
    miningClassFromWire, cropDefinitionForSnapshot, renderAuthorityTick, cropAutomaticallyWateredForSnapshot, cropCalendarOffsetForSnapshot,
    cropGreenhouseProtectedForSnapshot, collectLights, lightVisible, pointLights,
    objectPresentations, farmGround, fruitPicks,
  } = input;
  // Fruit that falls from one of these is drawn on its way down.
  const fruitTrees: { readonly tree: RenderWorldResource; readonly places: () => readonly HangPoint[] }[] = [];
  if (!debugEntitiesHidden) {
    const resourceLists: readonly (readonly RenderWorldResource[])[] = [
      worldResourcesIncludingPersonalQuest(snapshot),
      homesteadSurroundingResources(seed),
    ];
    // The crown of a tall tree is in view before its foot is.
    const reach = { ...visible, bottom: visible.bottom + TREE_OVERHANG_PIXELS };
    // Vines join along a row; asked for only when one is drawn.
    let vineTiles: ReadonlySet<string> | undefined;
    const vineAt = (tileX: number, tileY: number): boolean => (vineTiles ??= new Set(resourceLists.flatMap(list => visibleResourceList(list, { ...reach, left: reach.left - 32, right: reach.right + 32 })
      .filter(row => runtimeResourceDefinition(snapshot.content.registry, row)?.vine !== undefined).map(row => `${row.tileX}:${row.tileY}`)))).has(`${tileX}:${tileY}`);
    for (const resourceList of resourceLists) for (const resource of visibleResourceList(resourceList, reach)) {
    const resourceX = resource.tileX * 16 + 8;
    const resourceY = (resource.tileY + 1) * 16;
    if (!worldPointVisible(resourceX, resourceY, reach)) continue;
    if (liveMapSuppressesGeneratedResource(snapshot, resource.id)) continue;
    const definition = runtimeResourceDefinition(snapshot.content.registry, resource);
    if (definition === null) continue;
    // Grass and flowers to pick would stand as giants in the small picture of a farm.
    if (farmGround?.has(`${resource.tileX}:${resource.tileY}`) === true && definition.interaction.mode === 'gather' && definition.wild === undefined) continue;
    const visualState = resourceVisualState(resource, definition);
    const objectId = naturalObjectId(definition.id);
    const object = snapshot.content.registry.objects.get(objectId);
    const appearance = object === undefined ? null : resolveObjectDefinitionAppearance(object, { stage: visualState });
    const resolvedVisual = appearance?.sprite === null || appearance?.sprite === undefined ? definition.visual
      : { ...definition.visual, asset: appearance.sprite.asset };
    const visualScale = appearance?.sprite?.scale ?? 1;
    const visualKind = resolvedVisual.asset;
    if (!resource.depleted && definition.visual.kind === 'tree'
      && (resource as RenderWorldResource).ambientOnly !== true && definition.vine === undefined) {
      windTrees.push({
        id: Number(resource.id & 0x7fffffffn),
        x: resourceX,
        y: resourceY,
        kind: visualKind,
        leafProfile: definition.visual.leaf?.[0],
        canopyWidth: definition.visual.leaf?.[1],
      });
    }
    // Posts and wire hold a vine in the wind.
    const sway = definition.vine !== undefined ? [0, 0] as const : treeSwayOffset(
      renderWeather,
      weatherVisualTick,
      Math.imul(resource.tileX, 73_856_093) ^ Math.imul(resource.tileY, 19_349_663),
    );
    const harvest = (resource as RenderWorldResource).ambientOnly === true ? undefined : definition.fruitHarvest;
    const hanging = (): number => harvest === undefined ? 0 : hangingFruit(resource, harvest, renderAuthorityTick, harvest.seasons === undefined ? 0n : cropCalendarOffsetForSnapshot(snapshot));
    const shapeOf = (tree: LoadedAsset): string => definition.vine !== undefined ? vineLook(resource, hanging(), calendarAt(cropCalendarOffsetForSnapshot(snapshot), renderAuthorityTick))
      : definition.visual.kind === 'tree' ? treeVariantFrame(tree, resource.tileX, resource.tileY) : 'base';
    // Asked for only when something is drawn or covers somebody, not for each tree in each frame.
    const treeArt = () => definition.visual.kind === 'tree' ? authoredResourceVisual(art, resolvedVisual)?.asset : undefined;
    const treeShape = (tree = treeArt()): string => tree === undefined ? 'base' : shapeOf(tree);
    const places = (tree = treeArt()): readonly HangPoint[] => hangPlaces(resource.kind, treeShape(tree));
    if (harvest !== undefined) fruitTrees.push({ tree: resource, places: () => places() });
    const drawFruit = (shiftX: number): void => {
      if (harvest === undefined) return;
      const [swayX, swayY] = sway, tree = treeArt();
      // The crown bends in the wind in proportion to its height above the foot.
      for (const [x, y] of hangingFruitPoints(places(tree), hanging(), swayX, swayY, tree?.anchor[1] ?? 1)) {
        drawHangingFruit(context, art, harvest.item.slice('item:'.length), resourceX + shiftX + x, resourceY + y, cameraX, cameraY, scale);
      }
    };
    enqueueWorldDepth(resourceX, resourceY, {
      footY: resourceY,
      tie: `resource:${resource.id}`,
      // The same picture as `draw` below.
      ...(definition.visual.kind !== 'fish' && { cover: () => {
        const drawn = authoredResourceVisual(art, resolvedVisual, 'mature', miningClassFromWire(resource.miningClass, resource.spaceId), resource.richness);
        return drawn === null ? undefined : spriteCover(drawn.asset, shapeOf(drawn.asset), 0, resourceX, resourceY, visualScale);
      } }),
      draw: () => {
        if (object !== undefined && snapshot.content.registry.definitions.has(objectId)) {
          const stage = object.components.states?.stage;
          const stateJson = stage?.type === 'enum' && stage.values.includes(visualState) ? JSON.stringify({ stage: visualState }) : '{}';
          const sprite = objectPresentations.resolve(snapshot.content, { id: resource.id, kind: resource.kind,
            definitionId: objectId, stateJson, open: false, lit: false }).sprite;
          if (sprite?.asset !== null && sprite?.asset !== undefined) {
            drawAuthoredOverworldObject(context, sprite.asset, sprite.animation, Math.floor(visualTickClock.renderTick),
              resourceX, resourceY, cameraX, cameraY, scale, sprite.scale);
            drawFruit(0);
            return;
          }
        }
        if (definition.visual.kind === 'fish') {
          if (resource.depleted) return;
          drawAuthoredResourceVisual(
            context, art, resolvedVisual, 'mature', resourceX, resourceY,
            cameraX, cameraY, scale * visualScale, 'mixed', 1, natureDecorationFrame(
              'nature_fish_shadow',
              visualTickClock.renderTick,
              Number(resource.id % 96n),
              renderWeather.wind,
            ),
          );
          return;
        }
        if (definition.interaction.mode === 'gather') {
          const plant = definition.wild === undefined ? undefined : hearthResourceVisualAsset(art, resolvedVisual.asset);
          if (plant !== undefined) {
            // A bush stays when its berries are picked, a mushroom is gone.
            const draw = (look: string, frame = 0): boolean => drawAuthoredOverworldObject(context, plant, look, frame, resourceX, resourceY, cameraX, cameraY, scale * visualScale);
            if (resource.depleted) draw('picked');
            else if (!draw('ripe')) draw('sway', natureDecorationFrame('nature_wild', visualTickClock.renderTick, Number(resource.id % 96n), renderWeather.wind));
            return;
          }
          if (resource.depleted) return;
          if (definition.wild !== undefined) {
            // A wild herb is the grown plant of its crop. Closed, it looks like the plant before it opens.
            drawOverworldCrop(context, art, resolvedVisual.asset.slice('crop_cf_'.length),
              resourceIsOpen(snapshot.content.registry, resource, calendarAt(cropCalendarOffsetForSnapshot(snapshot), renderAuthorityTick)) ? 3 : 2,
              resourceX, resourceY, cameraX, cameraY, scale * visualScale);
            return;
          }
          drawAuthoredResourceVisual(
            context, art, resolvedVisual, 'mature', resourceX, resourceY,
            cameraX, cameraY, scale * visualScale,
          );
          return;
        }
        if (definition.visual.kind === 'rock' || definition.visual.kind === 'ore') {
          if (resource.depleted) return;
          const shaking = (treeShakeRemaining.get(resource.id) ?? 0) > 0;
          const shakeX = shaking ? (effectPhase < 2 ? -1 : 1) : 0;
          drawSouthFacingReceiver(resourceX, resourceY, () => drawAuthoredResourceVisual(
            context, art, resolvedVisual, 'mature', resourceX + shakeX, resourceY,
            cameraX, cameraY, scale * visualScale,
            miningClassFromWire(resource.miningClass, resource.spaceId), resource.richness,
          ));
          const glance = resourceGlanceRemaining.get(resource.id) ?? 0;
          if (glance > 0) drawGlanceSparks(context, resourceX, resourceY - 9, cameraX, cameraY, scale, MINING_GLANCE_TICKS - glance);
          return;
        }
        const shaking = (treeShakeRemaining.get(resource.id) ?? 0) > 0;
        const shakeX = shaking ? (effectPhase < 2 ? -1 : 1) : 0;
        // A stump does not bend in the wind.
        const [swayX, swayY] = resource.depleted ? [0, 0] : sway;
        drawAuthoredResourceVisual(
          context, art, resolvedVisual, 'mature',
          resourceX + shakeX, resourceY, cameraX, cameraY, scale * visualScale,
          'mixed', 1, 0, swayX, swayY, treeShape(),
        );
        const ends = definition.vine === undefined ? null : vineRowEnds(vineAt, resource.tileX, resource.tileY), row = ends === null ? undefined : treeArt();
        if (ends !== null && row !== undefined) for (const side of ['left', 'right'] as const) {
          if (ends[side]) drawAuthoredOverworldObject(context, row, `end_${side}`, 0, resourceX, resourceY, cameraX, cameraY, scale * visualScale);
        }
        drawFruit(shakeX);
      },
    }, resourceY, definition.visual.kind === 'fish' ? 'flat' : 'south');
    // On its way from the leaves to the hands: over the plant and over whoever picks it.
    for (const { place, startedTick, to } of harvest === undefined ? [] : fruitPicks?.of(resource.id) ?? []) {
      const at = places()[place], age = visualTickClock.renderTick - startedTick;
      if (at === undefined) continue;
      const from = { x: resourceX + at[0], y: resourceY + at[1] };
      enqueueWorldDepth(resourceX, resourceY, { footY: Math.max(resourceY, to.y + 18), tie: `pick:${resource.id}:${startedTick}`, draw: () => {
        for (const leaf of pickedLeaves(from, age, resourceY)) {
          context.fillStyle = definition.vine === undefined ? '#5f8f3a' : '#6d8a38';
          context.fillRect(Math.round((leaf.x - cameraX) * scale), Math.round((leaf.y - cameraY) * scale), Math.max(1, Math.round(1.5 * scale)), Math.max(1, Math.round(scale)));
        }
        const fruit = pickedFruitAt(from, to, age);
        if (fruit !== null) drawHangingFruit(context, art, harvest!.item.slice('item:'.length), fruit.x, fruit.y, cameraX, cameraY, scale);
      } });
    }
    }
  }
  if (!debugEntitiesHidden) for (const crop of snapshot.crops) {
    const x = crop.tileX * 16 + 8;
    const y = (crop.tileY + 1) * 16;
    if (!worldPointVisible(x, y, visible)) continue;
    const definition = cropDefinitionForSnapshot(snapshot, crop.cropKind);
    const soil = snapshot.soil.get(crop.id);
    if (definition === null || soil === undefined) continue;
    const growth = cropGrowthAt(
      definition,
      crop.growthTicks,
      crop.growthUpdatedAtTick,
      soil.wateredAtTick,
      renderAuthorityTick,
      soil.watered,
      cropAutomaticallyWateredForSnapshot(snapshot, crop.spaceId, crop.tileX, crop.tileY),
      cropCalendarOffsetForSnapshot(snapshot),
      winterCover(cropGreenhouseProtectedForSnapshot(snapshot, crop.spaceId), crop),
    );
    const objectId = naturalObjectId(`crop:${crop.cropKind}`);
    const object = snapshot.content.registry.objects.get(objectId);
    const state: Record<string, number> = object?.components.states?.stage?.type === 'counter' ? { stage: growth.stage } : {};
    const appearance = object === undefined ? null : resolveObjectDefinitionAppearance(object, state);
    enqueueWorldDepth(x, y, {
      footY: y,
      tie: `crop:${crop.id}`,
      draw: () => {
        // The plant stands in its straw.
        if (crop.strawAtTick > 0n) drawAuthoredOverworldObject(context, art.itemIcons.bed_straw ?? art.missingItem, 'base', strawMatAt(crop.tileX, crop.tileY), x, y, cameraX, cameraY, scale);
        if (object !== undefined && snapshot.content.registry.definitions.has(objectId)) {
          const sprite = objectPresentations.resolve(snapshot.content, { id: crop.id, kind: crop.cropKind,
            definitionId: objectId, stateJson: JSON.stringify(state), open: false, lit: false }).sprite;
          if (sprite?.asset !== null && sprite?.asset !== undefined) {
            drawAuthoredOverworldObject(context, sprite.asset, sprite.animation, growth.stage, x, y, cameraX, cameraY, scale, sprite.scale);
            return;
          }
        }
        drawOverworldCrop(context, art, (appearance?.sprite?.asset ?? definition.assetKey).slice('crop_cf_'.length),
          growth.stage, x, y, cameraX, cameraY, scale * (appearance?.sprite?.scale ?? 1));
      },
    });
  }
  if (!debugEntitiesHidden) for (const item of snapshot.worldItems) {
    const x = item.x / FIXED_UNITS_PER_PIXEL;
    const y = item.y / FIXED_UNITS_PER_PIXEL;
    const inView = worldPointVisible(x, y, visible);
    const maybeLit = collectLights && item.lit && lightVisible !== undefined && worldPointVisible(x, y, lightVisible);
    if (!inView && !maybeLit) continue;
    const definition = runtimeItemDefinition(snapshot.content.registry, item.itemKind);
    if (definition === null) continue;
    const itemLight = snapshot.content.registry.items.get(`item:${item.itemKind}`)?.light;
    if (maybeLit && itemLight !== undefined) {
      const flicker = itemLight.profile === 'flicker'
        ? deterministicFlameFlicker(item.id, visualTickClock.renderTick)
        : { radiusOffset: 0, strengthPerMille: 1000 };
      pointLights.push(levelOf(input, item.deck).projectedLight({
        worldX: x,
        worldY: y + (itemLight.offsetY ?? 0),
        receiverDirectionWorldY: y,
        radiusTiles: itemLight.radiusTiles + flicker.radiusOffset,
        steady: { radiusTiles: itemLight.radiusTiles, strengthPerMille: 1000 },
        color: { r: itemLight.color[0], g: itemLight.color[1], b: itemLight.color[2] },
        strengthPerMille: flicker.strengthPerMille,
        profile: itemLight.profile === 'flicker' ? 'flame' : 'steady',
      }));
    }
    if (!inView) continue;
    const age = Number((snapshot.clock?.authorityTick ?? item.droppedAtTick) - item.droppedAtTick);
    let arcHeight = age >= 0 && age < 8 ? Math.round(Math.sin(age / 8 * Math.PI) * 8) : 0, shiftX = 0;
    if (age >= 0 && age < FRUIT_FALL_TICKS && runtimeItemHasTag(snapshot.content.registry, item.itemKind, 'crop.fruit')) {
      for (const { tree, places } of fruitTrees) {
        const falling = tree.spaceId === item.spaceId ? fallingFruit(tree, places(), item.x, item.y, age) : null;
        if (falling !== null) { arcHeight = falling.height; shiftX = falling.x; break; }
      }
    }
    // A stone from a sling lies like any other stone.
    const landedArrowDirection = runtimeIsRecoverableProjectileItem(
      snapshot.content.registry, item.itemKind, item.durability,
    ) && runtimeItemHasTag(snapshot.content.registry, item.itemKind, 'ammo.arrow')
      ? recoverableArrowDirection(item.durability)
      : null;
    levelOf(input, item.deck).enqueueWorldDepth(x, y, {
      footY: y,
      tie: `item:${item.id}`,
      draw: () => {
        if (landedArrowDirection !== null) {
          drawOverworldArrow(
            context,
            art,
            x,
            y,
            landedArrowDirection.x,
            landedArrowDirection.y,
            cameraX,
            cameraY,
            scale,
            false,
            item.lit && itemLight !== undefined,
          );
          return;
        }
        drawOverworldItem(
          context, art, item.itemKind, x + shiftX, y, arcHeight, cameraX, cameraY, scale, item.lit,
        );
      },
    }, undefined, landedArrowDirection === null ? undefined : 'omni');
  }
}

export const enqueueGameplayResources = profilePainterProducer('resources', buildEnqueueGameplayResources);
