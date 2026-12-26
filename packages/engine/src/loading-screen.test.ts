import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { worldLoadingStage } from './loading-screen.js';

const camp = vi.hoisted(() => {
  const stage = { bound: false, prepared: [] as unknown[], screens: 0, make: null as ((back: object) => object) | null,
    show(make: (back: object) => object) { stage.make = make; stage.refresh(); }, refresh() { if (stage.make) { stage.make({}); stage.screens += 1; } },
    async prepare(...args: unknown[]) { stage.prepared.push(args[2]); }, bind: vi.fn(() => { stage.bound = true; }), unbind: vi.fn(() => { stage.bound = false; }) };
  return { stage, arrivalScreen: vi.fn((_back: object, model: object) => ({ name: 'arrival', model })), loadingScreen: vi.fn((_back: object, model: object, deeds: object) => ({ name: 'loading', model, deeds })), cardScreen: vi.fn((_back: object, model: object) => ({ name: 'card', model })) };
});
vi.mock('@orchard/ui/camp', () => ({ CampStage: class { constructor() { return camp.stage; } }, arrivalScreen: camp.arrivalScreen, loadingScreen: camp.loadingScreen, cardScreen: camp.cardScreen }));

describe('world loading presentation', () => {
  it('advances through connection, world, player, and profile readiness', () => {
    const base = { connected: false, error: null, identityReady: false, worldReady: false, playerReady: false, profileReady: false };
    expect(worldLoadingStage(base)).toMatchObject({ progress: 58 });
    expect(worldLoadingStage({ ...base, connected: true })).toMatchObject({ progress: 68 });
    expect(worldLoadingStage({ ...base, connected: true, identityReady: true })).toMatchObject({ progress: 78 });
    expect(worldLoadingStage({ ...base, connected: true, identityReady: true, worldReady: true })).toMatchObject({ progress: 88 });
    expect(worldLoadingStage({ ...base, connected: true, identityReady: true, worldReady: true, playerReady: true })).toMatchObject({ progress: 95 });
    expect(worldLoadingStage({ connected: true, error: null, identityReady: true, worldReady: true, playerReady: true, profileReady: true }))
      .toMatchObject({ progress: 100, ready: true });
  });

  it('presents connection failure as a terminal themed state', () => {
    expect(worldLoadingStage({ connected: false, error: 'offline', identityReady: false, worldReady: false, playerReady: false, profileReady: false }))
      .toMatchObject({ progress: 100, error: true });
  });

  it('waits for the terrain around the player only when told to (static world S4f)', () => {
    const ready = { connected: true, error: null, identityReady: true, worldReady: true, playerReady: true, profileReady: true };
    // Modes off and shadow pass nothing: every stage is exactly as before.
    expect(worldLoadingStage(ready)).toEqual(worldLoadingStage({ ...ready, terrainReady: true }));
    expect(worldLoadingStage({ ...ready, profileReady: false })).toEqual(worldLoadingStage({ ...ready, profileReady: false, terrainReady: true }));
    const terrain = worldLoadingStage({ ...ready, terrainReady: false });
    expect(terrain).toMatchObject({ title: 'Mapping the shore', progress: 92 });
    expect(terrain.ready).toBeUndefined();
    // After the player (whose position names the spawn chunk), before the profile.
    expect(worldLoadingStage({ ...ready, playerReady: false, terrainReady: false })).toMatchObject({ progress: 88 });
    expect(worldLoadingStage({ ...ready, profileReady: false, terrainReady: false })).toMatchObject({ progress: 92 });
    expect(worldLoadingStage({ ...ready, error: 'offline', terrainReady: false })).toMatchObject({ error: true });
  });
});

