import { campBedrollFrame } from './island-camp.js';
import { isCampPiece, publicToolFitting } from '@orchard/sim';
import { spriteCover } from '@orchard/engine/player-cover';
import {terrainElevationAtWorldFoot} from '@orchard/engine/terrain-sampling';
import {columnFrame,connectedObjectPicture,drawConnectedObject,slantColumns,type PictureColumn} from '@orchard/engine/connected-objects';
import type { ActorCover } from '@orchard/engine/player-cover';
import { connectedObjectAsset, connectedObjectDefinitionFamily, connectedObjectCatalogue, connectedObjectIndex, connectedObjectIsTall, type ConnectedObjectCell } from '@orchard/sim/connected-objects';
import { selectAtlasFrame } from '@orchard/ui';
import {seatedFurnitureForPlayer} from './hearth-seating.js';
import {actionVisualForDirection} from '@orchard/engine/overworld-art';
import { profilePainterProducer } from './painter-producer-profile.js';
import { hayInRack, nestLook, rackLook } from './farm-animals.js';
import { farmSignLook } from './farm-visits.js';
import { hutLook, INSIDE_HUT } from './farmhands.js';
import { treadingTubLook } from '@orchard/sim/vines';
import { placedPosts } from '@orchard/sim/object-bounds';
import { isClockLampAsset } from '@orchard/sim/streetlamp';
import { crystalBedPieces } from '@orchard/sim/farming-skills';
import { objectSmelts, runtimeObjectDamageable, runtimeObjectDefinition } from '@orchard/sim/content/object-capabilities';
import { runtimeSpaceSurfaceDefinition } from '@orchard/sim/content/runtime';
import { runtimePlaceableDefinition, placeableObjectDefinition } from '@orchard/sim/crafting';
import { hearthFurnitureScene, hearthFurnitureDrawGroup } from '@orchard/sim/hearth-furniture-scene';
import { hearthFurnitureShapeForPlaceable } from '@orchard/sim/hearth-furniture-state';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { drawAuthoredOverworldObject, drawOverworldChest, drawOverworldHive, drawOverworldItem, drawOverworldPlaceable, drawOverworldPoiDecoration } from '@orchard/engine/overworld-art';
import { placedPicture } from '@orchard/engine/dressed-art';
import { worldPointVisible } from '@orchard/engine/camera';
import { isLightEmitterKind } from '@orchard/engine/light-sources';
import { clockFace, forecastFace } from '@orchard/engine/clock-faces';
import { insidePicture, litHousePicture, windowHour, windowsLitAt } from '@orchard/engine/window-lights';
import { travelPace } from '@orchard/sim/travel-pace';
import { forecastForSnapshot } from './content/snapshot-forecast.js';
import { calendarTickForSnapshot } from './content/timing-clock.js';
import { fruitPressContentsAnimation } from './fruit-press-presentation.js';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';

type Inputs = Pick<GameplayPainterInputs,
  'terrain' | 'snapshot' | 'animatedOpenChestId' | 'closingChestId' | 'chestAnimationStartedAtMs' | 'debugEntitiesHidden' |
  'visible' | 'enqueueWorldDepth' | 'drawSouthFacingReceiver' | 'context' | 'art' |
  'cameraX' | 'cameraY' | 'scale' | 'projectionAt' | 'targetableEntities' |
  'objectPresentations' | 'clientProcessorRuntime' | 'frameLightingModel' | 'eggsInNests' | 'farmhands' | 'skyTick'
>;

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
/** Empty just after the harvest, then with small crystals, then full. */
function crystalBedLook(bed: Parameters<typeof crystalBedPieces>[0], fillingSinceTick: bigint | undefined, tick: bigint): 'idle' | 'running' | 'ready' {
  const { pieces, capacity } = crystalBedPieces(bed, fillingSinceTick ?? tick, tick);
  return pieces >= capacity ? 'ready' : pieces > 0 ? 'running' : 'idle';
}

