import { compileSong, noteMidi, type CompiledSong } from './sequencer.js';
import type { SongSource } from './types.js';

export type ExitKind = 'calm' | 'door' | 'travel' | 'combat' | 'death';
export interface CueMarkers {
  /** MIDI pitch class. */
  readonly tonic: number;
  readonly minor: boolean;
  readonly entryBar: number;
  readonly phraseBars: number;
  readonly exit: ExitKind;
  readonly closingStep?: number;
}

const intervals = (marker: CueMarkers) => [0, marker.minor ? 3 : 4, 7].map(n => (marker.tonic + n) % 12);

export function markers(song: CompiledSong): CueMarkers {
  return song.source.markers ?? { tonic: 7, minor: false, entryBar: 0, phraseBars: 2, exit: 'calm' };
}

/** One handoff grid for both decks. Only the pivot is pitched during the join.
 * The destination takes over the pulse at its first marked downbeat. */
export function planJoin(from: CompiledSong, to: CompiledSong, step: number, kind = markers(to).exit) {
  const left = markers(from);
  const right = markers(to);
  const urgent = kind === 'combat' || kind === 'death';
  const bar = Math.max(0, from.barSteps.findLastIndex(value => value <= step));
  const beat = from.beatAt(step);
  const start = from.barSteps[bar]!;
  const nextBeat = start + (Math.floor((step - start) / beat) + 1) * beat;
  const group = kind === 'calm' ? left.phraseBars : 1;
  const nextBar = Math.min(from.source.loopBars, (Math.floor(bar / group) + 1) * group);
  const exit = Math.min(from.lengthSteps, urgent ? nextBeat : from.barSteps[nextBar]!);
  const entry = to.barSteps[right.entryBar]!;
  const common = intervals(left).find(n => intervals(right).includes(n));
  const strategy = left.exit === 'death' ? 'silence' : kind === 'death' ? 'breath' : common !== undefined ? 'pivot' : urgent ? 'tail' : 'pickup';
  const lead = strategy === 'silence' ? 3.2 : strategy === 'pickup' ? to.secondsAt(entry + to.beatAt(entry)) - to.secondsAt(entry) : 0;
  return { exit, entry, strategy, lead, common, wait: from.secondsAt(exit) - from.secondsAt(step) };
}

export type Join = ReturnType<typeof planJoin>;
const pitchNames = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** One shared pitch, or a dry two-stroke pickup across unrelated tonalities. */
export function bridge(join: Join, to: CompiledSong): CompiledSong | null {
  if (join.strategy !== 'pivot' && join.strategy !== 'pickup') return null;
  const pickup = join.strategy === 'pickup';
  const duration = to.secondsAt(join.entry + to.beatAt(join.entry)) - to.secondsAt(join.entry);
  return compileSong({
    name: 'bridge', bpm: Math.min(400, Math.max(20, 60 / duration)), beatsPerBar: 1, stepsPerBeat: 4,
    loopBars: 1, masterGainDb: -12, swing: 0, humanize: 0,
    channels: [{ patch: pickup ? 'pluck' : 'strings', sample: pickup ? 'drum' : 'violas', vol: 0.46, patterns: ['join'] }],
    patterns: { join: { steps: 4, notes: pickup
      ? [[0, 'D3', 1, 0.42], [3, 'D3', 1, 0.28]]
      : [[0, pitchNames[join.common!] + '4', 4, 0.54]] } },
  });
}

export function inKey(song: SongSource, tonic: number): SongSource {
  const delta = ((tonic - (song.markers?.tonic ?? 7) + 18) % 12) - 6;
  if (!delta) return song;
  const patterns = Object.fromEntries(Object.entries(song.patterns).map(([name, pattern]) => [name, {
    ...pattern, notes: pattern.notes.map(([step, pitch, ...rest]) => {
      const n = noteMidi(pitch) - 12 + delta;
      return [step, pitchNames[(n + 12) % 12] + String(Math.floor(n / 12)), ...rest] as const;
    }),
  }]));
  return { ...song, patterns, ...(song.markers && { markers: { ...song.markers, tonic } }) };
}

/** The server restores control on the lethal tick. Ignore incidental first steps. */
export class RecoveryMusic {
  private previous: string | undefined;
  private last = -Infinity;
  private walkingSince: number | undefined;

  choose(seconds: number, random = Math.random): string {
    this.walkingSince = undefined;
    const repeat = seconds - this.last < 180;
    this.last = seconds;
    if (repeat) return 'draft_repeat';
    const pool = ['draft_empty', 'draft_grief', 'draft_bell'].filter(name => name !== this.previous);
    this.previous = pool[Math.floor(random() * pool.length)]!;
    return this.previous;
  }

  interrupt(seconds: number, moving: boolean, urgent: boolean): boolean {
    if (!moving) this.walkingSince = undefined;
    else this.walkingSince ??= seconds;
    return urgent || (this.walkingSince !== undefined && seconds - this.walkingSince >= 2);
  }
}

/** A soft bow follows the lowest written downbeat in unlayered area cues. The
 * strip starts closed and never wakes a silent director or changes the playhead. */
export function withTension(song: CompiledSong): CompiledSong {
  const source = song.source;
  if (source.channels.some(c => c.layer) || markers(song).exit !== 'calm' || source.kind === 'sting') return song;
  const order: string[] = [];
  const patterns = { ...source.patterns };
  const low = new Map<number, number>();
  for (const n of song.notes) low.set(n.step, Math.min(n.midi, low.get(n.step) ?? Infinity));
  for (let bar = 0; bar < source.loopBars; bar++) {
    const start = song.barSteps[bar]!;
    const length = song.barSteps[bar + 1]! - start;
    const note = low.get(start);
    const name = 'tension_' + bar;
    order.push(name);
    patterns[name] = { steps: length, notes: note === undefined ? [] : [
      [0, pitchNames[note % 12]! + '2', Math.max(1, Math.floor(length * 0.72)), 0.42],
    ] };
  }
  return compileSong({ ...source, patterns, channels: [...source.channels, {
    patch: 'strings', sample: 'basses', vol: 0.32, pan: -0.05, layer: 1, patterns: order,
  }] });
}
