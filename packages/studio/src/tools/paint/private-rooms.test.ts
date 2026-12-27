import { bootstrapContentDefinitions, bootstrapContentRegistry, parseContentDefinition, type PrivateAreaDefinition, type SpaceContentDefinition } from '@orchard/sim';
import { UiRoot, type UiElement } from '@orchard/ui/studio';
import { describe, expect, it, vi } from 'vitest';
import type { ContentRevisionRecord } from '../items/contracts.js';
import { PEOPLE_DRAFT_KINDS } from '../items/live-model.js';
import { createItemsContentHeadSnapshot, createItemsTool } from '../items/model.js';
import { ContentSession } from './content-session.js';
import { privateFloorOf } from './private-rooms.js';
import { privateEntryWords } from './private-panel.js';
import { RoomsScreen } from './rooms-screen.js';

const REGISTRY = bootstrapContentRegistry(), KEEPER = [...REGISTRY.npcs.values()].find(({ retired }) => retired !== true)!, QUEST = [...REGISTRY.quests.values()].find(({ retired }) => retired !== true)!, GUILD = [...REGISTRY.guilds.values()][0]!;
/** Two rooms side by side with a way between them, and a door to the island in the left one. */
const house = (over: { portals?: SpaceContentDefinition['portals']; things?: readonly unknown[]; open?: boolean } = {}): SpaceContentDefinition => parseContentDefinition('space', {
  id: 'space:test_shop', kind: 'space', schemaVersion: 1, spaceId: 65400, name: 'Test Shop', sizeTiles: 32, generator: 'room_plan', environment: 'indoor', ambient: { r: 173, g: 163, b: 189 }, weather: false, audioBed: 'homestead',
  portals: over.portals ?? [{ runtimeId: '4294967021', portalKind: 'test_out', fromSpace: 'space:test_shop', fromTileX: 13, fromTileY: 18, toSpace: 'space:island', toTileX: 148, toTileY: 398 }],
  roomPlan: { arrival: [13, 17], exit: [13, 18], rooms: [{ id: 'shop', shapes: [[160, 192, 272, 304]], height: 48, wall: 'old_oak', floor: 'old_boards' }, { id: 'store', shapes: [[288, 192, 400, 304]], height: 48, wall: 'old_oak', floor: 'old_boards' }],
    doors: over.open === false ? [] : [{ bounds: [264, 224, 296, 272], floor: 'old_boards' }], things: over.things ?? [], lamps: [] },
}) as SpaceContentDefinition;
function table(space = house(), access: 'write' | 'read_only' = 'write') {
  const model = createItemsTool({ access, kinds: PEOPLE_DRAFT_KINDS as never, head: createItemsContentHeadSnapshot([...bootstrapContentDefinitions(), space], 7n), history: [] as ContentRevisionRecord[], createPublishAdapter: () => ({ publishContentChangeSet: vi.fn(async () => undefined), restoreContentRevision: vi.fn(async () => undefined) }) }), session = new ContentSession(model, () => undefined);
  const root = new UiRoot({ scale: 1, label: 'Test' }), go = vi.fn(); root.resize(960, 540); const app = { root, registry: REGISTRY, art: null, map: null as unknown, talk: { session }, pictures: { frame: () => undefined }, refresh: () => undefined, go }, screen = new RoomsScreen(app as never); screen.show(space.id); screen.job = 'private';
  let shown: UiElement | null = null; const show = () => { if (shown) { root.unmount(shown); shown.dispose(); } shown = screen.privacy.window(screen.currentSpace()!, 200); root.mount(shown); root.arrange(); return new Map(root.entries().map(({ element }) => [element.id, element])); };
  const press = (id: string) => { const element = show().get(id); expect(element, id).toBeDefined(); expect(element!.disabled, id).toBe(false); element!.hooks.onKey!({ type: 'down', key: 'Enter' } as never, element!); };
  const stroke = (from: readonly [number, number], to = from) => { screen.privacy.press({ tileX: from[0], tileY: from[1] }); screen.privacy.drag({ tileX: to[0], tileY: to[1] }); screen.privacy.release(); };
  const areas = () => [...session.definitions.values()].filter((entry): entry is PrivateAreaDefinition => entry.kind === 'private_area' && entry.places.some(place => 'space' in place && place.space === space.id)), floor = (id: string) => privateFloorOf(screen.registry()!, screen.currentSpace()!, id), painted = () => screen.currentSpace()!.roomPlan!.areas ?? [];
  return { session, screen, hand: screen.privacy, app, go, show, press, stroke, areas, floor, painted };
}
const STORE = { tileX: 21, tileY: 14 };

