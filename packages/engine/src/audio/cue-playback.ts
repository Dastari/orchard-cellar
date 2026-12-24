import { releaseFile } from '@orchard/ui/release-file';
import type { CompiledSong } from './sequencer.js';
import { MusicMixer, type MusicDeck } from './music-synth.js';
import { Sequencer } from './sequencer.js';
import { markers, planJoin } from './transitions.js';

export const RECORDED_MUSIC_FORMAT = 'orchard-recorded-music-v1';
export const DEFAULT_RECORDING_LOAD_TIMEOUT_MS = 4_000;
const RECORDING_FILE_PATTERN = /^[a-z0-9_]+\.mp3$/u;
const RECORDING_CUE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/u;
const LOOP_MONITOR_INTERVAL_MS = 100;
const LOOP_PRELOAD_LEAD_SECONDS = 3;
const CROSSFADE_CURVE_SAMPLES = 32;

/**
 * How a cue is rendered. The music director works only with cue names;
 * playback engines (`recording`, `score`, or a future note-data engine such as
 * Soundplan) are swapped behind this interface.
 */
export type CueSource = 'recording' | 'score';

export interface RecordedCueLoop {
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly crossfadeSeconds: number;
}

export interface RecordedCueEntry {
  readonly file: string;
  readonly fallbackScore: string;
  readonly durationSeconds: number;
  readonly tonic: number;
  readonly minor: boolean;
  readonly integratedLufs?: number;
  readonly truePeakDbtp?: number;
  readonly loop?: RecordedCueLoop;
}

export interface RecordedMusicManifest {
  readonly format: typeof RECORDED_MUSIC_FORMAT;
  readonly cues: Readonly<Record<string, RecordedCueEntry>>;
}

export type ResolvedCue =
  | { readonly source: 'recording'; readonly cue: string; readonly entry: RecordedCueEntry; readonly url: string }
  | { readonly source: 'score'; readonly cue: string };

/** Resolve whether a cue should play from an approved recording or the tracker score. */
export function resolveCueSource(
  cue: string,
  manifest: RecordedMusicManifest | null,
  base?: string,
): ResolvedCue {
  if (manifest !== null && Object.hasOwn(manifest.cues, cue)) {
    const entry = manifest.cues[cue];
    if (entry !== undefined && RECORDING_FILE_PATTERN.test(entry.file)) {
      const url = base === undefined
        ? releaseFile(`/generated/music/recordings/${entry.file}`)
        : releaseFile(base + entry.file);
      return { source: 'recording', cue, entry, url };
    }
  }
  return { source: 'score', cue };
}

/** Structural validation for `packages/assets/music/recordings/manifest.json`. */
export function validateRecordedMusicManifest(value: unknown, knownScores: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  const isRecord = (candidate: unknown): candidate is Record<string, unknown> =>
    typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);
  if (!isRecord(value) || value['format'] !== RECORDED_MUSIC_FORMAT) {
    return [`recorded music manifest must declare format ${RECORDED_MUSIC_FORMAT}`];
  }
  const cues = value['cues'];
  if (!isRecord(cues)) return ['recorded music manifest cues missing'];
  for (const [cue, raw] of Object.entries(cues)) {
    if (!RECORDING_CUE_PATTERN.test(cue)) errors.push(`${cue}: invalid cue id`);
    if (!isRecord(raw)) { errors.push(`${cue}: entry must be an object`); continue; }
    if (typeof raw['file'] !== 'string' || !RECORDING_FILE_PATTERN.test(raw['file'])) errors.push(`${cue}: invalid recording file`);
    if (typeof raw['fallbackScore'] !== 'string' || !knownScores.has(raw['fallbackScore'])) {
      errors.push(`${cue}: unknown fallbackScore ${String(raw['fallbackScore'])}`);
    }
    const duration = raw['durationSeconds'];
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) errors.push(`${cue}: invalid durationSeconds`);
    const tonic = raw['tonic'];
    if (typeof tonic !== 'number' || !Number.isInteger(tonic) || tonic < 0 || tonic > 11) errors.push(`${cue}: invalid tonic`);
    if (typeof raw['minor'] !== 'boolean') errors.push(`${cue}: minor must be boolean`);
    if (raw['loop'] !== undefined) {
      const loop = raw['loop'];
      if (!isRecord(loop)
        || typeof loop['startSeconds'] !== 'number' || !Number.isFinite(loop['startSeconds'])
        || typeof loop['endSeconds'] !== 'number' || !Number.isFinite(loop['endSeconds'])
        || typeof loop['crossfadeSeconds'] !== 'number' || !Number.isFinite(loop['crossfadeSeconds'])) {
        errors.push(`${cue}: invalid loop specification`);
      } else {
        const start = loop['startSeconds'];
        const end = loop['endSeconds'];
        const crossfade = loop['crossfadeSeconds'];
        if (start < 0 || end <= start || (typeof duration === 'number' && end > duration)
          || crossfade <= 0 || end - start <= crossfade * 2) {
          errors.push(`${cue}: loop range or crossfade is out of bounds`);
        }
      }
    }
  }
  return errors;
}

