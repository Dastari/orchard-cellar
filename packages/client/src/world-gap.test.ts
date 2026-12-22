import { describe, expect, it, vi } from 'vitest';
import { recoveryAction, recoveryCard, waitWords, TERRAIN_GAP_GRACE_MS, WORLD_GAP_GRACE_MS, worldGapPresentation, RECONNECT_GRACE_MS } from './world-gap.js';

describe('what a lost connection asks of the player', () => {
  it.each([['reconnecting', 'retry'], ['offline', 'retry'], ['sign-in-required', 'sign-in'], ['content-incompatible', 'reload'], ['update-required', 'reload']] as const)('offers for %s the one thing that helps', (state, action) => {
    const act = vi.fn(), card = recoveryCard(state, null, act);
    expect(recoveryAction(state)).toBe(action);
    card.main!.run(); expect(act).toHaveBeenCalledExactlyOnceWith(action);
  });
  it('never sends a player with an old version to sign in again, and never lets them wait for nothing', () => {
    for (const state of ['update-required', 'content-incompatible'] as const) {
      const card = recoveryCard(state, waitWords({ from: 0, until: 9_000 }, 0), vi.fn());
      expect(card.main?.label).toBe('Load it'); expect(card.wait).toBeUndefined(); expect(JSON.stringify(card)).not.toMatch(/sign in/iu);
    }
  });
  it('counts down to the next try and can sign out meanwhile', () => {
    const act = vi.fn(), wait = { from: 1_000, until: 5_000 };
    expect(waitWords(wait, 2_000)).toEqual({ left: 3_000, seconds: 3, value: .25 }); expect(waitWords(wait, 5_000)).toBeNull(); expect(waitWords(null, 0)).toBeNull();
    const card = recoveryCard('reconnecting', waitWords(wait, 2_000), act);
    expect(card.wait).toEqual({ text: 'Trying again in 3 seconds', value: .25 });
    expect(recoveryCard('reconnecting', waitWords(wait, 4_500), act).wait?.text).toBe('Trying again in 1 second');
    expect(recoveryCard('offline', null, act).wait?.text).toBe('Waiting for a connection');
    card.other!.run(); expect(act).toHaveBeenCalledExactlyOnceWith('sign-out');
  });
});

describe('world gap presentation (BUG-040)', () => {
  it('shows the loading screen only before the first world frame', () => {
    expect(worldGapPresentation(null, false, false, 0, 60_000)).toEqual({ kind: 'initial-loading' });
  });

  it('keeps the last world frame while a healthy connection re-syncs, then a note without a button', () => {
    expect(worldGapPresentation(null, true, false, 1_000, 1_000)).toEqual({ kind: 'retained-world' });
    expect(worldGapPresentation(null, true, false, 1_000, 1_000 + WORLD_GAP_GRACE_MS - 1)).toEqual({ kind: 'retained-world' });
    expect(worldGapPresentation(null, true, false, 1_000, 1_000 + WORLD_GAP_GRACE_MS)).toEqual({ kind: 'resyncing' });
  });

  it('keeps error stages on the loading screen with their own message and refresh action, even mid-session', () => {
    expect(worldGapPresentation(null, true, true, 1_000, 1_000)).toEqual({ kind: 'initial-loading' });
    expect(worldGapPresentation(null, true, true, 1_000, 1_000 + WORLD_GAP_GRACE_MS * 10)).toEqual({ kind: 'initial-loading' });
  });

  it.each(['offline', 'sign-in-required', 'content-incompatible', 'update-required'] as const)(
    'shows an explicit %s state at once, with or without a world frame', (state) => {
      expect(worldGapPresentation(state, true, false, 1_000, 1_000)).toEqual({ kind: 'recovery', state });
      expect(worldGapPresentation(state, false, false, 1_000, 1_000)).toEqual({ kind: 'recovery', state });
    });

  it('BUG-062: keeps the last frame through a quick reconnect, then shows the card', () => {
    expect(worldGapPresentation('reconnecting', true, false, 1_000, 1_000)).toEqual({ kind: 'retained-world' });
    expect(worldGapPresentation('reconnecting', true, false, 1_000, 1_000 + RECONNECT_GRACE_MS - 1)).toEqual({ kind: 'retained-world' });
    expect(worldGapPresentation('reconnecting', true, false, 1_000, 1_000 + RECONNECT_GRACE_MS)).toEqual({ kind: 'recovery', state: 'reconnecting' });
    // Without a world frame, or on an error stage, there is nothing to keep: at once, as before.
    expect(worldGapPresentation('reconnecting', false, false, 1_000, 1_000)).toEqual({ kind: 'recovery', state: 'reconnecting' });
    expect(worldGapPresentation('reconnecting', true, true, 1_000, 1_000)).toEqual({ kind: 'recovery', state: 'reconnecting' });
  });

  it('shows a topside arrival waiting for terrain as a light note over the retained world (static world S4f)', () => {
    expect(worldGapPresentation(null, true, false, 1_000, 1_000, WORLD_GAP_GRACE_MS, true)).toEqual({ kind: 'retained-world' });
    expect(worldGapPresentation(null, true, false, 1_000, 1_000 + TERRAIN_GAP_GRACE_MS, WORLD_GAP_GRACE_MS, true))
      .toEqual({ kind: 'resyncing', reason: 'terrain' });
    // Never the loading screen once a world frame exists; before it, the loading screen shows the terrain stage.
    expect(worldGapPresentation(null, false, false, 1_000, 60_000, WORLD_GAP_GRACE_MS, true)).toEqual({ kind: 'initial-loading' });
    // A connection problem still wins.
    expect(worldGapPresentation('offline', true, false, 1_000, 60_000, WORLD_GAP_GRACE_MS, true)).toEqual({ kind: 'recovery', state: 'offline' });
    // Without a terrain wait nothing changes.
    expect(worldGapPresentation(null, true, false, 1_000, 1_000 + TERRAIN_GAP_GRACE_MS)).toEqual({ kind: 'retained-world' });
  });
});
