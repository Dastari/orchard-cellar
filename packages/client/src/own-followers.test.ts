import { describe, expect, it, vi } from 'vitest';
import { TILE_SIZE_FIXED } from '@orchard/sim';
import { ownShownInteractions, type OwnRow } from './gameplay-own-shown.js';
import { FOLLOW_GAP, FOLLOW_LOST, OwnFollowers } from './own-followers.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const row = (more: object): OwnRow => ({ npcId: 1n, kind: 'follower', spaceId: 0, tileX: 10, tileY: 12, facing: 'down', name: 'Sample Carter', line: undefined, look: '{}', answers: true, glint: false, ...more });
const post = row({ npcId: 2n, kind: 'person', tileX: 30 }), rows = [row({}), post];
/** Walks the player from corner to corner, 60 pictures a second, and tells of every one. */
function walk(followers: OwnFollowers, corners: readonly (readonly [number, number])[], each: (x: number, y: number) => void = () => undefined, from = 0): number {
  let now = from, [x, y] = corners[0]!;
  for (const [toX, toY] of corners) {
    while (x !== toX || y !== toY) {
      const far = Math.hypot(toX - x, toY - y), go = Math.min(far, 1.2);
      x += (toX - x) / far * go; y += (toY - y) / far * go; if (far <= 1.2) { x = toX; y = toY; }
      now += 1_000 / 60; followers.step(rows, { spaceId: 0, x, y }, now); each(x, y);
    }
  }
  return now;
}
const of = (followers: OwnFollowers) => { const [it] = followers.placed(rows); return { x: it!.tileX * 16 + 8, y: (it!.tileY + 1) * 16, moving: it!.moving, facing: it!.facing, spaceId: it!.spaceId, kind: it!.kind }; };

describe('somebody who walks along', () => {
  it('sets out from where they stood, stays close behind, and stops when the player stops', () => {
    const followers = new OwnFollowers(); followers.step(rows, { spaceId: 0, x: 168, y: 208 }, 0);
    expect(of(followers)).toEqual({ x: 168, y: 208, moving: false, facing: 'down', spaceId: 0, kind: 'person' });
    let farthest = 0; const now = walk(followers, [[168, 208], [400, 208]], (x, y) => { const at = of(followers); farthest = Math.max(farthest, Math.hypot(x - at.x, y - at.y)); });
    expect(farthest).toBeLessThan(FOLLOW_GAP + 40); expect(of(followers)).toMatchObject({ moving: true, facing: 'right' });
    for (let step = 1; step < 240; step += 1) followers.step(rows, { spaceId: 0, x: 400, y: 208 }, now + step * 16);
    expect(of(followers)).toMatchObject({ moving: false }); expect(400 - of(followers).x).toBeCloseTo(FOLLOW_GAP, 0);
  });

  it('takes the way the player took, round a corner and not across it', () => {
    const followers = new OwnFollowers(); followers.step(rows, { spaceId: 0, x: 168, y: 208 }, 0);
    let off = 0; walk(followers, [[168, 208], [300, 208], [300, 340]], () => { const at = of(followers); off = Math.max(off, Math.min(Math.abs(at.y - 208), Math.abs(at.x - 300))); });
    expect(off).toBeLessThan(8);
  });

  it('goes through doors with the player, and is there again after a leap', () => {
    const followers = new OwnFollowers(); followers.step(rows, { spaceId: 7, x: 40, y: 48 }, 0);
    expect(of(followers)).toMatchObject({ spaceId: 7, x: 40, y: 48 });
    followers.step(rows, { spaceId: 7, x: 40 + FOLLOW_LOST + 1, y: 48 }, 16); expect(of(followers)).toMatchObject({ x: 40 + FOLLOW_LOST + 1 });
  });

  it('is gone with their row, and moves nobody else', () => {
    const followers = new OwnFollowers(); followers.step(rows, { spaceId: 0, x: 168, y: 208 }, 0);
    expect(followers.placed(rows)[1]).toBe(post);
    followers.step([post], { spaceId: 0, x: 168, y: 208 }, 16); expect(followers.placed([post])).toEqual([post]);
  });

  it('leaves the key to whatever else is there', () => {
    const followers = new OwnFollowers(); followers.step(rows, { spaceId: 0, x: 168, y: 208 }, 0);
    const registry = new WorldInteractionRegistry<null>(), chest = vi.fn(); let there = true;
    registry.register('own-shown', () => ownShownInteractions(followers.placed(rows), 0, () => undefined));
    registry.register('chest', () => there ? [{ kind: 'chest', stableId: 'chest', x: 12 * TILE_SIZE_FIXED, y: 13 * TILE_SIZE_FIXED, prompt: 'Open', activate: chest }] : []);
    const prompt = () => registry.resolve(null, 10.5 * TILE_SIZE_FIXED, 13 * TILE_SIZE_FIXED)?.prompt;
    expect(prompt()).toBe('Open'); there = false; expect(prompt()).toContain('Talk to Sample Carter');
  });
});
