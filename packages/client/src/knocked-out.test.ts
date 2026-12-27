import { describe, expect, it } from 'vitest';
import { KnockedOut } from './knocked-out.js';

const rest = (startedTick: bigint, ticks = 60n, kind = 'recovery') => ({ kind, startedTick, readyTick: startedTick + ticks });
const calm = { defence: null, winded: false };

describe('the dark after a knockout', () => {
  it('is there at once, says why, and lifts by itself', () => {
    const fall = new KnockedOut(), signs = { defence: rest(500n), winded: true };
    expect(fall.look(calm, 0)).toBeNull();
    expect(fall.look(signs, 1_000)).toEqual({ dark: 1, words: 0 });
    expect(fall.look(signs, 1_500)).toEqual({ dark: 1, words: 1 });
    const lifting = fall.look(signs, 3_350)!;
    expect(lifting.dark).toBeGreaterThan(0); expect(lifting.dark).toBeLessThan(1); expect(lifting.words).toBe(lifting.dark);
    expect(fall.look(signs, 4_000)).toBeNull();
  });
  it('comes once for each knockout', () => {
    const fall = new KnockedOut(); fall.look(calm, 0);
    fall.look({ defence: rest(500n), winded: true }, 1_000);
    expect(fall.look({ defence: null, winded: true }, 10_000)).toBeNull();
    expect(fall.look({ defence: rest(500n), winded: true }, 11_000)).toBeNull();
    expect(fall.look({ defence: rest(900n), winded: true }, 20_000)?.dark).toBe(1);
  });
  it('does not come for the short rest after a blow, for a block, or for a knockout before the game was opened', () => {
    const fall = new KnockedOut(); fall.look(calm, 0);
    expect(fall.look({ defence: rest(500n, 12n), winded: true }, 1_000)).toBeNull();
    expect(fall.look({ defence: rest(500n, 80n, 'block'), winded: true }, 1_000)).toBeNull();
    expect(fall.look({ defence: rest(500n), winded: false }, 1_000)).toBeNull();
    const back = new KnockedOut();
    expect(back.look({ defence: rest(500n), winded: true }, 0)).toBeNull();
    expect(back.look({ defence: rest(500n), winded: true }, 50)).toBeNull();
  });
});
