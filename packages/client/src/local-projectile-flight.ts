import type { CollisionMap, Vec2Fixed } from '@orchard/sim';
import { AUTHORITY_TICK_MS } from '@orchard/sim/net-timing';
import { collisionOnLevel, fliesUp } from '@orchard/sim/deck';
import { BOW_MAX_PROJECTILE_FLIGHT_TICKS, firstProjectileBlock } from '@orchard/sim/ranged';

/** How long an unconfirmed local shot waits calmly at its landing point for a
 * delayed server row before ending on its own (e.g. dropped network packet). */
const UNCONFIRMED_GRACE_MS = 1_000;
/** Gentle pacing bounds while confirmed in flight so a predicted arrow ahead
 * of the server never stops or reverses, yet lets the server catch up softly. */
const MIN_PACE_RATE = 0.72;
const MAX_PACE_RATE = 1.35;
const CONFIRMED_HIT_APPROACH_RATE = 1.1;
/** Time constant for blending out perpendicular/origin discrepancies. */
const OFFSET_BLEND_TAU_MS = 90;
/** Minimum velocity alignment (cosine) to pair a server projectile with a local prediction. */
const MIN_MATCH_DIRECTION_DOT = 0.9;

export interface LocalProjectileStart {
  /** One for each time a string is let go: the arrows of a fan share it. */
  readonly token: number;
  /** Which arrow of a fan; 0 is the middle one. */
  readonly part?: number;
  readonly ammunitionItemKind: string;
  readonly origin: Vec2Fixed;
  readonly velocity: Vec2Fixed;
  readonly lifetimeTicks: number;
  readonly startedAtMs: number;
  readonly mounted: boolean;
  readonly ownerProjectileIdsAtRelease: ReadonlySet<bigint>;
  readonly releasedAtAuthorityTick: bigint;
  /** Shot from a deck. */
  readonly deck?: boolean;
}

export interface ServerProjectileRowLike {
  readonly id: bigint;
  readonly owner: { toHexString(): string };
  readonly x: number;
  readonly y: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly spawnedTick: bigint;
  readonly expiresTick: bigint;
  readonly state: string;
  readonly hitKind: string;
  readonly hitId: string;
  readonly spaceId: number;
  readonly ammunitionItemKind: string;
  readonly deck?: boolean;
}

export interface LocalProjectileHitEvent {
  readonly projectileId: bigint;
  readonly x: number;
  readonly y: number;
  readonly hitKind: string;
  readonly hitId: string;
  readonly spaceId: number;
}

export interface LocalProjectileVisual {
  readonly tie: string;
  readonly projectileId: bigint | null;
  readonly ammunitionItemKind: string;
  readonly x: number;
  readonly y: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly mounted: boolean;
  readonly progress: number;
  readonly flightTicks: number;
  readonly hit: boolean;
  readonly hitKind: string;
  readonly hitId: string;
  /** It flies at the height of a deck. */
  readonly deck: boolean;
}

interface ServerHitInfo {
  readonly projectileId: bigint;
  readonly x: number;
  readonly y: number;
  readonly hitKind: string;
  readonly hitId: string;
  readonly spaceId: number;
  readonly progressTicks: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly startProgressTicks: number;
}

interface LocalFlight {
  readonly token: number;
  readonly tie: string;
  projectileId: bigint | null;
  ammunitionItemKind: string;
  readonly mounted: boolean;
  readonly ownerProjectileIdsAtRelease: ReadonlySet<bigint>;
  readonly releasedAtAuthorityTick: bigint;
  readonly startedAtMs: number;

  originX: number;
  originY: number;
  velocityX: number;
  velocityY: number;
  speedSq: number;
  dirX: number;
  dirY: number;
  flightTicks: number;

  progressTicks: number;
  lastSampledMs: number;
  offsetX: number;
  offsetY: number;
  drawnX: number;
  drawnY: number;
  visualState: 'flying' | 'landed' | 'hit';
  localTerrainStopped: boolean;

  serverProgressTicks: number;
  serverObservedAtMs: number;
  serverLatestX: number;
  serverLatestY: number;
  serverHit: ServerHitInfo | null;
  hitSoundEmitted: boolean;
  deck: boolean;
}

function directionOf(vx: number, vy: number): { dirX: number; dirY: number; speedSq: number } {
  const speedSq = vx * vx + vy * vy;
  if (speedSq <= 1e-9) return { dirX: 1, dirY: 0, speedSq: 0 };
  const speed = Math.sqrt(speedSq);
  return { dirX: vx / speed, dirY: vy / speed, speedSq };
}

