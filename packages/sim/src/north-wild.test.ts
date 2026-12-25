import { describe, expect, it } from 'vitest';
import { WILD_LANDS, WILD_MIX, WILD_PIECES, WILD_VIEW, wildChoice, wildPieces } from './north-wild.js';

// This package does without the types of Node, so its file reader is named here.
const node: string = 'node:fs', { readFileSync } = await import(node) as { readFileSync(file: URL, encoding: 'utf8'): string };

const content = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../assets/${path}`, import.meta.url), 'utf8'));
const groups = (asset: string): Record<string, readonly unknown[]> => (content(`props/${asset}.sprite.json`) as { frames: Record<string, readonly unknown[]> }).frames;
const { objects: bounds } = content('content/object-bounds.json') as { objects: Record<string, unknown> };

describe('what stands about in the lands of the north', () => {
  it('knows exactly the drawings there are, and which stop people', () => {
    for (const [asset, { count, solid }] of Object.entries(WILD_PIECES)) {
      const frames = groups(asset); expect(Object.keys(frames), asset).toEqual(['base']); expect(frames['base']?.length, asset).toBe(count); expect(asset in bounds, asset).toBe(solid);
    }
  });
  it('has every piece of every land, with large single pieces for each', () => {
    for (const land of WILD_LANDS) {
      const { trees, rocks, plants, large } = WILD_MIX[land]; for (const [asset] of [...trees, ...rocks, ...plants]) expect(WILD_PIECES, `${land}: ${asset}`).toHaveProperty([asset]);
      // No land lives on one or two things.
      expect(trees.length, land).toBeGreaterThanOrEqual(2); expect(plants.length, land).toBeGreaterThanOrEqual(2); expect([...trees, ...rocks, ...plants].reduce((sum, [asset]) => sum + WILD_PIECES[asset]!.count, 0), land).toBeGreaterThanOrEqual(30);
      expect(large.length).toBeGreaterThanOrEqual(3); for (const asset of large) { expect(groups(asset)['base']?.length, asset).toBe(1); expect(bounds).toHaveProperty([asset]); }
    }
  });
  it('never sets two equal trees side by side in a wood', () => {
    // A wood of one kind with six drawings, one tree on every third tile, a little out of line.
    const places = Array.from({ length: 400 }, (_, index) => ({ asset: 'prop_north_tree_cedar', tileX: (index % 20) * 3 + (index % 7 === 0 ? 1 : 0), tileY: Math.floor(index / 20) * 3 + (index % 5 === 0 ? 1 : 0) })), pieces = wildPieces(places);
    const shape = ({ visual }: (typeof pieces)[number]): number => visual.kind === 'variant' ? visual.frameIndex : -1;
    for (const [index, piece] of pieces.entries()) for (const other of pieces.slice(0, index)) if (shape(other) === shape(piece)) expect(Math.hypot(other.tileX - piece.tileX, other.tileY - piece.tileY)).toBeGreaterThan(4.3);
    const counts = [0, 1, 2, 3, 4, 5].map(drawing => pieces.filter(piece => shape(piece) === drawing).length); expect(Math.min(...counts)).toBeGreaterThan(400 / 6 * .7); // All of them are used about equally.
    expect(wildPieces(places)).toEqual(pieces);
  });
  it('shows every drawing before it shows one again, also where the search crosses its own grid', () => {
    const count = WILD_PIECES['prop_north_tree_redwood']!.count, row = wildPieces(Array.from({ length: count }, (_, index) => ({ asset: 'prop_north_tree_redwood', tileX: WILD_VIEW - 4 + index, tileY: -1 })));
    expect(new Set(row.map(({ visual }) => JSON.stringify(visual))).size).toBe(count);
  });
  it('keeps a meadow still: a plant is one picture out of a list, never a loop', () => { for (const asset of Object.keys(WILD_PIECES)) expect(wildPieces([{ asset, tileX: 2, tileY: 3 }])[0]!.visual, asset).toMatchObject({ kind: 'variant', name: 'base' }); });
  it('lays flat things on the ground, where people walk over them, and stands up all others', () => { for (const asset of Object.keys(WILD_PIECES)) {
    const { placement } = content(`props/${asset}.sprite.json`) as { placement?: { layer?: string } }; expect(wildPieces([{ asset, tileX: 2, tileY: 3 }])[0]!.layer, asset).toBe(placement?.layer === 'ground' ? 'ground' : 'objects');
  } });
  it('chooses by weight and always the same for the same tile', () => {
    const list = [['a', 3], ['b', 1]] as const, all = Array.from({ length: 4000 }, (_, index) => wildChoice(list, { tileX: index % 80, tileY: Math.floor(index / 80) }));
    expect(all.filter(asset => asset === 'a').length / 4000).toBeCloseTo(.75, 1); expect(wildChoice(list, { tileX: 5, tileY: 9 })).toBe(all[9 * 80 + 5]); expect(wildChoice([], { tileX: 1, tileY: 1 })).toBeNull();
  });
  it('refuses a piece that has no drawings', () => { expect(() => wildPieces([{ asset: 'prop_north_beacon', tileX: 0, tileY: 0 }])).toThrow(RangeError); });
});
