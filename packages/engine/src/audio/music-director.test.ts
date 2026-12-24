import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MUSIC_CONTEXT,
  MusicDirector,
  ruleSongs,
  seededRandom,
  selectMusicRule,
  validateAudioAssignment,
  type AudioAssignment,
  type MusicCommand,
  type MusicContext,
} from './music-director.js';

import { type RecordedMusicManifest } from './cue-playback.js';

const musicRoot = new URL('../../../assets/music/', import.meta.url);
const shipped = JSON.parse(readFileSync(new URL('audio-assignment.json', musicRoot), 'utf8')) as AudioAssignment;
const shippedRecordings = JSON.parse(readFileSync(new URL('recordings/manifest.json', musicRoot), 'utf8')) as RecordedMusicManifest;
const shippedSongs = new Set(readdirSync(musicRoot).filter((name) => name.endsWith('.song.json')).map((name) => name.replace(/\.song\.json$/u, '')));
const shippedPlayableCues = new Set([...shippedSongs, ...Object.keys(shippedRecordings.cues)]);

const world = (patch: Partial<MusicContext> = {}): MusicContext => ({ ...DEFAULT_MUSIC_CONTEXT, ...patch });

const assignment: AudioAssignment = {
  format: 'orchard-audio-assignment-v1',
  defaults: { silenceSeconds: [100, 200], entrySilenceSeconds: [10, 20], fadeInSeconds: 3, fadeOutSeconds: 6, stingerCooldownSeconds: 30 },
  rules: [
    { id: 'title', priority: 1000, when: { scene: ['title'] }, mode: 'continuous', cues: ['audition_camp'] },
    {
      id: 'combat', priority: 900, when: { scene: ['world'], combat: true }, mode: 'combat', cues: ['combat_a'],
      fadeInSeconds: 1, fadeOutSeconds: 3, exitHoldSeconds: 5, enterStinger: 'sting_in', exitStinger: 'sting_out', afterSilenceSeconds: [30, 40],
    },
    { id: 'cellar', priority: 400, when: { zone: ['cellar'] }, mode: 'sparse', cues: ['cellar_a', 'shared'] },
    { id: 'quiet', priority: 300, when: { anyTags: ['hush'] }, mode: 'sparse', cues: [] },
    { id: 'night', priority: 200, when: { scene: ['world'], time: ['dusk', 'night'] }, mode: 'sparse', cues: ['night_a', 'shared'], silenceSeconds: [50, 60] },
    { id: 'day', priority: 100, when: { scene: ['world'] }, mode: 'sparse', cues: [{ song: 'day_a', weight: 3 }, 'day_b'] },
  ],
};

function plays(commands: readonly MusicCommand[]): string[] {
  return commands.map((command) => command.type === 'play' ? `play:${command.song}` : command.type === 'sting' ? `sting:${command.song}` : `stop:${command.fadeSeconds}`);
}