function projectOntoRay(
  px: number,
  py: number,
  originX: number,
  originY: number,
  vx: number,
  vy: number,
  speedSq: number,
): number {
  if (speedSq <= 1e-9) return 0;
  return ((px - originX) * vx + (py - originY) * vy) / speedSq;
}

/**
 * Owns visual presentation for the local player's own shots (bow, mounted bow,
 * sling, and rapid volleys) from release through smooth blending with server
 * authority, impact arrival, and embedded retention.
 *
 * Remote players' projectiles continue to use ProjectileSnapshotBuffer on the
 * delayed RenderTickClock unchanged.
 */
export class LocalProjectileTracker {
  private readonly flights: LocalFlight[] = [];
  private readonly byServerId = new Map<bigint, LocalFlight>();
  private readonly seenServerIds = new Set<bigint>();
  private nextSyntheticToken = -1;

  get activeCount(): number {
    return this.flights.length;
  }

  clear(): void {
    this.flights.length = 0;
    this.byServerId.clear();
    this.seenServerIds.clear();
  }

  managesServerProjectile(id: bigint): boolean {
    return this.byServerId.has(id);
  }

  /** Begin immediate client-side flight on release. Supports multiple shots in flight at once. */
  start(shot: LocalProjectileStart): void {
    const { dirX, dirY, speedSq } = directionOf(shot.velocity.x, shot.velocity.y);
    const flightTicks = Math.max(1, shot.lifetimeTicks);
    this.flights.push({
      token: shot.token,
      tie: `projectile:local:${shot.token}${shot.part ? `:${shot.part}` : ''}`,
      projectileId: null,
      ammunitionItemKind: shot.ammunitionItemKind,
      mounted: shot.mounted,
      ownerProjectileIdsAtRelease: shot.ownerProjectileIdsAtRelease,
      releasedAtAuthorityTick: shot.releasedAtAuthorityTick,
      startedAtMs: shot.startedAtMs,
      originX: shot.origin.x,
      originY: shot.origin.y,
      velocityX: shot.velocity.x,
      velocityY: shot.velocity.y,
      speedSq,
      dirX,
      dirY,
      flightTicks,
      progressTicks: 0,
      lastSampledMs: shot.startedAtMs,
      offsetX: 0,
      offsetY: 0,
      drawnX: shot.origin.x,
      drawnY: shot.origin.y,
      visualState: 'flying',
      localTerrainStopped: false,
      serverProgressTicks: 0,
      serverObservedAtMs: shot.startedAtMs,
      serverLatestX: shot.origin.x,
      serverLatestY: shot.origin.y,
      serverHit: null,
      hitSoundEmitted: false,
      deck: shot.deck === true,
    });
  }

  /** End an unconfirmed local shot calmly when the world refuses the fire request. */
  reject(token: number): void {
    for (let index = this.flights.length - 1; index >= 0; index -= 1) {
      if (this.flights[index]!.token === token && this.flights[index]!.projectileId === null) this.flights.splice(index, 1);
    }
  }

  /** Ingest an authoritative server commit for a projectile owned by the local player. */
  observeServerRow(
    row: ServerProjectileRowLike,
    authorityTick: bigint,
    nowMs: number,
    mounted: boolean,
  ): void {
    const existing = this.byServerId.get(row.id);
    if (existing !== undefined) {
      this.updateBoundFlight(existing, row, nowMs);
      return;
    }

    const firstSight = !this.seenServerIds.has(row.id);
    this.seenServerIds.add(row.id);

    const candidate = this.findMatchingUnboundFlight(row);
    if (candidate !== null) {
      this.bindFlight(candidate, row, authorityTick, nowMs);
      return;
    }

    // An unpredicted freshly-spawned local flying projectile (e.g. multishot
    // side volley or piercing continuation) also flies smoothly right away.
    // Already-embedded rows hydrated on login/chunk load stay on the standard path.
    if (firstSight && row.state === 'flying') {
      const token = this.nextSyntheticToken;
      this.nextSyntheticToken -= 1;
      const flightTicks = Math.max(1, Number(row.expiresTick - row.spawnedTick) - 1);
      const { dirX, dirY, speedSq } = directionOf(row.velocityX, row.velocityY);
      const flight: LocalFlight = {
        token,
        tie: `projectile:${row.id}`,
        projectileId: row.id,
        ammunitionItemKind: row.ammunitionItemKind === '' ? 'arrow' : row.ammunitionItemKind,
        mounted,
        ownerProjectileIdsAtRelease: new Set(),
        releasedAtAuthorityTick: row.spawnedTick,
        startedAtMs: nowMs,
        originX: row.x,
        originY: row.y,
        velocityX: row.velocityX,
        velocityY: row.velocityY,
        speedSq,
        dirX,
        dirY,
        flightTicks,
        progressTicks: 0,
        lastSampledMs: nowMs,
        offsetX: 0,
        offsetY: 0,
        drawnX: row.x,
        drawnY: row.y,
        visualState: 'flying',
        localTerrainStopped: false,
        serverProgressTicks: 0,
        serverObservedAtMs: nowMs,
        serverLatestX: row.x,
        serverLatestY: row.y,
        serverHit: null,
        hitSoundEmitted: false,
        deck: row.deck === true,
      };
      this.flights.push(flight);
      this.byServerId.set(row.id, flight);
    }
  }

