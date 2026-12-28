import { describe, expect, it, vi } from 'vitest';
vi.mock('spacetimedb/server', () => {
  const column: object = new Proxy({}, { get: () => () => column });
  return { table: () => ({}), t: new Proxy({}, { get: () => () => column }), SenderError: class SenderError extends Error {} };
});
import { WORLD_CHUNK_STRIDE } from '@orchard/sim/world-chunk';
import { SURVIVAL_BIOMES } from '@orchard/sim/survival-biomes';
import { activeSurvivalLandmarks, survivalLandmarkRoleReservedAt, runtimeLandmarkPlaceablePlans, runtimeSpacePortalPlans, PUBLIC_TOOLS, publicToolSpace, bootstrapContentRegistry, CAMP_OFFLINE_MICROS, CAMP_PIECES, campPieceId, publicToolId, SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED } from '@orchard/sim';
import { memoryTable } from './memory-table.fixture.js';
import { campSoilAllowed, changeCamp, expireLoans, lendTools, mayWorkHere, questGround, requireLoanAccess, requireStationWork, reserveBatch, shopToolOpen, type CampServices } from './island-camp.js';

const person = (name: string) => ({ toHexString: () => name, isEqual: (other: unknown) => other === name || String(other) === name, toString: () => name });
const owner = person('owner'), friend = person('friend'), visitor = person('visitor');
const registry = bootstrapContentRegistry();
function world() {
  const chunk = { by_chunk: (row: Record<string, unknown>) => [row['spaceId'], row['chunkX'], row['chunkY']] };
  const db = {
    player_public: memoryTable('identity'), world_npc: memoryTable('id', chunk), world_resource: memoryTable('id', chunk),
    world_item: memoryTable('id', chunk), world_clock: memoryTable('id'), station_fire: memoryTable('placeableId'),
    player_position: memoryTable('identity', chunk), blocked_tool: memoryTable('slot'), world_chunk_shadow: memoryTable('spaceId'), homestead: memoryTable('spaceId'),
    space_portal: memoryTable('kind'), world_chest: memoryTable('id', chunk), world_soil: memoryTable('id', chunk), world_hive: memoryTable('id', chunk),
    player_rest: memoryTable('identity'), island_camp: memoryTable('id', {}, ['identity']), world_placeable: memoryTable('id', chunk),
    player_party_member: memoryTable('identity'), borrowed_station: memoryTable('placeableId'),
    active_placeable: memoryTable('identity', { by_placeable: row => row['placeableId'] }),
  };
  const as = (sender = owner, now = 1n) => ({ db, sender, databaseIdentity: owner, timestamp: { microsSinceUnixEpoch: now } }) as never;
  db.world_chunk_shadow.insert({ spaceId: 0, revision: 1 });
  db.island_camp.insert({ id: 1n, identity: owner, tileX: 30, tileY: 40 });
  const kit = CAMP_PIECES.map(([kind], i) => db.world_placeable.insert({ id: campPieceId(1n, i), kind, placedBy: owner }));
  const piece = (name: string) => kit.find(row => row['kind'] === name)! as never;
  const returns: string[] = [];
  const biomes = new Uint8Array(WORLD_CHUNK_STRIDE ** 2).fill(SURVIVAL_BIOMES.indexOf('meadow'));
  const services: CampServices = {
    ground: () => ({ manifest: { width: 2048, height: 2048, metadata: {} }, peekChunk: () => ({ arrays: { biomes }, records: [] }) } as never),
    regions: () => [], words: () => () => undefined,
    reserved: (_ctx, x, y) => survivalLandmarkRoleReservedAt(activeSurvivalLandmarks(registry, 0), 'wildlife_feed', x, y),
    registry: () => registry, soilId: (space, x, y) => [space, x, y].join('/'),
    returnBed: (_ctx, who, id) => returns.push(who + '/' + id),
    returnGoods(_ctx, who, place, remove) {
      returns.push(who + '/' + place.kind);
      if (remove) db.world_placeable.id.delete(place.id);
    },
  };
  return { db, as, piece, services, returns };
}

