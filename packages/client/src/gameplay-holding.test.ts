import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { describe, expect, it } from 'vitest';
import { HoldingMemory, isUse, READY_TICKS, type HoldingInput } from './gameplay-holding.js';

const hoe = { kind: 'iron_hoe', actionKind: 'none', startedTick: 0n, acting: false, casting: false } as const;
const swing = { ...hoe, actionKind: 'swing_hoe', startedTick: 100n, acting: true } as const;
const see = (memory: HoldingMemory, tick: number, more: Partial<HoldingInput> = {}) => memory.update('a', { ...hoe, ...more, tick });
const arrow = (spawnedTick: bigint) => [{ owner: { toHexString: () => 'a' }, spawnedTick }];

describe('a thing in the hand', () => {
  it('comes out for a use, stays four seconds after the last one, and goes back', () => {
    const memory = new HoldingMemory(); expect(see(memory, 90)).toBe('rest');
    expect(see(memory, 100, swing)).toBe('reach'); expect(see(memory, 104, swing)).toBe('ready');
    expect(see(memory, 104 + READY_TICKS, { ...swing, acting: false })).toBe('ready'); expect(see(memory, 106 + READY_TICKS, { ...swing, acting: false })).toBe('reach');
    expect(see(memory, 110 + READY_TICKS, { ...swing, acting: false })).toBe('rest'); expect(READY_TICKS / AUTHORITY_HZ).toBe(4);
  });
  it('is not put away between two uses', () => {
    const memory = new HoldingMemory(); see(memory, 90); see(memory, 100, swing);
    for (let tick = 101; tick < 400; tick += 1) expect(see(memory, tick, { ...swing, startedTick: BigInt(tick - tick % 50), acting: tick % 50 < 10 }), String(tick)).toBe(tick < 102 ? 'reach' : 'ready');
  });
  it('does not come out for a walk, a jump or a meal', () => {
    const memory = new HoldingMemory(); for (const actionKind of ['none', 'jump', 'pickup', 'sitting']) { expect(isUse(actionKind)).toBe(false); expect(see(memory, 100, { actionKind, acting: true })).toBe('rest'); }
  });
  it('starts at rest again when another thing is selected', () => {
    const memory = new HoldingMemory(); see(memory, 90); see(memory, 100, swing); expect(see(memory, 110, { ...swing, acting: false })).toBe('ready');
    expect(memory.out('a', 'iron_hoe', 110)).toBe(true);
    expect(see(memory, 111, { ...swing, kind: 'iron_axe', acting: false })).toBe('rest'); expect(memory.out('a', 'iron_axe', 111)).toBe(false);
  });
  it('is right for somebody who comes into view just after they worked', () => {
    expect(see(new HoldingMemory(), 140, { ...swing, acting: false })).toBe('ready'); expect(see(new HoldingMemory(), 900, { ...swing, acting: false })).toBe('rest');
  });
});
describe('the bow of another player', () => {
  const bow = { kind: 'bow', actionKind: 'ranged_weapon', startedTick: 200n } as const;
  it('is drawn until their arrow flies', () => {
    const memory = new HoldingMemory(); see(memory, 195, { kind: 'bow' });
    expect(memory.drawing('a', 'ranged_weapon', 200n, 200)).toBe(true); see(memory, 200, { ...bow, acting: true });
    expect(memory.drawing('a', 'ranged_weapon', 200n, 260)).toBe(true); see(memory, 260, { ...bow, acting: true });
    memory.observeShots(arrow(270n)); memory.observeShots([]);
    expect(memory.drawing('a', 'ranged_weapon', 270n, 270)).toBe(false); expect(memory.drawing('a', 'ranged_weapon', 300n, 300)).toBe(true);
    expect(memory.drawing('a', 'none', 300n, 301)).toBe(false);
  });
  it('is loosed by a new start even when nobody saw the arrow, and drawn again after that or after a draw that was given up', () => {
    const memory = new HoldingMemory(); see(memory, 195, { kind: 'bow' }); const at = (start: bigint, tick: number, actionKind = 'ranged_weapon') => { const drawing = memory.drawing('a', actionKind, start, tick); see(memory, tick, { ...bow, actionKind, startedTick: start, acting: true }); return drawing; };
    expect([at(200n, 200), at(200n, 215), at(220n, 220), at(220n, 225), at(240n, 240)]).toEqual([true, true, false, false, true]);
    expect([at(250n, 250, 'none'), at(255n, 255)]).toEqual([false, true]);
  });
  it('is not taken for drawn when the shot was before they came into view', () => {
    const memory = new HoldingMemory(); expect(memory.drawing('a', 'ranged_weapon', 200n, 200 + AUTHORITY_HZ * 3)).toBe(false);
  });
  it('is forgotten with the player', () => {
    const memory = new HoldingMemory(); memory.observeShots(arrow(200n)); see(memory, 200, { ...bow, acting: true }); memory.forget('a');
    expect(memory.out('a', 'bow', 201)).toBe(false); expect(memory.drawing('a', 'ranged_weapon', 200n, 201)).toBe(true);
  });
});
