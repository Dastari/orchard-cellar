import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, bootstrapContentRows } from './content/bootstrap-registry.js';
import { areaLine, parsePrivateAreaDefinition, privateAreaIssues, type PrivateAreaDefinition } from './content/private-area-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { workHours } from './living/harbour.js';
import { deckLayer } from './deck.js';
import type { MapDeck } from './map-decks.js';
import { FIXED_UNITS_PER_PIXEL } from './state.js';
import { besideThread, areaEdges, areaIsOpen, areaNotice, areaOpensTo, answerTo, closedAreasAt, closedDoor, hasPrivateAreas, landAreaEdges, mayBeThere, privateAreasAt, roomAreaEdges, stepTrespass, tilesWithoutWayOut, welcomeTo, type Trespass, type TrespassNow, type TrespassRule, type Welcome } from './private-areas.js';
import { roomPlanForSpace } from './room-plan-space.js';
import { TILE_SIZE_FIXED } from './state.js';
import { townLawOf } from './town-law.js';

const registry = bootstrapContentRegistry(), STORE = registry.spaces.get('space:willow_general_store')!.spaceId, INN = registry.spaces.get('space:willow_inn')!.spaceId;
const STRANGER: Welcome = { everywhere: false, areas: new Set() }, at = (spaceId: number, tileX: number, tileY: number, deck = false) => ({ spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED, deck });
const names = (areas: readonly PrivateAreaDefinition[]) => areas.map(({ id }) => id.slice('private_area:'.length)), all = [...registry.privateAreas.values()];
const written = (more: object = {}) => ({ id: 'private_area:wall', kind: 'private_area', schemaVersion: 1, name: 'the wall', places: [{ region: 'castle-wall' }], open: [], belongs: [], minds: 'guards', out: { tileX: 1, tileY: 2 }, ...more });
const withAreas = (...areas: readonly object[]): ContentRegistry => ({ ...registry, privateAreas: new Map(areas.map(area => { const parsed = parsePrivateAreaDefinition(area); return [parsed.id, parsed]; })) });

