import { expect, it } from 'vitest';
import { compileSong } from '@orchard/engine/audio/sequencer';
import { previewIntensity, previewZones, type PreviewRecording } from './render-music-preview.js';

const song = compileSong({
  name: 'preview', bpm: 80, stepsPerBeat: 4, beatsPerBar: 4, swing: 0, loopBars: 1, masterGainDb: 0,
  channels: [{ patch: 'strings', sample: 'basses', patterns: ['a'], vol: 1 }],
  patterns: { a: { steps: 16, notes: [
    [0, 'C2', 2, 0.5], [2, 'A2', 2, 0.5], [4, 'C2', 2, 0.7], [6, 'C2', 2, 0.5], [8, 'C2', 2, 0.5],
  ] } },
});
const soft: PreviewRecording = { sample: 'basses', root: 36, minVelocity: 0, file: 'preview_soft.mp3', offset: 0.002 };

it('resolves layers and cycles takes per root and velocity on each fresh pass through the score', () => {
  const bank: PreviewRecording[] = [
    soft, { ...soft, file: 'preview_other.mp3' },
    { ...soft, minVelocity: 0.7, file: 'preview_accent.mp3', loop: [0.5, 1.3] },
    { ...soft, root: 45, file: 'preview_high.mp3' },
  ];
  const zones = previewZones(song, bank);
  expect([...zones.values()].map(z => z.file)).toEqual([
    'preview_soft.mp3', 'preview_high.mp3', 'preview_accent.mp3', 'preview_other.mp3', 'preview_soft.mp3',
  ]);
  expect(zones.get(song.notes[0]!)?.instrument.loop).toBeUndefined();
  expect(zones.get(song.notes[2]!)?.instrument.loop).toEqual([0.5, 1.3]);
  expect(previewZones(song, bank)).toEqual(zones);
});

it('retains closer shipped samples and rejects invalid preview paths and loops', () => {
  expect(previewZones(song, [soft]).has(song.notes[1]!)).toBe(false);
  expect(previewZones(song, [{ ...soft, minVelocity: 0.9 }]).size).toBe(0);
  expect(() => previewZones(song, [{ ...soft, file: '../other.mp3' }])).toThrow('Invalid preview');
  expect(() => previewZones(song, [{ ...soft, loop: [1, 0.9] }])).toThrow('Invalid preview');
});

it('resolves tied roots downwards even when the manifest is out of order', () => {
  const pair = [{ ...soft, root: 37 }, { ...soft, root: 35 }];
  expect(previewZones(song, pair).get(song.notes[0]!)?.root).toBe(35);
});

it('allows only tracker intensity levels and preserves authored changes by default', () => {
  expect(previewIntensity([])).toBeUndefined();
  expect(previewIntensity(['--preview', '--intensity=0'])).toBe(0);
  expect(previewIntensity(['--intensity=3'])).toBe(3);
  expect(() => previewIntensity(['--intensity=4'])).toThrow('Expected --intensity');
  expect(() => previewIntensity(['--intensity='])).toThrow('Expected --intensity');
});
