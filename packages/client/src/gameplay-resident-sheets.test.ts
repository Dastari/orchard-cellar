import { readFileSync } from 'node:fs';
import type { Sheet } from '@orchard/ui/resident-kit';
import { expect, it } from 'vitest';
import { sheets } from './gameplay-resident-sheets.js';

it('preserves indexed colours, native coordinates and timeline order while sharing repeated cells', () => {
  const motions = ['idle', 'walk', 'sitting', 'ranged_weapon', 'hold_idle', 'hold_walk', 'swing_sword', 'swing_axe', 'axe'];
  const directions = ['down', 'up', 'right'];
  let shared = 0;
  for (const [name, sheet] of sheets) {
    const icon = name.startsWith('icon_');
    const folder = icon ? 'ui' : 'characters';
    const file = new URL(`../../assets/${folder}/${name}.sprite.json`, import.meta.url);
    const source: Sheet = JSON.parse(readFileSync(file, 'utf8'));
    expect(sheet.sourcePalette, name).toEqual(source.sourcePalette);
    if (icon) {
      expect(sheet.frames, name).toEqual({});
      continue;
    }
    const head = name.startsWith('npc_cf_');
    const poses = head ? ['idle'] : motions;
    const allowed = ['idle', ...poses.flatMap((pose) => directions.map((dir) => pose + '_' + dir))];
    expect(Object.keys(sheet.frames), name).toEqual(Object.keys(source.frames).filter((pose) => allowed.includes(pose)));
    const frames = new Map<string, string[]>();
    for (const [pose, timeline] of Object.entries(source.frames)) {
      if (!allowed.includes(pose)) continue;
      const expected = head ? timeline.slice(0, 1) : timeline;
      const actual = sheet.frames[pose];
      expect(actual, name + '/' + pose).toHaveLength(expected.length);
      expected.forEach((rows, i) => {
        const cell = actual![i]!;
        const reference = rows.map((row) => row.replace(/\.+$/, ''));
        expect(cell, name + '/' + pose + '/' + i).toEqual(reference);
        const key = JSON.stringify(reference);
        if (frames.has(key)) {
          expect(cell === frames.get(key)).toBe(true);
          shared++;
        } else frames.set(key, cell);
      });
    }
  }
  expect(shared).toBeGreaterThan(0);
});
