import { releaseFile } from '@orchard/ui/release-file';
import { decodeClip } from './decode.js';
import { machines, toolVoice } from './sound-palette.js';

/** Short local recordings. Every take is listed in sfx/recordings/rights.json. */
export const takes = {
  bell: 3, birds: 3, blade: 4, bough: 3, call: 1,
  cat: 1, chime: 3, clash: 4, click: 3, cloth: 3,
  coals: 3, crickets: 2, dog: 1, door: 3, drip: 3,
  grunt: 3, gull: 3, gust: 3, hammer: 3, hooves: 4,
  howl: 1, hurt: 3, insect: 3, keys: 3, leaves: 4,
  metal_hit: 3, page: 4, pop: 1, rain: 3, river: 3,
  roar: 3, sand: 6, sheep: 1, shore: 3, shut: 3,
  small: 4, snow: 4, splash: 4, steam: 3, stone: 6,
  sweep: 4, thunder: 1, town: 3, wood_cracking: 3, wood_falling: 3,
  wood_hit: 3,
} as const;

export type Recording = keyof typeof takes;
export type SoundBus = 'ambience' | 'interface' | 'sfx';
export type SoundAction = 'spell' | 'step' | 'swing' | 'strike' | 'fall' | 'idle' | 'alert' | 'hurt' | 'block'
  | 'machine' | 'open' | 'close' | 'trade' | 'button' | 'page' | 'arrival' | 'detail';

export interface WorldSound {
  readonly action: SoundAction;
  readonly kind?: string;
  readonly material?: string;
  readonly recording?: Recording;
  readonly take?: number;
  /** Relative position in tiles. */
  readonly x?: number;
  readonly y?: number;
  readonly occluded?: boolean;
  readonly cave?: boolean;
  readonly gain?: number;
  readonly pitch?: number;
  readonly delay?: number;
}

export function soundFor(event: WorldSound): Recording {
  if (event.recording) return event.recording;
  const kind = (event.kind ?? '').toLowerCase();
  const material = (event.material || kind).toLowerCase();
  switch (event.action) {
    case 'step':
      if (/mount|horse|pony/.test(kind)) return 'hooves';
      if (/boat|swim|water|river|ocean|pond|ford/.test(kind)) return 'splash';
      if (/snow|ice|frost/.test(material)) return 'snow';
      if (/sand|path|beach|dirt|shore|desert|dunes|gravel|clay/.test(material)) return 'sand';
      if (/wood|plank|board|oak_bridge|indoor|^floor$/.test(material)) return 'wood_hit';
      if (/cave|cellar|delve|stone|rock|pavement|paving|volcan|cinder|basalt|ridge|brick|cobble/.test(material)) return 'stone';
      return 'leaves';
    case 'swing': return toolVoice(kind) ?? 'sweep';
    case 'spell': return 'chime';
    case 'strike':
      if (/tree|wood|pine|log|timber|oak|stump|branch/.test(material)) return 'wood_hit';
      if (/ore|metal|iron|copper|crystal|silver|gold|tin|armour/.test(material)) return 'metal_hit';
      if (/rock|stone|coal|vein|salt|boulder/.test(material)) return 'hammer';
      if (/soil|sand|clay/.test(material)) return 'sand';
      if (/water|fish/.test(material)) return 'splash';
      if (/plant|bush|grass|crop|herb|wheat/.test(material)) return 'leaves';
      return 'hurt';
    case 'block': return 'clash';
    case 'fall':
      if (/tree|wood|pine|timber|oak/.test(material)) return 'wood_falling';
      if (/ore|rock|stone|vein/.test(material)) return 'stone';
      return 'cloth';
    case 'hurt': case 'alert': case 'idle':
      if (/snail|butterfly/.test(kind)) return 'leaves';
      if (/bee|wasp|fly|beetle|insect/.test(kind)) return 'insect';
      if (/camel|cow$|pig|capybara/.test(kind)) return 'grunt';
      if (/horse|pony/.test(kind)) return 'bough';
      if (/chicken|rooster|duck|goose|swan|vulture/.test(kind)) return 'call';
      if (/scarab/.test(kind)) return 'insect';
      if (/skeleton|skull/.test(kind)) return 'keys';
      if (/smith|carpenter/.test(kind)) return 'hammer';
      if (/willow|merchant|farmer|quartermaster|marlow|fisherman/.test(kind)) return 'town';
      if (/cat|kitten/.test(kind)) return 'cat';
      if (/dog|hound/.test(kind)) return 'dog';
      if (/sheep|lamb|goat/.test(kind)) return 'sheep';
      if (/wolf|wraith/.test(kind)) return 'howl';
      if (/bird|gull|crow|owl|bat/.test(kind)) return 'call';
      if (/rat|mouse|rabbit|chick|hen|slime|frog/.test(kind)) return 'small';
      if (/bear|boar|guardian|warden|drake|ogre/.test(kind)) return 'roar';
      if (/boat|sloop|fish/.test(kind)) return 'splash';
      return event.action === 'idle' ? 'cloth' : 'grunt';
    case 'machine': {
      const key = kind.replace(/^machine:/u, '');
      if (Object.hasOwn(machines, key)) return machines[key]!;
      if (/forge|furnace|bread_oven|kiln|burn/.test(kind)) return 'coals';
      if (/steam|boiler|train/.test(kind)) return 'steam';
      if (/wheel|water|pump/.test(kind)) return 'river';
      if (/press|crane|crusher|hammer/.test(kind)) return 'hammer';
      return 'keys';
    }
    case 'open': return /door|chest|gate/.test(kind) ? 'door' : 'page';
    case 'close': return /door|chest|gate/.test(kind) ? 'shut' : 'cloth';
    case 'page': return 'page';
    case 'trade': return 'keys';
    case 'button': return 'click';
    case 'arrival': return 'chime';
    case 'detail': return 'gust';
  }
}

