import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, goodPoint, realDay, townLawOf, type LockCracks } from '@orchard/sim';
import { crackLines, LockBreaking, pryPose, SPLINTER_TICKS, type BreakingView } from './lock-breaking.js';
import type { TownRecord } from './town-law.js';
import { worldActionPrompt } from './world-action-prompt.js';

const registry = bootstrapContentRegistry(), chest = townLawOf(registry)!.locked.find(({ loot, lock }) => loot !== undefined && lock === 'iron')!, NOW = 1_790_000_000_000_000n;
function beside(start: Partial<BreakingView> = {}) {
  let crack: LockCracks | undefined, opened = false, strength = 14;
  const strike = vi.fn(), tell = vi.fn(), sound = vi.fn(), drawn: string[] = [], fills: number[][] = [];
  const breaking = new LockBreaking({ crack: () => crack, town: () => ({ carriedGoods: [], takenGoods: opened ? [chest.id] : [], takenDays: opened ? [realDay(NOW)] : [] }) as unknown as TownRecord, strike, tell, sound });
  const view = (more: Partial<BreakingView> = {}): BreakingView => ({ registry, spaceId: registry.spaces.get(chest.space)!.spaceId, tick: 1_000, micros: NOW, inHand: 'iron_sledge', position: goodPoint(chest), strength: () => strength, ...start, ...more });
  const context = { fillRect: (...box: number[]) => { fills.push(box); }, fillStyle: '' } as unknown as CanvasRenderingContext2D;
  return { breaking, view, strike, tell, sound, fills, weak: () => { strength = 11; }, struck: (cracks: number, tick: bigint, open = false) => { crack = { lock: chest.id, cracks, struckTick: tick }; opened = open; },
    draw: (at: BreakingView) => { drawn.length = 0; fills.length = 0; breaking.enqueue(at, { context, cameraX: 0, cameraY: 0, scale: 2, enqueue: (_x, _y, item) => { drawn.push(String(item.tie)); item.draw(); } }); return drawn.length; } };
}
describe('a chest and a great hammer', () => {
  it('says before the first blow what F does and that it is loud, and counts down after it', () => {
    const it = beside(); expect(it.breaking.prompt(it.view())).toBe('[F] Break it open. It is loud');
    it.struck(1, 980n); expect(it.breaking.prompt(it.view())).toBe('[F] Strike again. 2 more blows'); it.struck(2, 980n); expect(it.breaking.prompt(it.view())).toBe('[F] Strike again. 1 more blow');
  });
  it('says what is missing to whoever is too weak, and does not strike', () => {
    const it = beside(); it.weak(); const said = it.breaking.prompt(it.view()); expect(said).toBe('[F] Too strong for you: Strength 12, you have 11');
    // It is still read where E offers something too.
    expect(worldActionPrompt('[E] Try the chest', said)).toBe(`[E] Try the chest  ${said}`);
    expect(it.breaking.use(it.view())).toBe(true); expect(it.strike).not.toHaveBeenCalled(); expect(it.tell).toHaveBeenCalledOnce();
  });
  it('strikes once a second, and leaves the key alone with another tool, from afar, on a horse and at an open chest', () => {
    const it = beside(); expect(it.breaking.use(it.view())).toBe(true); expect(it.strike).toHaveBeenCalledTimes(1);
    expect(it.strike).toHaveBeenCalledWith(chest, 'blow_light');
    it.struck(1, 1_000n); it.breaking.use(it.view({ tick: 1_019 })); expect(it.strike).toHaveBeenCalledTimes(1); it.breaking.use(it.view({ tick: 1_020 })); expect(it.strike).toHaveBeenCalledTimes(2);
    for (const other of [{ inHand: 'axe' }, { position: { x: 0, y: 0 } }, { position: null }, { spaceId: 999 }]) expect([it.breaking.use(it.view(other)), it.breaking.prompt(it.view(other))]).toEqual([false, null]);
    it.struck(3, 1_020n, true); expect([it.breaking.use(it.view()), it.breaking.prompt(it.view())]).toEqual([false, null]);
  });
});
describe('a pry bar', () => {
  it('offers a pull every two seconds, names its reach and counts the remaining pulls', () => {
    const it = beside({ inHand: 'pry_bar', strength: () => 10 }); it.breaking.update(it.view());
    expect(it.breaking.prompt(it.view())).toBe('[F] Pry it open. Heard for 6 tiles');
    it.breaking.use(it.view()); it.struck(1, 1_000n); it.breaking.update(it.view());
    expect(it.strike).toHaveBeenCalledWith(chest, 'blow_pry');
    expect(it.sound.mock.calls.map(([sound]) => (sound as { recording: string }).recording)).toEqual(['pry_bar', 'wood_first']);
    expect(it.breaking.prompt(it.view())).toBe('[F] Pull again. 3 more pulls');
    it.breaking.use(it.view({ tick: 1_039 })); expect(it.strike).toHaveBeenCalledTimes(1);
    it.breaking.use(it.view({ tick: 1_040 })); expect(it.strike).toHaveBeenCalledTimes(2);
    it.struck(3, 1_080n); expect(it.breaking.prompt(it.view())).toBe('[F] Pull again. 1 more pull');
  });
  it('moves through all six poses over forty ticks, only with the bar in hand', () => {
    expect([-1, 0, 350, 700, 1_000, 1_350, 1_999, 2_000].map(ms => pryPose(registry, 'blow_pry', 'pry_bar', ms)?.frame)).toEqual([undefined, 0, 1, 2, 3, 4, 5, undefined]);
    expect(pryPose(registry, 'blow_pry', 'iron_sledge', 600)).toBeNull();
  });
});
describe('what one sees and hears of it', () => {
  it('shows more cracks with each blow, and none a minute later', () => {
    expect([0, 1, 2].map(cracks => crackLines(cracks, 3))).toEqual([0, 2, 5]); expect([1, 4, 7].map(cracks => crackLines(cracks, 8))).toEqual([2, 3, 5]);
    const it = beside(); expect(it.draw(it.view())).toBe(0); it.struck(1, 1_000n); expect(it.draw(it.view())).toBe(1); const few = it.fills.length;
    it.struck(2, 1_000n); it.draw(it.view()); expect(it.fills.length).toBeGreaterThan(few); expect(it.draw(it.view({ tick: 2_201 }))).toBe(0);
  });
  it('sounds with each blow and says when it is open; the splinters lie a few seconds', () => {
    const it = beside(); it.breaking.update(it.view()); it.struck(2, 1_000n); it.breaking.update(it.view()); it.breaking.update(it.view());
    expect(it.sound.mock.calls[0]![0]).toMatchObject({ recording: 'wood_deeper' });
    it.struck(0, 1_020n, true); it.breaking.update(it.view({ tick: 1_020 })); expect(it.sound.mock.calls.map(([sound]) => (sound as { recording: string }).recording)).toEqual(['wood_deeper', 'wood_gives', 'iron_band']); expect(it.tell).toHaveBeenCalledWith('The lock gives. It is open', 'success');
    expect([it.draw(it.view({ tick: 1_021 })), it.draw(it.view({ tick: 1_020 + SPLINTER_TICKS }))]).toEqual([1, 0]);
  });
  it('stays quiet about what was struck before one arrived', () => { const it = beside(); it.struck(2, 900n); it.breaking.update(it.view()); expect(it.sound).not.toHaveBeenCalled(); });
});
