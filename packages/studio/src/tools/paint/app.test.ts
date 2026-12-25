import { describe, expect, it, vi } from 'vitest';
import { StudioNotifications } from '../../shell/notifications.js';
import { StudioFrameApp, type GameMapFrame } from './app.js';

/** The frame inside the game while the island is still on its way, on a screen of this width. */
async function coming(width = 640) {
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
    const wide = await coming(1200); expect(wide.part('studio.game.things')?.disabled).toBe(true); wide.app.dispose();
  });
  it('does not take a button away between its press and its release', async () => {
    const { app, calm, part } = await coming(), button = part('studio.game.tools')!; app.hold(true); app.refresh(); await calm(); expect(part('studio.game.tools')).toBe(button);
    app.hold(false); await calm(); expect(part('studio.game.tools')).not.toBe(button); app.dispose();
  });
});