describe('where one may be', () => {
  it('is everywhere in a shop by day but behind the counter doors, and nowhere at night', () => {
    expect(names(closedAreasAt(registry, [], at(STORE, 16, 22), 12, STRANGER))).toEqual([]);
    expect(names(closedAreasAt(registry, [], at(STORE, 20, 13), 12, STRANGER))).toEqual(['harbour_provisions_rooms']);
    expect(names(closedAreasAt(registry, [], at(STORE, 16, 22), 2, STRANGER))).toEqual(['harbour_provisions']);
    // The general store serves until one.
    expect(names(closedAreasAt(registry, [], at(STORE, 16, 22), 0, STRANGER))).toEqual([]);
  });
  it('is always the taproom of the inn, and never the room of its keeper', () => {
    for (let hour = 0; hour < 24; hour += 1) { expect(closedAreasAt(registry, [], at(INN, 16, 22), hour, STRANGER)).toEqual([]); expect(names(closedAreasAt(registry, [], at(INN, 7, 13), hour, STRANGER))).toEqual(['willow_lantern_mara']); }
  });
  it('is the shop, the schoolroom and the living room of the families by day, and never where they sleep', () => {
    const closed = (space: string, tileX: number, tileY: number, hour: number, welcome = STRANGER) => names(closedAreasAt(registry, [], at(registry.spaces.get(`space:${space}`)!.spaceId, tileX, tileY), hour, welcome));
    for (const [space, x, y, open, shut] of [['willow_bakery', 18, 23, 12, 21], ['willow_school', 18, 14, 12, 16], ['willow_river_cottage', 16, 24, 12, 21], ['willow_river_hut', 16, 24, 12, 21], ['willow_square_house', 17, 23, 12, 17], ['willow_square_house', 30, 23, 9, 8], ['willow_river_house', 17, 23, 8, 18], ['willow_river_house', 5, 23, 17, 7], ['willow_rope_walk', 14, 23, 7, 17], ['willow_rope_walk', 30, 23, 16, 6]] as const) {
      expect(closed(space, x, y, open), space).toEqual([]); expect(closed(space, x, y, shut), space).toHaveLength(1);
    }
    for (const [space, x, y, id] of [['willow_bakery', 6, 14, 'willow_bakery_rooms'], ['willow_bakery', 30, 14, 'willow_bakery_rooms'], ['willow_bakery', 6, 22, 'willow_bakery_rooms'], ['willow_bakery', 30, 22, 'willow_bakery_rooms'], ['willow_school', 5, 16, 'willow_school_rooms'], ['willow_school', 32, 15, 'willow_school_rooms'],
      ['willow_river_cottage', 6, 13, 'reedbank_cottage_rooms'], ['willow_river_cottage', 22, 13, 'reedbank_cottage_rooms'], ['willow_river_hut', 12, 13, 'fishermans_hut_rooms'], ['willow_river_hut', 21, 13, 'fishermans_hut_rooms'], ['willow_river_hut', 5, 23, 'fishermans_hut_rooms'],
      ['willow_square_house', 12, 13, 'willow_square_house_rooms'], ['willow_square_house', 22, 13, 'willow_square_house_rooms'], ['willow_river_house', 12, 13, 'willow_river_house_rooms'], ['willow_river_house', 22, 13, 'willow_river_house_rooms'], ['willow_rope_walk', 12, 13, 'willow_rope_walk_rooms'], ['willow_rope_walk', 20, 13, 'willow_rope_walk_rooms']] as const) expect(closed(space, x, y, 12), `${space} ${x},${y}`).toEqual([id]);
  });
  it('is the bakehouse by day, for whoever has baked ten loaves', () => {
    const bakes = (loaves: bigint, hour: number) => { const facts = () => ({ statistic: (kind: string, subject: string) => kind === 'items_crafted' && subject === 'bread' ? loaves : 0n, itemCount: () => 0, minuteOfDay: hour * 60 }) as never;
      return names(closedAreasAt(registry, [], at(registry.spaces.get('space:willow_bakery')!.spaceId, 18, 14), hour, welcomeTo(registry, { everywhere: false, business: new Set(), facts }))); };
    expect(bakes(9n, 12)).toEqual(['willow_bakery_bakehouse']); expect(bakes(10n, 12)).toEqual([]); expect(bakes(10n, 19)).toEqual(['willow_bakery_bakehouse']); expect(bakes(10n, 23)).toEqual(['willow_bakery', 'willow_bakery_bakehouse']);
    // What has to be counted is what the oven counts.
    expect(registry.recipes.get('recipe:bread')).toMatchObject({ output: { item: 'item:bread' } });
  });
  it('is open to one player and closed to another, as the two lists say, and the block list wins', () => {
    const member = { guild: { id: 'guild:masons', rankAtLeast: 'journeyman' } }, gone = { guild: { id: 'guild:masons', membership: 'expelled' } };
    const hall = withAreas(written({ belongs: ['npc:willow_smith'], allow: [member, { questState: { quest: 'quest:a', state: 'active' } }], block: [gone, { owesTown: true }] }));
    const guest = (more: object, facts: object = {}) => ({ everywhere: false, business: new Set<bigint>(), facts: () => ({ statistic: () => 0n, itemCount: () => 0, ...facts }) as never, ...more });
    const may = (more: object, facts?: object) => { const area = [...hall.privateAreas.values()][0]!; return mayBeThere(area, 12, welcomeTo(hall, guest(more, facts))); };
    const rank = (membership: string, ranks: boolean) => ({ guildMembership: () => membership, guildRankAtLeast: () => ranks });
    expect(may({})).toBe(false); expect(may({}, rank('member', false))).toBe(false); expect(may({}, rank('member', true))).toBe(true); expect(may({}, { questState: () => 'active' })).toBe(true);
    expect(may({ owesTown: true }, rank('member', true))).toBe(false); expect(may({}, { ...rank('expelled', false), questState: () => 'active' })).toBe(false);
    const smith = BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId!); expect(may({ business: new Set([smith]) })).toBe(true); expect(may({ business: new Set([smith]), owesTown: true }), 'a quest sends them').toBe(true);
    expect(may({ owesTown: true, everywhere: true }), 'in a scene').toBe(true); expect(may({ newcomer: true })).toBe(true);
  });
  it('may be open all day to everybody but the blocked', () => {
    const inn = withAreas(written({ open: [{ from: 0, to: 24 }], block: [{ owesTown: true }] })), area = [...inn.privateAreas.values()][0]!;
    for (const hour of [0, 12, 23]) { expect(mayBeThere(area, hour, STRANGER)).toBe(true); expect(mayBeThere(area, hour, { ...STRANGER, blocked: new Set([area.id]) })).toBe(false); }
    expect(() => parsePrivateAreaDefinition(written({ open: [{ from: 0, to: 24 }] }))).toThrow(/block/u);
  });
  it('is behind a red line for a stranger, and behind a yellow one for whoever is new or sent there', () => {
    const den = withAreas(written({ answer: 'strike', belongs: ['npc:willow_smith'] })), area = [...den.privateAreas.values()][0]!, smith = BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId!);
    const who = (more: object) => welcomeTo(den, { everywhere: false, business: new Set(), facts: () => ({}) as never, ...more });
    expect(answerTo(area, who({}))).toBe('strike'); expect(mayBeThere(area, 12, who({}))).toBe(false);
    expect(answerTo(area, who({ newcomer: true }))).toBe('throw_out'); expect(mayBeThere(area, 12, who({ newcomer: true })), 'only a yellow line is open to somebody new').toBe(false);
    expect(answerTo(area, who({ business: new Set([smith]) }))).toBe('throw_out');
    expect(areaLine('strike')).toBe('red'); expect(areaLine('throw_out')).toBe('yellow'); expect(areaLine('guard')).toBe('yellow');
  });
  it('knows of somebody without a witness only where one comes in through a door', () => {
    const mark = (places: readonly object[]) => () => parsePrivateAreaDefinition(written({ places, belongs: ['npc:willow_smith'], withoutWitness: true }));
    expect(mark([{ space: 'space:willow_smith' }])().withoutWitness).toBe(true);
    for (const place of [{ region: 'yard' }, { land: [[5, 3, 4]] }, { space: 'space:willow_smith', room: 'smith' }, { space: 'space:willow_smith', area: 'corner' }]) expect(mark([place]), JSON.stringify(place)).toThrow(/door/u);
    expect(() => parsePrivateAreaDefinition(written({ places: [{ space: 'space:willow_smith' }], withoutWitness: true }))).toThrow(/know/u);
    const cell = { id: 'space:cell', kind: 'space', portals: [{ fromSpace: 'space:cell', toSpace: 'space:island' }] }, issues = (space: object) => privateAreaIssues([space as never, mark([{ space: 'space:cell' }])()]).map(({ path }) => path);
    expect(issues(cell)).toContain('withoutWitness'); expect(issues({ ...cell, portals: [...cell.portals, { fromSpace: 'space:island', toSpace: 'space:cell' }] })).not.toContain('withoutWitness');
    expect(all.filter(({ withoutWitness, answer }) => withoutWitness === true || answer === 'strike'), 'the owner chooses each of them').toEqual([]);
  });
  it('needs a real step over the line', () => {
    const line = 180 / 16, near = (pixels: number) => ({ spaceId: STORE, x: 20 * TILE_SIZE_FIXED, y: Math.round((line + pixels / 16) * TILE_SIZE_FIXED) });
    expect(privateAreasAt(registry, [], near(2)).length).toBe(1); expect(privateAreasAt(registry, [], near(6)).length).toBe(2);
  });
  it('knows a painted area of the land, and what is up from what is down', () => {
    const wall = withAreas(written()), up = [{ id: 'castle-wall', kind: 'private', name: 'the wall', rows: [[5, 3, 6]], deck: true }] as never;
    expect(hasPrivateAreas(wall, 0)).toBe(true); expect(hasPrivateAreas(withAreas(), 0)).toBe(false);
    expect(privateAreasAt(wall, up, at(0, 4, 5, true)).length).toBe(1); expect(privateAreasAt(wall, up, at(0, 4, 5))).toEqual([]); expect(privateAreasAt(wall, up, at(0, 8, 5, true))).toEqual([]);
  });
  it('may have its tiles in the row itself, so that the place and its rule go live as one', () => {
    const yard = withAreas(written({ places: [{ land: [[5, 3, 4, 7, 8], [6, 3, 8]] }, { land: [[5, 5, 6]], deck: true }] })), there = (x: number, y: number, deck = false) => privateAreasAt(yard, [], at(0, x, y, deck)).length;
    expect(hasPrivateAreas(yard, 0)).toBe(true); expect([there(3, 5), there(5, 5), there(7, 5), there(5, 6), there(9, 6)]).toEqual([1, 0, 1, 1, 0]); expect([there(5, 5, true), there(3, 5, true)]).toEqual([1, 0]);
    expect(privateAreasAt(yard, [], at(STORE, 3, 5)).map(({ id }) => id)).not.toContain('private_area:wall');
    for (const place of [{ land: [] }, { land: [[5, 4, 3]] }, { land: [[5, 3, 4]], deck: false }, { deck: true }, { land: [[5, 3, 4]], region: 'yard' }]) expect(() => parsePrivateAreaDefinition(written({ places: [place] })), JSON.stringify(place)).toThrow();
    expect(privateAreaIssues([parsePrivateAreaDefinition(written({ places: [{ land: [[5, 3, 4]] }], out: undefined }))]).map(({ path }) => path)).toEqual(['out']);
  });
  it('closes past midnight with one entry', () => { const { open } = parsePrivateAreaDefinition(written({ open: [{ from: 7, to: 1 }] })); expect([0, 1, 6, 7, 23].map(hour => areaIsOpen({ open }, hour))).toEqual([true, false, false, true, true]); });
  it('is open whenever its people work, so that nobody stands at a closed counter', () => {
    for (const area of all) if (area.open.length > 0) for (const npc of area.belongs) { const { from, to } = workHours(registry, registry.npcs.get(npc)!); for (let hour = Math.ceil(from); hour < to; hour += 1) expect(areaIsOpen(area, hour), `${area.id} at ${hour}`).toBe(true); }
  });
  it('is said in the same words everywhere', () => {
    const said = (open: PrivateAreaDefinition['open'], minds: PrivateAreaDefinition['minds'], hour: number, blocked = new Set<string>()) => areaNotice({ minds }, areaOpensTo({ id: 'private_area:a', open }, hour, { blocked }));
    expect(said([{ from: 7, to: 21 }], 'own', 23)).toBe('Closed, opens at 7'); expect(said([], 'own', 12)).toBe('Private'); expect(said([], 'guards', 12)).toBe('Guards only');
    expect(said([{ from: 7, to: 21 }], 'own', 23, new Set(['private_area:a']))).toBe('Private');
  });
  it('shows a closed door from outside only to whom it is closed', () => {
    expect(closedDoor(registry, STORE, 2, STRANGER)?.id).toBe('private_area:harbour_provisions'); expect(closedDoor(registry, STORE, 12, STRANGER)).toBeNull(); expect(closedDoor(registry, STORE, 23, STRANGER)).toBeNull(); expect(closedDoor(registry, INN, 23, STRANGER)).toBeNull();
    expect(closedDoor(registry, STORE, 2, { everywhere: true, areas: new Set() })).toBeNull(); expect(closedDoor(registry, STORE, 2, { everywhere: false, areas: new Set(['private_area:harbour_provisions']) })).toBeNull();
  });
  it('is opened by somebody who waits there, or by what the area itself asks for', () => {
    const tavi = BigInt(registry.npcs.get('npc:willow_storekeeper')!.runtimeId), facts = () => ({ statistic: () => 0n, itemCount: () => 0, questState: () => 'active' }) as never;
    // Some places of the game open for a quest of their own, so nobody here has one of those.
    const idle = () => ({ statistic: () => 0n, itemCount: () => 0, questState: () => 'available' }) as never;
    expect([...welcomeTo(registry, { everywhere: false, business: new Set([tavi]), facts: idle }).areas]).toEqual(['private_area:harbour_provisions', 'private_area:harbour_provisions_rooms']);
    // A keeper who was called out of bed opens the shop, and not their bedroom.
    expect([...welcomeTo(registry, { everywhere: false, business: new Set(), letIn: new Set(['private_area:harbour_provisions']), facts: idle }).areas]).toEqual(['private_area:harbour_provisions']);
    const asks = withAreas(written({ allow: [{ questState: { quest: 'quest:any_errand', state: 'active' } }] }));
    expect(welcomeTo(asks, { everywhere: false, business: new Set(), facts }).areas.size).toBe(1);
  });
});

