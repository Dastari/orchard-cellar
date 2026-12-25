import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { SoundplanPlayback } from './soundplan-playback.js';

const decks = vi.hoisted(() => [] as {
  resolve: (file: string) => string;
  position: number;
  missed: number;
  load: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  ramp: ReturnType<typeof vi.fn>;
  setIntensity: ReturnType<typeof vi.fn>;
}[]);

vi.mock('soundplan', () => ({
  Player: class {
    position = 0;
    missed = 0;
    load = vi.fn(async () => {});
    play = vi.fn();
    dispose = vi.fn();
    ramp = vi.fn();
    setIntensity = vi.fn();
    tap = () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: this.ramp } });
    constructor(_context: AudioContext, _output: AudioNode, readonly resolve: (file: string) => string) { decks.push(this); }
  },
}));

function setup(name: string, file: string) {
  vi.useFakeTimers();
  const score = JSON.parse(readFileSync(new URL('../../assets/music/soundplan/' + name + '.song.json', import.meta.url), 'utf8'));
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => score }));
  vi.stubGlobal('fetch', fetcher);
  const clock = {
    currentTime: 1,
    createGain: () => ({
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(), disconnect: vi.fn(),
    }),
  };
  const controller = new AbortController();
  const options = {
    song: 'test', rule: 'test', loop: true, position: 0, fade: 2, intensity: 3,
    entry: { file, tonic: 7, minor: false, fallbackScore: 'other', durationSeconds: 102 },
    context: clock as unknown as AudioContext, destination: {} as AudioNode, signal: controller.signal,
    ended: vi.fn(), failed: vi.fn(), timeoutMs: 4000,
  };
  return { score, clock, options, controller, fetcher };
}

afterEach(() => {
  decks.length = 0;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('streams the long stay from the saved position and repeats after the opening', async () => {
  const { score, options, fetcher } = setup('s101', 'camp.mp3');
  const deck = await SoundplanPlayback.start({ ...options, position: 312 });
  expect(fetcher.mock.calls).toHaveLength(1);
  expect(score.loopBars * score.beatsPerBar * 60 / score.bpm).toBe(600);
  expect(score.sections[1]).toMatchObject({ repeat: true, entry: 36, exit: 190 });
  expect(decks[0]!.load).toHaveBeenCalledWith(score, { ahead: 8, from: 312 });
  expect(decks[0]!.play).toHaveBeenCalledWith(expect.objectContaining({ from: 312, repeat: true }));
  deck.dispose();
  expect(decks[0]!.dispose).toHaveBeenCalledOnce();
});

it('primes both combat layers and overlaps at the recorded loop points', async () => {
  const { score, clock, options } = setup('s002', 'cavern_guardian.mp3');
  const loop = { startSeconds: 22.3, endSeconds: 97, crossfadeSeconds: 2 };
  const deck = await SoundplanPlayback.start({ ...options, entry: { ...options.entry, loop } });
  expect(score.recording).toHaveLength(2);
  expect(decks[0]!.play).toHaveBeenCalledWith(expect.objectContaining({ intensity: 1, repeat: false }));
  deck.live(0);
  expect(decks[0]!.setIntensity).toHaveBeenCalledWith(0);
  decks[0]!.position = 91;
  await vi.advanceTimersByTimeAsync(210);
  expect(decks[1]!.play).toHaveBeenCalledWith(expect.objectContaining({ at: 5, from: 22.3, intensity: 0 }));
  expect(decks[1]!.ramp).toHaveBeenCalledWith(1, 7);
  expect(decks[0]!.ramp).toHaveBeenCalledWith(Math.cos(Math.PI / 4), 6);
  clock.currentTime = 7;
  await vi.advanceTimersByTimeAsync(210);
  expect(decks[0]!.dispose).toHaveBeenCalledOnce();
  deck.dispose();
});

it('hands the playhead back once on a missed phrase', async () => {
  const { options } = setup('s011', 'title.mp3');
  const deck = await SoundplanPlayback.start(options);
  decks[0]!.position = 26.5;
  decks[0]!.missed = 1;
  await vi.advanceTimersByTimeAsync(800);
  expect(options.failed).toHaveBeenCalledExactlyOnceWith(26.5);
  deck.dispose();
});

it('rejects a stale score before starting a player', async () => {
  const { options } = setup('s011', 'camp.mp3');
  await expect(SoundplanPlayback.start(options)).rejects.toThrow('Wrong performance');
  expect(decks).toHaveLength(0);
});

it('versions both the score and the shared opening phrase with the current release', async () => {
  vi.stubEnv('VITE_PWA_BUILD_ID', 'new/build');
  const { score, options, fetcher } = setup('s101', 'camp.mp3');
  const deck = await SoundplanPlayback.start(options);
  expect(fetcher).toHaveBeenCalledWith('/generated/music/soundplan/s101.song.json?build=new%2Fbuild', expect.anything());
  const opening = score.recording[0].clips[0].file;
  expect(decks[0]!.resolve(opening)).toBe('/generated/music/soundplan/s001-a00.opus?build=new%2Fbuild');
  deck.dispose();
});
