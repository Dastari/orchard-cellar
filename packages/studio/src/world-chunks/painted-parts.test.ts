import { describe, expect, it } from 'vitest';
import { layerOfPainter, paintedParts, paintedSquares, reached } from './painted-parts.js';
import type { SquareLayer } from './square-painter.js';

const at = (...names: readonly string[]) => names.map(name => { const [squareX, squareY] = name.split(',').map(Number) as [number, number]; return { squareX, squareY }; });
const none = { ground: [], wall: [], sea: [] }, spot = (layer: SquareLayer, name: string) => ({ layer, ...at(name)[0]! });

describe('which squares are painted', () => {
  it('knows the layer of every painter, and that nobody paints a forest here', () => {
    expect(['ground', 'land', 'wall', 'sea', 'wood'].map(layerOfPainter)).toEqual(['ground', 'ground', 'wall', 'sea', null]);
    expect(paintedSquares([{ squareX: 1, squareY: 2, painter: 'land' }, { squareX: 3, squareY: 4, painter: 'wood' }])).toEqual({ ground: new Set(['1,2']), wall: new Set(), sea: new Set() });
  });

  it('lets the painted look grow from painted ground only, also by way of other changes', () => {
    expect([...reached(new Set(['0,0']), at('1,1', '2,2', '4,4', '5,4'))].sort()).toEqual(['1,1', '2,2']);
    expect(reached(new Set(), at('1,1')).size).toBe(0);
  });

  it('paints what players see painted, and what a change adds to it, but no patch on an island of tiles', () => {
    const live = paintedSquares([{ ...at('0,0')[0]!, painter: 'ground' }, { ...at('9,9')[0]!, painter: 'sea' }]);
    const as = paintedParts(live, new Set(), { ground: at('1,0', '6,6'), wall: at('1,1'), sea: at('8,8', '1,0') });
    expect(as(spot('ground', '0,0'))).toBe(true); expect(as(spot('ground', '1,0'))).toBe(true); expect(as(spot('wall', '1,1'))).toBe(true);
    for (const name of ['6,6', '2,0', '9,9']) expect(as(spot('ground', name))).toBe(false);
    // The sea is a look of its own: new shore on an island with painted ground does not begin a painted sea.
    expect(['9,9', '8,8', '1,0'].map(name => as(spot('sea', name)))).toEqual([true, true, false]);
  });

  it('paints the whole of an island with a painted land, its cliffs included', () => {
    const as = paintedParts(paintedSquares([]), new Set(['3,3', '4,3']), none);
    expect(as(spot('ground', '3,3'))).toBe(true); expect(as(spot('wall', '3,2'))).toBe(true); expect(as(spot('ground', '3,2'))).toBe(false); expect(as(spot('sea', '3,3'))).toBe(false);
  });
});
