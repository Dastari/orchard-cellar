import { releaseFile } from '@orchard/ui/release-file';
import { decodeClip } from './decode.js';
import type { CompiledNote, CompiledSong, ScheduledVoice } from './sequencer.js';
import { measurements } from './sample-measurements.js';
import type { SampleName } from './types.js';

interface Instrument {
  roots: number[];
  alternate?: boolean;
  attack: number;
  release: number;
  loop?: [number, number];
}

const instruments: Record<SampleName, Instrument> = {
  riff: { roots: [36, 40, 45, 48, 52, 55, 59], alternate: true, attack: 0.004, release: 0.25 },
  mute: { roots: [36, 40, 45, 48, 52, 55, 59], alternate: true, attack: 0.002, release: 0.075 },
  picked: { roots: [28, 31, 33, 36, 38, 40], attack: 0.003, release: 0.11 },
  lead: { roots: [48, 52, 55, 59, 64, 67, 72, 74, 77], attack: 0.006, release: 0.38 },
  harmonic: { roots: [48, 52, 55, 59, 64, 72, 74], attack: 0.022, release: 0.66 },
  distant: { roots: [48, 52, 55, 59, 64, 72, 74], attack: 0.048, release: 1.45 },
  lowtom: { roots: [48], alternate: true, attack: 0.002, release: 0.34 },
  hightom: { roots: [48], alternate: true, attack: 0.002, release: 0.29 },
  snare: { roots: [48], alternate: true, attack: 0.002, release: 0.22 },
  kick: { roots: [48], alternate: true, attack: 0.002, release: 0.16 },
  hat: { roots: [48], alternate: true, attack: 0.002, release: 0.12 },
  crash: { roots: [48], alternate: true, attack: 0.002, release: 1.36 },
  floor: { roots: [48], alternate: true, attack: 0.002, release: 0.85 },
  knell: { roots: [63], attack: 0.002, release: 1.65 },
  keyOff: { roots: [48, 60, 72], attack: 0.002, release: 0.1 },
  grand: { roots: [44, 48, 52, 56, 60, 64, 68, 72, 76, 80], attack: 0.008, release: 0.8 },
  violins: { roots: [55, 62, 69, 76, 83], attack: 0.16, release: 0.5, loop: [1, 2] },
  violas: { roots: [48, 55, 62, 69, 76], attack: 0.15, release: 0.5, loop: [1, 2] },
  cellos: { roots: [43, 50, 57, 64, 71], attack: 0.15, release: 0.5, loop: [1, 2] },
  basses: { roots: [34, 38, 42, 45, 49, 52], attack: 0.14, release: 0.46, loop: [1, 2] },
  shortViolins: { roots: [55, 62, 69, 76, 83], attack: 0.003, release: 0.15 },
  shortViolas: { roots: [48, 55, 62, 69, 76], attack: 0.003, release: 0.15 },
  shortBasses: { roots: [34, 38, 42, 45, 49, 52], attack: 0.004, release: 0.16 },
  flute: { roots: [60, 64, 69, 72, 76, 81, 84, 88], attack: 0.055, release: 0.62, loop: [1.24, 3.24] },
  harp: { roots: [45, 48, 52, 55, 59, 62, 65, 69, 72, 76], attack: 0.004, release: 0.9 },
  horn: { roots: [36, 43, 50, 53, 57, 60], attack: 0.09, release: 0.32, loop: [1, 2] },
  drum: { roots: [40], attack: 0.003, release: 0.65 },
  upright: { roots: [43, 48, 55, 60, 67, 72, 79], attack: 0.004, release: 0.65 },
  cello: { roots: [43, 50, 57, 64, 71], attack: 0.18, release: 0.46, loop: [0.8, 1.8] },
  spiccato: { roots: [36, 43, 50, 57], attack: 0.003, release: 0.12 },
  timpani: { roots: [54], attack: 0.003, release: 0.55 },
};

