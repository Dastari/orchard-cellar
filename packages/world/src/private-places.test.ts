vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, runtimeSpaceDefinition } from '@orchard/sim';
import type { PrivateDoor } from '@orchard/sim/private-places';
import { openTile, OPEN_SPACE_ID, SAMPLE, sample, SECOND, second } from '@orchard/sim/private-places-fixture';
import { describe, expect, it, vi } from 'vitest';
import type { WorldReducerContext } from './index.js';
import { cameOut, currentVisit, findDoors, ownPrivatePlaceRows, privateDoorFor, privatePlacesFit, privatePlacesHash, registryAt, replacePrivatePlaces } from './private-places.js';

type Who = { toHexString(): string };
type Found = { id: string; identity: Who; door: number };
const open = bootstrapContentRegistry(), at = openTile(open), both = JSON.stringify([sample(at), second()]);
function world() {
  const places = new Map<number, { spaceId: number; json: string; hash: string }>(), doors = new Map<number, PrivateDoor>(), found = new Map<string, Found>(), portals = new Map<number, object>();
  const db = {
    private_place: { iter: () => places.values(), insert: (row: { spaceId: number; json: string; hash: string }) => places.set(row.spaceId, row), spaceId: { find: (id: number) => places.get(id) ?? null, delete: (id: number) => places.delete(id) } },
    private_place_door: { iter: () => doors.values(), insert: (row: PrivateDoor) => doors.set(row.id, row), id: { find: (id: number) => doors.get(id) ?? null, delete: (id: number) => doors.delete(id) },
      by_from_space: { filter: (space: number) => [...doors.values()].filter(({ fromSpace }) => fromSpace === space) }, by_place: { filter: (place: number) => [...doors.values()].filter((door) => door.place === place) } },
    player_private_door: { iter: () => found.values(), insert: (row: Found) => found.set(row.id, row), id: { delete: (id: string) => found.delete(id), find: (id: string) => found.get(id) ?? null }, by_identity: { filter: (who: Who) => [...found.values()].filter(({ identity }) => identity === who) } },
    space_portal: { id: { find: (id: number) => portals.get(id) ?? null } },
  };
  const ctx = { db } as unknown as WorldReducerContext, person = (name: string) => ({ toHexString: () => name }) as unknown as WorldReducerContext['sender'];
  const sent = (sender: WorldReducerContext['sender']) => ownPrivatePlaceRows({ db: ctx.db, sender });
  return { ctx, doors, places, portals, me: person('me'), other: person('other'), sent, put: (source: string) => { const out: [number, PrivateDoor][] = []; replacePrivatePlaces(ctx, open, source, (space, door) => out.push([space, door])); return out; } };
}