  deleteServerProjectile(id: bigint): void {
    this.seenServerIds.delete(id);
    const bound = this.byServerId.get(id);
    if (bound === undefined) return;
    this.byServerId.delete(id);
    const index = this.flights.indexOf(bound);
    if (index >= 0) this.flights.splice(index, 1);
  }

  /**
   * Advance all active local flights to `nowMs`, emit hit events for any shots
   * whose drawn arrow just reached its authoritative hit point, and return the
   * exact list of local projectile visuals to render on this frame.
   */
  sampleAll(
    nowMs: number,
    liveServerProjectiles: Iterable<ServerProjectileRowLike>,
    collision: CollisionMap,
    onHit?: (event: LocalProjectileHitEvent) => void,
  ): LocalProjectileVisual[] {
    // Reconcile deletions if a server projectile vanished between delete callbacks.
    if (this.byServerId.size > 0) {
      const liveIds = new Set<bigint>();
      for (const row of liveServerProjectiles) liveIds.add(row.id);
      for (const id of [...this.byServerId.keys()]) {
        if (!liveIds.has(id)) this.deleteServerProjectile(id);
      }
    }

    const visuals: LocalProjectileVisual[] = [];
    for (let i = this.flights.length - 1; i >= 0; i -= 1) {
      const flight = this.flights[i]!;
      this.advanceFlight(flight, nowMs, collision, onHit);
      if (
        flight.projectileId === null
        && nowMs - flight.startedAtMs > flight.flightTicks * AUTHORITY_TICK_MS + UNCONFIRMED_GRACE_MS
      ) {
        this.flights.splice(i, 1);
        continue;
      }
      const progress = Math.max(0, Math.min(1, flight.progressTicks / flight.flightTicks));
      visuals.push({
        tie: flight.tie,
        projectileId: flight.projectileId,
        ammunitionItemKind: flight.ammunitionItemKind,
        x: flight.drawnX,
        y: flight.drawnY,
        velocityX: flight.velocityX,
        velocityY: flight.velocityY,
        mounted: flight.mounted,
        progress,
        flightTicks: flight.flightTicks,
        hit: flight.visualState === 'hit',
        hitKind: flight.serverHit?.hitKind ?? '',
        hitId: flight.serverHit?.hitId ?? '',
        deck: flight.deck,
      });
    }
    visuals.reverse();
    return visuals;
  }

  private findMatchingUnboundFlight(row: ServerProjectileRowLike): LocalFlight | null {
    const { dirX, dirY } = directionOf(row.velocityX, row.velocityY);
    let best: LocalFlight | null = null;
    let bestDot = -Infinity;
    for (const flight of this.flights) {
      if (flight.projectileId !== null) continue;
      if (flight.ownerProjectileIdsAtRelease.has(row.id)) continue;
      if (row.spawnedTick < flight.releasedAtAuthorityTick) continue;
      if (row.ammunitionItemKind !== '' && row.ammunitionItemKind !== flight.ammunitionItemKind) continue;
      const dot = flight.dirX * dirX + flight.dirY * dirY;
      if (dot < MIN_MATCH_DIRECTION_DOT) continue;
      if (
        best === null
        || dot > bestDot + 0.01
        || (Math.abs(dot - bestDot) <= 0.01 && flight.startedAtMs < best.startedAtMs)
        // The arrows of one fan lie close together: each row finds the one that flies its way.
        || (flight.startedAtMs === best.startedAtMs && dot > bestDot)
      ) {
        best = flight;
        bestDot = dot;
      }
    }
    return best;
  }