export function soundMix(event: WorldSound) {
  const clip = soundFor(event);
  const x = event.x ?? 0;
  const distance = Math.hypot(x, event.y ?? 0);
  const bus: SoundBus = ['detail', 'machine', 'idle'].includes(event.action) ? 'ambience'
    : ['trade', 'page', 'button', 'open', 'close'].includes(event.action) && !['door', 'shut'].includes(clip)
      ? 'interface' : 'sfx';
  const priority = ['block', 'alert', 'arrival', 'fall'].includes(event.action) ? 3
    : bus === 'ambience' ? 0 : event.action === 'step' ? 1 : 2;
  const radius = clip === 'bell' || clip === 'thunder' ? 45 : 17;
  const level = event.action === 'step' ? (clip === 'wood_hit' ? 0.19 : 0.45)
    : bus === 'interface' ? 0.39 : bus === 'ambience' ? 0.58 : 0.78;
  return {
    bus, priority, clip,
    gain: level * (event.gain ?? 1) * Math.max(0, 1 - distance / radius) ** 2 * (event.occluded ? 0.48 : 1),
    pan: Math.max(-0.9, Math.min(0.9, x / 9)),
    cutoff: event.occluded ? 940 : event.cave ? 3600 : Math.max(2400, 15400 - distance * 800),
  };
}

export function chooseTake(count: number, last: number | undefined, random: number): number {
  if (count === 1) return 1;
  const index = 1 + Math.floor(random * (last ? count - 1 : count));
  return last && index >= last ? index + 1 : index;
}

