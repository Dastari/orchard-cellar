import { describe, expect, it } from 'vitest';
import { SIGHT_NAMES, sightPieces } from './north-sights.js';

// This package does without the types of Node, so its file reader is named here.
const node: string = 'node:fs', { readFileSync } = await import(node) as { readFileSync(file: URL, encoding: 'utf8'): string };

const assets = new URL('../../assets/', import.meta.url), bounds = (JSON.parse(readFileSync(new URL('content/object-bounds.json', assets), 'utf8')) as { objects: Record<string, { feet: readonly (readonly number[])[] }> }).objects;
const groups = (asset: string): Record<string, readonly unknown[]> => (JSON.parse(readFileSync(new URL(`props/${asset}.sprite.json`, assets), 'utf8')) as { frames: Record<string, readonly unknown[]> }).frames;

describe('sights of the high lands', () => {
  it.each(SIGHT_NAMES)('%s has all its drawings, and stops people exactly where they have feet', name => {
    for (const { asset, visual, solid } of sightPieces(name, { tileX: 40, tileY: 40 })) {
      const frames = groups(asset)[visual.name]; expect(frames, `${asset} ${visual.name}`).toBeDefined();
      if (visual.kind === 'variant') expect(frames!.length, asset).toBeGreaterThan(visual.frameIndex); else expect(frames!.length, asset).toBeGreaterThan(1);
      expect(solid, asset).toBe(bounds[asset] !== undefined);
    }
  });
  it.each(SIGHT_NAMES)('%s leaves a gap between the feet of its pieces', name => {
    const feet = sightPieces(name, { tileX: 0, tileY: 0 }).filter(({ solid }) => solid).map(({ asset, tileX, tileY }) => (bounds[asset]!.feet).map(([l, t, r, b]) => [tileX * 16 + 8 + l!, (tileY + 1) * 16 + t!, tileX * 16 + 8 + r!, (tileY + 1) * 16 + b!] as const));
    // A person is ten pixels wide: less than that between two feet would be a trap.
    feet.forEach((one, at) => feet.slice(at + 1).forEach(other => { for (const [l, t, r, b] of one) for (const [L, T, R, B] of other) expect(Math.max(L - r, l - R, T - b, t - B), `${name} ${l},${t} and ${L},${T}`).toBeGreaterThanOrEqual(10); }));
  });
  it('keeps its shape wherever it stands', () => {
    const here = sightPieces('stone_ring', { tileX: 0, tileY: 0 }), there = sightPieces('stone_ring', { tileX: -31, tileY: 77 });
    expect(there.map(({ tileX, tileY }) => [tileX + 31, tileY - 77])).toEqual(here.map(({ tileX, tileY }) => [tileX, tileY]));
    expect(here.some(({ tileX, tileY }) => tileY > 2 && Math.abs(tileX) <= 1)).toBe(false);
  });
});
