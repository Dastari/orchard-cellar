import type { CompiledSong, ScheduledVoice } from './sequencer.js';
import type { SampleName } from './types.js';

interface Instrument {
  roots: number[];
  attack: number;
  release: number;
  loop?: [number, number];
}

const instruments: Record<SampleName, Instrument> = {
  grand: { roots: [44, 48, 52, 56, 60, 64, 68, 72, 76, 80], attack: 0.008, release: 0.8 },
  violins: { roots: [55, 62, 69, 76, 83], attack: 0.16, release: 0.5, loop: [1, 2] },
  violas: { roots: [48, 55, 62, 69, 76], attack: 0.15, release: 0.5, loop: [1, 2] },
  cellos: { roots: [43, 50, 57, 64, 71], attack: 0.15, release: 0.5, loop: [1, 2] },
  basses: { roots: [34, 38, 42, 45, 49, 52], attack: 0.14, release: 0.46, loop: [1, 2] },
  shortViolins: { roots: [55, 62, 69, 76, 83], attack: 0.003, release: 0.15 },
  shortViolas: { roots: [48, 55, 62, 69, 76], attack: 0.003, release: 0.15 },
  shortBasses: { roots: [34, 38, 42, 45, 49, 52], attack: 0.004, release: 0.16 },
  harp: { roots: [45, 48, 52, 55, 59, 62, 65, 69, 72, 76], attack: 0.004, release: 0.9 },
  horn: { roots: [36, 43, 50, 53, 57, 60], attack: 0.09, release: 0.32, loop: [1, 2] },
  drum: { roots: [40], attack: 0.003, release: 0.65 },
  upright: { roots: [43, 48, 55, 60, 67, 72, 79], attack: 0.004, release: 0.65 },
  cello: { roots: [43, 50, 57, 64, 71], attack: 0.18, release: 0.46, loop: [0.8, 1.8] },
  spiccato: { roots: [36, 43, 50, 57], attack: 0.003, release: 0.12 },
  timpani: { roots: [54], attack: 0.003, release: 0.55 },
};

export function sampleZone(name: SampleName, midi: number, velocity: number) {
  if (!Object.hasOwn(instruments, name)) throw new Error('Unknown sample instrument ' + name);
  const instrument = instruments[name];
  const root = instrument.roots.reduce((a, b) => Math.abs(midi - a) <= Math.abs(midi - b) ? a : b);
  const layer = (name === 'upright' || name === 'grand') && velocity < 0.7 ? '_soft' : '';
  return { instrument, root, file: name + '_' + root + layer + (name === 'cello' ? '.wav' : '.mp3') };
}

/** One cache per mixer. Resolve velocity zones before humanisation so playback never needs I/O. */
export class SampleBank {
  private readonly loading = new Map<string, Promise<void>>();
  private readonly decoded = new Map<string, AudioBuffer>();

  get decodedBytes(): number {
    let bytes = 0;
    for (const buffer of this.decoded.values()) bytes += buffer.length * buffer.numberOfChannels * 4;
    return bytes;
  }

  async prepare(context: BaseAudioContext, song: CompiledSong, base = '/generated/music/'): Promise<void> {
    const files = new Set<string>();
    for (const note of song.notes) {
      const sample = song.channels[note.channel]!.sample;
      if (sample) files.add(sampleZone(sample, note.midi, note.velocity).file);
    }
    const queue = [...files];
    const worker = async () => {
      for (let file = queue.pop(); file; file = queue.pop()) {
        if (this.decoded.has(file)) continue;
        const key = file;
        const pending = this.loading.get(key) ?? fetch(base + key).then(async response => {
          if (!response.ok) throw new Error('Missing sample ' + key);
          this.decoded.set(key, await context.decodeAudioData(await response.arrayBuffer()));
        }).finally(() => this.loading.delete(key));
        this.loading.set(key, pending);
        await pending;
      }
    };
    await Promise.all([worker(), worker()]);
  }

  play(context: BaseAudioContext, voice: ScheduledVoice, output: AudioNode, sources: Set<AudioScheduledSourceNode>): number {
    const { note, start, duration, velocity } = voice;
    const { instrument, root, file } = sampleZone(voice.channel.sample!, note.midi, note.velocity);
    const buffer = this.decoded.get(file);
    if (!buffer) throw new Error('Sample was not prepared ' + file);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((note.midi - root) / 12);
    if (instrument.loop) {
      source.loop = true;
      [source.loopStart, source.loopEnd] = instrument.loop;
    }
    const end = start + duration;
    const stop = end + instrument.release;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(velocity, start + Math.min(duration / 2, voice.resumed ? 0.22 : instrument.attack));
    gain.gain.linearRampToValueAtTime(velocity * (note.effects?.endVolume ?? 1), end);
    gain.gain.linearRampToValueAtTime(0, stop);
    source.detune.setValueAtTime(0, start);
    source.detune.linearRampToValueAtTime(note.effects?.slideCents ?? 0, end);
    if (note.effects?.vibratoCents) {
      const lfo = context.createOscillator();
      const depth = context.createGain();
      lfo.frequency.value = 5;
      depth.gain.value = note.effects.vibratoCents;
      lfo.connect(depth).connect(source.detune);
      lfo.start(start);
      lfo.stop(stop);
      sources.add(lfo);
      lfo.onended = () => sources.delete(lfo);
    }
    source.connect(gain).connect(output);
    sources.add(source);
    source.onended = () => sources.delete(source);
    source.start(start);
    source.stop(stop);
    return stop;
  }
}