  private bindFlight(
    flight: LocalFlight,
    row: ServerProjectileRowLike,
    authorityTick: bigint,
    nowMs: number,
  ): void {
    // Advance predicted position to `nowMs` before switching to the server ray
    // so there is zero positional discontinuity at the moment of binding.
    this.advancePredictedPosition(flight, nowMs);

    flight.projectileId = row.id;
    flight.deck ||= row.deck === true;
    this.byServerId.set(row.id, flight);
    if (row.ammunitionItemKind !== '') flight.ammunitionItemKind = row.ammunitionItemKind;

    const { dirX, dirY, speedSq } = directionOf(row.velocityX, row.velocityY);
    const serverFlightTicks = row.state === 'flying'
      ? Math.max(1, Number(row.expiresTick - row.spawnedTick) - 1)
      : flight.flightTicks || BOW_MAX_PROJECTILE_FLIGHT_TICKS;

    let serverOriginX = flight.originX;
    let serverOriginY = flight.originY;
    let serverSteps = 0;

    if (row.state === 'flying') {
      const maxSteps = Math.max(0, Number(authorityTick - row.spawnedTick));
      const rawSteps = projectOntoRay(
        row.x, row.y, flight.originX, flight.originY, row.velocityX, row.velocityY, speedSq,
      );
      serverSteps = Math.max(0, Math.min(maxSteps, Math.round(rawSteps)));
      serverOriginX = row.x - serverSteps * row.velocityX;
      serverOriginY = row.y - serverSteps * row.velocityY;
    }

    flight.originX = serverOriginX;
    flight.originY = serverOriginY;
    flight.velocityX = row.velocityX;
    flight.velocityY = row.velocityY;
    flight.speedSq = speedSq;
    flight.dirX = dirX;
    flight.dirY = dirY;
    flight.flightTicks = serverFlightTicks;
    flight.serverProgressTicks = serverSteps;
    flight.serverObservedAtMs = nowMs;
    flight.serverLatestX = row.x;
    flight.serverLatestY = row.y;

    const projOnServer = projectOntoRay(
      flight.drawnX, flight.drawnY, serverOriginX, serverOriginY, row.velocityX, row.velocityY, speedSq,
    );

    if (row.state === 'hit') {
      const hitProgressTicks = Math.max(
        0,
        Math.min(
          serverFlightTicks,
          projectOntoRay(row.x, row.y, serverOriginX, serverOriginY, row.velocityX, row.velocityY, speedSq),
        ),
      );
      const clampedStart = Math.max(0, Math.min(hitProgressTicks, projOnServer));
      flight.progressTicks = clampedStart;
      flight.offsetX = flight.drawnX - (serverOriginX + clampedStart * row.velocityX);
      flight.offsetY = flight.drawnY - (serverOriginY + clampedStart * row.velocityY);
      flight.serverHit = {
        projectileId: row.id,
        x: row.x,
        y: row.y,
        hitKind: row.hitKind,
        hitId: row.hitId,
        spaceId: row.spaceId,
        progressTicks: hitProgressTicks,
        offsetX: row.x - (serverOriginX + hitProgressTicks * row.velocityX),
        offsetY: row.y - (serverOriginY + hitProgressTicks * row.velocityY),
        startProgressTicks: clampedStart,
      };
      if (projOnServer >= hitProgressTicks - 1e-4) {
        // Already at or past the hit point: settle calmly without jumping backwards.
        flight.progressTicks = hitProgressTicks;
        flight.visualState = 'hit';
        if (projOnServer <= hitProgressTicks + 0.05) {
          flight.drawnX = row.x;
          flight.drawnY = row.y;
          flight.offsetX = 0;
          flight.offsetY = 0;
        }
      } else {
        flight.visualState = 'flying';
        flight.localTerrainStopped = false;
      }
      return;
    }

    const clampedStart = Math.max(0, Math.min(serverFlightTicks, projOnServer));
    flight.progressTicks = clampedStart;
    flight.offsetX = flight.drawnX - (serverOriginX + clampedStart * row.velocityX);
    flight.offsetY = flight.drawnY - (serverOriginY + clampedStart * row.velocityY);

    if (clampedStart >= serverFlightTicks - 1e-4) {
      flight.progressTicks = serverFlightTicks;
      flight.visualState = 'landed';
    } else if (flight.localTerrainStopped) {
      // Server confirmed the projectile is still flying; resume smoothly.
      flight.visualState = 'flying';
      flight.localTerrainStopped = false;
    }
  }

