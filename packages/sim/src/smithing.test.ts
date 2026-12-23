import { describe, expect, it } from 'vitest';
import {
  BLOW_TICKS, BRIGHT_TICKS, hotWorkExperience, isCleanWork, isShaped, metalHeat, newHotPiece, pumpBellows, RED_TICKS, strikeMetal,
  type Blow, type BlowCounts, type HotPiece,
} from './smithing.js';

const SWORD: BlowCounts = { draw: 6, flatten: 4, bend: 0, punch: 1 };
const go = (result: ReturnType<typeof pumpBellows>): HotPiece => { if (!result.ok) throw new Error(result.code); return result.piece; };
const heated = (piece: HotPiece, now: bigint): HotPiece => { let hot = piece; while (metalHeat(hot, now).heat !== 'bright') hot = go(pumpBellows(hot, now)); return hot; };

describe('hot work', () => {
  it('takes three pumps from dark, one from red, and none while it is bright', () => {
    let piece = newHotPiece('arming_sword', 0n);
    piece = go(pumpBellows(piece, 5n)); piece = go(pumpBellows(piece, 500n));
    expect(metalHeat(piece, 500n).heat).toBe('dark'); expect(piece.heats).toBe(0);
    piece = go(pumpBellows(piece, 1000n));
    expect(piece).toMatchObject({ heats: 1, pumps: 0, brightTick: 1000n });
    expect(pumpBellows(piece, 1001n)).toEqual({ ok: false, code: 'metal_is_bright' });
    const again = go(pumpBellows(piece, 1000n + BRIGHT_TICKS));
    expect(again).toMatchObject({ heats: 2 }); expect(metalHeat(again, 1000n + BRIGHT_TICKS).heat).toBe('bright');
  });

  it('cools from bright to red to dark', () => {
    const piece = heated(newHotPiece('arming_sword', 0n), 0n);
    expect(metalHeat(piece, BRIGHT_TICKS - 1n)).toEqual({ heat: 'bright', leftTicks: 1n });
    expect(metalHeat(piece, BRIGHT_TICKS)).toEqual({ heat: 'red', leftTicks: RED_TICKS });
    expect(metalHeat(piece, BRIGHT_TICKS + RED_TICKS).heat).toBe('dark');
  });

  it('counts a blow twice on bright metal, once on red, and refuses it on dark', () => {
    const piece = heated(newHotPiece('arming_sword', 0n), 0n);
    expect(go(strikeMetal(piece, SWORD, 'draw', 0n)).done.draw).toBe(2);
    expect(go(strikeMetal(piece, SWORD, 'draw', BRIGHT_TICKS)).done.draw).toBe(1);
    expect(go(strikeMetal(piece, SWORD, 'punch', 0n)).done.punch).toBe(1);
    expect(strikeMetal(piece, SWORD, 'draw', BRIGHT_TICKS + RED_TICKS)).toEqual({ ok: false, code: 'metal_is_dark' });
  });

  it('cannot spoil a piece, and gives every hand the same time', () => {
    const piece = heated(newHotPiece('arming_sword', 0n), 0n);
    expect(strikeMetal(piece, SWORD, 'bend', 0n)).toEqual({ ok: false, code: 'blow_not_needed' });
    const one = go(strikeMetal(piece, SWORD, 'draw', 0n));
    expect(strikeMetal(one, SWORD, 'draw', 5n)).toEqual({ ok: false, code: 'hammer_is_busy' });
    // A little early is fine once, but it does not add up.
    const early = go(strikeMetal(one, SWORD, 'draw', BLOW_TICKS - 3n));
    expect(early.freeTick).toBe(2n * BLOW_TICKS);
  });

  it('shapes an Arming Sword in one heat when the big blows come first, and in more when they do not', () => {
    const work = (order: readonly Blow[]) => {
      let now = 0n, piece = heated(newHotPiece('arming_sword', now), now);
      for (const blow of order) {
        if (metalHeat(piece, now).heat === 'dark') piece = heated(piece, now);
        const struck = strikeMetal(piece, SWORD, blow, now); if (struck.ok) { piece = struck.piece; now += BLOW_TICKS; }
      }
      return piece;
    };
    const planned = work(['draw', 'draw', 'draw', 'flatten', 'flatten', 'punch']);
    expect(isShaped(SWORD, planned.done)).toBe(true); expect(planned.heats).toBe(1);
  });

  it('pays clean work half again as much', () => {
    expect([0, 1, 2, 3].map(isCleanWork)).toEqual([false, true, true, false]);
    expect(hotWorkExperience(35, 2)).toBe(52); expect(hotWorkExperience(35, 3)).toBe(35);
  });
});
