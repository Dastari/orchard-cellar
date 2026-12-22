import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sim from '@orchard/sim';
import { bootstrapMachineCatalogue, createWorks, machineCatalogue, readWorks, writeWorks } from '@orchard/sim/automation';
import { accountOf, characterOf, playAsCharacters, sameAccount } from './account-characters.js';
import { key as railKey } from '@orchard/sim/railway';
import * as characterSpells from './character-spells.js';
import * as industry from './industry-experience.js';
import { applyPlayerWorkshopCommand, workshopTerrain, type WorkshopStore } from './workshop.js';
vi.mock('spacetimedb/server', async () => ({ ...await import('spacetimedb'), SenderError: Error }));

/** A second character of an account works the account's workshop and stations as the owner; another account does not.
 * The real functions of the world module run here, on rows held in memory. */
const ACCOUNT = new Identity(0xc200n << 240n | 7n), STRANGER = new Identity(0xc200n << 240n | 8n);
const SECOND = characterOf(ACCOUNT, 1), FARM = 7;
const file = ts.createSourceFile('index.ts', readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const named = (name: string): ts.Statement => file.statements.find((node) => (ts.isFunctionDeclaration(node) && node.name?.text === name)
  || (ts.isVariableStatement(node) && node.declarationList.declarations[0]!.name.getText(file) === name))!;
/** The store of a workshop is made inside `serverRailway`; it is lifted out with its own text. */
function workshopStoreText(): string {
  let found = '';
  const look = (node: ts.Node): void => { if (ts.isFunctionDeclaration(node) && node.name?.text === 'workshopStore') found = node.getText(file); else ts.forEachChild(node, look); };
  look(named('serverRailway'));
  return found;
}

/** What `enterWorld` does with `name` for the character that enters. A connection may wait at the camp, so nothing is handed out on connecting. */
function handOut(name: string): string {
  const calls = (within: string) => (named(within) as ts.FunctionDeclaration).body!.statements.filter((node) => node.getText(file).startsWith(`${name}(`));
  expect(calls('prepareConnection')).toEqual([]); expect(calls('enterWorld')).toHaveLength(1);
  return calls('enterWorld')[0]!.getText(file);
}

type Row = Record<string, unknown>;
const same = (a: unknown, b: unknown): boolean => a === b || a instanceof Identity && b instanceof Identity && a.isEqual(b);
function table(rows: Row[] = []): { readonly rows: Row[] } & Record<string, unknown> {
  return new Proxy({ rows, insert: (row: Row) => { rows.push(row); return row; } } as { rows: Row[] } & Record<string, unknown>, { get: (target, key: string) => key in target ? target[key] : {
    find: (value: unknown) => rows.find((row) => same(row[key], value)) ?? null, filter: (value: unknown) => rows.filter((row) => same(row[key.replace('by_', '')], value)),
    update: (row: Row) => { rows[rows.findIndex((old) => same(old[key], row[key]))] = row; },
  } });
}

const openGround = { width: 32, height: 32, originX: 0, originY: 0, blocked: new Uint8Array(32 * 32) };
/** The world as `account` meets it, playing `character`. */
function world(account: Identity, character: Identity) {
  let bag = { id: 'carried', capacity: 4, slots: [{ itemKind: 'wood', quantity: 20 }, { itemKind: 'plank', quantity: 8 }, { itemKind: 'iron_bar', quantity: 4 }, null] };
  const saved: Row[] = [], declared: Record<string, (ctx: unknown, args?: unknown) => unknown> = {}, home = { spaceId: FARM, residenceSpaceId: 8, owner: ACCOUNT };
  const db = {
    account_active_character: table([{ account, identity: character }]), membership: table(), homestead_guest: table(),
    player_position: table([{ identity: character, spaceId: FARM, x: 0, y: 0 }]), player_seat: table(), rail_rider: table(), rail_network: table(),
    player_stats: table([{ identity: character, healthCenti: 100 }]), world_clock: table([{ id: 0, authorityTick: 5n }]), workshop: table(saved),
    active_placeable: table([{ identity: character, placeableId: 31n }]), station_fire: table([{ placeableId: 31n, status: 'working' }]),
    spell_book: table([{ identity: SECOND, learned: true }]), character_spell: table(), player_container_cell: table(),
    player_industry: table(), account_character: table(),
  };
  const schema = { reducer: (_: unknown, run: never) => run, view: (_: unknown, _type: unknown, run: never) => run, clientConnected: () => undefined, clientDisconnected: () => undefined };
  playAsCharacters(schema);
  const deps: Record<string, unknown> = {
    ...sim, ...characterSpells, ...industry, industryDependencies: { contentRegistry: () => sim.bootstrapContentRegistry(), ranks: () => ({}), grantSkillExperience: () => undefined },
    playerSkillRanks: () => ({}),
    Identity, SenderError: Error, accountOf, sameAccount, spacetimedb: schema, t: new Proxy({}, { get: () => () => null }), station_fire: {},
    railKey, createWorks, writeWorks, readWorks, workshopTerrain, applyPlayerWorkshopCommand, machineCatalogue, contentRegistry: () => sim.bootstrapContentRegistry(),
    homesteadForSpace: () => home, railMember: () => true, requireAuthorizedSender: () => undefined, mountedNpcFor: () => null, handsOccupiedFor: () => false,
    requireCombatActionReady: () => undefined, effectiveSpaceAdminBoolean: () => true, requirePersistentInventoryAvailable: () => undefined,
    loadPlayerInventory: (_: unknown, identity: Identity) => { expect(identity.isEqual(character)).toBe(true); return bag; },
    carriedPickupContainer: (inventory: unknown) => inventory, writeCarriedPickupContainer: (_: unknown, _inventory: unknown, _before: unknown, after: typeof bag) => { bag = after; },
    // what serverRailway knows about the place
    home, plot: true, spaceId: FARM, loaded: () => true, check: () => false, state: { network: {} }, collision: openGround, waterCollisionForSpace: () => openGround,
    saveWorkshop: (row: Row) => { saved.splice(0, saved.length, { spaceId: FARM, automated: false, ...row }); },
  };
  const text = ['homesteadMemberId', 'homesteadRoleFor', 'requireWorldModificationAuthorized', 'workshopAction', 'ownWorkshop', 'ownOpenStationFire', 'ownSpells']
    .map((name) => named(name)?.getText(file) ?? '').join('\n').replaceAll('export const ', 'const ');
  const code = ts.transpileModule(`function serverRailway(ctx) { ${workshopStoreText()}\nreturn { workshopStore: position => ({ ...workshopStore(position), commit: saveWorkshop }) }; }\n${text}\nfunction arrive(ctx) { ${handOut('ensureLearnedSpells')} }
    return { workshopAction, ownWorkshop, ownOpenStationFire, ownSpells, arrive, requireWorldModificationAuthorized, homesteadRoleFor, serverRailway };`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  Object.assign(declared, new Function(...Object.keys(deps), code)(...Object.values(deps)));
  const context = () => ({ sender: account, senderAuth: { jwt: null }, db });
  return { db, saved, declared, context, bag: () => bag, position: () => db.player_position.rows[0]!,
    place: () => declared['workshopAction']!(context(), { commandJson: JSON.stringify({ op: 'place', revision: 0, kind: 'hand_mill', tileX: 1, tileY: 0, direction: 'east' }) }) };
}

describe('a second character of the same account', () => {
  it('sees and builds in the account’s workshop, and pays from its own bag', () => {
    const w = world(ACCOUNT, SECOND);
    expect(w.declared['ownWorkshop']!(w.context())).toEqual([{ spaceId: FARM, automated: false, stateJson: writeWorks(createWorks(ACCOUNT.toHexString())) }]);
    const before = JSON.stringify(w.bag()); w.place();
    const works = readWorks(String(w.saved[0]!['stateJson']), bootstrapMachineCatalogue(), 0);
    expect(works.owner).toBe(ACCOUNT.toHexString()); expect(works.machines).toHaveLength(1);
    expect(JSON.stringify(w.bag())).not.toBe(before);
    // the first character finds the same workshop
    const first = world(ACCOUNT, ACCOUNT); first.saved.push(...w.saved);
    expect(first.declared['ownWorkshop']!(first.context())).toMatchObject([{ stateJson: w.saved[0]!['stateJson'] }]);
  });

  it('works the stations of the farm, and sees the fire of the one it has open', () => {
    const w = world(ACCOUNT, SECOND), ctx = { ...w.context(), sender: SECOND };
    expect((w.declared['homesteadRoleFor'] as (...args: unknown[]) => unknown)(ctx, { spaceId: FARM, owner: ACCOUNT }, SECOND)).toBe('owner');
    expect(() => w.declared['requireWorldModificationAuthorized']!(ctx, w.position())).not.toThrow();
    expect(w.declared['ownOpenStationFire']!(w.context())).toMatchObject({ placeableId: 31n, status: 'working' });
  });

  it('gets the spells it has learned when it enters, and the first character does not', () => {
    const w = world(ACCOUNT, SECOND), spells = () => w.declared['ownSpells']!(w.context()) as Row[];
    expect(spells()).toEqual([]);
    w.declared['arrive']!({ ...w.context(), sender: SECOND });
    expect(spells().map(({ spell, slot }) => [spell, slot])).toEqual([['fire', 0], ['rain', 1], ['wisp', 2]]);
    const first = world(ACCOUNT, ACCOUNT); first.declared['arrive']!({ ...first.context(), sender: ACCOUNT });
    expect(first.declared['ownSpells']!(first.context())).toEqual([]);
  });

  it('gives a character of another account none of it', () => {
    const w = world(STRANGER, characterOf(STRANGER, 1));
    expect(w.declared['ownWorkshop']!(w.context())).toEqual([]);
    expect(w.place).toThrow('workshop_unavailable'); expect(w.saved).toEqual([]);
    expect(() => w.declared['requireWorldModificationAuthorized']!(w.context(), w.position())).toThrow('homestead_owner_required');
    const railway = (w.declared['serverRailway'] as (ctx: unknown) => { workshopStore(position: Row): WorkshopStore })(w.context());
    expect(railway.workshopStore(w.position()).site.actor).not.toBe(ACCOUNT.toHexString());
  });
});
