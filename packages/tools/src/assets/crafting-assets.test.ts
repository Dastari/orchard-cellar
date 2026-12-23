import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface BarrelAsset {
  readonly size: readonly [number, number];
  readonly anchor: readonly [number, number];
  readonly frames: Readonly<Record<string, readonly (readonly string[])[]>>;
  readonly sourceRegions: Readonly<Record<string, readonly (readonly number[])[]>>;
}

const barrel = JSON.parse(readFileSync(
  new URL('../../../assets/props/prop_cf_barrel.sprite.json', import.meta.url),
  'utf8',
)) as BarrelAsset;

function opaquePixels(rows: readonly string[]): number {
  return rows.reduce((total, row) => total + [...row].filter((pixel) => pixel !== '.').length, 0);
}

describe('reviewed crafting prop extraction', () => {
  it('draws the barrel closed and open, with its rim and its body, no taller than it stands today', () => {
    expect(barrel.size).toEqual([19, 26]);
    expect(barrel.anchor).toEqual([9, 24]);
    for (const state of ['closed', 'open']) {
      const frame = barrel.frames[state]?.[0];
      expect(frame, state).toHaveLength(26);
      expect(frame?.every((row) => row.length === 19), state).toBe(true);
      expect(opaquePixels(frame?.slice(0, 12) ?? []), `${state} rim`).toBeGreaterThan(0);
      expect(opaquePixels(frame?.slice(12) ?? []), `${state} body`).toBeGreaterThan(110);
    }
    expect(barrel.frames.closed).not.toEqual(barrel.frames.open);
  });
});
