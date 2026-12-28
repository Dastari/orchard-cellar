import { floorHides } from '@orchard/engine/deck-view';
import { BENCH_POSES, wardrobeArt } from '@orchard/ui/wardrobe';
import { personTargetable } from './entity-targeting.js';
import { HoldingMemory, isUse } from './gameplay-holding.js';
import { pryPose } from './lock-breaking.js';
import { quietAction } from './quiet-tools.js';
import { blowView, drawBlowTrail, drawReadyGlint, ownHitStop } from './blow-trails.js';
import { dressedAppearance } from './gameplay-wardrobe.js';
import {seatedFurnitureForPlayer,outdoorSeatOfPlayer,hearthSeatedFrame} from './hearth-seating.js';
import {drawHearthSeatedGroup} from '@orchard/engine/hearth-seating-scene';
import {DEFAULT_PLAYER_APPEARANCE} from '@orchard/engine/overworld-art';
import { drawPlayerDefenseCue } from '@orchard/engine/combat-telegraph';
import { profilePainterProducer } from './painter-producer-profile.js';
import { humanoidShadowContactY, horseShadowBody } from '@orchard/engine/overworld-art';
import { guildBedAt, type Direction } from '@orchard/sim';
import { runtimeNpcMount } from '@orchard/sim/content/npc-runtime';
import { objectSmelts, runtimeObjectDefinition } from '@orchard/sim/content/object-capabilities';
import { AUTHORITY_TICK_MS } from '@orchard/sim/net-timing';
import { bowHeldAnimationFrame } from '@orchard/sim/ranged';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED } from '@orchard/sim/state';
import { AvatarAnimationController } from './net/netcode.js';
import { drawAuthoredOverworldObject, drawOverworldArcheryTarget, drawOverworldAvatar, drawOverworldChest, drawOverworldHorse, drawOverworldBoat, drawOverworldBoatMountedAction, drawOverworldMountedAction, actionVisualForDirection, avatarAnimationForDirection, heldLightAnimationForDirection } from '@orchard/engine/overworld-art';
import { worldPointVisible } from '@orchard/engine/camera';
import { drawHorseInShafts, drawShafts } from '@orchard/engine/horse-cart-view';
import { drawFishingLine, fishingRodTipOffset } from '@orchard/engine/fishing-line';
import { carriedPointLight } from './carried-light.js';
import { playerJumpPose } from '@orchard/engine/player-jump';
import { terrainContactWorldYForPlayer } from '@orchard/engine/terrain-sampling';
import { interpolateFixedPosition, presentationMoving } from './overworld-prediction.js';
import { worldPlayerIsOffline } from './player-presence.js';
import { withFigureGuise, withPlayerArt } from '@orchard/engine/player-figure';
import { shroudFinish, shroudSolid, shroudStepOf } from '@orchard/engine/shroud';
import type { CastStance } from './spell-bar.js';
import { drawShip, shipArtOf, shipLight } from './ship-view.js';
import { BEFORE_CREW, type AboardAt } from './passages.js';
import type { createGameplayPainter } from './gameplay-painter.js';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { levelOf } from './painter-level.js';

function carriedObjectStateJson(
  definition: NonNullable<ReturnType<typeof runtimeObjectDefinition>>,
  stateJson: string,
  lit: boolean,
): string {
  if (definition.components.states?.lit?.type !== 'bool') return stateJson;
  try {
    const state: unknown = JSON.parse(stateJson || '{}');
    return typeof state === 'object' && state !== null && !Array.isArray(state)
      ? JSON.stringify({ ...state, lit })
      : stateJson;
  } catch {
    return stateJson;
  }
}