/** Uniform playback contract owned by `AudioBus`, regardless of whether the cue is a recording or a score. */
export interface MusicPlayback {
  readonly source: CueSource;
  readonly song: string;
  readonly loop: boolean;
  readonly rule: string | null;
  /** Tonic pitch class (0–11) for transposing stingers or defeat laments. */
  readonly tonic: number;
  /** Underlying compiled score for score-based decks; null for recordings. */
  readonly compiledScore: CompiledSong | null;
  positionSteps(): number;
  positionSeconds(): number;
  live(level: number): void;
  fadeOut(seconds: number, at?: number): void;
  dispose(): void;
}

/** One tracker score playing on its own deck (so two can cross-fade). */
export class ScorePlayback implements MusicPlayback {
  readonly source: CueSource = 'score';
  readonly deck: MusicDeck;
  readonly sequencer: Sequencer;
  readonly tonic: number;
  readonly compiledScore: CompiledSong;
  private liveLevel: number | null = null;
  private startAt = 0;

  constructor(
    private readonly context: AudioContext,
    mixer: MusicMixer,
    readonly song: string,
    compiled: CompiledSong,
    readonly loop: boolean,
    readonly rule: string | null,
  ) {
    this.compiledScore = compiled;
    this.tonic = markers(compiled).tonic;
    this.deck = mixer.createDeck(compiled);
    this.sequencer = new Sequencer({
      currentTime: () => context.currentTime,
      setIntensity: (level, at, beat) => this.deck.setIntensity(this.liveLevel ?? level, at, beat),
      playVoice: (voice) => this.deck.playVoice(voice),
      setInterval: (callback, milliseconds) => window.setInterval(callback, milliseconds),
      clearInterval: (handle) => window.clearInterval(handle as number),
    });
  }

  start(fromStep: number, fadeSeconds: number, onEnded: () => void, at: number): void {
    this.startAt = at;
    this.deck.fadeTo(1, fadeSeconds, at, 0);
    this.sequencer.start(this.deck.song, { at, fromStep, loop: this.loop, onEnded });
  }

  positionSteps(): number { return this.sequencer.positionSteps(); }

  positionSeconds(): number {
    return this.deck.song.secondsAt(this.positionSteps());
  }

  live(level: number): void {
    if (level === this.liveLevel) return;
    this.liveLevel = level;
    const song = this.deck.song;
    const now = this.context.currentTime;
    const step = this.positionSteps();
    const next = planJoin(song, song, step, 'combat');
    const at = now <= this.startAt ? this.startAt : now + next.wait;
    const beat = song.secondsAt(next.exit) - song.secondsAt(next.exit - song.beatAt(step));
    this.deck.setIntensity(level, at, beat, true);
  }

  fadeOut(seconds: number, at = this.context.currentTime): void {
    this.deck.fadeTo(0, seconds, at, at > this.startAt ? 1 : 0);
  }

  dispose(): void {
    this.sequencer.stop();
    this.deck.dispose();
  }
}

