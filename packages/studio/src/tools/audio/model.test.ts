import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio } from '@orchard/engine/audio/audio-bus';
import { AUDIO_PREVIEW_SFX, AUDIO_PREVIEW_SONGS, AUDIO_RECORDED_SONGS, AudioPreviewModel, audioCueNames } from './model.js';

function fakeAudio() {
  return {
    unlock: vi.fn(async () => undefined), playSong: vi.fn(async () => undefined), playSfx: vi.fn(async () => undefined),
    stop: vi.fn(), getStatus: vi.fn(() => ({ unlocked: true, state: 'running' as const, song: null, rule: null, meter: 0,
      ambience: { season: 'spring' as const, time: 'day' as const, location: 'estate' as const } })),
    setSeason: vi.fn(async () => undefined), setAmbienceContext: vi.fn(), setMusicContext: vi.fn(), playFootstep: vi.fn(async () => undefined),
    fadeOutForNavigation: vi.fn(async () => undefined), getSettings: vi.fn(() => ({ master: 1, music: 1, sfx: 1, ambience: 1, interface: 1, musicInBackground: false, soundsInBackground: false })),
    setVolume: vi.fn(), setBackgroundPlayback: vi.fn(),
  } satisfies GameAudio;
}

describe('Audio Preview model', () => {
  it('constructs no playback system until the user explicitly plays a cue', async () => {
    const audio = fakeAudio(); const factory = vi.fn(() => audio); const model = new AudioPreviewModel(factory);
    expect(model.audioConstructed()).toBe(false); expect(factory).not.toHaveBeenCalled();
    await model.playSong('audition_day');
    expect(factory).toHaveBeenCalledOnce(); expect(audio.unlock).toHaveBeenCalledBefore(audio.playSong);
  });

  it('lists every authored song and sound effect from the shared asset sources', () => {
    expect(AUDIO_PREVIEW_SONGS[0]).toBe('audition_camp');
    expect(AUDIO_PREVIEW_SONGS).toEqual(expect.arrayContaining(['title', 'full_sail', 'the_well_star', 'audition_day', 'air_open_land_1', 'draft_pursuit', 'chairs_on_tables']));
    expect([...AUDIO_RECORDED_SONGS].sort()).toEqual([
      'audition_camp', 'audition_day', 'draft_cavern', 'draft_delve_cavern',
      'draft_farm', 'draft_willowharbour', 'full_sail', 'hearth_thread', 'the_well_star', 'title',
    ]);
    expect(AUDIO_PREVIEW_SFX).toContain('footstep_cellar'); expect(AUDIO_PREVIEW_SFX).toContain('wind_gust');
    expect(AUDIO_PREVIEW_SFX).toContain('tool_swing');
    for (const file of readdirSync(new URL('../../../../assets/sfx/recordings/', import.meta.url))) {
      if (file.endsWith('.mp3')) expect(AUDIO_PREVIEW_SFX).toContain('recording:' + file.slice(0, -4));
    }
    expect(audioCueNames(['/a/music/theme_b.song.json', '/a/music/theme_a.song.json', '/a/music/readme.md'], '.song.json'))
      .toEqual(['theme_a', 'theme_b']);
  });
});
