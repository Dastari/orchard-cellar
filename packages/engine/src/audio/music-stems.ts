import { decodeClip } from './decode.js';
import { compileSong } from './sequencer.js';
import type { SongSource } from './types.js';

const layers = ['drums', 'band', 'orchestra', 'lead'] as const;
type Layer = typeof layers[number];
export type StemMix = Partial<Record<Layer, number>>;

interface Section {
  readonly startBar: number;
  readonly endBar: number;
  readonly files: Readonly<Partial<Record<Layer, string>>>;
}

export interface StemManifest {
  readonly sampleRate: number;
  readonly score: SongSource;
  readonly chunks: readonly Section[];
}

/** Only a matching encounter and live chamber arrangement can authorize a printed peak. */
export function guardianPeak(level: number, theme: string | null, rule: string | null) {
  if (level !== 4) return null;
  if (theme === 'cave' && rule === 'cavern_guardian') return theme;
  if (theme === 'volcanic' && rule === 'caldera_guardian') return theme;
  if (theme === 'dungeon' && rule === 'crypt_guardian') return theme;
  return null;
}

export interface GuardianManifest extends StemManifest {
  readonly sections: { readonly pickup: number; readonly peak: number; readonly rest: number };
}

type Reader = (file: string, signal: AbortSignal) => Promise<ArrayBuffer>;
type Buffers = Map<Layer, AudioBuffer>;

/**
 * One pass of a printed arrangement. Cut all tracks at round(rate * secondsAt(bar))
 * in one continuous render, preserving the room and compressor across cuts. Feed
 * the music destination directly so the mix doesn't traverse the live amps again.
 */
export class StemDeck {
  readonly song;
  private readonly output: GainNode;
  private readonly strips = new Map<Layer, GainNode>();
  private readonly active = new Set<AudioBufferSourceNode>();
  private readonly abort = new AbortController();
  private first: Buffers | undefined;
  private origin?: number;
  private readonly index: number;
  private lastBar = -1;

  private constructor(
    private readonly context: BaseAudioContext,
    destination: AudioNode,
    private readonly manifest: StemManifest,
    private readonly read: Reader,
    private readonly fromBar: number,
  ) {
    this.song = compileSong(manifest.score);
    let next = 0;
    for (const chunk of manifest.chunks) {
      if (chunk.startBar !== next || !Number.isSafeInteger(chunk.endBar) || chunk.endBar <= next ||
        !layers.some(k => chunk.files[k]) ||
        Object.entries(chunk.files).some(([k, file]) => !layers.includes(k as Layer) || !/^[a-z0-9_-]+\.(flac|mp3)$/iu.test(file))) throw new Error('Invalid stem section');
      next = chunk.endBar;
    }
    if (next !== this.song.source.loopBars || !Number.isSafeInteger(fromBar) || fromBar < 0 || fromBar >= next ||
      !Number.isSafeInteger(manifest.sampleRate) || manifest.sampleRate < 8000) throw new Error('Invalid stem grid');
    this.index = manifest.chunks.findIndex(c => c.endBar > fromBar);
    this.output = context.createGain();
    this.output.connect(destination);
    for (const layer of layers) {
      const strip = context.createGain();
      strip.connect(this.output);
      this.strips.set(layer, strip);
    }
  }

  static async prepare(context: BaseAudioContext, destination: AudioNode, manifest: StemManifest,
    read: Reader, fromBar = 0): Promise<StemDeck> {
    const deck = new StemDeck(context, destination, manifest, read, fromBar);
    try {
      deck.first = await deck.decode(deck.index);
      return deck;
    } catch (error) {
      deck.stop();
      throw error;
    }
  }

  private seconds(bar: number): number { return this.song.secondsAt(this.song.barSteps[bar]!); }

  private async decode(index: number): Promise<Buffers> {
    const { startBar, endBar, files } = this.manifest.chunks[index]!;
    const rate = this.manifest.sampleRate;
    const frames = Math.round(rate * this.seconds(endBar)) - Math.round(rate * this.seconds(startBar));
    const buffers: Buffers = new Map();
    const signal = this.abort.signal;
    // Two decodes at a time. A partial section can never reach the output.
    const work = async (layer: Layer) => {
      signal.throwIfAborted();
      const file = files[layer];
      if (!file) return;
      const bytes = await this.read(file, signal);
      signal.throwIfAborted();
      const buf = await decodeClip(this.context, bytes);
      signal.throwIfAborted();
      if (buf.numberOfChannels !== 2 || Math.abs(buf.length - frames * buf.sampleRate / rate) > (buf.sampleRate === rate ? 1 : 2)) {
        throw new Error('Stem length or channel mismatch: ' + file + ' got ' + buf.length + ' expected ' + frames * buf.sampleRate / rate);
      }
      buffers.set(layer, buf);
    };
    for (let i = 0; i < layers.length; i += 2) await Promise.all(layers.slice(i, i + 2).map(work));
    return buffers;
  }

