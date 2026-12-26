import { dayProgressAtClockTime, type Season } from '@orchard/sim';
import { releaseFile } from '@orchard/ui/release-file';
import {
  DEFAULT_MUSIC_CONTEXT,
  MusicDirector,
  type AudioAssignment,
  type MusicCommand,
  type MusicContext,
} from './music-director.js';
import { MusicMixer } from './music-synth.js';
import { arrangeForDevice, compileSong, type CompiledSong } from './sequencer.js';
import { guardianPeak, StemDeck, type GuardianManifest } from './music-stems.js';
import {
  DEFAULT_RECORDING_LOAD_TIMEOUT_MS,
  RecordedPlayback,
  resolveCueSource,
  ScorePlayback,
  type CueSource,
  type MusicPlayback,
  type RecordedCueEntry,
  type RecordedMediaHost,
  type RecordedMusicManifest,
} from './cue-playback.js';
import { bridge, inKey, markers, planJoin, RecoveryMusic, withTension } from './transitions.js';
import { RecordedSounds, takes, type Recording, type WorldSound } from './recorded.js';
import { playSynthSfx } from './sfx.js';
import type { AmbienceTime, SfxSource, SongSource } from './types.js';

const AUDIO_SETTINGS_KEY = 'orchard-cellar.audio';
const MUSIC_PLAYBACK_KEY = 'orchard-cellar.music-playback';
const AUDIO_ASSIGNMENT_URL = releaseFile('/generated/music/audio-assignment.json');
const RECORDED_MUSIC_MANIFEST_URL = releaseFile('/generated/music/recordings/manifest.json');
const AMBIENCE_NAMES = ['bird_chirp_1', 'bird_chirp_2', 'bird_chirp_3', 'wind_gust'] as const;
const MUSIC_FIRST_FADE_SECONDS = 2.5;
const MUSIC_NAVIGATION_FADE_SECONDS = 0.65;
const MUSIC_STOP_FADE_SECONDS = 1;
const MUSIC_TAIL_SECONDS = 4;
const RECORDED_CALM_FADE_OUT_SECONDS = 4;
const RECORDED_COMBAT_ENTRY_FADE_OUT_SECONDS = 1.8;
const RECORDED_DEFEAT_FADE_OUT_SECONDS = 1.2;
const RECORDED_ENDING_TAIL_SECONDS = 0.25;
const MUSIC_START_LATENCY_SECONDS = 0.1;
const MUSIC_DIRECTOR_TICK_MS = 1_000;
const SONG_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/u;

export function songUrl(name: string): string {
  if (!SONG_NAME_PATTERN.test(name)) throw new Error(`Invalid song name ${name}`);
  return releaseFile(`/generated/music/${name}.song.json`);
}

/**
 * Version 2 checkpoints record the director rule, the tracker position in steps
 * (tempo-independent) or the remaining silence. Version 1 checkpoints came from the
 * retired streamed recordings; their positions are seconds into an MP3 and are
 * deliberately ignored.
 */
export interface PersistedMusicPlayback {
  readonly version: 2;
  /** Playing song; empty while in a silence gap. */
  readonly song: string;
  readonly phase: 'playing' | 'gap';
  readonly positionSteps: number;
  readonly positionSeconds?: number;
  readonly gapRemainingSeconds: number;
  /** Director rule the checkpoint belongs to. */
  readonly rule?: string;
}

export function parsePersistedMusicPlayback(value: string | null): PersistedMusicPlayback | null {
  if (value === null) return null;
  try {
    const parsed = JSON.parse(value) as Partial<PersistedMusicPlayback> | null;
    if (parsed === null || typeof parsed !== 'object' || parsed.version !== 2
      || (parsed.phase !== 'playing' && parsed.phase !== 'gap')
      || typeof parsed.song !== 'string'
      || !(SONG_NAME_PATTERN.test(parsed.song) || (parsed.phase === 'gap' && parsed.song === ''))
      || typeof parsed.positionSteps !== 'number' || !Number.isFinite(parsed.positionSteps)
      || parsed.positionSteps < 0
      || (parsed.positionSeconds !== undefined && (typeof parsed.positionSeconds !== 'number'
        || !Number.isFinite(parsed.positionSeconds) || parsed.positionSeconds < 0))
      || typeof parsed.gapRemainingSeconds !== 'number' || !Number.isFinite(parsed.gapRemainingSeconds)
      || parsed.gapRemainingSeconds < 0
      || (parsed.rule !== undefined && (typeof parsed.rule !== 'string' || !SONG_NAME_PATTERN.test(parsed.rule)))) return null;
    return {
      version: 2,
      song: parsed.song,
      phase: parsed.phase,
      positionSteps: parsed.positionSteps,
      ...(parsed.positionSeconds === undefined ? {} : { positionSeconds: parsed.positionSeconds }),
      gapRemainingSeconds: parsed.gapRemainingSeconds,
      ...(parsed.rule === undefined ? {} : { rule: parsed.rule }),
    };
  } catch {
    return null;
  }
}

function loadMusicPlayback(): PersistedMusicPlayback | null {
  try {
    return parsePersistedMusicPlayback(localStorage.getItem(MUSIC_PLAYBACK_KEY));
  } catch {
    return null;
  }
}

export interface AudioStatus {
  readonly unlocked: boolean;
  readonly state: AudioContextState | 'unavailable';
  readonly song: string | null;
  /** Whether the active cue is playing from a recording or the score. */
  readonly source?: CueSource | null;
  /** Director rule currently in charge, or null for manual auditions. */
  readonly rule: string | null;
  readonly meter: number;
  readonly ambience: AmbienceContext;
}

export interface AmbienceContext {
  readonly season: Season;
  readonly time: AmbienceTime;
  readonly location: 'estate' | 'cellar';
}

/** Context fields the game can update; see MusicContext in music-director.ts. */
export type MusicContextUpdate = Partial<MusicContext>;

