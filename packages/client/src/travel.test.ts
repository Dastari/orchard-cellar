import { createCanvas, ImageData } from '@napi-rs/canvas';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U } from '@orchard/sim';
import { lodestoneArrival, lodestoneNetwork, tileAnchor } from '@orchard/sim/travel';
import type { MagicCast, TravelCast, TravelPassage, TravelPortal, TravelRecord } from '@orchard/world-bindings/types';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { lodestoneModel, portalModel, TravelClient, type TravelNetwork, type TravelView } from './travel.js';

vi.mock('./lodestone-window.js', () => ({ LodestoneWindowHost: class { isOpen = false; stone = ''; model: unknown; choose: ((to: string) => void) | undefined; constructor() { windows.push(this as never); }
  open(stone: string, model: unknown, choose: (to: string) => void): void { Object.assign(this, { isOpen: true, stone, model, choose }); } refresh(model: unknown): void { this.model = model; } close(): void { this.isOpen = false; } } }));
const windows: { isOpen: boolean; stone: string; model: ReturnType<typeof lodestoneModel>; choose: (to: string) => void }[] = [] as never;
beforeAll(() => { vi.stubGlobal('ImageData', ImageData); vi.stubGlobal('Image', class { complete = false; naturalWidth = 0; src = ''; }); vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) }); });
afterAll(() => vi.unstubAllGlobals());

const registry = bootstrapContentRegistry(), network = lodestoneNetwork(registry)!, middle = network.byId.get('middle')!, moss = network.byId.get('moss')!, ash = network.byId.get('ash')!;
const who = (name: string) => ({ toHexString: () => name, isEqual: (other: { toHexString(): string }) => other.toHexString() === name }) as unknown as TravelCast['owner'];
const record = (more: Partial<TravelRecord> = {}): TravelRecord => ({ stones: ['middle', 'moss'], journeyReady: 0n, fightReady: 0n, word: '', wordTick: 0n, marks: [], ...more }) as TravelRecord;
const content = { hasTag: (kind: string, tag: string) => kind === 'oak_barrel' ? tag === 'container.barrel' : kind === 'stone' && tag === 'material.stone', maxStackFor: () => 99 };
const view = (tick: number, carried: { itemKind: string; quantity: number }[] = [{ itemKind: 'arcane_essence', quantity: 2 }]): TravelView =>
  ({ registry, spaceId: network.spaceId, own: 'me', tick, carried: () => carried, content: () => content, itemName: kind => kind });

it('names every other stone, its price, and what is missing', () => {
  const model = lodestoneModel(network, middle, record(), view(10)), row = (id: string) => model.rows.find(one => one.id === id)!;
  expect(model.rows).toHaveLength(4); expect(row('moss')).toMatchObject({ known: true, shut: false, note: '1 Essence' }); expect(row('ash')).toMatchObject({ known: false, shut: true, note: 'Still asleep. Find it and wake it.' });
  const all = lodestoneModel(network, ash, record({ stones: network.stones.map(stone => stone.id) }), view(10)); expect(all.rows.find(one => one.id === 'falls')).toMatchObject({ shut: true, note: 'Needs 3 Essence' }); expect(all.rows.find(one => one.id === 'middle')!.shut).toBe(false);
});
it('says why no way is open', () => {
  const say = (carried: { itemKind: string; quantity: number }[], more: Partial<TravelRecord> = {}): string => { const model = lodestoneModel(network, middle, record(more), view(100, carried)); expect(model.warns).toBe(true); expect(model.rows.every(row => row.shut)).toBe(true); return model.notice; };
  expect(say([{ itemKind: 'oak_barrel', quantity: 1 }])).toBe('oak_barrel cannot come along. Leave it behind.'); expect(say([{ itemKind: 'stone', quantity: 240 }])).toBe('Too much to carry. Leave 42 stone behind.');
  expect(say([], { fightReady: 160n })).toBe('Not in a fight. Wait 3 seconds.'); expect(say([], { journeyReady: 1600n })).toBe('You have just travelled. Wait 1:15 minutes.');
});

const state = { record: record(), casts: [] as TravelCast[], spells: [] as MagicCast[], doors: [] as TravelPortal[], passages: [] as TravelPassage[] };
const called: string[] = [], told: string[] = [];
let land: () => void = () => undefined, client: TravelClient;
const server: TravelNetwork = { ownTravel: () => state.record, magicCasts: () => state.spells, travelPortals: () => state.doors, enterPortal: async id => { called.push(`enter ${id}`); }, travelCasts: () => state.casts, travelPassages: () => state.passages,
  tendMemoryStone: async (stone, container, index, wipe) => { called.push(`tend ${stone} ${container}:${index} ${wipe}`); }, touchLodestone: async (stone, to) => { called.push(`touch ${stone} ${to}`); }, leaveLodestone: async () => { called.push('leave'); }, travelLandReady: async cast => { called.push(`ready ${cast}`); },
  prefetchLand: (tileX, tileY) => { called.push(`land ${tileX},${tileY}`); return new Promise(done => { land = done; }); } };
