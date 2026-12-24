import { describe, expect, it, vi } from 'vitest';
import { StudioShellController } from './controller.js';
import { STUDIO_OLD_ITEMS_PATH, STUDIO_OLD_MAP_PATH, STUDIO_OLD_PEOPLE_PATH, StudioHost, type StudioShellPlace } from './studio-host.js';

function harness(start: string) {
  const controller = new StudioShellController(async () => { throw new Error('unused'); }, null), told: string[] = [];
  let at = start, back: () => void = () => undefined, place: StudioShellPlace | null = null; const later: (() => void)[] = [];
  const host = new StudioHost(controller, {
    frame: async () => ({ wake: path => { told.push(`frame ${path}`); }, sleep: old => { told.push(old ? 'frame gives the draft away' : 'frame sleeps'); }, render: () => { told.push('frame draws'); } }),
    shell: given => { place = given; return { mount: () => { told.push(`tools ${at}`); }, dispose: () => { told.push('tools close'); }, render: () => { told.push('tools draw'); } }; },
  }, { pathname: () => at, push: path => { at = path; }, replace: path => { at = path; }, onBack: act => { back = act; }, later: act => { later.push(act); } });
  return { controller, host, told, at: () => at, place: () => place!, goBack: (path: string) => { at = path; back(); }, settle: () => { for (const act of later.splice(0)) act(); } };
}

describe('one page for the new frame and the tools of before', () => {
  it('opens the start page and the map in the new frame', async () => {
    const start = harness('/'); start.host.mount(); await vi.waitFor(() => { expect(start.told).toContain('frame /'); });
    const map = harness('/build/map'); map.host.mount(); await vi.waitFor(() => { expect(map.told).toContain('frame /build/map'); });
    expect([...start.told, ...map.told].some(word => word.startsWith('tools'))).toBe(false);
  });
  it.each(['/build/map/terrain-lab', '/build/map/procedural-world', '/nowhere'])('turns %s, which has no page, into the start page', async path => {
    const { host, told, at } = harness(path); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /'); }); expect(at()).toBe('/');
  });
  it('gives the canvas to a tool and takes it back when the tool asks for the map', async () => {
    const { host, told, at, place, settle } = harness('/'); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /'); }); told.length = 0;
    host.open('/author/audio'); expect(at()).toBe('/author/audio'); expect(told).toEqual(['frame sleeps', 'tools /author/audio']);
    expect(place().leave('/author/world-tables')).toBe(false); expect(place().leave('/build/map')).toBe(true);
    // The tool ends the press that asked for it first.
    expect(told).toHaveLength(2); settle(); expect(at()).toBe('/build/map'); expect(told.slice(2).filter(word => !word.endsWith('draws'))).toEqual(['tools close', 'frame /build/map']);
  });
  it('has the talks in the new frame, also when a tool of before asks for one', async () => {
    const { host, told, at, place, settle } = harness('/author/audio'); host.mount(); expect(told).toEqual(['tools /author/audio']); expect(place().leave('/author/dialogue')).toBe(true); settle(); await vi.waitFor(() => { expect(told).toContain('frame /author/dialogue'); }); expect(at()).toBe('/author/dialogue');
  });
  it('has the names in the new frame', async () => { const { host, told, at } = harness('/author/names'); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /author/names'); }); expect(at()).toBe('/author/names'); });
  it('has the quests in the new frame', async () => { const { host, told, at } = harness('/author/quests'); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /author/quests'); }); expect(at()).toBe('/author/quests'); expect(told.some(word => word.startsWith('tools'))).toBe(false); });
  it('has the items in the new frame and the item editor of before beside them', async () => {
    const { host, told, at, place } = harness('/author/items'); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /author/items'); }); told.length = 0;
    host.open(STUDIO_OLD_ITEMS_PATH); expect(told).toEqual(['frame sleeps', `tools ${STUDIO_OLD_ITEMS_PATH}`]); expect(at()).toBe(STUDIO_OLD_ITEMS_PATH);
    // The old shell knows its tools by their routes; the address says which of the two pages it is.
    expect(place().routeOf(STUDIO_OLD_ITEMS_PATH)).toBe('/author/items'); expect(place().addressOf('/author/items')).toBe(STUDIO_OLD_ITEMS_PATH); expect(place().routeOf(STUDIO_OLD_MAP_PATH)).toBe('/build/map'); expect(place().addressOf('/author/npcs')).toBe(STUDIO_OLD_PEOPLE_PATH);
  });
  it('lets only one of the two map editors hold the draft', async () => {
    const { host, told, goBack } = harness('/build/map'); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /build/map'); }); told.length = 0;
    host.open(STUDIO_OLD_MAP_PATH); expect(told).toEqual(['frame gives the draft away', `tools ${STUDIO_OLD_MAP_PATH}`]); told.length = 0;
    goBack('/build/map'); expect(told.filter(word => !word.endsWith('draws'))).toEqual(['tools close', 'frame /build/map']);
  });
  it('starts somebody who may not see the map with a tool they may use', async () => {
    const { controller, host, told, at } = harness('/'); host.mount(); await vi.waitFor(() => { expect(told).toContain('frame /'); });
    controller.tools.setScopes(['operate.players']); controller.session.connected({ identity: 'somebody', role: 'support', contentRevision: null, mapRevision: null }); host.render();
    expect(at()).toBe('/operate/players'); expect(told.at(-1)).toBe('tools /operate/players');
  });
  it('falls back to the map editor of before when the new frame cannot be read', async () => {
    const controller = new StudioShellController(async () => { throw new Error('unused'); }, null); let at = '/'; const mount = vi.fn();
    const host = new StudioHost(controller, { frame: () => Promise.reject(new Error('gone')), shell: () => ({ mount, dispose: vi.fn(), render: vi.fn() }) },
      { pathname: () => at, push: path => { at = path; }, replace: path => { at = path; }, onBack: () => undefined, later: act => { act(); } });
    host.mount(); await vi.waitFor(() => { expect(mount).toHaveBeenCalledOnce(); }); expect(at).toBe(STUDIO_OLD_MAP_PATH);
  });
});
