import { bootstrapContentDefinitions } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import type { StudioFrameApp } from './app.js';
import { markerAt, markerIds, pointedAt } from './world-press.js';

const ALL = new Map(bootstrapContentDefinitions().map(entry => [entry.id, entry])), at = (entityKind: string, more: object = {}) => ({ id: '1', entityKind, kind: 'x', tileX: 5, tileY: 6, ...more }) as never as Parameters<typeof pointedAt>[1];
function game(write = true) {
  const go = vi.fn(), show = vi.fn(() => true), people = vi.fn(), draft = { definitions: ALL };
  const app = { game: {}, go, talk: { session: draft, show: vi.fn() }, people: { show: people }, quests: { show: vi.fn() }, rules: { rules: draft, show, picture: () => ({ icon: 'box' }), nameOf: (entry: { id: string }) => entry.id }, pictures: { somebody: () => undefined }, controller: { session: { snapshot: () => ({ role: 'admin' }) }, tools: { resolve: () => ({ access: write ? 'write' : 'read_only' }) } } };
  return { app: app as unknown as StudioFrameApp, go, show, people };
}
describe('pointing at something of the world', () => {
  it('means whoever stands on the tile, else whose head is there, and a thing before a tree', () => {
    const npc = at('npc'), tree = at('resource'), chest = at('chest', { tileY: 5 }); expect(markerAt([tree, npc], { tileX: 5, tileY: 6 })).toBe(npc); expect(markerAt([tree, npc], { tileX: 5, tileY: 5 })).toBe(npc); expect(markerAt([tree, npc, chest], { tileX: 5, tileY: 5 })).toBe(chest); expect(markerAt([tree], { tileX: 5, tileY: 5 })).toBeNull(); 
    expect(markerIds({ ...npc, kind: 'sheep', species: 'merino' })[0]).toBe('creature:merino');
  });
  it('offers looks, talk and the shop of a merchant, and opens the page of each', () => {
    const { app, go, show, people } = game(), seller = [...ALL.values()].find(entry => entry.kind === 'npc' && entry.shop && entry.retired !== true)!; if (seller.kind !== 'npc') return; const { pages, name } = pointedAt(app, at('npc', { definitionId: seller.id }))!; expect(name).toBe(seller.displayName); expect(pages.map(page => page.name).slice(0, 5)).toEqual(['Looks', 'Place', 'Day', 'Talk', 'Shop']);
    pages[0]!.open(); expect(people).toHaveBeenCalledWith(seller.id, 'looks'); expect(go).toHaveBeenLastCalledWith('people'); pages[4]!.open(); expect(show).toHaveBeenCalledWith(seller.shop); expect(go).toHaveBeenLastCalledWith('rules');
  });
  it('knows where an animal lives and what it leaves behind', () => {
    const { app } = game(), spawn = [...ALL.values()].find(entry => entry.kind === 'spawn' && ALL.has(entry.target))!; if (spawn.kind !== 'spawn') return; const pages = pointedAt(app, at('npc', { species: spawn.target.split(':')[1], kind: 'animal' }))!.pages; expect(pages[0]!.id).toBe(`rule.${spawn.target}`); expect(pages.some(page => page.name === 'Where they live')).toBe(true);
  });
  it('says why a player and a farm of a player stay as they are', () => {
    const { app } = game(); for (const kind of ['player', 'homestead']) { const { pages, why } = pointedAt(app, at(kind))!; expect(pages).toEqual([]); expect(why).toMatch(/Nothing here/u); }
  });
  it('offers nothing to whoever may change nothing, and leaves the ground alone', () => {
    const { app } = game(false), person = [...ALL.values()].find(entry => entry.kind === 'npc')!; expect(pointedAt(app, at('npc', { definitionId: person.id }))?.pages ?? []).toEqual([]); expect(pointedAt(app, at('placeable', { kind: 'nothing_known' }))).toBeNull();
  });
});
