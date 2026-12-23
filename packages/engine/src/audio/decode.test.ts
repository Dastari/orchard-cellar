import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeClip, gaplessRange } from './decode.js';

it('aligns WebKit and gapless decoders for both instruments and guardian layers', async () => {
  for (const [file, frames] of [['grand_48_soft.mp3', 1225980], ['guardians/cave/band_44.mp3', 460174]] as const) {
    const bytes = new Uint8Array(readFileSync(new URL('../../../assets/music/' + file, import.meta.url))).buffer;
    const range = gaplessRange(bytes)!;
    expect(range).toMatchObject({ frames, offset: 1105, rate: 44100 });
    for (const rate of [44100, 48000]) {
      const raw = { length: Math.round(range.padded * rate / 44100), sampleRate: rate, numberOfChannels: 1,
        getChannelData: () => new Float32Array([0]) };
      const ctx = { decodeAudioData: async () => raw, createBuffer: (_: number, length: number) => ({ length, copyToChannel() {} }) };
      const trimmed = await decodeClip(ctx as unknown as BaseAudioContext, bytes);
      expect(trimmed.length).toEqual(Math.round(frames * rate / 44100));
      raw.length = trimmed.length;
      expect(await decodeClip(ctx as unknown as BaseAudioContext, bytes)).toBe(raw);
    }
  }
});
