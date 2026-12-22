import { describe, expect, it, vi } from 'vitest';
import { characterIdentity } from '@orchard/sim';
import { accountHexOf, campUrl, isOwnConnection, keepCampUntilWorld, playingInThisTab, rememberedHero, rememberHero, rememberOwnConnection, rememberPlaying, worldTookOver } from './camp-session.js';

const memory = () => { const values = new Map<string, string>(); return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } }; };
const closed = { getItem: () => { throw new Error('closed'); }, setItem: () => { throw new Error('closed'); }, removeItem: () => { throw new Error('closed'); } };
const hero = { name: 'Wren', line: 'To the farm', looks: { hairKind: 'mop', shirtKind: 'farmer_red', pantsKind: 'farmer_blue', shoesKind: 'brown', hairColour: 'grey', skin: 'deep', eyes: 'green', beard: 'full' } };

describe('what a tab remembers between the camp and the world', () => {
  it('goes back into the world after a refresh, and to the camp in a new tab or a closed storage', () => {
    const storage = memory(); expect(playingInThisTab(storage)).toBe(false); rememberPlaying(true, storage); expect(playingInThisTab(storage)).toBe(true);
    rememberPlaying(false, storage); expect(playingInThisTab(storage)).toBe(false);
    rememberPlaying(true, closed); expect(playingInThisTab(closed)).toBe(false);
  });
  it('knows its own last connections, so they never look like another device', () => {
    const storage = memory(); for (let n = 0; n < 10; n += 1) rememberOwnConnection(`c${n}`, storage);
    expect(isOwnConnection('c9', storage)).toBe(true); expect(isOwnConnection('c2', storage)).toBe(true); expect(isOwnConnection('c1', storage)).toBe(false);
    storage.setItem('orchard:camp:connections', '{'); expect(isOwnConnection('c9', storage)).toBe(false);
  });
  it('remembers who is played, and nobody rather than something broken', () => {
    const storage = memory(); expect(rememberedHero(storage)).toBeUndefined(); rememberHero(hero, storage); expect(rememberedHero(storage)).toEqual({ ...hero, looks: { ...hero.looks, worn: [], held: [] } });
    const geared = { ...hero, looks: { ...hero.looks, worn: ['hearth_rare_head'], held: ['iron_hoe'] } };
    rememberHero(geared, storage); expect(rememberedHero(storage)).toEqual(geared);
    storage.setItem('orchard:camp:hero', '{"name":"Wren"}'); expect(rememberedHero(storage)).toBeUndefined(); expect(rememberedHero(closed)).toBeUndefined();
  });
  it('leaves the camp once, when the world has its own connection', () => {
    const leave = vi.fn(); keepCampUntilWorld(leave); worldTookOver(); worldTookOver(); expect(leave).toHaveBeenCalledOnce();
  });
  it('keeps a local profile in the address of the camp, and finds the account of every character', () => {
    expect(campUrl('change', '')).toBe('/?camp=change'); expect(campUrl('elsewhere', '?slot=Mara&menu=1')).toBe('/?slot=Mara&camp=elsewhere');
    const account = 0xc200n << 240n | 5n, hex = (value: bigint) => value.toString(16).padStart(64, '0');
    expect(accountHexOf(hex(characterIdentity(account, 3)))).toBe(hex(account)); expect(accountHexOf(hex(account))).toBe(hex(account)); expect(accountHexOf(null)).toBeNull(); expect(accountHexOf('local')).toBe('local');
  });
});
