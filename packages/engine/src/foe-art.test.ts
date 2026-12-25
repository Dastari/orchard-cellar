import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LoadedAsset } from '@orchard/ui';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { FOE_ACTORS, foeBlowMoment, foePicture } from './foe-art.js';

interface Sprite { readonly frames: Record<string, unknown[]>; readonly animationFps: Record<string, number>; readonly animationLoop: Record<string, boolean>; readonly tags: string[] }
const sprite = (name: string): Sprite => JSON.parse(readFileSync(new URL(`../../assets/characters/${name}.sprite.json`, import.meta.url), 'utf8')) as Sprite;
const loaded = ({ frames, animationFps, animationLoop }: Sprite): LoadedAsset => ({ metadata: { animations: frames,
  animationMeta: Object.fromEntries(Object.keys(frames).map(name => [name, { fps: animationFps[name], loop: animationLoop[name] }])) } }) as unknown as LoadedAsset;
const wolf = loaded(sprite('foe_moor_wolf')), boar = loaded(sprite('foe_moor_tusker'));
const blow = { startedTick: 100n, tellTicks: 12, activeTicks: 6, recoveryTicks: 12 };

describe('drawn monsters', () => {
  it('has a row, a sprite and every movement in every facing for each of them', () => {
    const enemies = [...bootstrapContentRegistry().enemies.values()], abilities = bootstrapContentRegistry().combatAbilities;
    for (const [kind, name] of FOE_ACTORS) {
      const rows = enemies.filter(enemy => enemy.npcKind === kind);
      expect(rows, kind).toHaveLength(1);
      const { frames, tags } = sprite(name), clips = new Set(['attack', ...(rows[0]!.abilities ?? []).map(id => abilities.get(id)!.clip ?? 'attack')]);
      expect(tags).toContain('actor.enemy');
      expect(frames).toHaveProperty('defeat');
      for (const facing of ['down', 'right', 'up']) {
        for (const group of ['idle', 'walk', 'hurt', ...[...clips].flatMap(clip => ['tell', 'act', 'end'].map(part => `${clip}_${part}`))]) {
          expect(frames[`${group}_${facing}`]?.length, `${name} ${group}_${facing}`).toBeGreaterThan(0);
        }
      }
    }
  });
  it('warns at least half a second, rests after a blow and leaves only goods that somebody works with', () => {
    const { enemies, combatAbilities } = bootstrapContentRegistry();
    const rows = ['recipes', 'processes', 'machines'].map(file => JSON.parse(readFileSync(new URL(`../../assets/content/${file}.json`, import.meta.url), 'utf8')) as unknown);
    // What comes out of the work is not a use of it.
    const worked = JSON.stringify(rows, (key, value: unknown) => key.startsWith('output') ? undefined : value);
    for (const [kind] of FOE_ACTORS) {
      const row = [...enemies.values()].find(enemy => enemy.npcKind === kind)!;
      expect(row.abilities, kind).toHaveLength(2);
      for (const id of row.abilities!) {
        expect(combatAbilities.get(id)!.windUpTicks, id).toBeGreaterThanOrEqual(10);
        expect(combatAbilities.get(id)!.recoveryTicks, id).toBeGreaterThan(5);
      }
      expect(row.drops?.length, kind).toBeGreaterThan(0);
      for (const { item } of row.drops!) expect(worked, `${kind} leaves ${item}`).toContain(`"${item}"`);
    }
  });
  it('spreads an attack over the ticks the server counts', () => {
    expect(foeBlowMoment(blow, 99n)).toBeNull();
    expect(foeBlowMoment(blow, 100n)).toMatchObject({ clip: 'attack', part: 'tell', progress: 0 });
    expect(foeBlowMoment(blow, 111n)).toMatchObject({ part: 'tell' });
    expect(foeBlowMoment(blow, 112n)).toMatchObject({ part: 'act', progress: 0 });
    expect(foeBlowMoment({ ...blow, clip: 'special' }, 118n)).toMatchObject({ clip: 'special', part: 'end', progress: 0 });
    expect(foeBlowMoment(blow, 130n)).toBeNull();
    const shown = Array.from({ length: 30 }, (_, tick) => foePicture(wolf, 'tell', 'right', false, 7, { blow, tick: 100n + BigInt(tick) })!);
    expect([...new Set(shown.map(picture => picture.animation))]).toEqual(['attack_tell_right', 'attack_act_right', 'attack_end_right']);
    expect(shown[0]!.frameIndex).toBe(0);
    expect(shown[11]!.frameIndex).toBe(wolf.metadata.animations['attack_tell_right']!.length - 1);
  });
  it('keeps the legs of a long charge going round, and falls back to the first attack for unknown pictures', () => {
    const long = { ...blow, activeTicks: 40 };
    const frames = Array.from({ length: 40 }, (_, tick) => foePicture(boar, 'attack', 'down', true, 0, { blow: long, tick: 112n + BigInt(tick) })!.frameIndex);
    expect(frames.filter((frame, index) => index > 0 && frame === 0 && frames[index - 1] !== 0).length).toBeGreaterThan(3);
    expect(foePicture(boar, 'tell', 'up', false, 0, { blow: { ...blow, clip: 'not_drawn' }, tick: 100n })!.animation).toBe('attack_tell_up');
  });
  it('runs when it hunts, strolls otherwise, flinches once, sleeps and stays down', () => {
    const at = { tick: 0n };
    expect(foePicture(wolf, 'alert', 'down', true, 0, at)!.animation).toBe('run_down');
    expect(foePicture(wolf, 'home', 'down', true, 0, at)!.animation).toBe('walk_down');
    expect(foePicture(wolf, 'idle', 'up', false, 0, at)!.animation).toBe('idle_up');
    expect(foePicture(wolf, 'dormant', 'up', false, 0, at)!.animation).toBe('sleep');
    expect(foePicture(wolf, 'alert', 'right', true, 0, { ...at, hurtMs: 30 })!.animation).toBe('hurt_right');
    expect(foePicture(wolf, 'alert', 'right', true, 0, { ...at, hurtMs: 900 })!.animation).toBe('run_right');
    expect(foePicture(wolf, 'defeated', 'right', false, 9_999, at)).toEqual({ animation: 'defeat', frameIndex: wolf.metadata.animations['defeat']!.length - 1 });
  });
  it('leaves the older sheets to their own rule', () => {
    expect(foePicture({ metadata: { animations: { idle_down: [0], attack_down: [0] } } } as unknown as LoadedAsset, 'attack', 'down', false, 0, { tick: 0n })).toBeNull();
  });
});