export interface GameAudio {
  unlock(): Promise<void>;
  setSeason(season: Season): Promise<void>;
  setAmbienceContext(season: Season, dayProgress: number, location: 'estate' | 'cellar'): void;
  /** Feed the music director (scene, zone, biome, weather, combat, mood tags). */
  setMusicContext(update: MusicContextUpdate): void;
  /** Audition one song directly, bypassing the director (Studio). */
  playSong(name: string): Promise<void>;
  /** `gain` below 1 is a sound from farther away. */
  playSfx(name: string, gain?: number): Promise<void>;
  playFootstep(surface: 'grass' | 'path' | 'cellar'): Promise<void>;
  fadeOutForNavigation(): Promise<void>;
  stop(): void;
  getStatus(): AudioStatus;
  getSettings(): AudioSettings;
  setVolume(bus: AudioVolumeBus, value: number): void;
  setBackgroundPlayback(bus: AudioBackgroundBus, enabled: boolean): void;
}

export type AudioVolumeBus = 'master' | 'music' | 'sfx' | 'ambience' | 'interface';
export type AudioBackgroundBus = 'music' | 'sounds';

export interface AudioSettings {
  readonly master: number;
  readonly music: number;
  readonly sfx: number;
  readonly ambience: number;
  readonly interface: number;
  readonly musicInBackground: boolean;
  readonly soundsInBackground: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.8,
  music: 0.7,
  sfx: 0.35,
  ambience: 0.2,
  interface: 0.28,
  musicInBackground: false,
  soundsInBackground: false,
};

/** One slider used to rule every sound. Settings saved then keep that loudness for surroundings and menus, so
 * whoever had turned sounds off stays undisturbed. */
export function readAudioSettings(saved: string | null): AudioSettings {
  try {
    const parsed = JSON.parse(saved ?? '') as Partial<AudioSettings>;
    const before = typeof parsed.sfx === 'number' ? parsed.sfx / DEFAULT_AUDIO_SETTINGS.sfx : 1;
    const split = (bus: 'ambience' | 'interface'): number => typeof parsed[bus] === 'number' ? parsed[bus]
      : Math.min(1, DEFAULT_AUDIO_SETTINGS[bus] * before);
    return {
      master: typeof parsed.master === 'number' ? parsed.master : DEFAULT_AUDIO_SETTINGS.master,
      music: typeof parsed.music === 'number' ? parsed.music : DEFAULT_AUDIO_SETTINGS.music,
      sfx: typeof parsed.sfx === 'number' ? parsed.sfx : DEFAULT_AUDIO_SETTINGS.sfx,
      ambience: split('ambience'),
      interface: split('interface'),
      musicInBackground: typeof parsed.musicInBackground === 'boolean'
        ? parsed.musicInBackground : DEFAULT_AUDIO_SETTINGS.musicInBackground,
      soundsInBackground: typeof parsed.soundsInBackground === 'boolean'
        ? parsed.soundsInBackground : DEFAULT_AUDIO_SETTINGS.soundsInBackground,
    };
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }
}

function loadSettings(): AudioSettings {
  try { return readAudioSettings(localStorage.getItem(AUDIO_SETTINGS_KEY)); } catch { return DEFAULT_AUDIO_SETTINGS; }
}