describe('music director rule selection', () => {
  it('chooses the highest-priority matching rule, earliest on ties', () => {
    expect(selectMusicRule(assignment, world({ scene: 'title' }))?.id).toBe('title');
    expect(selectMusicRule(assignment, world({ combat: true, time: 'night' }))?.id).toBe('combat');
    expect(selectMusicRule(assignment, world({ zone: 'cellar', time: 'night' }))?.id).toBe('cellar');
    expect(selectMusicRule(assignment, world({ time: 'dusk' }))?.id).toBe('night');
    expect(selectMusicRule(assignment, world({ tags: ['hush', 'x'] }))?.id).toBe('quiet');
    expect(selectMusicRule(assignment, world())?.id).toBe('day');
  });

  it('routes every shipped context to authored music', () => {
    expect(validateAudioAssignment(shipped, shippedPlayableCues)).toEqual([]);
    const cases: [Partial<MusicContext>, string][] = [
      [{ scene: 'title' }, 'title'],
      [{ scene: 'title', tags: ['camp'] }, 'camp'],
      [{ combat: true, zone: 'delve' }, 'combat'],
      [{ zone: 'delve', tags: ['delve:volcanic'] }, 'delve_volcanic'],
      [{ zone: 'delve' }, 'delve'],
      [{ biome: 'volcanic_ash' }, 'volcanic'],
      [{ zone: 'cellar' }, 'cellar'],
      [{ zone: 'interior', time: 'night' }, 'interior'],
      [{ weather: 'rain', time: 'night' }, 'rain_night'],
      [{ weather: 'rain', time: 'dusk' }, 'rain_night'],
      [{ weather: 'rain', time: 'dawn' }, 'rain'],
      [{ zone: 'interior', tags: ['room:inn'] }, 'inn'],
      [{ zone: 'delve', tags: ['delve:lobby'] }, 'delve'],
      [{ biome: 'desert' }, 'desert'],
      [{ biome: 'oasis' }, 'desert'],
      [{ biome: 'oasis_water', time: 'night' }, 'night'],
      [{ biome: 'desert', combat: true }, 'fight_desert'],
      [{ weather: 'rain', zone: 'interior' }, 'interior'],
      [{ time: 'night' }, 'night'],
      [{ time: 'dusk', zone: 'homestead' }, 'dusk'],
      [{ time: 'dawn', season: 'winter' }, 'day'],
      [{ zone: 'sea', tags: ['sail:full'] }, 'sea_full_sail'],
      [{ zone: 'sea', weather: 'rain', tags: ['sail:full'] }, 'sea_full_sail'],
      [{ zone: 'sea', weather: 'rain', time: 'day' }, 'rain'],
      [{ zone: 'sea', time: 'night' }, 'night'],
      [{ zone: 'sea', combat: true, tags: ['sail:full'] }, 'combat'],
    ];
    for (const [context, rule] of cases) expect(selectMusicRule(shipped, world(context))?.id, JSON.stringify(context)).toBe(rule);
    for (const rule of shipped.rules) for (const song of ruleSongs(rule)) expect(shippedPlayableCues).toContain(song);
  });

  it('accounts for every song, including recovery and the six Studio-only arrangements', () => {
    const catalogue = new Set(shipped.rules.flatMap(ruleSongs).filter((song) => shippedSongs.has(song)));
    for (const rule of shipped.rules) {
      if (rule.enterStinger) catalogue.add(rule.enterStinger);
      if (rule.exitStinger) catalogue.add(rule.exitStinger);
    }
    for (const suffix of ['empty', 'grief', 'bell', 'repeat', 'afterglow', 'monolith', 'furnace', 'crypt_b', 'caldera_b', 'cavern_b']) {
      catalogue.add('draft_' + suffix);
    }
    expect(shippedSongs).toEqual(catalogue);
  });

  it('reports authoring mistakes precisely', () => {
    const broken = {
      ...assignment,
      rules: [
        { id: 'Bad Id', priority: 1, when: {}, mode: 'sparse', cues: [] },
        { id: 'a', priority: 1, when: { zone: ['moon'], mood: ['x'] }, mode: 'loud', cues: ['nope', { song: 'day_a', weight: -1 }], silenceSeconds: [9, 3], enterStinger: 'ghost' },
        { id: 'a', priority: 1, when: {}, mode: 'sparse', cues: [] },
      ],
    };
    const errors = validateAudioAssignment(broken, new Set(['day_a']));
    expect(errors).toEqual(expect.arrayContaining([
      'Bad Id: invalid id', 'a: mode must be continuous/sparse/combat', 'a: unknown condition mood', 'a: invalid zone',
      'a: unknown cue nope', 'a: cue weight must be >= 0', 'a: silenceSeconds must be [min, max] seconds', 'a: unknown enterStinger', 'a: duplicate id', 'a: no playable main cue',
    ]));
    expect(validateAudioAssignment({ format: 'v0' }, new Set())).toHaveLength(1);
  });
});

