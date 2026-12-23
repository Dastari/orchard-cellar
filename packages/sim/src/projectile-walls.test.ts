import { describe, expect, it } from 'vitest';
import { wallHitFraction } from './projectile-walls.js';

const trunk = { left: 40, top: 40, right: 59, bottom: 59, wall: true as const };
describe('flight against painted walls and trunks', () => {
  it('stops at the drawn edge of the nearest one', () => {
    expect(wallHitFraction({ x: 0, y: 50 }, { x: 100, y: 50 }, [{ ...trunk, left: 70, right: 80 }, trunk])).toBe(0.4);
    expect(wallHitFraction({ x: 100, y: 50 }, { x: 0, y: 50 }, [trunk])).toBe(0.41);
    expect(wallHitFraction({ x: 0, y: 0 }, { x: 80, y: 80 }, [trunk])).toBe(0.5);
  });
  it('passes beside it, before it, and over things that are no wall', () => {
    expect(wallHitFraction({ x: 0, y: 60 }, { x: 100, y: 60 }, [trunk])).toBeNull();
    expect(wallHitFraction({ x: 0, y: 50 }, { x: 39, y: 50 }, [trunk])).toBeNull();
    expect(wallHitFraction({ x: 0, y: 50 }, { x: 100, y: 50 }, [{ left: 40, top: 40, right: 59, bottom: 59 }])).toBeNull();
    expect(wallHitFraction({ x: 0, y: 50 }, { x: 100, y: 50 }, undefined)).toBeNull();
  });
  it('lets a flight out that begins inside or at the edge, and a point that stands still', () => {
    expect(wallHitFraction({ x: 50, y: 50 }, { x: 100, y: 50 }, [trunk])).toBeNull();
    expect(wallHitFraction({ x: 40, y: 50 }, { x: 0, y: 50 }, [trunk])).toBeNull();
    expect(wallHitFraction({ x: 50, y: 50 }, { x: 50, y: 50 }, [trunk])).toBeNull();
  });
});