describe('nobody is ever caught', () => {
  it('names a way out for every area of the game', () => { expect(privateAreaIssues(bootstrapContentRows().map(({ json }) => typeof json === 'string' ? JSON.parse(json) as never : json as never))).toEqual([]); });
  it('refuses an area without one', () => {
    const issues = (more: object, law: readonly { id: string; kind: string }[] = []) => privateAreaIssues([{ id: 'space:cell', kind: 'space' }, ...law, parsePrivateAreaDefinition(written(more))]).map(({ path }) => path);
    const stranger = { allow: [{ localStanding: { holder: 'missing', atLeast: 'Known' } }] };
    expect(issues(stranger, [{ id: 'town_law:here', kind: 'town_law' }])).toEqual(['allow[0].localStanding.holder']);
    // A law that cannot be read is one fault, and not one more for every area that asks it.
    expect(issues(stranger)).toEqual([]);
    expect(issues({ out: undefined })).toEqual(['out']); expect(issues({ places: [{ space: 'space:cell' }], out: undefined })).toEqual(['out']);
    expect(issues({ places: [{ space: 'space:cell' }], out: { space: 'space:cell', tileX: 1, tileY: 1 } })).toEqual(['out.space']); expect(issues({ places: [{ space: 'space:cell' }] })).toEqual([]);
  });
  it('finds the tiles from which no step leads out', () => {
    // A row of six: outside, four inside, outside. One can climb down from 3 to 4, and not back; 5 is out of reach from 4.
    const map = { width: 6, height: 1 }, inside = (tile: number) => tile >= 1 && tile <= 4, step = (from: number, to: number) => !(from === 4 && (to === 3 || to === 5));
    expect(tilesWithoutWayOut(map, step, inside, () => true, () => false)).toEqual([4]); expect(tilesWithoutWayOut(map, step, inside, () => true, tile => tile === 4)).toEqual([]); expect(tilesWithoutWayOut(map, () => true, inside, () => true, () => false)).toEqual([]);
  });
  it('does not take the hole of a ring for a way out of it, but walks through it', () => {
    // A ring of 5 x 5 round one free tile, in a field of 7 x 7. Its outer edge is a wall all round, but for one gate.
    const map = { width: 7, height: 7 }, far = (tile: number) => Math.max(Math.abs(tile % 7 - 3), Math.abs(Math.floor(tile / 7) - 3)), inside = (tile: number) => far(tile) === 1 || far(tile) === 2;
    const walled = (gate: number | null) => (from: number, to: number) => (far(from) < 3) === (far(to) < 3) || from === gate || to === gate;
    expect(tilesWithoutWayOut(map, walled(null), inside, () => true, () => false)).toHaveLength(24); expect(tilesWithoutWayOut(map, walled(8), inside, () => true, () => false)).toEqual([]);
    // The ring itself is cut in two by walls, and the way from its one half to the gate leads through the hole.
    const cut = (tile: number) => ![22, 23, 25, 26].includes(tile); expect(tilesWithoutWayOut(map, walled(8), inside, cut, () => false)).toEqual([]); expect(tilesWithoutWayOut(map, walled(8), inside, tile => cut(tile) && tile !== 24, () => false)).toHaveLength(10);
  });
  it('knows two levels, and the way from one to the other', () => {
    // A row of five on the ground, and five on a deck over it. Up there one comes down only at tile 1, to tile 0 on the ground.
    const map = { width: 5, height: 1, levels: 2 as const }, up = (tile: number) => tile >= 5, step = (open: boolean) => (from: number, to: number) => up(from) === up(to) || (open && from === 6 && to === 0);
    const inside = (tile: number) => up(tile), stands = (tile: number) => tile < 5 || (tile > 5 && tile < 9);
    expect(tilesWithoutWayOut(map, step(true), inside, stands, () => false)).toEqual([]); expect(tilesWithoutWayOut(map, step(false), inside, stands, () => false)).toEqual([6, 7, 8]);
    expect(tilesWithoutWayOut(map, step(false), tile => !up(tile) && tile > 1, stands, () => false)).toEqual([]);
  });
});

