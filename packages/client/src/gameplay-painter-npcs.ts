import { SPARK_MS } from '@orchard/engine/blow-trail';
import { personTargetable } from './entity-targeting.js';
import { drawHitSparks } from './blow-trails.js';
import { BEAST_BEHIND, DOG_BEHIND, drawBeast, peopleBeasts } from './gameplay-people-beast.js';
import { drawLivingPerson, personLife } from './gameplay-people-life.js';
import { drawSeatedResident, drawTuckedResident, drawWorldResident, lanternLook, npcLook, residentActivity, residentPillow } from './gameplay-residents.js';
import { onTheirFeet, residentSeating } from './resident-seats.js';
import { drawFarmhand, INSIDE_HUT } from './farmhands.js';
import { drawFightingPerson, fightOver, personEnemy } from './gameplay-people-fight.js';
import { carriedPointLight } from './carried-light.js';
import { calendarTickForSnapshot } from './content/timing-clock.js';
import { interpolateFixedPosition } from './overworld-prediction.js';
import { plateLevel } from './enemy-levels.js';
import {authoredNpcArt} from '@orchard/engine/authored-npc-art';
import { profilePainterProducer } from './painter-producer-profile.js';
import { drawWildlifeHitFlash } from './gameplay-painter-effects.js';
import { authoredWildlifeShadowBody, humanoidShadowContactY, horseShadowBody, rogueEnemyShadowBody } from '@orchard/engine/overworld-art';
import { AUTHORITY_HZ, FIXED_UNITS_PER_PIXEL, guardLanterns, runtimeCreaturePresentation, runtimeNpcDefinition, type Direction } from '@orchard/sim';
import { terrainBiomeAt, terrainContactWorldYForPlayer } from '@orchard/engine/terrain-sampling';
import { drawAuthoredOverworldWildlife, drawOverworldHorse, drawOverworldBoat, drawOverworldMerchant, drawOverworldRogueEnemy, drawOverworldSleeper, authoredWildlifeWorldBounds, horseWorldBounds, merchantWorldBounds, rogueEnemyWorldBounds } from '@orchard/engine/overworld-art';
import { drawHorseInShafts } from '@orchard/engine/horse-cart-view';
import { drawTether, tetherFor } from './horse-tether.js';
import { worldPointVisible } from '@orchard/engine/camera';
import { readReducedFlashes } from '@orchard/ui';
import { drawShip, shipArtOf, shipLight } from './ship-view.js';
import { BEFORE_CREW } from './passages.js';
import { SERPENT } from './sea-serpent-view.js';
import { foeMomentOf } from './foe-moment.js';
import { drawElite, eliteLookOf } from './elite-view.js';
import { bossPictureOf, bossWorldBounds, drawBossBody, isBossKind } from './boss-view.js';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { levelOf } from './painter-level.js';
import { floorHides } from '@orchard/engine/deck-view';
import { runtimeNpcMount } from '@orchard/sim/content/npc-runtime';

/** How much higher than the foot of the seat somebody who sits seems to stand, for their name and for the cursor. */
const SEATED_LIFT = 4;

/** Whoever is hit shakes so long, and the sparks fly at this height above the feet. */
const NPC_HIT_SHAKE_MS = 160, HIT_HEIGHT = 9;

type Inputs = Pick<GameplayPainterInputs,
  'debugEntitiesHidden' | 'snapshot' | 'npcDisplay' | 'previousNpcDisplay' | 'alpha' | 'renderStarted' | 'npcHitFeedback' |
  'NPC_HIT_HOP_MS' | 'reducedMotionPreference' | 'visible' | 'questMarkerForNpc' | 'questMarkerAnchors' |
  'projectedWorldY' | 'targetableEntities' | 'shownFeet' | 'projectTargetable' | 'enqueueWorldDepth' | 'context' |
  'art' | 'horseAnimationFrame' | 'cameraX' | 'cameraY' | 'scale' |
  'targetableFromVisualBounds' | 'nameplates' | 'frameLightingModel' | 'drawSouthFacingReceiver' | 'wildlifeProfile' |
  'NPC_HIT_FLASH_MS' | 'terrain' | 'shipPose' | 'shipOnWater' | 'boatShakeRemaining' | 'effectPhase' | 'farmhands'
  | 'collectLights' | 'lightVisible' | 'pointLights' | 'projectedLight' | 'crewed' | 'upper' | 'standsHigh' | 'decks' | 'localOnDeck'
