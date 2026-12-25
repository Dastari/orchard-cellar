import { Player, type SongSource } from 'soundplan';
import { releaseFile } from '@orchard/ui/release-file';
import type { MusicPlayback, RecordedCueEntry } from './cue-playback.js';

const root = '/generated/music/soundplan/';
// Measured full-intensity levels, before applying the recording manifest's
// target. All other mapped performances measure -20 LUFS.
const performanceLufs: Record<string, number> = { s101: -17.6, s002: -13.2, s004: -21.1 };
const scores = new Map([
  ['title.mp3', 's011'], ['camp.mp3', 's101'], ['cavern_guardian.mp3', 's002'],
  ['willowharbour.mp3', 's003'], ['night_island.mp3', 's004'], ['cave.mp3', 's005'],
  ['island_day.mp3', 's006'], ['farm.mp3', 's007'], ['houses.mp3', 's008'], ['full_sail.mp3', 's210'],
]);

interface Options {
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

function phraseUrl(id: string, file: string): string {
  const shared = id === 's101' && file.startsWith('s001-');
  if ((!shared && !file.startsWith(id + '-')) || !/^s\d{3}-[a-z0-9-]+\.opus$/u.test(file)) throw Error('Invalid phrase');
  return releaseFile(root + file);
}

/** Recorded cues persist in seconds. No extra synth or peak print over the recorded mix. */
export class SoundplanPlayback implements MusicPlayback {
  readonly source = 'recording';
  readonly compiledScore = null;
  readonly song: string;
  readonly rule: string | null;
  readonly loop: boolean;
  readonly tonic: number;
  private readonly output: GainNode;
  private current: Player;
  private incoming: Player | undefined;
  private swapAt = Infinity;
  private timer?: ReturnType<typeof setInterval>;
  private intensity: number;
  private retired = false;
  private disposed = false;

  private constructor(private options: Options, private id: string, private score: SongSource) {
    const { context, destination, entry, song, rule, loop, intensity } = options;
    this.song = song;
    this.rule = rule;
    this.loop = loop;
    this.tonic = entry.tonic;
    this.output = context.createGain();
    this.output.connect(destination);
    this.current = this.player();
    this.intensity = entry.loop && rule ? Math.min(1, Math.max(0, intensity / 3)) : 1;
  }

  private player(): Player {
    return new Player(this.options.context, this.output, file => phraseUrl(this.id, file));
  }

  static async start(options: Options): Promise<SoundplanPlayback> {
    const { context, entry, loop, position, signal, timeoutMs } = options;
    const id = scores.get(entry.file);
    if (!id) throw Error('No performance for cue');
    const ready = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    const response = await fetch(releaseFile(root + id + '.song.json'), { signal: ready });
    if (!response.ok) throw Error('Score unavailable');
    let score = await response.json() as SongSource;
    ready.throwIfAborted();
    if (score.name !== id || !score.recording?.length) throw Error('Wrong performance');
    if (loop && !entry.loop && !score.sections?.some(section => section.repeat)) {
      score = { ...score, sections: [{ name: 'all', entry: 0, exit: score.loopBars, repeat: true }] };
    }
    const deck = new SoundplanPlayback(options, id, score);
    const from = loop && entry.loop && position >= entry.loop.endSeconds - entry.loop.crossfadeSeconds
      ? entry.loop.startSeconds : position;
    let abort!: () => void;
    try {
      const cancelled = new Promise<never>((_, reject) => {
        abort = () => reject(ready.reason);
        ready.addEventListener('abort', abort, { once: true });
      });
      await Promise.race([cancelled, deck.current.load(score, { ahead: 8, from })]);
      ready.throwIfAborted();
      const at = context.currentTime + 0.04;
      deck.output.gain.setValueAtTime(0, at);
      const level = performanceLufs[id] ?? -20;
      const gain = 10 ** (((entry.integratedLufs ?? level) - level) / 20);
      deck.output.gain.linearRampToValueAtTime(gain, at + Math.max(0.005, options.fade));
      deck.play(deck.current, at, from);
      deck.timer = setInterval(() => deck.tick(), 200);
      return deck;
    } catch (error) {
      deck.dispose();
      throw error;
    } finally {
      ready.removeEventListener('abort', abort);
    }
  }

  private play(player: Player, at: number, from: number): void {
    player.play({
      at, from, repeat: this.loop && !this.options.entry.loop, intensity: this.intensity,
      onEnded: () => {
        if (!this.retired && player === this.current) this.options.ended();
      },
    });
  }

  private fail(): void {
    if (this.retired) return;
    this.retired = true;
    clearInterval(this.timer);
    this.options.failed(this.positionSeconds());
  }

  private tick(): void {
    if (this.retired) return;
    if (this.current.missed || this.incoming?.missed) return this.fail();
    const loop = this.options.entry.loop;
    if (!loop || !this.loop) return;
    const now = this.options.context.currentTime;
    if (this.incoming) {
      if (now >= this.swapAt) {
        this.current.dispose();
        this.current = this.incoming;
        this.incoming = undefined;
        this.swapAt = Infinity;
      }
      return;
    }
    // The authored loop points are in seconds between beats. Prime the other
    // deck before the overlap and keep both on the same audio clock.
    const remaining = loop.endSeconds - this.current.position;
    if (remaining > loop.crossfadeSeconds + 5) return;
    const next = this.incoming = this.player();
    void next.load(this.score, { ahead: 8, from: loop.startSeconds }).then(() => {
      if (this.retired || this.incoming !== next) return;
      const start = now + remaining - loop.crossfadeSeconds;
      if (this.options.context.currentTime >= start) return this.fail();
      this.swapAt = start + loop.crossfadeSeconds;
      this.play(next, start, loop.startSeconds);
      // Match the equal-power media-element handoff. Keep the outer
      // deck fader independent so a zone change can interrupt the overlap.
      for (let i = 0; i < this.score.recording!.length; i++) {
        const incoming = next.tap(i).gain;
        const outgoing = this.current.tap(i).gain;
        incoming.setValueAtTime(0, start);
        outgoing.setValueAtTime(1, start);
        for (let j = 1; j <= 32; j++) {
          const at = start + loop.crossfadeSeconds * j / 32;
          incoming.linearRampToValueAtTime(Math.sin(Math.PI * j / 64), at);
          outgoing.linearRampToValueAtTime(Math.cos(Math.PI * j / 64), at);
        }
      }
    }).catch(() => this.fail());
  }

  positionSteps(): number { return 0; }
  positionSeconds(): number { return this.current.position; }

  live(level: number): void {
    if (this.retired || !this.options.entry.loop) return;
    this.intensity = Math.max(0, Math.min(1, level / 3));
    this.current.setIntensity(this.intensity);
    if (Number.isFinite(this.swapAt)) this.incoming?.setIntensity(this.intensity);
  }

  fadeOut(seconds: number, at = this.options.context.currentTime): void {
    this.retired = true;
    clearInterval(this.timer);
    const gain = this.output.gain;
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(gain.value, at);
    gain.linearRampToValueAtTime(0, at + seconds);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = this.retired = true;
    clearInterval(this.timer);
    this.incoming?.dispose();
    this.current.dispose();
    this.output.disconnect();
  }
}
