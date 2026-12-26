import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioBus, type PerformanceOptions } from './audio-bus.js';
import {
  RECORDED_MUSIC_FORMAT,
  RecordedPlayback,
  resolveCueSource,
  validateRecordedMusicManifest,
  type RecordedMediaHost,
  type RecordedMusicManifest,
} from './cue-playback.js';
import type { AudioAssignment } from './music-director.js';
import type { SongSource } from './types.js';

const musicRoot = new URL('../../../assets/music/', import.meta.url);
const shippedAssignment = JSON.parse(readFileSync(new URL('audio-assignment.json', musicRoot), 'utf8')) as AudioAssignment;
const shippedManifest = JSON.parse(readFileSync(new URL('recordings/manifest.json', musicRoot), 'utf8')) as RecordedMusicManifest;

function minimalScore(name: string, tonic = 7, exit: 'calm' | 'combat' | 'death' = 'calm'): SongSource {
  return {
    name,
    bpm: 80,
    swing: 0,
    stepsPerBeat: 4,
    beatsPerBar: 4,
    loopBars: 4,
    masterGainDb: -6,
    loop: false,
    markers: { tonic, minor: tonic === 0, entryBar: 0, phraseBars: 2, exit },
    channels: [{ patch: 'pluck', patterns: ['p'], vol: 0.5 }],
    patterns: { p: { steps: 16, notes: [[0, 'C4', 4, 0.6]] } },
  };
}

class FakeAudioElement {
  src: string;
  crossOrigin = '';
  preload = '';
  loop = false;
  volume = 1;
  muted = false;
  currentTime = 0;
  duration = 125.31;
  readyState = 0;
  error: { code: number } | null = null;
  paused = true;
  playCount = 0;
  pauseCount = 0;
  loadCount = 0;
  removedSrc = false;
  playRejectWith: Error | null = null;
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(url: string) {
    this.src = url;
  }

  addEventListener(type: string, listener: () => void): void {
    let set = this.listeners.get(type);
    if (!set) { set = new Set(); this.listeners.set(type, set); }
    set.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string): void {
    if (type === 'canplay' || type === 'loadeddata') this.readyState = 4;
    if (type === 'error') this.error = { code: 4 };
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
  }

  async play(): Promise<void> {
    if (this.playRejectWith) throw this.playRejectWith;
    this.paused = false;
    this.playCount += 1;
  }

  pause(): void {
    this.paused = true;
    this.pauseCount += 1;
  }

  removeAttribute(name: string): void {
    if (name === 'src') {
      this.src = '';
      this.removedSrc = true;
    }
  }

  load(): void {
    this.loadCount += 1;
  }
}

interface FakeParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueCurveAtTime: ReturnType<typeof vi.fn>;
}

function makeParam(initial = 0): FakeParam {
  const param: FakeParam = {
    value: initial,
    setValueAtTime: vi.fn((v: number) => { param.value = v; }),
    linearRampToValueAtTime: vi.fn((v: number) => { param.value = v; }),
    exponentialRampToValueAtTime: vi.fn((v: number) => { param.value = v; }),
    setTargetAtTime: vi.fn((v: number) => { param.value = v; }),
    cancelScheduledValues: vi.fn(),
    setValueCurveAtTime: vi.fn((curve: Float32Array) => { param.value = curve[curve.length - 1] ?? param.value; }),
  };
  return param;
}

function makeNode(extra: Record<string, unknown> = {}) {
  const node: Record<string, unknown> = {
    connect: vi.fn((dest: unknown) => dest ?? node),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    addEventListener: vi.fn(),
    ...extra,
  };
  return node;
}

