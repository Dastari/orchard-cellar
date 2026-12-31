import { describe, expect, it, vi } from 'vitest';
import { StudioNotifications } from '../../shell/notifications.js';
import { StudioFrameApp, type GameMapFrame } from './app.js';
import { newsLeft, say } from './published.js';

/** The frame inside the game while the island is still on its way, on a screen of this width. */
async function coming(width = 480) {
  const controller = { notifications: new StudioNotifications(), selection: {}, inspector: {}, validation: {}, tools: { resolve: () => ({ access: 'write' }) },
    session: { snapshot: () => ({ phase: 'connected', role: 'admin' }) }, liveAdapter: () => ({ view: () => ({ mapDocument: undefined, mapLoadProgress: { verifiedChunks: 1, totalChunks: 4 } }) }) };
  const app = new StudioFrameApp({} as HTMLCanvasElement, controller as never, vi.fn(), 1, { kit: {}, spatial: {}, registry: {}, hash: '', at: { tileX: 1, tileY: 1 }, zoom: 1, drafts: { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() }, back: vi.fn() } as unknown as GameMapFrame);
  const calm = async () => { await Promise.resolve(); await Promise.resolve(); app.root.arrange(); }, part = (id: string) => app.root.entries().map(({ element }) => element).find(element => element.id === id);
  app.root.resize(width, 360); app.wake('/build/map'); await calm(); return { app, calm, part };
}
describe('the frame in the game, before the island is there', () => {
  it('opens the window with all tools at once', async () => {
    const { app, calm, part } = await coming(); expect(part('studio.game.tools')).toBeDefined(); expect(part('studio.game.rules')).toBeUndefined();
    app.tools = true; app.refresh(); await calm(); expect(part('coming')).toBeDefined(); expect(part('studio.game.rules')).toBeDefined(); app.dispose();
  });
  it('keeps every tool in its place when the island arrives: Things stands there from the start and waits', async () => {
    const { app, calm, part } = await coming(); app.tools = true; app.refresh(); await calm(); expect(part('studio.game.things')?.disabled).toBe(true); expect(part('studio.game.rules')?.disabled).toBe(false); app.dispose();
    const wide = await coming(640); expect(wide.part('studio.game.things')?.disabled).toBe(true); wide.app.dispose();
  });
  it('does not take a button away between its press and its release', async () => {
    const { app, calm, part } = await coming(), button = part('studio.game.tools')!; app.hold(true); app.refresh(); await calm(); expect(part('studio.game.tools')).toBe(button);
    app.hold(false); await calm(); expect(part('studio.game.tools')).not.toBe(button); app.dispose();
  });
  it('opens the finder by its keys in the game, which then hears a key before the page, and closes it on the way back', async () => {
    const { app, calm } = await coming(960); app.map = { keep: vi.fn(), dispose: vi.fn(), session: { cancel: vi.fn() } } as never; const press = (key: string, ctrlKey = false) => app.takes({ key, ctrlKey, metaKey: false } as KeyboardEvent);
    vi.spyOn(app, 'refresh').mockImplementation(() => undefined); expect(press('Escape')).toBe(false); expect(press('k', true)).toBe(true); expect(app.finder.open).toBe(true); expect(press('Escape')).toBe(true); expect(app.finder.open).toBe(false);
    press('k', true); app.sleep(false); expect(app.finder.open).toBe(false); await calm();
  });
});
describe('a message over the map', () => {
  it('stands in the middle, and moves aside for a window at the right', () => { expect(newsLeft(560, 240, 0)).toBe(160); expect(newsLeft(560, 240, 252)).toBe(64); expect(newsLeft(560, 240, 252) + 240).toBeLessThan(560 - 252); });
  it('stays on a narrow screen', () => { expect(newsLeft(340, 240, 252)).toBe(4); });
});
describe('what was said on an earlier visit', () => {
  const back = async (shown: number) => {
    const { app } = await coming(); const news = { state: 'ready', title: 'It is live', words: 'Everybody has it now.' } as const, dismiss = vi.fn(), clock = vi.spyOn(performance, 'now').mockReturnValue(1_000); say(news); clock.mockReturnValue(1_000 + shown); app.sleep(false); clock.mockRestore();
    Object.assign(app.talk, { news }); Object.defineProperty(app.talk.goLive, 'undoable', { value: {} }); app.talk.goLive.dismiss = dismiss; vi.spyOn(app, 'wake').mockImplementation(() => undefined); app.sitAgain(); return dismiss;
  };
  it('does not come back with the desk once it was read', async () => { expect(await back(4_000)).toHaveBeenCalledOnce(); });
  it('is still told when it only flashed by as one left', async () => { expect(await back(40)).not.toHaveBeenCalled(); });
});