type Inputs = Pick<GameplayPainterInputs,
  'terrain' | 'debugEntitiesHidden' | 'snapshot' | 'remoteDisplay' | 'previousRemoteDisplay' | 'alpha' |
  'wildlifeProfile' | 'renderTickClock' | 'renderedLocal' | 'projectionAt' | 'renderedPlayerAnchors' |
  'equippedLightRow' | 'selectedItem' | 'liveItemContentDefinition' | 'lightPreviewKind' | 'collectLights' |
  'lightVisible' | 'visualTickClock' | 'pointLights' | 'projectedLight' | 'visible' |
  'targetableEntities' | 'shownPlayers' | 'predicted' | 'liveEquippedItemFacing' | 'cursorFacing' | 'previousPredicted' |
  'nameplates' | 'profileName' | 'avatarAnimations' | 'bowChargeStartedAtMs' |
  'localActionPresentation' | 'authoredActionArt' | 'art' | 'unknownActionKinds' | 'currentBowChargeMs' |
  'context' | 'horseAnimationFrame' | 'cameraX' | 'cameraY' | 'scale' |
  'reducedMotionPreference' | 'frameLightingModel' | 'drawSouthFacingReceiver' | 'objectPresentations' | 'shipPose' | 'shipOnWater' | 'crewed' | 'upper' | 'standsHigh' | 'decks' | 'localOnDeck'