async function loadJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Unable to load audio source ${url}: ${response.status}`);
  return await response.json() as T;
}

function createImpulse(context: AudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * 1.2);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  let seed = 0x0cce11a;
  for (let channel = 0; channel < 2; channel += 1) {
    const samples = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      samples[index] = (seed / 0xffffffff * 2 - 1) * (1 - index / length) ** 2;
    }
  }
  return buffer;
}

export function ambienceTimeAtProgress(progress: number): AmbienceTime {
  if (progress < dayProgressAtClockTime(8)) return 'dawn';
  if (progress < dayProgressAtClockTime(19)) return 'day';
  if (progress < dayProgressAtClockTime(21)) return 'dusk';
  if (progress < dayProgressAtClockTime(4)) return 'night';
  return 'dawn';
}

export function isAmbienceEligible(source: SfxSource, context: AmbienceContext): boolean {
  if (source.bus !== 'ambience' || context.location !== 'estate') return false;
  const timeMatches = source.schedule?.time?.includes(context.time) ?? true;
  const seasonMatches = source.schedule?.season?.includes(context.season) ?? true;
  return timeMatches && seasonMatches;
}

function sameMusicContext(left: MusicContext, right: MusicContext): boolean {
  return left.scene === right.scene && left.season === right.season && left.time === right.time
    && left.zone === right.zone && left.biome === right.biome && left.weather === right.weather
    && left.combat === right.combat && left.tags.length === right.tags.length
    && left.tags.every((tag, index) => right.tags[index] === tag);
}

export interface PerformanceOptions {
  context: AudioContext;
  destination: AudioNode;
  entry: RecordedCueEntry;
  song: string;
  rule: string | null;
  loop: boolean;
  position: number;
  intensity: number;
  fade: number;
  signal: AbortSignal;
  timeoutMs: number;
  ended: () => void;
  failed: (seconds: number) => void;
}

export interface AudioBusOptions {
  /** Return null for unassigned cues. A failed start also falls back to the recorded file. */
  readonly startPerformance?: (options: PerformanceOptions) => Promise<MusicPlayback | null>;
  readonly ambienceEnabled?: boolean;
  readonly mediaHost?: RecordedMediaHost;
  readonly recordingTimeoutMs?: number;
  readonly recordedManifest?: RecordedMusicManifest | null;
}

export class AudioBus implements GameAudio {
  private readonly ambienceEnabled: boolean;
  private readonly mediaHost: RecordedMediaHost | undefined;
  private readonly recordingTimeoutMs: number;
  private readonly startPerformance: AudioBusOptions['startPerformance'];
  private readonly fixedManifest: RecordedMusicManifest | null | undefined;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private recorded: RecordedSounds | null = null;
  private ui: GainNode | null = null;
  private sfx: GainNode | null = null;
  private ambience: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private analyser: AnalyserNode | null = null;
  private mixer: MusicMixer | null = null;
  private activePlayback: MusicPlayback | null = null;
  private readonly recovery = new RecoveryMusic();
  private lament = false;
  private liveLevel = 0;
  private peak: { theme: string; controller: AbortController; playback: ScorePlayback; deck?: StemDeck } | null = null;
  private readonly bookmarks = new Map<string, number>();
  private readonly retiringPlaybacks = new Set<MusicPlayback>();
  private readonly retiringTimers = new Map<MusicPlayback, number>();
  private readonly songCache = new Map<string, Promise<CompiledSong>>();
  private assignment: Promise<AudioAssignment> | null = null;
  private assignmentData: AudioAssignment | null = null;
  private recordedManifest: Promise<RecordedMusicManifest | null> | null = null;
  private director: MusicDirector | null = null;
  private directorStart: Promise<void> | null = null;
  private directorTimer: number | null = null;
  private musicContext: MusicContext = DEFAULT_MUSIC_CONTEXT;
  private musicContextSet = false;
  private manualSong: string | null = null;
  private persistedPlayback = loadMusicPlayback();
  /** Music clock excludes time spent paused in the background, so silences keep their length. */
  private pausedAtMs: number | null = null;
  private pausedTotalMs = 0;
  private pausedMusic: {
    readonly song: string;
    readonly positionSteps: number;
    readonly positionSeconds: number;
    readonly loop: boolean;
    readonly rule: string | null;
  } | null = null;
  private contextSuspendedForBackground = false;
  private backgroundSuspendPromise: Promise<void> | null = null;
  private musicCheckpointTimer: number | null = null;
  private musicTransitionGeneration = 0;
  private pendingTransitionAbort: AbortController | null = null;
  private ambienceContext: AmbienceContext = { season: 'spring', time: 'dawn', location: 'estate' };
  private ambienceTimer: number | null = null;
  private readonly sfxCache = new Map<string, Promise<SfxSource>>();
  private settings = loadSettings();

  constructor(options: boolean | AudioBusOptions = true) {
    if (typeof options === 'boolean') {
      this.ambienceEnabled = options;
      this.mediaHost = undefined;
      this.recordingTimeoutMs = DEFAULT_RECORDING_LOAD_TIMEOUT_MS;
      this.fixedManifest = undefined;
    } else {
      this.ambienceEnabled = options.ambienceEnabled ?? true;
      this.mediaHost = options.mediaHost;
      this.recordingTimeoutMs = options.recordingTimeoutMs ?? DEFAULT_RECORDING_LOAD_TIMEOUT_MS;
      this.fixedManifest = options.recordedManifest;
      this.startPerformance = options.startPerformance;
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);
  }

  async unlock(): Promise<void> {
    if (!this.context) this.createGraph();
    if (!this.context) return;
    if (this.context.state !== 'running') await this.context.resume();
    await this.startMusic();
    if (this.ambienceEnabled) this.startAmbience();
  }

  async setSeason(season: Season): Promise<void> {
    this.ambienceContext = { ...this.ambienceContext, season };
    this.setMusicContext({ season });
  }

  setAmbienceContext(season: Season, dayProgress: number, location: 'estate' | 'cellar'): void {
    const time = ambienceTimeAtProgress(dayProgress);
    if (season !== this.ambienceContext.season || time !== this.ambienceContext.time
      || location !== this.ambienceContext.location) this.ambienceContext = { season, time, location };
    this.setMusicContext({ season, time });
  }

  setMusicContext(update: MusicContextUpdate): void {
    const next: MusicContext = { ...this.musicContext, ...update };
    const firstContext = !this.musicContextSet;
    const changed = !sameMusicContext(next, this.musicContext);
    if (!changed && !firstContext) return;
    this.musicContext = next;
    this.musicContextSet = true;
    if (firstContext) {
      // The director owns music from the first context onward (auditions end here).
      this.manualSong = null;
      void this.startMusic().catch(() => undefined);
      return;
    }
    this.runDirector();
  }

  /** Keep the live clock running beneath the print. A slow or cancelled download
   * leaves the chamber arrangement playing, and a completed peak plays only once.
   * Recorded guardian performances already carry the complete arrangement. */
  private followGuardian(level: number, theme: string | null): void {
    const playback = this.activePlayback;
    if (!(playback instanceof ScorePlayback)) {
      this.stopPeak();
      return;
    }
    const target = guardianPeak(level, theme, playback.rule ?? null);
    if (this.peak?.theme === target && this.peak.playback === playback) return;
    this.stopPeak();
    if (!target || !this.context || !this.music) return;
    const controller = new AbortController();
    this.peak = { theme: target, controller, playback };
    void this.playPeak(target, controller, playback, this.context, this.music).catch(() => {
      if (!controller.signal.aborted) playback.deck.fadeTo(1, 0.4);
    });
  }

  private async playPeak(theme: string, controller: AbortController, playback: ScorePlayback, context: AudioContext, destination: GainNode) {
    const read = async (file: string) => {
      const response = await fetch(releaseFile('/generated/music/guardians/' + theme + '/' + file), { signal: controller.signal });
      if (!response.ok) throw new Error('Guardian audio unavailable');
      return response;
    };
    const manifest = await (await read('manifest.json')).json() as GuardianManifest;
    const { pickup, peak, rest } = manifest.sections;
    if (pickup + 1 !== peak || rest <= peak || rest >= manifest.score.loopBars) throw new Error('Invalid guardian entry');
    const deck = await StemDeck.prepare(context, destination, manifest, async file => (await read(file)).arrayBuffer(), pickup);
    if (controller.signal.aborted || !this.peak || this.activePlayback !== playback) { deck.stop(); return; }
    this.peak.deck = deck;
    const song = playback.deck.song;
    const step = playback.positionSteps();
    const next = song.barSteps.find(s => song.secondsAt(s) > song.secondsAt(step) + 0.12);
    const at = context.currentTime + (next === undefined ? song.lengthSeconds - song.secondsAt(step) + song.secondsAt(song.barSteps[1]!)
      : song.secondsAt(next) - song.secondsAt(step));
    deck.start(at, () => {
      if (!controller.signal.aborted && this.activePlayback === playback) playback.deck.fadeTo(1, 0.8);
    }, { drums: 0.52, band: 0.52, lead: 0.52, orchestra: 0.52 });
    deck.mixAtBar(rest, { drums: 0, band: 0, orchestra: 0.6, lead: 0.42 });
    playback.deck.fadeTo(0, 0.22, at);
  }

  private stopPeak(): void {
    if (!this.peak) return;
    const { controller, playback, deck } = this.peak;
    this.peak = null;
    controller.abort();
    deck?.stop();
    if (deck && this.activePlayback === playback) playback.deck.fadeTo(1, 0.45);
  }

  observeEncounter(frame: {
    defeated: boolean; interrupt: boolean; moving: boolean; intensity: number; level: number; guardian: string | null;
  }): void {
    if (!this.context || !this.mixer || this.manualSong) return;
    this.liveLevel = frame.intensity;
    this.followGuardian(frame.defeated || this.lament ? 0 : frame.level, frame.guardian);
    if (frame.defeated) {
      const now = this.musicNow();
      this.lament = true;
      this.director?.recover(now);
      const tone = this.activePlayback ? this.activePlayback.tonic : 2;
      void this.transitionToSong(this.recovery.choose(now), 0, 0.005, false, null, tone).catch(() => {
        this.lament = false;
        this.runDirector();
      });
    } else if (this.lament && this.recovery.interrupt(this.musicNow(), frame.moving, frame.interrupt)) {
      this.endLament();
    } else if (!this.lament && this.activePlayback?.rule) {
      this.activePlayback.live(this.liveLevel);
    }
  }

  private endLament(): void {
    this.lament = false;
    this.cancelPendingTransition();
    if (this.activePlayback) this.retirePlayback(this.activePlayback, 0.32);
    this.activePlayback = null;
    this.runDirector();
  }

  async playSong(name: string): Promise<void> {
    songUrl(name);
    if (this.lament) this.endLament();
    if (this.manualSong === name && this.activePlayback?.song === name) return;
    this.stopPeak();
    this.manualSong = name;
    if (!this.context || !this.mixer) return;
    const manifest = await this.loadRecordedManifest();
    if (this.manualSong !== name) return;
    const resolved = resolveCueSource(name, manifest);
    const fade = this.activePlayback === null ? MUSIC_FIRST_FADE_SECONDS : 2;
    if (resolved.source === 'recording') {
      await this.transitionToSong(name, 0, fade, false, null);
      return;
    }
    const compiled = await this.loadSong(name);
    if (this.manualSong !== name) return;
    await this.transitionToSong(name, 0, fade, compiled.source.loop !== false, null);
  }

  /** Discard scheduled and decoding recordings when their world goes away. */
  leaveSpace(): void {
    this.recorded?.stop();
  }

  emit(event: WorldSound): void {
    if (!this.recorded || (document.hidden && !this.settings.soundsInBackground)) return;
    void this.recorded.play(event).catch(() => undefined);
  }

  async playSfx(name: string, gain = 1): Promise<void> {
    if (document.hidden && !this.settings.soundsInBackground) return;
    if (!this.context || !this.sfx || !this.reverb || this.context.state !== 'running') return;
    // The scenes of a quest write only the name: `bell_1`.
    const take = /^(?:recording:)?([a-z_]+)_(\d+)$/u.exec(name);
    if (take && Object.hasOwn(takes, take[1]!)) {
      await this.recorded?.play({ action: 'detail', recording: take[1] as Recording, take: Number(take[2]), gain });
      return;
    }
    const source = await this.loadSfx(name);
    if (document.hidden && !this.settings.soundsInBackground) return;
    const output = source.bus === 'ambience' && this.ambience ? this.ambience : this.sfx;
    playSynthSfx(this.context, output, this.reverb, source, gain);
  }

  async playFootstep(surface: 'grass' | 'path' | 'cellar'): Promise<void> {
    this.emit({ action: 'step', kind: surface });
  }

  async fadeOutForNavigation(): Promise<void> {
    this.saveMusicPlayback();
    if (!this.context || this.activePlayback === null) return;
    for (const playback of [this.activePlayback, ...this.retiringPlaybacks]) playback.fadeOut(MUSIC_NAVIGATION_FADE_SECONDS);
    await new Promise<void>((resolve) => window.setTimeout(resolve, MUSIC_NAVIGATION_FADE_SECONDS * 1000));
    this.saveMusicPlayback();
  }

  stop(): void {
    this.lament = false;
    this.stopPeak();
    this.bookmarks.clear();
    this.recorded?.stop();
    this.cancelPendingTransition();
    this.persistedPlayback = null;
    this.pausedMusic = null;
    this.manualSong = null;
    this.director = null;
    this.directorStart = null;
    this.musicContextSet = false;
    if (this.directorTimer !== null) window.clearInterval(this.directorTimer);
    this.directorTimer = null;
    try { localStorage.removeItem(MUSIC_PLAYBACK_KEY); } catch { /* Storage can be disabled. */ }
    if (this.activePlayback) this.retirePlayback(this.activePlayback, MUSIC_STOP_FADE_SECONDS);
    this.activePlayback = null;
  }

  getStatus(): AudioStatus {
    let meter = 0;
    if (this.analyser) {
      const values = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteTimeDomainData(values);
      for (const value of values) meter = Math.max(meter, Math.abs(value - 128) / 128);
    }
    return {
      unlocked: this.context !== null,
      state: this.context?.state ?? 'unavailable',
      song: this.activePlayback?.song ?? null,
      source: this.activePlayback?.source ?? null,
      rule: this.manualSong === null ? this.director?.state(this.musicNow()).rule ?? null : null,
      meter,
      ambience: this.ambienceContext,
    };
  }

  getSettings(): AudioSettings { return { ...this.settings }; }

  setVolume(bus: AudioVolumeBus, value: number): void {
    const next = Math.max(0, Math.min(1, value));
    this.settings = { ...this.settings, [bus]: next };
    try { localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* Storage can be disabled. */ }
    if (bus === 'master' && this.master) this.master.gain.value = next;
    if (bus === 'music' && this.music) this.music.gain.value = next;
    if (bus !== 'master' && bus !== 'music') this.setSoundBusGains(!document.hidden || this.settings.soundsInBackground);
  }

  setBackgroundPlayback(bus: AudioBackgroundBus, enabled: boolean): void {
    const setting = bus === 'music' ? 'musicInBackground' : 'soundsInBackground';
    this.settings = { ...this.settings, [setting]: enabled };
    try { localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* Storage can be disabled. */ }
    if (document.hidden) this.applyBackgroundPlaybackPolicy();
  }

  private createGraph(): void {
    if (typeof AudioContext === 'undefined') return;
    const context = new AudioContext();
    const master = context.createGain();
    const music = context.createGain();
    const sfx = context.createGain();
    const ui = context.createGain();
    const duck = context.createGain();
    const ambience = context.createGain();
    const reverb = context.createConvolver();
    const reverbGain = context.createGain();
    const limiter = context.createDynamicsCompressor();
    const analyser = context.createAnalyser();
    master.gain.value = this.settings.master;
    music.gain.value = this.settings.music;
    sfx.gain.value = this.settings.sfx;
    ambience.gain.value = this.settings.ambience;
    ui.gain.value = this.settings.interface;
    reverb.buffer = createImpulse(context);
    reverbGain.gain.value = 0.28;
    limiter.threshold.value = -6;
    limiter.knee.value = 8;
    limiter.ratio.value = 10;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    music.connect(duck).connect(master);
    ui.connect(master);
    sfx.connect(master);
    ambience.connect(master);
    reverb.connect(reverbGain).connect(master);
    master.connect(limiter).connect(analyser).connect(context.destination);
    this.context = context;
    this.master = master;
    this.music = music;
    this.sfx = sfx;
    this.ui = ui;
    this.recorded = new RecordedSounds(context, { sfx, ambience, interface: ui }, duck);
    this.ambience = ambience;
    this.reverb = reverb;
    this.analyser = analyser;
    this.mixer = new MusicMixer(context, music);
    this.musicCheckpointTimer = window.setInterval(() => this.saveMusicPlayback(), 1_000);
  }

  private musicNow(): number {
    const now = performance.now();
    const paused = this.pausedAtMs === null ? 0 : now - this.pausedAtMs;
    return (now - this.pausedTotalMs - paused) / 1000;
  }

  private loadSong(name: string): Promise<CompiledSong> {
    let promise = this.songCache.get(name);
    if (!promise) {
      promise = loadJson<SongSource>(songUrl(name)).then(source => compileSong(arrangeForDevice(
        source, navigator.hardwareConcurrency, (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      ))).then(async song => {
        if (!this.context || !this.mixer) throw new Error('Audio context unavailable');
        await this.mixer.samples.prepare(this.context, song);
        return song;
      });
      promise.catch(() => this.songCache.delete(name));
      this.songCache.set(name, promise);
    }
    return promise;
  }

  private loadAssignment(): Promise<AudioAssignment> {
    if (this.assignment === null) {
      this.assignment = loadJson<AudioAssignment>(AUDIO_ASSIGNMENT_URL).then((assignment) => {
        this.assignmentData = assignment;
        return assignment;
      });
      this.assignment.catch(() => { this.assignment = null; });
    }
    return this.assignment;
  }

  private loadRecordedManifest(): Promise<RecordedMusicManifest | null> {
    if (this.fixedManifest !== undefined) return Promise.resolve(this.fixedManifest);
    if (this.recordedManifest === null) {
      this.recordedManifest = loadJson<RecordedMusicManifest>(RECORDED_MUSIC_MANIFEST_URL).catch(() => null);
    }
    return this.recordedManifest;
  }

  private cancelPendingTransition(): void {
    this.musicTransitionGeneration += 1;
    this.pendingTransitionAbort?.abort();
    this.pendingTransitionAbort = null;
  }

  private ruleFadeOutSeconds(ruleId: string | null): number {
    const rule = ruleId ? this.assignmentData?.rules.find((candidate) => candidate.id === ruleId) : undefined;
    return rule?.fadeOutSeconds ?? this.assignmentData?.defaults.fadeOutSeconds ?? RECORDED_CALM_FADE_OUT_SECONDS;
  }

  private isCombatRule(ruleId: string | null): boolean {
    if (ruleId === null) return false;
    return this.assignmentData?.rules.find((candidate) => candidate.id === ruleId)?.mode === 'combat';
  }

  private recordingTransitionFadeOut(previous: MusicPlayback, nextRule: string | null): number {
    if (this.lament) return RECORDED_DEFEAT_FADE_OUT_SECONDS;
    if (this.isCombatRule(nextRule)) return RECORDED_COMBAT_ENTRY_FADE_OUT_SECONDS;
    return Math.max(RECORDED_CALM_FADE_OUT_SECONDS, this.ruleFadeOutSeconds(previous.rule));
  }

  /** Start whatever owns the music: a manual audition, or the director once a context exists. */
  private async startMusic(): Promise<void> {
    if (!this.context || !this.mixer) return;
    if (this.manualSong !== null) {
      const song = this.manualSong;
      this.manualSong = null;
      await this.playSong(song);
      return;
    }
    if (!this.musicContextSet) return;
    if (this.director !== null) { this.runDirector(); return; }
    this.directorStart ??= this.startDirector().finally(() => { this.directorStart = null; });
    await this.directorStart;
  }

  private async startDirector(): Promise<void> {
    const assignment = await this.loadAssignment();
    if (this.director !== null || !this.context || this.manualSong !== null || !this.musicContextSet) return;
    const director = new MusicDirector(assignment);
    this.director = director;
    const restored = this.persistedPlayback;
    this.persistedPlayback = null;
    const now = this.musicNow();
    if (restored !== null && restored.rule !== undefined) {
      director.restore({
        rule: restored.rule,
        phase: restored.phase,
        song: restored.phase === 'playing' ? restored.song : null,
        gapRemainingSeconds: restored.gapRemainingSeconds,
      }, now);
      const state = director.state(now);
      if (state.phase === 'playing' && state.song !== null) {
        try {
          await this.transitionToSong(
            state.song,
            restored.positionSteps,
            MUSIC_FIRST_FADE_SECONDS,
            director.loops(state.rule),
            state.rule,
            undefined,
            restored.positionSeconds ?? 0,
          );
        } catch { /* The director picks something else below. */ }
      }
    }
    this.runDirector();
    this.directorTimer ??= window.setInterval(() => this.runDirector(), MUSIC_DIRECTOR_TICK_MS);
    this.saveMusicPlayback();
  }

  private runDirector(): void {
    if (this.lament || this.director === null || this.manualSong !== null || this.pausedAtMs !== null || !this.context) return;
    // The Crossing already contains the whole skirmish arrangement. Leave its
    // transport running while the player moves between calm and ordinary combat.
    if (this.activePlayback?.song === 'audition_crossing' && this.activePlayback.rule !== 'combat'
      && this.musicContext.combat && !this.musicContext.tags.some(tag => tag.startsWith('fight:'))) return;
    this.execute(this.director.update(this.musicContext, this.musicNow()));
  }

  private execute(commands: readonly MusicCommand[]): void {
    for (const command of commands) {
      if (command.type === 'play') {
        void this.transitionToSong(command.song, 0, command.fadeSeconds, command.loop, command.rule).catch(() => undefined);
      } else if (command.type === 'stop') {
        this.cancelPendingTransition();
        if (this.activePlayback) this.retirePlayback(this.activePlayback, command.fadeSeconds);
        this.activePlayback = null;
      } else {
        void this.playSting(command.song).catch(() => undefined);
      }
    }
    if (commands.length > 0) this.saveMusicPlayback();
  }

  private async relatedCue(song: string, tonic?: number): Promise<CompiledSong> {
    const original = await this.loadSong(song);
    if (tonic === undefined || tonic === markers(original).tonic || !this.context || !this.mixer) return original;
    const cue = compileSong(inKey(original.source, tonic));
    await this.mixer.samples.prepare(this.context, cue);
    return cue;
  }

  private async playSting(song: string): Promise<void> {
    if (!this.context || !this.mixer) return;
    const compiled = await this.relatedCue(song, this.activePlayback?.tonic);
    if (this.lament || !this.context || !this.mixer) return;
    const sting = new ScorePlayback(this.context, this.mixer, song, compiled, false, null);
    sting.start(0, 0.02, () => this.retirePlayback(sting, MUSIC_TAIL_SECONDS), this.context.currentTime + MUSIC_START_LATENCY_SECONDS);
    this.retiringPlaybacks.add(sting);
  }

  private async transitionToSong(
    song: string,
    positionSteps: number,
    fadeSeconds: number,
    loop: boolean,
    rule: string | null,
    tonic?: number,
    positionSeconds = 0,
    skipPhrases = false,
  ): Promise<void> {
    if (!this.context || !this.mixer || !this.music) return;
    this.pausedMusic = null;
    this.cancelPendingTransition();
    const generation = this.musicTransitionGeneration;
    const abort = new AbortController();
    this.pendingTransitionAbort = abort;

    const manifest = await this.loadRecordedManifest();
    if (generation !== this.musicTransitionGeneration || !this.context || !this.mixer || !this.music) return;
    const resolved = resolveCueSource(song, manifest);

    if (resolved.source === 'recording') {
      if (!skipPhrases && this.startPerformance) {
        try {
          const performance = await this.startPerformance({
            context: this.context, destination: this.music, entry: resolved.entry, song, loop, rule,
            position: positionSeconds, intensity: this.liveLevel, fade: fadeSeconds,
            signal: abort.signal, timeoutMs: this.recordingTimeoutMs,
            ended: () => { if (performance) this.onMusicEnded(performance); },
            failed: seconds => {
              if (!performance || this.activePlayback !== performance || generation !== this.musicTransitionGeneration) return;
              void this.transitionToSong(song, 0, 0.25, loop, rule, tonic, seconds, true).catch(() => undefined);
            },
          });
          if (abort.signal.aborted || generation !== this.musicTransitionGeneration || !this.context) {
            performance?.dispose();
            return;
          }
          if (performance) {
            const previous = this.activePlayback;
            if (previous) this.retirePlayback(previous, this.recordingTransitionFadeOut(previous, rule));
            this.activePlayback = performance;
            if (rule) performance.live(this.liveLevel);
            this.saveMusicPlayback();
            return;
          }
        } catch {
          if (abort.signal.aborted || generation !== this.musicTransitionGeneration) return;
          // Keep the MP3 and tracker fallbacks on browsers without Opus support.
        }
      }
      let recording: RecordedPlayback | null = null;
      try {
        recording = await RecordedPlayback.prepare({
          context: this.context,
          destination: this.music,
          ...(this.mediaHost === undefined ? {} : { host: this.mediaHost }),
          song,
          entry: resolved.entry,
          url: resolved.url,
          loop,
          rule,
          timeoutMs: this.recordingTimeoutMs,
          signal: abort.signal,
        });
        if (generation !== this.musicTransitionGeneration || !this.context || !this.music) {
          recording.dispose();
          return;
        }
        // A saved position in a long arrangement can exceed its fallback file.
        const resume = positionSeconds < resolved.entry.durationSeconds ? positionSeconds : 0;
        await recording.start(resume, fadeSeconds, () => this.onMusicEnded(recording!));
        if (generation !== this.musicTransitionGeneration || !this.context) {
          recording.dispose();
          return;
        }
        const previous = this.activePlayback;
        if (previous) this.retirePlayback(previous, skipPhrases ? fadeSeconds : this.recordingTransitionFadeOut(previous, rule));
        this.activePlayback = recording;
        this.saveMusicPlayback();
        return;
      } catch {
        recording?.dispose();
        if (abort.signal.aborted || generation !== this.musicTransitionGeneration) return;
        // Recording unavailable, timed out or undecodable: fall back to the score below.
      }
    }

    const scoreName = resolved.source === 'recording' ? resolved.entry.fallbackScore : song;
    let compiled: CompiledSong;
    let pickup: CompiledSong | null = null;
    try {
      const cue = await this.relatedCue(scoreName, tonic);
      if (generation !== this.musicTransitionGeneration || !this.context || !this.mixer) return;
      compiled = rule && rule !== 'title' && rule !== 'camp' ? withTension(cue) : cue;
      const previous = this.activePlayback;
      // The bridge's notes depend on the two keys, not the exit time. Decode
      // first, then choose the actual downbeat from the running audio clock.
      if (previous instanceof ScorePlayback && (rule !== null || this.lament)) {
        pickup = bridge(planJoin(previous.deck.song, compiled, 0, rule === 'combat' ? 'combat' : markers(compiled).exit), compiled);
      }
      if (compiled !== cue) await this.mixer.samples.prepare(this.context, compiled);
      if (pickup) await this.mixer.samples.prepare(this.context, pickup);
    } catch (error) {
      // A failed zone must release its director slot, even on a looping rule.
      // Ignore stale requests so they cannot end a newer successful transition.
      if (rule && generation === this.musicTransitionGeneration) {
        this.director?.pieceEnded(this.musicNow());
        if (this.activePlayback) this.retirePlayback(this.activePlayback, 0.6);
        this.activePlayback = null;
      }
      throw error;
    }
    if (generation !== this.musicTransitionGeneration || !this.context || !this.mixer) return;
    const previous = this.activePlayback;
    const playback = new ScorePlayback(this.context, this.mixer, song, compiled, loop, rule);
    const now = this.context.currentTime;
    let start = now + MUSIC_START_LATENCY_SECONDS;
    let entry = positionSteps;
    if (previous instanceof ScorePlayback && (rule !== null || this.lament)) {
      const from = previous.deck.song;
      const join = planJoin(from, compiled, previous.positionSteps(), rule === 'combat' ? 'combat' : markers(compiled).exit);
      const exit = now + join.wait;
      if (previous.rule && markers(from).exit === 'calm') {
        this.bookmarks.set(previous.song, join.exit >= from.lengthSteps ? 0 : join.exit);
      }
      if (pickup) {
        const link = new ScorePlayback(this.context, this.mixer, pickup.source.name, pickup, false, null);
        this.retiringPlaybacks.add(link);
        link.start(0, 0.01, () => this.retirePlayback(link, 0.5), exit);
      }
      this.retirePlayback(previous, this.lament ? 0.034 : 0.24, exit);
      start = exit + join.lead;
      entry = positionSteps || (rule !== 'combat' ? this.bookmarks.get(song) : undefined) || join.entry;
      fadeSeconds = Math.min(0.085, fadeSeconds);
    } else if (previous) {
      const fadeOut = previous.source === 'recording'
        ? this.recordingTransitionFadeOut(previous, rule)
        : fadeSeconds;
      this.retirePlayback(previous, fadeOut);
    }
    this.activePlayback = playback;
    playback.start(entry, fadeSeconds, () => this.onMusicEnded(playback), start);
    if (rule) playback.live(this.liveLevel);
    this.saveMusicPlayback();
  }

  private retirePlayback(playback: MusicPlayback, fadeSeconds: number, at = this.context?.currentTime ?? 0): void {
    if (this.peak?.playback === playback) this.stopPeak();
    playback.fadeOut(fadeSeconds, at);
    this.retiringPlaybacks.add(playback);
    const existing = this.retiringTimers.get(playback);
    if (existing !== undefined) window.clearTimeout(existing);
    const delay = Math.max(0, at - (this.context?.currentTime ?? 0));
    const timer = window.setTimeout(() => {
      this.retiringTimers.delete(playback);
      this.retiringPlaybacks.delete(playback);
      playback.dispose();
    }, (delay + fadeSeconds) * 1000 + 100);
    this.retiringTimers.set(playback, timer);
  }

  private onMusicEnded(playback: MusicPlayback): void {
    if (this.activePlayback !== playback) return;
    if (playback.compiledScore && markers(playback.compiledScore).exit === 'death') this.lament = false;
    this.bookmarks.delete(playback.song);
    this.activePlayback = null;
    // Let tracker notes/reverb ring out; recorded performances already carry their own tail.
    this.retirePlayback(playback, playback.source === 'recording' ? RECORDED_ENDING_TAIL_SECONDS : MUSIC_TAIL_SECONDS);
    if (playback.rule !== null) this.director?.pieceEnded(this.musicNow());
    this.saveMusicPlayback();
  }

  private saveMusicPlayback(): void {
    if (this.director === null || this.manualSong !== null) return;
    const now = this.musicNow();
    const state = this.director.state(now);
    if (state.rule === null || state.phase === 'idle') return;
    const paused = this.pausedMusic;
    const active = this.activePlayback;
    let playback: PersistedMusicPlayback;
    if (state.phase === 'playing' && state.song !== null) {
      const positionSteps = paused?.song === state.song ? paused.positionSteps
        : active?.song === state.song ? active.positionSteps() : 0;
      const positionSeconds = paused?.song === state.song ? paused.positionSeconds
        : active?.song === state.song && active.source === 'recording' ? active.positionSeconds() : undefined;
      playback = {
        version: 2,
        song: state.song,
        phase: 'playing',
        positionSteps,
        ...(positionSeconds !== undefined && positionSeconds > 0 ? { positionSeconds } : {}),
        gapRemainingSeconds: 0,
        rule: state.rule,
      };
    } else {
      playback = { version: 2, song: '', phase: 'gap', positionSteps: 0, gapRemainingSeconds: state.gapRemainingSeconds, rule: state.rule };
    }
    try { localStorage.setItem(MUSIC_PLAYBACK_KEY, JSON.stringify(playback)); } catch { /* Storage can be disabled. */ }
  }

  private loadSfx(name: string): Promise<SfxSource> {
    let promise = this.sfxCache.get(name);
    if (!promise) {
      promise = loadJson<SfxSource>(releaseFile(`/generated/sfx/${name}.sfx.json`));
      promise.catch(() => this.sfxCache.delete(name));
      this.sfxCache.set(name, promise);
    }
    return promise;
  }

  private startAmbience(): void {
    if (this.ambienceTimer !== null) return;
    const schedule = (): void => {
      void Promise.all(AMBIENCE_NAMES.map(async (name) => [name, await this.loadSfx(name)] as const)).then((sources) => {
        const eligible = sources.filter(([, source]) => isAmbienceEligible(source, this.ambienceContext));
        const choice = eligible[Math.floor(Math.random() * eligible.length)];
        const [name, source] = choice ?? ['wind_gust', null];
        if (source && Math.random() <= (source.schedule?.probability ?? 1)) void this.playSfx(name);
        const range = source?.schedule?.intervalSeconds ?? [3, 5];
        const delay = (range[0] + Math.random() * (range[1] - range[0])) * 1000;
        this.ambienceTimer = window.setTimeout(schedule, delay);
      });
    };
    this.ambienceTimer = window.setTimeout(schedule, 1200);
  }

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.saveMusicPlayback();
      this.applyBackgroundPlaybackPolicy();
      return;
    }
    void this.restoreForegroundPlayback();
  };

  private applyBackgroundPlaybackPolicy(): void {
    if (!this.context) return;
    if (!this.settings.musicInBackground) this.pauseMusicForBackground();
    if (!this.settings.soundsInBackground) {
      this.leaveSpace();
      this.setSoundBusGains(false);
    }
    if (!this.settings.musicInBackground && !this.settings.soundsInBackground
      && this.context.state === 'running') {
      this.contextSuspendedForBackground = true;
      this.backgroundSuspendPromise = this.context.suspend().catch(() => undefined);
    }
  }

  private pauseMusicForBackground(): void {
    this.stopPeak();
    if (this.pausedAtMs !== null) return;
    this.pausedAtMs = performance.now();
    const active = this.activePlayback;
    if (active !== null) {
      // Remember the position and release the deck (including media buffers) while hidden.
      this.pausedMusic = {
        song: active.song,
        positionSteps: active.positionSteps(),
        positionSeconds: active.positionSeconds(),
        loop: active.loop,
        rule: active.rule,
      };
      this.cancelPendingTransition();
      this.activePlayback = null;
      active.dispose();
    } else {
      this.cancelPendingTransition();
    }
    for (const timer of this.retiringTimers.values()) window.clearTimeout(timer);
    this.retiringTimers.clear();
    for (const playback of this.retiringPlaybacks) playback.dispose();
    this.retiringPlaybacks.clear();
  }

  private async restoreForegroundPlayback(): Promise<void> {
    if (!this.context) return;
    const shouldFadeMaster = this.contextSuspendedForBackground;
    if (this.backgroundSuspendPromise !== null) await this.backgroundSuspendPromise;
    this.backgroundSuspendPromise = null;
    if (this.contextSuspendedForBackground && this.context.state !== 'running') await this.context.resume();
    this.contextSuspendedForBackground = false;
    this.setSoundBusGains(true);
    if (shouldFadeMaster && this.master) {
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(0.0001, now);
      this.master.gain.linearRampToValueAtTime(this.settings.master, now + 1);
    }
    if (this.pausedAtMs !== null) {
      this.pausedTotalMs += performance.now() - this.pausedAtMs;
      this.pausedAtMs = null;
    }
    const paused = this.pausedMusic;
    try {
      if (paused !== null) {
        await this.transitionToSong(paused.song, paused.positionSteps, 1, paused.loop, paused.rule, undefined, paused.positionSeconds);
      }
    } catch { /* A later unlock gesture retries playback. */ }
    // Context changes while hidden (e.g. night fell) are applied now.
    this.runDirector();
  }

  private setSoundBusGains(enabled: boolean): void {
    if (this.sfx) this.sfx.gain.value = enabled ? this.settings.sfx : 0;
    if (this.ambience) this.ambience.gain.value = enabled ? this.settings.ambience : 0;
    if (this.ui) this.ui.gain.value = enabled ? this.settings.interface : 0;
  }

  private readonly onPageHide = (): void => { this.saveMusicPlayback(); };
}

export class NullAudioBus implements GameAudio {
  async unlock(): Promise<void> {}
  async setSeason(): Promise<void> {}
  setAmbienceContext(): void {}
  setMusicContext(): void {}
  async playSong(): Promise<void> {}
  async playSfx(): Promise<void> {}
  async playFootstep(): Promise<void> {}
  async fadeOutForNavigation(): Promise<void> {}
  stop(): void {}
  getStatus(): AudioStatus { return { unlocked: false, state: 'unavailable', song: null, rule: null, meter: 0, ambience: { season: 'spring', time: 'dawn', location: 'estate' } }; }
  getSettings(): AudioSettings { return DEFAULT_AUDIO_SETTINGS; }
  setVolume(): void {}
  setBackgroundPlayback(): void {}
}