export function sampleZone(name: SampleName, midi: number, velocity: number, take = 1) {
  if (!Object.hasOwn(instruments, name)) throw new Error('Unknown sample instrument ' + name);
  const instrument = instruments[name];
  const root = instrument.roots.reduce((a, b) => Math.abs(midi - a) <= Math.abs(midi - b) ? a : b);
  const soft = name === 'upright' || name === 'grand' || (name === 'lead' && root !== 67 && root !== 77);
  const layer = instrument.alternate ? '_' + take : soft && velocity < 0.7 ? '_soft' : '';
  const file = name + '_' + root + layer + (name === 'cello' ? '.wav' : '.mp3');
  const timing = measurements[file];
  const offset = timing ? Math.max(0, timing.edge / timing.rate - 0.001) : 0;
  if (timing?.loop) {
    const loop: [number, number] = [timing.loop[0] / timing.rate, timing.loop[1] / timing.rate];
    return { instrument: { ...instrument, loop }, root, file, offset };
  }
  return { instrument, root, file, offset };
}

/** One cache per mixer. Resolve velocity zones before humanisation so playback never needs I/O. */
export class SampleBank {
  // Keep only the part a score can play. Later, longer holds may enlarge a zone.
  private readonly needed = new Map<string, number>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly decoded = new Map<string, AudioBuffer>();

  private voices: { group: number | undefined; owner: Set<AudioScheduledSourceNode>; end: number; stop: number; peak: number; trim: GainNode }[] = [];
  peakVoices = 0;
  steals = 0;
  dropped = 0;

  get decodedBytes(): number {
    let bytes = 0;
    for (const buffer of this.decoded.values()) bytes += buffer.length * buffer.numberOfChannels * 4;
    return bytes;
  }

  // The offline renderer can pin takes to compiled notes. Replays and resumes
  // must use the same file that was decoded, even after velocity humanisation.
  private overrides?: WeakMap<CompiledNote, ReturnType<typeof sampleZone>>;

  async prepare(context: BaseAudioContext, song: CompiledSong, base = '/generated/music/',
    zones?: ReadonlyMap<CompiledNote, ReturnType<typeof sampleZone>>): Promise<void> {
    const files = new Set<string>();
    for (const note of song.notes) {
      const sample = song.channels[note.channel]!.sample;
      if (sample === 'grand') files.add(sampleZone('keyOff', note.midi, 1).file);
      if (sample) {
        const selected = zones?.get(note);
        if (selected) (this.overrides ??= new WeakMap()).set(note, selected);
        else this.overrides?.delete(note);
        const zone = selected ?? sampleZone(sample, note.midi, note.velocity, note.take);
        files.add(zone.file);
        if (sample === 'grand') {
          const length = note.durationSeconds + (note.holdSeconds ?? 0) + (note.releaseSeconds ?? 0) + 0.12;
          const cents = Math.max(0, note.effects?.slideCents ?? 0) + (note.effects?.vibratoCents ?? 0);
          const needed = Math.ceil(length * 2 ** ((note.midi - zone.root + cents / 100) / 12));
          if ((this.needed.get(zone.file) ?? 0) < needed) {
            this.needed.set(zone.file, needed);
            this.decoded.delete(zone.file);
          }
        }
      }
    }
    const queue = [...files];
    const worker = async () => {
      for (let file = queue.pop(); file; file = queue.pop()) {
        if (this.decoded.has(file)) continue;
        const key = file;
        const pending = this.loading.get(key) ?? fetch(releaseFile(base + key), { signal: AbortSignal.timeout(12_000) }).then(async response => {
          if (!response.ok) throw new Error('Missing sample ' + key);
          const raw = await decodeClip(context, await response.arrayBuffer());
          const frames = (this.needed.get(key) ?? Infinity) * context.sampleRate;
          if (frames < raw.length) {
            const trimmed = context.createBuffer(raw.numberOfChannels, frames, context.sampleRate);
            for (let c = 0; c < raw.numberOfChannels; c++) {
              trimmed.copyToChannel(raw.getChannelData(c).subarray(0, frames), c);
            }
            this.decoded.set(key, trimmed);
          } else this.decoded.set(key, raw);
        }).finally(() => this.loading.delete(key));
        this.loading.set(key, pending);
        await pending;
      }
    };
    await Promise.all([worker(), worker()]);
  }

