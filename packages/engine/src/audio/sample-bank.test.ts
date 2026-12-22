import { readFileSync, readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { SampleBank, sampleZone } from './sample-bank.js';
import { compileSong, Sequencer } from './sequencer.js';
import type { SongSource } from './types.js';

const assets = new URL('../../../assets/', import.meta.url);
const music = new URL('music/', assets);
const source: SongSource = {
  name: 'study', bpm: 60, stepsPerBeat: 4, beatsPerBar: 4, swing: 0, loopBars: 1, masterGainDb: 0,
  tempo: [[8, 120]], intensity: [[0, 0], [8, 2]],
  channels: [{ patch: 'pluck', sample: 'upright', patterns: ['a', 'a'], vol: 1 }],
  patterns: { a: { steps: 8, notes: [[0, 'C4', 4, 0.6, { delay: 0.5, retrigger: 2, slideCents: 40 }]] } },
};

it('maps nearest roots and keeps quiet strikes on a separate recording', () => {
  expect(sampleZone('upright', 62, 0.65).file).toBe('upright_60_soft.mp3');
  expect(sampleZone('upright', 65, 0.8).file).toBe('upright_67.mp3');
  expect(sampleZone('cello', 56, 1).instrument.loop).toEqual([0.8, 1.8]);
});

it('keeps delayed attacks, repeated orders and checkpoints on one tempo map', () => {
  const song = compileSong(source);
  expect(song.lengthSeconds).toBe(3);
  expect(song.notes.map(note => note.startSeconds)).toEqual([0.125, 0.5625, 2.0625, 2.28125]);
  const setIntensity = vi.fn();
  const sequencer = new Sequencer({ currentTime: () => 0, playVoice: vi.fn(), setIntensity,
    setInterval: vi.fn(), clearInterval: vi.fn() });
  sequencer.start(song, { at: 0, loop: true, fromStep: 9.5 });
  expect(sequencer.positionSteps(0)).toBe(9.5);
  expect(sequencer.positionSteps(0.8125)).toBeCloseTo(0);
  expect(setIntensity.mock.calls).toEqual([[2, 0, 0.03], [0, 0.8125, 1]]);
});

it('rejects unsafe automation and invalid effects before starting a deck', () => {
  expect(() => compileSong({ ...source, intensity: [[3, 1]] })).toThrow();
  expect(() => compileSong({ ...source, tempo: [[4, 75], [3, 80]] })).toThrow();
  expect(() => compileSong({ ...source, patterns: { a: { steps: 8, notes: [[0, 'A3', 2, 1, { retrigger: 999 }]] } } })).toThrow();
});

it('fetches only the requested zone, shares decodes and retries failed requests', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  vi.stubGlobal('fetch', fetcher);
  try {
    const context = { decodeAudioData: vi.fn().mockResolvedValue({ length: 3, numberOfChannels: 1 }) } as unknown as BaseAudioContext;
    const bank = new SampleBank();
    const song = compileSong(source);
    await expect(bank.prepare(context, song)).rejects.toThrow('Missing sample');
    await Promise.all([bank.prepare(context, song), bank.prepare(context, song)]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledWith('/generated/music/upright_60_soft.mp3');
    expect(bank.decodedBytes).toBe(12);
  } finally { vi.unstubAllGlobals(); }
});

it('accounts for every audio asset and every referenced zone', () => {
  const manifest = JSON.parse(readFileSync(new URL('samples.json', music), 'utf8')) as Record<string, string>[];
  const recordings = JSON.parse(readFileSync(new URL('sfx/recordings/rights.json', assets), 'utf8')) as Record<string, string>[];
  const files = readdirSync(assets, { recursive: true, encoding: 'utf8' }).filter(file => !file.startsWith('generated/') && /\.(mp3|wav|ogg|flac|m4a|opus|aac)$/iu.test(file));
  expect(files.sort()).toEqual(manifest.map(row => 'music/' + row['file'])
    .concat(recordings.map(row => 'sfx/recordings/' + row['file'])).sort());
  for (const row of [...manifest, ...recordings]) {
    for (const field of ['file', 'source', 'author', 'licenceUrl', 'checked', 'changes']) expect(row[field]).toBeTruthy();
    expect(row['licence']).toBe('CC0-1.0');
  }
  for (const file of readdirSync(music).filter(name => name.endsWith('.song.json'))) {
    const song = compileSong(JSON.parse(readFileSync(new URL(file, music), 'utf8')));
    for (const note of song.notes) {
      const name = song.channels[note.channel]!.sample;
      if (name) expect(files).toContain('music/' + sampleZone(name, note.midi, note.velocity).file);
    }
  }
});