describe('what happens there', () => {
  const rule: TrespassRule = { askSeconds: [20, 10], closingSeconds: 60, forgetMinutes: 10 }, now = (tick: number, more: Partial<TrespassNow> = {}): TrespassNow => ({ tick: BigInt(tick), rate: 20, area: 'private_area:a', spared: false, seen: false, answer: 'guard', sought: false, ...more });
  const asked = (more: Partial<Trespass> = {}): Trespass => ({ area: 'private_area:a', stage: 'asked', sinceTick: 0n, dueTick: 400n, asked: 1, ...more });
  it('says nothing twice while there is time to go', () => { expect(stepTrespass(rule, asked(), now(399, { seen: true }))).toEqual({ row: asked() }); expect(stepTrespass(rule, asked(), now(400, { seen: true }))).toMatchObject({ row: { asked: 2, dueTick: 600n }, says: 'leave' }); });
  it('gives the last seconds of a word whether or not somebody looks at the very moment they are over', () => {
    expect(stepTrespass(rule, asked(), now(459))).toEqual({ row: asked() });
    const unseen = stepTrespass(rule, asked(), now(460)).row!; expect(unseen.stage).toBe('unseen');
    expect(stepTrespass(rule, unseen, now(461, { seen: true }))).toMatchObject({ row: { stage: 'asked', asked: 2 }, says: 'leave' });
  });
  it('counts one time and not two for somebody who goes from one closed area into the next', () => expect(stepTrespass(rule, asked(), now(100, { area: 'private_area:b', seen: true })).row).toMatchObject({ area: 'private_area:b', asked: 1, stage: 'asked' }));
  it('ends in the answer of the place: a guard, its own people, or an attack without a word before it', () => {
    const last = asked({ asked: 2, dueTick: 100n, stage: 'unseen' }), says = (answer: TrespassNow['answer'], before: Trespass | null = last) => { const { row, says } = stepTrespass(rule, before, now(500, { seen: true, answer })); return [row?.stage, says]; };
    expect(says('guard')).toEqual(['called', 'intruder']); expect(says('throw_out')).toEqual(['thrown', 'throwOut']); expect(says('strike')).toEqual(['struck', 'strike']);
    expect(says('throw_out', null)).toEqual(['asked', 'leave']); expect(says('strike', null)).toEqual(['struck', 'strike']);
    expect(stepTrespass(rule, null, now(500, { answer: 'strike' })).row?.stage, 'nobody has seen them').toBe('unseen'); expect(stepTrespass(rule, null, now(500, { answer: 'strike', spared: true, seen: true })).row?.stage).toBe('closing');
    for (const stage of ['thrown', 'struck'] as const) { expect(stepTrespass(rule, { ...last, stage }, now(600, { sought: true, seen: true })).row?.stage).toBe(stage); expect(stepTrespass(rule, { ...last, stage }, now(600)).row?.stage).toBe('unseen'); }
  });
  it('starts again after it was forgotten', () => { const left = asked({ stage: 'left', dueTick: 500n, asked: 2 }); expect(stepTrespass(rule, left, now(499, { seen: true })).says).toBe('intruder'); expect(stepTrespass(rule, left, now(500, { seen: true }))).toMatchObject({ says: 'leave', row: { asked: 1 } }); });
  it('is what the law of the town says', () => expect(townLawOf(registry)!.trespass).toMatchObject({ askSeconds: [20, 10], closingSeconds: 60, forgetMinutes: 10 }));
});

