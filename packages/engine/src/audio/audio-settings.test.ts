import { expect, it } from 'vitest';
import { DEFAULT_AUDIO_SETTINGS, readAudioSettings } from './audio-bus.js';

it('keeps sounds off for a player who had turned them off before the buses were split', () => {
  expect(readAudioSettings('{"master":0.8,"music":0.7,"sfx":0}')).toMatchObject({ sfx: 0, ambience: 0, interface: 0 });
});
it('carries an older loudness over, and never past full', () => {
  expect(readAudioSettings('{"sfx":0.35}')).toMatchObject({ ambience: DEFAULT_AUDIO_SETTINGS.ambience, interface: DEFAULT_AUDIO_SETTINGS.interface });
  expect(readAudioSettings('{"sfx":1}').ambience).toBeCloseTo(0.2 / 0.35);
  expect(readAudioSettings('{"sfx":2}').interface).toBe(1);
});
it('leaves the new settings alone, and starts afresh without any', () => {
  expect(readAudioSettings('{"sfx":0,"ambience":0.6,"interface":0.1}')).toMatchObject({ sfx: 0, ambience: 0.6, interface: 0.1 });
  expect(readAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
  expect(readAudioSettings('not json')).toEqual(DEFAULT_AUDIO_SETTINGS);
});
