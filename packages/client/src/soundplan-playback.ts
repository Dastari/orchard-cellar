import type { Player, SongSource } from 'soundplan';
import { releaseFile } from '@orchard/ui/release-file';
import type { MusicPlayback } from '@orchard/engine/audio/cue-playback';
import type { PerformanceOptions } from '@orchard/engine/audio/audio-bus';

// Only the three approved performances. Levels are measured at full intensity,
// before matching the recording manifest's target.
const scores = new Map([
  ['title.mp3', { id: 's011', lufs: -20 }],
  ['camp.mp3', { id: 's101', lufs: -17.6 }],
  ['cavern_guardian.mp3', { id: 's002', lufs: -13.2 }],
]);

function phraseUrl(id: string, file: string): string {
  const shared = id === 's101' && file.startsWith('s001-');
  if ((!shared && !file.startsWith(id + '-')) || !/^s\d{3}-[a-z0-9-]+\.opus$/u.test(file)) throw Error('Invalid phrase');
  return releaseFile(`/generated/music/soundplan/${file}`);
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

  private constructor(private options: PerformanceOptions, private id: string, private score: SongSource,
    private PlayerClass: typeof Player) {
    const { context, destination, entry, song, rule, loop, intensity } = options;
    this.song = song;
    this.rule = rule;
    this.loop = loop;
    this.tonic = entry.tonic;
    this.output = context.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);
    this.current = this.player();
    this.intensity = entry.loop && rule ? Math.min(1, Math.max(0, intensity / 3)) : 1;
  }

  private player(): Player {
    return new this.PlayerClass(this.options.context, this.output, file => phraseUrl(this.id, file));
  }

  static async start(options: PerformanceOptions): Promise<SoundplanPlayback | null> {
    const { context, entry, loop, position, signal, timeoutMs } = options;
    const cue = scores.get(entry.file);
    if (!cue) return null;
    const { id, lufs } = cue;
    const ready = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    ready.throwIfAborted();
    let deck: SoundplanPlayback | undefined;
    let abort!: () => void;
    try {
      const cancelled = new Promise<never>((_, reject) => {
        abort = () => reject(ready.reason);
        ready.addEventListener('abort', abort, { once: true });
      });
      // One deadline covers the lazy player chunk, score and first phrases.
      const [{ Player }, response] = await Promise.race([cancelled, Promise.all([
        import('soundplan'),
        fetch(releaseFile(`/generated/music/soundplan/${id}.song.json`), { signal: ready }),
      ])]);
      if (!response.ok) throw Error('Score unavailable');
      let score = await Promise.race([cancelled, response.json()]) as SongSource;
      ready.throwIfAborted();
      if (score.name !== id || !score.recording?.length) throw Error('Wrong performance');
      if (loop && !entry.loop && !score.sections?.some(section => section.repeat)) {
        score = { ...score, sections: [{ name: 'all', entry: 0, exit: score.loopBars, repeat: true }] };
      }
      deck = new SoundplanPlayback(options, id, score, Player);
      const from = loop && entry.loop && position >= entry.loop.endSeconds - entry.loop.crossfadeSeconds
        ? entry.loop.startSeconds : position;
      // The shortest opening is 5.45s. Start after just one phrase on a
      // cold connection. Resumes can land near a join, so prime both sides.
      const ahead = from === 0 ? 5 : 8;
      // Camp queues five layers and ten minutes of automation in play().
      // If wiring the graph ran past the downbeat, keep this deck muted and
      // retry once from the cached phrases, still under the original deadline.
      let lead = id === 's101' ? 0.15 : 0.04;
      let at: number;
      for (let attempt = 0; ; attempt++) {
        await Promise.race([cancelled, deck.current.load(score, { ahead, from })]);
        ready.throwIfAborted();
        const now = context.currentTime;
        at = now + lead;
        deck.play(deck.current, at, from);
        if (!deck.current.missed) break;
        if (attempt > 0) throw Error('Late performance start');
        lead = Math.max(0.3, 2 * (context.currentTime - now));
      }
      deck.output.gain.setValueAtTime(0, at);
      const gain = 10 ** (((entry.integratedLufs ?? lufs) - lufs) / 20);
      deck.output.gain.linearRampToValueAtTime(gain, at + Math.max(0.005, options.fade));
      deck.timer = setInterval(() => deck?.tick(), 200);
      return deck;
    } catch (error) {
      deck?.dispose();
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
    // A quick screen change can interrupt the incoming ramp.
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(at);
    else {
      const level = gain.value;
      gain.cancelScheduledValues(at);
      gain.setValueAtTime(level, at);
    }
    gain.linearRampToValueAtTime(0, at + Math.max(0.02, seconds));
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
