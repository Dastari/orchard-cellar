vi.mock('spacetimedb/server', () => import('spacetimedb'));
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { mayEnterFarm } from './farm-visits.js';

const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');

function sourceBetween(startAnchor: string, endAnchor: string): string {
  const start = source.indexOf(startAnchor);
  const end = source.indexOf(endAnchor, start + startAnchor.length);
  expect(start, startAnchor).toBeGreaterThanOrEqual(0);
  expect(end, endAnchor).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('homestead gate, mount, and mutation authority', () => {
  it('uses indexed instance lookups without changing topside tent collision', () => {
    const lookup = sourceBetween('function homesteadForSpace(', 'function rogueRunForSpace(');
    expect(lookup).toContain('homestead.spaceId.find(spaceId)');
    expect(lookup).toContain('homestead.by_residence_space.filter(spaceId)');
    expect(lookup).toContain('spaceId === 0');
    expect(lookup).toContain('homestead.by_residence_space.filter(spaceId - 1)');
    expect(lookup).not.toContain('homestead.iter()');

    const collision = sourceBetween('function collisionForSpace(', 'function waterCollisionForSpace(');
    expect(collision).toContain('ctx.db.homestead.spaceId.find(spaceId)');
    expect(collision).toContain('spaceId === TOPSIDE_SPACE_ID');
    expect(collision.match(/ctx\.db\.homestead\.iter\(\)/g)).toHaveLength(1);
  });

  it('uses the owner index for caller-scoped homestead views', () => {
    const views = sourceBetween('export const ownHomesteadUpgrades =', 'export const ownMembership =');
    expect(views.match(/homesteadForOwner\(ctx, ctx\.sender\)/g)).toHaveLength(2);
    expect(views).not.toContain('homestead.iter()');
  });

  it('stores a closed-by-default gate and admits guests only while it is open', () => {
    const schema = sourceBetween('const homestead = table(', 'const world_surface = table(');
    expect(schema).toContain('gateOpen: t.bool().default(false)');
    const portal = sourceBetween('function usePortalRow(', 'function collisionForSpace(');
    expect(portal).toContain('!farmLetsIn(ctx, destinationHomestead, position.identity)');
    expect(portal).toContain("throw new SenderError('homestead_private')");
    expect(portal).not.toContain('sourceHomestead.gateOpen');
  });

  it('keeps a stranger out behind a closed gate, and lets the farm its own people in', () => {
    const registry = sim.bootstrapContentRegistry(), start = source.indexOf('const farmLetsIn = '), code = ts.transpile(source.slice(start, source.indexOf('\n};', start) + 3), { target: ts.ScriptTarget.ESNext });
    const roleOf = (_ctx: unknown, _home: unknown, identity: Identity) => (identity as unknown as { role?: string }).role ?? null;
    const letsIn = new Function('homesteadRoleFor', 'mayEnterFarm', 'checkSpaceLandAction', 'contentRegistry', `${code}; return farmLetsIn;`)(roleOf, mayEnterFarm, sim.checkSpaceLandAction, () => registry) as (ctx: unknown, home: unknown, identity: Identity) => boolean;
    const person = (number: bigint, role?: string) => Object.assign(new Identity((0xc200n << 240n) + number), { role }), none = { find: () => null, filter: () => [] };
    const ctx = { db: { world_clock: { id: { find: () => ({ authorityTick: 100n }) } }, farm_visit: { id: none, by_account: none, by_space: none }, friendship: { id: none, by_one: none, by_other: none } } };
    const closed = { spaceId: 10, owner: person(1n), gateOpen: false, friendsWelcome: false }, open = { ...closed, gateOpen: true };
    expect([letsIn(ctx, closed, person(9n)), letsIn(ctx, open, person(9n))]).toEqual([false, true]);
    // The owner chose "only my own people": a friend waits outside too, until friends are welcome again.
    const roles = ['owner', ...sim.HOMESTEAD_MEMBER_ROLES], allowed = (home: object) => roles.filter((role) => letsIn(ctx, home, person(2n, role)));
    expect(allowed(closed)).toEqual(['owner', 'worker', 'builder']); expect(allowed({ ...closed, friendsWelcome: true })).toEqual(roles);
    expect(letsIn(ctx, { ...closed, friendsWelcome: true }, person(9n))).toBe(false);
  });

  it('moves a mounted horse across outdoor farm portals but rejects interiors', () => {
    const portal = sourceBetween('function usePortalRow(', 'function collisionForSpace(');
    expect(portal).toContain("source.generator === 'island' || source.generator === 'homestead'");
    expect(portal).toContain("destination.generator === 'island' || destination.generator === 'homestead'");
    const teleport = sourceBetween('function teleportPlayer(', 'function usePortalRow(');
    expect(teleport).toContain('const mount = mountedNpcFor(ctx, position.identity)');
    expect(teleport).toContain('spaceId,');
    expect(teleport).toContain('world_wildlife_profile.npcId.update');
  });

  it('keeps the inside F gate control owner-only and range checked', () => {
    const reducer = sourceBetween('export const toggleHomesteadGate =', 'export const pickupQuestWorldItem =');
    const auth = reducer.indexOf('requireAuthorizedSender(');
    expect(auth).toBeGreaterThanOrEqual(0);
    expect(reducer.indexOf('homesteadForSpace(')).toBeGreaterThan(auth);
    expect(reducer).toContain("throw new SenderError('homestead_gate_owner_only')");
    expect(reducer).toContain('HOMESTEAD_GATE_TILE');
    expect(reducer).toContain('gateOpen: !home.gateOpen');
  });

  it('lets workers light the fires in the house, where there is no soil', () => {
    const helper = ts.transpileModule(sourceBetween('function fireAuthorized(', '/** What holds for everybody who changes something'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const registry = sim.bootstrapContentRegistry();
    const may = (spaceId: number, role: string | null, soil: boolean) => {
      const deps: Record<string, unknown> = {
        ...sim,
        contentRegistry: () => registry,
        homesteadForSpace: () => (spaceId === 0 ? null : { spaceId: 10_000, residenceSpaceId: 30_001 }),
        activeSpaceDefinition: (_ctx: unknown, id: number) => ({ generator: id === 30_001 ? 'residence' : 'homestead' }),
        homesteadRoleFor: () => (role === 'visitor' ? null : role),
        mutableFarmTileAuthorized: () => soil,
      };
      return (new Function(...Object.keys(deps), `${helper}\nreturn fireAuthorized;`)(...Object.values(deps)) as (...args: unknown[]) => boolean)({}, { spaceId, identity: 1 }, 5, 5);
    };
    expect([may(30_001, 'worker', false), may(30_001, 'owner', false), may(30_001, 'visitor', true), may(30_001, null, true)]).toEqual([true, true, false, false]);
    expect([may(10_000, 'owner', false), may(10_000, 'worker', true), may(0, null, true)]).toEqual([false, true, true]);
  });
  it('opens the ground of the garden and of the cellar, but not of the house or the foot of the ladder', () => {
    const helper = ts.transpileModule(sourceBetween('function mutableFarmTileAuthorized(', '/** Fires stand on the farm'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const registry = sim.bootstrapContentRegistry();
    const entry = { tileX: 512, tileY: 499 }, spaces: Record<number, string> = { 10_000: 'homestead', 30_001: 'residence', 30_002: 'cellar' };
    const may = (spaceId: number, tileX: number, tileY: number, role = 'worker') => {
      const deps: Record<string, unknown> = {
        ...sim,
        TOPSIDE_SPACE_ID: 0,
        CELLAR_ENTRY_TILE: entry,
        contentRegistry: () => registry,
        homesteadForSpace: () => ({ spaceId: 10_000, residenceSpaceId: 30_001 }),
        homesteadRoleFor: () => (role === 'visitor' ? null : role),
        activeSpaceDefinition: (_ctx: unknown, id: number) => ({ generator: spaces[id], sizeTiles: 40 }),
        homesteadPlayableTile: (x: number, y: number, size: number) => x < size && y < size,
        activeWildlifeFeedReservedAt: () => false,
        farmPlotAt: () => false,
      };
      return (new Function(...Object.keys(deps), `${helper}\nreturn mutableFarmTileAuthorized;`)(...Object.values(deps)) as (...args: unknown[]) => boolean)({}, { spaceId, identity: 1 }, tileX, tileY);
    };
    expect([may(10_000, 5, 5), may(10_000, 50, 5), may(30_002, 520, 499), may(30_002, 512, 499), may(30_001, 5, 5), may(30_002, 520, 499, 'visitor')])
      .toEqual([true, false, true, false, false, false]);
  });
  it('allows workers to farm while keeping build authority role-tiered', () => {
    const helper = sourceBetween('function mutableFarmTileAuthorized(', 'function nextResidenceSpacePair(');
    expect(helper).toContain('checkSpaceLandAction(registry, {');
    expect(helper).toContain('homesteadPlayableTile(');
    expect(helper).toContain("throw new SenderError('homestead_owner_required')");
    expect(sourceBetween('function validateFarmToolLifecycleAction(', 'function applyFarmToolLifecycleAction('))
      .toContain('mutableFarmTileAuthorized(ctx, position, tileX, tileY)');
    expect(sourceBetween('function worldBehaviourEffectWriter(', 'function applyWorldBehaviourEffects('))
      .toContain('requireWorldModificationAuthorized(ctx, position)');
  });
});
