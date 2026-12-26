import { describe, expect, it } from 'vitest';
import { CombatMusicSignal, EncounterMusic, nearbyThreat, musicSpaceContext, SailingMusicSignal, worldMusicContext } from './music-context.js';

describe('music context from game state', () => {
  it('maps spaces to music zones and mood tags', () => {
    expect(musicSpaceContext({ generator: 'island', environment: 'outdoor', audioBed: 'estate' })).toEqual({ zone: 'overworld', tags: [] });
    expect(musicSpaceContext({ generator: 'homestead', environment: 'outdoor', audioBed: 'homestead' })).toEqual({ zone: 'homestead', tags: [] });
    expect(musicSpaceContext({ generator: 'village_interior', environment: 'indoor', audioBed: 'homestead' })).toEqual({ zone: 'interior', tags: [] });
    expect(musicSpaceContext({ generator: 'cellar', environment: 'underground', audioBed: 'cave' })).toEqual({ zone: 'cellar', tags: [] });
    expect(musicSpaceContext({ generator: 'delve_lobby', environment: 'underground', audioBed: 'cave' })).toEqual({ zone: 'delve', tags: ['delve:lobby'] });
    expect(musicSpaceContext({
      generator: 'roguelike', environment: 'underground', audioBed: 'cave',
      rogueRoom: { seed: 1, roomNumber: 3, roomKind: 'boss', theme: 'volcanic' },
    })).toEqual({ zone: 'delve', tags: ['delve:volcanic', 'room:boss'] });
    // A ground without music of its own is not silent.
    expect(musicSpaceContext({ generator: 'roguelike', environment: 'underground', audioBed: 'cave', rogueRoom: { theme: 'ice', roomKind: 'combat' } as never }).tags).toEqual(['delve:ice', 'delve:cave', 'room:combat']);
  });

  it('only reports the biome outdoors and translates rain', () => {
    const indoors = worldMusicContext({ space: { generator: 'village_interior', environment: 'indoor', audioBed: 'homestead' }, biome: 'lava', raining: true, combat: false });
    expect(indoors.tags).toEqual([]);
    const inn = worldMusicContext({ space: { generator: 'village_interior', environment: 'indoor', audioBed: 'homestead' },
      inn: true, biome: null, raining: false, combat: false });
    expect(inn).toMatchObject({ zone: 'interior', tags: ['room:inn'] });
    expect(indoors).toMatchObject({ scene: 'world', zone: 'interior', biome: null, weather: 'rain', combat: false });
    const outdoors = worldMusicContext({ space: { generator: 'island', environment: 'outdoor', audioBed: 'estate' }, biome: 'volcanic_ash', raining: false, combat: true });
    expect(outdoors).toMatchObject({ zone: 'overworld', biome: 'volcanic_ash', weather: 'clear', combat: true });
  });

  it('detects awake, living enemies within range in the same space', () => {
    const player = { x: 0, y: 0 };
    const enemy = { x: 30, y: 40, health: 10, spaceId: 5, wanderDirection: 'down' };
    expect(nearbyThreat([enemy], player, 5, 50).count).toBe(1);
    expect(nearbyThreat([enemy], player, 5, 49).count).toBe(0);
    expect(nearbyThreat([{ ...enemy, spaceId: 6 }], player, 5, 50).count).toBe(0);
    // The music does not give away that a sleepy camp is near, nor that somebody has begun to wonder.
    for (const wanderDirection of ['watching', 'suspicious']) expect(nearbyThreat([{ ...enemy, wanderDirection }], player, 5, 50).count).toBe(0);
    expect(nearbyThreat([{ ...enemy, wanderDirection: 'searching' }], player, 5, 50).count).toBe(1);
    expect(nearbyThreat([{ ...enemy, health: 0 }], player, 5, 50).count).toBe(0);
    expect(nearbyThreat([{ ...enemy, wanderDirection: 'dormant' }], player, 5, 50).count).toBe(0);
  });

  it('keeps a fight going between swings, then lets it end', () => {
    const signal = new CombatMusicSignal(4_000);
    expect(signal.observe({ nowMs: 0, hostileNearby: false, struckEnemy: false })).toBe(false);
    expect(signal.observe({ nowMs: 100, hostileNearby: false, struckEnemy: true })).toBe(true);
    expect(signal.observe({ nowMs: 3_000, hostileNearby: false, struckEnemy: false })).toBe(true);
    expect(signal.observe({ nowMs: 4_200, hostileNearby: false, struckEnemy: false })).toBe(false);
    expect(signal.observe({ nowMs: 5_000, hostileNearby: true, struckEnemy: false })).toBe(true);
    signal.reset();
    expect(signal.observe({ nowMs: 5_001, hostileNearby: false, struckEnemy: false })).toBe(false);
  });

  it('tracks open-water sailing under full sail and holds across short stops, tacking, and stepping off', () => {
    const signal = new SailingMusicSignal(10_000);
    const base = { nowMs: 0, topside: true, aboard: true, openWater: true, sailsSet: true, fullSail: true, underWay: true };

    // Lying still, furled, harbour/river, or unmounted/ferry never start sea music.
    expect(signal.observe({ ...base, nowMs: 0, underWay: false })).toEqual({ sea: false, fullSail: false });
    expect(signal.observe({ ...base, nowMs: 100, sailsSet: false, fullSail: false })).toEqual({ sea: false, fullSail: false });
    expect(signal.observe({ ...base, nowMs: 200, openWater: false })).toEqual({ sea: false, fullSail: false });
    expect(signal.observe({ ...base, nowMs: 300, aboard: false })).toEqual({ sea: false, fullSail: false });

    // Half sail on open water sets sea zone without full-sail tag.
    expect(signal.observe({ ...base, nowMs: 1_000, fullSail: false })).toEqual({ sea: true, fullSail: false });
    const halfSailCtx = worldMusicContext({
      space: { generator: 'island', environment: 'outdoor', audioBed: 'estate' },
      biome: 'water', raining: false, combat: false, sailing: { sea: true, fullSail: false },
    });
    expect(halfSailCtx).toMatchObject({ zone: 'sea', biome: 'water', tags: [] });

    // Full sail on open water sets sea zone + sail:full.
    expect(signal.observe({ ...base, nowMs: 2_000 })).toEqual({ sea: true, fullSail: true });
    const fullSailCtx = worldMusicContext({
      space: { generator: 'island', environment: 'outdoor', audioBed: 'estate' },
      biome: 'water', raining: false, combat: false, sailing: { sea: true, fullSail: true },
    });
    expect(fullSailCtx).toMatchObject({ zone: 'sea', biome: 'water', tags: ['sail:full'] });

    // Short stop, tacking (speed/sails drop), or stepping off briefly hold without jumping.
    expect(signal.observe({ ...base, nowMs: 6_000, underWay: false })).toEqual({ sea: true, fullSail: true });
    expect(signal.observe({ ...base, nowMs: 8_000, sailsSet: false, fullSail: false })).toEqual({ sea: true, fullSail: true });
    expect(signal.observe({ ...base, nowMs: 11_000, aboard: false, openWater: false })).toEqual({ sea: true, fullSail: true });
    // After the 10s hold expires, sea music releases.
    expect(signal.observe({ ...base, nowMs: 12_500, aboard: false, openWater: false })).toEqual({ sea: false, fullSail: false });

    // Stepping indoors clears sailing immediately without waiting for the hold.
    expect(signal.observe({ ...base, nowMs: 20_000 })).toEqual({ sea: true, fullSail: true });
    expect(signal.observe({ ...base, nowMs: 20_100, topside: false })).toEqual({ sea: false, fullSail: false });
    expect(signal.observe({ ...base, nowMs: 20_200, aboard: false, openWater: false })).toEqual({ sea: false, fullSail: false });
  });
});