> & { /** This horse stands between the shafts of a cart. */ readonly inShafts?: (npcId: bigint) => boolean };

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
function buildEnqueueGameplayNpcs(input: Inputs): void {
  const {
    debugEntitiesHidden, snapshot, npcDisplay, previousNpcDisplay, alpha, renderStarted, npcHitFeedback,
    NPC_HIT_HOP_MS, reducedMotionPreference, visible, questMarkerForNpc, questMarkerAnchors,
    targetableEntities, shownFeet, context,
    art, horseAnimationFrame, cameraX, cameraY, scale,
    targetableFromVisualBounds, nameplates, frameLightingModel, wildlifeProfile,
    NPC_HIT_FLASH_MS, terrain, shipPose, shipOnWater, boatShakeRemaining, effectPhase, farmhands,
    collectLights, lightVisible, pointLights, projectedLight,
  } = input;
  if (!debugEntitiesHidden) {
    const unitAlpha = alpha >= 0 && alpha <= 1;
    const visibleMinXFixed = visible.left * FIXED_UNITS_PER_PIXEL;
    const visibleMaxXFixed = visible.right * FIXED_UNITS_PER_PIXEL;
    const visibleMinYFixed = visible.top * FIXED_UNITS_PER_PIXEL;
    const visibleMaxYFixed = (visible.bottom + 3) * FIXED_UNITS_PER_PIXEL;
    const lanterns = guardLanterns(snapshot.content.registry, calendarTickForSnapshot(snapshot));
    const seating = residentSeating(snapshot.content.registry, snapshot.npcs);
    for (const npc of snapshot.npcs) {
    if (npc.rider !== undefined) continue;
    // Below the ground or gone from sight in its fight.
    if ((snapshot.enemyFights?.get(npc.id)?.hiddenUntil ?? 0n) > (snapshot.clock?.authorityTick ?? 0n)) continue;
    const display = npcDisplay.get(npc.id);
    // A guard's lantern shines into the picture before they are in it themselves.
    const burns = lanterns?.lit(npc.id, npc.spaceId);
    // A boss reaches six tiles over its feet: it is there as long as the snapshot holds it.
    if (unitAlpha && !isBossKind(npc.kind) && burns !== true) {
      if (display === undefined) {
        if (npc.x < visibleMinXFixed || npc.x > visibleMaxXFixed
          || npc.y < visibleMinYFixed || npc.y > visibleMaxYFixed) continue;
      } else {
        const previous = previousNpcDisplay.get(npc.id) ?? display;
        const maxX = Math.max(npc.x, previous.x, display.x);
        const minX = Math.min(npc.x, previous.x, display.x);
        const maxY = Math.max(npc.y, previous.y, display.y);
        const minY = Math.min(npc.y, previous.y, display.y);
        if (maxX < visibleMinXFixed || minX > visibleMaxXFixed
          || maxY < visibleMinYFixed || minY > visibleMaxYFixed) continue;
      }
    }
    const rogueEnemyProfile = snapshot.rogueEnemyProfiles.get(npc.id) ?? snapshot.outdoorEnemyProfiles?.get(npc.id);
    if (npc.health === 0 && rogueEnemyProfile === undefined) continue;
    const rendered = display === undefined ? npc
      : interpolateFixedPosition(previousNpcDisplay.get(npc.id) ?? display, display, alpha);
    const gesture = residentActivity(npc);
    const sleeping = gesture === 'sleep';
    const x = (sleeping ? npc.x : rendered.x) / FIXED_UNITS_PER_PIXEL;
    const baseY = (sleeping ? npc.y : rendered.y) / FIXED_UNITS_PER_PIXEL;
    const rawHitAge = renderStarted - (npcHitFeedback.get(npc.id) ?? Number.NEGATIVE_INFINITY);
    const hitAge = rawHitAge >= 0 ? rawHitAge : Number.POSITIVE_INFINITY;
    const hitProgress = Math.max(0, Math.min(1, hitAge / NPC_HIT_HOP_MS));
    const hitActive = hitAge >= 0 && hitAge < NPC_HIT_HOP_MS;
    const hitHop = hitActive && !reducedMotionPreference.matches
      ? Math.sin(hitProgress * Math.PI) * 3
      : 0;
    const y = baseY - hitHop;
    // Whoever is hit shakes for a moment.
    const hitShake = hitAge < NPC_HIT_SHAKE_MS && !reducedMotionPreference.matches ? (Math.floor(hitAge / 35) % 2 === 0 ? 1 : -1) * (hitAge < 70 ? 1.5 : .5) : 0;
    const inView = worldPointVisible(x, y, visible), shines = burns === true && collectLights && worldPointVisible(x, y, lightVisible);
    if (!inView && !shines) continue;
    const high = input.upper !== undefined && input.standsHigh !== undefined && runtimeNpcMount(snapshot.content.registry, npc)?.adapter !== 'boat'
      && input.standsHigh(rendered.x, rendered.y, display === undefined ? npc.deck : display.deck);
    const { projectedWorldY, projectTargetable, enqueueWorldDepth, drawSouthFacingReceiver } = levelOf(input, high);
    if (shines) pointLights.push(levelOf(input, high).projectedLight(carriedPointLight(lanterns!.light, x, baseY, npc.id, snapshot.clock?.authorityTick ?? 0n), terrainContactWorldYForPlayer(baseY)));
    if (!inView) continue;
    // Of somebody under the floor one stands on, one sees neither the name nor the mark.
    const hidden = floorHides(input.decks, input.localOnDeck === true, high, x, y), named = !hidden && npc.displayName.trim() !== '';
    if (!hidden) shownFeet.set(npc.id, { x, y: projectedWorldY(x, baseY), hop: hitHop });
    const facing = (display?.facing ?? npc.facing) as Direction;
    // Whoever sleeps wants nothing now. The sign is back when they get up.
    const questMarker = hidden || sleeping ? null : questMarkerForNpc(snapshot, npc.id);
    if (questMarker !== null) {
      const over = seating.get(npc.id) ?? { x, foot: y };
      questMarkerAnchors.push({ x: over.x, y: projectedWorldY(x, over.foot), kind: questMarker });
    }
    // The sea serpent is drawn by sea-serpent-view.ts, along the way it swam.
    if (npc.kind === SERPENT) {
      targetableEntities.push(projectTargetable({ target: { kind: 'npc', id: npc.id }, x, y, halfWidth: 16, height: 38 }, x, y));
      continue;
    }
    const definition = runtimeNpcDefinition(snapshot.content.registry, npc);
    if (definition?.mount?.adapter === 'boat') {
      const ship = shipArtOf(npc.kind);
      targetableEntities.push(projectTargetable({
        target: { kind: 'npc', id: npc.id }, x, y, ...(ship === null ? { halfWidth: 22, height: 22 } : { halfWidth: 34, height: 34 }),
      }, x, y));
      const pose = ship === null ? null : shipPose(npc, facing, false);
      if (pose !== null) shipOnWater(npc, pose, x, y);
      const lantern = ship === null || pose === null || !collectLights || !worldPointVisible(x, y, lightVisible) ? null : shipLight(ship, pose, x, y);
      if (lantern !== null) pointLights.push(projectedLight(lantern));
      const boatShaking = ship === null && (boatShakeRemaining?.get(npc.id) ?? 0) > 0;
      const boatShakeX = boatShaking && !reducedMotionPreference.matches ? ((effectPhase ?? 0) < 2 ? -1 : 1) : 0;
      const crewed = ship !== null && input.crewed?.(npc.id) === true;
      if (crewed && pose !== null) enqueueWorldDepth(x, y, { footY: y + BEFORE_CREW, tie: `boat:${npc.id}:sails`, draw: () => { drawShip(context, ship, pose, x, y, cameraX, cameraY, scale, { ship: String(npc.id), water: false, part: 'over' }); } });
      enqueueWorldDepth(x, y, {
        footY: y,
        tie: `boat:${npc.id}`,
        draw: () => ship !== null && pose !== null
          ? drawShip(context, ship, pose, x, y, cameraX, cameraY, scale, { ship: String(npc.id), water: false, ...(crewed && { part: 'under' }) })
          : drawOverworldBoat(
            context, art, x + boatShakeX, y, facing, npc.moving,
            horseAnimationFrame + Number(npc.id % 19n), cameraX, cameraY, scale,
          ),
      });
      continue;
    }
    const authoredKind = definition?.runtimeKind ?? definition?.id.slice('npc:'.length);
    if (definition !== null && definition.mount === undefined && authoredKind !== undefined
      && (snapshot.merchants.get(npc.id) !== undefined || authoredNpcArt(art, authoredKind) !== undefined)) {
      const moving = !sleeping && (npc.moving || gesture === 'walking');
      const fishingCycle = definition.ai.kind === 'fishing_cycle';
      const fishermanActionFrame = fishingCycle
        && (npc.wanderDirection === 'fish_cast' || npc.wanderDirection === 'fish_reel')
        ? Math.min(7, Math.floor(Math.max(0, Number(
          (snapshot.clock?.authorityTick ?? npc.authorityTick) - npc.authorityTick,
        )) * 8 / AUTHORITY_HZ))
        : horseAnimationFrame + Number(npc.id % 19n);
      // A resident in bed is drawn, named and targeted on the pillow; anywhere else they lie on the floor.
      const pillow = sleeping ? residentPillow(snapshot.content.registry, npc.spaceId, x, baseY) : null;
      const wanted = npcLook(definition, gesture), seat = wanted === undefined ? undefined : seating.get(npc.id);
      const ofPlace = wanted && !seat ? onTheirFeet(snapshot.content.registry, npc.spaceId, wanted) : wanted, look = ofPlace && burns !== undefined ? lanternLook(ofPlace, burns) : ofPlace;
      const top = pillow?.y ?? (seat ? seat.foot - SEATED_LIFT : y), middle = seat?.x ?? x;
      if (npc.health > 0) targetableEntities.push(projectTargetable(targetableFromVisualBounds(
        { kind: 'npc', id: npc.id },
        merchantWorldBounds(
          art, middle, top, facing, moving, fishermanActionFrame,
          authoredKind, npc.wanderDirection, fishingCycle,
        ),
        middle, top, { halfWidth: 9, height: 24 },
      ), x, y));
      if (named) nameplates.push({ id: `npc:${npc.id}`, x: middle, y: projectedWorldY(x, top), name: npc.displayName });
      const life = personLife(definition, { activity: npc.wanderDirection, facing, moving, clock: horseAnimationFrame + Number(npc.id % 19n) });
      const drawMerchant = () => {
        if (seat && drawSeatedResident(context, look, seat, fishermanActionFrame, cameraX, cameraY, scale)) return;
        const fishing = fishingCycle && /^(fish|fish_wait|fish_cast|fish_reel)$/.test(npc.wanderDirection);
        if (pillow && drawTuckedResident(context, look, pillow, cameraX, cameraY, scale)) return;
        if (pillow && drawOverworldSleeper(context, art, authoredKind, pillow.x, pillow.y, fishermanActionFrame, cameraX, cameraY, scale)) return;
        if (life !== null && drawLivingPerson(context, life, x, baseY, cameraX, cameraY, scale)) return;
        if (!fishing && drawWorldResident(context, look, x, y, facing, moving,
          fishermanActionFrame, cameraX, cameraY, scale)) return;
        drawOverworldMerchant(context, art, x, y, facing, moving,
          fishermanActionFrame, cameraX, cameraY, scale, authoredKind, npc.wanderDirection, fishingCycle);
      };
      const ground = seat?.foot ?? baseY, depth = seat?.depth ?? y;
      enqueueWorldDepth(middle, depth, {
        footY: depth,
        tie: `merchant:${npc.id}`,
        draw: () => frameLightingModel === 'unified'
          ? drawSouthFacingReceiver(middle, ground, drawMerchant)
          : drawMerchant(),
      }, ground, 'south', humanoidShadowContactY(ground));
      if (definition.beast) {
        const { beast } = definition, spot = peopleBeasts.follow(String(npc.id), { x, y: baseY, facing }, renderStarted, beast.kind === 'dog' ? DOG_BEHIND : BEAST_BEHIND);
        const drawIt = () => drawBeast(context, art, beast, spot, horseAnimationFrame + Number(npc.id % 19n), cameraX, cameraY, scale);
        enqueueWorldDepth(spot.x, spot.y, { footY: spot.y, tie: `beast:${npc.id}`, draw: () => frameLightingModel === 'unified' ? drawSouthFacingReceiver(spot.x, spot.y, drawIt) : drawIt() },
          spot.y, 'south', spot.y, beast.kind === 'dog' ? undefined : horseShadowBody(art, beast.coat, spot.facing));
      }
      continue;
    }
    if (npc.kind === 'farmhand') {
      const hand = farmhands.find(({ npcId }) => npcId === npc.id);
      if (hand === undefined || npc.wanderDirection === INSIDE_HUT) continue;
      if (named) nameplates.push({ id: `npc:${npc.id}`, x, y: projectedWorldY(x, y), name: npc.displayName });
      const drawHand = () => drawFarmhand(context, hand, npc.wanderDirection, x, y, facing, npc.moving, horseAnimationFrame + Number(npc.id % 19n), cameraX, cameraY, scale);
      enqueueWorldDepth(x, y, { footY: y, tie: `farmhand:${npc.id}`, draw: () => frameLightingModel === 'unified' ? drawSouthFacingReceiver(x, baseY, drawHand) : drawHand() },
        baseY, 'south', humanoidShadowContactY(baseY));
      continue;
    }
    const person = personEnemy(snapshot.content.registry, snapshot.outdoorEnemyProfiles?.get(npc.id)?.enemyKind);
    if (person !== null) {
      const target = { kind: 'npc', id: npc.id } as const, now = Number(snapshot.clock?.authorityTick ?? npc.authorityTick) + Math.max(0, Math.min(1, alpha));
      if (fightOver(npc, (now - Number(npc.authorityTick)) / AUTHORITY_HZ)) continue;
      if (npc.health > 0) targetableEntities.push(projectTargetable(personTargetable(target, x, y, 9), x, y));
      if (npc.health > 0 && named) nameplates.push({ id: `npc:${npc.id}`, x, y: projectedWorldY(x, y), name: npc.displayName, level: plateLevel(snapshot, npc.id, renderStarted) });
      const draw = () => drawFightingPerson(context, { definition: person, npc, facing, attack: snapshot.enemyAttacks?.get(npc.id), tick: now,
        clock: horseAnimationFrame + Number(npc.id % 19n), hitAge: hitAge / 1_000 }, snapshot.content.registry, x, baseY, cameraX, cameraY, scale, hitActive && !readReducedFlashes());
      enqueueWorldDepth(x, y, { footY: y, tie: `person-enemy:${npc.id}`, draw: () => { if (frameLightingModel === 'unified') drawSouthFacingReceiver(x, baseY, draw); else draw(); } },
        baseY, 'south', humanoidShadowContactY(baseY));
      continue;
    }
    const boss = rogueEnemyProfile === undefined ? null : bossPictureOf(snapshot, npc, facing, npc.moving, renderStarted, hitAge);
    if (boss !== null) {
      if (npc.health > 0) targetableEntities.push(projectTargetable(targetableFromVisualBounds({ kind: 'npc', id: npc.id }, bossWorldBounds(boss, x, baseY), x, baseY, { halfWidth: 30, height: 96 }), x, baseY));
      enqueueWorldDepth(x, baseY, { footY: baseY, tie: `boss:${npc.id}`,
        draw: () => drawBossBody(context, boss, npc.id, { x, y: baseY, cameraX, cameraY, scale }) }, baseY, 'south', baseY);
      continue;
    }
    if (rogueEnemyProfile !== undefined) {
      const defeated = npc.health === 0, activity = defeated ? 'defeated' : npc.wanderDirection;
      // The fall is drawn from the tick of the last blow, at the eight frames a second of the other animations.
      const animationFrame = defeated
        ? Math.floor(Math.max(0, Number((snapshot.clock?.authorityTick ?? npc.authorityTick) - npc.authorityTick)) * 8 / AUTHORITY_HZ)
        : horseAnimationFrame + Number(npc.id % 19n);
      const moment = foeMomentOf(snapshot, npc.id, hitAge);
      const bounds = rogueEnemyWorldBounds(art, npc.kind, activity, x, y, facing, npc.moving, animationFrame, moment);
      if (!defeated) targetableEntities.push(projectTargetable(targetableFromVisualBounds(
        { kind: 'npc', id: npc.id }, bounds, x, y, { halfWidth: 10, height: 24 },
      ), x, y));
      const elite = defeated ? null : eliteLookOf(snapshot, npc.id);
      if (!defeated && named) nameplates.push({ id: `npc:${npc.id}`, x, y: projectedWorldY(x, y), name: npc.displayName, level: plateLevel(snapshot, npc.id, renderStarted) });
      enqueueWorldDepth(x, y, {
        footY: y,
        tie: `rogue-enemy:${npc.id}`,
        draw: () => {
          const drawEnemy = () => drawOverworldRogueEnemy(
            context, art, npc.kind, activity, x + hitShake, y, facing, npc.moving,
            animationFrame, cameraX, cameraY, scale, hitActive, moment,
          );
          if (elite === null) drawEnemy();
          else drawElite(context, elite, { x, y, width: (bounds?.right ?? x + 10) - (bounds?.left ?? x - 10), height: y - (bounds?.top ?? y - 24) }, renderStarted / 1000, { cameraX, cameraY, zoom: scale }, drawEnemy);
          if (hitAge < SPARK_MS) drawHitSparks(context, Number(npc.id % 97n), hitAge, false, x, y - HIT_HEIGHT, cameraX, cameraY, scale);
        },
      }, baseY, 'south', baseY, rogueEnemyShadowBody(art, npc.kind, facing));
      continue;
    }
    const profile = wildlifeProfile(snapshot, npc.id);
    const usual = profile === null
      ? null : runtimeCreaturePresentation(snapshot.content.registry, profile.species);
    const presentation = usual === null || profile?.family === undefined ? usual : { ...usual, assetFamily: profile.family };
    if (npc.wanderDirection === 'inside_barn') continue;
    const horseAdapter = definition?.mount?.adapter === 'horse' || presentation?.renderer === 'horse';
    if (!horseAdapter && presentation === null) continue;
    if (presentation?.hiddenActivities.includes(npc.wanderDirection) === true) continue;
    if (named) nameplates.push({ id: `npc:${npc.id}`, x, y: projectedWorldY(x, y), name: npc.displayName });
    const animationFrame = horseAnimationFrame + Number(npc.id % 19n);
    // The drawn terrain (static world S6: the chunk window on topside), never the generator.
    const biome = terrainBiomeAt(terrain, Math.floor(x / 16), Math.floor(y / 16));
    const inWater = biome === 'freshwater' || biome === 'oasis_water';
    const moving = sleeping ? false : npc.moving;
    const visualBounds = horseAdapter
      ? horseWorldBounds(
        art, x, y, facing, moving, animationFrame, profile?.variant ?? 0, npc.wanderDirection,
      )
      : authoredWildlifeWorldBounds(
        art, presentation!, profile?.variant ?? 0, npc.wanderDirection,
        x, y, facing, moving, animationFrame, inWater,
      );
    targetableEntities.push(projectTargetable(targetableFromVisualBounds(
      { kind: 'npc', id: npc.id }, visualBounds, x, y,
      presentation?.targetBounds ?? { halfWidth: 16, height: 26 },
    ), x, y));
    const drawWildlifeActor = (): void => {
      drawWildlifeHitFlash(context, () => hitAge < NPC_HIT_FLASH_MS && !reducedMotionPreference.matches && !readReducedFlashes(), () => {
      if (horseAdapter && input.inShafts?.(npc.id) === true) drawHorseInShafts(context, art, { x: x + hitShake, y, facing, moving, frame: animationFrame }, profile?.variant ?? 0, { cameraX, cameraY, zoom: scale }, null);
      else if (horseAdapter) drawOverworldHorse(
        context, art, x + hitShake, y, facing, moving, animationFrame,
        cameraX, cameraY, scale, false, undefined, profile?.variant ?? 0, npc.wanderDirection,
      );
      else drawAuthoredOverworldWildlife(
        context, art, presentation!, profile?.variant ?? 0, npc.wanderDirection,
        x + hitShake, y, facing, moving, animationFrame, cameraX, cameraY, scale, inWater, hitAge,
      );
      });
      if (hitAge < SPARK_MS) drawHitSparks(context, Number(npc.id % 97n), hitAge, false, x, y - HIT_HEIGHT, cameraX, cameraY, scale);
    };
    const tether = horseAdapter ? tetherFor(npc, { x, y }, facing, snapshot.placeables) : null;
    if (tether !== null) enqueueWorldDepth(x, y, { footY: tether.footY, tie: `npc:${npc.id}:tether`, draw: () => drawTether(context, tether, { cameraX, cameraY, scale }) }, tether.footY, 'south', baseY);
    enqueueWorldDepth(x, y, {
      footY: y,
      tie: `npc:${npc.id}`,
      draw: () => frameLightingModel === 'unified'
        ? drawSouthFacingReceiver(x, baseY, drawWildlifeActor)
        : drawWildlifeActor(),
    }, baseY, 'south', baseY, horseAdapter
      ? horseShadowBody(art, profile?.variant ?? 0, facing)
      : authoredWildlifeShadowBody(art, presentation!, profile?.variant ?? 0, facing, moving, npc.wanderDirection, inWater));
    }
  }
}

export const enqueueGameplayNpcs = profilePainterProducer('npcs', buildEnqueueGameplayNpcs);