describe('the line on the floor', () => {
  it('runs between floor inside and floor outside, and nowhere along a wall', () => expect(areaEdges(32, 32, 16, () => true, x => x < 16 || undefined)).toEqual([{ left: 16, top: 0, right: 16, bottom: 32, area: true }]));
  /** The tiles of a drawing: a letter is an area, a dot is free floor, a space is a wall. */
  const drawn = (rows: readonly string[]) => { const on = (x: number, y: number) => rows[Math.floor(y)]?.[Math.floor(x)] ?? ' '; return areaEdges(rows[0]!.length, rows.length, 1, (x, y) => on(x, y) !== ' ', (x, y) => on(x, y) === '.' ? undefined : on(x, y)); };
  const lengthOf = (edges: readonly { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }[]) => edges.reduce((sum, { left, top, right, bottom }) => sum + right - left + bottom - top, 0);
  it('goes round any shape: bends, a hole, pieces apart, one tile wide', () => {
    expect(lengthOf(drawn(['.....', '.a...', '.a...', '.aa..', '.....']))).toBe(10); expect(drawn(['.....', '.a...', '.a...', '.aa..', '.....'])).toHaveLength(6);
    expect(lengthOf(drawn(['.....', '.a.a.', '.a.a.', '.aaa.', '.....']))).toBe(16);
    // Twelve round a ring of 3 x 3, and four round its hole.
    const ring = drawn(['.....', '.aaa.', '.a.a.', '.aaa.', '.....']); expect(lengthOf(ring)).toBe(16); expect(ring).toHaveLength(8); expect(ring).toContainEqual({ left: 2, top: 2, right: 3, bottom: 2, area: 'a' });
    expect(lengthOf(drawn(['.......', '.a..aa.', '.......']))).toBe(10); expect(drawn(['...', 'aaa', '...'])).toHaveLength(2); expect(drawn(['   ', 'aaa', '   '])).toEqual([]);
  });
  it('is another line for another owner, and none between two of them', () => expect(drawn(['.....', '.aab.', '     '])).toEqual([{ left: 1, top: 1, right: 3, bottom: 1, area: 'a' }, { left: 3, top: 1, right: 4, bottom: 1, area: 'b' }, { left: 1, top: 1, right: 1, bottom: 2, area: 'a' }, { left: 4, top: 1, right: 4, bottom: 2, area: 'b' }]));
  it('belongs to a level: in a room the deck has its own, and below it there is no word of it', () => {
    const shop = registry.spaces.get('space:willow_smith')!, rows = [[22, 14, 16], [23, 14, 14, 16, 16], [24, 14, 16]], roomPlan = { ...shop.roomPlan!, areas: [{ id: 'high', rows, deck: true as const }] };
    const high = { ...registry, spaces: new Map([[shop.id, { ...shop, roomPlan }]]), privateAreas: new Map([[`private_area:high`, parsePrivateAreaDefinition(written({ id: 'private_area:high', places: [{ space: shop.id, area: 'high' }] }))]]) } as unknown as ContentRegistry;
    const lines = (up: boolean) => roomAreaEdges(high, shop.spaceId, roomPlan, shop.sizeTiles, 12, STRANGER, up); expect(lines(false)).toEqual([]);
    // The floor of the shop may end somewhere in it, but the hole in the middle is there with all its four sides.
    expect(lines(true)).toEqual(expect.arrayContaining([[240, 368, 256, 368], [240, 384, 256, 384], [240, 368, 240, 384], [256, 368, 256, 384]].map(([left, top, right, bottom]) => expect.objectContaining({ left, top, right, bottom }) as object)));
  });
  describe('on the land', () => {
    const SIZE = 32, DECK: MapDeck = { id: 'walk', tileX: 10, tileY: 10, height: 2, rows: ['......', '.#....'], ends: [{ tileX: 10, tileY: 10, side: 'w', way: 'stairs' }] };
    const ground = (decks: readonly MapDeck[] = [DECK], shut: (x: number, y: number) => boolean = () => false, height: (x: number, y: number) => number = () => 0) => { const layer = deckLayer(decks); return { width: SIZE, height: SIZE, blocked: Uint8Array.from({ length: SIZE * SIZE }, (_, at) => shut(at % SIZE, Math.floor(at / SIZE)) ? 1 : 0), elevations: Int16Array.from({ length: SIZE * SIZE }, (_, at) => height(at % SIZE, Math.floor(at / SIZE))), ...(layer === undefined ? {} : { decks: layer }) }; };
    const lines = (map: ReturnType<typeof ground>, tileX: number, tileY: number, up: boolean, held: (x: number, y: number, deck: boolean) => string | undefined) => landAreaEdges(map, { tileX, tileY }, up, 5, held).map(({ left, top, right, bottom, ...more }) => ({ at: [left / 16, top / 16, right / 16, bottom / 16], ...more }));
    it('runs over the deck for whoever is up, and never for whoever is below', () => {
      const held = (x: number, y: number, deck: boolean) => deck && x >= 13 && y === 10 ? 'walk' : undefined;
      expect(lines(ground(), 12, 10, true, held)).toEqual([{ at: [13, 11, 16, 11], area: 'walk', up: true, side: 1 }, { at: [13, 10, 13, 11], area: 'walk', up: true, side: 1 }]);
      for (const [x, y] of [[12, 10], [14, 10], [14, 12]] as const) expect(lines(ground(), x, y, false, held)).toEqual([]);
      // Under the head of the stairs one is told nothing either, though they lead to it.
      expect(lines(ground(), 10, 10, false, (_x, _y, deck) => deck ? 'walk' : undefined)).toEqual([]);
    });
    it('runs over the ground under a deck for whoever is below, and never for whoever is up', () => {
      const held = (x: number, y: number, deck: boolean) => !deck && x === 13 && y === 10 ? 'yard' : undefined; expect(lines(ground(), 12, 12, false, held)).toHaveLength(4); expect(lines(ground(), 12, 10, true, held)).toEqual([]);
    });
    it('shows before the stairs onto a private deck, from both sides', () => {
      const held = (_x: number, _y: number, deck: boolean) => deck ? 'walk' : undefined, at = [10, 10, 10, 11];
      expect(lines(ground(), 8, 10, false, held)).toEqual([{ at, area: 'walk', up: false, side: -1 }]); expect(lines(ground(), 11, 10, true, held)).toEqual([{ at, area: 'walk', up: true, side: 1 }]);
      // And before a private yard at the foot of the stairs of a public one.
      const yard = (x: number, _y: number, deck: boolean) => !deck && x < 10 ? 'yard' : undefined; expect(lines(ground(), 11, 10, true, yard)).toEqual([{ at, area: 'yard', up: true, side: 1 }]);
    });
    it('goes on over a bridge as high as its banks', () => {
      const bridge: MapDeck = { id: 'bridge', tileX: 10, tileY: 10, height: 1, rows: ['......'], ends: [{ tileX: 10, tileY: 10, side: 'w', way: 'level' }, { tileX: 15, tileY: 10, side: 'e', way: 'level' }] }, map = ground([bridge], x => x >= 10 && x <= 15, () => 1);
      const half = (x: number, _y: number, deck: boolean) => deck && x >= 12 ? 'half' : undefined; expect(lines(map, 9, 10, false, half)).toEqual([{ at: [12, 10, 12, 11], area: 'half', up: true, side: 1 }]);
      // At an end as high as the ground the line lies on the deck from both sides, or the floor of the deck would cover half of it.
      const all = (_x: number, _y: number, deck: boolean) => deck ? 'bridge' : undefined, ends = [{ at: [10, 10, 10, 11], area: 'bridge', up: true, side: 1 }, { at: [16, 10, 16, 11], area: 'bridge', up: true, side: -1 }];
      expect(lines(map, 12, 10, true, all)).toEqual(ends); expect(lines(map, 9, 10, false, all)).toEqual([ends[0]]); expect(lines(map, 16, 10, false, all)).toEqual([ends[1]]);
      const valley = ground([{ ...bridge, height: 2 }], () => false, x => x >= 10 && x <= 15 ? 0 : 2); expect(lines(valley, 9, 10, false, half)).toEqual([{ at: [12, 10, 12, 11], area: 'half', up: true, side: 1 }]); expect(lines(valley, 12, 14, false, half)).toEqual([]);
    });
  });
  it('lies in the two doorways behind the shop by day, and nowhere for whoever is welcome', () => {
    const { plan } = roomPlanForSpace(registry, STORE)!, size = registry.spaces.get('space:willow_general_store')!.sizeTiles, lines = roomAreaEdges(registry, STORE, plan, size, 12, STRANGER);
    const area = registry.privateAreas.get('private_area:harbour_provisions_rooms');
    expect(lines).toEqual([{ left: 152, top: 244, right: 176, bottom: 244, area }, { left: 348, top: 244, right: 368, bottom: 244, area }]);
    expect(roomAreaEdges(registry, STORE, plan, size, 12, { everywhere: true, areas: new Set() })).toEqual([]);
  });
});