function installFakeBrowserAudio(options: {
  readonly autoReady?: boolean;
  readonly failUrls?: ReadonlySet<string>;
  readonly hangUrls?: ReadonlySet<string>;
  readonly onElement?: (el: FakeAudioElement) => void;
} = {}) {
  const createdAudio: FakeAudioElement[] = [];
  const mediaSources: { element: FakeAudioElement; node: ReturnType<typeof makeNode> }[] = [];
  const gainNodes: { gain: FakeParam; node: ReturnType<typeof makeNode> }[] = [];
  const fetchedUrls: string[] = [];
  let hidden = false;
  const docListeners = new Map<string, Set<() => void>>();
  const winListeners = new Map<string, Set<() => void>>();

  class FakeAudioContext {
    state: AudioContextState = 'running';
    currentTime = 10;
    sampleRate = 48000;
    destination = makeNode();
    resume = vi.fn(async () => { this.state = 'running'; });
    suspend = vi.fn(async () => { this.state = 'suspended'; });
    createGain = vi.fn(() => {
      const gain = makeParam(1);
      const node = makeNode({ gain });
      gainNodes.push({ gain, node });
      return node;
    });
    createConvolver = vi.fn(() => makeNode({ buffer: null }));
    createDynamicsCompressor = vi.fn(() => makeNode({
      threshold: makeParam(-6), knee: makeParam(8), ratio: makeParam(10),
      attack: makeParam(0.004), release: makeParam(0.18),
    }));
    createAnalyser = vi.fn(() => makeNode({
      frequencyBinCount: 16,
      getByteTimeDomainData: (arr: Uint8Array) => arr.fill(128),
    }));
    createBiquadFilter = vi.fn(() => makeNode({ type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1), gain: makeParam(0) }));
    createDelay = vi.fn(() => makeNode({ delayTime: makeParam(0.01) }));
    createOscillator = vi.fn(() => makeNode({ type: 'sine', frequency: makeParam(440), detune: makeParam(0) }));
    createStereoPanner = vi.fn(() => makeNode({ pan: makeParam(0) }));
    createBuffer = vi.fn((channels: number, length: number, rate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate: rate,
      duration: length / rate,
      getChannelData: () => new Float32Array(length),
    }));
    createBufferSource = vi.fn(() => makeNode({
      buffer: null, loop: false, loopStart: 0, loopEnd: 0, playbackRate: makeParam(1), detune: makeParam(0),
    }));
    decodeAudioData = vi.fn(async () => ({
      numberOfChannels: 1, length: 4800, sampleRate: 48000, duration: 0.1,
      getChannelData: () => new Float32Array(4800),
    }));
  }

  const contexts: FakeAudioContext[] = [];
  const AudioContextCtor = vi.fn(function FakeCtor() {
    const ctx = new FakeAudioContext();
    contexts.push(ctx);
    return ctx;
  });

  const mediaHost: RecordedMediaHost = {
    createAudio(url: string): HTMLAudioElement {
      const el = new FakeAudioElement(url);
      createdAudio.push(el);
      options.onElement?.(el);
      if (options.failUrls?.has(url)) {
        queueMicrotask(() => el.emit('error'));
      } else if (!options.hangUrls?.has(url) && options.autoReady !== false) {
        queueMicrotask(() => el.emit('canplay'));
      }
      return el as unknown as HTMLAudioElement;
    },
    createMediaElementSource(_context: AudioContext, element: HTMLAudioElement): AudioNode {
      const node = makeNode();
      mediaSources.push({ element: element as unknown as FakeAudioElement, node });
      return node as unknown as AudioNode;
    },
    setInterval: (cb, ms) => setInterval(cb, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    setTimeout: (cb, ms) => setTimeout(cb, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };

  const storage = new Map<string, string>();
  vi.stubGlobal('AudioContext', AudioContextCtor);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
    removeItem: (k: string) => { storage.delete(k); },
  });
  vi.stubGlobal('document', {
    get hidden() { return hidden; },
    addEventListener: (type: string, cb: () => void) => {
      let set = docListeners.get(type);
      if (!set) { set = new Set(); docListeners.set(type, set); }
      set.add(cb);
    },
    removeEventListener: (type: string, cb: () => void) => { docListeners.get(type)?.delete(cb); },
  });
  vi.stubGlobal('window', {
    setInterval: (cb: () => void, ms: number) => setInterval(cb, ms),
    clearInterval: (h: ReturnType<typeof setInterval>) => clearInterval(h),
    setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
    clearTimeout: (h: ReturnType<typeof setTimeout>) => clearTimeout(h),
    addEventListener: (type: string, cb: () => void) => {
      let set = winListeners.get(type);
      if (!set) { set = new Set(); winListeners.set(type, set); }
      set.add(cb);
    },
  });
  vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 });
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    fetchedUrls.push(input);
    if (input.includes('audio-assignment.json')) {
      return { ok: true, status: 200, json: async () => shippedAssignment };
    }
    if (input.includes('recordings/manifest.json')) {
      return { ok: true, status: 200, json: async () => shippedManifest };
    }
    const songMatch = /\/generated\/music\/([a-z0-9_]+)\.song\.json/u.exec(input);
    if (songMatch) {
      const name = songMatch[1]!;
      const isDeath = /^draft_(empty|grief|bell|repeat)$/u.test(name);
      const isCombat = /fight|cavern|crypt|caldera|pursuit/u.test(name);
      const tonic = name === 'draft_cavern' || name.startsWith('draft_delve_cavern') ? 0 : isDeath ? 2 : 7;
      return { ok: true, status: 200, json: async () => minimalScore(name, tonic, isDeath ? 'death' : isCombat ? 'combat' : 'calm') };
    }
    return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
  }));

  return {
    createdAudio,
    mediaSources,
    gainNodes,
    fetchedUrls,
    contexts,
    mediaHost,
    setHidden(value: boolean) {
      hidden = value;
      for (const cb of [...(docListeners.get('visibilitychange') ?? [])]) cb();
    },
  };
}

