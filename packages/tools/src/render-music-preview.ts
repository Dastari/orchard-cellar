import { sampleZone } from '@orchard/engine/audio/sample-bank';
import type { CompiledNote, CompiledSong } from '@orchard/engine/audio/sequencer';
import type { SampleName } from '@orchard/engine/audio/types';

/** Additional recordings live only under output/music-preview. At one root,
 * rows with the same minimum velocity are independent takes in playing order. */
export interface PreviewRecording {
  sample: SampleName;
  root: number;
  file: string;
  minVelocity: number;
  offset: number;
  loop?: [number, number];
}

export function previewIntensity(args: readonly string[]): number | undefined {
  const value = args.find(arg => arg.startsWith('--intensity='))?.slice('--intensity='.length);
  if (value === undefined) return undefined;
  if (!/^[0-3]$/u.test(value)) throw new Error('Expected --intensity=0..3');
  return Number(value);
}

/** Choose once in score order. Alternating on every channel event would repeat
 * the same take on each downbeat of a two-note figure. */
export function previewZones(song: CompiledSong, recordings: readonly PreviewRecording[]): Map<CompiledNote, ReturnType<typeof sampleZone>> {
  const zones = new Map<CompiledNote, ReturnType<typeof sampleZone>>();
  const counts = new Map<string, number>();
  for (const row of recordings) {
    if (!/^preview_[a-zA-Z0-9_]+\.mp3$/u.test(row.file) || !Number.isInteger(row.root) || row.root < 0 || row.root > 127
      || !Number.isFinite(row.minVelocity) || row.minVelocity < 0 || row.minVelocity > 1
      || !Number.isFinite(row.offset) || row.offset < 0
      || (row.loop && !(row.loop.length === 2 && row.loop.every(Number.isFinite) && row.loop[0] > row.offset && row.loop[1] > row.loop[0]))) {
      throw new Error('Invalid preview recording ' + row.file);
    }
  }
  const sorted = [...recordings].sort((a, b) => a.root - b.root);
  for (const note of song.notes) {
    const sample = song.channels[note.channel]!.sample;
    if (!sample) continue;
    const choices = sorted.filter(row => row.sample === sample && note.velocity >= row.minVelocity);
    if (!choices.length) continue;
    const current = sampleZone(sample, note.midi, note.velocity, note.take);
    const distance = (root: number) => Math.abs(root - note.midi);
    const root = choices.reduce((a, b) => distance(a.root) <= distance(b.root) ? a : b).root;
    // A partial bank (e.g. just the bottom octave of a piano) leaves closer shipped roots alone.
    if (distance(root) > distance(current.root)) continue;
    const atRoot = choices.filter(row => row.root === root);
    const layer = Math.max(...atRoot.map(row => row.minVelocity));
    const takes = atRoot.filter(row => row.minVelocity === layer);
    const key = [note.channel, root, layer].join('/');
    const count = counts.get(key) ?? 0;
    counts.set(key, count + 1);
    const { file, offset, loop } = takes[count % takes.length]!;
    const instrument = { ...current.instrument };
    if (loop) instrument.loop = loop;
    else delete instrument.loop;
    zones.set(note, { root, file, offset, instrument });
  }
  return zones;
}