  private updateBoundFlight(
    flight: LocalFlight,
    row: ServerProjectileRowLike,
    nowMs: number,
  ): void {
    flight.serverLatestX = row.x;
    flight.serverLatestY = row.y;
    flight.serverObservedAtMs = nowMs;

    if (row.state === 'flying') {
      const steps = projectOntoRay(
        row.x, row.y, flight.originX, flight.originY, flight.velocityX, flight.velocityY, flight.speedSq,
      );
      if (steps > flight.serverProgressTicks) flight.serverProgressTicks = steps;
      return;
    }

    if (row.state === 'hit' && flight.serverHit === null) {
      const hitProgressTicks = Math.max(
        0,
        Math.min(
          flight.flightTicks,
          projectOntoRay(
            row.x, row.y, flight.originX, flight.originY, flight.velocityX, flight.velocityY, flight.speedSq,
          ),
        ),
      );
      const currentProj = projectOntoRay(
        flight.drawnX, flight.drawnY, flight.originX, flight.originY, flight.velocityX, flight.velocityY, flight.speedSq,
      );
      flight.serverHit = {
        projectileId: row.id,
        x: row.x,
        y: row.y,
        hitKind: row.hitKind,
        hitId: row.hitId,
        spaceId: row.spaceId,
        progressTicks: hitProgressTicks,
        offsetX: row.x - (flight.originX + hitProgressTicks * flight.velocityX),
        offsetY: row.y - (flight.originY + hitProgressTicks * flight.velocityY),
        startProgressTicks: Math.min(flight.progressTicks, hitProgressTicks),
      };

      if (currentProj >= hitProgressTicks - 1e-4) {
        // Already at or past where the server hit: settle calmly, never jump backwards.
        flight.progressTicks = Math.max(flight.progressTicks, hitProgressTicks);
        flight.visualState = 'hit';
        if (currentProj <= hitProgressTicks + 0.05) {
          flight.drawnX = row.x;
          flight.drawnY = row.y;
          flight.offsetX = 0;
          flight.offsetY = 0;
        }
      } else if (flight.visualState !== 'flying') {
        // Predicted terrain hit stopped slightly before the server hit; continue smoothly to it.
        flight.visualState = 'flying';
        flight.localTerrainStopped = false;
      }
    }
  }

  private advancePredictedPosition(flight: LocalFlight, nowMs: number): void {
    const dtMs = Math.max(0, nowMs - flight.lastSampledMs);
    flight.lastSampledMs = nowMs;
    if (flight.visualState !== 'flying' || dtMs === 0) return;
    const nextProgress = Math.min(flight.flightTicks, flight.progressTicks + dtMs / AUTHORITY_TICK_MS);
    flight.progressTicks = nextProgress;
    flight.drawnX = flight.originX + nextProgress * flight.velocityX + flight.offsetX;
    flight.drawnY = flight.originY + nextProgress * flight.velocityY + flight.offsetY;
    if (nextProgress >= flight.flightTicks - 1e-6) {
      flight.progressTicks = flight.flightTicks;
      flight.visualState = 'landed';
    }
  }