describe('recorded music playback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('chooses recording for approved cues and score for unrecorded cues and fragments', () => {
    for (const [cue, file] of [
      ['title', 'title.mp3'],
      ['audition_camp', 'camp.mp3'],
      ['draft_cavern', 'cavern_guardian.mp3'],
      ['draft_willowharbour', 'willowharbour.mp3'],
      ['the_well_star', 'night_island.mp3'],
      ['draft_delve_cavern', 'cave.mp3'],
      ['audition_day', 'island_day.mp3'],
      ['draft_farm', 'farm.mp3'],
      ['hearth_thread', 'houses.mp3'],
      ['full_sail', 'full_sail.mp3'],
    ] as const) {
      expect(resolveCueSource(cue, shippedManifest)).toMatchObject({
        source: 'recording',
        cue,
        url: '/generated/music/recordings/' + file,
      });
    }
    for (const cue of ['audition_crossing', 'last_orange', 'draft_crypt', 'draft_caldera', 'air_open_land_1', 'fragment_willow_1']) {
      expect(resolveCueSource(cue, shippedManifest)).toEqual({ source: 'score', cue });
    }
    expect(resolveCueSource('title', null)).toEqual({ source: 'score', cue: 'title' });
    expect(validateRecordedMusicManifest({ format: 'bad' }, new Set())).toHaveLength(1);
    expect(validateRecordedMusicManifest({
      format: RECORDED_MUSIC_FORMAT,
      cues: { bad: { file: '../x.mp3', fallbackScore: 'missing', durationSeconds: -1, tonic: 99, minor: true } },
    }, new Set())).toHaveLength(4);
  });

  it('loads recordings lazily on demand and never fetches recordings at startup', async () => {
    const rig = installFakeBrowserAudio();
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost });
    expect(rig.createdAudio).toHaveLength(0);
    expect(rig.fetchedUrls).toHaveLength(0);

    bus.setMusicContext({ scene: 'title', tags: [] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(10);

    expect(rig.createdAudio).toHaveLength(1);
    expect(rig.createdAudio[0]!.src).toBe('/generated/music/recordings/title.mp3');
    expect(bus.getStatus()).toMatchObject({ song: 'title', source: 'recording', rule: 'title' });
    // Score was never fetched when the recording succeeded.
    expect(rig.fetchedUrls.some((url) => url.endsWith('.song.json'))).toBe(false);
    bus.stop();
  });

  it('tries the phrase score before the MP3 and keeps the MP3 when the score is unavailable', async () => {
    const rig = installFakeBrowserAudio();
    const startPerformance = vi.fn().mockRejectedValue(new Error('Score unavailable'));
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost, startPerformance });
    bus.setMusicContext({ scene: 'title', tags: [] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(20);
    expect(startPerformance).toHaveBeenCalledWith(expect.objectContaining({ song: 'title' }));
    expect(rig.createdAudio.map(el => el.src)).toEqual(['/generated/music/recordings/title.mp3']);
    expect(bus.getStatus()).toMatchObject({ song: 'title', source: 'recording' });
    bus.stop();
  });

  it('restarts the short MP3 when a saved camp position exceeds its duration and phrases fail', async () => {
    const rig = installFakeBrowserAudio();
    localStorage.setItem('orchard-cellar.music-playback', JSON.stringify({
      version: 2, song: 'audition_camp', rule: 'camp', phase: 'playing',
      positionSeconds: 312, positionSteps: 0, gapRemainingSeconds: 0,
    }));
    const startPerformance = vi.fn().mockRejectedValue(new Error('Missing phrase'));
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost, startPerformance });
    bus.setMusicContext({ scene: 'title', tags: ['camp'] });
    const unlocked = bus.unlock();
    await vi.advanceTimersByTimeAsync(20);
    await unlocked;
    expect(startPerformance).toHaveBeenCalledWith(expect.objectContaining({ position: 312 }));
    expect(rig.createdAudio).toHaveLength(1);
    expect(rig.createdAudio[0]).toMatchObject({ src: '/generated/music/recordings/camp.mp3', currentTime: 0, playCount: 1 });
    bus.stop();
  });

  it('keeps the phrase deck until the replacement file plays and ignores late misses', async () => {
    const rig = installFakeBrowserAudio({ autoReady: false });
    const deck = {
      source: 'recording' as const, song: 'title', rule: 'title', tonic: 7, loop: true, compiledScore: null,
      live: vi.fn(), fadeOut: vi.fn(), dispose: vi.fn(), positionSeconds: () => 12, positionSteps: () => 0,
    };
    const startPerformance = vi.fn<(options: PerformanceOptions) => Promise<typeof deck>>().mockResolvedValue(deck);
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost, startPerformance });
    bus.setMusicContext({ scene: 'title', tags: [] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(20);
    const { failed } = startPerformance.mock.calls[0]![0];
    failed(12);
    await vi.advanceTimersByTimeAsync(50);
    expect(deck.fadeOut).not.toHaveBeenCalled();
    expect(rig.createdAudio).toHaveLength(1);
    const mp3 = rig.createdAudio[0]!;
    mp3.emit('canplay');
    await vi.advanceTimersByTimeAsync(20);
    expect(mp3).toMatchObject({ currentTime: 12, playCount: 1 });
    expect(deck.fadeOut).toHaveBeenCalledWith(0.25, expect.any(Number));
    failed(13);
    await vi.advanceTimersByTimeAsync(400);
    expect(deck.dispose).toHaveBeenCalledOnce();
    expect(startPerformance).toHaveBeenCalledOnce();
    expect(rig.createdAudio).toHaveLength(1);
    bus.stop();
  });

  it('falls back to the score when a recording fails or times out, and never plays both', async () => {
    const failRig = installFakeBrowserAudio({
      failUrls: new Set(['/generated/music/recordings/title.mp3']),
    });
    const failBus = new AudioBus({ ambienceEnabled: false, mediaHost: failRig.mediaHost, recordingTimeoutMs: 50 });
    failBus.setMusicContext({ scene: 'title', tags: [] });
    await failBus.unlock();
    await vi.advanceTimersByTimeAsync(20);

    expect(failBus.getStatus()).toMatchObject({ song: 'title', source: 'score', rule: 'title' });
    expect(failRig.createdAudio[0]!.playCount).toBe(0);
    expect(failRig.createdAudio[0]!.removedSrc).toBe(true);
    expect(failRig.fetchedUrls).toContain('/generated/music/audition_camp.song.json');
    failBus.stop();

    vi.unstubAllGlobals();
    const timeoutRig = installFakeBrowserAudio({
      hangUrls: new Set(['/generated/music/recordings/night_island.mp3']),
    });
    const timeoutBus = new AudioBus({ ambienceEnabled: false, mediaHost: timeoutRig.mediaHost, recordingTimeoutMs: 60 });
    await timeoutBus.unlock();
    const playPromise = timeoutBus.playSong('the_well_star');
    await vi.advanceTimersByTimeAsync(80);
    await playPromise;

    expect(timeoutBus.getStatus()).toMatchObject({ song: 'the_well_star', source: 'score' });
    expect(timeoutRig.createdAudio[0]!.playCount).toBe(0);
    expect(timeoutRig.createdAudio[0]!.removedSrc).toBe(true);
    expect(timeoutRig.createdAudio[0]!.loadCount).toBe(1);
    // Late canplay after timeout cannot revive the unloaded element.
    timeoutRig.createdAudio[0]!.emit('canplay');
    expect(timeoutRig.createdAudio[0]!.playCount).toBe(0);
    timeoutBus.stop();
  });

  it('prevents double play when a newer cue supersedes an in-flight recording load', async () => {
    const rig = installFakeBrowserAudio({ autoReady: false });
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost, recordingTimeoutMs: 2_000 });
    await bus.unlock();
    const first = bus.playSong('audition_day');
    await vi.advanceTimersByTimeAsync(5);
    expect(rig.createdAudio).toHaveLength(1);
    const firstEl = rig.createdAudio[0]!;

    const second = bus.playSong('draft_farm');
    await vi.advanceTimersByTimeAsync(5);
    expect(rig.createdAudio).toHaveLength(2);
    const secondEl = rig.createdAudio[1]!;

    // First load was aborted and unloaded immediately; only second can play.
    expect(firstEl.removedSrc).toBe(true);
    firstEl.emit('canplay');
    secondEl.emit('canplay');
    await Promise.all([first, second]);

    expect(firstEl.playCount).toBe(0);
    expect(secondEl.playCount).toBe(1);
    expect(bus.getStatus()).toMatchObject({ song: 'draft_farm', source: 'recording' });
    bus.stop();
  });

  it('hands over title -> camp -> world with smooth multi-second fades and unloads each previous piece', async () => {
    const rig = installFakeBrowserAudio();
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost });
    bus.setMusicContext({ scene: 'title', tags: [] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(20);

    expect(bus.getStatus()).toMatchObject({ song: 'title', source: 'recording', rule: 'title' });
    const titleEl = rig.createdAudio[0]!;
    expect(titleEl.loop).toBe(true);
    expect(titleEl.playCount).toBe(1);

    // Quick sign-in at 0.5s holds title so it does not produce a half-second snippet.
    await vi.advanceTimersByTimeAsync(500);
    bus.setMusicContext({ scene: 'title', tags: ['camp'] });
    await vi.advanceTimersByTimeAsync(20);
    expect(bus.getStatus()).toMatchObject({ song: 'title', source: 'recording', rule: 'title' });
    expect(rig.createdAudio).toHaveLength(1);

    // After title's minimum play time (6s), camp enters calmly with a 4s crossfade.
    await vi.advanceTimersByTimeAsync(6_500);
    expect(bus.getStatus()).toMatchObject({ song: 'audition_camp', source: 'recording', rule: 'camp' });
    const campEl = rig.createdAudio[1]!;
    expect(campEl.src).toBe('/generated/music/recordings/camp.mp3');
    expect(campEl.loop).toBe(true);
    expect(campEl.playCount).toBe(1);
    // Title is still fading gently for 4s (not cut immediately!).
    expect(titleEl.removedSrc).toBe(false);
    // Verify a multi-second fade ramp (>= 4s) was scheduled to 0.
    const fadeOutRamps = rig.gainNodes.flatMap((g) => g.gain.linearRampToValueAtTime.mock.calls)
      .filter(([target, endTime]) => target === 0 && (endTime as number) >= 14);
    expect(fadeOutRamps.length).toBeGreaterThanOrEqual(1);

    // After the 4s fade completes, title is paused and unloaded from memory.
    await vi.advanceTimersByTimeAsync(4_200);
    expect(titleEl.paused).toBe(true);
    expect(titleEl.removedSrc).toBe(true);
    expect(titleEl.loadCount).toBe(1);

    // Enter world (Willowharbour by day): camp hands over smoothly without entry gap.
    bus.setMusicContext({ scene: 'world', zone: 'overworld', time: 'day', weather: 'clear', combat: false, tags: ['willowharbour'] });
    await vi.advanceTimersByTimeAsync(20);

    expect(bus.getStatus()).toMatchObject({ song: 'draft_willowharbour', source: 'recording', rule: 'willowharbour' });
    const villageEl = rig.createdAudio[2]!;
    expect(villageEl.src).toBe('/generated/music/recordings/willowharbour.mp3');
    expect(villageEl.loop).toBe(false);
    expect(campEl.removedSrc).toBe(false);

    await vi.advanceTimersByTimeAsync(4_200);
    expect(campEl.paused).toBe(true);
    expect(campEl.removedSrc).toBe(true);
    expect(campEl.loadCount).toBe(1);
    bus.stop();
  });

  it('hands title straight into the world on a rapid sign-in without a brief camp snippet', async () => {
    const rig = installFakeBrowserAudio();
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost });
    bus.setMusicContext({ scene: 'title', tags: [] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(20);
    expect(bus.getStatus()).toMatchObject({ song: 'title', source: 'recording', rule: 'title' });

    // User clicks through sign-in to camp after 0.5s, then enters world after 1.5s.
    await vi.advanceTimersByTimeAsync(500);
    bus.setMusicContext({ scene: 'title', tags: ['camp'] });
    await vi.advanceTimersByTimeAsync(1_500);
    expect(bus.getStatus()).toMatchObject({ song: 'title', source: 'recording', rule: 'title' });
    expect(rig.createdAudio.map((el) => el.src)).toEqual(['/generated/music/recordings/title.mp3']);

    bus.setMusicContext({ scene: 'world', zone: 'overworld', time: 'day', weather: 'clear', combat: false, tags: ['willowharbour'] });
    await vi.advanceTimersByTimeAsync(20);
    expect(bus.getStatus()).toMatchObject({ song: 'draft_willowharbour', source: 'recording', rule: 'willowharbour' });
    expect(rig.createdAudio.map((el) => el.src)).toEqual([
      '/generated/music/recordings/title.mp3',
      '/generated/music/recordings/willowharbour.mp3',
    ]);
    bus.stop();
  });

  it('keeps the 2-second guardian silence untouched, crossfade-loops long fights, and unloads the old pass', async () => {
    const rig = installFakeBrowserAudio();
    const ctx = new AudioContext();
    const dest = ctx.createGain();
    const entry = shippedManifest.cues['draft_cavern']!;
    const abort = new AbortController();
    const playback = await RecordedPlayback.prepare({
      context: ctx,
      destination: dest,
      host: rig.mediaHost,
      song: 'draft_cavern',
      entry,
      url: '/generated/music/recordings/cavern_guardian.mp3',
      loop: true,
      rule: 'cavern_guardian',
      signal: abort.signal,
    });
    await playback.start(0, 0.08, vi.fn());
    const firstEl = rig.createdAudio[0]!;
    expect(firstEl.loop).toBe(false);

    // Move across the 2-second silence (58.57s..60.57s): no extra audio elements, no gain ramps!
    const rampCountBefore = rig.gainNodes.reduce((sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length + g.gain.setValueCurveAtTime.mock.calls.length, 0);
    for (const t of [58.5, 59.0, 59.5, 60.0, 60.5, 61.0]) {
      firstEl.currentTime = t;
      await vi.advanceTimersByTimeAsync(100);
    }
    const rampCountAfter = rig.gainNodes.reduce((sum, g) => sum + g.gain.linearRampToValueAtTime.mock.calls.length + g.gain.setValueCurveAtTime.mock.calls.length, 0);
    expect(rig.createdAudio).toHaveLength(1);
    expect(rampCountAfter).toBe(rampCountBefore);

    // Approach loop preload (92.0s): prepares second element at 22.3s.
    firstEl.currentTime = 92.5;
    await vi.advanceTimersByTimeAsync(150);
    expect(rig.createdAudio).toHaveLength(2);
    const secondEl = rig.createdAudio[1]!;
    expect(secondEl.currentTime).toBeCloseTo(entry.loop!.startSeconds, 2);
    expect(secondEl.playCount).toBe(0);

    // Reach crossfade start (95.0s): starts second element and runs 2.0s equal-power crossfade!
    firstEl.currentTime = 95.1;
    await vi.advanceTimersByTimeAsync(150);
    expect(secondEl.playCount).toBe(1);
    const curves = rig.gainNodes.flatMap((g) => g.gain.setValueCurveAtTime.mock.calls);
    expect(curves).toHaveLength(2);
    expect(curves[0]![2]).toBeCloseTo(entry.loop!.crossfadeSeconds, 2);
    expect(curves[1]![2]).toBeCloseTo(entry.loop!.crossfadeSeconds, 2);

    // After crossfade completes, first element is paused and unloaded from memory.
    await vi.advanceTimersByTimeAsync(2_300);
    expect(firstEl.paused).toBe(true);
    expect(firstEl.removedSrc).toBe(true);
    expect(firstEl.loadCount).toBe(1);
    expect(secondEl.paused).toBe(false);
    playback.dispose();
    expect(secondEl.removedSrc).toBe(true);
  });

  it('handles guardian fight entry, peak suppression, victory reply, and defeat lament without holes or cuts', async () => {
    const rig = installFakeBrowserAudio();
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost });
    bus.setMusicContext({ scene: 'world', zone: 'delve', combat: true, tags: ['delve:cave', 'fight:guardian'] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(20);

    expect(bus.getStatus()).toMatchObject({ song: 'draft_cavern', source: 'recording', rule: 'cavern_guardian' });
    const fightEl = rig.createdAudio[0]!;
    expect(fightEl.src).toBe('/generated/music/recordings/cavern_guardian.mp3');

    // Final-wave guardian peak must NOT fetch or layer printed stems on top of the recording.
    bus.observeEncounter({ defeated: false, interrupt: false, moving: true, intensity: 3, level: 4, guardian: 'cave' });
    await vi.advanceTimersByTimeAsync(50);
    expect(rig.fetchedUrls.some((url) => url.includes('/guardians/'))).toBe(false);

    // Short fight ends in victory (at 18s): holds 3s, then fades guardian smoothly under the cavern reply fragment.
    fightEl.currentTime = 18;
    bus.setMusicContext({ scene: 'world', zone: 'delve', combat: false, tags: ['delve:cave'] });
    // Still holding during the 3s exit hold.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bus.getStatus()).toMatchObject({ song: 'draft_cavern', source: 'recording' });

    // Hold expires -> cavern reply fragment enters while guardian fades over 4s.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(bus.getStatus().song).toMatch(/^draft_delve_cavern_air_/u);
    expect(bus.getStatus().source).toBe('score');
    expect(fightEl.removedSrc).toBe(false); // Still fading smoothly underneath!

    await vi.advanceTimersByTimeAsync(4_300);
    expect(fightEl.paused).toBe(true);
    expect(fightEl.removedSrc).toBe(true);

    // Second fight ending in defeat: fades guardian smoothly under a C-minor defeat lament.
    bus.setMusicContext({ scene: 'world', zone: 'delve', combat: true, tags: ['delve:cave', 'fight:guardian'] });
    await vi.advanceTimersByTimeAsync(50);
    expect(bus.getStatus()).toMatchObject({ song: 'draft_cavern', source: 'recording' });
    const fightEl2 = rig.createdAudio[1]!;
    bus.observeEncounter({ defeated: true, interrupt: true, moving: false, intensity: 0, level: 0, guardian: null });
    await vi.advanceTimersByTimeAsync(50);
    expect(bus.getStatus().song).toMatch(/^draft_(empty|grief|bell|repeat)$/u);
    expect(bus.getStatus().source).toBe('score');
    expect(fightEl2.removedSrc).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(fightEl2.removedSrc).toBe(true);
    bus.stop();
  });

  it('pauses and releases a recording in a hidden tab and resumes from the saved position when visible', async () => {
    const rig = installFakeBrowserAudio();
    const bus = new AudioBus({ ambienceEnabled: false, mediaHost: rig.mediaHost });
    bus.setMusicContext({ scene: 'title', tags: ['camp'] });
    await bus.unlock();
    await vi.advanceTimersByTimeAsync(20);
    const firstEl = rig.createdAudio[0]!;
    firstEl.currentTime = 37.5;

    rig.setHidden(true);
    await vi.advanceTimersByTimeAsync(20);
    expect(firstEl.paused).toBe(true);
    expect(firstEl.removedSrc).toBe(true);
    expect(rig.contexts[0]!.suspend).toHaveBeenCalled();

    rig.setHidden(false);
    await vi.advanceTimersByTimeAsync(50);
    expect(rig.contexts[0]!.resume).toHaveBeenCalled();
    expect(rig.createdAudio).toHaveLength(2);
    expect(rig.createdAudio[1]!.currentTime).toBeCloseTo(37.5, 1);
    expect(rig.createdAudio[1]!.playCount).toBe(1);
    bus.stop();
  });
});