export interface RecordedMediaHost {
  createAudio(url: string): HTMLAudioElement;
  createMediaElementSource(context: AudioContext, element: HTMLAudioElement): AudioNode;
  setInterval(callback: () => void, milliseconds: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(callback: () => void, milliseconds: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const defaultRecordedMediaHost: RecordedMediaHost = {
  createAudio(url: string): HTMLAudioElement {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.src = url;
    return audio;
  },
  createMediaElementSource(context: AudioContext, element: HTMLAudioElement): AudioNode {
    return context.createMediaElementSource(element);
  },
  setInterval: (callback, milliseconds) => window.setInterval(callback, milliseconds),
  clearInterval: (handle) => window.clearInterval(handle as number),
  setTimeout: (callback, milliseconds) => window.setTimeout(callback, milliseconds),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

/** Release decoder and network buffers held by a media element. */
export function unloadMediaElement(element: HTMLAudioElement): void {
  try { element.pause(); } catch { /* Already paused. */ }
  try {
    element.removeAttribute('src');
    element.load();
  } catch { /* Non-DOM test stubs may omit removeAttribute/load. */ }
}

function equalPowerCurve(direction: 'in' | 'out'): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(CROSSFADE_CURVE_SAMPLES);
  for (let i = 0; i < CROSSFADE_CURVE_SAMPLES; i += 1) {
    const phase = (i / (CROSSFADE_CURVE_SAMPLES - 1)) * (Math.PI / 2);
    curve[i] = direction === 'in' ? Math.sin(phase) : Math.cos(phase);
  }
  return curve;
}

function applyFadeCurve(param: AudioParam, direction: 'in' | 'out', at: number, seconds: number): void {
  const duration = Math.max(0.01, seconds);
  param.cancelScheduledValues(at);
  if (typeof param.setValueCurveAtTime === 'function') {
    param.setValueCurveAtTime(equalPowerCurve(direction), at, duration);
    return;
  }
  param.setValueAtTime(direction === 'in' ? 0 : 1, at);
  param.linearRampToValueAtTime(direction === 'in' ? 1 : 0, at + duration);
}

interface MediaSlot {
  readonly element: HTMLAudioElement;
  readonly source: AudioNode;
  readonly gain: GainNode;
  readonly cleanupListeners: () => void;
  ready: boolean;
}

function waitForAudioReady(
  element: HTMLAudioElement,
  host: RecordedMediaHost,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error('Recording load aborted'));
  if (element.error) return Promise.reject(new Error('Recording decode error'));
  if (element.readyState >= 2 && Number.isFinite(element.duration) && element.duration > 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: unknown = null;
    const done = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer !== null) host.clearTimeout(timer);
      element.removeEventListener('canplay', onReady);
      element.removeEventListener('loadeddata', onReady);
      element.removeEventListener('error', onError);
      signal.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onReady = () => {
      if (element.error) { done(new Error('Recording decode error')); return; }
      if (element.readyState >= 2 && (!Number.isFinite(element.duration) || element.duration > 0)) {
        done();
      }
    };
    const onError = () => done(new Error('Recording failed to load or decode'));
    const onAbort = () => done(new Error('Recording load aborted'));
    element.addEventListener('canplay', onReady);
    element.addEventListener('loadeddata', onReady);
    element.addEventListener('error', onError);
    signal.addEventListener('abort', onAbort, { once: true });
    timer = host.setTimeout(() => done(new Error('Recording load timed out')), timeoutMs);
  });
}

/**
 * Streams a recorded piece through a browser HTMLAudioElement routed into the
 * existing Web Audio music bus. Keeps only the active element (and a brief
 * second element during a custom loop crossfade) alive so mobile devices do not
 * hold whole decoded PCM songs in memory.
 */
export class RecordedPlayback implements MusicPlayback {
  readonly source: CueSource = 'recording';
  readonly tonic: number;
  readonly compiledScore: CompiledSong | null = null;
  private readonly deckGain: GainNode;
  private activeSlot: MediaSlot | null = null;
  private nextSlot: MediaSlot | null = null;
  private readonly fadingSlots = new Set<MediaSlot>();
  private readonly pendingTimers = new Set<unknown>();
  private loopMonitor: unknown = null;
  private crossfading = false;
  private fadingOut = false;
  private disposed = false;
  private onEnded: (() => void) | null = null;