describe('a thread in the door frame', () => {
  const strung = (more: object) => () => parsePrivateAreaDefinition({ id: 'private_area:back', kind: 'private_area', schemaVersion: 1, name: 'the back room', places: [{ space: 'space:willow_smith', room: 'guest' }], open: [], belongs: [], minds: 'guards', answer: 'guard', allow: [], block: [], thread: [364, 260, 388, 260], ...more });
  it('is stretched straight across the door of one room', () => {
    expect(strung({})().thread).toEqual([364, 260, 388, 260]);
    for (const thread of [[364, 260, 388], [364, 260, 388, 270], [364, 260, 364, 260], [364, -1, 388, -1], [1.5, 2, 9, 2]]) expect(strung({ thread }), JSON.stringify(thread)).toThrow(/pixels|straight/u);
    for (const places of [[{ space: 'space:willow_smith' }], [{ land: [[5, 3, 4]] }], [{ space: 'space:willow_smith', room: 'guest' }, { space: 'space:willow_smith', room: 'smith' }]]) expect(strung({ places }), JSON.stringify(places)).toThrow(/one room/u);
  });
  it('is found from a tile and a half away, and not from farther', () => {
    const at = (x: number, y: number) => besideThread([364, 260, 388, 260], { x: x * FIXED_UNITS_PER_PIXEL, y: y * FIXED_UNITS_PER_PIXEL });
    expect([at(376, 283), at(376, 240), at(345, 260), at(376, 285), at(330, 260)]).toEqual([true, true, true, false, false]);
  });
});

it('lets friends cross only their own lines, with the block list first and quest business protected', () => {
  const allowed = { localStanding: { holder: 'castle', atLeast: 'Friend' } };
  const area = written({ belongs: ['npc:willow_smith'], allow: [allowed], block: [{ owesTown: true }] });
  const local = withAreas(area), knows = (word: 'Known' | 'Friend' | 'One of ours', owesTown = false, business = new Set<bigint>()) =>
    welcomeTo(local, { everywhere: false, business, owesTown, standing: holder => holder === 'castle' ? word : undefined, facts: () => ({} as never) });
  expect(knows('Known').areas.size).toBe(0);
  expect(knows('Friend').areas.has(area.id)).toBe(true);
  expect(knows('One of ours', true).blocked?.has(area.id)).toBe(true);
  expect(knows('Known', true, new Set([BigInt(registry.npcs.get('npc:willow_smith')!.runtimeId)])).areas.has(area.id)).toBe(true);
  expect(() => parsePrivateAreaDefinition({ ...area, block: [allowed] })).toThrow();
});