describe('music director scheduling', () => {
  it('opens with an entry silence, plays one sparse piece, then leaves a long gap', () => {
    const director = new MusicDirector(assignment, seededRandom(7));
    expect(director.update(world(), 0)).toEqual([]);
    const entry = director.state(0);
    expect(entry).toMatchObject({ rule: 'day', phase: 'gap', song: null });
    expect(entry.gapRemainingSeconds).toBeGreaterThanOrEqual(10);
    expect(entry.gapRemainingSeconds).toBeLessThanOrEqual(20);
    expect(director.update(world(), 9.9)).toEqual([]);
    const first = director.update(world(), 20);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ type: 'play', loop: false, fadeSeconds: 3, rule: 'day' });
    expect(director.update(world(), 30)).toEqual([]);
    director.pieceEnded(90);
    const gap = director.state(90);
    expect(gap.phase).toBe('gap');
    expect(gap.gapRemainingSeconds).toBeGreaterThanOrEqual(100);
    expect(gap.gapRemainingSeconds).toBeLessThanOrEqual(200);
    expect(director.update(world(), 189)).toEqual([]);
    expect(plays(director.update(world(), 291))).toHaveLength(1);
  });

  it('is deterministic for a seed and avoids repeating the previous piece', () => {
    const run = (seed: number): string[] => {
      const director = new MusicDirector(assignment, seededRandom(seed));
      const songs: string[] = [];
      let now = 0;
      for (let index = 0; index < 60; index += 1) {
        for (const command of director.update(world(), now)) if (command.type === 'play') { songs.push(command.song); director.pieceEnded(now + 60); now += 60; }
        now += 30;
      }
      return songs;
    };
    expect(run(42)).toEqual(run(42));
    const songs = run(42);
    expect(songs.length).toBeGreaterThan(3);
    for (let index = 1; index < songs.length; index += 1) expect(songs[index]).not.toBe(songs[index - 1]);
  });

  it('crossfades into combat with a stinger, holds through lulls, and exits smoothly', () => {
    const director = new MusicDirector(assignment, seededRandom(1));
    director.update(world(), 0);
    director.update(world(), 30);
    expect(director.state(30).phase).toBe('playing');
    expect(plays(director.update(world({ combat: true }), 40))).toEqual(['sting:sting_in', 'play:combat_a']);
    expect(director.update(world({ combat: true }), 41)).toEqual([]);
    // A four-second lull is shorter than the five-second hold: the loop continues.
    expect(director.update(world(), 44)).toEqual([]);
    expect(director.update(world({ combat: true }), 45)).toEqual([]);
    expect(director.update(world(), 49)).toEqual([]);
    expect(plays(director.update(world(), 50.5))).toEqual(['stop:3', 'sting:sting_out']);
    const after = director.state(50.5);
    expect(after).toMatchObject({ rule: 'day', phase: 'gap' });
    expect(after.gapRemainingSeconds).toBeGreaterThanOrEqual(30);
    expect(after.gapRemainingSeconds).toBeLessThanOrEqual(40);
  });

  it('rate-limits stingers when fights flicker on and off', () => {
    const director = new MusicDirector(assignment, seededRandom(3));
    director.update(world(), 0);
    expect(plays(director.update(world({ combat: true }), 1))).toContain('sting:sting_in');
    expect(plays(director.update(world(), 10))).toContain('sting:sting_out');
    const again = plays(director.update(world({ combat: true }), 12));
    expect(again).toEqual(['play:combat_a']);
  });

  it('keeps a shared piece playing across zones and fades out pieces that do not belong', () => {
    const director = new MusicDirector(assignment, () => 0.99);
    director.update(world({ time: 'night' }), 0);
    const first = director.update(world({ time: 'night' }), 20);
    expect(first).toMatchObject([{ type: 'play', song: 'shared' }]);
    expect(director.update(world({ time: 'night', zone: 'cellar' }), 25)).toEqual([]);
    expect(director.state(25)).toMatchObject({ rule: 'cellar', phase: 'playing', song: 'shared' });
    const leave = plays(director.update(world({ time: 'day' }), 30));
    expect(leave).toEqual(['stop:6']);
    expect(director.state(30)).toMatchObject({ rule: 'day', phase: 'gap' });
  });

  it('shortens, but never lengthens, a silence when the context changes mid-gap', () => {
    const director = new MusicDirector(assignment, () => 0.5);
    director.update(world({ time: 'night' }), 0);
    director.update(world({ time: 'night' }), 20);
    director.pieceEnded(40);
    expect(director.state(40).gapRemainingSeconds).toBeCloseTo(55);
    director.update(world({ zone: 'cellar' }), 41);
    expect(director.state(41).gapRemainingSeconds).toBeCloseTo(20);
  });

  it('plays continuous rules immediately and loops them', () => {
    const director = new MusicDirector(assignment, seededRandom(9));
    expect(director.update(world({ scene: 'title' }), 0)).toEqual([{ type: 'play', song: 'audition_camp', loop: true, fadeSeconds: 3, rule: 'title' }]);
    expect(director.update(world({ scene: 'title' }), 500)).toEqual([]);
    expect(plays(director.update(world(), 600))).toEqual(['stop:6']);
  });

  it('treats an empty cue list as deliberate silence', () => {
    const director = new MusicDirector(assignment, seededRandom(2));
    director.update(world({ tags: ['hush'] }), 0);
    expect(director.update(world({ tags: ['hush'] }), 100)).toEqual([]);
    expect(director.state(100)).toMatchObject({ rule: 'quiet', phase: 'idle' });
  });

  it('restores saved playback and gaps, but never a saved fight', () => {
    const playing = new MusicDirector(assignment, seededRandom(4));
    playing.restore({ rule: 'night', phase: 'playing', song: 'night_a', gapRemainingSeconds: 0 }, 100);
    expect(playing.loops('night')).toBe(false);
    expect(playing.update(world({ time: 'night' }), 101)).toEqual([]);
    expect(playing.state(101)).toMatchObject({ rule: 'night', phase: 'playing', song: 'night_a' });

    const gap = new MusicDirector(assignment, seededRandom(4));
    gap.restore({ rule: 'day', phase: 'gap', song: null, gapRemainingSeconds: 42 }, 10);
    expect(gap.update(world(), 11)).toEqual([]);
    expect(gap.state(11).gapRemainingSeconds).toBeCloseTo(41);

    const fight = new MusicDirector(assignment, seededRandom(4));
    fight.restore({ rule: 'combat', phase: 'playing', song: 'combat_a', gapRemainingSeconds: 0 }, 0);
    expect(fight.state(0)).toMatchObject({ rule: null, phase: 'idle' });
    expect(fight.loops('title')).toBe(true);
  });
});