describe('live encounters', () => {
  const frame = { nearby: { count: 0, elite: false }, time: 0, combat: false, struck: false, space: 0, moving: false, run: null, health: 800, winded: false, defence: null };
  it('ignores ordinary weapon recovery and only signs a knockout once', () => {
    const signal = new EncounterMusic();
    const recovery = { ...frame, defence: { kind: 'recovery', startedTick: 50n, readyTick: 110n } };
    signal.observe(frame);
    expect(signal.observe(recovery).defeated).toBe(false);
    expect(signal.observe({ ...recovery, winded: true }).defeated).toBe(true);
    expect(signal.observe({ ...recovery, winded: true }).defeated).toBe(false);
  });

  it('separates a lost run from a voluntary exit and a reward', () => {
    const signal = new EncounterMusic();
    const guardian = { ...frame, run: { roomKind: 'boss', phase: 'combat', wave: 2, maximumWaves: 3, theme: 'cave' } };
    expect(signal.observe(guardian).intensity).toBe(3);
    expect(signal.observe(frame).defeated).toBe(true);
    signal.observe({ ...guardian, run: { ...guardian.run, phase: 'reward' } });
    expect(signal.observe(frame).defeated).toBe(false);
    signal.observe(guardian);
    signal.abandon(0);
    expect(signal.observe(frame).defeated).toBe(false);
  });

  it('never promotes a lone opponent on hits or elapsed time, and holds a thinning pack until disengagement', () => {
    const signal = new EncounterMusic();
    const fight = { ...frame, combat: true, nearby: { count: 1, elite: false } };
    for (let time = 0; time < 300; time++) {
      expect(signal.observe({ ...fight, time, struck: true })).toMatchObject({ level: 1, intensity: 1, guardian: null });
    }
    for (const count of [2, 3, 4, 1]) {
      const level = count === 2 || count === 3 ? 2 : 3;
      expect(signal.observe({ ...fight, nearby: { count, elite: false } })).toMatchObject({ level, guardian: null });
    }
    expect(signal.observe(frame).level).toBe(0);
    expect(signal.observe({ ...fight, nearby: { count: 1, elite: true } })).toMatchObject({ level: 3, guardian: null });
  });

  it('reserves the metal entry for an authored guardian finale', () => {
    const run = { roomKind: 'combat', phase: 'combat', wave: 0, maximumWaves: 3, theme: 'volcanic' };
    for (const roomKind of ['combat', 'elite', 'boss']) {
      const signal = new EncounterMusic();
      for (const wave of [0, 1, 2]) {
        const cue = signal.observe({ ...frame, run: { ...run, roomKind, wave } });
        expect(cue.level).toBe(roomKind === 'boss' ? 4 : wave === 2 || roomKind === 'elite' ? 3 : 2);
        expect(cue.guardian).toBe(roomKind === 'boss' && wave === 2 ? 'volcanic' : null);
      }
      expect(signal.observe({ ...frame, combat: true, run: { ...run, phase: 'reward' } }).level).toBe(0);
    }
  });
});