describe('private areas of a room', () => {
  it('makes a back room private with two presses: New, and the room', () => {
    const t = table(); t.press('private.new'); t.hand.press(STORE); expect(t.areas()).toHaveLength(1); expect(t.areas()[0]).toMatchObject({ name: 'the store', answer: 'guard', open: [], places: [{ space: 'space:test_shop', room: 'store' }] });
    expect(t.floor(t.areas()[0]!.id).every(({ tileX }) => tileX >= 18)).toBe(true); expect(t.floor(t.areas()[0]!.id).length).toBeGreaterThan(20); expect(t.painted(), 'a whole room needs no tiles').toEqual([]);
    t.press('private.whole'); t.hand.press(STORE); expect(t.areas(), 'the same press opens it again').toEqual([]);
  });
  it('paints a part of a room, only on its floor: tiles and rule are one step, and undo takes back both', () => {
    const t = table(), before = t.session.changes.length; t.hand.create(); t.press('private.part'); t.hand.shape = 'box'; t.stroke([10, 9], [12, 13]); const [area] = t.areas(); expect(area!.places).toEqual([{ space: 'space:test_shop', area: area!.id.replace('private_area:', '') }]); expect(t.painted()).toHaveLength(1);
    expect(t.painted()[0]!.rows.every(([y]) => y! >= 12), 'there is no floor above the room').toBe(true); expect(t.floor(area!.id).some(({ tileX, tileY }) => tileX === 11 && tileY === 12)).toBe(true); expect(t.session.changes).toHaveLength(before + 2);
    t.session.undo(); expect([t.areas().length, t.painted().length]).toEqual([0, 0]); expect(t.hand.row(), 'the panel stays open for another try').not.toBeNull(); t.session.redo(); expect([t.areas().length, t.painted().length]).toEqual([1, 1]);
    t.hand.shape = 'rub'; t.hand.size = 9; t.stroke([11, 13]); expect([t.areas().length, t.painted().length]).toEqual([0, 0]);
  });
  it('knows without seeing only in a whole house with a door in, when somebody lives there, and never by itself', () => {
    const way = house().portals!, into = { runtimeId: '4294967022', portalKind: 'test_in', fromSpace: 'space:island', fromTileX: 148, fromTileY: 397, toSpace: 'space:test_shop', toTileX: 13, toTileY: 17 } as NonNullable<SpaceContentDefinition['portals']>[number];
    const own = (t: ReturnType<typeof table>) => t.session.change('its owner', [{ ...t.areas()[0]!, belongs: [KEEPER.id], minds: 'own' }]), has = (t: ReturnType<typeof table>) => t.show().has('private.unseen'), SHOP = { tileX: 13, tileY: 14 };
    const both = (portals: typeof way) => { const t = table(house({ portals })); t.hand.create(); t.hand.press(STORE); own(t); expect(has(t), 'one room of two').toBe(false); t.press('private.whole'); t.hand.press(SHOP); return t; };
    expect(has(both(way)), 'nobody comes in there by a door').toBe(false); const t = both([...way, into]), area = () => t.areas()[0]!; expect(has(t)).toBe(true); expect(area(), 'off by default').not.toHaveProperty('withoutWitness');
    t.hand.panel.eyes = 'stranger'; expect(t.hand.panel.seen(area()).words).toContain('Nothing, until somebody sees you'); t.press('private.unseen'); expect(area()).toMatchObject({ withoutWitness: true, places: [{ space: 'space:test_shop' }] }); expect(t.hand.panel.seen(area()).words).toContain('even if nobody sees you'); expect(t.session.error).toBeNull();
    t.press('private.unseen'); expect(area(), 'off leaves nothing in the row').not.toHaveProperty('withoutWitness'); t.press('private.unseen');
    t.press('private.belongs'); t.press(`private.person.${KEEPER.id}`); expect([area().belongs, 'withoutWitness' in area()], 'nobody is left to know it').toEqual([[], false]); t.session.undo(); t.press('private.back'); expect(area().withoutWitness).toBe(true);
    t.press('private.whole'); t.hand.press(STORE); expect(area().places, 'the other room of the house stays private').toEqual([{ space: 'space:test_shop', room: 'shop' }]); expect(area()).not.toHaveProperty('withoutWitness');
  });
  it('takes the painted tiles away with the area', () => { const t = table(); t.hand.create(); t.press('private.part'); t.stroke([11, 13]); t.press('private.away'); expect(t.areas()).toHaveLength(1); t.press('private.away'); expect([t.areas().length, t.painted().length]).toEqual([0, 0]); });
  it('says whether everybody can get out: not from a store that is shut off, and not without a door', () => {
    const ask = (space: SpaceContentDefinition) => { const t = table(space); t.hand.create(); t.hand.press(STORE); t.press('private.way'); return t; };
    const good = ask(house()); expect(good.screen.news).toMatchObject({ state: 'ready', title: 'Everybody can get out' }); expect(good.hand.caught).toEqual([]);
    const shut = ask(house({ open: false })); expect(shut.screen.news).toMatchObject({ title: 'Somebody could be caught' }); expect(shut.hand.caught.length).toBeGreaterThan(100); expect(shut.hand.caught.every(({ tileX }) => tileX >= 72)).toBe(true);
    const none = ask(house({ portals: [] })); expect(none.screen.news?.title).toBe('No door leads out of here'); expect(none.hand.host().needsOut).toBe(true); expect(good.hand.host().needsOut).toBe(false);
  });
  it('points at the place where people end up on the map, comes back, and goes back to the door', () => {
    const t = table(), pointFor = vi.fn(), show = vi.fn(), job = vi.fn(); t.app.map = { job, privacy: { pointFor, show } }; t.hand.create(); t.press('private.out'); expect(pointFor, 'it needs a room first').not.toHaveBeenCalled(); t.hand.press(STORE); const { id } = t.areas()[0]!;
    t.press('private.out'); expect(t.go).toHaveBeenLastCalledWith('map'); expect(pointFor).toHaveBeenCalledWith(id, expect.any(Function)); (pointFor.mock.calls[0]![1] as () => void)(); expect(t.go).toHaveBeenLastCalledWith('rooms'); expect([t.screen.job, t.hand.chosen]).toEqual(['private', id]);
    expect(t.show().has('private.out.away')).toBe(false); t.session.change('out', [{ ...t.areas()[0]!, out: { tileX: 5, tileY: 6 } }]); t.press('private.out.away'); expect(t.areas()[0]).not.toHaveProperty('out');
  });
  it('lets the panel write what the game reads: hours, guild and rank, quest, invitation, debt, and whose place it is', () => {
    const t = table(), area = () => t.areas()[0]!; t.hand.create(); t.hand.press(STORE); expect(t.show().get('private.answer.strike')!.disabled, 'nobody is there who could').toBe(area().belongs.length === 0);
    t.press('private.belongs'); t.press(`private.person.${KEEPER.id}`); expect(area()).toMatchObject({ belongs: [KEEPER.id], minds: 'own' }); t.press('private.back'); t.press('private.answer.throw_out'); expect(area().answer).toBe('throw_out');
    t.press('private.allow'); t.press('private.open.add'); expect(area().open).toEqual([{ from: 7, to: 21 }]); t.press('private.open.0.to.more'); expect(area().open).toEqual([{ from: 7, to: 22 }]);
    t.press('private.allow.add.guild'); t.press(`private.pick.${GUILD.id}`); expect(area().allow).toEqual([{ guild: { id: GUILD.id, membership: 'member' } }]); t.press('private.allow.0'); expect(area().allow).toEqual([{ guild: { id: GUILD.id, membership: 'member', rankAtLeast: GUILD.ranks[0]!.id } }]);
    t.press('private.back'); t.press('private.block'); t.press('private.block.add.quest'); t.hand.panel.open('block'); t.press('private.block.add.debt'); expect(area().block).toEqual([{ owesTown: true }]); t.press('private.block.0.away'); expect(area().block).toEqual([]);
    expect(t.hand.host().memories(), 'no quest invites anybody yet').toEqual([]); t.session.change('a quest that invites', [{ ...QUEST, stages: QUEST.stages!.map((stage, at) => at > 0 ? stage : { ...stage, moments: [{ id: 'invited', event: 'water_crop', subjectKind: 'crop', effects: [{ kind: 'remember', key: 'store_invitation', value: true }] }] }) } as never]); expect(t.session.error).toBeNull(); const memory = t.hand.host().memories()[0]!; expect(memory.name).toBe('Store invitation'); t.press('private.back'); t.press('private.allow'); t.press('private.allow.add.memory'); t.press(`private.pick.${memory.id}`); expect(area().allow[1]).toEqual({ memory: { key: memory.id, equals: true } }); expect(privateEntryWords(t.hand.host(), { questState: { quest: QUEST.id, state: 'active' } })).toContain(QUEST.title);
    t.press('private.allow.add.standing'); t.press('private.pick.castle'); expect(area().allow[2]).toEqual({ localStanding: { holder: 'castle', atLeast: 'Friend' } });
    t.press('private.allow.2'); expect(area().allow[2]).toEqual({ localStanding: { holder: 'castle', atLeast: 'One of ours' } });
    // Without an owner nobody is left to throw somebody out, and the guards mind it again.
    t.press('private.back'); t.press('private.belongs'); t.press(`private.person.${KEEPER.id}`); expect(area()).toMatchObject({ belongs: [], minds: 'guards', answer: 'guard' });
  });
  it('says of two people with one name where each of them is', () => { const t = table(), people = t.hand.host().people(); expect(people.every(({ words }) => (words ?? '') !== '')).toBe(true); });
  it('changes nothing without the right to', () => { const t = table(house(), 'read_only'); expect(t.show().get('private.new')!.disabled).toBe(true); t.hand.create(); t.hand.press(STORE); expect(t.areas()).toEqual([]); });
});