/** Draw the take, pitch and level in event order, independent of decode times. */
export function soundRandom(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

/** The trot takes contain multiple beats and the leaf rustles have different lead-ins.
 * Use just one contact per stride. Other callers still get the full recording. */
export function contactWindow(action: SoundAction, clip: Recording, take: number, duration: number) {
  if (action === 'step' && clip === 'hooves') return { offset: [0.02, 0, 0, 0.06][take - 1]!, length: 0.14 };
  if (action === 'step' && clip === 'leaves') return { offset: [0.51, 0, 0, 0.24][take - 1]!, length: 0.31 };
  return { offset: 0, length: duration };
}

type Playing = { clip: Recording; source: AudioBufferSourceNode; gain: GainNode; priority: number; level: number };

/** The same path handles a local footfall, distant hammer and menu click. */
export class RecordedSounds {
  private readonly last = new Map<Recording, number>();
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private readonly active = new Set<Playing>();
  private readonly recent = new Map<Recording, number>();
  private pending = 0;
  private epoch = 0;

  constructor(private readonly context: AudioContext, private readonly buses: Record<SoundBus, GainNode>,
    private readonly duck: GainNode, private readonly random: () => number = soundRandom(Math.floor(Math.random() * 4294967296))) {}

  stop(): void {
    this.epoch++;
    this.pending = 0;
    this.recent.clear();
    for (const voice of this.active) this.retire(voice);
  }

  private retire(voice: Playing, fade = 0.07): void {
    const now = this.context.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, fade / 5);
    voice.source.stop(now + fade);
    this.active.delete(voice);
  }

  private load(file: string): Promise<AudioBuffer> {
    const cached = this.cache.get(file);
    if (cached) {
      this.cache.delete(file);
      this.cache.set(file, cached);
      return cached;
    }
    const promise = fetch(releaseFile('/generated/sfx/recordings/' + file), { signal: AbortSignal.timeout(12_000) }).then(async response => {
      if (!response.ok) throw new Error('Unavailable recording ' + file);
      return decodeClip(this.context, await response.arrayBuffer());
    });
    this.cache.set(file, promise);
    if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value!);
    return promise;
  }

  async play(event: WorldSound): Promise<void> {
    const context = this.context;
    const { bus, clip, priority, gain, pan, cutoff } = soundMix(event);
    if (context.state !== 'running' || gain < 0.003 || this.buses[bus].gain.value <= 0 || this.pending >= 6) return;
    const now = context.currentTime;
    if (now - (this.recent.get(clip) ?? -1) < (priority === 0 ? 0.5 : 0.035)) return;
    this.recent.set(clip, now);
    const take = event.take ?? chooseTake(takes[clip], this.last.get(clip), this.random());
    if (!Number.isInteger(take) || take < 1 || take > takes[clip]) return;
    this.last.set(clip, take);
    const rate = (event.pitch ?? 1) * (0.97 + this.random() * 0.06);
    const volume = gain * (0.91 + this.random() * 0.15);
    const file = clip + '_' + take + '.mp3';
    const epoch = this.epoch;
    this.pending++;
    let buffer: AudioBuffer;
    try { buffer = await this.load(file); }
    catch { this.cache.delete(file); return; }
    finally { if (epoch === this.epoch) this.pending--; }
    if (epoch !== this.epoch || context.state !== 'running' || context.currentTime - now > (priority === 0 ? 2 : 0.38)) return;
    if (clip === 'rain' || clip === 'coals') {
      for (const voice of this.active) if (voice.clip === clip) this.retire(voice, 0.55);
    }
    if (this.active.size >= 14) {
      const victim = [...this.active].sort((a, b) => a.priority - b.priority || a.level - b.level)[0]!;
      if (victim.priority > priority || (victim.priority === priority && victim.level >= gain)) return;
      this.retire(victim);
    }
    const at = Math.max(context.currentTime, now + (event.delay ?? 0));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = Math.min(context.sampleRate * 0.46, cutoff);
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    const level = context.createGain();
    level.gain.value = volume;
    const { offset, length } = contactWindow(event.action, clip, take, buffer.duration);
    const seconds = length / rate;
    // Keep the edge envelope independent of the fade used to steal or cancel a voice.
    const edge = context.createGain();
    const fade = clip === 'rain' || clip === 'coals' ? 0.22 : 0.003;
    edge.gain.setValueAtTime(0, at);
    edge.gain.linearRampToValueAtTime(1, at + Math.min(fade, seconds / 3));
    edge.gain.setValueAtTime(1, at + seconds - Math.min(Math.max(0.018, fade), seconds / 3));
    edge.gain.linearRampToValueAtTime(0, at + seconds);
    source.connect(tone).connect(panner).connect(edge).connect(level).connect(this.buses[bus]);
    const voice = { clip, source, gain: level, priority, level: gain };
    this.active.add(voice);
    source.onended = () => this.active.delete(voice);
    if (priority === 3) {
      this.duck.gain.cancelScheduledValues(at);
      this.duck.gain.setTargetAtTime(0.83, at, 0.035);
      this.duck.gain.setTargetAtTime(1, at + 0.24, 0.14);
    }
    source.start(at, offset, length);
  }
}
