import { readFileSync, readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { validateRecordedMusicManifest, type RecordedMusicManifest } from './cue-playback.js';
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
    const voice = { channel: song.channels[0]!, note: song.notes[0]!, start: 2, duration: 1, velocity: 0.6, resumed: false };
    expect(bank.play(context, voice, {} as AudioNode, new Set())).toBe(2);
    expect(bank.dropped).toBe(1);
    await Promise.all([bank.prepare(context, song), bank.prepare(context, song)]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledWith('/generated/music/upright_60_soft.mp3',
      { signal: expect.any(AbortSignal) });
    expect(bank.decodedBytes).toBe(12);
  } finally { vi.unstubAllGlobals(); }
});

it('asks for a sample of its own release', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  vi.stubGlobal('fetch', fetcher); vi.stubEnv('VITE_PWA_BUILD_ID', 'new/build');
  try {
    const context = { decodeAudioData: vi.fn().mockResolvedValue({ length: 3, numberOfChannels: 1 }) } as unknown as BaseAudioContext;
    await new SampleBank().prepare(context, compileSong(source));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/generated/music/upright_60_soft.mp3?build=new%2Fbuild']);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});

it('accounts for every audio asset and every referenced zone', () => {
  const manifest = JSON.parse(readFileSync(new URL('samples.json', music), 'utf8')) as Record<string, string>[];
  const recordings = JSON.parse(readFileSync(new URL('sfx/recordings/rights.json', assets), 'utf8')) as Record<string, string>[];
  const phrases = JSON.parse(readFileSync(new URL('soundplan/rights.json', music), 'utf8')) as { files: string[] };
  const musicRecordings = JSON.parse(readFileSync(new URL('recordings/rights.json', music), 'utf8')) as Record<string, string>[];
  const recordedManifest = JSON.parse(readFileSync(new URL('recordings/manifest.json', music), 'utf8')) as RecordedMusicManifest;
  const credits = JSON.parse(readFileSync(new URL('guardians/credits.json', music), 'utf8')) as {
    tracks: Record<string, { files: string[] }>;
  };
  const prints = Object.entries(credits.tracks).flatMap(([id, track]) => track.files.map(file => 'music/guardians/' + id + '/' + file));
  const files = readdirSync(assets, { recursive: true, encoding: 'utf8' }).filter(file => !file.startsWith('generated/') && /\.(mp3|wav|ogg|flac|m4a|opus|aac)$/iu.test(file));
  expect(files.sort()).toEqual(manifest.map(row => 'music/' + row['file'])
    .concat(recordings.map(row => 'sfx/recordings/' + row['file']),
      musicRecordings.map(row => 'music/recordings/' + row['file']),
      phrases.files.map(file => 'music/soundplan/' + file),
      prints).sort());
  for (const row of [...manifest, ...recordings]) {
    for (const field of ['file', 'source', 'author', 'licenceUrl', 'checked', 'changes']) expect(row[field]).toBeTruthy();
    if (recordings.includes(row) && row['source'] === 'generated') {
      expect(row['licence']).toBe('OpenAI output terms');
      expect(row['licenceUrl']).toBe('https://openai.com/policies/terms-of-use/');
      expect(row['tool']).toBe('OpenAI Sound');
      expect(row['model']).toBeTruthy();
      expect(row['date']).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
      expect(row['prompt']).toMatchObject({ caption: { description: expect.any(String) } });
    } else {
      expect(row['licence']).toBe('CC0-1.0');
      const layers = (row as { layers?: { file: string }[] }).layers ?? [];
      for (const layer of layers) expect(recordings.find(r => r['file'] === layer.file)?.['licence']).toBe('CC0-1.0');
    }
  }
  for (const row of musicRecordings) {
    for (const field of ['file', 'origin', 'source', 'author', 'tool', 'licence', 'licenceUrl', 'date', 'checked', 'changes']) {
      expect(row[field], row['file'] + ' ' + field).toBeTruthy();
    }
    expect(row['origin']).toBe('made for this game');
  }
  const songFiles = new Set(readdirSync(music).filter(name => name.endsWith('.song.json')).map(name => name.replace(/\.song\.json$/u, '')));
  expect(validateRecordedMusicManifest(recordedManifest, songFiles)).toEqual([]);
  expect(Object.values(recordedManifest.cues).map(entry => entry.file).sort())
    .toEqual(musicRecordings.map(row => row['file']).sort());
  for (const file of readdirSync(music).filter(name => name.endsWith('.song.json'))) {
    const song = compileSong(JSON.parse(readFileSync(new URL(file, music), 'utf8')));
    for (const note of song.notes) {
      const name = song.channels[note.channel]!.sample;
      if (name) expect(files).toContain('music/' + sampleZone(name, note.midi, note.velocity, note.take).file);
    }
  }
});

it('integrates in-bar ramps and mixed meters, with beat-synchronous layer entries after a checkpoint', () => {
  const song = compileSong({ ...source, loopBars: 3, meter: [[1, 3, 4], [2, 5, 8]],
    tempo: [[2, 60], [10, 120, 'linear'], [24, 48, 'linear']], intensity: [[4, 1], [30, 3]] });
  expect(song.barSteps).toEqual([0, 16, 28, 38]);
  expect(song.beatAt(30)).toBe(2);
  expect(song.secondsAt(10)).toBeCloseTo(0.5 + 2 * Math.log(2), 10);
  for (let step = 0; step <= 38; step += 0.125) expect(song.stepAt(song.secondsAt(step))).toBeCloseTo(step, 9);
  const setIntensity = vi.fn();
  const seq = new Sequencer({ currentTime: () => 0, playVoice: vi.fn(), setIntensity, setInterval: vi.fn(), clearInterval: vi.fn() });
  seq.start(song, { at: 0, fromStep: 3.5, loop: false });
  seq.tick(song.lengthSeconds);
  expect(setIntensity).toHaveBeenCalledWith(1, song.secondsAt(4) - song.secondsAt(3.5), song.secondsAt(8) - song.secondsAt(4));
  expect(setIntensity).toHaveBeenCalledWith(3, song.secondsAt(30) - song.secondsAt(3.5), 0.625);
  expect(() => compileSong({ ...source, meter: [[0, 3, 5]] })).toThrow();
  expect(() => compileSong({ ...source, tempo: [[0, 80, 'linear']] })).toThrow();
});

it('repedals on the same clock as a changing tempo, and joins successive bows', () => {
  const grand: SongSource = { ...source, tempo: [], intensity: [], channels: [{ patch: 'pluck', sample: 'grand', patterns: ['a'], vol: 1 }],
    patterns: { a: { steps: 16, notes: [[0, 'C3', 2], [4, 'G4', 2], [8, 'E4', 2]] } } };
  const cue = compileSong({ ...grand, pedal: [[0, 'down'], [4, 'half'], [8, 'up']] });
  expect(cue.notes.map(n => n.holdSeconds)).toEqual([0.5, 0.25, 0]);
  expect(cue.notes[0]!.releaseSeconds!).toBeGreaterThan(cue.notes[2]!.releaseSeconds!);
  expect(compileSong(grand).notes[1]!.holdSeconds).toBeGreaterThan(0);
  expect(() => compileSong({ ...grand, pedal: [[2, 'up'], [1, 'down']] })).toThrow();
  const bows = compileSong({ ...grand, channels: [{ patch: 'strings', sample: 'cellos', patterns: ['a'], vol: 1 }],
    patterns: { a: { steps: 16, notes: [[0, 'D3', 4], [4, 'F3', 4]] } } });
  expect(bows.notes[1]!.bowJoin).toBe(true);
  expect(bows.notes[0]!.releaseSeconds!).toBeGreaterThan(1);
});

it('preserves the old eighth as the new quarter in triple meter on the live clock', () => {
  const song = compileSong({ ...source, bpm: 90, loopBars: 3, tempo: [[16, 180]], meter: [[1, 3, 4]],
    intensity: [[16, 2], [28, 3]] });
  expect(song.secondsAt(16) - song.secondsAt(14)).toBeCloseTo(song.secondsAt(20) - song.secondsAt(16));
  expect(song.secondsAt(28) - song.secondsAt(16)).toBeCloseTo(1);
  const setIntensity = vi.fn();
  const live = new Sequencer({ currentTime: () => 0, playVoice: vi.fn(), setIntensity, setInterval: vi.fn(), clearInterval: vi.fn() });
  live.start(song, { at: 0, loop: false });
  live.tick(song.lengthSeconds);
  expect(setIntensity.mock.calls.map(c => c[1])).toEqual([song.secondsAt(16), song.secondsAt(28)]);
});

it('preloads only the pinned recording and reuses its root and offset on resume', async () => {
  const song = compileSong(source);
  const zone = { ...sampleZone('upright', 60, 1), file: 'preview_take.mp3', root: 60, offset: 0.012 };
  const bank = new SampleBank();
  const fetcher = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  const param = { linearRampToValueAtTime: vi.fn(), setValueAtTime: vi.fn() };
  const node = { gain: param, connect: vi.fn().mockReturnThis() };
  const player = { ...node, detune: param, playbackRate: { value: 0 }, start: vi.fn(), stop: vi.fn() };
  const context = {
    decodeAudioData: vi.fn().mockResolvedValue({ length: 300, numberOfChannels: 1 }),
    createGain: () => node, createBufferSource: () => player,
  } as unknown as BaseAudioContext;
  vi.stubGlobal('fetch', fetcher);
  try {
    await bank.prepare(context, song, '/test/', new Map(song.notes.map(note => [note, zone])));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/test/preview_take.mp3']);
    bank.play(context, { note: song.notes[0]!, channel: song.channels[0]!, start: 2, duration: 0.5,
      velocity: 0.9, resumed: true }, {} as AudioNode, new Set());
    expect(player.playbackRate.value).toBe(1);
    expect(player.start).toHaveBeenCalledWith(2, 0.012);
    await bank.prepare(context, song);
    expect(fetcher).toHaveBeenLastCalledWith('/generated/music/upright_60_soft.mp3', expect.anything());
  } finally { vi.unstubAllGlobals(); }
});
