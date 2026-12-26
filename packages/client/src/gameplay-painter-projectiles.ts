import { profilePainterProducer } from './painter-producer-profile.js';
import { BOW_MAX_PROJECTILE_FLIGHT_TICKS, bowProjectileArcPresentation } from '@orchard/sim/ranged';
import { FIXED_UNITS_PER_PIXEL } from '@orchard/sim/state';
import { drawOverworldArrow, drawOverworldStone } from '@orchard/engine/overworld-art';
import { drawFlyingDart, isFlyingDart } from '@orchard/engine/flying-dart';
import { drawThrownKnife } from '@orchard/engine/thrown-knife';
import { runtimeItemHasTag } from '@orchard/sim/content/runtime';
import { worldPointVisible } from '@orchard/engine/camera';
import type { GameplayPainterInputs } from './gameplay-painter-inputs.js';
import { levelOf } from './painter-level.js';

type Inputs = Pick<GameplayPainterInputs,
  'visible' | 'enqueueWorldDepth' | 'context' | 'art' | 'cameraX' |
  'cameraY' | 'scale' | 'debugEntitiesHidden' | 'snapshot' | 'darts' | 'projectileDisplay' |
  'projectileFlightTicks' | 'projectileHitProgress' | 'renderTickClock' |
  'localProjectiles' | 'localProjectileNowMs' | 'onLocalProjectileHit' | 'projectileCollision' | 'upper'
>;