function standing(identity: typeof visitor, x: number, y: number) {
  return { identity, spaceId: 0, x: (x + .5) * TILE_SIZE_FIXED, y: (y + .875) * TILE_SIZE_FIXED,
    chunkX: Math.floor(x / SURVIVAL_CHUNK_TILES), chunkY: Math.floor(y / SURVIVAL_CHUNK_TILES) };
}

describe('island loans', () => {
  it('opens the chosen tool site as soon as its visitor logs out without moving', () => {
    const { db, as, services } = world();
    db.space_portal.insert({ kind: 'willow_bakery_enter', fromSpace: 0, toSpace: 65496, fromTileX: 148, fromTileY: 386 });
    db.player_position.insert(standing(visitor, 146, 388));
    db.player_public.insert({ identity: visitor, online: true });
    lendTools(as(), services);
    expect(db.world_placeable.id.find(publicToolId(6))).toBeNull();
    db.player_public.id.update({ identity: visitor, online: false });
    lendTools(as(), services);
    expect(db.world_placeable.id.find(publicToolId(6))).toMatchObject({ tileX: 146, tileY: 388 });
    expect(db.blocked_tool.all()).toHaveLength(0);
  });

  it('keeps occupied ground clear while a visitor is present and accepts the same pitch after logout', () => {
    const { db, as, services } = world();
    changeCamp(as(), services, true);
    db.world_clock.insert({ id: 0, authorityTick: 1n });
    db.player_position.insert(standing(owner, 480, 363));
    db.player_public.insert({ identity: owner, online: true });
    db.player_position.insert({ ...standing(visitor, 478, 360), shroud: 3 });
    db.player_public.insert({ identity: visitor, online: true });
    const pitch = () => changeCamp(as(), services, false, { tileX: 480, tileY: 360 });
    expect(pitch).toThrow('camp_occupied');
    expect(db.island_camp.all()).toHaveLength(0);
    db.player_public.id.update({ identity: visitor, online: false });
    pitch();
    expect(db.island_camp.all()).toHaveLength(1);
    expect(db.world_placeable.all()).toHaveLength(CAMP_PIECES.length);
  });

  it('may be pitched on a scattered mushroom, which comes back later, but not on a herb', () => {
    const { db, as, services } = world();
    changeCamp(as(), services, true);
    db.world_clock.insert({ id: 0, authorityTick: 500n });
    db.player_position.insert(standing(owner, 480, 363));
    const plant = (id: bigint, kind: string) => db.world_resource.insert({ ...standing(visitor, 480, 360), id, kind, definitionId: `resource:${kind}`, tileX: 480, tileY: 360, depleted: false, health: 1, respawnAtTick: 0n });
    const pitch = () => changeCamp(as(), services, false, { tileX: 480, tileY: 360 });
    plant(1n, 'wild_moonwort'); expect(pitch).toThrow('camp_occupied');
    db.world_resource.id.delete(1n); plant(2n, 'red_mushroom'); pitch();
    expect(db.island_camp.all()).toHaveLength(1);
    expect(db.world_resource.id.find(2n)).toMatchObject({ depleted: true, health: 0, respawnAtTick: 72_500n });
  });

  it('lends four tools outside and 25 indoors, reusing the rope wheel and leaving existing work alone', () => {
    const { db, as, services } = world();
    for (const portal of runtimeSpacePortalPlans(registry)) if (portal.fromSpaceId === 0) {
      db.space_portal.insert({ kind: portal.portalKind, fromSpace: 0, toSpace: portal.toSpaceId, fromTileX: portal.fromTileX, fromTileY: portal.fromTileY });
    }
    const wheel = runtimeLandmarkPlaceablePlans(registry).find(plan => plan.runtimeId === publicToolId(19))!;
    db.world_placeable.insert({ ...wheel, id: wheel.runtimeId, kind: 'furniture_ropewalk_wheel' });
    lendTools(as(), services);
    const before = db.world_placeable.all();
    for (const [slot, name, kind, tileX, tileY, where] of PUBLIC_TOOLS) {
      const spaceId = where === 'outside' ? 0 : registry.spaces.get(publicToolSpace(name))!.spaceId;
      expect(db.world_placeable.id.find(publicToolId(slot)), kind).toMatchObject({ kind, spaceId, tileX, tileY });
      if (spaceId !== 0) expect(shopToolOpen(registry, { spaceId, tileX, tileY }, 12), kind).toBe(true);
      // Nobody who borrows a hearth can light it.
      if (kind === 'cooking_fire') expect(db.world_placeable.id.find(publicToolId(slot)), name).toMatchObject({ lit: true });
    }
    const saw = db.world_placeable.id.find(publicToolId(2))! as never;
    const open = (hour: number) => () => shopToolOpen(registry, saw, hour);
    reserveBatch(as(), saw, false);
    expect(() => requireLoanAccess(as(), saw, open(2))).toThrow('station_closed');
    expect(mayWorkHere(as(), saw, open(2))).toBe(false);
    expect(mayWorkHere(as(), saw, open(12))).toBe(true);
    expect(mayWorkHere(as(visitor), saw, open(12))).toBe(false);
    lendTools(as(), services);
    expect(db.world_placeable.all()).toEqual(before);
  });

  it('does not reopen a blocked site until its neighbours or the map change', () => {
    const { db, as, services } = world();
    db.space_portal.insert({ kind: 'willow_bakery_enter', fromSpace: 0, toSpace: 65496, fromTileX: 148, fromTileY: 386 });
    const ground = vi.fn(services.ground), reserved = vi.fn(() => true);
    const sweep = () => lendTools(as(), { ...services, ground, reserved });
    sweep();
    const first = reserved.mock.calls.length;
    expect(first).toBe(1);
    for (let i = 0; i < 50; i++) sweep();
    expect(ground).toHaveBeenCalledTimes(1);
    expect(reserved).toHaveBeenCalledTimes(first);
    db.world_chunk_shadow.id.update({ spaceId: 0, revision: 2 });
    sweep();
    expect(ground).toHaveBeenCalledTimes(2);
    db.homestead.insert({ spaceId: 99, overworldTileX: 149, overworldTileY: 389 });
    reserved.mockReturnValue(false);
    sweep();
    expect(db.world_placeable.id.find(publicToolId(6))).toMatchObject({ kind: 'bread_oven' });
    expect(db.blocked_tool.all()).toHaveLength(0);
  });

  it('checks party membership again on use, and keeps strangers out of the chest and the beds', () => {
    const { db, as, piece } = world();
    const chest = piece('chest');
    for (const identity of [owner, friend]) db.player_party_member.insert({ identity, partyId: 1n });
    expect(mayWorkHere(as(owner), chest)).toBe(true);
    expect(mayWorkHere(as(friend), chest)).toBe(true);
    expect(() => requireLoanAccess(as(visitor), chest)).toThrow('camp_private');
    expect(mayWorkHere(as(visitor), piece('workbench'))).toBe(false);
    expect(mayWorkHere(as(visitor), piece('campfire'))).toBe(true);
    db.player_party_member.restore(new Map());
    expect(mayWorkHere(as(friend), chest)).toBe(false);
    expect(campSoilAllowed(as(owner), 30, 42)).toBe(true);
    expect(campSoilAllowed(as(visitor), 30, 42)).toBe(false);
    expect(campSoilAllowed(as(owner), 30, 40)).toBe(false);
    expect(campSoilAllowed(as(visitor), 30, 43)).toBe(true);
  });

  it('closes competing windows on the first deposit and gives the public tool back empty', () => {
    const { db, as, services, returns } = world();
    const id = publicToolId(26);
    const tool = db.world_placeable.insert({ id, kind: 'fruit_press' }) as never;
    for (const identity of [owner, visitor]) db.active_placeable.insert({ identity, placeableId: id });
    reserveBatch(as(visitor), tool, false);
    expect(db.active_placeable.all().map(row => row['identity'])).toEqual([visitor]);
    expect(() => requireLoanAccess(as(owner), tool)).toThrow('station_in_use');
    expect(() => reserveBatch(as(owner), tool, true)).toThrow('station_in_use');
    reserveBatch(as(visitor), tool, true);
    expect(mayWorkHere(as(owner), tool)).toBe(true);
    reserveBatch(as(owner), tool, false);
    expireLoans(as(visitor, CAMP_OFFLINE_MICROS + 1n), services);
    expect(returns).toEqual(['owner/fruit_press']);
    expect(db.world_placeable.id.find(id)).toEqual(tool);
    expect(mayWorkHere(as(visitor), tool)).toBe(true);
  });

  it('lets a borrower work on their own batch in the shared cask, and nobody else', () => {
    const { db, as } = world(), id = publicToolId(27);
    const cask = db.world_placeable.insert({ id, kind: 'fermentation_cask', spaceId: 65533 }) as never, asked: string[] = [];
    const land = { ready: () => { asked.push('ready'); }, own: () => { asked.push('own'); throw new Error('homestead_owner_required'); } };
    reserveBatch(as(visitor), cask, false);
    requireStationWork(as(visitor), cask, () => true, land);
    expect(asked).toEqual(['ready']);
    expect(() => requireStationWork(as(owner), cask, () => true, land)).toThrow('station_in_use');
    expect(() => requireStationWork(as(visitor), cask, () => false, land)).toThrow('station_closed');
    // An idle one tells nobody anything, and a cask of somebody's own still asks whose land it is.
    reserveBatch(as(visitor), cask, true);
    expect(() => requireStationWork(as(owner), cask, () => true, land)).not.toThrow();
    const own = db.world_placeable.insert({ id: 5n, kind: 'fermentation_cask', spaceId: 7 }) as never;
    expect(() => requireStationWork(as(owner), own, () => true, land)).toThrow('homestead_owner_required');
    expect(() => requireStationWork(as(owner), undefined, () => true, land)).toThrow('homestead_owner_required');
    expect(asked).toEqual(['ready', 'ready', 'own', 'own']);
  });

  it('packs exactly once after a day away, returning a visiting cook’s food separately and leaving old stations alone', () => {
    const { db, as, piece, services, returns } = world();
    const old = db.world_placeable.insert({ id: 45n, kind: 'furnace', placedBy: owner });
    db.player_rest.insert({ identity: owner, awaySinceMicros: 10n });
    reserveBatch(as(visitor, 11n), piece('campfire'), false);
    expireLoans(as(visitor, CAMP_OFFLINE_MICROS + 9n), services);
    expect(returns).toEqual([]);
    expireLoans(as(visitor, CAMP_OFFLINE_MICROS + 10n), services);
    expireLoans(as(visitor, CAMP_OFFLINE_MICROS + 20n), services);
    expect(db.world_placeable.all()).toEqual([old]);
    expect(db.island_camp.all()).toEqual([]);
    expect(db.borrowed_station.all()).toEqual([]);
    expect(returns).toEqual(['owner/camp_bedroll', 'visitor/campfire', 'owner/chest', 'owner/workbench', 'owner/furnace', 'owner/camp_tent', 'owner/camp_stump_seat',
      'owner/0/29/42', 'owner/0/30/42', 'owner/0/31/42']);
  });

  it('only packs the caller’s pitch and never times out an online character', () => {
    const { db, as, services } = world();
    expireLoans(as(visitor, 10n * CAMP_OFFLINE_MICROS), services);
    expect(() => changeCamp(as(visitor), services, true)).toThrow('camp_not_pitched');
    expect(db.world_placeable.all()).toHaveLength(CAMP_PIECES.length);
    changeCamp(as(owner), services, true);
    expect(db.world_placeable.all()).toHaveLength(0);
  });

  it('keeps named and unnamed quest stops and personal scene objects free', () => {
    const keep = questGround({ ...registry, places: new Map(), quests: new Map([['quest:test', { stages: [{
      goals: [{ kind: 'location', spaceId: 0, x: 11.5 * TILE_SIZE_FIXED, y: 12.5 * TILE_SIZE_FIXED, radiusFixed: 2 * TILE_SIZE_FIXED }],
      shows: [{ kind: 'thing', spaceId: 0, tileX: 6, tileY: 7 }],
    }] }]]) } as never, () => undefined);
    expect(keep(11, 13)).toBe(true);
    expect(keep(6, 7)).toBe(true);
    expect(keep(3, 3)).toBe(false);
    const at = registry.places.get('place:bob_farm')!.at;
    expect(questGround(registry, () => undefined)(at.tileX, at.tileY)).toBe(true);
  });
});