it('keeps a guardian through brief lulls, then lets recovery override the hold', () => {
  const director = new MusicDirector(shipped, seededRandom(100));
  const entry = world({ combat: true, tags: ['fight:guardian', 'delve:volcanic'] });
  expect(director.update(entry, 0)).toContainEqual(expect.objectContaining({ song: 'draft_caldera' }));
  expect(director.update(world(), 1)).toEqual([]);
  expect(director.state(1).song).toBe('draft_caldera');
  director.recover(1.5);
  expect(director.state(1.5).song).toBeNull();
  expect(director.update(world(), 2)).toEqual([]);
  expect(director.state(2).phase).toBe('gap');
});

it('routes normal, hard and guardian battles to distinct playable scores', () => {
  for (const [tags, cue] of [
    [[], 'fight_crossing'], [['fight:pressure'], 'draft_pursuit'],
    [['fight:guardian', 'delve:dungeon'], 'draft_crypt'], [['fight:guardian', 'delve:cave'], 'draft_cavern'],
  ] as const) {
    const director = new MusicDirector(shipped);
    expect(director.update(world({ combat: true, tags }), 0)).toContainEqual(expect.objectContaining({ song: cue }));
  }
});

it('continues through the title, camp and world handoff and waits for a stable change of place', () => {
  const director = new MusicDirector(shipped, seededRandom(88));
  const rain = world({ weather: 'rain' });
  expect(director.update(world({ scene: 'title' }), 0)).toContainEqual(expect.objectContaining({ song: 'title', rule: 'title' }));
  // Quick sign-in inside title's minPlaySeconds holds title instead of producing a half-second snippet.
  expect(director.update(world({ scene: 'title', tags: ['camp'] }), 0.5)).toEqual([]);
  expect(director.update(world({ scene: 'title', tags: ['camp'] }), 6.5)).toContainEqual(expect.objectContaining({ song: 'audition_camp', rule: 'camp' }));
  expect(director.update(world(), 7)).toContainEqual(expect.objectContaining({ type: 'play', rule: 'day' }));
  expect(director.update(rain, 8)).toEqual([]);
  expect(director.update(world(), 9)).toEqual([]);
  expect(director.update(rain, 9.5)).toEqual([]);
  expect(director.update(rain, 11)).toEqual([]);
  expect(director.update(rain, 11.6)).toContainEqual(expect.objectContaining({ type: 'stop' }));
});

it('plays full_sail under full sail on open sea and holds across brief stops before fading out', () => {
  const director = new MusicDirector(shipped, () => 0);
  const fullSail = world({ zone: 'sea', biome: 'water', tags: ['sail:full'] });
  const calmSea = world({ zone: 'sea', biome: 'water', tags: [] });
  expect(director.update(fullSail, 0)).toEqual([]);
  expect(director.update(fullSail, 4)).toContainEqual(expect.objectContaining({ type: 'play', song: 'full_sail', rule: 'sea_full_sail', loop: false }));
  // Dropping out of full sail for 5s is inside sea_full_sail's 6s exit hold.
  expect(director.update(calmSea, 10)).toEqual([]);
  expect(director.update(calmSea, 15.5)).toEqual([]);
  // Returning to full sail cancels the exit hold without cutting the piece.
  expect(director.update(fullSail, 15.8)).toEqual([]);
  // Staying off full sail past the 6s hold fades full_sail gently over 6s.
  expect(director.update(calmSea, 20)).toEqual([]);
  expect(director.update(calmSea, 26.1)).toEqual([{ type: 'stop', fadeSeconds: 6 }]);
});

