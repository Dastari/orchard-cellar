import { afterEach, expect, it, vi } from 'vitest';
import { keepCampUntilWorld, worldTookOver } from './camp-session.js';
import { titleMusic } from './title-music.js';

const buses = vi.hoisted(() => [] as unknown[]);
vi.mock('@orchard/engine/audio/audio-bus', () => ({
  AudioBus: class {
    constructor(readonly options: unknown) { buses.push(this); }
    setMusicContext = vi.fn();
    unlock = vi.fn(async () => undefined);
  },
}));

it('claims the already unlocked camp context once during same-page loading', () => {
  const dispose = vi.fn(), proceed = vi.fn();
  titleMusic.wake('title');
  titleMusic.wake('camp');
  const bus = buses[0] as { setMusicContext: ReturnType<typeof vi.fn> };
  expect(bus.setMusicContext.mock.calls).toEqual([
    [{ scene: 'title', tags: [] }],
    [{ scene: 'title', tags: ['camp'] }],
  ]);
  keepCampUntilWorld(dispose);
  titleMusic.leave(proceed);
  expect(proceed).toHaveBeenCalledOnce();
  expect(titleMusic.claim()).toBe(buses[0]);
  expect(dispose).not.toHaveBeenCalled();
  worldTookOver();
  expect(dispose).toHaveBeenCalledOnce();
  expect(titleMusic.claim()).not.toBe(buses[0]);
});

it('starts directly in camp when sign-in transitions before first audio unlock', () => {
  const before = buses.length;
  titleMusic.setScreen('camp');
  expect(buses).toHaveLength(before);
  titleMusic.wake();
  expect(buses).toHaveLength(before + 1);
  const bus = buses[before] as { setMusicContext: ReturnType<typeof vi.fn> };
  expect(bus.setMusicContext.mock.calls).toEqual([
    [{ scene: 'title', tags: ['camp'] }],
  ]);
  titleMusic.claim();
});

afterEach(() => vi.unstubAllGlobals());

it('supplies phrase playback for sign-in, camp and direct world starts by default', () => {
  vi.stubGlobal('location', { search: '' });
  const pilot = { options: { ambienceEnabled: false, startPerformance: expect.any(Function) } };
  titleMusic.wake('title');
  expect(titleMusic.claim()).toMatchObject(pilot);
  titleMusic.wake('camp');
  expect(titleMusic.claim()).toMatchObject(pilot);
  expect(titleMusic.claim()).toMatchObject(pilot);
});

it('allows a direct comparison with the original file player', () => {
  vi.stubGlobal('location', { search: '?soundplan=0' });
  expect(titleMusic.claim()).toMatchObject({ options: false });
});
