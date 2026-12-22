import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { chooseTake, soundFor, soundMix, takes, type SoundAction } from './recorded.js';

const assets = new URL('../../../assets/', import.meta.url);
it('lists every item, animal, enemy and machine with a missing recording', () => {
  const manifest = JSON.parse(readFileSync(new URL('sfx/recordings/rights.json', assets), 'utf8')) as { file: string }[];
  const available = new Set(manifest.map(r => r.file));
  const missing = new Set<string>();
  const checks: Record<string, SoundAction[]> = {
    items: ['swing', 'strike'], machines: ['machine'], creatures: ['idle', 'alert', 'hurt', 'fall'],
    enemies: ['idle', 'alert', 'hurt', 'fall'], npcs: ['idle', 'alert', 'hurt', 'fall'],
  };
  for (const [table, actions] of Object.entries(checks)) {
    const rows = JSON.parse(readFileSync(new URL('content/' + table + '.json', assets), 'utf8')) as { id: string; material?: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) for (const action of actions) {
      const clip = soundFor({ kind: row.id, action, material: row.material ?? '' });
      if (!takes[clip] || !available.has(clip + '_1.mp3')) missing.add(row.id + '/' + action);
    }
  }
  for (const [clip, count] of Object.entries(takes)) {
    for (let i = 1; i <= count; i++) if (!available.has(clip + '_' + i + '.mp3')) missing.add(clip + '/' + i);
  }
  expect([...missing]).toEqual([]);
});

it('uses material and action fallbacks and does not repeat a take', () => {
  expect(soundFor({ action: 'strike', kind: 'unknown', material: 'wood' })).toBe('wood_hit');
  expect(soundFor({ action: 'swing', kind: 'item:silver_sword' })).toBe('blade');
  expect(soundFor({ action: 'strike', kind: 'copper_ore' })).toBe('metal_hit');
  expect(soundFor({ action: 'machine', kind: 'steam_engine' })).toBe('steam');
  for (const count of Object.values(takes)) for (let last = 1; last <= count; last++) {
    for (const value of [0, 0.3, 0.5, 0.999]) {
      const take = chooseTake(count, last, value);
      expect(take).toBeGreaterThanOrEqual(1);
      expect(take).toBeLessThanOrEqual(count);
      if (count > 1) expect(take).not.toBe(last);
    }
  }
});

it('separates the sliders and makes distant or obstructed sounds quieter', () => {
  const near = soundMix({ action: 'step' });
  const far = soundMix({ action: 'step', x: -8 });
  const hidden = soundMix({ action: 'step', x: -8, occluded: true });
  expect(far.pan).toBeLessThan(0);
  expect(far.gain).toBeLessThan(near.gain);
  expect(hidden.gain).toBeLessThan(far.gain);
  expect(hidden.cutoff).toBeLessThan(far.cutoff);
  expect(soundMix({ action: 'step', y: 18 }).gain).toBe(0);
  expect(soundMix({ action: 'button' }).bus).toBe('interface');
  expect(soundMix({ action: 'idle' }).bus).toBe('ambience');
  expect(soundMix({ action: 'block' }).priority).toBeGreaterThan(near.priority);
});