beforeEach(() => {
  state.record = record(); state.casts = []; state.passages = []; state.spells = []; state.doors = []; called.length = told.length = 0;
  client = new TravelClient({ network: server, root: {} as HTMLElement, tell: message => told.push(message), fail: () => undefined, suspend: () => undefined, resume: () => undefined, figure: () => undefined });
});
const show = (tick: number): void => client.update(view(tick), { tick, viewerX: 0, viewerY: 0, centreX: 0, centreY: 0, calm: false, ambient: { r: 255, g: 255, b: 255 }, project: () => 0 });
const cast = (more: Partial<TravelCast> = {}): TravelCast => ({ id: 7n, owner: who('me'), spaceId: network.spaceId, kind: 'stone', stone: 'middle', to: 'moss', x: 100 * U, y: 100 * U, start: 20n, ends: 80n, ready: false, ...more }) as TravelCast;
const passage = (more: Partial<TravelPassage> = {}): TravelPassage => ({ id: 3n, owner: who('me'), spaceId: network.spaceId, kind: 'stone', coming: true, x: 500 * U, y: 500 * U, tick: 80n, ...more }) as TravelPassage;

it('offers at each stone what can be done there', () => {
  const near = tileAnchor(middle.tileX, middle.tileY + 2), offers = () => client.interactions(view(5), near);
  expect(client.interactions(view(5), tileAnchor(middle.tileX, middle.tileY + 9))).toEqual([]);
  state.record = record({ stones: [] }); expect(offers()[0]!.prompt).toBe('[E] Wake the Middle Stone'); offers()[0]!.activate!(); expect(called).toEqual(['touch middle ']);
  state.record = record(); offers()[0]!.activate!(); const window = windows.at(-1)!; expect(window).toMatchObject({ isOpen: true, stone: 'middle' }); expect(client.modal).toBe(true); window.choose('moss'); expect(called.at(-1)).toBe('touch middle moss'); expect(client.modal).toBe(false);
  state.casts = [cast()]; expect(offers()[0]!.prompt).toBe('[E] Let go of the stone'); offers()[0]!.activate!(); expect(called.at(-1)).toBe('leave');
});
it('tells the word of the server once, and none that is old', () => {
  state.record = record({ word: 'You moved.', wordTick: 4n }); show(5); show(6); expect(told).toEqual([]);
  state.record = record({ word: 'The Moss Stone is awake', wordTick: 9n }); show(10); show(11); expect(told).toEqual(['The Moss Stone is awake']);
});
it('shows the waking only of a stone that wakes now', () => {
  const lit = (id: string): number => [...client.stones(view(0))].find(stone => stone.id === id)!.light?.strengthPerMille ?? 0;
  show(5); expect(lit('moss')).toBe(620); expect(lit('ash')).toBe(0); state.record = record({ stones: ['middle', 'moss', 'ash'] }); show(6); expect(lit('ash')).toBe(0); show(17); expect(lit('ash')).toBeGreaterThan(200); expect(lit('ash')).toBeLessThan(500); show(40); expect(lit('ash')).toBe(620);
});
it('loads the far land before it says that it is ready, once', async () => {
  const place = lodestoneArrival(moss); state.casts = [cast()]; show(21); show(22); expect(called).toEqual([`land ${place.tileX},${place.tileY}`]); land(); await Promise.resolve(); await Promise.resolve(); expect(called.at(-1)).toBe('ready 7'); show(23); expect(called).toHaveLength(2);
});
it('takes the figure apart at the end of the cast and lets it come together at the far side', () => {
  state.casts = [cast({ ready: true })]; show(50); expect(client.passing('me')).toBe(false); show(70); expect(client.passing('me')).toBe(true); show(79); expect(client.passing('me')).toBe(true);
  state.casts = []; state.passages = [passage({ id: 2n, coming: false, x: 100 * U, y: 100 * U }), passage()]; show(80.5); expect(client.passing('me')).toBe(true); expect(client.veil(performance.now())).toBeGreaterThan(.5); show(97); expect(client.passing('me')).toBe(false);
});
it('gives the figure back when the journey breaks off', () => { state.casts = [cast({ ready: true })]; show(50); show(72); expect(client.passing('me')).toBe(true); state.casts = []; show(73); expect(client.passing('me')).toBe(false); });