  /** Pass the same start time and fromBar as the live sequencer. Decode one section ahead. */
  start(at: number, onEnd: (error?: unknown) => void, initial: StemMix = {}): void {
    if (!this.first || !Number.isFinite(at) || at < this.context.currentTime) throw new Error('Invalid stem start');
    this.setMix(initial, at, at);
    this.origin = at - this.seconds(this.fromBar);
    const first = this.first;
    this.first = undefined;
    const finish = (error?: unknown) => {
      if (this.abort.signal.aborted) return;
      this.stop();
      onEnd(error);
    };
    const preload = async (index: number) => {
      if (index >= this.manifest.chunks.length) return;
      try {
        const buffers = await this.decode(index);
        if (!this.abort.signal.aborted) queue(index, buffers);
      } catch (error) { finish(error); }
    };
    // Round absolute positions once. Fractional starts cause the browser to
    // interpolate even same-rate PCM, softening the pick at every section edge.
    const rate = this.context.sampleRate;
    const frame = (bar: number) => Math.round(this.seconds(bar) * rate);
    const base = Math.ceil(at * rate) - frame(this.fromBar);
    const queue = (index: number, buffers: Buffers) => {
      const { startBar, endBar } = this.manifest.chunks[index]!;
      const start = Math.max(this.fromBar, startBar);
      const when = (base + frame(start)) / rate;
      const until = (base + frame(endBar)) / rate;
      if (index !== this.index && when < this.context.currentTime) throw new Error('Stem decode missed downbeat');
      let remaining = buffers.size;
      for (const [layer, buf] of buffers) {
        const source = this.context.createBufferSource();
        source.buffer = buf;
        const offsetFrames = frame(start) - frame(startBar);
        // Native-rate playback stays at unity. Resampling can add or lose two frames.
        source.playbackRate.value = (buf.length - offsetFrames) / (frame(endBar) - frame(start));
        source.connect(this.strips.get(layer)!);
        this.active.add(source);
        source.onended = () => {
          source.disconnect();
          this.active.delete(source);
          if (this.abort.signal.aborted) {
            if (!this.active.size) this.output.disconnect();
          } else if (--remaining === 0) {
            if (endBar === this.song.source.loopBars) finish();
            else void preload(index + 2);
          }
        };
        source.start(when, offsetFrames / rate);
        source.stop(until);
      }
    };
    queue(this.index, first);
    void preload(this.index + 1);
  }

  /** Fade together over one written beat. Future moves must be submitted in order. */
  mixAtBar(bar: number, levels: StemMix): void {
    if (this.origin === undefined || this.abort.signal.aborted || !Number.isInteger(bar) ||
      bar <= this.lastBar || bar < this.fromBar || bar >= this.song.source.loopBars) throw new Error('Invalid stem change');
    const at = this.origin + this.seconds(bar);
    if (at < this.context.currentTime) throw new Error('Stem change in past');
    const step = this.song.barSteps[bar]!;
    this.setMix(levels, at, this.origin + this.song.secondsAt(step + this.song.beatAt(step)));
    this.lastBar = bar;
  }

  private setMix(levels: StemMix, at: number, until: number): void {
    if (Object.values(levels).some(v => !(v >= 0 && v <= 1))) throw new Error('Invalid stem gain');
    for (const [layer, strip] of this.strips) {
      const value = levels[layer];
      if (value === undefined) continue;
      if (until === at) strip.gain.setValueAtTime(value, at);
      else {
        strip.gain.setValueAtTime(this.targets[layer] ?? 1, at);
        strip.gain.linearRampToValueAtTime(value, until);
      }
      this.targets[layer] = value;
    }
  }
  private readonly targets: StemMix = {};

  stop(): void {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    this.first = undefined;
    const now = this.context.currentTime;
    this.output.gain.setValueAtTime(1, now);
    this.output.gain.linearRampToValueAtTime(0, now + 0.06);
    for (const source of this.active) source.stop(now + 0.06);
    if (!this.active.size) this.output.disconnect();
  }
}
