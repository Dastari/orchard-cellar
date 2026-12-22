import { expect, it, vi } from 'vitest';
import { StemDeck, type StemManifest } from './music-stems.js';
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