  play(context: BaseAudioContext, voice: ScheduledVoice, output: AudioNode, sources: Set<AudioScheduledSourceNode>): number {
    const { note, start, duration, velocity } = voice;
    const { instrument, root, file, offset } = this.overrides?.get(note) ?? sampleZone(voice.channel.sample!, note.midi, note.velocity, note.take);
    const buffer = this.decoded.get(file);
    if (!buffer) { this.dropped++; return start; }
    // Use audio time, not onended, since the offline renderer schedules ahead.
    this.voices = this.voices.filter(v => v.stop > start);
    const group = voice.channel.chokeGroup;
    if (group) {
      for (const v of this.voices) if (v.owner === sources && v.group === group) {
        v.trim.gain.setValueAtTime(1, start);
        v.trim.gain.linearRampToValueAtTime(0, start + 0.055);
        v.stop = Math.min(v.stop, start + 0.055);
        v.group = undefined;
      }
    }
    if (this.voices.length >= 40) {
      const estimate = (v: typeof this.voices[number]) => v.peak * ((v.stop - start) / (v.stop - v.end)) ** 2;
      const victim = this.voices.filter(v => v.end <= start).sort((a, b) => estimate(a) - estimate(b))[0];
      if (!victim) { this.dropped++; return start; }
      victim.trim.gain.setValueAtTime(1, start);
      victim.trim.gain.linearRampToValueAtTime(0, start + 0.08);
      this.voices.splice(this.voices.indexOf(victim), 1);
      this.steals++;
    }
    const trim = context.createGain();
    if (voice.channel.sample === 'grand' && voice.channel.pan === 0) {
      const seat = context.createStereoPanner();
      seat.pan.value = Math.min(0.065, Math.max(-0.065, (note.midi - 60) * 0.002));
      trim.connect(seat).connect(output);
    } else trim.connect(output);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((note.midi - root) / 12);
    if (instrument.loop) {
      source.loop = true;
      [source.loopStart, source.loopEnd] = instrument.loop;
    }
    const end = start + duration + (note.holdSeconds ?? 0);
    const release = note.releaseSeconds ?? instrument.release;
    const stop = end + release;
    this.voices.push({ group, owner: sources, end, stop, peak: velocity * voice.channel.level, trim });
    this.peakVoices = Math.max(this.peakVoices, this.voices.length);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(velocity, start + Math.min(duration / 2, voice.resumed ? 0.22 : note.bowJoin ? 0.085 : instrument.attack));
    gain.gain.linearRampToValueAtTime(velocity * (note.effects?.endVolume ?? 1), end);
    // Approximate a curved release without stepping on the next automation point.
    for (let i = 1; i <= 8; i++) {
      gain.gain.linearRampToValueAtTime(velocity * (note.effects?.endVolume ?? 1) * (1 - i / 8) ** 2, end + release * i / 8);
    }
    if (voice.channel.sample === 'grand' && release > 0.6 && end - start < buffer.duration / source.playbackRate.value) {
      const zone = sampleZone('keyOff', note.midi, 1);
      const noise = this.decoded.get(zone.file);
      if (noise) {
        const off = context.createBufferSource();
        off.buffer = noise;
        off.playbackRate.value = 2 ** ((note.midi - zone.root) / 12);
        const felt = context.createGain();
        felt.gain.value = velocity * 0.042;
        off.connect(felt).connect(trim);
        off.start(end);
        sources.add(off);
        off.onended = () => sources.delete(off);
      }
    }
    source.detune.setValueAtTime(note.effects?.bendCents ?? 0, start);
    if (note.effects?.bendCents) source.detune.linearRampToValueAtTime(0, start + Math.min(0.33, duration * 0.43));
    source.detune.linearRampToValueAtTime(note.effects?.slideCents ?? 0, end);
    if (note.effects?.vibratoCents) {
      const lfo = context.createOscillator();
      const depth = context.createGain();
      lfo.frequency.value = 5;
      const onset = start + Math.min(duration, note.effects.vibratoDelay ?? 0);
      depth.gain.setValueAtTime(0, onset);
      depth.gain.linearRampToValueAtTime(note.effects.vibratoCents, onset + Math.min(0.34, duration * 0.32));
      lfo.connect(depth).connect(source.detune);
      lfo.start(start);
      lfo.stop(stop);
      sources.add(lfo);
      lfo.onended = () => sources.delete(lfo);
    }
    source.connect(gain).connect(trim);
    sources.add(source);
    source.onended = () => sources.delete(source);
    source.start(start, Math.max(offset, (note.effects?.legatoMs ?? 0) / 1000));
    source.stop(stop);
    return stop;
  }
}