  private constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
    private readonly host: RecordedMediaHost,
    readonly song: string,
    readonly entry: RecordedCueEntry,
    private readonly url: string,
    readonly loop: boolean,
    readonly rule: string | null,
    initialElement: HTMLAudioElement,
  ) {
    this.tonic = entry.tonic;
    this.deckGain = context.createGain();
    this.deckGain.gain.value = 0;
    this.deckGain.connect(destination);
    this.activeSlot = this.attachSlot(initialElement, 1, true);
  }

  static async prepare(options: {
    readonly context: AudioContext;
    readonly destination: AudioNode;
    readonly host?: RecordedMediaHost;
    readonly song: string;
    readonly entry: RecordedCueEntry;
    readonly url: string;
    readonly loop: boolean;
    readonly rule: string | null;
    readonly timeoutMs?: number;
    readonly signal: AbortSignal;
  }): Promise<RecordedPlayback> {
    const host = options.host ?? defaultRecordedMediaHost;
    const element = host.createAudio(options.url);
    try {
      await waitForAudioReady(element, host, options.timeoutMs ?? DEFAULT_RECORDING_LOAD_TIMEOUT_MS, options.signal);
      if (options.signal.aborted) throw new Error('Recording load aborted');
      return new RecordedPlayback(
        options.context,
        options.destination,
        host,
        options.song,
        options.entry,
        options.url,
        options.loop,
        options.rule,
        element,
      );
    } catch (error) {
      unloadMediaElement(element);
      throw error;
    }
  }

  private attachSlot(element: HTMLAudioElement, initialGain: number, ready: boolean): MediaSlot {
    element.volume = 1;
    element.muted = false;
    const source = this.host.createMediaElementSource(this.context, element);
    const gain = this.context.createGain();
    gain.gain.value = initialGain;
    source.connect(gain);
    gain.connect(this.deckGain);
    const onEnded = () => this.handleSlotEnded(slot);
    const onError = () => {
      if (this.activeSlot === slot && !this.disposed) this.handleSlotEnded(slot);
    };
    element.addEventListener('ended', onEnded);
    element.addEventListener('error', onError);
    const slot: MediaSlot = {
      element,
      source,
      gain,
      ready,
      cleanupListeners: () => {
        element.removeEventListener('ended', onEnded);
        element.removeEventListener('error', onError);
      },
    };
    return slot;
  }

  private disposeSlot(slot: MediaSlot): void {
    slot.cleanupListeners();
    try { slot.source.disconnect(); } catch { /* Already disconnected. */ }
    try { slot.gain.disconnect(); } catch { /* Already disconnected. */ }
    unloadMediaElement(slot.element);
  }

  async start(fromSeconds: number, fadeSeconds: number, onEnded: () => void, at = this.context.currentTime): Promise<void> {
    if (this.disposed || this.activeSlot === null) return;
    this.onEnded = onEnded;
    const element = this.activeSlot.element;
    const customLoop = this.loop && this.entry.loop !== undefined;
    element.loop = this.loop && !customLoop;
    const limit = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : this.entry.durationSeconds;
    const clampedStart = Math.max(0, Math.min(Math.max(0, limit - 0.5), fromSeconds));
    if (clampedStart > 0) {
      try { element.currentTime = clampedStart; } catch { /* Seek ignored if not yet seekable. */ }
    }
    const now = Math.max(this.context.currentTime, at);
    this.deckGain.gain.cancelScheduledValues(now);
    if (fadeSeconds <= 0.01) {
      this.deckGain.gain.setValueAtTime(1, now);
    } else {
      this.deckGain.gain.setValueAtTime(0, now);
      this.deckGain.gain.linearRampToValueAtTime(1, now + fadeSeconds);
    }
    await element.play();
    if (this.disposed) { unloadMediaElement(element); return; }
    if (customLoop) this.startLoopMonitor();
  }

  private startLoopMonitor(): void {
    if (this.loopMonitor !== null || this.entry.loop === undefined) return;
    this.loopMonitor = this.host.setInterval(() => this.checkCustomLoop(), LOOP_MONITOR_INTERVAL_MS);
  }

  private stopLoopMonitor(): void {
    if (this.loopMonitor !== null) {
      this.host.clearInterval(this.loopMonitor);
      this.loopMonitor = null;
    }
  }

  private checkCustomLoop(): void {
    const loop = this.entry.loop;
    if (this.disposed || this.fadingOut || !this.loop || loop === undefined || this.activeSlot === null) return;
    const pos = this.activeSlot.element.currentTime;
    const crossfadeStart = loop.endSeconds - loop.crossfadeSeconds;
    const preloadAt = Math.max(loop.startSeconds + 1, crossfadeStart - LOOP_PRELOAD_LEAD_SECONDS);
    if (pos >= preloadAt && this.nextSlot === null && !this.crossfading) {
      this.prepareNextLoopSlot(loop.startSeconds);
    }
    if (pos >= crossfadeStart && !this.crossfading && this.nextSlot !== null && this.nextSlot.ready) {
      this.triggerLoopCrossfade(loop);
    }
  }

  private prepareNextLoopSlot(startSeconds: number): void {
    const element = this.host.createAudio(this.url);
    element.loop = false;
    const slot = this.attachSlot(element, 0, element.readyState >= 2);
    this.nextSlot = slot;
    const markReady = () => {
      if (this.disposed || this.nextSlot !== slot) return;
      try { element.currentTime = startSeconds; } catch { /* Seek will retry at play. */ }
      slot.ready = true;
    };
    if (slot.ready) {
      markReady();
      return;
    }
    const onCanPlay = () => {
      element.removeEventListener('canplay', onCanPlay);
      element.removeEventListener('loadeddata', onCanPlay);
      markReady();
    };
    element.addEventListener('canplay', onCanPlay);
    element.addEventListener('loadeddata', onCanPlay);
  }

  private triggerLoopCrossfade(loop: RecordedCueLoop): void {
    const outgoing = this.activeSlot;
    const incoming = this.nextSlot;
    if (outgoing === null || incoming === null || this.disposed || this.fadingOut) return;
    this.crossfading = true;
    this.nextSlot = null;
    try {
      if (Math.abs(incoming.element.currentTime - loop.startSeconds) > 0.25) {
        incoming.element.currentTime = loop.startSeconds;
      }
    } catch { /* Ignore seek errors on stub elements. */ }
    const playPromise = incoming.element.play();
    const startCrossfade = () => {
      if (this.disposed) { this.disposeSlot(incoming); return; }
      const now = this.context.currentTime;
      applyFadeCurve(outgoing.gain.gain, 'out', now, loop.crossfadeSeconds);
      applyFadeCurve(incoming.gain.gain, 'in', now, loop.crossfadeSeconds);
      this.activeSlot = incoming;
      this.fadingSlots.add(outgoing);
      const timer = this.host.setTimeout(() => {
        this.pendingTimers.delete(timer);
        this.fadingSlots.delete(outgoing);
        this.disposeSlot(outgoing);
        this.crossfading = false;
      }, Math.ceil((loop.crossfadeSeconds + 0.15) * 1000));
      this.pendingTimers.add(timer);
    };
    if (playPromise && typeof playPromise.then === 'function') {
      void playPromise.then(startCrossfade, () => {
        this.crossfading = false;
        this.disposeSlot(incoming);
      });
    } else {
      startCrossfade();
    }
  }

  private handleSlotEnded(slot: MediaSlot): void {
    if (this.disposed || this.activeSlot !== slot) return;
    // Fallback if a looping cue reached the natural end before crossfade prepared.
    if (this.loop && !this.fadingOut && this.entry.loop !== undefined) {
      try { slot.element.currentTime = this.entry.loop.startSeconds; } catch { /* Ignore. */ }
      void slot.element.play().catch(() => undefined);
      return;
    }
    this.stopLoopMonitor();
    const callback = this.onEnded;
    this.onEnded = null;
    callback?.();
  }

  positionSteps(): number { return 0; }

  positionSeconds(): number {
    const pos = this.activeSlot?.element.currentTime ?? 0;
    return Number.isFinite(pos) && pos >= 0 ? pos : 0;
  }

  live(): void {
    // Whole recorded performances keep their authored dynamics without live layer rides.
  }

  fadeOut(seconds: number, at = this.context.currentTime): void {
    if (this.disposed) return;
    this.fadingOut = true;
    this.stopLoopMonitor();
    if (this.nextSlot !== null) {
      this.disposeSlot(this.nextSlot);
      this.nextSlot = null;
    }
    const start = Math.max(this.context.currentTime, at);
    const current = Math.max(0, Math.min(1, this.deckGain.gain.value));
    this.deckGain.gain.cancelScheduledValues(start);
    this.deckGain.gain.setValueAtTime(current, start);
    this.deckGain.gain.linearRampToValueAtTime(0, start + Math.max(0.02, seconds));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onEnded = null;
    this.stopLoopMonitor();
    for (const timer of this.pendingTimers) this.host.clearTimeout(timer);
    this.pendingTimers.clear();
    if (this.activeSlot !== null) {
      this.disposeSlot(this.activeSlot);
      this.activeSlot = null;
    }
    if (this.nextSlot !== null) {
      this.disposeSlot(this.nextSlot);
      this.nextSlot = null;
    }
    for (const slot of this.fadingSlots) this.disposeSlot(slot);
    this.fadingSlots.clear();
    try { this.deckGain.disconnect(); } catch { /* Already disconnected. */ }
  }
}