describe('the loading screen of a page', () => {
  const nodes = new Map<string, { textContent: string; hidden: boolean; setAttribute: ReturnType<typeof vi.fn>; removeAttribute: ReturnType<typeof vi.fn> }>();
  let screen: typeof import('./loading-screen.js');
  beforeEach(async () => {
    vi.resetModules(); vi.useFakeTimers(); vi.clearAllMocks(); nodes.clear(); Object.assign(camp.stage, { bound: false, prepared: [], screens: 0, make: null });
    for (const id of ['#game', '#game-shell', '#loading-screen', '#loading-title', '#loading-detail', '#loading-progress']) nodes.set(id, { textContent: '', hidden: false, setAttribute: vi.fn(), removeAttribute: vi.fn() });
    vi.stubGlobal('document', { documentElement: { setAttribute: vi.fn() }, querySelector: (id: string) => nodes.get(id) ?? null });
    vi.stubGlobal('innerWidth', 390); vi.stubGlobal('innerHeight', 844);
    screen = await import('./loading-screen.js');
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const last = () => camp.loadingScreen.mock.lastCall![1] as Record<string, unknown>, words = () => camp.arrivalScreen.mock.lastCall![1] as Record<string, unknown>;

  it('shows no words while it loads, and tells screen readers how far it is', async () => {
    await screen.initializeLoadingScreen(); expect(camp.stage.bind).toHaveBeenCalledOnce(); expect(camp.stage.prepared).toEqual([{ hour: 'night', empty: true }]);
    screen.setLoadingScreenStage({ title: 'Growing your island', detail: 'Reading terrain', progress: 78 });
    // nobody is known yet: the quiet camp, without a bar
    expect(words()).toEqual({}); expect(camp.loadingScreen).not.toHaveBeenCalled();
    expect(nodes.get('#loading-title')?.textContent).toBe('Loading'); expect(nodes.get('#loading-screen')?.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Loading. 78%');
    const count = camp.stage.screens; screen.setLoadingScreenStage({ title: 'Growing your island', detail: 'Reading terrain', progress: 78 }); expect(camp.stage.screens).toBe(count);
  });
  it('shows the one who is played at dawn, and offers the way back when it takes long', async () => {
    const back = vi.fn(), hero = { name: 'Wren', line: 'To the farm', looks: {} as never }; screen.setLoadingTraveller({ hero, account: 'wren_player', back });
    await screen.initializeLoadingScreen(); screen.setLoadingScreenStage({ title: 'Sailing', detail: '', progress: 58 });
    expect(last()).toMatchObject({ hero, hour: 'dawn', slow: false }); vi.advanceTimersByTime(screen.SLOW_LOADING_MS + 100); expect(last()).toMatchObject({ slow: true });
    expect(camp.loadingScreen.mock.lastCall![2]).toEqual({ back });
    screen.setLoadingScreenStage({ title: 'Growing', detail: '', progress: 78 }); expect(last()).toMatchObject({ slow: false });
  });
  it('turns an error into a card with a button', async () => {
    await screen.initializeLoadingScreen(); screen.setLoadingScreenStage({ title: 'No way into the world', detail: 'Check your connection, then try again.', progress: 100, error: true });
    expect(nodes.get('#loading-screen')?.setAttribute).toHaveBeenLastCalledWith('aria-label', 'No way into the world. Check your connection, then try again.');
    expect(camp.cardScreen.mock.lastCall![1]).toMatchObject({ title: 'No way into the world', notice: { text: 'Check your connection, then try again.' }, main: { label: 'Try again' } });
  });
  it('hands the canvas to the next screen, to the world, and back', async () => {
    await screen.initializeLoadingScreen(); await screen.takeCamp(); expect(nodes.get('#loading-screen')?.hidden).toBe(true); expect(camp.stage.bind).toHaveBeenCalledTimes(2);
    await screen.reopenLoadingScreen({ title: 'Opening the gate', detail: '', progress: 24 }); expect(nodes.get('#loading-screen')?.hidden).toBe(false); expect(words()).toEqual({}); expect(camp.stage.bound).toBe(true);
    screen.dismissLoadingScreen(); expect(camp.stage.bound).toBe(false); expect(nodes.get('#game-shell')?.setAttribute).toHaveBeenLastCalledWith('aria-busy', 'false');
    const count = camp.stage.screens; screen.setLoadingScreenStage({ title: 'Late', detail: '', progress: 99 }); vi.advanceTimersByTime(60_000); expect(camp.stage.screens).toBe(count);
  });
});