> & {
  /** The painter's own, which also takes somebody who hangs on a wall. */
  enqueueWorldDepth: ReturnType<typeof createGameplayPainter>['enqueueWorldDepth'];
  forestVisible?: (x: number, y: number) => boolean;
  passengerAt?: (local: boolean, x: number, y: number) => boolean;
  /** Where a rider of a ferry, a balloon or a ship of a friend stands, or null for everybody else. */
  aboard?: (id: string) => AboardAt | null;
  /** Drawn elsewhere now, as light: somebody who goes or comes by magic. */
  passing?: (playerId: string) => boolean;
  lanternWatchTiles?: number;
  /** A casting player: the staff or wand they draw in place of what they hold (its light still shines), and how they stand. */
  castStance?: (playerId: string) => CastStance | null;
  /** Friends of this player, who see them whole and with their name however well they hide. Nobody yet: the game has no friends list. */
  knows?: (playerId: string) => boolean;
  /** Whoever goes between the shafts of a cart, on foot or on this horse. */
  inShafts?: (playerId: string, mountId: bigint | null) => boolean;
  /** Who has their thing in the hand. Without it everybody is as if they had just come into view. */
  holding?: HoldingMemory;
};
/** The world marks a shot as an action from its start, but the bow was drawn before: the part of the action that is over then. */
const DRAWN_ALREADY_MS = 450;

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
function buildEnqueueGameplayPlayers(input: Inputs): void {
  const {
    debugEntitiesHidden, snapshot, remoteDisplay, previousRemoteDisplay, alpha,
    wildlifeProfile, renderTickClock, renderedLocal, renderedPlayerAnchors,
    equippedLightRow, selectedItem, liveItemContentDefinition, lightPreviewKind, collectLights,
    lightVisible, visualTickClock, pointLights, visible,
    targetableEntities, shownPlayers, predicted, liveEquippedItemFacing, cursorFacing, previousPredicted,
    nameplates, profileName, avatarAnimations, bowChargeStartedAtMs,
    localActionPresentation, authoredActionArt, art, unknownActionKinds, currentBowChargeMs,
    context, horseAnimationFrame, cameraX, cameraY, scale,
    reducedMotionPreference, frameLightingModel, objectPresentations, shipPose, shipOnWater,
  } = input;
  const holding = input.holding ?? new HoldingMemory();
  if (!debugEntitiesHidden) {
    holding.observeShots(snapshot.projectiles ?? []);
    let mountsByRider: Map<string, typeof snapshot.npcs extends Iterable<infer T> ? T : never> | undefined;
    const mountForRider = (riderHex: string) => {
      if (mountsByRider === undefined) {
        mountsByRider = new Map();
        for (const npc of snapshot.npcs) {
          if (npc.rider !== undefined) {
            const hex = npc.rider.toHexString();
            if (!mountsByRider.has(hex)) mountsByRider.set(hex, npc);
          }
        }
      }
      return mountsByRider.get(riderHex) ?? null;
    };
    const afloat = (riderHex: string): boolean => {
      const mount = mountForRider(riderHex);
      return mount !== null && runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'boat';
    };
    for (const player of snapshot.players) {
    const id = player.identity.toHexString();
    const local = id === snapshot.identityHex;
    if (input.passengerAt?.(local, player.x, player.y)) continue;
    const seated=seatedFurnitureForPlayer(player,snapshot.placeables,snapshot.content.registry);
    const bench=seated===null?outdoorSeatOfPlayer(player,snapshot.placeables,snapshot.content.registry):null;
    const offline = worldPlayerIsOffline(local, snapshot.profiles.get(id)?.online);
    const bed = player.actionKind === 'sitting' && !offline ? guildBedAt(snapshot.content.registry, player) : undefined;
    const display = local ? null : remoteDisplay.get(id) ?? null;
    const previousDisplay = local || display === null ? null : previousRemoteDisplay.get(id) ?? display;
    const renderedRemote = display === null || previousDisplay === null
      ? null
      : interpolateFixedPosition(previousDisplay, display, alpha);
    const jumpState = snapshot.playerJumps.get(id);
    const jumpPresentation = playerJumpPose(input.terrain, jumpState, player, renderTickClock.renderTick, input.decks?.terrain), climb = jumpPresentation?.climb;
    const aboard = input.aboard?.(id) ?? null;
    const xFixed = aboard ? aboard.x : seated ? seated.anchor.x*FIXED_UNITS_PER_PIXEL : player.actionKind==='sitting' ? player.x : jumpPresentation?.x
      ?? (local ? renderedLocal?.x ?? player.x : renderedRemote?.x ?? player.x);
    const yFixed = aboard ? aboard.y : seated ? (seated.anchor.y+seated.placement.shape.seatPoseOffsetPixels!)*FIXED_UNITS_PER_PIXEL : bench ? bench.y*FIXED_UNITS_PER_PIXEL : player.actionKind==='sitting' ? player.y : jumpPresentation?.y
      ?? (local ? renderedLocal?.y ?? player.y : renderedRemote?.y ?? player.y);
    const footYFixed = aboard ? aboard.footY : seated ? seated.anchor.y*FIXED_UNITS_PER_PIXEL : bench ? bench.footY*FIXED_UNITS_PER_PIXEL : jumpPresentation?.footY ?? yFixed;
    const x = xFixed / FIXED_UNITS_PER_PIXEL;
    const y = yFixed / FIXED_UNITS_PER_PIXEL;
    const footY = footYFixed / FIXED_UNITS_PER_PIXEL;
    const terrainContactY = seated?.anchor.y ?? bench?.footY ?? terrainContactWorldYForPlayer(footY);
    if (!local && input.forestVisible?.(x, terrainContactY) === false) continue;
    const high = input.upper !== undefined && input.standsHigh !== undefined && aboard === null && !afloat(id)
      && input.standsHigh(xFixed, footYFixed, local ? predicted?.deck : display === null ? player.deck : display.deck);
    const { projectionAt, projectedLight, enqueueWorldDepth, drawSouthFacingReceiver } = levelOf(input, high);
    const playerProjection = aboard?.up ?? climb?.lift ?? projectionAt(x, terrainContactY);
    renderedPlayerAnchors.set(id, { x, y: y - playerProjection, lift: playerProjection, ...(high && { deck: true }) });
    const inView = worldPointVisible(x, y, visible);
    const inLightView = collectLights && !offline && worldPointVisible(x, y, lightVisible);
    if (!inView && !inLightView) continue;
    const localOffHandLight = local ? equippedLightRow(snapshot) : null;
    const localSelectedKind = selectedItem(snapshot);
    const localSelectedDefinition = local
      ? liveItemContentDefinition(snapshot, localSelectedKind)
      : null;
    const equipped = local
      ? lightPreviewKind ?? localOffHandLight?.itemKind
        ?? (localSelectedDefinition?.light !== undefined
          && localSelectedDefinition.equip?.slot === 'off_hand' ? 'empty' : localSelectedKind)
      : display?.equippedKind ?? player.equippedKind;
    const equippedDefinition = liveItemContentDefinition(snapshot, equipped);
    const equippedLight = equippedDefinition?.light;
    const equippedLit = equippedLight === undefined || (local
      ? lightPreviewKind !== null || (localOffHandLight?.itemKind === equipped
        && localOffHandLight.lit !== false)
      : display?.equippedLit ?? player.equippedLit);
    if (inLightView && equippedLight !== undefined && equippedLit) {
      // Lantern Watch: only set while the player sails.
      pointLights.push(projectedLight(carriedPointLight(equippedLight, x, y, BigInt(`0x${id.slice(0, 16)}`), visualTickClock.renderTick, local ? input.lanternWatchTiles ?? 0 : 0), terrainContactY));
    }
    if (!inView || input.passing?.(id) === true) continue;
    const mount = offline ? null : mountForRider(id);
    const mountVariant = mount === null ? 0 : wildlifeProfile(snapshot, mount.id)?.variant ?? 0;
    if (!local && !offline) targetableEntities.push(mount === null
      ? personTargetable({ kind: 'player', id }, x, y - playerProjection, 8)
      : { target: { kind: 'player', id }, x, y: y - playerProjection, halfWidth: 16, height: 32 });
    const authoritativeFacing = (local ? predicted?.facing ?? player.facing : display?.facing ?? player.facing) as Direction;
    const localEquipped = local ? selectedItem(snapshot) : player.equippedKind;
    const defending = player.actionKind === 'dodge' || player.actionKind === 'block';
    const stance = offline ? null : input.castStance?.(id) ?? null;
    const facing = aboard?.facing ?? climb?.facing ?? (stance?.facing && mount === null ? stance.facing : local && !defending
      ? liveEquippedItemFacing(snapshot, localEquipped, authoritativeFacing,
        bowChargeStartedAtMs !== null || holding.out(id, equipped, renderTickClock.renderTick) ? cursorFacing() : null)
      : authoritativeFacing);
    const mountFacing = mount === null ? facing : mount.facing as Direction;
    const displayedDx = local
      ? (renderedLocal?.x ?? player.x) - (previousPredicted?.position.x ?? renderedLocal?.x ?? player.x)
      : (display?.x ?? player.x) - (previousDisplay?.x ?? display?.x ?? player.x);
    const displayedDy = local
      ? (renderedLocal?.y ?? player.y) - (previousPredicted?.position.y ?? renderedLocal?.y ?? player.y)
      : (display?.y ?? player.y) - (previousDisplay?.y ?? display?.y ?? player.y);
    const moving = !offline && aboard === null && presentationMoving(
      local,
      predicted?.moving,
      displayedDx,
      displayedDy,
      jumpPresentation !== null,
    );
    const focus = stance?.focus ?? null;
    const handsPlaceable = snapshot.placeables.find(
      (placeable) => placeable.carriedBy?.toHexString() === id,
    );
    const handsChest = snapshot.chests.find((chest) => chest.carriedBy?.toHexString() === id) !== undefined;
    const handsTarget = snapshot.combatTargets.find((target) => target.carriedBy?.toHexString() === id) !== undefined;
    // What fills both arms comes before what is selected.
    const armful = handsPlaceable?.kind ?? (handsChest ? 'chest' : handsTarget ? 'archery_target' : null);
    const shown = focus ?? armful ?? equipped, shownLit = focus !== null || equippedLit;
    const appearance = dressedAppearance(snapshot, id, snapshot.appearances.get(id) ?? DEFAULT_PLAYER_APPEARANCE, shown, shownLit);
    // Only a look: whether a watcher sees somebody is decided by the world, never here.
    const shroud = offline || mount !== null ? 0 : shroudStepOf(player.shroud), whole = local || input.knows?.(id) === true;
    const solid = shroudSolid(shroud, whole, renderedLocal == null ? 0
      : Math.hypot(xFixed - renderedLocal.x, yFixed - renderedLocal.y) / TILE_SIZE_FIXED);
    if ((shroud === 0 || whole) && !floorHides(input.decks, input.localOnDeck === true, high, x, footY)) {
      const at = { x: bed ? bed.x / FIXED_UNITS_PER_PIXEL - (bed.place === 0 ? 6 : 8) : x, y: (bed ? bed.y / FIXED_UNITS_PER_PIXEL - 20 : y) - playerProjection };
      nameplates.push({ id: `player:${id}`, ...at, name: profileName(snapshot.profiles, id), ...(offline ? { offline: true } : {}), ...(local ? { own: true } : {}) });
      if (!local && !offline) shownPlayers.set(id, { ...at, healthStep: player.healthStep, manaStep: player.manaStep });
    }
    if(seated&&art.itemIcons[seated.placement.shape.id]&&actionVisualForDirection(art,'sitting','down')){
      const contact=seated.anchor;
      enqueueWorldDepth(contact.x,contact.y,{footY:contact.y,tie:`placeable:${seated.row.id}`,draw:()=>{
        withPlayerArt(context,appearance.wardrobe,()=>drawHearthSeatedGroup(context,art,seated.placement,appearance,cameraX,cameraY,scale,
          hearthSeatedFrame(renderTickClock.renderTick,player.actionStartedTick,reducedMotionPreference.matches)));
      }},contact.y,'south');
      continue;
    }
    const handsDefinition = handsPlaceable === undefined
      ? null
      : runtimeObjectDefinition(snapshot.content.registry, handsPlaceable);
    const handsLit = handsPlaceable === undefined
      ? false
      : objectSmelts(handsDefinition)
        ? handsPlaceable.smeltStartTick !== undefined
        : handsPlaceable.lit;
    const handsPresentation = handsPlaceable === undefined || handsDefinition === null
      ? null
      : objectPresentations.resolve(snapshot.content, {
        ...handsPlaceable,
        lit: handsLit,
        stateJson: carriedObjectStateJson(handsDefinition, handsPlaceable.stateJson, handsLit),
      });
    // The water at a ship is drawn with the ground, so it has to know of the ship before anything of this frame is drawn.
    const ship = mount === null || runtimeNpcMount(snapshot.content.registry, mount)?.adapter !== 'boat' ? null : shipArtOf(mount.kind), pose = ship === null || mount === null ? null : shipPose(mount, mountFacing, moving);
    if (pose !== null && mount !== null) shipOnWater(mount, pose, x, y);
    const lantern = ship === null || pose === null || !collectLights || !worldPointVisible(x, y, lightVisible) ? null : shipLight(ship, pose, x, y);
    if (lantern !== null) pointLights.push(projectedLight(lantern));
    const crewed = ship !== null && mount !== null && input.crewed?.(mount.id) === true;
    if (crewed && pose !== null) enqueueWorldDepth(x, footY, { footY: footY + BEFORE_CREW, tie: `player:${id}:sails`, draw: () => { drawShip(context, ship, pose, x, y, cameraX, cameraY, scale, { ship: String(mount.id), water: false, part: 'over' }); } });
    enqueueWorldDepth(x, footY, {
      footY,
      // On a bench one sits before its back edge, whatever the names of the two say.
      ...(bench !== null && { depthOffset: 1 }),
      tie: `player:${id}`,
      draw: () => {
        const controller = avatarAnimations.get(id) ?? new AvatarAnimationController();
        avatarAnimations.set(id, controller);
        const renderTick = renderTickClock.renderTick;
        const localBowCharging = local && bowChargeStartedAtMs !== null;
        const localAction = local ? localActionPresentation.sample({
          kind: player.actionKind, startedTick: player.actionStartedTick,
        }, performance.now()) : null;
        const presentedAction = offline
          ? 'none'
          : localBowCharging
            ? 'ranged_weapon'
            : localAction?.kind ?? display?.actionKind ?? player.actionKind;
        const defenseKind = !offline && defending ? player.actionKind : null;
        // Before an edge one stands, and a climber has both hands on the wall.
        const actionKind = defenseKind !== null || climb !== undefined || presentedAction === 'edge' ? 'none' : presentedAction;
        const actionStartedTick = localAction?.startedTick ?? display?.actionStartedTick ?? player.actionStartedTick;
        const blowMs = localAction?.elapsedMs === undefined ? (renderTick - Number(actionStartedTick)) * AUTHORITY_TICK_MS : localAction.elapsedMs - ownHitStop.held(performance.now());
        const blow = mount !== null ? null : blowView(snapshot.content.registry, actionKind, local ? localSelectedKind : equipped, blowMs), quiet = mount !== null || !actionKind.startsWith('quiet_') ? null : quietAction(actionKind, renderTick - Number(actionStartedTick), moving),
          bodyAction = blow === null && !/^(?:blow|quiet)_/u.test(actionKind) ? actionKind : 'none';
        const handPose = blow?.action ?? quiet ?? (mount === null ? pryPose(snapshot.content.registry, actionKind, local ? localSelectedKind : equipped, blowMs) : null);
        const heldLightEquipped = focus === null && equippedLight !== undefined
          && equippedDefinition?.equip?.slot === 'off_hand';
        // The figure of the old atlas holds a light out in front, with a walk of its own.
        const carriesInFront = heldLightEquipped && wardrobeArt.wardrobe === undefined;
        const walkAnimation = carriesInFront
          ? heldLightAnimationForDirection(facing, true)
          : avatarAnimationForDirection(facing);
        const actionDefinition = local ? localSelectedDefinition : equippedDefinition;
        const actionAsset = actionDefinition?.equip?.avatarAction === actionKind
          ? authoredActionArt.resolve(actionDefinition.equip.avatarActionAsset)
          // Remote wire state carries the off-hand light instead of the main
          // hand. Keep the body pose without inventing an unknown tool tier.
          : !local && equippedLight !== undefined ? null : undefined;
        const actionVisual = actionVisualForDirection(art, bodyAction, facing, actionAsset);
        const benchPose = BENCH_POSES[actionKind];
        const actionFrames = benchPose !== undefined ? benchPose.steps.length : actionVisual === null
          ? 4
          : actionVisual.asset.metadata.animations[actionVisual.toolAnimation]?.length ?? 4;
        const actionFps = benchPose !== undefined ? benchPose.fps : actionVisual === null
          ? 10
          : actionVisual.asset.metadata.animationMeta?.[actionVisual.toolAnimation]?.fps ?? 10;
        const locomotionAsset = carriesInFront ? art.playerRig.base.action : art.playerRig.base.standing;
        const remoteDrawing = !local && !offline && holding.drawing(id, actionKind, actionStartedTick, renderTick);
        const elapsedMs = localAction?.elapsedMs ?? (local || remoteDrawing || actionKind !== 'ranged_weapon' ? undefined
          : (renderTick - Number(actionStartedTick)) * AUTHORITY_TICK_MS + DRAWN_ALREADY_MS);
        const animation = controller.update(
          xFixed, yFixed - (aboard?.up ?? climb?.lift ?? 0) * FIXED_UNITS_PER_PIXEL, bodyAction, actionStartedTick, renderTick,
          locomotionAsset.metadata.animations[walkAnimation]?.length ?? 6,
          locomotionAsset.metadata.animationMeta?.[walkAnimation]?.fps ?? 8,
          actionFrames,
          actionFps,
          actionVisual !== null,
          elapsedMs,
          localAction?.predictionToken,
        );
        if (!localBowCharging && blow === null && animation.channel === 'locomotion' && localAction?.predictionToken !== undefined) {
          localActionPresentation.complete(localAction.predictionToken);
        }
        if (animation.fallback) unknownActionKinds.add(actionKind);
        const drawing = localBowCharging || remoteDrawing;
        const chargedBowFrame = drawing && actionVisual !== null
          ? bowHeldAnimationFrame(
            localBowCharging ? currentBowChargeMs() : (renderTick - Number(actionStartedTick)) * AUTHORITY_TICK_MS,
            actionFrames,
          )
          : null;
        const fishingCast = (local ? snapshot.fishingCast : null) ?? snapshot.fishingCasts.get(id) ?? null;
        const fishing = fishingCast !== null && actionKind === 'fish_cast';
        const actionFrame = bench !== null ? hearthSeatedFrame(renderTick, player.actionStartedTick, reducedMotionPreference.matches) : chargedBowFrame
          ?? (animation.channel === 'action' && !animation.fallback ? animation.frame
            // Once cast, the rod stays over the water as long as the line is out.
            : fishing && actionVisual !== null && !moving ? actionFrames - 1 : null);
        const hold = offline ? 'rest' : holding.update(id, { kind: equipped, actionKind, startedTick: actionStartedTick,
          acting: handPose !== null || actionFrame !== null && isUse(bodyAction), casting: stance !== null, tick: renderTick });
        const held = { hold, ...(drawing ? { drawing } : {}), ...(handPose === null ? {} : { blow: handPose }) };
        const drawPlayer = (): void => {
          if (mount !== null) {
            if (runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'boat') {
              if (ship !== null && pose !== null) {
                drawShip(context, ship, pose, x, y, cameraX, cameraY, scale, { ship: String(mount.id), water: false, ...(crewed && { part: 'under' }),
                  helmsman: (feetX, feetY) => { drawOverworldAvatar(context, art, feetX, feetY, facing, false, 0, cameraX, cameraY, scale, actionFrame, actionVisual, appearance, undefined, undefined, undefined, undefined, undefined, held); } });
              } else if (actionKind === 'ranged_weapon' && actionFrame !== null && actionVisual !== null) {
                drawOverworldBoatMountedAction(
                  context, art, x, y, mountFacing, facing, moving, horseAnimationFrame,
                  cameraX, cameraY, scale, actionFrame, actionVisual, appearance, held,
                );
              } else {
                drawOverworldBoat(
                  context, art, x, y, mountFacing, moving, horseAnimationFrame,
                  cameraX, cameraY, scale, true, appearance, facing, held,
                );
              }
              return;
            }
            if (input.inShafts?.(id, mount.id) === true) {
              drawHorseInShafts(context, art, { x, y, facing: authoritativeFacing, moving, frame: horseAnimationFrame }, mountVariant, { cameraX, cameraY, zoom: scale }, { appearance, holding: held });
            } else if (actionKind === 'ranged_weapon' && actionFrame !== null && actionVisual !== null) {
              drawOverworldMountedAction(
                context, art, x, y, mountFacing, facing, moving, horseAnimationFrame,
                cameraX, cameraY, scale, actionFrame, actionVisual, appearance, mountVariant, held,
              );
            } else {
              drawOverworldHorse(
                context, art, x, y, mountFacing, moving, horseAnimationFrame,
                cameraX, cameraY, scale, true, appearance, mountVariant, undefined, held,
              );
            }
            return;
          }
          if (fishing) {
            const tip = fishingRodTipOffset(facing, actionFrame ?? Number.MAX_SAFE_INTEGER);
            const targetX = fishingCast.targetTileX * 16 + 8;
            const targetY = fishingCast.targetTileY * 16 + 8;
            const targetProjection = input.projectionAt(targetX, targetY);
            drawFishingLine(context, {
              start: {
                x: (x + tip.x - cameraX) * scale,
                y: (y + tip.y - cameraY) * scale,
              },
              target: {
                x: (targetX - cameraX) * scale,
                // enqueueWorldDepth has already translated this draw call by
                // the player's projection. Compensate so the float lands on
                // the target water plane even across elevation boundaries.
                y: (targetY + playerProjection - targetProjection - cameraY) * scale,
              },
              elapsedMs: Math.max(0, (renderTick - Number(fishingCast.startedTick)) * AUTHORITY_TICK_MS),
              timeMs: performance.now(),
              pixelScale: scale,
              reducedMotion: reducedMotionPreference.matches,
            });
          }
          if (defenseKind === 'dodge' || defenseKind === 'block') drawPlayerDefenseCue(
            context, defenseKind, facing, x, y-playerProjection, cameraX, cameraY, scale);
          const pulls = input.inShafts?.(id, null) === true, look = pulls ? authoritativeFacing : facing, place = { cameraX, cameraY, zoom: scale };
          if (pulls) drawShafts(context, 'behind', { x, y, facing: look }, true, place);
          // What is struck away from us goes behind the back of the striker.
          if (blow !== null && facing.startsWith('up')) drawBlowTrail(context, blow, facing, x, y, cameraX, cameraY, scale);
          if (bed) {
            // The wardrobe's sleeping pose faces right. These beds have their pillows to the north.
            const centre = bed.x / FIXED_UNITS_PER_PIXEL - (bed.place === 0 ? 6 : 8);
            const pillow = bed.y / FIXED_UNITS_PER_PIXEL - (bed.place === 0 ? 41 : 42);
            context.save();
            context.translate(Math.round((centre - 18 - cameraX) * scale), Math.round((pillow - cameraY) * scale));
            // As with a resident's sleep_down frame, only the head shows above the quilt.
            context.beginPath();
            context.rect(0, -16 * scale, 36 * scale, 21 * scale);
            context.clip();
            context.rotate(Math.PI / 2);
            drawOverworldAvatar(context, art, 0, 0, 'down', false, 0, 0, 0, scale, null, null,
              appearance, 'empty', horseAnimationFrame, false, 'normal', null, { sleeping: true });
            context.restore();
            return;
          }
          const anchors = drawOverworldAvatar(
            context, art, x, y, look, moving, animation.locomotionFrame,
            cameraX, cameraY, scale, actionFrame, actionVisual, appearance, shown,
            reducedMotionPreference.matches && !heldLightEquipped ? 0 : horseAnimationFrame,
            shownLit,
            offline ? 'stone' : 'normal', stance, climb === undefined ? held : { ...held, climbing: true },
          );
          if (blow !== null && !facing.startsWith('up')) drawBlowTrail(context, blow, facing, x, y, cameraX, cameraY, scale);
          if (blow !== null) drawReadyGlint(context, blow, facing, x, y, cameraX, cameraY, scale);
          if (pulls) drawShafts(context, 'before', { x, y, facing: look }, true, place);
          if (anchors !== undefined && !offline) {
            const project = (point: { x: number; y: number }) => ({ x: point.x, y: point.y - playerProjection });
            renderedPlayerAnchors.set(id, { x, y: y - playerProjection, lift: playerProjection, ...(high && { deck: true }), holding: anchors.holding,
              hand: project(anchors.hand), ...(anchors.tip ? { tip: project(anchors.tip) } : {}) });
          }
          // The figure has it in both arms; without the wardrobe it is drawn over the head, as before.
          if (armful === null || focus === null && anchors?.holding) return;
          if (handsChest) {
            drawOverworldChest(context, art, x, y - 17, cameraX, cameraY, scale);
          }
          if (handsTarget) {
            drawOverworldArcheryTarget(context, art, x, y - 25, cameraX, cameraY, scale);
          }
          const handsSprite = handsPresentation?.authored === true
            ? handsPresentation.sprite
            : null;
          if (handsSprite?.asset !== null && handsSprite?.asset !== undefined) {
            drawAuthoredOverworldObject(
              context, handsSprite.asset, handsSprite.animation,
              Math.floor(performance.now() / 125), x, y - 17,
              cameraX, cameraY, scale, handsSprite.scale,
            );
          }
        };
        withPlayerArt(context, appearance.wardrobe, () => withFigureGuise(shroudFinish(shroud), solid, () => {
          if (frameLightingModel === 'unified') drawSouthFacingReceiver(x, terrainContactY, drawPlayer);
          else drawPlayer();
        }));
      },
    }, terrainContactY, 'south', mount === null ? humanoidShadowContactY(footY) : footY,
      mount !== null && runtimeNpcMount(snapshot.content.registry, mount)?.adapter === 'horse'
        ? horseShadowBody(art, mountVariant, mountFacing, true) : undefined, aboard === null ? climb : { level: 0, lift: aboard.up });
    }
  }
}

export const enqueueGameplayPlayers = profilePainterProducer('players', buildEnqueueGameplayPlayers);
