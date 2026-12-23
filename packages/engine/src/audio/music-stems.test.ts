import { readFileSync, readdirSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { guardianPeak, StemDeck, type GuardianManifest, type StemManifest } from './music-stems.js';
import { compileSong } from './sequencer.js';

const manifest: StemManifest = {
  sampleRate: 44100,
  score: {
    name: 'print', bpm: 90, loopBars: 6, stepsPerBeat: 4, beatsPerBar: 4, swing: 0, masterGainDb: 0,
    channels: [], patterns: {}, tempo: [[16, 110, 'linear'], [32, 180]], meter: [[2, 3, 4]],
  },
  chunks: [0, 2, 4].map(startBar => ({
    startBar, endBar: startBar + 2,
    files: { drums: 'drums_' + startBar + '.flac', band: 'band_' + startBar + '.flac',
      orchestra: 'orchestra_' + startBar + '.flac', lead: 'lead_' + startBar + '.flac' },
  })),
};
const song = compileSong(manifest.score);
const bar = (i: number) => song.secondsAt(song.barSteps[i]!);

function fixture(frameError = 0) {
  const gains: { gain: { setValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn> } }[] = [];
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: () => void }[] = [];
  const audio = {
    currentTime: 0, sampleRate: 44100,
    createGain() {
      const node = { gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect() {}, disconnect() {} };
      gains.push(node);
      return node;
    },
    createBufferSource() {
      const node = { start: vi.fn(), stop: vi.fn(), playbackRate: { value: 1 }, connect() {}, disconnect() {}, onended() {} };
      sources.push(node);
      return node;
    },
    async decodeAudioData(buf: ArrayBuffer) {
      const length = new Uint32Array(buf)[0]! + frameError;
      return { numberOfChannels: 2, sampleRate: 44100, length, duration: length / 44100 };
    },
  };
  const read = vi.fn(async (file: string) => {
    const i = Number(file.split('_')[1]!.split('.')[0]);
    return new Uint32Array([Math.round(bar(i + 2) * 44100) - Math.round(bar(i) * 44100)]).buffer;
  });
  const prepare = (from = 0, data = manifest) =>
    StemDeck.prepare(audio as unknown as BaseAudioContext, {} as AudioNode, data, read, from);
  return { gains, sources, audio, read, prepare };
}

it('keeps all four stems on the same clock across tempo and meter changes, one section ahead', async () => {
  const { prepare, sources, read, gains } = fixture();
  const deck = await prepare(1);
  const ended = vi.fn();
  const origin = 10 - bar(1);
  const boundary = (441000 - Math.round(bar(1) * 44100) + Math.round(bar(2) * 44100)) / 44100;
  expect(read).toHaveBeenCalledTimes(4);
  deck.start(10, ended, { lead: 0 });
  deck.mixAtBar(2, { lead: 1, band: 0 });
  expect(gains[4]!.gain.setValueAtTime).toHaveBeenCalledWith(0, origin + bar(2));
  expect(gains[4]!.gain.linearRampToValueAtTime).toHaveBeenCalledWith(1, origin + bar(2) + 1 / 3);
  expect(() => deck.mixAtBar(2, { drums: 0 })).toThrow();
  expect(() => deck.mixAtBar(3, { lead: 2 })).toThrow();
  await vi.waitFor(() => expect(sources).toHaveLength(8));
  expect(read).toHaveBeenCalledTimes(8);
  for (const source of sources.slice(0, 4)) {
    expect(source.start).toHaveBeenCalledWith(10, Math.round(bar(1) * 44100) / 44100);
    expect(source.stop).toHaveBeenCalledWith(boundary);
    source.onended();
  }
  await vi.waitFor(() => expect(sources).toHaveLength(12));
  for (const source of sources.slice(4, 8)) {
    expect(source.start).toHaveBeenCalledWith(boundary, 0);
    source.onended();
  }
  for (const source of sources.slice(8)) source.onended();
  expect(ended).toHaveBeenCalledExactlyOnceWith(undefined);
});

it('cancels pending decodes and fades active strips on interruption', async () => {
  const { prepare, sources, gains } = fixture();
  const deck = await prepare();
  const ended = vi.fn();
  deck.start(0, ended);
  deck.stop();
  for (const source of sources) source.onended();
  await Promise.resolve();
  expect(sources).toHaveLength(4);
  expect(gains[0]!.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 0.06);
  expect(ended).not.toHaveBeenCalled();
});

it('rejects a missing bar, padded renders or a late section instead of starting it off-grid', async () => {
  const { prepare, sources, audio } = fixture();
  await expect(prepare(0, { ...manifest, chunks: manifest.chunks.slice(1) })).rejects.toThrow(/section/);
  await expect(fixture(1105).prepare()).rejects.toThrow(/length/);
  const deck = await prepare();
  const ended = vi.fn();
  deck.start(0, ended);
  audio.currentTime = bar(2) + 0.01;
  await vi.waitFor(() => expect(ended).toHaveBeenCalledWith(expect.any(Error)));
  expect(sources).toHaveLength(4);
});

it('requires the boss level, matching guardian and an authored closing wave before loading any stems', () => {
  for (const [theme, rule] of [['dungeon', 'crypt_guardian'], ['cave', 'cavern_guardian'], ['volcanic', 'caldera_guardian']] as const) {
    for (const level of [0, 1, 2, 3]) expect(guardianPeak(level, theme, rule)).toBeNull();
    expect(guardianPeak(4, null, rule)).toBeNull();
    expect(guardianPeak(4, theme, 'pursuit')).toBeNull();
    expect(guardianPeak(4, theme, rule)).toBe(theme);
  }
});

it('accounts for every distributed guardian stem, including sparse sections and source credits', () => {
  const root = new URL('../../../assets/music/guardians/', import.meta.url);
  const credits = JSON.parse(readFileSync(new URL('credits.json', root), 'utf8'));
  for (const theme of readdirSync(root).filter(id => id !== 'credits.json')) {
    const data = JSON.parse(readFileSync(new URL(theme + '/manifest.json', root), 'utf8')) as GuardianManifest;
    expect(data.sections.peak).toBe(data.sections.pickup + 1);
    expect(data.sections.rest).toBeLessThan(data.score.loopBars);
    const files = readdirSync(new URL(theme, root)).filter(f => f !== 'manifest.json').sort();
    expect(data.chunks.flatMap(c => Object.values(c.files)).sort()).toEqual(files);
    const credit = credits.tracks[theme];
    expect(credit.files.sort()).toEqual(files);
    expect(credit.sourceIds.length).toBeGreaterThan(0);
    for (const id of credit.sourceIds) {
      const source = credits.sources[id];
      for (const key of ['file', 'source', 'author', 'changes', 'licenceUrl', 'checked']) expect(source[key], id + ' ' + key).toBeTruthy();
      expect(['CC-BY-4.0', 'CC0-1.0']).toContain(source.licence);
    }
  }
});

it('allows a quiet MP3 section without downloading or waiting for silent parts', async () => {
  const { prepare, sources, read } = fixture();
  const deck = await prepare(0, { ...manifest, chunks: manifest.chunks.map(c => ({
    ...c, files: { orchestra: 'orch_' + c.startBar + '.mp3' },
  })) });
  deck.start(0, vi.fn());
  await vi.waitFor(() => expect(sources).toHaveLength(2));
  sources[0]!.onended();
  await vi.waitFor(() => expect(sources).toHaveLength(3));
  expect(read).toHaveBeenCalledTimes(3);
  deck.stop();
});