describe('private places in the world', () => {
  it.each(['enemies', 'wildlife', 'worldWildlifeProfile', 'spaceAdminFlag', 'runEntrances', 'surfaces'])(
    'refuses %s in a quiet room before replacing the existing plans', field => {
      const w = world();
      w.put(both);
      const before = privatePlacesHash(w.ctx);
      expect(() => w.put(JSON.stringify([{ ...sample(at), [field]: [{}] }, second()]))).toThrow(/^private_places_unreadable$/u);
      expect(privatePlacesHash(w.ctx)).toBe(before);
    },
  );
  it('are sent only to a character who has found a door', () => {
    const w = world(); w.put(both);
    expect(w.sent(w.me)).toEqual([]);
    findDoors(w.ctx, w.me, OPEN_SPACE_ID, () => false); expect(w.sent(w.me)).toEqual([]);
    findDoors(w.ctx, w.me, OPEN_SPACE_ID, () => true); findDoors(w.ctx, w.me, OPEN_SPACE_ID, () => true);
    expect(w.sent(w.me)).toHaveLength(1);
    expect(w.sent(w.me)[0]!.json).not.toContain('sample_two');
    findDoors(w.ctx, w.me, SAMPLE.spaceId, () => true);
    expect(w.sent(w.me).map(({ spaceId }) => spaceId)).toEqual([SAMPLE.spaceId, SECOND.spaceId]); expect(w.sent(w.other)).toEqual([]);
  });
  it('open their doors only to that character, and say the same to the others as for no door at all', () => {
    const w = world(); w.put(both);
    expect(privateDoorFor(w.ctx, w.me, SAMPLE.in)).toBeNull(); expect(privateDoorFor(w.ctx, w.me, 7)).toBeNull();
    findDoors(w.ctx, w.me, OPEN_SPACE_ID, () => true);
    expect(privateDoorFor(w.ctx, w.me, SAMPLE.on)).toBeNull();
    findDoors(w.ctx, w.me, SAMPLE.spaceId, () => true);
    for (const id of [SAMPLE.in, SAMPLE.out, SAMPLE.on, SECOND.back]) { expect(privateDoorFor(w.ctx, w.me, id)?.id).toBe(id); expect(privateDoorFor(w.ctx, w.other, id)).toBeNull(); }
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), use = source.slice(source.indexOf('export const usePortal ='), source.indexOf('export const ownShipment'));
    expect(use).toMatch(/portal = door \?\? ctx\.db\.space_portal\.id\.find\(portalId\);\n\s+if \(portal === null\) throw new SenderError\('portal_not_found'\);/u);
    expect(use.slice(use.indexOf('export const feelWall'), use.indexOf('export const publishPrivatePlaces'))).not.toContain('SenderError');
  });
  it('are not told of a second way in until they come out through it', () => {
    const w = world(), extra = { ...sample(at), portals: [...sample(at).portals, { ...sample(at).portals[0]!, runtimeId: '4200000003', fromTileX: at[0] - 8 }, { ...sample(at).portals[1]!, runtimeId: '4200000004', toTileX: at[0] - 8 }] };
    w.put(JSON.stringify([extra, second()])); findDoors(w.ctx, w.me, OPEN_SPACE_ID, ({ id }) => id === SAMPLE.in);
    expect(w.sent(w.me)[0]!.json).not.toContain('4200000003'); expect(w.sent(w.me)[0]!.json).toContain('4200000004');
    cameOut(w.ctx, w.me, w.doors.get(4_200_000_004)!); expect(w.sent(w.me)[0]!.json).toContain('4200000003');
  });
  it('ends a visit immediately on leaving or playing another character', () => {
    const w = world(), visits = new Map<Who, number>();
    const ctx = { db: { private_visit: {
      account: { delete: (who: Who) => visits.delete(who) },
      insert: ({ account, spaceId }: { account: Who; spaceId: number }) => visits.set(account, spaceId),
    } } } as unknown as WorldReducerContext;
    currentVisit(ctx, w.me, SAMPLE.spaceId);
    expect(visits.get(w.me)).toBe(SAMPLE.spaceId);
    expect(visits.has(w.other)).toBe(false);
    currentVisit(ctx, w.me, SECOND.spaceId);
    expect(visits.get(w.me)).toBe(SECOND.spaceId);
    currentVisit(ctx, w.me, OPEN_SPACE_ID);
    expect(visits.size).toBe(0);
  });
  it('are in the content only for the space itself, and never in the open tables', () => {
    const w = world(); w.put(both); const there = registryAt(w.ctx, open, SAMPLE.spaceId);
    expect(runtimeSpaceDefinition(there, SAMPLE.spaceId)?.name).toBe('Sample One'); expect(runtimeSpaceDefinition(there, SECOND.spaceId)).toBeUndefined();
    expect(registryAt(w.ctx, open, SAMPLE.spaceId)).toBe(there); expect(there.contentHash).not.toBe(open.contentHash);
    expect(registryAt(w.ctx, open, OPEN_SPACE_ID)).toBe(open); expect(registryAt(w.ctx, open, SAMPLE.spaceId + 9)).toBe(open);
    const own = readFileSync(new URL('./private-places.ts', import.meta.url), 'utf8'), index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(own).not.toContain('public: true'); expect(index).not.toMatch(/(?:db|tx)\.private_place/u);
    // The doors and tables that everybody reads are filled from the open content.
    const install = index.slice(index.indexOf('function installMarlowTent('), index.indexOf('function rescueBoxedInPlayer(')); expect(install).toContain('contentRegistry(ctx)'); expect(install).not.toContain('registryAt');
  });
  it('are replaced as a whole, and nobody is left in one that is gone', () => {
    const w = world(); expect(w.put(both)).toEqual([]); const hash = privatePlacesHash(w.ctx);
    expect(w.put(JSON.stringify([second(), sample(at)]))).toEqual([]); expect(privatePlacesHash(w.ctx)).toBe(hash);
    const alone = { ...sample(at), portals: sample(at).portals.slice(0, 2) };
    expect(w.put(JSON.stringify([alone])).map(([space, door]) => [space, door.id])).toEqual([[SECOND.spaceId, SAMPLE.out]]); expect(privatePlacesHash(w.ctx)).not.toBe(hash);
    findDoors(w.ctx, w.me, OPEN_SPACE_ID, () => true);
    expect(w.put('[]').map(([space, door]) => [space, door.id])).toEqual([[SAMPLE.spaceId, SAMPLE.out]]); expect(w.places.size + w.doors.size).toBe(0);
    w.put(both); expect(w.sent(w.me)).toEqual([]);
  });
  it('are refused without a word of them when something is wrong', () => {
    const w = world(); w.put(both);
    expect(() => w.put('{')).toThrow(/^private_places_unreadable$/u); expect(() => w.put(JSON.stringify([sample(at)]))).toThrow(/^private_places_do_not_fit$/u);
    w.portals.set(SAMPLE.in, {}); expect(() => w.put(both)).toThrow(/^private_places_do_not_fit$/u); expect(w.places.size).toBe(2);
  });
  it('keep the floor they stand beside', () => {
    const w = world(); expect(privatePlacesFit(w.ctx, open)).toBe(true); w.put(both); expect(privatePlacesFit(w.ctx, open)).toBe(true);
    const gone = { ...open, definitions: new Map([...open.definitions].filter(([id]) => id !== 'space:mage_tower_cellar')), spaces: new Map([...open.spaces].filter(([id]) => id !== 'space:mage_tower_cellar')) };
    expect(privatePlacesFit(w.ctx, gone)).toBe(false);
  });
  it('are changed and compared by the owner of the world only', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    for (const name of ['publishPrivatePlaces', 'readPrivatePlacesHash']) expect(source.slice(source.indexOf(`export const ${name}`)).split('\n').slice(1, 2).join()).toContain('requireWorldOwner(');
  });
});
