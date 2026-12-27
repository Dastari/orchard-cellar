import { Identity, Timestamp } from 'spacetimedb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry, runtimePlayerAppearanceCatalog } from '@orchard/sim';
import { campTestStage } from '../../ui/src/kit/lab/testing/camp.js';
import { CampDesk, type CampDeskHost } from './camp-state.js';
import type { CampRows } from './net/camp-connection.js';

const NOW = Date.UTC(2027, 0, 20), time = (ms: number) => new Timestamp(BigInt(ms) * 1000n);
type Character = CampRows['characters'][number];
type World = { -readonly [Key in keyof CampDeskHost['world']]: CampDeskHost['world'][Key] };

/** A server that keeps its characters as the real one does, as far as the camp can see. */
function server(names: readonly string[]) {
  const looks = new Map<number, string>();
  let characters: Character[] = names.map((displayName, number) => ({ identity: new Identity(BigInt(number + 1)), number, displayName, nameChosen: true, played: number === 0,
    createdAt: time(NOW), lastEnteredAt: number === 0 ? time(NOW - 60_000) : undefined, deletedAt: undefined }));
  const change = (number: number, more: Partial<Character>) => { characters = characters.map(row => row.number === number ? { ...row, ...more } : row); update(); };
  const update = () => { world.rows = { characters, sheets: [], skillTracks: [], appearances: characters.map(row => ({ identity: row.identity, hairKind: looks.get(row.number) ?? 'hair_1_brown', shirtKind: 'farmer_red', pantsKind: 'farmer_blue', shoesKind: 'brown', visibleGear: '', hairColour: '', skin: 'light', eyes: 'natural', beard: 'none' })) }; };
  const taken = (name: string) => { if (name === 'Taken') throw new Error('display_name_taken'); };
  const world: World = {
    rows: { characters: [], sheets: [], skillTracks: [], appearances: [] }, elsewhere: false, state: 'connecting', waiting: null,
    enter: vi.fn(async () => undefined), remove: vi.fn(async (number: number) => { change(number, { deletedAt: time(NOW) }); }), restore: vi.fn(async (number: number) => { change(number, { deletedAt: undefined }); }),
    rename: vi.fn(async (number: number, displayName: string) => { taken(displayName); change(number, { displayName }); }),
    dress: vi.fn(async (number: number, { hairKind }: { hairKind: string }) => { looks.set(number, hairKind); update(); }),
    create: vi.fn(async (displayName: string) => { taken(displayName); characters = [...characters, { identity: new Identity(BigInt(characters.length + 1)), number: characters.length, displayName, nameChosen: true, played: false, createdAt: time(NOW), lastEnteredAt: undefined, deletedAt: undefined }]; update(); }),
  };
  update();
  return world;
}
async function camp(names: readonly string[], prepare: (world: World) => void = () => undefined) {
  const { stage } = await campTestStage({ width: 1280, height: 720 }), world = server(names); prepare(world);
  const update = { ready: false, later: vi.fn() }, host = { enterWorld: vi.fn(), act: vi.fn(), signOut: vi.fn() };
  const desk = new CampDesk({ world, changed: () => stage.refresh(), ...host, version: 'Version 1', account: 'wren_player', now: () => NOW, random: () => 0,
    update: { ready: () => update.ready, busy: () => false, load: vi.fn(), later: update.later }, catalogue: runtimePlayerAppearanceCatalog(bootstrapContentRegistry())! });
  stage.show(back => desk.screen(back));
  const press = (id: string) => { const part = stage.host.controls().find(each => each.id === id); if (!part || part.disabled) throw new Error(`${id} cannot be pressed`); stage.host.press(id); };
  const state = (next: World['state']) => { world.state = next; desk.worldChanged(); };
  return { desk, world, host, update, stage, state, press, open: () => state('ready'), type: (text: string) => { for (const letter of text) stage.host.root.text(letter); },
    ids: () => stage.host.controls().map(({ id }) => id), settle: () => new Promise(resolve => setTimeout(resolve, 0)) };
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('the camp, from looking for characters to the gate', () => {
  it('lets an account with one character play with one press', async () => {
    const at = await camp(['Wren']); expect(at.ids()).toEqual([]);
    at.open(); at.stage.host.key({ key: 'Enter' }); await at.settle();
    expect(at.world.enter).toHaveBeenCalledExactlyOnceWith(0);
    expect(at.host.enterWorld).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Wren', line: 'To your island' }), 0);
    // the gate opens once
    at.stage.host.key({ key: 'Enter' }); await at.settle(); expect(at.world.enter).toHaveBeenCalledOnce();
    at.stage.dispose();
  });
  it('makes the first character right away when nobody has a name yet, and keeps what was written when a name is taken', async () => {
    const at = await camp([]); at.open();
    expect(at.desk.showing).toBe('create'); expect(at.stage.host.writing).toBe(true);
    at.type('Taken'); at.press('save'); await at.settle();
    expect(at.desk.showing).toBe('create'); expect(at.stage.host.controls().find(({ id }) => id === 'save')?.disabled).toBe(true);
    for (let n = 0; n < 5; n += 1) at.stage.host.key({ key: 'Backspace' });
    at.type('Mara'); at.stage.host.key({ key: 'Enter' }); await at.settle();
    expect(at.world.create).toHaveBeenLastCalledWith('Mara', expect.objectContaining({ hairKind: expect.any(String) }));
    expect(at.desk.showing).toBe('choose'); expect(at.desk.who?.name).toBe('Mara');
    at.stage.dispose();
  });
  it('renames, dresses, deletes with the typed name and brings back', async () => {
    const at = await camp(['Wren', 'Tam']); at.open(); expect(at.desk.who?.name).toBe('Wren');
    at.stage.host.key({ key: 'ArrowRight' });
    const chosen = at.desk.who!; expect(chosen.name).toBe('Tam');
    at.press('looks'); expect(at.desk.showing).toBe('looks'); at.press('save'); await at.settle(); expect(at.desk.showing).toBe('choose');
    expect(at.world.dress).toHaveBeenCalledExactlyOnceWith(chosen.number, expect.objectContaining({ shirtKind: 'farmer_red' }));
    at.press('more'); at.press('menu-rename'); expect(at.desk.showing).toBe('rename');
    at.type('Ash'); at.stage.host.key({ key: 'Enter' }); await at.settle();
    expect(at.world.rename).toHaveBeenCalledExactlyOnceWith(chosen.number, 'Ash'); expect(at.desk.who?.name).toBe('Ash');
    at.press('more'); at.press('menu-delete'); expect(at.desk.showing).toBe('delete');
    at.stage.host.key({ key: 'Enter' }); expect(at.world.remove).not.toHaveBeenCalled();
    at.type('ash'); at.stage.host.key({ key: 'Enter' }); await at.settle();
    // the server compares letter by letter, so it gets the name as it is written
    expect(at.world.remove).toHaveBeenCalledExactlyOnceWith(chosen.number, 'Ash');
    expect(at.desk.people.find(({ number }) => number === chosen.number)?.daysLeft).toBe(30); expect(at.desk.who?.daysLeft).toBeUndefined();
    at.stage.dispose();
  });
  it('asks before it takes over from another device', async () => {
    const at = await camp(['Wren'], world => { world.elsewhere = true; }); at.open();
    expect(at.stage.host.controls().find(({ id }) => id === 'go')?.label).toBe('Play here instead');
    at.press('go'); await at.settle(); expect(at.host.enterWorld).toHaveBeenCalledOnce();
    at.stage.dispose();
  });
  it('says why the server refused, and lets the player try again', async () => {
    const at = await camp(['Wren'], world => { world.enter = vi.fn(async () => { throw new Error('combat_recovery'); }); }); at.open();
    at.press('go'); await at.settle();
    expect(at.host.enterWorld).not.toHaveBeenCalled(); expect(at.stage.host.controls().find(({ id }) => id === 'go')?.disabled).toBe(false);
    at.stage.dispose();
  });
  it('waits, counts down and asks to sign in again when the server is away', async () => {
    const at = await camp(['Wren'], world => { world.waiting = { from: NOW, until: NOW + 5_000 }; });
    at.state('reconnecting'); at.press('go'); expect(at.host.act).toHaveBeenLastCalledWith('retry');
    at.open(); at.state('reconnecting'); expect(at.stage.host.controls().find(({ id }) => id === 'go')?.disabled).toBe(true);
    at.state('sign-in-required'); at.press('go'); expect(at.host.act).toHaveBeenLastCalledWith('sign-in');
    at.state('update-required'); at.press('go'); expect(at.host.act).toHaveBeenLastCalledWith('reload');
    at.stage.dispose();
  });
  it('offers a new version once, and not in the middle of something', async () => {
    const at = await camp(['Wren']); at.open(); at.update.ready = true; at.stage.refresh();
    expect(at.ids()).toEqual(expect.arrayContaining(['go', 'later'])); at.press('later'); expect(at.ids()).not.toContain('later'); expect(at.update.later).toHaveBeenCalledOnce();
    at.stage.dispose();
  });
});
