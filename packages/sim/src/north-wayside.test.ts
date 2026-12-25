import { describe, expect, it } from 'vitest';
import { WAYSIDE, WAYSIDE_NAMES, waysidePiece } from './north-wayside.js';

// This package does without the types of Node, so its file reader is named here.
const node: string = 'node:fs', { readFileSync, readdirSync } = await import(node) as { readFileSync(file: URL, encoding: 'utf8'): string; readdirSync(folder: URL): readonly string[] };
const assets = new URL('../../assets/', import.meta.url), bounds = (JSON.parse(readFileSync(new URL('content/object-bounds.json', assets), 'utf8')) as { objects: Record<string, unknown> }).objects;
const sprite = (asset: string) => JSON.parse(readFileSync(new URL(`props/${asset}.sprite.json`, assets), 'utf8')) as { frames: Record<string, readonly unknown[]>; placement?: { layer?: string }; animationFps?: number; fps?: number };

describe('small things by the ways of the north', () => {
  it('lists every one that is drawn, and none that is not', () => {
    const drawn = readdirSync(new URL('props/', assets)).filter(file => file.startsWith('prop_north_wayside_') && file.endsWith('.sprite.json')).map(file => file.slice('prop_north_wayside_'.length, -'.sprite.json'.length));
    expect([...WAYSIDE_NAMES].sort()).toEqual(drawn.sort());
  });
  it.each(WAYSIDE_NAMES)('%s has all its drawings, lies or stands as it says, and stops people exactly where it has feet', name => {
    const thing: { looks?: number; moves?: true; flat?: true; lit?: true } = WAYSIDE[name], { frames, placement } = sprite(`prop_north_wayside_${name}`), piece = waysidePiece(name, { tileX: 3, tileY: 4 });
    expect(frames['base']?.length).toBe(thing.moves ? 4 : thing.looks ?? 1); expect(Object.keys(frames)).toEqual(thing.lit ? ['base', 'on'] : ['base']);
    expect(piece.layer).toBe(placement?.layer === 'ground' ? 'ground' : 'objects'); expect(piece.solid).toBe(piece.asset in bounds); expect(piece.visual.kind).toBe(thing.moves ? 'animation' : 'variant');
  });
  it('chooses among drawings and refuses one there is not', () => {
    expect(waysidePiece('hand_post', { tileX: 0, tileY: 0 }, 1).visual).toEqual({ kind: 'variant', name: 'base', frameIndex: 1 });
    expect(() => waysidePiece('hand_post', { tileX: 0, tileY: 0 }, 2)).toThrow(RangeError); expect(() => waysidePiece('heron', { tileX: 0, tileY: 0 }, 1)).toThrow(RangeError);
  });
});
