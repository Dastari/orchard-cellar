import type { CampCardModel } from '@orchard/ui/camp';
import type { RecoveryWait } from './net/connection-recovery.js';

export type ConnectionRecoveryState = 'reconnecting' | 'offline' | 'sign-in-required' | 'content-incompatible' | 'update-required';
export type ConnectionRecoveryAction = 'retry' | 'sign-in' | 'reload' | 'sign-out';

/** What a lost connection asks of the player. A refused client version is fixed by loading the new one, never by
 * signing in again (which would loop). So is live content this client cannot parse (it keeps its last good content
 * meanwhile): a retry would reconnect the same stale bundle to the same content, while a reload fetches the client that
 * ships with it. */
export function recoveryAction(state: ConnectionRecoveryState): ConnectionRecoveryAction {
  if (state === 'sign-in-required') return 'sign-in';
  return state === 'update-required' || state === 'content-incompatible' ? 'reload' : 'retry';
}

export interface RecoveryCountdown { readonly left: number; readonly seconds: number; readonly value: number }
export function waitWords(wait: RecoveryWait | null, clock: number): RecoveryCountdown | null {
  const left = wait === null ? 0 : Math.max(0, wait.until - clock);
  return wait === null || left === 0 ? null : { left, seconds: Math.ceil(left / 1000), value: 1 - left / Math.max(1, wait.until - wait.from) };
}
/** What the card of a lost connection says and offers. */
export function recoveryCard(state: ConnectionRecoveryState, wait: RecoveryCountdown | null,
  act: (action: ConnectionRecoveryAction) => void): Pick<CampCardModel, 'title' | 'notice' | 'wait' | 'main' | 'other' | 'low'> {
  const action = recoveryAction(state), run = (): void => act(action), out = { id: 'out', label: 'Sign out', run: () => act('sign-out') };
  if (action === 'reload') return {
    title: 'Update ready', main: { id: 'go', label: 'Load it', run },
    notice: { says: 'working', icon: 'load', title: 'A new version is here', text: 'The world already runs on it, so this page has to load again. Nothing is lost.' },
  };
  if (action === 'sign-in') return {
    title: 'Sign in again', low: true, main: { id: 'go', label: 'Sign in', run },
    notice: { says: 'refused', title: 'You are signed out', text: 'Your farm is safe. Sign in again to go on.' },
  };
  return {
    title: 'Connection lost', low: true, main: { id: 'go', label: 'Try now', run }, other: out,
    notice: { says: 'refused', title: state === 'offline' ? 'This device is offline' : 'No answer from the world', text: 'Your farm is safe. Check your connection, or just wait.' },
    wait: wait ? { text: `Trying again in ${wait.seconds === 1 ? '1 second' : `${wait.seconds} seconds`}`, value: wait.value }
      : { text: state === 'offline' ? 'Waiting for a connection' : 'Trying again…', value: 1 },
  };
}

/** How long a returning world may sit not-ready (tab resume, subscription re-sync)
 * behind its last frame before the lost-connection card appears. */
export const WORLD_GAP_GRACE_MS = 1500;

/** BUG-062: a reconnect of a world that was already drawn (a tab back from sleep, a dropped
 * socket) keeps the last frame this long before the lost-connection card, so a quick reconnect
 * stays quiet. Offline, sign-in and content states still show at once. */
export const RECONNECT_GRACE_MS = 3000;

/** Static world S4f: a topside arrival (travel, teleport) waiting for the terrain around
 * the player shows its note sooner than a data re-sync, over the retained world. */
export const TERRAIN_GAP_GRACE_MS = 250;

/** `terrain`: an arrival waiting for nearby chunks; `world-updating`: topside has no chunk
 * runtime serving at all (static world S6: no whole-map fallback), retried until it serves. */
export type TerrainWaitReason = 'terrain' | 'world-updating';

export type WorldGapPresentation =
  | { readonly kind: 'initial-loading' }
  | { readonly kind: 'retained-world' }
  | { readonly kind: 'resyncing'; readonly reason?: TerrainWaitReason }
  | { readonly kind: 'recovery'; readonly state: ConnectionRecoveryState };

/**
 * What to show while the world isn't ready (BUG-040). The loading screen
 * is for the first load and for error stages, which carry their own message and
 * refresh action. Once a world frame exists, a connection-level recovery state
 * still shows its card at once; a plain data re-sync on a healthy connection
 * keeps the last frame and, after the grace period, a neutral note without a button
 * (a retry would drop the healthy connection).
 */
export function worldGapPresentation(
  state: ConnectionRecoveryState | null,
  hasWorldFrame: boolean,
  stageError: boolean,
  gapStartedAt: number,
  now: number,
  graceMs = WORLD_GAP_GRACE_MS,
  terrainWait: boolean | TerrainWaitReason = false,
): WorldGapPresentation {
  if (state === 'reconnecting' && hasWorldFrame && !stageError && now - gapStartedAt < RECONNECT_GRACE_MS) return { kind: 'retained-world' };
  if (state !== null) return { kind: 'recovery', state };
  if (!hasWorldFrame || stageError) return { kind: 'initial-loading' };
  if (terrainWait !== false) {
    const reason: TerrainWaitReason = terrainWait === true ? 'terrain' : terrainWait;
    return now - gapStartedAt < Math.min(graceMs, TERRAIN_GAP_GRACE_MS) ? { kind: 'retained-world' } : { kind: 'resyncing', reason };
  }
  return now - gapStartedAt < graceMs ? { kind: 'retained-world' } : { kind: 'resyncing' };
}