/** Mechanically extracted painter producer; command order and draw bodies are unchanged. */
function buildEnqueueGameplayProjectiles(input: Inputs): void {
  const {
    visible, context, art, cameraX,
    cameraY, scale, debugEntitiesHidden, snapshot, projectileDisplay,
    projectileFlightTicks, projectileHitProgress, renderTickClock,
    localProjectiles, localProjectileNowMs, onLocalProjectileHit, projectileCollision,
  } = input;
  const registry = snapshot.content?.registry;
  const isArrow = (kind: string): boolean =>
    registry === undefined ? kind === 'arrow' : runtimeItemHasTag(registry, kind, 'ammo.arrow');
  const isKnife = (kind: string): boolean => registry !== undefined && runtimeItemHasTag(registry, kind, 'ammo.knife');
  const isEmissiveArrow = (kind: string): boolean =>
    registry?.items.get(`item:${kind}`)?.light !== undefined;
  const enqueueProjectileVisual = (
    tie: string,
    ammunition: string,
    physicalXFixed: number,
    physicalYFixed: number,
    velocityX: number,
    velocityY: number,
    mounted: boolean,
    progress: number,
    flightTicks: number,
    hit: boolean,
    foregroundDepthY?: number,
    high?: boolean,
  ): void => {
    const physicalX = physicalXFixed / FIXED_UNITS_PER_PIXEL;
    const physicalY = physicalYFixed / FIXED_UNITS_PER_PIXEL;
    if (!worldPointVisible(physicalX, physicalY, visible)) return;
    const arc = bowProjectileArcPresentation(
      { x: physicalXFixed, y: physicalYFixed },
      { x: velocityX, y: velocityY },
      mounted,
      progress,
      flightTicks,
    );
    const renderX = arc.point.x / FIXED_UNITS_PER_PIXEL;
    const renderY = arc.point.y / FIXED_UNITS_PER_PIXEL;
    const emissive = isEmissiveArrow(ammunition);
    levelOf(input, high).enqueueWorldDepth(physicalX, physicalY, {
      footY: foregroundDepthY ?? physicalY,
      tie,
      draw: () => isFlyingDart(ammunition)
        ? drawFlyingDart(context, { kind: ammunition, x: physicalX, y: physicalY, velocityX, velocityY, progress }, cameraX, cameraY, scale)
        : isKnife(ammunition)
        ? drawThrownKnife(context, { x: renderX, y: renderY, velocityX: arc.velocity.x, velocityY: arc.velocity.y, progress, stuck: hit }, cameraX, cameraY, scale)
        : !isArrow(ammunition) ? drawOverworldStone(context, renderX, renderY, cameraX, cameraY, scale) : drawOverworldArrow(
        context,
        art,
        renderX,
        renderY,
        arc.velocity.x,
        arc.velocity.y,
        cameraX,
        cameraY,
        scale,
        hit,
        emissive,
      ),
      // Too small for a front and a back: just south of a lamp it must not turn black.
    }, undefined, 'omni');
  };
  if (!debugEntitiesHidden) {
    for (const dart of input.darts ?? []) {
      const flightTicks = Number(dart.landsTick - dart.thrownTick);
      const elapsed = renderTickClock.renderTick - Number(dart.thrownTick);
      if (elapsed < 0 || elapsed > flightTicks || flightTicks <= 0) continue;
      const vx = (dart.x - dart.fromX) / flightTicks, vy = (dart.y - dart.fromY) / flightTicks;
      enqueueProjectileVisual(`dart:${dart.id}`, dart.item, dart.fromX + vx * elapsed, dart.fromY + vy * elapsed,
        vx, vy, false, elapsed / flightTicks, flightTicks, false, undefined, dart.deck);
    }
    // Advance local flights first so any newly deleted or bound server rows are
    // reconciled before drawing remote/unmanaged projectiles.
    const localVisuals = localProjectiles.sampleAll(
      localProjectileNowMs ?? performance.now(),
      snapshot.projectiles,
      projectileCollision,
      onLocalProjectileHit,
    );
    let riders: Set<string> | undefined;
    const ownerMounted = (ownerHex: string): boolean => {
      if (riders === undefined) {
        riders = new Set();
        for (const npc of snapshot.npcs) {
          if (npc.rider !== undefined) riders.add(npc.rider.toHexString());
        }
      }
      return riders.has(ownerHex);
    };
    for (const projectile of snapshot.projectiles) {
      if (localProjectiles.managesServerProjectile(projectile.id)) continue;
      const display = projectileDisplay.get(projectile.id);
      const physicalXFixed = display?.x ?? projectile.x;
      const physicalYFixed = display?.y ?? projectile.y;
      if (!worldPointVisible(
        physicalXFixed / FIXED_UNITS_PER_PIXEL,
        physicalYFixed / FIXED_UNITS_PER_PIXEL,
        visible,
      )) continue;
      const ownerHex = projectile.owner.toHexString();
      const state = display?.state ?? projectile.state;
      const velocity = {
        x: display?.velocityX ?? projectile.velocityX,
        y: display?.velocityY ?? projectile.velocityY,
      };
      const flightTicks = projectileFlightTicks.get(projectile.id)
        ?? BOW_MAX_PROJECTILE_FLIGHT_TICKS;
      const progress = state === 'hit'
        ? projectileHitProgress.get(projectile.id) ?? 1
        : Math.max(0, Math.min(
            1,
            (renderTickClock.renderTick - Number(projectile.spawnedTick)) / flightTicks,
          ));
      const embeddedTarget = state === 'hit' && projectile.hitKind === 'combat_target'
        ? snapshot.combatTargets.get(BigInt(projectile.hitId))
        : undefined;
      // A target hit changes painter depth only. Preserve the projectile's exact
      // reconciled collision point; never snap embedded art to the target anchor.
      const embeddedTargetDepthY = embeddedTarget === undefined
        ? undefined
        : embeddedTarget.y / FIXED_UNITS_PER_PIXEL + 1;
      enqueueProjectileVisual(
        `projectile:${projectile.id}`,
        projectile.ammunitionItemKind,
        physicalXFixed,
        physicalYFixed,
        velocity.x,
        velocity.y,
        ownerMounted(ownerHex),
        progress,
        flightTicks,
        state === 'hit',
        embeddedTargetDepthY,
        projectile.deck,
      );
    }
    for (const visual of localVisuals) {
      const embeddedTarget = visual.hit && visual.hitKind === 'combat_target'
        ? snapshot.combatTargets.get(BigInt(visual.hitId))
        : undefined;
      const embeddedTargetDepthY = embeddedTarget === undefined
        ? undefined
        : embeddedTarget.y / FIXED_UNITS_PER_PIXEL + 1;
      enqueueProjectileVisual(
        visual.tie,
        visual.ammunitionItemKind,
        visual.x,
        visual.y,
        visual.velocityX,
        visual.velocityY,
        visual.mounted,
        visual.progress,
        visual.flightTicks,
        visual.hit,
        embeddedTargetDepthY,
        visual.deck,
      );
    }
  }
}

export const enqueueGameplayProjectiles = profilePainterProducer('projectiles', buildEnqueueGameplayProjectiles);