it('never assigns a metal part to an ordinary or hard fight, even across the Delve', () => {
  const metal = new Set(['riff', 'mute', 'picked', 'lead', 'harmonic', 'distant', 'snare', 'kick', 'hat', 'crash', 'hightom', 'lowtom']);
  for (const rule of shipped.rules) {
    if (rule.when.tags?.includes('fight:guardian')) continue;
    for (const song of ruleSongs(rule)) {
      if (!shippedSongs.has(song)) continue;
      const cue = JSON.parse(readFileSync(new URL(song + '.song.json', musicRoot), 'utf8'));
      for (const part of cue.channels) expect(metal.has(part.sample), song).toBe(false);
    }
  }
  for (const tags of [[], ['fight:pressure']]) {
    for (const [biome, place] of [['forest', 'pines'], ['oasis', 'desert'], ['lava', 'cinderwake']] as const) {
      expect(selectMusicRule(shipped, world({ combat: true, biome, tags }))?.id).toBe('fight_' + place);
    }
    for (const [theme, place] of [['cave', 'cavern'], ['volcanic', 'caldera'], ['dungeon', 'crypt']]) {
      const rule = selectMusicRule(shipped, world({ combat: true, zone: 'delve', tags: [...tags, 'delve:' + theme] }));
      expect(rule?.id).toBe('fight_' + place);
    }
  }
});

it('returns to sparse local music on leaving danger and avoids recent fragments', () => {
  const d = new MusicDirector(shipped, seededRandom(48));
  const heard = new Set<string>();
  for (let t = 0; t < 100; t += 20) {
    d.update(world({ biome: 'forest', combat: true }), t);
    const reply = d.update(world({ biome: 'forest' }), t + 10);
    const song = reply.find(cmd => cmd.type === 'play')?.song;
    expect(song).toMatch(/^fragment_pine_/u);
    heard.add(song!);
  }
  expect(heard.size).toBe(5);
});

it('keeps the established rests for new pools, including the pause after combat', () => {
  const ranges = [
    [['dusk', 'night', 'rain', 'rain_night', 'desert', 'day'], [20, 60], [150, 360]],
    [['interior', 'inn', 'cellar'], [10, 40], [120, 300]],
    [['delve'], [8, 30], [60, 180]],
    [['home'], [8, 30], [92, 258]],
  ] as const;
  for (const [ids, entry, rest] of ranges) for (const id of ids) {
    const rule = shipped.rules.find(r => r.id === id)!;
    expect(rule.entrySilenceSeconds ?? shipped.defaults.entrySilenceSeconds, id).toEqual(entry);
    expect(rule.silenceSeconds ?? shipped.defaults.silenceSeconds, id).toEqual(rest);
    expect(new Set(rule.fragments).size, id).toBe(6);
    expect(rule.answerCombat, id).toBeFalsy();
  }
  for (const rule of shipped.rules.filter(r => r.mode === 'combat')) expect(rule.afterSilenceSeconds).toEqual([30, 90]);
  const director = new MusicDirector(shipped, () => 0.5);
  director.update(world({ combat: true }), 0);
  expect(director.update(world(), 15).map(c => c.type)).toEqual(['stop']);
  expect(director.state(15)).toMatchObject({ phase: 'gap', gapRemainingSeconds: 60 });
});

it('finishes a running piece or silence across a split of the same old rule', () => {
  const dusk = world({ time: 'dusk' });
  const night = world({ time: 'night' });
  const d = new MusicDirector(shipped, () => 0);
  d.update(dusk, 0);
  expect(d.update(dusk, 20)).toContainEqual(expect.objectContaining({ song: 'last_orange' }));
  d.update(night, 21);
  expect(d.update(night, 24)).toEqual([]);
  expect(d.state(24)).toMatchObject({ rule: 'night', song: 'last_orange' });
  const reload = new MusicDirector(shipped, () => 0);
  reload.restore(d.state(24), 24);
  expect(reload.state(24)).toEqual(d.state(24));
  reload.pieceEnded(80);
  reload.update(dusk, 82);
  reload.update(dusk, 85);
  expect(reload.state(85)).toMatchObject({ rule: 'dusk', gapRemainingSeconds: 145 });
  expect(reload.update(dusk, 229)).toEqual([]);
  expect(reload.update(dusk, 230)).toContainEqual(expect.objectContaining({ type: 'play' }));
});

it('discards a retired track before fetching or seeking and schedules a fresh entry', () => {
  const d = new MusicDirector(shipped, () => 0);
  d.restore({ rule: 'night', song: 'retired_track', phase: 'playing', gapRemainingSeconds: 0 }, 0);
  expect(d.state(0)).toMatchObject({ phase: 'idle', rule: null, song: null });
  const night = world({ time: 'night' });
  expect(d.update(night, 0)).toEqual([]);
  expect(d.update(night, 20)).toContainEqual(expect.objectContaining({ song: 'the_well_star' }));
});