  private advanceFlight(
    flight: LocalFlight,
    nowMs: number,
    collision: CollisionMap,
    onHit?: (event: LocalProjectileHitEvent) => void,
  ): void {
    const dtMs = Math.max(0, nowMs - flight.lastSampledMs);
    flight.lastSampledMs = nowMs;

    if (flight.visualState !== 'flying') {
      if (flight.visualState === 'hit' && flight.serverHit !== null && !flight.hitSoundEmitted) {
        flight.hitSoundEmitted = true;
        onHit?.({
          projectileId: flight.serverHit.projectileId,
          x: flight.serverHit.x,
          y: flight.serverHit.y,
          hitKind: flight.serverHit.hitKind,
          hitId: flight.serverHit.hitId,
          spaceId: flight.serverHit.spaceId,
        });
      }
      return;
    }

    let rate = 1;
    if (flight.projectileId !== null) {
      if (flight.serverHit !== null) {
        rate = CONFIRMED_HIT_APPROACH_RATE;
      } else {
        const estServerProgress = flight.serverProgressTicks
          + Math.max(0, nowMs - flight.serverObservedAtMs) / AUTHORITY_TICK_MS;
        const leadTicks = flight.progressTicks - estServerProgress;
        rate = leadTicks > 0
          ? Math.max(MIN_PACE_RATE, 1 - leadTicks * 0.12)
          : Math.min(MAX_PACE_RATE, 1 - leadTicks * 0.18);
      }
    }

    let endTicks = flight.serverHit !== null ? flight.serverHit.progressTicks : flight.flightTicks;
    let terrainBlocked = false;
    let terrainHitPoint: Vec2Fixed | null = null;

    // As the world reckons it: over a deck, or below it.
    flight.deck = fliesUp({ x: flight.drawnX, y: flight.drawnY }, flight.deck, collision);
    if (flight.serverHit === null) {
      // Check local terrain obstacles ahead of the server's latest confirmed point
      // so the drawn arrow stops cleanly at walls instead of piercing through them.
      const checkStartTicks = flight.projectileId === null ? 0 : Math.max(0, flight.serverProgressTicks);
      if (checkStartTicks < endTicks) {
        const checkFrom = {
          x: flight.originX + checkStartTicks * flight.velocityX,
          y: flight.originY + checkStartTicks * flight.velocityY,
        };
        const checkTo = {
          x: flight.originX + endTicks * flight.velocityX,
          y: flight.originY + endTicks * flight.velocityY,
        };
        const block = firstProjectileBlock(checkFrom, checkTo, collisionOnLevel(collision, flight.deck));
        if (block !== null) {
          const blockTicks = checkStartTicks + block.fraction * (endTicks - checkStartTicks);
          if (blockTicks >= flight.progressTicks - 1e-4) {
            endTicks = Math.max(flight.progressTicks, blockTicks);
            terrainBlocked = true;
            terrainHitPoint = { x: block.x, y: block.y };
          }
        }
      }
    }

    const dtTicks = (dtMs / AUTHORITY_TICK_MS) * rate;
    const nextProgress = Math.min(endTicks, flight.progressTicks + dtTicks);
    flight.progressTicks = nextProgress;

    if (dtMs > 0 && (flight.offsetX !== 0 || flight.offsetY !== 0)) {
      const decay = Math.exp(-dtMs / OFFSET_BLEND_TAU_MS);
      flight.offsetX *= decay;
      flight.offsetY *= decay;
      if (Math.abs(flight.offsetX) < 1e-3) flight.offsetX = 0;
      if (Math.abs(flight.offsetY) < 1e-3) flight.offsetY = 0;
    }

    let nextX = flight.originX + nextProgress * flight.velocityX + flight.offsetX;
    let nextY = flight.originY + nextProgress * flight.velocityY + flight.offsetY;

    if (flight.serverHit !== null) {
      const span = flight.serverHit.progressTicks - flight.serverHit.startProgressTicks;
      const u = span > 1e-6
        ? Math.max(0, Math.min(1, (nextProgress - flight.serverHit.startProgressTicks) / span))
        : 1;
      nextX += flight.serverHit.offsetX * u;
      nextY += flight.serverHit.offsetY * u;
    }

    if (nextProgress >= endTicks - 1e-6) {
      flight.progressTicks = endTicks;
      flight.offsetX = 0;
      flight.offsetY = 0;
      if (flight.serverHit !== null) {
        flight.drawnX = flight.serverHit.x;
        flight.drawnY = flight.serverHit.y;
        flight.visualState = 'hit';
        if (!flight.hitSoundEmitted) {
          flight.hitSoundEmitted = true;
          onHit?.({
            projectileId: flight.serverHit.projectileId,
            x: flight.serverHit.x,
            y: flight.serverHit.y,
            hitKind: flight.serverHit.hitKind,
            hitId: flight.serverHit.hitId,
            spaceId: flight.serverHit.spaceId,
          });
        }
      } else if (terrainBlocked && terrainHitPoint !== null) {
        flight.drawnX = terrainHitPoint.x;
        flight.drawnY = terrainHitPoint.y;
        flight.visualState = 'hit';
        flight.localTerrainStopped = true;
      } else {
        flight.drawnX = flight.originX + endTicks * flight.velocityX;
        flight.drawnY = flight.originY + endTicks * flight.velocityY;
        flight.visualState = 'landed';
      }
      return;
    }

    flight.drawnX = nextX;
    flight.drawnY = nextY;
  }
}