const gathering = (more: Partial<MagicCast> = {}): MagicCast => ({ id: 11n, owner: who('me'), spaceId: network.spaceId, spell: 'portal', subject: 'moss', x: 300 * U, y: 300 * U, aimX: 332 * U, aimY: 300 * U, start: 100n, release: 0n, impact: 0n, expires: 0n, ...more }) as MagicCast;
const door = (more: Partial<TravelPortal> = {}): TravelPortal => ({ id: 5n, door: 5n, owner: who('me'), entrance: true, spaceId: network.spaceId, x: 332 * U, y: 300 * U, otherSpace: network.spaceId, otherX: 480 * 256, otherY: 517 * 256, stone: 'moss', opened: 160n, closes: 760n, guests: 8, ...more }) as TravelPortal;
const shown = () => [...client.stage.shown()];
it('lets the caster choose where a door leads, and says what is missing', () => {
  const rich = [{ itemKind: 'arcane_essence', quantity: 8 }], three = record({ stones: ['middle', 'moss', 'ash'] }), of = (own: TravelRecord, carried = rich) => portalModel(network, own, view(5, carried));
  expect(of(three)).toMatchObject({ title: 'Portal', warns: false }); expect(of(three).rows).toHaveLength(5); expect(of(three).rows.filter(row => !row.shut).map(row => row.id)).toEqual(['middle', 'moss', 'ash']);
  expect(of(record())).toMatchObject({ warns: true, notice: 'Wake 3 lodestones first. You have woken 2.' }); expect(of(three, [{ itemKind: 'arcane_essence', quantity: 7 }])).toMatchObject({ warns: true, notice: 'A door needs 8 Essence.' }); expect(of(three, []).rows.every(row => row.shut)).toBe(true);
  state.record = three; const chosen: string[] = []; client.choose('portal', view(5, rich), stone => chosen.push(stone)); const window = windows.at(-1)!; expect(window.isOpen).toBe(true); show(6); expect(window.isOpen).toBe(true);
  window.choose('ash'); expect(chosen).toEqual(['ash']); expect(client.modal).toBe(false); expect(called.filter(call => call.startsWith('touch'))).toEqual([]);
});
it('tears the door during the cast and keeps the same one when the server has it', () => {
  state.spells = [gathering()]; show(130); expect(shown()).toHaveLength(1); const art = shown()[0]!; expect(art).toMatchObject({ begun: 100, opened: 160 });
  state.spells = []; state.doors = [door()]; show(161); expect(shown()).toEqual([art]); expect(art).toMatchObject({ opened: 160, closes: 760 });
  state.doors = []; show(200); show(320); expect(shown()).toEqual([]);
});
it('shuts nothing in the face of others when a cast breaks off', () => { state.spells = [gathering()]; show(130); state.spells = []; show(131); show(200); expect(shown()).toEqual([]); });
it('offers the step through a door that is open, by name, and sends for the land behind it', () => {
  state.doors = [door()]; const at = { x: 332 * U, y: 316 * U }, offers = (tick: number, player = at) => client.interactions(view(tick), player);
  expect(offers(200)).toMatchObject([{ kind: 'travel_portal', prompt: '[E] Step through to the Moss Stone' }]); offers(200)[0]!.activate!(); expect(called).toEqual(['enter 5']);
  expect(offers(760)).toEqual([]); expect(offers(200, { x: at.x + 5 * 256, y: at.y })).toEqual([]);
  state.doors = [door({ entrance: false })]; expect(offers(200)).toEqual([]); state.doors = [door({ guests: 0 })]; expect(offers(200)).toEqual([]);
  state.doors = [door()]; client.update(view(200), { tick: 200, viewerX: 332, viewerY: 320, centreX: 0, centreY: 0, calm: false, ambient: { r: 255, g: 255, b: 255 }, project: () => 0 }); expect(called).toContain('land 480,517');
});
const placed = { number: 41, spaceId: network.spaceId, tileX: ash.tileX, tileY: ash.tileY + 2, look: 'ash', journeys: 4 } as TravelRecord['marks'][number];
const stoneInBag = [{ itemKind: 'memory_stone_ash', quantity: 1, container: 'backpack', index: 3, durability: 41 }, { itemKind: 'arcane_essence', quantity: 9 }];
it('asks which stone a Recall follows and sends its number, and tells why there is none', () => {
  state.record = record({ marks: [placed] }); const chosen: string[] = []; client.choose('recall', view(5, stoneInBag), stone => chosen.push(stone)); const window = windows.at(-1)!; expect(window.model).toMatchObject({ title: 'Recall', warns: false }); window.choose('41'); expect(chosen).toEqual(['41']);
  client.choose('mark', view(5, stoneInBag), stone => chosen.push(stone)); windows.at(-1)!.choose('backpack:3'); expect(chosen).toEqual(['41', 'backpack:3']);
  state.record = record({ marks: [placed], fightReady: 160n }); client.choose('recall', view(100, stoneInBag), () => undefined); expect(windows.at(-1)!.model).toMatchObject({ warns: true, notice: 'Not in a fight. Wait 3 seconds.' });
});
it('sends for the land of its own Recall while it is cast, once', () => {
  state.record = record({ marks: [placed] }); state.spells = [gathering({ spell: 'recall', subject: '41:ash' })]; show(130); show(131); expect(called.filter(call => call.startsWith('land'))).toEqual([`land ${placed.tileX},${placed.tileY}`]);
});
