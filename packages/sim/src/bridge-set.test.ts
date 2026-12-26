import { describe, expect, it } from 'vitest';
import { BRIDGE_KINDS, BRIDGE_PLACES, bridgeDeck, bridgeMiddleLanterns, bridgePieces, bridgeSpans, type BridgePlan } from './bridge-set.js';

const plan = (more: Partial<BridgePlan> = {}): BridgePlan => ({ kind: 'stone', place: 'village', deck: 'brick', along: false, tileX: 10, tileY: 20, span: 7, width: 2, ...more });
const lengths = Array.from({ length: 39 }, (_, index) => index + 1);

describe('the pieces of a bridge', () => {
  it('fills every length with whole arches that look the same from both banks', () => {
    for (const span of lengths) {
      const arches = bridgeSpans(span); expect(arches.reduce((sum, arch) => sum + arch, 0)).toBe(span);
      expect([...arches].reverse()).toEqual(arches); expect(arches.every(arch => arch >= 1 && arch <= 3)).toBe(true); expect(arches.slice(1, -1).every(arch => arch === 3)).toBe(true);
    }
    expect(bridgeSpans(7)).toEqual([2, 3, 2]); expect(bridgeSpans(9)).toEqual([3, 3, 3]); expect(() => bridgeSpans(0)).toThrow(RangeError);
  });
  it('has a drawing for every piece, at every length and width, both ways', () => {
    const across = new Set(['front', 'back']), frames: Record<string, number> = { front: 12, back: 12, front_end: 2, back_end: 2, left_end: 6, right_end: 6 };
    for (const kind of BRIDGE_KINDS) for (const along of [false, true]) for (const span of lengths) for (const width of [1, 2, 3, 5]) {
      const pieces = bridgePieces(plan({ kind, along, span, width })), decks = pieces.filter(({ layer }) => layer === 'ground');
      expect(decks).toHaveLength((span + 2) * width); expect(new Set(decks.map(({ tileX, tileY }) => `${tileX},${tileY}`)).size).toBe(decks.length);
      expect(pieces.filter(({ solid }) => solid)).toHaveLength((span + 2 + (along ? 1 : 0)) * 2);
      for (const { asset, frame } of pieces) { const name = asset.replace(/^prop_bridge_(?:stone|oak)_village_/u, ''); if (frames[name] !== undefined) expect(frame).toBeLessThan(frames[name]!); expect(frame).toBeGreaterThanOrEqual(0); if (across.has(name)) expect(along).toBe(false); }
    }
  });
  it('puts lanterns at both ends, and on the way of a long one', () => {
    const lamps = (span: number, along = false) => bridgePieces(plan({ span, along })).filter(({ asset }) => asset.includes('lantern')).length;
    expect(lamps(4)).toBe(2); expect(lamps(4, true)).toBe(2); expect(lamps(9)).toBe(2 + bridgeMiddleLanterns(9).length); expect(bridgeMiddleLanterns(9).length).toBeGreaterThan(0);
    expect(bridgePieces(plan({ lanterns: false })).some(({ asset }) => asset.includes('lantern'))).toBe(false);
  });
  it('carries the road that arrives on stone, and planks on oak', () => {
    for (const place of BRIDGE_PLACES) expect(['oak', 'palm', 'burnt']).toContain(bridgeDeck('oak', place, 'village_brick'));
    expect(bridgeDeck('stone', 'quay', 'village_brick')).toBe('brick'); expect(bridgeDeck('stone', 'quay', 'village_trail')).toBe('setts'); expect(bridgeDeck('stone', 'desert')).toBe('desert');
  });
});