function buildEnqueueGameplayPlaceables(input: Inputs) {
  const {
    snapshot, debugEntitiesHidden, visible, enqueueWorldDepth, drawSouthFacingReceiver,
    context, art, cameraX, cameraY, scale,
    projectionAt, targetableEntities, objectPresentations, clientProcessorRuntime, frameLightingModel, eggsInNests, farmhands,
  } = input;
  let {
    animatedOpenChestId, closingChestId, chestAnimationStartedAtMs,
  } = input;
  const nowMs = performance.now();
  const calendarTick = input.skyTick ?? calendarTickForSnapshot(snapshot);
  const windowsLit = windowsLitAt(calendarTick), hour = windowHour(calendarTick);
  const activeChestId = snapshot.activeChest?.id ?? null;
  if (activeChestId !== animatedOpenChestId) {
    if (animatedOpenChestId !== null) closingChestId = animatedOpenChestId;
    animatedOpenChestId = activeChestId;
    chestAnimationStartedAtMs = nowMs;
  }
  if (closingChestId !== null && nowMs - chestAnimationStartedAtMs >= 1_000) closingChestId = null;
  if (!debugEntitiesHidden) for (const chest of snapshot.chests) {
    if (chest.carriedBy !== undefined) continue;
    const x = chest.tileX * 16 + 8; const y = (chest.tileY + 1) * 16;
    if (!worldPointVisible(x, y, visible)) continue;
    enqueueWorldDepth(x, y, {
      footY: y, tie: `chest:${chest.id}`,
      draw: () => {
        const elapsedFrame = Math.min(5, Math.floor((performance.now() - chestAnimationStartedAtMs) / (1_000 / 6)));
        const frameIndex = chest.id === activeChestId ? elapsedFrame
          : chest.id === closingChestId ? 5 - elapsedFrame : 0;
        drawSouthFacingReceiver(x, y, () => {
          drawOverworldChest(context, art, x, y, cameraX, cameraY, scale, frameIndex);
        });
      },
    });
  }
  if (!debugEntitiesHidden) for (const target of snapshot.combatTargets) {
    if (target.carriedBy !== undefined) continue;
    const x = target.x / FIXED_UNITS_PER_PIXEL;
    const y = target.y / FIXED_UNITS_PER_PIXEL;
    if (!worldPointVisible(x, y, visible)) continue;
    const storedDefinitionId = 'definitionId' in target && typeof target.definitionId === 'string'
      ? target.definitionId.trim() : '';
    const reference = storedDefinitionId === ''
      ? { kind: target.kind }
      : { kind: target.kind, definitionId: storedDefinitionId };
    const definition = runtimeObjectDefinition(snapshot.content.registry, reference);
    const damageable = runtimeObjectDamageable(snapshot.content.registry, reference);
    if (definition === null || damageable?.model !== 'health') continue;
    const presentation = objectPresentations.resolve(snapshot.content, {
      id: target.id,
      kind: target.kind,
      definitionId: definition.id,
      open: false,
      lit: true,
      stateJson: '{}',
    });
    const projectedY = y - projectionAt(x, y);
    targetableEntities.push({
      target: { kind: 'combat_target', id: target.id },
      x,
      y: projectedY,
      halfWidth: 16,
      height: 31,
    });
    enqueueWorldDepth(x, y, {
      footY: y,
      tie: `combat-target:${target.id}`,
      cover: () => spriteCover(presentation.sprite?.asset, presentation.sprite?.animation ?? 'base', 0, x, y, presentation.sprite?.scale),
      draw: () => drawSouthFacingReceiver(x, y, () => {
        const sprite = presentation.sprite;
        if (sprite?.asset !== null && sprite?.asset !== undefined) {
          drawAuthoredOverworldObject(
            context, sprite.asset, sprite.animation, Math.floor(performance.now() / 125),
            x, y, cameraX, cameraY, scale, sprite.scale,
          );
        }
      }),
    });
  }
  if (!debugEntitiesHidden) {
    let connectionCatalogue: ReturnType<typeof connectedObjectCatalogue> | undefined;
    let joinMask: ReturnType<typeof connectedObjectIndex> | undefined;
    let furnitureScene: ReturnType<typeof hearthFurnitureScene> | undefined;
    const nearLeft = visible.left - 128;
    const nearRight = visible.right + 128;
    const nearTop = visible.top - 128;
    const nearBottom = visible.bottom + 128;
    // One tile more than is drawn, so that the last piece knows its neighbour.
    const fenceLeft = visible.left - 16;
    const fenceRight = visible.right + 16;
    const fenceTop = visible.top - 16;
    const fenceBottom = nearBottom + 16;
    const ensureConnectionCatalogue = () => (
      connectionCatalogue ??= connectedObjectCatalogue(snapshot.content.registry.tilesets)
    );
    const ensureJoinMask = () => {
      if (joinMask !== undefined) return joinMask;
      const catalogue = ensureConnectionCatalogue();
      const fenceCells: ConnectedObjectCell[] = [];
      for (const row of snapshot.placeables) {
        if (row.carriedBy !== undefined) continue;
        const rx = row.tileX * 16 + 8;
        const ry = (row.tileY + 1) * 16;
        // The piers of a gate stand some tiles beside its middle.
        if (rx < fenceLeft - 128 || rx > fenceRight + 128 || ry < fenceTop || ry > fenceBottom) continue;
        const definition = placeableObjectDefinition(snapshot.content.registry, row);
        for (const post of placedPosts(snapshot.content.registry, definition, row.tileX, row.tileY)) {
          fenceCells.push({ ...post, elevation: terrainElevationAtWorldFoot(input.terrain, post.tileX * 16 + 8, ry), space: row.spaceId });
        }
        if (rx < fenceLeft || rx > fenceRight) continue;
        const family = connectedObjectDefinitionFamily(definition, catalogue);
        if (!family) continue;
        fenceCells.push({
          tileX: row.tileX,
          tileY: row.tileY,
          elevation: terrainElevationAtWorldFoot(input.terrain, rx, ry),
          space: row.spaceId,
          family,
          ...(definition ? { definition } : {}),
        });
      }
      joinMask = connectedObjectIndex(fenceCells, catalogue);
      return joinMask;
    };
    const ensureFurnitureScene = () => {
      if (furnitureScene !== undefined) return furnitureScene;
      const nearby = [];
      for (const row of snapshot.placeables) {
        if (row.carriedBy !== undefined) continue;
        const rx = row.tileX * 16 + 8;
        const ry = (row.tileY + 1) * 16;
        if (rx < nearLeft || rx > nearRight || ry < nearTop || ry > nearBottom) continue;
        nearby.push(row);
      }
      furnitureScene = hearthFurnitureScene(snapshot.content.registry, nearby);
      return furnitureScene;
    };
    /** It covers people with the picture it takes from its neighbours, and on a slant each column is sorted by itself. */
    const enqueueTallWall = (tie: string, family: string, mask: number, x: number, y: number, catalogue: ReturnType<typeof connectedObjectCatalogue>, look: 'base' | 'on' = 'base') => {
      const draw = (column?: PictureColumn) => { drawSouthFacingReceiver(x, y, () => { drawConnectedObject(context, family, mask, x, y, cameraX, cameraY, scale, catalogue, look, column); }); };
      const cover = (column?: PictureColumn): ActorCover | undefined => {
        const picture = connectedObjectPicture(family, mask, x, y, catalogue), frame = picture && selectAtlasFrame(picture.asset.metadata, look, picture.frame);
        if (!frame) return undefined;
        const part = column === undefined ? { frame, shift: 0 } : columnFrame(picture.asset, frame, column);
        return part.frame.width > 0 ? { asset: picture.asset, frame: part.frame, left: x - picture.asset.anchor[0] + part.shift, top: y - picture.asset.anchor[1], scale: 1 } : undefined;
      };
      for (const [index, [column, foot]] of (slantColumns(mask) ?? [[undefined, 0] as const]).entries()) {
        enqueueWorldDepth(x, y, { footY: y, depthOffset: foot, tie: `${tie}:${index}`, cover: () => cover(column), draw: () => { draw(column); } });
      }
    };
    let occupiedSeats: Set<bigint> | undefined;
    for (const player of snapshot.players) {
      if (player.actionKind !== 'sitting') continue;
      const seat = seatedFurnitureForPlayer(player, snapshot.placeables, snapshot.content.registry);
      if (seat && art.itemIcons[seat.placement.shape.id] && actionVisualForDirection(art, 'sitting', 'down')) {
        (occupiedSeats ??= new Set()).add(seat.row.id);
      }
    }
    for (const placeable of snapshot.placeables) {
      if (placeable.carriedBy !== undefined || occupiedSeats?.has(placeable.id) === true) continue;
      // The room painter already draws the craftsman's own fitting.
      if (publicToolFitting(placeable.id)) continue;
      const x = placeable.tileX * 16 + 8;
      const y = (placeable.tileY + 1) * 16;
      if (x < nearLeft || x > nearRight || y < nearTop || y > nearBottom) continue;
      if (hearthFurnitureShapeForPlaceable(snapshot.content.registry, placeable) !== null) {
        const scene = ensureFurnitureScene();
        const entry = scene.get(placeable.id.toString());
        if (!entry || entry.rootId !== entry.placement.id) continue;
        const { x: contactX, y: contactY } = entry.contact;
        if (!worldPointVisible(contactX, contactY, visible)) continue;
        // Never show attachments floating above a missing/corrupt parent sprite.
        const parentPresentation = objectPresentations.resolve(snapshot.content, placeable);
        if (!parentPresentation.stateJsonValid || !parentPresentation.sprite?.asset) continue;
        const group = hearthFurnitureDrawGroup(scene, entry.rootId);
        enqueueWorldDepth(contactX, contactY, {
          footY: contactY, tie: `placeable:${placeable.id}`,
          depthPhase: entry.placement.shape.layer === 'floor' ? 'surface' : 'entity',
          // The large piece hides; what stands on it is small.
          ...(entry.placement.shape.layer !== 'floor' && { cover: () => spriteCover(parentPresentation.sprite?.asset,
            parentPresentation.sprite?.animation ?? 'base', 0, entry.anchor.x, entry.anchor.y, parentPresentation.sprite?.scale) }),
          draw: () => {
            for (const member of group) {
              const row = snapshot.placeables.get(BigInt(member.placement.id));
              if (!row) continue;
              const { sprite, state } = objectPresentations.resolve(snapshot.content, row);
              if (!sprite?.asset) continue;
              const face = clockFace(sprite.asset, calendarTick) ?? forecastFace(sprite.asset, forecastForSnapshot(snapshot));
              const shown = face === null ? placedPicture(sprite.asset, insidePicture(sprite.asset, sprite.animation, windowsLit), state['style'], performance.now()) : { asset: sprite.asset, ...face };
              const draw = () => { drawAuthoredOverworldObject(context, shown.asset, shown.animation, shown.frame, member.anchor.x, member.anchor.y, cameraX, cameraY, scale, sprite.scale); };
              if (member.placement.shape.layer === 'floor') draw();
              else drawSouthFacingReceiver(member.contact.x, member.contact.y, draw);
            }
          },
        }, contactY, entry.placement.shape.layer === 'floor' ? 'flat' : 'south');
        continue;
      }
      const authoredDefinition = placeableObjectDefinition(snapshot.content.registry, placeable);
      const catalogue = ensureConnectionCatalogue();
      const connectionFamily=connectedObjectDefinitionFamily(authoredDefinition,catalogue);
      const tallWall = connectionFamily !== null && connectedObjectIsTall(connectionFamily);
      // A tall wall and a pavilion still show when their feet are far below the view.
      if (!worldPointVisible(x, y, tallWall || authoredDefinition?.components.sprite?.parts !== undefined ? { ...visible, bottom: nearBottom }
        // Nor may the pier of a gate vanish while the middle of the gate is just outside.
        : authoredDefinition?.components.sprite?.posts !== undefined ? { ...visible, left: nearLeft, right: nearRight, bottom: nearBottom } : visible)) continue;
      const storedDefinitionId = placeable.definitionId?.trim() ?? '';
      // Durable authored identity is exact. A missing or retired explicit id must
      // not reveal similarly-named compiled art; only pre-schema blank ids retain
      // kind-based compatibility.
      if (storedDefinitionId !== '' && authoredDefinition === null) continue;
      const presentation = objectPresentations.resolve(snapshot.content, placeable);
      const definition = runtimePlaceableDefinition(snapshot.content.registry, placeable);
      const fenceMask=connectionFamily ? ensureJoinMask()({tileX:placeable.tileX,tileY:placeable.tileY,
        elevation:terrainElevationAtWorldFoot(input.terrain,x,y),space:placeable.spaceId,family:connectionFamily,...(authoredDefinition?{definition:authoredDefinition}:{})}) : 0;
      const processor = clientProcessorRuntime(snapshot, placeable);
      const pressInputSlot = processor?.adapter === 'press'
        ? processor.processor.slotRoles.input?.[0] : undefined;
      const pressContents = fruitPressContentsAnimation(snapshot.content.registry, placeable,
        snapshot.activePlaceable?.id === placeable.id && pressInputSlot !== undefined
          ? snapshot.openPlaceableSlots.get(pressInputSlot) : undefined,
        processor);
      if (tallWall) {
        enqueueTallWall(`placeable:${placeable.id}`, connectionFamily, fenceMask, x, y, catalogue);
        continue;
      }
      for (const [index, post] of placedPosts(snapshot.content.registry, authoredDefinition, placeable.tileX, placeable.tileY).entries()) {
        const postX = post.tileX * 16 + 8;
        const mask = ensureJoinMask()({ ...post, elevation: terrainElevationAtWorldFoot(input.terrain, postX, y), space: placeable.spaceId });
        enqueueTallWall(`placeable:${placeable.id}:post-${index}`, post.family, mask, postX, y, catalogue,
          windowsLit && isClockLampAsset(connectedObjectAsset(post.family, catalogue)) ? 'on' : 'base');
      }
      for (const [index, { asset, rowsBack, flat }] of (presentation.parts ?? []).entries()) {
        const footY = y - rowsBack * 16;
        const draw = () => { if (asset !== null) drawAuthoredOverworldObject(context, asset, 'base', 0, x, footY, cameraX, cameraY, scale); };
        enqueueWorldDepth(x, footY, {
          footY, tie: `placeable:${placeable.id}:part-${index}`, depthPhase: flat ? 'surface' : 'entity',
          ...(!flat && { cover: () => spriteCover(asset, 'base', 0, x, footY) }),
          draw: () => { if (flat) draw(); else drawSouthFacingReceiver(x, footY, draw); },
        }, footY, flat ? 'flat' : 'south');
      }
      // Whoever treads stands inside: the tub lies behind their legs, and its front wall is a part of its own.
      // Bring the borrowed tent’s threshold down to the pillow. Keep its foot on the row behind the bed.
      const pictureY = placeable.kind === 'camp_tent' && isCampPiece(placeable.id) ? y + 14 : y;
      const tub = authoredDefinition?.components.farming?.treadingTub, footY = tub === undefined ? y : y - 14;
      const tubLook = tub === undefined ? undefined : treadingTubLook(presentation.state['mash'], (snapshot.clock?.authorityTick ?? 0n) - (placeable.processStartTick ?? 0n));
      const feeder = authoredDefinition?.components.farming?.feeder;
      const hutHand = authoredDefinition?.components.farming?.hut === true ? farmhands.find(({ hutId }) => hutId === placeable.id) : undefined;
      const yardLook = authoredDefinition?.components.farming?.hut === true
        ? hutLook(hutHand, hutHand !== undefined && snapshot.npcs.get(hutHand.npcId)?.wanderDirection === INSIDE_HUT, hour) : feeder !== undefined ? rackLook(hayInRack(placeable.stateJson), feeder.capacity)
        : authoredDefinition?.components.farming?.visitSign === true ? farmSignLook(snapshot.homesteads.get(placeable.spaceId))
        : authoredDefinition?.components.farming?.nest !== undefined ? nestLook(eggsInNests.get(placeable.id) ?? 0) : tubLook;
      enqueueWorldDepth(x, footY, {
        footY,
        tie: `placeable:${placeable.id}`,
        // A fence reaches to the waist and hides nobody.
        ...(connectionFamily === undefined || connectionFamily === null ? { cover: () => (authoredDefinition !== null
          ? spriteCover(presentation.authored ? presentation.sprite?.asset : null, presentation.sprite?.animation ?? 'base', 0, x, pictureY, presentation.sprite?.scale)
          : spriteCover(art.itemIcons[placeable.kind], 'base', 0, x, y)) } : {}),
        draw: () => {
          const drawPlaceable = (): void => {
            if (connectionFamily && placeable.kind !== 'fence_gate' && drawConnectedObject(context,connectionFamily,fenceMask,x,y,cameraX,cameraY,scale,catalogue)) return;
            // The sheet of all joins is still on its way; a picture of it by the wrong number would only flash up.
            if (connectionFamily && authoredDefinition?.components.sprite?.asset === connectedObjectAsset(connectionFamily, catalogue)) return;
            if (authoredDefinition !== null) {
              const authoredSprite = presentation.authored ? presentation.sprite : null;
              if (authoredSprite?.asset === null || authoredSprite?.asset === undefined) return;
              const crystalBed = authoredDefinition.components.farming?.crystalBed;
              drawAuthoredOverworldObject(
                context, authoredSprite.asset, yardLook ?? (crystalBed === undefined ? litHousePicture(authoredSprite.asset.name, hour, calendarTick) ?? authoredSprite.animation
                  : crystalBedLook(crystalBed, placeable.processStartTick, snapshot.clock?.authorityTick ?? 0n)),
                authoredDefinition.components.sprite?.fenceJoin === true
                  ? fenceMask : placeable.kind === 'camp_bedroll' && isCampPiece(placeable.id)
                    ? campBedrollFrame(placeable.placedBy.toHexString()) : Math.floor(performance.now() / 125),
                x, pictureY, cameraX, cameraY,
                scale, authoredSprite.scale, pressContents, presentation.appearance?.lighting.receivesGlobal ?? true,
              );
              return;
            }
            drawOverworldPlaceable(
              context, art, placeable.kind, placeable.open, fenceMask,
              Math.floor(performance.now() / 125), x, y, cameraX, cameraY, scale,
              objectSmelts(authoredDefinition)
                ? placeable.smeltStartTick !== undefined : placeable.lit,
              pressContents,
            );
          };
          if (presentation.appearance?.lighting.receivesGlobal === false) {
            drawPlaceable();
          } else if (frameLightingModel === 'unified'
            || ((presentation.collision?.blocksMovement ?? (definition?.blocksMovement === true))
              && presentation.light === null
              && (presentation.authored || !isLightEmitterKind(placeable.kind)))) {
            drawSouthFacingReceiver(x, y, drawPlaceable);
          } else {
            drawPlaceable();
          }
        },
      });
    }
  }
  if (!debugEntitiesHidden) for (const surface of snapshot.surfaces) {
    const x = surface.tileX * 16 + 8;
    const y = (surface.tileY + 1) * 16;
    if (!worldPointVisible(x, y, visible)) continue;
    if (runtimeSpaceSurfaceDefinition(snapshot.content.registry, surface) === null) continue;
    enqueueWorldDepth(x, y, {
      footY: y,
      tie: `surface:${surface.id}`,
      cover: () => spriteCover(art.poiDecorations.marlow_tent_table, 'base', 0, x, y),
      draw: () => frameLightingModel === 'unified'
        ? drawSouthFacingReceiver(x, y, () => drawOverworldPoiDecoration(
          context, art, 'marlow_tent_table', x, y, cameraX, cameraY, scale,
        ))
        : drawOverworldPoiDecoration(context, art, 'marlow_tent_table', x, y, cameraX, cameraY, scale),
    });
    for (const item of snapshot.questWorldItems) {
      if (item.surfaceId !== surface.id) continue;
      enqueueWorldDepth(x, y, {
        footY: y + 1,
        tie: `surface-item:${item.id}`,
        draw: () => drawOverworldItem(
          context, art, item.itemKind, x, y - 17, 0, cameraX, cameraY, scale,
        ),
      });
    }
  }
  if (!debugEntitiesHidden) for (const hive of snapshot.hives) {
    const x = hive.tileX * 16 + 8;
    const y = (hive.tileY + 1) * 16;
    if (!worldPointVisible(x, y, visible)) continue;
    enqueueWorldDepth(x, y, {
      footY: y,
      tie: `hive:${hive.id}`,
      cover: () => spriteCover(hive.kind === 'nest' ? art.beeNest : art.beeHive, 'base', hive.variant, x, y),
      draw: () => frameLightingModel === 'unified'
        ? drawSouthFacingReceiver(x, y, () => drawOverworldHive(
          context, art, hive.kind, hive.variant, x, y, cameraX, cameraY, scale,
        ))
        : drawOverworldHive(context, art, hive.kind, hive.variant, x, y, cameraX, cameraY, scale),
    });
  }
  // Eight pictures a second at a pace of a thousand; the feet of townspeople and horses keep step with the way they make.
  const horseAnimationFrame = Math.floor(performance.now() * travelPace(snapshot.content.registry).walk / 125_000);
  return { horseAnimationFrame, animatedOpenChestId, closingChestId, chestAnimationStartedAtMs };
}

export const enqueueGameplayPlaceables = profilePainterProducer('placeables', buildEnqueueGameplayPlaceables);
